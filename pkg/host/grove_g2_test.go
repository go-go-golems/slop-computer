package host

import (
	"strings"
	"testing"
)

// G2-10 (SLOP3-027 round g-2): a delegate limited to some stores acts only
// on them. It makes no store (store new, import folder), mounts nothing and
// sets no policy even with admin power; the refusal says who may. A person's
// login without a store list still makes stores. In a Grove lab nothing
// but the actor writes, not even under a collection Grove does not use.
func TestStoreLimitedDelegateMakesNoStore(t *testing.T) {
	h, ada := groveLab(t)
	out := h.call(ada, "delegate.new", map[string]any{"name": "T2 cell", "store": "lab-cw", "level": "interact", "hours": 24}).(map[string]any)
	cell := out["secret"].(string)
	e := h.fail(cell, "store.new", map[string]any{"id": "probe-store"}, "permission_denied")
	if msg := asJSON(e); !strings.Contains(msg, "store.new acts outside the stores this delegate is limited to (lab-cw)") ||
		!strings.Contains(msg, "a store is made, mounted or the platform changed from a person's session (the browser) or a delegate without a store list") {
		t.Errorf("store new from a lab-cw delegate: %s", msg)
	}
	if d := docBody(h, ada, "lab-cw", "q/T2"); d == nil {
		t.Fatal("the lab is gone")
	}
	h.fail(cell, "import.folder", map[string]any{"store": "probe-2", "bundle": map[string]any{"meta": map[string]any{}, "files": []any{}}}, "permission_denied")
	for _, id := range []string{"probe-store", "probe-2"} {
		if st, _ := api(t, h, ada, "store.show", map[string]any{"store": id}); st == 200 {
			t.Errorf("%s was made", id)
		}
	}
	// a platform admin's delegate limited to one store, with admin power
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	ad := h.call(admin, "delegate.new", map[string]any{"name": "lab admin", "store": "lab-cw", "admin": true, "days": 1}).(map[string]any)["secret"].(string)
	e = h.fail(ad, "mount.set", map[string]any{"host": h.cfg.Hosts.Live[0], "path": "/probe", "store": "lab-cw"}, "permission_denied")
	if !strings.Contains(asJSON(e), "mount.set acts outside the stores") {
		t.Errorf("mount set from a lab-cw admin delegate: %v", e)
	}
	// reading the platform is still allowed; a login without a store list makes stores
	h.call(ad, "store.ls", nil)
	h.call(ada, "store.new", map[string]any{"id": "ada-notes"})

	// Grove: a write under a collection Grove does not use is the actor's too
	if st, body := api(t, h, cell, "docs.set", map[string]any{"store": "lab-cw", "path": "scratch/foo", "data": map[string]any{"x": 1}}); st == 200 {
		t.Errorf("the cell wrote scratch/foo: %v", body)
	}
	if st, body := api(t, h, ada, "docs.set", map[string]any{"store": "lab-cw", "path": "scratch/foo", "data": map[string]any{"x": 1}}); st == 200 {
		t.Errorf("the owner wrote scratch/foo: %v", body)
	}
}
