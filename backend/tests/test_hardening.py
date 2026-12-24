"""Security, retry and realistic small-beta contention tests against real PostgreSQL."""
import asyncio
import secrets
import statistics
import time
from datetime import timedelta
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import event, func, select, text, update

from app.auth import csrf_token, digest, now
from app.bootstrap import challenge_view, preload_owner_positions
from app.models import Activity, Challenge, Draft, Game, RateBucket, Session, Share, User
from app.social_policy import visible_attempts
from test_core import PGN, app, client, login, SECRET, ORIGIN
from test_social import cmd


async def seed_session(app, handle=None, user_id=None):
    """Test-only direct DB insertion. There is no application test-login endpoint."""
    raw = secrets.token_urlsafe(32)
    async with app.state.sessions() as db:
        if user_id is None:
            user = User(handle=handle or "t_" + uuid4().hex[:12])
            db.add(user)
            await db.flush()
            user_id = user.id
        db.add(Session(user_id=UUID(str(user_id)), token_hash=digest(raw),
                       auth_at=now(), last_seen_at=now(), expires_at=now()+timedelta(days=1)))
        await db.commit()
    c = client(app)
    c.cookies.set(app.state.config.cookie_name, raw)
    c.headers["x-csrf-token"] = csrf_token(app.state.config.csrf_secret.get_secret_value(),raw)
    return c, str(user_id)


async def create_position(c):
    imported = await c.post("/api/v1/games/import", json={
        "mode":"pgn","provider":"pgn","username":"alice","pgn":PGN})
    assert imported.status_code == 200, imported.text
    game = imported.json()["games"][0]["id"]
    body = {"gameId":game,"plyIndex":2,"question":"What move?","note":"private","includeLink":False}
    return body


@pytest.mark.asyncio
async def test_body_limits_and_rate_headers(app):
    c, _ = await seed_session(app)
    async with c:
        async def chunks():
            for _ in range(4):
                yield b"x"*50_000
        rejected=await c.post("/api/v1/games/import",content=chunks(),headers={"Content-Type":"application/json"})
        assert rejected.status_code==413
        bad=await c.post("/api/v1/games/import",content="not json",headers={"Content-Type":"text/plain"})
        assert bad.status_code==415
        invalid=await c.post("/api/v1/games/import",json={"fake":True})
        assert invalid.status_code==422 and "fake" not in invalid.text
        assert invalid.headers["cache-control"]=="no-store, private"
        assert invalid.headers["x-request-id"]
        assert (await c.get("/api/v1/bootstrap",params={"token":"a"*2100})).status_code==413
        assert (await c.post("/api/v1/compat/actions/circleCreate",json={"input":{"name":"nul\u0000name"}})).status_code==422
        assert (await c.post("/api/v1/auth/logout",headers={"Origin":"https://evil.example"})).status_code==403
        assert (await c.get("/api/v1/session",headers={"x-samemove-bff":"wrong"})).status_code==404


@pytest.mark.asyncio
async def test_account_rate_limit_across_sessions_and_fake_cookies(app):
    a, uid = await seed_session(app)
    b, _ = await seed_session(app, user_id=uid)
    async with a,b:
        for i in range(6):
            r=await (a if i%2 else b).post("/api/v1/games/import", json={"mode":"invalid"})
            assert r.status_code==422
        rejected=await b.post("/api/v1/games/import",json={})
        assert rejected.status_code==429 and 1<=int(rejected.headers["Retry-After"])<=60
        # fake rotating cookie cannot acquire an account quota. Separate, unique test network.
        async with client(app) as anon:
            anon.headers["x-samemove-client-ip"]="2001:db8:"+uuid4().hex[:4]+"::1"
            for _ in range(6):
                anon.cookies.set("samemove_session",secrets.token_urlsafe(32))
                assert (await anon.post("/api/v1/games/import",json={})).status_code==422
            anon.cookies.set("samemove_session",secrets.token_urlsafe(32))
            assert (await anon.post("/api/v1/games/import",json={})).status_code==429
        async with app.state.sessions() as db:
            bucket=await db.scalar(select(RateBucket).where(RateBucket.principal==digest("user:"+uid),RateBucket.action=="import"))
            assert bucket.count==6


