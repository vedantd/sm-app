import asyncio
import re
import secrets
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import delete, func, select, update, or_
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import actor, now
from .chess_logic import parse_game, position
from .moment_clock import replay_clock_boosts, enrich_clock_source
from .moment_discovery import RECENT_GAMES, RECENT_SYNC_INTERVAL
from .moment_engine import VERSION as MOMENT_VERSION
from .db import database
from .errors import fail
from .line_engine import intended_moves, require_engine
from .models import ChessHandle, Draft, Game, User
from .providers import chesscom_import,lichess_import

router = APIRouter()
# Game lists run newest-played first; pasted PGNs have no finish time and sort by when they were added.
PLAYED = func.coalesce(Game.finished_at, Game.created_at)


class ImportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["player", "link", "pgn"]
    provider: Literal["chesscom", "lichess", "pgn"]
    username: str = Field(min_length=1, max_length=50)
    limit: int = Field(default=20, ge=1, le=20)
    url: str | None = Field(default=None, max_length=250)
    month: str | None = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    before: int | None = Field(default=None, ge=0, le=4_102_444_800_000)
    pgn: str | None = Field(default=None, max_length=100_000)
    saveShortcut: bool = False

    @model_validator(mode="after")
    def valid_mode(self):
        self.username = self.username.strip().lower()
        if not self.username or (self.provider != "pgn" and not re.fullmatch(r"[a-z0-9_-]{1,50}", self.username)):
            raise ValueError("Invalid player name")
        if (self.mode == "pgn") != bool(self.pgn) or (self.mode == "link") != bool(self.url):
            raise ValueError("Invalid import parameters")
        if self.mode != "pgn" and self.provider == "pgn":
            raise ValueError("Choose a game provider")
        return self


def header(pgn: str, name: str):
    m = re.search(r'^\[' + name + r' "([^"\n]{1,80})"\]', pgn[:4000], re.M)
    return m.group(1).strip() if m else None


def game_view(game: Game, detail=False):
    dto = {"id": game.id, "provider": game.provider, "white": game.white_name, "black": game.black_name,
           "side": game.selected_side, "result": game.result, "timeControl": game.time_control,
           "finishedAt": int(game.finished_at.timestamp()*1000) if game.finished_at else None,
           "sourceVerified": game.source_verified, "username": game.imported_for, "url": game.canonical_url}
    for key, tag in (("whiteElo", "WhiteElo"), ("blackElo", "BlackElo")):
        value = header(game.raw_pgn, tag)
        if value and value.isdigit() and len(value) <= 4:
            dto[key] = int(value)
    termination = header(game.raw_pgn, "Termination")
    if termination:
        dto["termination"] = termination
    if detail:
        dto["pgn"] = game.replay_pgn
        boosts = replay_clock_boosts(game.replay_pgn, game.raw_pgn)
        if any(boosts):
            dto["momentClockBoosts"] = boosts
    return dto


async def own_game(db, user_id, game_id):
    game = await db.scalar(select(Game).where(Game.id == game_id, Game.owner_id == user_id))
    if game is None:
        fail(404, "NOT_FOUND")
    return game


