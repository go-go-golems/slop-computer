#!/usr/bin/env bash
# Run a disposable local slop server for the app-help-pages e2e check (foreground), fake model.
#   01-serve.sh     -> 127.0.0.1:18394 (HELP_PORT); state under $HELP_TEST/server
# HELP_TEST is a scratch directory (default ${TMPDIR:-/tmp}/slop3-054-e2e).
# The slop binary is $SLOP_BIN (default $HELP_TEST/slop: go build -tags sqlite_fts5 -o "$HELP_TEST/slop" ./cmd/slop).
# Stop it with: kill "$(cat "$HELP_TEST/server/server.pid")"
set -euo pipefail
port=${HELP_PORT:-18394}
test=${HELP_TEST:-${TMPDIR:-/tmp}/slop3-054-e2e}
dir=$test/server; mkdir -p "$dir"
bin=${SLOP_BIN:-$test/slop}
printf '{"listen": "127.0.0.1:%s", "data": "%s/data", "admin_emails": ["admin@example.com"]}\n' "$port" "$dir" > "$dir/server.yaml"
rm -f "$dir/server.pid"
exec "$bin" serve --local --llm fake --config "$dir/server.yaml" --pidfile "$dir/server.pid"
