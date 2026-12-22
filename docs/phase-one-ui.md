# Phase 1: visual foundation

This change preserves SameMove's existing palette, wordmark and challenge mechanics. Syne is reserved for brand headings and the wordmark; functional text uses the system sans and chess notation uses IBM Plex Mono. Long usernames and response metadata have dedicated wrapping space, and line selectors use responsive grids.

All displayed engine scores are White-relative (+ favors White, − favors Black). Search ranking, mate logic, persisted grades and comparisons remain mover-relative where required. Browser and server estimates may still differ by search depth.

Other updates: SVG review controls, wider evaluation bar, responsive import tabs, own-profile navigation, two-column desktop Home with the daily position visible even with new replies, and a creator profile rail with scalable position grid.

Phase 2 (social-first reveal and outcome redesign), guest authentication, automatic link creation, and retention mechanics remain separate. No schema or API changes are required for Phase 1.

Validation: npm test (including signed centipawn and mate orientation), typecheck, production build, targeted daily/line-mode browser tests, and responsive browser checks at 320 / 390 / 430 / 1440 CSS pixels. Real device and production rollout verification remain separate.
