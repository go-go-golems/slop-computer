#!/usr/bin/env bash
# Log the CLI in to the 01-serve.sh server as the admin (an isolated XDG_CONFIG_HOME, so the
# real ~/.config/slop is untouched), push scripts/stdin-app, make a store that runs it.
#   02-setup.sh            push and create store "si1"
#   source <(02-setup.sh --env)   SLOP_SERVER, XDG_CONFIG_HOME and SLOP_BIN for this shell
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
port=${STDIN_PORT:-18381}
test=${STDIN_TEST:-/dev/shm/slop3-053/e2e}
export XDG_CONFIG_HOME=$test/xdg; mkdir -p "$XDG_CONFIG_HOME"
export SLOP_SERVER=http://slop.localhost:$port
bin=${SLOP_BIN:-$test/slop}
if [ "${1:-}" = "--env" ]; then echo "export XDG_CONFIG_HOME=$XDG_CONFIG_HOME SLOP_SERVER=$SLOP_SERVER SLOP_BIN=$bin"; exit 0; fi
"$bin" auth login --local admin@example.com --scopes read,write,admin --server "$SLOP_SERVER" >/dev/null
"$bin" store show stdintest >/dev/null 2>&1 || "$bin" store new stdintest >/dev/null
"$bin" push "$here/stdin-app" --store stdintest -m "stdin e2e" | tail -1
"$bin" store show si1 >/dev/null 2>&1 || "$bin" store new si1 --app stdintest --type stdintest >/dev/null
"$bin" app status si1 | grep -E 'broken|"n"' || true
