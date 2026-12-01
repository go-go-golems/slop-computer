#!/usr/bin/env bash
# setup.sh: SLOP3-036's clones (one per letter, from its arm's base) and the two
# slop binaries (RUNS/bin/<arm>/slop, built from each arm's base). Needs env.sh.
set -euo pipefail
: "${RUNS:?}" "${CLONES:?}" "${KEY:?}" "${EXP:?}"
REPO=/home/manuel/code/wesen/slop-computer
for L in $(node -e "console.log(Object.keys(JSON.parse(require('fs').readFileSync(process.env.KEY,'utf8')).key).join(' '))"); do
  arm=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.KEY,'utf8')).key['$L'].arm)")
  C=$CLONES/$EXP-$L; rm -rf "$C"
  git clone -q --no-local --single-branch --no-tags --branch eval/$EXP-$arm "$REPO" "$C"
  git -C "$C" remote remove origin; git -C "$C" tag eval-base
  git -C "$C" switch -q -c $EXP-$L; git -C "$C" branch -q -D eval/$EXP-$arm
  if [ ! -x "$RUNS/bin/$arm/slop" ]; then
    mkdir -p "$RUNS/bin/$arm"
    (cd "$C" && GOWORK=off GOFLAGS=-buildvcs=false go build -tags sqlite_fts5 -o "$RUNS/bin/$arm/slop" ./cmd/slop)
  fi
  echo "$L: $(git -C "$C" log --oneline -1 | cut -c1-60) | refs: $(git -C "$C" for-each-ref --format='%(refname:short)' | tr '\n' ' ')| dirty: $(git -C "$C" status --porcelain | wc -l)"
done
