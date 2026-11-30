package host

// SLOP3-028 phase 3: delegates replace tokens. Every door reads a delegate
// through identity.Authenticate and agrees on its limits; a delegate makes
// only narrower children, only with canDelegate; revoking one ends its
// descendants.

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/client"
)

const doorsActor = `
const app = require('express').app();
app.get('/api/me').allow('view').handle((ctx, res) => res.json({ who: ctx.visitor.id, level: ctx.visitor.level }));
defineActor({ actions: {} });
`

// whoamiDelegate is the delegate id a secret's calls present.
func whoamiDelegate(t *testing.T, h *harness, secret string) string {
	t.Helper()
	id, _ := h.call(secret, "whoami", nil).(map[string]any)["delegate"].(string)
	if id == "" {
		t.Fatal("whoami shows no delegate")
	}
	return id
}

// A delegate limited to one store reaches it, and not another store the
// same person may read, through /api/v1, /mcp, the CLI's client and an API
// mount alike.
func TestDelegatesEveryDoorAgrees(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	ada := h.tokenFor("ada@example.com")
	live := h.cfg.Hosts.Live[0]
	for _, id := range []string{"door-a", "door-b"} {
		h.call(admin, "store.new", map[string]any{"id": id})
		h.push(admin, map[string]any{"store": id, "files": files(map[string]string{
			"app.json": `{"title":"Doors","actor":"actor.js"}`,
			"actor.js": doorsActor,
		})})
		h.call(admin, "docs.set", map[string]any{"store": id, "path": "notes/n1", "data": map[string]any{"title": id}})
		h.call(admin, "grant.set", map[string]any{"store": id, "subject": "@member", "level": "view"})
		h.call(admin, "mount.set", map[string]any{"host": live, "path": "/" + id, "store": id, "api": map[string]any{
			"routes": []any{"GET /api/*"}, "middleware": []any{map[string]any{"name": "apiToken", "config": map[string]any{}}}}})
	}
	made := h.call(ada, "delegate.new", map[string]any{"name": "only-a", "store": "door-a", "effects": "read"}).(map[string]any)
	only := made["secret"].(string)
	if info := made["info"].(map[string]any); info["parent"] == nil || info["stores"].([]any)[0] != "door-a" || info["effects"] != "read" {
		t.Fatalf("delegate.new: %v", info)
	}
	// Ada herself (her CLI's delegate) reads both.
	for _, id := range []string{"door-a", "door-b"} {
		h.call(ada, "docs.get", map[string]any{"store": id, "path": "notes/n1"})
	}

	// /api/v1.
	h.call(only, "docs.get", map[string]any{"store": "door-a", "path": "notes/n1"})
	h.fail(only, "docs.get", map[string]any{"store": "door-b", "path": "notes/n1"}, "not_found")

	// /mcp.
	mcpCall := func(store string) map[string]any {
		return mcpResult(t, mcpPost(t, h, only, map[string]any{"id": 1, "method": "tools/call",
			"params": map[string]any{"name": "docs_get", "arguments": map[string]any{"store": store, "path": "notes/n1"}}}, nil))
	}
	if res := mcpCall("door-a"); res["isError"] == true {
		t.Fatalf("mcp door-a: %v", res)
	}
	if res := mcpCall("door-b"); res["isError"] != true {
		t.Fatalf("mcp door-b: %v", res)
	}

	// The CLI's client (X-Slop-Via: cli).
	c := &client.Client{Server: h.ts.URL, Token: only, HTTP: &http.Client{Transport: hostTransport{h.cfg.Hosts.Main}}}
	if _, err := c.Call("docs.get", map[string]any{"store": "door-a", "path": "notes/n1"}); err != nil {
		t.Fatalf("cli door-a: %v", err)
	}
	var ae *client.APIError
	if _, err := c.Call("docs.get", map[string]any{"store": "door-b", "path": "notes/n1"}); !errors.As(err, &ae) || ae.Code != "not_found" {
		t.Fatalf("cli door-b: %v", err)
	}
	who, err := c.Call("whoami", nil)
	if err != nil || !strings.HasPrefix(who.(map[string]any)["via"].(string), "cli:dlg_") {
		t.Fatalf("cli whoami: %v %v", who, err)
	}

	// An API mount with the apiToken middleware.
	bearer := map[string]string{"Authorization": "Bearer " + only}
	if r, body := h.raw("GET", live, "/door-a/api/me", nil, bearer); r.StatusCode != 200 || !strings.Contains(body, `"level":"view"`) {
		t.Fatalf("mount door-a: %d %q", r.StatusCode, body)
	}
	if r, body := h.raw("GET", live, "/door-b/api/me", nil, bearer); r.StatusCode == 200 {
		t.Fatalf("mount door-b: %d %q", r.StatusCode, body)
	}
	// Ada's own delegate passes both mounts.
	if r, body := h.raw("GET", live, "/door-b/api/me", nil, map[string]string{"Authorization": "Bearer " + ada}); r.StatusCode != 200 {
		t.Fatalf("mount door-b as ada: %d %q", r.StatusCode, body)
	}
}

