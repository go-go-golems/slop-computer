package host

import (
	"context"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// The floor holds even for a verb whose Run checks nothing: Call opens the
// declared store at the declared level first.
func TestCallChecksTheFloor(t *testing.T) {
	h := newHarness(t)
	h.srv.Verbs.Register(&verbs.Verb{Name: "test.forgetful", Action: authz.StoreAdmin,
		Args: []verbs.Arg{{Name: "store", Type: "string", Pos: 1}},
		Run:  func(context.Context, access.Principal, verbs.Args) (any, error) { return "ran", nil }})
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "vault"})
	mia := h.tokenFor("mia@example.com", "read", "write")
	h.fail(mia, "test.forgetful", map[string]any{"store": "vault"}, "not_found")
	h.call(admin, "grant.set", map[string]any{"store": "vault", "subject": "@member", "level": "interact"})
	h.fail(mia, "test.forgetful", map[string]any{"store": "vault"}, "permission_denied")
	if out := h.call(admin, "test.forgetful", map[string]any{"store": "vault"}); out != "ran" {
		t.Fatalf("an admin: %v", out)
	}
}

// explain.can answers for an action with the same floor the dispatchers use.
func TestExplainAction(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "plain"})
	h.call(admin, "grant.set", map[string]any{"store": "plain", "subject": "@member", "level": "interact"})
	mia := h.tokenFor("mia@example.com", "read", "write")
	ask := func(token, act string) map[string]any {
		return h.call(token, "explain.can", map[string]any{"store": "plain", "action": act}).(map[string]any)
	}
	if out := ask(mia, "doc.write"); out["ok"] != true {
		t.Fatalf("a member's doc.write: %v", out)
	}
	if out := ask(mia, "store.admin"); out["ok"] != false || out["code"] != "permission_denied" {
		t.Fatalf("a member's store.admin: %v", out)
	}
	if out := ask(admin, "code.push"); out["ok"] != true {
		t.Fatalf("an admin's code.push: %v", out)
	}
}

// Admin power needs an admin token: without the admin scope an admin's
// token acts as a member (no admin-only verbs, no admin level on others'
// stores, no app code). The scope is the token's ceiling on the role.
func TestAdminPowerNeedsTheAdminScope(t *testing.T) {
	h := newHarness(t)
	full := h.tokenFor("admin@example.com", "read", "write", "admin")
	read := h.tokenFor("admin@example.com", "read")
	write := h.tokenFor("admin@example.com", "read", "write")
	mia := h.tokenFor("mia@example.com", "read", "write")
	h.call(mia, "store.new", map[string]any{"id": "mias"})
	h.call(full, "store.new", map[string]any{"id": "app"})

	for _, tok := range []string{read, write} {
		h.fail(tok, "people.ls", map[string]any{}, "permission_denied")
		h.fail(tok, "secret.ls", map[string]any{}, "permission_denied")
		h.fail(tok, "log.system", map[string]any{}, "permission_denied")
		h.fail(tok, "grant.ls", map[string]any{"store": "mias"}, "not_found") // no admin level on a stranger's store
	}
	h.fail(write, "mount.set", map[string]any{"host": h.cfg.Hosts.Live[0], "path": "/x", "store": "mias"}, "permission_denied")
	h.fail(write, "files.push", map[string]any{"store": "app", "ifAt": 0, "files": files(map[string]string{"app.json": `{"title":"A"}`, "index.html": "x"})}, "permission_denied")

	h.call(full, "people.ls", map[string]any{})
	h.call(full, "grant.ls", map[string]any{"store": "mias"})
	h.push(full, map[string]any{"store": "app", "files": files(map[string]string{"app.json": `{"title":"A"}`, "index.html": "x"})})
}

// A read token holds its person's levels and cannot change anything: an
// owner's read token exports the store and lists its grants, and every
// verb that writes refuses it.
func TestReadTokensReadAtTheirLevel(t *testing.T) {
	h := newHarness(t)
	mia := h.tokenFor("mia@example.com", "read", "write")
	ro := h.tokenFor("mia@example.com", "read")
	h.call(mia, "store.new", map[string]any{"id": "mine"})
	h.call(mia, "docs.set", map[string]any{"store": "mine", "path": "notes/a", "data": map[string]any{"n": 1}})
	h.call(ro, "store.export", map[string]any{"id": "mine"})
	h.call(ro, "grant.ls", map[string]any{"store": "mine"})
	h.call(ro, "docs.get", map[string]any{"store": "mine", "path": "notes/a"})
	for verb, args := range map[string]map[string]any{
		"docs.set":  {"store": "mine", "path": "notes/b", "data": map[string]any{"n": 2}},
		"grant.set": {"store": "mine", "subject": "@member", "level": "view"},
		"files.put": {"store": "mine", "path": "x.txt", "text": "x"},
		"store.rm":  {"id": "mine"},
	} {
		h.fail(ro, verb, args, "permission_denied")
	}
}

