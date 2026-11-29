package host

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

// viaActor answers with how its caller came in, and records what a
// reactor sees.
const viaActor = `const db = use('db');
defineActor({
  actions: {
    who: { requires: 'view', run(ctx) { return ctx.visitor.via; } },
    poke: { requires: 'interact', run(ctx) { db.doc('items/' + ctx.now).set({ at: ctx.now }); return ctx.visitor.via; } },
  },
  on: { 'doc:items/*'(ctx) { db.doc('seen/reactor').set(ctx.visitor.via); } },
});`

// ctx.visitor.via says which door and which credential an event came with
// (SLOP3-027 P1): the token's id and name for a token, session for a
// person in a browser, store for the store's own events.
func TestVisitorVia(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	for id, caps := range map[string]string{"via": `{"db":{},"user":{"scopes":["profile"]}}`, "via-noname": `{"db":{}}`} {
		h.call(admin, "store.new", map[string]any{"id": id})
		h.push(admin, map[string]any{"store": id, "files": files(map[string]string{
			"app.json":   `{"title":"Via","actor":"actor.js","capabilities":` + caps + `}`,
			"actor.js":   viaActor,
			"index.html": "<!doctype html><title>via</title>",
		})})
		h.call(admin, "grant.set", map[string]any{"store": id, "subject": "@member", "level": "interact"})
		h.call(admin, "grant.set", map[string]any{"store": id, "subject": "@guest", "level": "view"})
		h.call(admin, "mount.set", map[string]any{"host": live, "path": "/" + id, "store": id})
	}
	ada := h.tokenFor("ada@example.com") // named "test"
	adaTok := h.call(ada, "delegate.ls", nil).([]any)[0].(map[string]any)["id"].(string)
	want := func(what string, got any, door, kind string, token, name any) {
		t.Helper()
		m, _ := got.(map[string]any)
		if m == nil || m["door"] != door || m["kind"] != kind || m["token"] != token || m["tokenName"] != name {
			t.Errorf("%s: via = %v; want door %s, kind %s, token %v, tokenName %v", what, got, door, kind, token, name)
		}
	}
	who := map[string]any{"store": "via", "action": "who"}

	// A token over /api/v1, and the same with the CLI's header.
	want("http", h.call(ada, "actor.call", who), "http", "token", adaTok, "test")
	body, _ := json.Marshal(who)
	req, _ := http.NewRequest("POST", h.ts.URL+"/api/v1/actor.call", bytes.NewReader(body))
	req.Host = h.cfg.Hosts.Main
	req.Header.Set("Authorization", "Bearer "+ada)
	req.Header.Set("X-Slop-Via", "cli")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	want("cli", readJSON(t, resp)["result"], "cli", "token", adaTok, "test")

	// MCP, eval, and an admin's call as an anonymous visitor.
	res := mcpResult(t, mcpPost(t, h, ada, map[string]any{"id": 1, "method": "tools/call",
		"params": map[string]any{"name": "actor_call", "arguments": who}}, nil))
	want("mcp", res["structuredContent"], "mcp", "token", adaTok, "test")
	ev := h.call(ada, "eval", map[string]any{"source": `return slop.actor.call({ store: 'via', action: 'who' })`}).(map[string]any)
	want("eval", ev["result"], "eval", "token", adaTok, "test")
	// A call as someone else carries the admin's credential, not the person's:
	// an admin's token never passes a check for kind === 'session'.
	adminTok := h.call(admin, "delegate.ls", nil).([]any)[0].(map[string]any)["id"].(string)
	want("--as anonymous", h.call(admin, "actor.call", map[string]any{"store": "via", "action": "who", "as": "anonymous"}), "cli", "token", adminTok, "test")
	want("--as ada", h.call(admin, "actor.call", map[string]any{"store": "via", "action": "who", "as": "ada@example.com"}), "cli", "token", adminTok, "test")

	// Without the profile scope the token's name is hidden, like the visitor's.
	want("no profile", h.call(ada, "actor.call", map[string]any{"store": "via-noname", "action": "who"}), "http", "token", adaTok, nil)

	// A page: a signed-in person is a session, and so is a visitor who is not
	// signed in, who gets a guest account (ctx.visitor.guest says which).
	b := h.browser()
	b.signIn("bea@example.com")
	s := h.site(live)
	signInSite(t, h, s, b, live, "/via")
	_, v := openView(s, live, "/via", "")
	want("page, signed in", rpc(s, v, "slop.call", map[string]any{"action": "who"})["result"], "page", "session", nil, nil)
	g := h.site(live)
	_, gv := openView(g, live, "/via", "")
	want("page, guest", rpc(g, gv, "slop.call", map[string]any{"action": "who"})["result"], "page", "session", nil, nil)

	// A reactor: the store itself.
	want("poke", h.call(ada, "actor.call", map[string]any{"store": "via", "action": "poke"}), "http", "token", adaTok, "test")
	deadline := time.Now().Add(5 * time.Second)
	for {
		st, out := api(t, h, admin, "docs.get", map[string]any{"store": "via", "path": "seen/reactor"})
		if st == 200 {
			d, _ := out["result"].(map[string]any)
			want("reactor", d["body"], "reactor", "store", nil, nil)
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the reactor did not run: %d %v", st, out)
		}
		time.Sleep(20 * time.Millisecond)
	}
}
