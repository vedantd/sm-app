"""Cheap, deterministic scheduling policy. Never changes engine quality thresholds."""
from dataclasses import dataclass

RECENT_GAMES = 20
ADAPTIVE_LIMIT = 100
ADAPTIVE_GOAL = 3
HISTORY_LIMIT = 500
MAX_HIGHLIGHTED_GAMES = 5


@dataclass(frozen=True)
class GameState:
    id: object
    provider: str
    version: int | None
    suggestions: list | None
    eligible: bool = True  # wins and draws; a loss is checked without an engine search


@dataclass(frozen=True)
class Window:
    phase: str
    target: int
    priority: int


def available(game, published):
    if not game.eligible:
        return []
    return [item for item in game.suggestions or []
            if not item.get("dismissed") and (game.id, item["index"]) not in published]


def checked(game, version):
    """Final losses count as checked without spending Stockfish nodes."""
    return not game.eligible or game.version == version


def ranked_candidates(games, published, version):
    """One confirmed moment per eligible game, strongest first across history.

    Input is newest first; Python's stable sort keeps recency as a tie-break,
    not a quality tier. No quotas or new engine calls.
    """
    candidates = []
    for game in games:
        if game.version == version:
            items = available(game, published)
            if items:
                candidates.append((game.id, min(items, key=lambda i: (-i["impact"], i["index"]))))
    return sorted(candidates, key=lambda pair: -pair[1]["impact"])


def plan_window(games, published, version, *, exhausted, history_enabled, limit):
    """Find the next incomplete window; completion includes scanned empty games.

    Only expand urgently until three genuinely qualifying games exist, or 100
    games have been tried. History is always low priority, not a quota.
    """
    for target in range(RECENT_GAMES, ADAPTIVE_LIMIT + 1, RECENT_GAMES):
        window = games[:target]
        if (len(window) < target and not exhausted) or any(not checked(g, version) for g in window):
            return Window("recent" if target == RECENT_GAMES else "adaptive",
                          min(len(window), target) if exhausted else target, 0 if target == RECENT_GAMES else 1)
        if sum(bool(available(g, published)) for g in window) >= ADAPTIVE_GOAL or exhausted and len(window) < target:
            break
    if history_enabled:
        if (len(games) < limit and not exhausted) or any(not checked(g, version) for g in games[:limit]):
            return Window("history", min(len(games), limit) if exhausted else limit, 2)
        return Window("complete", min(len(games), limit), 3)
    return Window("paused", min(len(window), target), 3)
