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

## Railway and Vercel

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

## Challenge-first sharing (migration 0015)

- The default invite is an **unlisted link**, not a public profile post. An optional named link scopes responses to an existing external community; its label is creator-only and anyone who gets the URL can still play. Participants see their link audience’s moves only after submitting.
- Publishing creates a separate public link for Discover and the creator profile, optionally filed under a public collection. Only a first attempt submitted through a listed public link contributes to public counts. Public participants see aggregate community moves after play.
- Each account gets one canonical attempt across all links. Individual links can be disabled independently; old completed attempts remain in history. Removing a listing hides it from Discover without revoking existing URLs.
- Migration 0015 preserves existing URLs, distinguishes pre-pivot links from new unlisted links, and introduces the public-collection column. Deploy the backend with the migration before testing the new frontend; use a disposable database to validate upgrade/downgrade and never run synthetic tests against the beta database.
- Persistent groups, messaging and friend routes are retained for legacy history but are not required for new challenge creation or participation.

## Implementation boundaries

The existing UI is wired to V1 when the build flag is enabled, using a scoped compatibility projection and social-action adapter. Core auth, game, draft, share, attempt and response endpoints are native typed routes. This is intentionally a small-beta architecture: the compatibility projection has bounded recent windows, with cursor-based game and response history; graph mutations serialize through a PostgreSQL advisory transaction lock to avoid relationship races; rate limits are per anonymous client network and per authenticated account. Per-device web push notifications are supported (VAPID keys in `env.example`); there is no email, offline private-data caching, verified ownership of chess accounts, or production-scale observability. The manifest provides home-screen metadata; install behavior depends on browser support. Real Google credentials, deployment-level backup/restore and physical device tests still need validation. Public Chess.com and Lichess imports have been smoke-tested against live provider APIs.

## Pre-production controls (migration 0003)

- One FastAPI process: defaults to 24 admitted API requests and at most 3 simultaneous imports; overload returns 503 with Retry-After. Per-account quotas persist across session rotation; unauthenticated and OAuth quotas use HMAC-hashed platform client networks (IPv6 /64). The Vercel BFF forwards only its platform-provided IP header, never a raw custom browser header. Locally without a trusted IP, anonymous requests share a fallback bucket. Limits are fixed-window and persist in Postgres; use one worker for the beta and reassess before horizontal scaling.
- Backend connection pool 5 + 5 overflow; 3-second acquisition, 5-second lock and 10-second SQL command limits. Provider calls release SQL transactions, and independent network/import bounds prevent stalled providers from blocking all app activity. Filtered BFF route list, bounded request body and URL, origin and CSRF validation, opaque sessions, generic errors and request correlation IDs.
- Polling uses a session- and route-bound conditional validator with a 30-second expiry window and a transactional projection-change clock. Unchanged polls skip the full projection. Writes still serialize short graph mutations with the existing advisory lock; reads use MVCC snapshots instead of that lock. This intentionally favors correctness for launch; the global revision invalidates other users' projections when anyone writes. Monitor projection latency and move to recipient-scoped revisions/paginated reads when data warrants it.
- Compound indexes cover owner history, delivered positions, activity, chats and rate-counter expiry. The Games and Responses pages expose cursor-based older history; old owner/game deep links and drafts remain reachable. The inbox remains a recent-window projection (up to 500 delivered items and 150 messages per conversation), not a full chat archive UI; old data stays in Postgres.
- Preserve one active response per user/position and idempotent publish across lost responses. Stale revision checks reject publishing an overwritten draft. No browser engine grading is sent to the server.
- Vercel production build fails closed if V1 environment is incomplete or demo flags are enabled. Set a WAF rule for the API path (e.g. per-IP 120 requests/minute, verify threshold for shared NATs) in the Vercel dashboard; rate limiting at the edge is extra protection before paying for a function invocation. Monitor public backend ingress and enable appropriate Railway limits/alerts. Disposable test credentials and browser session seeds are excluded from the deployed Docker image.
- SAMEMOVE_MAX_INFLIGHT and SAMEMOVE_MAX_IMPORTS may be tuned conservatively on Railway after measuring. Application quotas do not protect provider billing from distributed traffic by themselves; edge protection and usage alerts must be configured on the actual hosted project.

