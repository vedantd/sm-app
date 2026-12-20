"""Live, server-authoritative milestones. Public and private scopes never mix.

No client counters or mutable XP. A repeated send of the same imported game
moment does not advance position milestones. No database write or background
job is needed; accounts that already participated immediately qualify.
"""
from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select, text, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import actor
from .db import database
from .models import Attempt, Challenge
from .recap import visible_received

router = APIRouter()

# (id, title, instruction, metric, threshold)
PLAYER = (
    ("first_move", "First move", "Play your first position.", "played", 1),
    ("ten_moves", "Ten moves in", "Play 10 different positions.", "played", 10),
)
CREATOR = (
    ("first_spark", "First spark", "Get a reply on a position.", "answered", 1),
    ("position_maker", "Position maker", "Get replies on 5 different positions.", "answered", 5),
    ("circle_builder", "Circle builder", "Get replies from 5 different players.", "players", 5),
)


def progress(played: int, answered: int, players: int):
    counts = {"played": played, "answered": answered, "players": players}
    return [
        {"id": code, "title": title, "description": description,
         "current": min(counts[metric], target), "target": target,
         "earned": counts[metric] >= target}
        for code, title, description, metric, target in (*PLAYER, *CREATOR)
    ]


def public_achievements(answered: int, players: int):
    # Only creator milestones based on currently listed, public-attributed
    # responses. Never pass the private user's played or received totals here.
    counts = {"answered": answered, "players": players}
    descriptions = {
        "first_spark": "Received a public reply.",
        "position_maker": "5 different positions received replies.",
        "circle_builder": "5 different players replied.",
    }
    return [
        {"id": code, "title": title, "description": descriptions[code]}
        for code, title, _, metric, target in CREATOR
        if counts[metric] >= target
    ]


@router.get("/me/milestones")
async def milestones(request: Request, db: AsyncSession = Depends(database)):
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    _, user = await actor(request, db)
    # Re-publishing the same imported game/ply does not mint extra badges.
    played = await db.scalar(
        select(func.count(func.distinct(tuple_(Challenge.game_id, Challenge.ply_index))))
        .select_from(Attempt).join(Challenge, Challenge.id == Attempt.challenge_id)
        .where(Attempt.respondent_id == user.id)
    )
    received = visible_received(user.id).subquery()
    answered, players = (await db.execute(select(
        func.count(func.distinct(tuple_(received.c.game_id, received.c.ply_index))),
        func.count(func.distinct(received.c.respondent_id)),
    ))).one()
    return {"ownerId": user.id, "milestones": progress(played, answered, players)}
