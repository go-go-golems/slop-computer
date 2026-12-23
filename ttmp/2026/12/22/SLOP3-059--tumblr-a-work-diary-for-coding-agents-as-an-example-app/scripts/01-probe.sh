#!/usr/bin/env bash
# What the design needs to know about slop, asked of a private server:
#   1. does store.show name the address of a store that a /:param mount serves?
#   2. do an app's verbs and its help work without the title document (slop.verbs.title)?
#   3. is Buffer a global in an actor?
#   4. what does ctx.visitor.via say for the CLI?
#   SLOP=./slop bash 01-probe.sh
set -euo pipefail
SLOP=${SLOP:-slop} PORT=${PORT:-18471}
D=$(mktemp -d)
"$SLOP" serve --local --llm fake --data "$D/data" --listen "127.0.0.1:$PORT" --admin-email admin@example.com --pidfile "$D/server.pid" >"$D/serve.log" 2>&1 &
trap 'kill "$(cat "$D/server.pid")"; rm -rf "$D"' EXIT
until [ -s "$D/server.pid" ]; do sleep 0.1; done
export SLOP_SERVER=http://slop.localhost:$PORT SLOP_CREDENTIALS=$D/admin.json SLOP_CONFIG=$D/config.yaml
"$SLOP" auth login --local admin@example.com --server "$SLOP_SERVER" >/dev/null

mkdir -p "$D/probe/verbs"
cat >"$D/probe/app.json" <<'JSON'
{ "title": "Probe", "type": "probe", "actor": "actor.js", "page": "index.html",
  "capabilities": { "db": {}, "user": { "scopes": ["profile"] } },
  "slop": { "verbs": { "include": ["verbs/*.js"], "title": "site/settings" } } }
JSON
echo '<!doctype html><title>probe</title>' >"$D/probe/index.html"
cat >"$D/probe/actor.js" <<'JS'
defineActor({ actions: {
  buffer: { requires: 'view', run: () => ({ before: typeof Buffer, required: typeof require('buffer').Buffer, after: typeof Buffer }) },
  via: { requires: 'view', run: (ctx) => ({ rev: ctx.rev, via: { door: ctx.visitor.via.door, kind: ctx.visitor.via.kind } }) },
} });
JS
cat >"$D/probe/verbs/index.js" <<'JS'
function where() { return JSON.stringify(require('slop').board().show().mounted) + '\n'; }
__verb__('where', { short: 'Where the store is mounted', output: 'text' });
JS
"$SLOP" store new probe >/dev/null
"$SLOP" push "$D/probe" --store probe >/dev/null
"$SLOP" store new probe-two --app probe --type probe >/dev/null
"$SLOP" mount set "apps.localhost:$PORT" /probe probe >/dev/null
"$SLOP" mount set "apps.localhost:$PORT" /probe/:site --storeParam site --type probe >/dev/null

echo "1. probe is mounted at:     $("$SLOP" on probe where)"
echo "   probe-two is mounted at: $("$SLOP" on probe-two where)"
echo "   and store show says:     $("$SLOP" store show probe-two -o json | jq -r '.next[] | select(test("page"))')"
echo "   GET /probe/probe-two:    $(curl -s -o /dev/null -w '%{http_code}' "http://apps.localhost:$PORT/probe/probe-two")"
echo "2. help without site/settings: $("$SLOP" on probe --help | head -1)"
echo "3. Buffer in an actor:      $("$SLOP" call probe buffer -o json | jq -c .)"
echo "4. via:                     $("$SLOP" call probe via -o json | jq -c .)"
