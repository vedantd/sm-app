"""Bounded, server-side chess adjudication for shared defensive challenges.

Two caches per challenge, both first-writer-wins (INSERT ... ON CONFLICT DO
NOTHING, then read back), so racing responders always see the same result:

* `challenge_engine_nodes`: the engine's defense from a position. Stored once
  and reused whatever engine profile produced it, so defenses never change.
* `challenge_move_evals`: mover-relative scores of moves searched from the same
  root position under one engine profile. A move is only ever graded against
  the best move from the same root and the same profile.

Nothing is exposed until a response is finished. A finite search is evidence,
not a proof of correctness.
"""
import asyncio
import math
from dataclasses import dataclass

import chess
import chess.engine
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .engine_health import ENGINE_ERRORS, GRADING_VERSION, engine_options, open_engine
from .errors import fail
from .models import ChallengeEngineNode, ChallengeMoveEval

TARGET = 3
MATE_CP = 10_000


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


def grade(best, played):
    """Grade a move from two same-root, same-profile scores, mover-relative.

    `mate` > 0: the mover mates in N. `mate` < 0: the mover is mated in N.
    """
    bm, pm = best["mate"], played["mate"]
    if bm is not None and bm > 0:
        if pm is None or pm <= 0:
            return "mistake"  # a forced mate was available and is gone
        return "strong" if pm - bm <= 1 else "inaccuracy"
    if bm is not None:
        # Every move is mated; grade how much resistance was given up.
        if pm is None or pm > 0:
            return "strong"
        longest, lasted = -bm, -pm
        if longest - lasted <= 1:
            return "strong"
        return "inaccuracy" if longest - lasted <= 3 and 2 * lasted >= longest else "mistake"
    if pm is not None:
        return "strong" if pm > 0 else "mistake"
    return quality(best["cp"], played["cp"])


def unavailable(retry=30):
    fail(503, "ENGINE_UNAVAILABLE", "The defender is temporarily unavailable. Retry this move.", retry=retry)


def require_engine(health):
    """Gate creating engine challenges on the server, whatever the client shows."""
    if not health.config.engine_challenges_enabled:
        fail(409, "FEATURE_DISABLED", "Engine challenges are turned off right now.")
    if not health.ready:
        unavailable(health.retry_after())


def line_profile(moves):
    return next((m["profile"] for m in reversed(moves) if m.get("by") == "player" and m.get("profile")), None)


def turn_boards(challenge, moves, uci):
    board = replay(challenge.fen, moves)
    move = chess.Move.from_uci(uci)
    if complete(challenge.fen, moves) or board.turn != (challenge.side_to_move == "w") or move not in board.legal_moves:
        fail(422, "ILLEGAL_MOVE", "Choose a legal move in the current position.")
    after = board.copy()
    after.push(move)
    return board, after


def finishes(challenge, moves, uci):
    return complete(challenge.fen, [*moves, {"uci": uci, "by": "player"}])


async def best_eval(db, cid, fen, profile):
    return await db.scalar(select(ChallengeMoveEval).where(
        ChallengeMoveEval.challenge_id == cid, ChallengeMoveEval.fen == fen,
        ChallengeMoveEval.profile_id == profile, ChallengeMoveEval.best))


async def move_eval(db, cid, fen, uci, profile):
    return await db.scalar(select(ChallengeMoveEval).where(
        ChallengeMoveEval.challenge_id == cid, ChallengeMoveEval.fen == fen,
        ChallengeMoveEval.uci == uci, ChallengeMoveEval.profile_id == profile))


async def defense_node(db, cid, fen):
    return await db.scalar(select(ChallengeEngineNode).where(
        ChallengeEngineNode.challenge_id == cid, ChallengeEngineNode.fen == fen))


@dataclass
class Needs:
    board: chess.Board
    after: chess.Board
    uci: str
    best: bool
    played: bool
    defense: bool

    @property
    def search(self):
        return self.best or self.played or self.defense


async def line_needs(db, challenge, moves, uci, profile):
    """Which searches this turn needs that are not cached under `profile`."""
    board, after = turn_boards(challenge, moves, uci)
    best = await best_eval(db, challenge.id, board.fen(), profile) if profile else None
    played = best is not None and best.uci != uci and await move_eval(db, challenge.id, board.fen(), uci, profile) is None
    defense = not finishes(challenge, moves, uci) and await defense_node(db, challenge.id, after.fen()) is None
    return Needs(board, after, uci, best is None, played, defense)


