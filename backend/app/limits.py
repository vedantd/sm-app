"""Small-beta, PostgreSQL-backed quotas. Bucket keys never contain raw IPs or credentials."""
import hmac
from datetime import datetime, UTC, timedelta
from ipaddress import ip_address, ip_network

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from .auth import digest, now
from .models import RateBucket, Session, User


def network_key(request):
    # The BFF sets this header only on Vercel, using its platform-derived IP.
    # It is never copied from the incoming browser's x-samemove-client-ip.
    raw = request.headers.get("x-samemove-client-ip", "")
    try:
        addr = ip_address(raw)
        if addr.version == 6:
            addr = ip_network(f"{addr}/64", strict=False).network_address
        key = str(addr)
    except ValueError:
        key = "unattributed"
    return hmac.new(request.app.state.config.csrf_secret.get_secret_value().encode(),
                    ("network:" + key).encode(), "sha256").hexdigest()


def policy(path, method):
    # (action, account every interval, anonymous network every interval, interval seconds)
    if path.endswith("/auth/guest"):
        return "oauth_guest", 12, 12, 600
    if path.endswith("/auth/google/start"):
        return "oauth_start", 15, 20, 600
    if path.endswith("/auth/google/callback"):
        return "oauth_callback", 30, 40, 600
    if path.endswith("/games/import"):
        return "import", 6, 6, 60
    if path.endswith("/challenges") and method == "POST":
        return "publish", 20, 10, 3600
    if path.endswith("/follow") and method != "GET":
        return "follow", 40, 10, 3600
    if path.endswith("/listing") and method != "GET":
        return "public_listing", 30, 10, 3600
    if path.endswith("/compat/actions/friend"):
        return "friend", 20, 10, 3600
    if path.endswith(("/compat/actions/comment", "/compat/actions/reaction", "/compat/actions/chatSend")):
        return "message", 25, 15, 60
    if path.endswith("/compat/actions/report"):
        return "report", 10, 10, 3600
    if path.endswith("/compat/actions/circleCreate"):
        return "group_create", 10, 5, 3600
    if path.endswith("/push-subscriptions/test"):
        return "push_test", 6, 10, 600
    if path.endswith(("/line", "/line/finish")) and method == "POST":
        return "line_turn", 24, 8, 60
    if path.endswith("/events") and method == "POST":
        return "share_event", 60, 60, 60
    if path.endswith("/shares") and method == "POST":
        return "share", 25, 10, 60
    return ("read", 180, 120, 60) if method == "GET" else ("write", 90, 45, 60)


async def take_limit(app, request):
    """Return retry seconds, or zero on admission. Quotas survive logout/session rotation."""
    raw = request.cookies.get(app.state.config.cookie_name)
    action, account_limit, network_limit, seconds = policy(request.url.path, request.method)
    stamp = int(datetime.now(UTC).timestamp())
    window = datetime.fromtimestamp(stamp - stamp % seconds, UTC)
    async with app.state.sessions() as db:
        session = None
        if raw and len(raw) <= 128:
            session = await db.scalar(select(Session).join(User).where(
                Session.token_hash == digest(raw), Session.revoked_at.is_(None),
                Session.expires_at > now(), Session.last_seen_at > now() - timedelta(days=7),
                User.status == "active"))
        # Always network-rate-limit OAuth. Per-user keys for authenticated traffic.
        # Anonymous traffic shares a network bucket rather than a site-wide login bottleneck.
        if session and not action.startswith("oauth_"):
            principal, limit = digest("user:" + str(session.user_id)), account_limit
        else:
            principal, limit = network_key(request), network_limit
        statement = insert(RateBucket).values(principal=principal, action=action, window_start=window, count=1)
        # Stop updating a hot abused row once it has exhausted its quota.
        statement = statement.on_conflict_do_update(
            index_elements=["principal", "action", "window_start"],
            set_={"count": RateBucket.count + 1},
            where=RateBucket.count < limit,
        ).returning(RateBucket.count)
        count = await db.scalar(statement)
        if session and session.last_seen_at < now() - timedelta(hours=1):
            await db.execute(update(Session).where(Session.id == session.id, Session.revoked_at.is_(None),
                Session.last_seen_at < now() - timedelta(hours=1)).values(last_seen_at=now()))
        await db.commit()
    return seconds - stamp % seconds if count is None else 0
