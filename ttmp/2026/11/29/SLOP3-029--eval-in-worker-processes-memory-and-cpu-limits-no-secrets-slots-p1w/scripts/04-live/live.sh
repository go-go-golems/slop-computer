#!/usr/bin/env bash
# SLOP3-029 live check: a built slop serve --local on a free port with a throwaway data dir; the CLI
# logged in as a member (bob, read+write, through the device flow, approved over HTTP as in SLOP3-027's
# scripts/12-g3a/approve-device.sh); then through the CLI: a normal eval, the memory bomb, the backtracking regexp, an
# infinite loop, each followed by whoami and /healthz to show the server still answers, and the
# worker processes before and after. eval.timeout_s is 5 so the run takes seconds, not minutes;
# memory_mb is the default 512. The server is stopped and the data dir deleted at the end.
# Prints a trace on stdout with slp_ secrets and bearer values redacted.
# usage: live.sh <slop binary> <scratch dir> <port>
set -uo pipefail
bin=$1; S=$2; port=$3
here=$(cd "$(dirname "$0")" && pwd)
url=http://slop.localhost:$port
rm -rf "$S/data" "$S/creds.json" "$S/config"; mkdir -p "$S"
# with --config the hosts come from the file, so the file names the port
printf 'listen: 127.0.0.1:%s\neval:\n  timeout_s: 5\n' "$port" > "$S/slop.yaml"
exec > >(sed -E 's/slp_[A-Za-z0-9_-]+/slp_REDACTED/g; s/(Bearer )[A-Za-z0-9._-]+/\1REDACTED/g') 2>&1
"$bin" serve --local --config "$S/slop.yaml" --data "$S/data" --admin-email admin@example.com > "$S/server.log" 2>&1 &
srv=$!
cleanup() { kill $srv 2>/dev/null; wait $srv 2>/dev/null; rm -rf "$S/data" "$S/creds.json" "$S/config"; }
trap cleanup EXIT
until curl -s -o /dev/null "$url/healthz"; do sleep 0.2; done
export SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=$url XDG_CONFIG_HOME=$S/config
"$bin" auth login --name live-check --scopes read,write > "$S/login.log" 2>&1 &
for i in $(seq 50); do grep -q 'code=' "$S/login.log" && break; sleep 0.2; done
grep -q 'code=' "$S/login.log" || { echo "login failed:"; cat "$S/login.log"; exit 1; }
# approve the device code as bob, read and write (SLOP3-027's approve-device.sh asks for admin too,
# which a member is not given): sign in through /auth/local, then approve on /device
code=$(grep -o 'code=[A-Z0-9-]*' "$S/login.log" | head -1 | cut -d= -f2); jar=$S/jar
curl -s -c "$jar" -b "$jar" -o /dev/null -X POST "$url/auth/local" --data-urlencode "email=bob@example.com" --data-urlencode "name=bob" --data-urlencode "return=/"
csrf=$(curl -s -c "$jar" -b "$jar" "$url/auth/session" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p')
curl -s -c "$jar" -b "$jar" -o /dev/null -X POST "$url/device" --data-urlencode "code=$code" --data-urlencode "csrf=$csrf" -d scope=read -d scope=write -d days=1 -d decision=approve
rm -f "$jar"
wait %2
workers() { echo "  workers: $(pgrep -P $srv -a | sed "s|$bin|slop|" | tr '\n' ';')"; }
alive() {
  echo "  healthz: $(curl -s -o /dev/null -w '%{http_code}' "$url/healthz")  server RSS: $(ps -o rss= -p $srv | tr -d ' ') kB  whoami: $("$bin" whoami -o json 2>&1 | grep -o '"email": *"[^"]*"' | head -1)"
  workers
}
step() { # name, then the eval's arguments
  local name=$1; shift
  echo "## $name"
  echo "\$ slop eval $*" | cut -c1-200
  local t0=$(date +%s.%N)
  "$bin" eval "$@" 2>&1 | cut -c1-300 | sed 's/^/  /'
  echo "  (exit ${PIPESTATUS[0]}, $(echo "$(date +%s.%N) - $t0" | bc | cut -c1-5) s)"
  alive
}
echo "server: slop serve --local --config slop.yaml (listen 127.0.0.1:$port, eval.timeout_s: 5) (pid $srv)"
grep -i "warning\|eval" "$S/server.log" | sed 's/^/  log: /'
alive
step "a normal eval" -e "slop.store.new({id: 'live'}); slop.docs.set({store: 'live', path: 'notes/a', data: {n: 1}}); console.log('wrote'); return slop.docs.get({store: 'live', path: 'notes/a'}).body"
step "the memory bomb" -e "console.log('start'); const a = []; for (;;) a.push(new Array(1e6));"
step "the backtracking regexp" -e "return /(a+)+\$/.test('a'.repeat(32) + 'b')"
step "an infinite loop" -e "for (;;) {}"
step "a normal eval after" -e "return slop.docs.get({store: 'live', path: 'notes/a'}).body.n + 1"
echo "## the server log (eval lines)"
grep -i "eval" "$S/server.log" | sed 's/^/  /' || echo "  (none)"

