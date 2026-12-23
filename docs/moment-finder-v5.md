# Moment finder V5: human time and conditional tactical payoff

This stacks on V4. Eligibility, the two Stockfish passes, one-highlight-per-game
limit and five-game Home cap are unchanged. Scanner version becomes 5; the
existing catch-up worker refreshes recent games. No database migration.

## Think-time evidence

Preserve clean replay PGNs for challenges. Request clocks in both Lichess import
paths; Chess.com PGNs already include them. The background worker passes the
fresh source PGN as optional metadata alongside the canonical replay; move
sequence and starting-position equality are verified before using any clocks.
A mismatched or missing clock record cannot affect the rank. Fresh source
metadata matters for older Lichess records previously downloaded without clocks.

For simple 180+2, 300+0, etc. controls, infer a player's time spent from the
previous clock of the **same color**:

`think_seconds = previous_clock + increment - current_clock`

The first observed clock, clock gaps, implausible clock increases, bullet,
correspondence/staged controls, and time-scramble states are neutral. Minimum
five-second think, at least 15 seconds before, at least five after. A qualified
decision receives `min(8, max(0, (think/(previous+increment) - .10)*40))`
additional impact points, rounded to one decimal. No bonus changes eligibility
or confirms a move. Both quick shortlist priority and confirmed ranking include
the bonus. The browser computes the same local PGN policy; the authenticated
game detail DTO can include a bounded aligned ranking array for clean replay
PGNs, never raw comments or clock times. Existing provider records can backfill
their raw PGN and its hash when a fresh verified import adds clocks to an
identical canonical replay. The canonical replay and challenges stay unchanged.
Until that refresh, old records without clocks remain neutral.

## Conditional payoff

After **both** ordinary engine passes, at most two independently confirmed
sacrifices receive a small extra probe: 24k nodes, engine time cap 0.5 seconds
each, skipped if the existing scan deadline is too close. Prefer the actual
reply if it legally captures the offered piece; else choose the highest positive
local exchange-gain legal acceptance (at least 100 cp), and never re-search a
reply that the confirmed best-defense PV already contains.

Evaluate the position **after** that reply, from the original mover's POV.
A short conditional mate where the root is not already a forced mate earns
10 points; a 20-point or larger improvement in the existing win-chance proxy
earns eight. The owner explanation distinctly says **if the opponent accepts**,
not that the root move forces mate. No probe can admit rejected candidates,
override Stockfish soundness, or add another recommendation. Cases without
credible acceptance retain ordinary ranking. Browser fallback does not run
extra counterfactual searches; its eligibility and clock policy remain shared,
and the server is authoritative when a confirmed recommendation is available.

## Verification

Shared clock fixtures cover correct side/increment, missing clocks, implausible
clock data, unsupported controls, and low remaining time. Real-game regression
uses 24...Rxe5: the raw PGN gives a +6.1 clock bonus; 25...Bxe5+ gets none.
A bounded Stockfish search verifies that accepting via 25.dxe5 allows mate in
three. Tests cover branch selection, search cap/deadline, unchanged routine
filters, aligned owner-only metadata and the existing Lichess provider contract.

This is still not a generalized counterfactual search of arbitrary opponent
replies, a calibrated human difficulty metric, or a Maia reranker. A larger
rating-banded, human-labeled benchmark is required before changing the
eligibility thresholds.

### Small real-game comparison

On the same 20 recent completed personal games used for V4, both V4 and V5
selected three games and the same three positions. The 24...Rxe5 impact rose
from 111 to 127.1 (+6.1 clock, +10 conditional payoff). This is a useful
no-filler sanity check, not a population-level precision or latency benchmark.
