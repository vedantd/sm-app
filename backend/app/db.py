from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


def make_database(url: str):
    engine = create_async_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=5,
                                 pool_timeout=3, hide_parameters=True, connect_args={"command_timeout": 10, "server_settings": {"lock_timeout": "5000", "idle_in_transaction_session_timeout": "15000"}})
    return engine, async_sessionmaker(engine, expire_on_commit=False)


async def database(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.sessions() as db:
        yield db  # routes explicitly commit writes; connection closes and rolls back unfinished work
