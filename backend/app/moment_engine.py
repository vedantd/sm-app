"""Two-pass, bounded UCI analysis of finished, owner-imported games.

Scores are always from the player's side, even for Black. A suggestion is
evidence, not a proof of optimality. No game data goes to an external engine.
"""
import asyncio
import io
import math

import chess
import chess.engine
import chess.pgn

from .engine_health import ENGINE_ERRORS, open_engine
from .moment_quality import classify_move, tempting_capture

VERSION = 3
MAX_PLIES = 160
QUICK_NODES = 12_000
CONFIRM_NODES = 120_000


def chance(score):
    return 100 / (1 + math.exp(-0.00368208 * score))


def shareable(tag, kind, mate, second_mate, gap, drop, distractor):
    """Precision over recall: a large eval swing alone is not a social puzzle.

    Mirror the browser policy. These conservative gates are starting points,
    not a measured human solve probability or a target number of suggestions.
    """
    tactical = kind in {"sacrifice", "checkFork", "removalOfDefender", "underpromotion"}
    if tag in {"foundMate", "missedMate"}:
        # The setup is the puzzle, not the last automatic check. Avoid boards
        # with several equally short mating alternatives.
        return (mate is not None and 2 <= mate <= 3
                and not (second_mate is not None and 0 < second_mate <= 3)
                and (tag == "foundMate" or drop >= 22))
    if tag == "sacrifice":
        return gap >= 18
    if tag == "onlyMove":
        return ((tactical and gap >= 18) or (distractor and gap >= 24)
                or (kind == "recaptureChoice" and gap >= 35))
    if tag in {"missedWin", "blunder"}:
        return drop >= 35 and (tactical or (distractor and gap >= 24)
                               or (kind == "recaptureChoice" and gap >= 35))
    return False


def describe(board, played, lines, played_line):
    """Return a conservative, spoiler-free question and private explanation."""
    top = lines[0]
    best = top["pv"][0]
    best_score = top["score"].pov(board.turn)
    actual_score = played_line["score"].pov(board.turn)
    b, a = best_score.score(mate_score=10_000), actual_score.score(mate_score=10_000)
    drop = max(0, chance(b) - chance(a))
    mate = best_score.mate()
    actual_mate = actual_score.mate()
    second = lines[1]["score"].pov(board.turn).score(mate_score=10_000) if len(lines) > 1 else b
    gap = chance(b) - chance(second)
    san, best_san = board.san(played), board.san(best)
    tag = None
    if mate is not None and 0 < mate <= 3 and (actual_mate is None or actual_mate <= 0):
        tag, rank = "missedMate", 90 + drop
        reason = f"{best_san} starts a mate in {mate}; {san} misses that forced mate."
        question = "Can you find the forced mate?"
    elif mate is not None and 0 < mate <= 3 and actual_mate is not None and 0 < actual_mate <= 3:
        tag, rank = "foundMate", 80 + mate
        reason = f"You found a move leading to mate in {actual_mate}. See if friends spot it too."
        question = "How would you finish this?"
    elif drop >= 25 and b >= -50 and a < 250 and best != played:
        tag, rank = "missedWin" if b >= 250 and a <= 100 else "blunder", 45 + drop
        reason = f"{best_san} keeps a much better position than {san} in the engine's search."
        question = "What would you have played here?"
    elif best == played and gap >= 22 and -150 <= b <= 400:
        tag, rank = "onlyMove", 45 + gap
        reason = f"{san} is far ahead of the next option in this search. A tough decision worth comparing."
        question = "Can you find the move that holds up?"
    # The root gap is importance, not difficulty. Check the actual solution
    # for everyday material recovery even when the player missed that move.
    # Also admit a genuine material offer where a less extreme gap would have
    # missed it in v1. Both passes must agree before publishing.
    if not tag and not (best == played and gap >= 8 and b >= -100):
        return None
    interest = classify_move(board, best, mate=mate)
    if interest.routine:
        return None
    if interest.kind == "sacrifice" and best == played and b >= -100 and (not tag or tag == "onlyMove"):
        tag, rank = "sacrifice", 68 + min(gap, 25)
        reason = f"{san} offers material, yet holds up in the engine's search."
        question = "Would you risk material for this idea?"
    distractor = (interest.kind in {"quiet", "sacrifice", "checkFork"} and gap >= 12
                  and len(lines) > 1 and tempting_capture(board, lines[1]["pv"][0]))
    if (not tag or tag == "onlyMove") and best == played and b >= -100 and distractor:
        tag, rank = "onlyMove", 45 + gap
        reason = f"{san} is stronger than an appealing material move in this search."
        question = "What would you play here?"
    second_mate = lines[1]["score"].pov(board.turn).mate() if len(lines) > 1 else None
    if not tag or not shareable(tag, interest.kind, mate, second_mate, gap, drop, distractor):
        return None
    if tag == "onlyMove" and board.fullmove_number <= 2 and interest.kind == "quiet":
        return None  # routine opening-development noise at shallow depth
    return {"tag": tag, "impact": round(rank + interest.bonus + (10 if distractor else 0), 1), "question": question,
            "note": f"I played {san}.", "reason": reason, "best": b, "played": a,
            "bestSan": best_san, "playedSan": san}


async def assess(engine, board, move, nodes):
    # Query within the same pre-move position (avoids mixed-depth before/after
    # artifacts and keeps all scores mover-relative).
    lines = await engine.analyse(board, chess.engine.Limit(nodes=nodes, time=1.5), multipv=2)
    lines = [line for line in lines if line.get("pv") and "score" in line]
    if not lines:
        return None
    actual = next((line for line in lines if line["pv"][0] == move), None)
    if actual is None:
        actual = await engine.analyse(board, chess.engine.Limit(nodes=nodes, time=1.5), root_moves=[move])
    if "score" not in actual:
        return None
    return describe(board, move, lines, actual)


def shortlist(candidates, limit=6):
    """Spend confirmation searches on different tactical episodes first."""
    ranked = sorted(candidates, key=lambda x: (-x[0], x[1]))
    distinct, rest = [], []
    for candidate in ranked:
        if all(abs(candidate[1] - other[1]) >= 4 for other in distinct):
            distinct.append(candidate)
        else:
            rest.append(candidate)
    return (distinct + rest)[:limit]


async def scan_game(path, pgn, side, *, expected="", threads=1, hash_mb=16, timeout=85, health=None):
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None or game.errors:
        return []
    moves = list(game.mainline_moves())
    if len(moves) > MAX_PLIES:
        return []  # manual picker remains available for unusually long games
    board = game.board()
    candidates = []
    try:
        async with (asyncio.timeout(timeout),
                    open_engine(path, expected=expected, threads=threads, hash_mb=hash_mb, health=health) as engine):
            for i, move in enumerate(moves):
                if board.turn == (side == "w") and board.legal_moves.count() > 1:
                    result = await assess(engine, board, move, QUICK_NODES)
                    if result:
                        candidates.append((result["impact"], i, board.copy(), move, result["tag"]))
                board.push(move)
            confirmed = []
            for _, i, pos, move, tag in shortlist(candidates):
                result = await assess(engine, pos, move, CONFIRM_NODES)
                if not result or result["tag"] != tag:
                    continue
                confirmed.append({**result, "index": i, "fen": pos.fen(), "side": side,
                                  "moveNumber": pos.fullmove_number})
            # One standout per game, or none. Do not fill a quota.
            distinct = sorted(confirmed, key=lambda x: (-x["impact"], x["index"]))[:1]
    except ENGINE_ERRORS as exc:
        if health:
            health.failed(exc)
        raise
    if health:
        health.succeeded()
    return distinct
