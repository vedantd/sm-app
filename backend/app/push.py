"""Web push: subscriptions and the after-commit notification dispatcher.

New Activity rows are collected at flush time and delivered only after the
writing transaction commits, from a fresh session, so a push never describes
work that was rolled back and never delays the request that caused it.
"""
import asyncio
import hashlib
import json
import logging
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, event, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from .auth import actor, now
from .db import database
from .errors import fail
from .models import (Activity, Challenge, Conversation, Friendship, Group, Membership, Message, Preference,
                     PushSubscription, Share, ThreadMute, User)
from .social_policy import blocked, eligible, member

log = logging.getLogger("uvicorn.error")
router = APIRouter()
MAX_DEVICES = 10
PENDING_KEY = "push_pending"


class _State:
    config = None
    sessions = None
    sender = staticmethod(webpush)
    tasks: set = set()
    limit = None
    batches = None


state = _State()


def configure(config, sessions):
    state.config = config if config.push_enabled else None
    state.sessions = sessions
    state.limit = asyncio.Semaphore(8)
    # Background dispatch shares the request connection pool, so cap how many connections it can hold.
    state.batches = asyncio.Semaphore(2)


@event.listens_for(Session, "after_flush")
def _collect(session, _context):
    if state.config is None:
        return
    ids = [o.id for o in session.new if isinstance(o, Activity)]
    if ids:
        session.info.setdefault(PENDING_KEY, []).extend(ids)


@event.listens_for(Session, "after_commit")
def _dispatch(session):
    ids = session.info.pop(PENDING_KEY, None)
    if not ids or state.config is None:
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(deliver(ids))
    state.tasks.add(task)
    task.add_done_callback(state.tasks.discard)


@event.listens_for(Session, "after_rollback")
def _discard(session):
    session.info.pop(PENDING_KEY, None)


async def drain():
    while state.tasks:
        await asyncio.gather(*list(state.tasks), return_exceptions=True)


def clip(text, limit=110):
    text = " ".join((text or "").split())
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


async def copy(db, n):
    """Returns the notification for an activity, or None when the recipient opted out or lost access."""
    recipient = n.recipient_id
    sender = await db.get(User, n.actor_id)
    if not sender or not sender.handle or sender.status != "active" or await blocked(db, recipient, n.actor_id):
        return None
    pref = await db.get(Preference, recipient)
    wants = lambda field: getattr(pref, field) if pref else True
    if n.kind in {"friend", "circle", "invite"} and not wants("invites"):
        return None
    if n.kind in {"comment", "reaction", "message"} and not wants("discussions"):
        return None
    if n.kind == "move" and not wants("activity"):
        return None
    group = await db.get(Group, n.group_id) if n.group_id else None
    if group and n.kind in {"message", "comment", "reaction", "invite"}:
        m = await member(db, group.id, recipient)
        if not m or m.muted_at or group.archived_at:
            return None
    if n.thread_id and await db.get(ThreadMute, (n.thread_id, recipient)):
        return None
    who = "@" + sender.handle
    challenge = await db.get(Challenge, n.challenge_id) if n.challenge_id else None
    question = clip(challenge.question, 60) if challenge else ""
    if n.share_id:
        share = await db.get(Share, n.share_id)
        if not share or not challenge or not await eligible(db, share, challenge, recipient):
            return None
    if n.kind == "invite":
        title = f"{group.name}: {who} shared a position" if group else f"{who} sent you a position"
        body = (f"“{question}” " if question else "") + "One move. No takebacks."
        return {"title": title, "body": body, "url": f"/play/{n.share_id}", "tag": f"invite-{n.share_id}"}
    if n.kind == "move":
        body = (f"“{question}” — see" if question else "See") + " if they found your move."
        return {"title": f"{who} played your position", "body": body,
                "url": f"/responses/{n.challenge_id}?player={n.actor_id}", "tag": f"move-{n.challenge_id}"}
    chat = None
    if n.conversation_id:
        conv = await db.get(Conversation, n.conversation_id)
        if conv:
            chat = "group-" + str(conv.group_id) if conv.group_id else "person-" + str(n.actor_id)
    url = f"/chat/{chat}" if chat else "/inbox"
    if n.kind == "message":
        text = await db.scalar(select(Message.body).where(Message.conversation_id == n.conversation_id,
            Message.author_id == n.actor_id, Message.thread_id.is_(None)).order_by(Message.created_at.desc()).limit(1))
        title = f"{group.name} · {who}" if group else who
        return {"title": title, "body": clip(text) or "Sent you a message", "url": url, "tag": f"chat-{chat}"}
    if n.thread_id and challenge and n.share_id:
        url = (f"/responses/{challenge.id}?player={n.actor_id}" if challenge.owner_id == recipient
               else f"/reveal/{n.share_id}")
    if n.kind == "comment":
        text = await db.scalar(select(Message.body).where(Message.thread_id == n.thread_id,
            Message.author_id == n.actor_id).order_by(Message.created_at.desc()).limit(1))
        return {"title": f"{who} replied about “{question}”" if question else f"{who} replied to a position",
                "body": clip(text) or "Tap to see the discussion.", "url": url, "tag": f"thread-{n.thread_id}"}
    if n.kind == "reaction":
        return {"title": f"{who} reacted to your position", "body": f"On “{question}”" if question else "Tap to see it.",
                "url": url, "tag": f"thread-{n.thread_id}"}
    if n.kind == "friend":
        f = await db.get(Friendship, n.request_id) if n.request_id else None
        if not f or f.status not in {"pending", "accepted"}:
            return None
        if f.status == "pending":
            return {"title": f"{who} wants to be friends", "body": "Accept and start sending positions.",
                    "url": "/requests", "tag": f"friend-{n.actor_id}"}
        return {"title": f"You and {who} are now friends", "body": "Send them a position.",
                "url": f"/people/{n.actor_id}", "tag": f"friend-{n.actor_id}"}
    if n.kind == "circle" and group:
        m = await db.get(Membership, n.request_id) if n.request_id else None
        if not m:
            return None
        if m.state == "invited" and m.user_id == recipient:
            return {"title": f"{who} invited you to {group.name}", "body": "Join to play the group’s positions.",
                    "url": f"/circles/{group.id}", "tag": f"group-{group.id}"}
        if m.state == "requested":
            return {"title": f"{who} wants to join {group.name}", "body": "Review the request.",
                    "url": "/requests", "tag": f"group-{group.id}"}
        if m.state == "active" and m.user_id == recipient:
            return {"title": f"You’re in {group.name}", "body": f"{who} approved your request. Say hi!",
                    "url": f"/chat/group-{group.id}", "tag": f"group-{group.id}"}
        return None
    return None


