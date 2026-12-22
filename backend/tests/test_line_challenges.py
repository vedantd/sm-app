"""Defensive challenges: one immutable canonical line, no early solutions."""
import asyncio
import time
import uuid
from contextlib import AsyncExitStack, asynccontextmanager
from types import SimpleNamespace

import chess
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app import challenges, line_engine
from app.engine_health import GRADING_VERSION
from app.models import Attempt, ChallengeEngineNode, ChallengeMoveEval
from test_core import app, client, force_engine, login, PGN
from test_social import cmd, view


def first_legal(board):
    return next(iter(board.legal_moves))


def fake_fresh(health, needs, pick=first_legal, played_cp=-40):
    """What a search would return, with a chosen best move and defense."""
    fresh = line_engine.Fresh(health.profile_id)
    if needs.best:
        fresh.best = {"uci": pick(needs.board).uci(), "cp": 0, "mate": None}
    if needs.played or (fresh.best and fresh.best["uci"] != needs.uci):
        fresh.played = {"uci": needs.uci, "cp": played_cp, "mate": None}
    if needs.defense:
        fresh.defense = {"best": pick(needs.after).uci(), "cp": 0, "mate": None, "v": GRADING_VERSION}
    return fresh


def fake_engine(monkeypatch, delay=0.0, gate=None, started=None, pick=first_legal, calls=None):
    async def search(config, health, needs):
        if calls is not None:
            calls.append(needs)
        if started is not None:
            started.set()
        if gate is not None:
            await gate.wait()
        await asyncio.sleep(delay)
        return fake_fresh(health, needs, pick)
    monkeypatch.setattr(challenges, "analyze", search)


@asynccontextmanager
async def engine_share(app, prefix, players=1):
    """An engine challenge from the start position, shared by link and accepted by each player."""
    suffix = uuid.uuid4().hex[:6]
    async with AsyncExitStack() as stack:
        owner = await stack.enter_async_context(client(app))
        oid = await login(owner, f"{prefix}o_{suffix}", f"{prefix}o_{suffix}")
        people = []
        for i in range(players):
            c = await stack.enter_async_context(client(app))
            people.append((c, await login(c, f"{prefix}{i}_{suffix}", f"{prefix}{i}_{suffix}")))
        await force_engine(app)
        imported = await owner.post("/api/v1/games/import", json={"mode": "pgn", "provider": "pgn", "username": "alice", "pgn": PGN})
        body = {"gameId": imported.json()["games"][0]["id"], "plyIndex": 0, "challengeMode": "engine"}
        p = await owner.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "eng-" + suffix})
        assert p.status_code == 201, p.text
        cid = p.json()["id"]
        link = (await owner.post(f"/api/v1/challenges/{cid}/shares/link")).json()["shareId"]
        base = f"/api/v1/shares/{link}"
        for c, _ in people:
            assert (await c.post(base + "/accept")).status_code == 200
        yield SimpleNamespace(owner=owner, oid=oid, players=people, base=base, cid=uuid.UUID(cid), link=link,
                              suffix=suffix, game=body["gameId"])


def test_move_quality_and_progress_view():
    assert line_engine.quality(280, 240) == "strong"
    assert line_engine.quality(250, 0) == "mistake"
    assert line_engine.quality(0, 20) == "strong"
    fen = "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1"
    moves = [{"uci": "f7f8", "san": "Qf8#", "by": "player", "grade": "strong"}]
    assert line_engine.complete(fen, moves)
    assert set(line_engine.progress_view(fen, moves)["moves"][0]) == {"uci", "san", "by"}
    with pytest.raises(HTTPException):
        line_engine.intended_moves(fen, ["f7f8", "h8h7"])


@pytest.mark.asyncio
async def test_engine_search_does_not_block_other_writes(app, monkeypatch):
    searching = asyncio.Event()
    fake_engine(monkeypatch, delay=2, started=searching)
    async with engine_share(app, "slow") as s:
        b = s.players[0][0]
        turn = asyncio.create_task(b.post(s.base + "/line", json={"step": 0, "uci": "e2e4"}))
        await asyncio.wait_for(searching.wait(), 5)
        started = time.monotonic()
        await cmd(s.owner, "preferences", discussions=False)
        assert time.monotonic() - started < 1.5  # not queued behind the engine search
        result = await turn
        assert result.status_code == 200, result.text
        assert [m["by"] for m in result.json()["moves"]] == ["player", "engine"]