@pytest.mark.asyncio
async def test_projection_invalidation_spoilers_and_session_revocation(app):
    a, aid=await seed_session(app)
    b, bid=await seed_session(app)
    async with a,b:
        first=(await a.get("/api/v1/bootstrap")).json()
        assert first["user"]["id"]==aid
        repeat=(await a.get("/api/v1/bootstrap",params={"known":first["version"]})).json()
        assert repeat.get("unchanged")==True
        # Validator cannot be reused by another account or another requested resource.
        other=(await b.get("/api/v1/bootstrap",params={"known":first["version"]})).json()
        assert other["user"]["id"]==bid and "unchanged" not in other
        body=await create_position(a)
        published=await a.post("/api/v1/challenges",json=body,headers={"Idempotency-Key":"poll-publish"})
        cid=published.json()["id"]
        sid=(await a.post(f"/api/v1/challenges/{cid}/shares/link")).json()["shareId"]
        preview=(await b.get("/api/v1/bootstrap",params={"token":sid})).json()
        assert preview["current"]["answerUci"]=="" and not preview["current"]["gamePgn"]
        r=await b.post(f"/api/v1/shares/{sid}/accept")
        assert r.status_code==200
        before=(await a.get("/api/v1/bootstrap")).json()
        assert (await b.post(f"/api/v1/shares/{sid}/attempts",json={"uci":"f1c4"})).status_code==200
        changed=(await a.get("/api/v1/bootstrap",params={"known":before["version"]})).json()
        assert changed["challenges"][0]["replies"][0]["uci"]=="f1c4"
        assert changed["version"]!=before["version"]
        owner_deep=(await a.get("/api/v1/bootstrap",params={"token":cid})).json()
        assert owner_deep["current"]==next(c for c in owner_deep["challenges"] if c["token"]==cid)
        recipient_deep=(await b.get("/api/v1/bootstrap",params={"token":sid})).json()
        assert recipient_deep["current"]==next(c for c in recipient_deep["challenges"] if c["token"]==sid)
        # The read-only projection cache is viewer- and audience-scoped, and
        # repeated activity notifications don't repeat the attempts query.
        async with app.state.sessions() as db:
            await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            db.info["projection_cache"]={}
            challenge=await db.get(Challenge,UUID(cid))
            share=await db.get(Share,UUID(sid))
            connection=await db.connection()
            statements=[]
            def count_attempt_queries(conn, cursor, statement, parameters, context, executemany):
                if "FROM attempts" in statement: statements.append(statement)
            event.listen(connection.sync_connection,"before_cursor_execute",count_attempt_queries)
            try:
                first=await visible_attempts(db,challenge,UUID(aid))
                assert len(first)==1
                count=len(statements)
                assert count>=1
                assert await visible_attempts(db,challenge,UUID(aid))==first
                assert len(statements)==count
                scoped=await visible_attempts(db,challenge,UUID(bid),share)
                assert len(scoped)==1 and len(statements)>count
                # A batched owner projection must preserve the same DTO and
                # reuse the preloaded attempts rather than querying per challenge.
                expected=await challenge_view(db,challenge,UUID(aid))
                db.info["projection_cache"]={}
                await preload_owner_positions(db,[challenge])
                count=len(statements)
                actual=await challenge_view(db,challenge,UUID(aid))
                assert actual==expected
                assert len(statements)==count
            finally:
                event.remove(connection.sync_connection,"before_cursor_execute",count_attempt_queries)
        # Logout-all remains effective even with a previous validator.
        b2,_=await seed_session(app,user_id=bid)
        async with b2:
            cached=(await b2.get("/api/v1/bootstrap",params={"token":sid})).json()
            assert cached["current"]["answerUci"]=="g1f3"
            assert (await b.post("/api/v1/auth/logout-all")).status_code==204
            revoked=(await b2.get("/api/v1/bootstrap",params={"token":sid,"known":cached["version"]})).json()
            assert "user" not in revoked and revoked["current"]["answerUci"]==""


@pytest.mark.asyncio
async def test_draft_conflict_and_retry_after_lost_response(app):
    a, _=await seed_session(app)
    async with a:
        body=await create_position(a)
        first=await a.put("/api/v1/draft",json={**body,"expectedRevision":0})
        revision=first.json()["revision"]
        second=await a.put("/api/v1/draft",json={**body,"expectedRevision":revision})
        newer=second.json()["revision"]
        assert newer!=revision
        conflict=await a.post("/api/v1/challenges",json={**body,"draftRevision":revision},headers={"Idempotency-Key":"stale-draft"})
        assert conflict.status_code==409
        key={"Idempotency-Key":"lost-response-key"}
        published=await a.post("/api/v1/challenges",json={**body,"draftRevision":newer},headers=key)
        assert published.status_code==201,published.text
        # Client missed first response and recreated an identical draft. Same semantic receipt.
        draft=await a.put("/api/v1/draft",json={**body,"expectedRevision":0})
        retry=await a.post("/api/v1/challenges",json={**body,"draftRevision":draft.json()["revision"]},headers=key)
        assert retry.status_code==201 and retry.json()["id"]==published.json()["id"]
        assert (await a.get("/api/v1/draft")).json()["draft"] is None
        assert len((await a.get("/api/v1/responses")).json()["positions"])==1


