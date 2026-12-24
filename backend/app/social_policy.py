"""Authorization primitives shared by social commands, projections and position endpoints."""
from sqlalchemy import func, or_, select
from .auth import now
from .errors import fail
from .models import (Attempt, Block, Challenge, Conversation, Delivery, Eligibility, Friendship,
                     Group, Membership, PositionThread, Share, User)


async def blocked(db, a, b):
    if a == b:
        return False
    cache = db.info.get("projection_cache")
    key = ("blocked", frozenset((a, b)))
    if cache is not None and key in cache:return cache[key]
    result = bool(await db.scalar(select(Block.blocker_id).where(or_(
        (Block.blocker_id == a) & (Block.blocked_id == b),
        (Block.blocker_id == b) & (Block.blocked_id == a)))))
    if cache is not None:cache[key]=result
    return result


async def friendship(db, a, b):
    low, high = sorted((a,b))
    return await db.scalar(select(Friendship).where(Friendship.user_low == low, Friendship.user_high == high))


async def friends(db, a, b):
    row = await friendship(db,a,b)
    return bool(row and row.status == "accepted" and not await blocked(db,a,b))


async def member(db, gid, uid, active=True):
    cache = db.info.get("projection_cache")
    key = ("member",gid,uid,active)
    if cache is not None and key in cache:return cache[key]
    result=await db.scalar(select(Membership).where(Membership.group_id == gid, Membership.user_id == uid,
        Membership.state == "active" if active else Membership.state != "left"))
    if cache is not None:cache[key]=result
    return result


async def eligible(db, share, challenge, uid, *, public=False):
    if uid is None:
        return public and share.kind == "link"
    user = await db.get(User, uid)
    if user and user.guest and (share.kind != "link" or share.link_key == "legacy"):
        return False
    if await blocked(db, challenge.owner_id, uid):
        return False
    if share.kind == "link":
        return True
    if share.kind == "direct":
        return uid in (challenge.owner_id,share.target_user_id)
    if share.kind == "group":
        e = await db.get(Eligibility,(share.id,uid))
        m = await member(db,share.group_id,uid)
        return bool(e and m and m.id == e.membership_id)
    return False


async def active_share(db, share, challenge, uid):
    if share.revoked_at or challenge.closed_at or (challenge.expires_at and challenge.expires_at <= now()):
        return False
    if share.kind == "group":
        g = await db.get(Group,share.group_id)
        if not g or g.archived_at:
            return False
    return await eligible(db,share,challenge,uid,public=True)


async def conversation(db, a=None, b=None, group=None):
    if group:
        row = await db.scalar(select(Conversation).where(Conversation.group_id==group))
        if not row:
            row=Conversation(kind="group",group_id=group)
    else:
        low,high=sorted((a,b))
        row=await db.scalar(select(Conversation).where(Conversation.user_low==low,Conversation.user_high==high))
        if not row:
            row=Conversation(kind="personal",user_low=low,user_high=high)
    if row.id is None:
        db.add(row)
        await db.flush()
    return row


def chat_key(conv, uid):
    if conv.group_id:
        return "group-"+str(conv.group_id)
    return "person-"+str(conv.user_high if conv.user_low==uid else conv.user_low)


async def thread_for(db, share, challenge, uid=None):
    recipient=None if share.kind=="group" else uid
    row=await db.scalar(select(PositionThread).where(PositionThread.share_id==share.id,
        PositionThread.recipient_id==recipient))
    if not row:
        conv=await conversation(db, challenge.owner_id,uid,group=share.group_id)
        row=PositionThread(share_id=share.id,conversation_id=conv.id,recipient_id=recipient)
        db.add(row)
        await db.flush()
    return row


async def attach_delivery(db, share, challenge, uid):
    delivery=await db.scalar(select(Delivery).where(Delivery.share_id==share.id,Delivery.recipient_id==uid))
    if not delivery:
        count=await db.scalar(select(func.count()).select_from(Delivery).where(Delivery.challenge_id==challenge.id))
        if count>=500:fail(409,"POSITION_AUDIENCE_LIMIT","This position reached its beta audience limit.")
        thread=await thread_for(db,share,challenge,uid)
        delivery=Delivery(share_id=share.id,challenge_id=challenge.id,recipient_id=uid,thread_id=thread.id)
        db.add(delivery)
        if share.kind=="link" and not await db.get(Eligibility,(share.id,uid)):
            db.add(Eligibility(share_id=share.id,user_id=uid))
        await db.flush()
    elif not delivery.thread_id:
        delivery.thread_id=(await thread_for(db,share,challenge,uid)).id
    prior=await db.scalar(select(Attempt).where(Attempt.challenge_id==challenge.id,Attempt.respondent_id==uid))
    if prior and not delivery.attempt_id and not delivery.revoked_at and await active_share(db,share,challenge,uid):
        delivery.attempt_id=prior.id
        delivery.posted_at=now()
    return delivery


async def thread_allowed(db, thread, uid):
    share=await db.get(Share,thread.share_id)
    challenge=await db.get(Challenge,share.challenge_id)
    if not await eligible(db,share,challenge,uid):
        return False
    if share.kind!="group" and uid not in (challenge.owner_id,thread.recipient_id):
        return False
    if share.kind!="group" and await blocked(db,challenge.owner_id,thread.recipient_id):
        return False
    if uid==challenge.owner_id:
        return True
    delivery=await db.scalar(select(Delivery).where(Delivery.share_id==share.id,Delivery.recipient_id==uid,
        Delivery.revoked_at.is_(None)))
    return bool(delivery and delivery.attempt_id)


def attempt_rows_query():
    return (select(Attempt,User.handle,Delivery,Share).join(User,User.id==Attempt.respondent_id)
            .join(Delivery,Delivery.attempt_id==Attempt.id).join(Share,Share.id==Delivery.share_id)
            .where(User.status=="active",Delivery.revoked_at.is_(None)))


async def visible_attempts(db, challenge, uid, share=None):
    """Only posted and currently eligible audience associations; deduplicate canonical attempts."""
    cache = db.info.get("projection_cache")
    key = ("visible_attempts", challenge.id, uid, share.id if share else None)
    if cache is not None and key in cache:
        return cache[key]
    prefetched = db.info.get("owner_attempt_rows", {})
    # Prefetched source rows are used only for the viewer's canonical owner
    # projection. All existing eligibility and blocking checks still run.
    if share is None and uid == challenge.owner_id and challenge.id in prefetched:
        rows = prefetched[challenge.id]
    else:
        query=attempt_rows_query().where(Attempt.challenge_id==challenge.id)
        if share:
            query=query.where(Share.id==share.id)
        rows=(await db.execute(query)).all()
    unique={}
    for attempt,handle,delivery,s in rows:
        if not await eligible(db,s,challenge,attempt.respondent_id) or await blocked(db,uid,attempt.respondent_id):
            continue
        if not await eligible(db,s,challenge,uid):
            continue
        # An unlisted link is a challenge-local audience, not a persistent group.
        # Legacy and public links keep individual replies private; public users
        # see aggregate community moves instead. Callers only reveal after play.
        peer_visible = share and (share.kind == "group" or (share.kind == "link" and
            (share.link_key == "default" or share.link_key.startswith("named:"))))
        if share and not peer_visible and uid != challenge.owner_id and uid!=attempt.respondent_id:
            continue
        unique[attempt.id]=(attempt,handle)
    result = list(unique.values())
    if cache is not None:
        cache[key] = result
    return result
