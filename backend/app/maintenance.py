"""Run on a scheduled Railway job using the API database configuration."""
import asyncio
from datetime import timedelta
from sqlalchemy import delete, or_
from .auth import now
from .config import settings
from .db import make_database
from .models import AuthFlow, Session, Idempotency, RateBucket


async def main():
    engine, sessions = make_database(settings().database_url)
    try:
        async with sessions() as db:
            await db.execute(delete(AuthFlow).where(AuthFlow.expires_at < now()))
            await db.execute(delete(Session).where(or_(Session.expires_at < now(), Session.last_seen_at < now() - timedelta(days=7), Session.revoked_at < now() - timedelta(days=1))))
            await db.execute(delete(Idempotency).where(Idempotency.expires_at < now()))
            await db.execute(delete(RateBucket).where(RateBucket.window_start < now() - timedelta(days=2)))
            await db.commit()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
