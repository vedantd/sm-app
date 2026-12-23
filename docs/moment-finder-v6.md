# Moment Finder V6 — same-solution confirmation and tactical precision

This production-policy change follows the offline findings in [the holdout report](moment-finder-holdout.md). It retains the existing 12k/120k-node two-pass budget, six confirmation slots, bounded counterfactual probes, and zero-or-one suggestions per game. No Maia dependency, API change, or database migration. Browser quick suggestions use the same predicates and retain the root UCI move; deep verification reclassifies the result and updates its displayed label/prompt.

## Four fixes

1. **Same-solution deep confirmation (P0).** Independently qualified deep result must still recommend the identical UCI move; the tag can evolve. The confirmed tag, scores, reason, and rank replace the shallow values. A changed solution or a failed deep quality gate is rejected. This deliberately favors precision over recall even if two different tactical solutions may both work.
2. **Decisive tactical move exception (P0).** The prior shadow-tested rule admits an actual played best move above +400 cp only for nonroutine recognized tactics with the second-best score ≤ +100 and win-chance gap ≥35 points. It does not generally remove the ceiling for quiet moves or routine material grabs.
3. **Mating cleanup suppression (P1).** A short mate no longer overrides an ordinary major-material grab/recapture (local net gain ≥500 cp) or a routine safe queen promotion. Explicit tactical motifs and material sacrifices are distinguished before this suppression. Mate-in-two and mate-in-three remain possible recommendations; no global ban on captures.
4. **Bounded PV motifs (P1).** A skewer requires a checking slider with the king between it and a credible payoff, then a legal capture of a major piece, without a previously available profitable capture. Permit an additional checking setup in the first five PV plies. A capture-first intermezzo requires a profitable capture that attacks the queen, the queen moving, and a legal profitable delayed capture that was available before the intermediate move. An abbreviated two-ply shallow line can receive an existing confirmation slot if it meets narrow queen-tempo and delayed-capture criteria, but only a fully demonstrated deep payoff can be recommended. A principal variation is evidence of a motif, not proof against every defense.

Scan version advances from 5 to 6. Existing version-priority rescan and dismissal carry-forward behavior applies. The old recommendations are hidden until V6 rescans finish, as designed. No changes to production or live data are made by opening this PR.

## Regression coverage

Shared Python/TypeScript scored fixtures include decisive quiet forks with a large gap, a winning alternative that must reject, a rook skewer with a forced exchange, a two-rook skewer, a capture-first queen-tempo intermezzo, missing continuation evidence, free-queen mating cleanup, capture-promotion cleanup, a real mating rook sacrifice, and same-solution label drift. Additional tests require deep evidence for a provisional intermezzo and reject changed solutions. The earlier real-game exchange-sacrifice regression remains in the test suite.

The engine still may miss some tactics when a shallow search cannot provide enough evidence: this is not exhaustive skewer detection and is not intended to discover all intermezzi. No independent human precision labels were collected in this iteration.

## Final matched-data replay

Replayed final V6 against all 671 games from the previous independent benchmark with native Stockfish 19. Every scan succeeded; no quota was added. Same positions and archived game IDs, not a new independent human-labeled sample.

| Dataset | Games | V5 games selected | V6 games selected |
|---|---:|---:|---:|
| Lichess 800–1200 | 400 | 58 (14.5%) | 61 (15.25%) |
| Lichess 1400–1800 | 200 | 35 (17.5%) | 38 (19%) |
| Chess.com clustered 800–1200 | 41 | 5 | 5 (one different move) |
| Community source games | 30 | 18 (11 exact target moves) | 22 (14 exact target moves) |

The 600-game holdout added nine games, removed three, and replaced the selected position in two. Two prior tag-drift losses now surface (1188-rated Rce8 and 837-rated Re1+). The 1005 Rxe8+ and 1176 Rxd7 cleanup cases disappear; 1158 dxe1=Q+ and 830 Qxe8+ are replaced by different positions. The remaining removal (935-rated Nxd6+) is intentional: quick Nf6+ and deep Nxd6+ are different root solutions. New skewers include [986 Elo Ra8+](https://lichess.org/Ptsjassm) and [1169 Elo Rf7+](https://lichess.org/QAGj8b2g). All 11 previously recovered curated targets survive; newly recovered exact targets are [Bd5+ fork](https://lichess.org/training/0hRQk), [dxc3 intermezzo](https://lichess.org/training/0dF8H), and [Rcb3+ skewer](https://lichess.org/training/0fW8w). The intermezzo quick PV ends after Qg5, while the deep PV verifies dxc3 Qxc3 Qxb7. A different non-target moment was found in one additional curated source game.

The summary and changed-position traces are in backend/benchmarks/moment-v6; the 30 curated traces are included in full. Reproduce with benchmark-moment-games.py against the prior manifests / original source datasets, and summarize-moment-holdout.py. These metrics measure selection and known target recovery, not human-labeled precision. The Chess.com sample is still clustered around two players, and the curated source game movers are 1400–1800. The 07pCZ skewer remains below the existing shallow gap threshold and is not forced through.

Local verification: 166 frontend tests; 116 backend tests passed, 53 skipped (including DB integration tests not configured locally), one deselected; 79 of the backend tests exercise the focused moment engine suite with the actual Stockfish binary. Typecheck and lint pass (existing lint warnings). The number of engine search slots/nodes is unchanged; changing which candidates are admitted can change how many slots are used. Do not infer production/mobile latency from differing worker concurrency in the local experiment.
