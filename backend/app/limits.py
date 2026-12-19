"""Small-beta shared counters. Keep credentials, raw IPs and share tokens out of counters."""
from datetime import datetime,UTC,timedelta
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from .auth import digest, now
from .models import RateBucket, Session, User


async def take_limit(app,request):
    path=request.url.path
    raw=request.cookies.get(app.state.config.cookie_name)
    principal=digest("anonymous")
    action,limit,seconds=("read",180,60) if request.method=="GET" else ("write",90,60)
    if path.endswith("/auth/google/start"):action,limit,seconds="oauth_start",30,600
    elif path.endswith("/auth/google/callback"):action,limit,seconds="oauth_callback",60,600
    elif path.endswith("/games/import"):action,limit,seconds="import",6,60
    elif path.endswith("/challenges") and request.method=="POST":action,limit,seconds="publish",20,3600
    elif path.endswith("/compat/actions/friend"):action,limit,seconds="friend",20,3600
    elif path.endswith(("/compat/actions/comment","/compat/actions/reaction","/compat/actions/chatSend")):action,limit,seconds="message",25,60
    stamp=int(datetime.now(UTC).timestamp())
    window=datetime.fromtimestamp(stamp-stamp%seconds,UTC)
    async with app.state.sessions() as db:
        if raw and len(raw)<=128:
            valid=await db.scalar(select(Session.id).join(User).where(Session.token_hash==digest(raw),Session.revoked_at.is_(None),Session.expires_at>now(),Session.last_seen_at>now()-timedelta(days=7),User.status=="active"))
            if valid:principal=digest(raw)
        if principal==digest("anonymous") and action=="read":limit=600
        statement=insert(RateBucket).values(principal=principal,action=action,window_start=window,count=1)
        statement=statement.on_conflict_do_update(index_elements=["principal","action","window_start"],set_={"count":RateBucket.count+1}).returning(RateBucket.count)
        count=await db.scalar(statement)
        # bounded periodic cleanup on first request in a window
        if count==1 and stamp%seconds<2:
            await db.execute(delete(RateBucket).where(RateBucket.window_start<now()-timedelta(days=2)))
        await db.commit()
    return count<=limit
