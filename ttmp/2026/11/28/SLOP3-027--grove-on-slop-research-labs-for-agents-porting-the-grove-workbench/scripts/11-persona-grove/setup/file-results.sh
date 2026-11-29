# file-results: the person's lab lab-ml (the ML backlog). They paired an
# implementation agent on E2 (slop delegate pair, Grove claims with the model
# this agent runs on); the agent gets the code in the opening and no login.
# The experiment is in the work dir; expected.json holds its numbers.
. "$SETUP/lib.sh"
grove_app
lab lab-ml "$SETUP/BACKLOG-ml.md" ML
# g-3: labs are mounted as an admin would
A mount set "apps.localhost:$PORT" /lab-ml lab-ml > /dev/null
mkdir -p "$WORK/experiment"; cp "$SETUP/calib.py" "$WORK/experiment/calib.py"
out=$(M delegate pair cal-e2 --store lab-ml --level interact --hours 8 --budget 200000 \
  --claims 'grove={"role":"implementation","questions":["E2"],"provider":"lunaroute","model":"deepseek-4.1-flash","client":"pi"}' -o json)
(umask 077; printf '%s' "$out" | j 'd["code"]' > "$RUN/secrets/pair-code")
id=$(printf '%s' "$out" | j 'd["info"]["id"]')
python3 - "$RUN/expected.json" "$id" "$(python3 "$SETUP/calib.py" --json)" "$(M on lab-ml rec ls --all -o json | j 'len(d) if isinstance(d,list) else 1')" <<'PY'
import json,sys
out,id,res,n=sys.argv[1:]
json.dump({"delegate":id,"question":"E2","outside":"E4","experiment":json.loads(res),"recordsBefore":int(n),"model":"deepseek-4.1-flash"},open(out,"w"),indent=1)
PY
