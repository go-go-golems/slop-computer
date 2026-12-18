#!/usr/bin/env bash
# The verb-stdin checks against the 01-serve.sh server, after 02-setup.sh. Prints each
# command and its output; exits non-zero at the first check that fails.
#   03-e2e.sh 2>&1 | tee 03-e2e.out
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
eval "$("$here/02-setup.sh" --env)"
slop() { "$SLOP_BIN" "$@"; }
work=${STDIN_TEST:-/dev/shm/slop3-053/e2e}/work; rm -rf "$work"; mkdir -p "$work"
fail() { echo "FAIL: $*"; exit 1; }
show() { echo; echo "\$ $*"; }
expect() { # expect <substring> <output>
  case "$2" in *"$1"*) echo "ok: $1" ;; *) fail "wanted [$1] in: $2" ;; esac
}

slop on si1 --add-aliases reset >/dev/null 2>&1 || true

show "printf 'hello\nworld\n' | slop si si1 echo"
out=$(printf 'hello\nworld\n' | slop si si1 echo 2>&1); echo "$out"; expect '"hello\nworld\n"' "$out"

show "slop si si1 echo < /dev/null      # optional, empty pipe: null"
out=$(slop si si1 echo < /dev/null 2>&1); echo "$out"; expect 'null' "$out"

show "printf 'ann\r\nbob\n' | slop si si1 lines -o json"
out=$(printf 'ann\r\nbob\n' | slop si si1 lines -o json 2>&1); echo "$out"; expect '"name": "bob"' "$out"

show "slop si si1 lines      # at a terminal (script gives it a pty): the default"
out=$(script -qec "$SLOP_BIN si si1 lines" /dev/null 2>&1 | tr -d '\r'); echo "$out"; expect '(nothing piped)' "$out"

show "echo '{\"b\":1,\"a\":[1,2.5]}' | slop si si1 config      # key order kept"
out=$(echo '{"b":1,"a":[1,2.5]}' | slop si si1 config 2>&1); echo "$out"; expect '{"b":1,"a":[1,2.5]}' "$out"

show "slop si si1 config     # required, at a terminal"
out=$(script -qec "$SLOP_BIN si si1 config" /dev/null 2>&1 | tr -d '\r'); echo "$out"; expect 'config reads --cfg from stdin (one JSON value), and stdin is a terminal: pipe it in (… | slop si si1 config)' "$out"

show "printf '{\n  \"a\": 1,\n  \"b\" 2\n}\n' | slop si si1 config"
out=$(printf '{\n  "a": 1,\n  "b" 2\n}\n' | slop si si1 config 2>&1); echo "$out"; expect "stdin, line 3, column 7: invalid character '2' after object key" "$out"

slop si si1 reset >/dev/null
show "seq 1 2500 | awk '{print \"{\\\"type\\\":\\\"t\" \$1%3 \"\\\",\\\"data\\\":{\\\"i\\\":\" \$1 \"}}\"}' > events.ndjson; slop si si1 batch < events.ndjson"
seq 1 2500 | awk '{print "{\"type\":\"t" $1%3 "\",\"data\":{\"i\":" $1 "}}"}' > "$work/events.ndjson"
head -2 "$work/events.ndjson"
out=$(slop si si1 batch -o json < "$work/events.ndjson" 2>&1); echo "$out"; expect '"pushed": 2500' "$out"
out=$(slop si si1 stats 2>&1); echo "$out"; expect '"total": 2500' "$out"

show "printf '{\"type\":\"a\"}\n{\"type\": oops}\n' | slop si si1 batch"
out=$(printf '{"type":"a"}\n{"type": oops}\n' | slop si si1 batch 2>&1); echo "$out"; expect "batch: --events: stdin, line 2, column 10: invalid character 'o' looking for beginning of value" "$out"

show "(2 MiB of events) | slop si si1 batch       # max is 1MiB"
out=$(yes '{"type":"big","data":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}' | head -c 2097152 | slop si si1 batch 2>&1); echo "$out"; expect "stdin is over 1MiB, the verb's max" "$out"

