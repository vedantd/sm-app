import hmac
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .auth import router as auth
from .config import Settings, settings
from .db import make_database


def create_app(config: Settings):
    @asynccontextmanager
    async def lifecycle(app):
        engine, app.state.sessions = make_database(config.database_url)
        try:
            yield
        finally:
            await engine.dispose()

    app = FastAPI(title="SameMove V1", version="0.1.0", lifespan=lifecycle, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.config = config
    @app.exception_handler(RequestValidationError)
    async def validation_error(request,exc):
        return JSONResponse({"detail":{"code":"INVALID_INPUT","message":"Check the supplied information."}},status_code=422)

    @app.middleware("http")
    async def boundary(request: Request, call_next):
        if request.url.path.startswith("/api/v1/"):
            supplied = request.headers.get("x-samemove-bff", "")
            if not hmac.compare_digest(supplied, config.bff_secret.get_secret_value()):
                return JSONResponse({"detail": {"code": "NOT_FOUND"}}, status_code=404)
            if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("origin") != config.public_origin:
                return JSONResponse({"detail": {"code": "ORIGIN_INVALID"}}, status_code=403)
            from .limits import take_limit
            if not await take_limit(request.app,request):
                return JSONResponse({"detail":{"code":"RATE_LIMITED","message":"Slow down and try again shortly."}},status_code=429,headers={"Retry-After":"60","Cache-Control":"no-store"})
            length = request.headers.get("content-length")
            if length and (not length.isdigit() or int(length) > 150_000):
                return JSONResponse({"detail": {"code": "BODY_TOO_LARGE"}}, status_code=413)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store, private"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/healthz")
    async def health():
        return {"status": "ok"}

    @app.get("/readyz")
    async def ready():
        try:
            async with app.state.sessions() as db:
                revision = await db.scalar(text("SELECT version_num FROM alembic_version"))
                if revision != "0002":
                    raise ValueError("schema mismatch")
            return {"status": "ready"}
        except Exception:
            return JSONResponse({"status": "not_ready"}, status_code=503)

    app.include_router(auth, prefix="/api/v1")
    from .games import router as games
    from .challenges import router as challenges
    app.include_router(games, prefix="/api/v1")
    app.include_router(challenges, prefix="/api/v1")
    from .social import router as social
    from .bootstrap import router as bootstrap
    app.include_router(social,prefix="/api/v1")
    app.include_router(bootstrap,prefix="/api/v1")
    from .account import router as account
    app.include_router(account,prefix="/api/v1")
    return app


def application():
    return create_app(settings())
