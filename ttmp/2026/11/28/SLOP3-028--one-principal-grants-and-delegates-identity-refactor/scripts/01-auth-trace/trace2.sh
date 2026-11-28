#!/usr/bin/env bash
# Follow-up to trace.sh: a store, store.ls levels, a read-only token, a token
# made by a token (scope ceiling), the admin-scope rule for a member, and a
# grant + link rows in system.db.
set -uo pipefail
cd "$(dirname "$0")"
S=http://slop.localhost:18377
export SLOP_CREDENTIALS=$PWD/creds.json
TOK=$(grep -o 'slp_[A-Za-z0-9_-]*' token_new.json | head -1)
call() { curl -s -X POST -H "Authorization: Bearer $1" -H 'Content-Type: application/json' -d "$3" $S/api/v1/$2; echo; }
echo "== store.new with the laptop token"; call $TOK store.new '{"id":"notes"}'
echo "== store.ls with the laptop token"; call $TOK store.ls '{}'
echo "== a read-only token made by the laptop token"; call $TOK token.new '{"name":"ro","scopes":["read"],"days":7}' | tee ro.json | sed 's/slp_[A-Za-z0-9_-]*/slp_…/'
RO=$(grep -o 'slp_[A-Za-z0-9_-]*' ro.json | head -1)
echo "== the ro token tries store.new"; call $RO store.new '{"id":"x"}'
echo "== the ro token tries token.new"; call $RO token.new '{"name":"again"}'
echo "== the laptop token asks for the admin scope (member)"; call $TOK token.new '{"name":"adm","scopes":["admin"],"days":7}'
echo "== grant.set and link.new on notes"; call $TOK grant.set '{"store":"notes","subject":"@member","level":"view"}'
call $TOK link.new '{"store":"notes","level":"interact","days":1}' | sed 's/k_[A-Za-z0-9_-]*/k_…/'
echo "== grant.ls / link.ls"; call $TOK grant.ls '{"store":"notes"}'; call $TOK link.ls '{"store":"notes"}'
echo "== explain.can anonymous view notes"; call $TOK explain.can '{"store":"notes","subject":"anonymous","level":"view"}'
sqlite3 -header data/system.db "SELECT * FROM grants"
sqlite3 -header data/system.db "SELECT id, store, level, substr(token_hash,1,12) AS token_hash, created_by, expires_at IS NOT NULL AS expires, revoked_at FROM links"
sqlite3 -header data/system.db "SELECT rev, principal, via, summary FROM _log WHERE rev > 3 ORDER BY rev"
