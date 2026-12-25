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


def recent_response(data):
    return {k: data[k] for k in ("ready", "moments", "scanProgress")}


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
        assert missed is None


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
        assert recent_response((await a.get("/api/v1/moments")).json()) == {"ready": True, "moments": [], "scanProgress": {"scanned": 1, "total": 1}}
        # On a version upgrade, the old scan is hidden, but becomes a
        # priority claim even with a normal six-hour sync scheduled.
        version = moments.VERSION
        monkeypatch.setattr(moments, "VERSION", version + 1)
        assert recent_response((await a.get("/api/v1/moments")).json()) == {"ready": False, "moments": [], "scanProgress": {"scanned": 0, "total": 1}}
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
        assert recent_response((await a.get("/api/v1/moments")).json()) == {"ready": True, "moments": [], "scanProgress": {"scanned": 1, "total": 1}}
        async with app.state.sessions() as db:
            scan_row = await db.get(GameMomentScan, uuid.UUID(gid))
            assert scan_row.version == version + 1
            assert scan_row.suggestions[0]["dismissed"] is True

        # Cached games remain scannable even if the latest provider page is empty.
        # Catch-up must not cause repeated early claims.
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
        # A subsequent refresh does not redo the cached game.
        monkeypatch.setattr(moments, "chesscom_import", fetch)
        await moments.refresh_handle(app.state.sessions, app.state.config, await due(), app.state.engine)
        assert calls == ["w", "w", "w"]
        assert recent_response((await a.get("/api/v1/moments")).json()) == {"ready": True, "moments": [], "scanProgress": {"scanned": 1, "total": 1}}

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
    saved = [{"index": 2, "impact": 90, "tag": "onlyMove", "dismissed": True}, {"index": 4, "impact": 80, "tag": "onlyMove"}]
    absent = moments.carry_dismissals(saved, [{"index": 6, "impact": 99, "tag": "onlyMove"}])
    assert moments.visible_suggestions(absent) == [{"index": 6, "impact": 99, "tag": "onlyMove"}]
    returned = moments.carry_dismissals(absent, [{"index": 2, "impact": 95, "tag": "onlyMove"}, {"index": 4, "impact": 60, "tag": "onlyMove"}])
    assert returned[0] == {"index": 2, "impact": 95, "tag": "onlyMove", "dismissed": True}
    assert moments.visible_suggestions(returned) == [{"index": 4, "impact": 60, "tag": "onlyMove"}]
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
            assert now()+timedelta(minutes=55) < handle.moment_sync_after <= now()+moments.SYNC_INTERVAL
            # A stronger older highlight should outrank recent games, even
            # when three or more recent games already qualify.
            old = Game(owner_id=uid, provider="chesscom", imported_for="alice",
                       **{**rows[0], "external_key": "old:"+suffix,
                          "finished_at": now()-timedelta(days=90)})
            db.add(old)
            await db.flush()
            db.add(GameMomentScan(game_id=old.id, version=moments.VERSION,
                                  scanned_at=now(), suggestions=[candidate(2, 999)]))
            old_id = str(old.id)
            await db.commit()
        items = (await a.get("/api/v1/moments")).json()["moments"]
        assert len(items) == 5 and items[0]["gameId"] == old_id
        # The Home API still returns at most five distinct games.
        async with app.state.sessions() as db:
            records = (await db.execute(select(GameMomentScan).join(Game)
                       .where(Game.owner_id == uid, Game.id != uuid.UUID(old_id)))).scalars().all()
            for rec in records:
                if not rec.suggestions:
                    rec.suggestions = [candidate(2, 70)]
            await db.commit()
        items = (await a.get("/api/v1/moments")).json()["moments"]
        assert len(items) == len({item["gameId"] for item in items}) == 5
        assert items[0]["gameId"] == old_id


