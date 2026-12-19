#!/usr/bin/env bash
# The app-help-pages checks against the 01-serve.sh server, after 02-setup.sh (Pinboard with its
# docs/ pushed, board kb1 titled Kitchen). Prints each command and its output; exits non-zero at
# the first check that fails.
#   HELP_APP=<tree>/apps/pinboard SLOP_BASE=<old slop> 03-e2e.sh 2>&1 | tee 03-e2e.out
# SLOP_BASE is a slop built before SLOP3-054 (for the before/after and cache-upgrade checks).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
eval "$("$here/02-setup.sh" --env)"
test=${HELP_TEST:-${TMPDIR:-/tmp}/slop3-054-e2e}
app=${HELP_APP:-$(git -C "$here" rev-parse --show-toplevel)/apps/pinboard}
base=${SLOP_BASE:-$test/slop-base}
slop() { "$SLOP_BIN" "$@"; }
work=$test/work; rm -rf "$work"; mkdir -p "$work"
fail() { echo "FAIL: $*"; exit 1; }
show() { echo; echo "\$ $*"; }
expect() { # expect <substring> <output>
  case "$2" in *"$1"*) echo "ok: $1" ;; *) fail "wanted [$1] in: $2" ;; esac
}
refuse() { # refuse <substring> <output>
  case "$2" in *"$1"*) fail "did not want [$1] in: $2" ;; *) echo "ok: no $1" ;; esac
}

slop on kb1 --add-aliases board describe >/dev/null 2>&1 || true

show "slop-base pb Kitchen help      # before SLOP3-054"
out=$("$base" pb Kitchen help 2>&1); echo "$out"; expect 'unknown command "help" for "slop pb Kitchen"' "$out"

show "slop pb Kitchen help"
out=$(slop pb Kitchen help 2>&1); echo "$out"
expect "pinboard@" "$out"; expect "General topics" "$out"; expect "  overview     Pinboard from the command line" "$out"; expect "Examples" "$out"; refuse "help:" "$out"

show "slop pb Kitchen --help"
out=$(slop pb Kitchen --help 2>&1); echo "$out"
expect "Help pages (slop pb Kitchen help <slug>; help --search <words> searches them and the verbs):" "$out"
expect "  help        The app's help pages" "$out"

show "slop pb Kitchen coll query --help | sed -n '/Help pages/,/^\$/p'"
out=$(slop pb Kitchen coll query --help 2>&1); echo "$out" | sed -n '/Help pages/,/^$/p'
expect "  slop pb Kitchen help collections  Collections and queries" "$out"

show "slop pb Kitchen help collections | head -5; … | tail -4      # piped: the markdown as written"
out=$(slop pb Kitchen help collections 2>&1); echo "$out" | head -5; echo "…"; echo "$out" | tail -4
expect "# Collections and queries" "$out"; expect "| Operator | Meaning | Example |" "$out"
expect 'Verbs: `slop pb Kitchen coll --help`' "$out"; expect 'All pages: `slop pb Kitchen help`' "$out"

show "slop pb Kitchen help collections      # at a terminal (script gives it a pty): rendered; colours stripped here"
# glamour asks the terminal for its background (OSC 11) and styles each word: strip escapes to read it
out=$(script -qec "$SLOP_BIN pb Kitchen help collections" /dev/null 2>&1 | tr -d '\r' | sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\x1b\][^\x07\x1b]*\(\x07\|\x1b\\\)//g'); echo "$out" | head -8
expect "Collections and queries" "$out"; refuse "| --- |" "$out"; expect "slop pb Kitchen help --topic <topic>" "$out"

show "slop pb Kitchen help --search contains"
out=$(slop pb Kitchen help --search contains 2>&1); echo "$out"
expect '2 matches for "contains"' "$out"; expect "(page: slop pb Kitchen help collections)" "$out"; expect "(verb: slop pb Kitchen coll query --help)" "$out"

show "slop pb Kitchen help --search remove a tag"
out=$(slop pb Kitchen help --search remove a tag 2>&1); echo "$out"
expect "clip tag" "$out"

show "slop pb Kitchen help --topic queries"
out=$(slop pb Kitchen help --topic queries 2>&1); echo "$out"
expect "collections" "$out"; refuse "recipes" "$out"

show "slop pb Kitchen help colections"
out=$(slop pb Kitchen help colections 2>&1); rc=$?; echo "$out"; echo "exit $rc"
expect 'did you mean "collections"?' "$out"; [ "$rc" -eq 1 ] || fail "exit $rc"

show "slop pb Kitchen help coll query | head -3      # verb words: that verb's --help"
out=$(slop pb Kitchen help coll query 2>&1); echo "$out" | head -3
expect "Usage:" "$out"; expect "slop pb Kitchen coll query <coll> [flags]" "$out"

