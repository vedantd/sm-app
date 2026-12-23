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
from .moment_quality import classify_move, tempting_capture, exchange_gain, captures_on
from .moment_clock import clock_boosts

VERSION = 6
MAX_PLIES = 160
QUICK_NODES = 12_000
CONFIRM_NODES = 120_000
COUNTERFACTUAL_NODES = 24_000
MAX_COUNTERFACTUALS = 2
COUNTERFACTUAL_TIME = 0.5


def chance(score):
    return 100 / (1 + math.exp(-0.00368208 * score))


SACRIFICE_KINDS = {"sacrifice", "exchangeSacrifice"}
TACTICAL_KINDS = SACRIFICE_KINDS | {"checkFork", "quietFork", "mateThreat", "removalOfDefender", "underpromotion", "skewer", "intermezzo", "provisionalIntermezzo"}


def shareable(tag, kind, mate, second_mate, gap, drop, distractor):
    """Precision over recall: a large eval swing alone is not a social puzzle.

    Mirror the browser policy. These conservative gates are starting points,
    not a measured human solve probability or a target number of suggestions.
    """
    tactical = kind in TACTICAL_KINDS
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


def presentation_motif(kind, piece):
    """Stable presentation metadata only; no additional search or ranking."""
    if kind in {"quietFork", "checkFork"}:
        return {chess.KNIGHT: "knightFork", chess.BISHOP: "bishopFork",
                chess.ROOK: "rookFork", chess.QUEEN: "queenFork"}.get(piece, "fork")
    if kind == "mate":
        return "matingCombination"
    if kind in {"exchangeSacrifice", "sacrifice", "skewer", "intermezzo",
                "removalOfDefender", "mateThreat", "underpromotion", "recaptureChoice"}:
        return kind
    return None


