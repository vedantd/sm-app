"""Optional, local PGN clock evidence. Never a tactical eligibility gate."""
import hashlib
import io
import math
import re
from collections import OrderedDict
from threading import Lock

import chess.pgn

MAX_CLOCK_BONUS = 8.0
MAX_PGN_BYTES = 100_000
# Only the deterministic, viewer-independent derived clock vector is cached.
# 1024 imported plies, one byte per ply, at most 1024 entries (~1 MiB of
# vectors), plus digest keys and dict overhead. No raw PGN or user IDs retained.
_CLOCK_CACHE_MAX = 1024
_CLOCK_CACHE: OrderedDict[tuple[bytes, bytes], bytes] = OrderedDict()
_CLOCK_CACHE_LOCK = Lock()


def simple_control(value):
    """Only single-stage real-time Fischer controls (seconds[+increment])."""
    match = re.fullmatch(r"(\d{1,5})(?:\+(\d{1,3}))?", value or "")
    if not match:
        return None
    base, increment = int(match[1]), int(match[2] or 0)
    if not 60 <= base <= 7200 or increment > 60 or base + 40 * increment < 180:
        return None  # correspondence, unknown/staged controls and bullet are neutral
    return base, increment


def clock_bonus(before, after, increment):
    if (before is None or after is None or not math.isfinite(before)
            or not math.isfinite(after) or before < 15 or after < 5):
        return 0.0
    think = before + increment - after
    if think < 5 or think > before + increment:
        return 0.0
    fraction = think / (before + increment)
    return math.floor(min(MAX_CLOCK_BONUS, max(0, (fraction - 0.10) * 40)) * 10 + 0.5) / 10


def parse_clock(comment):
    match = re.search(r"\[%clk\s+(\d{1,5}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\s*\]", comment or "")
    if not match:
        return None
    h, m, s = int(match[1]), int(match[2]), float(match[3])
    return 3600 * h + 60 * m + s if m < 60 and s < 60 else None


def clock_boosts(game, raw_pgn=None):
    """Return per-ply soft bonuses, aligned to the canonical replay.

    Use the supplied raw PGN only if its initial position and entire legal
    mainline match the replay. Never use comments/headers in published replay.
    Missing same-color clocks reset the chain rather than inventing think time.
    """
    moves = list(game.mainline_moves())
    neutral = [0.0] * len(moves)
    if raw_pgn is not None:
        if "[%clk" not in raw_pgn or len(raw_pgn.encode()) > MAX_PGN_BYTES:
            return neutral
        try:
            raw = chess.pgn.read_game(io.StringIO(raw_pgn))
            if (raw is None or raw.errors or raw.board().fen() != game.board().fen()
                    or list(raw.mainline_moves()) != moves):
                return neutral
            game = raw
        except (ValueError, RecursionError, OverflowError):
            return neutral
    control = simple_control(game.headers.get("TimeControl"))
    if control is None:
        return neutral
    base, increment = control
    previous = {}
    bonuses = []
    color = game.board().turn
    for i, node in enumerate(game.mainline()):
        current = parse_clock(node.comment)
        # A bounded plausibility check (Fischer increments can accumulate).
        if current is not None and (not math.isfinite(current) or current < 0
                                    or current > base + increment * (i // 2 + 1) + 1):
            current = None
        before = previous.get(color)
        bonuses.append(clock_bonus(before, current, increment))
        previous[color] = current
        color = not color
    return bonuses


def replay_clock_boosts(replay_pgn, raw_pgn):
    """Owner-only DTO helper. No parsing if the source has no clock annotations."""
    if not raw_pgn or "[%clk" not in raw_pgn:
        return []
    raw_bytes, replay_bytes = raw_pgn.encode(), replay_pgn.encode()
    # Oversized inputs are not cacheable. Preserve the original neutral
    # result for oversized raw input rather than changing DTO behavior.
    cacheable = len(raw_bytes) <= MAX_PGN_BYTES and len(replay_bytes) <= MAX_PGN_BYTES
    key = (hashlib.sha256(replay_bytes).digest(), hashlib.sha256(raw_bytes).digest())
    with _CLOCK_CACHE_LOCK:
        cached = _CLOCK_CACHE.get(key)
        if cached is not None:
            _CLOCK_CACHE.move_to_end(key)
    if cached is not None:
        return [v / 10 for v in cached]
    try:
        game = chess.pgn.read_game(io.StringIO(replay_pgn))
        result = clock_boosts(game, raw_pgn) if game and not game.errors else []
    except (ValueError, RecursionError, OverflowError):
        result = []
    # Keep the existing exact one-decimal scores and return a fresh list on
    # every call. Clock enrichment changes the raw digest automatically.
    if cacheable and len(result) <= 1024:
        packed = bytes(round(v * 10) for v in result)
        with _CLOCK_CACHE_LOCK:
            _CLOCK_CACHE[key] = packed
            _CLOCK_CACHE.move_to_end(key)
            while len(_CLOCK_CACHE) > _CLOCK_CACHE_MAX:
                _CLOCK_CACHE.popitem(last=False)
    return result


def enrich_clock_source(game, row):
    """Backfill provider clock annotations only on an identical verified replay.

    Preserve the canonical replay, challenges and original identity. Update
    the raw hash together with the source so it never describes old content.
    """
    incoming = row.get("raw_pgn", "")
    if (game.source_verified and row.get("source_verified")
            and "[%clk" not in game.raw_pgn and "[%clk" in incoming
            and row.get("replay_pgn") == game.replay_pgn and row.get("pgn_hash")):
        game.raw_pgn = incoming
        game.pgn_hash = row["pgn_hash"]
        return True
    return False
