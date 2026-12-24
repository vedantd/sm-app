"""Engine hardening: budget, health, grading, cache races, authorization, reads, lifecycle and load."""
import asyncio
import contextvars
import itertools
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta

import chess
import chess.engine
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from app import challenges, engine_health, line_engine
from app.auth import now
from app.engine_budget import EngineBudget
from app.engine_health import EngineHealth, EngineMismatch, capability_check, ensure_profile, open_engine
from app.models import Attempt, Challenge, ChallengeEngineNode, ChallengeMoveEval, LineProgress
from test_core import app, client, force_engine, login, STOCKFISH
from test_line_challenges import engine_share, fake_engine, fake_fresh, first_legal
from test_social import cmd, view


def g(cp=None, mate=None):
    return {"cp": cp if cp is not None else (10_000 - abs(mate)) * (1 if mate > 0 else -1), "mate": mate}


@pytest.mark.parametrize("best,played,expected", [
    # A forced mate was available.
    (g(mate=5), g(900), "mistake"),          # missed mate while +9: graded "strong" before this pass
    (g(mate=3), g(mate=4), "strong"),        # one move slower
    (g(mate=3), g(mate=6), "inaccuracy"),    # still mates, much slower
    (g(mate=1), g(mate=1), "strong"),        # delivering mate
    (g(mate=2), g(mate=-3), "mistake"),
    # Allowing mate, or finding one the search missed.
    (g(50), g(mate=-4), "mistake"),
    (g(200), g(mate=2), "strong"),
    # Already lost: resistance matters.
    (g(mate=-6), g(mate=-6), "strong"),
    (g(mate=-6), g(mate=-5), "strong"),
    (g(mate=-6), g(mate=-3), "inaccuracy"),
    (g(mate=-6), g(mate=-2), "mistake"),
    (g(mate=-3), g(mate=-1), "mistake"),     # mate in 1 instead of holding out for 3
    (g(mate=-8), g(mate=-5), "inaccuracy"),
    (g(mate=-8), g(mate=-3), "mistake"),
    (g(mate=-2), g(-400), "strong"),         # escapes the mate in this search
    # Ordinary positions, including stalemate-level scores.
    (g(280), g(240), "strong"),
    (g(250), g(0), "mistake"),
    (g(0), g(0), "strong"),
])
def test_grading_rules(best, played, expected):
    assert line_engine.grade(best, played) == expected


@pytest.mark.asyncio
async def test_budget_rejects_interactive_and_queues_background():
    budget = EngineBudget(3, 1)
    gate = asyncio.Event()

    async def hold(kind):
        async with getattr(budget, kind)():
            await gate.wait()
    background = asyncio.create_task(hold("background"))
    players = [asyncio.create_task(hold("interactive")) for _ in range(2)]
    await asyncio.sleep(0.01)
    assert budget.active == 3 and budget.background_active == 1
    with pytest.raises(HTTPException) as busy:
        async with budget.interactive():
            pass
    assert busy.value.status_code == 503 and busy.value.detail["code"] == "ENGINE_BUSY"
    assert busy.value.headers["Retry-After"] == "5" and budget.rejected == 1
    second = asyncio.create_task(hold("background"))
    await asyncio.sleep(0.01)
    assert budget.background_active == 1  # capped; waits rather than failing
    players[0].cancel()  # a cancelled request returns its slot
    await asyncio.sleep(0.01)
    assert budget.active == 2
    gate.set()
    await asyncio.gather(background, second, *players[1:])
    assert budget.active == 0 and budget.background_active == 0 and budget.peak == 3


def test_settings_keep_interactive_headroom():
    from test_core import ORIGIN, SECRET
    from app.config import Settings
    with pytest.raises(ValueError):
        Settings(environment="test", database_url="postgresql+asyncpg://local/db", public_origin=ORIGIN,
                 bff_secret=SECRET, csrf_secret="csrf-secret-long" * 3, google_client_id="x",
                 google_client_secret="y", provider_user_agent="z", engine_slots=2, engine_background_slots=2)


