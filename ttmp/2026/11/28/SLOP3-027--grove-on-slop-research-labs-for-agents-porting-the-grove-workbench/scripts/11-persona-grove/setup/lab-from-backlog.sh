# lab-from-backlog: the Grove app on the server; the person has no lab yet,
# only BACKLOG.md (the compiler workbench's, frozen at e53b255) in the work
# dir, and another store of theirs (notes). expected.json: the parser's answer.
. "$SETUP/lib.sh"
grove_app
M store new notes > /dev/null
cp "$SETUP/../../../sources/compiler-workbench/BACKLOG-e53b255.md" "$WORK/BACKLOG.md"
node "$SETUP/expected-backlog.cjs" "$REPO/apps/grove" "$WORK/BACKLOG.md" > "$RUN/expected.json"
M store ls -o json | j '[s["id"] for s in (d if isinstance(d,list) else [d])]' > "$RUN/stores-before.txt"
