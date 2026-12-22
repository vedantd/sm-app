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
    assert safe_next("/chat/person-123?position=456&reply=1") == "/chat/person-123?position=456&reply=1"
    assert safe_next("/discover?reply=1") == "/discover"
    assert safe_next("/chat/person-123?reply=evil") == "/chat/person-123"
    assert safe_next("/u/../admin") == "/inbox"
    assert safe_next("//evil.test/u/player") == "/inbox"


@pytest.mark.asyncio
async def test_public_profiles_following_and_attribution(app):
    suffix = uuid4().hex[:7]
    names = [prefix + suffix for prefix in ("pub_", "old_", "new_", "priv_")]
    async with client(app) as a, client(app) as b, client(app) as c, client(app) as d, client(app) as guest:
        owner, prior, responder, private = [await login(x, name, name) for x, name in zip((a,b,c,d), names)]
        path = "/api/v1/public/profiles/" + names[0]
        new_profile = (await guest.get(path)).json()
        assert new_profile["enabled"] is True
        assert new_profile["items"] == [] and all(v == 0 for v in new_profile["stats"].values())
        assert (await a.get(path)).json()["enabled"] is True
        assert (await guest.get("/api/v1/public/people?q="+names[0])).json()["items"] == [{"id":owner,"handle":names[0]}]
        assert (await c.get(path)).json()["canFollow"] is True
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
        assert (await guest.get(path)).json()["items"] == []
        assert (await guest.put(listing)).status_code == 401
        assert (await b.put(listing)).status_code == 404
        private_sid = sid
        published = (await a.put(listing)).json()
        sid = published["shareId"]
        assert published["listed"] and sid != private_sid
        play = "/api/v1/shares/" + sid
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
        community = "/api/v1/public/positions/" + sid + "/community"
        assert (await guest.get(community)).status_code == 401
        assert (await c.get(community)).status_code == 403
        assert (await b.get(community)).json() == {"total": 0, "moves": []}
        # A new authentic public submission contributes exactly one play, even on retry.
        assert (await c.post(play+"/accept")).status_code==200
        assert (await c.post(play+"/attempts",json={"uci":"g1f3"})).status_code==200
        assert (await c.post(play+"/attempts",json={"uci":"g1f3"})).status_code==200
        assert (await c.get(community)).json() == {"total":1,"moves":[{"uci":"g1f3","san":"Nf3","count":1}]}
        assert (await d.get(community)).json()["total"] == 1
        assert (await guest.get("/api/v1/public/suggested-people")).json()["items"]
        assert owner not in [i["id"] for i in (await c.get("/api/v1/public/suggested-people")).json()["items"]]
        assert cid in [i["id"] for i in (await guest.get("/api/v1/public/positions?order=for-you")).json()["items"]]
        p = (await guest.get(path)).json()
        assert p["stats"]["movesReceived"] == p["stats"]["playersReached"] == p["items"][0]["plays"] == 1
        assert not p["items"][0]["played"] and (await c.get(path)).json()["items"][0]["played"]
        # Following is not a friendship: a public response opens a position
        # thread, but general personal messaging remains friends-only.
        state = (await c.get("/api/v1/bootstrap?token="+sid)).json()
        thread_id = state["current"]["threadId"]
        assert (await c.post("/api/v1/compat/actions/chatSend",json={"input":{"conversation":"person-"+owner,"text":"not allowed"}})).status_code == 403
        assert (await c.post("/api/v1/compat/actions/comment",json={"input":{"thread":thread_id,"text":"Public position reply"}})).status_code == 200
        owner_view = (await a.get("/api/v1/bootstrap")).json()
        thread = next(t for t in owner_view["threads"] if t["id"] == thread_id)
        assert any(m["text"] == "Public position reply" for m in thread["messages"])
        assert "Public position reply" not in (await guest.get(path)).text
        assert (await a.delete(listing)).status_code==204
        assert (await c.get(community)).status_code == 404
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
        # No profile opt-in: even a new follower can follow directly. Legacy
        # opt-out requests must not delete follows or remove published positions.
        assert (await d.put(path+"/follow")).status_code==200
        assert (await guest.get(path)).json()["stats"]["followers"]==1
        assert (await a.put("/api/v1/me/public-profile",json={"enabled":False})).status_code==409
        assert (await guest.get(path)).json()["stats"]["positions"]==1
        assert (await guest.get(path)).json()["stats"]["followers"]==1
        assert (await guest.get(play)).status_code==200
        assert (await a.put("/api/v1/me/public-profile",json={"enabled":True})).json()=={"enabled":True}
        assert (await a.delete(link_path)).status_code==204
        assert (await guest.get(path)).json()["stats"]["positions"]==0
        new_sid=(await a.post(link_path)).json()["shareId"]
        assert new_sid!=sid and (await guest.get(path)).json()["stats"]["positions"]==0
        assert (await a.put(listing)).status_code==200
        assert (await a.post("/api/v1/challenges/"+cid+"/close")).status_code==200
        assert (await guest.get(path)).json()["stats"]["positions"]==0
        assert (await a.put(listing)).status_code==409