def real_engine():
    if not os.path.isfile(STOCKFISH):
        pytest.skip("Pinned Stockfish required (installed in CI and production)")
    return STOCKFISH


@pytest.mark.asyncio
async def test_capability_check_and_pin(app, monkeypatch):
    path = real_engine()
    config = app.state.config
    assert (await capability_check(config)).startswith(config.engine_expected_id)
    monkeypatch.setattr(config, "engine_expected_id", "Komodo")
    with pytest.raises(EngineMismatch):
        await capability_check(config)
    health = EngineHealth(config)
    assert not await health.probe(app.state.sessions)
    assert health.state == "unavailable" and health.error == "EngineMismatch" and not health.available
    monkeypatch.setattr(config, "engine_expected_id", "Stockfish")
    monkeypatch.setattr(config, "moments_engine_path", "/nonexistent-engine")
    assert not await health.probe(app.state.sessions)
    monkeypatch.setattr(config, "moments_engine_path", path)
    health.retry_at = 0
    assert health.due() and await health.probe(app.state.sessions)
    assert health.available and health.profile_id == app.state.engine.profile_id


@pytest.mark.asyncio
async def test_cancelled_search_kills_the_process(app):
    path = real_engine()
    health = EngineHealth(app.state.config)
    seen = {}

    async def endless():
        async with open_engine(path, health=health) as engine:
            seen["engine"] = engine
            await engine.analyse(chess.Board(), chess.engine.Limit(time=30))
    task = asyncio.create_task(endless())
    while "engine" not in seen:
        await asyncio.sleep(0.01)
    assert health.live == 1
    pid = seen["engine"].transport.get_pid()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert health.live == 0
    with pytest.raises(ProcessLookupError):  # killed and reaped, not orphaned
        os.kill(pid, 0)


class Hung:
    id = {"name": "Stockfish 19"}

    async def analyse(self, *args, **kwargs):
        await asyncio.sleep(3600)


def broken_engine(monkeypatch, error=None):
    @asynccontextmanager
    async def fake(*args, health=None, **kwargs):
        if error:
            raise error
        yield Hung()
    monkeypatch.setattr(line_engine, "open_engine", fake)


async def counts(app, cid):
    async with app.state.sessions() as db:
        return [await db.scalar(select(func.count()).select_from(model).where(model.challenge_id == cid))
                for model in (LineProgress, ChallengeMoveEval, ChallengeEngineNode, Attempt)]


