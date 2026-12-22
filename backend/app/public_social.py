"""Public profiles and explicitly listed positions. Never serialize private game or attempt data.

A dedicated public link is the discovery destination. Unlisted links remain separate. Public engagement is
attributed on first submission, not by retroactively reclassifying attempts.
"""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, exists, func, or_, select, text, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from .auth import actor, now
from .achievements import public_achievements
from .challenges import closed, own_challenge, ensure_link
from .db import database
from .errors import fail
from .models import Attempt, Block, Challenge, Follow, Share, User
from .social_policy import blocked

router = APIRouter()
PAGE_SIZE = 24


class VisibilityBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


class ListingBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    collection: str = Field(default="", max_length=48)


def visible_to(uid, owner):
    """A SQL predicate usable in a feed or a follower directory."""
    if uid is None:
        return True
    return ~exists(select(1).select_from(Block).where(or_(
        (Block.blocker_id == uid) & (Block.blocked_id == owner),
        (Block.blocked_id == uid) & (Block.blocker_id == owner),
    )))


def public_conditions():
    return (
        Challenge.listed_at.is_not(None), Challenge.closed_at.is_(None),
        or_(Challenge.expires_at.is_(None), Challenge.expires_at > now()),
        Share.kind == "link", Share.link_key == "public", Share.revoked_at.is_(None),
        User.status == "active", User.handle.is_not(None),
    )


def public_rows(*columns):
    return (select(*columns).select_from(Challenge)
            .join(Share, Share.challenge_id == Challenge.id)
            .join(User, User.id == Challenge.owner_id).where(*public_conditions()))


def played_count():
    respondent = aliased(User)
    return (select(func.count(Attempt.id)).select_from(Attempt)
            .join(respondent, respondent.id == Attempt.respondent_id)
            .where(Attempt.challenge_id == Challenge.id, Attempt.public_attempt.is_(True),
                   respondent.status == "active").correlate(Challenge).scalar_subquery())


async def public_positions(db, uid, *, owner=None, order="recent", offset=0, collection=None):
    count = played_count()
    # Deliberate projection: no actual move, note, PGN, source link, player IDs of responders or private totals.
    query = public_rows(Challenge.id, Share.id, User.handle, Challenge.question, Challenge.fen,
                        Challenge.side_to_move, Challenge.move_number, Challenge.listed_at,
                        count.label("plays"), Challenge.owner_id, Challenge.challenge_mode, Challenge.public_collection).where(visible_to(uid, Challenge.owner_id))
    if owner is not None:
        query = query.where(Challenge.owner_id == owner)
    if collection is not None:
        query = query.where(Challenge.public_collection == collection)
    if order == "following":
        query = query.where(exists(select(1).select_from(Follow).where(
            Follow.follower_id == uid, Follow.followed_id == Challenge.owner_id)))
    if order == "for-you":
        if uid:
            played = exists(select(1).select_from(Attempt).where(
                Attempt.challenge_id == Challenge.id, Attempt.respondent_id == uid))
            query = query.order_by((Challenge.owner_id == uid).asc(), played.asc())
        # A deterministic chronological tie-breaker; no fake engagement or personalized scoring.
        query = query.order_by(count.desc())
    elif order == "popular":
        query = query.order_by(count.desc())
    query = query.order_by(Challenge.listed_at.desc(), Challenge.id.desc())
    rows = (await db.execute(query.offset(offset).limit(PAGE_SIZE + 1))).all()
    played = set()
    if uid and rows:
        played = set((await db.scalars(select(Attempt.challenge_id).where(
            Attempt.respondent_id == uid, Attempt.challenge_id.in_([r[0] for r in rows])))).all())
    return {
        "items": [{"id": cid, "token": sid, "creator": handle, "question": question,
                   "fen": fen, "sideToMove": side, "moveNumber": move,
                   "publishedAt": int(listed.timestamp() * 1000), "plays": n,
                   "played": cid in played, "own": uid == owner_id,
                   **({"challengeMode": "engine"} if mode == "engine" else {}),
                   **({"collection": series} if series else {})}
                  for cid, sid, handle, question, fen, side, move, listed, n, owner_id, mode, series in rows[:PAGE_SIZE]],
        "nextOffset": offset + PAGE_SIZE if len(rows) > PAGE_SIZE and offset + PAGE_SIZE <= 1000 else None,
    }


async def profile_for(db, handle, uid):
    owner = await db.scalar(select(User).where(User.handle == handle.lower(), User.status == "active", User.guest.is_(False)))
    if (not owner
            or (uid is not None and await blocked(db, uid, owner.id))):
        fail(404, "NOT_FOUND")
    return owner


