package host

// SLOP3-028 slice C1: no principal is rebuilt from an id at runtime. Views
// resume the credential they were opened with, actor events keep the
// principal they started with, modules and store calls derive from it,
// and the app acts as itself only through Self, with its cause.

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/llm"
)

// viewOK reports whether a view still answers a call.
func viewOK(s *site, v map[string]any) (bool, map[string]any) {
	out := rpc(s, v, "permissions.state", nil)
	return out["error"] == nil, out
}

// Signing out ends the session's views at once; a session that ends any
// other way ends them on their next call. Before, a view kept only its
// person and lived out its hour.
func TestViewsEndWithTheirSession(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "pad"})
	h.push(admin, map[string]any{"store": "pad", "files": files(map[string]string{
		"app.json": `{"title":"Pad","capabilities":{"db":{}}}`, "index.html": "<!doctype html><title>pad</title>"})})
	h.call(admin, "grant.set", map[string]any{"store": "pad", "subject": "@member", "level": "interact"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/pad", "store": "pad"})

	s, v := personView(t, h, "bea@example.com", "/pad")
	if ok, out := viewOK(s, v); !ok {
		t.Fatalf("a fresh view: %v", out)
	}
	if r, _ := s.do("POST", live, "/_site/logout", map[string]any{}, nil); r.StatusCode != 200 {
		t.Fatalf("logout: %d", r.StatusCode)
	}
	if ok, out := viewOK(s, v); ok || !strings.Contains(asJSON(out), "signed out") {
		t.Fatalf("a view after its session signed out: %v", out)
	}

	// The session row goes without the logout route (it expired, or was
	// deleted): the view's next call resumes nothing and closes it.
	s2, v2 := personView(t, h, "bea@example.com", "/pad")
	if ok, out := viewOK(s2, v2); !ok {
		t.Fatalf("a second view: %v", out)
	}
	if _, err := h.sys.ExecContext(context.Background(), `DELETE FROM sessions WHERE person = ?`, personID(t, h, "bea@example.com")); err != nil {
		t.Fatal(err)
	}
	if ok, out := viewOK(s2, v2); ok || !strings.Contains(asJSON(out), "ended") {
		t.Fatalf("a view whose session ended: %v", out)
	}
}

// A delegate opens an embedded view (through a tool trusted with
// workshop), and the view's calls keep the delegate's limits; revoking
// the delegate ends the view.
func TestDelegateViewKeepsItsLimits(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	toolApp(t, h, admin, "devbench", embedBenchActor, "workshop")
	h.call(admin, "app.trust", map[string]any{"app": "devbench", "module": "workshop"})
	h.call(admin, "store.new", map[string]any{"id": "jot"})
	h.push(admin, map[string]any{"store": "jot", "files": files(devApp())})
	live := h.cfg.Hosts.Live[0]

	embed := func(tok string) map[string]any {
		t.Helper()
		return h.call(tok, "actor.call", map[string]any{"store": "devbench", "action": "embed", "args": map[string]any{"store": "jot"}}).(map[string]any)
	}
	asView := func(e map[string]any) map[string]any {
		return map[string]any{"url": e["origin"].(string) + "/v/", "secret": e["secret"]}
	}
	s := h.site(live)
	tables := func(e map[string]any) map[string]any {
		return rpc(s, asView(e), "slop.call", map[string]any{"action": "tables"})
	}

	// The admin's own delegate: an owner's view (jot's action needs admin).
	full := embed(admin)
	if full["level"] != "owner" {
		t.Fatalf("the full delegate's embed: %v", full)
	}
	if out := tables(full); out["error"] != nil {
		t.Fatalf("the full delegate's view calls tables: %v", out)
	}

	// A delegate at most view: its view is a view, and stays one.
	made := h.call(admin, "delegate.new", map[string]any{"name": "looker", "level": "view"}).(map[string]any)
	looker := made["secret"].(string)
	e := embed(looker)
	if e["level"] != "view" {
		t.Fatalf("a view-only delegate's embed: level %v", e["level"])
	}
	if out := tables(e); errCode(out) != "permission_denied" {
		t.Fatalf("a view-only delegate's view called an admin action: %v", out)
	}
	if ok, out := viewOK(s, asView(e)); !ok {
		t.Fatalf("the delegate's view: %v", out)
	}
	h.call(admin, "delegate.rm", map[string]any{"id": made["info"].(map[string]any)["id"]})
	if ok, out := viewOK(s, asView(e)); ok {
		t.Fatalf("a revoked delegate's view still answers: %v", out)
	}
}

// The callee answers who called it, and asks the model.
const calleeActor = `
const db = use('db'), sample = use('sample');
defineActor({
  actions: {
    who: { requires: 'view', run(ctx) {
      return { id: ctx.visitor.id, cause: ctx.visitor.cause || null, kind: ctx.visitor.via.kind, door: ctx.visitor.via.door, level: ctx.visitor.level };
    } },
    note: { requires: 'view', run(ctx) { db.doc('notes/' + ctx.now).set({ by: ctx.visitor.id }); return true; } },
    ask: { requires: 'view', async run(ctx) { const r = await sample('hi'); return { id: ctx.visitor.id, text: r.text }; } },
  },
});
`

// The caller reaches the callee through its alias "c", as its caller or
// as itself.
const callerActor = `
const stores = use('stores');
const safe = async (f) => { try { return await f(); } catch (e) { return { code: e.code, message: e.message }; } };
defineActor({
  actions: {
    who: { requires: 'view', run(ctx) { return safe(() => stores.open('c').call('who', {})); } },
    whoSelf: { requires: 'view', run(ctx) { return safe(() => stores.open('c').call('who', {}, { as: 'self' })); } },
    noteSelf: { requires: 'view', run(ctx) { return safe(() => stores.open('c', { as: 'self' }).call('note', {})); } },
    read: { requires: 'view', run(ctx) { return safe(() => stores.open('c').docs.get('notes/a').exists); } },
    readSelf: { requires: 'view', run(ctx) { return safe(() => stores.open('c', { as: 'self' }).docs.get('notes/a').exists); } },
    ask: { requires: 'view', run(ctx) { return safe(() => stores.open('c').call('ask', {})); } },
  },
});
`

// storeCallPair makes the caller store s (alias c → the callee store c)
// that members may call, and the callee c that nobody but admins may read.
func storeCallPair(t *testing.T, h *harness, admin string) {
	t.Helper()
	h.a.SetLLM(&llm.Fake{})
	h.call(admin, "store.new", map[string]any{"id": "c"})
	h.push(admin, map[string]any{"store": "c", "files": files(map[string]string{
		"app.json": `{"title":"Callee","actor":"actor.js","capabilities":{"db":{},"sample":{}}}`, "actor.js": calleeActor})})
	h.call(admin, "docs.set", map[string]any{"store": "c", "path": "notes/a", "data": map[string]any{"n": 1}})
	h.call(admin, "store.new", map[string]any{"id": "s"})
	h.push(admin, map[string]any{"store": "s", "files": files(map[string]string{
		"app.json": `{"title":"Caller","actor":"actor.js","capabilities":{"db":{}}}`, "actor.js": callerActor})})
	h.call(admin, "grant.set", map[string]any{"store": "s", "subject": "@member", "level": "view"})
	h.call(admin, "bind.set", map[string]any{"store": "s", "alias": "c", "target": "c"})
}

// A store-to-store call is made as the caller by default (SLOP3-028 §9.4,
// D7): without access to the callee it fails, with it the callee sees the
// person (and charges them for its model calls). {as: 'self'} acts with
// the callee's grant to the calling store, and the callee sees the cause.
func TestStoreCallsActAsTheCaller(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	bea := h.tokenFor("bea@example.com")
	storeCallPair(t, h, admin)
	beaID := personID(t, h, "bea@example.com")
	act := func(action string) map[string]any {
		t.Helper()
		out, _ := h.call(bea, "actor.call", map[string]any{"store": "s", "action": action}).(map[string]any)
		return out
	}
	boolAct := func(action string) any {
		return h.call(bea, "actor.call", map[string]any{"store": "s", "action": action})
	}

	// Bea holds nothing on c, nor does store:s.
	for _, a := range []string{"who", "whoSelf", "read", "readSelf"} {
		if out, _ := boolAct(a).(map[string]any); out["code"] != "permission_denied" {
			t.Errorf("%s without access: %v", a, out)
		}
	}
	if out := act("who"); !strings.Contains(out["message"].(string), "as the caller") {
		t.Errorf("the refusal says how the call was made: %v", out)
	}

	// c grants store:s view: as itself the call goes through, and the callee
	// sees store:s because of Bea; as the caller it still fails.
	h.call(admin, "grant.set", map[string]any{"store": "c", "subject": "store:s", "level": "view"})
	if out := act("whoSelf"); out["id"] != "store:s" || out["cause"] != beaID || out["kind"] != "store" || out["door"] != "actor" || out["level"] != "view" {
		t.Errorf("as self: %v", out)
	}
	if got := boolAct("readSelf"); got != true {
		t.Errorf("readSelf with the grant to store:s: %v", got)
	}
	if out := act("who"); out["code"] != "permission_denied" {
		t.Errorf("as the caller, Bea still holds nothing on c: %v", out)
	}
	// The callee's log records store:s with its cause.
	if out := act("noteSelf"); out["code"] != nil {
		t.Fatalf("noteSelf: %v", out)
	}
	log := h.call(admin, "log.show", map[string]any{"store": "c", "limit": 1}).([]any)[0].(map[string]any)
	if log["principal"] != "store:s" || log["cause"] != beaID {
		t.Errorf("the callee's log: %v", log)
	}

	// Bea is given view on c: as the caller the callee sees Bea herself,
	// not a person in a page (kind delegate), at her own level.
	h.call(admin, "grant.set", map[string]any{"store": "c", "subject": beaID, "level": "view"})
	if out := act("who"); out["id"] != beaID || out["cause"] != nil || out["kind"] != "delegate" || out["door"] != "actor" || out["level"] != "view" {
		t.Errorf("as the caller: %v", out)
	}
	if got := boolAct("read"); got != true {
		t.Errorf("read as the caller with Bea's grant: %v", got)
	}

	// The callee's model call is Bea's: she pays.
	h.call(admin, "policy.set", map[string]any{"app": "c", "capability": "sample", "audience": "@member", "value": "on"})
	h.call(admin, "llm.set", map[string]any{"subject": beaID, "value": "on", "budget": 100000})
	before := llmAllowed(t, h, bea)["used"].(float64)
	if out := act("ask"); out["id"] != beaID || out["code"] != nil {
		t.Fatalf("ask: %v", out)
	}
	if after := llmAllowed(t, h, bea)["used"].(float64); after <= before {
		t.Errorf("Bea was not charged for the callee's model call: %v -> %v", before, after)
	}
}

// A tool trusted with system: who may list people through it.
const trustedCalleeActor = `
const system = use('system');
defineActor({
  actions: {
    people: { requires: 'view', async run(ctx) {
      try { return { n: (await system.people.list({ kind: 'user' })).length }; } catch (e) { return { code: e.code }; }
    } },
  },
  every: { look: { every: '1h', async run(ctx) {} } },
});
`

// Guide 5.1, by reading, now a regression: a store calling another as
// itself does not borrow the callee app's trust. Before, the callee's
// module acted as the calling store with the callee's trust (Trusted),
// so admin-only reads went through.
func TestStoreCallDoesNotLendTheCalleeTrust(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	toolApp(t, h, admin, "tool", trustedCalleeActor, "system")
	h.call(admin, "app.trust", map[string]any{"app": "tool", "module": "system"})
	h.call(admin, "store.new", map[string]any{"id": "s"})
	h.push(admin, map[string]any{"store": "s", "files": files(map[string]string{
		"app.json": `{"title":"Caller","actor":"actor.js"}`,
		"actor.js": `defineActor({ actions: { people: { requires: 'view', run(ctx) { return use('stores').open('tool', { as: 'self' }).call('people', {}); } } } });`})})
	h.call(admin, "bind.set", map[string]any{"store": "s", "alias": "tool", "target": "tool"})
	h.call(admin, "grant.set", map[string]any{"store": "tool", "subject": "store:s", "level": "view"})

	// The admin, directly: their own authority through the trusted tool.
	if out := h.call(admin, "actor.call", map[string]any{"store": "tool", "action": "people"}).(map[string]any); out["n"] == nil {
		t.Fatalf("the admin through the tool: %v", out)
	}
	// store:s, through s: store:s is no admin, and the tool's trust is not its.
	if out := h.call(admin, "actor.call", map[string]any{"store": "s", "action": "people"}).(map[string]any); out["n"] != nil || out["code"] == nil {
		t.Fatalf("store:s listed people with the tool's trust: %v", out)
	}
}

// Guide 5.1, by reading, now a regression: an alarm's db reads of another
// store (an alias into its db) are the store's, by its grants. Before,
// they were judged as nobody's.
func TestStoreReadsOtherStoresAsItself(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "crm"})
	h.call(admin, "docs.set", map[string]any{"store": "crm", "path": "contacts/c1", "data": map[string]any{"n": 1}})
	h.call(admin, "store.new", map[string]any{"id": "dash"})
	h.push(admin, map[string]any{"store": "dash", "files": files(map[string]string{
		"app.json": `{"title":"Dash","actor":"actor.js","capabilities":{"db":{}}}`,
		"actor.js": `const db = use('db');
defineActor({
  actions: { ping: { requires: 'view', run(ctx) { return 'pong'; } } },
  every: { look: { every: '1h', run(ctx) { db.doc('out/seen').set({ exists: db.doc('contacts/c1').get().exists, at: ctx.now }); } } },
});`})})
	h.call(admin, "bind.set", map[string]any{"store": "dash", "alias": "contacts", "target": "crm", "prefix": "contacts"})
	h.call(admin, "actor.call", map[string]any{"store": "dash", "action": "ping"}) // the actor runs: its alarms are recorded
	seen := func() any {
		fireAndWait(t, h, admin, "dash", "look")
		return docBody(h, admin, "dash", "out/seen")["exists"]
	}
	if got := seen(); got != false {
		t.Fatalf("store:dash holds nothing on crm, yet read it: %v", got)
	}
	h.call(admin, "grant.set", map[string]any{"store": "crm", "subject": "store:dash", "level": "view"})
	if got := seen(); got != true {
		t.Fatalf("with view granted to store:dash, its alarm reads crm: %v", got)
	}
}

