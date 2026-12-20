"""Daily catalog, privacy, durable one-shot attempts and actual community counts."""
import asyncio
from datetime import date, timedelta
from uuid import uuid4

import chess
import pytest

from app.auth import safe_next
from app.puzzles import CATALOG, daily_ids
from test_core import app, client, login


def test_catalog_and_rotation():
    assert len(CATALOG) == 105
    day = date(2026, 12, 20)
    assert len(set(daily_ids(day))) == 3
    assert len({daily_ids(day + timedelta(days=i))[0] for i in range(105)}) == 105
    for puzzle in CATALOG.values():
        board = chess.Board(puzzle.fen)
        assert board.is_valid()
        for move in puzzle.solution:
            board.push(board.parse_uci(move))
    assert safe_next("/daily/0008Q?move=f5e5") == "/daily/0008Q?move=f5e5"


@pytest.mark.asyncio
async def test_puzzle_attempts_and_stats(app):
    suffix = uuid4().hex[:7]
    async with client(app) as a, client(app) as b, client(app) as guest:
        ah, bh = "pza_" + suffix, "pzb_" + suffix
        _, bid = await login(a, ah, ah), await login(b, bh, bh)
        shelf = (await guest.get("/api/v1/public/puzzles")).json()
        assert len(shelf["items"]) == 3
        assert shelf == (await a.get("/api/v1/public/puzzles")).json()
        p = shelf["items"][0]
        path = "/api/v1/public/puzzles/" + p["id"]
        puzzle = CATALOG[p["id"]]
        board = chess.Board(p["fen"])
        best = puzzle.solution[0]
        other = next(m.uci() for m in board.legal_moves if m.uci() != best)
        assert (await guest.get(path)).json() == p
        assert (await guest.post(path + "/attempt", json={"uci": best})).status_code == 401
        assert (await a.post(path + "/attempt", json={"uci": "a1a1"})).status_code == 422
        # Concurrent tab submissions can lock exactly one distinct move.
        result = await asyncio.gather(*(a.post(path + "/attempt", json={"uci": u}) for u in (best, other)))
        assert sorted(r.status_code for r in result) == [200, 409]
        locked = next(r.json() for r in result if r.status_code == 200)
        chosen = locked["attempt"]["uci"]
        assert locked["solution"][0]["uci"] == best
        assert locked["community"]["total"] == 1
        assert (await a.post(path + "/attempt", json={"uci": chosen})).json() == locked
        assert (await b.get(path)).json() == p
        assert (await guest.get(path)).json() == p
        assert (await b.post(path + "/attempt", json={"uci": other if chosen == best else best})).status_code == 200
        stats = (await a.get(path)).json()["community"]
        assert stats["total"] == 2 and len(stats["moves"]) == 2
        assert sum(m["count"] for m in stats["moves"]) == 2
        assert (await a.get("/api/v1/public/puzzles")).json()["items"][0]["played"]
        assert not (await guest.get("/api/v1/public/puzzles")).json()["items"][0]["played"]
        # A blocked player is omitted from aggregates; account deletion cascades.
        assert (await a.post("/api/v1/compat/actions/block", json={"input":{"target":bid}})).status_code == 200
        assert (await a.get(path)).json()["community"]["total"] == 1
        assert (await b.request("DELETE", "/api/v1/me", json={"confirm":bh})).status_code == 204
        assert (await a.get(path)).json()["community"]["total"] == 1
        assert (await guest.get("/api/v1/public/puzzles/xxxxx")).status_code == 404