async def follow_count(db, owner, *, incoming):
    peer = Follow.follower_id if incoming else Follow.followed_id
    anchor = Follow.followed_id if incoming else Follow.follower_id
    return int(await db.scalar(select(func.count()).select_from(Follow).join(User, User.id == peer)
                               .where(anchor == owner, User.status == "active", User.handle.is_not(None))) or 0)


@router.get("/public/profiles/{handle}")
async def profile(handle: str, request: Request, db: AsyncSession = Depends(database),
                  order: Literal["recent", "popular"] = "recent", offset: int = Query(0, ge=0, le=1000),
                  collection: str | None = Query(None, max_length=48)):
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, viewer = await actor(request, db, required=False, named=False)
    uid = viewer.id if viewer else None
    owner = await profile_for(db, handle, uid)
    visible = public_rows(Challenge.id, Challenge.game_id, Challenge.ply_index).where(Challenge.owner_id == owner.id).subquery()
    positions = int(await db.scalar(select(func.count()).select_from(visible)) or 0)
    totals = (await db.execute(select(
                              func.count(Attempt.id),
                              func.count(func.distinct(Attempt.respondent_id)),
                              func.count(func.distinct(tuple_(visible.c.game_id, visible.c.ply_index))))
                              .select_from(Attempt)
                              .join(visible, visible.c.id == Attempt.challenge_id)
                              .join(User, User.id == Attempt.respondent_id)
                              .where(Attempt.public_attempt.is_(True), User.status == "active"))).one()
    # Public badges use exactly the public response population (not the owner's
    # private progress). Counts are evaluated in the same read snapshot.
    collections = (await db.execute(public_rows(Challenge.public_collection, func.count(Challenge.id))
        .where(Challenge.owner_id == owner.id, Challenge.public_collection.is_not(None))
        .group_by(Challenge.public_collection).order_by(Challenge.public_collection).limit(100))).all()
    return {"id": owner.id, "handle": owner.handle,
            "collections": [{"name": label, "positions": count} for label, count in collections], "enabled": True, "own": uid == owner.id,
            "isFollowing": bool(uid and await db.get(Follow, (uid, owner.id))),
            "canFollow": bool(viewer and viewer.handle and not viewer.guest and uid != owner.id),
            "achievements": public_achievements(totals[2], totals[1]),
            "stats": {"positions": positions, "movesReceived": totals[0], "playersReached": totals[1],
                      "followers": await follow_count(db, owner.id, incoming=True),
                      "following": await follow_count(db, owner.id, incoming=False)},
            **await public_positions(db, uid, owner=owner.id, order=order, offset=offset, collection=collection)}


@router.get("/public/profiles/{handle}/{direction}")
async def network(handle: str, direction: Literal["followers", "following"], request: Request,
                  db: AsyncSession = Depends(database), offset: int = Query(0, ge=0, le=1000)):
    _, viewer = await actor(request, db, required=False, named=False)
    uid = viewer.id if viewer else None
    owner = await profile_for(db, handle, uid)
    incoming = direction == "followers"
    anchor = Follow.followed_id if incoming else Follow.follower_id
    peer = Follow.follower_id if incoming else Follow.followed_id
    rows = (await db.execute(select(User.id, User.handle).select_from(Follow).join(User, User.id == peer)
              .where(anchor == owner.id, User.status == "active",
                     User.handle.is_not(None), visible_to(uid, User.id))
              .order_by(Follow.created_at.desc(), User.id).offset(offset).limit(PAGE_SIZE + 1))).all()
    return {"items": [{"id": r[0], "handle": r[1]} for r in rows[:PAGE_SIZE]],
            "nextOffset": offset + PAGE_SIZE if len(rows) > PAGE_SIZE and offset + PAGE_SIZE <= 1000 else None}


