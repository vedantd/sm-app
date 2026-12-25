"""Operator-only beta funnel report. Run with the backend DB configuration.

Only aggregate counts leave the process. No web endpoint, analytics vendor,
browser ID, share token, chess handle, move or message content is exported.
"""
import argparse
import asyncio
import json
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import now
from .config import settings
from .db import make_database

# Current retained, named accounts. A created link is a prepared share, not
# proof a message was delivered to a third-party app. Author read is the
# server's acknowledged Results action, not inferred from page views.
ACCOUNT_QUERY = text("""
WITH named AS (
    SELECT id, created_at FROM users WHERE status = 'active' AND handle IS NOT NULL
), imported AS (
    SELECT owner_id AS uid, min(created_at) AS first_at FROM imported_games
    WHERE created_at < :end GROUP BY owner_id
), prepared AS (
    SELECT owner_id AS uid, min(created_at) AS first_at FROM challenges
    WHERE created_at < :end GROUP BY owner_id
), shared AS (
    SELECT c.owner_id AS uid, min(s.created_at) AS first_at, count(DISTINCT c.id) AS positions
    FROM challenge_shares s JOIN challenges c ON c.id = s.challenge_id
    WHERE s.created_at < :end GROUP BY c.owner_id
), played AS (
    SELECT respondent_id AS uid, min(created_at) AS first_at FROM attempts
    WHERE created_at < :end GROUP BY respondent_id
), received AS (
    SELECT c.owner_id AS uid, min(a.created_at) AS first_at,
           min(a.author_read_at) FILTER (WHERE a.author_read_at < :end) AS first_read
    FROM attempts a JOIN challenges c ON c.id = a.challenge_id
    WHERE a.created_at < :end GROUP BY c.owner_id
), account_steps AS (
    SELECT n.id, n.created_at, i.first_at AS imported_at, p.first_at AS prepared_at,
           EXISTS (SELECT 1 FROM chess_handles h WHERE h.user_id=n.id) AS linked_now,
           s.positions AS shared_positions, s.first_at AS shared_at, x.first_at AS played_at, r.first_at AS received_at,
           r.first_read AS read_at
    FROM named n LEFT JOIN imported i ON i.uid = n.id
    LEFT JOIN prepared p ON p.uid = n.id
    LEFT JOIN shared s ON s.uid = n.id
    LEFT JOIN played x ON x.uid = n.id
    LEFT JOIN received r ON r.uid = n.id
    WHERE n.created_at < :end
)
SELECT
    count(*) FILTER (WHERE created_at >= :start) AS new_named_accounts,
    count(*) FILTER (WHERE created_at >= :start AND linked_now) AS currently_linked,
    count(*) FILTER (WHERE created_at >= :start AND imported_at IS NOT NULL) AS imported,
    count(*) FILTER (WHERE created_at >= :start AND prepared_at IS NOT NULL) AS prepared_position,
    count(*) FILTER (WHERE created_at >= :start AND shared_at IS NOT NULL) AS shared_or_created_link,
    count(*) FILTER (WHERE created_at >= :start AND shared_positions >= 2) AS shared_two_positions,
    count(*) FILTER (WHERE created_at >= :start AND played_at IS NOT NULL) AS played,
    count(*) FILTER (WHERE created_at >= :start AND received_at IS NOT NULL) AS received_reply,
    count(*) FILTER (WHERE created_at >= :start AND read_at IS NOT NULL) AS viewed_response,
    count(*) FILTER (WHERE played_at >= :start AND (shared_at IS NULL OR shared_at >= played_at)) AS first_time_responders,
    count(*) FILTER (WHERE played_at >= :start AND shared_at >= played_at) AS responders_became_creators
FROM account_steps
""")

ACTIVITY_QUERY = text("""
WITH actions AS (
    SELECT owner_id AS uid, created_at AS at, 'import' AS kind FROM imported_games
    WHERE created_at >= :prior AND created_at < :end
    UNION ALL
    SELECT c.owner_id, s.created_at, 'share' FROM challenge_shares s JOIN challenges c ON c.id=s.challenge_id
    WHERE s.created_at >= :prior AND s.created_at < :end
    UNION ALL
    SELECT respondent_id, created_at, 'play' FROM attempts
    WHERE created_at >= :prior AND created_at < :end
    UNION ALL
    SELECT c.owner_id, a.author_read_at, 'compare' FROM attempts a JOIN challenges c ON c.id=a.challenge_id
    WHERE a.author_read_at >= :prior AND a.author_read_at < :end
), participants AS (
    SELECT ac.uid,
           bool_or(ac.at >= :start) AS current_active,
           bool_or(ac.at < :start) AS previous_active,
           bool_or(ac.at >= :start AND ac.kind='play') AS played,
           bool_or(ac.at >= :start AND ac.kind='share') AS shared,
           bool_or(ac.at >= :start AND ac.kind='compare') AS compared,
           bool_or(ac.at >= :start AND ac.kind='import') AS imported
    FROM actions ac JOIN users u ON u.id=ac.uid
    WHERE u.status='active' AND u.handle IS NOT NULL GROUP BY ac.uid
)
SELECT count(*) FILTER (WHERE current_active) AS active_accounts,
       count(*) FILTER (WHERE previous_active) AS previous_active_accounts,
       count(*) FILTER (WHERE current_active AND previous_active) AS returning_active_accounts,
       count(*) FILTER (WHERE played) AS players,
       count(*) FILTER (WHERE shared) AS sharers,
       count(*) FILTER (WHERE compared) AS authors_viewed_responses,
       count(*) FILTER (WHERE imported) AS importers
FROM participants
""")

