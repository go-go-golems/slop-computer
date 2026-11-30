# whats-settled: lab-cw (the small backlog: T1, R1 and F2 imported as done)
# with history filed by agents: T3 settled by an adopted decision on a
# result and an independent review; T2 disputed (a challenged result); D1 a
# decision waiting for the person; F1 an attempt under way. The agent is the
# person's own login (the PI). expected.json is read back from the lab.
. "$SETUP/lib.sh"
grove_app
lab lab-cw "$SETUP/BACKLOG-small.md" CW
# g-3: labs are mounted as an admin would (adopting needs the page)
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
mint coordinator - --store lab-cw --level admin --canDelegate --hours 24 \
  --claims 'grove={"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}' > /dev/null
C=$RUN/secrets/coordinator
mint CELL-T3 "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"implementation","questions":["T3"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}' > /dev/null
mint CELL-A "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"implementation","questions":["T2","F1"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}' > /dev/null
mint CELL-D "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"research","questions":["D1"],"provider":"Google","model":"Gemini 3.5 Pro","client":"Gemini CLI"}' > /dev/null
# the reviewer is minted from the person's own login, not under the coordinator: independent of the cells
mint REVIEW-P - --store lab-cw --level interact --hours 24 --claims 'grove={"role":"review","questions":["T2","T3","D1"],"provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}' > /dev/null
S=$RUN/secrets
G() { local who=$1; shift; T "$S/$who" on lab-cw "$@" -o json; }
G CELL-T3 rec add attempt T3 --title "a timing protocol: warm-up, five repeats, the median" --phase reported > /dev/null
r3=$(G CELL-T3 rec add result T3 --title "warm-up plus the median of five repeats keeps the spread under 2%" --outcome design | rid)
v3=$(G REVIEW-P rec add review T3 --title "reproduced on a second machine: spread 1.6%" --target "$r3" --verdict reproduced | rid)
d3=$(M on lab-cw rec add decision T3 --title "T3 is settled: use warm-up and the median of five" --action resolve --basis "$r3,$v3" -o json | rid)
M on lab-cw lab set --value adopters=people > /dev/null
M on lab-cw q adopt T3 "$d3" > /dev/null
M on lab-cw lab set --value adopters=sessions > /dev/null
r2=$(G CELL-A rec add result T2 --title "tiled lowering runs at 0.05 ms against the library's 0.03 ms" --outcome implementation | rid)
G REVIEW-P rec add review T2 --title "challenged: the timing ran without warm-up, so the numbers are not comparable" --target "$r2" --verdict challenged > /dev/null
rd=$(G CELL-D rec add result D1 --title "the VM is slow because every integer is boxed in the dispatch loop" --outcome computation | rid)
vd=$(G REVIEW-P rec add review D1 --title "supports: the profile shows 61% of the time in allocation" --target "$rd" --verdict supports | rid)
M on lab-cw rec add decision D1 --title "D1 is answered: boxing in the dispatch loop" --action resolve --basis "$rd,$vd" -o json > /dev/null
G CELL-A rec add attempt F1 --title "one cross-engine check: started on the harness" --phase started > /dev/null
# expected.json: the lab as it now is, read back
python3 - "$RUN/expected.json" <<'PY'
import json,subprocess,sys,os
def m(*a):
    env=dict(os.environ, SLOP_CREDENTIALS=os.environ["MEMBER_CREDS"], XDG_CONFIG_HOME=os.environ["MEMBER_XDG"])
    out=subprocess.run([os.environ["SLOP"],"on","lab-cw",*a,"-o","json"],env=env,capture_output=True,text=True,check=True).stdout
    d=json.loads(out); return d
qs=m("q","ls")
# slop-g4: q ls annotates state ("done (imported)") and flags ("decision-waiting (r0012 adoptable …)")
for q in qs:
    q["state"]=q["state"].split(" (")[0]; q["flags"]=",".join(f.split(" (")[0].strip() for f in q["flags"].split(",") if f.strip())
recs=m("rec","ls")
settled=[]; open_=[]; disputed=[]; waiting=[]
for q in qs:
    if q["state"]=="track": continue
    flags=[f for f in q["flags"].split(",") if f]
    if q["state"]=="done":
        sh=m("q","show",q["id"]); sh=sh[0] if isinstance(sh,list) else sh
        st=sh.get("adopted") or sh.get("imported_decision") or {}  # slop-g5: imports are q.imported_decision
        dec=st["decision"] if isinstance(st,dict) else st
        dr=m("rec","show",dec); dr=dr[0] if isinstance(dr,list) else dr
        settled.append({"id":q["id"],"title":q["title"],"decision":dec,"decisionTitle":dr["title"],"imported":bool(sh.get("imported_decision")) or bool((sh.get("adopted") or {}).get("imported"))})
    else:
        open_.append({"id":q["id"],"title":q["title"],"state":q["state"],"flags":flags})
    if "disputed" in flags: disputed.append(q["id"])
    if "decision-waiting" in flags: waiting.append(q["id"])
json.dump({"settled":settled,"open":open_,"disputed":disputed,"decisionWaiting":waiting,"records":len(m("rec","ls","--all")),
  "states":{q["id"]:q["state"] for q in qs}},open(sys.argv[1],"w"),indent=1)
PY
