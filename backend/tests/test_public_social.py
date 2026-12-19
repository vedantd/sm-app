"""Public social contract: real Postgres, server-authoritative counts and privacy."""
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.auth import safe_next
from app.models import Follow, Friendship, Share
from test_core import PGN, app, client, login  # shared disposable integration fixture


def test_public_auth_continuations():
    assert safe_next("/u/player_123") == "/u/player_123"
    assert safe_next("/discover") == "/discover"
    assert safe_next("/u/../admin") == "/inbox"
    assert safe_next("//evil.test/u/player") == "/inbox"


@pytest.mark.asyncio
async def test_public_profiles_following_and_attribution(app):
    suffix = uuid4().hex[:7]
    names = [prefix + suffix for prefix in ("pub_", "old_", "new_", "priv_")]
    async with client(app) as a, client(app) as b, client(app) as c, client(app) as d, client(app) as guest:
        owner, prior, responder, private = [await login(x, name, name) for x, name in zip((a,b,c,d), names)]
        path = "/api/v1/public/profiles/" + names[0]
        assert (await guest.get(path)).status_code == 404
        assert (await a.get(path)).json()["enabled"] is False
        assert (await guest.get("/api/v1/public/people?q="+names[0])).json()["items"] == []
        game = (await a.post("/api/v1/games/import", json={"mode":"pgn","provider":"chesscom","username":"alice","pgn":PGN})).json()["games"][0]
        body = {"gameId":game["id"], "plyIndex":2, "question":"Public test "+suffix, "note":"SECRET_PRIVATE_NOTE"}
        pub = await a.post("/api/v1/challenges", json=body, headers={"Idempotency-Key":"public-"+suffix})
        assert pub.status_code == 201, pub.text
        cid = pub.json()["id"]
        listing = "/api/v1/challenges/" + cid + "/listing"
        link_path = "/api/v1/challenges/" + cid + "/shares/link"
        sid = (await a.post(link_path)).json()["shareId"]
        play = "/api/v1/shares/" + sid
        # Existing links remain unlisted, even with an attempt.
        assert (await b.post(play + "/accept")).status_code == 200
        assert (await b.post(play + "/attempts", json={"uci":"g1f3"})).status_code == 200
        assert (await guest.get(path)).status_code == 404
        assert (await guest.put(listing)).status_code == 401
        assert (await b.put(listing)).status_code == 404
        assert (await a.put(listing)).json() == {"listed": True, "shareId": sid}
        assert (await a.put(listing)).json()["shareId"] == sid
        p = (await guest.get(path)).json()
        assert p["stats"] == {"positions":1,"movesReceived":0,"playersReached":0,"followers":0,"following":0}
        assert p["items"][0]["token"] == sid
        assert set(p["items"][0]) == {"id","token","creator","question","fen","sideToMove","moveNumber","publishedAt","plays","played","own"}
        assert "SECRET_PRIVATE_NOTE" not in str(p)
        assert "answerUci" not in str(p) and "gamePgn" not in str(p)
        assert (await guest.get("/api/v1/public/people?q="+names[0])).json()["items"] == [{"id":owner,"handle":names[0]}]
        assert (await guest.get(play)).json()["state"] == "preview"
        assert (await b.post(play+"/accept")).json()["share"]["state"] == "reveal"
        assert (await guest.get(path)).json()["stats"]["movesReceived"] == 0
        assert (await c.put(path+"/follow")).status_code == 409
        assert (await c.put("/api/v1/me/public-profile", json={"enabled":True})).status_code == 200
        assert (await c.put(path+"/follow")).status_code == 200
        assert (await c.put(path+"/follow")).status_code == 200
        assert (await guest.get(path)).json()["stats"]["followers"] == 1
        assert (await guest.get(path+"/followers")).json()["items"] == [{"id":responder,"handle":names[2]}]
        feed = (await c.get("/api/v1/public/positions?order=following")).json()
        assert [r["id"] for r in feed["items"]] == [cid]
        assert (await c.get(path)).json()["isFollowing"] is True
        assert (await a.post("/api/v1/challenges/"+cid+"/shares",json={"targetUserIds":[responder],"groupIds":[]})).status_code==403
        async with app.state.sessions() as db:
            assert await db.scalar(select(Friendship.id).where(Friendship.user_low.in_([UUID(owner),UUID(responder)]), Friendship.user_high.in_([UUID(owner),UUID(responder)]))) is None
        # A private response on the same position never increments public plays.
        assert (await a.post("/api/v1/compat/actions/friend",json={"input":{"target":private}})).status_code==200
        assert (await d.post("/api/v1/compat/actions/friendAccept",json={"input":{"target":owner}})).status_code==200
        assert (await a.post("/api/v1/challenges/"+cid+"/shares",json={"targetUserIds":[private],"groupIds":[]})).status_code==200
        async with app.state.sessions() as db:
            direct = await db.scalar(select(Share.id).where(Share.challenge_id==UUID(cid),Share.kind=="direct"))
        direct_path = "/api/v1/shares/"+str(direct)
        assert (await d.post(direct_path+"/accept")).status_code==200
        assert (await d.post(direct_path+"/attempts",json={"uci":"f1c4"})).status_code==200
        assert (await d.post(play+"/accept")).json()["share"]["state"]=="reveal"
        assert (await guest.get(path)).json()["stats"]["movesReceived"]==0
        # A new authentic public submission contributes exactly one play, even on retry.
        assert (await c.post(play+"/accept")).status_code==200
        assert (await c.post(play+"/attempts",json={"uci":"g1f3"})).status_code==200
        assert (await c.post(play+"/attempts",json={"uci":"g1f3"})).status_code==200
        p = (await guest.get(path)).json()
        assert p["stats"]["movesReceived"] == p["stats"]["playersReached"] == p["items"][0]["plays"] == 1
        assert not p["items"][0]["played"] and (await c.get(path)).json()["items"][0]["played"]
        assert (await a.delete(listing)).status_code==204
        assert (await guest.get(path)).json()["stats"]["positions"]==0
        assert (await guest.get(play)).status_code==200
        assert (await c.get("/api/v1/public/positions?order=following")).json()["items"]==[]
        assert (await a.put(listing)).status_code==200
        # Block cancels both directions, hides the profile and feed from the blocked viewer.
        assert (await a.post("/api/v1/compat/actions/block",json={"input":{"target":responder}})).status_code==200
        assert (await c.get(path)).status_code==404
        assert (await c.put(path+"/follow")).status_code==404
        assert (await c.get("/api/v1/public/positions?order=following")).json()["items"]==[]
        assert (await guest.get(path)).json()["stats"]["followers"]==0
        async with app.state.sessions() as db:
            assert await db.get(Follow, (UUID(responder),UUID(owner))) is None
        # Opting out makes the profile inaccessible; it does not revoke shared links.
        assert (await d.put("/api/v1/me/public-profile",json={"enabled":True})).status_code==200
        assert (await d.put(path+"/follow")).status_code==200
        assert (await guest.get(path)).json()["stats"]["followers"]==1
        assert (await a.put("/api/v1/me/public-profile",json={"enabled":False})).status_code==200
        assert (await guest.get(path)).status_code==404
        assert (await guest.get(play)).status_code==200
        assert (await a.put("/api/v1/me/public-profile",json={"enabled":True})).status_code==200
        assert (await guest.get(path)).json()["stats"]["positions"]==0
        assert (await guest.get(path)).json()["stats"]["followers"]==0
        assert (await a.put(listing)).status_code==200
        assert (await a.delete(link_path)).status_code==204
        assert (await guest.get(path)).json()["stats"]["positions"]==0
        new_sid=(await a.post(link_path)).json()["shareId"]
        assert new_sid!=sid and (await guest.get(path)).json()["stats"]["positions"]==0
        assert (await a.put(listing)).status_code==200
        assert (await a.post("/api/v1/challenges/"+cid+"/close")).status_code==200
        assert (await guest.get(path)).json()["stats"]["positions"]==0
        assert (await a.put(listing)).status_code==409
