"""Shared clock fixtures, owner privacy and bounded counterfactual probes."""
import asyncio
import io
import json
import time
from pathlib import Path
from types import SimpleNamespace

import chess
import chess.engine
import chess.pgn
import pytest

from app.games import game_view
from app import moment_clock
from app.moment_clock import clock_boosts, replay_clock_boosts, enrich_clock_source
from app.moment_engine import (acceptance_probe, counterfactual_bonus, probe_confirmed,
                               COUNTERFACTUAL_NODES, MAX_COUNTERFACTUALS)
from app.chess_logic import parse_game

FIXTURES = json.loads((Path(__file__).parent / "fixtures/moment_clocks.json").read_text())
EPISODE = json.loads((Path(__file__).parent / "fixtures/moment_episodes.json").read_text())


@pytest.mark.parametrize("fixture", FIXTURES, ids=lambda f: f["name"])
def test_clock_fixture(fixture):
    game = chess.pgn.read_game(io.StringIO(fixture["pgn"]))
    assert clock_boosts(game) == fixture["expected"]


def test_raw_clocks_align_to_clean_replay_and_do_not_leak():
    raw = '[White "w"]\n[Black "b"]\n' + FIXTURES[0]["pgn"]
    parsed = parse_game(raw, "w")
    replay = parsed["replay_pgn"]
    assert "[%clk" not in replay and "TimeControl" not in replay
    assert replay_clock_boosts(replay, raw) == FIXTURES[0]["expected"]
    # A different game cannot lend its clocks to the replay.
    assert replay_clock_boosts(replay, raw.replace("1. e4", "1. d4")) == [0] * 12
    game = SimpleNamespace(id="test", provider="chesscom", raw_pgn=raw,
                           source_verified=True, imported_for="w", canonical_url=None,
                           finished_at=None, **parsed)
    assert "momentClockBoosts" not in game_view(game)
    dto = game_view(game, detail=True)
    assert dto["pgn"] == replay and dto["momentClockBoosts"] == FIXTURES[0]["expected"]
    assert "raw_pgn" not in dto


def test_clock_cache_is_content_keyed_bounded_and_immutable(monkeypatch):
    moment_clock._CLOCK_CACHE.clear()
    monkeypatch.setattr(moment_clock, "_CLOCK_CACHE_MAX", 2)
    raw = FIXTURES[0]["pgn"]
    replay = raw
    calls = []
    parse = chess.pgn.read_game

    def counted(*args, **kwargs):
        calls.append(1)
        return parse(*args, **kwargs)

    monkeypatch.setattr(chess.pgn, "read_game", counted)
    first = replay_clock_boosts(replay, raw)
    assert first == FIXTURES[0]["expected"] and len(calls) == 2
    first[0] = 99
    assert replay_clock_boosts(replay, raw) == FIXTURES[0]["expected"]
    assert len(calls) == 2
    # Clock enrichment or a different replay cannot reuse a stale result.
    assert replay_clock_boosts(replay, raw.replace("1. e4", "1. d4")) == [0]*len(first)
    assert len(calls) == 4
    other = raw.replace("1. e4", "1. d4")
    replay_clock_boosts(other, raw)
    assert len(moment_clock._CLOCK_CACHE) == 2
    before = len(calls)
    assert replay_clock_boosts(replay, raw) == FIXTURES[0]["expected"]
    assert len(calls) == before + 2  # evicted oldest
    moment_clock._CLOCK_CACHE.clear()


def test_clock_cache_100_game_repeated_bootstrap_work(monkeypatch):
    """Measure derivation alone on representative completed fixture games."""
    moment_clock._CLOCK_CACHE.clear()
    replay = EPISODE["pgn"]
    raw = EPISODE["clockPgn"]
    # Vary a harmless PGN header so this represents 100 distinct content keys.
    inputs = [(replay, f'[Site "fixture-{i}"]\n' + raw) for i in range(100)]
    parse = chess.pgn.read_game
    calls = []

    def counted(*args, **kwargs):
        calls.append(1)
        return parse(*args, **kwargs)

    monkeypatch.setattr(chess.pgn, "read_game", counted)
    start = time.perf_counter()
    cold = [replay_clock_boosts(*args) for args in inputs]
    cold_ms = (time.perf_counter()-start)*1000
    assert len(calls) == 200 and all(v[47] == 6.1 for v in cold)
    start = time.perf_counter()
    warm = [replay_clock_boosts(*args) for args in inputs]
    warm_ms = (time.perf_counter()-start)*1000
    assert warm == cold and len(calls) == 200  # zero re-parses
    print(f"clock DTO benchmark 100 games: cold={cold_ms:.1f}ms warm={warm_ms:.1f}ms PGN parses=200/0")
    moment_clock._CLOCK_CACHE.clear()


