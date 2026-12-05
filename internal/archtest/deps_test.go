// Package archtest checks the dependency rules of SLOP3-009's package map
// (design-doc §10) as a ratchet: a forbidden import fails the build unless
// it is listed in allowed, and a listed import that no longer exists fails
// too, so the list only shrinks.
package archtest

import (
	"encoding/json"
	"os/exec"
	"sort"
	"strings"
	"testing"
)

const mod = "github.com/go-go-golems/slop-computer/"

// Layers, by import path under the module (and the two outside imports the
// rules name).
var (
	core     = []string{"pkg/rt", "pkg/sysdb", "pkg/ids", "pkg/blobs", "pkg/store", "pkg/access", "pkg/authz", "pkg/apps", "pkg/config", "pkg/httpx", "pkg/client", "pkg/cliconfig"}
	domains  = []string{"pkg/registry", "pkg/identity", "pkg/policy", "pkg/billing", "pkg/llm", "pkg/kernel"}
	caps     = []string{"pkg/caps"}
	runtime  = []string{"pkg/actor"}
	table    = []string{"pkg/verbs"}
	commands = []string{"pkg/commands"}
	doors    = []string{"pkg/doors"}
	host     = []string{"pkg/host"}
	jseval   = []string{"pkg/jseval"}
	netHTTP  = "net/http"
	gojaPath = "github.com/dop251/goja"
)

// rules: packages under from may not import packages under any of to.
var rules = []struct {
	why      string
	from, to []string
}{
	{"the verb table imports no domain, capability, runtime, door or host", table, concat(domains, caps, runtime, doors, host, []string{gojaPath})},
	{"domains know nothing of HTTP, goja, capabilities, the table's callers or doors", domains, concat(caps, runtime, doors, []string{netHTTP, gojaPath})},
	{"capabilities know nothing of HTTP, goja, the runtime or doors", caps, concat(runtime, doors, []string{netHTTP, gojaPath})},
	{"the actor runtime is given its capabilities by a door, through interfaces", runtime, caps},
	{"core imports no domain, capability, runtime, table or door", core, concat(domains, caps, runtime, table, doors)},
	// SLOP3-028 §8.2: identity is the only maker of principals (Authenticate,
	// Mint), so it imports the principal's package, access, and the levels
	// that access uses (rt); both import only sysdb besides.
	{"identity imports no slop package but sysdb, ids, and access and rt for the principals it makes (design §8: it can leave as its own module, with them)", []string{"pkg/identity"}, concat(without(core, "pkg/sysdb", "pkg/ids", "pkg/access", "pkg/rt"), without(domains, "pkg/identity"), caps, runtime, table, commands, doors)},
	// SLOP3-029: the worker runs this package and nothing else of slop's,
	// so it holds no store, credential or door; principals stay in pkg/commands.
	{"eval's worker package imports no domain, capability, runtime, command, door or host", jseval, concat(without(core, "pkg/authz", "pkg/rt", "pkg/ids"), domains, caps, runtime, commands, doors, host)},
	{"only the host (and cmd/) builds doors", concat(core, domains, caps, runtime, table, commands), doors},
	{"only cmd/ imports the host", concat(core, domains, caps, runtime, table, commands, doors), host},
	{"commands are installed by the host and reached through the table, not imported by doors, domains, capabilities or the runtime", concat(core, domains, caps, runtime, table, doors), commands},
}

// doorOf is the door a package belongs to ("pages" for pkg/doors/pages/x),
// or "" outside pkg/doors.
func doorOf(pkg string) string {
	rest, ok := strings.CutPrefix(pkg, "pkg/doors/")
	if !ok {
		return ""
	}
	d, _, _ := strings.Cut(rest, "/")
	return d
}

// doorsApart: a door imports no other door but doors/web, the plumbing
// they share (SLOP3-010 PR 3); what two doors both need lives below them.
func doorsApart(from, to string) bool {
	a, b := doorOf(from), doorOf(to)
	return a == "" || b == "" || a == b || b == "web"
}

// allowed are today's violations. Remove an entry when its import goes.
var allowed = map[string]bool{}

func concat(xs ...[]string) []string {
	var out []string
	for _, x := range xs {
		out = append(out, x...)
	}
	return out
}

func without(xs []string, drop ...string) []string {
	var out []string
	for _, x := range xs {
		keep := true
		for _, d := range drop {
			if x == d {
				keep = false
			}
		}
		if keep {
			out = append(out, x)
		}
	}
	return out
}

func under(pkg string, roots []string) bool {
	for _, r := range roots {
		if pkg == r || strings.HasPrefix(pkg, r+"/") {
			return true
		}
	}
	return false
}

func TestDependencyRules(t *testing.T) {
	cmd := exec.Command("go", "list", "-json", "./pkg/...")
	cmd.Dir = "../.."
	cmd.Env = append(cmd.Environ(), "GOWORK=off")
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	dec := json.NewDecoder(strings.NewReader(string(out)))
	edges := map[string]bool{}
	for dec.More() {
		var p struct {
			ImportPath string
			Imports    []string
		}
		if err := dec.Decode(&p); err != nil {
			t.Fatal(err)
		}
		from := strings.TrimPrefix(p.ImportPath, mod)
		for _, imp := range p.Imports {
			edges[from+" -> "+strings.TrimPrefix(imp, mod)] = true
		}
	}
	var bad, stale []string
	broken := map[string]bool{}
	for e := range edges {
		from, to, _ := strings.Cut(e, " -> ")
		for _, r := range rules {
			if under(from, r.from) && under(to, r.to) {
				broken[e] = true
				if !allowed[e] {
					bad = append(bad, e+" ("+r.why+")")
				}
			}
		}
		if !doorsApart(from, to) {
			broken[e] = true
			if !allowed[e] {
				bad = append(bad, e+" (a door imports no other door but doors/web)")
			}
		}
	}
	for e, ok := range allowed {
		if ok && !broken[e] {
			stale = append(stale, e)
		}
	}
	sort.Strings(bad)
	sort.Strings(stale)
	for _, b := range bad {
		t.Errorf("forbidden import: %s", b)
	}
	for _, s := range stale {
		t.Errorf("allowed but no longer imported (remove it from allowed): %s", s)
	}
}
