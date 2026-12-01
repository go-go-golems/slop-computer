#!/usr/bin/env bash
# SLOP3-032: convert the four Pi agents' sessions (turns 1-4) with go-minitrace
# and run the docmetrics profile (transcript-doc-friction-analysis) per agent
# and over all four. usage: run.sh <work dir for archives>; results in results/.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
W=${1:?work dir}
RUNS=/home/manuel/code/wesen/slop-worktrees/slop3-032-runs
QR=$HOME/.claude/skills/transcript-doc-friction-analysis/query-commands
mkdir -p "$W" "$here/results"
for L in A B C D; do
  ls "$RUNS/$L/home/.pi/sessions/"*_run.jsonl > "$W/sources-$L.txt"
  go-minitrace convert pi --source-list "$W/sources-$L.txt" --output-dir "$W/archives-$L" > "$here/results/convert-$L.txt" 2>&1
done
cat "$W"/sources-?.txt > "$here/sources.txt"
for v in doc-consumption source-probes api-calls failure-triage episodes; do
  for L in A B C D; do
    go-minitrace query commands --query-repository "$QR" docmetrics $v \
      --archive-glob "$W/archives-$L/active/*/*.minitrace.json" --output json > "$here/results/$v-$L.json"
  done
done
