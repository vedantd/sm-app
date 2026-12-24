"""Temporary scoped compatibility projection for the existing mobile-first frontend."""
from uuid import UUID
import hashlib
import hmac
import json
import logging
import time
from fastapi import APIRouter, Depends, Request
from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from .auth import actor, csrf_token, now
from .db import database
from .models import (Activity, Attempt, Block, Challenge, ChessHandle, Conversation, Delivery, Draft, Eligibility,
    Friendship, Game, Group, GroupInvite, Membership, Message, PositionThread, Preference, ProjectionRevision, Reaction, Share, ThreadMute, User)
from .social_policy import active_share, attempt_rows_query, blocked, chat_key, eligible, member, thread_allowed, visible_attempts
from .games import PLAYED,game_view,draft_view
from .push import devices as push_devices
from .share_stats import link_stats, owner_link_stats
from .line_engine import line_fields

router=APIRouter()
log = logging.getLogger("uvicorn.error")


def ms(date):
    return int(date.timestamp()*1000) if date else None


def parse_id(value):
    try:return UUID(value)
    except (ValueError,TypeError,AttributeError):return None


async def audience(db,s):
    if s.kind=="group":
        return (await db.get(Group,s.group_id)).name
    return "Personal chat" if s.kind=="direct" else "Public link"


def reply(a,h):
    return {"playerId":a.respondent_id,"handle":h,"san":a.san,"uci":a.uci,"read":bool(a.author_read_at),"at":ms(a.created_at),"id":a.id,**line_fields(a)}


async def preload_owner_positions(db, challenges):
    """Batch read the bounded owner window in the same read-only snapshot.

    These are raw records, not authorized DTOs. challenge_view/visible_attempts
    still enforce eligibility, blocks and spoiler rules as before.
    """
    ids = [c.id for c in challenges]
    if not ids:
        return
    shares_by_challenge = {cid: [] for cid in ids}
    attempt_rows = {cid: [] for cid in ids}
    shares = (await db.scalars(select(Share).where(Share.challenge_id.in_(ids)))).all()
    for share in shares:
        shares_by_challenge[share.challenge_id].append(share)
    deliveries_by_share = {row.id: [] for row in shares}
    deliveries = (await db.scalars(select(Delivery).where(Delivery.share_id.in_(list(deliveries_by_share))))).all() if shares else []
    for delivery in deliveries:
        deliveries_by_share[delivery.share_id].append(delivery)
    for row in (await db.execute(attempt_rows_query().where(Attempt.challenge_id.in_(ids)))).all():
        attempt_rows[row[0].challenge_id].append(row)

    # Keep strong references for SQLAlchemy's weak identity map; subsequent
    # db.get() calls need no per-row query for these already loaded objects.
    game_ids = {c.game_id for c in challenges}
    people = {d.recipient_id for d in deliveries} | {s.target_user_id for s in shares if s.target_user_id}
    people.update(row[0].respondent_id for rows in attempt_rows.values() for row in rows)
    games = (await db.scalars(select(Game).where(Game.id.in_(game_ids)))).all()
    users = (await db.scalars(select(User).where(User.id.in_(people)))).all() if people else []
    db.info.update(owner_shares=shares_by_challenge, owner_deliveries=deliveries_by_share,
                   owner_attempt_rows=attempt_rows, owner_preloaded=(games,users),
                   owner_link_stats=await owner_link_stats(db, ids))