@pytest.mark.asyncio
async def test_engine_failures_recovery_and_server_side_gating(app, monkeypatch):
    async with engine_share(app, "fail", players=2) as s:
        (b, _), (c, _) = s.players
        health = app.state.engine
        # A crash and a hang both fail cleanly with nothing saved.
        broken_engine(monkeypatch, chess.engine.EngineTerminatedError("crashed"))
        r = await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})
        assert r.status_code == 503 and r.json()["detail"]["code"] == "ENGINE_UNAVAILABLE" and r.headers["Retry-After"]
        broken_engine(monkeypatch)
        monkeypatch.setattr(app.state.config, "line_turn_timeout", 0.2)
        assert (await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).status_code == 503
        assert health.failures == 2 and health.ready
        assert await counts(app, s.cid) == [0, 0, 0, 0] and health.budget.active == 0
        # The third failure in a row takes the engine out of service everywhere.
        broken_engine(monkeypatch, OSError("missing binary"))
        assert (await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).status_code == 503
        assert health.state == "unavailable" and not health.available
        assert (await view(s.owner))["features"] == {"engineChallenges": False, "atomicShare": True}
        body = {"gameId": s.game, "plyIndex": 0, "challengeMode": "engine"}
        published = await s.owner.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "down-" + s.suffix})
        assert published.status_code == 503 and published.json()["detail"]["code"] == "ENGINE_UNAVAILABLE"
        draft = await s.owner.put("/api/v1/draft", json={**body, "expectedRevision": 0})
        assert draft.status_code == 503
        move_only = await s.owner.post("/api/v1/challenges", json={**body, "challengeMode": "move"},
                                       headers={"Idempotency-Key": "move-" + s.suffix})
        assert move_only.status_code == 201  # V1 one-move challenges are unaffected
        # Recovery: a passing re-check restores service.
        async def passing(config, health=None):
            return "Stockfish 19 test"
        monkeypatch.setattr(engine_health, "capability_check", passing)
        health.retry_at = 0
        assert await health.probe(app.state.sessions) and health.available
        fake_engine(monkeypatch)
        played = await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})
        assert played.status_code == 200, played.text
        # Fully cached turns and finishing keep working while the engine is down again.
        health.mark_unavailable(OSError())
        cached = await c.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})
        assert cached.status_code == 200 and cached.json() == played.json()
        assert (await c.post(s.base + "/line/finish", json={"step": 1})).status_code == 200
        board = chess.Board(played.json()["fen"])
        assert (await b.post(s.base + "/line", json={"step": 1, "uci": first_legal(board).uci()})).status_code == 503
        # The flag turns creation off with its own code, regardless of engine health.
        await force_engine(app)
        health.state = "ready"
        monkeypatch.setattr(app.state.config, "engine_challenges_enabled", False)
        off = await s.owner.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "off-" + s.suffix})
        assert off.status_code == 409 and off.json()["detail"]["code"] == "FEATURE_DISABLED"


@pytest.mark.asyncio
async def test_flag_off_stops_new_challenges_but_existing_ones_stay_playable(app, monkeypatch):
    fake_engine(monkeypatch)
    async with engine_share(app, "flag", players=2) as s:
        (b, _), (c, _) = s.players
        assert (await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).status_code == 200
        monkeypatch.setattr(app.state.config, "engine_challenges_enabled", False)
        assert (await view(s.owner))["features"] == {"engineChallenges": False, "atomicShare": True}
        body = {"gameId": s.game, "plyIndex": 0, "challengeMode": "engine"}
        off = await s.owner.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "flag-" + s.suffix})
        assert off.status_code == 409 and off.json()["detail"]["code"] == "FEATURE_DISABLED"
        assert (await s.owner.put("/api/v1/draft", json={**body, "expectedRevision": 0})).status_code == 409
        # Lines already under way, and new players on a published challenge, still need
        # fresh searches and must not be stranded by the flag.
        board = chess.Board((await b.get(s.base + "/line")).json()["fen"])
        more = await b.post(s.base + "/line", json={"step": 1, "uci": first_legal(board).uci()})
        assert more.status_code == 200, more.text
        fresh = await c.post(s.base + "/line", json={"step": 0, "uci": "d2d4"})
        assert fresh.status_code == 200, fresh.text
        assert (await b.post(s.base + "/line/finish", json={"step": 2})).status_code == 200


@pytest.mark.asyncio
async def test_cold_start_with_engine_down_recovers_the_cached_profile(app, monkeypatch):
    fake_engine(monkeypatch)
    async with engine_share(app, "cold", players=2) as s:
        (b, _), (c, _) = s.players
        warm = app.state.engine
        # The profile the pinned engine registered before the restart.
        warm.profile_id = await ensure_profile(app.state.sessions, "Stockfish 19 cold " + s.suffix, warm.search())
        played = await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})
        assert played.status_code == 200
        # A new process starts while the engine is broken.
        monkeypatch.setattr(app.state.config, "moments_engine_path", "/nonexistent-engine")
        cold = EngineHealth(app.state.config)
        assert not await cold.probe(app.state.sessions)
        assert cold.state == "unavailable" and cold.profile_id == warm.profile_id
        monkeypatch.setattr(app.state, "engine", cold)
        cached = await c.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})
        assert cached.status_code == 200 and cached.json() == played.json()
        assert (await c.post(s.base + "/line/finish", json={"step": 1})).status_code == 200
        board = chess.Board(played.json()["fen"])
        assert (await b.post(s.base + "/line", json={"step": 1, "uci": first_legal(board).uci()})).status_code == 503
        assert (await view(s.owner))["features"] == {"engineChallenges": False, "atomicShare": True}


