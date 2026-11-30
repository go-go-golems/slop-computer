#!/usr/bin/env bash
# SLOP3-028 slice E: SLOP3-027's G1 CLI gate (its scripts/07-cli-gate.sh, same steps and outputs),
# then Grove's identities as delegates with claims, through the real CLI: a coordinator delegate
# (canDelegate, lab-cw only) mints an implementation cell and a reviewer with --claims grove=…;
# the cell files a result under T6 and is refused on T1; the coordinator's reviewer does not
# count as independent; whoami and delegate ls show the claims and spent/budget.
# usage: g1-cli-gate-e.sh <slop worktree> <BACKLOG.md> <out dir> <scratch dir>
# Needs playwright on NODE_PATH (for the device login); CHROME=<browser> when its own browser is missing.
# Secrets never reach the outputs: delegate.new's JSON is reduced to its info.
set -euo pipefail
repo=$1; backlog=$2; out=$3; S=$4; mkdir -p "$S" "$out"
g1=/home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts
port=18497
(cd "$repo" && GOWORK=off go build -buildvcs=false -tags sqlite_fts5 -o "$S/slop" ./cmd/slop)
rm -rf "$S/data" "$S/creds.json" "$S/config"
"$S/slop" serve --local --llm fake --data "$S/data" --listen 127.0.0.1:$port --admin-email admin@example.com > "$S/server.log" 2>&1 &
trap 'kill %1 2>/dev/null || true' EXIT
until curl -s -o /dev/null http://slop.localhost:$port/; do sleep 0.5; done
export SLOP_CREDENTIALS=$S/creds.json SLOP_SERVER=http://slop.localhost:$port XDG_CONFIG_HOME=$S/config
"$S/slop" auth login --name g1-gate > "$S/login.log" 2>&1 &
until grep -q 'code=' "$S/login.log"; do sleep 0.2; done
node "$g1/07-approve-device-login.mjs" "$(grep -o 'http[^ ]*device?code=[A-Z0-9-]*' "$S/login.log")" > /dev/null
wait %2 || true
slop() { "$S/slop" "$@"; }
# --- the G1 gate, as 07-cli-gate.sh
slop store new grove > /dev/null
slop push "$repo/apps/grove" --store grove -m "grove G1 gate (SLOP3-028 slice E)" > "$out/push.txt"
slop store new lab-cw --app grove --type grove > /dev/null
slop on lab-cw lab import-backlog --text "$(cat "$backlog")" --root CW -o json > "$out/import-dry.json"
slop on lab-cw lab import-backlog --text "$(cat "$backlog")" --root CW --apply -o json > "$out/import.json"
slop on lab-cw lab export > "$out/TREE.md"
slop on lab-cw lab check -o json > "$out/check.json"
slop on lab-cw q ls --state ready -o table > "$out/q-ls-ready.txt"
slop on lab-cw lab brief T6 > "$out/brief-T6.md"
slop on lab-cw lab whoami -o json > "$out/whoami.json"
slop grove lab-cw q show T6 -o json > "$out/q-show-T6-via-alias.json" 2>&1 || echo "(the alias is learned after the first slop on)" >> "$out/q-show-T6-via-alias.json"
slop on lab-cw q adopt T1 r0001 > "$out/adopt-from-cli.txt" 2>&1 || true
# --- slice E: identities are delegates with Grove claims
mint() { # mint <out name> <args…>: the secret on stdout, the info (no secret) in $out/<name>.json
  local name=$1; shift
  local raw; raw=$(slop delegate new "$@" -o json)
  printf '%s' "$raw" | python3 -c 'import json,sys; d=json.load(sys.stdin); d=d[0] if isinstance(d,list) else d; print(json.dumps(d["info"], indent=2, sort_keys=True))' > "$out/$name.json"
  printf '%s' "$raw" | python3 -c 'import json,sys; d=json.load(sys.stdin); d=d[0] if isinstance(d,list) else d; print(d["secret"])'
}
coord=$(mint delegate-coordinator coordinator --store lab-cw --level admin --canDelegate --hours 24 --budget 100000 \
  --claims 'grove={"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}')
cell=$(SLOP_TOKEN=$coord mint delegate-cell IRWB-033-B --store lab-cw --level interact --hours 24 --budget 20000 \
  --claims 'grove={"role":"implementation","questions":["T6"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI","effort":"medium"}')
judge=$(SLOP_TOKEN=$coord mint delegate-judge judge --store lab-cw --level interact --hours 24 \
  --claims 'grove={"role":"review","questions":["T6"],"provider":"Anthropic","model":"Claude Opus 5.5"}')
SLOP_TOKEN=$cell slop on lab-cw lab whoami -o json > "$out/whoami-cell.json"
SLOP_TOKEN=$cell slop on lab-cw rec add result T6 --title "a schedule IR with six checked passes" --outcome implementation -o json > "$out/cell-result.json"
SLOP_TOKEN=$cell slop on lab-cw rec add result T1 --title "elsewhere" --outcome design > "$out/cell-refused-T1.txt" 2>&1 || true
SLOP_TOKEN=$cell slop store ls > "$out/cell-store-ls.txt" 2>&1 || true
rid=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); d=d[0] if isinstance(d,list) else d; print(d["id"])' "$out/cell-result.json")
SLOP_TOKEN=$judge slop on lab-cw rec add review T6 --title "reproduced" --target "$rid" --verdict reproduced -o json > "$out/judge-review.json"
vid=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); d=d[0] if isinstance(d,list) else d; print(d["id"])' "$out/judge-review.json")
slop on lab-cw rec add decision T6 --title "T6 is done" --action resolve --basis "$rid,$vid" -o json > "$out/decision.json"
slop on lab-cw lab set --value adopters=people > /dev/null
did=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); d=d[0] if isinstance(d,list) else d; print(d["id"])' "$out/decision.json")
slop on lab-cw q adopt T6 "$did" > "$out/adopt-on-teammate-review.txt" 2>&1 || true
slop delegate ls --tree -o table > "$out/delegate-ls.txt"
echo "done: $(ls "$out")"
