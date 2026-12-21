"""Whether the pinned Stockfish is usable, and how to run it safely.

Every engine call goes through `open_engine`, which checks the binary is the
pinned one and always kills the process afterwards. Calls report their outcome
here; repeated failures mark the engine unavailable until a re-check passes.
"""
import asyncio
import logging
import time
from contextlib import asynccontextmanager

import chess
import chess.engine
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .engine_budget import EngineBudget
from .models import EngineProfile

log = logging.getLogger("uvicorn.error")
GRADING_VERSION = 2
FAILURE_LIMIT = 3
FIRST_BACKOFF, MAX_BACKOFF = 30, 300
ENGINE_ERRORS = (OSError, TimeoutError, chess.engine.EngineError, ValueError, IndexError, KeyError)


class EngineMismatch(chess.engine.EngineError):
    """The binary is not the pinned engine. Not transient, so never retried per call."""


class EngineHealth:
    def __init__(self, config):
        self.config = config
        self.budget = EngineBudget(config.engine_slots, config.engine_background_slots)
        self.state = "unknown"
        self.engine_id = self.error = None
        self.profile_id = None
        self.failures = 0
        self.backoff = FIRST_BACKOFF
        self.retry_at = 0.0
        self.live = self.peak_live = 0

    @property
    def ready(self):
        return self.state == "ready" and self.profile_id is not None

    @property
    def available(self):
        """Engine challenges can be created and searched right now."""
        return self.config.engine_challenges_enabled and self.ready

    def retry_after(self):
        return max(5, round(self.retry_at - time.monotonic())) if self.state != "ready" else 5

    def search(self):
        c = self.config
        return {"nodes": c.line_nodes, "seconds": c.line_move_seconds, "threads": c.engine_threads,
                "hash": c.engine_hash_mb, "multipv": 1}

    def succeeded(self):
        self.failures = 0

    def failed(self, exc):
        self.failures += 1
        self.error = type(exc).__name__
        if isinstance(exc, EngineMismatch) or self.failures >= FAILURE_LIMIT:
            self.mark_unavailable(exc)

    def mark_unavailable(self, exc):
        if self.state != "unavailable":
            log.warning("engine_unavailable error_type=%s", type(exc).__name__)
        self.state, self.error = "unavailable", type(exc).__name__
        self.retry_at = time.monotonic() + self.backoff
        self.backoff = min(self.backoff * 2, MAX_BACKOFF)

    def due(self):
        return self.state != "ready" and time.monotonic() >= self.retry_at

    async def recover_profile(self, sessions):
        """After a cold start with the engine down, find the profile the pinned engine
        registered earlier, so cached turns keep working without a live engine."""
        query = select(EngineProfile.id).where(EngineProfile.search == self.search(),
                                               EngineProfile.grading_version == GRADING_VERSION)
        if self.config.engine_expected_id:
            query = query.where(EngineProfile.engine_id.startswith(self.config.engine_expected_id, autoescape=True))
        try:
            async with sessions() as db:
                self.profile_id = await db.scalar(query.order_by(EngineProfile.id.desc()).limit(1))
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("engine_profile_recovery_failed error_type=%s", type(exc).__name__)

    async def probe(self, sessions):
        """Capability check plus profile registration; True when the engine is ready."""
        try:
            engine_id = await capability_check(self.config, self)
            profile_id = await ensure_profile(sessions, engine_id, self.search())
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.mark_unavailable(exc)
            if self.profile_id is None:
                await self.recover_profile(sessions)
            return False
        if self.state != "ready":
            log.info("engine_ready")
        self.state, self.engine_id, self.profile_id = "ready", engine_id, profile_id
        self.failures, self.error, self.backoff = 0, None, FIRST_BACKOFF
        return True


def engine_options(config):
    return {"path": config.moments_engine_path, "expected": config.engine_expected_id,
            "threads": config.engine_threads, "hash_mb": config.engine_hash_mb}


@asynccontextmanager
async def open_engine(path, *, expected="", threads=1, hash_mb=16, health=None):
    transport, engine = await chess.engine.popen_uci(path)
    if health:
        health.live += 1
        health.peak_live = max(health.peak_live, health.live)
    try:
        if expected and not engine.id.get("name", "").startswith(expected):
            raise EngineMismatch("unexpected engine")
        await engine.configure({"Threads": threads, "Hash": hash_mb})
        yield engine
    finally:
        try:
            # Closing the transport kills the process if it is still running. Poll the
            # transport rather than engine.returncode: python-chess never resolves that
            # future when the process dies under a cancelled command.
            transport.close()
            for _ in range(40):
                if transport.get_returncode() is not None:
                    break
                await asyncio.sleep(0.05)
        except OSError:
            pass
        finally:
            if health:
                health.live -= 1


async def capability_check(config, health=None):
    """The features grading relies on: pinned id, options, MultiPV and searchmoves."""
    async with asyncio.timeout(10), open_engine(**engine_options(config), health=health) as engine:
        if not {"Threads", "Hash", "MultiPV"} <= set(engine.options):
            raise chess.engine.EngineError("missing UCI option")
        board = chess.Board()
        lines = await engine.analyse(board, chess.engine.Limit(nodes=2_000), multipv=2)
        if len(lines) < 2 or any(not line.get("pv") or line["pv"][0] not in board.legal_moves
                                 or "score" not in line for line in lines):
            raise chess.engine.EngineError("MultiPV unsupported")
        forced = chess.Move.from_uci("a2a3")
        info = await engine.analyse(board, chess.engine.Limit(nodes=2_000), root_moves=[forced])
        if not info.get("pv") or info["pv"][0] != forced:
            raise chess.engine.EngineError("searchmoves unsupported")
        return engine.id.get("name", "")[:80]


async def ensure_profile(sessions, engine_id, search):
    async with sessions() as db:
        await db.execute(insert(EngineProfile).values(engine_id=engine_id, search=search,
                                                      grading_version=GRADING_VERSION).on_conflict_do_nothing())
        profile = await db.scalar(select(EngineProfile.id).where(
            EngineProfile.engine_id == engine_id, EngineProfile.search == search,
            EngineProfile.grading_version == GRADING_VERSION))
        await db.commit()
        return profile


async def run_maintenance(health, sessions, cleanup, interval=15):
    """Re-check an unavailable engine with backoff and clean up unplayable progress."""
    last_cleanup = 0.0
    while True:
        try:
            if health.due():
                await health.probe(sessions)
            if time.monotonic() - last_cleanup >= 600:
                await cleanup(sessions)
                last_cleanup = time.monotonic()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("engine_maintenance_failed error_type=%s", type(exc).__name__)
        await asyncio.sleep(interval)