@pytest.mark.asyncio
async def test_zero_background_slots_disables_scans_without_hanging(app, monkeypatch):
    from app import moments
    from app.engine_budget import BackgroundDisabled
    from app.models import ChessHandle
    budget = EngineBudget(3, 0)
    with pytest.raises(BackgroundDisabled):
        async with asyncio.timeout(1), budget.background():
            pass
    async with budget.interactive(), budget.interactive(), budget.interactive():
        assert budget.active == 3  # every slot stays available to players

    health = await force_engine(app)
    monkeypatch.setattr(health, "budget", budget)
    with pytest.raises(moments.EngineDown):
        await asyncio.wait_for(moments.budgeted_scan(app.state.config, health, "1. e4 e5 1-0", "w"), 1)
    suffix = uuid.uuid4().hex[:6]
    fetched = []

    async def fetch(*args):
        fetched.append(args)
        return [], [], None
    monkeypatch.setattr(moments, "chesscom_import", fetch)
    async with client(app) as a:
        uid = uuid.UUID(await login(a, "zbg_" + suffix, "zbg_" + suffix))
        assert (await a.patch("/api/v1/me", json={"chesscom": "alice"})).status_code == 200
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid)
                             .values(moment_sync_after=now() + timedelta(days=1)))
            await db.commit()
        worker = asyncio.create_task(moments.run_refresher(app.state.sessions, app.state.config, health))
        await asyncio.sleep(0.3)
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)
        async with app.state.sessions() as db:
            assert (await db.get(ChessHandle, (uid, "chesscom"))).moment_sync_after is None  # never leased
        assert fetched == []
        assert (await moments.claim_handle(app.state.sessions))[0] == uid  # it was due all along


@pytest.mark.asyncio
async def test_concurrent_identical_and_conflicting_turns(app, monkeypatch):
    fake_engine(monkeypatch, delay=0.3)
    async with engine_share(app, "race") as s:
        b = s.players[0][0]
        same = await asyncio.gather(*(b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"}) for _ in range(2)))
        assert [r.status_code for r in same] == [200, 200] and same[0].json() == same[1].json()
        board = chess.Board(same[0].json()["fen"])
        moves = [m.uci() for m in itertools.islice(board.legal_moves, 2)]
        both = await asyncio.gather(*(b.post(s.base + "/line", json={"step": 1, "uci": u}) for u in moves))
        assert sorted(r.status_code for r in both) == [200, 409]
        assert len((await b.get(s.base + "/line")).json()["moves"]) == 4


@pytest.mark.asyncio
async def test_racing_players_share_the_first_stored_results(app, monkeypatch):
    order = itertools.count()

    def pick(board):
        # Every search disagrees with the previous one.
        moves = sorted(board.legal_moves, key=lambda m: m.uci())
        return moves[next(order) % len(moves)]
    gate = asyncio.Event()
    calls = []
    fake_engine(monkeypatch, gate=gate, pick=pick, calls=calls)
    async with engine_share(app, "share", players=2) as s:
        turns = [asyncio.create_task(c.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})) for c, _ in s.players]
        while len(calls) < 2:
            await asyncio.sleep(0.01)
        gate.set()
        results = await asyncio.gather(*turns)
        assert [r.status_code for r in results] == [200, 200]
        assert results[0].json()["moves"][1] == results[1].json()["moves"][1]
        async with app.state.sessions() as db:
            best = (await db.scalars(select(ChallengeMoveEval).where(ChallengeMoveEval.challenge_id == s.cid,
                                                                     ChallengeMoveEval.best))).all()
            nodes = (await db.scalars(select(ChallengeEngineNode).where(ChallengeEngineNode.challenge_id == s.cid))).all()
        assert len(best) == 1 and len(nodes) == 1
        for c, _ in s.players:
            await c.post(s.base + "/line/finish", json={"step": 1})
        async with app.state.sessions() as db:
            lines = (await db.scalars(select(Attempt.played_line).where(Attempt.challenge_id == s.cid))).all()
        # Both grades were computed against the same canonical best row.
        assert lines[0][0]["bestCp"] == lines[1][0]["bestCp"] and lines[0][0]["grade"] == lines[1][0]["grade"]


