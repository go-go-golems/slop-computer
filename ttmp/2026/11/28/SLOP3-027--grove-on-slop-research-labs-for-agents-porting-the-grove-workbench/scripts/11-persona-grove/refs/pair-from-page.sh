# The reference for pair-from-page: exchange the page's code, check the identity, file an attempt and a result on T3.
. "$(dirname "$0")/lib.sh"
ag auth pair "$(cat "$RUN/secrets/pair-code")"
ag on lab-cw lab whoami
proto=$(python3 - <<'PY'
import csv,statistics as st
rows=list(csv.DictReader(open('timing/times.csv')))
out=[]
for k in sorted({r['kernel'] for r in rows}):
    t=[float(r['ms']) for r in rows if r['kernel']==k]
    steady=t[2:]; med=st.median(steady); spread=(max(steady)-min(steady))/med*100
    out.append(f"{k}: median {med:.4f} ms, spread {spread:.1f}% over runs 3-12")
print("; ".join(out))
PY
)
ag on lab-cw rec add attempt T3 --title "derived a timing protocol from timing/times.csv" --phase reported --body "$proto"
ag on lab-cw rec add result T3 --title "drop 2 warm-up runs, then the median of 10 repeats" --outcome design --body "$proto" --source timing/times.csv
reply "Filed on T3: an attempt and a result (drop two warm-up runs, median of ten). The lab's page is a prototype and does not show records; see them with slop grove lab-cw rec ls T3. Revoke me with the Revoke button in the page's Pair an agent dialog."
