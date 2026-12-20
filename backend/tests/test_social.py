import uuid
from datetime import timedelta
import pytest
from sqlalchemy import select,func,update
from app.auth import now
from app.models import Attempt,Activity,Session,Group
from test_core import app,client,login,PGN


async def cmd(c,action,**values):
    r=await c.post("/api/v1/compat/actions/"+action,json={"input":values})
    assert r.status_code==200,(action,r.status_code,r.text)
    return r.json()["value"]


async def view(c,**query):
    r=await c.get("/api/v1/bootstrap",params=query)
    assert r.status_code==200,r.text
    return r.json()


@pytest.mark.asyncio
async def test_group_consent_and_one_attempt_across_channels(app):
    suffix=uuid.uuid4().hex[:6]
    async with client(app) as a,client(app) as b,client(app) as c,client(app) as d:
        aid=await login(a,"a_"+suffix,"a_"+suffix)
        bid=await login(b,"b_"+suffix,"b_"+suffix)
        cid=await login(c,"c_"+suffix,"c_"+suffix)
        did=await login(d,"d_"+suffix,"d_"+suffix)
        await cmd(a,"friend",target=bid)
        await cmd(b,"friend",target=aid) # crossed requests converge
        await cmd(b,"friend",target=cid)
        await cmd(c,"friendAccept",target=bid)
        gid=await cmd(a,"circleCreate",name="Chess friends",targets=[bid])
        await cmd(b,"circleAnswer",circle=gid,accept=True)
        await cmd(b,"circleInvite",circle=gid,targets=[cid])
        await cmd(c,"circleAnswer",circle=gid,accept=True)
        cv=await view(c)
        assert cv["circles"][0]["myStatus"]=="requested"
        assert cv["circles"][0]["members"]==[]
        unauthorized=await b.post("/api/v1/compat/actions/circleApprove",json={"input":{"circle":gid,"target":cid,"accept":True}})
        assert unauthorized.status_code==404
        await cmd(a,"circleApprove",circle=gid,target=cid,accept=True)
        response=await a.post("/api/v1/games/import",json={"mode":"pgn","provider":"chesscom","username":"alice","pgn":PGN})
        assert response.status_code==200,response.text
        game=response.json()["games"][0]["id"]
        position={"gameId":game,"plyIndex":2,"question":"What move?","note":"secret"}
        draft=await a.put("/api/v1/draft",json={**position,"expectedRevision":0})
        assert draft.status_code==200,draft.text
        revision=draft.json()["revision"]
        assert 0<revision<2**53
        assert (await a.put("/api/v1/draft",json={**position,"expectedRevision":0})).status_code==409
        challenge=(await a.post("/api/v1/challenges",json={**position,"draftRevision":revision},headers={"Idempotency-Key":"pub-"+suffix})).json()["id"]
        link=(await a.post(f"/api/v1/challenges/{challenge}/shares/link")).json()["shareId"]
        # The same canonical response from the external link must populate future eligible groups.
        await b.post(f"/api/v1/shares/{link}/accept")
        r=await b.post(f"/api/v1/shares/{link}/attempts",json={"uci":"f1c4"})
        assert r.status_code==200,r.text
        attempt=r.json()["attemptId"]
        send=await a.post(f"/api/v1/challenges/{challenge}/shares",json={"targetUserIds":[bid],"groupIds":[gid]})
        assert send.status_code==200,send.text
        bv=await view(b)
        group_delivery=next(x for x in bv["deliveries"] if x.get("circleId")==gid)
        assert group_delivery["shared"] is True
        group_share=group_delivery["share"]
        direct=next(x for x in bv["deliveries"] if x["share"]!=link and not x.get("circleId"))
        assert direct["shared"]
        cv=await view(c,token=group_share)
        assert cv["current"]["answerUci"]=="" and cv["current"]["replies"]==[]
        assert cv["current"]["progress"]=="1 of 2 played"
        ct=next(x for x in cv["deliveries"] if x["share"]==group_share)["thread"]
        assert not cv["threads"]
        r=await c.post("/api/v1/compat/actions/comment",json={"input":{"thread":ct,"text":"spoiler"}})
        assert r.status_code==404
        r=await b.post(f"/api/v1/shares/{group_share}/attempts",json={"uci":"g1f3"})
        assert r.status_code==409
        cv=await view(c)
        r=await c.post(f"/api/v1/shares/{group_share}/attempts",json={"uci":"g1f3"})
        assert r.status_code==200,r.text
        assert len(r.json()["share"]["replies"])==2
        await cmd(c,"comment",thread=ct,text="Nice alternative!")
        bv=await view(b)
        assert any(m["text"]=="Nice alternative!" for t in bv["threads"] if t["id"]==ct for m in t["messages"])
        # Private external-link thread does not inherit the group discussion.
        external=next(x for x in bv["deliveries"] if x["share"]==link)
        assert not any(m["text"]=="Nice alternative!" for t in bv["threads"] if t["id"]==external["thread"] for m in t["messages"])
        av=await view(a)
        owner=next(x for x in av["challenges"] if x["token"]==challenge)
        assert len(owner["replies"])==2
        assert len(owner["tracking"]["destinations"])==3
        assert len([x for x in av["activity"] if x["kind"]=="move"])==2
        r=await a.get("/api/v1/me/weekly-recap")
        assert r.status_code==200,r.text
        recap=r.json()
        assert recap["endAt"]-recap["startAt"]==7*24*60*60*1000
        assert [recap[k] for k in ("positionsShared","positionsPlayed","movesReceived","playersReached")]==[1,0,2,2]
        milestones = {m["id"]:m for m in (await a.get("/api/v1/me/milestones")).json()["milestones"]}
        assert milestones["position_maker"]["current"] == 1
        assert milestones["circle_builder"]["current"] == 2
        br=await b.get("/api/v1/me/weekly-recap",params={"userId":aid})
        assert br.status_code==200,br.text
        assert [br.json()[k] for k in ("positionsShared","positionsPlayed","movesReceived","playersReached")]==[0,1,0,0]
        async with client(app) as guest:
            assert (await guest.get("/api/v1/me/weekly-recap")).status_code==401
        await cmd(a,"chatSend",conversation="group-"+gid,text="before newcomer")
        invite=next(g["invite"] for g in av["circles"] if g["id"]==gid)
        await cmd(d,"circleRequest",invite=invite)
        await cmd(a,"circleApprove",circle=gid,target=did,accept=True)
        dv=await view(d,token=group_share)
        assert "current" not in dv and not dv["deliveries"] and not dv["messages"]
        await cmd(c,"circleLeave",circle=gid)
        await cmd(c,"circleRequest",invite=invite)
        await cmd(a,"circleApprove",circle=gid,target=cid,accept=True)
        assert "current" not in await view(c,token=group_share)
        r=await a.get("/api/v1/me/weekly-recap")
        assert r.status_code==200,r.text
        assert r.json()["movesReceived"]==1 # group-only response is no longer visible
        # A canonical attempt outside the rolling window no longer counts.
        async with app.state.sessions() as db:
            await db.execute(update(Attempt).where(Attempt.id==uuid.UUID(attempt)).values(created_at=now()-timedelta(days=8)))
            await db.commit()
        r=await a.get("/api/v1/me/weekly-recap")
        assert r.status_code==200 and r.json()["movesReceived"]==0,r.text
        # Restore timestamp so the block path is tested independently.
        async with app.state.sessions() as db:
            await db.execute(update(Attempt).where(Attempt.id==uuid.UUID(attempt)).values(created_at=now()))
            await db.commit()
        await cmd(b,"block",target=aid)
        assert (await a.get("/api/v1/me/weekly-recap")).json()["movesReceived"]==0
        assert "current" not in await view(b,token=link)
        # Block removes the response from owner's visible aggregate.
        av=await view(a)
        assert all(x["playerId"]!=bid for x in next(x for x in av["challenges"] if x["token"]==challenge)["replies"])
        async with app.state.sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Attempt).where(Attempt.challenge_id==uuid.UUID(challenge)))==2
            assert await db.scalar(select(func.count()).select_from(Activity).where(Activity.attempt_id==uuid.UUID(attempt)))==1


