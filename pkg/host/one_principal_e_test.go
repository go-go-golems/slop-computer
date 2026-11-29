package host

// SLOP3-028 slice E: what apps see (ctx.visitor.via's kinds and delegate,
// ctx.visitor.claims).

import (
	"encoding/json"
	"strings"
	"testing"
)

// kindsActor reports what each door shows: an action, a route (on a plain
// mount and an API mount), an alarm, and a call to store c as the caller
// and as itself.
const kindsActor = `
const db = use('db'), stores = use('stores');
const app = require('express').app();
const seen = ctx => ({ via: ctx.visitor.via, claims: ctx.visitor.claims, id: ctx.visitor.id || null });
app.get('/api/who').public().handle((ctx, res) => res.json(seen(ctx)));
defineActor({
  actions: {
    who: { requires: 'view', run(ctx) { return seen(ctx); } },
    ping: { requires: 'view', run() { return 'pong'; } },
    callC: { requires: 'view', async run(ctx) { return await stores.open('c').call('who', {}); } },
    callCSelf: { requires: 'view', async run(ctx) { return await stores.open('c', { as: 'self' }).call('who', {}); } },
  },
  every: { tick: { every: '1h', run(ctx) { db.doc('seen/alarm').set(seen(ctx)); } } },
});`

// seenActor is store c: it answers with what it sees.
const seenActor = `defineActor({ actions: { who: { requires: 'view', run(ctx) {
  return { via: ctx.visitor.via, claims: ctx.visitor.claims, id: ctx.visitor.id || null }; } } } });`

// Every door shows its kind: session in the page, delegate for a delegate
// (the CLI, MCP, an API mount's bearer, and a person a store passes on),
// store for an alarm and a store acting as itself, none for a visitor
// without an id.
func TestViaKindsPerDoor(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "c"})
	h.push(admin, map[string]any{"store": "c", "files": files(map[string]string{
		"app.json": `{"title":"C","actor":"actor.js"}`, "actor.js": seenActor})})
	h.call(admin, "store.new", map[string]any{"id": "vk"})
	h.push(admin, map[string]any{"store": "vk", "files": files(map[string]string{
		"app.json": `{"title":"Kinds","actor":"actor.js","capabilities":{"db":{},"user":{"scopes":["profile"]}}}`,
		"actor.js": kindsActor, "index.html": "<!doctype html><title>kinds</title>"})})
	for _, st := range []string{"c", "vk"} {
		h.call(admin, "grant.set", map[string]any{"store": st, "subject": "@member", "level": "view"})
		h.call(admin, "grant.set", map[string]any{"store": st, "subject": "@guest", "level": "view"})
	}
	h.call(admin, "bind.set", map[string]any{"store": "vk", "alias": "c", "target": "c"})
	h.call(admin, "grant.set", map[string]any{"store": "c", "subject": "store:vk", "level": "view"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/vk", "store": "vk"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/vkapi", "store": "vk", "api": map[string]any{
		"routes": []any{"GET /api/*"}, "middleware": []any{map[string]any{"name": "apiToken", "config": map[string]any{}}}}})

	ada := h.tokenFor("ada@example.com")
	cell := h.call(ada, "delegate.new", map[string]any{"name": "cell", "store": "vk,c", "level": "view"}).(map[string]any)
	cellSecret, cellID := cell["secret"].(string), cell["info"].(map[string]any)["id"].(string)
	parent := cell["info"].(map[string]any)["parent"].(string)

	type seen struct {
		Via struct {
			Door     string `json:"door"`
			Kind     string `json:"kind"`
			Delegate *struct {
				ID     string   `json:"id"`
				Parent *string  `json:"parent"`
				Chain  []string `json:"chain"`
			} `json:"delegate"`
		} `json:"via"`
		ID *string `json:"id"`
	}
	read := func(what string, v any) seen {
		t.Helper()
		var s seen
		raw, _ := json.Marshal(v)
		if err := json.Unmarshal(raw, &s); err != nil {
			t.Fatalf("%s: %v (%s)", what, err, raw)
		}
		return s
	}
	want := func(what string, v any, door, kind, delegate string) seen {
		t.Helper()
		s := read(what, v)
		got := ""
		if s.Via.Delegate != nil {
			got = s.Via.Delegate.ID
		}
		if s.Via.Door != door || s.Via.Kind != kind || got != delegate {
			t.Errorf("%s: via %+v (delegate %q); want door %s, kind %s, delegate %q", what, s.Via, got, door, kind, delegate)
		}
		return s
	}

	// A delegate from the CLI and MCP: its id, parent and chain.
	s := want("cli", h.call(cellSecret, "actor.call", map[string]any{"store": "vk", "action": "who"}), "http", "delegate", cellID)
	if d := s.Via.Delegate; d == nil || d.Parent == nil || *d.Parent != parent || len(d.Chain) != 2 || d.Chain[0] != parent || d.Chain[1] != cellID {
		t.Errorf("the cell's chain: %+v", d)
	}
	res := mcpResult(t, mcpPost(t, h, cellSecret, map[string]any{"id": 1, "method": "tools/call",
		"params": map[string]any{"name": "actor_call", "arguments": map[string]any{"store": "vk", "action": "who"}}}, nil))
	want("mcp", res["structuredContent"], "mcp", "delegate", cellID)

	// An API mount with a bearer delegate, and the plain mount without one.
	r, body := h.raw("GET", live, "/vkapi/api/who", nil, map[string]string{"Authorization": "Bearer " + cellSecret})
	if r.StatusCode != 200 {
		t.Fatalf("GET /vkapi/api/who: %d %s", r.StatusCode, body)
	}
	want("API mount", json.RawMessage(body), "route", "delegate", cellID)
	_, body = h.get(live, "/vk/api/who")
	if s := want("anonymous route", json.RawMessage(body), "route", "none", ""); s.ID != nil {
		t.Errorf("an anonymous visitor has an id: %v", *s.ID)
	}

	// A store call as the caller keeps the caller's delegate; as itself it
	// is the store.
	want("store call", h.call(cellSecret, "actor.call", map[string]any{"store": "vk", "action": "callC"}), "actor", "delegate", cellID)
	want("store call as self", h.call(cellSecret, "actor.call", map[string]any{"store": "vk", "action": "callCSelf"}), "actor", "store", "")

	// An alarm is the store.
	fireAndWait(t, h, admin, "vk", "tick")
	if d := docBody(h, admin, "vk", "seen/alarm"); d == nil {
		t.Error("the alarm did not run")
	} else {
		want("alarm", d, "alarm", "store", "")
	}

	// The page: a session, and through a store call no longer one.
	b := h.browser()
	b.signIn("bea@example.com")
	site := h.site(live)
	signInSite(t, h, site, b, live, "/vk")
	_, v := openView(site, live, "/vk", "")
	want("page", rpc(site, v, "slop.call", map[string]any{"action": "who"})["result"], "page", "session", "")
	want("page, store call", rpc(site, v, "slop.call", map[string]any{"action": "callC"})["result"], "actor", "delegate", "")
}

