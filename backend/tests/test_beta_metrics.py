from datetime import timedelta
from uuid import uuid4
import json

import pytest

from app.auth import now
from app.beta_metrics import beta_report
from app.models import ShareStat
from test_core import PGN, app, client, login


@pytest.mark.asyncio
async def test_beta_metrics_real_funnel(app):
    suffix=uuid4().hex[:7]
    # Use one fixed end time and compare deltas; integration DB may contain
    # previous tests' retained accounts. Never export their IDs.
    end=now()+timedelta(minutes=5)
    async def report():
        async with app.state.sessions() as db:
            return await beta_report(db, 2, end)
    before=await report()
    names=["beta_a_"+suffix,"beta_b_"+suffix]
    async with client(app) as a, client(app) as b, client(app) as guest:
        owner=await login(a,names[0],names[0])
        player=await login(b,names[1],names[1])
        async def prepare(c, key, ply):
            r=await c.post("/api/v1/games/import",json={"mode":"pgn","provider":"chesscom","username":"alice","pgn":PGN})
            assert r.status_code==200,r.text
            game=r.json()["games"][0]["id"]
            r=await c.post("/api/v1/challenges",json={"gameId":game,"plyIndex":ply,"question":"private beta prompt"},headers={"Idempotency-Key":key+suffix})
            assert r.status_code==201,r.text
            return r.json()["id"]
        cid=await prepare(a,"a",0)
        base="/api/v1/challenges/"+cid
        # Prepared is not yet shared; anonymous users cannot access a report.
        mid=await report()
        assert mid["completedSocialLoops"]==before["completedSocialLoops"]
        assert mid["newAccountActivation"]["prepared_position"]-before["newAccountActivation"]["prepared_position"]==1
        assert mid["newAccountActivation"]["shared_or_created_link"]==before["newAccountActivation"]["shared_or_created_link"]
        assert (await guest.get("/api/v1/beta-metrics")).status_code==404
        r=await a.post(base+"/shares/link")
        assert r.status_code==200,r.text
        share=r.json()["shareId"]
        path="/api/v1/shares/"+share
        for kind in ("open","pick","signin"):
            assert (await guest.post(path+"/events",json={"kind":kind,"source":"wa"})).status_code==204
        assert (await guest.post(path+"/events",json={"kind":"pick","uci":"d2d4"})).status_code==422
        assert (await guest.post(path+"/events",json={"kind":"played"})).status_code==422
        assert (await b.post(path+"/accept")).status_code==200
        move=await b.post(path+"/attempts",json={"uci":"d2d4"})
        assert move.status_code==200,move.text
        assert (await b.post(path+"/attempts",json={"uci":"d2d4"})).status_code==200
        assert (await a.post("/api/v1/responses/"+cid+"/read",json={"attemptIds":[move.json()["attemptId"]]})).status_code==204
        # Repeating the read remains idempotent.
        assert (await a.post("/api/v1/responses/"+cid+"/read",json={"attemptIds":[move.json()["attemptId"]]})).status_code==204
        first_reply=await report()
        assert first_reply["recipientToCreator"]["firstTimeResponders"]-before["recipientToCreator"]["firstTimeResponders"]==1
        assert first_reply["recipientToCreator"]["becameCreators"]==before["recipientToCreator"]["becameCreators"]
        reply=await prepare(b,"b",2)
        assert (await b.post("/api/v1/challenges/"+reply+"/shares/link")).status_code==200
        after=await report()
        for k in ("creators_with_responses","positions_with_responses","creators_viewed_responses"):
            assert after["completedSocialLoops"][k]-before["completedSocialLoops"][k]==1
        expected={"new_named_accounts":2,"imported":2,"prepared_position":2,"shared_or_created_link":2,"played":1,"received_reply":1,"viewed_response":1}
        assert {k:after["newAccountActivation"][k]-before["newAccountActivation"][k] for k in expected}==expected
        assert after["recipientToCreator"]["firstTimeResponders"]-before["recipientToCreator"]["firstTimeResponders"]==1
        assert after["recipientToCreator"]["becameCreators"]-before["recipientToCreator"]["becameCreators"]==1
        for k in ("opens","picks","signins","accepted","played"):
            assert after["externalLinkEvents"][k]-before["externalLinkEvents"][k]==1
        assert after["activity"]["active_accounts"]-before["activity"]["active_accounts"]==2
        assert after["activity"]["authors_viewed_responses"]-before["activity"]["authors_viewed_responses"]==1
        assert after["externalLinkEvents"]["opensByChannel"].get("wa",0)-before["externalLinkEvents"]["opensByChannel"].get("wa",0)==1
        # Repeating a link on the same position doesn't count as a second position.
        assert (await a.post(base+"/shares/link", json={"label":"second audience"})).status_code==200
        assert (await report())["newAccountActivation"]["shared_two_positions"]==after["newAccountActivation"]["shared_two_positions"]
        second=await prepare(a,"a_second",2)
        assert (await a.post("/api/v1/challenges/"+second+"/shares/link")).status_code==200
        assert (await a.patch("/api/v1/me",json={"chesscom":"alice"})).status_code==200
        repeat=await report()
        assert repeat["newAccountActivation"]["shared_two_positions"]-after["newAccountActivation"]["shared_two_positions"]==1
        assert repeat["newAccountActivation"]["currently_linked"]-after["newAccountActivation"]["currently_linked"]==1
        assert (await a.patch("/api/v1/me",json={"chesscom":None})).status_code==200
        output=json.dumps(repeat)
        for secret in (owner,player,share,*names,"d2d4","private beta prompt"):
            assert secret not in output
        # Closed links remain opaque and cannot inflate counters.
        assert (await a.post(base+"/close")).status_code==200
        assert (await guest.post(path+"/events",json={"kind":"pick"})).status_code==204
        assert (await report())["externalLinkEvents"]["picks"]==after["externalLinkEvents"]["picks"]
        assert list(ShareStat.__table__.columns.keys())==["share_id","day","source","opens","picks","signins","accepted","played"]
        # Ignore invalid UUID events without disclosing whether any link exists.
        assert (await guest.post("/api/v1/shares/00000000-0000-0000-0000-000000000000/events",json={"kind":"pick"})).status_code==204