@pytest.mark.asyncio
async def test_real_engine_same_root_grading_and_cached_replay(app, monkeypatch):
    if not app.state.engine.ready:
        pytest.skip("Pinned Stockfish required (installed in CI and production)")
    async with engine_share(app, "real", players=2) as s:
        (b, _), (c, _) = s.players
        first = await b.post(s.base + "/line", json={"step": 0, "uci": "a2a3"})
        assert first.status_code == 200, first.text
        profile = app.state.engine.profile_id
        async with app.state.sessions() as db:
            rows = (await db.scalars(select(ChallengeMoveEval).where(ChallengeMoveEval.challenge_id == s.cid))).all()
        # Best and played scores come from one root position under one profile.
        assert {r.fen for r in rows} == {chess.STARTING_FEN} and {r.profile_id for r in rows} == {profile}
        assert sum(r.best for r in rows) == 1 and any(r.uci == "a2a3" for r in rows)
        # A second player replays from the cache even with no engine at all.
        monkeypatch.setattr(app.state.config, "moments_engine_path", "/nonexistent-engine")
        replay = await c.post(s.base + "/line", json={"step": 0, "uci": "a2a3"})
        assert replay.status_code == 200 and replay.json() == first.json()
        board = chess.Board(first.json()["fen"])
        assert (await c.post(s.base + "/line", json={"step": 1, "uci": first_legal(board).uci()})).status_code == 503
        monkeypatch.undo()
        for step in (1, 2):
            board = chess.Board((await b.get(s.base + "/line")).json()["fen"])
            r = await b.post(s.base + "/line", json={"step": step, "uci": first_legal(board).uci()})
            assert r.status_code == 200, r.text
        assert r.json()["ready"] and len(r.json()["moves"]) == 5
        done = await b.post(s.base + "/line/finish", json={"step": 3})
        line = done.json()["share"]["replies"][0]["line"]
        assert all(m["profile"] == profile and m["v"] == GRADING_VERSION for m in line if m["by"] == "player")
        assert all(m["grade"] in {"strong", "inaccuracy", "mistake"} for m in line if m["by"] == "player")


