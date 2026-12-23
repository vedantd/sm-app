# Moment Finder: independent holdout, real-game puzzle targets, and V6 shadow trial

**Verdict:** keep Maia offline for now. Test a narrow deterministic tactical exception first; fix confirmation tag drift separately. No production engine, app behavior, dependency, or database changes in this PR.

## Evidence

| Dataset | Actual mover rating | Games | V5 with one recommendation | Tactical-cap shadow |
|---|---|---:|---:|---:|
| October 2026 Lichess holdout | 800–1200 | 400 | 58 (14.5%) | 60 (15.0%) |
| October 2026 Lichess holdout | 1400–1800 | 200 | 35 (17.5%) | 38 (19.0%) |
| Chess.com public archive transfer check | 800–1200 | 41 | 5 (12.2%) | 5 (12.2%) |
| Popular Lichess puzzle source games | 1400–1800 | 30 | 18 games; 11 exact targets | 19 games; 12 exact targets |

The earlier November sample (300 games, 50 selected) is distinct from the new October holdout. Across the two Lichess samples: 900 games, 143 selected at V5 (15.9%). The October sample is balanced within Elo bands by blitz/rapid; it is a seeded prefix sample, not a representative monthly sample. The Chess.com transfer check uses November 2024 archives of two participants in publicly shared game 120872911292 (30 and 11 distinct rapid games), excludes that source game and is therefore **clustered, not representative**. It uses actual game ratings rather than current profile rating. No player names or raw forum posts are stored.

Community targets: sample the public Lichess puzzle archive, restrict to popular puzzles (popularity ≥70, plays ≥100), diversify motifs, retrieve the full completed source games, and verify that the exact puzzle board occurs and solution is legal. Of 831 source games requested, 255 were eligible at 1400–1800; none at 800–1200. Select 30 by motif, not puzzle rating as a substitute for actual player's Elo. All 30 source solutions were consistent with the bounded root comparison (loss zero); 20 were actually played. A curated puzzle does not automatically mean a shareable social post. Exact-target recovery is a stress test, not recall against a comprehensive ground truth.

Also inspected Chess.com forum discussions for reported sacrifices and brilliant moves. Several linked games were well below the target rating, and some review links had ambiguous ply indexing. For game 120872911292 both adjacent plies (g3, Nxg3, rated 1083 and 1094 respectively) were tested but neither qualified. In an explicitly named Re7+ example (621 Elo), the move was also not selected; this is out of the target band. We do not treat any of these as validated low-rated positives. Reddit and forum discussions support distinguishing impressive tactical ideas from easily found captures; screenshot-only examples were not admitted without an exact source position.

## Maia: the predeclared obviousness screen is **not** a rejection policy

On the independent 600-game holdout, 241 positions were scored: 93 selected, 12 confirmed alternatives, 16 near misses, 120 ordinary controls. All scans and policy scoring completed. Maia CPU inference median 35.6 ms; p95 ~46 ms under these local conditions. Extra offline policy root searches are separate and much slower (median ~541 ms). 236/241 positions had probability coverage ≥80%; unknown probability mass was not assumed to be bad. Model buckets below 1100 are shared and Chess.com ratings are not calibrated to Lichess ratings.

The screen from the previous report (played Stockfish best, best probability ≥85%, bad-move probability upper bound ≤20%, eligible achieved tag) flagged 17/93 picks, including 10/58 in the lower band. If applied as a veto, it would reduce lower-band coverage from 14.5% to 12.0%. But it flags some worthwhile tactics:

