# Progressive moment discovery (V7)

V7 changes orchestration and presentation, not the V6 Stockfish quality gate.
It does not force a suggestion, lower the acceptance threshold, or run Maia.

## Lifecycle

| Stage | Goal | Scheduling |
| --- | --- | --- |
| Recent | Latest 20 verified completed games across linked providers | Highest |
| Adaptive | If fewer than three unshared qualifying games, extend in 20-game windows up to 100 | Medium |
| History | Continue toward the latest 500 verified games (or archive exhaustion) | Lowest |
| Maintenance | Refresh latest games every six hours; reuse current-version scan rows | Highest when due |

Home features one board, with the full Highlights gallery using the same
quality-first ordering and recency as a tie-break. Losing games are skipped
before scanning. Missing, dismissed, published, trivial and failed analyses
are not treated as shareable moments. Empty completed scans are cached.

### Positive-only automatic Highlights (scanner version 7)

Only found mates, confirmed sacrifices and standout played moves qualify.
Missed mates, missed wins, blunders and other historical review tags are
excluded before quick candidates compete for confirmation, again after
confirmation, and in every recommendation read and notification. Manual
sharing remains unrestricted by moment tags or game result.

The change narrows eligibility without lowering any tactical quality gate.
V6 positive and empty scans remain compatible; V6 scans containing a missed
tactic are immediately hidden and become pending work, retaining dismissed
indices when replaced. Existing worker priority and batch limits apply.
This targeted catch-up avoids rescanning every historical game; it may not
recover a positive candidate from a formerly empty scan until a future full
scanner revision. No schema migration is needed.

## Durability and resource controls

- PostgreSQL linked handles store the next wakeup, priority, latest-fetch
  schedule, older-page cursor, archive exhaustion, failure count and an
  explicit lease. Imported games without a current-version scan are
  pending jobs. No new queue service is needed.
- Each claim scans at most four games, saves each scan independently and
  commits archive pages with their cursors. Restarting resumes at the next
  unscanned game. Unlinking, hiding or changing the identity invalidates
  stale work. Only one worker leases an owner at a time across providers.
- Latest imports fetch 20 games; historical pages fetch at most 50.
  A regular latest refresh does not restart the archive cursor.
- History is paced between batches; new recent work outranks older work.
  The existing process-local Stockfish admission budget reserves interactive
  capacity. Keep one Railway replica for a process-wide concurrency cap;
  each additional replica would have its own engine budget.
- The existing activity filter limits automated work to named users with
  a valid session seen within seven days. No high-frequency polling of
  inactive accounts.
- Six-hour latest refresh fetches the latest 20 provider games; for players
  who complete more than 20 between refreshes after history is populated,
  intermediate games may be missed by automatic refresh. Manual older import
  remains available. Continuous catch-up of arbitrarily large bursts is a
  separate follow-up.

### Railway settings (no production setting change required for V7)

| Variable | Default | Effect |
| --- | --- | --- |
| SAMEMOVE_MOMENT_HISTORY_ENABLED | true | false pauses low-priority history, not the recent/adaptive stages |
| SAMEMOVE_MOMENT_HISTORY_LIMIT | 500 | configurable 100–500 games per owner across providers |
| SAMEMOVE_MOMENT_HISTORY_DELAY_SECONDS | 5 | minimum delay before another history batch for that handle |
| SAMEMOVE_ENGINE_BACKGROUND_SLOTS | 1 | maximum simultaneously running background engines per API process; zero disables scans |
| SAMEMOVE_ENGINE_SLOTS | 3 | total simultaneous engines, reserves two interactive slots at defaults |
| SAMEMOVE_MOMENTS_ENABLED | true | turn off automated discovery completely |

No automatic upgrade, extra service, or hard-dollar billing change. These
are workload controls, not a guarantee that Railway's monthly invoice will
stay below its included usage credit. Check Railway actual CPU/memory and
interactive p95 before increasing background concurrency.

## Owner-private diagnostics

GET /api/v1/moments retains scanProgress for the recent window and adds
discovery with phase, scanned, imported, target, qualified (one per game),
empty, stale, suppressedDismissed, suppressedPublished and failures. The
history scope additionally returns summary game metadata for highlighted
games beyond the first library page. No PGN is returned by that scope.
The game-specific endpoint remains unchanged. No usernames or PGNs are
written to the new worker logs.

## Validation

An offline rerun of V6 on 100 real games from vedantd_007 produced 2
confirmed games in the latest 20, 6 by 40, 7 by 60 and 13 by 100.
All 100 scans completed in roughly 120 aggregate wall seconds on the
test machine. This is not a production cost or latency guarantee.

At that illustrative rate, 500 connections × 20 scans would require
roughly 3.3 hours of aggregate single-worker scan time, and 500 × 500
would require roughly 83 hours, excluding fetches, delays, contention and
retries. The queue deliberately drains older history over days rather
than scaling resources to complete it in a six-hour signup burst.

Migration 0019 preserves existing scan rows and wakes linked accounts.
The discovery-only rollout kept the engine cache at V6. The positive-only
policy subsequently advances it to V7 with the selective compatibility
described above. Runtime flags permit a history-only pause or an
entire-background pause without deleting completed work.

### Positive-only replay validation

Replayed all 71 previously recommended wins/draws from the frozen 600-game
Lichess holdout, using the same Stockfish node limits. All 50 previous
positive highlights remained at exactly the same ply. Of 21 previous
negative recommendations, two produced a verified replacement positive
(one mating combination and one standout move); the other 19 returned
nothing. Zero misses were recommended. This targeted positive-set replay
is not a new estimate of overall recommendation density or live latency.

### Recurring freshness and the date timeline

Completed accounts continue checking their linked providers. The next
recent-page request is due in one hour when the account used SameMove or
returned a game in the previous day; otherwise it stays on a six-hour
cadence. The existing seven-day active-session guard, provider rate-limit
backoffs, one worker lease per owner and cached scan results remain in place.
A due fetch imports the newest 20 completed standard games per provider;
additional history remains bounded. Existing six-hour schedules naturally
adopt the new interval on their next successful fetch.

A manual recent import wakes an idle linked handle at recent priority and
reuses the fetched page instead of issuing another provider request. It does
not reset an established older archive cursor or steal a live lease. During
history backfill, the next claim is scheduled no later than the next due
recent fetch (unless recovering from failure).

The highlights collection groups the confirmed games by their recorded
played date in the viewer's local timezone, newest first, with independent
Chess.com and Lichess filters. Ranking still determines the single featured
Home highlight and the best suggested move per game. The sync button checks
both connected providers using the existing import admission limits.
Provider dates are Chess.com end times and Lichess PGN UTC start times;
undated imports are kept separate rather than assigned an import date.
