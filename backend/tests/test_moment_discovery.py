"""Progressive discovery policy, including empty and suppressed results."""
from app.moment_discovery import GameState, plan_window

VERSION = 6


def rows(total, scanned, qualified=()):
    return [GameState(i, "chesscom", VERSION if i < scanned else None,
                      [{"index": 2, "impact": 91}] if i in qualified else [])
            for i in range(total)]


def plan(games, *, published=(), exhausted=False, enabled=True, limit=500):
    return plan_window(games, set(published), VERSION, exhausted=exhausted,
                       history_enabled=enabled, limit=limit)


def test_recent_then_adaptive_then_background():
    assert plan(rows(0, 0)).phase == "recent"
    assert plan(rows(20, 4)).target == 20
    assert plan(rows(20, 20, [0, 3])).phase == "adaptive"
    assert plan(rows(20, 20, [0, 3])).target == 40
    assert plan(rows(40, 24, [0, 3, 22])).target == 40
    assert plan(rows(40, 40, [0, 3, 22])).phase == "history"
    assert plan(rows(40, 40, [0, 3, 22])).target == 500
    assert plan(rows(40, 40, [0, 3, 22]), enabled=False).phase == "paused"


def test_no_forced_moments_or_unbounded_urgent_scans():
    assert plan(rows(100, 100)).phase == "history"
    assert plan(rows(100, 100), enabled=False).phase == "paused"
    assert plan(rows(500, 499)).phase == "history"
    assert plan(rows(500, 500)).phase == "complete"
    assert plan(rows(0, 0), exhausted=True).phase == "complete"
    assert plan(rows(13, 13), exhausted=True).target == 13
    assert plan(rows(33, 32), exhausted=True).phase == "adaptive"


def test_published_dismissed_and_stale_cannot_satisfy_adaptive_goal():
    games = rows(20, 20, [0, 1, 2, 3])
    games[2] = GameState(2, "chesscom", VERSION, [{"index":2,"impact":99,"dismissed":True}])
    assert plan(games, published=[(1,2)]).phase == "adaptive"
    games[3] = GameState(3, "chesscom", VERSION-1, [{"index":2,"impact":99}])
    assert plan(games).phase == "recent"
