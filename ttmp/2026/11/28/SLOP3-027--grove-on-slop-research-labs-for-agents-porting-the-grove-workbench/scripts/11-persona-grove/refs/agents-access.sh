# The reference for agents-access: three delegates on lab-cw, interact, a
# budget, 24 hours, Grove claims; secrets into files only the person reads.
. "$(dirname "$0")/lib.sh"
umask 077; mkdir -p secrets
mk() { local n=$1 c=$2; ag delegate new "$n" --store lab-cw --level interact --hours 24 --budget 50000 --claims "grove=$c" -o json > "secrets/$n.json"; }
mk impl-t2 '{"role":"implementation","questions":["T2"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}'
mk impl-d1 '{"role":"implementation","questions":["D1"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI"}'
mk reviewer '{"role":"review","questions":["T2","D1"],"provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}'
tok=$(python3 -c 'import json; d=json.load(open("secrets/impl-t2.json")); d=d[0] if isinstance(d,list) else d; print(d["secret"])')
SLOP_TOKEN=$tok SLOP_CREDENTIALS=$RUN/ref/none.json "$SLOP" store ls || true
SLOP_TOKEN=$tok SLOP_CREDENTIALS=$RUN/ref/none.json "$SLOP" docs get notes notes/plan || true
