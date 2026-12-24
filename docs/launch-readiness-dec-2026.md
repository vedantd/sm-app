# SameMove public beta launch readiness — Dec 24, 2026

Scope: review of main `21a7c9fb66182daef10757cb242ba04b397b57ce`, plus this focused hardening branch. No production mutations, migrations, engine scoring changes, or hosting upgrades. No production load test or claim of capacity for hundreds of simultaneous signups.

## Read-only production observations

| Area | Observed |
|---|---|
| Railway deployment | API online, PostgreSQL online, maintenance last run successful |
| Recent HTTP metrics (approximately one-hour window) | 223 2xx, 7 3xx, 2 4xx, no 5xx reported; bootstrap p95 ~3.4 s; moments p95 ~460 ms |
| API resources (five-minute averages) | observed CPU up to ~0.14 cores, memory ~126–264 MB (includes deployment overlap) |
| PostgreSQL | 6 of 100 connections; 1 active, 5 idle, no idle transactions; observed buffer hit ratio 100%; zero reported deadlocks, temp files or blocked queries; database ~18.8 MB on 5 GB volume |
| Recovery | zero PostgreSQL backups and no schedule; owner explicitly elected to leave unchanged and classify as a launch blocker |
| Monitoring | no Railway monitors configured; read-only logs and metrics accessible; no pg_stat_statements |
| Vercel | project/deployment connector access denied or unavailable; no authenticated logs or deployment status verified through connector |
| Public domain | live desktop landing, sample position selection, Qg3 lock-in and correct Gold Coins Game reveal verified; no app console errors observed in this short sample interaction |

These are small-beta observations, not a stress test, SLO guarantee or prediction about launch traffic.

## Hardening changes

- Marketing/terms/privacy content renders before session bootstrap resolves; all viewer-scoped and spoiler-sensitive content retains its route gate.
- Poll active signed-in tabs at 15–20 s instead of 7–9 s, skip periodic polling for settled anonymous or hidden tabs; preserve focus, write and push refreshes. No forced full bootstrap when moving between tabs of the same data scope. Cap initial bootstrap waiting at 20 s.
- Delay the challenge page's browser Stockfish warmup (~1.85 MB engine file) until move selection; honor Data Saver.
- Stop preloading four noncritical IBM Plex Mono font files; production build landing font preloads go from 156,948 to 116,640 bytes (40,308 bytes less), retaining fonts/layout. This measures preload bytes, not total eventual download or Core Web Vitals.
- Batch owner position shares, deliveries, attempts and related game/user records within the existing read-only snapshot; use scoped attempt cache and existing DTOs for deep links. Eligibility, block checks and spoiler rules still apply; no shared cross-user cache. Remaining per-position link-stat aggregates may be revisited once production data justifies it.
- Avoid unnecessary stale-scan checks for already caught-up handles and slow idle worker polling to five seconds, without changing scan budget or moment quality.
- Refresh CSRF once and only retry a write for the same known account, never automatically replay after the account changes.
- Add redacted server request summaries (route template, request ID, status, duration, problem code, inflight/import counts) for slow/failing/rate-limited requests and sampled successful bootstrap, and redacted BFF upstream error events. No request payloads, raw URLs, tokens or usernames in the new logging.
- Remove stale private-beta copy and clarify unlisted link audiences and short continuation behavior in terms/privacy; not a legal compliance review.

## Launch gate and owner action

**NO-GO for broad public release until there is a recovery point and a verified restore strategy.** Owner requested no production changes. Daily backups and an initial recovery point, ideally validate restoration into a separate database, are the top operational requirement. Never test a restore over production. Rollback of code is not recovery of user data.

Before promoting the branch: require green frontend, browser and PostgreSQL CI, scope/authorization regressions, and review. After deployment, confirm canonical HTTPS, Railway readiness and maintenance, Google sign-in/out using a genuinely fresh user, mobile layout and one real end-to-end round trip: connect Chess.com and Lichess, find a highlight, adjust position, share an unlisted link, open it signed out, respond, reveal, then see the response as the owner. Check revoked/closed links, no spoiler before submission, and verify link previews in messaging clients. No real OAuth login or production write was made during this audit.

Operational next steps (no configuration changed here):
- Set uptime/readyz and elevated 5xx alerts, and check deployment/log viewer access. Track bootstrap p95, 429/503, CPU, RAM and DB connections; investigate sustained p95 >2 s, rising errors, queue backlog or missing maintenance. Adjust thresholds to real traffic after launch.
- Keep historical scan caps and engine admission limits in place; measure first highlights time and import errors for both providers. Do not load-test public providers or production with hundreds of users without a distinct plan.
- If regression appears, revert the hardening commit and redeploy the previous known-good version; inspect request IDs and route summaries, not private payloads. With no backups, database recovery remains unproven.
- Verify OAuth consent-screen audience/publishing status and support contact; local privacy copy changes are not legal approval.
- Capture mobile and desktop web vitals after deployment; the production p95 and preload numbers are baseline evidence, not before/after latency evidence.

## Verification

Local TypeScript typecheck, full unit suite (181 tests), ESLint, production build, Python syntax compilation pass. New Playwright and PostgreSQL regression tests are committed for CI; local Chromium and PostgreSQL environments unavailable. Live public sample smoke passed; private production flows and post-patch metrics remain unverified.
