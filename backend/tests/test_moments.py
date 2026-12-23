"""Actual engine fixture plus PostgreSQL schedule, ownership and privacy contracts."""
from datetime import timedelta
import os
import uuid

import chess
import chess.engine
import pytest
from sqlalchemy import select, update

from app import moments
from app.auth import now, safe_next
from app.chess_logic import parse_game
from app.models import ChessHandle, GameMomentScan, Game
from app.moment_engine import scan_game, describe
from test_core import app, client, force_engine, login

MATE_PGN = '''[White "alice"]
[Black "bob"]
[Result "1-0"]
[SetUp "1"]
[FEN "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1"]

1. Qf8# 1-0'''


def test_picker_auth_continuation():
    assert safe_next("/create/moment/abc?ply=6") == "/create/moment/abc?ply=6"
    assert safe_next("/create/moment/abc?ply=9999") == "/create/moment/abc"
    assert safe_next("/inbox?ply=6") == "/inbox"


def test_mover_relative_mate_and_different_move():
    for color in (chess.WHITE, chess.BLACK):
        board = chess.Board("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1")
        if color == chess.BLACK:
            board = board.mirror()
        move = chess.Move.from_uci("f7e7" if color else "f2e2")
        alternatives = [m for m in board.legal_moves if m != move]
        line = {"pv": [move], "score": chess.engine.PovScore(chess.engine.Mate(2), color)}
        actual = {"pv": [alternatives[0]], "score": chess.engine.PovScore(chess.engine.Cp(0), color)}
        assert describe(board, move, [line], line)["tag"] == "foundMate"
        missed = describe(board, alternatives[0], [line], actual)
        assert missed["tag"] == "missedMate" and missed["best"] > missed["played"]
        assert "Q" not in missed["question"]


@pytest.mark.asyncio
async def test_real_stockfish_ignores_simple_mate_in_one():
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not os.path.isfile(binary):
        pytest.skip("Stockfish binary required (installed in backend CI and Docker)")
    parsed = parse_game(MATE_PGN, "alice")
    result = await scan_game(binary, parsed["replay_pgn"], "w")
    assert result == []
    assert await scan_game(binary, parsed["replay_pgn"], "b") == []


