# V6 moment presentation consolidation

The V6 engine stays the source of truth: no new server searches, no changes to
eligibility, no forced quota, no migrations. Home moves personal highlights into
its main action column. Games marks only the games selected by the server, with
a direct link to the confirmed ply. Both views share an owner-scoped tab-memory
recommendation cache and display the scan count while the recent window is being
processed. A completed empty window is not an unavailable or a pending scan.

The optional `motif` property on the existing owner-only suggestion object
describes confirmed tactical evidence (for example, exchange sacrifice, knight
fork, skewer, in-between move, or mating combination). Existing cached objects
without it use the generic tag label. The scan version stays 6 because the field
is additive and the selection policy is unchanged. The engine derives the motif
from the best move, not the move the player actually chose.

For browser-only scans, quick candidates are never exposed as recommendations.
The existing deeper check runs before a recommendation appears and can
reclassify or reject it. A failed engine check leaves manual move selection
enabled. The browser still picks at most one candidate; it does not manufacture
a highlight when verification fails.

After a successful dismissal or publication the consumed ply is removed from
all cached scopes for the owner immediately. Stale in-flight responses cannot
restore it. The server remains authoritative and persists suppressions across
sessions. Cached data is cleared on identity changes; handle changes invalidate
recent recommendations. Private motifs are not added to challenge or public
feed payloads.

Regression coverage: shared V6 motif evidence, browser confirmation failures,
all scan states, owner isolation, late poll races, and desktop/mobile Playwright
fixtures exercising Home → picker → dismiss → Games. Existing database-backed
browser contract also exercises publication suppression.
