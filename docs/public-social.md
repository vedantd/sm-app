# Public social beta

Branch: `codex/public-profiles-following` (from production main `c91a947`).

## Experience

- Discover is accessible to anonymous visitors. The signed-in default feed is Following, with Popular (public play count) and Recent. Username-prefix search returns active named profiles. Results are paginated and bounded.
- `/u/:handle` is a public profile with public positions, moves received, distinct players reached, followers and following. Existing `/people/:id` renders the same profile with private relationship actions; `/profile` remains the account settings surface.
- All active named accounts are public by default, including existing accounts. Games, private shares and link-only challenges are **not** automatically listed. Following needs no profile opt-in; the network is visible. Following is asymmetric and never creates a friendship, group membership or private sharing permission.
- An owner can publish/unlist from the share screen or Results. Publishing reuses an active link (or creates one), retaining its existing single-attempt contract. Unlisting removes discovery but does not revoke previously shared links or private deliveries. Revoking the link or closing the challenge removes the listing; rotating a link does not republish it. Individual positions can be unlisted; profile opt-out is no longer a setting. A public listing means anyone can play and unlock the sender's original replay and optional note using the existing reveal policy.

## Metric semantics

Moves received = count of canonical, valid first attempts submitted through the public link **while the challenge is explicitly listed**. A private or unlisted-link attempt is never retroactively counted, even if it is later attached to a public delivery. The number and distinct-player total on a profile cover currently listed, open positions only. Previously public attempts can count again if the owner explicitly relists that same challenge. No anonymous impressions, sender self-attempts, private move data are included. `played` on a card refers only to the viewer's own canonical attempt.

## Persistence and API

Migration 0008 adds `users.public_profile` (default false), `challenges.listed_at`, `attempts.public_attempt` (default false), and `follows` (composite key, self-follow check, cascading user foreign keys, followed lookup index). Migration 0011 changes the default to true and backfills existing accounts without changing any listing or follow. The downgrade resets the default but cannot recover prior individual visibility choices. The existing advisory write lock and challenge row lock serialize listing, follow/block, and attempt mutations. The new public endpoints use explicit projections, never serialize original moves, PGNs, private notes, source handles, audience rosters, or other players' move data. Blocking deletes both follow directions and filters discovery/profile/network reads for that signed-in viewer. Account deletion cascades.

- `GET /public/profiles/{handle}?order=recent|popular&offset=0`
- `GET /public/profiles/{handle}/followers|following?offset=0`
- `PUT|DELETE /public/profiles/{handle}/follow`
- `GET|PUT /me/public-profile` (compatibility: GET and PUT true return enabled; PUT false rejects without mutation)
- `PUT|DELETE /challenges/{id}/listing`
- `GET /public/positions?order=following|popular|recent&offset=0`
- `GET /public/people?q=prefix`

BFF allowlists routes and methods; mutations require the existing authenticated CSRF boundary. Follow/list mutations have their own rate limits. Read models count authoritative attempts, no async counter jobs.

## Release gate and limits

Run migration upgrade, `alembic check`, downgrade/upgrade, `pytest`, `npm test`, `npm run typecheck`, `npm run lint`, production build and `scripts/v1-browser-smoke.sh` with disposable PostgreSQL before release. No change to live main. Existing beta audience cap of 500 deliveries per challenge still applies; public high-volume fan-out, separate public-result aggregations, public follow notifications, profile bios/avatar customization and engine-powered content recommendations are follow-up work. Public links use existing position discussion/delivery behavior; do not scale to creator-sized audiences without revisiting that cost. Accounts with no listed positions return noindex metadata while remaining accessible in app and via direct links. The anonymous profile is discoverable by design; signed-in blocks do not prevent a person from seeing genuinely public content when signed out.
