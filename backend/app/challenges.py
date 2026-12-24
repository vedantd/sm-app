import hashlib
from datetime import timedelta
from uuid import UUID

from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, tuple_, update, text
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import actor, now
from .chess_logic import legal_move, position
from .db import database
from .errors import fail
from .games import PositionInput, own_game
from .social_policy import active_share, attach_delivery, eligible, visible_attempts
from .share_stats import bump
from .schemas import AcceptResult, OwnerView, PublishResult, ShareView, SubmitResult
from .models import Activity, Attempt, Challenge, Delivery, Draft, Game, Idempotency, Share, User, LineProgress
from .line_engine import (add_turn, analyze, complete, intended_moves, line_needs, line_profile, progress_view,
                          line_fields, require_engine, unavailable, TARGET)

router = APIRouter()


class PublishBody(PositionInput):
    draftRevision: int | None = Field(default=None, ge=0)
    prepareLink: bool = False


class LinkBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(default="", max_length=40)


class MoveBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    uci: str = Field(pattern=r"^[a-h][1-8][a-h][1-8][qrbn]?$")


class EventBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["open", "pick", "signin"]
    source: str = Field(default="", max_length=8, pattern=r"^[a-z]*$")


class ReadBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attemptIds: list[UUID] = Field(max_length=100)


def closed(challenge):
    return bool(challenge.closed_at or (challenge.expires_at and challenge.expires_at <= now()))


async def own_challenge(db, uid, cid, lock=False):
    query = select(Challenge).where(Challenge.id == cid, Challenge.owner_id == uid)
    if lock:
        query = query.with_for_update()
    challenge = await db.scalar(query)
    if challenge is None:
        fail(404, "NOT_FOUND")
    return challenge


def preview(challenge, share, handle, delivery):
    # Never include answer fields, PGN, raw note, ply index, or source link in preview.
    return {"state": "preview", "token": share.id, "shareId": share.id, "owner": challenge.owner_id,
            "creator": handle, "question": challenge.question, "fen": challenge.fen,
            "sideToMove": challenge.side_to_move, "moveNumber": challenge.move_number, "audience": "Public link",
            "challengeMode": challenge.challenge_mode, "accepted": bool(delivery), "alreadyPlayed": False, "available": True}


async def original(db, challenge):
    game = await db.get(Game, challenge.game_id)
    dto = {"id": challenge.id, "owner": challenge.owner_id, "question": challenge.question, "fen": challenge.fen,
           "sideToMove": challenge.side_to_move, "moveNumber": challenge.move_number, "answerUci": challenge.answer_uci,
           "answerSan": challenge.answer_san, "gamePgn": game.replay_pgn, "plyIndex": challenge.ply_index,
           "note": challenge.private_note, "closed": closed(challenge),
           "challengeMode": challenge.challenge_mode, "intendedLine": challenge.intended_line}
    if challenge.include_source_link and game.canonical_url:
        dto["sourceUrl"] = game.canonical_url
    return dto


def attempt_view(attempt, handle, challenge):
    return {"id": attempt.id, "playerId": attempt.respondent_id, "player": handle,
            "uci": attempt.uci, "san": attempt.san, "sameMove": attempt.uci == challenge.answer_uci,
            "at": int(attempt.created_at.timestamp()*1000), "read": attempt.author_read_at is not None, **line_fields(attempt)}


async def reveal(db, challenge, share, owner_handle, delivery, attempt, viewer_handle):
    visible = await visible_attempts(db, challenge, attempt.respondent_id, share)
    return {**preview(challenge, share, owner_handle, delivery), **await original(db, challenge),
            "state": "reveal", "alreadyPlayed": True, "available": not closed(challenge) and not share.revoked_at,
            "attemptId": attempt.id, "replies": [attempt_view(a, h, challenge) for a,h in visible]}


async def view_owner(db, challenge):
    return {"state": "owner", **await original(db, challenge)}