@pytest.mark.asyncio
async def test_progressive_archive_resume_history_and_priority(app, monkeypatch):
    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a, client(app) as b:
        uid = uuid.UUID(await login(a, "prog_" + suffix, "prog_" + suffix))
        other = uuid.UUID(await login(b, "fresh_" + suffix, "fresh_" + suffix))
        await a.patch("/api/v1/me", json={"chesscom":"alice"})
        await force_engine(app)
        parsed = parse_game(MATE_PGN, "alice")
        start = now()
        total = 120
        pages = [{**parsed, "raw_pgn": MATE_PGN, "source_verified": True,
                  "external_key": f"prog:{suffix}:{i}", "finished_at": start-timedelta(minutes=i)}
                 for i in range(total)]
        fetches = []
        scans = []

        async def fetch(username, agent, limit, before=None):
            assert username == "alice"
            offset = int(before or 0)
            fetches.append((offset, limit))
            end = min(total, offset + limit)
            return pages[offset:end], [], end if end < total else None

        # Cursor values model provider timestamps decreasing into the archive.
        async def timestamp_fetch(username, agent, limit, before=None):
            offset = total-before if before is not None else 0
            data, checked, cursor = await fetch(username, agent, limit, offset)
            return data, checked, total-cursor if cursor is not None else None

        async def scan(*args, **kwargs):
            i = len(scans)
            scans.append(i)
            return [{"index":0,"tag":"foundMate","impact":99,"fen":chess.Board().fen(),
                     "side":"w","moveNumber":1,"question":"Find the move."}] if i in (21, 32, 45, 110) else []

        monkeypatch.setattr(moments, "chesscom_import", timestamp_fetch)
        monkeypatch.setattr(moments, "scan_game", scan)
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid)
                     .values(moment_sync_after=now()+timedelta(days=1), moment_sync_version=moments.VERSION))
            await db.commit()

        async def next_batch():
            async with app.state.sessions() as db:
                await db.execute(update(ChessHandle).where(ChessHandle.user_id == uid).values(moment_sync_after=None))
                await db.commit()
            claim = await moments.claim_handle(app.state.sessions)
            assert claim and claim[0] == uid
            await moments.refresh_handle(app.state.sessions, app.state.config, claim, app.state.engine)

        for _ in range(5):
            await next_batch()
        data = (await a.get("/api/v1/moments")).json()
        assert data["moments"] == [] and data["discovery"]["phase"] == "adaptive"
        assert data["discovery"]["empty"] == 20
        assert fetches == [(0,20)]  # no provider I/O per scan batch
        await next_batch()
        data = (await a.get("/api/v1/moments")).json()
        assert data["moments"][0]["historical"] and data["discovery"]["scanned"] == 24
        assert fetches == [(0,20),(20,20)]
        # Re-enter from the durable DB state on every claim. No repeated scans.
        for _ in range(9):
            await next_batch()
        assert len(scans) == 60
        data = (await a.get("/api/v1/moments")).json()
        assert data["discovery"]["phase"] == "history"
        assert len(data["moments"]) == 3

        # Newly linked users beat due low-priority history.
        await b.patch("/api/v1/me", json={"chesscom":"bob"})
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id == uid).values(moment_sync_after=None))
            await db.commit()
        fresh = await moments.claim_handle(app.state.sessions)
        assert fresh and fresh[0] == other
        # Expire / postpone this test user without provider I/O.
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id == other)
                     .values(moment_sync_after=now()+timedelta(days=1), moment_lease_until=None))
            await db.commit()

        app.state.config.moment_history_enabled = False
        await next_batch()
        assert len(scans) == 60
        assert (await a.get("/api/v1/moments")).json()["discovery"]["phase"] == "paused"
        app.state.config.moment_history_enabled = True
        for _ in range(16):
            await next_batch()
        assert len(scans) == total
        data = (await a.get("/api/v1/moments", params={"scope":"history"})).json()
        assert data["discovery"]["phase"] == "complete"
        assert data["discovery"]["target"] == total
        assert len(data["moments"]) == len(data["games"]) == 4
        assert all("pgn" not in game for game in data["games"])
        assert fetches == [(0,20),(20,20),(40,20),(60,50),(110,50)]
        historical = next(m for m in data["moments"] if m["finishedAt"] < int((start-timedelta(minutes=100)).timestamp()*1000))
        assert (await a.get("/api/v1/moments", params={"gameId":historical["gameId"]})).json()["moments"]
        assert (await b.get("/api/v1/moments", params={"gameId":historical["gameId"]})).json()["moments"] == []
        assert (await a.post("/api/v1/moments/dismiss",json={"gameId":historical["gameId"],"index":0})).status_code == 204
        assert len((await a.get("/api/v1/moments",params={"scope":"history"})).json()["moments"]) == 3