// A delegate mints only narrower children and only with canDelegate; a
// child never outlives its parent; revoking a delegate refuses it and its
// descendants on their next call, and not its parent.
func TestDelegatesMintAndRevoke(t *testing.T) {
	h := newHarness(t)
	ada := h.tokenFor("ada@example.com")
	bob := h.tokenFor("bob@example.com")
	h.call(ada, "store.new", map[string]any{"id": "lab"})
	h.call(ada, "store.new", map[string]any{"id": "kitchen"})
	adaID := whoamiDelegate(t, h, ada)

	// r: a coordinator for lab at interact, for an hour, that may delegate.
	made := h.call(ada, "delegate.new", map[string]any{"name": "coordinator", "store": "lab", "level": "interact", "hours": 1, "canDelegate": true,
		"claims": `grove={"role":"coordinator"}`}).(map[string]any)
	r := made["secret"].(string)
	rInfo := made["info"].(map[string]any)
	rID := rInfo["id"].(string)
	if claims, _ := rInfo["claims"].(map[string]any); claims["grove"].(map[string]any)["role"] != "coordinator" {
		t.Fatalf("claims: %v", rInfo)
	}
	if !strings.HasPrefix(rID, "dlg_") || rInfo["parent"] != adaID || rInfo["issuedBy"] != h.call(ada, "whoami", nil).(map[string]any)["id"] {
		t.Fatalf("r = %v", rInfo)
	}
	// Unspecified limits are r's own; asking for more than r has is refused.
	made = h.call(r, "delegate.new", map[string]any{"name": "cell", "days": 30, "claims": map[string]any{"grove": map[string]any{"role": "implementation", "questions": []any{"T6"}}}}).(map[string]any)
	c, cInfo := made["secret"].(string), made["info"].(map[string]any)
	if cInfo["parent"] != rID || cInfo["maxLevel"] != "interact" || cInfo["stores"].([]any)[0] != "lab" || cInfo["canDelegate"] != false {
		t.Fatalf("c = %v", cInfo)
	}
	if cInfo["expiresAt"] != rInfo["expiresAt"] {
		t.Fatalf("c outlives r: %v > %v", cInfo["expiresAt"], rInfo["expiresAt"])
	}
	for _, wider := range []map[string]any{
		{"name": "w", "store": "lab,kitchen"},
		{"name": "w", "level": "admin"},
		{"name": "w", "effects": "govern"},
	} {
		if e := h.fail(r, "delegate.new", wider, "permission_denied"); !strings.Contains(e["message"].(string), "wider") {
			t.Fatalf("wider %v: %v", wider, e)
		}
	}
	if e := h.fail(r, "delegate.new", map[string]any{"name": "w", "admin": true, "days": 1}, "permission_denied"); !strings.Contains(e["message"].(string), "platform admins") {
		t.Fatalf("admin from a member: %v", e)
	}
	// c was made without canDelegate: it makes nothing.
	if e := h.fail(c, "delegate.new", map[string]any{"name": "x", "effects": "read"}, "permission_denied"); !strings.Contains(e["message"].(string), "canDelegate") {
		t.Fatalf("c mints: %v", e)
	}
	// c works within its limits.
	h.call(c, "docs.set", map[string]any{"store": "lab", "path": "notes/n1", "data": map[string]any{"by": "c"}})
	h.fail(c, "docs.get", map[string]any{"store": "kitchen", "path": "notes/n1"}, "not_found")

	// The tree, under Ada's CLI delegate.
	rows := h.call(ada, "delegate.ls", map[string]any{"tree": true}).([]any)
	depth := map[string]float64{}
	order := []string{}
	for _, x := range rows {
		m := x.(map[string]any)
		d, _ := m["depth"].(float64)
		depth[m["id"].(string)] = d
		order = append(order, m["id"].(string))
	}
	if depth[adaID] != 0 || depth[rID] != 1 || depth[cInfo["id"].(string)] != 2 || order[0] != adaID {
		t.Fatalf("tree: %v", rows)
	}

	// Someone else's delegate is not Bob's to revoke.
	h.fail(bob, "delegate.rm", map[string]any{"id": rID}, "permission_denied")
	// Revoking r revokes c too; Ada's delegate is untouched.
	out := h.call(ada, "delegate.rm", map[string]any{"id": rID}).(map[string]any)
	if rev := out["revoked"].([]any); len(rev) != 2 || rev[0] != rID || rev[1] != cInfo["id"] {
		t.Fatalf("revoked = %v", out)
	}
	for name, sec := range map[string]string{"r": r, "c": c} {
		if st, out := api(t, h, sec, "whoami", nil); st != 401 {
			t.Fatalf("%s after revoking r: %d %v", name, st, out)
		}
	}
	h.call(ada, "whoami", nil)
	h.fail(ada, "delegate.rm", map[string]any{"id": rID}, "not_found")
}

