#!/usr/bin/env bash
# Run a disposable local slop server for SLOP3-046 tests (foreground).
#   02-serve.sh fake   -> 127.0.0.1:18361, --llm fake
#   02-serve.sh pi     -> 127.0.0.1:18362, llm: pi (the slop.f models)
# State lives under $RELAY_TEST (default: /tmp/relay-test); the slop binary is $SLOP_BIN.
set -euo pipefail
kind=${1:?fake or pi}
root=${RELAY_TEST:-/tmp/relay-test}; dir=$root/$kind; mkdir -p "$dir"
bin=${SLOP_BIN:-slop}
case $kind in
  fake) port=18361; extra='' ; flags=(--llm fake) ;;
  pi)   port=18362; extra=', "llm": "pi", "pi": {"models": {"quick": "lunaroute/glm-5.3-flash:low", "default": "lunaroute/deepseek-4.1-flash:medium", "complex": "openai-codex/gpt-6-astra:high"}}'; flags=() ;;
  *) echo "unknown kind $kind" >&2; exit 2 ;;
esac
cat > "$dir/server.yaml" <<YAML
{"listen": "127.0.0.1:$port", "data": "$dir/data", "admin_emails": ["admin@example.com"]$extra}
YAML
rm -f "$dir/server.pid"
exec "$bin" serve --local "${flags[@]}" --config "$dir/server.yaml" --pidfile "$dir/server.pid"
