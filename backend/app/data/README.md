# Community puzzle catalog

The bundled CSV is a curated 105-row subset of the [Lichess open puzzle database](https://database.lichess.org/#puzzles), released under CC0. Source snapshot: [public CSV sample](https://github.com/aKevinM/Lichess-Puzzles-Analysis/blob/main/lichess_db_puzzle_uncleaned_sample.csv). Filtered for ratings 900–2200, popularity ≥90, at least 200 Lichess plays, and at least three plies (including the setup move), interleaved by difficulty. Lichess counts are selection inputs only, never presented as SameMove engagement.

The first move sets up the playable FEN; the second is the puzzle's first solution move. The whole line is validated at startup. Only the backend reads this file; the pre-attempt API never returns the solution or original game link. The stable five-character Lichess ID is also the attempt key. The daily schedule uses UTC and the CSV order, with two previous days as fallback discovery content. It cycles after 105 days; extend the catalog before then, preserving the existing entries/order (and use an explicit date schedule if future rotation requirements change). No third-party network call is made on the request path.

Do not use these editorial positions as synthetic user posts or mix their attempts into user-owned games, milestones, or tracking.
