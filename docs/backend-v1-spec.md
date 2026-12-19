# SameMove — Backend V1 engineering specification

> **Current state (v0.1.0):** this is the original V1 contract and is kept for history. Since it was written, V1 shipped to production from `main`, per-device web push was added, and navigation became four tabs (Inbox, Send, Results, Friends) with Profile behind the avatar. Where this document and the code disagree, the code and the root [README](../README.md) are current.

**Status:** V1 product/API/authentication decisions locked. First backend tranche implemented on the backend working branch: see [backend/README.md](../backend/README.md) for implemented scope and remaining work. Full production cutover is not complete.
**Baseline:** [c4d9014](https://github.com/vedantd/sm-app/commit/c4d9014cd1b42172fe3b8501baf9bd6d443ea4b4), branch `codex/v1-missing-flows`; audited 2026-12-19.
**Goal:** make the existing SameMove frontend work with a durable, secure, real multi-user backend, without redesigning the product.

## 1. Product contract

SameMove is the social layer on top of chess, not a chess-playing site. A user signs in with Google, chooses a unique SameMove username, optionally saves a public chess username, imports a **finished game they played**, picks a position before one of their own moves, and asks friends what they would play. They can send it via WhatsApp/external link, direct chat, or a private group. The recipient signs in if needed, makes exactly one legal move per canonical position, and sees the original move and real game replay. The sender sees the response, compares moves and discusses it.

The product has five primary navigation destinations: Games, Inbox, Responses, Friends, Profile. Inbox is a list of personal and group chats, with positions and quoted position replies in the timeline. Responses is the author's distinct tracking workspace. Do not introduce a second user-facing discussion inbox. A position thread remains a **backend security boundary** within a chat, not a separate product surface.

Required for beta: real Google OIDC; imported games recoverable across devices; positions, deliveries, attempts, conversations, requests and notifications persist in PostgreSQL; no spoiler before play; responses deduplicated across channels; revocation, blocking, ownership, privacy, logout and deletion work. Keep the existing visual language and mobile-first screens.

Not in scope: playing live chess, public feeds, followers, matchmaking, engines during an attempt, global puzzle rankings, automatic friendship from a link, unrestricted messaging to strangers, push/email, mandatory verified chess-account ownership, paid plans, native iOS/Android authentication clients, separate microservices. Comparing different moves does not imply one is wrong. Optional engine analysis is a post-attempt enhancement; no engine dependency for sharing or responding.

## 1.1 Locked product decisions (Vedant's review)

These supersede the pilot's explicit cross-audience attach and arbitrary public-game import behavior.

| Decision | Locked V1 behavior |
|---|---|
| Client and authentication | Mobile-first web/PWA only for V1; Google OIDC via confidential web client, same-origin BFF and opaque secure HTTP-only session cookies backed by PostgreSQL. Native client OAuth/token adapters deferred; stable user UUIDs and REST business APIs remain reusable. |
| Challenge identity | Each intentional publication is independent. The same game/ply may be published again as a new challenge; sharing an existing publication never creates another challenge. The idempotency key distinguishes retries from deliberate republishes. |
| Cross-audience response | One canonical attempt, automatically visible in every eligible group where the **same challenge** has been shared; no second turn or separate “share my existing move” step. Group participants see participation before playing; all eligible group moves are revealed only after their own move is locked. |
| External-link recipient | May discuss only that played position; prompt both parties to Add friend (if appropriate) after play or in the position chat. Friendship remains request + acceptance. No implicit friendship or unrestricted stranger DMs. |
| Group invitations | Any active member of a nonarchived group can invite eligible people or share the group join link. Only the current owner may approve membership; invitees must also consent. An invitation sent by the current owner counts as their approval. |
| Group history | New/rejoining membership sees only content shared from that membership generation onward. No old position access just by joining. |
| Game source | Own completed games only at launch, whether Chess.com, Lichess, or PGN. Import and selectable move must correspond to the player's self-declared chess identity, checked server-side against completed game participants; do not deliberately support publishing other people's games. This does not prove chess account ownership. |
| Position lifecycle | Close-only. No user-facing permanent challenge deletion action. Closing preserves authorized existing responses, replay and discussion history; revoking link is separate. Account deletion retains its separate privacy cascade. |
| Sharing by link | Anyone with an active link may forward/use it, subject to sign-in, blocking and one attempt per challenge. Revocable; no anonymous respondent counts. |

The answer “Only games I played to begin” is interpreted as the game-source question (previously numbered 5); unaddressed history/identity questions use the prior recommendations. Implementation must clearly preserve this distinction.

## 2. Audit of the current implementation

### 2.1 Verified baseline

- Local snapshot tree matched the pushed baseline; inspected page files, navigation, state store, server business logic, database and import code, types, and tests.
- **35 page routes, 4 Next API route handlers, 43 mutation action names** (including demo login).
- Fresh checks at the baseline: **60/60 tests, ESLint, TypeScript and optimized Next production build passed**. Existing tests are TypeScript business-logic/fixture and SQLite/hosted-CAS tests, not a PostgreSQL integration suite. No deployed environment or physical iOS/Android browser was exercised in this audit.
- The frontend is considerably more than a mock: its pilot server implements friendship transitions, memberships, scoped delivery visibility, one-attempt enforcement, response aggregation, chat and privacy. Reuse these behaviors as acceptance tests rather than inventing a new social model.

| Existing module | What it does today | Backend decision |
|---|---|---|
| `src/lib/store.tsx` | Root provider, global SocialView, pathname-specific query, 3.5 s poll (10 s hosted demo), mutator dispatcher, sessionStorage workspace | Replace transport in one place; route-scoped fetch/cache after parity. No full-state polling in final beta. |
| `src/lib/social-types.ts` | DTOs for person, challenge, share, circle, requests, activity, threads, deliveries | Baseline DTO compatibility, explicitly split safe preview from reveal and owner views. |
| `src/lib/mock-data.ts`, `sample-replies.ts` | Domain types mixed with sample games, Maya/Leo challenge and fabricated replies | Move real domain types out of mock modules; samples fixture-only. |
| `src/lib/server/social.ts` | ~1,800 lines: access policy, mutation dispatch, projections, account deletion | Port domain rules into services, policy functions and SQL projections. Not a JSON rewrite in Python. |
| `src/lib/server/database.ts`, `persistence.ts` | SQLite JSON entity tables locally; 5 MB versioned private Blob document for hosted demo | PostgreSQL typed relational rows; DB transactions and constraints. No fallback to ephemeral files or Blob in beta. |
| `src/lib/server/auth.ts`, `src/app/api/auth/*` | Existing authorization-code + PKCE Google pilot and opaque sessions; demo passwords | Real OIDC validation with vetted libraries; server-side flow/session records. Remove demo auth from production routes. |
| `server/chesscom.ts`, `src/lib/imports.ts` | Chess.com server archive import, Lichess browser import, PGN browser parse | FastAPI owns both provider adapters and PGN validation. Persist imports; frontend chess.js used for display/interaction only. |
| `src/lib/chess-utils.ts`, `challenges.ts` | Legal moves, mainline PGN, selected ply, draft publication | Server computes authoritative FEN, UCI and SAN using python-chess. Golden fixtures check parity. |
| `src/lib/conversations.ts`, `components/social/ChatInbox.tsx` | Unified chat timeline from deliveries, plain messages, thread comments | Preserve UX; query typed conversation/timeline projections from API. |
| `src/lib/position-results.ts` | Unique player counts and per-destination status, same/different, unread responses | Author-scoped SQL read model plus existing presentation helpers. |
| `src/lib/engine.ts`, `grading.ts`, `GameAnalysis.tsx` | Browser Stockfish suggestions and client-supplied scores | Keep private suggestions in creator; shared grades verified/produced by optional server worker. Never accept client scores as authoritative. |
| `tests/*.test.ts`, `scripts/demo-smoke.mjs` | 60 tests + disposable live-provider HTTP smoke | Port the semantic cases to pytest + real Postgres; retain client tests and add browser E2E. |

### 2.2 Route inventory (all 35 pages)

All paths below are **frontend Next.js routes**, not FastAPI endpoints. Browser links remain stable; the app must not require users to visit the API origin.

| Page route(s) | Access / backend read or action | Disposition |
|---|---|---|
| `/` | Public landing; optional session and nav badges | Keep; replace demo CTA with real onboarding (optional sandbox demo only). Add privacy/terms links. |
| `/sign-in`, `/username` | Google start/callback, incomplete profile, username claim | Keep; remove username/password demo branches from production; preserve validated return destination. |
| `/c/[id]` | External / direct / group share preview | Keep. Anonymous external preview safe; private share requires auth before data. GET never accepts it. |
| `/join/[id]` | Group-invite preview + explicit join request | Keep. Only group name, owner handle, caller status. Owner approves. |
| `/map` | Prototype screen map with sample IDs | Dev/test-only, 404 production. |
| `/games` | Saved games, provider lookup, response badges | Keep; server durable game library; empty/error states real. |
| `/create/find`, `/create/link`, `/create/pgn` | Import by player, provider URL, paste PGN | Keep; one typed import API (all modes). |
| `/profile/lichess` | Lichess player import shortcut | Keep or alias to create/find with provider=Lichess; not a verified-account screen. |
| `/create/moment/[gameId]` | Owner-only immutable imported game, selected side and plies | Keep; fetch by persisted UUID, not only sessionStorage. |
| `/create/question` | Own persisted draft, edit/preview, publish | Keep; server draft revision; question/note limits. |
| `/create/share?token=...` | Author's canonical challenge, accepted friends/groups, generate external link/send | Keep; preserve query target on auth return; never silently share the most recent wrong position. |
| `/play/[id]` | Scoped share, accept, submit UCI or show existing canonical attempt automatically | Keep. Never return PGN, answer, source or grades before posting. |
| `/reveal/[id]`, `/ending/[id]?line=...` | Posted recipient's own authorized reveal/replay | Keep. Direct navigation cannot bypass lock. Invalid lines fall back safely. |
| `/inbox`, `/chat/[id]?position=...` | Chat list, filters, chronological timeline, text/replies, pending group states | Keep; chat IDs `person-<peerUuid>` / `group-<groupUuid>`; canonical conversation ID internal. |
| `/talk/[id]` | Legacy thread deep link | Redirect to authorized chat + position focus; no independent discussion screen. |
| `/inbox/updates` | In-app notifications, mark read | Keep. |
| `/inbox/[id]`, `/inbox/moments` | Legacy results URLs | Keep redirects to `/responses/[id]?player=...` and `/responses`. |
| `/responses`, `/responses/[id]?player=...` | Author-only response dashboard, comparison/replay, link revoke, close | Keep. Unique respondent counts and destination statuses; no fake sample detail. |
| `/people`, `/people/[id]` | Accepted friends; exact handle or stable UUID lookup, request/block/report | Keep. Exact lookup after auth; profile contains public handle only. |
| `/requests`, `/requests/sent` | Incoming/outgoing friend/group invitation/join requests | Keep. Preserve latest resolved status for 30 days. |
| `/circles`, `/circles/[id]` | Create group, manage membership, mute, invite/rotate/transfer/archive | Keep. UI says group, API says group; map legacy circle identifiers. |
| `/profile`, `/profile/edit`, `/profile/settings`, `/profile/delete` | Own identity/lookup handles, settings, blocks, clear workspace, logout/all, delete | Keep. Change clear-data copy for server persistence; require recent reauthentication to delete. |

Existing HTTP endpoints:
- `GET /api/auth/google?next=`, `GET /api/auth/callback?code=&state=`: Google pilot.
- `GET /api/import/chesscom?username=&game=&month=`: lookup response with games, username, checkedMonths. Separate local server in `server/index.ts` can be removed from beta runtime.
- `GET /api/social?token=&profile=&invite=`: anonymous or signed-in projection of SocialView.
- `POST /api/social`: `{action,input}` → `{value,view,logout?,demoToken?}`. Current input type is unstructured. Most errors use HTTP 400.
No other production Next API route handlers exist at the audited commit.

### 2.3 Pre-cutover cleanup / findings

These are audit findings and proposed changes; frontend code has not been changed by this specification.

| Priority | Finding (source) | Required behavior / acceptance |
|---|---|---|
| P0 | `store.tsx` stores imported games/draft in sessionStorage; 30-game local slice; deep-link moment can fail after tab closes | Persist imported games/draft; open moment from a fresh session; clear library without deleting published positions. Sign-out clears cache, not durable data. |
| P0 | `navigation.ts` allowlist is a path-only regex; excludes reveal/ending and rejects safe query strings. Provider gate sends pathname, loses query | Parse same-origin relative URL with allowlisted route + per-route query keys; retain share/position/player/group/friend focus across sign-in. Reject absolute URLs, protocol-relative URLs and encoded bypasses. |
| P0 | Present OAuth exchanges code and trusts the returned userinfo sub but no explicit ID-token/nonce validation; live credentials not verified | OIDC server flow in §4 with state, nonce, PKCE, identity uniqueness and real staging Google tests. WhatsApp embedded-browser fallback. |
| P0 | Full SocialView contains all visible histories and owned/played PGNs even for unrelated pages, every poll; no pagination or bounded activity | Dedicated read models and keyset pagination; one lightweight nav refresh, no broad PGN/message polling. Compatibility view temporary. |
| P0 | Browser-supplied draft PGN/side/provenance and engine scores; scores checked for shape and legal UCI, not truth | Publish only server-validated game IDs; provider-fetched provenance distinct from owner verification; shared grade from server or no grade. |
| P0 | Current SQLite/Blob serializes writes, one canonical reply by application logic; global document cap | PostgreSQL unique (challenge, respondent) enforced under actual concurrent transactions and access-recheck. |
| P0 | Link/attempt/discussion are access-gated today; raw `Thread`/delivery ids are available to client; direct/group invite URL unauthenticated can appear unavailable | Use allowlisted response DTOs and auth-required fallback for nonpublic links; IDs never grant access. No spoilers anywhere, including unread previews and errors. |
| P0 | Demo seed `maya32`, fake `inbox-risk` response, sample games/PGN, /map, local demo login | Keep isolated test fixtures if handy. No fabricated imports or fake response rows in production. If retaining a public sample, explicitly read-only and isolated from real-account data; remove production route exceptions. |
| P0 | `readChallenge` marks every current reply read; lock + attach both emit move notification | Mark only displayed response IDs or a read-through watermark; one new-move event per canonical attempt. Automatic audience association updates destination tracking, not new-response count. |
| P1 | Reactions and thread mute exist in server/types; latest chat timeline shows comments, not a full reaction/mute control | Wire compact existing-style controls inline after play rather than claim a full UI exists. API still implements both. |
| P1 | Provider fetch cache/serialization is process-local, Chess.com import route public, Lichess fetched from browser; generic errors | Authenticated server-side imports, dedupe, bounded requests and shared abuse controls. Explicit not found / throttled / upstream unavailable. |
| P1 | Report accepts arbitrary subject string, only profile UI actually uses it; script inspects restricted reports | Validate subject visibility and type; restricted moderator interface/export, audit access. Wire reporting from position/chat if desired without expanding V1 UX. |
| P1 | Group and friendship status histories and privacy policy are encoded in UI/server conventions; no real RDBMS migrations | Preserve request IDs, membership generations, stale actions, old-link redirects, ownership transfer, deletion cleanup; tests prove parity. |
| P1 | No actual browser automation of new production auth, DB and provider integration | Two real devices, separate sessions, actual WhatsApp and Google round-trip are release gates. |

## 3. Architecture and repo layout

One deployable **modular monolith**, one database, one web app. No Kafka, Kubernetes, separate auth microservice, Redis requirement, GraphQL, WebSockets or event bus for V1. Backend on any long-running HTTPS/container host with outbound provider access; frontend can remain on Vercel.

```mermaid
flowchart LR
    A[Sender browser] --> W[Next.js existing UI / same-origin API proxy]
    B[Recipient browser / WhatsApp browser] --> W
    W --> F[FastAPI modular monolith]
    F --> PG[(PostgreSQL)]
    F --> G[Google OIDC]
    F --> C[Chess.com PubAPI]
    F --> L[Lichess public API]
    J[Optional Stockfish worker] --> PG
    F -. OAuth browser redirect .-> G
```

- Browser calls `/api/v1/*` on the **frontend origin**. A small audited Next route handler proxies only allowed API routes to the configured `SAMEMOVE_API_ORIGIN` over TLS; forwards method, query, body, cookies, Origin, CSRF/idempotency headers; preserves HTTP status, multi-value Set-Cookie and OAuth Location; disables Next/CDN caching and follows no upstream redirects. Use `redirect: "manual"` on BFF requests.
- FastAPI is the sole issuer/validator of sessions, domain logic, PGN/move truth and DB access. Proxy validates client origin for unsafe methods; forwards separately configured server-only BFF credential (strips any spoofable incoming headers); API verifies it and rejects direct public requests except health as appropriate. If private network available, additionally restrict ingress to proxy. Do not expose API secrets to JS. No browser CORS workaround or cross-site session cookies.
- Python 3.12 or 3.13, FastAPI, Pydantic v2, SQLAlchemy 2 async + asyncpg (one session per request/transaction), Alembic, PostgreSQL 16+ supported managed instance, HTTPX, Authlib/OIDC library, python-chess (review library licenses before release), pytest + httpx + real PostgreSQL for integration. Pin compatible versions in a lockfile. Stockfish worker optional, not used during play.
- Domain routers call services; services depend on repositories/transaction and policy helpers; schemas are separate from ORM. Avoid blindly serializing ORM models. Use explicit allowlisted Pydantic response types. Use FastAPI OpenAPI generation, generated TS types (e.g. openapi-typescript), snapshot contract checks.
- Connection pool bounded based on worker count and DB capacity; separate migration role and runtime role, no DDL or superuser in runtime.

```text
sm-app/
  src/                          # existing Next.js app; preserve styling/screens
    app/api/v1/[...path]/route.ts # thin BFF, no business logic
    lib/api/                     # typed client, adapter, errors
    lib/store.tsx                # existing context → query/cache/route hooks
  backend/
    pyproject.toml
    <lockfile>
    alembic.ini
    migrations/versions/
    app/
      main.py                    # lifecycle, routers, middleware
      config.py
      db.py
      security/{oidc,sessions,csrf}.py
      api/v1/{auth,me,games,challenges,shares,responses,friends,groups,conversations,activity,reports}.py
      schemas/                   # request/response models
      models/                    # SQLAlchemy tables/constraints
      services/{identity,imports,chess,challenge,relationships,groups,messaging,tracking,moderation}.py
      policies/                  # can_preview/can_post/can_reveal/can_discuss
      repositories/
      providers/{chesscom,lichess}.py
      workers/analysis.py        # optional separate process, same package
    tests/{unit,integration,contract}/
    Dockerfile
    README.md
  docker-compose.yml             # backend + postgres, optional analysis worker
  docs/backend-v1-spec.md
```

Start with one backend process, one DB in the same region, one worker only if engine grading is enabled. Horizontal scale remains possible because session/business state is in PostgreSQL. No request-local memory as a source of truth.

## 4. Authentication, onboarding and trust

### 4.1 Google OAuth 2.0 / OpenID Connect

Use authorization-code flow for a confidential web client, PKCE S256, state + nonce. Minimum scope `openid profile` (email only if a later explicitly justified feature needs it). Follow OIDC discovery at Google's fixed issuer and use a vetted library to validate signature via JWKS, issuer, audience/client id, expiry, nonce (and azp where applicable). Use `(issuer, subject)` as user identity; email/display name/chess username are not identity keys. Never accept client-supplied Google sub or link accounts by matching a handle/email.

1. Browser visits `GET /api/v1/auth/google/start?next=/play/<share>`. Server validates a same-origin relative destination against route/query allowlists (see §2). Generate random flow handle, state, nonce and PKCE verifier; store server-side with 10-minute expiry, browser binding and single-use consumption. Store hash of flow handle/state; verifier server-only (encrypt at rest if required by chosen DB posture). Set short-lived host-only HttpOnly Secure SameSite=Lax flow cookie. Redirect to Google.
2. Register exactly `https://<frontend-domain>/api/v1/auth/google/callback` as Google web-client redirect URI. Local/staging/prod separate OAuth clients and origins. Do not use arbitrary preview URLs or forwarded Host to build callback.
3. Google redirects the browser to callback through BFF. Atomically validate cookie binding, state, expiry and consume flow once **before** token exchange. Exchange code server-side with verifier; validate ID token via library as above. Invalid/replayed state, code, issuer/audience/nonce, revoked or cancelled consent → sanitized error; preserve safe next path for retry when possible. Do not store Google access/refresh tokens; no offline Google permissions needed.
4. Insert/find identity + stable user in one DB transaction, enforce identity unique key. Return user with nullable normalized handle if first time; simultaneous sign-ins for same sub converge. Issue fresh random 256-bit opaque session token, store digest only; rotate prior browser session (no fixation). No JWT or Google token in browser storage. Set `__Host-samemove_session` (HTTPS, HttpOnly, Secure, SameSite=Lax, Path=/, no Domain, 30d absolute; 7d idle with throttled last-seen update — recommended initial values).
5. If handle missing, redirect to `/username?next=<encoded-safe-next>`; else 303 to safe next. Handle validation 3–18 lowercase ASCII letters, digits, underscore; strip leading @/whitespace, reserved names (admin, samemove, fixture names) and DB unique. Return 409 HANDLE_TAKEN if racing; do not expose any other identity data. Unnamed user can access only session, username, logout, incomplete-account deletion, and safe anonymous previews; other mutations require named session.
6. App reads session state (anonymous / needsUsername / authenticated), no Google identity tokens. Google login is always optional until a recipient wants to play. No chess credentials required. A user who opens a challenge in WhatsApp's in-app browser may need to choose “Open in browser”; expose simple instructions and copy-link fallback if Google rejects the embedded user-agent; never attempt to bypass Google's browser restrictions. OAuth consent screen, authorized domain, homepage, privacy policy and terms must be configured before external beta; verify tester-list/consent publishing status with actual Google accounts.
7. Logout revokes only current session and expires cookie; logout-all revokes all user's sessions. Browser tabs clear scoped caches upon expiry/session identity switch. Account deletion requires typed handle (or DELETE for unfinished account) and fresh same-subject OAuth reauthentication within 10 minutes; use `purpose=reauth` and safe return to delete screen. No deletion of Google/Chess.com/Lichess accounts.

Cookie session is same-origin, so unsafe POST/PATCH/PUT/DELETE require exact configured Origin (including allowed scheme/port), proper JSON content type, session-bound CSRF token obtained via session/bootstrap and custom header (derive via HMAC with a server-only CSRF key and high-entropy session ID, compare constant-time; no CSRF secret in localStorage). Reject cross-site/absent Origin for browser writes, even with cookie. OAuth callback uses state binding, not CSRF header. Local testing uses explicitly configured localhost HTTP cookie name without Secure only in dev; fail closed in deployed environments. No production `demoLogin` endpoint. Integration tests can inject identity/session through test fixtures (never shipped route).

### 4.2 Identity and profile

Stable internal UUID. OAuth identity independent of SameMove handle; handle rename does not affect links/foreign keys. Public person DTO = UUID + handle only. Own profile can expose optional provider shortcut handles and preferences. Chess.com PubAPI supplies public data; it is **not** proof of control. Lichess public lookup also not verification. Own-games-only is a V1 product policy, not a claim that public lookup verifies ownership. For V1, require the sender to declare their provider username, fetch/validate the completed game where it appears as White or Black, infer side from that match, and record the handle at import; do not let the caller choose the opponent's side or deliberately look up another player. PGN requires matching player header under the same policy. A recipient does not need to set a chess handle. Do not turn a chess username into login identity or enforce uniqueness across users unless verified ownership is designed.

## 5. PostgreSQL relational schema

Typed tables; UUID v4 generated consistently in app/DB, `timestamptz` UTC, FK indices, check constraints, bounded strings, created/updated timestamps. HTTP compatibility DTOs use camelCase and epoch milliseconds as the baseline; never store display strings like “2 days ago” as truth. Nullable fields only where meaningful. No JSON array of replies/members/deliveries and no global state JSON. JSONB allowed for immutable engine payloads, typed event metadata, and idempotent response receipts.

| Table | Key fields (besides timestamps) | Critical constraints / purpose |
|---|---|---|
| users | id PK, handle nullable, status active/deleting, updated_at | normalized handle UNIQUE (multiple NULL allowed), CHECK regex; immutable id. |
| oauth_identities | id, user_id FK, issuer, subject | UNIQUE(issuer,subject); one Google identity per account in V1; cascade on delete. |
| auth_flows | id, flow_token_hash, state_hash, nonce, pkce_verifier, next_path, purpose, bound_user_id nullable, expires_at, consumed_at | unique hash, atomic one-time consume; prune expired rows. Never expose flow secrets. |
| sessions | id, user_id, token_hash, auth_at, last_seen_at, expires_at, revoked_at | unique token_hash; index user_id + revoked_at; revoke atomically; prune expiry. |
| user_preferences | user_id PK FK, activity, invites, discussions booleans | default true; mute applies to notifications, not read rights. |
| chess_handles | user_id, provider, username, verification_status (unverified only for V1) | PK(user_id,provider); private lookup shortcuts; check provider/normalized name. |
| imported_games | id, owner_id, provider, external_key nullable, canonical_url nullable, imported_for nullable, selected_side, raw_pgn, replay_pgn, pgn_hash, white_name, black_name, result, time_control, finished_at nullable, source_verified, hidden_at nullable | immutable validated content; unique (owner,provider,external_key,side) for provider rows, (owner,pgn_hash,side) for manual rows; index (owner,hidden_at,finished_at,id). Source verified = upstream fetched, never ownership; expose this distinction in UI, not “verified my game”. Keep referenced rows when hidden. |
| drafts | user_id PK, game_id, ply_index, question, note, include_link, revision, updated_at | owner-matching composite FK to imported game; one resumable draft/user, CAS revision. |
| challenges | id PK, owner_id, game_id, ply_index, fen, side_to_move, move_number, answer_uci, answer_san, question, private_note, include_source_link, closed_at, expires_at nullable | owner-matching game FK, immutable position/record once published; index owner,created_at,id; closed status distinct from revoked link. |
| friendships | id PK (request generation), requester_id, addressee_id, user_low, user_high, status pending/accepted/declined/cancelled, updated_at | canonical ordered pair UNIQUE, CHECK requester≠addressee and ordered pair matches users; replace request id for new cycle (or retain history with partial unique current pair, but only latest shown). |
| blocks | blocker_id, blocked_id, created_at | PK ordered directional pair, no self; access check both directions. |
| groups | id, name, owner_id, archived_at | owner is active member of nonarchived group (transactional invariant; add deferred constraint trigger or service checks); index owner,archived_at. |
| group_memberships | id PK (generation), group_id, user_id, state invited/requested/active/left, request_kind, invited_by, requested_at, joined_at, resolved_at, resolution, left_at, muted_at | partial UNIQUE(group_id,user_id) WHERE state <> 'left'; rejoin gets NEW id; group cap counts all non-left, lock group for updates. Owner of a nonarchived group is active; archived owner may leave. |
| group_invites | id (unguessable random UUID/token), group_id, created_by, revoked_at | partial unique active invite per group, rotate atomically; preview only minimal dto; active members may obtain/share the current join link; only owner may rotate. |
| challenge_shares | id PK (random UUID, link capability for external), challenge_id, kind link/direct/group, target_user_id nullable, group_id nullable, created_at, revoked_at | CHECK kind/target combination; partial uniques for one active link per challenge, one active direct target, one active group target; unique(id,challenge_id) for delivery FK. IDs not authorization except valid active external link. |
| share_eligibility | share_id, user_id, membership_id nullable | PK(share_id,user_id); snapshot active group member generations at share time (includes sender), direct target only; link recipients created on accept, not anonymous visit. Validate membership belongs to the same group/user. |
| attempts | id, challenge_id, respondent_id, uci, san, created_at, author_read_at nullable | **UNIQUE(challenge_id,respondent_id)**, immutable UCI/SAN; no owner attempt; unique(id,challenge_id,respondent_id) for composite FK. |
| conversations | id, kind personal/group, user_low/user_high nullable, group_id nullable | partial unique sorted user pair / group; check matching target fields, no self; group conversation created with group; personal get-or-create on friendship or direct/link delivery. |
| position_threads | id, share_id, conversation_id, recipient_id nullable | unique group thread per share (recipient NULL) and unique (share,recipient) per direct/link recipient. Link respondents never share a thread. Link same sender/peer maps to same personal chat. |
| deliveries | id, share_id, challenge_id, recipient_id, thread_id, attempt_id nullable, read_at, dismissed_at, posted_at, revoked_at nullable, created_at | UNIQUE(share_id,recipient_id), composite FK(share_id,challenge_id) and FK(attempt_id,challenge_id,recipient_id) enforce same challenge/player; posted iff attempt referenced and posted_at set; non-null thread valid for share/recipient. Association is automatic for eligible existing deliveries; no per-channel consent or additional attempt. Maintain attempt_id and posted_at to preserve audience visibility after close/revoke, never create unknown link deliveries. |
| messages | id, conversation_id, thread_id nullable, author_id, body, created_at | ordinary chat when no thread; position reply otherwise. Thread must belong to conversation (composite FK). Index conversation,created_at,id and thread,created_at,id; 1–500 text. |
| thread_reactions | id, thread_id, user_id, emoji, created_at | unique(thread_id,user_id,emoji); enum whitelist; explicit set/unset, same spoiler policy. |
| thread_mutes | thread_id,user_id,muted_at | PK(thread_id,user_id); private. |
| activity | id, recipient_id, actor_id, kind, challenge_id/share_id/thread_id/group_id/conversation_id/request_id/attempt_id as applicable, event_key, created_at, read_at | UNIQUE(recipient_id,event_key); structured source IDs, no client-supplied href/text; projection builds safe text/link. Index (recipient_id,created_at,id), unread partial index. One move event/attempt. |
| reports | id, reporter_id nullable, subject_type, subject_id (or restricted snapshot), reason, status, created_at, resolved_at | dedup report per reporter/subject/day in service or indexed daily key; moderator-only access, retention policy. Cannot read another user's reports. |
| idempotency_keys | user_id, key, operation, request_hash, result_resource_id/result metadata, created_at, expires_at | PK(user_id,key); only replay when hash+operation match; no saved sensitive view payload; expiry 24h initial. |
| analysis_jobs, analysis_results (optional graded feature) | challenge_id, kind position/game, engine/version, status, attempts, lease_until, result JSONB, error code | unique job/result identity (challenge,kind,engine_version); pending/ready/failed; bounded worker. |
| rate_limit_buckets | principal hash, action, window_start, count | composite PK; atomic increments and TTL pruning; initial config-based limits. |

Key invariants implemented in DB plus service policy, not solely frontend. Example indexes (column names as above; migrations implement complete DDL):

```sql
ALTER TABLE attempts ADD CONSTRAINT one_move_per_player
  UNIQUE (challenge_id, respondent_id);
ALTER TABLE deliveries ADD CONSTRAINT one_delivery_per_share_recipient
  UNIQUE (share_id, recipient_id);
CREATE UNIQUE INDEX active_group_membership
  ON group_memberships(group_id, user_id) WHERE state <> 'left';
CREATE UNIQUE INDEX active_public_link
  ON challenge_shares(challenge_id)
  WHERE kind = 'link' AND revoked_at IS NULL;
CREATE UNIQUE INDEX active_direct_share
  ON challenge_shares(challenge_id, target_user_id)
  WHERE kind = 'direct' AND revoked_at IS NULL;
CREATE UNIQUE INDEX active_group_share
  ON challenge_shares(challenge_id, group_id)
  WHERE kind = 'group' AND revoked_at IS NULL;
CREATE UNIQUE INDEX group_share_thread
  ON position_threads(share_id) WHERE recipient_id IS NULL;
CREATE UNIQUE INDEX personal_share_thread
  ON position_threads(share_id, recipient_id) WHERE recipient_id IS NOT NULL;
```

```mermaid
erDiagram
    USERS ||--o{ OAUTH_IDENTITIES : authenticates
    USERS ||--o{ SESSIONS : has
    USERS ||--o{ IMPORTED_GAMES : owns
    IMPORTED_GAMES ||--o{ CHALLENGES : source
    USERS ||--o{ CHALLENGES : publishes
    CHALLENGES ||--o{ CHALLENGE_SHARES : distributes
    CHALLENGES ||--o{ ATTEMPTS : receives
    USERS ||--o{ ATTEMPTS : submits
    CHALLENGE_SHARES ||--o{ SHARE_ELIGIBILITY : snapshots
    CHALLENGE_SHARES ||--o{ DELIVERIES : delivers
    ATTEMPTS o|--o{ DELIVERIES : posted_as
    GROUPS ||--o{ GROUP_MEMBERSHIPS : contains
    GROUP_MEMBERSHIPS o|--o{ SHARE_ELIGIBILITY : generation
    CONVERSATIONS ||--o{ POSITION_THREADS : houses
    CHALLENGE_SHARES ||--o{ POSITION_THREADS : scopes
    CONVERSATIONS ||--o{ MESSAGES : contains
    POSITION_THREADS o|--o{ MESSAGES : quotes
```

**Delete/retention policy:** a standalone challenge has no user-facing hard-delete action; closing preserves records. Account deletion is a separate privacy operation: use explicit service transaction for cross-entity cleanup, FK cascade for exclusively owned child rows, restrict references where transfer/preserve is required, cascade challenge→shares/deliveries/attempts/threads, delete authored messages/reactions and direct chat with deleted participant, remove memberships/friendships/blocks/activity/sessions/identities/imports/drafts. Transfer owned groups deterministically to longest-tenured surviving active member (tie by id), rotate invite, cancel pending invitations issued by deleted owner, reroute eligible pending join requests; remove group if no surviving active member. Other users' group messages and their challenges survive. Retain other reporters' restricted moderation records only via redacted snapshots per explicitly published retention policy. Revoke sessions immediately and ensure delete vs concurrent writes is safe. Set backup expiry/retention and disclose it; do not claim deleted data vanishes instantaneously from backups. Expire OAuth flows, idempotency records and stale sessions with periodic job. Do not automatically expire published games or challenges except explicitly configured expiry. Clear workspace marks library rows hidden and removes draft; published records remain retrievable solely through authorized reveal/owner routes.

## 6. Domain state, policy and transactional invariants

### 6.1 Source, game and challenge

- Import a public provider game or single pasted PGN (max 100,000 chars/UTF-8 byte cap; 1 finished standard game, at least 1 legal move; reject unsupported variants, malformed/partial parser results, multiple games, result mismatch, missing/unfinished `*`). python-chess may collect parse errors rather than throw, so reject `game.errors`, parse exactly one game and reject unexpected tail. Accept legitimate resignations/draws even if final board not checkmate. Verify provider finished/standard metadata; for manual PGN only recorded finished result, labeled unverified.
- Validate/canonicalize provider link hosts/path/ID (Chess.com live/daily, Lichess canonical game ID; strip private suffixes/query fragments). No arbitrary URL fetching, redirect or external host controlled by input. For all modes require matching the sender's self-declared username in exactly one of White/Black and derive orientation; reject mismatches/ambiguous identity and missing participant headers rather than offer arbitrary perspective. Owner is SameMove authenticated user; source verification alone is not proof of chess account control.
- Server stores authoritative original game (private), normalized mainline replay PGN with no comments/NAGs/variations/identifying tags (only result, FEN/SetUp as needed), dedup keys and selected side. Result/metadata validated. PGN source URL returned only if creator opted in and reveal-authorized. Imported games list is owner-only. Cross-user import must perform independent provider/manual validation; never allow fetching arbitrary game row ids.
- Publish by owner game UUID + zero-based ply index before chosen move + question/note/link option (80/240 chars; blank question default). Verify selected turn equals selected side; derive board from replay mainline, persist full six-field FEN (ensure parity with chess.js en passant convention), side-to-move, move number, canonical SAN/UCI from actual next ply. Never accept caller-set FEN, original move, arbitrary replies or owner. No mutable edits to published board/game/question in V1; close or deliberately publish new challenge. The same game and ply can be republished as an independent challenge; do not constrain uniqueness to game/ply/FEN. Publish idempotency saves a single canonical ID for a retry. Clear completed draft only if same draft revision. Persist for cross-device replay.
- Challenge state open → closed / expired; independent external share revocation; close disallows new shares/accept/attempt and new association; already-associated authorized recipients may still read reveal and discuss; no standalone hard-delete action; external link disable only affects link, not direct/group audiences. Rotate link by revocation/new link; previously posted authorized user can still view old URL, no new participants.
- Optional analysis: omit evaluation until ready; engine only on creator's private game or authorized reveal/results. For final shared grades server worker computes legal moves, SAN, cp or mate (mover's perspective) and whole-game analysis (White perspective) using pinned Stockfish and depth/time budget; port current grading formula via golden tests. Never send complete evaluation to unplayed viewers. Keep best move and grades for actual authorized played moves only after posting. Browser-supplied grading cannot be trusted, including legal move lists. Optional worker uses DB job lease/idempotency, bounded CPU, `FOR UPDATE SKIP LOCKED`; failure never blocks publish/play. Owner-private suggestions (current client worker) may remain without publishing scores.

