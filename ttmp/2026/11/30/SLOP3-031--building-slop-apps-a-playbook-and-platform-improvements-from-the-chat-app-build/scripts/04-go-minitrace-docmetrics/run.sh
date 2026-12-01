#!/usr/bin/env bash
# SLOP3-031: convert the SLOP3-030 builder's subagent transcript with go-minitrace
# and run the transcript-doc-friction-analysis docmetrics profile over it.
# usage: run.sh <work dir for archives> ; results land next to this script in results/
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
W=${1:?work dir}
SRC=/home/manuel/.claude/projects/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/subagents/agent-a025e136a89057aa9.jsonl
QR=$HOME/.claude/skills/transcript-doc-friction-analysis/query-commands
mkdir -p "$W"; echo "$SRC" > "$W/sources.txt"; cp "$W/sources.txt" "$here/sources.txt"
go-minitrace convert claude-code --source-list "$W/sources.txt" --output-dir "$W/archives" > "$here/results/convert.txt" 2>&1
for v in doc-consumption source-probes api-calls failure-triage episodes; do
  go-minitrace query commands --query-repository "$QR" docmetrics $v \
    --archive-glob "$W/archives/active/*/*.minitrace.json" --output json > "$here/results/$v.json"
done
