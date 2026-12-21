"""Defensive challenges: one immutable canonical line, no early solutions."""
import asyncio
import os
import time
import uuid
from types import SimpleNamespace

import chess
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app import challenges, line_engine
from app.models import Attempt, ChallengeEngineNode
from test_core import app, client, login, PGN
from test_social import cmd, view


def test_move_quality_and_terminal_positions():
    assert line_engine.quality(280, 240) == "strong"
    assert line_engine.quality(250, 0) == "mistake"
    assert line_engine.quality(0, 20) == "strong"
    fen = "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1"
    moves = [{"uci": "f7f8", "san": "Qf8#", "by": "player", "grade": "strong"}]
    assert line_engine.complete(fen, moves)
    assert line_engine.terminal_node(line_engine.replay(fen, moves))["cp"] == 10000
    assert set(line_engine.progress_view(fen, moves)["moves"][0]) == {"uci", "san", "by"}
    with pytest.raises(HTTPException):
        line_engine.intended_moves(fen, ["f7f8", "h8h7"])


class MemoryNodes:
    def __init__(self):
        self.nodes = {}

    async def get(self, model, key):
        return self.nodes.get(key)

    def add(self, row):
        self.nodes[(row.challenge_id, row.fen)] = row

    async def flush(self):
        pass


async def play(db, challenge, moves, uci, path):
    missing = await line_engine.missing_nodes(db, challenge, moves, uci)
    fresh = await line_engine.analyze(path, missing) if missing else {}
    return await line_engine.add_turn(db, challenge, moves, uci, fresh)


@pytest.mark.asyncio
async def test_real_defense_and_cached_reply():
    path = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not os.path.isfile(path):
        pytest.skip("Stockfish installed in CI and production")
    db = MemoryNodes()
    challenge = SimpleNamespace(id=uuid.uuid4(), fen=chess.STARTING_FEN, side_to_move="w")
    a = await play(db, challenge, [], "e2e4", path)
    assert a[0]["uci"] == "e2e4" and a[1]["by"] == "engine"
    assert a == await play(db, challenge, [], "e2e4", "/nonexistent-engine")
    board = line_engine.replay(challenge.fen, a)
    assert board.turn == chess.WHITE
    b = await play(db, challenge, a, next(iter(board.legal_moves)).uci(), path)
    board = line_engine.replay(challenge.fen, b)
    c = await play(db, challenge, b, next(iter(board.legal_moves)).uci(), path)
    assert len(c) == 5 and line_engine.complete(challenge.fen, c)
    assert [m["by"] for m in c] == ["player", "engine", "player", "engine", "player"]
    # Another legal first move is evaluated in its own position, not forced down e4.
    d = await play(db, challenge, [], "d2d4", path)
    assert d[0]["uci"] == "d2d4"
    with pytest.raises(HTTPException):
        await play(db, challenge, c, "a2a3", path)


@pytest.mark.asyncio
async def test_engine_search_does_not_block_other_writes(app, monkeypatch):
    suffix = uuid.uuid4().hex[:7]
    searching = asyncio.Event()

    async def slow(path, boards):
        searching.set()
        await asyncio.sleep(2)
        return {fen: {"best": next(iter(board.legal_moves)).uci(), "cp": 0} for fen, board in boards.items()}
    monkeypatch.setattr(challenges, "analyze", slow)
    async with client(app) as a, client(app) as b:
        await login(a, "slowa_" + suffix, "slowa_" + suffix)
        await login(b, "slowb_" + suffix, "slowb_" + suffix)
        imported = await a.post("/api/v1/games/import", json={"mode": "pgn", "provider": "pgn", "username": "alice", "pgn": PGN})
        body = {"gameId": imported.json()["games"][0]["id"], "plyIndex": 0, "challengeMode": "engine"}
        p = await a.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "slow-" + suffix})
        assert p.status_code == 201, p.text
        link = (await a.post(f"/api/v1/challenges/{p.json()['id']}/shares/link")).json()["shareId"]
        base = f"/api/v1/shares/{link}"
        assert (await b.post(base + "/accept")).status_code == 200
        turn = asyncio.create_task(b.post(base + "/line", json={"step": 0, "uci": "e2e4"}))
        await asyncio.wait_for(searching.wait(), 5)
        started = time.monotonic()
        await cmd(a, "preferences", discussions=False)
        assert time.monotonic() - started < 1.5  # not queued behind the engine search
        result = await turn
        assert result.status_code == 200, result.text
        assert [m["by"] for m in result.json()["moves"]] == ["player", "engine"]


@pytest.mark.asyncio
async def test_line_privacy_dedup_resume_and_group_reveal(app, monkeypatch):
    # Real Stockfish search, including cache replay through distinct share records.
    path = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not os.path.isfile(path):
        pytest.skip("Stockfish installed in CI and production")
    monkeypatch.setattr(app.state.config, "moments_engine_path", path)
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
            state2 = await c.post(f"/api/v1/shares/{group}/line", json={"step": step, "uci": next(iter(board.legal_moves)).uci()})
            assert state2.status_code == 200, state2.text
        assert state2.json()["ready"]
        done = await c.post(f"/api/v1/shares/{group}/line/finish", json={"step": 3})
        assert done.status_code == 200, done.text
        assert len(done.json()["share"]["replies"]) == 2
        assert next(x for x in done.json()["share"]["replies"] if x["playerId"] == cid)["lineComplete"]
        retry = await b.post(base + "/line/finish", json={"step": 1, "reasoning": "altered"})
        assert retry.json()["attemptId"] == partial.json()["attemptId"]
        assert retry.json()["share"]["replies"][0]["reasoning"] == "My idea"
        owner = (await a.get(f"/api/v1/responses/{challenge}")).json()
        assert len(owner["replies"]) == 2
        assert (await b.get(base + "/line")).json() == {"finished": True}
        async with app.state.sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Attempt).where(Attempt.challenge_id == uuid.UUID(challenge))) == 2
            assert await db.scalar(select(func.count()).select_from(ChallengeEngineNode).where(ChallengeEngineNode.challenge_id == uuid.UUID(challenge))) >= 2
