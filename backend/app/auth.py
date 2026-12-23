import base64
import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit

import httpx
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse, JSONResponse
from joserfc import jwt
from joserfc.jwk import KeySet
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .db import database
from .errors import fail
from .models import AuthFlow, ChessHandle, Identity, Session, User
from uuid import UUID

router = APIRouter()
ISSUER = "https://accounts.google.com"
SAFE_ROUTES = re.compile(
    r"^/(?:|home|games|inbox(?:/(?:position/)?[a-zA-Z0-9_-]+)?|requests(?:/sent)?|"
    r"profile(?:/(?:settings|edit|delete|lichess))?|responses(?:/[a-zA-Z0-9_-]+(?:/share)?)?|"
    r"discover|u/[a-zA-Z0-9_]+|people(?:/[a-zA-Z0-9_-]+)?|circles(?:/[a-zA-Z0-9_-]+)?|"
    r"create/(?:import|find|link|pgn|moment/[a-zA-Z0-9_-]+|question|share)|"
    r"(?:c|play|reveal|ending|join|chat|talk|daily)/[a-zA-Z0-9_-]+)$"
)
RESERVED = {"admin", "samemove", "system", "support", "demo"}


def now():
    return datetime.now(UTC)


def digest(value: str):
    return hashlib.sha256(value.encode()).hexdigest()


def csrf_token(secret: str, raw_token: str):
    return hmac.new(secret.encode(), raw_token.encode(), hashlib.sha256).hexdigest()