### 6.2 Share, accept, submit and automatic audience association

```mermaid
sequenceDiagram
  participant A as Sender (Alice)
  participant API as FastAPI
  participant DB as Postgres
  participant B as Recipient (Bob)
  A->>API: Import finished game; publish(gameId,ply)
  API->>DB: Persist validated game + canonical challenge
  A->>API: Create link OR send to friend/group
  API->>DB: Share + eligibility + deliveries + notices (transaction)
  A-->>B: WhatsApp link / inbox position
  B->>API: GET share preview (may be anonymous)
  API-->>B: Safe question, FEN, turn; no spoilers
  B->>API: Google login + username if needed
  B->>API: Accept share
  API->>DB: Get/create recipient delivery and thread
  B->>API: Submit legal UCI with idempotency key
  API->>DB: Insert unique attempt + associate all eligible deliveries + notify owner (transaction)
  API-->>B: Reveal and replay DTO
  A->>API: Refresh Responses
  API-->>A: One new unique respondent + destination progress
  B->>API: Open the same position in an eligible group
  API-->>B: Existing attempt + authorized group moves, no second play
```

- Direct share to accepted friend only; no automatic friendship from external acceptance. Group share to sender's **current active, nonarchived** group; snapshot membership ids of active unblocked members including sender. Precreate deliveries/threads/notifications for exact snapshot (exclude sender's delivery; UI owner group-post card is projection). When sending to a new eligible group or direct recipient, if a canonical attempt exists for that recipient already, associate that delivery immediately; do not ask them to play or attach again. A new group member not in the original snapshot is never eligible merely by joining. Future joins/rejoins cannot view historic position; prior membership id cannot be reused. Revoke/remove access on leave/removal and block. External link random share UUID has no recipient list until a named signed-in user explicitly accepts; preview visits do not create deliveries, threads, counts or friendship. Repeated accept is idempotent and marks opened. If the recipient already attempted this challenge elsewhere, accepting a currently active link associates the existing attempt and returns reveal; no anonymous or unaccepted external delivery is created.
- Attempt service acquires transaction locks (see §8), verifies named actor nonowner, share active or already-posted replay case, not blocked, live membership matches snapshot, delivery belongs to actor and has been accepted/read. Validate from stored FEN with python-chess `parse_uci` and `is_legal`, exact UCI (4–5 chars, promotion q/r/b/n), compute SAN, no engine. Invalid does not consume attempt. DB insert UNIQUE(challenge_id, respondent_id); in same commit associate all currently eligible known deliveries of that respondent with the inserted attempt, set posted_at, mark the actual viewed delivery read and clear its dismiss flag, mark its invitation read, distinguish automatic completion of other deliveries from explicitly opening them, create exactly one move event for owner. Never associate revoked, closed, blocked, ineligible or absent deliveries. No response or notification before commit.
- Retries: existing canonical attempt + same move returns authorized reveal without change; different requested UCI returns 409 ALREADY_PLAYED without overwriting. For an eligible active delivery, previously submitted move is associated automatically when sending, accepting, or committing; no manual attach UI or public attach endpoint is needed. A server-side idempotent reconciliation can repair an older delivery under the same policy; GET remains side-effect-free and must never associate new recipients. Sender total and unread count unique access-visible attempts, not number of posts. Serialize send/accept/lock/close/revoke on the canonical challenge and relevant group rows; the second transaction observes the first and completes eligible associations.
- Direct/link thread scope: sender + one recipient after recipient's canonical attempt has been associated; owner may read its own thread, but unplayed recipient sees no thread content or moves. Group share thread: sender with matching active snapshot membership plus all currently eligible snapshot members; canonical responses from ANY distribution channel appear for respondents eligible in this group. Viewers who have not yet played see only participation (counts or responder identities, never actual moves); after their own canonical attempt, they can see the group’s eligible responses and position discussion without another action. No content from a private one-to-one thread is automatically copied into group discussion. Owner's canonical read permitted only owner and only for eligible, unblocked posted respondents; hide responses existing solely in departed group audiences from owner dashboard if owner lost group eligibility (parity with current policy). Preserve one attempt globally even if visibility later changes.
- Dismiss is recipient-private inbox suppression; it is not rejection or deletion. Mark opened/accept again reactivates for active share. Sender sees waiting/opened/responded/unavailable, never dismiss bit. Distinguish inactive from waiting. A dismissed player's response still counts if associated; list known accepted link recipients only, never anonymous visits. Owner position tracking: per share audience (direct peer, group, external link), per recipient progress, unique attempt count, read state, same/different by UCI, dates.