async def deliver(ids):
    config, sessions = state.config, state.sessions
    if config is None or sessions is None:
        return
    try:
        jobs = []
        async with state.batches, sessions() as db:
            for n in (await db.scalars(select(Activity).where(Activity.id.in_(ids)))).all():
                if n.read_at:
                    continue
                subs = (await db.scalars(select(PushSubscription).where(PushSubscription.user_id == n.recipient_id))).all()
                if not subs:
                    continue
                message = await copy(db, n)
                if not message:
                    continue
                unread = await db.scalar(select(func.count()).select_from(Activity).where(
                    Activity.recipient_id == n.recipient_id, Activity.read_at.is_(None)))
                payload = json.dumps({**message, "icon": "/icon", "count": min(int(unread or 0), 99)})
                jobs.extend((s.id, target(s), payload) for s in subs)
        if not jobs:
            return
        # No connection or transaction is held while push services respond.
        statuses = await asyncio.gather(*(send(config, info, payload) for _, info, payload in jobs))
        async with state.batches:
            await settle(sessions, [(sid, status) for (sid, _, _), status in zip(jobs, statuses)])
    except Exception as exc:
        log.warning("push_dispatch_failed error_type=%s", type(exc).__name__)


async def settle(sessions, outcomes):
    """Drop subscriptions the push service reports gone and mark successful ones, in one short write."""
    gone = {sid for sid, status in outcomes if status in {404, 410}}
    ok = {sid for sid, status in outcomes if status and status < 300} - gone
    if not gone and not ok:
        return
    async with sessions() as db:
        if gone:
            await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
        if ok:
            await db.execute(update(PushSubscription).where(PushSubscription.id.in_(ok)).values(last_success_at=now()))
        await db.commit()


def target(s):
    return {"endpoint": s.endpoint, "keys": {"p256dh": s.p256dh, "auth": s.auth}}


async def send(config, info, payload):
    async with state.limit:
        try:
            r = await asyncio.to_thread(state.sender, info, data=payload,
                vapid_private_key=config.vapid_private_key.get_secret_value(),
                vapid_claims={"sub": config.vapid_subject}, ttl=86400, timeout=10,
                headers={"Urgency": "high"})
            return getattr(r, "status_code", 201)
        except WebPushException as exc:
            return getattr(exc.response, "status_code", 0) or 0
        except Exception as exc:
            log.warning("push_send_failed error_type=%s", type(exc).__name__)
            return 0


