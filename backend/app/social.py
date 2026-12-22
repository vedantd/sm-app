"""Versioned social API. The browser's old action names are handled by a bounded compatibility adapter."""
from datetime import timedelta
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from .auth import actor, now
from .db import database
from .errors import fail
from .models import (Activity, Attempt, Block, Challenge, Delivery, Eligibility, Follow, Friendship,
    Group, GroupInvite, Membership, Message, PositionThread, Preference, Reaction, Report, Share, ThreadMute, User)
from .social_policy import (active_share, attach_delivery, blocked, conversation, eligible, friends,
    friendship, member, thread_allowed, thread_for)

router=APIRouter()


def uid(value):
    try:
        return UUID(str(value))
    except (ValueError,TypeError):
        fail(422,"INVALID_ID")


def short(value,limit):
    if not isinstance(value,str) or not value.strip() or "\x00" in value or len(value)>limit:
        fail(422,"INVALID_TEXT")
    return value.strip()


def targets(raw):
    if not isinstance(raw,list) or len(raw)>25:
        fail(422,"INVALID_TARGETS")
    return list(dict.fromkeys(uid(x) for x in raw))


async def lookup(db,who,allow_guest=False):
    user=await db.get(User,who)
    if not user or not user.handle or (user.guest and not allow_guest) or user.status!="active":
        fail(404,"NOT_FOUND")
    return user


async def notice(db,recipient,actor_id,kind,**fields):
    if recipient==actor_id or await blocked(db,recipient,actor_id):
        return
    db.add(Activity(recipient_id=recipient,actor_id=actor_id,kind=kind,event_key=str(uuid4()),**fields))


async def clear_request_notices(db,request_id):
    await db.execute(update(Activity).where(Activity.request_id==request_id,Activity.read_at.is_(None)).values(read_at=now()))


async def group_for(db,gid,who,*,owner=False,active=True,allow_archived=False):
    g=await db.get(Group,gid)
    m=await member(db,gid,who,active=active)
    if not g or not m or (owner and g.owner_id!=who) or (g.archived_at and not allow_archived):
        fail(404,"GROUP_UNAVAILABLE")
    return g,m


async def resolve(db,m,accept):
    m.resolved_at=now()
    m.resolution="accepted" if accept else "declined"
    m.state="active" if accept else "left"
    if accept:
        m.joined_at=now()
    else:
        m.left_at=now()
    await clear_request_notices(db,m.id)


async def check_user_group_capacity(db,user):
    count=await db.scalar(select(func.count()).select_from(Membership).join(Group,Group.id==Membership.group_id).where(
        Membership.user_id==user, Membership.state!="left", Group.archived_at.is_(None)))
    if count>=30:fail(409,"GROUP_MEMBERSHIP_LIMIT")


async def check_capacity(db,g):
    count=await db.scalar(select(func.count()).select_from(Membership).where(Membership.group_id==g.id,Membership.state!="left"))
    if count>=25:
        fail(409,"GROUP_FULL")


async def invite_member(db,g,who,target):
    if target==who or await member(db,g.id,target,active=False):
        return
    await lookup(db,target)
    # Respondents to your challenge can also be invited without friending first.
    respondent=await db.scalar(select(Attempt.id).join(Challenge,Challenge.id==Attempt.challenge_id)
        .where(Challenge.owner_id==who,Attempt.respondent_id==target).limit(1))
    if not (await friends(db,who,target) or respondent) or await blocked(db,g.owner_id,target) or await blocked(db,who,target):
        fail(403,"INVITE_NOT_ALLOWED")
    await check_capacity(db,g)
    await check_user_group_capacity(db,target)
    m=Membership(group_id=g.id,user_id=target,state="invited",request_kind="groupInvite",invited_by=who,requested_at=now())
    db.add(m)
    await db.flush()
    await notice(db,target,who,"circle",group_id=g.id,request_id=m.id)


