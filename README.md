# SameMove

One move. No takebacks. Import a finished chess game, pick a position, send it to friends, and see what they would have played. After they lock in a move, both sides see the original move, the engine's best move with a short best line, and the rest of the real game.

## Product

The app has four tabs plus a profile avatar in the top bar:

- **Inbox**: personal and group chats. Positions you were sent show up as cards; "Your turn" filters to positions waiting for your move.
- **Send**: import games from Chess.com, Lichess, a game link or a PGN, pick a position, and send it to friends, groups or a share link (WhatsApp works well).
- **Results**: every position you sent, who played what, how many matched your move, and who found the engine's best move.
- **Friends**: search players, friend requests and groups.

Wording: a **position** is what you send; a **move** is what friends play.

## Architecture

| Part | Stack | Hosted on |
| --- | --- | --- |
| Frontend | Next.js 16, React 19, Tailwind 3, Stockfish (WASM, in the browser) | Vercel |
| API | FastAPI, SQLAlchemy (async), Alembic, PostgreSQL 16 | Railway |
| Auth | Google OAuth (authorization code + PKCE) with opaque HttpOnly sessions | API |
| Push | Web Push (VAPID), per device | API |

The browser only talks to the Next.js app. Requests to `/api/v1/*` are proxied server-side to the FastAPI backend with a shared secret, so the backend is never called directly from the browser. Production builds set `NEXT_PUBLIC_SAMEMOVE_V1=1`; `src/lib/api/compat.ts` is the client for that API.

Production deploys from `main`: Vercel builds the frontend and Railway builds `backend/` (pre-deploy runs `alembic upgrade head`, health check `/readyz`).

## Run locally

Requirements: Node 22.13+ (`.nvmrc`), Python 3.12 with [uv](https://docs.astral.sh/uv/), PostgreSQL 16 (or Docker).

1. Copy `.env.example` to `.env.local` and `backend/env.example` to `backend/.env`, then fill them in. See [backend/README.md](backend/README.md) for every variable, Google OAuth setup and secrets.
2. Start the API and database, then the frontend:

```sh
docker compose up --build        # API + Postgres
npm ci
npm run dev                      # http://localhost:3000
```

Without Docker, run the API from `backend/`:

```sh
uv sync --locked
uv run --locked alembic upgrade head
uv run --locked uvicorn app.main:application --factory --port 8000 --no-access-log
```

## Checks

```sh
npm run typecheck
npm run lint
npm test
NEXT_PUBLIC_SAMEMOVE_V1=1 npm run build

cd backend
uv run --locked alembic upgrade head   # disposable database only
uv run --locked pytest -q
```

`bash scripts/v1-browser-smoke.sh` runs the Playwright end-to-end suite (desktop sender, phone-sized recipient) against a local API and a disposable database. CI runs all of the above on every push (`.github/workflows/`).

## Docs

- [backend/README.md](backend/README.md): environment variables, deployment, rate limits and release checklist.
- [docs/backend-v1-spec.md](docs/backend-v1-spec.md): the original V1 product and API contract.
- [docs/abuse-reports.md](docs/abuse-reports.md): handling reports.

## Legacy demo

Before V1, SameMove ran as a self-contained demo with username-only sign-in and SQLite or Vercel Blob storage. That code is still in the repo (`server/`, `src/lib/server/`, `scripts/demo*.mjs`) and is used by a separate demo deployment. It is never enabled in V1 builds.

```sh
npm run demo                     # local demo with real Chess.com imports, http://localhost:3000
npm run demo:smoke -- hikaru     # end-to-end smoke test against a running demo
```

Username-only demo sign-in allows impersonation; never expose a demo instance publicly.
