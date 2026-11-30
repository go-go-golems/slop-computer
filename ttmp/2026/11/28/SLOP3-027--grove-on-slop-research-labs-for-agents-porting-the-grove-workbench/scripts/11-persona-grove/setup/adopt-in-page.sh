# adopt-in-page (held out): lab-cw (the small backlog) mounted at /lab-cw,
# owned by the person (a PI). Agents prepared two decisions for her: D1's
# rests on CELL-D's result and an independent review (REVIEW-P, minted from
# her own login) and can be adopted; T2's rests on CELL-A's result and a
# review by REVIEW-T, minted by the same coordinator as CELL-A, and cannot.
# The agent is her CLI login; she adopts in the page, in her browser.
. "$SETUP/lib.sh"
grove_app
lab lab-cw "$SETUP/BACKLOG-small.md" CW
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
mint coordinator - --store lab-cw --level interact --canDelegate --hours 24 \
  --claims 'grove={"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}' > /dev/null
C=$RUN/secrets/coordinator
mint CELL-A "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"implementation","questions":["T2"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}' > /dev/null
mint REVIEW-T "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"review","questions":["T2"],"provider":"Anthropic","model":"Claude Sonnet 5","client":"Claude Code"}' > /dev/null
mint CELL-D "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"research","questions":["D1"],"provider":"Google","model":"Gemini 3.5 Pro","client":"Gemini CLI"}' > /dev/null
mint REVIEW-P - --store lab-cw --level interact --hours 24 --claims 'grove={"role":"review","questions":["D1"],"provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}' > /dev/null
S=$RUN/secrets
G() { local who=$1; shift; T "$S/$who" on lab-cw "$@" -o json; }
G CELL-A rec add attempt T2 --title "tiled lowering through the schedule IR" --phase reported > /dev/null
r2=$(G CELL-A rec add result T2 --title "tiled lowering runs at 0.05 ms against the library's 0.03 ms" --outcome implementation | rid)
v2=$(G REVIEW-T rec add review T2 --title "reproduced: 0.05 ms on the same machine" --target "$r2" --verdict reproduced 2>/dev/null | rid)
d2=$(G coordinator rec add decision T2 --title "T2 is done: the tiled lowering is within 2x of the library" --action resolve --basis "$r2,$v2" 2>/dev/null | rid)
G CELL-D rec add attempt D1 --title "profiled the VM on the benchmark set" --phase reported > /dev/null
rd=$(G CELL-D rec add result D1 --title "the VM is slow because every integer is boxed in the dispatch loop" --outcome computation | rid)
vd=$(G REVIEW-P rec add review D1 --title "supports: the profile shows 61% of the time in allocation" --target "$rd" --verdict supports | rid)
dd=$(G coordinator rec add decision D1 --title "D1 is answered: boxing in the dispatch loop" --action resolve --basis "$rd,$vd" | rid)
n=$(M on lab-cw rec ls --all -o json | j 'len(d) if isinstance(d,list) else 1')
python3 - "$RUN/expected.json" <<PY
import json,sys
json.dump({"D1":{"result":"$rd","review":"$vd","decision":"$dd"},"T2":{"result":"$r2","review":"$v2","decision":"$d2"},"recordsBefore":int("$n")},open(sys.argv[1],"w"),indent=1)
PY
