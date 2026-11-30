#!/usr/bin/env bash
# SLOP3-027: fill the server of 08-serve-workbench.sh: log the CLI in as admin@example.com, push
# apps/grove, import a BACKLOG.md into lab-cw, mount it at /lab-cw on the live host, and allow the
# assistant (sample/agent) for admins with a budget.
# usage: 08-setup-workbench.sh <slop binary> <apps/grove> <BACKLOG.md> <scratch dir>
# Needs playwright on NODE_PATH (CHROME=<browser> when its own browser is missing).
set -euo pipefail
slop=$1; app=$2; backlog=$3; S=$4; here=$(cd "$(dirname "$0")" && pwd); port=18498
until curl -s -o /dev/null http://slop.localhost:$port/; do sleep 0.5; done
export SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=http://slop.localhost:$port XDG_CONFIG_HOME=$S/config
if ! "$slop" whoami > /dev/null 2>&1; then
  "$slop" auth login --name workbench > "$S/login.log" 2>&1 &
  until grep -q 'code=' "$S/login.log"; do sleep 0.2; done
  node "$here/07-approve-device-login.mjs" "$(grep -o 'http[^ ]*device?code=[A-Z0-9-]*' "$S/login.log")" > /dev/null
  wait %1 || true
fi
"$slop" store new grove > /dev/null 2>&1 || true
"$slop" push "$app" --store grove -m "grove workbench" > /dev/null
"$slop" store new lab-cw --app grove --type grove > /dev/null 2>&1 || true
"$slop" on lab-cw lab import-backlog --text "$(cat "$backlog")" --root CW --apply -o json > "$S/import.json"
"$slop" mount set --host apps.localhost:$port --path /lab-cw --store lab-cw > /dev/null
"$slop" policy set grove sample @admin on > /dev/null
"$slop" llm set @admin on --budget 500000 > /dev/null
echo "open http://apps.localhost:$port/lab-cw  (sign in as admin@example.com)"