@router.post("/challenges", status_code=201, response_model=PublishResult, response_model_exclude_none=True)
async def publish(body: PublishBody, request: Request, db: AsyncSession = Depends(database),
                  idempotency_key: str = Header(alias="Idempotency-Key", min_length=8, max_length=100)):
    _, user = await actor(request, db)
    await db.execute(select(User).where(User.id == user.id).with_for_update())
    # Preserve the V1 receipt hash for ordinary move-only publications.
    excluded = {"draftRevision"}
    if not body.prepareLink:
        excluded.add("prepareLink")  # older idempotency receipts remain valid
    if body.challengeMode == "move" and not body.intendedLine:
        excluded.update({"challengeMode", "intendedLine"})
    payload_hash = hashlib.sha256(body.model_dump_json(exclude=excluded).encode()).hexdigest()
    receipt = await db.get(Idempotency, (user.id, idempotency_key))
    if receipt and receipt.expires_at <= now():
        await db.delete(receipt)
        await db.flush()
        receipt = None
    if receipt:
        if receipt.operation != "publish" or receipt.request_hash != payload_hash:
            fail(409, "IDEMPOTENCY_CONFLICT")
        challenge = await own_challenge(db, user.id, receipt.result_resource_id)
        draft = await db.get(Draft, user.id)
        if draft and body.draftRevision == draft.revision and draft.game_id == body.gameId:
            await db.delete(draft)
            await db.commit()
        return {"id": challenge.id, "challenge": await view_owner(db, challenge)}
    if body.challengeMode == "engine":
        require_engine(request.app.state.engine)
    game = await own_game(db, user.id, body.gameId)
    if game.hidden_at:
        fail(404, "NOT_FOUND")
    draft = await db.get(Draft, user.id)
    if body.draftRevision is not None:
        if not draft or draft.revision != body.draftRevision or (draft.game_id,draft.ply_index,draft.question,draft.note,draft.include_link,draft.challenge_mode,draft.intended_line)!=(body.gameId,body.plyIndex,body.question,body.note,body.includeLink,body.challengeMode,body.intendedLine):
            fail(409,"DRAFT_CHANGED","Your draft changed. Review it before publishing.")
    pos = position(game.replay_pgn, body.plyIndex, game.selected_side)
    intended_moves(pos["fen"], body.intendedLine)
    challenge = Challenge(owner_id=user.id, game_id=game.id, ply_index=body.plyIndex,
                          question=body.question.strip() or "What would you play?", private_note=body.note,
                          include_source_link=body.includeLink,
                          challenge_mode=body.challengeMode, intended_line=body.intendedLine, **pos)
    db.add(challenge)
    await db.flush()
    # The normal external-share flow already creates this unlisted link on
    # the next screen. Opt-in moves the same operation into the publish
    # transaction. Receipt replay never reopens a revoked link.
    if body.prepareLink:
        await ensure_link(db, challenge)
    if draft and body.draftRevision == draft.revision and draft.game_id == game.id:
        await db.delete(draft)
    db.add(Idempotency(user_id=user.id, key=idempotency_key, operation="publish", request_hash=payload_hash,
                       result_resource_id=challenge.id, expires_at=now()+timedelta(hours=24)))
    result = {"id": challenge.id, "challenge": await view_owner(db, challenge)}
    await db.commit()
    return result