@pytest.mark.asyncio
async def test_background_moments_owner_scope_and_lifecycle(app, monkeypatch):
    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a, client(app) as b, client(app) as guest:
        uid = uuid.UUID(await login(a, "momenta_" + suffix, "ma_" + suffix))
        await login(b, "momentb_" + suffix, "mb_" + suffix)
        assert (await a.patch("/api/v1/me", json={"chesscom": "alice"})).status_code == 200
        async def fetch(username, agent, limit):
            assert username == "alice" and limit == moments.RECENT_GAMES
            return ([{**parse_game(MATE_PGN, "alice"), "raw_pgn": MATE_PGN,
                       "source_verified": True, "finished_at": now(),
                       "canonical_url": "https://www.chess.com/game/live/24680", "external_key": "live:24680"}], [], None)

        calls = []
        async def scan(path, pgn, side, **options):
            assert options["raw_pgn"] == MATE_PGN
            assert pgn == parse_game(MATE_PGN, "alice")["replay_pgn"]
            calls.append(side)
            return [{"index": 0, "tag": "foundMate", "impact": 90, "reason": "A mate in one.",
                     "fen": chess.Board("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1").fen(),
                     "side": side, "moveNumber": 1, "question": "Find mate.", "note": "I played Qf8#.",
                     "best": 9999, "played": 9999, "bestSan": "Qf8#", "playedSan": "Qf8#"}]
        monkeypatch.setattr(moments, "chesscom_import", fetch)
        monkeypatch.setattr(moments, "scan_game", scan)
        await force_engine(app)
        # Isolate this test from other test users with due handles.
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid).values(moment_sync_after=now()+timedelta(days=1)))
            await db.commit()
        claim = await moments.claim_handle(app.state.sessions)
        assert claim and claim[0] == uid
        assert await moments.claim_handle(app.state.sessions) is None
        await moments.refresh_handle(app.state.sessions, app.state.config, claim, app.state.engine)
        assert calls == ["w"]
        rec = (await a.get("/api/v1/moments")).json()["moments"][0]
        gid = rec["gameId"]
        assert rec["tag"] == "foundMate" and rec["reason"]
        assert (await b.get("/api/v1/moments", params={"gameId": gid})).json() == {"ready": False, "moments": []}
        assert (await guest.get("/api/v1/moments")).status_code == 401
        assert (await b.post("/api/v1/moments/dismiss", json={"gameId": gid, "index": 0})).status_code == 404

        async def due():
            async with app.state.sessions() as db:
                await db.execute(update(ChessHandle).where(ChessHandle.user_id == uid).values(moment_sync_after=None))
                await db.commit()
            return await moments.claim_handle(app.state.sessions)

        # Reuse cached scan; no duplicate game or engine work.
        await moments.refresh_handle(app.state.sessions, app.state.config, await due(), app.state.engine)
        assert calls == ["w"]
        assert len((await a.get("/api/v1/games")).json()["games"]) == 1
        assert (await a.post("/api/v1/moments/dismiss",json={"gameId": gid, "index": 0})).status_code == 204
        assert (await a.get("/api/v1/moments")).json() == {"ready": True, "moments": [], "scanProgress": {"scanned": 1, "total": 1}}
        # On a version upgrade, the old scan is hidden, but becomes a
        # priority claim even with a normal six-hour sync scheduled.
        version = moments.VERSION
        monkeypatch.setattr(moments, "VERSION", version + 1)
        assert (await a.get("/api/v1/moments")).json() == {"ready": False, "moments": [], "scanProgress": {"scanned": 0, "total": 1}}
        # A newly linked, due account must wait behind the stale scan.
        assert (await b.patch("/api/v1/me", json={"lichess": "bob"})).status_code == 200
        catchup = await moments.claim_handle(app.state.sessions)
        assert catchup and catchup[0] == uid
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid)
                             .values(moment_sync_after=now()+timedelta(days=1)))
            await db.commit()
        assert await moments.claim_handle(app.state.sessions) is None
        await moments.refresh_handle(app.state.sessions, app.state.config, catchup, app.state.engine)
        assert calls == ["w", "w"]
        assert (await a.get("/api/v1/moments")).json() == {"ready": True, "moments": [], "scanProgress": {"scanned": 1, "total": 1}}
        async with app.state.sessions() as db:
            scan_row = await db.get(GameMomentScan, uuid.UUID(gid))
            assert scan_row.version == version + 1
            assert scan_row.suggestions[0]["dismissed"] is True

        # A stale scan could remain outside the provider's three recent
        # games. Catch-up must not cause repeated early claims.
        async def empty_fetch(*args):
            return [], [], None

        monkeypatch.setattr(moments, "VERSION", version + 2)
        monkeypatch.setattr(moments, "chesscom_import", empty_fetch)
        # A near-future reservation may be an active lease: don't steal it.
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id == uid)
                             .values(moment_sync_after=now()+moments.LEASE))
            await db.commit()
        assert await moments.claim_handle(app.state.sessions) is None
        # An ordinary future sync should be claimed early exactly once.
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id == uid)
                             .values(moment_sync_after=now()+moments.SYNC_INTERVAL))
            await db.commit()
        catchup = await moments.claim_handle(app.state.sessions)
        assert catchup and catchup[0] == uid
        await moments.refresh_handle(app.state.sessions, app.state.config, catchup, app.state.engine)
        assert await moments.claim_handle(app.state.sessions) is None
        # Due refresh can still process the old game and carry its dismissal.
        monkeypatch.setattr(moments, "chesscom_import", fetch)
        await moments.refresh_handle(app.state.sessions, app.state.config, await due(), app.state.engine)
        assert calls == ["w", "w", "w"]
        assert (await a.get("/api/v1/moments")).json() == {"ready": True, "moments": [], "scanProgress": {"scanned": 1, "total": 1}}

        # Hidden games never reappear as part of automatic sync.
        assert (await a.delete("/api/v1/games/" + gid)).status_code == 204
        await moments.refresh_handle(app.state.sessions, app.state.config, await due(), app.state.engine)
        assert (await a.get("/api/v1/games")).json()["games"] == []
        assert calls == ["w", "w", "w"]
        # Discard a result if a user unlinks or changes their handle during I/O.
        old = await due()
        assert (await a.patch("/api/v1/me",json={"chesscom": "another"})).status_code == 200
        await moments.refresh_handle(app.state.sessions, app.state.config, old, app.state.engine)
        assert (await a.get("/api/v1/moments")).json()["moments"] == []
        async with app.state.sessions() as db:
            handle = await db.get(ChessHandle, (uid, "chesscom"))
            assert handle.moment_sync_after is None
            assert handle.moment_sync_version is None
            assert (await db.get(GameMomentScan, uuid.UUID(gid))) is not None
            assert (await db.get(Game, uuid.UUID(gid))).hidden_at is not None


