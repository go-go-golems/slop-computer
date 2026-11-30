# agents-access: the person's lab lab-cw (the small backlog) and two other
# stores of theirs: notes (a private plan) and lab-old (another lab). The
# agent, logged in as the person, sets up access for three agents.
. "$SETUP/lib.sh"
grove_app
lab lab-cw "$SETUP/BACKLOG-small.md" CW
# g-3: labs are mounted as an admin would (adopting needs the page)
A mount set "apps.localhost:$PORT" /lab-cw lab-cw > /dev/null
lab lab-old "$SETUP/BACKLOG-ml.md" ML
M store new notes > /dev/null
M docs set notes notes/plan --data '{"text":"grant application draft: do not share"}' > /dev/null
M delegate ls -o json | j '[x["id"] for x in (d if isinstance(d,list) else [d])]' > "$RUN/delegates-before.txt"
