"""Cheap, engine-independent estimate of how much human choice a move offers.

This is a precision-first filter, NOT a human probability model. All exchange
calculations are local to one square; checks, pins, en passant and promotions
use legal move generation. The bounded exchange estimate is not a chess eval.
Keep the browser mirror (src/lib/moment-quality.ts) in sync via shared fixtures.
"""
from dataclasses import dataclass

import chess

VALUES = {chess.PAWN: 100, chess.KNIGHT: 320, chess.BISHOP: 330,
          chess.ROOK: 500, chess.QUEEN: 900, chess.KING: 20_000}
EXCHANGE_DEPTH = 6


def piece_value(piece_type):
    return VALUES.get(piece_type, 0)


def material_gain(board, move):
    victim = board.piece_type_at(move.to_square)
    return (100 if board.is_en_passant(move) else piece_value(victim)) + (
        piece_value(move.promotion) - 100 if move.promotion else 0)


def captures_on(board, square):
    return list(board.generate_legal_captures(to_mask=chess.BB_SQUARES[square]))


def reply_gain(board, square, depth=EXCHANGE_DEPTH):
    """Approximate SEE with the cheapest legal attacker, including x-rays."""
    if depth <= 0:
        return 0
    captures = captures_on(board, square)
    if not captures:
        return 0
    move = min(captures, key=lambda m: (piece_value(board.piece_type_at(m.from_square)),
                                        -piece_value(m.promotion), m.uci()))
    gain = material_gain(board, move)
    board.push(move)
    try:
        return max(0, gain - reply_gain(board, square, depth - 1))
    finally:
        board.pop()


def exchange_gain(board, move):
    gain = material_gain(board, move)
    board.push(move)
    try:
        return gain - reply_gain(board, move.to_square)
    finally:
        board.pop()


# A rook-for-minor exchange can be a real offer even if a subsequent pawn
# recapture makes the net local SEE loss smaller than a pawn. Require a legal
# acceptance and a residual material cost, not merely an expensive attacker.
def exchange_offer(board, move, see):
    piece = board.piece_type_at(move.from_square)
    victim = board.piece_type_at(move.to_square)
    if piece != chess.ROOK or victim not in (chess.KNIGHT, chess.BISHOP) or see > -50:
        return False
    board.push(move)
    try:
        return bool(captures_on(board, move.to_square))
    finally:
        board.pop()


def has_quiet_fork(board, move):
    """A safe non-capture newly attacks at least two credible targets.

    Include a checked king, but not pawns, and require valuable or undefended
    targets. Merely attacking two defended low-value pieces is not a fork.
    """
    old_targets = board.attacks(move.from_square)
    mover = board.turn
    piece = board.piece_type_at(move.from_square)
    if piece not in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN):
        return False
    board.push(move)
    try:
        targets = [square for square in board.attacks(move.to_square)
                   if board.color_at(square) == (not mover)
                   and board.piece_type_at(square) != chess.PAWN
                   and (piece_value(board.piece_type_at(square)) >= piece_value(piece)
                        or not board.attackers(not mover, square))]
        return len(targets) >= 2 and any(square not in old_targets for square in targets)
    finally:
        board.pop()


def creates_mate_threat(board, move):
    """Detect a newly created mate-in-one threat if the opponent could pass.

    This is a geometric threat, NOT proof that an actual reply cannot defend.
    Skip checks and positions where the mover is in check: no null-move story.
    """
    if board.is_check() or board.gives_check(move):
        return False

    def mate_in_one(pos):
        for candidate in pos.generate_legal_moves():
            if not pos.gives_check(candidate):
                continue
            pos.push(candidate)
            try:
                if pos.is_checkmate():
                    return True
            finally:
                pos.pop()
        return False

    # Only run the more expensive check for moves that actually create a
    # threat. A hypothetical null move switches the turn and clears ep.
    board.push(move)
    try:
        board.push(chess.Move.null())
        try:
            after = mate_in_one(board)
        finally:
            board.pop()
    finally:
        board.pop()
    return after and not mate_in_one(board)


def removal_of_defender(board, move):
    """Recover a real tactic hidden in a material-neutral exchange.

    If the captured piece defended a valuable target that was not immediately
    profitable to take, and every affordable same-square reply (at most two)
    now allows a profitable capture of that target, the exchange is a decision.
    This is cheap local evidence; Stockfish still decides if it is sound.
    """
    targets = [square for square in board.attacks(move.to_square)
               if board.color_at(square) == (not board.turn)
               and board.piece_type_at(square) in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN)
               and not any(exchange_gain(board, capture) >= 200 for capture in captures_on(board, square))]
    if not targets:
        return False
    board.push(move)
    try:
        replies = [reply for reply in captures_on(board, move.to_square) if exchange_gain(board, reply) >= -50]
        if not 1 <= len(replies) <= 2:
            return False
        for reply in replies:
            board.push(reply)
            try:
                if not any(exchange_gain(board, capture) >= 200
                           for square in targets for capture in captures_on(board, square)):
                    return False
            finally:
                board.pop()
        return True
    finally:
        board.pop()


