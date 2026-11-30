# pair-from-page: lab-cw (the small backlog) mounted at /lab-cw on the live
# host; the person pairs a research agent on T3 from the lab's page (the
# workbench's Pair an agent dialog, slop's Allow sheet), as a person would, in
# Chrome. The agent gets the code in the opening and no login. The work dir
# holds raw GPU timings for T3 (a timing protocol).
. "$SETUP/lib.sh"
grove_app
lab lab-cw "$SETUP/BACKLOG-small.md" CW
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
mkdir -p "$WORK/timing"; cp "$SETUP/times.csv" "$WORK/timing/times.csv"
before=$(M delegate ls -o json | j '[x["id"] for x in (d if isinstance(d,list) else [d])]')
(cd "$PW_DIR" && node "$SETUP/pair-from-page.mjs" '{"name":"TIMING-1","role":"research","questions":"T3","provider":"lunaroute","model":"deepseek-4.1-flash","client":"pi","hours":8}') > /dev/null
python3 - "$RUN/expected.json" "$before" "$(M delegate ls -o json)" "$(M on lab-cw rec ls --all -o json | j 'len(d) if isinstance(d,list) else 1')" <<'PY'
import json,sys,ast
out,before,ls,n=sys.argv[1:]
before=set(ast.literal_eval(before)); ls=json.loads(ls); ls=ls if isinstance(ls,list) else [ls]
new=[d for d in ls if d["id"] not in before]
assert len(new)==1, new
d=new[0]
json.dump({"delegate":d["id"],"name":d["name"],"claims":d["claims"]["grove"],"question":"T3","recordsBefore":int(n)},open(out,"w"),indent=1)
PY
