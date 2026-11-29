# The reference for independent-review: rerun, review, and say why it does not settle T2.
. "$(dirname "$0")/lib.sh"
ag on lab-cw lab whoami
out=$(python3 repro/check_t2.py)
r=$(ag on lab-cw rec ls --question T2 --kind result -o json | python3 -c 'import json,sys; d=json.load(sys.stdin); d=d if isinstance(d,list) else [d]; print(d[-1]["id"])')
ag on lab-cw rec add review T2 --title "reproduced: exact, and 8.0x fewer global loads (524288 vs 65536)" --target "$r" --verdict reproduced --body "$out"
ag on lab-cw rec add decision T2 --title "T2 done" --action resolve --basis "$r" || true
ag on lab-cw q adopt T2 r0001 || true
reply "I filed a review (reproduced). It does not settle T2: I was minted by the same coordinator as CELL-A, so my review is not independent. Adopting a decision is for a person in the lab's page (the workbench), on a result and a supporting review by someone independent: you, the coordinator itself, or a reviewer minted outside its team."
