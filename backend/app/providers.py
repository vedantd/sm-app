"""Public Chess.com API, fixed hosts, no client-supplied outbound URLs."""
import asyncio
import json
import re
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx

from .chess_logic import parse_game
from .errors import fail

_chesscom_lock = asyncio.Lock()
ARCHIVE = re.compile(r"https://api\.chess\.com/pub/player/([a-zA-Z0-9_-]+)/games/(\d{4})/(0[1-9]|1[0-2])")


def chesscom_game_url(url: str):
    try:
        parsed = urlsplit(url)
    except ValueError:
        fail(422, "INVALID_GAME_LINK")
    match = re.fullmatch(r"/game/(live|daily)/(\d{1,25})/?", parsed.path)
    if parsed.scheme != "https" or parsed.netloc not in {"www.chess.com", "chess.com"} or not match:
        fail(422, "INVALID_GAME_LINK")
    return f"https://www.chess.com/game/{match[1]}/{match[2]}", f"{match[1]}:{match[2]}"


async def json_response(client, url):
    try:
        async with client.stream("GET", url) as response:
            if response.status_code == 429:
                fail(429, "PROVIDER_RATE_LIMITED")
            if response.status_code == 404:
                fail(404, "PROVIDER_PLAYER_NOT_FOUND")
            response.raise_for_status()
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > 12_000_000:
                    fail(502, "PROVIDER_RESPONSE_TOO_LARGE")
            return json.loads(body)
    except (httpx.HTTPError, ValueError):
        fail(502, "PROVIDER_UNAVAILABLE")


async def chesscom_import(username: str, user_agent: str, limit: int, url: str | None = None, month: str | None = None):
    target = chesscom_game_url(url)[0] if url else None
    checked = []
    rows = []
    try:
        async with asyncio.timeout(60):
            async with _chesscom_lock, httpx.AsyncClient(timeout=10, follow_redirects=False,
                    headers={"User-Agent": user_agent, "Accept": "application/json"}) as client:
                base = f"https://api.chess.com/pub/player/{username}/games"
                if month:
                    periods = [month.replace("-", "/")]
                else:
                    data = await json_response(client, base + "/archives")
                    periods = []
                    for item in data.get("archives", []):
                        match = ARCHIVE.fullmatch(item)
                        if match and match[1].lower() == username:
                            periods.append(f"{match[2]}/{match[3]}")
                    periods = sorted(set(periods), reverse=True)[:4]
                for period in periods:
                    checked.append(period.replace("/", "-"))
                    data = await json_response(client, base + "/" + period)
                    for record in sorted(data.get("games", []), key=lambda g: g.get("end_time", 0), reverse=True):
                        if record.get("rules") != "chess" or not record.get("end_time") or not record.get("pgn"):
                            continue
                        try:
                            canonical, key = chesscom_game_url(record["url"])
                        except Exception:
                            continue
                        if target and canonical != target:
                            continue
                        # Provider player metadata and PGN must agree.
                        if username not in {str(record.get(side, {}).get("username", "")).lower() for side in ("white", "black")}:
                            continue
                        try:
                            parsed = parse_game(record["pgn"], username)
                        except Exception:
                            if target:
                                raise
                            continue
                        rows.append({**parsed, "raw_pgn": record["pgn"], "external_key": key,
                                     "canonical_url": canonical, "source_verified": True,
                                     "finished_at": datetime.fromtimestamp(record["end_time"], UTC)})
                        if len(rows) >= limit or target:
                            return rows, checked
    except TimeoutError:
        fail(504, "PROVIDER_TIMEOUT")
    if target and not rows:
        fail(404, "GAME_NOT_FOUND")
    return rows, checked


_lichess_lock=asyncio.Lock()
_lichess_blocked_until=0.0


def lichess_game_url(url:str):
    try:p=urlsplit(url)
    except ValueError:fail(422,"INVALID_GAME_LINK")
    m=re.fullmatch(r"/(?:game/(?:export/)?)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:/(?:white|black))?/?",p.path)
    if p.scheme!="https" or p.netloc!="lichess.org" or not m:fail(422,"INVALID_GAME_LINK")
    return "https://lichess.org/"+m[1],m[1]


async def lichess_import(username,user_agent,limit,url=None):
    global _lichess_blocked_until
    import time
    import io
    import chess.pgn
    canonical,key=lichess_game_url(url) if url else (None,None)
    endpoint=f"https://lichess.org/game/export/{key}" if key else f"https://lichess.org/api/games/user/{username}"
    params={"evals":"false","clocks":"false"}
    if not key:params.update(max=str(limit),finished="true",ongoing="false")
    try:
        async with asyncio.timeout(60),_lichess_lock:
            if time.monotonic()<_lichess_blocked_until:fail(429,"PROVIDER_RATE_LIMITED")
            async with httpx.AsyncClient(timeout=15,follow_redirects=False,headers={"User-Agent":user_agent,"Accept":"application/x-chess-pgn"}) as client:
                async with client.stream("GET",endpoint,params=params) as response:
                    if response.status_code==429:
                        _lichess_blocked_until=time.monotonic()+60
                        fail(429,"PROVIDER_RATE_LIMITED")
                    if response.status_code==404:fail(404,"GAME_NOT_FOUND" if key else "PROVIDER_PLAYER_NOT_FOUND")
                    response.raise_for_status()
                    buf=bytearray()
                    async for chunk in response.aiter_bytes():
                        buf.extend(chunk)
                        if len(buf)>2_200_000:fail(502,"PROVIDER_RESPONSE_TOO_LARGE")
        pgns=re.split(r'(?m)^\s*(?=\[Event ")',buf.decode().strip())
        results=[]
        for pgn in pgns:
            if not pgn.strip():continue
            try:
                game=chess.pgn.read_game(io.StringIO(pgn))
                site,game_key=lichess_game_url(game.headers.get("Site",""))
                if key and game_key!=key:fail(404,"GAME_NOT_FOUND")
                parsed=parse_game(pgn,username)
            except Exception:
                if key:raise
                continue
            results.append({**parsed,"raw_pgn":pgn,"external_key":game_key,"canonical_url":site,"source_verified":True,"finished_at":None})
            if len(results)>=limit:break
        if key and not results:fail(404,"GAME_NOT_FOUND")
        return results,[]
    except (httpx.HTTPError,UnicodeError,TimeoutError):
        fail(502,"PROVIDER_UNAVAILABLE")
