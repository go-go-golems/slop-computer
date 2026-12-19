package host

import (
	"strings"
	"testing"
)

// Board contracts (SLOP3-058): declared event types and docs in board source, the store's
// declarations, the contract on the CLI and over HTTP. On a real server with an interact
// user, as a coding agent has.
func TestTapContract(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	og := h.tokenFor("og@example.com", "read", "write")
	for _, s := range []string{"c1"} {
		h.call(admin, "store.new", map[string]any{"id": s})
		h.push(admin, map[string]any{"store": s, "files": appDir(t, "tap")})
		h.call(admin, "grant.set", map[string]any{"store": s, "subject": personID(t, h, "og@example.com"), "level": "interact"})
	}
	cur := t
	verb := func(tok, store, path string, values map[string]any) any {
		cur.Helper()
		st, out := api(cur, h, tok, "app.verb", map[string]any{"store": store, "verb": path, "values": values})
		if st != 200 {
			cur.Fatalf("%s %v: %d %v", path, values, st, out)
		}
		return out["result"].(map[string]any)["result"]
	}
	sub := func(name string, f func(t *testing.T)) {
		t.Run(name, func(t *testing.T) { was := cur; cur = t; defer func() { cur = was }(); f(t) })
	}
	const board = "const req = tap.type('pantry.request', { doc: 'One per HTTP request.', fields: { route: 'string', ms: { type: 'number', unit: 'ms' }, status: 'int' } })\n" +
		"dash('pantry').doc('Answers: is pantry healthy?').view(ui.grid(\n" +
		"  ui.chart.line(tap.events(req).bucket('10s').agg({ p95: e => e.data.lat_ms.p(95) })).x('t').y('p95').id('p95'),\n" +
		"  ui.stat(tap.events(req).where(e => e.data.status.gte(500)).count()).label('errors').id('errors'),\n" +
		")).register()"

	sub("board check and board save print build warnings", func(t *testing.T) {
		r := asJSON(verb(og, "c1", "board check", map[string]any{"code": board}))
		if !strings.Contains(r, "lat_ms is not a declared field of pantry.request") {
			t.Fatalf("board check: %s", r)
		}
		r = asJSON(verb(og, "c1", "board check", map[string]any{"code": board, "data": true}))
		if !strings.Contains(r, "lat_ms is not a declared field") {
			t.Fatalf("board check --data: %s", r)
		}
		r = asJSON(verb(og, "c1", "board save", map[string]any{"code": board}))
		if !strings.Contains(r, `"warnings"`) || !strings.Contains(r, "lat_ms") {
			t.Fatalf("board save: %s", r)
		}
	})
}
