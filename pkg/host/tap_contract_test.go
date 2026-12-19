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

	typeDoc := func(typ string) map[string]any {
		code, res := api(cur, h, admin, "docs.get", map[string]any{"store": "c1", "path": "types/" + typ})
		if code != 200 {
			return nil
		}
		b, _ := res["result"].(map[string]any)["body"].(map[string]any)
		return b
	}
	boardsOf := func(typ string) map[string]any {
		d := typeDoc(typ)
		if d == nil {
			return nil
		}
		b, _ := d["boards"].(map[string]any)
		return b
	}

	// the board saved above declared pantry.request; the actor publishes it to types/
	sub("saving a board publishes its declared types; fields answers before any event", func(t *testing.T) {
		waitFor(t, "types/pantry.request.boards.pantry", func() bool { return boardsOf("pantry.request")["pantry"] != nil })
		r := asJSON(verb(og, "c1", "fields", map[string]any{"type": "pantry.request"}))
		for _, want := range []string{`"field":"route"`, `"declared":"string"`, `"field":"ms"`, `"unit":"ms"`, `"field":"status"`, `"declared":"int"`} {
			if !strings.Contains(r, want) {
				t.Fatalf("fields pantry.request: %s (no %s)", r, want)
			}
		}
		if r := asJSON(verb(og, "c1", "status", map[string]any{"all": true})); !strings.Contains(r, "pantry.request") || !strings.Contains(r, "3 fields declared by board pantry") {
			t.Fatalf("status --all: %s", r)
		}
	})

	sub("a declaration removed from a board, or its board removed, leaves the store", func(t *testing.T) {
		verb(og, "c1", "board save", map[string]any{"code": "tap.type('x.only', { fields: { a: 'int' } })\ndash('xb').view(ui.stat(tap.events('x.only').count()).id('n')).register()"})
		waitFor(t, "types/x.only", func() bool { return boardsOf("x.only")["xb"] != nil })
		verb(og, "c1", "board save", map[string]any{"code": "dash('xb').view(ui.stat(tap.events('x.only').count()).id('n')).register()"})
		waitFor(t, "types/x.only gone", func() bool { return typeDoc("x.only") == nil })
		verb(og, "c1", "board save", map[string]any{"code": "tap.type('pantry.request', { fields: { status: 'string' } })\ndash('other').view(ui.stat(tap.events('pantry.request').count()).id('n')).register()"})
		waitFor(t, "types/pantry.request.boards.other", func() bool { return boardsOf("pantry.request")["other"] != nil })
		// two boards disagree on status: a board that reads the type hears of it
		if r := asJSON(verb(og, "c1", "board check", map[string]any{"name": "pantry"})); !strings.Contains(r, "status: board:other declares string, board:pantry declares int") {
			t.Fatalf("board check pantry: %s", r)
		}
		verb(og, "c1", "board rm", map[string]any{"name": "other"})
		waitFor(t, "board other's declaration gone", func() bool { b := boardsOf("pantry.request"); return b != nil && b["other"] == nil && b["pantry"] != nil })
	})

	// boards saved before the app (or this feature) existed: setup publishes them, once per version
	sub("setup publishes boards that were saved before", func(t *testing.T) {
		h.call(admin, "store.new", map[string]any{"id": "c2"})
		h.call(admin, "docs.set", map[string]any{"store": "c2", "path": "boards/old", "data": map[string]any{"name": "old", "source": "tap.type('old.kind', { fields: { v: 'number' } })\ndash('old').view(ui.stat(tap.events('old.kind').count()).id('n')).register()"}})
		h.call(admin, "docs.set", map[string]any{"store": "c2", "path": "boards/broken", "data": map[string]any{"name": "broken", "source": "dash('broken').view(ui.nothing()).register()"}})
		h.push(admin, map[string]any{"store": "c2", "files": appDir(t, "tap")})
		waitFor(t, "types/old.kind in c2", func() bool {
			code, res := api(t, h, admin, "docs.get", map[string]any{"store": "c2", "path": "types/old.kind"})
			return code == 200 && res["result"].(map[string]any)["body"].(map[string]any)["boards"] != nil
		})
	})
}
