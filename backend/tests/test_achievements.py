"""Milestones are live, privacy-scoped and resistant to duplicate sharing."""
from contextlib import AsyncExitStack
from uuid import uuid4

import pytest

from app.achievements import progress, public_achievements
from test_core import app, client, login, PGN


def test_catalog_thresholds_and_scopes():
    empty = progress(0, 0, 0)
    assert len(empty) == 5 and not any(m["earned"] for m in empty)
    assert public_achievements(0, 0) == []
    just_below = {m["id"]: m for m in progress(9, 4, 4)}
    for code in ("ten_moves", "position_maker", "circle_builder"):
        assert not just_below[code]["earned"]
    complete = progress(100, 100, 100)
    assert all(m["earned"] and m["current"] == m["target"] for m in complete)
    public = public_achievements(5, 5)
    assert {m["id"] for m in public} == {"first_spark", "position_maker", "circle_builder"}
    assert all(set(m) == {"id", "title", "description"} for m in public)


@pytest.mark.asyncio
async def test_milestones_from_actual_attempts(app):
    suffix = uuid4().hex[:7]
    async with AsyncExitStack() as stack:
        author = await stack.enter_async_context(client(app))
        readers = [await stack.enter_async_context(client(app)) for _ in range(5)]
        guest = await stack.enter_async_context(client(app))
        name = "milestone_" + suffix
        owner = await login(author, name, name)
        players = [await login(r, f"mil_{i}_{suffix}", f"mil_{i}_{suffix}") for i, r in enumerate(readers)]
        private_path = "/api/v1/me/milestones"
        profile_path = "/api/v1/public/profiles/" + name
        async def mine(c=author):
            response = await c.get(private_path)
            assert response.status_code == 200, response.text
            return {m["id"]: m for m in response.json()["milestones"]}
        async def public():
            response = await guest.get(profile_path)
            assert response.status_code == 200, response.text
            return {m["id"] for m in response.json()["achievements"]}
        async def play(c, sid, uci):
            path = "/api/v1/shares/" + sid
            assert (await c.post(path + "/accept")).status_code == 200
            r = await c.post(path + "/attempts", json={"uci": uci})
            assert r.status_code == 200, r.text
        assert (await guest.get(private_path)).status_code == 401
        assert not any(m["earned"] for m in (await mine()).values())
        pgn = PGN.replace("2. Nf3 Nc6 1-0", "2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 1-0")
        r = await author.post("/api/v1/games/import", json={"mode":"pgn", "provider":"chesscom", "username":"alice", "pgn":pgn})
        assert r.status_code == 200, r.text
        game = r.json()["games"][0]["id"]
        async def publish(ply, key, listed=True):
            r = await author.post("/api/v1/challenges", json={"gameId":game, "plyIndex":ply, "question":"Your move?"}, headers={"Idempotency-Key":suffix+key})
            assert r.status_code == 201, r.text
            cid = r.json()["id"]
            path = "/api/v1/challenges/" + cid
            r = await (author.put(path+"/listing") if listed else author.post(path+"/shares/link"))
            assert r.status_code == 200, r.text
            return cid, r.json()["shareId"]
        # A link with no reply doesn't earn anything; a private reply never
        # becomes a public achievement just because the owner lists it later.
        first, sid = await publish(0, "private", False)
        assert not (await mine())["first_spark"]["earned"]
        await play(readers[0], sid, "e2e4")
        assert (await mine())["first_spark"]["earned"]
        assert (await mine(readers[0]))["first_move"]["earned"]
        assert (await author.put("/api/v1/challenges/"+first+"/listing")).status_code == 200
        assert await public() == set()
        # Query parameters cannot select another person's private milestone state.
        r = await readers[1].get(private_path, params={"userId":owner})
        assert r.status_code == 200 and r.json()["ownerId"] == players[1]
        assert not any(m["earned"] for m in r.json()["milestones"])
        duplicate, duplicate_sid = await publish(0, "duplicate")
        await play(readers[0], duplicate_sid, "d2d4")
        # Same imported game/ply, same player, even with a different challenge.
        owner_m = await mine()
        assert owner_m["position_maker"]["current"] == owner_m["circle_builder"]["current"] == 1
        assert (await mine(readers[0]))["ten_moves"]["current"] == 1
        assert await public() == {"first_spark"}
        for i, (ply, uci) in enumerate(((2,"g1f3"),(4,"f1c4"),(6,"e1g1"),(8,"d2d3"))):
            _, token = await publish(ply, "distinct"+str(i))
            await play(readers[0], token, uci)
        assert (await mine())["position_maker"]["earned"]
        assert await public() == {"first_spark", "position_maker"}
        for reader in readers[1:]:
            await play(reader, duplicate_sid, "e2e4")
        assert (await mine())["circle_builder"]["earned"]
        assert await public() == {"first_spark", "position_maker", "circle_builder"}
        # Public achievements have no private progress and disappear when the
        # qualifying audience is unlisted, while valid private replies remain.
        assert (await author.delete("/api/v1/challenges/"+duplicate+"/listing")).status_code == 204
        assert await public() == {"first_spark"}
        assert (await mine())["position_maker"]["earned"]
        assert (await mine())["circle_builder"]["earned"]
        # Actual deletion of a responder changes both scopes, no stale trophy.
        r = await readers[4].request("DELETE", "/api/v1/me", json={"confirm":f"mil_4_{suffix}"})
        assert r.status_code == 204, r.text
        assert not (await mine())["circle_builder"]["earned"]
        assert (await author.post("/api/v1/compat/actions/block", json={"input":{"target":players[3]}})).status_code == 200
        assert (await mine())["circle_builder"]["current"] == 3
        assert (await author.put("/api/v1/me/public-profile", json={"enabled":False})).status_code == 200
        assert (await guest.get(profile_path)).status_code == 404
        assert (await author.get(profile_path)).json()["achievements"] == []
