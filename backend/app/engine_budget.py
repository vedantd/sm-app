"""One in-process budget for every Stockfish search in this API process.

Interactive turns never queue: a full budget is an immediate ENGINE_BUSY.
Background scans wait for a slot and are capped below the total, so at least
`slots - background_slots` searches are always available to players.
"""
import asyncio
from contextlib import asynccontextmanager

from .errors import fail


class EngineBudget:
    def __init__(self, slots, background_slots):
        self.slots, self.background_slots = slots, background_slots
        self.active = self.background_active = self.peak = self.rejected = 0
        self._freed = asyncio.Event()

    def _take(self):
        self.active += 1
        self.peak = max(self.peak, self.active)

    def _release(self):
        self.active -= 1
        self._freed.set()

    @asynccontextmanager
    async def interactive(self):
        if self.active >= self.slots:
            self.rejected += 1
            fail(503, "ENGINE_BUSY", "The defender is busy. Try again shortly.", retry=5)
        self._take()
        try:
            yield
        finally:
            self._release()

    @asynccontextmanager
    async def background(self):
        while self.background_active >= self.background_slots or self.active >= self.slots:
            self._freed.clear()
            await self._freed.wait()
        self.background_active += 1
        self._take()
        try:
            yield
        finally:
            self.background_active -= 1
            self._release()
