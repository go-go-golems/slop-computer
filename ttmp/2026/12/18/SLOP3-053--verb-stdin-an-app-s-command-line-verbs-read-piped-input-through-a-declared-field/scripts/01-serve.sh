#!/usr/bin/env bash
# Run a disposable local slop server for the verb-stdin e2e check (foreground), fake model.
#   01-serve.sh     -> 127.0.0.1:18381 (STDIN_PORT); state under $STDIN_TEST
# STDIN_TEST defaults to /dev/shm/slop3-053/e2e (RAM: the disk was full when this was written).
# The slop binary is $SLOP_BIN (go build -tags sqlite_fts5 -o "$STDIN_TEST/slop" ./cmd/slop).
# Stop it with: kill "$(cat "$STDIN_TEST/server/server.pid")"
set -euo pipefail
port=${STDIN_PORT:-18381}
dir=${STDIN_TEST:-/dev/shm/slop3-053/e2e}/server; mkdir -p "$dir"
bin=${SLOP_BIN:-${STDIN_TEST:-/dev/shm/slop3-053/e2e}/slop}
printf '{"listen": "127.0.0.1:%s", "data": "%s/data", "admin_emails": ["admin@example.com"]}\n' "$port" "$dir" > "$dir/server.yaml"
rm -f "$dir/server.pid"
exec "$bin" serve --local --llm fake --config "$dir/server.yaml" --pidfile "$dir/server.pid"
