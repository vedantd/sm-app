"""Sample balanced public rated completed blitz/rapid games from a bounded Lichess PGN archive prefix."""
import argparse
from collections import defaultdict
import hashlib
import io
import json
import random
import re
import urllib.request
from pathlib import Path

import chess.pgn
import zstandard

def sample(url, limit_bytes, seed, count_low, count_high):
    req=urllib.request.Request(url,headers={"Range":f"bytes=0-{limit_bytes-1}","User-Agent":"SameMove-offline-benchmark/1.0"})
    with urllib.request.urlopen(req,timeout=60) as response:
        compressed=response.read(limit_bytes)
    with zstandard.ZstdDecompressor().stream_reader(io.BytesIO(compressed)) as reader:
        text=reader.read().decode("utf-8",errors="replace")
    # The final partial PGN may be truncated at the compressed range boundary.
    chunks=re.split(r"(?m)(?=^\[Event \")",text)[1:-1]
    rng=random.Random(seed)
    rng.shuffle(chunks)
    groups=defaultdict(list)
    seen=set()
    target={"800-1200":count_low//2,"1400-1800":count_high//2}
    for chunk in chunks:
        headers=dict(re.findall(r'^\[(\w+) "([^"]*)"\]',chunk,re.M))
        event=headers.get("Event","").lower()
        speed="blitz" if "rated blitz" in event else "rapid" if "rated rapid" in event else None
        if not speed or headers.get("Result") not in {"1-0","0-1","1/2-1/2"} or "[%clk" not in chunk:
            continue
        if headers.get("WhiteTitle")=="BOT" or headers.get("BlackTitle")=="BOT":
            continue
        ratings=[headers.get("WhiteElo",""),headers.get("BlackElo","")]
        if not all(r.isdigit() for r in ratings):continue
        ratings=list(map(int,ratings))
        choices=[(i,band) for i,rating in enumerate(ratings) for band,lo,hi in [("800-1200",800,1200),("1400-1800",1400,1800)]
                 if lo<=rating<=hi and len(groups[(band,speed)])<target[band]]
        if not choices:continue
        side,band=rng.choice(choices)
        game=chess.pgn.read_game(io.StringIO(chunk))
        if not game or game.errors or not list(game.mainline_moves()):continue
        gid=headers.get("Site","").split("/")[-1]
        if not gid or gid in seen:continue
        # Keep the game identifier for review; strip names and irrelevant annotations.
        for node in game.mainline():
            clk=re.search(r"\[%clk [^\]]+\]",node.comment)
            node.comment=clk.group(0) if clk else ""
        for key in list(game.headers):
            if key not in {"TimeControl","Result","SetUp","FEN"}:del game.headers[key]
        pgn=game.accept(chess.pgn.StringExporter(headers=True,variations=False,comments=True))
        groups[(band,speed)].append({"id":gid,"band":band,"speed":speed,"side":"w" if side==0 else "b",
                                    "elo":ratings[side],"opponent_elo":ratings[1-side],"pgn":pgn})
        seen.add(gid)
        if all(len(groups[(band,speed)])>=n for band,n in target.items() for speed in ("blitz","rapid")):break
    games=[g for key in sorted(groups) for g in groups[key]]
    rng.shuffle(games)
    return {"source":url,"prefix_bytes":len(compressed),"prefix_sha256":hashlib.sha256(compressed).hexdigest(),
            "seed":seed,"counts":{f"{b}/{s}":len(groups[(b,s)]) for b in target for s in ("blitz","rapid")},"games":games}

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url",default="https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst")
    p.add_argument("--bytes",type=int,default=8_000_000)
    p.add_argument("--seed",type=int,default=20261222)
    p.add_argument("--low",type=int,default=200)
    p.add_argument("--high",type=int,default=100)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    result=sample(a.url,a.bytes,a.seed,a.low,a.high)
    a.out.write_text(json.dumps(result))
    print(json.dumps({k:v for k,v in result.items() if k!="games"},indent=2))
