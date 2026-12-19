# SameMove (frontend mock)

Mobile-first Next.js demo of the SameMove challenge flow. All data and auth are mocked — no NestJS, Chess.com, or Lichess APIs.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The home screen is the **Screen map** from the mobile prototype; tap any chip to jump into a flow.

## Screens covered

### 01 — Play Maya’s challenge

| Screen | Route |
|--------|--------|
| Invitation | `/c/maya32` |
| Sign in | `/sign-in` |
| Username | `/username` |
| Play a move | `/play/maya32` |
| Reveal | `/reveal/maya32` |
| Game ending / Leo’s line | `/ending/maya32`, `/ending/maya32?line=leo` |

### 02 — Send one back

| Screen | Route |
|--------|--------|
| Find games | `/create/find` |
| Paste PGN | `/create/pgn` |
| Games list | `/games` |
| Pick a moment | `/create/moment/nightowl` |
| Question | `/create/question` |
| Share link (+ sheet) | `/create/share` |
| Inbox | `/inbox` |
| Replies | `/inbox/inbox-risk` |
| Profile / Lichess | `/profile`, `/profile/lichess` |

## Stack

- Next.js App Router + TypeScript + Tailwind
- `chess.js` for legal moves on the interactive board
- `localStorage` for mock session, attempts, and created challenges

## Design

Visual language follows the SameMove mobile prototype: lime / violet / cream neo-brutal phone UI, Fraunces + Syne + IBM Plex Mono, cartoon rook marks.

## Notes

- Backend is out of scope; “Continue with Google” and Chess.com/Lichess lookups are mocked.
- One locked move per challenge is stored locally; revisiting play redirects to reveal.
