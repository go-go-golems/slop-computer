#!/usr/bin/env bash
# SLOP3-027 G3a: an agent works on T9 from the CLI while the lab's page is open. The person's CLI
# login mints TIMING-1 (a research identity on T9, its model disclosed); the agent, holding only that
# delegate's secret, files an attempt and then a result. The secret stays in the scratch dir.
# usage: agent-files.sh <scratch dir of serve.sh> attempt|result
set -euo pipefail
S=$1; what=$2
export SLOP_SERVER=http://slop.localhost:18512
if [ ! -s "$S/timing.json" ]; then
  SLOP_CREDENTIALS=$S/creds.json XDG_CONFIG_HOME=$S/config "$S/slop" delegate new TIMING-1 --store lab-cw --level interact --hours 8 \
    --claims grove='{"role":"research","questions":["T9"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}' -o json > "$S/timing.json"
fi
tok=$(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));d=d[0] if isinstance(d,list) else d;print(d['secret'])" "$S/timing.json")
agent() { SLOP_TOKEN=$tok SLOP_CREDENTIALS=$S/none.json XDG_CONFIG_HOME=$S/config-agent "$S/slop" grove lab-cw "$@"; }
case $what in
  attempt) agent rec add attempt T9 --title "warm-up and five repeats on the GB10" --phase reported -o json ;;
  result)  agent rec add result T9 --title "a timing protocol: 3 warm-up runs, median of 5, clocks locked" --outcome design -o json ;;
esac