### 6.3 Access matrix (server enforced on every read and write)

| Data / action | Anonymous with live external link | Signed-in eligible but not played | Canonical attempt associated & still authorized | Owner | Unrelated / blocked / removed |
|---|---|---|---|---|---|
| FEN, turn, question, sender handle | yes | yes | yes | yes | no |
| Accept or lock | sign in first | accept then legal one-time lock; existing attempt auto-associated | replay/idempotent only | no | no |
| Original move, PGN/replay, note, opted-in source link, grades | no | no | yes | yes | no |
| Other responses | no | no | same thread only, eligible respondents across audiences (direct/link only own response) | scoped unique visible respondents | no |
| Thread comments/reactions | no | no | authorized thread only | authorized thread only | no |
| Owner tracking, recipient read status, create/revoke link/close | no | no | no | yes | no |
| Group roster | minimal join preview only | pending request preview only; active roster only on membership | active roster scoped | active/pending management if group owner | no |

**Locked access matrix:** no preplay group move or discussion spoilers; show participation only. Automatic response association removes per-audience posting as a user-visible requirement; an unaccepted external link still requires acceptance.

For private share URLs signed-out UI may receive generic AUTH_REQUIRED without identifying challenge; after auth recheck, unauthorized returns generic 404. For closed public link with no posted recipient, generic unavailable. For blocked or removed users, deny read/write even for previous post as policy requires. HTTP status codes cannot leak existence of private object to unauthorized caller. No spoiler in list DTO, notifications, errors, chat thumbnails, OG metadata, hidden JSX/serialized props, browser network, WebSocket or logs. It is not possible to prevent searching publicly visible Chess.com games or use of a separate account/external engine; do not promise anti-cheat beyond in-app boundaries.

