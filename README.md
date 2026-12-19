# SameMove

Responsive chess social web app. Import a finished game, share a position with a friend or circle, lock one move and compare results.

## Real-game demo

This is the easiest way to demonstrate SameMove V1 with **actual finished Chess.com games**, no Google credentials required.

```sh
npm ci
npm run demo
```

Open [http://localhost:3000](http://localhost:3000). The launcher runs the separate public-game import server in `server/` on localhost:8787, runs the existing Next.js app, enables username-only demo accounts and uses a separate persistent `.samemove/demo.sqlite` database. Stop both services with Ctrl+C.

1. Create a demo profile, open **Games**, enter your Chess.com username and choose **Import my games**. Use any public username for a demo; this is not proof of ownership. It loads up to 20 recent completed standard games. Click **Refresh Chess.com games** to re-import. Games and drafts are tab-local; published positions and social interactions persist in SQLite.
2. Pick a real game, choose one of that player's actual moves, set a question and **Continue to share**. Manual selection and publishing do not depend on Stockfish. Grades appear if background analysis succeeds.
3. Open a separate browser profile or private window to create a friend's demo account. Add and accept friendship, send the challenge directly or create a private group and invite friends. A share link also works without a friendship.
4. The friend opens the position, locks one legal move, sees the original move and replays the actual game ending. Position replies are unlocked after playing.
5. Open **Responses** as the sender to compare the moves and see participation. The same friend's submission counts once across direct, group and external links.

Use the same app origin for all demo accounts. Local username-only demo sign-in allows impersonation, so keep the instance private. Do not expose it on the public internet. The default launcher binds the web app to localhost. For an intentionally isolated LAN demo, set `SAMEMOVE_HOST=0.0.0.0` and `NEXT_PUBLIC_APP_URL=http://YOUR-LAN-IP:3000`. Set `PORT` or `SAMEMOVE_IMPORT_PORT` to change ports. Keep the import server loopback-only.

The standalone import server exposes `GET /health` and `GET /chesscom/games?username=NAME`, with optional `game` (Chess.com game URL) and `month=YYYY-MM`. It walks recent public archive months serially, validates PGNs, ignores unfinished and variant games, and caches successful requests for 60 seconds. Never substitutes samples when the provider fails. `SAMEMOVE_CHESSCOM_USER_AGENT` can identify your integration to Chess.com. The Next route is `/api/import/chesscom` (no CORS or API credentials required). Normal `npm run dev` also works: the route runs the same importer in-process unless `SAMEMOVE_IMPORT_ORIGIN` is set.

For a live end-to-end smoke test (creates and on success deletes throwaway accounts and a puzzle in the demo database), with the demo running:

```sh
npm run demo:smoke -- hikaru
```

Replace `hikaru` with any public Chess.com username with recent games. This uses the real archive endpoint and exercises publication, deduplication, replay, direct/group sharing, discussion, and responses. The automated unit suite separately uses deterministic fixtures.

## Hosted two-phone demo (Vercel)

This setup is for a disposable, small private beta you can share with a friend over WhatsApp. It does **not** use local SQLite or a separate always-running import server. The Next.js Node function calls the same real Chess.com importer in-process. Accounts, published positions, moves, group conversations and notifications persist in a **private Vercel Blob store**. A versioned conditional write (ETag compare-and-swap) prevents concurrent requests from overwriting one another.

### Deployment checklist

1. Create a dedicated Vercel project from `vedantd/sm-app`. Use the Git branch `codex/v1-missing-flows` as the **production branch** of this demo project (not main). Framework: Next.js; root directory: repository root; Node.js: 24.x; default build/install settings.
2. Under Storage, create a **private** Blob store named e.g. `samemove-demo-data`, preferably in the same region, and connect it to the project for Production. Vercel injects `BLOB_READ_WRITE_TOKEN` or OIDC store credentials. Do not create a public store or expose its token in client code.
3. Add these production environment variables in the project before deployment:

   | Variable | Value |
   | --- | --- |
   | `SAMEMOVE_DEMO` | `1` |
   | `SAMEMOVE_HOSTED_DEMO` | `1` |
   | `SAMEMOVE_STORAGE` | `blob` |
   | `NEXT_PUBLIC_APP_URL` | The actual HTTPS production origin, e.g. `https://samemove-demo.vercel.app` |

   Leave `SAMEMOVE_DB`, `SAMEMOVE_IMPORT_ORIGIN` and Google OAuth variables unset for this demo. **Do not run `npm run demo` in Vercel.** The regular Next.js build is the deployment. Deploy the working branch and use the public production domain, not a protected preview URL.
4. Open the deployment URL in a fresh browser. Create a username and a unique password (at least 8 characters, not your Chess.com password). Hosted demo sessions use an HttpOnly cookie. Sign in again with that password if opening a different browser or WhatsApp's in-app browser. Local username-only demo mode is not allowed on Vercel.

### Two-person walkthrough

- Sender: **Games → Import my games**. Enter any existing public Chess.com username with completed games, choose a game and a position, write a question, continue to share.
- Select **Create share link → Send on WhatsApp** and choose the recipient. Copying the link works too. No prior SameMove friendship is required.
- Recipient: open the link, create/sign in to a separate account, accept, choose one legal move and lock it. See the sender's real move and replay the game.
- Sender: open **Responses**, select the position and the recipient. The response and in-app activity notification appear automatically while the page is visible (up to about 10 seconds), or on returning to the tab. Compare the moves and discuss the position.
- Optional: add each other in Friends, create a private group in Inbox and share more positions. Answers are deduplicated across audiences.

### Verify the hosted deployment

After deploying, use the smoke test from your local checkout (Node 24, `npm ci`):

```sh
SAMEMOVE_SMOKE_ORIGIN=https://YOUR-PUBLIC-DEMO.vercel.app npm run demo:smoke -- hikaru
```

The script imports live games, creates independent disposable demo accounts, checks unauthenticated link access, confirms a reply reaches the sender, checks password sign-in and duplicate-attempt enforcement, and deletes its test accounts on success. Replace `hikaru` with a real public username. It requires a reachable production domain and actual private Blob credentials configured on the deployment.

**Scope:** intended for a handful of testers, not general production traffic. The whole private state is stored as one versioned JSON document (5 MB cap, 50 demo accounts). It is not a relational database; quota, recovery, backups, rate limits, email/password recovery, verified chess account ownership and production authentication remain future work. Imported games and draft selections are still browser-tab local until published. Polling pauses in hidden tabs and resumes on focus. The live Blob connection must be verified after setup; the local concurrent-write tests use an in-memory CAS store.

## Run locally

Use Node 22.13+ or Node 24 (built-in SQLite support).

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Development defaults to isolated demo sign-in when Google is not configured. Demo accounts are intentionally impersonable by handle for testing. **Never enable username-only demo sign-in on a shared production server.** A production build defaults to demo disabled. For a disposable production-build test use `SAMEMOVE_DEMO=1 npm start`.

Accounts, friendships, circles, deliveries, threads, reports and attempts persist in `.samemove/social.sqlite`. Test with separate browser profiles (or different demo usernames in separate tabs). No external database is required.

## Real sign-in and deployment

Copy `.env.example` to `.env.local`. Set `SAMEMOVE_DEMO=0`, the Google OAuth web client ID/secret and `NEXT_PUBLIC_APP_URL` to the app's canonical origin. Register that origin and its exact `/api/auth/callback` URL in the OAuth client. The authorization-code flow uses state and PKCE, obtains the stable Google subject server-side, and issues an HttpOnly session cookie. When demo is active Google is disabled.

Google credentials are not included in the repository. The OAuth flow requires a configured Google project to test the complete exchange.

Use one long-lived Next.js Node service with a persistent writable disk (set `SAMEMOVE_DB` to a file on that disk), HTTPS, backups and restrictive access to the database. Do not deploy SQLite to an ephemeral serverless filesystem; use the hosted-demo Blob setup above instead for a small public demo. SQLite stores typed JSON entity rows in separate tables and uses an immediate write transaction for the whole mutation. This deliberately small beta implementation serializes writes and builds a scoped view from the entity records. Before larger-scale rollout, migrate to indexed relational PostgreSQL tables and DB-level unique attempt constraints; add rate limiting at the edge, operational monitoring, retention and abuse-review processes. Use `node scripts/reports.mjs` on the server to inspect stored reports privately. No email/push provider is configured; social notifications are in-app and polling refreshes every 3.5 seconds. Chess provider handles remain private import shortcuts, not verified account claims.

## Social acceptance walkthrough

1. Create two demo profiles (Alice and Bobby) in separate tabs or browser profiles. In **Friends**, search Bobby's exact handle, send a request and accept it as Bobby.
2. Alice picks a sample game, selects a moment, fills the question and continues to the share picker. Select Bobby and confirm the send. As Bobby, open **Inbox**. Alice’s personal chat should show the pending position. The **Your turn** filter finds chats with moves to play.
3. Play and lock a legal move. Alice should see a new reply. Bobby can reply inline in the personal chat after playing. Alice sees the same conversation in her inbox; her move-comparison dashboard is in Responses.
4. Create Carol in a separate browser. Alice adds Carol as a friend, then uses **Inbox → + → New group** to invite Bobby and Carol. Both accept. Alice posts a position to that circle. Bobby plays and comments. Carol sees participation counts only until she submits.
5. Send the same position by direct challenge and in a circle. After the first move, the other audience offers **Share my existing move here**. No second attempt is accepted. Blocking, removing a member, or disabling a public link affects its proper audience. Previously submitted moves remain accessible only to eligible participants.
6. Create a public share link and open it in another browser on the same server origin. Accept the challenge to add it to a personal chat and Your turn. Copying a link does not create a friendship.

The demo at [/c/maya32](http://localhost:3000/c/maya32) remains available. The board controls use left/right arrow keys in replay and moment selection.

Inbox displays personal and group conversations together. The filters are All, Unread, Personal, Groups and Your turn. Friends has search, friend requests and profile management. Opening a group header reveals group info and invitations. Activity remains accessible from the Inbox header; Responses is its own tab. Chats combine position cards, regular messages and quoted position replies in a chronological timeline. Position-specific replies are visible only after playing.

### Request center QA

Open **Friends → Incoming requests** or **Sent requests**. With two or more demo users:

- Send a friend request. The receiving account can accept or decline; the sending account can cancel before acceptance. Accepted friends can open a personal chat.
- Create a group and invite a friend. The friend can join or decline; the owner can cancel an invitation. Sharing a group's join link instead creates an owner-approved join request. The applicant can withdraw it before approval.
- Confirm the counts and statuses update on both accounts; recent resolved requests are visible for 30 days (the latest relationship or membership request per pair/group, not an immutable audit log). Blocking hides requests and revokes pending access; archiving cancels pending group requests. The owner sees group requests after ownership transfer.
- Pending invitations never grant historic positions, and request previews never expose the membership roster or invite secret. Old pending requests continue to work without a DB migration. In-app updates follow the existing polling interval.


### Account housekeeping QA

- **Profile → Edit profile** edits the SameMove username and optional Chess.com/Lichess lookup usernames without fetching games. Blank provider usernames remove the saved shortcut. Public profile links use stable player IDs; chess usernames are private and unverified.
- **Settings** includes in-app notification preferences, blocked players, local import/draft clearing, sign out, and sign out everywhere. Unblocking does not restore a friendship.
- Sign-out clears tab-local imports and drafts (with a warning when present); published challenges persist. Other signed-out tabs clear their local workspace on refresh or polling.
- **Settings → Delete account** requires typing the current username. All SameMove sessions are revoked. The account, owned challenges, replies, comments, direct shares to it, memberships and owned reports are removed. Groups with surviving members inherit a new owner and rotate their invite link; pending invitations from the deleted owner are canceled and valid join requests transfer. Other players’ restricted moderation reports may remain. External Google and chess accounts are not deleted. Production backup retention and reauthentication before destructive account changes remain launch considerations.

## Game imports

- Paste a public Lichess or Chess.com game link, find by player, or paste PGN. Chess.com imports match public game URLs against archived games.
- The server parses and validates standard-chess PGN with a completed result, calculates the original move and strips PGN comments and identifying headers from replay. Source links are canonicalized and are opt-in. Game records supplied by clients are labeled unverified. Verified provider-side completion/ownership checks and account linking are follow-up work.
- No engine assistance within the locked social attempt. The server enforces one locked attempt per account per challenge. It cannot prevent someone using another account or external analysis.
- Drafts and imported games remain tab-local for convenience. Published social data lives on the server. Old local-storage-only demo accounts and challenges are not automatically migrated.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Tests cover chess legality, provider fixtures, identity, friends, private invitations, group eligibility, duplicate attempts, discussion visibility, moderation and SQL transaction rollback. Real OAuth and real chess-provider requests require provider access; unit tests use fixtures.

### Sent positions QA
- Open **Responses** from the navigation. Create an unshared position, send another to a friend/group, receive a move and confirm the status, filters and new-move count reflect real replies.
- On the detail page select a friend, compare the starting position, your recorded move and their submitted move; try side-by-side, board flip and original-game replay. Different moves are compared; engine grades, when available, evaluate their quality rather than treating every different move as incorrect.
- Send a position to the same person directly and through a group/link; after they post their existing move to multiple audiences, confirm there is still only one response in the totals, with per-destination counts.
- Confirm a link has no known recipients until a signed-in player accepts. Disable the link and verify direct/group posts still work; close a position and verify old responses remain visible. Check recipient views contain no author tracking details.
