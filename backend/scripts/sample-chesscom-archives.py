"""Sample completed rated games from specified public Chess.com player archives.

This is a clustered transfer check, not a representative platform sample.
Find the player handles on a public game page; no OAuth or private data.
The output strips player names and retains only game IDs and clock comments.
"""
import argparse
import io
import json
from pathlib import Path
import random
import re
import urllib.parse
import urllib.request

import chess.pgn


def sample(players, month, exclude, seed, per_player):
    rng=random.Random(seed)
    rows=[];seen=set(exclude)
    for i,name in enumerate(players):
        url="https://api.chess.com/pub/player/"+urllib.parse.quote(name.lower(),safe="")+"/games/"+month
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"SameMove-offline-benchmark/1.0"}),timeout=30) as response:
            archive=json.load(response)["games"]
        rng.shuffle(archive)
        count=0
        for record in archive:
            if count>=per_player:break
            gid=record["url"].rstrip("/").split("/")[-1]
            if (gid in seen or not record.get("rated") or record.get("rules")!="chess"
                or record.get("time_class") not in ("rapid","blitz")):continue
            game=chess.pgn.read_game(io.StringIO(record["pgn"]))
            if game is None or game.errors or game.headers.get("Result") not in ("1-0","0-1","1/2-1/2"):continue
            own=next((c for c in ("White","Black") if game.headers[c].lower()==name.lower()),None)
            if own is None:continue
            other="Black" if own=="White" else "White"
            elo=int(game.headers[own+"Elo"]);opp=int(game.headers[other+"Elo"])
            if not 800<=elo<=1200:continue
            for key in list(game.headers):
                if key not in {"TimeControl","Result","SetUp","FEN"}:del game.headers[key]
            for node in game.mainline():
                clk=re.search(r"\[%clk [^\]]+\]",node.comment);node.comment=clk.group(0) if clk else ""
            pgn=game.accept(chess.pgn.StringExporter(headers=True,variations=False,comments=True))
            rows.append(dict(id="cc-"+gid,band="800-1200",speed=record["time_class"],
                side="w" if own=="White" else "b",elo=elo,opponent_elo=opp,pgn=pgn,source_group=i))
            count+=1;seen.add(gid)
    return {"month":month,"seed":seed,"games":rows}

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--player",action="append",required=True)
    p.add_argument("--month",required=True,help="YYYY/MM")
    p.add_argument("--exclude",action="append",default=[])
    p.add_argument("--seed",type=int,default=20261223)
    p.add_argument("--per-player",type=int,default=30)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    a.out.write_text(json.dumps(sample(a.player,a.month,a.exclude,a.seed,a.per_player)))