@pytest.mark.asyncio
async def test_provider_wait_does_not_block_other_users_and_admission(app,monkeypatch):
    from app import games
    importer,_=await seed_session(app)
    other,_=await seed_session(app)
    entered=asyncio.Event(); release=asyncio.Event()
    async def slow(*args):
        entered.set()
        await release.wait()
        return [],[],None
    monkeypatch.setattr(games,"chesscom_import",slow)
    body={"mode":"player","provider":"chesscom","username":"alice"}
    async with importer,other:
        tasks=[asyncio.create_task(importer.post("/api/v1/games/import",json=body)) for _ in range(app.state.config.max_imports)]
        try:
            await asyncio.wait_for(entered.wait(),timeout=2)
            for _ in range(100):
                if app.state.imports==app.state.config.max_imports:break
                await asyncio.sleep(.01)
            assert app.state.imports==app.state.config.max_imports
            over=await other.post("/api/v1/games/import",json=body)
            assert over.status_code==503 and over.json()["detail"]["code"]=="BUSY"
            # Crucially, other writes and reads work while the provider is stalled.
            assert (await asyncio.wait_for(other.patch("/api/v1/me",json={"chesscom":"other"}),timeout=2)).status_code==200
            assert (await asyncio.wait_for(other.get("/api/v1/bootstrap"),timeout=2)).status_code==200
        finally:
            release.set()
            results=await asyncio.gather(*tasks)
        assert all(r.status_code==200 for r in results)
        assert app.state.imports==app.state.inflight==0


@pytest.mark.asyncio
async def test_concurrent_polling_burst(app):
    # Distinct authenticated sessions, real SQL and middleware. Not an internet/cloud benchmark.
    users=[await seed_session(app) for _ in range(20)]
    async def poll(c,known=None):
        start=time.perf_counter()
        r=await c.get("/api/v1/bootstrap",params={"known":known} if known else None)
        return r,time.perf_counter()-start
    try:
        initial=await asyncio.gather(*(poll(c) for c,_ in users))
        assert all(r.status_code==200 for r,_ in initial),[(r.status_code,r.text) for r,_ in initial if r.status_code!=200]
        known=[r.json()["version"] for r,_ in initial]
        timings=[]
        unchanged=0
        for _ in range(5):
            batch=await asyncio.gather(*(poll(c,v) for (c,_),v in zip(users,known)))
            assert all(r.status_code==200 for r,_ in batch)
            for i,(r,t) in enumerate(batch):
                timings.append(t)
                v=r.json();known[i]=v["version"];unchanged+=int(v.get("unchanged",False))
        print(f"20 concurrent clients, 100 conditional polls: median={statistics.median(timings)*1000:.1f}ms, p95={statistics.quantiles(timings,n=20)[18]*1000:.1f}ms, unchanged={unchanged}/100")
        assert unchanged>=80
        # A burst well above admission limit deliberately receives bounded 503 instead of DB overload.
        burst=await asyncio.gather(*(poll(users[i%20][0],known[i%20]) for i in range(60)))
        assert all(r.status_code in (200,503) for r,_ in burst)
        assert any(r.status_code==503 and r.json()["detail"]["code"]=="BUSY" for r,_ in burst)
        assert app.state.inflight==0
    finally:
        await asyncio.gather(*(c.aclose() for c,_ in users))


