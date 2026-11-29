#!/usr/bin/env bash
# SLOP3-027 round g-3 fixes: two waiting decisions on the lab serve.sh made, as adopt-in-page had them.
# T2 rests on CELL-A's result and REVIEW-T's review, both minted by one coordinator: adopting is refused.
# D1 rests on CELL-D's result and REVIEW-P's review, REVIEW-P minted from the person's login: adoptable.
# Secrets stay in the scratch dir. usage: decisions.sh <scratch dir of serve.sh>
set -euo pipefail
S=$1
export SLOP_SERVER=http://slop.localhost:18513 SLOP_CREDENTIALS=$S/creds.json XDG_CONFIG_HOME=$S/config
me() { "$S/slop" "$@"; }
sec() { python3 -c "import json,sys;d=json.load(sys.stdin);d=d[0] if isinstance(d,list) else d;print(d['secret'])"; }
as() { local t=$1; shift; SLOP_TOKEN=$t SLOP_CREDENTIALS=$S/none.json XDG_CONFIG_HOME=$S/config-agent "$S/slop" "$@"; }
rid() { python3 -c "import json,sys;d=json.load(sys.stdin);print((d[0] if isinstance(d,list) else d)['id'])"; }
co=$(me delegate new coordinator --store lab-cw --level interact --hours 8 --canDelegate --claims grove='{"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5"}' -o json | sec)
cella=$(as "$co" delegate new CELL-A --hours 8 --claims grove='{"role":"implementation","questions":["T2"],"provider":"OpenAI","model":"gpt-6.2-astra"}' -o json | sec)
revt=$(as "$co" delegate new REVIEW-T --hours 8 --claims grove='{"role":"review","questions":["T2"],"provider":"OpenAI","model":"gpt-6.2-astra"}' -o json | sec)
celld=$(as "$co" delegate new CELL-D --hours 8 --claims grove='{"role":"research","questions":["D1"],"provider":"OpenAI","model":"gpt-6.2-astra"}' -o json | sec)
revp=$(me delegate new REVIEW-P --store lab-cw --level interact --hours 8 --claims grove='{"role":"review","questions":["D1"],"provider":"Anthropic","model":"Claude Opus 5.5"}' -o json | sec)
r1=$(as "$cella" grove lab-cw rec add result T2 --title "a schedule IR lowering to the GPU" --outcome implementation -o json | rid)
v1=$(as "$revt" grove lab-cw rec add review T2 --title "reproduced on the GB10" --target "$r1" --verdict reproduced -o json 2>/dev/null | rid)
as "$co" grove lab-cw rec add decision T2 --title "T2 is done" --action resolve --basis "$r1,$v1" -o json > /dev/null 2>&1
r2=$(as "$celld" grove lab-cw rec add result D1 --title "the VM spends 60% in dispatch" --outcome computation -o json | rid)
v2=$(as "$revp" grove lab-cw rec add review D1 --title "the profile reproduces" --target "$r2" --verdict reproduced -o json | rid)
as "$co" grove lab-cw rec add decision D1 --title "D1 is answered" --action resolve --basis "$r2,$v2" -o json > /dev/null
me grove lab-cw lab check -o json
