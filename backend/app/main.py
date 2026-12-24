import asyncio
import hmac
import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, OperationalError, TimeoutError as PoolTimeout

from . import push, moments, recap, achievements, puzzles
from .auth import router as auth
from .config import Settings, settings
from .db import make_database
from .engine_health import EngineHealth, run_maintenance
from .limits import take_limit

log = logging.getLogger("uvicorn.error")
MAX_BODY = 150_000


def migration_head():
    return ScriptDirectory.from_config(Config(str(Path(__file__).parent.parent / "alembic.ini"))).get_current_head()


def create_app(config: Settings):
    head = migration_head()

    @asynccontextmanager
    async def lifecycle(app):
        engine, app.state.sessions = make_database(config.database_url)
        app.state.inflight = 0
        app.state.imports = 0
        push.configure(config, app.state.sessions)
        health = app.state.engine = EngineHealth(config)
        await health.probe(app.state.sessions)
        workers = []
        if config.environment != "test":
            from .challenges import cleanup_progress
            workers.append(asyncio.create_task(run_maintenance(health, app.state.sessions, cleanup_progress)))
            if config.moments_enabled:
                workers.append(asyncio.create_task(moments.run_refresher(app.state.sessions, config, health)))
        try:
            yield
        finally:
            for worker in workers:
                worker.cancel()
            await asyncio.gather(*workers, return_exceptions=True)
            try:
                async with asyncio.timeout(5):
                    await push.drain()
            except TimeoutError:
                pass
            await engine.dispose()

    app = FastAPI(title="SameMove V1", version="0.1.0", lifespan=lifecycle,
                  docs_url=None, redoc_url=None, openapi_url=None)
    app.state.config = config

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        return JSONResponse({"detail": {"code": "INVALID_INPUT", "message": "Check the supplied information."}}, status_code=422)

    @app.middleware("http")
    async def boundary(request: Request, call_next):
        rid = uuid4().hex
        request.state.request_id = rid
        start = time.monotonic()
        problem_code = None
        admission_ms = None

        def problem(status, code, retry=None):
            nonlocal problem_code
            problem_code = code
            return JSONResponse({"detail": {"code": code}}, status_code=status,
                                headers={"Retry-After": str(retry)} if retry else {})

        async def admitted():
            nonlocal admission_ms
            if not request.url.path.startswith("/api/v1/"):
                return await call_next(request)
            supplied = request.headers.get("x-samemove-bff", "")
            if not hmac.compare_digest(supplied.encode(), config.bff_secret.get_secret_value().encode()):
                return problem(404, "NOT_FOUND")
            if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("origin") != config.public_origin:
                return problem(403, "ORIGIN_INVALID")
            length = request.headers.get("content-length")
            if (length and (not length.isascii() or not length.isdecimal() or len(length) > 8 or int(length) > MAX_BODY)
                    or len(request.scope.get("query_string", b"")) > 2048
                    or len(request.headers.get("cookie", "")) > 8192):
                return problem(413, "REQUEST_TOO_LARGE")
            # Reject rather than pile up work behind the 10-connection pool. Imports have a separate
            # admission budget because they may spend seconds waiting for external providers.
            importing = request.url.path.endswith("/games/import")
            if app.state.inflight >= config.max_inflight or (importing and app.state.imports >= config.max_imports):
                return problem(503, "BUSY", 5)
            app.state.inflight += 1
            if importing:
                app.state.imports += 1
            try:
                if request.method not in {"GET", "HEAD", "OPTIONS"}:
                    # The BFF already bounds streaming bodies. A second independent backend bound
                    # also handles chunked requests from authorized infrastructure.
                    chunks = bytearray()
                    async with asyncio.timeout(5):
                        async for chunk in request.stream():
                            if len(chunks) + len(chunk) > MAX_BODY:
                                return problem(413, "REQUEST_TOO_LARGE")
                            chunks.extend(chunk)
                    # Starlette's middleware replays _body when call_next reads it.
                    request._body = bytes(chunks)
                    if chunks and not request.headers.get("content-type", "").lower().startswith("application/json"):
                        return problem(415, "JSON_REQUIRED")
                retry = await take_limit(app, request)
                admission_ms = round((time.monotonic() - start) * 1000)
                if retry:
                    return problem(429, "RATE_LIMITED", retry)
                return await call_next(request)
            finally:
                app.state.inflight -= 1
                if importing:
                    app.state.imports -= 1

        try:
            response = await admitted()
        except (OperationalError, PoolTimeout, TimeoutError):
            response = problem(503, "TEMPORARILY_UNAVAILABLE", 5)
        except DBAPIError as exc:
            sqlstate=getattr(exc.orig,"sqlstate","")
            if sqlstate in {"55P03","40001","57014","40P01"} or (sqlstate and sqlstate.startswith("08")):
                response=problem(503,"TEMPORARILY_UNAVAILABLE",5)
            else:
                log.error("database_request_failed request_id=%s error_type=%s",rid,type(exc).__name__)
                response=problem(500,"INTERNAL_ERROR")
        except Exception as exc:
            # Never emit exception repr/SQL parameters, cookie, URL, OAuth query, or PGN.
            log.error("request_failed request_id=%s method=%s error_type=%s", rid, request.method, type(exc).__name__)
            response = problem(500, "INTERNAL_ERROR")
        response.headers["Cache-Control"] = "no-store, private"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Request-ID"] = rid
        elapsed = time.monotonic() - start
        # Keep exact resource IDs, query strings and credentials out of logs.
        # Sample successful bootstrap calls to get a signal on the hot path;
        # every slow, throttled or failed request is logged.
        route = getattr(request.scope.get("route"), "path", None)
        if not route:
            route = "/api/v1/bootstrap" if request.url.path == "/api/v1/bootstrap" else "<unmatched>"
        concerning = response.status_code >= 500 or response.status_code == 429 or elapsed > 2
        sampled = route == "/api/v1/bootstrap" and (elapsed >= .5 or int(rid[:4], 16) % 20 == 0)
        if concerning or sampled:
            logger = log.warning if concerning else log.info
            logger("request_summary request_id=%s method=%s route=%s status=%d duration_ms=%d code=%s inflight=%d imports=%d admission_ms=%s",
                   rid, request.method, route, response.status_code, round(elapsed * 1000),
                   problem_code or "-", app.state.inflight, app.state.imports, admission_ms if admission_ms is not None else "-")
        return response

    @app.get("/healthz")
    async def health():
        return {"status": "ok"}

    @app.get("/readyz")
    async def ready():
        try:
            async with asyncio.timeout(3), app.state.sessions() as db:
                revision = await db.scalar(text("SELECT version_num FROM alembic_version"))
                if revision != head:
                    raise ValueError("schema mismatch")
            return {"status": "ready"}
        except Exception:
            return JSONResponse({"status": "not_ready"}, status_code=503)

    app.include_router(auth, prefix="/api/v1")
    from .games import router as games
    from .challenges import router as challenges
    app.include_router(games, prefix="/api/v1")
    app.include_router(moments.router, prefix="/api/v1")
    app.include_router(recap.router, prefix="/api/v1")
    app.include_router(achievements.router, prefix="/api/v1")
    app.include_router(challenges, prefix="/api/v1")
    from .social import router as social
    from .bootstrap import router as bootstrap
    app.include_router(social, prefix="/api/v1")
    app.include_router(bootstrap, prefix="/api/v1")
    from .account import router as account
    app.include_router(account, prefix="/api/v1")
    app.include_router(push.router, prefix="/api/v1")
    from .public_social import router as public_social
    app.include_router(public_social, prefix="/api/v1")
    app.include_router(puzzles.router, prefix="/api/v1")
    return app


def application():
    return create_app(settings())
