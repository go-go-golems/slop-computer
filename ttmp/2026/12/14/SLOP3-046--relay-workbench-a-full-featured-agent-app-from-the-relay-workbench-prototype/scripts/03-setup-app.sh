#!/usr/bin/env bash
# Log the CLI in to a local test server as the platform admin, push an app,
# mount it and allow the model.   03-setup-app.sh <port> <app dir> <store> <mount path>
# Uses an isolated XDG_CONFIG_HOME so the real ~/.config/slop is untouched.
set -euo pipefail
port=$1 app=$2 store=$3 path=$4
export XDG_CONFIG_HOME=${RELAY_XDG:-/tmp/relay-test/xdg}; mkdir -p "$XDG_CONFIG_HOME"
export SLOP_SERVER=http://slop.localhost:$port
bin=${SLOP_BIN:-slop}
"$bin" auth login --local admin@example.com --scopes read,write,admin >/dev/null
"$bin" store show "$store" >/dev/null 2>&1 || "$bin" store new "$store" >/dev/null
"$bin" push "$app" --store "$store" -m "test push" | tail -1
"$bin" mount set "apps.localhost:$port" "$path" "$store" | grep -E '^url' || true
"$bin" policy set "$store" sample @admin on >/dev/null
"$bin" app status "$store" | grep -E 'broken|"n"'
