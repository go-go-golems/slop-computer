#!/bin/bash
# run-codex-round.sh LETTER ROUND POLICY: a policy round (ROUND = 3, …) for baseline cell LETTER's
# configuration (same model, effort, task order, base and task briefs).
# The only change: developer_instructions = POLICY (a file in BRIEFS), then
# the baseline's common.md.tmpl. Worktree slop3-035-r<ROUND>-<l>, branch
# design/slop3-035-r<ROUND>-<l>, tickets SLOP3-033-<L><ROUND>, logs in
# $RUNS/<L><ROUND>/. A copy of run-codex-policy.sh, which was still running
# for the round-2 cells when this was written.
set -u
L=$1; ROUND=$2; POLICY=$3; : "${RUNS:?}" "${WTROOT:?}" "${BRIEFS:?}" "${KEY:?}" "${REPO:?}"
k() { node -e 'const k=require(process.argv[1]).key[process.argv[2]]; const v=process.argv[3].split(".").reduce((o,p)=>o[p],k); console.log(Array.isArray(v)?v.join(" "):v)' "$KEY" "$L" "$1"; }
MODEL=$(k model); EFFORT=$(k effort); ORDER=($(k order))
l=$(echo "$L" | tr A-Z a-z); T=${L}${ROUND}; W=$WTROOT/slop3-035-r${ROUND}-$l; R=$RUNS/$T; mkdir -p "$R"
[ -d "$W" ] || git -C "$REPO" worktree add -q -b "design/slop3-035-r${ROUND}-$l" "$W" 4e65125
export GOCACHE=/tmp/slop3-035-gocache-r${ROUND}-$l
DEV="$(cat "$BRIEFS/$POLICY")

$(sed -e "s|@L@|$T|g" -e "s|@WT@|$W|g" "$BRIEFS/common.md.tmpl")"
printf '%s' "$DEV" > "$R/developer-instructions.md"
DEVJ=$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$DEV")
n=0; sid=""
for task in "${ORDER[@]}"; do
  n=$((n+1)); log=$R/turn-$n-$task.log; msg=$(sed "s|@L@|$T|g" "$BRIEFS/$task.md.tmpl")
  echo "$(date -u +%FT%TZ) turn $n ($task) starts: $MODEL $EFFORT (round $ROUND: $POLICY)" >> "$R/exits.txt"
  if [ -z "$sid" ]; then
    ( cd "$W" && timeout 7200 codex exec -m "$MODEL" -c model_reasoning_effort="$EFFORT" -c "developer_instructions=$DEVJ" \
        -s workspace-write --add-dir "$REPO/.git" -o "$R/turn-$n-$task.last-message.md" "$msg" < /dev/null > "$log" 2>&1 )
    rc=$?; sid=$(grep -m1 "session id:" "$log" | awk '{print $3}')
  else
    ( cd "$W" && timeout 7200 codex exec resume -m "$MODEL" -c model_reasoning_effort="$EFFORT" -c "developer_instructions=$DEVJ" \
        -c sandbox_mode=\"workspace-write\" -c "sandbox_workspace_write.writable_roots=[\"$REPO/.git\"]" \
        -o "$R/turn-$n-$task.last-message.md" "$sid" "$msg" < /dev/null > "$log" 2>&1 )
    rc=$?
  fi
  echo "$(date -u +%FT%TZ) turn $n ($task) exit $rc session $sid commits $(git -C "$W" rev-list --count 4e65125..HEAD) dirty $(git -C "$W" status --porcelain | wc -l)" >> "$R/exits.txt"
done
echo "$(date -u +%FT%TZ) done" >> "$R/exits.txt"