@pytest.mark.asyncio
async def test_signup_burst_claims_recent_before_history_and_two_providers_are_serialized(app):
    """500 newly linked owners, one due history job. No provider/engine load."""
    import asyncio
    from app.models import User, Session
    from sqlalchemy import delete
    start = now()
    ids = [uuid.uuid4() for _ in range(501)]
    history_id = ids[-1]
    # Direct fixture creation avoids rate-limit side effects of 500 OAuth flows.
    async with app.state.sessions() as db:
        await db.execute(update(ChessHandle).values(moment_sync_after=start+timedelta(days=1),
                           moment_sync_version=moments.VERSION, moment_lease_until=None))
        suffix = uuid.uuid4().hex[:6]
        db.add_all(User(id=uid, handle=f"burst_{suffix}_{i}") for i, uid in enumerate(ids))
        await db.flush()
        db.add_all(Session(user_id=uid, token_hash=uuid.uuid4().hex,
                           auth_at=start, last_seen_at=start, expires_at=start+timedelta(days=1))
                   for uid in ids)
        db.add_all(ChessHandle(user_id=uid, provider="chesscom", username="alice",
                                moment_sync_after=start-timedelta(minutes=1),
                                moment_sync_version=moments.VERSION,
                                moment_fetch_after=start+timedelta(hours=6) if uid == history_id else None,
                                moment_priority=2 if uid == history_id else 0)
                   for uid in ids)
        # Even if the first owner has both providers due, never hold two leases.
        db.add(ChessHandle(user_id=ids[0],provider="lichess",username="alice",
                           moment_sync_after=start-timedelta(minutes=2),moment_sync_version=moments.VERSION))
        await db.commit()
    try:
        claimed = []
        for _ in range(250):
            batch = await asyncio.gather(moments.claim_handle(app.state.sessions),
                                         moments.claim_handle(app.state.sessions))
            assert all(c is not None and c[0] != history_id for c in batch)
            assert batch[0][0] != batch[1][0]
            claimed.extend(batch)
        assert len({c[0] for c in claimed}) == 500
        history = await moments.claim_handle(app.state.sessions)
        assert history and history[0] == history_id
        assert await moments.claim_handle(app.state.sessions) is None
        # Crash recovery: expired lease becomes due; sibling is now eligible.
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id == ids[0],
                                 ChessHandle.provider == "lichess").values(
                                 moment_sync_after=start-timedelta(seconds=1),moment_lease_until=start-timedelta(seconds=1)))
            await db.commit()
        recovered = await moments.claim_handle(app.state.sessions)
        assert recovered and recovered[0] == ids[0]
        assert recovered[3] != next(c[3] for c in claimed if c[0] == ids[0])
    finally:
        async with app.state.sessions() as db:
            await db.execute(delete(User).where(User.id.in_(ids)))
            await db.commit()


