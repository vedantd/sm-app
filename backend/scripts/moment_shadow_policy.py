"""Experimental offline-only exception to the V5 tactical score ceiling.

A clearly tactical, nonroutine best move can be interesting even when it
wins decisively, provided the alternative does not also win. Never bypass
routine recovery, ordinary recaptures, or the main engine confirmation.
"""
from app import moment_engine as engine
from app.moment_quality import classify_move


def tactical_cap_exception(original, board, played, lines, played_line):
    result = original(board, played, lines, played_line)
    if result is not None or len(lines) < 2:
        return result
    top = lines[0]
    best = top["pv"][0]
    score = top["score"].pov(board.turn)
    b = score.score(mate_score=10_000)
    a = played_line["score"].pov(board.turn).score(mate_score=10_000)
    second = lines[1]["score"].pov(board.turn).score(mate_score=10_000)
    gap = engine.chance(b) - engine.chance(second)
    if best != played or score.mate() is not None or b <= 400 or second > 100 or gap < 35:
        return None
    interest = classify_move(board, best)
    if interest.routine or interest.kind not in {"quietFork","checkFork","removalOfDefender","mateThreat","underpromotion"}:
        return None
    san = board.san(best)
    return {"tag":"onlyMove","impact":round(45+gap+interest.bonus,1),
            "question":"Can you find the move that holds up?",
            "note":f"I played {san}.",
            "reason":f"{san} is far ahead of the next option in this search.",
            "best":b,"played":a,"bestSan":san,"playedSan":san,
            "_kind":interest.kind,"_pv":[m.uci() for m in top["pv"][:5]]}