async def rotate(db,g,who):
    await db.execute(update(GroupInvite).where(GroupInvite.group_id==g.id,GroupInvite.revoked_at.is_(None)).values(revoked_at=now()))
    inv=GroupInvite(group_id=g.id,created_by=who)
    db.add(inv)
    await db.flush()
    return inv


async def send(db,who,cid,user_ids,group_ids):
    c=await db.scalar(select(Challenge).where(Challenge.id==cid,Challenge.owner_id==who))
    if not c or c.closed_at or (c.expires_at and c.expires_at<=now()):
        fail(404,"CHALLENGE_UNAVAILABLE")
    if len(user_ids)+len(group_ids)>25:fail(422,"TOO_MANY_AUDIENCES")
    if not user_ids and not group_ids:
        fail(422,"CHOOSE_AUDIENCE")
    # Check access before computing fanout so private group rosters cannot be probed.
    for gid in group_ids:
        await group_for(db,gid,who)
    for target in user_ids:
        if not await friends(db,who,target):
            fail(403,"FRIENDS_ONLY")
    # Enforce total fanout before writing, not just the number of groups.
    group_roster_count=await db.scalar(select(func.count()).select_from(Membership).where(
        Membership.group_id.in_(group_ids),Membership.state=="active",Membership.user_id!=who))
    if len(user_ids)+group_roster_count>100:fail(422,"TOO_MANY_RECIPIENTS","Share with at most 100 recipients at once.")
    played=[]
    for target in user_ids:
        existing=await db.scalar(select(Delivery).join(Share, Delivery.share_id==Share.id).where(Share.challenge_id==cid,Share.target_user_id==target,Share.revoked_at.is_(None),Delivery.revoked_at.is_(None)))
        if existing:
            if existing.attempt_id:played.append(target)
            else:await resurface(db,who,existing,cid)
            continue
        s=Share(challenge_id=cid,kind="direct",target_user_id=target)
        db.add(s);await db.flush()
        db.add(Eligibility(share_id=s.id,user_id=target))
        d=await attach_delivery(db,s,c,target)
        if d.attempt_id:played.append(target)
        else:await notice(db,target,who,"invite",share_id=s.id,challenge_id=cid)
    for gid in group_ids:
        g,_=await group_for(db,gid,who)
        existing=await db.scalar(select(Share.id).where(Share.challenge_id==cid,Share.group_id==gid,Share.revoked_at.is_(None)))
        if existing:
            for d in (await db.scalars(select(Delivery).where(Delivery.share_id==existing,Delivery.revoked_at.is_(None),Delivery.attempt_id.is_(None)))).all():
                if await member(db,gid,d.recipient_id):await resurface(db,who,d,cid,gid)
            continue
        s=Share(challenge_id=cid,kind="group",group_id=gid)
        db.add(s);await db.flush()
        ms=(await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.state=="active"))).all()
        roster=[m for m in ms if not await blocked(db,who,m.user_id)]
        db.add_all([Eligibility(share_id=s.id,user_id=m.user_id,membership_id=m.id) for m in roster])
        await db.flush()
        await thread_for(db,s,c)
        for m in roster:
            if m.user_id!=who:
                await attach_delivery(db,s,c,m.user_id)
                await notice(db,m.user_id,who,"invite",share_id=s.id,challenge_id=cid,group_id=g.id)
    if not played:return {"alreadyPlayed":[]}
    rows=(await db.execute(select(User.id,User.handle).where(User.id.in_(played)))).all()
    return {"alreadyPlayed":[{"id":str(i),"handle":h} for i,h in rows]}


async def resurface(db,who,d,cid,gid=None):
    """Sending again brings an unplayed card back to the top, with at most one nudge per 10 minutes."""
    d.dismissed_at=None
    d.read_at=None
    recent=await db.scalar(select(Activity.id).where(Activity.recipient_id==d.recipient_id,Activity.share_id==d.share_id,
        Activity.kind=="invite",Activity.created_at>now()-timedelta(minutes=10)).limit(1))
    if recent:return
    await db.execute(update(Activity).where(Activity.recipient_id==d.recipient_id,Activity.share_id==d.share_id,
        Activity.kind=="invite",Activity.read_at.is_(None)).values(read_at=now()))
    await notice(db,d.recipient_id,who,"invite",share_id=d.share_id,challenge_id=cid,group_id=gid)


