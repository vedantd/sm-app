"""Server-only Lichess CC0 catalog and one-shot community attempts."""
import csv
from dataclasses import dataclass
from datetime import date, timedelta, timezone
from pathlib import Path
from typing import Annotated

import chess
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import actor, now
from .chess_logic import legal_move
from .db import database
from .errors import fail
from .models import PuzzleAttempt, User

router = APIRouter()


@dataclass(frozen=True)
class Puzzle:
    id: str
    fen: str
    solution: tuple[str, ...]
    rating: int
    theme: str


def puzzle_theme(themes):
    # Position context only, never expose forcing tactics or solution details.
    for key, label in (("endgame", "Endgame decision"), ("opening", "Opening decision"),
                       ("middlegame", "Middlegame decision")):
        if key in themes:
            return label
    return "Find the strongest move"


def load_catalog():
    result = {}
    with (Path(__file__).parent / "data" / "lichess_puzzles.csv").open() as source:
        for row in csv.DictReader(source):
            board = chess.Board(row["FEN"])
            assert board.is_valid()
            setup, *line = row["Moves"].split()
            board.push(board.parse_uci(setup))
            fen = board.fen()
            for move in line:
                board.push(board.parse_uci(move))
            puzzle = Puzzle(row["PuzzleId"], fen, tuple(line), int(row["Rating"]), puzzle_theme(row["Themes"].split()))
            assert puzzle.id not in result and len(line) > 0
            result[puzzle.id] = puzzle
    return result


CATALOG = load_catalog()
# Fixed order; every day is shared globally (UTC). Retain IDs and order on expansion.
EPOCH = date(2026, 12, 20)
IDS = tuple(CATALOG)


def daily_ids(day: date):
    index = min((day - EPOCH).days, len(IDS) - 1)
    return [IDS[i] for i in range(index, max(-1, index - 3), -1)]


def daily_number(day):
    # The catalog is finite; previous positions remain playable as archives.
    number = (day - EPOCH).days + 1
    return number if 1 <= number <= len(IDS) else None


def daily_metadata(pid, today):
    day = EPOCH + timedelta(days=IDS.index(pid))
    if day <= today:
        return {"dailyNumber": daily_number(day), "dailyDate": day.isoformat()}
    return {}


def daily_history(attempts, today):
    """Credit exactly the assigned puzzle, on its assigned UTC date. No catch-up
    or replay credit, and no reset until the current day has actually ended."""
    days = set()
    for attempt in attempts:
        day = attempt.created_at.astimezone(timezone.utc).date()
        number = daily_number(day)
        if number and day <= today and IDS[number - 1] == attempt.puzzle_id:
            days.add(day)
    cursor = today if today in days else today - timedelta(days=1)
    streak = 0
    while cursor in days:
        streak += 1
        cursor -= timedelta(days=1)
    week = [today - timedelta(days=i) for i in range(6, -1, -1)]
    return {"streak": streak, "playedToday": today in days,
            "week": [{"date": day.isoformat(), "played": day in days} for day in week]}


async def habit(db, user, today):
    attempts = (await db.scalars(select(PuzzleAttempt).where(PuzzleAttempt.user_id == user.id))).all() if user else []
    return daily_history(attempts, today)


def get_puzzle(pid):
    puzzle = CATALOG.get(pid)
    if not puzzle or not daily_metadata(pid, now().date()):
        fail(404, "NOT_FOUND")
    return puzzle


class MoveBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    uci: Annotated[str, StringConstraints(pattern=r"^[a-h][1-8][a-h][1-8][qrbn]?$")]


async def distribution(db, puzzle, uid):
    from .public_social import visible_to
    rows = (await db.execute(select(PuzzleAttempt.uci, PuzzleAttempt.san, func.count().label("count"))
            .join(User, User.id == PuzzleAttempt.user_id)
            .where(PuzzleAttempt.puzzle_id == puzzle.id, User.status == "active",
                   visible_to(uid, User.id))
            .group_by(PuzzleAttempt.uci, PuzzleAttempt.san)
            .order_by(func.count().desc(), PuzzleAttempt.uci))).all()
    return {"total": sum(r[2] for r in rows), "moves": [{"uci": u, "san": s, "count": n} for u, s, n in rows]}


def preview(puzzle, played=False, today=None):
    board = chess.Board(puzzle.fen)
    return {"id": puzzle.id, "fen": puzzle.fen, "sideToMove": "w" if board.turn else "b",
            "moveNumber": board.fullmove_number, "theme": puzzle.theme, **daily_metadata(puzzle.id, today or now().date()), "difficulty": "Easy" if puzzle.rating < 1350 else
            "Medium" if puzzle.rating < 1750 else "Hard", "played": played}


async def detail(db, puzzle, user):
    attempt = await db.get(PuzzleAttempt, (puzzle.id, user.id)) if user else None
    result = preview(puzzle, bool(attempt))
    if attempt:
        result["habit"] = await habit(db, user, now().date())
        board = chess.Board(puzzle.fen)
        line = []
        for uci in puzzle.solution:
            move = board.parse_uci(uci)
            line.append({"uci": uci, "san": board.san(move)})
            board.push(move)
        initial = chess.Board(puzzle.fen)
        initial.push(initial.parse_uci(attempt.uci))
        result.update({"attempt": {"uci": attempt.uci, "san": attempt.san},
                       "matches": attempt.uci == puzzle.solution[0] or initial.is_checkmate(),
                       "solution": line, "community": await distribution(db, puzzle, user.id)})
    return result


@router.get("/public/puzzles")
async def shelf(request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db, required=False, named=False)
    today = now().date()
    ids = daily_ids(today)
    played = set()
    if user:
        played = set((await db.scalars(select(PuzzleAttempt.puzzle_id).where(
            PuzzleAttempt.user_id == user.id, PuzzleAttempt.puzzle_id.in_(ids)))).all())
    # Counts only; no move breakdown or correct-move percentage before play.
    from .public_social import visible_to
    counts = dict((await db.execute(select(PuzzleAttempt.puzzle_id, func.count())
        .join(User, User.id == PuzzleAttempt.user_id)
        .where(PuzzleAttempt.puzzle_id.in_(ids), User.status == "active",
               visible_to(user.id if user else None, User.id))
        .group_by(PuzzleAttempt.puzzle_id))).all())
    return {"day": today.isoformat(), "activeDaily": daily_number(today) is not None,
            "habit": await habit(db, user, today),
            "items": [{**preview(CATALOG[pid], pid in played, today), "players": counts.get(pid, 0)} for pid in ids]}


@router.get("/public/puzzles/{pid}")
async def puzzle_detail(pid: str, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db, required=False, named=False)
    return await detail(db, get_puzzle(pid), user)


@router.post("/public/puzzles/{pid}/attempt")
async def submit(pid: str, body: MoveBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    puzzle = get_puzzle(pid)
    uci, san = legal_move(puzzle.fen, body.uci)
    # The unique key serializes racing tabs/requests, with no second attempt.
    await db.execute(insert(PuzzleAttempt).values(puzzle_id=pid, user_id=user.id, uci=uci, san=san, created_at=now())
                     .on_conflict_do_nothing(index_elements=["puzzle_id", "user_id"]))
    attempt = await db.get(PuzzleAttempt, (pid, user.id))
    if attempt.uci != uci:
        fail(409, "ALREADY_PLAYED", "You already locked a move for this puzzle.")
    await db.commit()
    return await detail(db, puzzle, user)