@router.get("/challenges/{cid}", response_model=OwnerView, response_model_exclude_none=True)
async def get_challenge(cid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    return await view_owner(db, await own_challenge(db, user.id, cid))


async def ensure_link(db, challenge, key="default", label=None):
    share = await db.scalar(select(Share).where(Share.challenge_id == challenge.id,
        Share.kind == "link", Share.link_key == key, Share.revoked_at.is_(None)))
    if share:
        return share
    count = await db.scalar(select(func.count()).select_from(Share).where(
        Share.challenge_id == challenge.id, Share.kind == "link"))
    if count >= 50:
        fail(409, "LINK_ROTATION_LIMIT")
    active = await db.scalar(select(func.count()).select_from(Share).where(
        Share.challenge_id == challenge.id, Share.kind == "link", Share.revoked_at.is_(None)))
    if active >= 12:
        fail(409, "LINK_AUDIENCE_LIMIT", "Disable unused links before adding more.")
    share = Share(challenge_id=challenge.id, kind="link", link_key=key, link_label=label)
    db.add(share)
    await db.flush()
    return share


@router.post("/challenges/{cid}/shares/link")
async def create_link(cid: UUID, request: Request, body: LinkBody | None = None, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge = await own_challenge(db, user.id, cid, True)
    if closed(challenge):
        fail(409, "CHALLENGE_CLOSED")
    label = " ".join(body.label.split()) if body else ""
    if label and (any(not ch.isprintable() for ch in label) or len(label.casefold()) > 90):
        fail(422, "INVALID_LINK_LABEL")
    share = await ensure_link(db, challenge, "named:" + label.casefold() if label else "default", label or None)
    await db.commit()
    return {"shareId": share.id, "url": request.app.state.config.public_origin + "/c/" + str(share.id)}


@router.delete("/challenges/{cid}/shares/link/{sid}", status_code=204)
async def revoke_one_link(cid: UUID, sid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge = await own_challenge(db, user.id, cid, True)
    share = await db.scalar(select(Share).where(Share.id == sid, Share.challenge_id == cid, Share.kind == "link"))
    if not share:
        fail(404, "NOT_FOUND")
    # Idempotent retries of an older revoked public link must not unlist a
    # replacement public link published since the initial request.
    if share.revoked_at is None:
        share.revoked_at = now()
        if share.link_key == "public":
            challenge.listed_at = None
    await db.commit()
    return Response(status_code=204)


@router.delete("/challenges/{cid}/shares/link", status_code=204)
async def revoke_link(cid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge = await own_challenge(db, user.id, cid, True)
    challenge.listed_at = None
    await db.execute(update(Share).where(Share.challenge_id == cid, Share.kind == "link", Share.revoked_at.is_(None)).values(revoked_at=now()))
    await db.commit()
    return Response(status_code=204)


@router.post("/challenges/{cid}/close")
async def close(cid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge = await own_challenge(db, user.id, cid, True)
    challenge.closed_at = challenge.closed_at or now()
    challenge.listed_at = None
    # A closed challenge can never be played again, so unfinished lines are dead weight.
    await db.execute(delete(LineProgress).where(LineProgress.challenge_id == cid))
    await db.commit()
    return await view_owner(db, challenge)


async def load_share(db, sid, lock=False):
    # Lock canonical challenge before reading the current share state, so revoke/close/submit serialize.
    cid = await db.scalar(select(Share.challenge_id).where(Share.id == sid))
    if cid is None:
        fail(404, "NOT_FOUND")
    query = select(Challenge).where(Challenge.id == cid)
    if lock:
        query = query.with_for_update()
    challenge = await db.scalar(query)
    share = await db.get(Share, sid)
    owner = await db.get(User, challenge.owner_id) if challenge else None
    if not challenge or not share or not owner or owner.status != "active":
        fail(404, "NOT_FOUND")
    return challenge, share, owner


async def get_delivery(db, share, user):
    if not user:
        return None
    return await db.scalar(select(Delivery).where(Delivery.share_id == share.id, Delivery.recipient_id == user.id,
                                                   Delivery.revoked_at.is_(None)))


@router.get("/shares/{sid}", response_model=ShareView, response_model_exclude_none=True)
async def share_view(sid: UUID, request: Request, db: AsyncSession = Depends(database)):
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, user = await actor(request, db, required=False, named=False)
    challenge, share, owner = await load_share(db, sid)
    if user and user.id == owner.id and await eligible(db,share,challenge,user.id):
        return await view_owner(db, challenge)
    if not await eligible(db,share,challenge,user.id if user else None,public=True):
        fail(404,"NOT_FOUND")
    delivery = await get_delivery(db, share, user)
    if delivery and delivery.attempt_id:
        attempt = await db.get(Attempt, delivery.attempt_id)
        return await reveal(db, challenge, share, owner.handle, delivery, attempt, user.handle)
    if not await active_share(db,share,challenge,user.id if user else None):
        link_closed(owner)
    return preview(challenge, share, owner.handle, delivery)


def link_closed(owner):
    # Only reached by someone eligible for the share, so naming the sender leaks nothing new.
    raise HTTPException(410, detail={"code": "LINK_CLOSED", "message": "This position is closed.", "creator": owner.handle})


@router.post("/shares/{sid}/events", status_code=204)
async def share_event(sid: UUID, body: EventBody, db: AsyncSession = Depends(database)):
    # Anonymous by design (counted before sign-in) and always 204, so it never reveals whether a link exists.
    share = await db.scalar(select(Share).join(Challenge, Challenge.id == Share.challenge_id)
        .join(User, User.id == Challenge.owner_id)
        .where(Share.id == sid, Share.kind == "link", Share.revoked_at.is_(None),
               Challenge.closed_at.is_(None), User.status == "active",
               User.handle.is_not(None),
               (Challenge.expires_at.is_(None) | (Challenge.expires_at > now()))))
    if share:
        # Only an open has channel attribution. A pick reports no UCI, FEN,
        # visitor identity, device or any other data apart from the link.
        await bump(db, share.id, {"open":"opens", "pick":"picks", "signin":"signins"}[body.kind],
                   body.source if body.kind == "open" else "")
        await db.commit()
    return Response(status_code=204)


def associate(delivery, attempt):
    delivery.attempt_id = attempt.id
    delivery.posted_at = now()


@router.post("/shares/{sid}/accept", response_model=AcceptResult, response_model_exclude_none=True)
async def accept(sid: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge, share, owner = await load_share(db, sid, True)
    if user.id == owner.id:
        fail(409, "OWNER_CANNOT_PLAY")
    if not await eligible(db,share,challenge,user.id):
        fail(404,"NOT_FOUND")
    delivery = await get_delivery(db, share, user)
    if delivery and delivery.attempt_id:
        return {"deliveryId": delivery.id, "share": await reveal(db, challenge, share, owner.handle, delivery,
                                                                 await db.get(Attempt, delivery.attempt_id), user.handle)}
    if not await active_share(db,share,challenge,user.id):
        link_closed(owner)
    first = delivery is None
    delivery = await attach_delivery(db,share,challenge,user.id)
    if delivery.revoked_at:
        fail(404,"NOT_FOUND")
    if first and share.kind == "link":
        await bump(db, share.id, "accepted")
    delivery.read_at, delivery.dismissed_at = now(), None
    if delivery.attempt_id:
        dto = await reveal(db,challenge,share,owner.handle,delivery,await db.get(Attempt,delivery.attempt_id),user.handle)
    else:
        dto = preview(challenge,share,owner.handle,delivery)
    await db.commit()
    return {"deliveryId": delivery.id, "share": dto}


@router.post("/shares/{sid}/attempts", response_model=SubmitResult, response_model_exclude_none=True)
async def submit(sid: UUID, body: MoveBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge, share, owner = await load_share(db, sid, True)
    if owner.id == user.id:
        fail(409, "OWNER_CANNOT_PLAY")
    if not await eligible(db,share,challenge,user.id):
        fail(404,"NOT_FOUND")
    delivery = await get_delivery(db, share, user)
    if not delivery:
        fail(409, "ACCEPT_REQUIRED")
    attempt = await db.scalar(select(Attempt).where(Attempt.challenge_id == challenge.id, Attempt.respondent_id == user.id))
    if attempt:
        if not delivery.attempt_id:
            fail(409, "ACCEPT_REQUIRED")
        if attempt.uci != body.uci:
            fail(409, "ALREADY_PLAYED")
        return {"attemptId": attempt.id, "share": await reveal(db, challenge, share, owner.handle, delivery, attempt, user.handle)}
    if not await active_share(db,share,challenge,user.id):
        fail(404,"NOT_FOUND")
    if challenge.challenge_mode == "engine":
        fail(409, "LINE_REQUIRED", "Play the defense challenge instead.")
    uci, san = legal_move(challenge.fen, body.uci)
    # Only a new submission through an explicitly listed public link is public engagement.
    # A previously submitted private move is never reclassified by opening a public link.
    attempt = Attempt(challenge_id=challenge.id, respondent_id=user.id, uci=uci, san=san,
                      public_attempt=bool(share.kind == "link" and share.link_key == "public" and challenge.listed_at is not None))
    return await finalize_attempt(db, challenge, share, owner, user, delivery, attempt)


async def finalize_attempt(db, challenge, share, owner, user, delivery, attempt):
    db.add(attempt)
    await db.flush()
    if share.kind == "link":
        await bump(db, share.id, "played")
    candidates = (await db.scalars(select(Delivery).join(Share, Share.id == Delivery.share_id)
        .where(Delivery.challenge_id == challenge.id, Delivery.recipient_id == user.id,
               Delivery.revoked_at.is_(None), Share.revoked_at.is_(None)))).all()
    for item in candidates:
        audience_share=await db.get(Share,item.share_id)
        if await active_share(db,audience_share,challenge,user.id):
            associate(item, attempt)
    delivery.read_at, delivery.dismissed_at = now(), None
    db.add(Activity(recipient_id=owner.id, actor_id=user.id, challenge_id=challenge.id, attempt_id=attempt.id,
                    kind="move", event_key=f"move:{attempt.id}"))
    result = {"attemptId": attempt.id, "share": await reveal(db, challenge, share, owner.handle, delivery, attempt, user.handle)}
    await db.commit()
    return result


class TurnBody(MoveBody):
    step: int = Field(ge=0, lt=TARGET)


class FinishBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    step: int = Field(ge=1, le=TARGET)
    reasoning: str = Field(default="", max_length=240)


async def line_context(db, sid, user, lock=False):
    challenge, share, owner = await load_share(db, sid, lock)
    if owner.id == user.id:
        fail(409, "OWNER_CANNOT_PLAY")
    if not await eligible(db, share, challenge, user.id):
        fail(404, "NOT_FOUND")
    if challenge.challenge_mode != "engine":
        fail(409, "MOVE_CHALLENGE")
    delivery = await get_delivery(db, share, user)
    if not delivery:
        fail(409, "ACCEPT_REQUIRED")
    prior = await db.scalar(select(Attempt).where(Attempt.challenge_id == challenge.id,
                                                  Attempt.respondent_id == user.id))
    if prior and not delivery.attempt_id:
        fail(409, "ACCEPT_REQUIRED")
    if not prior and not await active_share(db, share, challenge, user.id):
        link_closed(owner)
    progress = await db.get(LineProgress, (challenge.id, user.id))
    return challenge, share, owner, delivery, prior, progress


@router.get("/shares/{sid}/line")
async def get_line(sid: UUID, request: Request, db: AsyncSession = Depends(database)):
    # One snapshot: a finish landing mid-read can't look like an empty (reset) line.
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, user = await actor(request, db)
    challenge, _, _, _, prior, progress = await line_context(db, sid, user)
    if prior:
        return {"finished": True}
    return progress_view(challenge.fen, progress.moves if progress else [])


def settled_turn(challenge, prior, progress, body):
    """The response for a finished, retried or stale turn; None when this turn should be played."""
    if prior:
        return {"finished": True}
    moves = progress.moves if progress else []
    player_moves = [m for m in moves if m["by"] == "player"]
    if body.step < len(player_moves) and player_moves[body.step]["uci"] == body.uci:
        return progress_view(challenge.fen, moves)  # lost response / same retry
    if body.step != len(player_moves) or complete(challenge.fen, moves):
        fail(409, "LINE_CHANGED", "Your challenge has advanced. Reload to continue.")
    return None


@router.post("/shares/{sid}/line")
async def play_turn(sid: UUID, body: TurnBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge, _, _, _, prior, progress = await line_context(db, sid, user, True)
    if (settled := settled_turn(challenge, prior, progress, body)) is not None:
        return settled
    moves = list(progress.moves) if progress else []
    health = request.app.state.engine
    profile = health.profile_id
    needs = await line_needs(db, challenge, moves, body.uci, profile)
    fresh = None
    if needs.search:
        # The feature flag only stops new engine challenges; published ones stay playable.
        if not health.ready:
            unavailable(health.retry_after())
        # actor() holds the global write lock; never keep it, the challenge row lock or a
        # pooled connection during a multi-second search. Re-validate after re-locking instead.
        await db.rollback()
        async with health.budget.interactive():
            fresh = await analyze(request.app.state.config, health, needs)
        _, user = await actor(request, db)
        challenge, _, _, _, prior, progress = await line_context(db, sid, user, True)
        if (settled := settled_turn(challenge, prior, progress, body)) is not None:
            return settled
        if (progress.moves if progress else []) != moves:
            fail(409, "LINE_CHANGED", "Your challenge has advanced. Reload to continue.")
    result = await add_turn(db, challenge, moves, body.uci, fresh, profile)
    if progress is None:
        progress = LineProgress(challenge_id=challenge.id, respondent_id=user.id)
        db.add(progress)
    progress.moves, progress.updated_at = result, now()
    await db.commit()
    return progress_view(challenge.fen, result)


@router.post("/shares/{sid}/line/finish", response_model=SubmitResult, response_model_exclude_none=True)
async def finish_line(sid: UUID, body: FinishBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge, share, owner, delivery, prior, progress = await line_context(db, sid, user, True)
    if prior:
        return {"attemptId": prior.id, "share": await reveal(db, challenge, share, owner.handle, delivery, prior, user.handle)}
    if not progress or not progress.moves:
        fail(409, "LINE_REQUIRED", "Play your first move before submitting.")
    moves = progress.moves
    if body.step != sum(m["by"] == "player" for m in moves):
        fail(409, "LINE_CHANGED", "Your challenge has advanced. Reload to continue.")
    if "\x00" in body.reasoning:
        fail(422, "INVALID_INPUT")
    first = moves[0]
    attempt = Attempt(challenge_id=challenge.id, respondent_id=user.id, uci=first["uci"], san=first["san"],
                      played_line=moves, line_complete=complete(challenge.fen, moves),
                      reasoning=body.reasoning.strip(), engine_profile_id=line_profile(moves),
                      public_attempt=bool(share.kind == "link" and share.link_key == "public" and challenge.listed_at is not None))
    await db.delete(progress)
    return await finalize_attempt(db, challenge, share, owner, user, delivery, attempt)


async def cleanup_progress(sessions, batch=500):
    """Delete unfinished lines only where play is permanently impossible.

    Progress on a challenge that can still be played is never expired: deleting
    it would let the player start over (a takeback or a second attempt).
    """
    total = 0
    while True:
        async with sessions() as db:
            dead = (select(LineProgress.challenge_id, LineProgress.respondent_id)
                    .join(Challenge, Challenge.id == LineProgress.challenge_id)
                    .where(Challenge.closed_at.is_not(None) | (Challenge.expires_at <= now())).limit(batch))
            removed = (await db.execute(delete(LineProgress).where(
                tuple_(LineProgress.challenge_id, LineProgress.respondent_id).in_(dead)))).rowcount
            await db.commit()
        total += removed
        if removed < batch:
            return total


async def responses_for(db, challenge):
    attempts = (await db.execute(select(Attempt, User.handle).join(User, User.id == Attempt.respondent_id)
        .where(Attempt.challenge_id == challenge.id, User.status == "active").order_by(Attempt.created_at.desc()))).all()
    deliveries = (await db.execute(select(Delivery, User.handle).join(User, User.id == Delivery.recipient_id)
        .where(Delivery.challenge_id == challenge.id, User.status == "active"))).all()
    shares = (await db.scalars(select(Share).where(Share.challenge_id == challenge.id))).all()
    attempts = await visible_attempts(db,challenge,challenge.owner_id)
    deliveries = [(d,h) for d,h in deliveries if await eligible(db,await db.get(Share,d.share_id),challenge,challenge.owner_id) and await eligible(db,await db.get(Share,d.share_id),challenge,d.recipient_id)]
    return attempts, deliveries, shares


@router.get("/responses")
async def responses(request: Request, db: AsyncSession = Depends(database), limit: int = 30, offset: int = 0):
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, user = await actor(request, db)
    if not 1 <= limit <= 100 or offset < 0:
        fail(422, "INVALID_PAGE")
    challenges = (await db.scalars(select(Challenge).where(Challenge.owner_id == user.id)
        .order_by(Challenge.created_at.desc(), Challenge.id.desc()).offset(offset).limit(limit+1))).all()
    rows = []
    for challenge in challenges[:limit]:
        attempts, deliveries, shares = await responses_for(db, challenge)
        rows.append({"id": challenge.id, "question": challenge.question, "fen": challenge.fen,
                     "closed": closed(challenge), "responseCount": len(attempts),
                     "newResponseCount": sum(a.author_read_at is None for a, _ in attempts),
                     "waitingCount": len({d.recipient_id for d, _ in deliveries if not d.attempt_id
                                          and not closed(challenge) and any(s.id == d.share_id and not s.revoked_at for s in shares)})})
    return {"positions": rows, "nextOffset": offset+limit if len(challenges)>limit else None}


@router.get("/responses/{cid}")
async def response_detail(cid: UUID, request: Request, db: AsyncSession = Depends(database)):
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, user = await actor(request, db)
    challenge = await own_challenge(db, user.id, cid)
    attempts, deliveries, shares = await responses_for(db, challenge)
    return {**await view_owner(db, challenge), "replies": [attempt_view(a, h, challenge) for a, h in attempts],
            "shares": [{"id": s.id, "kind": s.kind, "revoked": bool(s.revoked_at),
                        "recipients": [{"playerId": d.recipient_id, "player": h,
                                       "state": "responded" if d.attempt_id else "unavailable" if closed(challenge) or s.revoked_at else "waiting"}
                                       for d, h in deliveries if d.share_id == s.id]} for s in shares]}


@router.post("/responses/{cid}/read", status_code=204)
async def read_responses(cid: UUID, body: ReadBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    challenge = await own_challenge(db, user.id, cid)
    visible = {a.id for a, _ in await visible_attempts(db, challenge, user.id)}
    ids = list(visible.intersection(body.attemptIds))
    await db.execute(update(Attempt).where(Attempt.challenge_id == cid, Attempt.id.in_(ids),
                                           Attempt.author_read_at.is_(None)).values(author_read_at=now()))
    await db.execute(update(Activity).where(Activity.recipient_id == user.id, Activity.challenge_id == cid,
                                            Activity.attempt_id.in_(ids), Activity.read_at.is_(None)).values(read_at=now()))
    await db.commit()
    return Response(status_code=204)
