#!/usr/bin/env bash
# SLOP3-028 slice F: seed the local server (serve.sh) for the browser check of /agents.
# usage: seed.sh <port> <scratch dir>
# Ada: a CLI login (may delegate), a coordinator on lab under it, a cell under that, a
# read-only bot; the store notes with a grant to members, a grant whose issuer (Bob) lost
# admin, and an invitation. Every secret stays in a shell variable; only ids are printed.
set -euo pipefail
port=$1; S=$2; base=http://slop.localhost:$port; mkdir -p "$S/jars"
signin() { # signin <who>: a session cookie jar for <who>@example.com
  curl -s -o /dev/null -c "$S/jars/$1" --data-urlencode "email=$1@example.com" --data-urlencode "name=${1^}" --data-urlencode "return=/" "$base/auth/local"
}
csrf() { curl -s -b "$S/jars/$1" "$base/auth/session" | python3 -c 'import json,sys; print(json.load(sys.stdin)["csrf"])'; }
call() { # call <who> <verb> <json>: as <who>'s session
  curl -s -b "$S/jars/$1" -H "X-CSRF-Token: $(csrf "$1")" -H 'Content-Type: application/json' -d "$3" "$base/api/v1/$2"
}
bcall() { # bcall <secret> <verb> <json>: as a delegate
  curl -s -H "Authorization: Bearer $1" -H 'Content-Type: application/json' -d "$3" "$base/api/v1/$2"
}
field() { python3 -c 'import json,sys; d=json.load(sys.stdin); r=d.get("result", d)
for k in sys.argv[1].split("."): r=r[k]
print(r)' "$1"; }
for p in ada bob cy; do signin $p; done
bob=$(call bob whoami '{}' | field id); cy=$(call cy whoami '{}' | field id)
call ada store.new '{"id":"lab"}' > /dev/null
call ada store.new '{"id":"notes"}' > /dev/null
cli=$(call ada delegate.new '{"name":"laptop CLI","canDelegate":true,"days":30}' | field secret)
coord=$(bcall "$cli" delegate.new '{"name":"coordinator","store":"lab","level":"admin","canDelegate":true,"hours":72,"budget":100000,"claims":{"grove":{"role":"coordinator","model":"Claude Opus 5.5"}}}' | field secret)
cell=$(bcall "$coord" delegate.new '{"name":"cell-T6","level":"interact","hours":24,"budget":20000,"claims":"grove={\"role\":\"implementation\",\"questions\":[\"T6\"],\"model\":\"gpt-6.2-astra\"}"}')
echo "cell: $(printf '%s' "$cell" | field info.id)"
bcall "$(printf '%s' "$cell" | field secret)" whoami '{}' > /dev/null   # a last use
call ada delegate.new '{"name":"read-only report bot","effects":"read","hours":48}' > /dev/null
call ada grant.set '{"store":"notes","subject":"@member","level":"view"}' > /dev/null
call ada grant.set "{\"store\":\"notes\",\"subject\":\"$bob\",\"level\":\"admin\"}" > /dev/null
call bob grant.set "{\"store\":\"notes\",\"subject\":\"$cy\",\"level\":\"interact\"}" > /dev/null
call ada grant.rm "{\"store\":\"notes\",\"subject\":\"$bob\"}" > /dev/null
call ada invite.new '{"store":"notes","level":"view","email":"dee@example.com","uses":3,"hours":168}' | field result.invite.id 2>/dev/null || true
echo "bob $bob cy $cy: seeded"
