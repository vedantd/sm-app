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
    games, checked = await providers.chesscom_import("alice", "SameMove test", 1)
    assert len(games) == 1 and games[0]["external_key"] == "live:123"
    assert checked == ["2026-12"]
    games, checked = await providers.chesscom_import("alice", "SameMove test", 1,
        "https://www.chess.com/game/live/123", "2026-11")
    assert games[0]["selected_side"] == "w" and checked == ["2026-11"]


@pytest.mark.asyncio
async def test_chesscom_429(monkeypatch):
    from fastapi import HTTPException
    real_client = httpx.AsyncClient
    monkeypatch.setattr(providers.httpx, "AsyncClient", lambda **kw: real_client(
        transport=httpx.MockTransport(lambda req: httpx.Response(429)), **kw))
    with pytest.raises(HTTPException) as exc:
        await providers.chesscom_import("alice", "SameMove test", 1)
    assert exc.value.status_code == 429
