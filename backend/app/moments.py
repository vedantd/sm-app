"""Private recommendations and a small, restart-safe background refresher."""
import asyncio
import logging
from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, exists, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import actor, now
from .db import database
from .errors import fail
from .games import PLAYED
from .models import Challenge, ChessHandle, Game, GameMomentScan, Session, User, Preference, PushSubscription
from .moment_engine import VERSION, scan_game
from .moment_clock import enrich_clock_source
from .providers import chesscom_import, lichess_import

router = APIRouter()
log = logging.getLogger("uvicorn.error")
RECENT_GAMES = 20
SCAN_BATCH = 4
BACKFILL_DELAY = timedelta(seconds=25)
MAX_HIGHLIGHTED_GAMES = 5
SYNC_INTERVAL = timedelta(hours=6)
LEASE = timedelta(minutes=10)


async def claim_handle(sessions):
    """Reserve one account/provider. Never keep a DB transaction open over I/O."""
    async with sessions() as db:
        # Share the short write-lock ordering with authenticated API mutations.
        await db.execute(text("SELECT pg_advisory_xact_lock(72419701)"))
        claimed_at = now()
        stale = exists(select(GameMomentScan.game_id).join(Game, Game.id == GameMomentScan.game_id)
                       .where(Game.owner_id == ChessHandle.user_id, Game.provider == ChessHandle.provider,
                              Game.imported_for == ChessHandle.username, Game.hidden_at.is_(None),
                              Game.source_verified.is_(True), GameMomentScan.version < VERSION)
                       .correlate(ChessHandle))
        # Give an account one immediate catch-up claim per scanner version.
        # Even historical scans outside the provider's recent-game window
        # won't trigger another early claim once this version was attempted.
        catchup = and_(stale, or_(ChessHandle.moment_sync_version.is_(None),
                                  ChessHandle.moment_sync_version < VERSION))
        due = or_(ChessHandle.moment_sync_after.is_(None), ChessHandle.moment_sync_after <= claimed_at)
        # The same timestamp is used for scheduling and the worker lease.
        # Never preempt anything within the lease window; those accounts
        # become eligible normally within ten minutes.
        early = and_(catchup, ChessHandle.moment_sync_after > claimed_at + LEASE)
        handle = await db.scalar(
            select(ChessHandle).join(User, User.id == ChessHandle.user_id)
            .where(User.status == "active", User.handle.is_not(None),
                   or_(due, early),
                   exists(select(Session.id).where(Session.user_id == User.id, Session.revoked_at.is_(None),
                          Session.expires_at > claimed_at, Session.last_seen_at > claimed_at - timedelta(days=7))))
            .order_by(catchup.desc(), ChessHandle.moment_sync_after.asc().nulls_first(),
                      ChessHandle.user_id, ChessHandle.provider)
            .limit(1).with_for_update(of=ChessHandle, skip_locked=True)
        )
        if not handle:
            return None
        lease = now() + LEASE
        handle.moment_sync_after = lease
        if handle.moment_sync_version is None or handle.moment_sync_version < VERSION:
            handle.moment_sync_version = VERSION
        claim = (handle.user_id, handle.provider, handle.username, lease)
        await db.commit()
        return claim


async def current_handle(db, claim):
    uid, provider, username, lease = claim
    await db.execute(text("SELECT pg_advisory_xact_lock(72419701)"))
    user = await db.scalar(select(User).where(User.id == uid, User.status == "active").with_for_update())
    if not user:
        return None
    # Same lock ordering as profile edits and imports. Check identity *and*
    # reservation so unlink/relink, account deletion or a stale worker cannot publish.
    handle = await db.scalar(select(ChessHandle).where(ChessHandle.user_id == uid,
                            ChessHandle.provider == provider).with_for_update())
    if not handle or handle.username != username or handle.moment_sync_after != lease or lease <= now():
        return None
    return handle


class EngineDown(Exception):
    pass


async def budgeted_scan(config, health, pgn, side, raw_pgn=None):
    """Run a scan inside the shared engine budget; never while the engine is down or scans are off."""
    if not health.ready or not health.budget.background_enabled:
        raise EngineDown()
    async with health.budget.background():
        return await scan_game(config.moments_engine_path, pgn, side, expected=config.engine_expected_id,
                               threads=config.engine_threads, hash_mb=config.engine_hash_mb,
                               timeout=config.moment_scan_timeout, health=health, raw_pgn=raw_pgn)


