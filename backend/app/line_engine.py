"""Bounded, server-side chess adjudication for shared defensive challenges.

Cache a single analyzed node per challenge/FEN. The cache is written under the
canonical challenge lock, and is never exposed until a response is finished.
A finite search is evidence, not a proof of correctness.
"""
import asyncio
import math
import chess
import chess.engine

from .errors import fail
from .models import ChallengeEngineNode

TARGET = 3
NODES = 100_000


def replay(fen, moves):
    board = chess.Board(fen)
    for entry in moves:
        board.push_uci(entry["uci"] if isinstance(entry, dict) else entry)
    return board


def intended_moves(fen, ucis):
    try:
        board = chess.Board(fen)
        for uci in ucis:
            if board.is_game_over():
                raise ValueError("Game over")
            board.push_uci(uci)
    except ValueError:
        fail(422, "ILLEGAL_LINE", "The intended line contains an illegal move.")
    return ucis


def complete(fen, moves):
    return sum(m["by"] == "player" for m in moves) >= TARGET or replay(fen, moves).is_game_over()


def progress_view(fen, moves):
    return {"moves": [{k: m[k] for k in ("uci", "san", "by")} for m in moves],
            "fen": replay(fen, moves).fen(), "target": TARGET, "ready": complete(fen, moves),
            "finished": False}


def chance(cp):
    return 100 / (1 + math.exp(-0.00368208 * cp))


def quality(best, actual):
    # Compare mover-relative outcomes, not exact PVs or raw centipawn loss alone.
    # An alternative that retains a similar expected position is strong.
    loss = max(0, chance(best) - chance(actual))
    return "strong" if loss <= 4 else "inaccuracy" if loss <= 12 else "mistake"


def terminal_node(board):
    outcome = board.outcome()
    if outcome is None:
        return None
    return {"best": None, "cp": 0 if outcome.winner is None else 10000 if outcome.winner else -10000}


async def analyze_node(engine, board):
    terminal = terminal_node(board)
    if terminal is not None:
        return terminal
    info = await engine.analyse(board, chess.engine.Limit(nodes=NODES, time=1.5))
    move = info["pv"][0]
    if move not in board.legal_moves:
        raise ValueError("Engine returned illegal move")
    return {"best": move.uci(), "cp": info["score"].white().score(mate_score=10000)}


async def add_turn(db, challenge, moves, uci, path):
    board = replay(challenge.fen, moves)
    move = chess.Move.from_uci(uci)
    if complete(challenge.fen, moves) or board.turn != (challenge.side_to_move == "w") or move not in board.legal_moves:
        fail(422, "ILLEGAL_MOVE", "Choose a legal move in the current position.")
    # Each step analyzes the start and resulting positions; cached nodes skip work.
    # The selected defensive move is from the resulting position, not a fixed solution.
    transport = None
    engine = None

    async def node(pos):
        nonlocal transport, engine
        cached = await db.get(ChallengeEngineNode, (challenge.id, pos.fen()))
        if cached is not None:
            return cached.analysis
        result = terminal_node(pos)
        if result is None:
            if engine is None:
                transport, engine = await chess.engine.popen_uci(path)
                await engine.configure({"Threads": 1, "Hash": 16})
            result = await analyze_node(engine, pos)
        db.add(ChallengeEngineNode(challenge_id=challenge.id, fen=pos.fen(), analysis=result))
        await db.flush()
        return result

    try:
        async with asyncio.timeout(8):
            before = await node(board)
            san = board.san(move)
            direction = 1 if board.turn else -1
            board.push(move)
            after = await node(board)
            best, actual = before["cp"] * direction, after["cp"] * direction
            # Mark the first engine-selected move strong despite bounded-search noise.
            label = "strong" if before["best"] == uci else quality(best, actual)
            result = [*moves, {"uci": uci, "san": san, "by": "player", "grade": label,
                               "bestCp": best, "playedCp": actual, "preferred": before["best"] == uci}]
            if not complete(challenge.fen, result):
                defense = chess.Move.from_uci(after["best"])
                result.append({"uci": defense.uci(), "san": board.san(defense), "by": "engine"})
            return result
    except (OSError, TimeoutError, chess.engine.EngineError, ValueError, IndexError, KeyError):
        fail(503, "ENGINE_UNAVAILABLE", "The defender is temporarily unavailable. Retry this move.")
    finally:
        if transport is not None:
            transport.close()


def line_fields(attempt):
    if attempt.played_line is None:
        return {}
    return {"line": attempt.played_line, "lineComplete": attempt.line_complete,
            "reasoning": attempt.reasoning or ""}
