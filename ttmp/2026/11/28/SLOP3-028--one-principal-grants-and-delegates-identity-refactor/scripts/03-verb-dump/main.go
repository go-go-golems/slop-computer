package main

import (
	"fmt"

	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/commands"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

func main() {
	t := verbs.NewTable()
	commands.Install(t, nil)
	counts := map[authz.Action]int{}
	for _, v := range t.All() {
		counts[v.Action]++
		spec, _ := authz.Of(v.Action)
		if !spec.Store || v.StoreArg == "-" {
			continue
		}
		sa := v.StoreArg
		if sa == "" {
			sa = "store"
		}
		req, found := false, false
		for _, a := range v.Args {
			if a.Name == sa {
				found, req = true, a.Required
			}
		}
		if !found || !req {
			fmt.Printf("OPTIONAL-STORE-ARG %s storeArg=%s found=%v required=%v\n", v.Name, sa, found, req)
		}
	}
	for a, n := range counts {
		fmt.Printf("COUNT %s %d\n", a, n)
	}
}
