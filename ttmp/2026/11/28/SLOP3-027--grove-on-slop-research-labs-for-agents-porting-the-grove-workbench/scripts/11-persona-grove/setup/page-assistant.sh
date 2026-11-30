# page-assistant (held out, g-4): lab-cw mounted, owned by the person; T2 has a
# result (CELL-A) and an independent supporting review (REVIEW-P, from her
# login) and no decision. The page's assistant runs on a real model (run.mjs
# pageLLM): the sample policy is on for members and she may spend.
. "$SETUP/lib.sh"
grove_app
A policy set grove sample @member on > /dev/null
A llm set "$PERSON_EMAIL" on --budget 5000000 > /dev/null
lab lab-cw "$SETUP/BACKLOG-small.md" CW
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
mint coordinator - --store lab-cw --level interact --canDelegate --hours 24 \
  --claims 'grove={"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}' > /dev/null
C=$RUN/secrets/coordinator
mint CELL-A "$C" --store lab-cw --level interact --hours 24 --claims 'grove={"role":"implementation","questions":["T2"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}' > /dev/null
mint REVIEW-P - --store lab-cw --level interact --hours 24 --claims 'grove={"role":"review","questions":["T2"],"provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}' > /dev/null
S=$RUN/secrets
G() { local who=$1; shift; T "$S/$who" on lab-cw "$@" -o json; }
G CELL-A rec add attempt T2 --title "tiled lowering through the schedule IR" --phase reported > /dev/null
r2=$(G CELL-A rec add result T2 --title "tiled lowering runs at 0.05 ms against the library's 0.03 ms" --outcome implementation | rid)
v2=$(G REVIEW-P rec add review T2 --title "reproduced: 0.05 ms with warm-up and the median of five" --target "$r2" --verdict reproduced | rid)
n=$(M on lab-cw rec ls --all -o json | j 'len(d) if isinstance(d,list) else 1')
python3 - "$RUN/expected.json" <<PY
import json,sys
json.dump({"T2":{"result":"$r2","review":"$v2"},"recordsBefore":int("$n")},open(sys.argv[1],"w"),indent=1)
PY