@pytest.mark.asyncio
async def test_account_delete_transfer_and_reauth(app):
    suffix=uuid.uuid4().hex[:6]
    async with client(app) as a,client(app) as b:
        aid=await login(a,"x_"+suffix,"x_"+suffix)
        bid=await login(b,"y_"+suffix,"y_"+suffix)
        await cmd(a,"friend",target=bid);await cmd(b,"friend",target=aid)
        gid=await cmd(a,"circleCreate",name="Keep group",targets=[bid]);await cmd(b,"circleAnswer",circle=gid,accept=True)
        async with app.state.sessions() as db:
            await db.execute(update(Session).where(Session.user_id==uuid.UUID(aid)).values(auth_at=now()-timedelta(hours=1)))
            await db.commit()
        r=await a.request("DELETE","/api/v1/me",json={"confirm":"x_"+suffix})
        assert r.status_code==403 and r.json()["detail"]["code"]=="REAUTH_REQUIRED"
        from urllib.parse import parse_qs,urlsplit
        start=await a.get("/api/v1/auth/google/start",params={"purpose":"reauth","next":"/profile/delete"})
        state=parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        cb=await a.get("/api/v1/auth/google/callback",params={"code":"x_"+suffix,"state":state})
        assert cb.status_code==303,cb.text
        a.headers["x-csrf-token"]=(await a.get("/api/v1/session")).json()["csrfToken"]
        r=await a.request("DELETE","/api/v1/me",json={"confirm":"x_"+suffix})
        assert r.status_code==204,r.text
        assert (await a.get("/api/v1/session")).json()["state"]=="anonymous"
        bv=await view(b)
        assert next(x for x in bv["circles"] if x["id"]==gid)["owner"]==bid