// A delegate's claims are its app's alone: ctx.visitor.claims is the
// running app's, from the nearest link that has any, and via.delegate.claims
// has the running app's at each link.
func TestClaimsAreTheNamedAppsOnly(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	for _, id := range []string{"vk", "other"} {
		h.call(admin, "store.new", map[string]any{"id": id})
		h.push(admin, map[string]any{"store": id, "files": files(map[string]string{
			"app.json": `{"title":"C","actor":"actor.js"}`, "actor.js": seenActor})})
		h.call(admin, "grant.set", map[string]any{"store": id, "subject": "@member", "level": "view"})
	}
	ada := h.tokenFor("ada@example.com")
	coord := h.call(ada, "delegate.new", map[string]any{"name": "coord", "canDelegate": true,
		"claims": map[string]any{"vk": map[string]any{"role": "coordinator"}, "other": map[string]any{"tag": "o"}}}).(map[string]any)["secret"].(string)
	cell := h.call(coord, "delegate.new", map[string]any{"name": "cell", "claims": `vk={"role":"implementation","questions":["T6"]}`}).(map[string]any)
	cellSecret := cell["secret"].(string)
	if c := asJSON(cell["info"].(map[string]any)["claims"]); c != `{"vk":{"questions":["T6"],"role":"implementation"}}` {
		t.Errorf("delegate.new's claims: %s", c)
	}
	plain := h.call(coord, "delegate.new", map[string]any{"name": "plain"}).(map[string]any)["secret"].(string)

	who := func(tok, store string) map[string]any {
		t.Helper()
		return h.call(tok, "actor.call", map[string]any{"store": store, "action": "who"}).(map[string]any)
	}
	for _, tc := range []struct{ tok, store, claims, chain string }{
		{cellSecret, "vk", `{"questions":["T6"],"role":"implementation"}`, `[null,{"role":"coordinator"},{"questions":["T6"],"role":"implementation"}]`},
		{cellSecret, "other", `{"tag":"o"}`, `[null,{"tag":"o"},null]`},               // the nearest link with claims for other
		{plain, "vk", `{"role":"coordinator"}`, `[null,{"role":"coordinator"},null]`}, // a child without claims: its parent's
		{ada, "vk", `null`, `[null]`},
	} {
		out := who(tc.tok, tc.store)
		d, _ := out["via"].(map[string]any)["delegate"].(map[string]any)
		if got := asJSON(out["claims"]); got != tc.claims {
			t.Errorf("claims on %s: %s, want %s", tc.store, got, tc.claims)
		}
		if got := asJSON(d["claims"]); got != tc.chain {
			t.Errorf("chain claims on %s: %s, want %s", tc.store, got, tc.chain)
		}
	}
	// delegate.ls shows them to their person.
	if ls := asJSON(h.call(ada, "delegate.ls", nil)); !strings.Contains(ls, `"claims":{"vk":{"questions":["T6"],"role":"implementation"}}`) {
		t.Errorf("delegate.ls: %s", ls)
	}
}

