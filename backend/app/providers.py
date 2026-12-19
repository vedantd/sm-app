"""Public Chess.com API, fixed hosts, no client-supplied outbound URLs."""
import asyncio
import json
import re
import time
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

from .chess_logic import parse_game
from .errors import fail

_chesscom_lock = asyncio.Lock()
_chesscom_blocked_until = 0.0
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
            # Monthly archives can be megabytes; parsing on the event loop would stall every other request.
            parsed = await asyncio.to_thread(json.loads, body)
            if not isinstance(parsed, dict):fail(502, "PROVIDER_INVALID_RESPONSE")
            return parsed
    except (httpx.HTTPError, ValueError):
        fail(502, "PROVIDER_UNAVAILABLE")


def _month_start_ms(period: str):
    year, month = map(int, period.split("/"))
    return int(datetime(year, month, 1, tzinfo=UTC).timestamp() * 1000)


async def chesscom_import(username: str, user_agent: str, limit: int, url: str | None = None, month: str | None = None,
                          before: int | None = None):
    """Returns (rows, checked months, next_before). `before` (epoch ms, exclusive) pages back through the archive;
    next_before is where the following page starts, or None once the archive is exhausted."""
    global _chesscom_blocked_until
    target = chesscom_game_url(url)[0] if url else None
    checked = []
    rows = []
    older = []
    try:
        async with asyncio.timeout(60):
            async with _chesscom_lock, httpx.AsyncClient(timeout=10, follow_redirects=False,
                    headers={"User-Agent": user_agent, "Accept": "application/json"}) as client:
                if time.monotonic() < _chesscom_blocked_until:fail(429,"PROVIDER_RATE_LIMITED")
                base = f"https://api.chess.com/pub/player/{username}/games"
                if month:
                    periods = [month.replace("-", "/")]
                else:
                    data = await json_response(client, base + "/archives")
                    periods = []
                    archives=data.get("archives")
                    if not isinstance(archives,list):fail(502,"PROVIDER_INVALID_RESPONSE")
                    for item in archives:
                        if not isinstance(item,str):continue
                        match = ARCHIVE.fullmatch(item)
                        if match and match[1].lower() == username:
                            periods.append(f"{match[2]}/{match[3]}")
                    periods = sorted(set(periods), reverse=True)
                    if before is not None:
                        cutoff = datetime.fromtimestamp((before - 1) / 1000, UTC).strftime("%Y/%m")
                        periods = [p for p in periods if p <= cutoff]
                    periods, older = periods[:4], periods[4:]
                for period in periods:
                    checked.append(period.replace("/", "-"))
                    data = await json_response(client, base + "/" + period)
                    games=data.get("games")
                    if not isinstance(games,list):fail(502,"PROVIDER_INVALID_RESPONSE")
                    candidates=[g for g in games if isinstance(g,dict) and isinstance(g.get("end_time"),(int,float)) and 0<g["end_time"]<4102444800 and isinstance(g.get("pgn"),str)]
                    for record in sorted(candidates, key=lambda g: g["end_time"], reverse=True):
                        if record.get("rules") != "chess" or not record.get("end_time") or not record.get("pgn"):
                            continue
                        if before is not None and record["end_time"] * 1000 >= before:
                            continue
                        try:
                            canonical, key = chesscom_game_url(record["url"])
                        except Exception:
                            continue
                        if target and canonical != target:
                            continue
                        # Provider player metadata and PGN must agree.
                        if username not in {str((record.get(side) if isinstance(record.get(side),dict) else {}).get("username", "")).lower() for side in ("white", "black")}:
                            continue
                        try:
                            parsed = await asyncio.to_thread(parse_game,record["pgn"], username)
                        except Exception:
                            if target:
                                raise
                            continue
                        rows.append({**parsed, "raw_pgn": record["pgn"], "external_key": key,
                                     "canonical_url": canonical, "source_verified": True,
                                     "finished_at": datetime.fromtimestamp(record["end_time"], UTC)})
                        if target:
                            return rows, checked, None
                        if len(rows) >= limit:
                            return rows, checked, record["end_time"] * 1000
    except TimeoutError:
        fail(504, "PROVIDER_TIMEOUT")
    except Exception as exc:
        if isinstance(exc, HTTPException):
            if exc.status_code == 429:
                _chesscom_blocked_until = time.monotonic() + 60
            raise
        fail(502,"PROVIDER_INVALID_RESPONSE")
    if target and not rows:
        fail(404, "GAME_NOT_FOUND")
    # Fewer than `limit` in the months scanned: continue from the start of the oldest one, if anything is older.
    return rows, checked, _month_start_ms(periods[-1]) if older else None


_lichess_lock=asyncio.Lock()
_lichess_blocked_until=0.0


def lichess_game_url(url:str):
    try:p=urlsplit(url)
    except ValueError:fail(422,"INVALID_GAME_LINK")
    m=re.fullmatch(r"/(?:game/(?:export/)?)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:/(?:white|black))?/?",p.path)
    if p.scheme!="https" or p.netloc!="lichess.org" or not m:fail(422,"INVALID_GAME_LINK")
    return "https://lichess.org/"+m[1],m[1]


def _lichess_started_ms(game):
    try:
        start = datetime.strptime(game.headers["UTCDate"] + " " + game.headers["UTCTime"], "%Y.%m.%d %H:%M:%S")
    except (KeyError, ValueError):
        return None
    return int(start.replace(tzinfo=UTC).timestamp() * 1000)


async def lichess_import(username,user_agent,limit,url=None,before=None):
    """Returns (rows, [], next_before); `before` is epoch ms (exclusive) of the game start, as Lichess pages by it."""
    global _lichess_blocked_until
    import time
    import io
    import chess.pgn
    canonical,key=lichess_game_url(url) if url else (None,None)
    endpoint=f"https://lichess.org/game/export/{key}" if key else f"https://lichess.org/api/games/user/{username}"
    params={"evals":"false","clocks":"false"}
    if not key:params.update(max=str(limit),finished="true",ongoing="false")
    if not key and before is not None:params["until"]=str(before-1)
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
        last_start=None
        exported=0
        for pgn in pgns:
            if not pgn.strip():continue
            try:
                game=chess.pgn.read_game(io.StringIO(pgn))
                if game is None:fail(502,"PROVIDER_INVALID_RESPONSE")
                exported+=1
                last_start=_lichess_started_ms(game) or last_start
                site,game_key=lichess_game_url(game.headers.get("Site",""))
                if key and game_key!=key:fail(404,"GAME_NOT_FOUND")
                parsed=await asyncio.to_thread(parse_game,pgn,username)
            except Exception:
                if key:raise
                continue
            started=_lichess_started_ms(game)
            results.append({**parsed,"raw_pgn":pgn,"external_key":game_key,"canonical_url":site,"source_verified":True,
                            "finished_at":datetime.fromtimestamp(started/1000,UTC) if started else None})
            if len(results)>=limit:break
        if key and not results:fail(404,"GAME_NOT_FOUND")
        return results,[],last_start if not key and exported>=limit else None
    except TimeoutError:
        fail(504,"PROVIDER_TIMEOUT")
    except (httpx.HTTPError,UnicodeError):
        fail(502,"PROVIDER_UNAVAILABLE")
