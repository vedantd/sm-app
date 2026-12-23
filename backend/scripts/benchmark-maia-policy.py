"""Offline Maia-2 policy scoring on frozen V5 representatives and sampled controls.

No production dependencies; install official maia2==0.11.0 in a separate CPU venv.
Only compare move scores evaluated in the same bounded root search. Unknown
probability mass stays unknown; never treat unscored legal moves as blunders.
"""
import argparse
import asyncio
from collections import defaultdict
import io
import json
from pathlib import Path
import random
import sys
import time

import chess
import chess.engine
import chess.pgn
import torch
from maia2 import inference, model

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.engine_health import open_engine
from app.moment_engine import chance

def build_positions(games, scans, ordinary_per_band=24):
    rows={g["id"]:g for g in games}
    positions=[]
    ordinary=defaultdict(list)
    for scan in sorted(scans,key=lambda g:g["id"]):
        if "error" in scan:continue
        game=rows[scan["id"]]
        selected={r["index"] for r in scan["selected"]}
        for r in scan["representatives"]:
            positions.append((game,r["index"],"selected" if r["index"] in selected else "confirmed_alternative",r["impact"]))
        ctl=scan.get("control")
        if ctl:
            item=(game,ctl["index"],ctl["type"],None)
            if ctl["type"]=="near_miss":positions.append(item)
            else:ordinary[(game["band"],game["speed"])].append(item)
    rng=random.Random(20261222)
    for key,items in sorted(ordinary.items()):
        rng.shuffle(items)
        positions.extend(items[:ordinary_per_band//2])
    return positions

def mass_metrics(probs, scores):
    covered=sum(probs.get(m,0) for m in scores)
    if not scores:return {"covered":0,"near_best_lower":0,"bad_lower":0}
    top=max(scores.values())
    losses={m:chance(top)-chance(s) for m,s in scores.items()}
    near=sum(probs.get(m,0) for m,loss in losses.items() if loss < 5)
    bad=sum(probs.get(m,0) for m,loss in losses.items() if loss >= 20)
    # Upper bound on near-best probability accounts for unscored moves.
    return {"covered":covered,"near_best_lower":near,"near_best_upper":min(1,near+max(0,1-covered)),
            "bad_lower":bad,"bad_upper":min(1,bad+max(0,1-covered))}

def rerank_bonus(metrics):
    if metrics["covered"] < .8:return 0.0
    # An intentionally small, pre-specified trial, not learned/calibrated.
    return round(12*metrics["bad_lower"]+8*(1-metrics["near_best_upper"])-8,2)

async def run(a):
    games=json.loads(a.games.read_text())["games"]
    scans=[json.loads(x) for x in a.scans.read_text().splitlines()]
    positions=([(g,g["target_index"],"curated_target",None) for g in games]
               if a.target_only else build_positions(games,scans,a.ordinary_per_band))
    done={(r["id"],r["index"]) for r in map(json.loads,a.out.read_text().splitlines())} if a.out.exists() else set()
    torch.set_num_threads(1)
    prepared=inference.prepare()
    for speed in ("blitz","rapid"):
        t=time.perf_counter()
        maia=model.from_pretrained(type=speed,device="cpu",save_root=str(a.models))
        print(speed,"loaded",round(time.perf_counter()-t,2),flush=True)
        items=[p for p in positions if p[0]["speed"]==speed and (p[0]["id"],p[1]) not in done]
        queue=asyncio.Queue()
        for item in items:queue.put_nowait(item)
        async def worker():
            async with open_engine(a.engine,threads=1,hash_mb=16) as engine:
                while not queue.empty():
                    game,index,group,impact=queue.get_nowait()
                    row={k:v for k,v in game.items() if k!="pgn"}
                    row.update(index=index,group=group,impact=impact)
                    try:
                        pgn=chess.pgn.read_game(io.StringIO(game["pgn"]))
                        board=pgn.board()
                        moves=list(pgn.mainline_moves())
                        for move in moves[:index]:board.push(move)
                        played=moves[index]
                        t=time.perf_counter()
                        probs,_=inference.inference_each(maia,prepared,board.fen(),game["elo"],game["opponent_elo"])
                        ms=1000*(time.perf_counter()-t)
                        # The API rounds probabilities; normalize only over legal moves.
                        probs={m.uci():float(probs.get(m.uci(),0)) for m in board.legal_moves}
                        total=sum(probs.values())
                        probs={m:p/total for m,p in probs.items()}
                        top_policy=sorted(probs,key=lambda m:-probs[m])
                        t=time.perf_counter()
                        best=await engine.analyse(board,chess.engine.Limit(nodes=120_000),multipv=min(3,board.legal_moves.count()))
                        root=[line["pv"][0] for line in best]
                        solution=chess.Move.from_uci(game["solution_uci"]) if game.get("solution_uci") else None
                        pool=list(dict.fromkeys(root+[played]+([solution] if solution and board.is_legal(solution) else [])))
                        for uci in top_policy:
                            if len(pool)>=10 or sum(probs.get(m.uci(),0) for m in pool)>=.90:break
                            move=chess.Move.from_uci(uci)
                            if move not in pool:pool.append(move)
                        lines=await engine.analyse(board,chess.engine.Limit(nodes=240_000),root_moves=pool,multipv=len(pool))
                        scores={line["pv"][0].uci():line["score"].pov(board.turn).score(mate_score=10_000)
                                for line in lines if line.get("pv") and "score" in line}
                        metrics=mass_metrics(probs,scores)
                        row.update(fen=board.fen(),played=played.uci(),sf_best=root[0].uci(),
                                   maia_best=top_policy[0],played_p=probs[played.uci()],
                                   sf_best_p=probs[root[0].uci()],probs=probs,scores=scores,
                                   **metrics,maia_ms=ms,engine_ms=1000*(time.perf_counter()-t),
                                   bonus=rerank_bonus(metrics))
                        if solution and solution.uci() in scores:
                            row.update(solution_p=probs[solution.uci()],
                                       solution_loss=chance(max(scores.values()))-chance(scores[solution.uci()]))
                    except Exception as exc:
                        row["error"]=type(exc).__name__+":"+str(exc)[:120]
                    with a.out.open("a") as f:f.write(json.dumps(row)+"\n")
                return
        await asyncio.gather(*(worker() for _ in range(min(a.workers,len(items)))))
        del maia
        print(speed,"scored",len(items),flush=True)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--games",type=Path,required=True)
    p.add_argument("--scans",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--models",type=Path,required=True)
    p.add_argument("--engine",required=True)
    p.add_argument("--workers",type=int,default=4)
    p.add_argument("--ordinary-per-band",type=int,default=24)
    p.add_argument("--target-only",action="store_true")
    asyncio.run(run(p.parse_args()))