### 6.4 Relationships, groups, conversations

Friendship state: none → pending → accepted / declined / cancelled; accepted → removed; crossed requests converge atomically to accepted; outbound cancel and inbound accept/decline require exact generation ID, requester/addressee role; stale id = 409 REQUEST_CHANGED. Re-request after same-direction decline cooldown 7 days; latest resolved status shown for 30 days. Normalize sorted pair, unique index. No friendship on link acceptance. Exact username lookup after login, no global user enumeration. SameMove handle edits never break UUID links.

Group state: invited → requested → active or left with resolution (an invitation from the current owner can transition directly to active upon the invitee's acceptance); link requests begin requested; active → left. New membership generation when rejoining. Owner creates up to 20 active groups; max 25 non-left memberships including owner and pending. Any active member of a nonarchived group may invite their eligible accepted friends or respondents to their own challenge, or share the join link. Invitee acceptance of a non-owner invitation transitions the same membership generation to requested, not active; only the current owner can approve that request. Owner invitation counts as approval only if inviter is still owner when invitee accepts. Link requests are always subject to owner approval. No pending user may view group history, roster, positions or post. Notify owner when an invitee accepts a member invitation; notify invitee when owner decides. Inviter or owner can cancel an outstanding invitation, invitee can decline or withdraw, owner alone can accept/decline membership requests. Recheck active membership, blocks, cap, archive and exact generation transactionally. Decline/cancel/withdraw/approve/transfer/rotate/archive/mute/leave/remove otherwise follow current request generation policy; owner cannot leave active group without transfer/archive. Transfer to active unblocked member, rotate invite and reroute valid join requests; cancel blocked pending requests. An outstanding invitation from a member who left before invitee acceptance must not activate membership. Archived group is read-only for surviving active members (owner may leave after archive); no new posts/messages or joins; pending requests canceled. Joining/rejoining grants ordinary chat history only from that generation's joinedAt. Older position eligibility strictly by share snapshot. Active members can obtain/share the group link; owner alone rotates it; anonymous preview exposes no roster or positions.

Personal conversation lazily exists for accepted friends or a valid share delivery. General chat text only accepted friends (both directions unblocked); link-only peers can discuss that played position, not send unrestricted text. Prompt eligible non-friends to add each other after play; display existing pending/accepted/blocked state and never auto-send requests. Group general chat only active unblocked-viewable member, nonarchived for write. Conversation timeline merges position cards, general messages and scoped quoted position replies sorted by (created_at,id). Group members who have not played may read general messages; position-specific replies and moves follow the locked spoiler policy in §6.2; no per-audience manual post required. UI explicitly quote/select the position to keep context. Group ordinary chat may accidentally contain spoilers typed by users; UI guidance not to spoil; backend cannot infer all spoilers.

Blocking in either direction immediately hides profiles/requests/DMs, relevant challenge access, messages/reactions/activity and results; deletes friendship, cancels owner/member pending requests. Proposed improvement: revoke outstanding direct deliveries between blocked pair so unblocking cannot restore pending direct access. Unblock never restores friendship; old group visibility follows current membership and snapshot/policy; a still-valid public link may be explicitly accepted after unblock. Archived/removed details must recheck access, not rely on stale client caches. Record these decisions in tests.

Notifications in same transaction as domain change, no self/blocked actor, no duplicate first move. Recipient/actor and source IDs typed; page target derived safely. Preferences and group/thread mute suppress corresponding badge/activity display, not access to content or true Responses count. Friend requests in Friends badge; new unique attempts in Responses badge; inbox badge from unread invitations/chat/comments, avoid double counting move/friend-request notifications. Read activity by explicit IDs or read-through watermark captured by client, mark only caller rows. Keep resolved request links safe (e.g. /requests if group no longer accessible).

## 7. API contract — proposed /api/v1

**Wire rules:** frontend same-origin HTTPS; resource UUIDs except canonical chat key and invitation capability. JSON camelCase, epoch ms timestamps in DTOs to match existing frontend. `201` for newly created, `200` for reads/idempotent repeats, `204` for empty successful updates/deletes (adapter handles no body); `401` not signed in, `403` confirmed authenticated denial if no existence leak, `404` inaccessible/private/missing, `409` conflict, `422` schema/illegal move/PGN invalid, `429` with Retry-After, `502/503/504` provider/system transient. Pydantic strict types, reject unexpected fields; JSON/body limits. Error envelope `{ "error": { "code": "ALREADY_PLAYED", "message": "You already played this position.", "requestId": "...", "details": {} } }`; do not expose SQL or secret content. BFF forwards status/error; UI maps message.
- Auth legend: **A** public/optional session; **S** any session including unnamed; **U** named user; **O** owner; **E** eligible reader/writer under policy.
- All unsafe requests authenticated except Google flow; require CSRF + Origin. Idempotency-Key client-generated UUID for publish, send, import, attempt, comments, chat messages, report, group create and significant request commands. Semantic natural unique constraints for accept/automatic association, reactions, link and memberships. Same key with different payload → 409; register literal/static routes like /members/me before parameterized ones; retry allowed same key, never repeat side effect.
- Lists `?limit=20&cursor=...` (max 100); opaque cursor binds order/filter/viewer; stable descending (createdAt,id), chronological message pages via before cursor. Return `{items,nextCursor,total?}`; total only when needed; counts independent of page. No silent truncation. Do not include original PGN in list cards.
- Compatibility transition: introduce `GET /api/v1/bootstrap?token=&profile=&invite=` to return **current safe SocialView shape** for initial adapter parity, from SQL read projections. Temporary only in staging/private beta. No final production dashboard depends on downloading every history/full PGN (see §9). GET is side-effect free. Route-specific data in typed reads below; navigation poll `GET /api/v1/summary`, route-specific revalidate on demand. Generated OpenAPI and TS types become contract truth; this is planned contract, not yet generated server OpenAPI.

### 7.1 Auth, identity, games and dashboard read models

All paths are relative to `/api/v1`.

| Method, path | Auth | Request → response / behavior |
|---|---|---|
| GET /session | A | `{state, user?, needsName, csrfToken?, auth:{google:true}}`; user omitted if unfinished. |
| GET /auth/google/start | A/S | next; optional purpose=reauth for signed user → redirect Google + flow cookie. |
| GET /auth/google/callback | A | provider code/state or error → safe 303 + session, no JSON with tokens. |
| POST /auth/logout | A/S | idempotent revoke current, expire cookie, 204; anonymous logout only exact origin. |
| POST /auth/logout-all | S | revoke all own sessions, expire current. |
| PUT /me/username | S | {handle} → User; only initial claim/rename through profile policy. |
| GET/PATCH /me | S/U | own profile; patch {handle?, chesscom?: string/null, lichess?: string/null}; validate atomically. |
| GET/PATCH /me/preferences | U | {activity?,invites?,discussions?}; return own prefs. |
| DELETE /me | S | {confirm}; require recent reauth; delete in transaction, expire cookie. |
| GET /summary | A | signed status + inboxUnread, responsesUnread, incomingPending, counts; no histories/PGN. |
| GET /bootstrap | A | temporary compatibility SocialView, optional contextual token/profile/invite. |
| POST /games/import | U | discriminated import body below → persisted Game rows + checkedMonths/warning; idempotent. |
| GET /games | U | own visible game summaries, source filter + cursor. |
| GET /games/{gameId} | U | own Game detail, parsed plies or PGN; allow referenced record if needed for draft, no other user private library. |
| DELETE /games/{gameId} | U | hide library entry; preserve referenced published record. |
| DELETE /me/workspace | U | hide saved games + remove draft atomically; leave published positions intact. |
| GET /draft | U | own Draft or null + revision. |
| PUT /draft | U | {gameId,plyIndex,question,note,includeLink,expectedRevision}; validates side; returns Draft/new revision; stale 409. |
| DELETE /draft | U | {expectedRevision?}; clear own. |

Import request:
```json
{"mode":"player","provider":"chesscom","username":"alice","limit":20}
```
or link `{"mode":"link","provider":"chesscom","url":"https://www.chess.com/game/live/123","username":"alice","month":"2026-12"}` (username must be the sender's declared handle), PGN `{"mode":"pgn","pgn":"[White \"alice\"]\n[Black \"bob\"]\n[Result \"1-0\"]\n\n1. e4 e5 1-0","provider":"chesscom","username":"alice"}`. The backend matches the sender's identity to a participant and derives the side; reject a game that does not match. No arbitrary perspective endpoint. A providerless PGN requires a declared player name matching its header; verification depth pending §13. The existing player-import form sets saved provider shortcut after success (PATCH me or explicitly requested saveShortcut). Do not silently switch side or replace other records. Refresh dedups; `GET /games` displays stored games after logout/new device. Errors include GAME_NOT_YOURS, PROVIDER_PLAYER_NOT_FOUND, GAME_NOT_FOUND, INVALID_PGN, UNSUPPORTED_VARIANT, PROVIDER_RATE_LIMITED, PROVIDER_UNAVAILABLE.

### 7.2 Positions, share, delivery, response endpoints

| Method, path | Auth | Request → response / behavior |
|---|---|---|
| POST /challenges | U | {gameId,plyIndex,question,note,includeLink,draftRevision?} → {id,challenge}; validated, immutable snapshot. |
| GET /challenges/{id} | O | owner detail/management; no public lookup by canonical ID. |
| POST /challenges/{id}/shares/link | O | get/create active link → {shareId, url}; use canonical public origin. |
| POST /challenges/{id}/shares | O | {targetUserIds:[],groupIds:[]} → {shares:[...]}; <=25 per list; atomic all destinations. |
| DELETE /challenges/{id}/shares/link | O | revoke active external link(s), not others. |
| POST /challenges/{id}/close | O | close new participation across audiences; preserve posted history. |
| GET /shares/{shareId} | A/E | preview vs reveal DTO based on current actor and delivery; GET never accepts. |
| POST /shares/{shareId}/accept | U/E | return delivery and safe share view or existing reveal; explicit link accept, auto-associate prior canonical attempt. |
| POST /shares/{shareId}/attempts | U/E | {uci} → {attemptId, share: RevealView}; legal move, one canonical attempt and automatic eligible audience association. |
| PATCH /deliveries/{deliveryId} | U/E | {read:true?,dismissed:true?}; caller-owned delivery; private. |
| GET /responses | U | owner PositionSummary page (filters all/unshared/waiting/new/closed, search question/peer, order activity); counts independent of pagination. |
| GET /responses/{challengeId} | O | owner PositionResult detail: full authorized comparison, tracking, destination counts/reply read state, replay, thread link refs. |
| POST /responses/{challengeId}/read | O | {attemptIds:[...]} (visible returned DTO IDs) or {through: ms}; no marking newly arrived unseen replies. |
| POST /challenges/{id}/analysis | O | {kind:"position"|"game"} → 202 status or existing result; enqueue optional server worker, no client grade upload. |
| GET /challenges/{id}/analysis | O | owner job status; graded projection via share/results reads. |

Wire example: recipient before playing an external link:
```json
{
  "token":"5d2d0000-0000-4000-8000-000000000001",
  "shareId":"5d2d0000-0000-4000-8000-000000000001",
  "owner":"11111111-1111-4111-8111-111111111111",
  "creator":"alice",
  "question":"What would you play?",
  "fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "sideToMove":"w","moveNumber":1,"audience":"Private link",
  "accepted":false,"alreadyPlayed":false,"available":true
}
```
Use separate strict Pydantic `SharePreview`, `ShareReveal`, `OwnerChallenge` with discriminator/state; preview intentionally has no answer fields, game, note, source, grades or replies. Adapter converts to legacy `answerUci:"", answerSan:"", gamePgn:"", replies:[], plyIndex:0` only for old TS UI. After POST UCI, `ShareReveal` includes same fields plus actual answerSan/Uci, sanitized gamePgn, real plyIndex, opted-in sourceUrl/private note, posted threadId, replies of authorized thread participants, optional evaluation. Reply fields `{id, playerId, handle, san, uci, at, read}`, read only meaningful to author; do not leak other authors' read state. Canonical challenge id used for owner routing and thread/card focus, not authorization. `PositionSummary` has board snapshot, question, timestamps, state, link active, response/waiting/unavailable/unread/matching counts; no full PGN. `PositionResult` extends author detail with replies and `tracking:{everShared,destinations:[{id,kind,name,target?,at,open,threadId?,recipients:[{person,status,at}]}]}`. Keep current priority/dedup semantics in `position-results.ts`; use server counts for paginated list. Legacy DTO uses kind "circle"; canonical API can use "group", adapter maps.

### 7.3 Friends, requests, groups, block and moderation

| Method, path | Auth | Request → response / behavior |
|---|---|---|
| GET /people/{userId}; GET /people/by-handle/{handle} | U | exact lookup; public-safe Person and relationship/canInvite booleans, not private shortcuts. |
| GET /friends | U | accepted friend page, name filter. |
| POST /friends/requests | U | {targetId} → request; crossed pending requests converge. |
| PATCH /friends/requests/{requestId} | U | {decision:"accept"|"decline"|"cancel"}; role + current generation. |
| DELETE /friends/{peerId} | U | remove accepted relationship. |
| GET /requests | U | direction=incoming/outgoing, status=pending/resolved/all → SocialRequest page (latest per pair/group, resolved last 30d). |
| GET /groups | U | own active/pending groups, not other groups. |
| POST /groups | U | {name,targetIds:[]} → group id/view; transaction creates owner membership, conversation, invite. |
| GET /groups/{groupId} | E | active roster + shareable group link (owner includes pending approval queue) or pending minimal view; inaccessible 404. |
| POST /groups/{groupId}/invitations | U/E | {targetIds:[]} → membership request ids; active member only, eligible targets, nonarchived group. |
| GET /group-invites/{inviteToken} | A | minimal group/owner, signed viewer's status or unavailable. |
| POST /group-invites/{inviteToken}/requests | U | request membership (pending); return groupId and requestId; not joined yet. |
| PATCH /groups/{groupId}/memberships/{membershipId} | U/O | {decision:"accept"|"decline"|"cancel"}; invitation recipient accepts/declines; non-owner invitation acceptance transitions to requested; inviter or owner cancels pending invitation; only current owner approves/declines requested membership, applicant withdraws. |
| DELETE /groups/{groupId}/members/me | U/E | active member leaves; owner transfer/archive first. |
| DELETE /groups/{groupId}/members/{userId} | O | remove active member; pending transitions use membership request id above. |
| POST /groups/{groupId}/owner | O | {targetId}; transfer active unblocked member, rotate invite. |
| POST /groups/{groupId}/invite/rotate | O | return new token/URL, revoke old. |
| POST /groups/{groupId}/archive | O | mark archived + resolve pending requests. |
| PATCH /groups/{groupId}/my-settings | U/E | {muted:boolean}. |
| GET /blocks | U | own blocked people only. |
| PUT/DELETE /blocks/{userId} | U | block/unblock; pair policy and friendship/request cleanup. |
| POST /reports | U | {subjectType:"player"|"challenge"|"message",subjectId,reason} → 201/receipt; verify visible subject, dedup, abuse control. No normal read/list route for reports. |

### 7.4 Chat, discussion and activity

| Method, path | Auth | Request → response / behavior |
|---|---|---|
| GET /inbox | U | filter all/unread/personal/groups/your_turn, query, cursor → chat summary page with title, latest preview/time, unread, pending, membership, canSend. |
| GET /conversations/{chatKey} | E | viewer-facing chat key, safe header, position cards, timeline page (before cursor); pending group preview not history. |
| POST /conversations/{chatKey}/messages | E | {text} → message; strictly accepted friends or active nonarchived group. |
| GET /threads/{threadId} | E | authorized post-gated thread and paginated comments/reactions/moves. |
| POST /threads/{threadId}/comments | E | {text}, quote existing position, exact thread policy. |
| PUT /threads/{threadId}/reaction | E | {emoji,active:boolean}; emoji one of 👏 😂 🔥 🤯 ❤️; explicit idempotent set/unset. |
| PATCH /threads/{threadId}/my-settings | E | {muted:boolean}. |
| GET /activity | U | visible in-app activity page, unread counts; generated text and href. |
| POST /activity/read | U | {ids:[...]} up to 500, or {allThrough:ms}, optional threadId/conversation; caller only. |

Conversation DTO exported as `ConversationSummary` or `ConversationDetail`: same chat key `person-<peerUuid>`/ `group-<groupUuid>`, title, person/group, canSend, pending/unread, latestAt/preview, timeline discriminated union: `position` (safe card: share ID, canonical challenge ID for focus, question, creator, at, available, played, shared, progress, owner and unread; never raw PGN), `message` (id, author Person, text, at), `reply` (id, author, text, at, authorized thread/position reference). Group pending invite/request minimal. For owner group posts, project synthetic card id like current `own-<share>`; per-recipient direct/link sender card `out-<delivery>`. Store real rows, generate these projection IDs only. Chat unread uses structured activity kinds, no string-based access. After submitting, recipient can enter same chat and reply inline; no second discussion screen.

### 7.5 Full mutation migration matrix (43 names)

This table maps every action found in `social.ts::mutate`; adapt `useApp.act` centrally while screens migrate. All endpoints above are typed. A legacy adapter may translate response to `value` expected by old components and refresh affected reads; do not expose raw action dispatcher publicly in final version.

| Legacy action | New API / adapter transformation |
|---|---|
| demoLogin | REMOVE in deployed backend; tests fixture-auth only. Google start/callback + username claim. |
| name | PUT /me/username, handle. |
| logout | POST /auth/logout. |
| logoutAll | POST /auth/logout-all. |
| delete | DELETE /me, confirm + recent reauth. |
| profile | PATCH /me; atomic handle/shortcut patch. |
| preferences | PATCH /me/preferences. |
| friend | POST /friends/requests; target→targetId. |
| friendAccept | PATCH /friends/requests/{requestId}, accept. |
| friendDecline | same, decline. |
| friendRemove | if pending outgoing PATCH requestId cancel; if accepted DELETE /friends/{peerId}. |
| block | PUT /blocks/{target}; revoke pending direct delivery as policy. |
| unblock | DELETE /blocks/{target}. |
| report | POST /reports; parse old player:<id> into typed subject. |
| circleCreate | POST /groups; name, targets→targetIds; return groupId. |
| circleInvite | POST /groups/{circle}/invitations; targetIds. |
| circleRequest | POST /group-invites/{invite}/requests; return groupId, not active. |
| circleAnswer | PATCH /groups/{circle}/memberships/{requestId}; invite recipient accept/decline; accepted member invitation becomes pending owner approval. |
| circleApprove | PATCH same membership; current owner approves/declines accepted member invitations and join requests. |
| circleLeave | PATCH join/invite membership cancel/decline if pending (requestId required); else DELETE members/me. |
| circleRemove | PATCH invited membership cancel or requested decline; else DELETE active member by userId. |
| circleTransfer | POST /groups/{circle}/owner; targetId. |
| circleRotate | POST /groups/{circle}/invite/rotate. |
| circleArchive | POST /groups/{circle}/archive. |
| circleMute | PATCH /groups/{circle}/my-settings; mute→muted. |
| publish | POST /challenges; existing draft.game.id→gameId, fields; return canonical id. |
| attachEval | replace browser score upload with POST /challenges/{id}/analysis kind=position; optional worker. |
| attachGameEval | replace with same endpoint kind=game. |
| makeLink | POST /challenges/{challenge}/shares/link; return shareId. |
| send | POST /challenges/{challenge}/shares; targets/circles→targetUserIds/groupIds. |
| accept | POST /shares/{share}/accept. |
| lock | POST /shares/{share}/attempts; uci. |
| attach | REMOVE manual attach in production; adapter refreshes authorized share/reveal (POST accept for unaccepted link); existing canonical attempt is automatically associated. |
| revoke | DELETE /challenges/{challenge}/shares/link. |
| close | POST /challenges/{challenge}/close. |
| readDelivery | PATCH /deliveries/{delivery}, read=true. |
| dismiss | PATCH same, read=true and dismissed=true. |
| readActivity | POST /activity/read; ids or safe read-through watermark/threadId, explicit caller scope. |
| readChallenge | POST /responses/{challenge}/read; only delivered attempt ids/read-through timestamp. |
| comment | POST /threads/{thread}/comments; text. |
| reaction | PUT /threads/{thread}/reaction; replace toggle with explicit active state. |
| threadMute | PATCH /threads/{thread}/my-settings; muted. |
| chatSend | POST /conversations/{conversation}/messages; text. |

`SocialView` compatibility notes: preserve top-level user/needsName/demo=false/hostedDemo=false/google=true, players (only authorized references), challenges (owner canonical and delivery views), current (contextual share/owner challenge), friends, requests, blocks, circles, circleInvite, deliveries, sentDeliveries, threads, messages, activity, preferences, unread, profile. Current `Person`, `ChallengeView`, `DeliveryView`, `ThreadView`, `SocialRequest`, `PositionTracking`, `Evaluation` in the audited TypeScript files define shape details. Adapter maps absent optional fields correctly (do not pass null to places expecting undefined) and synthetic viewer IDs. Final typed reads replace this view rather than carrying a global state blob.

## 8. Database transaction and safety plan

- Every mutation resolves caller from session, checks active named account and policy **inside** DB transaction. No cookies, raw email, provider handles, or caller-provided owner IDs used for authorization. Deny by default at service/read-model layer, backend never trusts frontend filters. Separate Pydantic response types for preview/reveal/owner, anonymous/active/pending group. Test access matrix at HTTP level.
- Use an async SQLAlchemy transaction per command. For cross-object graph/eligibility operations and account delete, use SERIALIZABLE isolation with bounded retry (e.g., 3 attempts with jitter for SQLSTATE 40001/40P01); idempotency key stored atomically with result. Lock rows as needed in consistent order: involved user rows sorted UUID, group rows sorted, challenge row(s), shares/deliveries/membership rows. Identify candidates then re-read and recheck under transaction; use FK/unique conflict handling (ON CONFLICT or SAVEPOINT) rather than check-then-insert races. No external Google/provider/engine network calls inside a DB write transaction. For simple writes Read Committed with correct row lock/constraints is fine; use consistent read snapshot for multi-query projection if required; short-lived transactions only.
- Lock submit and close/revoke/send on same challenge row; group snapshot/archive/member changes serialized on group row; group attempt locks group then challenge, rechecks matching active membership. Block and friendship operations lock canonical participants; SERIALIZABLE retry handles graph conflicts. Group cap enforced while group locked. Recheck user deleting/session revocation before mutation. Handle concurrent account deletion vs cascading FKs by abort/retry or return unavailable.
- Atomic publish+draft clear; atomic multi-audience send (all valid or none; prevalidate recipients and dedupe arrays, check rate caps), share eligibility + deliveries + conversations/threads + activity within same commit. Link acceptance get-or-create one per (share,recipient). Automatic association on send, accept and first attempt uses delivery uniqueness and attempt uniqueness and locks the same challenge; duplicate canonical UCI never overwritten; notification event_key = attempt UUID + move kind. Use service-defined stable idempotent event keys for each real transition. No asynchronous notification bus needed for in-app updates.
- Idempotency keys scoped to actor/operation, 24h default TTL, request hash; for replay load persisted resource after permission check and construct fresh DTO, not cached privileged JSON. Handle ambiguous timeout after commit with key retry; natural uniqueness protects attempt even with new key. Concurrent same key different payload = conflict. Don't retry non-idempotent adapter toggles.
- Database schema migration ordering: 0001 users/identity/sessions/flows; 0002 games/drafts/challenges; 0003 relationships/groups/memberships/invites/conversations; 0004 shares/eligibility/attempts/threads/deliveries; 0005 messages/reactions/mutes/activity/reports/idempotency/rate_limits; 0006 optional analysis. Create all FK indexes, partial uniques and checks; test upgrade from empty and migration checks in CI. Run Alembic once in deployment job with migration role; runtime starts only if compatible schema; do not create_all on every boot.

## 9. Frontend integration without redesign

1. Freeze baseline tests and DTOs, separate types from mock files. Keep all five nav screens and components. Add same-origin typed API client centralizing CSRF/session, clear cache on identity change, structured errors, request abort/timeout, idempotency keys stable across retry. No browser bearer tokens or server credentials. BFF only forwards allowlisted paths; block generic proxy/SSRF.
2. Replace auth routes/buttons with FastAPI start/callback; update `destination()` safe parsing with route-specific search keys: /create/share token; /games circle/friend; /responses/[id] player; /chat/[id] position; /ending/[id] line only if authorized; preserve /c, /play, /reveal, /join. Disallow encoded slashes/backslashes/control characters/double escapes and arbitrary external redirects. Keep login/reauth error visible with retry and safe next.
3. First use SQL-backed bootstrap + `act()` migration matrix in adapter in **staging**, preserving UI expectations. Mutation returns resource id/value, then invalidates scoped read; do not apply late mutation response to new path or different user. Request generation/abort, mutation/read coordination, retry on focus. This is a temporary compatibility bridge, not a second business-logic implementation.
4. Games store: replace `importGames` network calls with POST /games/import; remove arbitrary side selection and other-player lookup, match own handle; load library/detail and draft from API. Keep board UI and private moment suggestions. `save` updates draft server-side with CAS; local text/selection cache is optional while unsaved. Show conflict/retry instead of overwriting another device. Current /games initially refreshes recent Chess.com games; use deduped saved library, no implicit deletion. Settings Clear becomes “Clear saved imports and unfinished draft” with explicit warning that published positions/replies survive. Logout clears local cache but server library/draft persist; update settings copy. Remove sample fallbacks in production.
5. Route-scope data: Games list, moment game detail, draft; share view and recipient cards; Responses summaries/detail; Inbox summaries + selected paged timeline; Friends & requests pages; Profile. Component useApp may remain context for session/nav and adapters. Split server DTO namespaces; move list filtering/counts to API; load more items without silently hiding old records. Make `readChallenge` send displayed IDs/watermark; mark only visible notifications. Preserve selected chat/share/respondent and board state on polling.
6. Poll lightweight /summary every 5–10 s while visible/authenticated; refresh active route-specific conversation/response/notifications (not all state) on focus, successful mutation and interval, with jitter/backoff on errors. Public link preview loads once/revalidate on auth, no global anonymous polling. Cursor pages appended older history, merge by stable ids. Show loading, unavailable/expired, login required, retry and empty states. WebSocket/SSE/push deferred.
7. Engine: keep creator-only local game scan/suggestions; replace `attachEval`/`attachGameEval` callers with optional analysis job request + status, and preserve no-analysis reveal path. Never fetch job result before reveal. Re-enable inline reactions/muting if needed. For legacy /talk and /inbox routes ensure correct redirect and query.
8. Before beta, remove Next business logic and imports of `lib/server/social.ts` from deployed routes, disable demo/password/sample flags, remove Blob/SQLite from beta runtime entirely. Retain old branch/fixtures for reference. No dual writes.

## 10. Provider integrations and operational defaults

**Chess.com**: use public archives `GET https://api.chess.com/pub/player/{name}/games/archives`, then monthly `/games/YYYY/MM` using explicit known host and validated periods. Port latest logic: newest first, max 4 recent archive months default and explicit month override for link; return up to 20 most recent finished standard games, exact URL match only; infer player side, accurate result/end time; provider may lag. No credentials/scraping. Use identifiable User-Agent and actual contact, serial requests, short TTL ~60s, coalesce identical lookups, timeouts 10s/request, bounded total <=60s, size cap on provider responses, no auto retries on 429; surface retry-after/wait.
**Lichess**: server GET canonical public game export `/game/export/{id}`, user game export `/api/games/user/{name}?max=20&finished=true&ongoing=false&evals=false&clocks=false` (public PGN/NDJSON with appropriate Accept); verify exact standard finished result, no variants/live/other side identity mismatch. Follow provider documented one-at-a-time requests and wait at least 60s after 429. Provider import via HTTPX with fixed hosts, no following arbitrary archive URLs or redirects, timeout/max bytes. Do not silently substitute sample game for provider failure. One import-capable process with per-provider semaphore/coalescing initially; if replicas added, make provider throttle cross-process before scaling imports. Persist validated rows in a short transaction after fetch, allow cached data where explicitly shown as stored games.
**PGN fallback:** same strict local server parser, no arbitrary URL in PGN tags fetched. Handle noninitial FEN/SetUp, legal en passant, underpromotion/castling, SAN check/mate notation, recorded resignation/draw, multiple games and malformed tail.

Initial configurable abuse limits (tune from metrics, not promised capacity): Google starts 10/IP/10 min and callback flow binding; exact handle lookup 30/user/min; imports 6/user/min and 30/hour/IP + provider serialized queue; new friend requests 20/user/hour with declined cooldown; invitations 40 fan-out events/user/hour; group max 25 non-left / 20 owned active; comment/reaction 12/user/thread/min, ordinary chat 20/user/min; reports 10/user/day and duplicate subject/day; publish 20/user/hour; anonymous share previews 60/IP/min. Use shared DB-backed fixed-window/token counters or edge limiter; address NAT/mobile with separate per-session checks, avoid trusting spoofed forwarded IP. Count actual commands including those producing zero notification, not only activity rows. Limits are initial engineering decisions, not product restrictions without review.
Input max 150 KB JSON except safely bounded provider responses, PGN 100,000 chars; question 80, note 240, group 48, chat/comment 500, report reason 500; plain text escaped in UI. Use TLS; managed DB encrypted storage + least privilege, private networking when available, secrets in deploy env; no log raw cookie, OAuth secrets/codes/nonce, private link capability tokens (redact route params), PGN, text, email or chess handles. Correlate request IDs, status, route templates, DB timings, provider errors and job state. Rate limit anonymous requests and backend direct access. Use CSP/Referrer-Policy no-referrer on invitation/reveal pages (never send secret share path to third-party); no third-party analytics containing puzzle URLs or unplayed content; no-store/private on auth/user/share/reveal. Generic OG card no hidden solution.
Health checks: `GET /healthz` liveness, `GET /readyz` DB SELECT 1 + schema compat; metrics HTTP volume/p95, 4xx/5xx, DB pool wait, rollback/conflict retries, attempts success, import success/429/timeouts, queue delay, auth failures, notification lag. Restricted admin report-review tool, operational backup/restore runbook and migration rollback strategy. Add alerts for DB/backup failures and sustained errors. Define retention for accounts, backups, reports and logs; publish privacy/terms, no unneeded OAuth scope.
Initial measurable beta goals: 95% of non-provider reads/writes under 500 ms backend at 20 concurrent active testers on deployment region; successful move appears on sender active Responses within 10s (polling), no lost writes; imports have visible loading and bounded timeout; page gracefully handles expired sessions/retry. Benchmark rather than claim already measured.

## 11. Tests and release acceptance

Keep existing TS legality/presentation tests. Port `tests/social.test.ts` scenarios as pytest against **actual PostgreSQL** (not SQLite substitute); use mocked Google/provider for deterministic tests and distinct opt-in live smoke. Build generated OpenAPI contract snapshots and TS client checks. Test migrations empty DB→head, constraints, indexes, seed only fixtures, stale membership, referential cleanup.

| Test category | Must pass |
|---|---|
| OAuth | New subject stable, repeat/concurrent login converges, state/nonce/PKCE mismatch/replayed state, invalid issuer/audience/signature/expiry, malicious next rejected and valid query preserved; cancellation returns to link; unnamed guard; unique handles racing; logout all isolates other users, recent reauth same subject for delete, stale session blocked. |
| Real game import | Chess.com recent/black/white, exact game URL & old month, Lichess lookup/link, PGN fallback, 429/404/timeouts/malformed, Chess.com finished/rules and participant matches, provider spoof/SSRF, duplicate reimport, cross-device library and inferred own side, reject other-player games, manual noninitial FEN, invalid result and multi PGN. |
| Publish | Correct pre-ply board/FEN/UCI/SAN (include en passant/promotion/castling); only sender's matched player side, owner game only; reject arbitrary/incomplete input; replay sanitized/private; repeated idempotency request yields same challenge. |
| External link | Anonymous preview safe; unfriended signup/accept returns to correct share; independent recipients cannot see each other's data; no automatic friendship; link visits not counted; revocation blocks new play, existing allowed posted history remains; create new link after revoke. |
| Attempts | Illegal move no row; concurrent two different moves for same challenge/user through direct, group, external → exactly one attempt, consistent original, one owner move event; retries no duplicates; automatic eligible association even if answered before group share; owner cannot submit; race send/accept/lock/close/revoke, unaccepted external link still cannot reveal; no duplicate per-audience notification. |
| Conversations | Direct friend messages, group active only, join status pending, group chat history from join, rejoin new generation, position quote/thread lock, block hides author, private link threads isolated, reply/reaction and mute idempotent, archived read-only; timeline chronological & paging. |
| Friend/group requests | Crossed requests, decline/cancel, stale ids, recent decline cooldown, pending previews only, cap races, request link rotate, member invitation cannot bypass owner approval, invitee consent required, owner invitation accepted while still owner, non-owner cannot approve, join approval/withdraw, transfer/leave/archive/removal, snapshot membership not inherited. |
| Sender responses | Unique respondent vs destination counts, opened/waiting/unavailable, no dismiss info, no anonymous count, same/different, unread accurate when new response arrives during read, block/removal, author-only access, optional analysis hidden until posted. |
| Privacy & deletion | HTTP-level attempted IDOR across all detail/list/command routes; no raw spoilers on any pre-play payload/error/OG; account delete with groups transfer, history survival and sessions revoke; report data restricted; CSRF, Origin spoof, rate limit, no public debug fixtures. |
| Integration/ops | DB transaction rollback on partial invalid multi-send, concurrent constraints across workers, retry after timeouts, readiness DB outage, migrations, backup restore rehearsal, no state on host disk. |

**Acceptance script (actual browser/devices):**
1. Fresh staging DB, production-mode UI, real Google test-user OAuth on two separate accounts/browsers. Both choose names.
2. Alice enters her public Chess.com username, imports real games, selects a black/white position, publishes. Close tab/reopen; imported list and published response entry still there. Generate external link, send to Bob via WhatsApp. Test in-phone browser and system-browser fallback for Google.
3. Bob (no friendship) opens link, sees no solution network payload, signs in, accepts, selects one legal move, submits. Original move and game ending replay correct. Bob cannot make another move; Alice sees the real move/notification in Responses within polling interval, side-by-side comparison and discussion.
4. Both exchange friend requests; create group with third account, accept invitations, share same or another position. Test automatic cross-audience group responses (dedup without manual attach), pending/late group member cannot view older position, send message and quoted reply. Disable link, close puzzle, test reads. Block/unblock, profile edits, logout-all, delete disposable user.
5. Restart backend/redeploy frontend; games, challenges, attempts, conversations survive in PostgreSQL. Record smoke evidence (not credentials). Repeat on real Android/iOS browsers and desktop at widths; focus on loading/error/deny empty states, mobile boards and WhatsApp link continuation.

## 12. Build plan / definition of done

| Stage | Deliverable / exit criteria |
|---|---|
| 0. Freeze and prepare | This spec plus complete route/action inventory; retain baseline branch and 60 passing checks; choose frontend public domain/API host/DB provider; create staging Google project and separate staging DB. No production mock data. |
| 1. Foundation | `backend/` FastAPI skeleton, config validation, health, SQLAlchemy/Alembic, Docker Compose Postgres, CI with test DB, initial identity/games schema. |
| 2. Real identity and games | OAuth + cookie/CSRF/username/profile/session, same-origin Next BFF, provider + PGN imports, persistent library/draft. Google real credential staging test. |
| 3. Core loop | Challenge publish/preview/share/accept/legal attempt/automatic audience association/replay/Responses, scoped projections, constraints + concurrency tests. Two independent Google user smoke via external link. **Demo milestone.** |
| 4. Social parity | Friends/requests/group membership generations, share fan-out, unified inbox/chat and position reply, notifications, link/group management, preferences. Port all relevant TS behavior tests. |
| 5. Privacy & beta cutover | Blocks/report, delete/reauth/transfer, stats read semantics, paged route APIs + summary poll, remove global bootstrap from production, remove demo/samples, structured logging/limits/backup/ops, real mobile QA. |
| Optional polish | Server Stockfish grading/replay chart worker, verified provider ownership, push/email notification, advanced search and scale work after validated core. |

**Cutover:** do not replace the live demo automatically or merge main. Build in separate backend working branch based on audited branch; staging environment isolated. Existing demo password accounts are **not verified Google identities**. Default beta starts fresh; do not import demo passwords/session tokens or claim an account merely because Google/user selected same username. If actual demo users want to retain challenges, explicitly authorize a one-time secured export/import, verify each source account owner by authenticated demo session plus new OAuth account (no handle matching), map user IDs and all foreign keys with dry-run validation; preserve share token IDs only if privacy/consent allow; disable demo sessions, check orphan/duplicate counts, compare known moves, back up before cutover, no dual-write. Imported tab-local games must be reimported or explicitly uploaded by owner; no promise they exist in server snapshot.
**Definition of done:** every production frontend page has real API contract and relevant policy tests; 42 non-demo action names covered or intentionally replaced (engine jobs, manual attach removal); actual Postgres persists and deduplicates the core loop under concurrent writes; real multi-device OAuth/WhatsApp flow verified; all user data flows from API, no direct client DB write, no fabricated demo responses; deployed health/monitoring/backups/basic abuse control confirmed. Document deviations before release.

## 13. Implementation defaults and release prerequisites

- Keep Next.js on Vercel; backend host and managed PostgreSQL provider remain choices (no provisioning assumed). Web/PWA scope is locked: one origin via BFF and a server cookie; not browser-stored JWT. Google only for V1 auth. Keep business endpoints, authorization and user identity independent of transport/session adapter so a future native client can reuse them.
- Persist user game library and one resumable server draft. Own-games-only is locked: self-declared chess account with server-side participant/side match; verified account ownership is deferred. Public provider fetch alone cannot prove possession of account.
- Use normalized relational DB + audience deliveries/thread boundary, not a separate discussion destination. Link-only position discussion plus Add friend prompt; no arbitrary DMs.
- Automatic association across eligible deliveries is locked; no separate response notification or extra turn. Block revokes pending direct delivery; existing reveal respects current access. Close-only for published positions; recent reauth for account deletion. See §1.1 for all locked product decisions.
- Fresh beta DB by default; migration opt-in only with ownership proof. Keep engine grading optional, server-authoritative if displayed; classic compare/replay required regardless.
- Proposed limits, retention and latency targets are starting values, not measured promises or final product/retention policy. Confirm actual hosting, public origin, privacy policy/consent and provider testing before launch.

All product and API/authentication scope questions have been resolved. Native OAuth registration, device-token issuance/rotation/revocation and native redirect handling are explicitly deferred. Hosting provider, real OAuth configuration, deployment origin and release testing are environmental prerequisites rather than unresolved V1 product decisions.

### Primary references checked during audit

- Google: [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [OAuth policies and browser requirements](https://developers.google.com/identity/protocols/oauth2/policies).
- [FastAPI routers and dependencies](https://fastapi.tiangolo.com/tutorial/bigger-applications/); [Authlib Starlette integration](https://docs.authlib.org/en/v1.7.0/oauth2/client/web/starlette.html).
- [SQLAlchemy async session/transaction guidance](https://docs.sqlalchemy.org/en/20/orm/extensions/asyncio.html); [Alembic migrations](https://alembic.sqlalchemy.org/en/latest/tutorial.html).
- PostgreSQL [constraints](https://www.postgresql.org/docs/current/ddl-constraints.html), [partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html), [row locking](https://www.postgresql.org/docs/current/explicit-locking.html).
- [Chess.com PubAPI](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it); [Lichess API tips](https://lichess.org/page/api-tips); [python-chess PGN parser](https://python-chess.readthedocs.io/en/latest/pgn.html).

**Source of record:** the audited Git commit; no backend or frontend runtime changes were made as part of this spec.

### Implementation update (V1 beta)
The existing frontend has an explicit V1 build-time switch and a same-origin BFF. Migration 0002 adds the relational social graph and audiences. Core typed routes are implemented; the existing screens use a scoped compatibility projection and command adapter for social interactions while preserving UI. See backend/README.md for Railway/Vercel configuration, acceptance tests, and known beta boundaries. The old demo is not a migration source. Real OAuth and live provider acceptance are deployment-dependent.

### Pre-production hardening update
Migration 0003 adds a projection invalidation clock plus ordered access-path indexes. Conditional polling avoids rebuilding unchanged snapshots and MVCC reads no longer serialize with graph writes. Rate limits are account/network based, overload and import concurrency bounded, request errors sanitized/correlated. The frontend can browse older games and authored challenges through cursor endpoints. Existing API contracts remain available; the bounded compatibility projection and commands are intentionally retained for the small V1 beta. Read delivery/discussion history is still a recent window, not full cursor paging of every chat. See the backend README's release gate.
