#!/usr/bin/env bash
# SLOP3-028 slice C2: undo each fix once and show the test that catches it.
# Run from the worktree root; each mutated file is copied first and put
# back after its test (a `git checkout` would restore the index, which is
# not the tree under test unless everything is staged).
set -u
run() { # file, python replacement (old, new), package, test
  cp "$1" "$1.orig"
  python3 - "$1" "$2" "$3" <<'PY'
import sys
p, old, new = sys.argv[1:4]
s = open(p).read()
assert old in s, (p, old)
open(p, 'w').write(s.replace(old, new, 1))
PY
  echo "== $5"
  GOWORK=off go test -tags sqlite_fts5 -count=1 "$4" -run "$6" 2>&1 | grep -E -- '--- FAIL|_test.go:[0-9]+:|^ok|^FAIL' | head -4
  mv "$1.orig" "$1"
}
run pkg/actor/modules.go 'if self {
		p = a.Self()
	}' 'if self {
		return a.Self()
	}' ./pkg/host "{as: 'self'} not capped by the binding" TestSelfCallCappedByBinding
run pkg/actor/manager.go 'eff := access.EffectRead' 'eff := access.EffectWrite' ./pkg/host "actor turns write whatever the event's limits" 'TestActorCallAsReadOnly'
run pkg/store/turn.go 'if !pm.For(s.ID) {' 'if false {' ./pkg/store "the store takes any permit" TestDoNeedsAPermitForItself
run pkg/access/allowed.go '	case p.Nobody():
		return deny' '	case false:
		return deny' ./pkg/host "the gate lets nobody through" TestZeroPrincipalIsNobody
# Nobody holds nothing twice over: its audience is none (a ceiling of
# none) and level returns early. Each alone keeps the test green, so both
# go at once.
cp pkg/access/check.go pkg/access/check.go.orig
python3 - <<'PY'
p = 'pkg/access/check.go'
s = open(p).read()
for old in ['\tif p.Nobody() {\n\t\treturn AudNone\n\t}', '\tif p.Nobody() {\n\t\td.Trace = append(d.Trace, "nobody (no credential) holds nothing")\n\t\treturn d\n\t}']:
    assert old in s, old
    s = s.replace(old, '', 1)
open(p, 'w').write(s)
PY
echo "== nobody's audience is a guest's and its level is computed (holds @guest grants)"
GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/host -run TestZeroPrincipalIsNobody 2>&1 | grep -E -- '--- FAIL|_test.go:[0-9]+:|^ok|^FAIL' | head -4
mv pkg/access/check.go.orig pkg/access/check.go
run pkg/identity/as.go 'lim.Effects, lim.CanDelegate = access.EffectRead, false' 'lim.Effects, lim.CanDelegate = access.EffectWrite, false' ./pkg/identity "As is not read-only" TestAs
run pkg/identity/as.go 'admin.Kind() != access.SubjectPerson || !admin.IsAdmin()' 'admin.Kind() != access.SubjectPerson' ./pkg/host "As for anyone" TestActorCallAs$
# A revoked delegate is refused twice (Resume's chain check, and Level's
# ceiling), so the mutation rebuilds the person instead, which only code
# inside identity can still write.
run pkg/identity/refs.go '	return d.Resume(ctx, ref)' '	_ = ref
	return d.personAs(ctx, sr.Subject, "")' ./pkg/host "a preview rebuilds its person from the row (inside identity)" TestPreviewResumesItsCredential