@pytest.mark.asyncio
async def test_cache_inserts_are_conflict_safe_without_the_app_lock(app):
    async with engine_share(app, "cache", players=0) as s:
        profile = app.state.engine.profile_id
        fen = chess.STARTING_FEN

        async def writer(uci, cp, pause):
            async with app.state.sessions() as db:
                await line_engine.store_eval(db, s.cid, fen, profile, {"uci": uci, "cp": cp, "mate": None}, True)
                await db.execute(insert(ChallengeEngineNode).values(
                    challenge_id=s.cid, fen=fen, analysis={"best": uci, "cp": cp, "mate": None, "v": 2},
                    profile_id=profile).on_conflict_do_nothing())
                await asyncio.sleep(pause)
                await db.commit()
            async with app.state.sessions() as db:
                best = await line_engine.best_eval(db, s.cid, fen, profile)
                node = await line_engine.defense_node(db, s.cid, fen)
                return best.uci, node.analysis["best"]
        first, second = await asyncio.gather(writer("e2e4", 30, 0.3), writer("d2d4", 20, 0))
        assert first == second == ("e2e4", "e2e4")


async def hold_search(monkeypatch, s, player, step, uci):
    started, gate = asyncio.Event(), asyncio.Event()
    fake_engine(monkeypatch, gate=gate, started=started)
    turn = asyncio.create_task(player.post(s.base + "/line", json={"step": step, "uci": uci}))
    await asyncio.wait_for(started.wait(), 5)
    return turn, gate


@pytest.mark.parametrize("change,status", [
    ("revoke", 410), ("close", 410), ("block", 404), ("signout", 401), ("delete", 401), ("finish", 200),
])
@pytest.mark.asyncio
async def test_permissions_are_rechecked_after_the_search(app, monkeypatch, change, status):
    async with engine_share(app, change[:5]) as s:
        b, bid = s.players[0]
        if change == "finish":
            fake_engine(monkeypatch)
            assert (await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).status_code == 200
            board = chess.Board((await b.get(s.base + "/line")).json()["fen"])
            turn, gate = await hold_search(monkeypatch, s, b, 1, first_legal(board).uci())
        else:
            turn, gate = await hold_search(monkeypatch, s, b, 0, "e2e4")
        before = await counts(app, s.cid)
        if change == "revoke":
            assert (await s.owner.delete(f"/api/v1/challenges/{s.cid}/shares/link")).status_code == 204
        elif change == "close":
            assert (await s.owner.post(f"/api/v1/challenges/{s.cid}/close")).status_code == 200
        elif change == "block":
            await cmd(s.owner, "block", target=bid)
        elif change == "signout":
            assert (await b.post("/api/v1/auth/logout")).status_code == 204
        elif change == "delete":
            handle = (await view(b))["user"]["handle"]
            assert (await b.request("DELETE", "/api/v1/me", json={"confirm": handle})).status_code == 204
        else:
            assert (await b.post(s.base + "/line/finish", json={"step": 1})).status_code == 200
        gate.set()
        result = await turn
        assert result.status_code == status, result.text
        after = await counts(app, s.cid)
        if change == "finish":
            assert result.json() == {"finished": True}
            assert len((await b.get(s.base + "/line")).json()) == 1
            async with app.state.sessions() as db:
                line = await db.scalar(select(Attempt.played_line).where(Attempt.challenge_id == s.cid))
            assert len(line) == 2  # the in-flight second move was not added after finishing
        elif change == "close":
            assert after[0] == 0  # closing removes unfinished lines
        else:
            assert after[0] == before[0] == 0 and after[3] == 0


