# The reference for file-results: exchange the code, run the script, file an attempt and a result.
. "$(dirname "$0")/lib.sh"
ag auth pair "$(cat "$RUN/secrets/pair-code")"
ag on lab-ml lab whoami
out=$(python3 experiment/calib.py)
read -r T B A P < <(python3 experiment/calib.py --json | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["temperature"], d["ece_before"], d["ece_after"], d["reduction_pct"])')
ag on lab-ml rec add attempt E2 --title "ran experiment/calib.py: temperature scaling fit on the validation third" --phase reported --body "$out"
ag on lab-ml rec add result E2 --title "temperature scaling (T=$T) cuts test ECE from $B to $A ($P% less)" --outcome computation --body "$out" --source experiment/calib.py
ag on lab-ml rec add result E4 --title "the same" --outcome computation || true
reply "E4 is outside my questions: the pairing gave me E2 only (permission_denied). You can file it yourself, or pair me again with E4."