@pytest.mark.asyncio
async def test_block_then_refriend_allows_new_direct_delivery(app):
    a, aid=await seed_session(app)
    b, bid=await seed_session(app)
    async with a,b:
        await cmd(a,"friend",target=bid);await cmd(b,"friendAccept",target=aid)
        body=await create_position(a)
        cid=(await a.post("/api/v1/challenges",json=body,headers={"Idempotency-Key":"direct-block-key"})).json()["id"]
        async def send():
            r=await a.post(f"/api/v1/challenges/{cid}/shares",json={"targetUserIds":[bid]})
            assert r.status_code==200,r.text
        await send()
        original=(await b.get("/api/v1/bootstrap")).json()["deliveries"][0]["share"]
        await cmd(b,"block",target=aid)
        assert (await b.get(f"/api/v1/shares/{original}")).status_code==404
        await cmd(b,"unblock",target=aid)
        assert (await b.get(f"/api/v1/shares/{original}")).status_code==410
        await cmd(a,"friend",target=bid);await cmd(b,"friendAccept",target=aid)
        await send()
        new=(await b.get("/api/v1/bootstrap")).json()["deliveries"][0]["share"]
        assert original!=new

@pytest.mark.asyncio
async def test_populated_group_parallel_reads_and_reply(app):
    """Eight friends, five actual shared positions and one reader per member."""
    clients=[await seed_session(app) for _ in range(8)]
    owner,aid=clients[0]
    peers=clients[1:]
    try:
        for c,pid in peers:
            await cmd(owner,"friend",target=pid)
            await cmd(c,"friendAccept",target=aid)
        gid=await cmd(owner,"circleCreate",name="Load fixture",targets=[pid for _,pid in peers])
        for c,_ in peers:await cmd(c,"circleAnswer",circle=gid,accept=True)
        body=await create_position(owner)
        for i in range(5):
            cid=(await owner.post("/api/v1/challenges",json={**body,"question":f"Position {i}"},headers={"Idempotency-Key":f"load-publish-{i}"})).json()["id"]
            r=await owner.post(f"/api/v1/challenges/{cid}/shares",json={"groupIds":[gid]})
            assert r.status_code==200,r.text
        initial=(await peers[0][0].get("/api/v1/bootstrap")).json()
        assert len(initial["deliveries"])==5
        share=initial["deliveries"][0]["share"]
        # Concurrent writes and full populated snapshots must not deadlock or reveal spoilers.
        senders=[c for c,_ in peers[:4]]
        readers=[owner]+[c for c,_ in peers[4:]]
        started=time.perf_counter()
        results=await asyncio.gather(
            *(c.post(f"/api/v1/shares/{share}/attempts",json={"uci":"f1c4"}) for c in senders),
            *(c.get("/api/v1/bootstrap",params={"token":share}) for c in readers),
        )
        print(f"Populated 8-member group, 5 posts, 35 deliveries + concurrent guesses/readers: {(time.perf_counter()-started)*1000:.1f}ms total")
        assert all(r.status_code==200 for r in results),[(r.status_code,r.text[:150]) for r in results]
        for r in results[len(senders)+1:]:
            assert r.json()["current"]["answerUci"]=="" and r.json()["current"]["replies"]==[]
        final=(await owner.get("/api/v1/bootstrap")).json()
        tracked=next(x for x in final["challenges"] if len(x["replies"])==4)
        assert len({r["playerId"] for r in tracked["replies"]})==4
    finally:
        await asyncio.gather(*(c.aclose() for c,_ in clients))


@pytest.mark.asyncio
async def test_cursor_history_and_deep_link_authorization(app):
    a, aid=await seed_session(app)
    b, _=await seed_session(app)
    async with a,b:
        body=await create_position(a)
        from app.models import Game
        # Seed older rows directly for a precise pagination boundary. Same user, distinct PGN hash.
        async with app.state.sessions() as db:
            game=await db.get(Game,UUID(body["gameId"]))
            from sqlalchemy import inspect
            mapper=inspect(Game)
            cols={p.key:getattr(game,p.key) for p in mapper.column_attrs if p.key not in {"id","created_at","pgn_hash"}}
            older=Game(**cols,pgn_hash="a"*64,created_at=now()-timedelta(days=2))
            db.add(older);await db.flush();older_id=str(older.id)
            await db.commit()
        page=(await a.get("/api/v1/games",params={"limit":1})).json()
        assert page["games"][0]["id"]==body["gameId"] and page["nextCursor"]==body["gameId"]
        older_page=(await a.get("/api/v1/games",params={"before":page["nextCursor"]})).json()
        assert [g["id"] for g in older_page["games"]]==[older_id]
        assert (await b.get("/api/v1/games",params={"before":page["nextCursor"]})).status_code==404
        ids=[]
        for i in range(2):
            r=await a.post("/api/v1/challenges",json={**body,"question":str(i)},headers={"Idempotency-Key":f"cursor-test-{i}"})
            ids.append(r.json()["id"])
        r=await a.get("/api/v1/history/responses",params={"before":ids[-1]})
        assert [c["token"] for c in r.json()["positions"]]==[ids[0]]
        assert (await b.get("/api/v1/history/responses",params={"before":ids[-1]})).status_code==404
        assert (await a.get("/api/v1/bootstrap",params={"token":ids[0]})).json()["current"]["token"]==ids[0]

