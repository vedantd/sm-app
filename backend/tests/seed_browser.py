"""Seed disposable browser-test sessions. Never used by the API or deployed image."""
import asyncio
import json
import secrets
import sys
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from app.auth import digest, now
from app.config import settings
from app.db import make_database
from app.models import Session, User


async def main():
    config=settings()
    if config.environment!="test" or config.public_origin!="http://localhost:3000":
        raise SystemExit("Only run against a disposable local test database.")
    engine,sessions=make_database(config.database_url)
    suffix=uuid4().hex[:7]
    records=[]
    try:
        async with sessions() as db:
            for handle in ("sender_"+suffix,None,"guest_"+suffix,"groupa_"+suffix,"groupb_"+suffix,"groupc_"+suffix,"directa_"+suffix,"directb_"+suffix,"publica_"+suffix,"publicb_"+suffix):
                user=User(handle=handle)
                db.add(user);await db.flush()
                token=secrets.token_urlsafe(32)
                db.add(Session(user_id=user.id,token_hash=digest(token),auth_at=now(),
                               last_seen_at=now(),expires_at=now()+timedelta(hours=1)))
                records.append({"id":str(user.id),"handle":handle,"token":token})
            await db.commit()
        path=Path(sys.argv[1])
        path.touch(mode=0o600,exist_ok=False)
        path.write_text(json.dumps({"accounts":records,"recipientHandle":"recipient_"+suffix}))
    finally:
        await engine.dispose()


if __name__=="__main__":
    asyncio.run(main())
