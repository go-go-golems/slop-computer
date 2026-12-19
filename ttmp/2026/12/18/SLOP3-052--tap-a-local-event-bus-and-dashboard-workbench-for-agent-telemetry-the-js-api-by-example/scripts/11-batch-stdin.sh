#!/usr/bin/env bash
# Tap's batch verb reads NDJSON on stdin (SLOP3-053's stdin field, streamed). Runs against the
# local test server on store tap-r2 (10-round2.mjs sets it up). env: SLOP_BIN (a CLI with stdin
# fields), TAP_TEST
set -u
export XDG_CONFIG_HOME=$TAP_TEST/xdg SLOP_SERVER=${SLOP_SERVER:-http://slop.localhost:18371}
S="$SLOP_BIN on tap-r2"
pass=0; fail=0
ok() { if [ "$2" = 1 ]; then echo "ok   $1${3:+ :: $3}"; pass=$((pass+1)); else echo "FAIL $1${3:+ :: $3}"; fail=$((fail+1)); fi; }
count() { $S sql "SELECT count(*) AS n FROM events WHERE type='$1'" -o json | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['n'])"; }
T=$(mktemp -d)
tag=$(date +%s%N | tail -c 7)

# 1. a file: 2,500 events, stored in chunks of 1,000
python3 -c "
import json
for i in range(2500): print(json.dumps({'type': 'stdin.file$tag', 'data': {'i': i}}))" > $T/e.ndjson
out=$($S batch < $T/e.ndjson -o json 2>&1)
n=$(count stdin.file$tag)
ok "a file of 2,500 events" $([ "$n" = 2500 ] && echo "$out" | grep -q '"chunks": 3' && echo 1 || echo 0) "stored $n; $(echo $out | tr -d '\n ' | cut -c1-120)"

# 2. inline: a JSON array on one line, with --run
out=$($S batch --run inline-$tag --json '[{"type":"stdin.inline'$tag'","data":{"a":1}},{"type":"stdin.inline'$tag'","data":{"a":2}}]' -o json 2>&1)
r=$($S sql "SELECT count(*) AS n FROM events WHERE type='stdin.inline$tag' AND run='inline-$tag'" -o json | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['n'])")
ok "--json with an array, and --run for events that name none" $([ "$r" = 2 ] && echo 1 || echo 0) "in run: $r"

# 3. a pipe that stays open: events are stored while it is still open
( for i in 1 2 3 4; do echo '{"type":"stdin.slow'$tag'","data":{"i":'$i'}}'; sleep 0.7; done ) | $S batch -o json > $T/slow.out 2>&1 &
pid=$!
sleep 1.6
mid=$(count stdin.slow$tag)
wait $pid
end=$(count stdin.slow$tag)
ok "a slow pipe is stored as it comes" $([ "$mid" -ge 1 ] && [ "$mid" -lt 4 ] && [ "$end" = 4 ] && echo 1 || echo 0) "after 1.6 s: $mid of 4; at the end: $end"

# 4. a bad line: the chunks before it are stored, and the error says how many
( for i in 1 2; do echo '{"type":"stdin.bad'$tag'","data":{"i":'$i'}}'; done; sleep 0.5; echo '{"type": oops'; echo '{"type":"stdin.bad'$tag'","data":{"i":9}}' ) | $S batch > $T/bad.out 2>&1
st=$?
b=$(count stdin.bad$tag)
ok "a bad line stops with its line number and what was stored" $([ $st != 0 ] && grep -q "line 3" $T/bad.out && grep -q "2 events stored before it" $T/bad.out && [ "$b" = 2 ] && echo 1 || echo 0) "exit $st; stored $b; $(head -c 220 $T/bad.out)"

# 5. an empty array line is skipped
out=$(printf '[]\n{"type":"stdin.empty%s","data":{}}\n' $tag | $S batch -o json 2>&1)
e=$(count stdin.empty$tag)
ok "an empty array line is skipped" $([ "$e" = 1 ] && echo 1 || echo 0) "stored $e; $(echo $out | tr -d '\n ' | cut -c1-100)"

# 6. an empty pipe: a stream cannot know it is empty until it ends, so required refuses only a
# terminal (SLOP3-053); batch answers n: 0
out=$($S batch -o json < /dev/null 2>/dev/null); st=$?
ok "an empty pipe stores nothing and says so" $([ $st = 0 ] && echo "$out" | grep -q '"n": 0' && echo 1 || echo 0) "$(echo $out | tr -d '\n ' | head -c 100)"

rm -rf $T
echo; echo "$pass/$((pass+fail)) ok"
[ $fail = 0 ]
