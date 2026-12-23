"""Freeze actual V5 scanner outputs and shortlist evidence from completed games (offline only)."""
import argparse
import asyncio
import contextvars
import io
import json
from pathlib import Path
import random
import sys
import time

import chess.pgn

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app import moment_engine as engine

trace=contextvars.ContextVar("trace")
original_assess=engine.assess
original_rank=engine.rank_episodes
original_describe=engine.describe

async def traced_assess(uci,board,move,nodes):
    result=await original_assess(uci,board,move,nodes)
    state=trace.get()
    if len(board.move_stack)==state.get("target_index"):
        state["target_quick" if nodes==engine.QUICK_NODES else "target_confirm"]=result
    if nodes==engine.CONFIRM_NODES:
        state["confirm"].append({"index":len(board.move_stack),"result":result})
    if result and nodes==engine.QUICK_NODES:
        trace.get()["quick"].append({"index":len(board.move_stack),**result})
    return result

def traced_rank(candidates,moves):
    result=original_rank(candidates,moves)
    trace.get()["representatives"]=result
    return result

async def run(a):
    data=json.loads(a.games.read_text())
    rows=data["games"]
    sem=asyncio.Semaphore(a.workers)
    if a.trial == "tactical-cap":
        from moment_shadow_policy import tactical_cap_exception
        engine.describe=lambda *args,**kwargs:tactical_cap_exception(lambda *inner:original_describe(*inner,**kwargs),*args)
    engine.assess=traced_assess
    engine.rank_episodes=traced_rank
    existing=set()
    if a.out.exists():
        existing={json.loads(line)["id"] for line in a.out.read_text().splitlines() if line.strip()}
    async def one(row):
        async with sem:
            state={"quick":[],"confirm":[],"representatives":[],"target_index":row.get("target_index")}
            token=trace.set(state)
            start=time.perf_counter()
            try:
                result=await engine.scan_game(a.engine,row["pgn"],row["side"])
                # Choose a rejected quick candidate when possible; otherwise a
                # seeded ordinary midgame move, independent of the model.
                game=chess.pgn.read_game(io.StringIO(row["pgn"]))
                moves=list(game.mainline_moves())
                selected={r["index"] for r in state["representatives"]}
                rejected=[r for r in state["quick"] if r["index"] not in selected]
                control=None
                if rejected:
                    control={"index":max(rejected,key=lambda r:r["impact"])["index"],"type":"near_miss"}
                elif len(moves)<=engine.MAX_PLIES:
                    indices=[i for i in range(8,len(moves)) if i not in selected and i%2==(row["side"]=="b")]
                    if indices:control={"index":random.Random(row["id"]).choice(indices),"type":"ordinary_control"}
                record={k:v for k,v in row.items() if k!="pgn"}
                record.update(selected=result,representatives=state["representatives"],
                              control=control,quick_count=len(state["quick"]),plies=len(moves),
                              elapsed=time.perf_counter()-start)
                quick_by_index={r["index"]:r for r in state["quick"]}
                record["confirm_trace"]=[{"index":r["index"],
                    "quick":quick_by_index.get(r["index"]), "deep":r["result"]}
                    for r in state["confirm"]]
                for key in ("target_quick","target_confirm"):
                    if key in state:record[key]=state[key]
            except Exception as exc:
                record={k:v for k,v in row.items() if k!="pgn"}
                record["error"]=type(exc).__name__
            finally:
                trace.reset(token)
            with a.out.open("a") as f:f.write(json.dumps(record)+"\n")
            return record
    jobs=[asyncio.create_task(one(row)) for row in rows if row["id"] not in existing]
    n=len(existing)
    for job in asyncio.as_completed(jobs):
        await job;n+=1
        if n%20==0:print(f"scanned {n}/{len(rows)}",flush=True)
    engine.assess=original_assess
    engine.rank_episodes=original_rank
    engine.describe=original_describe

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--engine",required=True)
    p.add_argument("--games",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--workers",type=int,default=5)
    p.add_argument("--trial",choices=["tactical-cap"],default=None)
    asyncio.run(run(p.parse_args()))
