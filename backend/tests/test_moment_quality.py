"""Cross-runtime human-choice fixtures and isolated Stockfish regressions."""
import json
from pathlib import Path

import chess
import chess.engine
import pytest

from app.moment_engine import describe, shortlist, scan_game, shareable
from app.moment_quality import classify_move


FIXTURES = json.loads((Path(__file__).parent / "fixtures/moment_quality.json").read_text())


def position(f):
    board = chess.Board(f["fen"])
    for uci in f["history"]:
        board.push_uci(uci)
    return board, chess.Move.from_uci(f["best"])


@pytest.mark.parametrize("fixture", FIXTURES, ids=[f["name"] for f in FIXTURES])
def test_shared_policy(fixture):
    board, best = position(fixture)
    fen, stack = board.fen(), list(board.move_stack)
    got = classify_move(board, best)
    assert (got.kind, got.routine) == (fixture["kind"], fixture["routine"])
    # Exchange and policy routines must not mutate position/history.
    assert board.fen() == fen and board.move_stack == stack


def line(board, move, cp):
    return {"pv": [move], "score": chess.engine.PovScore(chess.engine.Cp(cp), board.turn)}


@pytest.mark.parametrize("fixture", [f for f in FIXTURES if f["routine"]], ids=lambda f: f["name"])
def test_routine_moves_never_win_on_eval_gap_alone(fixture):
    board, best = position(fixture)
    alternatives = [m for m in board.legal_moves if m != best]
    if not alternatives:
        return
    # Same exaggerated gap that previously made routine moves "only moves".
    top = line(board, best, 200)
    bad = line(board, alternatives[0], -300)
    assert describe(board, best, [top, bad], top) is None
    assert describe(board, alternatives[0], [top, bad], bad) is None


def test_sacrifice_and_check_fork_still_eligible():
    for name, expected in [("knight offers itself for a pawn","sacrifice"),
                           ("capture with king-queen fork","onlyMove")]:
        f = next(f for f in FIXTURES if f["name"] == name)
        board, best = position(f)
        second = next(m for m in board.legal_moves if m != best)
        # Synthetic engine evidence to isolate the ranking policy.
        top, alt = line(board, best, 100), line(board, second, -300)
        assert describe(board,best,[top,alt],top)["tag"] == expected


def test_confirmation_slots_do_not_all_go_to_same_episode():
    candidates = [(100-i, i, None, None, None) for i in range(6)] + [(70,20,None,None,None)]
    selected = shortlist(candidates, 3)
    assert [c[1] for c in selected] == [0,4,20]


@pytest.mark.asyncio
async def test_real_engine_rejects_obvious_recapture():
    import os
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not Path(binary).is_file():
        pytest.skip("requires Stockfish")
    # White simply takes back the queen after Black captures a rook.
    pgn = '''[SetUp "1"]
[FEN "4k3/8/3q4/3R4/2P5/8/8/4K3 b - - 0 20"]
[White "W"]
[Black "B"]
[Result "1/2-1/2"]

20... Qxd5 21. cxd5 1/2-1/2'''
    assert await scan_game(binary, pgn, "w") == []

@pytest.mark.asyncio
async def test_real_engine_keeps_tactical_fork_and_removal_of_defender():
    import os
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not Path(binary).is_file():
        pytest.skip("requires Stockfish")
    games = [
        ("""[SetUp "1"]
[FEN "1q3k2/3p4/8/4N3/8/8/8/4K3 w - - 0 20"]
[Result "1/2-1/2"]

20. Nxd7+ 1/2-1/2""", "Nxd7+"),
        ("""[SetUp "1"]
[FEN "1r2kr2/pp3p1p/2b1p3/4N3/2P1n3/1N1B4/P3KP1P/6R1 w - - 5 22"]
[Result "1/2-1/2"]

22. Nxc6 bxc6 23. Bxe4 1/2-1/2""", "Nxc6"),
    ]
    for pgn, expected in games:
        suggestions = await scan_game(binary,pgn,"w")
        assert suggestions and suggestions[0]["playedSan"] == expected


def test_tempting_capture_promotes_a_quiet_solution():
    board = chess.Board("4k3/8/8/3q4/2P5/8/8/4K3 w - - 0 20")
    best, alternative = chess.Move.from_uci("e1e2"), chess.Move.from_uci("c4d5")
    top, alt = line(board,best,100), line(board,alternative,-200)
    result = describe(board,best,[top,alt],top)
    assert result["tag"] == "onlyMove"
    assert "appealing material move" in result["reason"]


