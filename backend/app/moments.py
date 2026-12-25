"""Private recommendations and a small, restart-safe background refresher."""
import asyncio
import logging
from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, case, exists, or_, select, text
from sqlalchemy.orm import aliased
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import actor, now
from .db import database
from .errors import fail
from .games import PLAYED, game_view
from .models import Challenge, ChessHandle, Game, GameMomentScan, Session, User, Preference, PushSubscription
from .moment_engine import VERSION, scan_game
from .moment_discovery import (RECENT_GAMES, MAX_HIGHLIGHTED_GAMES, RECENT_SYNC_INTERVAL, IDLE_SYNC_INTERVAL, RECENT_ACTIVITY_WINDOW,
                               GameState, checked, current_scan, ranked_candidates, plan_window, recent_games, scan_order)
from .moment_clock import enrich_clock_source
from .moment_policy import positive_highlight
from .providers import chesscom_import, lichess_import

router = APIRouter()
log = logging.getLogger("uvicorn.error")
SCAN_BATCH = 4
BACKFILL_DELAY = timedelta(seconds=2)
SYNC_INTERVAL = RECENT_SYNC_INTERVAL
LEASE = timedelta(minutes=10)


def highlight_result():
    """PGN result is absolute; eligibility must be relative to the owner."""
    return or_(Game.result == "1/2-1/2",
               and_(Game.selected_side == "w", Game.result == "1-0"),
               and_(Game.selected_side == "b", Game.result == "0-1"))


async def claim_handle(sessions, config=None):
    """Reserve one account/provider. Never keep a DB transaction open over I/O."""
    async with sessions() as db:
        # Share the short write-lock ordering with authenticated API mutations.
        await db.execute(text("SELECT pg_advisory_xact_lock(72419701)"))
        claimed_at = now()
        stale = exists(select(GameMomentScan.game_id).join(Game, Game.id == GameMomentScan.game_id)
                       .where(Game.owner_id == ChessHandle.user_id, Game.provider == ChessHandle.provider,
                              Game.imported_for == ChessHandle.username, Game.hidden_at.is_(None),
                              Game.source_verified.is_(True), highlight_result(), GameMomentScan.version < VERSION)
                       .correlate(ChessHandle))
        # Give an account one immediate catch-up claim per scanner version.
        # Even historical scans outside the provider's recent-game window
        # won't trigger another early claim once this version was attempted.
        # CASE avoids evaluating the correlated scan lookup for the vast
        # majority of accounts whose scanner version has already caught up.
        # SQL AND does not guarantee evaluation order.
        catchup = case((or_(ChessHandle.moment_sync_version.is_(None),
                           ChessHandle.moment_sync_version < VERSION), stale), else_=False)
        due = or_(ChessHandle.moment_sync_after.is_(None), ChessHandle.moment_sync_after <= claimed_at)
        # The same timestamp is used for scheduling and the worker lease.
        # Never preempt anything within the lease window; those accounts
        # become eligible normally within ten minutes.
        early = and_(catchup, ChessHandle.moment_sync_after > claimed_at + LEASE)
        sibling = aliased(ChessHandle)
        busy_owner = exists(select(sibling.user_id).where(
            sibling.user_id == ChessHandle.user_id, sibling.moment_lease_until > claimed_at
        ).correlate(ChessHandle))
        handle = await db.scalar(
            select(ChessHandle).join(User, User.id == ChessHandle.user_id)
            .where(User.status == "active", User.handle.is_not(None),
                   or_(due, early), ~busy_owner,
                   exists(select(Session.id).where(Session.user_id == User.id, Session.revoked_at.is_(None),
                          Session.expires_at > claimed_at, Session.last_seen_at > claimed_at - timedelta(days=7))))
            .order_by(catchup.desc(),
                      case((or_(ChessHandle.moment_fetch_after.is_(None),
                                ChessHandle.moment_fetch_after <= claimed_at), 0),
                           else_=ChessHandle.moment_priority),
                      ChessHandle.moment_sync_after.asc().nulls_first(),
                      ChessHandle.user_id, ChessHandle.provider)
            .limit(1).with_for_update(of=ChessHandle, skip_locked=True)
        )
        if not handle:
            return None
        # Allow the entire bounded batch to finish even with configured longer timeouts.
        lease_duration = max(LEASE, timedelta(seconds=SCAN_BATCH * config.moment_scan_timeout + 150)) if config else LEASE
        lease = now() + lease_duration
        handle.moment_sync_after = handle.moment_lease_until = lease
        if handle.moment_sync_version is None or handle.moment_sync_version < VERSION:
            handle.moment_sync_version = VERSION
            handle.moment_fetch_after = None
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