async def refresh_handle(sessions, config, claim, health):
    uid, provider, username, _ = claim
    delay = SYNC_INTERVAL
    alert_games = []
    try:
        fetch = chesscom_import if provider == "chesscom" else lichess_import
        rows, _, _ = await fetch(username, config.provider_user_agent, RECENT_GAMES)
        jobs = []
        async with sessions() as db:
            if not await current_handle(db, claim):
                return
            for row in rows[:RECENT_GAMES]:
                # Providers validate a completed game and player's participation.
                if not row.get("source_verified") or not row.get("external_key"):
                    continue
                game = await db.scalar(select(Game).where(Game.owner_id == uid, Game.provider == provider,
                                       Game.external_key == row["external_key"], Game.selected_side == row["selected_side"]))
                if game is None:
                    game = Game(owner_id=uid, provider=provider, imported_for=username, **row)
                    db.add(game)
                    await db.flush()
                # Background import must not resurrect a game manually hidden by its owner.
                if game.hidden_at or game.imported_for != username:
                    continue
                enrich_clock_source(game, row)
                scan = await db.get(GameMomentScan, game.id)
                if not scan or scan.version != VERSION:
                    # Use the fresh provider PGN for clocks (older Lichess
                    # records were fetched without them); scan verifies alignment.
                    jobs.append((game.id, game.replay_pgn, game.selected_side, row["raw_pgn"]))
            await db.commit()
        # Four bounded scans per lease; yield between batches so other
        # accounts and foreground engine work are not starved by onboarding.
        if len(jobs) > SCAN_BATCH:
            delay = BACKFILL_DELAY
        for gid, pgn, side, raw_pgn in jobs[:SCAN_BATCH]:
            # Avoid starting expensive scans after unlink/delete.
            async with sessions() as db:
                if not await current_handle(db, claim):
                    return
            suggestions = await budgeted_scan(config, health, pgn, side, raw_pgn)
            async with sessions() as db:
                if not await current_handle(db, claim):
                    return
                game = await db.get(Game, gid)
                if not game or game.hidden_at or game.owner_id != uid:
                    continue
                existing = await db.get(GameMomentScan, gid)
                if not existing:
                    db.add(GameMomentScan(game_id=gid, version=VERSION, scanned_at=now(), suggestions=suggestions))
                elif existing.version != VERSION:
                    suggestions = carry_dismissals(existing.suggestions, suggestions)
                    existing.version, existing.scanned_at, existing.suggestions = VERSION, now(), suggestions
                await db.commit()
                if visible_suggestions(suggestions):
                    alert_games.append(gid)
        if alert_games:
            await send_moment_alert(sessions, config, claim, alert_games)
    except asyncio.CancelledError:
        raise
    except EngineDown:
        delay = timedelta(minutes=10)
    except Exception as exc:
        # Back off even for malformed or nonexistent provider usernames. No
        # username, PGN, credentials or exception details in application logs.
        delay = timedelta(hours=1)
        log.warning("moment_refresh_failed error_type=%s", type(exc).__name__)
    async with sessions() as db:
        handle = await current_handle(db, claim)
        if handle:
            handle.moment_sync_after = now() + delay
            await db.commit()


async def send_moment_alert(sessions, config, claim, game_ids):
    """Opt-in, best-effort push for fresh scans only. Revalidate owner/handle,
    active subscriptions and unshared moments before reserving a daily slot."""
    from . import push
    import json
    if not config.push_enabled:
        return False
    uid = claim[0]
    async with sessions() as db:
        if not await current_handle(db, claim):
            return False
        pref = await db.scalar(select(Preference).where(Preference.user_id == uid).with_for_update())
        if not pref or not pref.moments or (pref.moment_alerted_at and pref.moment_alerted_at > now()-timedelta(days=1)):
            return False
        rows = (await db.execute(owner_games(uid).where(Game.id.in_(game_ids),
                Game.finished_at >= now()-timedelta(days=7)))).all()
        published = set((await db.execute(select(Challenge.game_id, Challenge.ply_index)
            .where(Challenge.owner_id == uid, Challenge.game_id.in_(game_ids)))).all())
        if not any((game.id, item["index"]) not in published
                   for game, scan in rows for item in visible_suggestions(scan.suggestions)):
            return False
        subs = (await db.scalars(select(PushSubscription).where(PushSubscription.user_id == uid))).all()
        if not subs:
            return False
        jobs = [(s.id, push.target(s)) for s in subs]
        pref.moment_alerted_at = now()
        await db.commit()
    # No names, ratings, moves or evaluation on the lock screen.
    payload = json.dumps({"title": "A moment worth sharing", "body": "A recent game has a position to challenge your friends with.",
                          "url": "/home", "tag": "worth-sharing", "icon": "/icon"})
    outcomes = await asyncio.gather(*(push.send(config, info, payload) for _, info in jobs))
    await push.settle(sessions, [(sid, status) for (sid, _), status in zip(jobs, outcomes)])
    return True


