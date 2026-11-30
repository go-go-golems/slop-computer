#!/usr/bin/env bash
# SLOP3-028: count the places where authority is built or changed by hand,
# outside the access package's own methods. Run from a slop-computer checkout.
# Usage: scripts/04-authority-sites/count.sh <repo-root>
set -uo pipefail
cd "${1:-.}"
g() { grep -rnE "$1" --include='*.go' pkg | grep -v '_test.go'; }
section() { # title, then the matching lines, then their count
  local title=$1; shift
  local out; out=$("$@")
  echo "== $title: $(printf '%s\n' "$out" | grep -c .)"
  printf '%s\n' "$out" | cut -c1-140
}
section "PersonAs/PersonPrincipal calls (not their definitions)" \
  bash -c "$(declare -f g); g '(PersonAs|PersonPrincipal)\(' | grep -v 'func '"
section "access.Principal{...} literals" \
  bash -c "$(declare -f g); g 'access\.Principal\{'"
section "assignments to Kind/Scopes/TokenID/Via/Trusted on an existing principal" \
  bash -c "$(declare -f g); g '\b(p|inner)\.(Kind|Scopes|Via|Trusted|TokenID)( *,| *=[^=])' | grep -vE 'row\.Scan|WhoamiOut|slices\.Contains|v\.TokenID'"
section "store.Who{...} literals" \
  bash -c "$(declare -f g); g 'store\.Who\{|[^a-zA-Z.]Who\{'"
