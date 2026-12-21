"""Real-Stockfish mixed-load benchmark. Run with: pytest -m benchmark -s tests/test_engine_benchmark.py

Players finish 3-move lines against the pinned engine (some sharing lines, so
the cache is reused) while background moment scans and ordinary reads and
writes run through the same process. Sizes come from BENCH_* variables.
"""
import asyncio
import inspect
import json
import os
import platform
import random
import statistics
import time
import uuid

import chess
import pytest

from app import challenges, moments
from test_core import app, client, force_engine, login
from test_social import cmd

pytestmark = pytest.mark.benchmark

GAME = ('[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 '
        '5. O-O Be7 1-0')
SCAN = ("1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 "
        "9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 "
        "16. Qb8+ Nxb8 17. Rd8# 1-0")


def pct(values, p):
    values = sorted(values)
    return round(values[min(len(values) - 1, int(p / 100 * len(values)))] * 1000) if values else None


@pytest.mark.asyncio
async def test_real_stockfish_mixed_load(app, monkeypatch):
    if not app.state.engine.ready:
        pytest.skip("Pinned Stockfish required")
    players = int(os.getenv("BENCH_PLAYERS", "12"))
    scans = int(os.getenv("BENCH_SCANS", "3"))
    rng = random.Random(7)
    health = app.state.engine
    config = app.state.config
    held = []  # whether the request still held a DB transaction when its search began
    real = challenges.analyze

    search_times = []

    async def watched(*args):
        caller = inspect.currentframe().f_back
        held.append(caller.f_locals["db"].in_transaction())
        started = time.monotonic()
        try:
            return await real(*args)
        finally:
            search_times.append(time.monotonic() - started)
    monkeypatch.setattr(challenges, "analyze", watched)

    suffix = uuid.uuid4().hex[:6]
    turn_times, busy, errors, write_times, read_times, admission = [], 0, [], [], [], 0
    async with client(app) as owner:
        await login(owner, "bo_" + suffix, "bo_" + suffix)
        await force_engine(app)
        imported = await owner.post("/api/v1/games/import", json={"mode": "pgn", "provider": "pgn", "username": "alice", "pgn": GAME})
        gid = imported.json()["games"][0]["id"]
        bases = []
        for ply in (0, 2, 4, 6):
            p = await owner.post("/api/v1/challenges", json={"gameId": gid, "plyIndex": ply, "challengeMode": "engine"},
                                 headers={"Idempotency-Key": f"bench-{ply}-{suffix}"})
            assert p.status_code == 201, p.text
            link = (await owner.post(f"/api/v1/challenges/{p.json()['id']}/shares/link")).json()["shareId"]
            bases.append(f"/api/v1/shares/{link}")
        clients = [client(app) for _ in range(players)]
        for i, c in enumerate(clients):
            await c.__aenter__()
            await login(c, f"bp{i}_{suffix}", f"bp{i}_{suffix}")
        done = asyncio.Event()
        lines = {}

        async def play(i, c):
            nonlocal busy
            base = bases[i % len(bases)]
            assert (await c.post(base + "/accept")).status_code == 200
            choice = (i // len(bases)) % 2  # pairs of players share a line, so the cache is reused
            for step in range(3):
                state = (await c.get(base + "/line")).json()
                if state.get("ready"):
                    break
                board = chess.Board(state["fen"])
                move = sorted(board.legal_moves, key=lambda m: m.uci())[choice].uci()
                await asyncio.sleep(rng.uniform(0.05, 0.3))  # think time
                started = time.monotonic()
                while True:
                    r = await c.post(base + "/line", json={"step": step, "uci": move})
                    if r.status_code == 503 and r.json()["detail"]["code"] in {"ENGINE_BUSY", "BUSY"}:
                        busy += 1
                        await asyncio.sleep(rng.uniform(1.0, 2.5))  # a person pressing retry
                        continue
                    if r.status_code == 429:
                        await asyncio.sleep(int(r.headers.get("Retry-After", "5")))
                        continue
                    break
                if r.status_code != 200:
                    errors.append((r.status_code, r.text[:120]))
                    return
                turn_times.append(time.monotonic() - started)
            lines.setdefault((base, choice), []).append([m["uci"] for m in r.json()["moves"]])
            finished = await c.post(base + "/line/finish", json={"step": sum(m["by"] == "player" for m in r.json()["moves"])})
            if finished.status_code != 200:
                errors.append((finished.status_code, finished.text[:120]))

        async def background():
            for n in range(scans):
                await moments.budgeted_scan(config, health, SCAN, "w" if n % 2 == 0 else "b")

        async def ordinary():
            nonlocal admission
            n = 0
            while not done.is_set():
                c = clients[n % len(clients)]
                started = time.monotonic()
                if n % 3 == 0:
                    r = await c.post("/api/v1/compat/actions/preferences", json={"input": {"discussions": n % 2 == 0}})
                    write_times.append(time.monotonic() - started)
                else:
                    r = await c.get("/api/v1/bootstrap")
                    read_times.append(time.monotonic() - started)
                if r.status_code == 503 and r.json()["detail"]["code"] == "BUSY":
                    admission += 1
                elif r.status_code >= 500:
                    errors.append((r.status_code, r.text[:120]))
                n += 1
                await asyncio.sleep(0.066)  # about 5 writes and 10 reads per second

        sampled = {"live": 0, "pool": 0}

        async def sample():
            pool = app.state.sessions.kw["bind"].pool
            while not done.is_set():
                sampled["live"] = max(sampled["live"], health.live)
                sampled["pool"] = max(sampled["pool"], pool.checkedout())
                await asyncio.sleep(0.01)

        started = time.monotonic()
        side = [asyncio.create_task(t()) for t in (ordinary, sample)]
        scan_task = asyncio.create_task(background())
        await asyncio.gather(*(play(i, c) for i, c in enumerate(clients)))
        await scan_task
        elapsed = time.monotonic() - started
        done.set()
        await asyncio.gather(*side)
        for c in clients:
            await c.__aexit__(None, None, None)
    report = {
        "machine": f"{platform.system()} {platform.machine()} {os.cpu_count()} cpus",
        "engine": health.engine_id, "slots": config.engine_slots, "background": config.engine_background_slots,
        "players": players, "scans": scans, "seconds": round(elapsed, 1),
        "turns": len(turn_times), "turn_ms": {"p50": pct(turn_times, 50), "p95": pct(turn_times, 95), "max": pct(turn_times, 100)},
        "engine_busy_retries": busy, "searches": len(held),
        "search_ms": {"p50": pct(search_times, 50), "p95": pct(search_times, 95), "max": pct(search_times, 100)},
        "write_ms": {"n": len(write_times), "p50": pct(write_times, 50), "p95": pct(write_times, 95), "max": pct(write_times, 100)},
        "read_ms": {"n": len(read_times), "p50": pct(read_times, 50), "p95": pct(read_times, 95), "max": pct(read_times, 100)},
        "admission_busy": admission, "peak_stockfish_processes": sampled["live"],
        "peak_budget": health.budget.peak, "peak_pool_checked_out": sampled["pool"],
        "searches_holding_a_transaction": sum(held), "errors": errors[:5],
        "consistent_shared_lines": all(all(x == group[0] for x in group) for group in lines.values()),
    }
    print("\nENGINE_BENCHMARK " + json.dumps(report))
    assert not errors, errors
    assert sum(held) == 0
    assert sampled["live"] <= config.engine_slots and health.budget.peak <= config.engine_slots
    assert pct(write_times, 95) < 300 and pct(write_times, 100) < 1000
    assert len(turn_times) == players * 3
    assert report["consistent_shared_lines"]