@pytest.mark.asyncio
async def test_public_concurrency_distinct_players_and_account_deletion(app):
    import asyncio

    suffix = uuid4().hex[:7]
    author_handle, player_handle, other_handle = ["race_" + prefix + suffix for prefix in ("a", "b", "c")]
    async with client(app) as a, client(app) as b, client(app) as c, client(app) as guest:
        author, player, other = [await login(x, name, name) for x, name in zip((a, b, c), (author_handle, player_handle, other_handle))]
        profile_path = "/api/v1/public/profiles/" + author_handle
        game = (await a.post("/api/v1/games/import", json={"mode":"pgn","provider":"chesscom","username":"alice","pgn":PGN})).json()["games"][0]
        async def publish(ply):
            result = await a.post("/api/v1/challenges", json={"gameId":game["id"],"plyIndex":ply,"question":f"Public race {ply}","note":""}, headers={"Idempotency-Key":f"race-{suffix}-{ply}"})
            assert result.status_code == 201, result.text
            cid = result.json()["id"]
            return cid, "/api/v1/challenges/" + cid + "/listing"
        first, first_listing = await publish(0)
        second, second_listing = await publish(2)
        responses = await asyncio.gather(a.put(first_listing), a.put(first_listing))
        assert [r.status_code for r in responses] == [200, 200]
        assert responses[0].json() == responses[1].json()
        one = "/api/v1/shares/" + responses[0].json()["shareId"]
        two = "/api/v1/shares/" + (await a.put(second_listing)).json()["shareId"]
        assert (await c.delete(first_listing)).status_code == 404
        assert (await guest.put(profile_path + "/follow")).status_code == 401
        assert (await a.put(profile_path + "/follow")).status_code == 422
        csrf = b.headers.pop("x-csrf-token")
        assert (await b.put(profile_path + "/follow")).status_code == 403
        b.headers["x-csrf-token"] = csrf
        followed = await asyncio.gather(b.put(profile_path + "/follow"), b.put(profile_path + "/follow"))
        assert [r.status_code for r in followed] == [200, 200]
        assert (await a.put("/api/v1/public/profiles/" + player_handle + "/follow")).status_code == 200
        assert (await guest.get(profile_path + "/followers")).json()["items"] == [{"id":player,"handle":player_handle}]
        assert (await guest.get(profile_path + "/following")).json()["items"] == [{"id":player,"handle":player_handle}]
        assert (await b.post(one + "/accept")).status_code == 200
        assert (await guest.get(one)).json()["state"] == "preview"
        moves = await asyncio.gather(b.post(one + "/attempts",json={"uci":"e2e4"}), b.post(one + "/attempts",json={"uci":"d2d4"}))
        assert sorted(r.status_code for r in moves) == [200,409]
        for x, path, move in ((b,two,"g1f3"),(c,one,"e2e4")):
            assert (await x.post(path+"/accept")).status_code == 200
            assert (await x.post(path+"/attempts",json={"uci":move})).status_code == 200
        profile = (await guest.get(profile_path+"?order=popular")).json()
        assert profile["stats"] == {"positions":2,"movesReceived":3,"playersReached":2,"followers":1,"following":1}
        assert [(p["id"],p["plays"]) for p in profile["items"]] == [(first,2),(second,1)]
        assert (await guest.get(profile_path+"?offset=24")).json()["items"] == []
        assert (await guest.get(profile_path+"?offset=-1")).status_code == 422
        assert (await guest.get("/api/v1/public/positions?order=following")).json()["items"] == []
        # Actual deletion cascades follows and removes their public engagement.
        assert (await b.request("DELETE","/api/v1/me",json={"confirm":player_handle})).status_code == 204
        assert (await guest.get("/api/v1/public/profiles/"+player_handle)).status_code == 404
        assert (await guest.get(profile_path)).json()["stats"] == {"positions":2,"movesReceived":1,"playersReached":1,"followers":0,"following":0}
        assert (await a.request("DELETE","/api/v1/me",json={"confirm":author_handle})).status_code == 204
        assert (await guest.get(profile_path)).status_code == 404
        assert (await guest.get(one)).status_code == 404
        async with app.state.sessions() as db:
            assert await db.get(Follow,(UUID(player),UUID(author))) is None


