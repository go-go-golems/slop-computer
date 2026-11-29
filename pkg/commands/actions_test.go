package commands

import (
	"context"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Every verb declares what it does, so its access floor is in one table
// and Call checks it before Run.
func TestEveryVerbDeclaresAnAction(t *testing.T) {
	counts := map[authz.Action]int{}
	member := accesstest.Person(sysdb.Person{ID: "usr_m", Kind: "user", Role: sysdb.RoleMember}, "")
	for _, v := range listed().All() {
		spec, ok := authz.Of(v.Action)
		if !ok {
			t.Errorf("%s declares no action (%q)", v.Name, v.Action)
			continue
		}
		counts[v.Action]++
		if spec.Admin && listed().Callable(context.Background(), member, v) {
			t.Errorf("%s: %s is for admins, yet a member may call it", v.Name, v.Action)
		}
		switch {
		case !spec.Store && v.StoreArg != "":
			t.Errorf("%s: %s is on no store, yet names a store argument", v.Name, v.Action)
		case spec.Store && v.StoreArg != "-":
			arg := v.StoreArg
			if arg == "" {
				arg = "store"
			}
			found := false
			for _, a := range v.Args {
				found = found || a.Name == arg
			}
			if !found {
				t.Errorf("%s: %s is on the store in %q, which is not an argument", v.Name, v.Action, arg)
			}
		}
	}
	t.Logf("verbs by action: %v", counts)
}