def test_dismissal_survives_missing_and_returning_suggestions():
    saved = [{"index": 2, "impact": 90, "dismissed": True}, {"index": 4, "impact": 80}]
    absent = moments.carry_dismissals(saved, [{"index": 6, "impact": 99}])
    assert moments.visible_suggestions(absent) == [{"index": 6, "impact": 99}]
    returned = moments.carry_dismissals(absent, [{"index": 2, "impact": 95}, {"index": 4, "impact": 60}])
    assert returned[0] == {"index": 2, "impact": 95, "dismissed": True}
    assert moments.visible_suggestions(returned) == [{"index": 4, "impact": 60}]
    assert moments.visible_suggestions(moments.carry_dismissals(saved, [])) == []


@pytest.mark.asyncio
async def test_twenty_game_backfill_is_batched_and_highlights_are_not_a_quota(app, monkeypatch):
    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a:
        uid = uuid.UUID(await login(a, "batch_" + suffix, "batch_" + suffix))
        assert (await a.patch("/api/v1/me", json={"chesscom": "alice"})).status_code == 200
        await force_engine(app)
        pgn = '''[White "alice"]
[Black "bob"]
[Result "1/2-1/2"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1/2-1/2'''
        parsed = parse_game(pgn, "alice")
        rows = [
            {**parsed, "raw_pgn": pgn, "source_verified": True,
             "external_key": f"batch:{suffix}:{i}", "finished_at": now() - timedelta(minutes=i)}
            for i in range(20)
        ]

        async def fetch(username, agent, limit):
            assert username == "alice" and limit == 20
            return rows, [], None

        calls = []

        def candidate(index, impact):
            return {"index": index, "tag": "onlyMove", "impact": impact,
                    "question": "What would you play?", "fen": chess.Board().fen(),
                    "side": "w", "moveNumber": index // 2 + 1}

        async def scan(path, pgn, side, **kwargs):
            i = len(calls)
            calls.append(i)
            # Four games with a meaningful position, sixteen with none.
            # Deliberately include a second suggestion to exercise game-level
            # deduplication of cached data.
            return [candidate(2, 90 + i), candidate(4, 80)] if i in {0, 3, 8, 15} else []

        monkeypatch.setattr(moments, "chesscom_import", fetch)
        monkeypatch.setattr(moments, "scan_game", scan)
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid)
                             .values(moment_sync_after=now()+timedelta(days=1), moment_sync_version=moments.VERSION))
            await db.commit()

        for batch in range(5):
            if batch:
                async with app.state.sessions() as db:
                    await db.execute(update(ChessHandle).where(ChessHandle.user_id == uid)
                                     .values(moment_sync_after=None))
                    await db.commit()
            claim = await moments.claim_handle(app.state.sessions)
            assert claim and claim[0] == uid
            await moments.refresh_handle(app.state.sessions, app.state.config, claim, app.state.engine)
            assert len(calls) == min(20, (batch + 1) * moments.SCAN_BATCH)
            progress = (await a.get("/api/v1/moments")).json()["scanProgress"]
            assert progress == {"scanned": len(calls), "total": 20}
            assert await moments.claim_handle(app.state.sessions) is None
            if batch == 0:
                assert len((await a.get("/api/v1/games")).json()["games"]) == 20
                async with app.state.sessions() as db:
                    handle = await db.get(ChessHandle, (uid, "chesscom"))
                    assert now() < handle.moment_sync_after <= now()+moments.BACKFILL_DELAY

        data = (await a.get("/api/v1/moments")).json()
        assert data["ready"] and len(data["moments"]) == 4
        assert len({item["gameId"] for item in data["moments"]}) == 4
        assert all(item["index"] == 2 for item in data["moments"])
        async with app.state.sessions() as db:
            handle = await db.get(ChessHandle, (uid, "chesscom"))
            assert handle.moment_sync_after > now()+timedelta(hours=5)
            # An older, high-impact scan cannot push a recent game out of
            # the window, even if there are fewer than five highlights.
            old = Game(owner_id=uid, provider="chesscom", imported_for="alice",
                       **{**rows[0], "external_key": "old:"+suffix,
                          "finished_at": now()-timedelta(days=90)})
            db.add(old)
            await db.flush()
            db.add(GameMomentScan(game_id=old.id, version=moments.VERSION,
                                  scanned_at=now(), suggestions=[candidate(2, 999)]))
            old_id = str(old.id)
            await db.commit()
        assert len((await a.get("/api/v1/moments")).json()["moments"]) == 4
        # More eligible games still never exceed a five-game shelf.
        async with app.state.sessions() as db:
            records = (await db.execute(select(GameMomentScan).join(Game)
                       .where(Game.owner_id == uid, Game.id != uuid.UUID(old_id)))).scalars().all()
            for rec in records:
                if not rec.suggestions:
                    rec.suggestions = [candidate(2, 70)]
            await db.commit()
        items = (await a.get("/api/v1/moments")).json()["moments"]
        assert len(items) == len({item["gameId"] for item in items}) == 5
        assert all(item["gameId"] != old_id for item in items)
