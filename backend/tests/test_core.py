import asyncio
import os
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app import auth
from app.chess_logic import legal_move, parse_game, position
from app.config import Settings
from app.engine_health import ensure_profile
from app.main import create_app
from app.models import Activity, Attempt, Delivery, Game, Identity, User
from app.providers import chesscom_game_url

PGN = '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'
SECRET = "test-bff-secret" * 3
ORIGIN = "http://localhost:3000"
STOCKFISH = os.getenv("STOCKFISH_TEST_PATH", "/usr/local/bin/stockfish")


def test_chess_logic():
    parsed = parse_game(PGN, "alice")
    assert parsed["selected_side"] == "w"
    assert "alice" not in parsed["replay_pgn"]
    selected = position(parsed["replay_pgn"], 2, "w")
    assert selected["answer_uci"] == "g1f3"
    assert legal_move(selected["fen"], "f1c4") == ("f1c4", "Bc4")
    for action in [lambda: parse_game(PGN, "carol"), lambda: position(parsed["replay_pgn"], 1, "w"),
                   lambda: legal_move(selected["fen"], "e2e4"), lambda: parse_game(PGN + "\n\n" + PGN, "alice"),
                   lambda: parse_game(PGN.replace("1-0", "*"), "alice")]:
        with pytest.raises(HTTPException):
            action()


def test_redirect_and_provider_validation():
    for dangerous in ["https://evil.test", "//evil.test", "/\\evil.test", "/%2f%2fevil", "/c/123?next=https://evil.test"]:
        target = auth.safe_next(dangerous)
        assert not target.startswith("//") and "evil.test" not in target
    assert auth.safe_next("/home") == "/home"
    assert auth.safe_next("/play/123") == "/play/123"
    assert auth.safe_next("/inbox/position/123") == "/inbox/position/123"
    assert auth.safe_next("/responses/123/share") == "/responses/123/share"
    assert auth.safe_next("/responses/123/share/evil") == "/inbox"
    assert chesscom_game_url("https://www.chess.com/game/live/123?ref=x") == ("https://www.chess.com/game/live/123", "live:123")
    with pytest.raises(HTTPException):
        chesscom_game_url("https://evil.test/game/live/123")


@pytest.fixture
async def app(monkeypatch):
    url = os.getenv("SAMEMOVE_DATABASE_URL")
    if not url:
        pytest.skip("SAMEMOVE_DATABASE_URL required for PostgreSQL integration tests")
    config = Settings(environment="test", database_url=url, public_origin=ORIGIN, bff_secret=SECRET,
                      csrf_secret="csrf-secret-long" * 3, google_client_id="test-client",
                      google_client_secret="test-secret", provider_user_agent="SameMove test",
                      moments_engine_path=STOCKFISH)
    # Test-only provider boundary stub. No test login endpoint exists in the FastAPI app.
    async def google(cfg, code, verifier, nonce):
        assert len(verifier) >= 43 and nonce
        return "test-subject:" + code
    monkeypatch.setattr(auth, "verify_google", google)
    application = create_app(config)
    async with application.router.lifespan_context(application):
        yield application


async def force_engine(app):
    """Mark the engine usable for tests that replace the search itself."""
    health = app.state.engine
    if not health.ready:
        health.profile_id = await ensure_profile(app.state.sessions, "Test engine", health.search())
        health.state = "ready"
    return health


def client(app):
    from uuid import uuid4
    network="2001:db8:"+uuid4().hex[:4]+":"+uuid4().hex[:4]+"::1"
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN,
                             headers={"x-samemove-bff": SECRET, "origin": ORIGIN,"x-samemove-client-ip":network})


async def login(c, handle, code):
    start = await c.get("/api/v1/auth/google/start", params={"next": "/play/123"})
    assert start.status_code == 303
    params = parse_qs(urlsplit(start.headers["location"]).query)
    assert params["code_challenge_method"] == ["S256"]
    callback = await c.get("/api/v1/auth/google/callback", params={"state": params["state"][0], "code": code})
    assert callback.status_code == 303, callback.text
    assert callback.headers["location"].startswith("/username") or callback.headers["location"] == "/play/123"
    assert "HttpOnly" in callback.headers["set-cookie"]
    session = (await c.get("/api/v1/session")).json()
    c.headers["x-csrf-token"] = session["csrfToken"]
    claimed = await c.put("/api/v1/me/username", json={"handle": handle})
    assert claimed.status_code == 200, claimed.text
    return claimed.json()["id"]