// explain.can --verb answers what the dispatcher does (SLOP3-028 §13): for
// a read token and a read-write token, every verb in the grid passes the
// gate exactly when explain.can says it would; a read token trying to
// write is refused by both, for the same reason.
func TestExplainVerbMatchesTheDispatcher(t *testing.T) {
	h := newHarness(t)
	rw := h.tokenFor("mia@example.com", "read", "write")
	ro := h.tokenFor("mia@example.com", "read")
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(rw, "store.new", map[string]any{"id": "mine"})
	h.call(rw, "docs.set", map[string]any{"store": "mine", "path": "notes/a", "data": map[string]any{"n": 1}})
	h.call(admin, "store.new", map[string]any{"id": "theirs"})
	grid := map[string]map[string]any{
		"docs.get":  {"store": "mine", "path": "notes/a"},
		"docs.set":  {"store": "mine", "path": "notes/b", "data": map[string]any{"n": 2}},
		"grant.ls":  {"store": "mine"},
		"grant.set": {"store": "mine", "subject": "@member", "level": "view"},
		"sql.query": {"store": "mine", "sql": "SELECT 1"},
		"files.ls":  {"store": "theirs"},
	}
	for _, tok := range []string{ro, rw} {
		for verb, args := range grid {
			store := args["store"]
			ex := h.call(tok, "explain.can", map[string]any{"store": store, "verb": verb}).(map[string]any)
			st, out := api(t, h, tok, verb, args)
			e, _ := out["error"].(map[string]any)
			gate := st == 200 || e == nil || (e["code"] != "permission_denied" && e["code"] != "not_found")
			if ex["ok"] != gate {
				t.Errorf("%s with %s: explain says %v, the call: %d %v\n%v", verb, store, ex["ok"], st, out, ex["trace"])
			}
			if !gate && ex["code"] != e["code"] {
				t.Errorf("%s: explain's code %v, the call's %v", verb, ex["code"], e["code"])
			}
		}
	}
	ex := h.call(ro, "explain.can", map[string]any{"store": "mine", "verb": "docs.set"}).(map[string]any)
	e := h.fail(ro, "docs.set", grid["docs.set"], "permission_denied")
	tr := ex["trace"].([]any)
	if ex["ok"] != false || tr[len(tr)-1] != e["message"] || !strings.Contains(e["message"].(string), "write scope") {
		t.Fatalf("a read token writing: explain %v, call %v", ex, e)
	}
	h.fail(ro, "explain.can", map[string]any{"store": "mine", "verb": "no.such"}, "invalid_argument")
}

// A read-only token may start a program (eval, app.verb), whose reads run
// and whose writes are refused step by step (SLOP3-028: Effect program).
func TestReadTokensRunProgramsOfReads(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "notes-app"})
	h.push(admin, map[string]any{"store": "notes-app", "files": files(map[string]string{
		"app.json":   `{"title": "Notes", "page": "index.html", "slop": {"verbs": {"alias": "nt", "include": ["verbs/*.js"]}}}`,
		"index.html": "<p>notes</p>",
		"verbs/note.js": `function show(path) { return require("slop").board().docs.get(path); }
__verb__("show", { parents: ["note"], short: "Read a note", fields: { path: { argument: true, help: "its path" } } });
function put(path) { return require("slop").board().docs.set(path, { n: 1 }); }
__verb__("put", { parents: ["note"], short: "Write a note", fields: { path: { argument: true, help: "its path" } } });`,
	})})
	rw := h.tokenFor("mia@example.com", "read", "write")
	ro := h.tokenFor("mia@example.com", "read")
	h.call(rw, "store.new", map[string]any{"id": "mine", "app": "notes-app"})
	h.call(rw, "docs.set", map[string]any{"store": "mine", "path": "notes/a", "data": map[string]any{"title": "Soup"}})

	got := h.call(ro, "eval", map[string]any{"source": `return slop.docs.get({store: "mine", path: "notes/a"})`})
	if !strings.Contains(asJSON(got), `"title":"Soup"`) {
		t.Fatalf("eval of a read: %v", got)
	}
	e := h.fail(ro, "eval", map[string]any{"source": `slop.docs.set({store: "mine", path: "notes/b", data: {n: 1}})`}, "permission_denied")
	if !strings.Contains(e["message"].(string), "write scope") {
		t.Fatalf("eval's write step: %v", e)
	}

	verb := func(tok, path string) (int, map[string]any) {
		return api(t, h, tok, "app.verb", map[string]any{"store": "mine", "verb": path, "values": map[string]any{"path": "notes/a"}})
	}
	if st, out := verb(ro, "note show"); st != 200 || !strings.Contains(asJSON(out), `"title":"Soup"`) {
		t.Fatalf("app.verb of a read: %d %v", st, out)
	}
	if st, out := verb(ro, "note put"); st == 200 || !strings.Contains(asJSON(out), "write scope") {
		t.Fatalf("app.verb's write step with a read token: %d %v", st, out)
	}
	if st, out := verb(rw, "note put"); st != 200 {
		t.Fatalf("app.verb's write step with a write token: %d %v", st, out)
	}
}
