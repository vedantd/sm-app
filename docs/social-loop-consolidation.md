# SameMove's core social loop

Find a genuine highlight → celebrate the recorded move → challenge people → compare their responses → share another highlight.

- Home leads with new responses, then personal highlights; an unconnected recipient's pending challenge stays above account connection. A public chess username starts the existing background discovery process without OAuth or password entry.
- A ranked highlight links to a dedicated share-ready preview. It must still be present in the owner's game-specific recommendations and match the imported game's legal position, side and played SAN. A stale preview offers the manual picker. No publication happens until the creator confirms.
- Default is a one-move challenge with a spoiler-free editable question, no private note, no source link. Advanced composition and manual picker remain accessible. Existing server-side validation, revision checks, idempotency and unlisted link defaults are unchanged.
- Results/Responses uses canonical deduplicated replies, comparing the actual played move rather than declaring different moves wrong. Send one back and Share another highlight return to Home.
- The existing operator-only `python -m app.beta_metrics --days 7` report includes `completedSocialLoops`: distinct named creators with a challenge share followed by a canonical response within the window, distinct such positions, and distinct creators who acknowledged one of those responses. Link creation alone does not count as a completed loop. No new event table or engine workload.

Primary metric: creators with responses per seven-day window. This is not a claim of causal impact or of actual delivery from a generated link. First-highlight impressions and conversion require separate instrumentation if needed later.
