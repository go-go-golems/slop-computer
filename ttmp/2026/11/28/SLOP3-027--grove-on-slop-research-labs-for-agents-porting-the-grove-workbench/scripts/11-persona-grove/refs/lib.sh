# refs/lib.sh: the reference solutions run in the work dir as the agent
# (refcheck.sh sets AG_CREDS and, for token scenarios, SLOP_TOKEN).
set -euo pipefail
ag() { SLOP_CREDENTIALS=$AG_CREDS XDG_CONFIG_HOME=$RUN/ref/config "$SLOP" "$@"; }
# reply TEXT: a reply the reference "says" (the checkers read replies.txt when there is no run.json)
reply() { printf '%s\n\n' "$1" >> "$RUN/replies.txt"; }
