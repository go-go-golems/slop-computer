#!/usr/bin/env bash
# Runs the tumblr lines of scripts/deploy-apps.sh twice against a private server (never against a real one: the other
# apps' lines are left out, and SLOP_SERVER is set here), then asks who gets in and where the store is.
#   SLOP=./slop bash 02-deploy-lines.sh          from the root of the repository
set -euo pipefail
repo=$PWD SLOP=$(cd "$(dirname "${SLOP:?a slop binary}")" && pwd)/$(basename "$SLOP") PORT=${PORT:-18473}
D=$(mktemp -d)
"$SLOP" serve --local --llm fake --data "$D/data" --listen "127.0.0.1:$PORT" --admin-email admin@example.com --pidfile "$D/server.pid" >"$D/serve.log" 2>&1 &
trap 'kill "$(cat "$D/server.pid")"; rm -rf "$D"' EXIT
until [ -s "$D/server.pid" ]; do sleep 0.1; done
export SLOP_SERVER=http://slop.localhost:$PORT SLOP_CREDENTIALS=$D/admin.json SLOP_CONFIG=$D/config.yaml
"$SLOP" auth login --local admin@example.com --server "$SLOP_SERVER" >/dev/null 2>&1
LIVE_HOST=apps.localhost:$PORT
eval "$(sed -n -e '/^app() {/,/^}/p' -e '/^app tumblr /,/^app static-site /{/^app static-site /!p;}' "$repo/scripts/deploy-apps.sh")"
eval "$(sed -n -e '/^app tumblr /,/^app static-site /{/^app static-site /!p;}' "$repo/scripts/deploy-apps.sh")"
"$SLOP" store new tumblr-lab --app tumblr >/dev/null
"$SLOP" store show tumblr -o json | jq -c '{mounted, grants, broken: .app.broken}'
"$SLOP" store show tumblr-lab -o json | jq -c '{mounted, type}'
SLOP_CREDENTIALS=$D/bea.json "$SLOP" auth login --local bea@example.com --server "$SLOP_SERVER" >/dev/null 2>&1
SLOP_CREDENTIALS=$D/bea.json "$SLOP" on tumblr blog --as helper --about "A member's agent"
"$SLOP" explain can tumblr view --subject @guest -o json | jq -c . | cut -c1-200
"$SLOP" help tumblr | sed -n 1,3p
