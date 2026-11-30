package host

// SLOP3-028 slice F: pairing agents (delegate.pair, /auth/pair), apps that
// mint for the person in the page (use('agents')), and the People and
// agents page.

import (
	"context"
	"io"
	"net/url"
	"regexp"
	"strings"
	"testing"
)

// pairExchange posts a code to /auth/pair: the status and the answer.
func pairExchange(t *testing.T, h *harness, code string) (int, map[string]any) {
	t.Helper()
	r := h.browser().do("POST", "/auth/pair", h.cfg.Hosts.Main, strings.NewReader(`{"code":"`+code+`"}`), nil)
	return r.StatusCode, readJSON(t, r)
}

// delegate.pair makes a delegate held by a code; /auth/pair exchanges it
// once for a bearer secret that is that delegate (its id, its limits); the
// code then, an expired code, and too many tries from one address are
// refused.
func TestPairingExchange(t *testing.T) {
	h := newHarness(t)
	ada := h.tokenFor("ada@example.com")
	h.call(ada, "store.new", map[string]any{"id": "lab"})
	out := h.call(ada, "delegate.pair", map[string]any{"name": "CELL-A", "store": "lab", "level": "interact", "hours": 24, "budget": 1000,
		"claims": map[string]any{"grove": map[string]any{"role": "research"}}}).(map[string]any)
	code, info := out["code"].(string), out["info"].(map[string]any)
	if len(code) != 9 || info["holder"] != "pairing" || out["codeExpiresAt"] == nil || info["pairExpiresAt"] != out["codeExpiresAt"] {
		t.Fatalf("delegate.pair: %v", out)
	}
	// Until it is exchanged nobody acts with it, the code included.
	if st, _ := api(t, h, code, "whoami", map[string]any{}); st != 401 {
		t.Fatalf("the code authenticated: %d", st)
	}
	st, tok := pairExchange(t, h, strings.ToLower(code))
	if st != 200 {
		t.Fatalf("/auth/pair: %d %v", st, tok)
	}
	secret := tok["token"].(string)
	if !strings.HasPrefix(secret, "slp_") || tok["tokenId"] != info["id"] || tok["name"] != "CELL-A" || asJSON(tok["scopes"]) != `["read","write"]` {
		t.Fatalf("/auth/pair: %v", tok)
	}
	who := h.call(secret, "whoami", nil).(map[string]any)
	if who["delegate"] != info["id"] || asJSON(who["limits"].(map[string]any)["stores"]) != `["lab"]` || who["limits"].(map[string]any)["maxLevel"] != "interact" {
		t.Fatalf("the paired bearer: %v", who)
	}
	if st, e := pairExchange(t, h, code); st != 404 || e["error"].(map[string]any)["code"] != "not_found" {
		t.Fatalf("a second exchange: %d %v", st, e)
	}
	// An expired code.
	late := h.call(ada, "delegate.pair", map[string]any{"name": "late", "store": "lab"}).(map[string]any)
	if _, err := h.sys.ExecContext(context.Background(), `UPDATE delegates SET pair_expires_at = ? WHERE id = ?`, h.sys.NowMs()-1,
		late["info"].(map[string]any)["id"]); err != nil {
		t.Fatal(err)
	}
	if st, _ := pairExchange(t, h, late["code"].(string)); st != 404 {
		t.Fatalf("an expired code: %d", st)
	}
	// Ten tries a minute from one address, then 429.
	got := 0
	for i := 0; i < 12; i++ {
		if st, _ := pairExchange(t, h, "BCDF-GHJK"); st == 429 {
			got = i
			break
		}
	}
	if got == 0 || got > 10 {
		t.Fatalf("the exchange was not rate-limited (429 at try %d)", got)
	}
}

// agentsActor pairs, lists and revokes through use('agents'); its alarm
// tries to pair and records why it cannot.
const agentsActor = `
const db = use('db');
const ag = () => use('agents');
defineActor({
  actions: {
    pair: { requires: 'view', run(ctx, a) { return ag() ? ag().pair(a) : { none: true }; } },
    ls: { requires: 'view', run() { return ag().ls(); } },
    revoke: { requires: 'view', run(ctx, a) { return ag().revoke(a.id); } },
    ping: { requires: 'view', run() { return 'pong'; } },
  },
  every: { tick: { every: '1h', run(ctx) {
    try { ag().pair({ name: 'from an alarm' }); db.doc('seen/alarm').set({ paired: true }); }
    catch (e) { db.doc('seen/alarm').set({ code: e.code, message: e.message }); }
  } } },
});`

