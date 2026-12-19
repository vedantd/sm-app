# SameMove

Responsive Next.js frontend for sharing one position from a finished game. The person receiving a link gets one confirmed move before seeing the original game and friends’ replies.

## Run locally

Use Node.js 22 or 24 and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The walkthrough is at [/map](http://localhost:3000/map). For a quick recipient test, open [/c/maya32](http://localhost:3000/c/maya32) and try moving the rook from e2 to b2 or e8 with different local usernames.

On wider screens, the board sits beside the move list and challenge controls. Use the left and right arrow keys to step through a game while picking a position or replaying it. On phones, the controls stack around the board and the Games, Inbox and Profile tabs sit at the bottom.

## Test a challenge in two tabs

1. In tab A choose **Create a challenge**, continue through the simulated Google step and pick a local username. No credentials are needed.
2. Pick **chesscat** to play as Black. Jump to move 4 to try castling. Review the position before and after the move, then choose **Use this position**.
3. Add a question and an optional note. Preview the board, create the link, copy it and open **View replies**.
4. Paste the link in a fresh tab B in the same browser profile, on the same host and port. If you duplicated tab A, use **Switch player in this tab** first. Sign up with a different username.
5. Tap e8 and g8, then **Lock in move**. Reopening the link shows the saved reply. Compare moves, step through the game and check tab A. To see the unread badge, leave the creator on the inbox list when another friend replies.
6. Try sharing the same link again or disabling it from the creator’s reply screen. Profile settings let you change your handle, sign out and delete the local profile.

## Game sources

- **Paste game link** accepts Lichess public game IDs and Chess.com live and daily game URLs. Lichess exports a game directly by ID. Chess.com requires a player username to match the URL against public archives. The default search covers the latest two archived months. Choose the UTC end month for an older game.
- **Find by player** reads recent public games directly in the browser and saves the handle for convenience. This does not establish ownership. Provider delays, CORS, throttling or blocked requests may prevent a lookup.
- **Paste PGN** works without a provider request. Use a single standard game with a result. You can load the included sample. A pasted result is unverified. Use only completed games.
- Original game links are opt-in and appear after submission. Set `NEXT_PUBLIC_APP_URL` to change the base for the generic Open Graph preview if using a different origin. Copied links use the actual browser origin.

## Frontend boundaries

Profiles, published challenges and replies share the browser’s `samemove-mock-v2` local storage key. The earlier mock key stays untouched. Each tab has a separate active player and session-scoped imported games and draft. Profile names are unique only within this demo. Anyone using the same browser profile can sign back in by handle.

Custom links do not transfer data across browsers or devices. The UI hides answers until submission, but browser storage is inspectable. Web Locks coordinate local writes where supported. Production still needs real identity, trusted completed-game verification, private server-side storage, access checks, and atomic one-attempt enforcement. The demo does not run an engine.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

The tests use chess.js and Node’s test runner. Provider tests use fixtures and make no network requests.
