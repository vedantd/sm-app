# Smart moments and social-first reveal

## Sender
- A saved Chess.com or Lichess username schedules the first background refresh.
  Existing linked accounts are eligible without a backfill migration. A refresh
  imports at most the latest three finished standard games for each provider.
  Provider participant checks and imported-game uniqueness are reused.
- One task in each Railway API process; PostgreSQL row claims with a ten-minute
  lease prevent two replicas from refreshing the same handle. Six-hour steady
  cadence for accounts active in the past seven days; hourly retry on errors.
  Twenty seconds minimum between claims. No DB transaction over network/engine
  work. Shutdown cancels the worker; its expired lease can be reclaimed.
- Native Stockfish (installed in the API Dockerfile), one thread/16 MB hash,
  12k-node quick pass, 120k-node confirmation of up to six candidates, max 160
  plies / 85 seconds per game, max three nonadjacent recommendations per game.
  Compare top two options and the actual move using mover-relative scores.
  Conservative labels; not a claim of exact optimality. Long games and quiet
  games still use the existing browser manual picker. No paid API/LLM.
- Results (including no result) are versioned and persisted in a game-scoped
  private cache. A handle change, hidden game, or account deletion prevents
  additional writes/exposure; no automatic unhide, no automatic challenge
  publication, no external notification blast. No recommendation in sharable
  payloads. Dismissal is persisted; generated challenges suppress that ply.
- Inbox shows one recommendation when no pending moves compete for attention.
  Send shows the three highest-ranked candidates among six recent scanned games
  with board, reason and question. Deep link selects exact owner-side ply.
  Cached games bypass redundant browser full-game scan; absent cache uses the
  original browser engine path. The user can always choose any legal own move,
  edit the question/note, and choose their audience as before.

## Receiver / result
- Immediately after the server-authorized attempt: same/different verdict,
  actual resulting boards with highlighted squares, authorized group moves,
  sender note, original replay and contextual reply / send-back actions.
  No engine is required. The existing detailed Stockfish analysis and practice
  board are available on demand beneath that shared experience.
- Sender Results also shows the two actual resulting boards and only performs
  position grading on request; live board engine can be enabled separately.
- Existing attempt uniqueness, spoiler visibility, chats and group rules remain
  the source of truth. No server-side grading of recipients' attempts.

## Operations
Migration `0009` is additive. Railway's existing pre-deploy migration runs it
before serving the new API; deploy backend before frontend when possible.
Frontend falls back to manual picking against an older API.
Docker installs Stockfish from the distro package. `SAMEMOVE_MOMENTS_ENABLED=false`
stops automatic refreshes (cached reads and manual creation still work).
`SAMEMOVE_MOMENTS_ENGINE_PATH` overrides the default binary for local use.
Default process worker is intended for the existing single API replica;
at larger scale move the loop to a dedicated worker and monitor backlog/CPU.
Test environment never starts background work automatically.

Tests use deterministic completed-game fixtures, native engine integration in
backend CI, real PostgreSQL, and separate signed-in browser contexts. Live
production provider calls and real OAuth are not exercised by these tests.
