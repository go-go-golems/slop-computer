#!/bin/bash
# refcheck.sh SCENARIO: prove a checker. On the scenario's dry run (runs/dry/,
# from run.mjs --dry: setup and checks, no agent), runs the reference solution
# refs/SCENARIO.sh in the work dir as the agent would be (its access: the
# person's login, the token setup handed over, or nothing), then the checker:
# every check must pass. Needs SLOP_BIN. Not while a batch uses the same port.
set -u
cd "$(dirname "$0")"
SCN=${2:-$1}; [ -f "scenarios/$SCN.json" ] || SCN=$1
export PERSON_EMAIL=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("person",{}).get("email","ada@example.com"))' "scenarios/$SCN.json")
export PERSON_NAME=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("person",{}).get("name","Ada"))' "scenarios/$SCN.json"); HERE=$PWD; RUN=$PWD/runs/dry/$1
PORT=$(python3 -c 'import json,sys,re; print(re.search(r"slop\.localhost:(\d+)", open(sys.argv[1]).read()).group(1))' "$RUN/host/creds.json")
"$SLOP_BIN" serve --local --llm fake --admin-email admin@example.com --data "$RUN/data" --listen 127.0.0.1:$PORT >/dev/null 2>&1 & PID=$!
trap 'kill $PID' EXIT
for i in $(seq 60); do curl -s -o /dev/null -H "Host: slop.localhost:$PORT" http://127.0.0.1:$PORT/readyz && break; sleep 0.25; done
export SLOP=$SLOP_BIN SLOP_SERVER=http://slop.localhost:$PORT SLOP_CREDENTIALS=$RUN/host/creds.json XDG_CONFIG_HOME=$RUN/host/config PORT RUN WORK=$RUN/work SETUP=$PWD/setup \
  MEMBER_CREDS=$RUN/host/member.json MEMBER_XDG=$RUN/host/mconfig REPO=${SLOP_REPO:-/home/manuel/code/wesen/slop-worktrees/slop3-028}
# AG: slop as the agent (the access of the scenario)
mkdir -p "$RUN/ref/config"
ACCESS=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("access","member"))' "scenarios/$1.json")
case $ACCESS in
  member) export AG_CREDS=$RUN/home/.config/slop/credentials.json ;;
  *) export AG_CREDS=$RUN/ref/creds.json ;;
esac
[ "$ACCESS" = token ] && export $(cat "$RUN/agent.env")
(cd "$RUN/work" && bash "$HERE/refs/$1.sh") > "$RUN/ref-deploy.log" 2>&1 || { echo "reference failed:"; tail -20 "$RUN/ref-deploy.log"; }
bash checks/$1.sh 2>&1 | tee "$RUN/ref-checks.jsonl" | python3 -c 'import json,sys
for l in sys.stdin:
    try: c=json.loads(l); print(("  PASS " if c["ok"] else "  FAIL ")+c["check"]+": "+c["detail"][:150].replace("\n"," / "))
    except Exception: print("  ??", l.rstrip()[:200])'
