# SameMove V1 backend

FastAPI + PostgreSQL, with a Next.js same-origin BFF. The legacy demo remains isolated; no migration of demo identities or demo data is attempted. See [the product/backend contract](../docs/backend-v1-spec.md).

## Local setup

Use Node 22.13+ or 24, Python 3.12 + uv, PostgreSQL 16. Copy `backend/env.example` to `backend/.env` and root `.env.example` to `.env.local`. Set `NEXT_PUBLIC_SAMEMOVE_V1=1`, configure the local API URL, and set matching BFF secrets. Generate two independent random secrets with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Configure Google web application credentials and a provider User-Agent identifying SameMove with your contact. The local Google redirect URI is exactly `http://localhost:3000/api/v1/auth/google/callback`.

```sh
docker compose up --build
# separate terminal in the repository root
npm ci
npm run dev
```

Without Docker: start a disposable Postgres database and export the backend environment, then run these commands from backend/:
```sh
uv sync --locked
uv run --locked alembic upgrade head
uv run --locked uvicorn app.main:application --factory --port 8000 --no-access-log
```

## Railway and Vercel (no deployment performed)

1. Create a Railway project with a managed PostgreSQL service and a backend service linked to this repository/branch. Set backend root directory to `/backend`, config file to `/backend/railway.toml` if the service does not detect it automatically. Use the Dockerfile; Railway pre-deploy runs `alembic upgrade head`; use `/readyz` for health checks. The container listens on Railway's injected PORT. Generate a public HTTPS backend domain for Vercel.
2. Create the Vercel frontend project from the same branch, root directory of the repository, Next.js preset, Node 24. Set the final HTTPS public frontend origin, without a trailing slash, in both services. Use one stable testing/production domain; OAuth does not support arbitrary preview domains.
3. Set the following variables in the respective dashboards (do not commit secrets):

| Railway backend | Value |
| --- | --- |
| SAMEMOVE_ENVIRONMENT | production |
| SAMEMOVE_DATABASE_URL | ${{Postgres.DATABASE_URL}} (adjust service name) |
| SAMEMOVE_PUBLIC_ORIGIN | https://your-frontend-domain |
| SAMEMOVE_BFF_SECRET | random secret, identical on Vercel |
| SAMEMOVE_CSRF_SECRET | separate random secret |
| SAMEMOVE_GOOGLE_CLIENT_ID | Google web OAuth client ID |
| SAMEMOVE_GOOGLE_CLIENT_SECRET | Google web OAuth client secret |
| SAMEMOVE_PROVIDER_USER_AGENT | SameMove plus real contact |

| Vercel frontend | Value |
| --- | --- |
| NEXT_PUBLIC_SAMEMOVE_V1 | 1 (build-time switch) |
| NEXT_PUBLIC_APP_URL | https://your-frontend-domain |
| SAMEMOVE_PUBLIC_ORIGIN | same frontend origin |
| SAMEMOVE_API_ORIGIN | https://your-railway-backend-domain |
| SAMEMOVE_BFF_SECRET | same secret as Railway |

Do not enable legacy demo, SQLite or Blob flags on this V1 project. The browser only calls the Next.js BFF; the backend refuses API requests without its secret. Public health endpoints disclose only readiness. Configure Google OAuth consent screen for the intended audience and register `https://your-frontend-domain/api/v1/auth/google/callback`. For testing consent mode, add the actual Google test accounts.

4. Confirm health/readiness after migration; configure managed database backups and a daily Railway maintenance job `python -m app.maintenance` using the same image and environment. The maintenance command removes expired auth flows, sessions, idempotency records and rate counters, never games or responses. Use platform logging/alerting without logging cookies, OAuth codes, private PGN or link IDs. Review python-chess licensing before distribution.

## Acceptance test

```sh
# disposable database only; synthetic users and positions are persisted
uv run --locked alembic upgrade head
uv run --locked alembic check
uv run --locked pytest -q
# frontend
npm test
npm run lint
npm run typecheck
NEXT_PUBLIC_SAMEMOVE_V1=1 npm run build
```

After credentials/domain setup: two independent Google accounts, finish onboarding, enter an actual Chess.com username, import an own completed game, select own turn, publish, send the external link through WhatsApp. Recipient signs in, sees position without the original move, makes one legal move, sees actual replay. Refresh and sign back in, verify response persists and sender sees it. Repeat via friend/group: group invitation from a member requires owner approval; no moves are shown to unplayed participants; same recipient only makes one canonical attempt. Test on real iOS/Android browsers.

## Implementation boundaries

The existing UI is wired to V1 when the build flag is enabled, using a scoped compatibility projection and social-action adapter. Core auth, game, draft, share, attempt and response endpoints are native typed routes. This is intentionally a small-beta architecture: projection sizes are bounded, not cursor-paginated throughout; graph mutations serialize through a PostgreSQL advisory transaction lock to avoid relationship races; rate limiting is shared for anonymous traffic and per authenticated session. No offline private-data caching, push/email notifications, verified ownership of chess accounts, or production-scale observability. The manifest provides home-screen metadata; install behavior depends on browser support. Real Google credentials, live provider access, backups/restore and physical device tests need deployment validation.