@pytest.mark.asyncio
async def test_home_and_history_share_global_rank_and_never_recommend_losses(app):
    """Reproduce the mismatch: three recent picks, a stronger older win, and cached losses."""
    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a:
        uid = uuid.UUID(await login(a, "rank_" + suffix, "rank_" + suffix))
        await a.patch("/api/v1/me", json={"chesscom": "alice"})
        ids = []
        start = now()
        async with app.state.sessions() as db:
            for i in range(25):
                side = "b" if i in (5, 22) else "w"
                result = "0-1" if i in (0, 22) else "1/2-1/2" if i == 2 else "1-0"
                white, black = ("alice", "bob") if side == "w" else ("bob", "alice")
                pgn = f'[White "{white}"]\n[Black "{black}"]\n[Result "{result}"]\n\n1. e4 e5 2. Nf3 Nc6 {result}'
                game = Game(owner_id=uid, provider="chesscom", imported_for="alice",
                            raw_pgn=pgn, external_key=f"rank:{suffix}:{i}", source_verified=True,
                            finished_at=start-timedelta(minutes=i), **parse_game(pgn, "alice"))
                db.add(game)
                await db.flush()
                ids.append(str(game.id))
                if i == 5:  # unscanned black-side loss: no background engine job needed
                    continue
                impact = {0: 999, 1: 50, 2: 60, 3: 70, 4: 999, 6: 999, 22: 95}.get(i)
                db.add(GameMomentScan(game_id=game.id, version=6 if i in (1, 4, 7) else moments.VERSION, scanned_at=start,
                    suggestions=[{"index": 1 if side == "b" else 0, "impact": impact,
                                  "tag":"missedMate" if i in (4, 6) else "sacrifice", "side":side, "fen":chess.Board().fen(),
                                  "moveNumber":1, "playedSan":"e5" if side == "b" else "e4",
                                  "reason":"Fixture", "question":"Find the move.", "note":""}] if impact else []))
            handle = await db.scalar(select(ChessHandle).where(ChessHandle.user_id == uid))
            handle.moment_archive_done = True
            await db.commit()

        home = (await a.get("/api/v1/moments")).json()
        history = (await a.get("/api/v1/moments", params={"scope":"history"})).json()
        expected = [ids[i] for i in (22, 3, 2, 1)]
        assert [m["gameId"] for m in home["moments"]] == expected
        assert [m["gameId"] for m in history["moments"]] == expected
        assert home["moments"][0]["historical"]
        assert home["moments"][0]["outcome"] == "win"
        assert home["moments"][2]["outcome"] == "draw"
        assert home["scanProgress"] == {"scanned":19,"total":20}
        assert history["discovery"]["excludedResult"] == 2
        assert history["discovery"]["scanned"] == 24
        assert history["discovery"]["stale"] == 1
        assert history["discovery"]["phase"] == "recent"
        for i in (0, 4, 5, 6):
            assert not (await a.get("/api/v1/moments", params={"gameId":ids[i]})).json()["moments"]
        library = (await a.get("/api/v1/games")).json()["games"]
        assert {ids[0], ids[5]} <= {g["id"] for g in library}

        async with app.state.sessions() as db:
            games, _, _, window = await moments.discovery_state(db, uid, app.state.config)
            assert moments.pending_for(games, window, "chesscom") == [uuid.UUID(ids[4])]


