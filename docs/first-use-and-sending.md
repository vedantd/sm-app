# First-use activation and sending

The new-user Home is a dedicated starting experience for a named account with
no connected provider, imported games or prepared positions. It explains the
find → send → receive loop on one screen, connects either provider via the
existing recent import, leaves incoming positions accessible, and returns to
normal Home as soon as an account is linked. Existing creators are not made
to repeat onboarding. The loading illustration is decorative; all progress
text and counters use actual provider/discovery state. There is no demo game
or synthetic highlight. The first share-ready highlight has an explicit
send affordance until the owner prepares a position.

The compact highlight review auto-replays the found move, runs the existing
debounced/cached browser engine by default for the evaluation bar only (no
suggested lines or arrows), and allows navigation through every ply. The shared position remains anchored to the selected own move
until the sender explicitly selects another. The question is editable and
advanced options remain available. Only the explicit send action publishes
the position/link. No change to recipient spoilers, visibility or engine
quality thresholds.

For activation, use the operator-only `python -m app.beta_metrics --days 7`
report. The cohort reports imported, currently linked, prepared, shared or
created link, received reply, viewed response and two distinct positions
shared/linked. The latter doesn't count multiple links to one position.
These are aggregate retained-data metrics, not identity or page-view
tracking. Link creation is not confirmed external delivery. Highlight
review opens are not measured separately.
