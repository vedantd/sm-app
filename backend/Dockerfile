FROM python:3.12-slim
COPY scripts/install-stockfish.sh /tmp/install-stockfish.sh
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && sh /tmp/install-stockfish.sh /usr/local/bin/stockfish \
    && mkdir -p /usr/games && ln -sf /usr/local/bin/stockfish /usr/games/stockfish \
    && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* /tmp/install-stockfish.sh
RUN pip install --no-cache-dir uv==0.13.15
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY app ./app
COPY alembic.ini ./
COPY migrations ./migrations
RUN useradd --uid 10001 --create-home api && chown -R api:api /app
USER api
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:application --factory --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]
