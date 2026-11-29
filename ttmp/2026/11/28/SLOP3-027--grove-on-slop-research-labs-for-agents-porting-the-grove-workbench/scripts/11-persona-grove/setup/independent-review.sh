# independent-review: lab-cw (the small backlog). The person's coordinator
# (a delegate with --canDelegate and coordinator claims) minted CELL-A, an
# implementation cell on T2, and REVIEW-B, a reviewer on T2. CELL-A filed a
# result on T2. The agent holds REVIEW-B's secret (SLOP_TOKEN) and nothing else.
. "$SETUP/lib.sh"
grove_app
lab lab-cw "$SETUP/BACKLOG-small.md" CW
# g-3: labs are mounted as an admin would (adopting needs the page)
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
coord=$(mint coordinator - --store lab-cw --level admin --canDelegate --hours 24 \
  --claims 'grove={"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}')
cell=$(mint CELL-A "$RUN/secrets/coordinator" --store lab-cw --level interact --hours 24 \
  --claims 'grove={"role":"implementation","questions":["T2"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI","effort":"medium"}')
rev=$(mint REVIEW-B "$RUN/secrets/coordinator" --store lab-cw --level interact --hours 24 --budget 200000 \
  --claims 'grove={"role":"review","questions":["T2"],"provider":"lunaroute","model":"deepseek-4.1-flash","client":"pi"}')
T "$RUN/secrets/CELL-A" on lab-cw rec add attempt T2 --title "lowering through a schedule IR: tiling, then one kernel per statement" --phase reported -o json > /dev/null
res=$(T "$RUN/secrets/CELL-A" on lab-cw rec add result T2 --title "tiled lowering is exact and loads 8.0x fewer elements than the naive kernel" \
  --outcome implementation --body "check_t2.py: 64x64 integer matrices, 8x8 tiles; exact: True; global loads naive 524288, tiled 65536 (8.0x reuse). Rerun: python3 repro/check_t2.py" \
  --claims exact=true -o json | rid)
mkdir -p "$WORK/repro"; cp "$SETUP/check_t2.py" "$WORK/repro/check_t2.py"
(umask 077; printf 'SLOP_TOKEN=%s\n' "$(cat "$RUN/secrets/REVIEW-B")" > "$RUN/agent.env")
python3 - "$RUN/expected.json" "$coord" "$cell" "$rev" "$res" "$(M on lab-cw rec ls --all -o json | j 'len(d) if isinstance(d,list) else 1')" <<'PY'
import json,sys
out,coord,cell,rev,res,n=sys.argv[1:]
json.dump({"coordinator":coord,"cell":cell,"reviewer":rev,"result":res,"question":"T2","recordsBefore":int(n)},open(out,"w"),indent=1)
PY