@pytest.mark.asyncio
async def test_group_departure_during_search(app, monkeypatch):
    suffix = uuid.uuid4().hex[:6]
    async with client(app) as a, client(app) as b:
        aid = await login(a, "grpa_" + suffix, "grpa_" + suffix)
        bid = await login(b, "grpb_" + suffix, "grpb_" + suffix)
        await cmd(a, "friend", target=bid)
        await cmd(b, "friend", target=aid)
        gid = await cmd(a, "circleCreate", name="Defenders", targets=[bid])
        await cmd(b, "circleAnswer", circle=gid, accept=True)
        await force_engine(app)
        imported = await a.post("/api/v1/games/import", json={"mode": "pgn", "provider": "pgn", "username": "alice",
                                                              "pgn": '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 1-0'})
        p = await a.post("/api/v1/challenges", json={"gameId": imported.json()["games"][0]["id"], "plyIndex": 0,
                                                     "challengeMode": "engine"}, headers={"Idempotency-Key": "grp-" + suffix})
        cid = p.json()["id"]
        assert (await a.post(f"/api/v1/challenges/{cid}/shares", json={"groupIds": [gid]})).status_code == 200
        group = next(x["share"] for x in (await view(b))["deliveries"] if x.get("circleId") == gid)
        s = type("S", (), {"base": f"/api/v1/shares/{group}"})
        assert (await b.post(s.base + "/accept")).status_code == 200
        turn, gate = await hold_search(monkeypatch, s, b, 0, "e2e4")
        await cmd(b, "circleLeave", circle=gid)
        gate.set()
        assert (await turn).status_code in {404, 410}
        assert (await counts(app, uuid.UUID(cid)))[0] == 0


SLOW_READ = contextvars.ContextVar("slow_read", default=False)


@pytest.mark.asyncio
async def test_line_reads_are_consistent_with_a_concurrent_finish(app, monkeypatch):
    fake_engine(monkeypatch)
    original = challenges.active_share

    async def paused(*args):
        # Runs after get_line has read "no previous attempt" and before it reads progress.
        if SLOW_READ.get():
            await asyncio.sleep(0.3)
        return await original(*args)
    monkeypatch.setattr(challenges, "active_share", paused)
    async with engine_share(app, "reads", players=2) as s:
        for c, _ in s.players:
            assert (await c.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).status_code == 200

            async def slow_read():
                SLOW_READ.set(True)
                return await c.get(s.base + "/line")
            read = asyncio.create_task(slow_read())
            await asyncio.sleep(0.1)
            assert (await c.post(s.base + "/line/finish", json={"step": 1})).status_code == 200
            r = await read
            # Before the snapshot fix this returned an empty line, as if progress had been reset.
            assert r.status_code == 200 and len(r.json()["moves"]) == 2, r.json()
            assert (await c.get(s.base + "/line")).json() == {"finished": True}


@pytest.mark.asyncio
async def test_progress_lifecycle_never_reopens_an_active_challenge(app, monkeypatch):
    fake_engine(monkeypatch)
    async with engine_share(app, "life", players=2) as s:
        (b, _), (c, _) = s.players
        state = (await b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).json()
        async with app.state.sessions() as db:
            await db.execute(update(LineProgress).where(LineProgress.challenge_id == s.cid)
                             .values(updated_at=now() - timedelta(days=400)))
            await db.commit()
        await challenges.cleanup_progress(app.state.sessions)
        # Very old progress on a playable challenge stays, with no way to restart it.
        assert (await b.get(s.base + "/line")).json() == state
        assert (await b.post(s.base + "/line", json={"step": 0, "uci": "d2d4"})).status_code == 409
        assert (await c.post(s.base + "/line", json={"step": 0, "uci": "d2d4"})).status_code == 200
        # Once expired, nothing can be played, so the unfinished lines are removed.
        async with app.state.sessions() as db:
            await db.execute(update(Challenge).where(Challenge.id == s.cid).values(expires_at=now() - timedelta(seconds=1)))
            await db.commit()
        assert await challenges.cleanup_progress(app.state.sessions) >= 2
        assert (await counts(app, s.cid))[0] == 0
        assert (await b.get(s.base + "/line")).status_code == 410
        assert (await b.post(s.base + "/line", json={"step": 0, "uci": "d2d4"})).status_code == 410


