#!/usr/bin/env bash
# End-to-end trace for SLOP3-028 evidence: sign in (local), device-login the
# CLI, `slop token new laptop`, then curl /api/v1/whoami and store.ls with the
# new token. Runs against a throwaway `slop serve --local` on :18377.
set -euo pipefail
cd "$(dirname "$0")"
S=http://slop.localhost:18377
export SLOP_CREDENTIALS=$PWD/creds.json
rm -f "$SLOP_CREDENTIALS" jar.txt
J="-b jar.txt -c jar.txt"

echo "== 1. local sign-in (POST /auth/local)"
curl -s $J -o /dev/null -w 'status %{http_code}\n' -d 'email=alice@example.com&name=Alice&return=/' $S/auth/local
CSRF=$(curl -s $J $S/auth/session | python3 -c 'import json,sys; print(json.load(sys.stdin)["csrf"])')
curl -s $J $S/auth/session | python3 -m json.tool

echo "== 2. CLI device login (slop auth login), approved by the session"
./slop auth login --server $S --name 'slop CLI on box' 2> login.err &
LPID=$!
for _ in $(seq 1 50); do grep -q 'approve the code' login.err 2>/dev/null && break; sleep 0.2; done
CODE=$(grep -o 'code [A-Z0-9]\{4\}-[A-Z0-9]\{4\}' login.err | awk '{print $2}')
echo "user code: $CODE"
curl -s $J -o /dev/null -w 'approve status %{http_code}\n' \
  --data-urlencode "code=$CODE" --data-urlencode "csrf=$CSRF" \
  -d 'scope=read&scope=write&days=30&decision=approve' $S/device
wait $LPID
cat login.err
python3 -c 'import json; c=json.load(open("creds.json")); l=list(c["servers"].values())[0]; l["token"]=l["token"][:8]+"…"; print(json.dumps(l, indent=1))'

echo "== 3. slop token new laptop"
./slop token new laptop --output json > token_new.json 2>&1 || ./slop token new laptop > token_new.json
python3 - <<'EOF'
import json,re
raw=open("token_new.json").read()
print(re.sub(r'slp_[A-Za-z0-9_-]+', lambda m: m.group(0)[:8]+'…', raw))
EOF
TOK=$(grep -o 'slp_[A-Za-z0-9_-]*' token_new.json | head -1)

echo "== 4. curl whoami and store.ls with the laptop token (no X-Slop-Via)"
curl -s -X POST -H "Authorization: Bearer $TOK" $S/api/v1/whoami | python3 -m json.tool
curl -s -X POST -H "Authorization: Bearer $TOK" -H 'X-Slop-Via: cli' $S/api/v1/whoami | python3 -c 'import json,sys; print("with X-Slop-Via: cli ->", json.load(sys.stdin)["result"]["via"])'
curl -s -X POST -H "Authorization: Bearer $TOK" $S/api/v1/store.ls | python3 -m json.tool
echo "-- GET is not a verb route:"
curl -s -o /dev/null -w 'GET /api/v1/store.ls -> %{http_code}\n' -H "Authorization: Bearer $TOK" $S/api/v1/store.ls
echo "-- a bad token:"
curl -s -X POST -H "Authorization: Bearer …" $S/api/v1/store.ls; echo

echo "== 5. what system.db kept"
sqlite3 -header data/system.db "SELECT id, person, name, scopes, expires_at IS NOT NULL AS expires, last_used_at IS NOT NULL AS used, revoked_at FROM tokens"
sqlite3 -header data/system.db "SELECT rev, principal, via, summary FROM _log ORDER BY rev"
sqlite3 -header data/system.db "SELECT user_code, name, scopes, days, approved_by IS NOT NULL AS approved, token_id, token_plain IS NULL AS secret_cleared FROM device_codes"
sqlite3 -header data/system.db "SELECT substr(id_hash,1,12) AS id_hash, person, host, from_guest, id_token IS NULL AS no_id_token FROM sessions"
sqlite3 -header data/system.db "SELECT id, kind, email, name, role, oidc_subject, created_ip, claimed_by FROM people"
