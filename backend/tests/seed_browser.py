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
from app.models import ChessHandle, Game, GameMomentScan, Session, User, Challenge, Share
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
            # As after a completed provider fetch: this archive holds only the fixture game.
            db.add(ChessHandle(user_id=user.id, provider="chesscom", username="alice",
                               moment_fetch_after=now()+timedelta(hours=6), moment_archive_done=True))
            highlight_pgn = """[White "alice"]
[Black "sampleopponent"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5
6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6
15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0"""
            game = Game(owner_id=user.id, provider="chesscom", imported_for="alice", raw_pgn=highlight_pgn,
                        source_verified=True, finished_at=now(), external_key="live:13579",
                        canonical_url="https://www.chess.com/game/live/13579", **parse_game(highlight_pgn, "alice"))
            db.add(game)
            await db.flush()
            from app.chess_logic import position
            pos=position(game.replay_pgn, 30, "w")
            db.add(GameMomentScan(game_id=game.id, version=VERSION, scanned_at=now(),
                suggestions=[{"index":30,"tag":"foundMate","impact":93,"reason":"You found a mating move.",
                    "fen":pos["fen"],"side":"w","moveNumber":16,"question":"How would you finish this?",
                    "note":"I played Qb8+.","best":9998,"played":9998,"bestSan":"Qb8+","playedSan":"Qb8+"}]))
            # A separate account with 101 positions: the oldest is only
            # accessible through paging or a token-scoped bootstrap.
            archive_user=User(handle="archive_"+suffix)
            db.add(archive_user);await db.flush()
            archive_token=secrets.token_urlsafe(32)
            db.add(Session(user_id=archive_user.id,token_hash=digest(archive_token),auth_at=now(),
                           last_seen_at=now(),expires_at=now()+timedelta(hours=1)))
            records.append({"id":str(archive_user.id),"handle":archive_user.handle,"token":archive_token})
            archive_game=Game(owner_id=archive_user.id,provider="chesscom",imported_for="alice",raw_pgn=pgn,
                              source_verified=False,**parse_game(pgn,"alice"))
            db.add(archive_game);await db.flush()
            timestamp=now()-timedelta(days=90)
            archive_challenge=Challenge(owner_id=archive_user.id,game_id=archive_game.id,ply_index=6,
                                        question="Archive challenge to share again",private_note="",include_source_link=False,
                                        created_at=timestamp,**position(archive_game.replay_pgn,6,"w"))
            db.add(archive_challenge);await db.flush()
            archive_share=Share(challenge_id=archive_challenge.id,kind="link",created_at=timestamp)
            db.add(archive_share)
            for index in range(100):
                db.add(Challenge(owner_id=archive_user.id,game_id=archive_game.id,ply_index=6,
                                 question=f"Closed archive fixture {index}",private_note="",include_source_link=False,
                                 created_at=timestamp+timedelta(minutes=index+1),closed_at=now(),
                                 **position(archive_game.replay_pgn,6,"w")))
            await db.flush()
            archive={"challenge":str(archive_challenge.id),"link":str(archive_share.id)}
            await db.commit()
        path=Path(sys.argv[1])
        path.touch(mode=0o600,exist_ok=False)
        path.write_text(json.dumps({"accounts":records,"recipientHandle":"recipient_"+suffix,"archive":archive}))
    finally:
        await engine.dispose()


if __name__=="__main__":
    asyncio.run(main())
