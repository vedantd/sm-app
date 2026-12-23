# Maia-2 offline experiment (V5, 300 completed games)

## Verdict

Maia provides promising **diagnostic** evidence, particularly for overly
obvious mating sequences. Do not yet ship the model or use it as a hard gate.
A small bounded additive reranker did not change a single within-game winner
in this sample: almost all suggested games have exactly one eligible episode.

## Dataset and procedure

- 300 completed rated Lichess standard games, from the first 8,000,000
  compressed bytes of the November 2026 public CC0 archive, sampled with seed
  20261222. 200 games where the chosen side is rated 800–1200 (100 blitz,
  100 rapid), 100 games rated 1400–1800 (50 blitz, 50 rapid). One side per
  game, no duplicate game IDs. This is a balanced prefix sample, not random
  across an entire month or representative of Chess.com users.
- Ran **unmodified production V5** with native Stockfish 19, one thread, 16 MB
  hash, 12k/120k node passes and existing counterfactual/clock policy. The
  offline wrapper observes quick and confirmed episode results. All 300
  scans succeeded. The V5 ranking and selected positions are frozen.
- Scored 50 selected positions, four distinct confirmed alternatives, 13
  highest-ranked quick candidates that failed confirmation/episode selection
  (near misses, not known negatives), and 48 seeded ordinary controls,
  balanced across bands/speeds. Human review has not yet been performed.
- Official Maia-2 0.11.0, CPU PyTorch 2.8.0, one inference thread, separate
  official rapid/blitz checkpoints verified using package SHA-256. Maia
  conditions on the active and opposing Lichess rating. All ratings below
  1100 share one model bucket; no direct conversion to Chess.com ratings.
- Freeze policy probabilities and engine evidence: unrestricted 120k-node
  MultiPV=3 root, then a 240k-node common restricted MultiPV search on the
  union of those three, actual move, and most probable Maia moves (up to ten
  moves, stop at ~90% probability coverage). Score losses against the best
  move in that restricted search using V5's win-chance proxy. Near-best
  means loss <5 points; bad means loss >=20. Unscored probability mass is
  unknown; bounds are stored rather than assigning it to blunders.
- Trial bonus (not calibrated): if covered mass >=80%, 12 * bad mass lower
  bound + 8 * (1 - near-best mass upper bound) - 8. Otherwise neutral.
  Trial only reorders already eligible episode representatives, never
  creates or removes eligibility.

## Actual results

| Rating band | V5 selected | Median Maia P(SF best) | Median near-best mass lower | Median bad mass lower |
|---|---:|---:|---:|---:|
| 800–1200 | 33/200 (16.5%) | 58.4% | 85.2% | 0.3% |
| 1400–1800 | 17/100 (17.0%) | 40.3% | 46.4% | 42.9% |
| All | 50/300 (16.7%) | 48.3% | 72.7% | 12.1% |

Controls (all ratings): ordinary median bad mass 0%, near-miss median bad
mass 0.9%. Median P(SF best) 29.8% ordinary vs 80.9% near misses.
The ordinary controls often have many good moves, so low probability of
the single best move does **not** automatically imply tactical difficulty.

24/50 selected were found-mate; median near-best mass for found mate was
90.5% (partly because the win-chance transform saturates in won positions).
15/50 selected positions had P(SF best) >=80% (13 low-band, two high).
Examples for review include 45...a1=Q in game wDJke3C2 (90.3%) and
22.Nf7 in r8vn6Dus (99.1%). These are model-flagged examples, not human labels.

Only three games had multiple confirmed episode representatives; the trial
reranker changed zero winners. A model penalty alone cannot suppress the
only candidate. Exploratory abstention sensitivity:
if exact best is actually played, the tag is foundMate/onlyMove/sacrifice,
P(SF best)>=85%, and bad mass upper bound <=20%, nine of 50 suggestions
would be flagged (eight low-band, one high-band). This would reduce density
to 41/300, but do **not** apply without blinded human labels.

## Inference and cost

115/115 positions scored; 114/115 had >=80% move probability coverage.
Warm, single-position Maia inference: median 28 ms, p95 58 ms, on this
machine, with limited concurrent offline Stockfish work. Two model files
267 MiB each; cached model loads were roughly 0.7–1.4 s, not a production
memory/cost benchmark. Offline additional root scoring median 439 ms;
do not add that to the synchronous production path. No Maia inference in
browser WASM, no model/service dependency changes.

## Reproduce / review

Install the backend's existing dependencies as usual. The sample script
requires python-chess and zstandard. The Maia policy script additionally
requires the official Maia-2 package (0.11.0) and CPU PyTorch 2.8 in an
isolated environment; the official checkpoint loader verifies files.

From backend:
```sh
python scripts/sample-moment-games.py --out /tmp/moment-games.json
python scripts/benchmark-moment-games.py --engine /path/to/stockfish --games /tmp/moment-games.json --out /tmp/moment-scans.jsonl --workers 6
python scripts/benchmark-maia-policy.py --engine /path/to/stockfish --games /tmp/moment-games.json --scans /tmp/moment-scans.jsonl --out /tmp/moment-policy.jsonl --models /tmp/maia-models
python scripts/summarize-maia-policy.py --scans /tmp/moment-scans.jsonl --policy /tmp/moment-policy.jsonl --out /tmp/summary.json --review /tmp/review.csv
```

Frozen sources/results live in `backend/benchmarks/moment-maia-v5/`:
manifest (source, prefix SHA-256, seed, game IDs and ratings), scan records,
policy evidence, summary and a shuffled blind review CSV. The review CSV
omits model/group evidence; labels are blank. No raw game PGNs, usernames,
checkpoint weights or dependencies are added to the repository.

Next: collect independent human labels of selected/near-miss/ordinary
positions (same rating bands), audit obvious-promotion and mating examples,
then tune an abstention threshold on a separate held-out sample. Validate
near-best probabilities with mate-distance-aware evidence: a saturated
win-chance transform is not a reliable measure of tactical uniqueness.