@pytest.mark.asyncio
async def test_connect_second_provider_after_full_history_reserves_recent_window(app, monkeypatch):
    """A stale-date second provider must be scanned even if the other provider fills the cap."""
    suffix = uuid.uuid4().hex[:7]
    monkeypatch.setattr(app.state.config, "moment_history_limit", 100)
    monkeypatch.setattr(app.state.config, "moment_history_enabled", False)
    async with client(app) as a:
        uid = uuid.UUID(await login(a, "both_" + suffix, "both_" + suffix))
        assert (await a.patch("/api/v1/me", json={"chesscom": "alice"})).status_code == 200
        parsed = parse_game(MATE_PGN, "alice")
        start = now()
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid).values(
                moment_sync_after=start+timedelta(days=1), moment_lease_until=None,
                moment_sync_version=moments.VERSION))
            for i in range(100):
                game = Game(owner_id=uid, provider="chesscom", imported_for="alice",
                            raw_pgn=MATE_PGN, external_key=f"both:{suffix}:{i}", source_verified=True,
                            finished_at=start-timedelta(minutes=i), **parsed)
                db.add(game)
                await db.flush()
                db.add(GameMomentScan(game_id=game.id, version=moments.VERSION, scanned_at=start,
                    suggestions=[]))
            first=await db.get(ChessHandle,(uid,"chesscom"))
            first.moment_archive_done=True
            first.moment_fetch_after=first.moment_sync_after=start+timedelta(hours=6)
            first.moment_priority=3
            first.moment_sync_version=moments.VERSION
            await db.commit()
        assert (await a.patch("/api/v1/me",json={"lichess":"alice"})).status_code==200
        async def fetch(username, agent, limit):
            assert username=="alice" and limit==20
            return ([{**parsed,"raw_pgn":MATE_PGN,"source_verified":True,"finished_at":start-timedelta(days=365),
                      "canonical_url":"https://lichess.org/Abcdef12","external_key":"Abcdef12"}],[],None)
        calls=[]
        async def scan(path,pgn,side,**options):
            calls.append(side)
            return [{"index":0,"tag":"foundMate","impact":90,"fen":chess.Board("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1").fen(),
                     "side":side,"moveNumber":1,"question":"Find the move.","note":"","reason":"Fixture",
                     "best":9999,"played":9999,"bestSan":"Qf8#","playedSan":"Qf8#"}]
        monkeypatch.setattr(moments,"lichess_import",fetch)
        monkeypatch.setattr(moments,"scan_game",scan)
        await force_engine(app)
        claim=await moments.claim_handle(app.state.sessions)
        assert claim[:3]==(uid,"lichess","alice")
        await moments.refresh_handle(app.state.sessions,app.state.config,claim,app.state.engine)
        assert calls==["w"]
        data=(await a.get("/api/v1/moments")).json()
        assert data["moments"][0]["provider"]=="lichess"
        assert not data["moments"][0]["historical"]
        assert data["discovery"]["imported"]==100
        assert {p["provider"]:p["recentChecked"] for p in data["providers"]}=={"chesscom":20,"lichess":1}
        assert (await a.patch("/api/v1/me",json={"lichess":None})).status_code==200
        after=(await a.get("/api/v1/moments")).json()
        assert not after["moments"]
        assert [p["provider"] for p in after["providers"]]==["chesscom"]


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["chesscom", "lichess"])
async def test_first_connection_imports_before_engine_and_seeds_discovery(app, monkeypatch, provider):
    from app import games as game_api
    from app.errors import fail

    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a:
        uid = uuid.UUID(await login(a, "first_" + suffix, "first_" + suffix))
        calls = []
        async def fetch(username, agent, limit, *args):
            calls.append(username)
            if username == "bad_name":
                fail(404, "PROVIDER_PLAYER_NOT_FOUND")
            if username == "empty_name":
                return [], [], None
            return ([{**parse_game(MATE_PGN, "alice"), "raw_pgn": MATE_PGN,
                      "source_verified": True, "finished_at": now(),
                      "canonical_url": "https://www.chess.com/game/live/24680",
                      "external_key": "first:24680"}], [], None)
        monkeypatch.setattr(game_api, provider + "_import", fetch)
        body = {"mode": "player", "provider": provider, "saveShortcut": True}
        assert (await a.post("/api/v1/games/import", json={**body, "username": "bad_name"})).status_code == 404
        async with app.state.sessions() as db:
            assert await db.get(ChessHandle, (uid, provider)) is None
        response = await a.post("/api/v1/games/import", json={**body, "username": "alice"})
        assert response.status_code == 200, response.text
        assert response.json()["linked"] and len(response.json()["games"]) == 1
        assert len((await a.get("/api/v1/games")).json()["games"]) == 1
        async with app.state.sessions() as db:
            handle = await db.get(ChessHandle, (uid, provider))
            assert handle.username == "alice"
            assert handle.moment_sync_version == moments.VERSION
            assert handle.moment_fetch_after > now() and handle.moment_archive_done
            assert handle.moment_sync_after <= now()
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid)
                             .values(moment_sync_after=now()+timedelta(days=1), moment_sync_version=moments.VERSION))
            await db.commit()
        progress = (await a.get("/api/v1/moments")).json()
        assert progress["discovery"]["imported"] == 1
        assert progress["scanProgress"] == {"scanned": 0, "total": 1}

        scans = []
        async def scan(path, pgn, side, **options):
            scans.append(side)
            return []
        monkeypatch.setattr(moments, provider + "_import", fetch)
        monkeypatch.setattr(moments, "scan_game", scan)
        await force_engine(app)
        claim = await moments.claim_handle(app.state.sessions)
        assert claim and claim[0] == uid
        await moments.refresh_handle(app.state.sessions, app.state.config, claim, app.state.engine)
        assert scans == ["w"] and calls == ["bad_name", "alice"]
        assert (await a.get("/api/v1/moments")).json()["scanProgress"] == {"scanned": 1, "total": 1}

    async with client(app) as b:
        empty_uid = uuid.UUID(await login(b, "empty_" + suffix, "empty_" + suffix))
        response = await b.post("/api/v1/games/import", json={**body, "username": "empty_name"})
        assert response.status_code == 200 and response.json()["linked"]
        assert response.json()["games"] == []
        async with app.state.sessions() as db:
            handle = await db.get(ChessHandle, (empty_uid, provider))
            assert handle.username == "empty_name" and handle.moment_archive_done
        progress = (await b.get("/api/v1/moments")).json()
        assert progress["discovery"]["phase"] in {"complete", "paused"}
        assert progress["discovery"]["imported"] == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("manual", [False, True])