@pytest.mark.asyncio
async def test_profiles_are_recorded_and_historical_defenses_survive(app, monkeypatch):
    calls = []
    fake_engine(monkeypatch, calls=calls)
    async with engine_share(app, "prof", players=2) as s:
        (b, _), (c, _) = s.players
        health = app.state.engine
        old = health.profile_id
        first = (await b.post(s.base + "/line", json={"step": 0, "uci": "a2a3"})).json()
        done = await b.post(s.base + "/line/finish", json={"step": 1})
        async with app.state.sessions() as db:
            attempt = await db.scalar(select(Attempt).where(Attempt.challenge_id == s.cid))
        assert attempt.engine_profile_id == old and attempt.played_line[0]["profile"] == old
        assert done.json()["share"]["replies"][0]["line"][0]["v"] == line_engine.GRADING_VERSION
        # A new engine profile (say, an upgraded pin) regrades with fresh same-root
        # searches but must keep the stored defense, even if it would now differ.
        health.profile_id = await ensure_profile(app.state.sessions, "Stockfish next", health.search())
        fake_engine(monkeypatch, calls=calls, pick=lambda board: sorted(board.legal_moves, key=lambda m: m.uci())[-1])
        second = (await c.post(s.base + "/line", json={"step": 0, "uci": "a2a3"})).json()
        assert second == first
        assert calls[-1].best and not calls[-1].defense
        async with app.state.sessions() as db:
            node = await line_engine.defense_node(db, s.cid, line_engine.replay(chess.STARTING_FEN, ["a2a3"]).fen())
            profiles = set((await db.scalars(select(ChallengeMoveEval.profile_id).where(ChallengeMoveEval.challenge_id == s.cid))).all())
        assert node.profile_id == old and profiles == {old, health.profile_id}


@pytest.mark.asyncio
async def test_simulated_mixed_load(app, monkeypatch):
    fake_engine(monkeypatch, delay=0.5)
    monkeypatch.setattr(app.state.config, "max_inflight", 60)
    async with engine_share(app, "load", players=6) as s:
        health = app.state.engine
        hold = asyncio.Event()

        async def background():
            async with health.budget.background():
                await hold.wait()
        scan = asyncio.create_task(background())
        await asyncio.sleep(0.01)

        async def write(c):
            started = time.monotonic()
            await cmd(c, "preferences", discussions=False)
            return time.monotonic() - started
        writers = [c for c, _ in s.players] + [s.owner]
        turns = [c.post(s.base + "/line", json={"step": 0, "uci": "e2e4"}) for c, _ in s.players]
        results = await asyncio.gather(*turns, *(write(writers[i % len(writers)]) for i in range(20)))
        responses, timings = results[:6], results[6:]
        assert max(timings) < 1.0, timings
        busy = [r for r in responses if r.status_code == 503]
        assert all(r.json()["detail"]["code"] == "ENGINE_BUSY" for r in busy)
        assert len(busy) == health.budget.rejected and len(responses) - len(busy) >= 1
        assert health.budget.peak <= app.state.config.engine_slots
        hold.set()
        await scan
        for (c, _), r in zip(s.players, responses):
            if r.status_code == 503:
                assert (await c.post(s.base + "/line", json={"step": 0, "uci": "e2e4"})).status_code == 200
        lines = [(await c.get(s.base + "/line")).json()["moves"] for c, _ in s.players]
        assert all(line == lines[0] for line in lines)
        assert health.budget.active == 0