@pytest.mark.asyncio
async def test_external_loop_and_races(app):
    import uuid
    suffix = uuid.uuid4().hex[:7]
    async with client(app) as a, client(app) as b, client(app) as anonymous, client(app) as other:
        alice = await login(a, "alice_" + suffix, "alice_" + suffix)
        bob = await login(b, "bob_" + suffix, "bob_" + suffix)
        await login(other, "other_" + suffix, "other_" + suffix)
        response = await a.post("/api/v1/games/import", json={"mode": "pgn", "provider": "chesscom", "username": "alice", "pgn": PGN, "saveShortcut": True})
        assert response.status_code == 200, response.text
        gid = response.json()["games"][0]["id"]
        duplicate = await a.post("/api/v1/games/import", json={"mode": "pgn", "provider": "chesscom", "username": "alice", "pgn": PGN})
        assert duplicate.json()["games"][0]["id"] == gid
        assert (await b.get("/api/v1/games/" + gid)).status_code == 404
        body = {"gameId": gid, "plyIndex": 2, "question": "Your move?", "note": "PRIVATE_NOTE"}
        p = await a.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "publish-one"})
        assert p.status_code == 201, p.text
        cid = p.json()["id"]
        repeat = await a.post("/api/v1/challenges", json=body, headers={"Idempotency-Key": "publish-one"})
        assert repeat.json()["id"] == cid
        different = await a.post("/api/v1/challenges", json={**body, "question":"changed"}, headers={"Idempotency-Key":"publish-one"})
        assert different.status_code == 409
        assert (await b.get("/api/v1/challenges/" + cid)).status_code == 404
        link = await a.post(f"/api/v1/challenges/{cid}/shares/link")
        assert link.status_code == 200, link.text
        sid = link.json()["shareId"]
        base = f"/api/v1/shares/{sid}"
        preview = await anonymous.get(base)
        assert preview.status_code == 200 and preview.json()["state"] == "preview"
        for spoiler in ["answerUci", "answerSan", "gamePgn", "PRIVATE_NOTE", "replies", "plyIndex", "sourceUrl"]:
            assert spoiler not in preview.text
        assert (await anonymous.post(base + "/accept")).status_code == 401
        assert (await anonymous.post(base + "/events", json={"kind": "open", "source": "wa"})).status_code == 204
        assert (await anonymous.post(base + "/events", json={"kind": "open", "source": "disc"})).status_code == 204
        assert (await anonymous.post(base + "/events", json={"kind": "signin", "source": "bogus"})).status_code == 204
        assert (await anonymous.post(base + "/events", json={"kind": "played"})).status_code == 422
        assert (await anonymous.post("/api/v1/shares/00000000-0000-0000-0000-000000000000/events", json={"kind": "open"})).status_code == 204
        assert (await b.post(base + "/attempts", json={"uci":"g1f3"})).status_code == 409
        accepted = await b.post(base + "/accept")
        assert accepted.status_code == 200 and accepted.json()["share"]["state"] == "preview"
        assert (await b.post(base + "/attempts", json={"uci":"e2e4"})).status_code == 422
        first, second = await asyncio.gather(b.post(base+"/attempts", json={"uci":"g1f3"}), b.post(base+"/attempts", json={"uci":"f1c4"}))
        assert sorted([first.status_code, second.status_code]) == [200, 409], [first.text, second.text]
        success = next(r.json() for r in (first, second) if r.status_code == 200)
        assert success["share"]["answerUci"] == "g1f3" and success["share"]["note"] == "PRIVATE_NOTE"
        assert len(success["share"]["replies"]) == 1
        assert (await other.get(base)).json()["state"] == "preview"
        assert (await other.get(f"/api/v1/responses/{cid}")).status_code == 404
        tracking = (await a.get(f"/api/v1/responses/{cid}")).json()
        assert len(tracking["replies"]) == 1 and tracking["replies"][0]["playerId"] == bob
        owned = next(c for c in (await a.get("/api/v1/bootstrap")).json()["challenges"] if c["token"] == cid)
        assert owned["linkStats"] == {"opens": 2, "picks": 0, "signins": 1, "accepted": 1, "played": 1, "bySource": {"wa": 1, "disc": 1}}
        assert "linkStats" not in (await b.get("/api/v1/bootstrap?token=" + sid)).json()["current"]
        assert (await a.delete(f"/api/v1/challenges/{cid}/shares/link")).status_code == 204
        gone = await other.get(base)
        assert gone.status_code == 410 and gone.json()["detail"]["creator"] == "alice_" + suffix
        assert "fen" not in gone.text and "question" not in gone.text
        closed_view = (await other.get("/api/v1/bootstrap?token=" + sid)).json()
        assert "current" not in closed_view and closed_view["closedShare"] == {"token": sid, "creator": "alice_" + suffix}
        assert (await anonymous.get(base)).status_code == 410
        assert "closedShare" not in (await other.get("/api/v1/bootstrap?token=00000000-0000-0000-0000-000000000000")).json()
        assert (await b.get(base)).json()["state"] == "reveal"
        rotated = (await a.post(f"/api/v1/challenges/{cid}/shares/link")).json()["shareId"]
        assert rotated != sid
        posted = await b.post(f"/api/v1/shares/{rotated}/accept")
        assert posted.json()["share"]["attemptId"] == success["attemptId"]
        assert (await a.post(f"/api/v1/challenges/{cid}/close")).status_code == 200
        assert (await other.post(f"/api/v1/shares/{rotated}/accept")).status_code == 410
        assert (await b.get(f"/api/v1/shares/{rotated}")).json()["state"] == "reveal"
        assert (await a.post(f"/api/v1/responses/{cid}/read", json={"attemptIds":[success["attemptId"]]})).status_code == 204
        async with app.state.sessions() as db:
            from uuid import UUID
            assert await db.scalar(select(func.count()).select_from(Attempt).where(Attempt.challenge_id == UUID(cid))) == 1
            assert await db.scalar(select(func.count()).select_from(Activity).where(Activity.challenge_id == UUID(cid))) == 1
            assert await db.scalar(select(func.count()).select_from(Delivery).where(Delivery.challenge_id == UUID(cid))) == 2
        assert (await a.get("/readyz")).status_code == 200
        assert (await a.post("/api/v1/auth/logout")).status_code == 204
        assert (await a.get("/api/v1/games")).status_code == 401
        await login(a, "alice_" + suffix, "alice_" + suffix)
        assert (await a.get("/api/v1/me")).json()["id"] == alice
        assert (await a.get("/api/v1/games")).json()["games"][0]["id"] == gid


