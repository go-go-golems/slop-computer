package host

import (
	"encoding/json"
	"testing"
)

// Scratch trace for the SLOP3-028 authorization evidence (not part of the repo).
func TestZZTraceDocsSet(t *testing.T) {
	h := newHarness(t)
	owner := h.tokenFor("olga@example.com", "read", "write")
	h.call(owner, "store.new", map[string]any{"id": "shared"})
	rw := h.tokenFor("mia@example.com", "read", "write")
	ro := h.tokenFor("mia@example.com", "read")
	who := h.call(rw, "whoami", map[string]any{}).(map[string]any)
	mia, _ := who["id"].(string)
	if mia == "" {
		if p, ok := who["person"].(map[string]any); ok {
			mia, _ = p["id"].(string)
		}
	}
	dump := func(label string, v any) { b, _ := json.MarshalIndent(v, "", "  "); t.Logf("%s:\n%s", label, b) }
	dump("whoami", who)
	// before any grant
	st, out := api(t, h, rw, "docs.set", map[string]any{"store": "shared", "path": "notes/a", "data": map[string]any{"n": 1}})
	dump("rw docs.set, no grant ("+itoa(st)+")", out)
	// view grant: passes the floor, fails the default write rule (interact)
	h.call(owner, "grant.set", map[string]any{"store": "shared", "subject": mia, "level": "view"})
	st, out = api(t, h, rw, "docs.set", map[string]any{"store": "shared", "path": "notes/a", "data": map[string]any{"n": 1}})
	dump("rw docs.set, view grant ("+itoa(st)+")", out)
	// interact grant
	h.call(owner, "grant.set", map[string]any{"store": "shared", "subject": mia, "level": "interact"})
	st, out = api(t, h, rw, "docs.set", map[string]any{"store": "shared", "path": "notes/a", "data": map[string]any{"n": 1}})
	dump("rw docs.set, interact grant ("+itoa(st)+")", out)
	st, out = api(t, h, ro, "docs.set", map[string]any{"store": "shared", "path": "notes/a", "data": map[string]any{"n": 2}})
	dump("ro docs.set, interact grant ("+itoa(st)+")", out)
	st, out = api(t, h, ro, "docs.get", map[string]any{"store": "shared", "path": "notes/a"})
	dump("ro docs.get, interact grant ("+itoa(st)+")", out)
	st, out = api(t, h, rw, "explain.can", map[string]any{"store": "shared", "action": "doc.write"})
	dump("rw explain.can doc.write ("+itoa(st)+")", out)
	st, out = api(t, h, ro, "explain.can", map[string]any{"store": "shared", "path": "notes/a", "op": "write"})
	dump("ro explain.can path write ("+itoa(st)+")", out)
	// missing required argument / unknown argument
	st, out = api(t, h, rw, "docs.set", map[string]any{"path": "notes/a"})
	dump("rw docs.set, no store ("+itoa(st)+")", out)
	st, out = api(t, h, rw, "docs.set", map[string]any{"store": "shared", "path": "notes/a", "data": map[string]any{}, "bogus": 1})
	dump("rw docs.set, unknown arg ("+itoa(st)+")", out)
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }
