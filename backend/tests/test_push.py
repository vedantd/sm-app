import asyncio
import hashlib
import json
import threading
import time
import uuid
from datetime import timedelta
from types import SimpleNamespace
from uuid import UUID

import pytest
from pywebpush import WebPushException
from sqlalchemy import func, select, update

from app import auth, push
from app.config import Settings
from app.main import create_app
from app.models import Activity, PushSubscription
from test_core import ORIGIN, PGN, SECRET, client, login
from test_social import cmd, view

GOOD = "https://fcm.googleapis.com/fcm/send/"
GONE = "https://updates.push.services.mozilla.com/wpush/v2/"
KEYS = {"p256dh": "B" + "x" * 86, "auth": "a" * 22}


@pytest.fixture
async def push_app(monkeypatch):
    import os
    url = os.getenv("SAMEMOVE_DATABASE_URL")
    if not url:
        pytest.skip("SAMEMOVE_DATABASE_URL required for PostgreSQL integration tests")
    config = Settings(environment="test", database_url=url, public_origin=ORIGIN, bff_secret=SECRET,
                      csrf_secret="csrf-secret-long" * 3, google_client_id="test-client",
                      google_client_secret="test-secret", provider_user_agent="SameMove test",
                      vapid_public_key="BPublicKeyForTests", vapid_private_key="private-key", vapid_subject="mailto:t@example.com")

    async def google(cfg, code, verifier, nonce):
        return "test-subject:" + code
    monkeypatch.setattr(auth, "verify_google", google)
    sent = []

    def sender(info, data, **kwargs):
        sent.append((info["endpoint"], json.loads(data)))
        if info["endpoint"].startswith(GONE):
            raise WebPushException("gone", response=SimpleNamespace(status_code=410))
        return SimpleNamespace(status_code=201)
    monkeypatch.setattr(push.state, "sender", sender)
    application = create_app(config)
    async with application.router.lifespan_context(application):
        application.state.sent = sent
        yield application


async def challenge(c, question="What move?"):
    game = (await c.post("/api/v1/games/import", json={"mode": "pgn", "provider": "chesscom", "username": "alice", "pgn": PGN})).json()["games"][0]["id"]
    position = {"gameId": game, "plyIndex": 2, "question": question, "note": ""}
    draft = (await c.put("/api/v1/draft", json={**position, "expectedRevision": 0})).json()
    r = await c.post("/api/v1/challenges", json={**position, "draftRevision": draft["revision"]}, headers={"Idempotency-Key": uuid.uuid4().hex})
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def subscribe(c, endpoint):
    r = await c.post("/api/v1/me/push-subscriptions", json={"endpoint": endpoint, **KEYS})
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_push_copy_preferences_and_cleanup(push_app):
    sent = push_app.state.sent
    suffix = uuid.uuid4().hex[:6]
    async with client(push_app) as a, client(push_app) as b:
        aid = await login(a, "pa_" + suffix, "pa_" + suffix)
        bid = await login(b, "pb_" + suffix, "pb_" + suffix)
        bad = await b.post("/api/v1/me/push-subscriptions", json={"endpoint": "https://evil.test/push", **KEYS})
        assert bad.status_code == 422
        good, gone = GOOD + suffix, GONE + suffix
        await subscribe(b, good)
        await subscribe(b, gone)
        await subscribe(a, GOOD + "a" + suffix)
        assert (await view(b))["pushKey"] == "BPublicKeyForTests"
        await cmd(a, "friend", target=bid)
        await cmd(b, "friendAccept", target=aid)
        await push.drain()
        titles = [m["title"] for e, m in sent if e == good]
        assert titles == [f"@pa_{suffix} wants to be friends"]
        assert any(m["title"] == f"You and @pb_{suffix} are now friends" for _, m in sent)
        async with push_app.state.sessions() as db:
            remaining = (await db.scalars(select(PushSubscription.endpoint).where(PushSubscription.user_id == UUID(bid)))).all()
            assert remaining == [good]  # 410 Gone subscriptions are removed
        sent.clear()
        cid = await challenge(a, "Free queen?")
        r = await a.post(f"/api/v1/challenges/{cid}/shares", json={"targetUserIds": [bid]})
        assert r.status_code == 200 and r.json()["alreadyPlayed"] == []
        await push.drain()
        [(endpoint, message)] = sent
        assert endpoint == good and message["title"] == f"@pa_{suffix} sent you a position"
        assert isinstance(message["count"], int) and message["count"] >= 1
        assert "Free queen?" in message["body"] and message["url"].startswith("/play/")
        # Discussions off: chat messages no longer push, but invites still do.
        sent.clear()
        await cmd(b, "preferences", discussions=False)
        await cmd(a, "chatSend", conversation="person-" + bid, text="hello there")
        await push.drain()
        assert sent == []
        await cmd(b, "preferences", discussions=True)
        await cmd(a, "chatSend", conversation="person-" + bid, text="hello again")
        await push.drain()
        assert sent[-1][1]["title"] == "@pa_" + suffix and sent[-1][1]["body"] == "hello again"
        assert sent[-1][1]["url"] == "/chat/person-" + aid
        # Responding notifies the author.
        sent.clear()
        share = next(d["share"] for d in (await view(b))["deliveries"] if d["challenge"] == cid)
        assert (await b.post(f"/api/v1/shares/{share}/attempts", json={"uci": "g1f3"})).status_code == 200
        await push.drain()
        assert [m["title"] for _, m in sent] == [f"@pb_{suffix} played your position"]
        assert (await a.request("DELETE", "/api/v1/me/push-subscriptions", json={"endpoint": GOOD + "a" + suffix})).status_code == 200
        async with push_app.state.sessions() as db:
            assert await db.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.user_id == UUID(aid))) == 0


@pytest.mark.asyncio
async def test_devices_are_listed_removed_and_tested_individually(push_app):
    sent = push_app.state.sent
    suffix = uuid.uuid4().hex[:6]
    async with client(push_app) as a, client(push_app) as b:
        await login(a, "da_" + suffix, "da_" + suffix)
        await login(b, "db_" + suffix, "db_" + suffix)
        phone, laptop = "https://web.push.apple.com/Q" + suffix, GOOD + "laptop" + suffix
        r = await a.post("/api/v1/me/push-subscriptions", json={"endpoint": phone, **KEYS, "label": "iPhone · Home Screen app", "platform": "ios"})
        assert r.status_code == 200, r.text
        await a.post("/api/v1/me/push-subscriptions", json={"endpoint": laptop, **KEYS, "label": "Mac · Chrome", "platform": "desktop"})
        bad = await a.post("/api/v1/me/push-subscriptions", json={"endpoint": laptop, **KEYS, "label": "<script>"})
        assert bad.status_code == 422
        unlabeled = "https://web.push.apple.com/U" + suffix
        await b.post("/api/v1/me/push-subscriptions", json={"endpoint": unlabeled, **KEYS})
        found = (await view(a))["pushDevices"]
        assert {d["label"]: d["platform"] for d in found} == {"iPhone · Home Screen app": "ios", "Mac · Chrome": "desktop"}
        assert "endpoint" not in json.dumps(found) and "web.push.apple.com" not in json.dumps(found)
        assert (await view(b))["pushDevices"][0]["platform"] == "ios"
        tags = {d["label"]: d["tag"] for d in found}
        assert tags["iPhone · Home Screen app"] == hashlib.sha256(phone.encode()).hexdigest()[:16]
        # Test push goes to exactly the requested device.
        sent.clear()
        r = await a.post("/api/v1/me/push-subscriptions/test", json={"endpoint": phone})
        assert r.json() == {"delivered": True}
        assert [(e, m["title"]) for e, m in sent] == [(phone, "Notifications are on")]
        assert "iPhone · Home Screen app" in sent[0][1]["body"]
        assert (await b.post("/api/v1/me/push-subscriptions/test", json={"endpoint": phone})).status_code == 404
        # Someone else can't remove your device; you can.
        phone_id = next(d["id"] for d in found if d["platform"] == "ios")
        await b.delete(f"/api/v1/me/push-subscriptions/{phone_id}")
        assert len((await view(a))["pushDevices"]) == 2
        assert (await a.delete(f"/api/v1/me/push-subscriptions/{phone_id}")).status_code == 200
        assert [d["label"] for d in (await view(a))["pushDevices"]] == ["Mac · Chrome"]


