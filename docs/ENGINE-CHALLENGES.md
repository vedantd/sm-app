# SameMove V2 — Prove your idea

Locked beta scope (alongside the existing Find the move challenge):

- Real imported game position, one canonical response per player across every share.
- Sender selects **Find the move** or **Prove your idea**; immutable once published.
- Sender can record an optional legal intended continuation (up to 12 half-moves) in addition to the actual game. Both are private until submission.
- Player commits one legal move at a time. Stockfish replies on the other side, up to three player moves (five half-moves unless an earlier terminal position). No evaluation, hints or undo after a committed turn. A player can stop and submit after any turn; a single played move is labeled move-only unless the line ended the game.
- Optional 240-character reasoning. Finish publishes an immutable response and emits the existing single activity event. Before finish, neither sender nor group members see progress moves or analysis. Group participants see their eligible group responses only after their own submission.
- Track supports People, Moves, Lines; show exact submitted continuation separate from actual game, intended line and generated engine analysis. Public Discover retains anonymous first-move aggregates; private response identities and lines remain access-controlled.
- Post-reveal local engine practice is separate, never mutates the canonical response.
- Deliberately deferred: opponent prediction, submitting multiple candidate moves, human-created variation branches and competitive scoring.

## Persistence

Migration 0013 is additive. Existing drafts/challenges default to `move`, old attempts keep nullable line fields.

- `line_progress(challenge_id, respondent_id)`: one in-progress response, canonical regardless of link/direct/group; replay legal moves from the shared FEN. It includes internal per-move assessments; never use the ORM object directly as a public DTO. `updated_at` records the last turn; indexed by `respondent_id` for account deletion.
- `challenge_engine_nodes(challenge_id, fen)`: the canonical engine defense from a position (best move, White-relative score and mate distance). Stored once and never rewritten; reused whatever profile produced it, so a published challenge keeps its historical defenses across engine upgrades.
- `challenge_move_evals(challenge_id, fen, uci, profile_id)`: mover-relative score and mate distance of a move searched from the root position `fen`; at most one `best` row per root and profile (partial unique index).
- `engine_profiles`: engine id (UCI `id name`), search settings (nodes, time, threads, hash, MultiPV) and grading version. Nodes, move evaluations, graded moves (`profile`, `v`) and `attempts.engine_profile_id` all record their profile. Migration 0014 assigns existing rows to a `pre-0014 (unpinned)` legacy profile.
- `attempts.played_line`, `line_complete`, `reasoning`: immutable final evidence, persisted in the same transaction as delivery associations, activity, and deletion of the in-progress row.

All engine caches are first-writer-wins: `INSERT ... ON CONFLICT DO NOTHING`, then read back. Racing responders, tabs and processes always see the same defense and grade inputs, independently of the global write lock.

### Progress lifecycle

Unfinished progress on a playable challenge is never expired or deleted: removing it would allow a restart, which amounts to a takeback or a second attempt. It is deleted only when play is permanently impossible: `close` deletes it in the same transaction, and a maintenance loop (every 10 minutes, batches of 500) deletes progress whose challenge is closed or expired. No code path reopens a closed or expired challenge. Revoking a share keeps progress, since play can resume through another active share. Account deletion cascades.

Authenticated, accepted and currently active/eligible share required. Original access controls and blocking apply. Closing a challenge/revoking a share prevents further play through it; existing finalized responses remain visible to eligible recipients. Progress can resume using another active eligible share to the same challenge. The classic single-move endpoint rejects new engine-challenge attempts.

## API

- GET `/shares/{sid}/line`: current board + played move notation, role, target, ready flag; no scores. Finished marker for completed response.
- POST `/shares/{sid}/line` with `{step, uci}`: 0-based player move index; validates against server replay; computes or retrieves defensive reply, commits atomically. Same step/move retries return latest progress; conflicting stale turns return 409.
- POST `/shares/{sid}/line/finish` with `{step, reasoning}`: number of played human moves and optional note; validates progress, atomically publishes. Retrying returns original response. Reuses V1 reveal schema, with optional line data and intended variation.
- GET `/bootstrap` includes `features.engineChallenges`: the flag combined with engine health. The frontend hides "Prove your idea" when false; the server enforces it regardless.
- No new unauthenticated engine endpoints. Explicit BFF allowlist.

Errors: `ENGINE_BUSY` (503, `Retry-After: 5`) when the engine budget is full; `ENGINE_UNAVAILABLE` (503, `Retry-After`) when a turn needs a search and the engine is down or a search fails; `FEATURE_DISABLED` (409) when creating or drafting an engine challenge while the flag is off (`ENGINE_UNAVAILABLE` while the engine is down). Fully cached turns and finishing keep working while the engine is down. The flag only affects new engine challenges: turns on already published ones depend on engine health alone, so switching the flag off never strands a challenge in progress.

## Turn flow

1. Lock (global write lock + challenge row), re-check access, settle retries/stale steps.
2. Work out which searches are missing under the current profile. If none, apply the turn.
3. Otherwise roll back (releasing both locks and the pooled connection), take an interactive budget slot and search with no database access.
4. Re-run `actor()` and `line_context()` under lock: session, blocking, group membership, acceptance, active share, finished attempt and unchanged progress. Any change saves nothing (401 / 404 / 409 / 410, or `{"finished": true}`).
5. Insert results first-writer-wins, read back canonical rows, grade and save.

