# SameMove FastAPI V1 — first implementation tranche

Based on the locked [backend spec](../docs/backend-v1-spec.md). This directory is independent of the legacy Next.js SQLite/Blob demo. **Not a production cutover.** The existing screens are not yet wired to these endpoints; do not enable the old demo flags in the future production deployment. Do not migrate demo credentials into Google identities.

## What works
- PostgreSQL 16 schema and frozen Alembic migration (identity, sessions, OAuth flow, chess handles, imported games, drafts, challenges, link shares, canonical attempts, deliveries, move activity, publish idempotency).
- Google web OIDC code + PKCE, one-use state and nonce, signed ID token validation, stable subject, username, HTTP-only opaque session, CSRF and logout/all. No production test login route.
- Chess.com archive/player/exact-game import, pasted single finished PGN, validated participant and selected side, private durable game library, resumable draft and server-derived original move/FEN.
- Publish (idempotency required), public link creation/revocation, accept, one legal move, reveal and owner tracking. One canonical attempt across link rotations; only already-associated recipients can see previous closed/revoked history. Actual games and answers remain hidden from preplay DTOs.
- Same-origin opt-in Next BFF and initial typed browser client. These don't replace the existing app store in this tranche.

## Local start (Docker)

Copy `backend/env.example` to `backend/.env` and fill random independent BFF/CSRF secrets, Google web OAuth credentials, and your provider User-Agent/contact. The Google OAuth client's redirect URI must be exactly `http://localhost:3000/api/v1/auth/google/callback`. Copy API proxy variables from root `.env.example` to frontend `.env.local`, with the **same BFF secret**. These must never use NEXT_PUBLIC_.

```sh
docker compose up --build
# in another terminal at repo root
npm ci
npm run dev
```

Development Compose runs migration before backend boot. For deployed environments run Alembic once in a separate migration job with a migration role, not on every app start. Use managed PostgreSQL with persistent disk, TLS/least-privilege and backups, independent staging and production OAuth credentials. Compose credentials and local HTTP are for local development only.

## Local start without Docker for API development

Install Python 3.12 and uv, and start a PostgreSQL 16 database. From `backend/`:

```sh
uv sync --locked
# export variables from your backend/.env into the shell first
uv run alembic upgrade head
uv run alembic check
uv run uvicorn app.main:application --factory --port 8000 --no-access-log
```

`GET /healthz` is liveness; `GET /readyz` requires the expected migration. All `/api/v1/*` endpoints require the server-held BFF secret; direct browser traffic must use Next's proxy. OAuth sign-in via the proxy starts at `/api/v1/auth/google/start?next=/games`. Existing page login/store integration is next, so signing in here alone does not make the legacy UI authenticated.

## Verification

Run tests against a **disposable PostgreSQL database**, not production (the tests persist synthetic users and challenges).

```sh
export SAMEMOVE_DATABASE_URL=postgresql+asyncpg://.../samemove_test
uv run alembic upgrade head
uv run pytest -q
uv run alembic check
```

Tests stub Google's external exchange and Chess.com HTTP responses, exercise real database transactions and real FastAPI HTTP handlers, and verify OAuth flow replay, CSRF, origin/BFF checks, game isolation, import/publish deduplication, no preplay solution, simultaneous legal moves through the same share, unique event, rotation and close, and identity persistence. No external real Google credential test or mobile test has been performed.

## Remaining before beta
- Wire the existing frontend store and routes to V1 (including auth return path, server draft and real games). No dual writes.
- Add Lichess fetch, complete game pagination/draft deletion/workspace controls, profile and OpenAPI coverage, provider retry/limit/cache handling, and validate live provider access.
- Add friends/blocks, groups and member approval/membership snapshots, direct/group shares, conversations/position threads/reactions, notifications reads, Responses/filter/read models and group cross-audience automatic association. Currently schema constrains shares to link only; a subsequent migration must extend it before enabling social features. Link discussions are not implemented yet.
- Add account reauthentication/deletion, expiry cleanup, rate limits, authorization/locking across relationship changes, production monitoring and backup/restore. Verify real OAuth, browser/mobile and a complete two-user live link flow. Review python-chess licensing before distribution.
- Never route beta users to the legacy demo accidentally. Use a staging hostname and cut over only once parity and security tests pass.