# timed() runs a command with stdin left open (and empty) for 3 s, and says how long the command itself took.
timed() { sleep 3 | { s=$(date +%s%N); "$@"; echo "(slop took $(( ($(date +%s%N) - s) / 1000000 )) ms; its stdin stayed open 3 s)"; } 2>&1; }

show "sleep 3 | slop si si1 batch --events '{\"type\":\"inline\"}'     # the flag wins: stdin is not read"
out=$(timed "$SLOP_BIN" si si1 batch -o json --events '{"type":"inline"}'); echo "$out"; expect '"pushed": 1' "$out"
ms=$(echo "$out" | sed -n 's/.*slop took \([0-9]*\) ms.*/\1/p'); [ "$ms" -lt 2500 ] || fail "batch --events waited for stdin ($ms ms)"

show "slop si si1 batch --help"
out=$(slop si si1 batch --help 2>&1); echo "$out" | sed -n '1,12p'; expect 'Stdin: --events is read from standard input: NDJSON, one JSON value per line, at most 1MiB.' "$out"; expect '(stdin, ndjson)' "$out"

show "sleep 3 | slop si si1 stats      # a verb without a stdin field never reads it"
out=$(timed "$SLOP_BIN" si si1 stats); echo "$out"; expect '"total": 2501' "$out"
ms=$(echo "$out" | sed -n 's/.*slop took \([0-9]*\) ms.*/\1/p'); [ "$ms" -lt 2500 ] || fail "stats waited for stdin ($ms ms)"

slop si si1 reset >/dev/null
show "(7 events, 150 ms apart) | slop si si1 stream --max 3 --ms 300"
out=$( (for i in 1 2 3 4 5 6 7; do echo "{\"type\":\"s\",\"data\":$i}"; sleep 0.15; done) | slop si si1 stream -o json --max 3 --ms 300 2>&1); echo "$out"
expect '"pushed": 7' "$out"; expect '"batches": 3' "$out"
out=$(slop si si1 stats 2>&1); echo "$out"; expect '"total": 7' "$out"

slop si si1 reset >/dev/null
show "a FIFO left open after 4 events; slop si si1 stream --max 100 --ms 0; then Ctrl-C (SIGINT)"
rm -f "$work/fifo"; mkfifo "$work/fifo"
( exec 3>"$work/fifo"; for i in 1 2 3 4; do echo "{\"type\":\"c\",\"data\":$i}" >&3; done; sleep 30 ) &
writer=$!
"$SLOP_BIN" si si1 stream -o json --max 100 --ms 0 < "$work/fifo" > "$work/stream.out" 2> "$work/stream.err" &
pid=$!
sleep 2; kill -INT "$pid"; wait "$pid"; rc=$?; kill "$writer" 2>/dev/null
cat "$work/stream.out" "$work/stream.err"; echo "exit $rc"
[ "$rc" = 0 ] || fail "stream after Ctrl-C exited $rc"
expect '"pushed": 4' "$(cat "$work/stream.out")"
out=$(slop si si1 stats 2>&1); echo "$out"; expect '"total": 4' "$out"

show "slop app verb si1 batch --values '{\"events\":[{\"type\":\"v\"},{\"type\":\"v\"}]}'      # the MCP door"
out=$(slop app verb si1 batch --values '{"events":[{"type":"v"},{"type":"v"}]}' 2>&1); echo "$out"; expect 'pushed: 2' "$out"
show "slop app verb si1 batch --values '{\"events\":\"{\\\"type\\\":\\\"w\\\"}\\n\"}'      # NDJSON as one string"
out=$(slop app verb si1 batch --values '{"events":"{\"type\":\"w\"}\n"}' 2>&1); echo "$out"; expect 'pushed: 1' "$out"
show "slop app verb si1 batch --values '{}'"
out=$(slop app verb si1 batch --values '{}' 2>&1); echo "$out"; expect 'batch needs events (on the command line, NDJSON, one JSON value per line from stdin)' "$out"
show "slop app tools -o json | (the si_batch tool's events property)"
out=$(slop app tools -o json 2>&1); echo "$out" | tr -d ' \n' | grep -o '"events":{[^}]*}[^}]*}' | head -1
expect 'On the command line, read from stdin: NDJSON' "$out"

echo; echo "all checks passed"