@pytest.mark.asyncio
async def test_real_engine_prefers_setup_to_final_mate_in_opera_game():
    import os
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not Path(binary).is_file():
        pytest.skip("requires Stockfish")
    pgn = """[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5
6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6
15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0"""
    suggestions = await scan_game(binary,pgn,"w")
    assert suggestions and suggestions[0]["playedSan"] == "Qb8+"
    assert all(s["playedSan"] != "Rd8#" for s in suggestions)


SHARE_BAR = json.loads((Path(__file__).parent / "fixtures/moment_share_bar.json").read_text())


@pytest.mark.parametrize("f", SHARE_BAR, ids=lambda f: f["name"])
def test_shared_share_bar(f):
    assert shareable(f["tag"], f["kind"], f["mate"], f["secondMate"], f["gap"], f["drop"],
                     f["distractor"]) == (f["share"] and f["tag"] in {"foundMate", "sacrifice", "onlyMove"})


EPISODE = json.loads((Path(__file__).parent / "fixtures/moment_episodes.json").read_text())


@pytest.mark.asyncio
async def test_real_exchange_sacrifice_before_mating_sequence():
    import os
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not Path(binary).is_file():
        pytest.skip("requires Stockfish")
    suggestions = await scan_game(binary, EPISODE["pgn"], EPISODE["side"])
    assert len(suggestions) == 1
    assert suggestions[0]["index"] == EPISODE["expectedIndex"]
    assert suggestions[0]["playedSan"] == "Rxe5"
    assert suggestions[0]["tag"] == "sacrifice"
    assert "If the opponent accepts with dxe5, the search finds mate in 3." in suggestions[0]["reason"]
    assert not any(key.startswith("_") for key in suggestions[0])


def test_episode_rep_prefers_verified_setup_even_if_payoff_ranks_higher():
    from app.moment_engine import rank_episodes
    moves = [chess.Move.from_uci(m) for m in EPISODE["moves"]]
    setup = {"index": 47, "tag": "sacrifice", "_kind": "exchangeSacrifice",
             "bestSan": "Rxe5", "playedSan": "Rxe5", "impact": 85, "_pv": ["e8e5", "g2g4"]}
    mate = {"index": 49, "tag": "foundMate", "_kind": "mate", "bestSan": "Bxe5+",
            "playedSan": "Bxe5+", "impact": 94, "_pv": ["g7e5"]}
    # Acceptance of the material offer establishes the link even when the
    # opponent's actual reply was not Stockfish's best defensive PV.
    assert [r["index"] for r in rank_episodes([mate, setup], moves)] == [47]
    # A missed mating opportunity must not displace the played setup.
    assert [r["index"] for r in rank_episodes([{**mate, "tag": "missedMate"}, setup], moves)] == [47]
    # Proximity alone (unrelated opponent response / no matching PV) is not a link.
    other = moves.copy()
    other[48] = chess.Move.from_uci("g2g4")
    assert [r["index"] for r in rank_episodes([mate, setup], other)] == [49, 47]
    # A linked tactical setup can be non-sacrificial, but a generic quiet move
    # or a rejected setup must not steal the later mating moment.
    fork = {**setup, "tag": "onlyMove", "_kind": "quietFork",
            "_pv": [m.uci() for m in moves[47:50]]}
    assert [r["index"] for r in rank_episodes([mate, fork], moves)] == [47]
    assert [r["index"] for r in rank_episodes([mate, {**fork, "_kind": "quiet"}], moves)] == [49, 47]
    assert [r["index"] for r in rank_episodes([mate], moves)] == [49]


@pytest.mark.parametrize("kind", ["exchangeSacrifice", "quietFork", "mateThreat"])
def test_new_motifs_require_strong_engine_evidence(kind):
    f = next(f for f in FIXTURES if f["kind"] == kind)
    board, best = position(f)
    second = next(m for m in board.legal_moves if m != best)
    top, weak = line(board, best, 100), line(board, second, 95)
    assert describe(board, best, [top, weak], top) is None
    top, alt = line(board, best, 100), line(board, second, -300)
    assert describe(board, best, [top, alt], top)["tag"] == (
        "sacrifice" if kind == "exchangeSacrifice" else "onlyMove"
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("case", json.loads((Path(__file__).parent / "fixtures/moment_positive_recovery.json").read_text()), ids=lambda c: c["id"])
async def test_real_engine_recovers_positive_highlight_previously_displaced_by_miss(case):
    import os
    binary = os.getenv("STOCKFISH_TEST_PATH", "/usr/games/stockfish")
    if not Path(binary).is_file():
        pytest.skip("requires Stockfish")
    suggestions = await scan_game(binary, case["pgn"], case["side"])
    assert [(s["index"], s["tag"]) for s in suggestions] == [(case["expectedIndex"], case["expectedTag"])]
