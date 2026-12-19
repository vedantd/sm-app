import hashlib
import io
import re

import chess
import chess.pgn

from .errors import fail


def parse_game(pgn: str, username: str):
    if "\x00" in pgn or len(pgn.encode()) > 100_000 or len(re.findall(r"\(", pgn)) > 512:
        fail(422, "INVALID_PGN")
    stream = io.StringIO(pgn)
    try:
        game = chess.pgn.read_game(stream)
        extra = chess.pgn.read_game(stream)
        moves = list(game.mainline_moves()) if game else []
    except (ValueError,RecursionError,OverflowError):
        fail(422,"INVALID_PGN")
    if game is None or game.errors or extra is not None or not moves or len(moves)>1024:
        fail(422, "INVALID_PGN")
    if game.headers.get("Variant", "Standard").lower() not in {"standard", "chess"} or game.board().chess960:
        fail(422, "UNSUPPORTED_VARIANT")
    if len(game.board().fen())>128 or game.board().fullmove_number>10000 or not game.board().is_valid() or game.headers.get("Result") not in {"1-0", "0-1", "1/2-1/2"}:
        fail(422, "INVALID_PGN")
    # Strip comments, variations and NAGs from the replay; require a final recorded result.
    without_comments = re.sub(r"\{[^}]*\}|;[^\n]*|(?m:^%[^\n]*)", " ", pgn)
    movetext = re.sub(r'(?m)^\s*\[[^\n]*\]\s*$', " ", without_comments).strip()
    # Reject gaps that python-chess's permissive parser could otherwise skip.
    # Move numbers, annotations and check/mate suffixes are legal; arbitrary prose isn't.
    cursor = 0
    gap_pattern = re.compile(r"^(?:\s|\d+\.{1,3}|[+#])*?$")
    variation_depth = 0
    for match in chess.pgn.MOVETEXT_REGEX.finditer(movetext):
        if not gap_pattern.fullmatch(movetext[cursor:match.start()]):
            fail(422, "INVALID_PGN")
        token = match.group(0)
        if token == "(":
            variation_depth += 1
            if variation_depth > 32:fail(422,"INVALID_PGN")
        if token == ")":
            variation_depth -= 1
            if variation_depth < 0:
                fail(422, "INVALID_PGN")
        cursor = match.end()
    if variation_depth or not gap_pattern.fullmatch(movetext[cursor:]):
        fail(422, "INVALID_PGN")
    result = game.headers["Result"]
    if not re.search(r"(?:^|\s)" + re.escape(result) + r"\s*$", movetext):
        fail(422, "INVALID_PGN")
    white, black = game.headers.get("White", "?"), game.headers.get("Black", "?")
    names = [white.casefold() == username.casefold(), black.casefold() == username.casefold()]
    if sum(names) != 1 or len(white) > 100 or len(black) > 100:
        fail(422, "GAME_NOT_YOURS")
    replay = chess.pgn.Game()
    replay.headers.clear()
    replay.setup(game.board())
    replay.headers["Result"] = result
    node = replay
    board = game.board()
    for move in game.mainline_moves():
        if move not in board.legal_moves:
            fail(422, "INVALID_PGN")
        node = node.add_variation(move)
        board.push(move)
    outcome = board.outcome(claim_draw=False)
    if outcome is not None and outcome.result() != result:
        fail(422, "INVALID_PGN")
    clean = replay.accept(chess.pgn.StringExporter(headers=True, variations=False, comments=False))
    return {"replay_pgn": clean, "pgn_hash": hashlib.sha256(pgn.replace("\r\n", "\n").strip().encode()).hexdigest(),
            "white_name": white, "black_name": black, "selected_side": "w" if names[0] else "b",
            "result": result, "time_control": game.headers.get("TimeControl", "")[:64] or None}


def position(pgn: str, ply_index: int, side: str):
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None or game.errors:
        fail(422, "INVALID_PGN")
    moves = list(game.mainline_moves())
    if not 0 <= ply_index < len(moves):
        fail(422, "INVALID_PLY")
    board = game.board()
    for move in moves[:ply_index]:
        board.push(move)
    if ("w" if board.turn else "b") != side:
        fail(422, "NOT_YOUR_TURN")
    answer = moves[ply_index]
    return {"fen": board.fen(), "move_number": board.fullmove_number, "side_to_move": side,
            "answer_uci": answer.uci(), "answer_san": board.san(answer)}


def legal_move(fen: str, uci: str):
    board = chess.Board(fen)
    try:
        move = chess.Move.from_uci(uci)
        if move not in board.legal_moves:
            raise ValueError
    except ValueError:
        fail(422, "ILLEGAL_MOVE")
    return move.uci(), board.san(move)