## Evaluation

Bounded native Stockfish search: `SAMEMOVE_LINE_NODES` (100k) nodes and `SAMEMOVE_LINE_MOVE_SECONDS` (1.5 s) per search, `SAMEMOVE_LINE_TURN_TIMEOUT` (10 s) per turn. A turn needs up to three searches, all cached per challenge:

- **Same-root grading.** From the position before the move: one search for the best move and its score, and, if the player chose something else, a second search restricted to the played move (`searchmoves`), with the same profile and limits. The two scores come from the same root, so search-depth artifacts between different positions no longer affect grades. A move is graded only against the best row of the same profile; when a cached best row came from an older profile, a fresh same-profile pair is computed for grading while the stored defense is reused unchanged.
- **Defense.** One search from the position after the move, stored once as the canonical reply.

Grading (grading version 2, mover-relative; `mate` > 0 means the mover mates in N, < 0 means the mover is mated in N):

- A forced mate was available: keeping a mate at most 1 move slower is strong, any slower mate is an inaccuracy, losing the mate is a mistake.
- Allowing a forced mate from a non-mate position is a mistake; finding a mate the search missed is strong.
- Already lost (best defense mated in N, played mated in M): strong if N − M ≤ 1; inaccuracy if N − M ≤ 3 and M ≥ N/2; otherwise a mistake. Escaping the mate in the search is strong.
- Otherwise the win-chance curve on the two centipawn scores: loss ≤ 4 strong, ≤ 12 inaccuracy, else mistake. Playing the engine's own best move is always strong.

Scores are finite-search estimates, not proofs, and "sound" means preserving the available advantage across the **tested** defensive line, not all possible defenses.

## Engine pin, health and budget

- **Pin.** `backend/scripts/install-stockfish.sh` installs the official `sf_19` universal build (runtime CPU dispatch, glibc ≥ 2.35) with a committed sha256, in the Docker image and both CI workflows. It installs `/usr/local/bin/stockfish` (the default `SAMEMOVE_MOMENTS_ENGINE_PATH`), symlinked from `/usr/games/stockfish`. Every engine start checks the UCI `id name` starts with `SAMEMOVE_ENGINE_EXPECTED_ID` (default `Stockfish 19`). Changing the pin creates a new profile; existing defenses stay as stored.
- **Capability check** at startup and on re-check: pinned id, `Threads`/`Hash`/`MultiPV` options, a 2-line MultiPV search with legal moves, and `searchmoves` honoured. Success registers the current profile. If the check fails at a cold start, the latest stored profile with the same search settings, grading version and pinned id is recovered, so fully cached turns stay playable until the engine comes back.
- **Health.** Each search (turns and moment scans) reports its outcome. Three failures in a row, or any version mismatch, mark the engine unavailable; a maintenance loop re-checks with backoff from 30 s to 5 min and restores it on success. Each search runs in its own process, which is always killed and reaped afterwards, including on timeout or client disconnect.
- **Budget.** One in-process `EngineBudget` per API process (one uvicorn process per Railway instance) shared by interactive turns and background moment scans: `SAMEMOVE_ENGINE_SLOTS` (3) total, of which `SAMEMOVE_ENGINE_BACKGROUND_SLOTS` (1, must be lower) for scans. Interactive turns never queue; background scans wait and are skipped while the engine is down. `SAMEMOVE_ENGINE_BACKGROUND_SLOTS=0` switches background scans off: nothing is claimed or queued. `SAMEMOVE_ENGINE_THREADS` (1) and `SAMEMOVE_ENGINE_HASH_MB` (16) apply to every process, `SAMEMOVE_MOMENT_SCAN_TIMEOUT` (85 s) to scans. `SAMEMOVE_ENGINE_CHALLENGES_ENABLED=false` turns creation of engine challenges off.
- Measured cost on an 8-core Apple M-series laptop: about 240 ms to start a process (network load) and 350 ms per 100k-node search, so an uncached turn uses roughly 1.3 s of one core. Measure on Railway hardware before raising slots.

## Rollout

Migration 0014 is additive and runs in the Railway pre-deploy step. Deploy backend before frontend; the frontend treats a missing `features` field as enabled. Use separate staging DB for branch previews if testing live; do not run schema downgrade on production data.

## Verification

- `tests/test_line_challenges.py`: real Stockfish same-root grading and cached replay without an engine, privacy until finish, resume across shares, conflicting first moves, group reveal, idempotent immutable result.
- `tests/test_engine_hardening.py`: grading table (including lost mate positions), budget, capability check and pin, process kill on cancel, crash/hang/missing-binary recovery and server-side gating, concurrent identical/conflicting turns, racing players and lock-free cache inserts, permission changes during a search (revoke, close, block, group departure, sign-out, account deletion, finish in another tab), snapshot-consistent reads, progress lifecycle, profile recording with historical defenses, flag-off play of published challenges, cold-start profile recovery, zero background slots, simulated mixed load.
- `tests/test_engine_benchmark.py` (`pytest -m benchmark -s`): real-Stockfish mixed load (players, background scans, ordinary reads/writes). Reports turn, search, read and write latency, peak Stockfish processes, budget and pool usage. A reduced run is part of backend CI.
- Frontend tests: independent move/line grouping, partial and complete classification; Playwright sender/recipient loop with reload and Track views.
