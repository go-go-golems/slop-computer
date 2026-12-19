#!/usr/bin/env bash
# Log the CLI in to the 01-serve.sh server as the admin (an isolated XDG_CONFIG_HOME and
# SLOP_CREDENTIALS, so the real ~/.config/slop is untouched), push Pinboard from the tree
# ($HELP_APP, default apps/pinboard of the repository this script is in), and make a board
# "kb1" titled Kitchen that runs it.
#   02-setup.sh                   push and create the board
#   source <(02-setup.sh --env)   SLOP_SERVER, XDG_CONFIG_HOME, SLOP_CREDENTIALS and SLOP_BIN for this shell
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
port=${HELP_PORT:-18394}
test=${HELP_TEST:-${TMPDIR:-/tmp}/slop3-054-e2e}
export XDG_CONFIG_HOME=$test/xdg; mkdir -p "$XDG_CONFIG_HOME"
export SLOP_CREDENTIALS=$test/xdg/admin.json
export SLOP_SERVER=http://slop.localhost:$port
bin=${SLOP_BIN:-$test/slop}
if [ "${1:-}" = "--env" ]; then echo "export XDG_CONFIG_HOME=$XDG_CONFIG_HOME SLOP_CREDENTIALS=$SLOP_CREDENTIALS SLOP_SERVER=$SLOP_SERVER SLOP_BIN=$bin"; exit 0; fi
app=${HELP_APP:-$(git -C "$here" rev-parse --show-toplevel)/apps/pinboard}
"$bin" auth login --local admin@example.com --scopes read,write,admin --server "$SLOP_SERVER" >/dev/null
"$bin" store show pinboard >/dev/null 2>&1 || "$bin" store new pinboard >/dev/null
"$bin" push "$app" --store pinboard -m "help pages e2e" | tail -3
"$bin" store show kb1 >/dev/null 2>&1 || { "$bin" store new kb1 --app pinboard --type pinboard >/dev/null; "$bin" docs set kb1 board/meta --data '{"title":"Kitchen"}' >/dev/null; }
"$bin" app status kb1 | grep -E 'broken|"n"' || true
