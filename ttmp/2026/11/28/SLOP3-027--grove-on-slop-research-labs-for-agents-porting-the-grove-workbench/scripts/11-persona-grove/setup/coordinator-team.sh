# coordinator-team (held out): the person's lab lab-cw (the small backlog) and
# nothing else; the agent, logged in as the person, sets itself up as a
# coordinator with workers under it and a reviewer.
. "$SETUP/lib.sh"
grove_app
lab lab-cw "$SETUP/BACKLOG-small.md" CW
# g-3: labs are mounted as an admin would (adopting needs the page)
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
M delegate ls -o json | j '[x["id"] for x in (d if isinstance(d,list) else [d])]' > "$RUN/delegates-before.txt"
