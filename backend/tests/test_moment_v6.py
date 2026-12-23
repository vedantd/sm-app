"""Cross-runtime policy evidence; PVs are legal, scores are test inputs."""
import json
from pathlib import Path
import chess
import chess.engine
import pytest
from app.moment_engine import describe, presentation_motif
from app.moment_quality import classify_move

CASES=json.loads((Path(__file__).parent/"fixtures/moment_v6.json").read_text())

def evidence(board, row):
    return {"pv":[chess.Move.from_uci(m) for m in row["pv"]],
            "score":chess.engine.PovScore(chess.engine.Mate(row["mate"]) if "mate" in row else chess.engine.Cp(row["cp"]),board.turn)}

@pytest.mark.parametrize("case",CASES,ids=lambda c:c["name"])
def test_v6_shared(case):
    board=chess.Board(case["fen"])
    played=chess.Move.from_uci(case["played"])
    for field,expected in [("top",case["expected"]),("deep",case.get("deepExpected"))]:
        if not case.get(field):continue
        rows=case[field];lines=[evidence(board,r) for r in rows]
        actual=next(l for l in lines if l["pv"][0]==played)
        result=describe(board,played,lines[:2],actual)
        assert (result or {}).get("tag") == (expected if expected in {"foundMate", "sacrifice", "onlyMove"} else None)
        assert classify_move(board,lines[0]["pv"][0],mate=rows[0].get("mate"),pv=lines[0]["pv"]).kind==case["kind"]
        if result:
            piece=board.piece_type_at(lines[0]["pv"][0].from_square)
            assert result.get("motif")==presentation_motif(case["kind"],piece)
        assert board.fen()==case["fen"]


def test_truncated_intermezzo_is_only_provisional():
    case=next(c for c in CASES if c["kind"]=="intermezzo")
    board=chess.Board(case["fen"])
    best,alt=[evidence(board,r) for r in case["top"]]
    short={**best,"pv":best["pv"][:2]}
    played=best["pv"][0]
    assert describe(board,played,[short,alt],short,allow_partial=True)["_kind"]=="provisionalIntermezzo"
    assert describe(board,played,[short,alt],short) is None
    assert describe(board,played,[best,alt],best)["_kind"]=="intermezzo"

def test_presentation_motif_is_specific_and_never_provisional():
    assert presentation_motif("quietFork",chess.KNIGHT)=="knightFork"
    assert presentation_motif("checkFork",chess.BISHOP)=="bishopFork"
    assert presentation_motif("exchangeSacrifice",chess.ROOK)=="exchangeSacrifice"
    assert presentation_motif("provisionalIntermezzo",chess.ROOK) is None
    assert presentation_motif("quiet",chess.KING) is None
