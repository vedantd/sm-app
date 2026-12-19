#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${SAMEMOVE_DATABASE_URL:?Use a disposable test PostgreSQL database}"
export SAMEMOVE_ENVIRONMENT=test
export SAMEMOVE_PUBLIC_ORIGIN=http://localhost:3000
export SAMEMOVE_BFF_SECRET=local-browser-test-bff-not-for-production-000
export SAMEMOVE_CSRF_SECRET=local-browser-test-csrf-not-for-production-111
export SAMEMOVE_GOOGLE_CLIENT_ID=browser-test-client
export SAMEMOVE_GOOGLE_CLIENT_SECRET=browser-test-secret
export SAMEMOVE_PROVIDER_USER_AGENT="SameMove browser test"
export NEXT_PUBLIC_SAMEMOVE_V1=1
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export SAMEMOVE_API_ORIGIN=http://127.0.0.1:8000
export NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1
scratch=$(mktemp -d)
export SM_TEST_SESSIONS="$scratch/sessions.json"
trap 'kill "${api_pid:-}" "${web_pid:-}" 2>/dev/null || true; rm -rf "$scratch"' EXIT
(
  cd backend
  uv run --locked alembic upgrade head
  uv run --locked python -m tests.seed_browser "$SM_TEST_SESSIONS"
)
(cd backend; exec uv run --locked uvicorn app.main:application --factory --port 8000 --no-access-log) >"$scratch/api.log" 2>&1 &
api_pid=$!
npm run dev -- --hostname 127.0.0.1 --port 3000 >"$scratch/web.log" 2>&1 &
web_pid=$!
for _ in {1..60}; do
  if curl -fsS http://127.0.0.1:8000/readyz >/dev/null 2>&1 && curl -fsS http://localhost:3000/api/v1/bootstrap >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
curl -fsS http://127.0.0.1:8000/readyz >/dev/null
if ! npx playwright test; then
  # Only on disposable synthetic data. Live deployment logs must never include request query strings.
  tail -n 60 "$scratch/api.log" "$scratch/web.log"
  exit 1
fi