@pytest.mark.asyncio
async def test_device_test_does_not_block_other_writes(push_app, monkeypatch):
    suffix = uuid.uuid4().hex[:6]
    async with client(push_app) as a, client(push_app) as b:
        await login(a, "ta_" + suffix, "ta_" + suffix)
        await login(b, "tb_" + suffix, "tb_" + suffix)
        endpoint = GOOD + "slow" + suffix
        await subscribe(a, endpoint)
        sending = threading.Event()

        def slow(info, data, **kwargs):
            sending.set()
            time.sleep(2)
            return SimpleNamespace(status_code=201)
        monkeypatch.setattr(push.state, "sender", slow)
        test = asyncio.create_task(a.post("/api/v1/me/push-subscriptions/test", json={"endpoint": endpoint}))
        while not sending.is_set():
            await asyncio.sleep(0.01)
        started = time.monotonic()
        await cmd(b, "preferences", discussions=False)
        assert time.monotonic() - started < 1.5  # not queued behind the slow push service
        assert (await test).json() == {"delivered": True}
        async with push_app.state.sessions() as db:
            assert await db.scalar(select(PushSubscription.last_success_at).where(PushSubscription.endpoint == endpoint))


@pytest.mark.asyncio
async def test_dispatch_holds_no_connection_while_sending(push_app, monkeypatch):
    suffix = uuid.uuid4().hex[:6]
    pool = push_app.state.sessions.kw["bind"].sync_engine.pool
    async with client(push_app) as a, client(push_app) as b:
        await login(a, "ha_" + suffix, "ha_" + suffix)
        bid = await login(b, "hb_" + suffix, "hb_" + suffix)
        await cmd(a, "friend", target=bid)
        await push.drain()
        ok, gone = GOOD + "h" + suffix, GONE + "h" + suffix
        await subscribe(b, ok)
        await subscribe(b, gone)
    async with push_app.state.sessions() as db:
        [activity] = (await db.scalars(select(Activity.id).where(Activity.recipient_id == UUID(bid), Activity.kind == "friend"))).all()
    in_use = []

    def sender(info, data, **kwargs):
        in_use.append(pool.checkedout())
        if info["endpoint"].startswith(GONE):
            raise WebPushException("gone", response=SimpleNamespace(status_code=410))
        return SimpleNamespace(status_code=201)
    monkeypatch.setattr(push.state, "sender", sender)
    await push.deliver([activity])
    assert in_use == [0, 0]
    async with push_app.state.sessions() as db:
        rows = (await db.execute(select(PushSubscription.endpoint, PushSubscription.last_success_at)
                                 .where(PushSubscription.user_id == UUID(bid)))).all()
    assert [endpoint for endpoint, _ in rows] == [ok] and rows[0][1] is not None


@pytest.mark.asyncio
async def test_muted_group_and_thread_do_not_push(push_app):
    sent = push_app.state.sent
    suffix = uuid.uuid4().hex[:6]
    async with client(push_app) as a, client(push_app) as b:
        aid = await login(a, "ma_" + suffix, "ma_" + suffix)
        bid = await login(b, "mb_" + suffix, "mb_" + suffix)
        await cmd(a, "friend", target=bid)
        await cmd(b, "friendAccept", target=aid)
        gid = await cmd(a, "circleCreate", name="Muted club", targets=[bid])
        await cmd(b, "circleAnswer", circle=gid, accept=True)
        await subscribe(b, GOOD + "m" + suffix)
        await push.drain()
        sent.clear()
        await cmd(a, "chatSend", conversation="group-" + gid, text="group hello")
        await push.drain()
        assert [m["title"] for _, m in sent] == [f"Muted club · @ma_{suffix}"]
        sent.clear()
        await cmd(b, "circleMute", circle=gid, mute=True)
        await cmd(a, "chatSend", conversation="group-" + gid, text="quiet please")
        await push.drain()
        assert sent == []
        await cmd(b, "circleMute", circle=gid, mute=False)
        cid = await challenge(a)
        await a.post(f"/api/v1/challenges/{cid}/shares", json={"targetUserIds": [bid]})
        await push.drain()
        d = next(d for d in (await view(b))["deliveries"] if d["challenge"] == cid)
        await b.post(f"/api/v1/shares/{d['share']}/attempts", json={"uci": "g1f3"})
        await cmd(b, "threadMute", thread=d["thread"], mute=True)
        sent.clear()
        await cmd(a, "comment", thread=d["thread"], text="nice find")
        await push.drain()
        assert sent == []


