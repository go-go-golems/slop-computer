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