async def run_refresher(sessions, config, health):
    """One background engine job at a time, inside the process-wide engine budget."""
    while True:
        try:
            # Never claim an account (a 10-minute lease) for a scan that cannot run.
            claim = await claim_handle(sessions) if health.ready and health.budget.background_enabled else None
            if claim:
                await refresh_handle(sessions, config, claim, health)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("moment_worker_failed error_type=%s", type(exc).__name__)
        # Avoid an unbounded provider-call loop even when many accounts are due.
        await asyncio.sleep(20)


def visible_suggestions(suggestions):
    return [item for item in suggestions if not item.get("dismissed")]


def carry_dismissals(previous, fresh):
    """Keep dismissed ply indices even through versions that don't select them."""
    dismissed = {item["index"]: item for item in previous if item.get("dismissed")}
    seen = {item["index"] for item in fresh}
    return [
        {**item, "dismissed": True} if item["index"] in dismissed else item
        for item in fresh
    ] + [item for index, item in dismissed.items() if index not in seen]


def owner_games(uid):
    return (
        select(Game, GameMomentScan).select_from(Game)
        .join(ChessHandle, (ChessHandle.user_id == Game.owner_id) &
              (ChessHandle.provider == Game.provider) & (ChessHandle.username == Game.imported_for))
        .join(GameMomentScan, GameMomentScan.game_id == Game.id)
        .where(Game.owner_id == uid, Game.hidden_at.is_(None), GameMomentScan.version == VERSION)
    )


@router.get("/moments")
async def list_moments(request: Request, gameId: UUID | None = None, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    query = owner_games(user.id)
    recent_count = 0
    if gameId:
        query = query.where(Game.id == gameId)
    else:
        # Restrict the highlights to the recent window, including games
        # whose scans are still pending. Never backfill the UI with old
        # highlights just because recent games have no good moments.
        recent = (select(Game.id).join(ChessHandle, (ChessHandle.user_id == Game.owner_id) &
                  (ChessHandle.provider == Game.provider) & (ChessHandle.username == Game.imported_for))
                  .where(Game.owner_id == user.id, Game.hidden_at.is_(None), Game.source_verified.is_(True))
                  .order_by(PLAYED.desc(), Game.id.desc()).limit(RECENT_GAMES))
        recent_ids = (await db.scalars(recent)).all()
        recent_count = len(recent_ids)
        query = query.where(Game.id.in_(recent_ids))
    rows = (await db.execute(query)).all()
    # Owner-only; suppress moments already converted to a challenge, including
    # shared through any audience or closed later. Never consult public feeds.
    published = set()
    if rows:
        published = set((await db.execute(select(Challenge.game_id, Challenge.ply_index)
                           .where(Challenge.owner_id == user.id, Challenge.game_id.in_([g.id for g, _ in rows])))).all())
    items = []
    for game, scan in rows:
        for item in visible_suggestions(scan.suggestions):
            if (game.id, item["index"]) in published:
                continue
            opponent = game.black_name if game.selected_side == "w" else game.white_name
            items.append({**item, "gameId": game.id, "opponent": opponent, "provider": game.provider,
                          "finishedAt": int(game.finished_at.timestamp()*1000) if game.finished_at else None})
    items.sort(key=lambda item: (-item["impact"], -(item["finishedAt"] or 0), str(item["gameId"]), item["index"]))
    # One game, one highlight, even if an older cache contains multiple
    # suggestions. A maximum is not a minimum.
    seen = set()
    highlights = []
    for item in items:
        if item["gameId"] not in seen:
            seen.add(item["gameId"])
            highlights.append(item)
        if len(highlights) == (1 if gameId else MAX_HIGHLIGHTED_GAMES):
            break
    result = {"ready": bool(rows), "moments": highlights}
    if not gameId:
        result["scanProgress"] = {"scanned": len(rows), "total": recent_count}
    return result


class DismissBody(BaseModel):
    gameId: UUID
    index: int = Field(ge=0, le=160)


@router.post("/moments/dismiss", status_code=204)
async def dismiss_moment(body: DismissBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    row = (await db.execute(owner_games(user.id).where(Game.id == body.gameId)
                            .with_for_update(of=GameMomentScan))).first()
    if not row:
        fail(404, "NOT_FOUND")
    _, scan = row
    scan.suggestions = [
        {**item, "dismissed": True} if item["index"] == body.index else item
        for item in scan.suggestions
    ]
    await db.commit()
    return Response(status_code=204)
