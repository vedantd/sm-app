"""Progressive discovery policy, including empty and suppressed results."""
from app.moment_discovery import GameState, plan_window

VERSION = 6


def rows(total, scanned, qualified=()):
    return [GameState(i, "chesscom", VERSION if i < scanned else None,
                      [{"index": 2, "tag":"onlyMove","impact": 91}] if i in qualified else [])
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
    games[2] = GameState(2, "chesscom", VERSION, [{"index":2,"tag":"onlyMove","impact":99,"dismissed":True}])
    assert plan(games, published=[(1,2)]).phase == "adaptive"
    games[3] = GameState(3, "chesscom", VERSION-1, [{"index":2,"tag":"onlyMove","impact":99}])
    assert plan(games).phase == "recent"


def test_losses_are_checked_without_qualifying_or_requesting_engine_work():
    from app.moment_discovery import checked, ranked_candidates
    games = rows(20, 20, [0, 1, 2])
    games[0] = GameState(0, "chesscom", None, None, eligible=False)
    games[1] = GameState(1, "chesscom", VERSION, [{"index": 2, "tag":"onlyMove","impact": 999}], eligible=False)
    assert all(checked(game, VERSION) for game in games)
    assert plan(games).phase == "adaptive"
    assert [gid for gid, _ in ranked_candidates(games, set(), VERSION)] == [2]
    losses = [GameState(i, "chesscom", None, None, eligible=False) for i in range(20)]
    assert plan(losses, exhausted=True).phase == "complete"


def test_ranked_candidates_quality_first_with_recency_tiebreak():
    from app.moment_discovery import ranked_candidates
    games = rows(25, 25, [0, 1, 2])
    games[24] = GameState(24, "chesscom", VERSION, [
        {"index": 4, "tag":"onlyMove","impact": 150}, {"index": 2, "tag":"onlyMove","impact": 150}])
    games[23] = GameState(23, "chesscom", VERSION, [{"index": 1, "tag":"onlyMove","impact": 150}])
    assert [(gid, item["index"]) for gid, item in ranked_candidates(games, set(), VERSION)] == [
        (23, 1), (24, 2), (0, 2), (1, 2), (2, 2)]

def test_v7_reuses_positive_and_empty_v6_scans_but_retries_displaced_highlights():
    from app.moment_discovery import checked, ranked_candidates
    good = {"index":2,"impact":80,"tag":"sacrifice"}
    miss = {"index":4,"impact":195,"tag":"missedMate"}
    games = [
        GameState(0,"chesscom",6,[good]),
        GameState(1,"chesscom",6,[miss]),
        GameState(2,"chesscom",6,[]),
        GameState(3,"chesscom",7,[miss]),
        GameState(4,"chesscom",6,[{**miss,"dismissed":True}]),
        GameState(5,"chesscom",6,[miss],eligible=False),
    ]
    assert [checked(g,7) for g in games] == [True,False,True,True,False,True]
    assert ranked_candidates(games,set(),7) == [(0,good)]
    # A subsequent scanner version still performs its normal full invalidation.
    assert not checked(games[0],8)


def test_recent_window_checks_second_provider_before_adaptive_or_history():
    from app.moment_discovery import recent_games, scan_order
    chesscom = rows(100, 100, [0, 1, 2])
    lichess = [GameState("lichess-" + str(i), "lichess", None, []) for i in range(20)]
    games = chesscom + lichess
    assert len(recent_games(games)) == 40
    assert scan_order(games)[:40] == chesscom[:20] + lichess
    window = plan(games)
    assert (window.phase, window.target, window.priority) == ("recent", 40, 0)
    checked_lichess = [GameState(g.id, g.provider, VERSION, []) for g in lichess]
    assert plan(chesscom + checked_lichess).phase == "history"
    assert plan(chesscom + checked_lichess, enabled=False).phase == "paused"


def test_small_second_provider_does_not_force_extra_urgent_games():
    games = rows(80, 80, [0, 1, 2]) + [GameState("l", "lichess", None, [])]
    assert plan(games).target == 21
    assert plan(games[:-1] + [GameState("l", "lichess", VERSION, [])], enabled=False).phase == "paused"
