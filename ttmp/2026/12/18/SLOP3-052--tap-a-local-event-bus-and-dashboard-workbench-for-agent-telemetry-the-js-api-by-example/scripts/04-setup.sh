#!/usr/bin/env bash
# Log the CLI in to the local Tap server as the platform admin (an isolated config, so the
# real ~/.config/slop is untouched), push apps/tap, mount it and allow the model.
#   04-setup.sh <app dir> [store] [mount path]       (port: TAP_PORT, default 18371)
# Afterwards, in the same shell:  source <(04-setup.sh --env)  to get SLOP_SERVER and XDG_CONFIG_HOME.
set -euo pipefail
port=${TAP_PORT:-18371}
export XDG_CONFIG_HOME=${TAP_TEST:-/tmp/tap-test}/xdg; mkdir -p "$XDG_CONFIG_HOME"
export SLOP_SERVER=http://slop.localhost:$port
if [ "${1:-}" = "--env" ]; then echo "export XDG_CONFIG_HOME=$XDG_CONFIG_HOME SLOP_SERVER=$SLOP_SERVER"; exit 0; fi
app=$1 store=${2:-tap} path=${3:-/tap}
bin=${SLOP_BIN:-slop}
"$bin" auth login --local admin@example.com --scopes read,write,admin >/dev/null
"$bin" store show "$store" >/dev/null 2>&1 || "$bin" store new "$store" >/dev/null
"$bin" push "$app" --store "$store" -m "tap test push" | tail -1
"$bin" mount set "apps.localhost:$port" "$path" "$store" | grep -E '^url' || true
"$bin" policy set "$store" sample @admin on >/dev/null
"$bin" app status "$store" | grep -E 'broken|"n"' || true