// rwActor tries a write through each module from a GET route, which a
// read-only delegate may reach on an API mount.
const rwActor = `
const app = require('express').app();
const system = use('system'), platform = use('platform'), stores = use('stores');
const safe = async (res, f) => { try { await f(); res.json({ ok: true }); } catch (e) { res.json({ code: e.code, message: e.message }); } };
app.get('/api/system').allow('view').handle((ctx, res) => safe(res, () => system.grants.set('rw', '@guest', 'view')));
app.get('/api/platform').allow('view').handle((ctx, res) => safe(res, () => platform.stores.create({ id: 'made-by-ro' })));
app.get('/api/stores').allow('view').handle((ctx, res) => safe(res, () => stores.open('c').call('note', {})));
app.get('/api/read').allow('view').handle((ctx, res) => safe(res, () => stores.open('c').docs.get('notes/a')));
defineActor({ actions: {} });
`

// A read-only delegate writes nothing through eval, app.verb, use('system'),
// use('platform') or use('stores'): every path keeps its limits.
func TestReadOnlyDelegateWritesNothing(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	storeCallPair(t, h, admin)
	h.call(admin, "store.new", map[string]any{"id": "rw"})
	h.push(admin, map[string]any{"store": "rw", "files": files(map[string]string{
		"app.json": `{"title":"RW","actor":"actor.js","capabilities":{"db":{}},"slop":{"modules":["system"],"platform":["stores.create"],` +
			`"verbs":{"alias":"rw","include":["verbs/*.js"]}}}`,
		"actor.js": rwActor,
		"verbs/note.js": `function put(path) { return require("slop").board().docs.set(path, { n: 1 }); }
__verb__("put", { parents: ["note"], short: "Write a note", fields: { path: { argument: true, help: "its path" } } });`,
	})})
	h.call(admin, "app.trust", map[string]any{"app": "rw", "module": "system"})
	h.call(admin, "policy.set", map[string]any{"app": "rw", "capability": "platform", "audience": "@admin", "value": "on"})
	h.call(admin, "bind.set", map[string]any{"store": "rw", "alias": "c", "target": "c"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/rw", "store": "rw", "api": map[string]any{
		"routes": []any{"GET /api/*"}, "middleware": []any{map[string]any{"name": "apiToken", "config": map[string]any{}}}}})
	ro := h.call(admin, "delegate.new", map[string]any{"name": "reader", "effects": "read"}).(map[string]any)["secret"].(string)

	// eval and app.verb: each write step is refused.
	if e := h.fail(ro, "eval", map[string]any{"source": `slop.docs.set({store: "rw", path: "notes/x", data: {n: 1}})`}, "permission_denied"); !strings.Contains(e["message"].(string), "write scope") {
		t.Errorf("eval: %v", e)
	}
	if st, out := api(t, h, ro, "app.verb", map[string]any{"store": "rw", "verb": "note put", "values": map[string]any{"path": "notes/x"}}); st == 200 || !strings.Contains(asJSON(out), "write scope") {
		t.Errorf("app.verb: %d %v", st, out)
	}

	// The modules, from a route the read-only delegate may GET.
	route := func(tok, path string) map[string]any {
		t.Helper()
		r, body := h.raw("GET", live, "/rw/api/"+path, nil, map[string]string{"Authorization": "Bearer " + tok})
		if r.StatusCode != 200 {
			t.Fatalf("GET %s: %d %s", path, r.StatusCode, body)
		}
		out := map[string]any{}
		if err := json.Unmarshal([]byte(body), &out); err != nil {
			t.Fatalf("GET %s: %v %q", path, err, body)
		}
		return out
	}
	for _, path := range []string{"system", "platform", "stores"} {
		if out := route(ro, path); out["ok"] == true || out["code"] != "permission_denied" {
			t.Errorf("a read-only delegate wrote through %s: %v", path, out)
		}
	}
	if out := route(ro, "read"); out["ok"] != true {
		t.Errorf("a read-only delegate's read through use('stores'): %v", out)
	}
	if grants := asJSON(h.call(admin, "grant.ls", map[string]any{"store": "rw"})); strings.Contains(grants, "@guest") {
		t.Errorf("rw has a @guest grant: %s", grants)
	}
	if st, _ := api(t, h, admin, "store.meta", map[string]any{"id": "made-by-ro"}); st == 200 {
		t.Error("the read-only delegate created a store through use('platform')")
	}

	// The admin's own delegate may: the routes work at all.
	for _, path := range []string{"platform", "stores"} {
		if out := route(admin, path); out["ok"] != true {
			t.Errorf("the admin's write through %s: %v", path, out)
		}
	}
}

