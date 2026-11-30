#!/usr/bin/env bash
# SLOP3-028 slice F: a local server built from the worktree, for the browser check of the
# People and agents page (/agents) and Grove's Pair an agent dialog.
# usage: serve.sh <slop worktree> <scratch dir> [port]
# Then open http://slop.localhost:<port>/agents and sign in (local sign-in). The data is
# seeded from the page itself (seed.js, run in the signed-in page), so no secret is printed.
set -euo pipefail
repo=$1; S=$2; port=${3:-18498}; mkdir -p "$S"
(cd "$repo" && GOWORK=off go build -buildvcs=false -tags sqlite_fts5 -o "$S/slop" ./cmd/slop)
rm -rf "$S/data"
exec "$S/slop" serve --local --llm fake --data "$S/data" --listen 127.0.0.1:$port --admin-email admin@example.com
