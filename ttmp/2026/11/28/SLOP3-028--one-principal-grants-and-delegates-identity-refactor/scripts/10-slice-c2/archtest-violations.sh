#!/usr/bin/env bash
# SLOP3-028 slice C2: show that internal/archtest's root rules fail on a
# violation. Run from the worktree root; it adds two temporary files, runs
# the architecture tests, and removes them.
set -u
root=${1:-.}
cd "$root"
cat > pkg/commands/zz_violation.go <<'GO'
package commands

import (
	"reflect"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
)

// A rebuild by the back door: minters, a Checker over a made-up
// directory, the test helper, and reflect beside a principal.
func zzViolation() access.Principal {
	cred, _, _ := access.NewMinters()
	var m access.Minter = cred
	_ = &access.Checker{}
	_ = reflect.TypeOf(m)
	return accesstest.Anonymous()
}
GO
cat > pkg/doors/web/zz_violation.go <<'GO'
package web

import (
	"reflect"

	"github.com/go-go-golems/slop-computer/pkg/access"
)

func zzPeek(p access.Principal) int { return reflect.ValueOf(p).NumField() }
GO
GOWORK=off go test -count=1 ./internal/archtest/ 2>&1
status=$?
rm -f pkg/commands/zz_violation.go pkg/doors/web/zz_violation.go
echo "exit $status (want non-zero); after removing the files:"
GOWORK=off go test -count=1 ./internal/archtest/ 2>&1
