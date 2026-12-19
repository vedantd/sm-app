# SameMove

Responsive chess social web app. Import a finished game, share a position with a friend or circle, lock one move and compare results.

## Run locally

Use Node 22.13+ or Node 24 (built-in SQLite support).

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Development defaults to isolated demo sign-in when Google is not configured. Demo accounts are intentionally impersonable by handle for testing. **Never enable demo sign-in on a shared production server.** A production build defaults to demo disabled. For a disposable production-build test use `SAMEMOVE_DEMO=1 npm start`.

Accounts, friendships, circles, deliveries, threads, reports and attempts persist in `.samemove/social.sqlite`. Test with separate browser profiles (or different demo usernames in separate tabs). No external database is required.

## Real sign-in and deployment

Copy `.env.example` to `.env.local`. Set `SAMEMOVE_DEMO=0`, the Google OAuth web client ID/secret and `NEXT_PUBLIC_APP_URL` to the app's canonical origin. Register that origin and its exact `/api/auth/callback` URL in the OAuth client. The authorization-code flow uses state and PKCE, obtains the stable Google subject server-side, and issues an HttpOnly session cookie. When demo is active Google is disabled.

Google credentials are not included in the repository. The OAuth flow requires a configured Google project to test the complete exchange.

Use one long-lived Next.js Node service with a persistent writable disk (set `SAMEMOVE_DB` to a file on that disk), HTTPS, backups and restrictive access to the database. Do not deploy this SQLite implementation to an ephemeral serverless filesystem. SQLite stores typed JSON entity rows in separate tables and uses an immediate write transaction for the whole mutation. This deliberately small beta implementation serializes writes and builds a scoped view from the entity records. Before larger-scale rollout, migrate to indexed relational PostgreSQL tables and DB-level unique attempt constraints; add rate limiting at the edge, operational monitoring, retention and abuse-review processes. Use `node scripts/reports.mjs` on the server to inspect stored reports privately. No email/push provider is configured; social notifications are in-app and polling refreshes every 3.5 seconds. Chess provider handles remain private import shortcuts, not verified account claims.

## Social acceptance walkthrough

1. Create two demo profiles (Alice and Bobby) in separate tabs or browser profiles. In **Friends**, search Bobby's exact handle, send a request and accept it as Bobby.
2. Alice picks a sample game, selects a moment, fills the question and continues to the share picker. Select Bobby and confirm the send. As Bobby, open **Inbox**. Alice’s personal chat should show the pending position. The **Your turn** filter finds chats with moves to play.
3. Play and lock a legal move. Alice should see a new reply. Bobby can reply inline in the personal chat after playing, or open the position discussion for reactions. Alice sees the same conversation in her inbox.
4. Create Carol in a separate browser. Alice adds Carol as a friend, then uses **Inbox → + → New group** to invite Bobby and Carol. Both accept. Alice posts a position to that circle. Bobby plays and comments. Carol sees participation counts only until she submits.
5. Send the same position by direct challenge and in a circle. After the first move, the other audience offers **Share my existing move here**. No second attempt is accepted. Blocking, removing a member, or disabling a public link affects its proper audience. Previously submitted moves remain accessible only to eligible participants.
6. Create a public share link and open it in another browser on the same server origin. Accept the challenge to add it to a personal chat and Your turn. Copying a link does not create a friendship.

The demo at [/c/maya32](http://localhost:3000/c/maya32) remains available. The board controls use left/right arrow keys in replay and moment selection.

Inbox displays personal and group conversations together. The filters are All, Unread, Personal, Groups and Your turn. Friends has search, friend requests and profile management. Opening a group header reveals group info and invitations. My positions and Activity remain accessible from the Inbox header. The timeline groups replies under the position they refer to; the inline reply composer requires access to that position’s discussion. There is no unrestricted chat channel in this version.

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
- No engine suggestions. The server enforces one locked attempt per account per challenge. It cannot prevent someone using another account or external analysis.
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
- From Games or Inbox, open **Sent positions**. Create an unshared position, send another to a friend/group, receive a move and confirm the status, filters and new-move count reflect real replies.
- On the detail page select a friend, compare the starting position, your recorded move and their submitted move; try side-by-side, board flip and original-game replay. Different moves are not marked incorrect.
- Send a position to the same person directly and through a group/link; after they post their existing move to multiple audiences, confirm there is still only one response in the totals, with per-destination counts.
- Confirm a link has no known recipients until a signed-in player accepts. Disable the link and verify direct/group posts still work; close a position and verify old responses remain visible. Check recipient views contain no author tracking details.
