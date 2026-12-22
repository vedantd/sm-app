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
        move = chess.Move.from_uci("f7f8" if color else "f2f1")
        alternatives = [m for m in board.legal_moves if m != move]
        line = {"pv": [move], "score": chess.engine.PovScore(chess.engine.Mate(1), color)}
        actual = {"pv": [alternatives[0]], "score": chess.engine.PovScore(chess.engine.Cp(0), color)}
        assert describe(board, move, [line], line)["tag"] == "foundMate"
        missed = describe(board, alternatives[0], [line], actual)
        assert missed["tag"] == "missedMate" and missed["best"] > missed["played"]
        assert "Q" not in missed["question"]


@pytest.mark.asyncio
async def test_real_stockfish_confirmed_mate():
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not os.path.isfile(binary):
        pytest.skip("Stockfish binary required (installed in backend CI and Docker)")
    parsed = parse_game(MATE_PGN, "alice")
    result = await scan_game(binary, parsed["replay_pgn"], "w")
    assert len(result) == 1 and result[0]["index"] == 0
    assert result[0]["tag"] == "foundMate"
    assert result[0]["playedSan"] == "Qf8#"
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
        async def scan(path, pgn, side, **_):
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
        assert (await a.get("/api/v1/moments")).json() == {"ready": True, "moments": []}
        # On a version upgrade, the old scan is hidden, but becomes a
        # priority claim even with a normal six-hour sync scheduled.
        version = moments.VERSION
        monkeypatch.setattr(moments, "VERSION", version + 1)
        assert (await a.get("/api/v1/moments")).json() == {"ready": False, "moments": []}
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
        assert (await a.get("/api/v1/moments")).json() == {"ready": True, "moments": []}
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
        assert (await a.get("/api/v1/moments")).json() == {"ready": True, "moments": []}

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
