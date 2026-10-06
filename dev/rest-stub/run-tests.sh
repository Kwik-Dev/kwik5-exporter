#!/usr/bin/env bash
# dev/rest-stub/run-tests.sh — run the whole .http suite, each mode against a
# FRESHLY STARTED stub.
#
# This exists because 04-plugin-loop.http depends on the panel *not* having
# polled (its first request expects 409 no_plugin, which stops being true for
# 30 s after any /next). Restarting per mode is the only way to keep the file
# honest without weakening the assertion.
#
#   dev/rest-stub/run-tests.sh
#   PORT=8791 TOKEN=dev-token dev/rest-stub/run-tests.sh
#
# Requires: bun, and httpyac on PATH (or set HTTPYAC).

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PORT="${PORT:-8790}"
TOKEN="${TOKEN:-stub-token}"
HTTPYAC="${HTTPYAC:-httpyac}"
HTTP_DIR="$ROOT/dev/rest-stub/http"

if ! command -v bun >/dev/null 2>&1; then
  echo "run-tests: bun is required" >&2
  exit 1
fi
if ! command -v "$HTTPYAC" >/dev/null 2>&1; then
  echo "run-tests: $HTTPYAC not found — try: bun add -d httpyac@6  (or npm i -g httpyac@6)" >&2
  exit 1
fi

stub_pid=""
cleanup() {
  if [[ -n "$stub_pid" ]]; then kill "$stub_pid" 2>/dev/null || true; wait "$stub_pid" 2>/dev/null || true; fi
  stub_pid=""
}
trap cleanup EXIT

start_stub() {
  cleanup
  bun run "$ROOT/dev/rest-stub/server.ts" --port "$PORT" --token "$TOKEN" --quiet "$@" \
    >"/tmp/kwik-rest-stub.$$.log" 2>&1 &
  stub_pid=$!
  for _ in $(seq 1 50); do
    if curl -sf -o /dev/null -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/exporter/health"; then return 0; fi
    sleep 0.1
  done
  echo "run-tests: stub did not come up on $PORT; log:" >&2
  cat "/tmp/kwik-rest-stub.$$.log" >&2
  return 1
}

fails=0
check() {
  local out
  out="$("$HTTPYAC" send "$HTTP_DIR/$1" --all --var token="$TOKEN" --var baseUrl="http://127.0.0.1:$PORT" 2>&1 || true)"
  printf '%-28s %s\n' "$1" "$(echo "$out" | grep -E 'requests processed' || echo 'no result')"
  if echo "$out" | grep -qE '[0-9]+ failed'; then fails=$((fails + 1)); fi
}

echo "── synthetic plugin (01, 02, 03, 05)"
start_stub
for f in 01-health.http 02-verbs.http 03-errors.http 05-stub.http; do check "$f"; done

echo "── manual plugin (04)"
start_stub --no-plugin
for f in 04-plugin-loop.http; do check "$f"; done

if [[ "$fails" -gt 0 ]]; then
  echo "run-tests: $fails file(s) had failures" >&2
  exit 1
fi
echo "run-tests: all files passed"
