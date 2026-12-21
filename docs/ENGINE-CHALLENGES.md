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

- `line_progress(challenge_id, respondent_id)`: one in-progress response, canonical regardless of link/direct/group; replay legal moves from the shared FEN. It includes internal per-move assessments; never use the ORM object directly as a public DTO.
- `challenge_engine_nodes(challenge_id, fen)`: cached Stockfish best move and White-relative score. Identical FEN in the same challenge yields the same cached defense even across sessions and channels.
- `attempts.played_line`, `line_complete`, `reasoning`: immutable final evidence, persisted in the same transaction as delivery associations, activity, and deletion of the in-progress row.

Authenticated, accepted and currently active/eligible share required. Original access controls and blocking apply. Closing a challenge/revoking a share prevents further play through it; existing finalized responses remain visible to eligible recipients. Progress can resume using another active eligible share to the same challenge. The classic single-move endpoint rejects new engine-challenge attempts.

## API

- GET `/shares/{sid}/line`: current board + played move notation, role, target, ready flag; no scores. Finished marker for completed response.
- POST `/shares/{sid}/line` with `{step, uci}`: 0-based player move index; validates against server replay; computes or retrieves defensive reply, commits atomically. Same step/move retries return latest progress; conflicting stale turns return 409.
- POST `/shares/{sid}/line/finish` with `{step, reasoning}`: number of played human moves and optional note; validates progress, atomically publishes. Retrying returns original response. Reuses V1 reveal schema, with optional line data and intended variation.
- No new unauthenticated engine endpoints. Explicit BFF allowlist. Native engine binary already included in backend Docker image.

## Evaluation

Bounded native Stockfish search (100k nodes and 1.5s per node, eight-second overall turn timeout). Compare mover-relative estimated outcome of the best move and the chosen move; approximate chance difference thresholds classify strong, inaccuracy, mistake. The same position is evaluated only once per challenge, reused for later responders. A different first move can be strong without matching the preferred PV. Scores are finite-search estimates, not proofs, and "sound" means preserving the available advantage across the **tested** defensive line, not all possible defenses.

Requests serialize under the existing canonical challenge lock, preserving deduplication and deterministic cached replies. Three concurrent engine requests per process max, existing total admission limit, account quota and bounded search. CPU budget should be measured on deployed Railway hardware before raising limits. For larger scale, use finer-grain per-user and per-node locks plus a dedicated engine service; the current design prioritizes beta simplicity.

## Rollout

Run 0013 using the existing Railway pre-deploy migration step. Deploy backend before frontend; the additive defaults retain V1 endpoints. Use separate staging DB for branch previews if testing live; do not run schema downgrade on production data. Verify Stockfish is present (`SAMEMOVE_MOMENTS_ENGINE_PATH`, default `/usr/games/stockfish`).

## Verification

Backend tests: real Stockfish against multiple candidate moves, move quality, terminal state, cached replies, concurrent competing turns, resume across shares, partial submission, privacy until finish, group reveal, idempotent immutable result. Frontend tests: independent move/line grouping, partial and complete classification; new Playwright sender/recipient loop with reload and Track views.
