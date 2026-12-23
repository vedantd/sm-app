# SameMove UI/UX audit — December 23, 2026

## Scope and design principle

Source-level walkthrough of the current PR #18 frontend, including primary,
secondary and legacy route families. This is a usability/interaction review,
supplemented by inspection of the initial CI mobile and desktop screenshots for Home, Activity, receipt, composer, reveal, daily review and results. It is not a measured user study or an exhaustive pixel-by-pixel inspection. The
existing visual identity, smooth board transitions, V7 highlight selection,
provider sync, sender evaluation and API/privacy model are preserved.

The primary product loop is **find a moment → share → friend plays → compare →
send one back**. Every screen should have a clear next action, put the social
payoff above analysis, and never reveal a solution before a player's attempt.
The board, not decorative headlines or explanatory copy, owns the available space.

## Receipt of a position (highest priority)

Previously, a generic tilted headline competed with the actual question. The
sender was repeated, the one-move side-to-move label was below the board, and
the calculation mode did not consistently show the player's color. The main
action disappeared during parts of the multi-move flow. Returning players saw
a non-playable invitation and had to click again.

The shared invitation now:
- Presents the sender, their actual question, your color, move number and
  response length in one compact header. The creator preview instead describes
  the side to move, without pretending the creator needs to play.
- Puts the board directly beneath these facts; a picked move has explicit SAN
  and a generously sized Change action.
- Keeps the primary action present and disabled during loading or before a
  selection. Multi-move progress, server defense, errors, retry, optional
  reasoning and early finish remain explicit. No takebacks after confirmation.
- Keeps guest vs sign-in choice after selecting a move, not before it; keeps the
  chosen move through authentication. In-app-browser notice and audience
  disclosure are retained.
- Goes directly to the reveal if this delivery already has a saved response.
  A different audience still requires explicit sharing of the previous
  canonical response; no implicit cross-audience publishing.
- Uses the same sender-first card in Home and Activity, with a position preview
  and color/length when authorized challenge metadata exists. Activity retains dates.

## Reveal (highest priority)

The old hero repeated the two move cards in prose; the board started replaying
without an explicit action, and the strongest continuation was hidden under
Engine analysis. Sender notes and send-back were below the deeper technical
sections.

The new information hierarchy:
1. Same/different first move, side-by-side moves; the line verdict if applicable.
2. One replay board, paused on the actual first move, with a directly playable
   Stockfish recommendation once analysis finishes (the Best move + SAN tab doubles as the replay action, rather than duplicating it). If the underlying search
   fails, retry without losing the social result. Explicit line selection still
   plays the line; step, pause, flip, and explore remain.
3. Sender note and your reasoning, eligible other responses (small groups open
   by default), actual-game replay, send-back or guest account claim.
4. Community comparison (where applicable), calculation grades/turning point,
   deeper Stockfish alternatives and comparison on demand, discussion and profile.

No evaluation is started on the unsubmitted invitation as a consequence of
these UI changes. No solution or other response is fetched/exposed earlier
than the existing authorization gate. A same move is not automatically a
sound move; the engine-based verdict is distinct. The engine recommendation
is displayed only when the search reports completion; it isn't a claim of
perfect play.

The creator's results are also paused initially. A mobile response selector is
available above the board when more than one person has played. It switches
the same board to the selected response without scrolling down and back up.
Filtering/grouping, responses and delivery management remain accessible below.

## Journey-wide audit and decisions

