#!/usr/bin/env bash
# Mutation checks for SLOP3-028 slice C1's regression tests: each line
# breaks one fix and runs the test that must catch it, then restores the
# file. Run from the worktree root (task/slop3-028-one-principal, 0dc0d04).
set -u
tmp=$(mktemp)
mut() { # file old new test
  cp "$1" "$tmp"
  python3 -c 'import sys; p,o,n=sys.argv[1:4]; s=open(p).read(); assert o in s, o; open(p,"w").write(s.replace(o,n,1))' "$1" "$2" "$3"
  echo "== $4"
  GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/host -run "$4" 2>&1 | grep -E 'FAIL:|one_principal_test|^ok' | cut -c1-250 | head -4
  cp "$tmp" "$1"
}
mut pkg/doors/actors/modules.go 'p.Trusted = p.Subject.Store() == a.Store().ID' 'p.Trusted = true' TestStoreCallDoesNotLendTheCalleeTrust
mut pkg/actor/modules.go 'User: vis.ID, Cred: a.Principal(),' 'User: vis.ID,' TestStoreReadsOtherStoresAsItself
mut pkg/actor/modules.go 'if !access.EffectWrite.Within(me.Limits().Effects) {' 'if false {' TestReadOnlyDelegateWritesNothing
mut pkg/doors/pages/views.go 'errors.Is(err, identity.ErrUnauthenticated) {' 'false && errors.Is(err, identity.ErrUnauthenticated) {' TestViewsEndWithTheirSession
mut pkg/doors/pages/actors.go 'return p.Via("page"), nil' 'p, _ = s.Web.PersonAs(ctx, c.Subject, "page"); return p, nil' TestDelegateViewKeepsItsLimits
rm -f "$tmp"
