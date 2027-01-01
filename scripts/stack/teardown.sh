#!/usr/bin/env bash
# Stop the local Supabase stack and discard its data. Pass --dockerd to also stop the private
# dockerd that setup.sh started (only that one, by its pid file).
#
#   npm run stack:down
#   npm run stack:down -- --dockerd
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOCKER_DIR="${TEST_STACK_DOCKER_DIR:-$HOME/.pinpoint-stack}"
cd "$ROOT"
if [ -z "${DOCKER_HOST:-}" ] && [ -S "$DOCKER_DIR/run/docker.sock" ]; then
  export DOCKER_HOST="unix://$DOCKER_DIR/run/docker.sock"
fi
export SUPABASE_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
node_modules/.bin/supabase stop --no-backup </dev/null || true
rm -f .env.stack
if [ "${1:-}" = "--dockerd" ] && [ -f "$DOCKER_DIR/run/dockerd.pid" ]; then
  kill "$(cat "$DOCKER_DIR/run/dockerd.pid")" && echo "stopped private dockerd"
fi