@router.put("/public/profiles/{handle}/follow")
async def follow(handle: str, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    owner = await profile_for(db, handle, user.id)
    if owner.id == user.id:
        fail(422, "INVALID_TARGET")
    if not await db.get(Follow, (user.id, owner.id)):
        count = await db.scalar(select(func.count()).select_from(Follow).where(Follow.follower_id == user.id))
        if count >= 1000:
            fail(409, "FOLLOW_LIMIT", "You can follow up to 1,000 people during the beta.")
        db.add(Follow(follower_id=user.id, followed_id=owner.id))
    await db.commit()
    return {"following": True}


@router.delete("/public/profiles/{handle}/follow", status_code=204)
async def unfollow(handle: str, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    # Unfollowing is idempotent, even if the other profile disappeared.
    owner = await db.scalar(select(User.id).where(User.handle == handle.lower()))
    if owner is not None:
        await db.execute(delete(Follow).where(Follow.follower_id == user.id, Follow.followed_id == owner))
    await db.commit()
    return Response(status_code=204)


@router.get("/me/public-profile")
async def visibility(request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    return {"enabled": True}


@router.put("/me/public-profile")
async def set_visibility(body: VisibilityBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    # Compatibility for older deployed clients. Never silently unlist positions
    # or delete follows as a side effect of this obsolete setting.
    if not body.enabled:
        fail(409, "PUBLIC_PROFILE_ALWAYS_ON", "SameMove profiles are public. You can remove individual positions from your profile.")
    return {"enabled": True}


@router.put("/challenges/{cid}/listing")
async def list_position(cid: UUID, request: Request, body: ListingBody | None = None, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    c = await own_challenge(db, user.id, cid, True)
    if closed(c):
        fail(409, "CHALLENGE_CLOSED")
    share = await ensure_link(db, c, "public")
    if body is not None:
        c.public_collection = " ".join(body.collection.split()) or None
    c.listed_at = c.listed_at or now()
    await db.commit()
    return {"listed": True, "shareId": share.id}


@router.delete("/challenges/{cid}/listing", status_code=204)
async def unlist_position(cid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    c = await own_challenge(db, user.id, cid, True)
    c.listed_at = None
    await db.commit()
    return Response(status_code=204)


@router.get("/public/positions")
async def discover(request: Request, db: AsyncSession = Depends(database),
                   order: Literal["recent", "popular", "following", "for-you"] = "recent", offset: int = Query(0, ge=0, le=1000)):
    _, viewer = await actor(request, db, required=False, named=False)
    if order == "following" and (not viewer or not viewer.handle):
        return {"items": [], "nextOffset": None}
    return await public_positions(db, viewer.id if viewer else None, order=order, offset=offset)


@router.get("/public/people")
async def search_people(request: Request, db: AsyncSession = Depends(database), q: str = Query(min_length=2, max_length=18)):
    _, viewer = await actor(request, db, required=False, named=False)
    q = q.lower()
    if not q.isascii() or not all(c.isalnum() or c == "_" for c in q):
        return {"items": []}
    # startswith autoescape treats underscores as literal, not SQL wildcards.
    rows = (await db.execute(select(User.id, User.handle).where(User.status == "active", User.guest.is_(False), User.handle.startswith(q, autoescape=True),
             visible_to(viewer.id if viewer else None, User.id))
             .order_by(User.handle).limit(PAGE_SIZE))).all()
    return {"items": [{"id": r[0], "handle": r[1]} for r in rows]}


@router.get("/public/suggested-people")
async def suggested_people(request: Request, db: AsyncSession = Depends(database)):
    _, viewer = await actor(request, db, required=False, named=False)
    uid = viewer.id if viewer else None
    query = public_rows(User.id, User.handle, func.count(Challenge.id).label("positions")).where(
        visible_to(uid, User.id))
    if uid:
        query = query.where(User.id != uid, ~exists(select(1).select_from(Follow).where(
            Follow.follower_id == uid, Follow.followed_id == User.id)))
    rows = (await db.execute(query.group_by(User.id, User.handle)
                            .order_by(func.max(Challenge.listed_at).desc(), User.id).limit(5))).all()
    return {"items": [{"id": uid, "handle": handle, "positions": count} for uid, handle, count in rows]}


@router.get("/public/positions/{token}/community")
async def community(token: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, viewer = await actor(request, db)
    cid = await db.scalar(public_rows(Challenge.id).where(
        Share.id == token, visible_to(viewer.id, Challenge.owner_id)))
    if not cid:
        fail(404, "NOT_FOUND")
    if not await db.scalar(select(Attempt.id).where(
        Attempt.challenge_id == cid, Attempt.respondent_id == viewer.id)):
        fail(403, "MOVE_REQUIRED")
    rows = (await db.execute(select(Attempt.uci, Attempt.san, func.count().label("count"))
            .join(User, User.id == Attempt.respondent_id)
            .where(Attempt.challenge_id == cid, Attempt.public_attempt.is_(True),
                   User.status == "active", visible_to(viewer.id, User.id))
            .group_by(Attempt.uci, Attempt.san).order_by(func.count().desc(), Attempt.uci))).all()
    return {"total": sum(r[2] for r in rows), "moves": [{"uci": u, "san": s, "count": n} for u, s, n in rows]}
