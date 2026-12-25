"""Cheap, deterministic scheduling policy. Never changes engine quality thresholds."""
from dataclasses import dataclass
from datetime import timedelta
from .moment_policy import positive_highlight

# Playing or using SameMove recently merits a quicker provider check.
# Keep quiet accounts on the slower cadence, and never rescan cached games.
RECENT_SYNC_INTERVAL = timedelta(hours=1)
IDLE_SYNC_INTERVAL = timedelta(hours=6)
RECENT_ACTIVITY_WINDOW = timedelta(days=1)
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
            if positive_highlight(item) and not item.get("dismissed") and (game.id, item["index"]) not in published]


def current_scan(game, version):
    if game.version == version:
        return True
    # V7 only narrows eligibility, so previously verified positive picks and
    # empty V6 scans can be reused. Rescan games where a missed tactic won the
    # V6 ranking, including dismissed ones, to recover displaced positives.
    return (version == 7 and game.version == 6
            and all(positive_highlight(item) for item in game.suggestions or []))


def checked(game, version):
    """Final losses count as checked without spending Stockfish nodes."""
    return not game.eligible or current_scan(game, version)


def ranked_candidates(games, published, version):
    """One confirmed moment per eligible game, strongest first across history.

    Input is newest first; Python's stable sort keeps recency as a tie-break,
    not a quality tier. No quotas or new engine calls.
    """
    candidates = []
    for game in games:
        if current_scan(game, version):
            items = available(game, published)
            if items:
                candidates.append((game.id, min(items, key=lambda i: (-i["impact"], i["index"]))))
    return sorted(candidates, key=lambda pair: -pair[1]["impact"])


def recent_games(games):
    """Reserve up to 20 recent games per linked provider, in recency order."""
    counts = {}
    selected = []
    for game in games:
        count = counts.get(game.provider, 0)
        if count < RECENT_GAMES:
            selected.append(game)
            counts[game.provider] = count + 1
    return selected


def scan_order(games):
    """Only scheduling is provider-fair; recommendation ranking stays chronological."""
    recent = recent_games(games)
    ids = {g.id for g in recent}
    return recent + [g for g in games if g.id not in ids]


def plan_window(games, published, version, *, exhausted, history_enabled, limit):
    """Find the next incomplete window; completion includes scanned empty games.

    Only expand urgently until three genuinely qualifying games exist, or 100
    games have been tried. History is always low priority, not a quota.
    """
    games = scan_order(games)
    recent_target = max(RECENT_GAMES, len(recent_games(games)))
    targets = [recent_target] + [n for n in range(RECENT_GAMES, ADAPTIVE_LIMIT + 1, RECENT_GAMES)
                                 if n > recent_target]
    for target in targets:
        window = games[:target]
        if (len(window) < target and not exhausted) or any(not checked(g, version) for g in window):
            return Window("recent" if target == recent_target else "adaptive",
                          min(len(window), target) if exhausted else target, 0 if target == recent_target else 1)
        if sum(bool(available(g, published)) for g in window) >= ADAPTIVE_GOAL or exhausted and len(window) < target:
            break
    if history_enabled:
        if (len(games) < limit and not exhausted) or any(not checked(g, version) for g in games[:limit]):
            return Window("history", min(len(games), limit) if exhausted else limit, 2)
        return Window("complete", min(len(games), limit), 3)
    return Window("paused", min(len(window), target), 3)