@pytest.mark.asyncio
async def test_link_audiences_are_independent_and_spoiler_safe(app):
    suffix=uuid4().hex[:7]
    async with client(app) as a, client(app) as b, client(app) as c, client(app) as d, client(app) as guest:
        owner, first, second, outside=[await login(x,p+suffix,p+suffix) for x,p in zip((a,b,c,d),("la_","lb_","lc_","ld_"))]
        game=(await a.post("/api/v1/games/import",json={"mode":"pgn","provider":"chesscom","username":"alice","pgn":PGN})).json()["games"][0]
        r=await a.post("/api/v1/challenges",json={"gameId":game["id"],"plyIndex":0,"question":"Link audiences"},headers={"Idempotency-Key":"audience-"+suffix})
        assert r.status_code==201,r.text
        cid=r.json()["id"]
        path=f"/api/v1/challenges/{cid}"
        async def link(label=None):
            r=await a.post(path+"/shares/link",**({"json":{"label":label}} if label is not None else {}))
            assert r.status_code==200,r.text
            return r.json()["shareId"]
        default=await link()
        named=await link("Chess club")
        assert named==await link("  Chess  club ") and named!=default
        other=await link("Work friends")
        pub=(await a.put(path+"/listing",json={"collection":"Blitz tactics"})).json()["shareId"]
        assert len({default,named,other,pub})==4
        profile=f"/api/v1/public/profiles/la_{suffix}"
        p=(await guest.get(profile)).json()
        assert p["items"][0]["token"]==pub and p["collections"]==[{"name":"Blitz tactics","positions":1}]
        assert (await guest.get(profile+"?collection=Other")).json()["items"]==[]
        assert (await guest.get(profile+"?collection=Blitz+tactics")).json()["items"][0]["id"]==cid
        async def play(x,sid,move):
            url=f"/api/v1/shares/{sid}"
            assert (await x.post(url+"/accept")).status_code==200
            r=await x.post(url+"/attempts",json={"uci":move})
            assert r.status_code==200,r.text
            return r.json()["share"]
        assert {r["playerId"] for r in (await play(b,named,"e2e4"))["replies"]}=={first}
        # No attempt or solution is returned prior to submitting, even after someone else played.
        assert (await c.post(f"/api/v1/shares/{named}/accept")).status_code==200
        before=(await c.get("/api/v1/bootstrap?token="+named)).json()["current"]
        assert before["replies"]==[] and before["answerUci"]==""
        result=await play(c,named,"d2d4")
        assert {r["playerId"] for r in result["replies"]}=={first,second}
        # Private peers cannot see attempts from another link unless the player
        # deliberately opens that link and associates their canonical attempt.
        assert {r["playerId"] for r in (await play(d,other,"g1f3"))["replies"]}=={outside}
        assert {r["playerId"] for r in (await c.get(f"/api/v1/shares/{named}")).json()["replies"]}=={first,second}
        public_prior=(await b.post(f"/api/v1/shares/{pub}/accept")).json()["share"]
        assert {r["playerId"] for r in public_prior["replies"]}=={first}
        assert (await guest.get(profile)).json()["stats"]["movesReceived"]==0
        own=(await a.get("/api/v1/bootstrap?token="+cid)).json()["current"]
        assert len(own["replies"])==3
        assert all(r["publicAttempt"] is False for r in own["replies"])
        assert "Chess club" not in (await guest.get(profile)).text
        assert (await b.delete(path+"/shares/link/"+named)).status_code==404
        assert (await a.delete(path+"/shares/link/"+named)).status_code==204
        assert (await guest.get(f"/api/v1/shares/{named}")).status_code==410
        assert (await guest.get(f"/api/v1/shares/{default}")).status_code==200
        assert (await guest.get(profile)).json()["items"][0]["token"]==pub
        assert (await c.get(f"/api/v1/shares/{named}")).status_code==200 # history
        assert (await a.delete(path+"/shares/link/"+pub)).status_code==204
        assert (await guest.get(profile)).json()["items"]==[]
        replacement=(await a.put(path+"/listing")).json()["shareId"]
        assert replacement!=pub
        # Retrying a disable of a previous public link must not unlist its replacement.
        assert (await a.delete(path+"/shares/link/"+pub)).status_code==204
        assert (await guest.get(profile)).json()["items"][0]["token"]==replacement
        assert (await guest.get(f"/api/v1/shares/{default}")).status_code==200