async def test_new_games_after_completed_history_on_both_providers(app, monkeypatch, manual):
    """Initial discovery is complete. Fresh imports must wake both accounts,
    prioritize the new win, preserve old scans and never re-fetch needlessly."""
    from app import games as game_api
    from app.models import Session

    suffix = uuid.uuid4().hex[:7]
    monkeypatch.setattr(app.state.config, "moment_history_enabled", False)
    async with client(app) as a:
        uid = uuid.UUID(await login(a, "fresh_" + suffix, "fresh_" + suffix))
        assert (await a.patch("/api/v1/me", json={"chesscom": "alice", "lichess": "alice"})).status_code == 200
        start = now()
        parsed = parse_game(MATE_PGN, "alice")
        def row(provider, label, at):
            return {**parsed, "raw_pgn": MATE_PGN, "external_key": f"{provider}:{suffix}:{label}",
                    "source_verified": True, "finished_at": at,
                    "canonical_url": None}
        old = {p: row(p, "old", start-timedelta(days=30)) for p in ("chesscom", "lichess")}
        new = {p: row(p, "new", start-timedelta(minutes=1 if p=="chesscom" else 2))
               for p in ("chesscom", "lichess")}
        async with app.state.sessions() as db:
            # Isolate claims from the rest of the integration suite.
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid).values(
                moment_sync_after=start+timedelta(days=1), moment_sync_version=moments.VERSION, moment_lease_until=None))
            for provider in old:
                game = Game(owner_id=uid, provider=provider, imported_for="alice", **old[provider])
                db.add(game)
                await db.flush()
                db.add(GameMomentScan(game_id=game.id, version=moments.VERSION, scanned_at=start, suggestions=[]))
                h = await db.get(ChessHandle, (uid, provider))
                h.moment_sync_version = moments.VERSION
                h.moment_archive_done = True
                h.moment_priority = 3
                h.moment_fetch_after = h.moment_sync_after = start + (
                    timedelta(hours=6) if manual else -timedelta(seconds=1))
            # Even a user who hasn't opened SameMove today gets the fast
            # cadence when the provider returns freshly played games.
            if not manual:
                await db.execute(update(Session).where(Session.user_id == uid).values(last_seen_at=start-timedelta(days=2)))
            await db.commit()

        calls = []
        def provider_fetch(provider):
            async def fetch(username, agent, limit, *args, **kwargs):
                assert username == "alice" and limit == 20
                assert not kwargs.get("before")
                calls.append(provider)
                return [new[provider], old[provider]], [], int((start-timedelta(days=31)).timestamp()*1000)
            return fetch
        for p in old:
            monkeypatch.setattr(moments, p+"_import", provider_fetch(p))
            monkeypatch.setattr(game_api, p+"_import", provider_fetch(p))

        scans = []
        async def scan(path, pgn, side, **options):
            scans.append(side)
            return [{"index": 0, "tag": "foundMate", "impact": 90,
                     "fen": chess.Board().fen(), "side": side, "moveNumber": 1,
                     "playedSan": "Qf8#", "reason": "Fixture", "question": "Find the move."}]
        monkeypatch.setattr(moments, "scan_game", scan)
        await force_engine(app)

        if manual:
            assert await moments.claim_handle(app.state.sessions) is None
            for p in old:
                response = await a.post("/api/v1/games/import", json={
                    "mode":"player", "provider":p, "username":"alice", "saveShortcut":True})
                assert response.status_code == 200
            async with app.state.sessions() as db:
                for p in old:
                    h = await db.get(ChessHandle, (uid,p))
                    assert h.moment_sync_after <= now() and h.moment_priority == 0
                    assert h.moment_fetch_after > now() and h.moment_archive_done

        claimed = set()
        for _ in range(2):
            claim = await moments.claim_handle(app.state.sessions)
            assert claim and claim[0] == uid
            claimed.add(claim[1])
            await moments.refresh_handle(app.state.sessions, app.state.config, claim, app.state.engine)
        assert claimed == {"chesscom","lichess"}
        assert sorted(calls) == ["chesscom","lichess"]  # no duplicate provider calls after manual import
        assert scans == ["w","w"]
        assert await moments.claim_handle(app.state.sessions) is None
        async with app.state.sessions() as db:
            for p in old:
                h = await db.get(ChessHandle, (uid,p))
                assert now()+timedelta(minutes=55) < h.moment_fetch_after <= now()+moments.SYNC_INTERVAL
                assert h.moment_archive_done and h.moment_archive_before is None
                assert h.moment_lease_until is None
                assert abs((h.moment_sync_after-h.moment_fetch_after).total_seconds()) < 1
            records = (await db.scalars(select(Game).where(Game.owner_id == uid))).all()
            assert len(records) == 4
            for g in records:
                cached = await db.get(GameMomentScan,g.id)
                assert cached and bool(cached.suggestions) == g.external_key.endswith(":new")
        result = (await a.get("/api/v1/moments",params={"scope":"history"})).json()
        assert {m["provider"] for m in result["moments"]} == set(old)
        assert result["scanProgress"] == {"scanned":4,"total":4}
        assert [m["finishedAt"] for m in result["moments"]] == [
            int(new[p]["finished_at"].timestamp()*1000) for p in ("chesscom","lichess")]


@pytest.mark.asyncio
async def test_import_does_not_steal_running_discovery_lease(app, monkeypatch):
    from app import games as game_api

    suffix=uuid.uuid4().hex[:7]
    async with client(app) as a:
        uid=uuid.UUID(await login(a,"lease_"+suffix,"lease_"+suffix))
        await a.patch("/api/v1/me", json={"chesscom":"alice"})
        async with app.state.sessions() as db:
            await db.execute(update(ChessHandle).where(ChessHandle.user_id != uid).values(
                moment_sync_after=now()+timedelta(days=1),moment_sync_version=moments.VERSION,moment_lease_until=None))
            await db.commit()
        claim=await moments.claim_handle(app.state.sessions)
        assert claim and claim[0]==uid
        async def fetch(*args):
            return [],[],None
        monkeypatch.setattr(game_api,"chesscom_import",fetch)
        assert (await a.post("/api/v1/games/import",json={
            "mode":"player","provider":"chesscom","username":"alice","saveShortcut":True})).status_code==200
        async with app.state.sessions() as db:
            h=await db.get(ChessHandle,(uid,"chesscom"))
            assert h.moment_sync_after == h.moment_lease_until == claim[3]
            assert h.moment_fetch_after is None