// A delegate's budget is enforced (SLOP3-028 phase 6): every model call
// made through a chain charges spent on each link that has a budget,
// besides the person's usage, and once a link is spent its calls are
// refused (budget_exceeded, naming it) while the rest of the chain goes on.
// A child's budget cannot exceed its chain's.
func TestDelegateBudgetsAreEnforced(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	bea := h.tokenFor("bea@example.com")
	storeCallPair(t, h, admin)
	beaID := personID(t, h, "bea@example.com")
	h.call(admin, "llm.set", map[string]any{"subject": beaID, "value": "on", "budget": 100000})
	h.call(admin, "policy.set", map[string]any{"app": "c", "capability": "sample", "audience": "@member", "value": "on"})
	h.call(admin, "grant.set", map[string]any{"store": "c", "subject": beaID, "level": "view"})

	root := h.call(bea, "delegate.new", map[string]any{"name": "coordinator", "canDelegate": true, "budget": 100}).(map[string]any)
	rootSecret, rootID := root["secret"].(string), root["info"].(map[string]any)["id"].(string)
	h.fail(rootSecret, "delegate.new", map[string]any{"name": "greedy", "budget": 200}, "permission_denied")
	h.fail(rootSecret, "delegate.new", map[string]any{"name": "unbounded", "budget": -1}, "permission_denied")
	cell := h.call(rootSecret, "delegate.new", map[string]any{"name": "cell", "budget": 50}).(map[string]any)
	cellSecret, cellID := cell["secret"].(string), cell["info"].(map[string]any)["id"].(string)
	// A child without --budget takes its chain's (here the root's 100).
	if b := h.call(rootSecret, "delegate.new", map[string]any{"name": "plain"}).(map[string]any)["info"].(map[string]any)["budget"]; b != 100.0 {
		t.Errorf("a child's default budget: %v", b)
	}

	spent := func() (root, cell float64) {
		t.Helper()
		for _, d := range h.call(bea, "delegate.ls", nil).([]any) {
			m := d.(map[string]any)
			switch m["id"] {
			case rootID:
				root = m["spent"].(float64)
			case cellID:
				cell = m["spent"].(float64)
			}
		}
		return
	}
	used := func() float64 {
		return llmAllowed(t, h, bea)["used"].(float64)
	}

	// The fake model counts a byte as a token: "hi" as JSON is 4 in, its
	// answer 18 out.
	before := used()
	h.call(cellSecret, "sample.run", map[string]any{"input": "hi"})
	if r, c := spent(); r != 22 || c != 22 || used()-before != 22 {
		t.Fatalf("after one call: root %v, cell %v, person +%v", r, c, used()-before)
	}
	// Through an actor, as the caller: the same chain pays.
	if out := h.call(cellSecret, "actor.call", map[string]any{"store": "c", "action": "ask"}).(map[string]any); out["text"] == nil {
		t.Fatalf("ask: %v", out)
	}
	if r, c := spent(); r != 44 || c != 44 {
		t.Fatalf("after the actor's call: root %v, cell %v", r, c)
	}
	// 6 left on the cell: the next answer is cut to fit, then it is spent.
	if out := h.call(cellSecret, "sample.run", map[string]any{"input": "hi"}).(map[string]any); out["text"] != "sl" {
		t.Fatalf("the last call, capped: %v", out)
	}
	if r, c := spent(); r != 50 || c != 50 {
		t.Fatalf("at the cell's limit: root %v, cell %v", r, c)
	}
	e := h.fail(cellSecret, "sample.run", map[string]any{"input": "hi"}, "budget_exceeded")
	if !strings.Contains(asJSON(e), cellID) {
		t.Errorf("the refusal names the link: %v", e)
	}
	h.fail(cellSecret, "actor.call", map[string]any{"store": "c", "action": "ask"}, "budget_exceeded")
	// The root has 50 left of its own.
	h.call(rootSecret, "sample.run", map[string]any{"input": "hi"})
	if r, c := spent(); r != 72 || c != 50 {
		t.Fatalf("the root alone: root %v, cell %v", r, c)
	}
}
