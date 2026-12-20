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
from app.chess_logic import parse_game
from app.models import ChessHandle, Game, GameMomentScan, Session, User
from app.moment_engine import VERSION


async def main():
    config=settings()
    if config.environment!="test" or config.public_origin!="http://localhost:3000":
        raise SystemExit("Only run against a disposable local test database.")
    engine,sessions=make_database(config.database_url)
    suffix=uuid4().hex[:7]
    records=[]
    try:
        async with sessions() as db:
            for handle in ("sender_"+suffix,None,"guest_"+suffix,"groupa_"+suffix,"groupb_"+suffix,"groupc_"+suffix,"directa_"+suffix,"directb_"+suffix,"publica_"+suffix,"publicb_"+suffix,"moments_"+suffix):
                user=User(handle=handle)
                db.add(user);await db.flush()
                token=secrets.token_urlsafe(32)
                db.add(Session(user_id=user.id,token_hash=digest(token),auth_at=now(),
                               last_seen_at=now(),expires_at=now()+timedelta(hours=1)))
                records.append({"id":str(user.id),"handle":handle,"token":token})
            # A completed scan fixture, deterministic and separate from live providers.
            pgn = '[White "alice"]\n[Black "sampleopponent"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'
            db.add(ChessHandle(user_id=user.id, provider="chesscom", username="alice"))
            game = Game(owner_id=user.id, provider="chesscom", imported_for="alice", raw_pgn=pgn,
                        source_verified=True, finished_at=now(), external_key="live:13579",
                        canonical_url="https://www.chess.com/game/live/13579", **parse_game(pgn, "alice"))
            db.add(game)
            await db.flush()
            from app.chess_logic import position
            pos=position(game.replay_pgn, 6, "w")
            db.add(GameMomentScan(game_id=game.id, version=VERSION, scanned_at=now(),
                suggestions=[{"index":6,"tag":"foundMate","impact":90,"reason":"You found a mating move.",
                    "fen":pos["fen"],"side":"w","moveNumber":4,"question":"How would you finish this?",
                    "note":"I played Qxf7#.","best":9999,"played":9999,"bestSan":"Qxf7#","playedSan":"Qxf7#"}]))
            await db.commit()
        path=Path(sys.argv[1])
        path.touch(mode=0o600,exist_ok=False)
        path.write_text(json.dumps({"accounts":records,"recipientHandle":"recipient_"+suffix}))
    finally:
        await engine.dispose()


if __name__=="__main__":
    asyncio.run(main())