// A reactor woken by Bea's commit is the store acting as itself because
// of Bea: ctx.visitor.cause names her, and so does its log entry.
func TestReactorCause(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	bea := h.tokenFor("bea@example.com")
	h.call(admin, "store.new", map[string]any{"id": "rx"})
	h.push(admin, map[string]any{"store": "rx", "files": files(map[string]string{
		"app.json": `{"title":"Rx","actor":"actor.js","capabilities":{"db":{}}}`,
		"actor.js": `const db = use('db');
defineActor({
  actions: { poke: { requires: 'interact', run(ctx) { db.doc('items/' + ctx.now).set({ at: ctx.now }); return ctx.visitor.cause || null; } } },
  on: { 'doc:items/*'(ctx) { db.doc('seen/reactor').set({ id: ctx.visitor.id, cause: ctx.visitor.cause || null }); } },
});`})})
	h.call(admin, "grant.set", map[string]any{"store": "rx", "subject": "@member", "level": "interact"})
	beaID := personID(t, h, "bea@example.com")
	if got := h.call(bea, "actor.call", map[string]any{"store": "rx", "action": "poke"}); got != nil {
		t.Fatalf("Bea's own action has no cause: %v", got)
	}
	waitFor(t, "the reactor", func() bool { return docBody(h, admin, "rx", "seen/reactor") != nil })
	if d := docBody(h, admin, "rx", "seen/reactor"); d["id"] != "store:rx" || d["cause"] != beaID {
		t.Fatalf("the reactor's visitor: %v", d)
	}
	log := h.call(admin, "log.show", map[string]any{"store": "rx", "limit": 1}).([]any)[0].(map[string]any)
	if log["principal"] != "store:rx" || log["cause"] != beaID || log["via"] != "reactor" {
		t.Fatalf("the reactor's log entry: %v", log)
	}
}