def linked_games(uid):
    return (select(Game.id, Game.provider, GameMomentScan.version, GameMomentScan.suggestions, highlight_result().label("eligible"), PLAYED.label("played"))
            .join(ChessHandle, (ChessHandle.user_id == Game.owner_id) &
                  (ChessHandle.provider == Game.provider) & (ChessHandle.username == Game.imported_for))
            .outerjoin(GameMomentScan, GameMomentScan.game_id == Game.id)
            .where(Game.owner_id == uid, Game.hidden_at.is_(None), Game.source_verified.is_(True))
            .order_by(PLAYED.desc(), Game.id.desc()))


async def discovery_state(db, uid, config):
    handles = (await db.scalars(select(ChessHandle).where(ChessHandle.user_id == uid))).all()
    cap = config.moment_history_limit
    rows = (await db.execute(linked_games(uid).limit(cap))).all()
    if len(handles) > 1:
        # A provider's newest games may be older than the entire other
        # provider's history window. Reserve its recent 20 within the same cap.
        reserved = []
        for h in handles:
            reserved.extend((await db.execute(linked_games(uid).where(Game.provider == h.provider).limit(RECENT_GAMES))).all())
        reserved_ids = {row[0] for row in reserved}
        rows = sorted(reserved + [row for row in rows if row[0] not in reserved_ids][:cap-len(reserved)],
                      key=lambda row: (row[5], row[0]), reverse=True)
    games = [GameState(*row[:5]) for row in rows]
    published = set((await db.execute(select(Challenge.game_id, Challenge.ply_index)
                       .where(Challenge.owner_id == uid, Challenge.game_id.in_([g.id for g in games])))).all())
    exhausted = all(h.moment_archive_done for h in handles)
    window = plan_window(games, published, VERSION, exhausted=exhausted,
                         history_enabled=config.moment_history_enabled, limit=config.moment_history_limit)
    return games, published, handles, window


async def persist_page(db, claim, rows):
    uid, provider, username, _ = claim
    for row in rows:
        if not row.get("source_verified") or not row.get("external_key"):
            continue
        game = await db.scalar(select(Game).where(Game.owner_id == uid, Game.provider == provider,
                               Game.external_key == row["external_key"], Game.selected_side == row["selected_side"]))
        if game is None:
            game = Game(owner_id=uid, provider=provider, imported_for=username, **row)
            db.add(game)
            await db.flush()
        if not game.hidden_at and game.imported_for == username:
            enrich_clock_source(game, row)
            if game.finished_at is None and game.source_verified and row.get("finished_at"):
                game.finished_at = row["finished_at"]


def pending_for(games, window, provider):
    if window.priority == 3:
        return []
    return [g.id for g in scan_order(games)[:window.target] if not checked(g, VERSION) and g.provider == provider]