// use('agents'): only a person in the page pairs, for themselves, on this
// store, within their own level, with this app's claims, once per
// confirmation; a delegate and a store event are refused; ls and revoke
// see only what this person paired through this app.
func TestAgentsCapability(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "ag"})
	h.push(admin, map[string]any{"store": "ag", "files": files(map[string]string{
		"app.json": `{"title":"Agents","actor":"actor.js","capabilities":{"db":{},"agents":{}}}`,
		"actor.js": agentsActor, "index.html": "<!doctype html><title>ag</title>"})})
	h.call(admin, "grant.set", map[string]any{"store": "ag", "subject": "@member", "level": "view"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/ag", "store": "ag"})
	if caps := asJSON(h.call(admin, "policy.ls", map[string]any{"app": "ag"})); !strings.Contains(caps, `"agents"`) {
		t.Fatalf("policy.ls has no agents cell: %s", caps)
	}

	b := h.browser()
	b.signIn("bea@example.com")
	s := h.site(live)
	signInSite(t, h, s, b, live, "/ag")
	_, v := openView(s, live, "/ag", "")
	call := func(action string, args any) map[string]any {
		t.Helper()
		return rpc(s, v, "slop.call", map[string]any{"action": action, "args": args})
	}
	errOf := func(out map[string]any) (string, string, string) {
		t.Helper()
		e, _ := out["error"].(map[string]any)
		if e == nil {
			t.Fatalf("no error: %v", out)
		}
		c, _ := e["confirm"].(string)
		return e["code"].(string), e["message"].(string), c
	}
	// Off by default: use('agents') is null.
	if out := call("pair", map[string]any{"name": "cell"}); asJSON(out["result"]) != `{"none":true}` {
		t.Fatalf("agents without the policy: %v", out)
	}
	h.call(admin, "policy.set", map[string]any{"app": "ag", "capability": "agents", "audience": "@admin", "value": "on"})
	if code, msg, _ := errOf(call("pair", map[string]any{"name": "cell"})); code != "permission_denied" || !strings.Contains(msg, "agents for member") {
		t.Fatalf("agents on for admins only: %s %s", code, msg)
	}
	h.call(admin, "policy.set", map[string]any{"app": "ag", "capability": "agents", "audience": "@member", "value": "on"})
	_, v = openView(s, live, "/ag", "") // a policy change closes the views it changes

	// Never more than the person holds here, never another store.
	for _, tc := range []struct {
		args       map[string]any
		code, says string
	}{
		{map[string]any{"name": "cell", "level": "interact"}, "permission_denied", "you hold view on ag"},
		{map[string]any{"name": "cell", "level": "view", "stores": []any{"other"}}, "permission_denied", "may act on ag only"},
		{map[string]any{"name": "cell", "level": "admin"}, "invalid_argument", "view or interact"},
		{map[string]any{"name": "cell", "level": "view", "effects": "govern"}, "invalid_argument", "read or write"},
		{map[string]any{"name": "cell", "level": "view", "hours": 10000}, "invalid_argument", "hours"},
		{map[string]any{"name": "cell", "level": "view", "admin": true}, "invalid_argument", `no "admin"`},
		{map[string]any{"name": "cell", "level": "view", "claims": []any{"x"}}, "invalid_argument", "claims is an object"},
	} {
		if code, msg, _ := errOf(call("pair", tc.args)); code != tc.code || !strings.Contains(msg, tc.says) {
			t.Errorf("pair %v: %s %s; want %s %q", tc.args, code, msg, tc.code, tc.says)
		}
	}

	// The person allows it in the shell, once.
	spec := map[string]any{"name": "cell", "level": "view", "hours": 2, "budget": 300, "claims": map[string]any{"role": "research"}}
	code, msg, confirm := errOf(call("pair", spec))
	if code != "confirmation_required" || confirm == "" || !strings.Contains(msg, `Agents asks to pair an agent "cell" for you: view on ag, effects write, for 2 hours, at most 300 model tokens, claims {"role":"research"}`) {
		t.Fatalf("the first pair: %s %s %q", code, msg, confirm)
	}
	if r, c := s.do("POST", live, "/_site/confirm/"+confirm, map[string]any{}, nil); r.StatusCode != 200 || c["approved"] != true {
		t.Fatalf("approving in the shell: %d %v", r.StatusCode, c)
	}
	out := call("pair", spec)
	paired, _ := out["result"].(map[string]any)
	if paired == nil || paired["holder"] != "pairing" || len(paired["code"].(string)) != 9 || asJSON(paired["stores"]) != `["ag"]` ||
		paired["level"] != "view" || paired["budget"] != 300.0 || asJSON(paired["claims"]) != `{"role":"research"}` {
		t.Fatalf("pair after approval: %v", out)
	}
	if code, _, _ := errOf(call("pair", spec)); code != "confirmation_required" {
		t.Fatalf("an approval paired twice: %s", code)
	}
	// It is Bea's root delegate, minted through the app, its claims under the app's id only.
	bea := h.tokenFor("bea@example.com")
	var row map[string]any
	for _, r := range h.call(bea, "delegate.ls", nil).([]any) {
		if r.(map[string]any)["id"] == paired["id"] {
			row = r.(map[string]any)
		}
	}
	if row == nil || row["app"] != "ag" || row["parent"] != nil || row["canDelegate"] != false || row["admin"] != false ||
		asJSON(row["claims"]) != `{"ag":{"role":"research"}}` || row["subject"] != row["issuedBy"] {
		t.Fatalf("the paired delegate: %v", row)
	}
	// The agent exchanges the code; it holds view on ag and nothing else.
	st, tok := pairExchange(t, h, paired["code"].(string))
	if st != 200 || tok["tokenId"] != paired["id"] {
		t.Fatalf("exchange: %d %v", st, tok)
	}
	agent := tok["token"].(string)
	if who := h.call(agent, "actor.call", map[string]any{"store": "ag", "action": "ping"}); who != "pong" {
		t.Fatalf("the agent on ag: %v", who)
	}

	// A delegate cannot pair through the app (the agent, or Bea's own), nor
	// list or revoke; a store event cannot pair.
	for _, tok := range []string{agent, bea} {
		e := h.fail(tok, "actor.call", map[string]any{"store": "ag", "action": "pair", "args": map[string]any{"name": "sub", "level": "view"}}, "permission_denied")
		if !strings.Contains(asJSON(e), "for a person in the page") {
			t.Fatalf("a delegate pairing: %v", e)
		}
		h.fail(tok, "actor.call", map[string]any{"store": "ag", "action": "ls"}, "permission_denied")
	}
	// Even with the store's own cell on, an alarm is not a person.
	h.call(admin, "policy.set", map[string]any{"app": "ag", "capability": "agents", "audience": "@store", "value": "on"})
	_, v = openView(s, live, "/ag", "")
	fireAndWait(t, h, admin, "ag", "tick")
	if d := docBody(h, admin, "ag", "seen/alarm"); d == nil || d["code"] != "permission_denied" || !strings.Contains(d["message"].(string), "acting on its own") {
		t.Fatalf("an alarm pairing: %v", d)
	}

	// ls and revoke: what Bea paired through this app, nothing else.
	h.call(bea, "delegate.new", map[string]any{"name": "not through the app", "store": "ag"})
	ls := call("ls", nil)["result"].([]any)
	if len(ls) != 1 || ls[0].(map[string]any)["id"] != paired["id"] || ls[0].(map[string]any)["holder"] != "bearer" {
		t.Fatalf("ls: %v", ls)
	}
	beaRoot := whoamiDelegate(t, h, bea)
	if code, _, _ := errOf(call("revoke", map[string]any{"id": beaRoot})); code != "not_found" {
		t.Fatalf("revoking a delegate not paired through the app: %s", code)
	}
	if out := call("revoke", map[string]any{"id": paired["id"]}); asJSON(out["result"]) != `["`+paired["id"].(string)+`"]` {
		t.Fatalf("revoke: %v", out)
	}
	if st, _ := api(t, h, agent, "whoami", map[string]any{}); st != 401 {
		t.Fatalf("a revoked agent: %d", st)
	}
}

// pageOf reads a main-host page with b: the status and the body.
func pageOf(t *testing.T, b *browser, method, path, form string) (int, string, string) {
	t.Helper()
	var body io.Reader
	hdr := map[string]string{}
	if form != "" {
		body = strings.NewReader(form)
		hdr["Content-Type"] = "application/x-www-form-urlencoded"
	}
	r := b.do(method, path, b.h.cfg.Hosts.Main, body, hdr)
	defer r.Body.Close()
	raw, _ := io.ReadAll(r.Body)
	return r.StatusCode, string(raw), r.Header.Get("Location")
}

// The People and agents page: the signed-in person's delegates as a tree
// (holder, stores, level, effects, admin, expiry, budget, claims, last
// use), revoke and pair from forms with the session's CSRF token, and for
// the stores they administer the grants with issuers and why one no
// longer counts, and the invitations.
func TestPeopleAndAgentsPage(t *testing.T) {
	h := newHarness(t)
	b := h.browser()
	if st, _, loc := pageOf(t, b, "GET", "/agents", ""); st != 303 || !strings.HasPrefix(loc, "/auth/login") {
		t.Fatalf("signed out: %d %s", st, loc)
	}
	b.signIn("ada@example.com")
	ada := h.tokenFor("ada@example.com") // the CLI's login: a root that may delegate
	h.call(ada, "store.new", map[string]any{"id": "notes"})
	coord := h.call(ada, "delegate.new", map[string]any{"name": "coordinator", "store": "notes", "level": "admin", "canDelegate": true, "budget": 900,
		"claims": map[string]any{"grove": map[string]any{"role": "coordinator"}}}).(map[string]any)
	cell := h.call(coord["secret"].(string), "delegate.new", map[string]any{"name": "cell-7", "level": "interact", "budget": 100}).(map[string]any)
	cellID := cell["info"].(map[string]any)["id"].(string)
	// A grant whose issuer lost the level it gave, and an invitation.
	bob, cy := h.tokenFor("bob@example.com"), h.tokenFor("cy@example.com")
	bobID, cyID := h.call(bob, "whoami", nil).(map[string]any)["id"].(string), h.call(cy, "whoami", nil).(map[string]any)["id"].(string)
	h.call(ada, "grant.set", map[string]any{"store": "notes", "subject": bobID, "level": "admin"})
	h.call(bob, "grant.set", map[string]any{"store": "notes", "subject": cyID, "level": "view"})
	h.call(ada, "grant.rm", map[string]any{"store": "notes", "subject": bobID})
	h.call(ada, "invite.new", map[string]any{"store": "notes", "level": "view", "email": "dee@example.com", "uses": 3})

	st, page, _ := pageOf(t, b, "GET", "/agents", "")
	if st != 200 {
		t.Fatalf("/agents: %d %s", st, page)
	}
	for _, want := range []string{"People and agents", "<b>coordinator</b>", "└ <b>cell-7</b>", "notes", "can delegate", "0 of 100", "0 of 900",
		`grove: {&#34;role&#34;:&#34;coordinator&#34;}`, "Stores you administer", cyID, "no: ", "dee@example.com", "0 of 3", "Pair an agent"} {
		if !strings.Contains(page, want) {
			t.Errorf("the page has no %q", want)
		}
	}
	// The cell is listed under its parent, under Ada's CLI login, indented.
	if i, j := strings.Index(page, "<b>coordinator</b>"), strings.Index(page, "<b>cell-7</b>"); i < 0 || j < i || !strings.Contains(page[i:j], "padding-left:36px") {
		t.Errorf("cell-7 is not under the coordinator")
	}
	if strings.Contains(page, "slp_") {
		t.Fatal("the page shows a secret")
	}
	csrf := regexp.MustCompile(`name="csrf" value="([^"]+)"`).FindStringSubmatch(page)[1]

	// A form without the session's token is refused.
	if st, _, _ := pageOf(t, b, "POST", "/agents/revoke", url.Values{"id": {cellID}}.Encode()); st != 403 {
		t.Fatalf("revoke without csrf: %d", st)
	}
	// Pair: the code is on the answer, once; the agent exchanges it.
	st, page, _ = pageOf(t, b, "POST", "/agents/pair", url.Values{"csrf": {csrf}, "name": {"CELL-B"}, "store": {"notes"}, "level": {"interact"},
		"effects": {"write"}, "hours": {"4"}, "budget": {"50"}}.Encode())
	m := regexp.MustCompile(`<b>([A-Z0-9]{4}-[A-Z0-9]{4})</b>`).FindStringSubmatch(page)
	if st != 200 || m == nil || !strings.Contains(page, "slop auth pair "+m[1]) || !strings.Contains(page, "pairing code, until") {
		t.Fatalf("pair from the page: %d %s", st, page)
	}
	if st, tok := pairExchange(t, h, m[1]); st != 200 || tok["name"] != "CELL-B" {
		t.Fatalf("exchanging the page's code: %d %v", st, tok)
	}
	// A refused pairing says why and keeps the form.
	st, page, _ = pageOf(t, b, "POST", "/agents/pair", url.Values{"csrf": {csrf}, "name": {"wide"}, "level": {"owner"}, "effects": {"write"}, "hours": {"99999"}}.Encode())
	if st != 400 || !strings.Contains(page, "366 days") || !strings.Contains(page, `value="wide"`) {
		t.Fatalf("a refused pairing: %d %s", st, page)
	}
	// Revoke the coordinator: the cell goes with it.
	st, _, loc := pageOf(t, b, "POST", "/agents/revoke", url.Values{"csrf": {csrf}, "id": {coord["info"].(map[string]any)["id"].(string)}}.Encode())
	if st != 303 || !strings.Contains(loc, "done=") {
		t.Fatalf("revoke: %d %s", st, loc)
	}
	_, page, _ = pageOf(t, b, "GET", loc, "")
	if !strings.Contains(page, "Revoked "+coord["info"].(map[string]any)["id"].(string)+", "+cellID) {
		t.Fatalf("after revoking: %s", page)
	}
	if st, _ := api(t, h, cell["secret"].(string), "whoami", map[string]any{}); st != 401 {
		t.Fatalf("the revoked cell still works: %d", st)
	}
	// Someone else's delegate is not revocable from here.
	bobRoot := whoamiDelegate(t, h, bob)
	if st, _, loc := pageOf(t, b, "POST", "/agents/revoke", url.Values{"csrf": {csrf}, "id": {bobRoot}}.Encode()); st != 303 || !strings.Contains(loc, "problem=") {
		t.Fatalf("revoking Bob's delegate: %d %s", st, loc)
	}
}

// Slice E's leftovers: ctx.visitor.llm shows what the caller's chain has
// left when a delegate's budget is lower than the person's month, and a
// delegate limited to some stores lists only those (store.ls).
func TestVisitorLLMAndStoresOfAChain(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	bea := h.tokenFor("bea@example.com")
	beaID := personID(t, h, "bea@example.com")
	h.call(admin, "llm.set", map[string]any{"subject": beaID, "value": "on", "budget": 100000})
	h.call(admin, "store.new", map[string]any{"id": "w"})
	h.call(admin, "grant.set", map[string]any{"store": "w", "subject": beaID, "level": "view"})
	h.call(bea, "store.new", map[string]any{"id": "elsewhere"})
	h.push(admin, map[string]any{"store": "w", "files": files(map[string]string{
		"app.json": `{"title":"W","actor":"actor.js"}`,
		"actor.js": `defineActor({ actions: { llm: { requires: 'view', run(ctx) { return ctx.visitor.llm; } } } });`})})
	llmOf := func(tok string) map[string]any {
		t.Helper()
		return h.call(tok, "actor.call", map[string]any{"store": "w", "action": "llm"}).(map[string]any)
	}
	if l := llmOf(bea); l["remaining"] != 100000.0 || l["source"] != beaID {
		t.Fatalf("the person's own: %v", l)
	}
	capped := h.call(bea, "delegate.new", map[string]any{"name": "capped", "store": "w", "budget": 70}).(map[string]any)
	if l := llmOf(capped["secret"].(string)); l["remaining"] != 70.0 || l["source"] != capped["info"].(map[string]any)["id"] || l["budget"] != 100000.0 {
		t.Fatalf("a delegate with a lower budget: %v", l)
	}
	// store.ls from the delegate limited to w: w only (Bea owns elsewhere too).
	var ids []string
	for _, r := range h.call(capped["secret"].(string), "store.ls", nil).([]any) {
		ids = append(ids, r.(map[string]any)["id"].(string))
	}
	if strings.Join(ids, ",") != "w" {
		t.Fatalf("store.ls for a delegate limited to w: %v", ids)
	}
	if n := len(h.call(bea, "store.ls", nil).([]any)); n != 2 {
		t.Fatalf("store.ls for Bea's own: %d stores", n)
	}
}