LOOP_QUERY = text("""
WITH completed AS (
    SELECT c.owner_id AS uid, c.id AS cid,
           bool_or(a.author_read_at >= :start AND a.author_read_at < :end) AS viewed
    FROM challenges c JOIN attempts a ON a.challenge_id=c.id
    JOIN users u ON u.id=c.owner_id
    WHERE u.status='active' AND u.handle IS NOT NULL
      AND a.respondent_id<>c.owner_id AND a.created_at>=:start AND a.created_at<:end
      AND EXISTS (
          SELECT 1 FROM challenge_shares s WHERE s.challenge_id=c.id
          AND s.created_at>=:start AND s.created_at<=a.created_at
      )
    GROUP BY c.owner_id,c.id
)
SELECT count(DISTINCT uid) AS creators_with_responses,
       count(*) AS positions_with_responses,
       count(DISTINCT uid) FILTER (WHERE viewed) AS creators_viewed_responses
FROM completed
""")

LINK_QUERY = text("""
SELECT coalesce(sum(opens),0) AS opens, coalesce(sum(picks),0) AS picks,
       coalesce(sum(signins),0) AS signins, coalesce(sum(accepted),0) AS accepted,
       coalesce(sum(played),0) AS played
FROM share_stats WHERE day >= :first_day AND day <= :last_day
""")

CHANNEL_QUERY = text("""
SELECT source, sum(opens) AS opens FROM share_stats
WHERE day >= :first_day AND day <= :last_day AND source IN ('native','copy','wa','x','tg','sms','mail','story','disc')
GROUP BY source HAVING sum(opens)>0 ORDER BY source
""")


async def beta_report(db: AsyncSession, days: int = 7, end: datetime | None = None):
    if not 1 <= days <= 90:
        raise ValueError("days must be between 1 and 90")
    end = (end or now()).astimezone(UTC)
    # Daily link counters cannot be sliced into hours; use UTC calendar dates
    # including today (partial). The comparison is the preceding N complete days.
    start = end.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days - 1)
    prior = start - timedelta(days=days)
    await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    params = {"start": start, "prior": prior, "end": end}
    dates = {"first_day": start.date(), "last_day": end.date()}
    cohort = dict((await db.execute(ACCOUNT_QUERY, params)).mappings().one())
    activity = dict((await db.execute(ACTIVITY_QUERY, params)).mappings().one())
    loop = dict((await db.execute(LOOP_QUERY, params)).mappings().one())
    link = dict((await db.execute(LINK_QUERY, dates)).mappings().one())
    channels = {row.source: int(row.opens) for row in await db.execute(CHANNEL_QUERY, dates)}
    def rate(n, d):
        return round(n / d * 100, 1) if d else None
    return {
        "window": {"startUtc": start.isoformat(), "endUtc": end.isoformat(), "days": days,
                   "previousStartUtc": prior.isoformat(), "todayIsPartial": True},
        "newAccountActivation": {k: cohort[k] for k in ("new_named_accounts", "currently_linked", "imported",
            "prepared_position", "shared_or_created_link", "shared_two_positions", "played", "received_reply", "viewed_response")},
        "recipientToCreator": {
            "firstTimeResponders": cohort["first_time_responders"],
            "becameCreators": cohort["responders_became_creators"],
            "percent": rate(cohort["responders_became_creators"], cohort["first_time_responders"]),
        },
        "activity": {**activity, "returningPercent": rate(activity["returning_active_accounts"], activity["previous_active_accounts"])},
        "completedSocialLoops": loop,
        "externalLinkEvents": {**link, "opensByChannel": channels},
        "notes": [
            "Counts use currently retained data. Deleted accounts, games and responses are not reconstructed.",
            "New account activation is a current-window cohort, not a fully matured retention cohort. Signup time is account creation, restricted to named accounts.",
            "A created link is preparation to share, not confirmed external delivery. Repeat sharing counts distinct positions, not multiple links to the same position. Connected status is the current retained handle, not a historic connection event.",
            "Creator conversion requires first-ever play followed by first-ever share within the window. Highlight review opens are not tracked; prepared positions are not necessarily highlights.",
            "Completed social loops count distinct named creators and positions with a share and a subsequent response in the same window. Views are acknowledged response reads.",
            "Activity means an import, share/link creation, canonical play or acknowledged Results response.",
            "Previous period contains complete UTC days; today is partial.",
            "Link opens and picks are best-effort browser/tab event counts, sign-in starts are events, accepted and played are server counters. They are not a joined visitor funnel or conversion percentage. Picks are measured only since migration 0010.",
        ],
    }


async def main(days: int):
    engine, sessions = make_database(settings().database_url)
    try:
        async with sessions() as db:
            report = await beta_report(db, days)
            print(json.dumps(report, indent=2))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Read-only SameMove beta metrics (aggregate JSON)")
    parser.add_argument("--days", type=int, choices=range(1, 91), default=7, metavar="1-90")
    asyncio.run(main(parser.parse_args().days))