async def refresh_handle(sessions, config, claim, health):
    uid, provider, username, _ = claim
    alert_games = []
    scanned = 0
    delay = SYNC_INTERVAL
    failure = False
    try:
        fetch = chesscom_import if provider == "chesscom" else lichess_import
        async with sessions() as db:
            handle = await current_handle(db, claim)
            if not handle:
                return
            latest = handle.moment_fetch_after is None or handle.moment_fetch_after <= now()
            before = handle.moment_archive_before
            games, _, _, window = await discovery_state(db, uid, config)
            older = (not latest and window.priority < 3 and not pending_for(games, window, provider)
                     and len(games) < window.target and not handle.moment_archive_done and before is not None)
            limit = RECENT_GAMES if latest else min(50 if window.priority == 2 else RECENT_GAMES,
                                                    max(1, window.target-len(games)))
        if latest or older:
            if latest:
                rows, _, cursor = await fetch(username, config.provider_user_agent, limit)
            else:
                rows, _, cursor = await fetch(username, config.provider_user_agent, limit, before=before)
            async with sessions() as db:
                handle = await current_handle(db, claim)
                if not handle:
                    return
                await persist_page(db, claim, rows[:limit])
                if latest:
                    stamp = now()
                    cutoff = stamp - RECENT_ACTIVITY_WINDOW
                    recently_played = any(row.get("finished_at") and row["finished_at"] >= cutoff for row in rows)
                    recently_seen = await db.scalar(select(exists(select(Session.id).where(
                        Session.user_id == uid, Session.revoked_at.is_(None),
                        Session.expires_at > stamp, Session.last_seen_at >= cutoff))))
                    handle.moment_fetch_after = stamp + (SYNC_INTERVAL if recently_played or recently_seen else IDLE_SYNC_INTERVAL)
                # An older-page cursor is durable and never reset by a regular recent refresh.
                if older or (handle.moment_archive_before is None and not handle.moment_archive_done):
                    if older and cursor is not None and cursor >= before:
                        raise ValueError("Archive cursor did not advance")
                    handle.moment_archive_before = cursor
                    handle.moment_archive_done = cursor is None
                await db.commit()
        async with sessions() as db:
            if not await current_handle(db, claim):
                return
            games, _, _, window = await discovery_state(db, uid, config)
            ids = pending_for(games, window, provider)[:SCAN_BATCH]
            recent_ids = {g.id for g in recent_games(games)}
            records = (await db.scalars(select(Game).where(Game.id.in_(ids)))).all()
            jobs = {g.id: (g.replay_pgn, g.selected_side, g.raw_pgn) for g in records}
        for gid in ids:
            if gid not in jobs:
                continue
            async with sessions() as db:
                if not await current_handle(db, claim):
                    return
                game = await db.get(Game, gid)
                if not game or game.hidden_at:
                    continue
            suggestions = await budgeted_scan(config, health, *jobs[gid])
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
                scanned += 1
                if gid in recent_ids and visible_suggestions(suggestions):
                    alert_games.append(gid)
        if alert_games:
            await send_moment_alert(sessions, config, claim, alert_games)
    except asyncio.CancelledError:
        raise
    except EngineDown:
        failure = True
        delay = timedelta(minutes=10)
    except Exception as exc:
        failure = True
        delay = timedelta(hours=1)
        log.warning("moment_refresh_failed error_type=%s", type(exc).__name__)
    async with sessions() as db:
        handle = await current_handle(db, claim)
        if handle:
            handle.moment_lease_until = None
            if failure:
                handle.moment_failures += 1
            else:
                handle.moment_failures = 0
                games, _, handles, window = await discovery_state(db, uid, config)
                def needs_work(h):
                    return window.priority < 3 and (pending_for(games, window, h.provider) or
                        (len(games) < window.target and not h.moment_archive_done))
                has_work = needs_work(handle)
                # Another provider can become eligible when a shared owner's
                # recent/adaptive window finishes. Wake idle siblings, not failed
                # ones (which must keep their backoff).
                for sibling in handles:
                    if (sibling.provider != provider and not sibling.moment_failures
                            and not (sibling.moment_lease_until and sibling.moment_lease_until > now())
                            and needs_work(sibling) and sibling.moment_priority > window.priority):
                        sibling.moment_priority = window.priority
                        sibling.moment_sync_after = now()
                handle.moment_priority = window.priority if has_work else 3
                if has_work:
                    delay = (timedelta(seconds=config.moment_history_delay_seconds)
                             if window.priority == 2 else BACKFILL_DELAY)
                if handle.moment_fetch_after:
                    until_fetch = max(timedelta(seconds=1), handle.moment_fetch_after - now())
                    # Slow archive work must never postpone the next fresh-game
                    # check, even with a deliberately long history delay.
                    delay = min(delay, until_fetch) if has_work else until_fetch
                log.info("moment_refresh scanned=%s imported=%s phase=%s", scanned, len(games), window.phase)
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
                highlight_result(), Game.finished_at >= now()-timedelta(days=7)))).all()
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
    payload = json.dumps({"title": "New game highlight", "body": "Review a position from your recent games.",
                          "url": "/home", "tag": "worth-sharing", "icon": "/icon"})
    outcomes = await asyncio.gather(*(push.send(config, info, payload) for _, info in jobs))
    await push.settle(sessions, [(sid, status) for (sid, _), status in zip(jobs, outcomes)])
    return True


async def run_refresher(sessions, config, health):
    """Bounded worker loops share the same budget as interactive Stockfish."""
    async def worker():
        while True:
            try:
                claim = await claim_handle(sessions, config) if health.ready and health.budget.background_enabled else None
                if claim:
                    await refresh_handle(sessions, config, claim, health)
                    # Yield to other due accounts immediately after a bounded batch.
                    await asyncio.sleep(0)
                    continue
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning("moment_worker_failed error_type=%s", type(exc).__name__)
            # No due work: avoid hammering the global write lock and stale-scan
            # query every two seconds. New links still start within five seconds.
            await asyncio.sleep(5)
    await asyncio.gather(*(worker() for _ in range(config.engine_background_slots)))