async def challenge_view(db,c,uid,s=None,d=None):
    owner=await db.get(User,c.owner_id)
    if not owner or owner.status!="active":return None
    own=uid==c.owner_id
    if s and not await eligible(db,s,c,uid,public=True):return None
    if not s and not own:return None
    if not own and (not d or not d.attempt_id) and not await active_share(db,s,c,uid):return None
    visible=own or bool(d and d.attempt_id)
    rs=await visible_attempts(db,c,uid,s) if visible else []
    guest_ids={a.respondent_id for a,_ in rs if (await db.get(User,a.respondent_id)).guest}
    result={"token":s.id if s else c.id,"owner":c.owner_id,"creator":owner.handle,"question":c.question,
        "challengeMode":c.challenge_mode,"fen":c.fen,"sideToMove":c.side_to_move,"moveNumber":c.move_number,"plyIndex":c.ply_index if visible else 0,
        "answerSan":c.answer_san if visible else "","answerUci":c.answer_uci if visible else "",
        "gamePgn":"","replies":[{**reply(a,h), **({"guest":True} if a.respondent_id in guest_ids else {}), **({"publicAttempt":a.public_attempt} if own else {})} for a,h in rs],"sourceUnverified":True,"graded":False}
    game=await db.get(Game,c.game_id)
    result["sourceUnverified"]=not game.source_verified
    if visible:
        result.update(gamePgn=game.replay_pgn,note=c.private_note,intendedLine=c.intended_line)
        if c.include_source_link and game.canonical_url:result["sourceUrl"]=game.canonical_url
    if s:
        result.update(audience=await audience(db,s),canonicalId=c.id,shareId=s.id,accepted=bool(d or own),
            alreadyPlayed=bool(d and d.attempt_id))
        if s.kind=="link":result["linkScope"]="named" if s.link_key.startswith("named:") else s.link_key
        if s.kind=="link" and s.link_key=="public" and c.listed_at and await active_share(db,s,c,uid):result["publicListed"]=True
        if visible and d and d.thread_id:result["threadId"]=d.thread_id
        if s.kind=="group":
            ds=(await db.scalars(select(Delivery).where(Delivery.share_id==s.id,Delivery.revoked_at.is_(None)))).all()
            ds=[r for r in ds if await eligible(db,s,c,r.recipient_id) and (not uid or not await blocked(db,uid,r.recipient_id))]
            result["progress"]=f"{sum(bool(r.attempt_id) for r in ds)} of {len(ds)} played"
    if own:
        result.update(canonicalId=c.id,revoked=bool(c.closed_at),createdAt=ms(c.created_at))
        if c.expires_at:result["expiresAt"]=ms(c.expires_at)
        shares=db.info.get("owner_shares",{}).get(c.id)
        if shares is None:
            shares=(await db.scalars(select(Share).where(Share.challenge_id==c.id))).all()
        link=next((s for s in shares if s.kind=="link" and s.link_key=="default" and not s.revoked_at),None)
        if link:result["linkId"]=link.id
        public=next((s for s in shares if s.kind=="link" and s.link_key=="public" and not s.revoked_at),None)
        if public:result["publicLinkId"]=public.id
        if c.public_collection:result["publicCollection"]=c.public_collection
        result["publicListed"]=bool(public and c.listed_at and await active_share(db,public,c,uid))
        preloaded_stats = db.info.get("owner_link_stats", {})
        stats = preloaded_stats[c.id] if c.id in preloaded_stats else await link_stats(db,[sh.id for sh in shares if sh.kind=="link"])
        if stats:result["linkStats"]=stats
        if not s:
            destinations=[]
            for sh in shares:
                if not await eligible(db,sh,c,uid):continue
                recipients=[]
                ds=db.info.get("owner_deliveries",{}).get(sh.id)
                if ds is None:
                    ds=(await db.scalars(select(Delivery).where(Delivery.share_id==sh.id))).all()
                for dd in ds:
                    if not await eligible(db,sh,c,dd.recipient_id):continue
                    p=await db.get(User,dd.recipient_id)
                    if not p or not p.handle:continue
                    open_=await active_share(db,sh,c,p.id) and not dd.revoked_at
                    recipients.append({"person":{"id":p.id,"handle":p.handle},"at":ms(dd.created_at),
                        "status":"responded" if dd.attempt_id and not dd.revoked_at else "unavailable" if not open_ else "opened" if dd.read_at else "waiting"})
                dest={"id":sh.id,"name":await audience(db,sh),"kind":"circle" if sh.kind=="group" else sh.kind,
                    "at":ms(sh.created_at),"open":await active_share(db,sh,c,uid),"recipients":recipients}
                if sh.kind=="link":
                    dest["name"] = sh.link_label or {"public":"Public profile", "default":"Unlisted link", "legacy":"Older link"}.get(sh.link_key,"Unlisted link")
                    dest["linkScope"] = "named" if sh.link_key.startswith("named:") else sh.link_key
                if sh.group_id or sh.target_user_id:dest["target"]=sh.group_id or sh.target_user_id
                if sh.target_user_id:
                    target=await db.get(User,sh.target_user_id);dest["name"]="@"+target.handle
                thread=await db.scalar(select(PositionThread).where(PositionThread.share_id==sh.id).limit(1))
                if thread:dest["threadId"]=thread.id
                destinations.append(dest)
            result["tracking"]={"everShared":bool(shares),"destinations":destinations}
    return result


