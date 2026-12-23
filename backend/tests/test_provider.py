import httpx
import pytest

from app import providers
from app.errors import fail

PGN = '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 1-0'


@pytest.mark.asyncio
async def test_chesscom_archive_import_and_exact_link(monkeypatch):
    real_client = httpx.AsyncClient
    calls = []
    def handler(request):
        calls.append(str(request.url))
        assert request.url.host == "api.chess.com"
        assert request.headers["User-Agent"] == "SameMove test"
        if request.url.path.endswith("archives"):
            return httpx.Response(200, json={"archives": [
                "https://evil.test/pub/player/alice/games/2026/12",
                "https://api.chess.com/pub/player/alice/games/2026/11",
                "https://api.chess.com/pub/player/alice/games/2026/12",
            ]})
        return httpx.Response(200, json={"games": [
            {"url":"https://www.chess.com/game/live/123", "rules":"chess","pgn":PGN,
             "end_time":1766000000,"white":{"username":"alice"},"black":{"username":"bob"}},
            {"url":"https://www.chess.com/game/live/234", "rules":"chess960","pgn":PGN,
             "end_time":1766000001,"white":{"username":"alice"},"black":{"username":"bob"}},
        ]})
    monkeypatch.setattr(providers.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    games, checked, next_before = await providers.chesscom_import("alice", "SameMove test", 1)
    assert len(games) == 1 and games[0]["external_key"] == "live:123"
    assert checked == ["2026-12"] and next_before == 1766000000 * 1000
    games, checked, next_before = await providers.chesscom_import("alice", "SameMove test", 1,
        "https://www.chess.com/game/live/123", "2026-11")
    assert games[0]["selected_side"] == "w" and checked == ["2026-11"] and next_before is None


@pytest.mark.asyncio
async def test_chesscom_pages_back_through_older_months(monkeypatch):
    real_client = httpx.AsyncClient
    months = [f"2026/{m:02d}" for m in range(1, 13)]
    def game(n, end):
        return {"url": f"https://www.chess.com/game/live/{n}", "rules": "chess", "pgn": PGN, "end_time": end,
                "white": {"username": "alice"}, "black": {"username": "bob"}}
    def handler(request):
        if request.url.path.endswith("archives"):
            return httpx.Response(200, json={"archives": ["https://api.chess.com/pub/player/alice/games/" + m for m in months]})
        month = int(request.url.path.rsplit("/", 1)[1])
        start = int(providers.datetime(2026, month, 1, tzinfo=providers.UTC).timestamp())
        return httpx.Response(200, json={"games": [game(month * 10 + i, start + 3600 * (i + 1)) for i in range(2)]})
    monkeypatch.setattr(providers.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    first, checked, cursor = await providers.chesscom_import("alice", "SameMove test", 3)
    assert [g["external_key"] for g in first] == ["live:121", "live:120", "live:111"] and checked == ["2026-12", "2026-11"]
    second, checked, cursor = await providers.chesscom_import("alice", "SameMove test", 3, before=cursor)
    assert [g["external_key"] for g in second] == ["live:110", "live:101", "live:100"] and checked == ["2026-11", "2026-10"]
    seen = {g["external_key"] for g in first + second}
    while cursor is not None:
        page, _, cursor = await providers.chesscom_import("alice", "SameMove test", 20, before=cursor)
        assert not seen & {g["external_key"] for g in page}
        seen |= {g["external_key"] for g in page}
    assert len(seen) == 24


@pytest.mark.asyncio
async def test_chesscom_429(monkeypatch):
    monkeypatch.setattr(providers,"_chesscom_blocked_until",0)
    from fastapi import HTTPException
    real_client = httpx.AsyncClient
    monkeypatch.setattr(providers.httpx, "AsyncClient", lambda **kw: real_client(
        transport=httpx.MockTransport(lambda req: httpx.Response(429)), **kw))
    with pytest.raises(HTTPException) as exc:
        await providers.chesscom_import("alice", "SameMove test", 1)
    assert exc.value.status_code == 429

@pytest.mark.asyncio
async def test_lichess_player_and_exact_game(monkeypatch):
    real_client=httpx.AsyncClient
    pgn='[Event "Rated rapid"]\n[Site "https://lichess.org/game/Ab123cdE"]\n'+PGN
    calls=[]
    def handler(req):
        calls.append(req.url.path)
        assert req.url.host=="lichess.org"
        assert req.url.params["clocks"] == "true"
        assert req.headers["Accept"]=="application/x-chess-pgn"
        return httpx.Response(200,content=pgn.encode())
    monkeypatch.setattr(providers.httpx,"AsyncClient",lambda **kw:real_client(transport=httpx.MockTransport(handler),**kw))
    rows,_,_=await providers.lichess_import("alice","SameMove test",1)
    assert rows[0]["external_key"]=="Ab123cdE" and rows[0]["source_verified"]
    exact,_,_=await providers.lichess_import("alice","SameMove test",1,"https://lichess.org/Ab123cdEabcd/black")
    assert exact[0]["canonical_url"]=="https://lichess.org/Ab123cdE"
    assert calls==["/api/games/user/alice","/game/export/Ab123cdE"]
    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        await providers.lichess_import("alice","SameMove test",1,"https://evil.example/Ab123cdE")
    with pytest.raises(HTTPException):
        await providers.lichess_import("carol","SameMove test",1,"https://lichess.org/Ab123cdE")


@pytest.mark.asyncio
async def test_provider_malformed_response_and_cooldown(monkeypatch):
    from fastapi import HTTPException
    real_client=httpx.AsyncClient
    monkeypatch.setattr(providers,"_chesscom_blocked_until",0)
    monkeypatch.setattr(providers,"_lichess_blocked_until",0)
    calls=[]
    def handler(req):
        calls.append(req.url.host)
        return httpx.Response(429 if req.url.host=="lichess.org" else 200,json=["wrong shape"])
    monkeypatch.setattr(providers.httpx,"AsyncClient",lambda **kw:real_client(transport=httpx.MockTransport(handler),**kw))
    with pytest.raises(HTTPException) as err:
        await providers.chesscom_import("alice","SameMove test",1)
    assert err.value.status_code==502
    for _ in range(2):
        with pytest.raises(HTTPException) as err:
            await providers.lichess_import("alice","SameMove test",1)
        assert err.value.status_code==429
    assert calls.count("lichess.org")==1
