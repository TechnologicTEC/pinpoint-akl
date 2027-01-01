#!/usr/bin/env bash
# Bring up the real Supabase local stack (Postgres + GoTrue + PostgREST + Realtime + Kong)
# and apply bootstrap.sql. Safe to run repeatedly.
#
#   bash setup.sh            # start (or confirm) the stack, write .env.stack
#   node --env-file=.env.stack demo.mjs
#
# Works in two situations:
#   1. A Docker daemon is already reachable (developer machine, GitHub Actions): it is used as is.
#   2. No daemon (this sandbox: docker binaries installed, nothing running): a private dockerd is
#      started with its socket and data root under $TEST_STACK_DOCKER_DIR.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOCKER_DIR="${TEST_STACK_DOCKER_DIR:-$HERE/../docker}"
LOG_DIR="${TEST_STACK_LOG_DIR:-$HERE/../logs}"
EXCLUDE="${TEST_STACK_EXCLUDE:-studio,imgproxy,mailpit,logflare,vector,edge-runtime,supavisor,storage-api,postgres-meta}"
cd "$HERE"
t0=$(date +%s)
say() { printf '[setup +%ss] %s\n' "$(( $(date +%s) - t0 ))" "$*"; }

# --- 1. Docker daemon -------------------------------------------------------------------
PRIVATE_SOCK="$DOCKER_DIR/run/docker.sock"
if [ -z "${DOCKER_HOST:-}" ] && [ -S "$PRIVATE_SOCK" ] && DOCKER_HOST="unix://$PRIVATE_SOCK" docker info >/dev/null 2>&1; then
  export DOCKER_HOST="unix://$PRIVATE_SOCK"
  say "reusing private dockerd at $DOCKER_HOST"
elif docker info >/dev/null 2>&1; then
  say "using existing Docker daemon (${DOCKER_HOST:-default socket})"
else
  command -v dockerd >/dev/null || { echo "no Docker daemon and no dockerd binary" >&2; exit 1; }
  mkdir -p "$DOCKER_DIR/data" "$DOCKER_DIR/exec" "$DOCKER_DIR/run" "$LOG_DIR"
  say "starting private dockerd (data root $DOCKER_DIR/data)"
  nohup dockerd --data-root "$DOCKER_DIR/data" --exec-root "$DOCKER_DIR/exec" \
        --pidfile "$DOCKER_DIR/run/dockerd.pid" -H "unix://$PRIVATE_SOCK" \
        >"$LOG_DIR/dockerd.log" 2>&1 &
  export DOCKER_HOST="unix://$PRIVATE_SOCK"
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 0.5; done
  docker info >/dev/null 2>&1 || { echo "dockerd did not come up, see $LOG_DIR/dockerd.log" >&2; exit 1; }
  say "dockerd is up"
fi

# --- 2. Node dependencies (Supabase CLI, pg, supabase-js) -----------------------------------
if [ ! -x node_modules/.bin/supabase ]; then
  say "installing npm dependencies"
  if [ -f package-lock.json ]; then npm ci --no-audit --no-fund >/dev/null; else npm install --no-audit --no-fund >/dev/null; fi
fi

# --- 3. Supabase stack ----------------------------------------------------------------------
export SUPABASE_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
# The CLI tries public.ecr.aws, then ghcr.io, then docker.io. Behind the agent proxy the first two
# cannot serve layers (their blob hosts are not allowed), so go straight to Docker Hub there.
if [ -z "${SUPABASE_INTERNAL_IMAGE_REGISTRY:-}" ] && [ "${CCR_AGENT_PROXY_ENABLED:-}" = "1" ]; then
  export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io
fi
if node_modules/.bin/supabase status -o env >/dev/null 2>&1; then
  say "supabase stack already running"
else
  say "supabase start (first run pulls about 4 GB of images)"
  mkdir -p "$LOG_DIR"
  node_modules/.bin/supabase start -x "$EXCLUDE" </dev/null >"$LOG_DIR/supabase-start.log" 2>&1 \
    || { tail -n 30 "$LOG_DIR/supabase-start.log" | cut -c1-300 >&2; exit 1; }
  say "supabase stack started"
fi

# --- 4. Connection details for the tests ----------------------------------------------------
{
  node_modules/.bin/supabase status -o env 2>/dev/null | grep -E '^[A-Z_]+='
  [ -n "${DOCKER_HOST:-}" ] && echo "DOCKER_HOST=\"$DOCKER_HOST\""
} > .env.stack.tmp
mv .env.stack.tmp .env.stack
say "wrote $HERE/.env.stack ($(grep -c = .env.stack) variables)"

# --- 5. Test-only bootstrap SQL -------------------------------------------------------------
DB_CONTAINER="$(docker ps --filter 'name=^supabase_db_' --format '{{.Names}}' | head -n 1)"
[ -n "$DB_CONTAINER" ] || { echo "database container not found" >&2; exit 1; }
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f - < bootstrap.sql
say "applied bootstrap.sql in $DB_CONTAINER"

# --- 6. Wait until every service answers (Realtime lags `supabase start` / `db reset`) -------
say "$(node --env-file=.env.stack wait-ready.mjs)"
say "done"