show "slop app docs kb1 -o json | jq -c '[.app, [.pages[].slug]]'"
out=$(slop app docs kb1 -o json | jq -c '[.app, [.pages[].slug]]'); echo "$out"
expect '["pinboard",["overview","collections","recipes"]]' "$out"

show "slop app docs kb1 recipes -o json | jq -r '.page.content' | head -3"
out=$(slop app docs kb1 recipes -o json | jq -r '.page.content'); echo "$out" | head -3
expect "Each recipe below is a complete command line" "$out"

show "slop app docs kb1 --search 'csv export' -o json | jq -c '.pages[] | {slug, lines}'"
out=$(slop app docs kb1 --search 'csv export' -o json | jq -c '.pages[] | {slug, lines}'); echo "$out"
expect '"slug":"recipes"' "$out"

show "MCP: initialize instructions, tools/list has app_docs, tools/call app_docs {store: kb1, slug: overview}"
token=$(jq -r --arg s "$SLOP_SERVER" '.servers[$s].token' "$SLOP_CREDENTIALS")
mcp() { curl -s -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' --data "$1" "$SLOP_SERVER/mcp"; }
out=$(mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' | jq -r '.result.instructions'); echo "$out"
expect "app_docs {store} lists the help pages" "$out"
out=$(mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq -r '.result.tools[] | select(.name == "app_docs") | .name'); echo "$out"
expect "app_docs" "$out"
out=$(mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"app_docs","arguments":{"store":"kb1","slug":"overview"}}}' | jq -r '.result.structuredContent.page.title'); echo "$out"
expect "Pinboard from the command line" "$out"
unset token

show "a page with a typo, then slop push      # refused, nothing sent"
cp -r "$app" "$work/pinboard-bad"
printf -- '---\nSlug: overview\nTitle: Again\nComands: [clip]\n---\nx\n' > "$work/pinboard-bad/docs/zz-bad.md"
before=$(slop app docs kb1 -o json | jq .snapshot)
out=$(slop push "$work/pinboard-bad" --store pinboard -m bad 2>&1); rc=$?; echo "$out"; echo "exit $rc"
expect "app.json's slop.docs: 1 help page does not load:" "$out"; expect 'docs/zz-bad.md: line 4: unknown key "Comands"' "$out"
expect "Nothing was pushed." "$out"; [ "$rc" -ne 0 ] || fail "push succeeded"
after=$(slop app docs kb1 -o json | jq .snapshot); [ "$before" = "$after" ] || fail "snapshot moved: $before -> $after"; echo "ok: still at snapshot $after"

show "slop alias add pbdev <that folder> --app pinboard; slop pbdev Kitchen help      # a folder alias reads the pages from disk"
slop alias add pbdev "$work/pinboard-bad" --app pinboard >/dev/null 2>&1
out=$(slop pbdev kb1 help 2>&1); echo "$out" | head -4; echo "…"; echo "$out" | grep '^help:'
expect 'help: docs/zz-bad.md: line 4: unknown key "Comands"' "$out"; expect "  overview " "$out"

show "slop alias add pbpin store:kb1; slop pbpin kb1 help collections | head -1      # a pinned copy holds the pages"
slop alias add pbpin store:kb1 >/dev/null 2>&1
out=$(slop pbpin kb1 help collections 2>&1); echo "$out" | head -1
expect "# Collections and queries" "$out"

show "an app with pages and no verbs: slop on n1 help; slop on n1 anything"
mkdir -p "$work/notes/docs"
echo '{"title": "Notes", "slop": {"docs": ["docs/*.md"]}}' > "$work/notes/app.json"
echo '<p>notes</p>' > "$work/notes/index.html"
printf -- '---\nSlug: start\nTitle: Start here\nShort: How to use Notes from the command line.\n---\nRun slop call <store> add to add a note.\n' > "$work/notes/docs/start.md"
slop store show notes >/dev/null 2>&1 || slop store new notes >/dev/null
slop push "$work/notes" --store notes -m notes >/dev/null
slop store show n1 >/dev/null 2>&1 || slop store new n1 --app notes >/dev/null
out=$(slop on n1 help 2>&1); echo "$out"; expect "start  Start here" "$out"
out=$(slop on n1 list 2>&1); echo "$out"; expect "its help pages: slop on n1 help" "$out"

show "cache upgrade: slop-base caches kb1's verbs (no pages, old format); the new slop lists the pages"
up=$test/xdg-upgrade; rm -rf "$up"; mkdir -p "$up"
XDG_CONFIG_HOME=$up "$base" on kb1 board describe >/dev/null 2>&1
ls "$up/slop/verbs/"*/apps/
out=$(XDG_CONFIG_HOME=$up "$SLOP_BIN" on kb1 help 2>&1); echo "$out" | head -4
expect "  overview " "$out"

echo; echo "ALL CHECKS PASSED"
