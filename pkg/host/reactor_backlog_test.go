package host

import (
	"fmt"
	"testing"
)

// A reactor whose selector matches rarely is far behind the log when its
// commit comes (review on PR #65): it reads every page up to that commit,
// over as many turns as its budget needs, and sees the commit once.
func TestReactorBacklog(t *testing.T) {
	for _, budget := range []int{0, 250} { // the default, and a budget of two pages
		t.Run(fmt.Sprint("budget ", budget), func(t *testing.T) {
			h := newHarness(t)
			h.a.ReactorBudget = budget
			admin := h.tokenFor("admin@example.com", "read", "write", "admin")
			h.call(admin, "store.new", map[string]any{"id": "rare"})
			h.push(admin, map[string]any{"store": "rare", "files": files(map[string]string{
				"app.json": `{"title":"Rare","actor":"actor.js"}`,
				"actor.js": `const db = use('db');
defineActor({ on: { 'doc:rare/*'(ctx, commit) {
  const c = db.doc('stats/seen').get();
  db.doc('stats/seen').set({ n: (c.exists ? c.data().n : 0) + 1, rev: commit.rev });
} } });`,
			})})
			for i := 0; i < 450; i++ {
				h.call(admin, "docs.set", map[string]any{"store": "rare", "path": fmt.Sprintf("other/o%d", i), "data": map[string]any{"i": i}})
			}
			h.call(admin, "docs.set", map[string]any{"store": "rare", "path": "rare/x", "data": map[string]any{}})
			waitFor(t, "the reactor to reach the commit", func() bool {
				b := docBody(h, admin, "rare", "stats/seen")
				return b != nil && b["n"] == 1.0
			})
		})
	}
}