def test_clock_actual_sacrifice_took_longer_than_execution():
    boosts = replay_clock_boosts(EPISODE["pgn"], EPISODE["clockPgn"])
    assert boosts[47] == 6.1 and boosts[49] == 0


def test_counterfactual_never_claims_generic_advantage_is_trap():
    assert counterfactual_bonus(350, 380, None) == 0
    assert counterfactual_bonus(350, 9997, 3) == 10
    assert counterfactual_bonus(9995, 9997, 3) == 0
    assert counterfactual_bonus(0, 300, None) == 8


def sacrifice_position():
    moves=[chess.Move.from_uci(m) for m in EPISODE["moves"]]
    pos=chess.Board(EPISODE["start"])
    for m in moves[:47]:
        pos.push(m)
    result={"index":47,"tag":"sacrifice","bestSan":"Rxe5","playedSan":"Rxe5",
            "best":350,"impact":111,"reason":"Sound offer.", "_pv":["e8e5","g2g4"]}
    return pos,moves,result


def test_acceptance_probe_exact_legal_reply_and_skip_best_defense():
    pos,moves,result=sacrifice_position()
    child, san=acceptance_probe(pos,moves[47],moves[48],result)
    assert san=="dxe5" and child.turn==pos.turn and child.peek()==moves[48]
    # The non-accepting game reply can still lead us to probe an affordable
    # legal capture; the original game board and move stack are unchanged.
    declined = acceptance_probe(pos,moves[47],chess.Move.from_uci("g2g4"),result)
    assert declined and declined[1]=="dxe5"
    assert acceptance_probe(pos,moves[47],moves[48],{**result,"_pv":[moves[47].uci(),moves[48].uci()]}) is None
    assert acceptance_probe(pos,moves[47],moves[48],{**result,"tag":"onlyMove"}) is None
    # The position and its move history must remain unmodified.
    assert pos.move_stack==moves[:47]


@pytest.mark.asyncio
async def test_counterfactual_search_budget_and_conditional_reason():
    pos,moves,result=sacrifice_position()
    calls=[]
    class Engine:
        async def analyse(self, child, limit):
            calls.append((child.fen(), limit.nodes, limit.time))
            return {"score":chess.engine.PovScore(chess.engine.Mate(3),pos.turn)}
    # Three eligible entries exercise the absolute cap; other tags never probe.
    candidates=[dict(result) for _ in range(3)] + [{**result,"tag":"foundMate"}]
    positions={47:(pos,moves[47])}
    await probe_confirmed(Engine(),candidates,positions,moves,asyncio.get_running_loop().time()+20)
    assert len(calls)==MAX_COUNTERFACTUALS
    assert all(call[1]==COUNTERFACTUAL_NODES and call[2]<=0.5 for call in calls)
    assert "If the opponent accepts with dxe5" in candidates[0]["reason"]
    assert candidates[0]["impact"]==121 and candidates[2]["impact"]==111
    calls.clear()
    await probe_confirmed(Engine(),candidates,positions,moves,asyncio.get_running_loop().time())
    assert not calls


def test_backfill_only_verified_identical_replay_and_matching_hash():
    import re
    raw = '[White "w"]\n[Black "b"]\n' + FIXTURES[0]["pgn"]
    old_raw = re.sub(r"\{[^}]*\}", "", raw)
    old = parse_game(old_raw, "w")
    new = parse_game(raw, "w")
    game = SimpleNamespace(raw_pgn=old_raw, source_verified=True, **old)
    row = {**new, "raw_pgn": raw, "source_verified": True}
    replay = game.replay_pgn
    assert not enrich_clock_source(game, {**row,"source_verified":False})
    assert not enrich_clock_source(game, {**row,"replay_pgn":"different"})
    assert game.raw_pgn == old_raw and game.pgn_hash == old["pgn_hash"]
    assert enrich_clock_source(game, row)
    assert game.raw_pgn == raw and game.pgn_hash == new["pgn_hash"]
    assert game.replay_pgn == replay
    assert not enrich_clock_source(game, row)