@pytest.mark.asyncio
async def test_line_privacy_dedup_resume_and_group_reveal(app, monkeypatch):
    # Real Stockfish search, including cache replay through distinct share records.
    if not app.state.engine.ready:
        pytest.skip("Pinned Stockfish required (installed in CI and production)")
    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a, client(app) as b, client(app) as c, client(app) as visitor:
        aid = await login(a, "linea_" + suffix, "linea_" + suffix)
        bid = await login(b, "lineb_" + suffix, "lineb_" + suffix)
        cid = await login(c, "linec_" + suffix, "linec_" + suffix)
        for peer, pid in [(b, bid), (c, cid)]:
            await cmd(a, "friend", target=pid)
            await cmd(peer, "friend", target=aid)
        gid = await cmd(a, "circleCreate", name="Line friends", targets=[bid, cid])
        for peer in [b, c]:
            await cmd(peer, "circleAnswer", circle=gid, accept=True)
        imported = await a.post("/api/v1/games/import", json={"mode": "pgn", "provider": "pgn", "username": "alice", "pgn": PGN})
        assert imported.status_code == 200, imported.text
        body = {"gameId": imported.json()["games"][0]["id"], "plyIndex": 0, "challengeMode": "engine",
                "question": "Prove your idea", "intendedLine": ["e2e4", "e7e5", "g1f3"], "note": "private"}
        draft = await a.put("/api/v1/draft", json={**body, "expectedRevision": 0})
        assert draft.status_code == 200, draft.text
        p = await a.post("/api/v1/challenges", json={**body, "draftRevision": draft.json()["revision"]},
                         headers={"Idempotency-Key": "line-" + suffix})
        assert p.status_code == 201, p.text
        challenge = p.json()["id"]
        link = (await a.post(f"/api/v1/challenges/{challenge}/shares/link")).json()["shareId"]
        sent = await a.post(f"/api/v1/challenges/{challenge}/shares", json={"targetUserIds": [bid], "groupIds": [gid]})
        assert sent.status_code == 200, sent.text
        group = next(x["share"] for x in (await view(b))["deliveries"] if x.get("circleId") == gid)
        direct = next(x["share"] for x in (await view(b))["deliveries"] if not x.get("circleId"))
        base = f"/api/v1/shares/{link}"
        preview = (await visitor.get(base)).json()
        assert preview["challengeMode"] == "engine"
        assert "intendedLine" not in preview and "answerUci" not in preview
        listed = await a.put(f"/api/v1/challenges/{challenge}/listing")
        assert listed.status_code == 200
        public = (await visitor.get("/api/v1/public/profiles/linea_" + suffix)).json()["items"][0]
        assert public["challengeMode"] == "engine"
        assert "intendedLine" not in public and "answerUci" not in public
        assert (await visitor.get(base + "/line")).status_code == 401
        assert (await b.post(base + "/accept")).status_code == 200
        assert (await b.post(base + "/attempts", json={"uci": "e2e4"})).status_code == 409
        assert (await b.post(base + "/line", json={"step": 0, "uci": "e2e5"})).status_code == 422
        # Conflicting simultaneous first choices cannot unlock a second line.
        r1, r2 = await asyncio.gather(*(b.post(base + "/line", json={"step": 0, "uci": u}) for u in ["e2e4", "d2d4"]))
        assert sorted([r1.status_code, r2.status_code]) == [200, 409], [r1.text, r2.text]
        state = next(r.json() for r in [r1, r2] if r.status_code == 200)
        first = state["moves"][0]["uci"]
        assert all("grade" not in m and "bestCp" not in m for m in state["moves"])
        assert (await b.get(f"/api/v1/shares/{direct}/line")).json() == state
        assert (await b.post(base + "/line", json={"step": 0, "uci": first})).json() == state
        assert (await a.get(f"/api/v1/responses/{challenge}")).json()["replies"] == []
        assert (await view(c, token=group))["current"]["replies"] == []
        partial = await b.post(f"/api/v1/shares/{direct}/line/finish", json={"step": 1, "reasoning": "My idea"})
        assert partial.status_code == 200, partial.text
        own = partial.json()["share"]["replies"][0]
        assert own["lineComplete"] is False and own["reasoning"] == "My idea"
        assert own["line"][0]["grade"]
        assert partial.json()["share"]["intendedLine"] == body["intendedLine"]
        assert (await view(c, token=group))["current"]["replies"] == []
        state2 = await c.post(f"/api/v1/shares/{group}/line", json={"step": 0, "uci": first})
        assert state2.json() == state
        for step in (1, 2):
            board = chess.Board(state2.json()["fen"])
            state2 = await c.post(f"/api/v1/shares/{group}/line", json={"step": step, "uci": first_legal(board).uci()})
            assert state2.status_code == 200, state2.text
        assert state2.json()["ready"]
        done = await c.post(f"/api/v1/shares/{group}/line/finish", json={"step": 3})
        assert done.status_code == 200, done.text
        assert len(done.json()["share"]["replies"]) == 2
        assert next(x for x in done.json()["share"]["replies"] if x["playerId"] == cid)["lineComplete"]
        retry = await b.post(base + "/line/finish", json={"step": 1, "reasoning": "altered"})
        assert retry.json()["attemptId"] == partial.json()["attemptId"]
        assert next(r for r in retry.json()["share"]["replies"] if r["playerId"] == bid)["reasoning"] == "My idea"
        owner = (await a.get(f"/api/v1/responses/{challenge}")).json()
        assert len(owner["replies"]) == 2
        assert (await b.get(base + "/line")).json() == {"finished": True}
        async with app.state.sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Attempt).where(Attempt.challenge_id == uuid.UUID(challenge))) == 2
            assert await db.scalar(select(func.count()).select_from(ChallengeEngineNode).where(ChallengeEngineNode.challenge_id == uuid.UUID(challenge))) >= 2