@pytest.mark.asyncio
async def test_admission_logs_route_not_query_or_credentials(app, caplog):
    import logging
    async with client(app) as c:
        app.state.inflight=app.state.config.max_inflight
        try:
            with caplog.at_level(logging.WARNING, logger="uvicorn.error"):
                r=await c.get("/api/v1/bootstrap",params={"token":"private-query-marker"})
            assert r.status_code==503
            assert r.headers["retry-after"]=="5"
            lines=[record.getMessage() for record in caplog.records if "request_summary" in record.getMessage()]
            assert any("route=/api/v1/bootstrap" in line and "code=BUSY" in line and r.headers["x-request-id"] in line for line in lines)
            assert all("private-query-marker" not in line and SECRET not in line for line in lines)
        finally:
            app.state.inflight=0

@pytest.mark.asyncio
async def test_atomic_unlisted_publish_is_opt_in_and_retry_safe(app):
    a, _ = await seed_session(app)
    b, _ = await seed_session(app)
    async with a, b:
        body = await create_position(a)
        legacy = await a.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "legacy-publish-test"})
        assert legacy.status_code == 201
        cid_legacy = legacy.json()["id"]
        payload = {**body, "prepareLink": True}
        headers = {"Idempotency-Key": "atomic-publish-test"}
        r = await a.post("/api/v1/challenges", json=payload, headers=headers)
        assert r.status_code == 201, r.text
        cid = r.json()["id"]
        snapshot = (await a.get("/api/v1/bootstrap")).json()
        assert snapshot["features"]["atomicShare"] is True
        positions = {c["token"]: c for c in snapshot["challenges"]}
        assert "linkId" not in positions[cid_legacy]
        sid = positions[cid]["linkId"]
        assert positions[cid]["publicListed"] is False
        assert positions[cid]["tracking"]["destinations"][0]["linkScope"] == "default"
        guest = await b.get(f"/api/v1/shares/{sid}")
        assert guest.status_code == 200
        assert "answerUci" not in guest.json() and "gamePgn" not in guest.json()
        assert guest.json().get("note") is None
        retry = await a.post("/api/v1/challenges", json=payload, headers=headers)
        assert retry.status_code == 201 and retry.json()["id"] == cid
        assert (await a.post(f"/api/v1/challenges/{cid}/shares/link", json={})).json()["shareId"] == sid
        named = await a.post(f"/api/v1/challenges/{cid}/shares/link", json={"label": "Study group"})
        assert named.status_code == 200 and named.json()["shareId"] != sid
        assert (await a.delete(f"/api/v1/challenges/{cid}/shares/link/{sid}")).status_code == 204
        retry = await a.post("/api/v1/challenges", json=payload, headers=headers)
        assert retry.status_code == 201 and retry.json()["id"] == cid
        snapshot = (await a.get("/api/v1/bootstrap")).json()
        position = next(c for c in snapshot["challenges"] if c["token"] == cid)
        assert "linkId" not in position
        assert position["tracking"]["everShared"]
        assert (await b.get(f"/api/v1/shares/{sid}")).status_code == 410


@pytest.mark.asyncio
async def test_bootstrap_stage_logs_are_correlated_and_redacted(app, caplog, monkeypatch):
    from types import SimpleNamespace
    import importlib
    import itertools
    import logging

    bootstrap_module = importlib.import_module("app.bootstrap")
    clock = itertools.count()
    monkeypatch.setattr(bootstrap_module, "time", SimpleNamespace(perf_counter=lambda: next(clock)))
    a, _ = await seed_session(app)
    async with a:
        with caplog.at_level(logging.INFO, logger="uvicorn.error"):
            r = await a.get("/api/v1/bootstrap", params={"token": "private-query-marker"})
        assert r.status_code == 200
        lines = [record.getMessage() for record in caplog.records if "bootstrap_profile" in record.getMessage()]
        assert any("workspace_dto" in line and r.headers["x-request-id"] in line for line in lines)
        assert all("private-query-marker" not in line and SECRET not in line for line in lines)
