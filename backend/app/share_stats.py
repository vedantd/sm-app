"""Public-link funnel: daily aggregate counters per link and channel."""
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from .auth import now
from .models import Share, ShareStat

SOURCES = {"native", "copy", "wa", "x", "tg", "sms", "mail", "story", "disc"}
FIELDS = ("opens", "picks", "signins", "accepted", "played")


async def bump(db, share_id, field: str, source: str = ""):
    assert field in FIELDS
    source = source if source in SOURCES else ""
    column = ShareStat.__table__.c[field]
    await db.execute(
        insert(ShareStat)
        .values(share_id=share_id, day=now().date(), source=source, **{field: 1})
        .on_conflict_do_update(index_elements=["share_id", "day", "source"], set_={field: column + 1})
    )


async def link_stats(db, share_ids):
    """Totals across a challenge's public links, or None when no link was ever opened."""
    if not share_ids:
        return None
    rows = (await db.execute(
        select(ShareStat.source, *(func.sum(ShareStat.__table__.c[f]) for f in FIELDS))
        .where(ShareStat.share_id.in_(share_ids)).group_by(ShareStat.source)
    )).all()
    return aggregate(rows)


def aggregate(rows):
    if not rows:
        return None
    totals = {f: sum(int(r[i + 1] or 0) for r in rows) for i, f in enumerate(FIELDS)}
    by_source = {r[0]: int(r[1] or 0) for r in rows if r[0] and r[1]}
    return {**totals, "bySource": by_source}


async def owner_link_stats(db, challenge_ids):
    """One grouped query for the owner window, including previously revoked links."""
    if not challenge_ids:
        return {}
    rows = (await db.execute(
        select(Share.challenge_id, ShareStat.source, *(func.sum(ShareStat.__table__.c[f]) for f in FIELDS))
        .select_from(Share).join(ShareStat, ShareStat.share_id == Share.id)
        .where(Share.challenge_id.in_(challenge_ids), Share.kind == "link")
        .group_by(Share.challenge_id, ShareStat.source)
    )).all()
    by_challenge = {cid: [] for cid in challenge_ids}
    for row in rows:
        by_challenge[row[0]].append(row[1:])
    return {cid: aggregate(stats) for cid, stats in by_challenge.items()}
