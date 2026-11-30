#!/usr/bin/env bash
# SLOP3-028 slice F: on the server of serve.sh (after seed.sh), push Grove, make Ada's lab
# lab-cw with the test backlog, turn the agents cell on for members and mount the lab at
# apps.localhost:<port>/lab-cw, for the browser check of Grove's Pair an agent dialog.
# usage: grove-seed.sh <port> <scratch dir> <worktree>
set -euo pipefail
port=$1; S=$2; repo=$3; base=http://slop.localhost:$port
signin() { curl -s -o /dev/null -c "$S/jars/$1" --data-urlencode "email=$1@example.com" --data-urlencode "name=${1^}" --data-urlencode "return=/" "$base/auth/local"; }
csrf() { curl -s -b "$S/jars/$1" "$base/auth/session" | python3 -c 'import json,sys; print(json.load(sys.stdin)["csrf"])'; }
call() { curl -s -b "$S/jars/$1" -H "X-CSRF-Token: $(csrf "$1")" -H 'Content-Type: application/json' -d "$3" "$base/api/v1/$2"; }
secret() { python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["secret"])'; }
signin admin; signin ada
export SLOP_SERVER=$base SLOP_CREDENTIALS=$S/creds.json XDG_CONFIG_HOME=$S/config
admintok=$(call admin delegate.new '{"name":"grove setup","admin":true,"effects":"govern","hours":2}' | secret)
adatok=$(call ada delegate.new '{"name":"grove setup","hours":2}' | secret)
SLOP_TOKEN=$admintok "$S/slop" store new grove > /dev/null 2>&1 || true  # a rerun finds it
SLOP_TOKEN=$admintok "$S/slop" push "$repo/apps/grove" --store grove -m "slice F browser check" > /dev/null
SLOP_TOKEN=$admintok "$S/slop" policy set grove agents @member on > /dev/null
SLOP_TOKEN=$adatok "$S/slop" store new lab-cw --app grove --type grove > /dev/null
SLOP_TOKEN=$adatok "$S/slop" on lab-cw lab import-backlog --text "$(cat "$repo/apps/grove/test/testdata/BACKLOG.md")" --root CW --apply > /dev/null
SLOP_TOKEN=$admintok "$S/slop" mount set apps.localhost:$port /lab-cw lab-cw > /dev/null
echo "grove seeded: http://apps.localhost:$port/lab-cw"