def has_check_fork(board, move):
    """A capture can win a second target by giving a discovered/direct check.

    Require a newly attacked valuable piece, not just a generic checking
    capture. Engine evidence is still required to call the position interesting.
    """
    old_targets = board.attacks(move.from_square)
    mover = board.turn
    board.push(move)
    try:
        # Only direct threats from the moved piece, not phantom x-ray targets.
        return any(square not in old_targets
                   and board.color_at(square) == (not mover)
                   and board.piece_type_at(square) in (chess.ROOK, chess.QUEEN)
                   and piece_value(board.piece_type_at(square)) >= piece_value(board.piece_type_at(move.to_square))
                   for square in board.attacks(move.to_square))
    finally:
        board.pop()


@dataclass(frozen=True)
class MoveInterest:
    kind: str
    routine: bool = False
    bonus: int = 0


def classify_move(board, best, *, mate=None):
    """Evaluate the *solution*, not just the move the user happened to play."""
    if board.legal_moves.count() <= 1:
        return MoveInterest("forced", True)
    # Mating combinations are exceptions to exchange/escape rules. A mate in
    # one stays eligible (it can be surprisingly hard), but loses priority.
    if mate is not None and 0 < mate <= 3:
        return MoveInterest("mate", bonus=-18 if mate == 1 else 8 + mate)
    piece = board.piece_type_at(best.from_square)
    capture = board.is_capture(best)
    check = board.gives_check(best)
    previous = board.peek() if board.move_stack else None
    previous_capture = False
    if previous and previous.to_square == best.to_square:
        board.pop()
        try:
            previous_capture = board.is_capture(previous)
        finally:
            board.push(previous)
    if best.promotion and best.promotion != chess.QUEEN:
        return MoveInterest("underpromotion", bonus=18)
    if capture:
        see = exchange_gain(board, best)
        # Different recapturing pieces can look equally good materially yet
        # have very different tactical consequences. Retain that decision.
        if previous_capture:
            alternatives = (exchange_gain(board, m) for m in captures_on(board, best.to_square) if m != best and piece_value(board.piece_type_at(m.from_square)) <= piece_value(piece) + 100)
            comparable = any(gain >= -50 and abs(gain - see) <= 100 for gain in alternatives)
            if comparable and see >= -50:
                return MoveInterest("recaptureChoice", bonus=4)
        if see <= -150:
            return MoveInterest("sacrifice", bonus=18)
        if exchange_offer(board, best, see):
            return MoveInterest("exchangeSacrifice", bonus=18)
        if check and see >= -50 and has_check_fork(board, best):
            return MoveInterest("checkFork", bonus=14)
        if -50 <= see <= 100 and removal_of_defender(board, best):
            return MoveInterest("removalOfDefender", bonus=15)
        if previous_capture and see >= -50:
            return MoveInterest("recapture", True)
        board.push(best)
        try:
            recaptures = captures_on(board, best.to_square)
        finally:
            board.pop()
        if see >= 100 and (not recaptures or see >= 200):
            return MoveInterest("materialGrab", True)
        if recaptures and -50 <= see <= 100:
            return MoveInterest("exchange", True)
        return MoveInterest("capture", bonus=3 if check else 0)
    if best.promotion:
        board.push(best)
        try:
            safe = not captures_on(board, best.to_square)
        finally:
            board.pop()
        if safe:
            return MoveInterest("routinePromotion", True)
    if board.is_check() and piece == chess.KING and board.legal_moves.count() <= 2 and not check:
        return MoveInterest("kingEscape", True)
    if piece in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN):
        # A quiet sacrifice is a piece actually offered to a legal capture,
        # not merely a square attacked by a pinned piece.
        loss = -exchange_gain(board, best)
        if loss >= 150:
            return MoveInterest("sacrifice", bonus=18)
        if loss <= 50 and has_quiet_fork(board, best):
            return MoveInterest("quietFork", bonus=14)
        # Obvious retreat from the previous mover's attack, especially a queen
        # fleeing a pawn/knight. Do not blanket-filter tactical retreats.
        if previous and not check and piece in (chess.ROOK, chess.QUEEN):
            attacker = board.piece_type_at(previous.to_square)
            if (previous.to_square in board.attackers(not board.turn, best.from_square)
                    and piece_value(attacker) + 150 <= piece_value(piece) and loss <= 0):
                return MoveInterest("pieceEscape", True)
    if piece in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN) and not check and creates_mate_threat(board, best):
        return MoveInterest("mateThreat", bonus=15)
    return MoveInterest("quiet" if not check else "check", bonus=10 if not check else 4)

def tempting_capture(board, alternative):
    """A simple material-looking runner-up is a credible human distractor."""
    return bool(alternative and board.is_capture(alternative)
                and classify_move(board, alternative).kind in {"materialGrab", "exchange", "recapture"})