def base_view():
    return {"needsName":False,"demo":False,"hostedDemo":False,"google":True,"players":[],"challenges":[],
        "friends":[],"requests":[],"blocks":[],"circles":[],"deliveries":[],"sentDeliveries":[],"threads":[],
        "messages":[],"activity":[],"preferences":{"activity":True,"invites":True,"discussions":True,"moments":False},"unread":0}


def member_dto(m):
    return {k:v for k,v in {"id":m.id,"player":m.user_id,"status":m.state,"invitedBy":m.invited_by,
        "joinedAt":ms(m.joined_at),"requestedAt":ms(m.requested_at),"requestKind":m.request_kind,
        "resolvedAt":ms(m.resolved_at),"resolution":m.resolution,"muted":bool(m.muted_at)}.items() if v is not None}


@router.get("/bootstrap")
async def bootstrap(request:Request,token:str="",profile:str="",invite:str="",game:str="",known:str="",db:AsyncSession=Depends(database)):
    # Timings are request-local and contain no resource identifiers or PGN.
    started = previous = time.perf_counter()
    stages = {}
    def stage(name):
        nonlocal previous
        current = time.perf_counter()
        stages[name] = round((current - previous) * 1000)
        previous = current

    # MVCC snapshot: no long read lock blocks a friend submitting a move.
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    db.info["projection_cache"] = {}

    session,user=await actor(request,db,required=False,named=False)
    uid=user.id if user and user.handle else None
    # A conditional poll can skip the expensive projection. Bind the opaque validator
    # to session, requested resources, and a 30-second bucket (time-based expiries).
    clock = await db.scalar(select(ProjectionRevision.revision).where(ProjectionRevision.id == 1))
    features = {"engineChallenges": request.app.state.engine.available, "atomicShare": True}
    stamp = json.dumps([clock, int(now().timestamp()) // 30, str(session.id) if session else None, token, profile, invite, game,
                        features], separators=(",", ":"))
    version = hmac.new(request.app.state.config.csrf_secret.get_secret_value().encode(), stamp.encode(), hashlib.sha256).hexdigest()
    if known and hmac.compare_digest(known.encode(), version.encode()):
        return {"unchanged": True, "version": version}
    stage("session")
    v=base_view();v["needsName"]=bool(user and not user.handle)
    v["guest"] = bool(user and user.guest)
    v["version"] = version
    v["features"] = features
    people={}
    async def person(pid,allow_blocked=False):
        if not pid or (uid and not allow_blocked and await blocked(db,uid,pid)):return None
        if pid in people:return people[pid]
        p=await db.get(User,pid)
        if p and p.handle and p.status=="active":
            dto={"id":p.id,"handle":p.handle};people[pid]=dto;return dto
        return None
    if session:
        v["csrfToken"]=csrf_token(request.app.state.config.csrf_secret.get_secret_value(),request.cookies[request.app.state.config.cookie_name])
    if uid:
        handles=(await db.scalars(select(ChessHandle).where(ChessHandle.user_id==uid))).all()
        v["user"]={**await person(uid),**{h.provider:h.username for h in handles}}
        pref=await db.get(Preference,uid)
        if pref:v["preferences"]={k:getattr(pref,k) for k in ("activity","invites","discussions","moments")}
        config=request.app.state.config
        if config.push_enabled:
            v["pushKey"]=config.vapid_public_key
            v["pushDevices"]=await push_devices(db,uid)
        fs=(await db.scalars(select(Friendship).where(or_(Friendship.requester_id==uid,Friendship.addressee_id==uid)))).all()
        for f in fs:
            incoming=f.addressee_id==uid;p=await person(f.requester_id if incoming else f.addressee_id)
            if not p:continue
            v["friends"].append({"id":f.id,"from":f.requester_id,"to":f.addressee_id,"status":f.status,"at":ms(f.updated_at)})
            v["requests"].append({"id":f.id,"kind":"friend","direction":"incoming" if incoming else "outgoing",
                "status":f.status,"person":p,"at":ms(f.updated_at)})
        for b in (await db.scalars(select(Block).where(Block.blocker_id==uid))).all():
            await person(b.blocked_id,True);v["blocks"].append({"id":str(b.blocker_id)+":"+str(b.blocked_id),"from":uid,"to":b.blocked_id})
        own_members=(await db.scalars(select(Membership).where(Membership.user_id==uid))).all()
        active_groups={}
        # Scoped current/past membership records plus groups where caller is current owner.
        gs=(await db.scalars(select(Group).where(or_(Group.owner_id==uid,Group.id.in_([m.group_id for m in own_members]))))).all()
        for g in gs:
            mine=next((m for m in own_members if m.group_id==g.id and m.state!="left"),None)
            owner=await person(g.owner_id)
            if mine and (mine.state=="active" or (not g.archived_at and owner)):
                members=[]
                if mine.state=="active":
                    active_groups[g.id]=mine
                    roster=(await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.state!="left"))).all()
                    for m in roster:
                        if (m.state=="active" or g.owner_id==uid or m.invited_by==uid) and await person(m.user_id):
                            members.append(member_dto(m))
                dto={"id":g.id,"name":g.name,"owner":g.owner_id,"archived":bool(g.archived_at),"myStatus":mine.state,
                    "muted":bool(mine.muted_at),"members":members}
                if mine.state=="active" and not g.archived_at:
                    link=await db.scalar(select(GroupInvite.id).where(GroupInvite.group_id==g.id,GroupInvite.revoked_at.is_(None)))
                    if link:dto["invite"]=link
                v["circles"].append(dto)
            rows=(await db.scalars(select(Membership).where(Membership.group_id==g.id,Membership.request_kind.is_not(None)))).all()
            for m in rows:
                kind=m.request_kind
                if m.user_id==uid:
                    incoming=kind=="groupInvite"
                    peer=m.invited_by if incoming else g.owner_id
                elif kind=="groupInvite" and m.invited_by==uid:
                    incoming=False;peer=m.user_id
                elif kind=="groupJoin" and g.owner_id==uid:
                    incoming=True;peer=m.user_id
                else:continue
                p=await person(peer)
                if not p:continue
                status="pending" if m.state in {"invited","requested"} else m.resolution or "cancelled"
                v["requests"].append({"id":m.id,"kind":kind,"direction":"incoming" if incoming else "outgoing","status":status,
                    "person":p,"group":{"id":g.id,"name":g.name,"accessible":bool(mine and mine.state=="active")},"at":ms(m.resolved_at or m.requested_at or m.created_at)})
        stage("people")
        cs=(await db.scalars(select(Challenge).where(Challenge.owner_id==uid).order_by(Challenge.created_at.desc(), Challenge.id.desc()).limit(100))).all()
        await preload_owner_positions(db,cs)
        for c in cs:
            v["challenges"].append(await challenge_view(db,c,uid))
        stage("owner_positions")
        # Owner and recipient deliveries are scoped in SQL, never anonymous visitors.
        deliveries=(await db.scalars(select(Delivery).join(Challenge,Challenge.id==Delivery.challenge_id).where(
            or_(Delivery.recipient_id==uid,Challenge.owner_id==uid),Delivery.revoked_at.is_(None)).order_by(Delivery.created_at.desc()).limit(500))).all()
        thread_ids=set()
        for d in deliveries:
            s=await db.get(Share,d.share_id);c=await db.get(Challenge,d.challenge_id)
            if not await eligible(db,s,c,uid) or not await eligible(db,s,c,d.recipient_id):continue
            creator=await person(c.owner_id);peer=await person(d.recipient_id)
            if not creator or not peer:continue
            cv=await challenge_view(db,c,uid,s,d) if uid==d.recipient_id else None
            open_=await active_share(db,s,c,d.recipient_id)
            dto={"id":d.id,"share":s.id,"player":d.recipient_id,"thread":str(d.thread_id or ""),"read":bool(d.read_at),
                "dismissed":bool(d.dismissed_at),"posted":bool(d.attempt_id),"at":ms(d.created_at),"challenge":c.id,
                "question":c.question,"creator":creator,"audience":await audience(db,s),"played":bool(d.attempt_id),
                "shared":bool(d.attempt_id),"available":open_}
            if s.group_id:dto["circleId"]=s.group_id
            if cv and cv.get("progress"):dto["progress"]=cv["progress"]
            if d.recipient_id==uid and not d.dismissed_at and cv:
                v["deliveries"].append(dto);v["challenges"].append(cv)
            if c.owner_id==uid and s.kind!="group":
                v["sentDeliveries"].append({**dto,"id":"out-"+str(d.id),"player":uid,"peer":peer,"owner":True,"read":True,"played":True})
            if d.thread_id:thread_ids.add(d.thread_id)
        # Owner group cards, including zero recipients.
        posts=(await db.scalars(select(Share).join(Challenge,Challenge.id==Share.challenge_id).where(Challenge.owner_id==uid,Share.kind=="group").order_by(Share.created_at.desc()).limit(100))).all()
        for s in posts:
            c=await db.get(Challenge,s.challenge_id)
            if not await eligible(db,s,c,uid):continue
            t=await db.scalar(select(PositionThread).where(PositionThread.share_id==s.id))
            if t:thread_ids.add(t.id)
            cv=await challenge_view(db,c,uid,s)
            v["deliveries"].append({"id":"own-"+str(s.id),"share":s.id,"player":uid,"thread":str(t.id) if t else "",
                "read":True,"at":ms(s.created_at),"challenge":c.id,"question":c.question,"creator":await person(uid),
                "audience":await audience(db,s),"circleId":s.group_id,"played":True,"shared":True,"owner":True,
                "available":await active_share(db,s,c,uid),"progress":cv.get("progress")})
        stage("deliveries")
        for tid in thread_ids:
            t=await db.get(PositionThread,tid)
            if not t or not await thread_allowed(db,t,uid):continue
            s=await db.get(Share,t.share_id);c=await db.get(Challenge,s.challenge_id)
            members=[c.owner_id,t.recipient_id] if t.recipient_id else (await db.scalars(select(Eligibility.user_id).where(Eligibility.share_id==s.id))).all()
            peers=[]
            for pid in members:
                if pid and await eligible(db,s,c,pid):
                    p=await person(pid)
                    if p:peers.append(p)
            pids={p["id"] for p in peers}
            messages=[{"id":m.id,"author":m.author_id,"text":m.body,"kind":"comment","at":ms(m.created_at)}
                for m in (await db.scalars(select(Message).where(Message.thread_id==tid).order_by(Message.created_at.desc()).limit(150))).all() if m.author_id in pids]
            messages.extend({"id":r.id,"author":r.user_id,"text":r.emoji,"kind":"reaction","at":ms(r.created_at)}
                for r in (await db.scalars(select(Reaction).where(Reaction.thread_id==tid))).all() if r.user_id in pids)
            moves=[reply(a,h) for a,h in await visible_attempts(db,c,uid,s) if a.respondent_id in pids and (not t.recipient_id or a.respondent_id==t.recipient_id)]
            v["threads"].append({"id":tid,"share":s.id,"recipient":t.recipient_id,"messages":messages,"mutedBy":[uid] if await db.get(ThreadMute,(tid,uid)) else [],
                "title":c.question,"audience":await audience(db,s),"challenge":c.id,"members":peers,"moves":moves,"mine":c.owner_id==uid})
        stage("threads")
        convs=(await db.scalars(select(Conversation).where(or_(Conversation.user_low==uid,Conversation.user_high==uid,Conversation.group_id.in_(list(active_groups)))))).all()
        for conv in convs:
            if not conv.group_id and await blocked(db,uid,conv.user_high if conv.user_low==uid else conv.user_low):continue
            query=select(Message).where(Message.conversation_id==conv.id,Message.thread_id.is_(None))
            if conv.group_id:query=query.where(Message.created_at>=active_groups[conv.group_id].joined_at)
            for msg in (await db.scalars(query.order_by(Message.created_at.desc()).limit(150))).all():
                if await person(msg.author_id):
                    v["messages"].append({"id":msg.id,"conversation":chat_key(conv,uid),"author":msg.author_id,"text":msg.body,"at":ms(msg.created_at)})
        stage("conversations")
        thread_map={t["id"]:t for t in v["threads"]}
        for n in (await db.scalars(select(Activity).where(Activity.recipient_id==uid).order_by(Activity.created_at.desc()).limit(250))).all():
            if not await person(n.actor_id):continue
            if n.group_id and n.kind in {"message","comment","reaction","invite"} and n.group_id not in active_groups:continue
            if n.group_id and n.group_id in active_groups and active_groups[n.group_id].muted_at:continue
            if n.share_id:
                s=await db.get(Share,n.share_id);c=await db.get(Challenge,s.challenge_id)
                if not await eligible(db,s,c,uid):continue
            if n.thread_id and (n.thread_id not in thread_map or thread_map[n.thread_id]["mutedBy"]):continue
            if n.kind=="move" and n.challenge_id:
                c=await db.get(Challenge,n.challenge_id)
                if not any(a.id==n.attempt_id for a,_ in await visible_attempts(db,c,uid)):continue
            if n.kind in {"friend","circle","invite"} and not v["preferences"]["invites"]:continue
            if n.kind in {"comment","reaction","message"} and not v["preferences"]["discussions"]:continue
            if n.kind=="move" and not v["preferences"]["activity"]:continue
            kind=n.kind if n.kind!="message" else "comment"
            label={"move":"played your position","friend":"updated a friend request","circle":"updated a group request","invite":"sent you a position","comment":"replied to a position","reaction":"reacted to a position","message":"sent a message"}.get(n.kind,"updated")
            href="/inbox"
            if n.kind=="friend":
                f=await db.get(Friendship,n.request_id) if n.request_id else None
                if f and f.status=="pending":label="sent a friend request"
                href="/requests"
            elif n.kind=="circle":
                m=await db.get(Membership,n.request_id) if n.request_id else None
                if m and m.state=="active" and m.user_id==uid and n.group_id:
                    label="added you to the group";href="/chat/group-"+str(n.group_id)
                else:href="/requests"
            elif n.kind=="move":href="/responses/"+str(n.challenge_id)+"?player="+str(n.actor_id)
            elif n.share_id:href="/play/"+str(n.share_id)
            chat=None
            if n.conversation_id:
                conv=await db.get(Conversation,n.conversation_id);chat=chat_key(conv,uid);href="/chat/"+chat
            v["activity"].append({k:value for k,value in {"id":n.id,"player":uid,"actor":n.actor_id,"kind":kind,"text":label,"href":href,
                "share":n.share_id,"thread":n.thread_id,"circle":n.group_id,"chat":chat,"read":bool(n.read_at),"at":ms(n.created_at)}.items() if value is not None})
        v["unread"]=sum(not a["read"] for a in v["activity"])
        stage("activity")
        # Private workspace, same API response to avoid per-game requests on the legacy UI.
        games=(await db.scalars(select(Game).where(Game.owner_id==uid,Game.hidden_at.is_(None)).order_by(PLAYED.desc(), Game.id.desc()).limit(100))).all()
        draft=await db.get(Draft,uid)
        # Older game deep links and the current draft remain reachable outside the recent window.
        for gid in {parse_id(game), draft.game_id if draft else None} - {None}:
            if not any(g.id==gid for g in games):
                record=await db.get(Game,gid)
                if record and record.owner_id==uid and not record.hidden_at:
                    games.append(record)
        stage("workspace_sql")
        v["workspace"]={"games":[game_view(g,True) for g in games],**draft_view(draft)}
        stage("workspace_dto")
    if profile and uid:
        target=await db.get(User,parse_id(profile)) if parse_id(profile) else await db.scalar(select(User).where(User.handle==profile.lower()))
        if target:
            p=await person(target.id)
            if p:v["profile"]=p
    if invite and parse_id(invite):
        inv=await db.get(GroupInvite,parse_id(invite))
        if inv and not inv.revoked_at:
            g=await db.get(Group,inv.group_id);owner=await person(g.owner_id)
            if not g.archived_at and owner:
                m=await member(db,g.id,uid,False) if uid else None
                v["circleInvite"]={"id":inv.id,"name":g.name,"owner":owner,**({"status":m.state} if m else {})}
    if token and parse_id(token):
        s=await db.get(Share,parse_id(token))
        if s:
            c=await db.get(Challenge,s.challenge_id)
            d=await db.scalar(select(Delivery).where(Delivery.share_id==s.id,Delivery.recipient_id==uid,Delivery.revoked_at.is_(None))) if uid else None
            cv=next((row for row in v["challenges"] if row["token"]==s.id), None)
            if cv is None:
                cv=await challenge_view(db,c,uid,s,d)
            if cv:
                v["current"]=cv;await person(c.owner_id)
            elif await eligible(db,s,c,uid,public=True) and not await active_share(db,s,c,uid):
                sender=await db.get(User,c.owner_id)
                if sender and sender.status=="active" and sender.handle:
                    v["closedShare"]={"token":s.id,"creator":sender.handle}
        elif uid:
            c=await db.get(Challenge,parse_id(token))
            if c and c.owner_id==uid:
                current=next((row for row in v["challenges"] if row["token"]==c.id), None)
                if current is None:
                    current=await challenge_view(db,c,uid)
                    v["challenges"].append(current)
                v["current"]=current
    v["players"]=list(people.values())
    stage("scoped_resources")
    elapsed = round((time.perf_counter() - started) * 1000)
    # Log slow full projections only. Request ID is generated by middleware,
    # never a client header. Correlate with request_summary for admission and
    # response serialization time. Numbers are wall time including DB awaits.
    if elapsed >= 500:
        log.info("bootstrap_profile request_id=%s total_ms=%d games=%d positions=%d deliveries=%d threads=%d stages_ms=%s",
                 getattr(request.state, "request_id", "-"), elapsed,
                 len(v.get("workspace", {}).get("games", [])), len(v["challenges"]),
                 len(v["deliveries"]) + len(v["sentDeliveries"]), len(v["threads"]),
                 json.dumps(stages, separators=(",", ":")))
    return v


@router.get("/history/responses")
async def response_history(request:Request,before:UUID,limit:int=25,db:AsyncSession=Depends(database)):
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    db.info["projection_cache"]={}
    _,user=await actor(request,db)
    from .errors import fail
    if not 1<=limit<=50:fail(422,"INVALID_PAGE")
    cursor=await db.get(Challenge,before)
    if not cursor or cursor.owner_id!=user.id:fail(404,"NOT_FOUND")
    rows=(await db.scalars(select(Challenge).where(Challenge.owner_id==user.id,
        or_(Challenge.created_at<cursor.created_at,(Challenge.created_at==cursor.created_at)&(Challenge.id<cursor.id)))
        .order_by(Challenge.created_at.desc(),Challenge.id.desc()).limit(limit+1))).all()
    await preload_owner_positions(db,rows[:limit])
    return {"positions":[await challenge_view(db,c,user.id) for c in rows[:limit]],
            "nextCursor":rows[limit-1].id if len(rows)>limit else None}
