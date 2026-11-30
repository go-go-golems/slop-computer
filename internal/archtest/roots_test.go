package archtest

// SLOP3-028 §10.5, §13 ("roots are few"): the compiler keeps a principal
// from being rebuilt (access.Principal is opaque), and these checks keep
// the few places that may make one few. Each rule names who may, and why.

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

const accessPath = mod + "pkg/access"

// goPkg is what go list says of one package.
type goPkg struct {
	ImportPath, Dir                    string
	GoFiles, TestGoFiles, XTestGoFiles []string
	Imports, TestImports, XTestImports []string
}

func listPackages(t *testing.T) []goPkg {
	t.Helper()
	cmd := exec.Command("go", "list", "-tags", "sqlite_fts5", "-json", "./pkg/...", "./cmd/...", "./internal/...")
	cmd.Dir = "../.."
	cmd.Env = append(cmd.Environ(), "GOWORK=off")
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	var pkgs []goPkg
	dec := json.NewDecoder(strings.NewReader(string(out)))
	for dec.More() {
		var p goPkg
		if err := dec.Decode(&p); err != nil {
			t.Fatal(err)
		}
		pkgs = append(pkgs, p)
	}
	return pkgs
}

// use is one mention of an access identifier in a file.
type use struct {
	pkg, file string // the package (under the module) and the file's path from the repository
	name      string // the identifier after "access.": Minter, NewMinters, Checker, Principal
	test      bool   // a _test.go file
	lit       bool   // a composite literal or new() of it (a construction)
}

// accessUses parses every Go file of pkgs and lists its mentions of
// access.X, whatever name the file imports access under.
func accessUses(t *testing.T, pkgs []goPkg) []use {
	t.Helper()
	var out []use
	fset := token.NewFileSet()
	for _, p := range pkgs {
		rel := strings.TrimPrefix(p.ImportPath, mod)
		files := map[string]bool{}
		for _, f := range p.GoFiles {
			files[f] = false
		}
		for _, f := range append(append([]string{}, p.TestGoFiles...), p.XTestGoFiles...) {
			files[f] = true
		}
		for name, test := range files {
			f, err := parser.ParseFile(fset, filepath.Join(p.Dir, name), nil, parser.SkipObjectResolution)
			if err != nil {
				t.Fatal(err)
			}
			local := ""
			for _, imp := range f.Imports {
				if path, _ := strconv.Unquote(imp.Path.Value); path == accessPath {
					local = "access"
					if imp.Name != nil {
						local = imp.Name.Name
					}
				}
			}
			if local == "" {
				continue
			}
			file := filepath.Join(rel, name)
			sel := func(e ast.Expr) (string, bool) {
				s, ok := e.(*ast.SelectorExpr)
				if !ok {
					return "", false
				}
				x, ok := s.X.(*ast.Ident)
				return s.Sel.Name, ok && x.Name == local
			}
			ast.Inspect(f, func(n ast.Node) bool {
				switch n := n.(type) {
				case *ast.CompositeLit:
					if id, ok := sel(n.Type); ok {
						out = append(out, use{rel, file, id, test, true})
					}
				case *ast.CallExpr:
					if fn, ok := n.Fun.(*ast.Ident); ok && fn.Name == "new" && len(n.Args) == 1 {
						if id, ok := sel(n.Args[0]); ok {
							out = append(out, use{rel, file, id, test, true})
						}
					}
				case *ast.SelectorExpr:
					if id, ok := sel(n); ok {
						out = append(out, use{rel, file, id, test, false})
					}
				}
				return true
			})
		}
	}
	return out
}

func inAny(pkg string, roots ...string) bool { return under(pkg, roots) }

func TestRootsAreFew(t *testing.T) {
	pkgs := listPackages(t)
	uses := accessUses(t, pkgs)
	var bad []string
	for _, u := range uses {
		switch {
		// Only the host makes minters, once per server; the test helper
		// makes them for tests.
		case u.name == "NewMinters" && !inAny(u.pkg, "pkg/host", "pkg/access/accesstest", "pkg/access"):
			bad = append(bad, u.file+": calls access.NewMinters (only pkg/host makes minters)")
		// The type Minter appears only where roots are made: identity
		// (credentials), the actor runtime (Self), the kernel (system),
		// the host that hands them out, and access itself. Test files and
		// the test helper are exempt.
		case u.name == "Minter" && !u.test && !inAny(u.pkg, "pkg/identity", "pkg/actor", "pkg/kernel", "pkg/host", "pkg/access"):
			bad = append(bad, u.file+": names access.Minter (only identity, the actor runtime, the kernel and the host hold one)")
		// A Checker made with any other Directory would decide permits
		// for stores that directory makes up: only the kernel makes the
		// server's.
		case u.name == "Checker" && u.lit && !u.test && !inAny(u.pkg, "pkg/kernel", "pkg/access"):
			bad = append(bad, u.file+": makes an access.Checker (only the kernel makes one)")
		}
	}
	// The test helper is for tests only.
	for _, p := range pkgs {
		for _, imp := range p.Imports {
			if imp == accessPath+"/accesstest" {
				bad = append(bad, strings.TrimPrefix(p.ImportPath, mod)+": a non-test file imports pkg/access/accesstest")
			}
		}
	}
	sort.Strings(bad)
	for _, b := range bad {
		t.Error(b)
	}
}

// escapes are the packages whose non-test files import unsafe or reflect
// and also use access.Principal: Go's escape hatches can read and write
// unexported fields, so each such package must be listed here with why it
// needs one (SLOP3-028 §10.6). The list only shrinks: an entry that no
// longer applies fails too.
var escapes = map[string]string{
	"pkg/verbs": "reflect derives a typed verb's JSON Schema, arguments and TypeScript from its Go input and output types (def.go, typescript.go); it never reflects on a principal",
	"pkg/actor": "reflect decodes a module's configuration into its declared type and checks its keys (catalog.go); no principal",
}

func TestNoEscapeHatchesNearPrincipals(t *testing.T) {
	pkgs := listPackages(t)
	usesPrincipal := map[string]bool{}
	for _, u := range accessUses(t, pkgs) {
		if !u.test && u.name == "Principal" {
			usesPrincipal[u.pkg] = true
		}
	}
	found := map[string]bool{}
	for _, p := range pkgs {
		rel := strings.TrimPrefix(p.ImportPath, mod)
		if rel == "pkg/access" || !usesPrincipal[rel] {
			continue
		}
		for _, imp := range p.Imports {
			if imp == "unsafe" || imp == "reflect" {
				found[rel] = true
			}
		}
	}
	for pkg := range found {
		if escapes[pkg] == "" {
			t.Errorf("%s imports unsafe or reflect and uses access.Principal: list it in escapes with the reason, or drop the import", pkg)
		}
	}
	for pkg := range escapes {
		if !found[pkg] {
			t.Errorf("%s is listed in escapes but no longer imports unsafe or reflect beside access.Principal: remove it", pkg)
		}
	}
}
