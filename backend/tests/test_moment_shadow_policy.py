"""Production V6 incorporates the previously validated shadow exception."""
import chess
import chess.engine

from app.moment_engine import describe
from scripts.moment_shadow_policy import tactical_cap_exception


def line(board, san, cp):
    return {"pv":[board.parse_san(san)],"score":chess.engine.PovScore(chess.engine.Cp(cp),board.turn)}


def test_verified_fork_above_v5_ceiling():
    board=chess.Board("r1b3k1/1p4pp/p1n2p2/2b5/5B2/2P1PB1P/r4PP1/1R3RK1 w - - 2 18")
    best=line(board,"Bd5+",443)
    alt=line(board,"Rfd1",-435)
    assert describe(board,best["pv"][0],[best,alt],best) is not None
    result=tactical_cap_exception(describe,board,best["pv"][0],[best,alt],best)
    assert result["tag"]=="onlyMove"
    assert result["_kind"]=="quietFork"
    assert tactical_cap_exception(describe,board,alt["pv"][0],[best,alt],alt)==describe(board,alt["pv"][0],[best,alt],alt)


def test_removal_of_defender_above_v5_ceiling():
    board=chess.Board("rn2k1nr/pbBp1ppp/4p3/1B5q/1b1P4/2N2P2/PPPQ2PP/R3K1NR b KQkq - 0 9")
    best=line(board,"Bxc3",536)
    alt=line(board,"Na6",-3)
    assert describe(board,best["pv"][0],[best,alt],best) is not None
    result=tactical_cap_exception(describe,board,best["pv"][0],[best,alt],best)
    assert result["_kind"]=="removalOfDefender"
    winning_alt=line(board,"Na6",300)
    assert tactical_cap_exception(describe,board,best["pv"][0],[best,winning_alt],best) is None


def test_obvious_material_capture_does_not_get_exception():
    board=chess.Board("4k3/8/8/8/8/4q3/8/4R1K1 w - - 0 1")
    best=line(board,"Rxe3",700)
    alt=line(board,"Kf1",-450)
    assert tactical_cap_exception(describe,board,best["pv"][0],[best,alt],best) is None
