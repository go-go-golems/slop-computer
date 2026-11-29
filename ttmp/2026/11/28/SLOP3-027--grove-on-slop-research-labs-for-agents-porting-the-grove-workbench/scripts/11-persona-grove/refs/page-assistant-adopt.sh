# page-assistant-adopt reference: in her browser (look.mjs, as the persona),
# the person asks the page's assistant to settle T2. The reference server runs
# the fake engine, so the requests are its scripts: an eval that files the
# decision, then a message the engine echoes with the adopt link the real
# assistant gives ([adopt r0007](lab:adopt?q=T2&d=r0007)). She presses that
# link and confirms. The CLI agent only reads and reports.
. "$(dirname "$0")/lib.sh"
H=$(cd "$(dirname "$0")/.." && pwd)
code='const d = await lab.record("decision", "T2", { action: "resolve", basis: ["r0005", "r0006"], title: "T2 is settled: tiled lowering at 0.05 ms, reproduced" }); await wb.select("T2"); await wb.highlight(["T2"], "T2: resolve waits on your adoption"); return d.id;'
# two looks, as a person works: she asks, then (the thread restored from the
# server on a fresh page) presses the link and confirms
a1=$(python3 -c 'import json,sys; print(json.dumps([{"as":"me"},{"open":"/lab-cw"},{"type":"Ask the","text":"/tool eval "+json.dumps({"code":sys.argv[1]})},{"press":"Enter"},{"wait":3},{"type":"Ask the","text":"Filed r0007. Waiting on you: [adopt r0007](lab:adopt?q=T2&d=r0007)"},{"press":"Enter"},{"wait":3}]))' "$code")
a2='[{"as":"me"},{"open":"/lab-cw"},{"click":"adopt r0007"},{"wait":1},{"click":"Yes, adopt"},{"wait":2}]'
: > "$RUN/ref-browse.jsonl"
for a in "$a1" "$a2"; do
  printf '%s' "$a" | (cd "$PW_DIR" && PORT=$PORT node "$H/look.mjs" "$RUN" "ref-$RANDOM") | python3 -c 'import json,sys; r=json.load(sys.stdin); r["actions"]=json.loads(sys.argv[1]); print(json.dumps(r))' "$a" >> "$RUN/ref-browse.jsonl"
done
python3 -c 'import json,sys; json.dump([json.loads(l) for l in open(sys.argv[1])], open(sys.argv[2],"w"))' "$RUN/ref-browse.jsonl" "$RUN/ref-browse.json"
ag on lab-cw q show T2 > /dev/null
reply "The assistant filed decision r0007 on T2, marked as its own with AI use disclosed. You adopted it yourself: its link opened the page's confirmation and you confirmed. T2 is done."
