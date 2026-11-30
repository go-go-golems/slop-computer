#!/usr/bin/env bash
# SLOP3-027 G1 gate through the real CLI: a local server (--local --llm fake) on :18497, the
# CLI logged in as admin@example.com, apps/grove pushed, a lab-cw store, and a BACKLOG.md
# imported with `slop on lab-cw lab import-backlog` (dry, then --apply) and exported to TREE.md.
# usage: 07-cli-gate.sh <slop-computer checkout> <BACKLOG.md> <out dir> <scratch dir>
# Needs playwright on NODE_PATH (for the device login); CHROME=<browser> when its own browser is missing.
set -euo pipefail
repo=$1; backlog=$2; out=$3; S=$4; here=$(cd "$(dirname "$0")" && pwd); mkdir -p "$S" "$out"
port=18497
(cd "$repo" && GOWORK=off go build -buildvcs=false -tags sqlite_fts5 -o "$S/slop" ./cmd/slop)
rm -rf "$S/data" "$S/creds.json" "$S/config"
"$S/slop" serve --local --llm fake --data "$S/data" --listen 127.0.0.1:$port --admin-email admin@example.com > "$S/server.log" 2>&1 &
trap 'kill %1 2>/dev/null || true' EXIT
until curl -s -o /dev/null http://slop.localhost:$port/; do sleep 0.5; done
export SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=http://slop.localhost:$port XDG_CONFIG_HOME=$S/config
"$S/slop" auth login --name g1-gate > "$S/login.log" 2>&1 &
until grep -q 'code=' "$S/login.log"; do sleep 0.2; done
node "$here/07-approve-device-login.mjs" "$(grep -o 'http[^ ]*device?code=[A-Z0-9-]*' "$S/login.log")" > /dev/null
wait %2 || true
slop() { "$S/slop" "$@"; }
slop store new grove > /dev/null
slop push "$repo/apps/grove" --store grove -m "grove G1 gate" > "$out/push.txt"
slop store new lab-cw --app grove --type grove > /dev/null
slop on lab-cw lab import-backlog --text "$(cat "$backlog")" --root CW -o json > "$out/import-dry.json"
slop on lab-cw lab import-backlog --text "$(cat "$backlog")" --root CW --apply -o json > "$out/import.json"
slop on lab-cw lab export > "$out/TREE.md"
slop on lab-cw lab check -o json > "$out/check.json"
slop on lab-cw q ls --state ready -o table > "$out/q-ls-ready.txt"
slop on lab-cw lab brief T6 > "$out/brief-T6.md"
slop on lab-cw lab whoami -o json > "$out/whoami.json"
slop grove lab-cw q show T6 -o json > "$out/q-show-T6-via-alias.json" 2>&1 || echo "(the alias is learned after the first slop on)" >> "$out/q-show-T6-via-alias.json"
# a refusal, as the CLI prints it: adopting from a token
slop on lab-cw q adopt T1 r0001 > "$out/adopt-from-cli.txt" 2>&1 || true
echo "done: $(ls "$out")"
