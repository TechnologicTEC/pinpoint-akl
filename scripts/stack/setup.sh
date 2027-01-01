#!/usr/bin/env bash
# Bring up the local Supabase stack (Postgres, Auth, PostgREST, Realtime, API gateway), apply every
# migration and bootstrap.sql, and write .env.stack at the repository root. Safe to run repeatedly.
#
#   npm run stack:up
#
# Works in two situations:
#   1. A Docker daemon is already reachable (developer machine, GitHub Actions): it is used as is.
#   2. No daemon, but the dockerd binary is installed (build sandbox): a private dockerd is started
#      with its socket and data under $TEST_STACK_DOCKER_DIR. Keep that path short: containerd
#      refuses socket paths over 104 characters.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
DOCKER_DIR="${TEST_STACK_DOCKER_DIR:-$HOME/.pinpoint-stack}"
LOG_DIR="${TEST_STACK_LOG_DIR:-$DOCKER_DIR/logs}"
EXCLUDE="${TEST_STACK_EXCLUDE:-studio,imgproxy,mailpit,logflare,vector,edge-runtime,supavisor,storage-api,postgres-meta}"
DB_CONTAINER=supabase_db_pinpoint-akl # supabase_db_<project_id of supabase/config.jsonc>
cd "$ROOT"
t0=$(date +%s)
say() { printf '[setup +%ss] %s\n' "$(( $(date +%s) - t0 ))" "$*"; }

[ -x node_modules/.bin/supabase ] || { echo "Supabase CLI not found: run npm ci first" >&2; exit 1; }
mkdir -p "$LOG_DIR"

# --- 1. Docker daemon -------------------------------------------------------------------
PRIVATE_SOCK="$DOCKER_DIR/run/docker.sock"
if [ -z "${DOCKER_HOST:-}" ] && [ -S "$PRIVATE_SOCK" ] && DOCKER_HOST="unix://$PRIVATE_SOCK" docker info >/dev/null 2>&1; then
  export DOCKER_HOST="unix://$PRIVATE_SOCK"
  say "reusing private dockerd at $DOCKER_HOST"
elif docker info >/dev/null 2>&1; then
  say "using existing Docker daemon (${DOCKER_HOST:-default socket})"
else
  command -v dockerd >/dev/null || { echo "no Docker daemon and no dockerd binary" >&2; exit 1; }
  mkdir -p "$DOCKER_DIR/data" "$DOCKER_DIR/exec" "$DOCKER_DIR/run"
  say "starting private dockerd (data root $DOCKER_DIR/data)"
  nohup setsid dockerd --data-root "$DOCKER_DIR/data" --exec-root "$DOCKER_DIR/exec" \
        --pidfile "$DOCKER_DIR/run/dockerd.pid" -H "unix://$PRIVATE_SOCK" \
        >"$LOG_DIR/dockerd.log" 2>&1 </dev/null &
  export DOCKER_HOST="unix://$PRIVATE_SOCK"
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 0.5; done
  docker info >/dev/null 2>&1 || { echo "dockerd did not come up, see $LOG_DIR/dockerd.log" >&2; exit 1; }
  say "dockerd is up"
fi

# --- 2. Supabase stack and migrations -------------------------------------------------------
export SUPABASE_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
# The CLI tries public.ecr.aws, then ghcr.io, then docker.io. The build sandbox's proxy refuses the
# first two registries' layer hosts, so there go straight to Docker Hub.
if [ -z "${SUPABASE_INTERNAL_IMAGE_REGISTRY:-}" ] && [ "${CCR_AGENT_PROXY_ENABLED:-}" = "1" ]; then
  export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io
fi
# Run a CLI command quietly; on failure show the end of its output.
supabase_quietly() {
  local log="$LOG_DIR/supabase-$1.log"
  node_modules/.bin/supabase "$@" </dev/null >"$log" 2>&1 \
    || { tail -n 30 "$log" | cut -c1-300 >&2; exit 1; }
}
if node_modules/.bin/supabase status -o env >/dev/null 2>&1; then
  say "supabase stack already running"
  supabase_quietly migration up --local
  say "applied new migrations"
else
  say "supabase start (first run pulls about 4 GB of images)"
  supabase_quietly start -x "$EXCLUDE"
  say "supabase stack started, migrations applied"
fi

# --- 3. Connection details for the tests ----------------------------------------------------
{
  node_modules/.bin/supabase status -o env 2>/dev/null | grep -E '^[A-Z_0-9]+='
  if [ -n "${DOCKER_HOST:-}" ]; then echo "DOCKER_HOST=\"$DOCKER_HOST\""; fi
} > .env.stack.tmp
mv .env.stack.tmp .env.stack
say "wrote $ROOT/.env.stack ($(grep -c = .env.stack) variables)"

# --- 4. Test-only bootstrap SQL -------------------------------------------------------------
docker exec -i -e PGOPTIONS='-c client_min_messages=warning' "$DB_CONTAINER" \
  psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f - < "$HERE/bootstrap.sql"
say "applied bootstrap.sql in $DB_CONTAINER"

# --- 5. Wait until every service answers (Realtime lags `supabase start` and `db reset`) -----
say "$(node --env-file=.env.stack "$HERE/wait-ready.mjs")"
say "done"
