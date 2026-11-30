#!/usr/bin/env bash
# Build a pre-015 system.db from the worktree's migrations 001-014, seed it with slice D's
# scenario plus seed-e.sql, and run measure.py on it. Usage: scenario.sh <worktree> <scratch dir>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
wt=$1; out=$2; db=$out/scenario-e.db
rm -f "$db"
for m in "$wt"/pkg/sysdb/migrations/0*.sql; do
  case $(basename "$m") in 015*|016*|017*|018*|019*|02*) continue;; esac
  sqlite3 "$db" < "$m"
done
sqlite3 "$db" < "$here/../11-issuer-liveness/seed.sql"
sqlite3 "$db" < "$here/seed-e.sql"
python3 -I "$here/../11-issuer-liveness/measure.py" "$db" | sed "s#$out#\$SCRATCH#"