def visible_suggestions(suggestions):
    return [item for item in suggestions if positive_highlight(item) and not item.get("dismissed")]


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
        .where(Game.owner_id == uid, Game.hidden_at.is_(None), Game.source_verified.is_(True), GameMomentScan.version.in_([6, 7] if VERSION == 7 else [VERSION]))
    )


@router.get("/moments")
async def list_moments(request: Request, gameId: UUID | None = None,
                       scope: str = "home", db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    config = request.app.state.config
    if scope not in {"home", "history"}:
        fail(422, "INVALID_SCOPE")
    if gameId:
        rows = (await db.execute(owner_games(user.id).where(Game.id == gameId))).all()
        games = [GameState(g.id, g.provider, scan.version, scan.suggestions,
                           g.result == "1/2-1/2" or g.result == ("1-0" if g.selected_side == "w" else "0-1"))
                 for g, scan in rows]
        published = set((await db.execute(select(Challenge.game_id, Challenge.ply_index)
                         .where(Challenge.owner_id == user.id, Challenge.game_id == gameId))).all())
    else:
        games, published, handles, window = await discovery_state(db, user.id, config)
    recent_ids = {g.id for g in recent_games(games)}
    # One quality-ranked source for Home and the full highlights collection.
    game_candidates = ranked_candidates(games, published, VERSION)
    chosen = game_candidates[:1] if gameId else (
        game_candidates[:MAX_HIGHLIGHTED_GAMES] if scope == "home" else game_candidates)
    records = {g.id: g for g in (await db.scalars(select(Game).where(
        Game.owner_id == user.id, Game.hidden_at.is_(None), Game.id.in_([gid for gid, _ in chosen])))).all()}
    highlights = []
    for gid, item in chosen:
        game = records.get(gid)
        if not game:
            continue
        opponent = game.black_name if game.selected_side == "w" else game.white_name
        highlights.append({**item, "gameId": gid, "opponent": opponent, "provider": game.provider,
                           "finishedAt": int(game.finished_at.timestamp()*1000) if game.finished_at else None,
                           "outcome": "draw" if game.result == "1/2-1/2" else "win",
                           **({"historical": gid not in recent_ids} if not gameId else {})})
    current = [g for g in games if g.eligible and current_scan(g, VERSION)]
    covered = [g for g in games if checked(g, VERSION)]
    result = {"ready": bool(covered), "moments": highlights}
    if not gameId:
        result["scanProgress"] = {"scanned": sum(g.id in recent_ids for g in covered), "total": len(recent_ids)}
        phase = ("retrying" if any(h.moment_failures for h in handles) and window.priority < 3
                 else "waiting" if not games and any(h.moment_fetch_after is None for h in handles)
                 else window.phase)
        if (not config.moments_enabled or not config.engine_background_slots) and phase not in {"complete", "paused"}:
            phase = "paused"
        result["discovery"] = {
            "phase": phase, "scanned": len(covered), "imported": len(games), "target": window.target,
            "qualified": len(game_candidates), "empty": sum(not g.suggestions for g in current),
            "excludedResult": sum(not g.eligible for g in games),
            "stale": sum(g.eligible and g.version is not None and not current_scan(g, VERSION) for g in games),
            "suppressedDismissed": sum(bool(i.get("dismissed")) for g in current for i in g.suggestions or []),
            "suppressedPublished": sum((g.id, i["index"]) in published and not i.get("dismissed")
                                       for g in current for i in g.suggestions or []),
            "failures": sum(h.moment_failures for h in handles),
        }
        result["providers"] = [{
            "provider": h.provider,
            "imported": sum(g.provider == h.provider for g in games),
            "checked": sum(g.provider == h.provider for g in covered),
            "recentTotal": sum(g.provider == h.provider for g in recent_games(games)),
            "recentChecked": sum(g.provider == h.provider and g.id in recent_ids for g in covered),
            "status": "retrying" if h.moment_failures else "waiting" if h.moment_fetch_after is None
                      else "checking" if any(g.provider == h.provider and not checked(g, VERSION) for g in recent_games(games))
                      else "ready",
        } for h in sorted(handles, key=lambda h: h.provider)]
        if scope == "history":
            result["games"] = [game_view(records[gid]) for gid, _ in chosen if gid in records]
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
