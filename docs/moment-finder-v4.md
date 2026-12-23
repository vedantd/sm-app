# Moment finder V4: tactical motifs and episode attribution

V4 keeps V3's precision-first policy (zero or one suggestion per game), engine
node limits, six confirmation slots, public suggestion shape and sync window.
It changes which tactical decisions are eligible and how they compete with
their subsequent execution. The backend recommendation version is bumped to 4
so the existing version-catch-up worker refreshes stale recent scans.

## Tactical recognition

SEE remains a local material estimate, not a definition of creativity.
In addition to earlier motifs, V4 detects:

- **Exchange sacrifice:** a rook captures a minor piece, a legal recapture
  exists, and the net local SEE is still at most -50 cp. A normal capture
  that recovers its material is not promoted. The ordinary sacrifice
  classifier still handles net losses of 150 cp or more.
- **Quiet fork:** a safe non-capture by a minor or major piece newly attacks
  multiple non-pawn targets that are valuable relative to the attacker or
  undefended; a checked king can be one target. A generic check is not enough.
- **New quiet mating threat:** a non-checking minor/major-piece move creates
  a mate-in-one threat following a hypothetical pass, where none existed
  before. This is not evidence of a forced mate. It is bounded legal move
  generation, and real Stockfish importance/soundness gates still apply.

Existing recapture, free capture, neutral trade, promotion and escape filters
remain; the normal engine evidence and confirmation requirements are not
lowered. Neither a motif nor a large score gap alone guarantees a suggestion.

## Episode attribution

Among individually eligible positions, link a played tactical setup to a
played mating continuation only when the later candidate lies 2 or 4 plies
away and the existing principal variation matches the played sequence, or
when the intervening move immediately accepts a recognized material offer.
A found mating move can also link to the next found mate along the existing
PV. Nearby but unrelated positions and missed tactics remain separate.
An episode competes on its highest member score but shows its earliest linked
verified setup. Rejected positions cannot gain eligibility through hindsight.
The browser mirrors this policy with its quick engine PVs and retains the
existing on-selection deeper confirmation; server episode ranking uses both
confirmed searches. Neither path makes additional engine searches for V4.

## Regression

The anonymized complete blitz game in `moment_episodes.json` reproduces the
V3 false negative: 24...Rxe5 was best at both depths, but its local SEE of
-80 cp failed the old -150 cp sacrifice rule. V3 suggested 25...Bxe5+.
V4 selects 24...Rxe5 (a rook-for-knight offer with subsequent pawn recovery).
The actual reply 25.dxe5 permits mate in three; declining the offer is better,
so the sacrifice itself must not be called a forced mate.

The shared policy fixtures include the exchange offer, a normal profitable
rook capture, a quiet fork, a check without a fork and a quiet mating threat.
Both runtimes exercise episode linking, non-linking and preservation of missed
tactics, and the backend runs the full anonymized game with native Stockfish.

## Limitations

These are conservative geometric detectors and short-horizon episode links,
not a general tactic solver. Delayed multi-piece offers, subtle positional
compensation, intermezzos, and longer/unrelated variations can still be missed.
Counterfactual opponent reply searches, clock ranking, and Maia are intentionally
not included. No target recommendation density is forced. A broader blind,
rating-banded sample of ordinary games is still needed to establish precision
and tune thresholds.