// A parent revoked behind the API's back (here: in the table) refuses its
// child on the child's next call, whether or not the child was revoked
// itself.
func TestDelegatesDeadParentRefusesChild(t *testing.T) {
	h := newHarness(t)
	ada := h.tokenFor("ada@example.com")
	made := h.call(ada, "delegate.new", map[string]any{"name": "p", "canDelegate": true}).(map[string]any)
	p, pID := made["secret"].(string), made["info"].(map[string]any)["id"].(string)
	child := h.call(p, "delegate.new", map[string]any{"name": "c"}).(map[string]any)["secret"].(string)
	h.call(child, "whoami", nil)
	if _, err := h.sys.ExecContext(context.Background(), `UPDATE delegates SET revoked_at = 1 WHERE id = ?`, pID); err != nil {
		t.Fatal(err)
	}
	if st, _ := api(t, h, child, "whoami", nil); st != 401 {
		t.Fatalf("child of a revoked parent: %d", st)
	}
}

// A delegate is not a session: the handoff that signs a person in on a
// live host refuses one (it would come back as a session cookie without
// the delegate's limits).
func TestHandoffRefusesADelegate(t *testing.T) {
	h := newHarness(t)
	ada := h.tokenFor("ada@example.com")
	path := "/auth/handoff?host=" + h.cfg.Hosts.Live[0] + "&state=s1&return=/"
	req, _ := http.NewRequest("GET", h.ts.URL+path, nil)
	req.Host = h.cfg.Hosts.Main
	req.Header.Set("Authorization", "Bearer "+ada)
	noFollow := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	r, err := noFollow.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	r.Body.Close()
	if r.StatusCode != http.StatusSeeOther || !strings.HasPrefix(r.Header.Get("Location"), "/auth/login") {
		t.Fatalf("handoff with a delegate: %d %s", r.StatusCode, r.Header.Get("Location"))
	}
	b := h.browser()
	b.signIn("ada@example.com")
	r = b.do("GET", path, h.cfg.Hosts.Main, nil, nil)
	r.Body.Close()
	if r.StatusCode != http.StatusSeeOther || !strings.Contains(r.Header.Get("Location"), "/_site/callback?code=") {
		t.Fatalf("handoff with a session: %d %s", r.StatusCode, r.Header.Get("Location"))
	}
}
