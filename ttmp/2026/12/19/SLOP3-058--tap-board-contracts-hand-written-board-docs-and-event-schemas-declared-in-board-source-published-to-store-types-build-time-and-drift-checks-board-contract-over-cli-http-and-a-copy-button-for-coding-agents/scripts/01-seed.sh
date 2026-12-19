#!/usr/bin/env bash
# Seed a store on the local Tap server for the contract checks: push the worktree's Tap to the
# tap store, make a store that runs it, save a board that declares its event types, and push
# events that partly disagree with it (status arrives as a string; proc.mem never arrives).
#   01-seed.sh <app dir> [store=ctrc]   (SLOP_BIN and TAP_TEST as for SLOP3-052's 04-setup.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
setup=$(ls -d "$here"/../../../18/SLOP3-052--*/scripts)/04-setup.sh
app=$1 store=${2:-ctrc}
bin=${SLOP_BIN:-slop}
port=${TAP_PORT:-18371}
# the app goes to the tap store; slop tap <store> runs on stores that run tap's app
"$setup" "$app" tap /tap
source <("$setup" --env)
"$bin" store show "$store" >/dev/null 2>&1 || "$bin" store new "$store" --app tap >/dev/null
"$bin" mount set "apps.localhost:$port" "/$store" "$store" | grep -E '^url' || true
"$bin" tap "$store" board save --code "$(cat "$here/pantry-board.js")" -o json | head -20
"$bin" tap "$store" describe pantry.request --field "route=the route pattern as registered in express" >/dev/null
"$bin" tap "$store" run start load-1 >/dev/null
for i in 1 2 3 4 5 6; do
  "$bin" tap "$store" push pantry.request --set route=/items/:id --set ms=$((i * 7)).5 --set status=ok --set user=u$i >/dev/null
done
"$bin" tap "$store" board contract pantry
