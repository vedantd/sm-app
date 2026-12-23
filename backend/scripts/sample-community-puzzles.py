"""Offline curated-positive source: real games behind public Lichess puzzles.

Puzzle rating is NOT the source player's rating. Verify the source game PGN,
mover rating, exact board and legal solution before admitting a case.
"""
import argparse
from collections import defaultdict
import csv, io, json, random, re, time, urllib.request, hashlib
from pathlib import Path
import chess.pgn
import zstandard

UA="SameMove-offline-benchmark/1.0"
ARCHIVE="https://database.lichess.org/lichess_db_puzzle.csv.zst"
THEMES=("sacrifice","quietMove","intermezzo","deflection","fork","pin","skewer",
        "underPromotion","mateIn2","mateIn3","defensiveMove","discoveredAttack")

def fetch(url, data=None, limit=20_000_000, extra=None):
    with urllib.request.urlopen(urllib.request.Request(url,data=data,
         headers={"User-Agent":UA,**(extra or {})}),timeout=60) as r:
        out=r.read(limit+1)
    if len(out)>limit:raise ValueError("response too large")
    return out

def sample(a):
    prefix=fetch(ARCHIVE,limit=a.bytes,extra={"Range":f"bytes=0-{a.bytes-1}"})
    with zstandard.ZstdDecompressor().stream_reader(io.BytesIO(prefix)) as reader:
        raw=reader.read().decode("utf-8",errors="replace")
    rows=list(csv.DictReader(io.StringIO(raw)))[:-1]
    rng=random.Random(a.seed);rng.shuffle(rows)
    selected={};buckets=defaultdict(int)
    # Broad motifs, favor broadly accessible puzzles, then verify actual player rating.
    for row in rows:
        try:
            if not (700<=int(row["Rating"])<=1800 and int(row["Popularity"])>=70 and int(row["NbPlays"])>=100):continue
            gid=re.search(r"lichess\.org/(?:game/)?([A-Za-z0-9]{8})",row["GameUrl"])[1]
            if gid in selected:continue
            options=[t for t in THEMES if t in row["Themes"].split() and buckets[t]<a.per_theme]
            if not options:continue
            theme=min(options,key=lambda t:buckets[t])
            selected[gid]={**row,"theme":theme};buckets[theme]+=1
            if all(buckets[t]>=a.per_theme for t in THEMES):break
        except (ValueError,KeyError,TypeError):continue
    games=[]; eligible=defaultdict(int); ids=list(selected)
    for offset in range(0,len(ids),300):
        batch=ids[offset:offset+300]
        pgn=fetch("https://lichess.org/api/games/export/_ids?clocks=true&evals=false&opening=false",
            data=",".join(batch).encode(), extra={"Content-Type":"text/plain","Accept":"application/x-chess-pgn"}).decode()
        stream=io.StringIO(pgn)
        while (game:=chess.pgn.read_game(stream)) is not None:
            gid=game.headers.get("GameId",game.headers.get("Site","").split("/")[-1])
            if gid not in selected or game.errors or game.headers.get("Result") not in ("1-0","0-1","1/2-1/2"):continue
            if any(game.headers.get(c+"Title")=="BOT" for c in ("White","Black")):continue
            event=game.headers.get("Event","").lower()
            speed="rapid" if "rapid" in event else "blitz" if "blitz" in event else None
            # Tournament event labels often omit speed; use effective duration from Fischer clock.
            if not speed:
                m=re.fullmatch(r"(\d+)\+(\d+)",game.headers.get("TimeControl",""))
                if m:
                    est=int(m[1])+40*int(m[2]);speed="blitz" if 180<=est<480 else "rapid" if 480<=est<1500 else None
            if not speed:continue
            row=selected[gid]
            target=chess.Board(row["FEN"])
            line=row["Moves"].split()
            if len(line)<2:continue
            target.push_uci(line[0]);solution=chess.Move.from_uci(line[1])
            board=game.board();moves=list(game.mainline_moves())
            idx=None
            for i,move in enumerate(moves):
                if board.fen().split()[:4]==target.fen().split()[:4]:
                    idx=i;break
                board.push(move)
            if idx is None or not board.is_legal(solution):continue
            color="White" if board.turn else "Black";other="Black" if board.turn else "White"
            try:elo=int(game.headers[color+"Elo"]);opp=int(game.headers[other+"Elo"])
            except (ValueError,KeyError):continue
            band="800-1200" if 800<=elo<=1200 else "1400-1800" if 1400<=elo<=1800 else None
            if not band:continue
            eligible[band]+=1
            for node in game.mainline():
                clk=re.search(r"\[%clk [^\]]+\]",node.comment)
                node.comment=clk.group(0) if clk else ""
            for key in list(game.headers):
                if key not in {"TimeControl","Result","SetUp","FEN"}:del game.headers[key]
            clean=game.accept(chess.pgn.StringExporter(headers=True,variations=False,comments=True))
            games.append(dict(id=gid,band=band,speed=speed,side="w" if board.turn else "b",elo=elo,
                opponent_elo=opp,pgn=clean,target_index=idx,solution_uci=solution.uci(),actual_uci=moves[idx].uci(),
                puzzle_id=row["PuzzleId"],puzzle_rating=int(row["Rating"]),theme=row["theme"],themes=row["Themes"],
                popularity=int(row["Popularity"]),plays=int(row["NbPlays"])))
        print("source games requested",offset+len(batch),"eligible",dict(eligible),flush=True)
        time.sleep(.5)
    rng.shuffle(games)
    result=[]
    for band,limit in (("800-1200",a.low),("1400-1800",a.high)):
        subset=[r for r in games if r["band"]==band]
        # Round-robin by motif to preserve diversity and avoid an all-mate sample.
        groups=defaultdict(list)
        for row in subset:groups[row["theme"]].append(row)
        while len([r for r in result if r["band"]==band])<limit and any(groups.values()):
            for theme in THEMES:
                if groups[theme] and len([r for r in result if r["band"]==band])<limit:result.append(groups[theme].pop())
    return {"source":ARCHIVE,"prefix_bytes":len(prefix),"prefix_sha256":hashlib.sha256(prefix).hexdigest(),
            "seed":a.seed,"source_requested":len(ids),"eligible":dict(eligible),"games":result}
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bytes",type=int,default=4000000);p.add_argument("--seed",type=int,default=20261223)
    p.add_argument("--per-theme",type=int,default=75);p.add_argument("--low",type=int,default=60);p.add_argument("--high",type=int,default=30)
    p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    d=sample(a);a.out.write_text(json.dumps(d));print("selected",len(d["games"]),flush=True)