async def command(db,who,action,x):
    """Only server-owned resources are authorized. Transaction comes from caller's authenticated actor."""
    target=lambda:uid(x.get("target"))
    gid=lambda:uid(x.get("circle"))
    if action=="friend":
        other=target()
        await lookup(db,other)
        if other==who or await blocked(db,who,other):
            fail(404,"NOT_FOUND")
        f=await friendship(db,who,other)
        if f and f.status in ("accepted","pending"):
            if f.status=="pending" and f.requester_id==other:
                f.status="accepted";f.updated_at=now()
                await clear_request_notices(db,f.id)
                await notice(db,other,who,"friend",request_id=f.id)
            return
        if f:
            if f.status=="declined" and f.requester_id==who and f.updated_at>now()-timedelta(days=7):
                fail(409,"RECENTLY_DECLINED")
            await db.delete(f);await db.flush()
        for participant in (who,other):
            count=await db.scalar(select(func.count()).select_from(Friendship).where(
                or_(Friendship.requester_id==participant,Friendship.addressee_id==participant),Friendship.status.in_(["pending","accepted"])))
            if count>=250:fail(409,"FRIEND_LIMIT")
        pending=await db.scalar(select(func.count()).select_from(Friendship).where(Friendship.requester_id==who,Friendship.status=="pending"))
        if pending>=50:fail(409,"PENDING_REQUEST_LIMIT")
        low,high=sorted((who,other))
        f=Friendship(requester_id=who,addressee_id=other,user_low=low,user_high=high,status="pending")
        db.add(f);await db.flush()
        await notice(db,other,who,"friend",request_id=f.id)
    elif action in {"friendAccept","friendDecline","friendRemove"}:
        other=target();f=await friendship(db,who,other)
        if not f or (x.get("requestId") and uid(x["requestId"])!=f.id):
            fail(409,"REQUEST_CHANGED")
        await clear_request_notices(db,f.id)
        if action=="friendRemove" and f.status=="accepted" and not x.get("requestId"):
            await db.delete(f)
        elif action=="friendRemove" and f.status=="pending" and f.requester_id==who:
            f.status="cancelled";f.updated_at=now()
        elif action!="friendRemove" and f.status=="pending" and f.addressee_id==who and not await blocked(db,who,other):
            f.status="accepted" if action=="friendAccept" else "declined";f.updated_at=now()
            await notice(db,other,who,"friend",request_id=f.id)
        else:
            fail(409,"REQUEST_CHANGED")
    elif action in {"block","unblock"}:
        other=target();await lookup(db,other,allow_guest=True)
        if other==who:fail(422,"INVALID_TARGET")
        row=await db.get(Block,(who,other))
        if action=="unblock":
            if row:await db.delete(row)
        else:
            if not row:db.add(Block(blocker_id=who,blocked_id=other))
            await db.execute(delete(Follow).where(or_(
                (Follow.follower_id==who)&(Follow.followed_id==other),
                (Follow.follower_id==other)&(Follow.followed_id==who))))
            f=await friendship(db,who,other)
            if f:await clear_request_notices(db,f.id);await db.delete(f)
            # Permanently revoke unplayed direct deliveries and pending membership requests between pair.
            ss=(await db.scalars(select(Share).join(Challenge,Challenge.id==Share.challenge_id).where(Share.kind=="direct",or_(
                (Share.target_user_id==other)&(Challenge.owner_id==who),(Share.target_user_id==who)&(Challenge.owner_id==other))))).all()
            for s in ss:
                pending=await db.scalar(select(Delivery.id).where(Delivery.share_id==s.id,Delivery.attempt_id.is_(None)))
                if pending:
                    s.revoked_at=now()
                    await db.execute(update(Delivery).where(Delivery.share_id==s.id,Delivery.attempt_id.is_(None)).values(revoked_at=now()))
            ms=(await db.scalars(select(Membership).join(Group,Group.id==Membership.group_id).where(Membership.state.in_(["invited","requested"]),or_(
                (Group.owner_id==who)&(Membership.user_id==other),(Group.owner_id==other)&(Membership.user_id==who),
                (Membership.invited_by==who)&(Membership.user_id==other),(Membership.invited_by==other)&(Membership.user_id==who))))).all()
            for m in ms:
                await resolve(db,m,False);m.resolution="cancelled"
    elif action=="preferences":
        prefs=await db.get(Preference,who)
        if not prefs:
            prefs=Preference(user_id=who);db.add(prefs)
        for field in ("activity","invites","discussions","moments"):
            if field in x:
                if not isinstance(x[field],bool):fail(422,"INVALID_PREFERENCE")
                setattr(prefs,field,x[field])
    elif action=="circleCreate":
        if await db.scalar(select(func.count()).select_from(Group).where(Group.owner_id==who,Group.archived_at.is_(None)))>=20:
            fail(409,"GROUP_LIMIT")
        await check_user_group_capacity(db,who)
        g=Group(owner_id=who,name=short(x.get("name"),48))
        db.add(g);await db.flush()
        db.add(Membership(group_id=g.id,user_id=who,state="active",invited_by=who,joined_at=now()))
        await db.flush()
        await rotate(db,g,who)
        await conversation(db,group=g.id)
        for t in targets(x.get("targets",[])):await invite_member(db,g,who,t)
        return g.id
    elif action=="circleInvite":
        g,_=await group_for(db,gid(),who)
        for t in targets(x.get("targets",[])):await invite_member(db,g,who,t)
    elif action=="circleRequest":
        inv=await db.get(GroupInvite,uid(x.get("invite")))
        g=await db.get(Group,inv.group_id) if inv and not inv.revoked_at else None
        if not g or g.archived_at or await blocked(db,who,g.owner_id):fail(404,"GROUP_UNAVAILABLE")
        if not await member(db,g.id,who,active=False):
            await check_capacity(db,g)
            await check_user_group_capacity(db,who)
            m=Membership(group_id=g.id,user_id=who,invited_by=who,state="requested",request_kind="groupJoin",requested_at=now())
            db.add(m);await db.flush();await notice(db,g.owner_id,who,"circle",group_id=g.id,request_id=m.id)
        return g.id
    elif action in {"circleAnswer","circleApprove","circleLeave","circleRemove","circleTransfer","circleRotate","circleArchive","circleMute"}:
        g,mine=await group_for(db,gid(),who,owner=action in {"circleApprove","circleTransfer","circleRotate","circleArchive"},
            active=action not in {"circleAnswer","circleLeave"},allow_archived=action in {"circleLeave","circleMute"})
        if action in {"circleAnswer","circleApprove"} and not isinstance(x.get("accept"),bool):fail(422,"INVALID_DECISION")
        if action=="circleAnswer":
            m=mine
            if m.state!="invited" or await blocked(db,who,g.owner_id):fail(409,"REQUEST_CHANGED")
            if x.get("requestId") and uid(x["requestId"])!=m.id:fail(409,"REQUEST_CHANGED")
            if x.get("accept") is True and m.invited_by!=g.owner_id:
                if not m.invited_by or not await member(db,g.id,m.invited_by):fail(409,"INVITE_EXPIRED")
                m.state="requested";m.request_kind="groupJoin";m.requested_at=now()
                await clear_request_notices(db,m.id);await notice(db,g.owner_id,who,"circle",group_id=g.id,request_id=m.id)
            else:
                await resolve(db,m,x.get("accept") is True)
                await notice(db,g.owner_id,who,"circle",group_id=g.id,request_id=m.id)
            return True
        if action=="circleApprove":
            m=await member(db,g.id,target(),active=False)
            if not m or m.state!="requested" or (x.get("requestId") and uid(x["requestId"])!=m.id) or await blocked(db,who,m.user_id):
                fail(409,"REQUEST_CHANGED")
            await resolve(db,m,x.get("accept") is True);await notice(db,m.user_id,who,"circle",group_id=g.id,request_id=m.id)
        elif action in {"circleLeave","circleRemove"}:
            m=mine if action=="circleLeave" else await member(db,g.id,target(),active=False)
            if not m or (m.user_id==g.owner_id and not g.archived_at) or (action=="circleRemove" and who!=g.owner_id and not(m.state=="invited" and m.invited_by==who)):
                fail(403,"MEMBERSHIP_FORBIDDEN")
            if x.get("requestId") and (uid(x["requestId"])!=m.id or m.state not in {"requested","invited"}):fail(409,"REQUEST_CHANGED")
            await resolve(db,m,False);m.resolution="cancelled"
            return True
        elif action=="circleTransfer":
            other=target()
            if not await member(db,g.id,other) or other==who or await blocked(db,who,other):fail(422,"INVALID_OWNER")
            g.owner_id=other;await rotate(db,g,other)
            for m in (await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.state=="requested"))).all():
                await clear_request_notices(db,m.id)
                if await blocked(db,other,m.user_id):await resolve(db,m,False)
                else:await notice(db,other,m.user_id,"circle",group_id=g.id,request_id=m.id)
        elif action=="circleRotate":await rotate(db,g,who)
        elif action=="circleArchive":
            g.archived_at=now()
            for m in (await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.state.in_(["invited","requested"])))).all():
                await resolve(db,m,False)
        elif action=="circleMute":mine.muted_at=now() if x.get("mute") is True else None
    elif action=="send":
        return await send(db,who,uid(x.get("challenge")),targets(x.get("targets",[])),targets(x.get("circles",[])))
    elif action in {"readDelivery","dismiss"}:
        d=await db.get(Delivery,uid(x.get("delivery")))
        if not d or d.recipient_id!=who:fail(404,"NOT_FOUND")
        d.read_at=now()
        if action=="dismiss":d.dismissed_at=now()
        await db.execute(update(Activity).where(Activity.recipient_id==who,Activity.share_id==d.share_id,Activity.kind=="invite").values(read_at=now()))
    elif action=="readActivity":
        ids=x.get("ids",[])
        if not isinstance(ids,list) or len(ids)>500:fail(422,"INVALID_IDS")
        conditions=[Activity.id.in_([uid(i) for i in ids])]
        if x.get("id")=="all":conditions.append(Activity.recipient_id==who)
        elif x.get("id"):conditions.append(Activity.id==uid(x["id"]))
        if x.get("thread"):conditions.append(Activity.thread_id==uid(x["thread"]))
        await db.execute(update(Activity).where(Activity.recipient_id==who,or_(*conditions)).values(read_at=now()))
    elif action in {"comment","reaction","threadMute"}:
        t=await db.get(PositionThread,uid(x.get("thread")))
        if not t or not await thread_allowed(db,t,who):fail(404,"THREAD_UNAVAILABLE")
        s=await db.get(Share,t.share_id)
        c=await db.get(Challenge,s.challenge_id)
        if action=="threadMute":
            m=await db.get(ThreadMute,(t.id,who))
            if x.get("mute") is True and not m:db.add(ThreadMute(thread_id=t.id,user_id=who))
            if x.get("mute") is not True and m:await db.delete(m)
            return
        if s.group_id and (await db.get(Group,s.group_id)).archived_at:fail(409,"GROUP_ARCHIVED")
        if action=="comment":
            db.add(Message(conversation_id=t.conversation_id,thread_id=t.id,author_id=who,body=short(x.get("text"),500)))
        else:
            emoji=short(x.get("text"),12)
            if emoji not in {"👏","😂","🔥","🤯","❤️"}:fail(422,"INVALID_REACTION")
            r=await db.scalar(select(Reaction).where(Reaction.thread_id==t.id,Reaction.user_id==who,Reaction.emoji==emoji))
            if r:await db.delete(r);return
            db.add(Reaction(thread_id=t.id,user_id=who,emoji=emoji))
        peers=[c.owner_id,t.recipient_id] if t.recipient_id else (await db.scalars(select(Eligibility.user_id).where(Eligibility.share_id==s.id))).all()
        for peer in peers:
            if peer and peer!=who and await thread_allowed(db,t,peer):
                await notice(db,peer,who,action,challenge_id=c.id,share_id=s.id,thread_id=t.id,group_id=s.group_id,conversation_id=t.conversation_id)
    elif action=="chatSend":
        key=short(x.get("conversation"),100);kind,_,raw=key.partition("-");other=uid(raw)
        if kind=="person":
            if not await friends(db,who,other):fail(403,"FRIENDS_ONLY")
            conv=await conversation(db,who,other);peers=[other]
        elif kind=="group":
            g,_=await group_for(db,other,who)
            conv=await conversation(db,group=g.id)
            peers=(await db.scalars(select(Membership.user_id).where(Membership.group_id==g.id,Membership.state=="active"))).all()
        else:fail(422,"INVALID_CONVERSATION")
        db.add(Message(conversation_id=conv.id,author_id=who,body=short(x.get("text"),500)))
        for p in peers:await notice(db,p,who,"message",conversation_id=conv.id,group_id=conv.group_id)
    elif action=="report":
        subject=short(x.get("subject"),150);kind,_,raw=subject.partition(":")
        if kind not in {"player","thread","challenge","group","share"}:fail(422,"INVALID_REPORT")
        subject_id=uid(raw)
        if kind=="player":
            await lookup(db,subject_id,allow_guest=True)
        else:
            obj=await db.get({"thread":PositionThread,"challenge":Challenge,"group":Group,"share":Share}[kind],subject_id)
            allowed=False
            if obj and kind=="thread":allowed=await thread_allowed(db,obj,who)
            elif obj and kind=="group":allowed=bool(await member(db,obj.id,who,active=False))
            elif obj and kind=="share":
                c=await db.get(Challenge,obj.challenge_id)
                allowed=await eligible(db,obj,c,who)
                if obj.kind=="link" and c.owner_id!=who:
                    allowed=allowed and (await active_share(db,obj,c,who) or bool(await db.get(Eligibility,(obj.id,who))))
            elif obj and kind=="challenge":
                allowed=obj.owner_id==who
            if not allowed:fail(404,"NOT_FOUND")
        if not await db.scalar(select(Report.id).where(Report.reporter_id==who,Report.subject_id==subject_id,Report.created_at>now()-timedelta(days=1))):
            if await db.scalar(select(func.count()).select_from(Report).where(Report.reporter_id==who,Report.created_at>now()-timedelta(days=1)))>=10:
                fail(429,"RATE_LIMITED")
            db.add(Report(reporter_id=who,subject_type=kind,subject_id=subject_id,reason=short(x.get("reason"),500)))
    else:
        fail(404,"UNKNOWN_ACTION")


class ActionBody(BaseModel):
    model_config=ConfigDict(extra="forbid")
    input: dict=Field(default_factory=dict)


@router.post("/compat/actions/{action}")
async def compatibility_action(action:str,body:ActionBody,request:Request,db:AsyncSession=Depends(database)):
    _,user=await actor(request,db)
    value=await command(db,user.id,action,body.input)
    await db.commit()
    return {"value":value}


class ShareBody(BaseModel):
    model_config=ConfigDict(extra="forbid")
    targetUserIds:list[UUID]=Field(default_factory=list,max_length=25)
    groupIds:list[UUID]=Field(default_factory=list,max_length=25)


@router.post("/challenges/{cid}/shares")
async def send_endpoint(cid:UUID,body:ShareBody,request:Request,db:AsyncSession=Depends(database)):
    _,user=await actor(request,db)
    result=await send(db,user.id,cid,list(dict.fromkeys(body.targetUserIds)),list(dict.fromkeys(body.groupIds)))
    await db.commit()
    return {"ok":True,**result}