@pytest.mark.asyncio
async def test_resend_resurfaces_dismissed_and_reports_played(push_app):
    sent = push_app.state.sent
    suffix = uuid.uuid4().hex[:6]
    async with client(push_app) as a, client(push_app) as b:
        aid = await login(a, "ra_" + suffix, "ra_" + suffix)
        bid = await login(b, "rb_" + suffix, "rb_" + suffix)
        await cmd(a, "friend", target=bid)
        await cmd(b, "friendAccept", target=aid)
        await subscribe(b, GOOD + "r" + suffix)
        cid = await challenge(a)
        await a.post(f"/api/v1/challenges/{cid}/shares", json={"targetUserIds": [bid]})
        delivery = next(d for d in (await view(b))["deliveries"] if d["challenge"] == cid)
        await cmd(b, "dismiss", delivery=delivery["id"])
        assert not any(d["challenge"] == cid for d in (await view(b))["deliveries"])
        await push.drain()
        sent.clear()
        # Immediate re-send: card returns unread, but no second nudge inside the cooldown.
        await a.post(f"/api/v1/challenges/{cid}/shares", json={"targetUserIds": [bid]})
        back = next(d for d in (await view(b))["deliveries"] if d["challenge"] == cid)
        assert back["id"] == delivery["id"] and not back["read"]
        await push.drain()
        assert sent == []
        async with push_app.state.sessions() as db:
            await db.execute(update(Activity).where(Activity.recipient_id == UUID(bid), Activity.kind == "invite")
                             .values(created_at=func.now() - timedelta(minutes=11)))
            await db.commit()
        await a.post(f"/api/v1/challenges/{cid}/shares", json={"targetUserIds": [bid]})
        await push.drain()
        assert [m["title"] for _, m in sent] == [f"@ra_{suffix} sent you a position"]
        invites = [n for n in (await view(b))["activity"] if n["kind"] == "invite"]
        assert sum(not n["read"] for n in invites) == 1
        assert (await b.post(f"/api/v1/shares/{back['share']}/attempts", json={"uci": "g1f3"})).status_code == 200
        again = await a.post(f"/api/v1/challenges/{cid}/shares", json={"targetUserIds": [bid]})
        assert again.json()["alreadyPlayed"] == [{"id": bid, "handle": "rb_" + suffix}]


@pytest.mark.asyncio
async def test_moment_alert_opt_in_and_cooldown(push_app):
    from app import moments
    from app.models import ChessHandle, Game, GameMomentScan, Preference
    from app.chess_logic import parse_game
    suffix = uuid.uuid4().hex[:7]
    async with client(push_app) as a:
        uid = UUID(await login(a, "alert_" + suffix, "alert_" + suffix))
        await a.patch("/api/v1/me", json={"chesscom":"alice"})
        await subscribe(a, GOOD + "moment-" + suffix)
        async with push_app.state.sessions() as db:
            handle = await db.get(ChessHandle, (uid, "chesscom"))
            lease = auth.now() + timedelta(minutes=10)
            handle.moment_sync_after = lease
            parsed = parse_game(PGN, "alice")
            game = Game(owner_id=uid, provider="chesscom", imported_for="alice",
                        raw_pgn=PGN, source_verified=True, external_key="alert-" + suffix,
                        finished_at=auth.now(), **parsed)
            db.add(game)
            await db.flush()
            gid = game.id
            db.add(GameMomentScan(game_id=gid, version=moments.VERSION, scanned_at=auth.now(),
                                  suggestions=[{"index":2,"impact":90,"tag":"onlyMove"}]))
            await db.commit()
        claim=(uid, "chesscom", "alice", lease)
        async def alert():
            return await moments.send_moment_alert(push_app.state.sessions, push_app.state.config, claim, [gid])
        assert not await alert()  # disabled by default
        await cmd(a, "preferences", moments=True)
        assert (await view(a))["preferences"]["moments"] is True
        # Dismissing the only candidate must not reserve the daily alert.
        assert (await a.post("/api/v1/moments/dismiss", json={"gameId": str(gid), "index": 2})).status_code == 204
        assert not await alert()
        async with push_app.state.sessions() as db:
            assert (await db.get(Preference, uid)).moment_alerted_at is None
            scan = await db.get(GameMomentScan, gid)
            scan.suggestions = [{"index": 4, "impact": 195, "tag":"missedMate"}]
            await db.commit()
        assert not await alert()
        async with push_app.state.sessions() as db:
            scan = await db.get(GameMomentScan, gid)
            scan.suggestions = [{"index": 4, "impact": 95, "tag":"onlyMove"}]
            await db.commit()
        assert await alert()
        assert not await alert()
        [(endpoint,message)] = push_app.state.sent
        assert endpoint.endswith("moment-" + suffix)
        assert message["url"] == "/home" and message["tag"] == "worth-sharing"
        assert "alice" not in str(message) and "Nf3" not in str(message)
        async with push_app.state.sessions() as db:
            assert (await db.get(Preference, uid)).moment_alerted_at is not None
        await cmd(a,"preferences",moments=False)
        assert not await alert()