@dataclass
class Fresh:
    profile: int
    best: dict | None = None
    played: dict | None = None
    defense: dict | None = None


def scored(board, info, expected=None):
    pv = info.get("pv")
    if not pv or pv[0] not in board.legal_moves or (expected and pv[0] != expected) or "score" not in info:
        raise ValueError("Engine returned an unusable line")
    score = info["score"].pov(board.turn)
    return {"uci": pv[0].uci(), "cp": score.score(mate_score=MATE_CP), "mate": score.mate()}


async def analyze(config, health, needs):
    """Search without touching the database, so no lock or connection is held meanwhile."""
    fresh = Fresh(health.profile_id)
    limit = chess.engine.Limit(nodes=config.line_nodes, time=config.line_move_seconds)
    move = chess.Move.from_uci(needs.uci)
    try:
        async with (asyncio.timeout(config.line_turn_timeout),
                    open_engine(**engine_options(config), health=health) as engine):
            if needs.best:
                fresh.best = scored(needs.board, await engine.analyse(needs.board, limit))
            if needs.played or (fresh.best and fresh.best["uci"] != needs.uci):
                info = await engine.analyse(needs.board, limit, root_moves=[move])
                fresh.played = scored(needs.board, info, move)
            if needs.defense:
                reply = scored(needs.after, await engine.analyse(needs.after, limit))
                fresh.defense = {"best": reply["uci"], "cp": reply["cp"], "mate": reply["mate"],
                                 "v": GRADING_VERSION}
    except ENGINE_ERRORS as exc:
        health.failed(exc)
        unavailable(health.retry_after())
    health.succeeded()
    return fresh


async def store_eval(db, cid, fen, profile, scores, best):
    await db.execute(insert(ChallengeMoveEval).values(
        challenge_id=cid, fen=fen, uci=scores["uci"], profile_id=profile, best=best,
        cp=scores["cp"], mate=scores["mate"]).on_conflict_do_nothing())


def scores(row):
    return {"cp": row.cp, "mate": row.mate}


async def add_turn(db, challenge, moves, uci, fresh, profile):
    """Apply a turn from canonical cached rows, storing fresh results first.

    Stored rows always win over fresh ones, so racing responders get the same
    grade inputs and the same defense.
    """
    board, after_board = turn_boards(challenge, moves, uci)
    fen = board.fen()
    if fresh:
        profile = fresh.profile
        if fresh.best:
            await store_eval(db, challenge.id, fen, profile, fresh.best, True)
    best = await best_eval(db, challenge.id, fen, profile) if profile else None
    if best is None:
        unavailable()
    played = best if best.uci == uci else await move_eval(db, challenge.id, fen, uci, profile)
    if played is None:
        # A lost race for the best row still yields a same-root score for this move.
        source = next((s for s in (fresh.played, fresh.best) if s and s["uci"] == uci), None) if fresh else None
        if source is None:
            unavailable()
        await store_eval(db, challenge.id, fen, profile, source, False)
        played = await move_eval(db, challenge.id, fen, uci, profile)
    preferred = best.uci == uci
    entry = {"uci": uci, "san": board.san(chess.Move.from_uci(uci)), "by": "player",
             "grade": "strong" if preferred else grade(scores(best), scores(played)),
             "bestCp": best.cp, "playedCp": played.cp, "bestMate": best.mate, "playedMate": played.mate,
             "preferred": preferred, "profile": profile, "v": GRADING_VERSION}
    result = [*moves, entry]
    if not complete(challenge.fen, result):
        fen_after = after_board.fen()
        if fresh and fresh.defense:
            await db.execute(insert(ChallengeEngineNode).values(
                challenge_id=challenge.id, fen=fen_after, analysis=fresh.defense,
                profile_id=fresh.profile).on_conflict_do_nothing())
        node = await defense_node(db, challenge.id, fen_after)
        if node is None:
            unavailable()
        defense = chess.Move.from_uci(node.analysis["best"])
        if defense not in after_board.legal_moves:
            unavailable()
        result.append({"uci": defense.uci(), "san": after_board.san(defense), "by": "engine"})
    return result


def line_fields(attempt):
    if attempt.played_line is None:
        return {}
    return {"line": attempt.played_line, "lineComplete": attempt.line_complete,
            "reasoning": attempt.reasoning or ""}
