#!/usr/bin/env bash
# SLOP3-027 round g-4 fixes (diary 08, step 12): a local slop server (--local --llm fake) on :18513 with apps/grove pushed and lab-cw
# imported from the compiler workbench's real backlog (sources/compiler-workbench/BACKLOG-e53b255.md),
# mounted at http://apps.localhost:18513/lab-cw. The CLI is logged in as admin@example.com (the lab's
# owner); ada@example.com is a second person. Runs the server in the foreground.
# usage: serve.sh <slop-computer checkout or worktree> <scratch dir>
set -euo pipefail
repo=$1; S=$2; here=$(cd "$(dirname "$0")" && pwd); ticket=$(cd "$here/../.." && pwd); port=18513
mkdir -p "$S"
(cd "$repo" && GOWORK=off go build -buildvcs=false -tags sqlite_fts5 -o "$S/slop" ./cmd/slop)
rm -rf "$S/data" "$S/creds.json" "$S/config"
"$S/slop" serve --local --llm fake --data "$S/data" --listen 127.0.0.1:$port --admin-email admin@example.com > "$S/server.log" 2>&1 &
srv=$!
trap 'kill $srv 2>/dev/null || true' EXIT
until curl -s -o /dev/null http://slop.localhost:$port/; do sleep 0.3; done
export SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=http://slop.localhost:$port XDG_CONFIG_HOME=$S/config
"$S/slop" auth login --name g4fix > "$S/login.log" 2>&1 &
until grep -q 'code=' "$S/login.log"; do sleep 0.2; done
"$here/approve-device.sh" http://slop.localhost:$port "$(grep -o 'code=[A-Z0-9-]*' "$S/login.log" | head -1 | cut -d= -f2)" admin@example.com
wait %2 || true
slop() { "$S/slop" "$@"; }
slop store new grove > /dev/null
slop push "$repo/apps/grove" --store grove -m "grove g-4 fixes" > /dev/null
slop policy set grove agents @member on > /dev/null
slop policy set grove sample @admin on > /dev/null      # the page's assistant (the agent capability), on the fake engine
slop llm set @admin on --budget 500000 > /dev/null
slop store new lab-cw --app grove --type grove > /dev/null
slop on lab-cw lab import-backlog --text "$(cat "$ticket/sources/compiler-workbench/BACKLOG-e53b255.md")" --root CW --apply -o json > "$S/import.json"
slop mount set --host apps.localhost:$port --path /lab-cw --store lab-cw > /dev/null
echo "ready: http://apps.localhost:$port/lab-cw (sign in as admin@example.com); CLI env: SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=http://slop.localhost:$port XDG_CONFIG_HOME=$S/config"
wait $srv
