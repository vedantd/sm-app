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

VERSION = 1
MAX_PLIES = 160
QUICK_NODES = 12_000
CONFIRM_NODES = 120_000


def chance(score):
    return 100 / (1 + math.exp(-0.00368208 * score))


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
        tag, rank = "foundMate", 80 + (4 - mate)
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
    if not tag:
        return None
    return {"tag": tag, "impact": round(rank, 1), "question": question,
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
            for _, i, pos, move, tag in sorted(candidates, key=lambda x: -x[0])[:6]:
                result = await assess(engine, pos, move, CONFIRM_NODES)
                if not result or result["tag"] != tag:
                    continue
                confirmed.append({**result, "index": i, "fen": pos.fen(), "side": side,
                                  "moveNumber": pos.fullmove_number})
            # Avoid showing successive moves from the same tactical episode.
            distinct = []
            for item in sorted(confirmed, key=lambda x: -x["impact"]):
                if all(abs(item["index"] - other["index"]) >= 4 for other in distinct):
                    distinct.append(item)
                if len(distinct) == 3:
                    break
    except ENGINE_ERRORS as exc:
        if health:
            health.failed(exc)
        raise
    if health:
        health.succeeded()
    return distinct