def describe(board, played, lines, played_line, *, allow_partial=False):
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
    interest = classify_move(board, best, mate=mate, pv=top["pv"], allow_partial=allow_partial)
    if interest.routine:
        return None
    if (not tag and best == played and mate is None and b > 400 and second <= 100 and gap >= 35
            and interest.kind in TACTICAL_KINDS - SACRIFICE_KINDS):
        tag, rank = "onlyMove", 45 + gap
        reason = f"{san} is far ahead of the next option in this search."
        question = "Can you find the move that holds up?"
    if interest.kind in SACRIFICE_KINDS and best == played and b >= -100 and (not tag or tag == "onlyMove"):
        tag, rank = "sacrifice", 68 + min(gap, 25)
        reason = f"{san} offers material, yet holds up in the engine's search."
        question = "Would you risk material for this idea?"
    distractor = (interest.kind in (TACTICAL_KINDS | {"quiet"}) and gap >= 12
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
    motif = presentation_motif(interest.kind, board.piece_type_at(best.from_square))
    return {**({"motif": motif} if motif else {}), "tag": tag, "impact": round(rank + interest.bonus + (10 if distractor else 0), 1), "question": question,
            "note": f"I played {san}.", "reason": reason, "best": b, "played": a,
            "bestSan": best_san, "playedSan": san,
            # Private evidence for episode ranking, removed before publishing.
            "_kind": interest.kind, "_pv": [move.uci() for move in top["pv"][:5]]}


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
    return describe(board, move, lines, actual, allow_partial=nodes == QUICK_NODES)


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


def rank_episodes(candidates, moves):
    """Choose the independently qualified setup of a linked tactical episode.

    Link only actual played, engine-backed setups to a later found mate.
    Either the confirmed PV contains the played continuation or the very next
    opponent move accepts the offered piece. Never group merely by proximity,
    never hide a missed tactic, and never promote rejected positions.
    """
    groups = []
    for candidate in sorted(candidates, key=lambda item: item["index"]):
        target = None
        if candidate["tag"] == "foundMate" and candidate["bestSan"] == candidate["playedSan"]:
            for group in groups:
                for earlier in group:
                    distance = candidate["index"] - earlier["index"]
                    setup = earlier["tag"] in {"sacrifice", "onlyMove"} and earlier["_kind"] in TACTICAL_KINDS
                    mating = earlier["tag"] == "foundMate"
                    if distance not in (2, 4) or not (setup or mating) or earlier["bestSan"] != earlier["playedSan"]:
                        continue
                    start = earlier["index"]
                    actual = moves[start:candidate["index"] + 1]
                    follows_pv = (len(actual) == distance + 1
                                  and earlier["_pv"][:len(actual)] == [move.uci() for move in actual])
                    accepts_offer = (distance == 2 and len(actual) == 3 and earlier["tag"] == "sacrifice"
                                     and earlier["_kind"] in SACRIFICE_KINDS
                                     and actual[1].to_square == actual[0].to_square)
                    if follows_pv or accepts_offer:
                        target = group
                        break
                if target is not None:
                    break
        if target is None:
            groups.append([candidate])
        else:
            target.append(candidate)
    # The episode competes on its strongest member, but its representative
    # is the linked setup, not the later execution. Preserve the wire shape.
    groups.sort(key=lambda group: (-max(item["impact"] for item in group), group[0]["index"]))
    return [{**{key: value for key, value in group[0].items() if not key.startswith("_")},
             "impact": max(item["impact"] for item in group)}
            for group in groups]


def acceptance_probe(pos, move, actual_reply, result):
    """Select one credible material acceptance of a confirmed sacrifice.

    Prefer the actual human reply; otherwise test the most profitable legal
    capture on the offered square. Skip best-defense PV replies: the normal
    confirmation already analyses them.
    """
    if result["tag"] != "sacrifice" or result["bestSan"] != result["playedSan"]:
        return None
    child = pos.copy()
    child.push(move)
    replies = captures_on(child, move.to_square)
    if actual_reply in replies:
        reply = actual_reply
    else:
        ranked = [(exchange_gain(child, reply), reply.uci(), reply) for reply in replies]
        ranked.sort(key=lambda x: (-x[0], x[1]))
        if not ranked or ranked[0][0] < 100:
            return None
        reply = ranked[0][2]
    if result["_pv"][1:2] == [reply.uci()]:
        return None
    san = child.san(reply)
    child.push(reply)
    return child, san


def counterfactual_bonus(baseline, score, mate):
    """Reward evidence of a trap, not just a good move or later checkmate."""
    if baseline < 9000 and mate is not None and 0 < mate <= 3:
        return 10.0
    gap = chance(score) - chance(baseline)
    return 8.0 if gap >= 20 else 0.0


async def probe_confirmed(engine, confirmed, positions, moves, deadline):
    """Two spare, small bounded searches per game, only after confirmation.

    A conditional line can improve ranking; it cannot create eligibility or
    turn a defended position into a claim of forced mate at the root.
    """
    used = 0
    for result in sorted(confirmed, key=lambda item: (-item["impact"], item["index"])):
        if used >= MAX_COUNTERFACTUALS or asyncio.get_running_loop().time() + 1.0 >= deadline:
            break
        i = result["index"]
        if result["tag"] != "sacrifice":
            continue
        pos, move = positions[i]
        reply = moves[i + 1] if i + 1 < len(moves) else None
        probe = acceptance_probe(pos, move, reply, result)
        if probe is None:
            continue
        child, san = probe
        used += 1
        if child.is_game_over():
            continue
        line = await engine.analyse(child, chess.engine.Limit(nodes=COUNTERFACTUAL_NODES, time=COUNTERFACTUAL_TIME))
        if "score" not in line:
            continue
        evaluation = line["score"].pov(pos.turn)
        mate = evaluation.mate()
        bonus = counterfactual_bonus(result["best"], evaluation.score(mate_score=10_000), mate)
        if bonus:
            result["impact"] = round(result["impact"] + bonus, 1)
            if mate is not None and 0 < mate <= 3:
                result["reason"] += f" If the opponent accepts with {san}, the search finds mate in {mate}."
            else:
                result["reason"] += f" Accepting with {san} substantially worsens their position in the search."


async def scan_game(path, pgn, side, *, expected="", threads=1, hash_mb=16, timeout=85, health=None, raw_pgn=None):
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None or game.errors:
        return []
    moves = list(game.mainline_moves())
    if len(moves) > MAX_PLIES:
        return []  # manual picker remains available for unusually long games
    bonuses = clock_boosts(game, raw_pgn)
    board = game.board()
    candidates = []
    deadline = asyncio.get_running_loop().time() + timeout
    try:
        async with (asyncio.timeout(timeout),
                    open_engine(path, expected=expected, threads=threads, hash_mb=hash_mb, health=health) as engine):
            for i, move in enumerate(moves):
                if board.turn == (side == "w") and board.legal_moves.count() > 1:
                    result = await assess(engine, board, move, QUICK_NODES)
                    if result:
                        candidates.append((round(result["impact"] + bonuses[i], 1), i, board.copy(), move, result["_pv"][0]))
                board.push(move)
            confirmed = []
            positions = {}
            for _, i, pos, move, quick_best in shortlist(candidates):
                result = await assess(engine, pos, move, CONFIRM_NODES)
                if not result or result["_pv"][0] != quick_best:
                    continue
                confirmed.append({**result, "index": i, "fen": pos.fen(), "side": side,
                                  "impact": round(result["impact"] + bonuses[i], 1),
                                  "moveNumber": pos.fullmove_number})
                positions[i] = (pos, move)
            await probe_confirmed(engine, confirmed, positions, moves, deadline)
            # One standout per game, or none. Do not fill a quota.
            distinct = rank_episodes(confirmed, moves)[:1]
    except ENGINE_ERRORS as exc:
        if health:
            health.failed(exc)
        raise
    if health:
        health.succeeded()
    return distinct