@router.post("/games/import")
async def import_games(body: ImportBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    uid = user.id
    handle = await db.get(ChessHandle, (uid, body.provider)) if body.provider != "pgn" else None
    if handle and handle.username != body.username:
        fail(422, "GAME_NOT_YOURS", "Change your saved username in Profile to import someone else’s games.")
    await db.rollback()  # don't hold a DB transaction during provider network calls
    if body.mode == "pgn":
        rows, checked, next_before = [{**await asyncio.to_thread(parse_game,body.pgn,body.username), "raw_pgn": body.pgn, "source_verified": False,
                          "finished_at": None, "external_key": None, "canonical_url": None}], [], None
    elif body.provider == "chesscom":
        rows, checked, next_before = await chesscom_import(body.username, request.app.state.config.provider_user_agent,
                                             body.limit, body.url, body.month, body.before)
    else:
        rows, checked, next_before=await lichess_import(body.username,request.app.state.config.provider_user_agent,body.limit,body.url,body.before)
    _, user = await actor(request, db)
    if user.id != uid:
        fail(401, "AUTH_REQUIRED")
    await db.execute(select(User).where(User.id == uid).with_for_update())
    if body.provider != "pgn":
        handle = await db.get(ChessHandle, (uid, body.provider))
        if handle and handle.username != body.username:
            fail(409, "CHESS_USERNAME_CHANGED")
        recent_page = body.mode == "player" and body.before is None and body.month is None
        # A successful recent archive lookup verifies the account even if it
        # has no completed standard games. Seed discovery from the page we
        # already fetched instead of waiting for (or duplicating) a worker fetch.
        if body.saveShortcut and (rows or recent_page) and not handle:
            handle = ChessHandle(user_id=uid, provider=body.provider, username=body.username)
            db.add(handle)
        if handle and recent_page:
            stamp = now()
            # Refreshing a linked account must also wake discovery when its
            # previous archive scan was already complete. Do not break a live
            # worker lease: its final recheck sees any newly imported games.
            if not handle.moment_lease_until or handle.moment_lease_until <= stamp:
                handle.moment_sync_after = stamp
                handle.moment_priority = 0
                handle.moment_failures = 0
                if body.limit == RECENT_GAMES:
                    if handle.moment_sync_version is None:
                        handle.moment_sync_version = MOMENT_VERSION
                    handle.moment_fetch_after = stamp + RECENT_SYNC_INTERVAL
                    # Only seed an uninitialized cursor, never restart older
                    # history or overwrite a previously exhausted archive.
                    if handle.moment_archive_before is None and not handle.moment_archive_done:
                        handle.moment_archive_before = next_before
                        handle.moment_archive_done = next_before is None
    results = []
    for row in rows:
        predicate = (Game.provider == body.provider) & (Game.external_key == row["external_key"]) if row["external_key"] else (
            Game.external_key.is_(None) & (Game.pgn_hash == row["pgn_hash"]))
        game = await db.scalar(select(Game).where(Game.owner_id == uid, Game.selected_side == row["selected_side"], predicate))
        if game:
            game.hidden_at = None
            if game.imported_for == body.username:
                enrich_clock_source(game, row)
                if game.finished_at is None and game.source_verified and row.get("source_verified") and row.get("finished_at"):
                    game.finished_at = row["finished_at"]
        else:
            game = Game(owner_id=uid, provider=body.provider, imported_for=body.username, **row)
            db.add(game)
            await db.flush()
        results.append(game_view(game, detail=True))
    await db.commit()
    return {"games": results, "checkedMonths": checked, "nextBefore": next_before, "linked": handle is not None}


@router.get("/games")
async def list_games(request: Request, db: AsyncSession = Depends(database), limit: int = 50, offset: int = 0, before: UUID | None = None):
    _, user = await actor(request, db)
    if not 1 <= limit <= 100 or offset < 0:
        fail(422, "INVALID_PAGE")
    query=select(Game).where(Game.owner_id == user.id, Game.hidden_at.is_(None))
    if before:
        cursor=await own_game(db,user.id,before)
        at=cursor.finished_at or cursor.created_at
        query=query.where(or_(PLAYED<at,(PLAYED==at)&(Game.id<cursor.id)))
    games=(await db.scalars(query.order_by(PLAYED.desc(),Game.id.desc()).limit(limit+1).offset(0 if before else offset))).all()
    return {"games":[game_view(g) for g in games[:limit]],"nextOffset":offset+limit if len(games)>limit and not before else None,
            "nextCursor":games[limit-1].id if len(games)>limit else None}


@router.get("/games/{game_id}")
async def get_game(game_id: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    return game_view(await own_game(db, user.id, game_id), detail=True)


@router.delete("/games/{game_id}", status_code=204)
async def hide_game(game_id: UUID, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    game = await own_game(db, user.id, game_id)
    game.hidden_at = now()
    await db.execute(delete(Draft).where(Draft.user_id == user.id, Draft.game_id == game.id))
    await db.commit()
    return Response(status_code=204)


class PositionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    gameId: UUID
    plyIndex: int = Field(ge=0)
    question: str = Field(default="", max_length=80)
    note: str = Field(default="", max_length=240)
    includeLink: bool = False
    challengeMode: Literal["move", "engine"] = "move"
    intendedLine: list[str] = Field(default_factory=list, max_length=12)

    @field_validator("intendedLine")
    @classmethod
    def valid_uci(cls, value):
        if any(not re.fullmatch(r"[a-h][1-8][a-h][1-8][qrbn]?", move) for move in value):
            raise ValueError("Invalid move")
        return value

    @field_validator("question","note")
    @classmethod
    def no_nul(cls,value):
        if "\x00" in value:raise ValueError("Invalid text")
        return value


class DraftInput(PositionInput):
    expectedRevision: int = Field(ge=0)


def draft_view(draft):
    return {"draft": {"gameId": draft.game_id, "plyIndex": draft.ply_index, "question": draft.question,
                      "note": draft.note, "includeLink": draft.include_link,
                      "challengeMode": draft.challenge_mode, "intendedLine": draft.intended_line} if draft else None,
            "revision": draft.revision if draft else 0}


@router.get("/draft")
async def get_draft(request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    return draft_view(await db.get(Draft, user.id))


@router.put("/draft")
async def save_draft(body: DraftInput, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    await db.execute(select(User).where(User.id == user.id).with_for_update())
    draft = await db.get(Draft, user.id)
    if (draft.revision if draft else 0) != body.expectedRevision:
        fail(409, "DRAFT_CHANGED")
    if body.challengeMode == "engine":
        require_engine(request.app.state.engine)
    game = await own_game(db, user.id, body.gameId)
    if game.hidden_at:
        fail(404, "NOT_FOUND")
    pos = position(game.replay_pgn, body.plyIndex, game.selected_side)
    intended_moves(pos["fen"], body.intendedLine)
    if not draft:
        draft = Draft(user_id=user.id, revision=0)
        db.add(draft)
    draft.game_id, draft.ply_index, draft.question, draft.note, draft.include_link = (
        body.gameId, body.plyIndex, body.question, body.note, body.includeLink)
    draft.challenge_mode, draft.intended_line = body.challengeMode, body.intendedLine
    draft.revision = secrets.randbelow(2**52 - 1) + 1  # safe JS integer, no revision reuse after publish
    await db.commit()
    return draft_view(draft)


@router.delete("/draft",status_code=204)
async def clear_draft(request:Request,expectedRevision:int,db:AsyncSession=Depends(database)):
    _,user=await actor(request,db)
    draft=await db.get(Draft,user.id)
    if (draft.revision if draft else 0)!=expectedRevision:
        fail(409,"DRAFT_CHANGED")
    if draft:await db.delete(draft)
    await db.commit()
    return Response(status_code=204)


@router.delete("/me/workspace",status_code=204)
async def clear_workspace(request:Request,db:AsyncSession=Depends(database)):
    _,user=await actor(request,db)
    await db.execute(update(Game).where(Game.owner_id==user.id,Game.hidden_at.is_(None)).values(hidden_at=now()))
    await db.execute(delete(Draft).where(Draft.user_id==user.id))
    await db.commit()
    return Response(status_code=204)