def safe_next(value: str | None) -> str:
    if not value or len(value) > 500 or any(c in value for c in "\\%\r\n\t") or any(ord(c) < 32 for c in value):
        return "/inbox"
    try:
        parsed = urlsplit(value)
    except ValueError:
        return "/inbox"
    if parsed.scheme or parsed.netloc or parsed.fragment or not SAFE_ROUTES.fullmatch(parsed.path):
        return "/inbox"
    allowed = {"token", "friend", "circle", "player", "position", "line", "from", "source", "move"}
    try:
        pairs = [(k, v) for k, v in parse_qsl(parsed.query, max_num_fields=10) if (k in allowed and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", v)) or (k == "reply" and v == "1" and parsed.path.startswith("/chat/"))
                 or (k == "ply" and parsed.path.startswith("/create/moment/") and re.fullmatch(r"[0-9]{1,4}", v) and int(v) <= 1023)]
    except ValueError:
        return "/inbox"
    return parsed.path + ("?" + urlencode(pairs) if pairs else "")


def set_cookie(response: Response, name: str, token: str, secure: bool, max_age: int):
    response.set_cookie(name, token, secure=secure, httponly=True, samesite="lax", path="/", max_age=max_age)


def clear_cookie(response: Response, name: str, secure: bool):
    response.delete_cookie(name, path="/", secure=secure, httponly=True, samesite="lax")


async def actor(request: Request, db: AsyncSession, *, required=True, named=True):
    cfg = request.app.state.config
    if request.method not in {"GET", "HEAD"}:
        await db.execute(text("SELECT pg_advisory_xact_lock(72419701)"))
    raw = request.cookies.get(cfg.cookie_name)
    pair = None
    if raw and len(raw) <= 128:
        pair = (await db.execute(select(Session, User).join(User, User.id == Session.user_id)
            .where(Session.token_hash == digest(raw), Session.revoked_at.is_(None),
                   Session.expires_at > now(), Session.last_seen_at > now() - timedelta(days=7),
                   User.status == "active"))).first()
    if pair is None:
        if required:
            fail(401, "AUTH_REQUIRED")
        return None, None
    session, user = pair
    if named and not user.handle:
        fail(403, "USERNAME_REQUIRED")
    if user.guest:
        # Guest cookies never confer creator, messaging, following, profile-edit
        # or social-graph permissions. The allowed writes are deliberately narrow.
        path = request.url.path.removeprefix("/api/v1")
        method = request.method
        allowed = (
            method in {"GET", "HEAD"} and (
                path in {"/session", "/bootstrap", "/auth/google/start", "/auth/google/callback"}
                or path.startswith("/public/") or re.fullmatch(r"/shares/[0-9a-f-]{36}(?:/line)?", path)
            )
            or method == "POST" and (
                path in {"/auth/logout", "/auth/logout-all", "/auth/guest"}
                or re.fullmatch(r"/shares/[0-9a-f-]{36}/(?:accept|attempts|line(?:/finish)?)", path)
                or re.fullmatch(r"/public/puzzles/[a-zA-Z0-9]{5}/attempt", path)
                or path == "/compat/actions/readDelivery"
            )
            or method == "DELETE" and path == "/me"
        )
        if not allowed:
            fail(403, "GUEST_ACCOUNT_REQUIRED")
    if request.method not in {"GET", "HEAD"}:
        expected = csrf_token(cfg.csrf_secret.get_secret_value(), raw)
        if not hmac.compare_digest(request.headers.get("x-csrf-token", ""), expected):
            fail(403, "CSRF_INVALID")
    return session, user


async def current_user(request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    return user


def person(user: User):
    return {"id": user.id, "handle": user.handle}


@router.get("/session")
async def get_session(request: Request, db: AsyncSession = Depends(database)):
    session, user = await actor(request, db, required=False, named=False)
    if not user:
        return {"state": "anonymous", "needsName": False, "auth": {"google": True}}
    if session.last_seen_at < now() - timedelta(hours=1):
        session.last_seen_at = now()
        await db.commit()
    return {"state": "authenticated" if user.handle else "needsUsername",
            "user": person(user) if user.handle else None, "needsName": not user.handle, "guest": user.guest,
            "csrfToken": csrf_token(request.app.state.config.csrf_secret.get_secret_value(),
                                    request.cookies[request.app.state.config.cookie_name]),
            "auth": {"google": True}}


class GuestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nickname: str = Field(min_length=1, max_length=18)
    share: UUID | None = None
    puzzle: str | None = Field(default=None, max_length=5)


@router.post("/auth/guest")
async def start_guest(body: GuestBody, request: Request, db: AsyncSession = Depends(database)):
    from .challenges import load_share
    from .social_policy import active_share, attach_delivery
    from .share_stats import bump
    from .puzzles import get_puzzle
    cfg = request.app.state.config
    session, current = await actor(request, db, required=False, named=False)
    if current and not current.guest:
        fail(409, "ALREADY_SIGNED_IN")
    if bool(body.share) == bool(body.puzzle):
        fail(422, "INVALID_INPUT")
    nickname = body.nickname.strip().lower().removeprefix("@")
    if not re.fullmatch(r"[a-z0-9_]{2,12}", nickname) or nickname in RESERVED:
        fail(422, "INVALID_NICKNAME")
    challenge = share = None
    if body.share:
        challenge, share, _ = await load_share(db, body.share, True)
        if share.kind != "link" or share.link_key == "legacy" or not await active_share(db, share, challenge, current.id if current else None):
            fail(404, "NOT_FOUND")
    else:
        get_puzzle(body.puzzle)
    if current:
        user = current
        raw = request.cookies[cfg.cookie_name]
    else:
        # Assign an unguessable suffix rather than allowing unverified visitors
        # to reserve or impersonate someone else's permanent username.
        while True:
            handle = nickname[:11] + "_" + secrets.token_hex(3)
            if not await db.scalar(select(User.id).where(User.handle == handle)):
                break
        user = User(handle=handle, guest=True, public_profile=False)
        db.add(user)
        await db.flush()
        raw = secrets.token_urlsafe(32)
        db.add(Session(user_id=user.id, token_hash=digest(raw), auth_at=now(), last_seen_at=now(),
                       expires_at=now()+timedelta(days=30)))
    if share:
        from .challenges import get_delivery
        first = not await get_delivery(db, share, user)
        delivery = await attach_delivery(db, share, challenge, user.id)
        if delivery.revoked_at:
            fail(404, "NOT_FOUND")
        if first:
            await bump(db, share.id, "accepted")
        delivery.read_at = now()
    await db.commit()
    response = JSONResponse({"user":{"id":str(user.id),"handle":user.handle},"guest":True,
        "csrfToken":csrf_token(cfg.csrf_secret.get_secret_value(),raw)})
    set_cookie(response, cfg.cookie_name, raw, cfg.secure, 30*86400)
    return response


@router.get("/auth/google/start")
async def start(request: Request, next: str = "/home", purpose: str = "signin", db: AsyncSession = Depends(database)):
    cfg = request.app.state.config
    bound=None
    if purpose in {"reauth", "claim"}:
        _,bound=await actor(request,db,named=False)
        if (purpose=="claim") != bound.guest:
            fail(422,"INVALID_PURPOSE")
    elif purpose=="signin":
        _,current=await actor(request,db,required=False,named=False)
        if current and current.guest:
            purpose, bound = "claim", current
    else:fail(422,"INVALID_PURPOSE")
    flow_token, state, nonce, verifier = [secrets.token_urlsafe(32) for _ in range(4)]
    db.add(AuthFlow(flow_token_hash=digest(flow_token), state_hash=digest(state), nonce=nonce,
                    pkce_verifier=verifier, next_path=safe_next(next), purpose=purpose,bound_user_id=bound.id if bound else None, expires_at=now() + timedelta(minutes=10)))
    await db.commit()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    url = ISSUER + "/o/oauth2/v2/auth?" + urlencode({
        "client_id": cfg.google_client_id, "redirect_uri": cfg.public_origin + "/api/v1/auth/google/callback",
        "response_type": "code", "scope": "openid profile", "state": state, "nonce": nonce,
        "code_challenge": challenge, "code_challenge_method": "S256",
        **({"prompt":"select_account"} if bound else {}),
    })
    response = RedirectResponse(url, status_code=303)
    set_cookie(response, cfg.flow_cookie, flow_token, cfg.secure, 600)
    return response


async def verify_google(cfg, code: str, verifier: str, nonce: str) -> str:
    async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
        token = await client.post("https://oauth2.googleapis.com/token", data={
            "code": code, "client_id": cfg.google_client_id, "client_secret": cfg.google_client_secret.get_secret_value(),
            "redirect_uri": cfg.public_origin + "/api/v1/auth/google/callback", "grant_type": "authorization_code",
            "code_verifier": verifier,
        })
        token.raise_for_status()
        keys = await client.get("https://www.googleapis.com/oauth2/v3/certs")
        keys.raise_for_status()
    claims = jwt.decode(token.json()["id_token"], KeySet.import_key_set(keys.json()), algorithms=["RS256"]).claims
    jwt.JWTClaimsRegistry(
        leeway=30, iss={"essential": True, "values": [ISSUER, "accounts.google.com"]},
        aud={"essential": True, "value": cfg.google_client_id}, exp={"essential": True},
        iat={"essential": True}, sub={"essential": True}, nonce={"essential": True, "value": nonce},
    ).validate(claims)
    if claims.get("azp", cfg.google_client_id) != cfg.google_client_id:
        raise ValueError("Invalid authorized party")
    if isinstance(claims["aud"], list) and len(claims["aud"]) > 1 and claims.get("azp") != cfg.google_client_id:
        raise ValueError("Missing authorized party")
    subject = claims["sub"]
    if not isinstance(subject, str) or not 1 <= len(subject) <= 255:
        raise ValueError("Invalid subject")
    return subject


def sign_in_error(code: str, cfg, next_path: str | None = None, clear: bool = True):
    """Send browser sign-in failures back to the sign-in page with a code it can explain, never raw JSON."""
    query = {"error": code, **({"next": next_path} if next_path else {})}
    response = RedirectResponse("/sign-in?" + urlencode(query), status_code=303)
    if clear:
        clear_cookie(response, cfg.flow_cookie, cfg.secure)
    return response


@router.get("/auth/google/callback")
async def callback(request: Request, state: str = "", code: str = "", error: str = "",
                   db: AsyncSession = Depends(database)):
    cfg = request.app.state.config
    raw_flow = request.cookies.get(cfg.flow_cookie, "")
    flow = await db.scalar(select(AuthFlow).where(AuthFlow.flow_token_hash == digest(raw_flow),
        AuthFlow.state_hash == digest(state), AuthFlow.consumed_at.is_(None), AuthFlow.expires_at > now()).with_for_update())
    if not flow:
        # A stale or forged callback must not cancel a sign-in that is still in progress.
        return sign_in_error("OAUTH_FLOW_INVALID", cfg, clear=False)
    flow.consumed_at = now()
    await db.commit()  # one use, even when token exchange fails
    try:
        if error or not code:
            raise ValueError("OAuth cancelled")
        subject = await verify_google(cfg, code, flow.pkce_verifier, flow.nonce)
    except Exception:
        return sign_in_error("OAUTH_CANCELLED", cfg, flow.next_path)
    # Serialize concurrent first logins for the same provider subject.
    await db.execute(text("SELECT pg_advisory_xact_lock(72419701)"))
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:value, 0))"), {"value": ISSUER + ":" + subject})
    identity = await db.scalar(select(Identity).where(Identity.issuer == ISSUER, Identity.subject == subject))
    if flow.purpose=="reauth":
        _,current=await actor(request,db,required=False,named=False)
        if not identity or not current or current.id!=flow.bound_user_id or identity.user_id!=flow.bound_user_id:
            response = RedirectResponse("/profile/delete?" + urlencode({"error": "REAUTH_ACCOUNT_MISMATCH"}), status_code=303)
            clear_cookie(response, cfg.flow_cookie, cfg.secure)
            return response
    if flow.purpose=="claim":
        _,current=await actor(request,db,required=False,named=False)
        if not current or not current.guest or current.id!=flow.bound_user_id:
            return sign_in_error("OAUTH_FLOW_INVALID", cfg, flow.next_path)
        if identity:
            return sign_in_error("GUEST_EXISTING_ACCOUNT", cfg, flow.next_path)
        user = current
        user.guest = False
        user.public_profile = True
        db.add(Identity(user_id=user.id, issuer=ISSUER, subject=subject))
    elif identity:
        user = await db.get(User, identity.user_id)
        if not user or user.status != "active":
            return sign_in_error("ACCOUNT_UNAVAILABLE", cfg)
    else:
        user = User()
        db.add(user)
        await db.flush()
        db.add(Identity(user_id=user.id, issuer=ISSUER, subject=subject))
    previous = request.cookies.get(cfg.cookie_name)
    if previous:
        await db.execute(update(Session).where(Session.token_hash == digest(previous)).values(revoked_at=now()))
    raw_session = secrets.token_urlsafe(32)
    db.add(Session(user_id=user.id, token_hash=digest(raw_session), auth_at=now(), last_seen_at=now(),
                   expires_at=now() + timedelta(days=30)))
    await db.commit()
    destination = flow.next_path if user.handle else "/username?" + urlencode({"next": flow.next_path})
    response = RedirectResponse(destination, status_code=303)
    clear_cookie(response, cfg.flow_cookie, cfg.secure)
    set_cookie(response, cfg.cookie_name, raw_session, cfg.secure, 30 * 86400)
    return response


class HandleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    handle: str


@router.put("/me/username")
async def set_handle(body: HandleBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db, named=False)
    handle = body.handle.strip().lower().removeprefix("@")
    if not re.fullmatch(r"[a-z0-9_]{3,18}", handle) or handle in RESERVED:
        fail(422, "INVALID_HANDLE")
    user.handle = handle
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        fail(409, "HANDLE_TAKEN")
    return person(user)


@router.get("/me")
async def me(request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db, named=False)
    handles = (await db.scalars(select(ChessHandle).where(ChessHandle.user_id == user.id))).all()
    return {**person(user), **{h.provider: h.username for h in handles}}


class ProfileBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    handle: str | None = None
    chesscom: str | None = None
    lichess: str | None = None


@router.patch("/me")
async def edit_profile(body: ProfileBody, request: Request, db: AsyncSession = Depends(database)):
    _, user = await actor(request, db)
    await db.execute(select(User).where(User.id == user.id).with_for_update())
    if "handle" in body.model_fields_set:
        handle=(body.handle or "").strip().lower().removeprefix("@")
        if not re.fullmatch(r"[a-z0-9_]{3,18}",handle) or handle in RESERVED:fail(422,"INVALID_HANDLE")
        user.handle=handle
    for provider in body.model_fields_set - {"handle"}:
        value = getattr(body, provider)
        record = await db.get(ChessHandle, (user.id, provider))
        if value is None:
            if record:
                await db.delete(record)
        else:
            value = value.strip().lower()
            if not re.fullmatch(r"[a-z0-9_-]{1,50}", value):
                fail(422, "INVALID_CHESS_USERNAME")
            if record:
                if record.username != value:
                    record.username = value
                    record.moment_sync_after = None
                    record.moment_sync_version = None
                    record.moment_fetch_after = None
                    record.moment_archive_before = None
                    record.moment_archive_done = False
                    record.moment_priority = 0
                    record.moment_lease_until = None
                    record.moment_failures = 0
            else:
                db.add(ChessHandle(user_id=user.id, provider=provider, username=value))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback();fail(409,"HANDLE_TAKEN")
    return await me(request, db)


@router.post("/auth/logout")
@router.post("/auth/logout-all")
async def logout(request: Request, db: AsyncSession = Depends(database)):
    session, user = await actor(request, db, required=False, named=False)
    if session:
        clause = Session.user_id == user.id if request.url.path.endswith("logout-all") else Session.id == session.id
        await db.execute(update(Session).where(clause, Session.revoked_at.is_(None)).values(revoked_at=now()))
        await db.commit()
    response = Response(status_code=204)
    clear_cookie(response, request.app.state.config.cookie_name, request.app.state.config.secure)
    return response
