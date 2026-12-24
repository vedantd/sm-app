# Launch performance audit — 2026-12-24

## Production evidence (read-only)

Railway HTTP logs, Dec 24 07:05–08:05 UTC, before the PR #33 deployment. Nearest-rank percentiles, response cohorts by logged transmitted bytes:

| Cohort | Requests | p50 | p95 |
|---|---:|---:|---:|
| All bootstrap requests | 156 | 111 ms | 3,215 ms |
| Small (<1 KB) | 108 | 61 ms | 641 ms |
| Full (>30 KB) | 48 | 2,729 ms | 3,625 ms |
| ~93 KB (92,660 bytes) | 14 | 707 ms | 1,896 ms |
| ~179 KB (178,969 bytes) | 20 | 3,019 ms | 3,625 ms |

All 34 bootstrap requests exceeding 2 seconds had large full responses. The maximum difference between total and upstream replica duration was 1 ms in this sample. This distinguishes the Railway edge from the application/upstream path; it does not establish time spent in individual SQL requests, Python, transport to Vercel, or browser render. CPU averaged 0.004–0.339 cores over one-minute intervals; memory was 126–139 MB. A read-only PostgreSQL snapshot showed three connections, high buffer hit rate, no lock wait or deadlocks, and ~18.8 MB data. There is no useful statement-level or span baseline yet. Moment requests: 38, p50 138 ms, p95 817 ms. No synthetic load sent to production.

Post-deploy check of PR #33, 08:05–08:15 UTC: 25 bootstrap requests (p95 823 ms), eight full responses (all 92,660 bytes, p50 500 ms, p95 841 ms). No 179 KB cohort: not an apples-to-apples demonstration of the original tail improvement.

## This PR

- `replay_clock_boosts`: content-keyed, bounded LRU of packed tenths, no private PGN in keys or values. Clock enrichment invalidates by digest; callers get fresh arrays. Avoid up to 200 PGN parses for a 100-game warm bootstrap. Test cold/warm operation counts on 100 unique fixture inputs, not a production performance claim.
- Bootstrap stage logs: session, owner positions, social sections, workspace SQL, workspace DTO serialization/preparation and scoped resources. Slow full requests logged with request ID and counts only. Middleware logs admission duration and total handler duration. No usernames, session tokens, PGN, cookies or resource IDs. Wall time includes database awaits, not CPU profiles; Railway's complete response time may include additional transmission.
- Owner link stats grouped once per owner window rather than per challenge; retain aggregate counts from revoked links and existing visibility rules.
- Optional atomic unlisted default share created on new publication only when explicitly requested by the normal external-share flow. Existing API consumers/explicit legacy sends stay unchanged; negotiate via bootstrap feature flag for independently rolled frontend/backend. Idempotent receipt replay does not recreate a revoked link. No auto-listing or public-profile change.
- Story image generated only when More sharing options is expanded. Abort obsolete requests; retry failures; native share uses the prepared file without waiting for network on the final tap. Download fallback actually executes.
- Question composer memoizes game parse. Games and response history merge deduplicate with Sets, keeping current version first. Browser fallback engine still starts only when needed; lite WASM is ~1.8 MiB and lazily loaded in worker.

## Next work, ordered by evidence and blast radius

1. Deploy and compare full bootstrap cohorts by payload size, game count, and stage, after cache warm-up. Compare cold deployment and repeat requests separately. Record p50/p95 per stage, browser navigation-to-usable, and Vercel/Railway request durations separately. Use staging for load (20/50/100 concurrent users, real-size synthetic datasets). Goals: warm full p95 <500 ms, low-cost unchanged poll p95 <200 ms, share button-to-copyable link p95 <1 second on a normal connection. Targets, not measured promises.
2. Replace global 30-second projection with route-specific reads. Initial app shell: session, profile, unread counts, top highlight summary; history metadata paginated; request detailed PGN and clock arrays only for selected game, prefetch 1–2 likely destinations. Responses: summary, pagination, selected detail. Retain existing endpoints during migration, preserve auth, expiry, revocation, guest and spoiler policies. Avoid caching private responses at CDN.
3. Replace global revision invalidation with account/resource-scoped versions and explicit expiry boundaries. Preserve correctness for cross-account shares, block/unblock, permission changes, provider scans; use validated conditional reads per scope. Don't remove authorization checks for speed. Rate limiter uses a SQL upsert per request plus session lookup; measure admission first. Consider dedicated rate-limit store only if it becomes a measured contention/cost issue.
4. Publish returns a narrow authorized receipt containing default link + safe owner DTO. Seed owner-side store on success, navigate immediately, reconcile in background; don't invent a public URL or navigate before commit. Combine draft confirmation/publish in a later endpoint if justified; retain conflict detection and idempotency. Do not make a second speculative link or write state on a hover.
5. Normalize frontend state by IDs and provide selective subscriptions (current global provider rerenders broad tree). Scope and bound browser fallback cache; cancel abandoned searches, prioritize interactive analysis over full-game work. Avoid eagerly loading engine or PGNs on public landing. Prefetch likely routes with Next defaults/intent and respect Save-Data. Keep pagination and per-game data retrieval in place.
6. SQL trace and EXPLAIN on representative staging data before changing indexes. Remaining potential N+1 queries include per-share thread lookup and per-conversation comments. Existing owner batch/identity map and indexes already cover common paths. Do not add Redis, new indexes, replicas or bigger Railway plans without a measured need.

No production settings, backups, database rows or infrastructure changed during this audit. No migrations required by this PR.