ALLOWED_PUSH_HOSTS = (
    "fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com",
    ".notify.windows.com", ".push.apple.com",
)


def valid_endpoint(url):
    parts = urlsplit(url)
    host = parts.hostname or ""
    return parts.scheme == "https" and any(host == h or (h.startswith(".") and host.endswith(h)) for h in ALLOWED_PUSH_HOSTS)


def platform_for(endpoint):
    host = urlsplit(endpoint).hostname or ""
    if host.endswith("push.apple.com"):
        return "apple"
    if host.endswith("notify.windows.com"):
        return "desktop"
    return "unknown"


LABEL = r"^[\w .·()+\-]{1,60}$"


class SubscriptionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint: str = Field(min_length=10, max_length=1024)
    p256dh: str = Field(min_length=20, max_length=200, pattern=r"^[A-Za-z0-9_\-=]+$")
    auth: str = Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_\-=]+$")
    label: str | None = Field(default=None, max_length=60, pattern=LABEL)
    platform: Literal["ios", "android", "desktop"] | None = None


class EndpointBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint: str = Field(min_length=10, max_length=1024)


def device_view(s):
    # A one-way tag lets a browser recognise its own row without the server revealing endpoints.
    tag = hashlib.sha256(s.endpoint.encode()).hexdigest()[:16]
    return {"id": s.id, "label": s.label or "Browser", "platform": s.platform or "desktop", "tag": tag,
            "lastSuccessAt": int(s.last_success_at.timestamp() * 1000) if s.last_success_at else None,
            "createdAt": int(s.created_at.timestamp() * 1000) if s.created_at else None}


async def devices(db, user_id):
    rows = (await db.scalars(select(PushSubscription).where(PushSubscription.user_id == user_id)
        .order_by(PushSubscription.created_at.desc(), PushSubscription.id.desc()))).all()
    return [device_view(s) for s in rows]


@router.post("/me/push-subscriptions")
async def subscribe(body: SubscriptionBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    if not request.app.state.config.push_enabled:
        fail(503, "PUSH_UNAVAILABLE")
    if not valid_endpoint(body.endpoint):
        fail(422, "INVALID_PUSH_ENDPOINT")
    # Apple's push service only serves iPhone/iPad Home Screen apps and Safari on Mac.
    platform = body.platform or ("ios" if platform_for(body.endpoint) == "apple" else "desktop")
    label = (body.label or "").strip() or None
    row = await db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if row:
        row.user_id, row.p256dh, row.auth = user.id, body.p256dh, body.auth
        row.label, row.platform = label or row.label, platform
    else:
        db.add(PushSubscription(user_id=user.id, endpoint=body.endpoint, p256dh=body.p256dh, auth=body.auth,
                                label=label, platform=platform))
        await db.flush()
        stale = (await db.scalars(select(PushSubscription.id).where(PushSubscription.user_id == user.id)
            .order_by(PushSubscription.created_at.desc(), PushSubscription.id.desc()).offset(MAX_DEVICES))).all()
        if stale:
            await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(stale)))
    await db.commit()
    return {"ok": True}


@router.delete("/me/push-subscriptions")
async def unsubscribe(body: EndpointBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    await db.execute(delete(PushSubscription).where(PushSubscription.user_id == user.id,
        PushSubscription.endpoint == body.endpoint))
    await db.commit()
    return {"ok": True}


@router.delete("/me/push-subscriptions/{sid}")
async def remove_device(sid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    await db.execute(delete(PushSubscription).where(PushSubscription.user_id == user.id, PushSubscription.id == sid))
    await db.commit()
    return {"ok": True}


@router.post("/me/push-subscriptions/test")
async def test_device(body: EndpointBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    config = request.app.state.config
    if not config.push_enabled:
        fail(503, "PUSH_UNAVAILABLE")
    s = await db.scalar(select(PushSubscription).where(PushSubscription.user_id == user.id,
        PushSubscription.endpoint == body.endpoint))
    if not s:
        fail(404, "NOT_FOUND")
    payload = json.dumps({"title": "Notifications are on", "icon": "/icon", "tag": "push-test", "url": "/profile/settings",
                          "body": f"This {s.label or 'device'} will let you know when friends send or play positions."})
    sid, info = s.id, target(s)
    # Writes hold the global advisory lock until the transaction ends; release it before the network call.
    await db.rollback()
    status = await send(config, info, payload)
    await settle(request.app.state.sessions, [(sid, status)])
    return {"delivered": bool(status and status < 300)}