@pytest.mark.asyncio
async def test_oauth_replay_csrf_and_origin(app):
    import uuid
    suffix = uuid.uuid4().hex[:8]
    async with client(app) as c:
        start = await c.get("/api/v1/auth/google/start")
        state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        flow = c.cookies.get("samemove_flow")
        bad = await c.get("/api/v1/auth/google/callback", params={"state":"bad","code":"x"})
        assert bad.status_code == 303 and bad.headers["location"] == "/sign-in?error=OAUTH_FLOW_INVALID"
        assert (await c.get("/api/v1/auth/google/callback", params={"state":state,"code":suffix})).status_code == 303
        c.cookies.set("samemove_flow", flow)
        replay = await c.get("/api/v1/auth/google/callback", params={"state":state,"code":suffix})
        assert replay.status_code == 303 and replay.headers["location"] == "/sign-in?error=OAUTH_FLOW_INVALID"
        assert (await c.put("/api/v1/me/username", json={"handle":"tester_"+suffix})).status_code == 403
        c.headers["x-csrf-token"] = (await c.get("/api/v1/session")).json()["csrfToken"]
        assert (await c.put("/api/v1/me/username", json={"handle":"tester_"+suffix}, headers={"origin":"https://evil.test"})).status_code == 403
        assert (await c.put("/api/v1/me/username", json={"handle":"tester_"+suffix})).status_code == 200
        assert (await c.get("/api/v1/session", headers={"x-samemove-bff":"spoof"})).status_code == 404


@pytest.mark.asyncio
async def test_signed_google_token_validation(monkeypatch):
    """Exercise actual signature/claims validation; only Google's HTTP responses are stubbed."""
    from joserfc import jwt
    from joserfc.jwk import RSAKey
    key = RSAKey.generate_key(2048, parameters={"kid": "test-key"})
    public = key.as_dict(private=False)
    timestamp = int(auth.now().timestamp())
    claims = {"iss": auth.ISSUER, "sub": "google-stable-sub", "aud": "test-client",
              "iat": timestamp, "exp": timestamp+300, "nonce": "expected-nonce"}
    cfg = Settings(environment="test", database_url="postgresql+asyncpg://local/db",
                   public_origin=ORIGIN, bff_secret=SECRET, csrf_secret="csrf-secret-long"*3,
                   google_client_id="test-client", google_client_secret="test-secret", provider_user_agent="SameMove test")
    real_client = httpx.AsyncClient
    current = claims.copy()
    def handler(request):
        if request.url.host == "oauth2.googleapis.com":
            token = jwt.encode({"alg":"RS256", "kid":"test-key"}, current, key)
            return httpx.Response(200, json={"id_token":token})
        assert request.url.host == "www.googleapis.com"
        return httpx.Response(200, json={"keys":[public]})
    monkeypatch.setattr(auth.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    assert await auth.verify_google(cfg, "code", "verifier", "expected-nonce") == "google-stable-sub"
    for change in [{"nonce":"wrong"}, {"aud":"wrong"}, {"iss":"https://wrong.test"}, {"exp":timestamp-300}]:
        current.clear()
        current.update(claims | change)
        with pytest.raises(Exception):
            await auth.verify_google(cfg, "code", "verifier", "expected-nonce")
    # Same kid, different signing key: the signature must not verify against Google's published key.
    current.clear()
    current.update(claims)
    key = RSAKey.generate_key(2048, parameters={"kid": "test-key"})
    with pytest.raises(Exception):
        await auth.verify_google(cfg, "code", "verifier", "expected-nonce")
