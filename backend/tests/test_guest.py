"""Guest play is restricted, session-bound, spoiler-gated and claimable in place."""
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest

from .test_core import app, client, login
from .test_hardening import seed_session, create_position


async def guest(c, **body):
    result = await c.post("/api/v1/auth/guest", json={"nickname":"rook", **body})
    assert result.status_code == 200, result.text
    assert "HttpOnly" in result.headers["set-cookie"]
    c.headers["x-csrf-token"] = result.json()["csrfToken"]
    return result.json()["user"]


@pytest.mark.asyncio
async def test_guest_scope_security_and_claim(app):
    owner, _ = await seed_session(app)
    other, other_id = await seed_session(app)
    async with owner, other, client(app) as g, client(app) as anon:
        body = await create_position(owner)
        p = await owner.post("/api/v1/challenges", json=body, headers={"Idempotency-Key":"guest-scope-"+uuid4().hex})
        cid = p.json()["id"]
        sid = (await owner.post(f"/api/v1/challenges/{cid}/shares/link")).json()["shareId"]
        assert (await anon.get(f"/api/v1/bootstrap?token={sid}")).json()["current"]["answerUci"] == ""
        assert (await g.post("/api/v1/auth/guest",json={"nickname":"rook","share":sid},headers={"origin":"https://evil.example"})).status_code==403
        u = await guest(g,share=sid)
        assert u["handle"].startswith("rook_")
        assert (await g.get("/api/v1/session")).json()["guest"]
        assert (await g.get(f"/api/v1/bootstrap?token={sid}")).json()["current"]["answerUci"] == ""
        assert (await anon.get("/api/v1/public/profiles/"+u["handle"])).status_code==404
        assert (await anon.get("/api/v1/public/people",params={"q":u["handle"]})).json()["items"]==[]
        assert (await g.post("/api/v1/challenges",json=body,headers={"Idempotency-Key":"guest-cannot-create"})).status_code==403
        assert (await g.post("/api/v1/compat/actions/friend",json={"input":{"target":other_id}})).status_code==403
        assert (await g.patch("/api/v1/me",json={"handle":"stolen"})).status_code==403
        endpoint=f"/api/v1/shares/{sid}/attempts"
        assert (await g.post(endpoint,json={"uci":"f1c4"},headers={"x-csrf-token":"wrong"})).status_code==403
        first=await g.post(endpoint,json={"uci":"f1c4"})
        assert first.status_code==200,first.text
        assert (await g.post(endpoint,json={"uci":"f1c4"})).json()["attemptId"]==first.json()["attemptId"]
        assert (await g.post(endpoint,json={"uci":"g1f3"})).status_code==409
        revealed=(await g.get(f"/api/v1/bootstrap?token={sid}")).json()
        assert revealed["current"]["answerUci"]=="g1f3" and revealed["guest"]
        creator=(await owner.get(f"/api/v1/bootstrap?token={cid}")).json()["current"]
        assert creator["replies"][0]["guest"] is True
        # A claim with a new Google identity retains the same UUID, attempts and ownership.
        start=await g.get("/api/v1/auth/google/start",params={"purpose":"claim","next":f"/reveal/{sid}"})
        state=parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        done=await g.get("/api/v1/auth/google/callback",params={"state":state,"code":"claim-"+uuid4().hex})
        assert done.status_code==303 and done.headers["location"]==f"/reveal/{sid}"
        session=(await g.get("/api/v1/session")).json()
        assert session["user"]["id"]==u["id"] and not session["guest"]
        assert (await g.get(f"/api/v1/bootstrap?token={sid}")).json()["current"]["replies"][0]["playerId"]==u["id"]


@pytest.mark.asyncio
async def test_guest_existing_identity_no_silent_merge_and_daily(app):
    async with client(app) as permanent, client(app) as g:
        code="existing-"+uuid4().hex
        await login(permanent,"acct_"+uuid4().hex[:7],code)
        shelf=(await g.get("/api/v1/public/puzzles")).json()
        pid=shelf["items"][0]["id"]
        u=await guest(g,puzzle=pid)
        from app.puzzles import CATALOG
        move=CATALOG[pid].solution[0]
        attempt=await g.post(f"/api/v1/public/puzzles/{pid}/attempt",json={"uci":move})
        assert attempt.status_code==200 and attempt.json()["matches"]
        start=await g.get("/api/v1/auth/google/start",params={"purpose":"claim","next":f"/daily/{pid}"})
        state=parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        done=await g.get("/api/v1/auth/google/callback",params={"state":state,"code":code})
        assert "GUEST_EXISTING_ACCOUNT" in done.headers["location"]
        assert (await g.get("/api/v1/session")).json()["user"]["id"]==u["id"]
        assert (await g.get(f"/api/v1/public/puzzles/{pid}")).json()["played"]
        delete=await g.request("DELETE","/api/v1/me",json={"confirm":u["handle"]})
        assert delete.status_code==204,delete.text
