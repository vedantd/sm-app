"""Isolated quality/latency measurement using bundled CC0 Lichess puzzles.

Run from backend: uv run python scripts/benchmark-moment-quality.py --engine /usr/games/stockfish
Pass --baseline-ref <git-ref> to compare the old ranker on *identical* UCI evidence.
This is a survival check on curated puzzles, not a calibration of human choices.
"""
import argparse
import asyncio
from collections import Counter
import csv
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time
import types

import chess
import chess.engine

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import moment_engine
from app.engine_health import open_engine
from app.moment_quality import classify_move


def baseline(ref):
    if not ref:
        return None
    source = subprocess.check_output(["git", "show", f"{ref}:backend/app/moment_engine.py"], cwd=ROOT.parent, text=True)
    module = types.ModuleType("app._moment_baseline")
    module.__package__ = "app"
    exec(compile(source, "<baseline>", "exec"), module.__dict__)
    return module


async def run(args):
    old = baseline(args.baseline_ref)
    rows = list(csv.DictReader((ROOT / "app/data/lichess_puzzles.csv").open()))[:args.limit]
    kept = Counter()
    kinds = Counter()
    dropped_themes = Counter()
    decisions = []
    rank_ms = []
    analysis_ms = []
    maia_ms = []
    if args.maia_elo:
        # Deliberately optional: no PyTorch/model dependency in the service.
        from maia2 import inference, model
        maia = model.from_pretrained(type="rapid",device="cpu")
        prepared = inference.prepare()

    async with open_engine(args.engine, threads=1, hash_mb=16) as engine:
        for row in rows:
            board = chess.Board(row["FEN"])
            moves = row["Moves"].split()
            board.push_uci(moves[0])  # Lichess uses first move to set up puzzle
            played = chess.Move.from_uci(moves[1])
            t = time.perf_counter()
            lines = await engine.analyse(board, chess.engine.Limit(nodes=moment_engine.CONFIRM_NODES, time=1.5), multipv=2)
            actual = next((l for l in lines if l["pv"][0] == played), None)
            if actual is None:
                actual = await engine.analyse(board, chess.engine.Limit(nodes=moment_engine.CONFIRM_NODES, time=1.5), root_moves=[played])
            analysis_ms.append(1000*(time.perf_counter()-t))
            score = lines[0]["score"].pov(board.turn)
            best = lines[0]["pv"][0]
            t = time.perf_counter()
            result = moment_engine.describe(board, played, lines, actual)
            rank_ms.append(1000*(time.perf_counter()-t))
            before = old.describe(board, played, lines, actual) if old else None
            quality = classify_move(board, best, mate=score.mate())
            kinds[quality.kind] += 1
            kept["v2"] += bool(result)
            kept["v1"] += bool(before)
            if before and not result:
                dropped_themes.update(row["Themes"].split())
            decision = {"id":row["PuzzleId"],"rating":int(row["Rating"]),
                              "themes":row["Themes"], "best":board.san(best),"kind":quality.kind,
                              "v1":before["tag"] if before else None,"v2":result["tag"] if result else None}
            if args.maia_elo and (before or result or quality.routine):
                # Compare policy on public CC0 fixtures only. Do not gate production
                # decisions on these uncalibrated population predictions.
                t = time.perf_counter()
                probs, _ = inference.inference_each(maia,prepared,board.fen(),args.maia_elo,args.maia_elo)
                maia_ms.append(1000*(time.perf_counter()-t))
                decision["maia"] = {"elo":args.maia_elo,"p_stockfish_best":float(probs.get(best.uci(),0)),
                                    "p_stockfish_second":float(probs.get(lines[1]["pv"][0].uci(),0)) if len(lines)>1 else None,
                                    "predicted_move":max(probs,key=probs.get)}
            decisions.append(decision)
    def p95(values):
        return sorted(values)[min(len(values)-1, int(len(values)*0.95))]
    output = {"positions":len(rows),"v2_selected":kept["v2"], "v1_selected":kept["v1"] if old else None,
              "kinds":dict(kinds), "dropped_v1_themes":dict(dropped_themes),
              "rank_median_ms":round(statistics.median(rank_ms),3), "rank_p95_ms":round(p95(rank_ms),3),
              "engine_median_ms":round(statistics.median(analysis_ms),2), "engine_p95_ms":round(p95(analysis_ms),2)}
    if maia_ms:
        output["maia_elo"] = args.maia_elo
        output["maia_median_ms"] = round(statistics.median(maia_ms),2)
        output["maia_p95_ms"] = round(p95(maia_ms),2)
    print(json.dumps(output, indent=2))
    if args.details:
        print(json.dumps(decisions,indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine",default="/usr/games/stockfish")
    parser.add_argument("--baseline-ref")
    parser.add_argument("--limit",type=int,default=105)
    parser.add_argument("--details",action="store_true")
    parser.add_argument("--maia-elo",type=int,help="Optional separate Maia-2 experiment; requires installed maia2 and pretrained rapid weights.")
    asyncio.run(run(parser.parse_args()))
