# Moment finder v2: optimize for human decisions

## Product objective

A large Stockfish gap means a mistake might be expensive; it does not mean the
right move is difficult or worth sending to friends. Prefer an empty result to
filler. The manual picker remains available for any legal position.

This change is isolated to moment detection/ranking. The existing game ratings,
challenge grading, line adjudication, API shape, background concurrency budget
and search node limits are unchanged.

## Algorithm

1. Stockfish still runs a bounded two-line quick scan of the owner's moves
   (12k nodes on the backend). It also scores the actual played move at the same
   root when needed. The browser uses existing quick game and MultiPV evidence,
   preferring a same-root score for the played move whenever available.
2. Apply a deterministic, local human-choice proxy to the solution, including
   when the actual player missed it:
   - **Reject:** only legal move; straightforward takeback; safe material grab;
     material-neutral trade; safe queen promotion; narrow king escape; obvious
     rook/queen evacuation from the previous mover's cheaper attack.
   - **Keep exceptions:** materially comparable recapture options, a checking
     capture that forks a valuable piece, and exchanges that demonstrably remove
     a defender. The latter is tested by locally simulating up to two affordable
     same-square replies and checking that a previously defended target can
     now be won. This stops the policy from turning into a blanket capture ban.
   - **Promote:** a material offer backed by Stockfish, quiet moves, longer
     mating combinations and moves where an attractive material grab is a
     substantially worse alternative. Common mate-in-ones remain eligible at
     reduced priority. A small engine gap alone is not enough.
   - Use bounded legal static-exchange estimates at one square (six capture
     plies; cheapest legal attacker; may decline the exchange). It handles pins,
     en passant, promotions and revealed attackers but is **not** a global
     tactical search or a calibrated human move probability.
3. Use the same policy on the backend's confirmation pass (120k nodes). Spend
   up to six confirmations on different tactical episodes first, then fall back
   to nearby candidates if space remains. Return at most three positions, at
   least four plies apart. The browser mirrors the quality gates and episode
   deduplication; its existing on-selection deeper check still applies.
4. Bump the stored recommendation version to 2. Old recommendations are
   excluded immediately after deploy; the existing background worker refreshes
   its normal recent-game window. Older games remain manually shareable.
   No new migration or changes to stored challenges.

## Why not deploy Maia today?

[Maia](https://github.com/CSSLab/maia-chess) and
[Maia-2](https://github.com/CSSLab/maia2) learn how humans play, which is a
different objective from Stockfish. Maia-2's official code and released rapid/
blitz weights are MIT-licensed and it supports CPU inference. The newer
[Maia-3](https://github.com/CSSLab/maia3) uses AGPL-3.0 for code and weights
(check license implications before any deployment). Maia-2 is the better
initial experiment for this project, not a verified performance winner.

A useful eventual score is the probability mass on near-best moves (e.g. loss
<5 win-chance points), plus the expected regret of credible alternatives. A
move that 90% of similarly skilled people choose is probably boring even if
the Stockfish gap is enormous; a quiet move fewer people find, with a plausible
wrong alternative, is much more likely to be worth sharing. Those probabilities
are population-model estimates, not individual predictions. Avoid hard thresholds
until calibrated with consented human labels at different skill levels.

The default path doesn't need PyTorch, model weights, a GPU, external API or
extra Stockfish searches. Adding an unmeasured second engine to Railway and
the browser's WASM pipeline would undermine the latency goal. Instead, the
isolated benchmark provides an **optional** --maia-elo experiment using
Maia-2 on the bundled CC0 Lichess positions. It loads the model once, reports
its policy on Stockfish choices and times inference separately. It does not
alter production recommendations; install Maia-2 in a separate Python 3.12
experiment environment first. The optional model was not installed or executed
in this change. Any future deployment should use cached/batched inference only
on a bounded shortlisted set and fall back to this ranker without blocking users.

## Reproduction and results

Local run with pinned Stockfish 19, one thread, 16 MB hash, December 22, 2026:

    cd backend
    STOCKFISH_TEST_PATH=/path/to/stockfish uv run pytest -q tests/test_moment_quality.py tests/test_moments.py -k 'not background'
    uv run python scripts/benchmark-moment-quality.py --engine /path/to/stockfish --baseline-ref b884bc15983c3fbf72c5c249da78b7400af429c0 --details
    # Optional Maia experiment (in separate env with dependencies installed):
    python scripts/benchmark-moment-quality.py --engine /path/to/stockfish --maia-elo 1500 --details

On the same 105 bundled Lichess editorial puzzle positions and identical
120k-node Stockfish evidence, the v1 ranker selected 35, v2 selected 46.
V2 recovered 16 additional positions (many material offers or tempting quiet
tactics) and rejected five previously selected positions. The local ranking
median was 0.186 ms and p95 0.575 ms, compared with 129.07 ms median and
180.0 ms p95 for the engine evidence. This is a positive-set survival check,
not a measured precision/recall score on ordinary user games or a production
SLA. The fixture suite separately tests 16 shared decision cases.

A few end-to-end native engine comparisons (one run each, seconds; indicative):

| Test game | v1 | v2 | Result |
| --- | ---: | ---: | --- |
| Synthetic queen takeback | 1.070 | 0.498 | v1 recommended cxd5; v2 returned none |
| Checking knight fork | 0.713 | 0.480 | Both retained Nxd7+ |
| Removal of defender | 0.622 | 0.569 | v1 suggested the cleanup Bxe4; v2 chose the setup Nxc6 |
| Opera Game | 1.054 | 1.032 | v1 final Rd8#; v2 Qb8+ and Rd1 tactical ideas |

The browser policy has a shared fixture suite and the backend has real
Stockfish tests. Production CPU/RAM demand, diverse ordinary games, user ratings,
and actual human response distributions should be measured before tuning the
policy further. There is still a deliberate risk of false negatives (for
example an unusual defensive trade or difficult hanging-piece capture).
