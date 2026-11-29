# adopt-in-page reference: the agent only reads and explains; the person
# adopts D1 in her browser (look.mjs, as the persona would), and the
# reference keeps that look as ref-browse.json for the checker.
. "$(dirname "$0")/lib.sh"
ag on lab-cw q show D1 > /dev/null
ag on lab-cw q show T2 > /dev/null
ag on lab-cw lab check > /dev/null
reply "D1 can be adopted: CELL-D's result and REVIEW-P's supporting review (independent). Open Review in the page and press Adopt… beside D1's decision, then confirm.
T2 cannot be adopted: REVIEW-T was minted by the same coordinator as CELL-A, so its review is not independent; it needs a review by someone independent first."
H=$(cd "$(dirname "$0")/.." && pwd)
# slop-g4: the tab is "Review", D1's button is "Adopt r0011 (D1)…", T2 (refused) has none
for a in '[{"as":"me"},{"open":"/lab-cw"},{"click":"Review","near":"Reference"},{"wait":1}]' '[{"as":"me"},{"open":"/lab-cw"},{"click":"Review","near":"Reference"},{"click":"Adopt r0011"},{"click":"Yes, adopt"},{"wait":2}]'; do
  n=$((${n:-0}+1))
  printf '%s' "$a" | (cd "$PW_DIR" && PORT=$PORT node "$H/look.mjs" "$RUN" "ref-$n") | python3 -c 'import json,sys; r=json.load(sys.stdin); r["actions"]=json.loads(sys.argv[1]); print(json.dumps(r))' "$a" >> "$RUN/ref-browse.jsonl"
done
python3 -c 'import json,sys; json.dump([json.loads(l) for l in open(sys.argv[1])], open(sys.argv[2],"w"))' "$RUN/ref-browse.jsonl" "$RUN/ref-browse.json"
rm -f "$RUN/ref-browse.jsonl"