- [1125 Elo, 7.Bg6+](https://lichess.org/sa1Yak6U#12): bishop offer / discovered attack on queen, 91.1% model probability. The sacrifice reveals Qxd8 after hxg6. Do not reject just because the model predicts it.
- [1714 Elo, 38.Nh6+](https://lichess.org/k10P8P1Y#74): checking knight fork that saves the game, 88.5%.
- [1005 Elo, 43.Rxe8+](https://lichess.org/3mebdydv#84): wins a free queen and starts a short mating sequence; 98.0%.
- [1158 Elo, 24...dxe1=Q+](https://lichess.org/kUh6A966#47): straightforward capture-promotion plus mating finish; 99.3%.
- Curated [pin puzzle 03CF0](https://lichess.org/training/03CF0), 1669-rated mover: exact played Bxf6 with probability 87.8%, but only move to avoid a substantial loss. A veto would discard this positive-set example.

The earlier additive reranker changed zero of three multi-candidate games. In the holdout it changed **one of eleven** games with multiple representatives. Reranking alone cannot fix whether singleton suggestions are worth sharing. Use Maia as a diagnostic signal, not a gate. No independent human precision label set yet; the unlabeled 241-position review queue and randomized 40-position board/PV queue are included. A model-based qualitative review is not a blinded human label.

## Correctness findings

### 1. Deep confirmation drops sound positions when the label changes

The V5 trace replay of the 102 games with shallow candidates yielded 124 confirmation attempts, 13 deep null results, and three shareable deep results with changed tags. In all three, deep and shallow best SAN was identical. All three changed from blunder to missedWin; two games had no remaining recommendation.

| Game | Elo | Same solution | Deep motif |
|---|---:|---|---|
| [R9nseEb3](https://lichess.org/R9nseEb3#51) | 1188 | Rce8 | sacrifice |
| [3er1juIY](https://lichess.org/3er1juIY#14) | 846 | Qh5 | mate threat |
| [N3gjZ1Ds](https://lichess.org/N3gjZ1Ds#33) | 837 | Re1+ | quiet fork |

Next deterministic fix: preserve independent deep shareability and require same solution (prefer UCI), then keep the deep tag/impact. Do not accept a candidate that fails the deep quality screen. This observed count is not a full relaxed-rule rescan.

### 2. Capping best evaluation at +4.00 throws away decisive tactics

V5 onlyMove requires the best eval at most +400 centipawns before motif classification. In community target [0hRQk](https://lichess.org/training/0hRQk), 1699 Elo, Bd5+ forks the king and rook. In isolated searches the 12k score was +443 vs -435, while 120k gave +348 vs -551; the shallow cap killed the candidate despite the strong gap. Actual full-game shadow scan recovered it. [0bybN](https://lichess.org/training/0bybN), a removal-of-defender Bxc3, is another promising miss in isolated engine evidence but remained rejected in the full-game shadow scan; do not claim it was fixed.

**Shadow trial:** previously rejected, actual played best, non-mate b > 400, runner-up ≤100, chance gap ≥35 points, explicitly recognized nonroutine fork/removal/mate threat/underpromotion. Keep the normal deep confirmation and 0-or-1 selection. No extra UCI engine calls. Added five games on 600 holdout (two low, three mid), without removing/replacing a baseline pick. One curated exact target recovered, no existing exact targets lost. Chess.com cluster unchanged. These are encouraging, not independent human precision labels.

New lower-rated examples:
- [1146 Elo, 26...Nd5+](https://lichess.org/Y8ln14n6#51): king/queen fork; 27.Kf3 Nxe7.
- [1165 Elo, 39...Ne3+](https://lichess.org/2sgnEFPU#77): king/rook fork; 40.Kf3 Nxd5.

### 3. Mate tagging bypasses ordinary-move filters

When mate ≤3, classify_move returns the mate kind before checking material recovery. That is needed for real sacrifices but also permits easy major-piece grabs. On the holdout four selected foundMate moves would otherwise classify as routine captures with local gain ≥500 cp (Rxe8+, Rxd7, dxe1=Q+, Qxe8+). All four are in the lower rating band; three are high-value captures and one is capture-promotion. This is a narrow candidate for a new deterministic filter, not a proven policy. Do not globally reject captures or mate-in-two; evaluate continuation novelty and actual choice, and protect sacrifices.

### 4. Additional positive misses

[07pCZ](https://lichess.org/training/07pCZ) Rc1+ is a rook skewer (actual played, Maia about 11%); [0fW8w](https://lichess.org/training/0fW8w) Rcb3+ is a missed rook-skewer/double-rook tactic. Their best moves classify as generic checks, not tactical motifs. [0dF8H](https://lichess.org/training/0dF8H) dxc3 (actual played, Maia about 9%) is a tactical in-between capture that looks like a routine material grab to local SEE. The next deterministic work should explicitly verify skewer/discovered threats and inspect bounded continuation before rejecting apparently trivial captures. Preserve precision: not every check or capture should be admitted.

## Reproduce

From backend; use existing backend Python dependencies plus zstandard; install Maia-2 separately only for policy estimation. Use Stockfish 19, one thread and 16 MB hash as scanner config.

```bash
python scripts/sample-moment-games.py --url https://database.lichess.org/standard/lichess_db_standard_rated_2026-10.pgn.zst --bytes 12000000 --seed 20261223 --low 400 --high 200 --out games.json
python scripts/benchmark-moment-games.py --engine /path/to/stockfish --games games.json --out baseline.jsonl
python scripts/benchmark-moment-games.py --trial tactical-cap --engine /path/to/stockfish --games games.json --out trial.jsonl
python scripts/sample-community-puzzles.py --out puzzles.json
python scripts/benchmark-moment-games.py --engine /path/to/stockfish --games puzzles.json --out curated-baseline.jsonl
python scripts/benchmark-moment-games.py --trial tactical-cap --engine /path/to/stockfish --games puzzles.json --out curated-trial.jsonl
python scripts/summarize-moment-holdout.py --baseline baseline.jsonl --trial trial.jsonl --out summary.json
```

The archive can change; verify recorded prefix SHA and source game IDs in the manifests. Frozen evidence is split into JSONL parts for review: concatenate each matching prefix in filename order. Use the previous experiment's Maia invocation with --ordinary-per-band 60 for holdout, --target-only for curated. For the transfer check, resolve the two participants from the public game URL; pass their handles in White/Black order and --month 2024/11 --exclude 120872911292 --per-player 30 to sample-chesscom-archives.py. The public API archive may change. No usernames, PGNs, or Maia checkpoint binaries are committed. CPU timing is local and does not establish cloud/mobile latency.

Sources: [Lichess Open Database](https://database.lichess.org/), [Chess.com published data API](https://www.chess.com/news/view/published-data-api), [Maia-2 official implementation](https://github.com/CSSLab/maia2), [forum discussion of brilliant moves](https://www.chess.com/forum/view/general/how-rare-are-brilliant-moves-according-to-chess-coms-analysis?page=2), [Re7+ discussion](https://www.chess.com/forum/view/general/what-does-it-take-to-get-a-brilliant-move?page=6), [forum discussion of routine sacrifices](https://www.chess.com/forum/view/game-analysis/how-rare-are-brilliant-moves-in-computer-analysis?page=9).

## Decision and next steps

1. Adopt the narrow deterministic tactical-cap exception only after Python/TypeScript parity and independent review of added cases.
2. Relax exact tag equality while retaining same-solution deep confirmation; run a new shadow pass and add regression fixtures.
3. Test PV-aware skewer and intermezzo detection, and a selective free-major-piece mating cleanup demotion. Evaluate all of these on held-out games and curated source targets without forcing a moment quota.
4. Add independently labeled actual 800–1200 Chess.com share decisions and near misses; continue with a diverse public archive sample. Only then calibrate any Maia-based downranking. Do not use the 85% screen as a veto.
