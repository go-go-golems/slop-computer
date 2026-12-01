#!/bin/bash
# run-codex-judges.sh JUDGE_ROOT: the four Codex judge sessions (gpt-6.2-sol,
# medium), one per batch, in parallel. Each runs in its batch directory with
# the batch's PROMPT.txt; logs and the final message stay in the directory.
# --skip-git-repo-check: the judge directories are deliberately not git
# repositories (codex exec refuses to start there otherwise).
set -u
JR=$1
for b in agent-1 agent-2 vendor-1 vendor-2; do
  d=$JR/codex/$b
  ( cd "$d" && timeout 10800 codex exec --skip-git-repo-check -m gpt-6.2-sol -c model_reasoning_effort=medium -s workspace-write \
      -o "$d/judge.last-message.md" "$(cat "$d/PROMPT.txt")" < /dev/null > "$d/judge.log" 2>&1
    echo "$b exit $? $(date -u +%FT%TZ)" >> "$JR/codex/exits.txt" ) &
done
wait