| Surface | Observed friction / risk | Priority | Decision |
|---|---|---|---|
| Landing / sample | Demo is playable before account creation, useful. The second entry path goes to sign-in; preserve the direct sample route. | P2 | Keep; later measure sample-to-real-challenge conversion rather than adding more hero text. |
| Sign-in / username / guest | Authentication is an interruption, but pending moves and guest path already preserve intent. Username setup remains necessary for identity. | P1 | Keep current contract; don't require provider OAuth to respond. |
| Shared public/legacy/private position / old notification | Generic question, duplicated identity, hidden side, unstable action; played invitation creates redundant click. | P0 | Fixed shared component and redirect. |
| Multi-move defense | Progress displayed but format and color unclear; primary action disappears while waiting. | P0 | Fixed stable action/status, format and side; retain early submit, retry and resume. |
| Home | Incoming and Activity cards communicated a question before its sender; quiet Home duplicated Pick from your games. | P1 | Shared card; suppress redundant game-library entry when next-step already links there; keep a single Activity shortcut in the mobile header or desktop title row. |
| Home highlights | Generic Your games link requires finding Highlights filter; share/dismiss need distinct targets. | P1 | Direct all-highlights link with filter preselected, preserved independent dismiss. |
| Game library | Recent and archive highlights are shown together; changing a filter after deep-link should be possible, not lock users into it. | P1 | Initial filter uses query; other filters remain available. |
| Import: Chess.com / Lichess / PGN / URL | Several paths meet at the game picker. Protect manual imports and connected-provider workflows; don't introduce a second chooser. | P2 | Keep; future consolidate provider management and show import-source failure recovery in-place. |
| Moment picker | Manual position choice and recommended moments coexist; motion should not obscure board state. | P1 | Already covered by PR #18: legal adjacent-animation, reduced-motion support, explicit share action. |
| Question composer | Fundamental single-move vs calculation format was inside Advanced options. | P1 | Format immediately visible; note, intended line, and source-game toggles remain advanced. Default remains one move. |
| Share / reshare | Default link supports external groups; direct/named destinations remain optional; don't undo the streamlined share receipt. | P1 | Preserve direct sharing and audience visibility. Future test actual WhatsApp/Instagram in-app browsers and native share-sheet conversion. |
| Reveal: recipient | Auto-replay competes with result; best move hidden; social information and next action buried. | P0 | Fixed hierarchy, static first frame, explicit one-tap best line, visible notes/group and send-back earlier. |
| Reveal: other replies / discussion | Small group requires expanding a move even for one response; large groups need aggregation. | P1 | Expand small groups only; preserve grouped list at scale and access checks; discussion remains optional. |
| Game ending | Dedicated actual-game replay is useful; don't make the whole game autoplay before players see the reveal. | P1 | Keep dedicated page and move link higher in reveal. |
| Results overview | List already has statuses, search and a clearly separate share glyph. | P2 | Keep; later test whether default filter should emphasize unseen responses versus all positions. |
| Results detail / outcome | Mobile response switch requires scrolling to list then back; initial autoplay removes first-move context. | P1 | Added quick response selector, paused initial board, open small grouped sets. Preserve engine on demand and outcome sharing. |
| Discover / public players / daily | Community/puzzles and real player posts serve different jobs; a small beta following feed can be empty. Daily reveal also autoplayed. | P1/P2 | Pause the initial daily solution and show the strongest engine move in its replay tab; keep feed tabs; later distinguish human challenges vs daily puzzles more clearly and audit search/follow empty states with larger data. |
| Profile / public profile / account edit | Own profile already combines public and private account sections; repeat identity navigation not needed. | P2 | Keep unified profile; future assess making connect-provider entry/action obvious for unconnected first-time users. |
| Activity / inbox updates | New/played/updates already grouped; historical inbox has separate legacy navigation. | P1 | Improved shared cards; retain old notification links and history. Longer term consolidate duplicate legacy labels once migration paths are no longer necessary. |
| Circles / people / requests / chat / talk / map / join | These are secondary or legacy flows, not essential to WhatsApp-first sharing. Removing routes would break old links or direct delivery. | P2 | Keep deep access; later hide unnecessary legacy navigation where safe and test circle invitations separately. |
| Settings / privacy / terms / deletion | Security/privacy actions need deliberate confirmations; click minimization is not appropriate here. | P2 | Preserve confirmation and guest data controls. |
| Accessibility & responsive | Tiny replay controls, narrow wraps, icon-only affordances, loading feedback and keyboard behavior need special attention on mobile. | P1 | 44px minimum review toolbar/preset and change targets, accessible controls, compact wrapping header, reduced motion from earlier PR. Full keyboard/screen reader/contrast sweep still outstanding. |

## Click savings (structural, not measured usability results)

| Task | Before | After |
|---|---|---|
| Reopen an already-played invitation | Open link, then See your move | Open link directly to reveal |
| Open all highlights | Your games, then Highlights filter | See all → filtered games |
| Choose a calculation challenge | Advanced options, then Prove your idea | Prove your idea directly |
| Watch the strongest continuation | Expand Engine analysis, then choose line | Tap Best move after search completes |
| Compare another creator response on mobile | Scroll to responses, pick, return to board | Choose from the selector above board |
| See a small group's actual participants | Expand each move group | Already visible |

Previewing and confirming a move are intentionally **not** combined: a
mis-tap must not permanently commit a submission. Nor should a prior response
automatically be published to another link or audience.

## Validation

- Test existing invite, guest, restored selection, first/partial/full lines,
  old notification, closed links, and spoiler boundaries through the v1
  browser suite. New assertions cover explicit color/format, direct replay
  redirects, stationary first reveal frame, direct recommendation control,
  and preselected Highlights filter.
- Verify narrow mobile layouts (320–390px), desktop, long questions/handles,
  slow defense and engine failure, keyboard focus, and reduced motion;
  observe both public and private contexts.
- Initial PR commit passed typecheck, lint, 172 frontend tests, production build, backend contracts and all 16 browser scenarios in CI. Local Chromium download was denied by the execution environment; the CI artifact was downloaded and reviewed. Screenshot review revealed a redundant engine replay control and duplicate Activity navigation; this follow-up consolidates them and re-runs CI. Actual usability feedback is required before measuring click-to-completion times.
- No engine selection logic, persistence or backend contracts changed.
