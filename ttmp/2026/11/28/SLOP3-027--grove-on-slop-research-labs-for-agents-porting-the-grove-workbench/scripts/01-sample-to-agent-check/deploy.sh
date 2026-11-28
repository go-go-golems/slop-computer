#!/usr/bin/env bash
# SLOP3-027: push the playbook's before (sample) and after (agent) counter chats to a
# local server started with `slop serve --local --llm fake` and a signed-in CLI.
# usage: SLOP=<slop binary> SLOP_SERVER=… SLOP_CREDENTIALS=… deploy.sh <apps host:port>
# e.g.   deploy.sh apps.localhost:18492   → http://apps.localhost:18492/ccb and /cca
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); host=$1; slop=${SLOP:-slop}
for v in before:ccb after:cca; do
  dir=${v%%:*}; id=${v##*:}
  "$slop" store new --id "$id" >/dev/null 2>&1 || true      # exists on a rerun
  "$slop" push "$here/$dir" --store "$id" -m "counter chat, $dir"
  "$slop" policy set "$id" sample @admin on
  "$slop" mount set --host "$host" --path "/$id" --store "$id"
done
"$slop" llm set @admin on --budget 200000