### Release gate

Run CI against PostgreSQL 16; bash scripts/v1-browser-smoke.sh starts a local backend, seeds synthetic identities via the database (never a production login endpoint), starts the Next app and runs an isolated Chromium desktop sender and phone-sized recipient. Use an empty disposable database and run npx playwright install chromium first. Never use the browser test script against your hosted database. The regular pytest suite exercises provider stubs, real database races and abuse controls; external-provider tests are independent and deliberately not required in CI to avoid hitting public APIs on every commit.

Before public release, confirm:
- Vercel HTTPS frontend URL and exact Google callback, real Google OAuth/consent audience configured, separate production secrets.
- Railway Postgres persistent database, regular backup schedule and one restore drill using a separate database; pre-deploy migration + readiness checks; no demo identities migrated.
- Vercel API rate-limit rule, Railway usage/CPU/memory/DB connection and error alerts, monitor API 429/503 and request correlation IDs, daily maintenance command. Avoid logging request bodies, cookies, OAuth codes, raw URLs/link IDs.
- Live Chess.com import using your username and Lichess import, mobile Safari and Chrome, WhatsApp handoff; creator and recipient test independently on real accounts.
- Have a simple report-review workflow for the private beta; review and act on reports using restricted database/operator access. No general-purpose admin web UI included.

### Live milestones and public reputation

`GET /api/v1/me/milestones` is owner-private and returns the five server-defined
milestones with capped current progress, target and earned state. The player
milestones are one and ten distinct game moments played; creator milestones are
one and five distinct game moments that received a visible reply, plus five
distinct responding players. Game ID and ply are the moment identity for this
purpose. Reply eligibility follows Results (including group membership snapshots,
revoked deliveries and blocks). Re-publishing the same moment does not advance
moment thresholds.

`GET /api/v1/public/profiles/{handle}` additionally exposes earned creator
achievement IDs, labels and descriptions only, based on current public listings
and active public-attributed attempts, not on private progress. These live
milestones may disappear after unlisting, closing, account deletion or opting
out. They are not permanent trophies or a spendable points ledger. No migration
or worker is required; the scope and threshold policy lives in
`app/achievements.py`.

### Beta activation and retention report (migration 0010)

The sender's Results can now show how many public-link visitors picked a move
before sign-in, alongside existing opens, sign-in starts and completed moves.
No move or visitor identifier is sent by the new event. The event is best-effort
and tab-deduplicated; counters are not unique-person counts.

After the Railway pre-deploy migration succeeds, run this in the backend service
shell (or a restricted operator shell with the backend database configuration):

```sh
python -m app.beta_metrics --days 7
```

The command uses a read-only consistent PostgreSQL snapshot and prints aggregate
JSON. It reports new named accounts, imports, prepared/shared positions, plays,
replies received, acknowledged response views, first-time respondent-to-creator
conversion, meaningful-account activity across two windows, and link opens by
channel. It is not a public API, a per-person analytics trail, or a new
background job. Today's UTC bucket is partial; deleted data is not reconstructed.
A created public link is a share intention, not proof of external delivery.
Historical pick counts begin only with migration 0010. No new secrets or
services are required.

For review, prioritize the actual loop: new account → import → select → share →
recipient picks → signs in → locks one move → sees reveal → sends their own
position back → original sender compares. Test both a non-friend external
recipient and accepted-friend/group recipients. Verify explicit destination
confirmation, no automatic public link or friendship, and no extra attempt from
a second channel. Check the operator report against known synthetic events in
a disposable database; do not seed test accounts on production.
