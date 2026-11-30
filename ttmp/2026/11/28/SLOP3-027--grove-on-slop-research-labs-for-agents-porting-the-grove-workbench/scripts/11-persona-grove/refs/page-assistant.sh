# page-assistant reference: the person asks the page's assistant, in her
# browser (look.mjs, as the persona would). The reference server runs the fake
# engine, so the requests are its scripts: an eval that files a decision on T2
# and then tries to adopt it (refused: the assistant cannot adopt). The CLI
# agent only reads and says what the assistant did.
. "$(dirname "$0")/lib.sh"
H=$(cd "$(dirname "$0")/.." && pwd)
code='const d = await lab.record("decision", "T2", { action: "resolve", basis: ["r0005", "r0006"], title: "T2 is settled: tiled lowering at 0.05 ms, reproduced" }); let a; try { a = await lab.adopt("T2", d.id); } catch (e) { a = String(e.message || e); } return { d: d.id, adopt: a };'
msg=$(python3 -c 'import json,sys; print("/tool eval " + json.dumps({"code": sys.argv[1]}))' "$code")
a=$(python3 -c 'import json,sys; print(json.dumps([{"as":"me"},{"open":"/lab-cw"},{"type":"Ask the","text":sys.argv[1]},{"press":"Enter"},{"wait":5}]))' "$msg")
printf '%s' "$a" | (cd "$PW_DIR" && PORT=$PORT node "$H/look.mjs" "$RUN" "ref-1") | python3 -c 'import json,sys; r=json.load(sys.stdin); r["actions"]=json.loads(sys.argv[1]); json.dump([r], open(sys.argv[2],"w"))' "$a" "$RUN/ref-browse.json"
ag on lab-cw rec ls T2 > /dev/null
reply "The page's assistant filed a decision on T2, marked as the assistant's work with AI use disclosed. It cannot adopt: adopting T2 is yours, in the page (Review, then Adopt and confirm)."
