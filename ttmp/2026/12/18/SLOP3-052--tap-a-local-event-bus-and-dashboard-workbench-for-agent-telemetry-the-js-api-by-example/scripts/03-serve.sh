#!/usr/bin/env bash
# Run a disposable local slop server for Tap (foreground), with the fake model.
#   03-serve.sh            -> 127.0.0.1:18371 (TAP_PORT), state under $TAP_TEST (default /tmp/tap-test)
# The slop binary is $SLOP_BIN (build one from the worktree: go build -tags sqlite_fts5 -o … ./cmd/slop).
set -euo pipefail
port=${TAP_PORT:-18371}
dir=${TAP_TEST:-/tmp/tap-test}/server; mkdir -p "$dir"
bin=${SLOP_BIN:-slop}
cat > "$dir/server.yaml" <<YAML
{"listen": "127.0.0.1:$port", "data": "$dir/data", "admin_emails": ["admin@example.com"]}
YAML
rm -f "$dir/server.pid"
exec "$bin" serve --local --llm "${TAP_LLM:-fake}" --config "$dir/server.yaml" --pidfile "$dir/server.pid"
