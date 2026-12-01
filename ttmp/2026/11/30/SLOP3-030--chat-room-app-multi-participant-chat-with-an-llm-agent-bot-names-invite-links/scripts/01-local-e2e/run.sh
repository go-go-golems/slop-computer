#!/usr/bin/env bash
# SLOP3-030 local end-to-end check of apps/chat.
# A built `slop serve --local --llm fake` on a free port with a throwaway data dir; the CLI logged in
# as the admin through the device flow (approved over HTTP as in SLOP3-027's approve-device.sh);
# then the four admin steps (push + store + mount, sample policy for @guest, LLM for @guest, an invite
# with --uses 2) and e2e.cjs: two browser contexts join through the invite, set names, chat, ask
# @llm, and a third context is refused. Prints a trace with secrets redacted; the invite URL is
# passed to e2e.cjs through a file in the scratch dir and never printed.
# usage: run.sh <slop binary> <apps/chat dir> <scratch dir> <port> <shots dir>
set -uo pipefail
bin=$1; app=$2; S=$3; port=$4; shots=$5
here=$(cd "$(dirname "$0")" && pwd)
url=http://slop.localhost:$port
live=apps.localhost:$port
rm -rf "$S/data" "$S/creds.json" "$S/config" "$S/invite.url"; mkdir -p "$S" "$shots"
printf 'listen: 127.0.0.1:%s\n' "$port" > "$S/slop.yaml"
exec > >(sed -E 's/slp_[A-Za-z0-9_-]+/slp_REDACTED/g; s/k_[A-Za-z0-9_-]{8,}/k_REDACTED/g; s/(Bearer )[A-Za-z0-9._-]+/\1REDACTED/g; s/"secret": *"[^"]*"/"secret": "REDACTED"/g') 2>&1
"$bin" serve --local --llm fake --config "$S/slop.yaml" --data "$S/data" --admin-email admin@example.com > "$S/server.log" 2>&1 &
srv=$!
cleanup() { kill $srv 2>/dev/null; wait $srv 2>/dev/null; rm -rf "$S/data" "$S/creds.json" "$S/config" "$S/invite.url" "$S/jar"; }
trap cleanup EXIT
until curl -s -o /dev/null "$url/healthz"; do sleep 0.2; done
export SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=$url XDG_CONFIG_HOME=$S/config
"$bin" auth login --name chat-e2e --scopes read,write,admin > "$S/login.log" 2>&1 &
login=$!
for i in $(seq 50); do grep -q 'code=' "$S/login.log" && break; sleep 0.2; done
grep -q 'code=' "$S/login.log" || { echo "login failed:"; cat "$S/login.log"; exit 1; }
code=$(grep -o 'code=[A-Z0-9-]*' "$S/login.log" | head -1 | cut -d= -f2); jar=$S/jar
curl -s -c "$jar" -b "$jar" -o /dev/null -X POST "$url/auth/local" --data-urlencode "email=admin@example.com" --data-urlencode "name=admin" --data-urlencode "return=/"
csrf=$(curl -s -c "$jar" -b "$jar" "$url/auth/session" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p')
curl -s -c "$jar" -b "$jar" -o /dev/null -X POST "$url/device" --data-urlencode "code=$code" --data-urlencode "csrf=$csrf" -d scope=read -d scope=write -d scope=admin -d days=1 -d decision=approve
rm -f "$jar"; wait $login
run() { echo "\$ slop $*"; "$bin" "$@" 2>&1 | sed 's/^/  /'; }
echo "server: slop serve --local --llm fake (listen 127.0.0.1:$port) (pid $srv)"
run whoami -o json
# the app, a room, its mount
run store new chat
run push "$app" --store chat -m "chat app"
run store new lobby --app chat --type chat
run mount set "$live" /lobby lobby
run app status lobby
# the three access steps of the brief
run policy set chat sample @guest on
run llm set @guest on --budget 50000
"$bin" invite new lobby --level interact --uses 2 --hours 24 --url "http://$live/lobby" -o json > "$S/invite.json"
echo "\$ slop invite new lobby --level interact --uses 2 --hours 24 --url http://$live/lobby -o json"
sed 's/^/  /' "$S/invite.json"
sed -n 's/.*"url": *"\([^"]*\)".*/\1/p' "$S/invite.json" | tail -1 > "$S/invite.url"; rm -f "$S/invite.json"
echo "## browsers"
NODE_PATH=${NODE_PATH:-} node "$here/e2e.cjs" "$(cat "$S/invite.url")" "$shots"
status=$?
echo "## after"
run invite ls lobby -o table
run docs ls lobby people -o table
run docs ls lobby messages -o json
run llm ls -o table
echo "## server log (warnings/errors)"
grep -i -E "error|warn|panic" "$S/server.log" | sed 's/^/  /' | head -20 || true
exit $status
