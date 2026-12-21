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


def turn_boards(challenge, moves, uci):
    board = replay(challenge.fen, moves)
    move = chess.Move.from_uci(uci)
    if complete(challenge.fen, moves) or board.turn != (challenge.side_to_move == "w") or move not in board.legal_moves:
        fail(422, "ILLEGAL_MOVE", "Choose a legal move in the current position.")
    after = board.copy()
    after.push(move)
    return board, after


async def missing_nodes(db, challenge, moves, uci):
    """Positions this turn needs that are neither cached nor terminal, keyed by FEN."""
    missing = {}
    for pos in turn_boards(challenge, moves, uci):
        if terminal_node(pos) is None and await db.get(ChallengeEngineNode, (challenge.id, pos.fen())) is None:
            missing[pos.fen()] = pos
    return missing


async def analyze(path, boards):
    """Search positions without touching the database, so no lock is held meanwhile."""
    transport = None
    try:
        async with asyncio.timeout(8):
            transport, engine = await chess.engine.popen_uci(path)
            await engine.configure({"Threads": 1, "Hash": 16})
            return {fen: await analyze_node(engine, board) for fen, board in boards.items()}
    except (OSError, TimeoutError, chess.engine.EngineError, ValueError, IndexError, KeyError):
        fail(503, "ENGINE_UNAVAILABLE", "The defender is temporarily unavailable. Retry this move.")
    finally:
        if transport is not None:
            transport.close()


async def add_turn(db, challenge, moves, uci, fresh):
    """Apply a turn from cached nodes, falling back to freshly analyzed ones.

    A cached node always wins, so racing responders get the same defense.
    """
    board, after_board = turn_boards(challenge, moves, uci)

    async def node(pos):
        cached = await db.get(ChallengeEngineNode, (challenge.id, pos.fen()))
        if cached is not None:
            return cached.analysis
        result = terminal_node(pos) or fresh.get(pos.fen())
        if result is None:
            fail(503, "ENGINE_UNAVAILABLE", "The defender is temporarily unavailable. Retry this move.")
        db.add(ChallengeEngineNode(challenge_id=challenge.id, fen=pos.fen(), analysis=result))
        await db.flush()
        return result

    before = await node(board)
    san = board.san(chess.Move.from_uci(uci))
    direction = 1 if board.turn else -1
    after = await node(after_board)
    best, actual = before["cp"] * direction, after["cp"] * direction
    # Mark the first engine-selected move strong despite bounded-search noise.
    label = "strong" if before["best"] == uci else quality(best, actual)
    result = [*moves, {"uci": uci, "san": san, "by": "player", "grade": label,
                       "bestCp": best, "playedCp": actual, "preferred": before["best"] == uci}]
    if not complete(challenge.fen, result):
        defense = chess.Move.from_uci(after["best"])
        result.append({"uci": defense.uci(), "san": after_board.san(defense), "by": "engine"})
    return result


def line_fields(attempt):
    if attempt.played_line is None:
        return {}
    return {"line": attempt.played_line, "lineComplete": attempt.line_complete,
            "reasoning": attempt.reasoning or ""}
