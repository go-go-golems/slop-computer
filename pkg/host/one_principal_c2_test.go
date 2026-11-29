package host

// SLOP3-028 slice C2: widening cannot be written. Previews resume the
// credential that asked for them; actor.call --as is identity.As (admins
// only, read-only unless --write, the admin as cause); stores take writes
// only with a permit for themselves; the zero principal is nobody.

import (
	"strings"
	"testing"
)

// A preview resumes the credential that asked for it: a delegate's preview
// serves while the delegate lives and is not found once it is revoked.
// Before, a preview row kept only the person and acted as them in full.
func TestPreviewResumesItsCredential(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Origin(h.cfg.Hosts.Live[0])
	h.call(admin, "store.new", map[string]any{"id": "pv"})
	h.push(admin, map[string]any{"store": "pv", "files": files(map[string]string{"index.html": `<!doctype html><h1>pv</h1>`})})
	d := h.call(admin, "delegate.new", map[string]any{"name": "previewer"}).(map[string]any)
	pv := h.call(d["secret"].(string), "preview.url", map[string]any{"store": "pv", "at": "main", "parent": live}).(map[string]any)
	ph := strings.TrimSuffix(strings.TrimPrefix(pv["url"].(string), h.cfg.Scheme+"://"), "/")
	if r, body := h.get(ph, "/"); r.StatusCode != 200 || !strings.Contains(body, "<h1>pv</h1>") {
		t.Fatalf("a live delegate's preview: %d %s", r.StatusCode, body)
	}
	h.call(admin, "delegate.rm", map[string]any{"id": d["info"].(map[string]any)["id"]})
	if r, _ := h.get(ph, "/"); r.StatusCode != 404 {
		t.Fatalf("a revoked delegate's preview: %d", r.StatusCode)
	}
}

// actor.call --as is identity.As: refused to a member and to an admin's
// delegate without admin power; an admin's call names both in the log.
func TestActorCallAs(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	narrow := h.tokenFor("admin@example.com", "read", "write")
	bob := h.tokenFor("bob@example.com")
	h.call(admin, "store.new", map[string]any{"id": "asx"})
	h.push(admin, map[string]any{"store": "asx", "files": files(map[string]string{
		"app.json": `{"title":"As","actor":"actor.js","capabilities":{"db":{}}}`,
		"actor.js": `const db = use('db');
defineActor({ actions: {
  who: { requires: 'view', run(ctx) { return { id: ctx.visitor.id, cause: ctx.visitor.cause || null }; } },
  note: { requires: 'view', run(ctx) { db.doc('notes/' + ctx.now).set({ by: ctx.visitor.id }); return true; } },
} });`})})
	h.call(admin, "grant.set", map[string]any{"store": "asx", "subject": "@member", "level": "view"})
	bobID, adminID := personID(t, h, "bob@example.com"), personID(t, h, "admin@example.com")
	call := map[string]any{"store": "asx", "action": "who", "as": "bob@example.com"}
	if e := h.fail(bob, "actor.call", call, "permission_denied"); !strings.Contains(e["message"].(string), "only platform admins") {
		t.Errorf("a member --as: %v", e)
	}
	if e := h.fail(narrow, "actor.call", call, "permission_denied"); !strings.Contains(e["message"].(string), "only platform admins") {
		t.Errorf("an admin's delegate without admin power --as: %v", e)
	}
	if got := h.call(admin, "actor.call", call).(map[string]any); got["id"] != bobID || got["cause"] != adminID {
		t.Fatalf("--as bob sees %v; want bob, because of the admin", got)
	}
	h.fail(admin, "actor.call", map[string]any{"store": "asx", "action": "who", "write": true}, "invalid_argument")
}

// --as is read-only unless --write: an action that writes is refused and
// writes nothing; with --write it writes, and the log names the person as
// principal and the admin as cause.
func TestActorCallAsReadOnly(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.tokenFor("bob@example.com")
	h.call(admin, "store.new", map[string]any{"id": "asw"})
	h.push(admin, map[string]any{"store": "asw", "files": files(map[string]string{
		"app.json": `{"title":"As","actor":"actor.js","capabilities":{"db":{}}}`,
		"actor.js": `const db = use('db');
defineActor({ actions: { note: { requires: 'view', run(ctx) { db.doc('notes/n').set({ by: ctx.visitor.id }); return true; } } } });`})})
	h.call(admin, "grant.set", map[string]any{"store": "asw", "subject": "@member", "level": "view"})
	bobID, adminID := personID(t, h, "bob@example.com"), personID(t, h, "admin@example.com")
	call := map[string]any{"store": "asw", "action": "note", "as": "bob@example.com"}
	if e := h.fail(admin, "actor.call", call, "permission_denied"); !strings.Contains(e["message"].(string), "may only read") {
		t.Errorf("--as without --write: %v", e)
	}
	if st, _ := api(t, h, admin, "docs.get", map[string]any{"store": "asw", "path": "notes/n"}); st == 200 {
		t.Fatal("a read-only --as wrote")
	}
	call["write"] = true
	h.call(admin, "actor.call", call)
	log := h.call(admin, "log.show", map[string]any{"store": "asw", "limit": 1}).([]any)[0].(map[string]any)
	if log["principal"] != bobID || log["cause"] != adminID || !strings.Contains(log["via"].(string), "as bob@example.com, by "+adminID) {
		t.Fatalf("the log of --as --write names %v", log)
	}
}

// A store call made {as: 'self'} is capped by the binding's level when the
// binding has a prefix, as the default call is (guide §9.4); without a
// prefix a binding has no level, and the store's own grant decides.
func TestSelfCallCappedByBinding(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	bea := h.tokenFor("bea@example.com")
	storeCallPair(t, h, admin)
	h.call(admin, "grant.set", map[string]any{"store": "c", "subject": "store:s", "level": "admin"})
	level := func() any {
		t.Helper()
		out, _ := h.call(bea, "actor.call", map[string]any{"store": "s", "action": "whoSelf"}).(map[string]any)
		return out["level"]
	}
	if got := level(); got != "admin" {
		t.Fatalf("as self through a binding without a prefix: level %v, want admin", got)
	}
	h.call(admin, "bind.set", map[string]any{"store": "s", "alias": "c", "target": "c", "prefix": "notes", "level": "view"})
	if got := level(); got != "view" {
		t.Fatalf("as self through a binding at view: level %v, want view", got)
	}
}
