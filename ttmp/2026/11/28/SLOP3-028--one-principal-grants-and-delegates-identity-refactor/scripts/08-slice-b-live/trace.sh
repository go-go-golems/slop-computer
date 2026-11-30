#!/usr/bin/env bash
# SLOP3-028 slice B live check: device login -> root delegate, delegate new/ls/rm through the CLI,
# a store-limited delegate, logout cascading to children.
set -uo pipefail
D=$(dirname "$0"); cd "$D"
BIN=../slop
rm -rf data creds.json jar.txt login.err
export SLOP_CREDENTIALS=$PWD/creds.json
S=http://slop.localhost:18391
$BIN serve --local --listen 127.0.0.1:18391 --data data --admin-email admin@example.com > serve.log 2>&1 &
SP=$!; trap 'kill $SP' EXIT
for i in $(seq 50); do curl -s $S/healthz >/dev/null && break; sleep 0.2; done
J="-b jar.txt -c jar.txt"
curl -s $J -o /dev/null -X POST -d 'email=alice@example.com&name=Alice&return=/' $S/auth/local
$BIN auth login --server $S --name "alice laptop" 2> login.err &
LP=$!
for i in $(seq 50); do grep -q 'approve the code' login.err && break; sleep 0.2; done
CODE=$(grep -o '[A-Z0-9]\{4\}-[A-Z0-9]\{4\}' login.err | head -1)
PAGE=$(curl -s $J "$S/device?code=$CODE")
CSRF=$(echo "$PAGE" | grep -o 'name="csrf" value="[^"]*"' | head -1 | sed 's/.*value="//;s/"//')
curl -s $J -o /dev/null -X POST --data-urlencode "csrf=$CSRF" --data-urlencode "code=$CODE" -d 'scope=read&scope=write&days=30&decision=approve' $S/device
wait $LP; echo "== auth login"; sed 's/slp_[A-Za-z0-9_-]*/slp_…/g' login.err | tail -1
echo "== whoami"; $BIN whoami
$BIN store new notes >/dev/null; $BIN store new kitchen >/dev/null
$BIN docs set kitchen recipes/r1 --data '{"t":"soup"}' >/dev/null
echo "== delegate new bot --store notes --effects read --days 7"
$BIN delegate new bot --store notes --effects read --days 7 -o json > bot.json; sed 's/slp_[A-Za-z0-9_-]*/slp_…/g' bot.json
BOT=$(grep -o 'slp_[A-Za-z0-9_-]*' bot.json | head -1)
echo "== delegate new wide --store notes,kitchen --level owner from bot (refused: bot is read-only)"
SLOP_TOKEN=$BOT $BIN delegate new wide 2>&1 | tail -1
echo "== bot reads kitchen (not in its stores)"; SLOP_TOKEN=$BOT $BIN docs get kitchen recipes/r1 2>&1 | tail -2
echo "== bot whoami"; SLOP_TOKEN=$BOT $BIN whoami
echo "== delegate ls --tree -o table"; $BIN delegate ls --tree -o table
echo "== auth status"; $BIN auth status
echo "== auth logout, then bot"; $BIN auth logout; SLOP_TOKEN=$BOT $BIN whoami --server $S 2>&1 | tail -1
echo "== system.db"; sqlite3 -header data/system.db "SELECT id, coalesce(parent,'-') parent, subject, issued_by, holder_kind, name, coalesce(stores,'any') stores, max_level, effects, admin, can_delegate, revoked_at IS NOT NULL revoked FROM delegates ORDER BY created_at"
sqlite3 -header data/system.db "SELECT rev, principal, via, summary FROM _log WHERE summary LIKE 'delegate%'"
sqlite3 data/system.db "SELECT name FROM sqlite_master WHERE name IN ('tokens','delegates')"
