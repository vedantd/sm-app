"""Owner-private seven-day social activity totals. No public recap resource."""
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy import and_, exists, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from .auth import actor, now
from .db import database
from .models import Attempt, Block, Challenge, Delivery, Eligibility, Membership, Share, User

router = APIRouter()


def eligible_group_member(member_id):
    """Same membership-snapshot check as social_policy.eligible, in SQL."""
    return exists(select(1).select_from(Eligibility)
        .join(Membership, Membership.id == Eligibility.membership_id)
        .where(Eligibility.share_id == Share.id, Eligibility.user_id == member_id,
               Membership.group_id == Share.group_id, Membership.user_id == member_id,
               Membership.state == "active")
        .correlate(Share, Attempt))


def visible_received(uid):
    """Owner-visible canonical attempts (the same posted-audience rule as Results).

    EXISTS rather than counting deliveries: an attempt posted in a direct chat,
    a group and a public link is still one person's one move. Closed positions
    can retain historical results; revoked deliveries and left memberships don't.
    """
    respondent = aliased(User)
    blocked = exists(select(1).select_from(Block).where(or_(
        and_(Block.blocker_id == uid, Block.blocked_id == Attempt.respondent_id),
        and_(Block.blocked_id == uid, Block.blocker_id == Attempt.respondent_id),
    )).correlate(Attempt))
    posted = exists(select(1).select_from(Delivery)
        .join(Share, Share.id == Delivery.share_id)
        .where(Delivery.attempt_id == Attempt.id, Delivery.revoked_at.is_(None),
               or_(Share.kind == "link",
                   and_(Share.kind == "direct", Share.target_user_id == Attempt.respondent_id),
                   and_(Share.kind == "group", eligible_group_member(uid),
                        eligible_group_member(Attempt.respondent_id))))
        .correlate(Attempt))
    return (select(Attempt.id, Attempt.respondent_id, Attempt.created_at, Challenge.game_id, Challenge.ply_index).select_from(Attempt)
            .join(Challenge, Challenge.id == Attempt.challenge_id)
            .join(respondent, respondent.id == Attempt.respondent_id)
            .where(Challenge.owner_id == uid, Attempt.respondent_id != uid,
                   respondent.status == "active", ~blocked, posted))


@router.get("/me/weekly-recap")
async def weekly_recap(request: Request, db: AsyncSession = Depends(database)):
    # All metrics use the same snapshot and the same server-owned window. A
    # client cannot request another person's recap or change the time range.
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, user = await actor(request, db)
    uid = user.id
    end = now()
    start = end - timedelta(days=7)
    def within(column):
        return and_(column >= start, column < end)

    # A position counts once, even when it was posted to multiple audiences.
    # Creating a link is included as preparing a share, not as an open or a play.
    shares = exists(select(1).select_from(Share).where(
        Share.challenge_id == Challenge.id, within(Share.created_at))).correlate(Challenge)
    sent = await db.scalar(select(func.count(Challenge.id)).where(
        Challenge.owner_id == uid, or_(shares, within(Challenge.listed_at))))
    played = await db.scalar(select(func.count(Attempt.id)).where(
        Attempt.respondent_id == uid, within(Attempt.created_at)))
    recent = visible_received(uid).where(within(Attempt.created_at)).subquery()
    received, reached = (await db.execute(select(
        func.count(recent.c.id), func.count(func.distinct(recent.c.respondent_id))))).one()
    return {"startAt": int(start.timestamp()*1000), "endAt": int(end.timestamp()*1000),
            "positionsShared": sent, "positionsPlayed": played,
            "movesReceived": received, "playersReached": reached}
