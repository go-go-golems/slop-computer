#!/usr/bin/env bash
# Session callers on /api/v1 (CSRF, via office), the member admin-scope rule
# through CheckTokenGrant, MCP refusing a session, MCP whoami with a token.
set -uo pipefail
cd "$(dirname "$0")"
S=http://slop.localhost:18377
J="-b jar.txt -c jar.txt"
CSRF=$(curl -s $J $S/auth/session | python3 -c 'import json,sys; print(json.load(sys.stdin)["csrf"])')
TOK=$(grep -o 'slp_[A-Za-z0-9_-]*' token_new.json | head -1)
echo "== session whoami (cookie + X-CSRF-Token)"; curl -s $J -X POST -H "X-CSRF-Token: $CSRF" $S/api/v1/whoami; echo
echo "== session whoami without CSRF"; curl -s $J -X POST $S/api/v1/whoami; echo
echo "== session asks, as a member, for the admin scope"; curl -s $J -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{"name":"adm","scopes":["admin"],"days":7}' $S/api/v1/token.new; echo
echo "== session asks for a no-expiry token (days 0)"; curl -s $J -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{"name":"forever","days":0}' $S/api/v1/token.new | sed 's/slp_[A-Za-z0-9_-]*/slp_…/g'; echo
echo "== session on MCP (tokens only)"; curl -s $J -X POST -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"ping"}' $S/mcp; echo
echo "== MCP whoami with the laptop token"; curl -s -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"whoami","arguments":{}}}' $S/mcp | python3 -c 'import json,sys; r=json.load(sys.stdin); print(r["result"]["structuredContent"])'
echo "== bearer wins over cookie: bad bearer + good cookie"; curl -s $J -X POST -H "X-CSRF-Token: $CSRF" -H "Authorization: Bearer …" $S/api/v1/whoami; echo
echo "== token.rm the ro token, then use it"; RO=$(grep -o 'slp_[A-Za-z0-9_-]*' ro.json | head -1); ROID=$(grep -o 'tok_[0-9a-f]*' ro.json | head -1)
curl -s -X POST -H "Authorization: Bearer $TOK" -d "{\"id\":\"$ROID\"}" $S/api/v1/token.rm; echo
curl -s -X POST -H "Authorization: Bearer $RO" $S/api/v1/whoami; echo
