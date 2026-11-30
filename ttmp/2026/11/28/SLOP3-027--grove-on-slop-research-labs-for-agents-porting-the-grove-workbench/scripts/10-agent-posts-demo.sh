#!/usr/bin/env bash
# SLOP3-027: a research agent working on a new Grove lab, on the server of 08-serve-workbench.sh.
# You (the CLI's login) make lab <id> and two questions, mint a token for the agent and register
# it as a research identity on R; the agent (SLOP_TOKEN=<its secret>) reads its brief and files
# work through the CLI and through MCP; it is refused what its role does not allow.
# usage: 10-agent-posts-demo.sh <slop binary> <lab id> <out dir>   (SLOP_SERVER, SLOP_CREDENTIALS set)
set -uo pipefail
slop=$1; lab=$2; out=$3; mkdir -p "$out"
run() { echo "\$ $*" | sed -E 's/slp_[A-Za-z0-9_-]+/slp_…/g'; "$@" 2>&1; echo; }
{
# --- you
run "$slop" store new "$lab" --app grove --type grove
run "$slop" grove "$lab" lab set --value "title=Can a 1 kB Bloom filter replace the 40 kB miss set?"
run "$slop" grove "$lab" q add R --title "Can a 1 kB Bloom filter replace the 40 kB miss set?"
run "$slop" grove "$lab" q add R1 --parent R --title "False-positive rate at our key count" --summary "Settled by a measured FPR below 1% at 10^5 keys"
tok=$("$slop" token new "research-agent-$lab" --days 1 -o json)
secret=$(jq -r .token <<<"$tok"); tid=$(jq -r .info.id <<<"$tok")
echo "minted $tid for the agent (its secret goes to the agent's environment only)"; echo
run "$slop" grove "$lab" identity register "$tid" --name CELL-A --role research --questions R --subtree --provider Anthropic --model "Claude Opus 5.5" --client "Claude Code"
# --- the agent, with its own token
export SLOP_TOKEN=$secret
run "$slop" grove "$lab" lab whoami -o json
run "$slop" grove "$lab" lab brief R1
run "$slop" grove "$lab" rec add attempt R1 --title "Simulate 10^6 lookups against 10^5 keys" --phase started
run "$slop" grove "$lab" rec add result R1 --title "FPR 0.82% at 1 kB with k=7" --outcome computation --claims fpr=0.0082 --claims keys=100000 --source "notes/bloom.md#fpr"
# the same agent over MCP: the verbs are tools (grove_rec_add, …)
echo "\$ curl -s \$SLOP_SERVER/mcp -H 'Authorization: Bearer slp_…' -d '{…tools/call grove_rec_add…}'"
curl -s "$SLOP_SERVER/mcp" -H "Authorization: Bearer $secret" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"grove_rec_add\",\"arguments\":{\"store\":\"$lab\",\"kind\":\"result\",\"question\":\"R1\",\"title\":\"FPR 0.79% with a better hash (via MCP)\",\"outcome\":\"computation\"}}}" | jq -c '{isError: .result.isError, result: .result.structuredContent}'
echo
# what its role does not allow
run "$slop" grove "$lab" rec add review R1 --title "looks right" --target r0002 --verdict supports
run "$slop" grove "$lab" q add R2 --parent R --title "a question of its own"
run "$slop" grove "$lab" q adopt R1 r0002
unset SLOP_TOKEN
# --- you again
run "$slop" grove "$lab" rec ls --question R1 -o table
run "$slop" grove "$lab" rec show r0002 -o json
run "$slop" token rm "$tid"
} > "$out/transcript.txt"
echo "transcript: $out/transcript.txt"
