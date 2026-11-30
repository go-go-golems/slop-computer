# setup/lib.sh: sourced by the scenario setups (setup/<scenario>.sh) and the
# checkers. run.mjs gives: SLOP, PORT, RUN, WORK, SETUP, REPO (the slop
# checkout with apps/grove), SLOP_SERVER, SLOP_CREDENTIALS/XDG_CONFIG_HOME
# (the admin), MEMBER_CREDS/MEMBER_XDG (the person, a member), PERSON_EMAIL.
# Secrets made here go to $RUN/secrets/ (runs/ is not committed), never to stdout.
set -euo pipefail
A() { "$SLOP" "$@"; }                                                   # the admin
M() { SLOP_CREDENTIALS=$MEMBER_CREDS XDG_CONFIG_HOME=$MEMBER_XDG "$SLOP" "$@"; }   # the person
# T SECRETFILE args…: slop as the delegate whose secret is in SECRETFILE
T() { local f=$1; shift; SLOP_TOKEN=$(cat "$f") SLOP_CREDENTIALS=$RUN/host/none.json XDG_CONFIG_HOME=$RUN/host/tconfig "$SLOP" "$@"; }
mkdir -p "$RUN/secrets" "$RUN/host/tconfig"; chmod 700 "$RUN/secrets"
# j EXPR: python over the JSON on stdin (lists of one are unwrapped as d)
j() { python3 -c 'import json,sys
d=json.load(sys.stdin); d=d[0] if isinstance(d,list) and len(d)==1 else d
print(eval(sys.argv[1]))' "$1"; }
# grove_app: the Grove app in store grove, pairing allowed for members (the admin, once)
grove_app() {
  A store new grove > /dev/null
  A push "$REPO/apps/grove" --store grove -m "persona round g-1" > /dev/null
  A policy set grove agents @member on > /dev/null
}
# lab ID BACKLOG ROOT: a lab the person owns, with BACKLOG imported
lab() {
  M store new "$1" --app grove --type grove > /dev/null
  M on "$1" lab import-backlog --text "$(cat "$2")" --root "$3" --apply -o json > "$RUN/import-$1.json"
}
# mint NAME [SECRETFILE-of-parent|-] args…: a delegate; its secret to $RUN/secrets/NAME, its id on stdout
mint() {
  local name=$1 parent=$2; shift 2
  local out
  if [ "$parent" = - ]; then out=$(M delegate new "$name" "$@" -o json); else out=$(T "$parent" delegate new "$name" "$@" -o json); fi
  (umask 077; printf '%s' "$out" | j 'd["secret"]' > "$RUN/secrets/$name")
  printf '%s' "$out" | j 'd["info"]["id"]'
}
# rid JSON-on-stdin: a record's id
rid() { j 'd["id"]'; }
