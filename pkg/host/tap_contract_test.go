package host

import (
	"encoding/json"
	"io"
	"net/http"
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
		waitFor(t, "board other's declaration gone", func() bool {
			b := boardsOf("pantry.request")
			return b != nil && b["other"] == nil && b["pantry"] != nil
		})
	})

	sub("board contract: the CLI prints the contract, --json the object", func(t *testing.T) {
		verb(og, "c1", "push", map[string]any{"type": "pantry.request", "set": []string{"route=/items/:id", "ms=4.5", "status=ok"}})
		r := asJSON(verb(og, "c1", "board contract", map[string]any{"name": "pantry"}))
		for _, want := range []string{"# Board pantry", "## What to send", "### pantry.request", "| ms | number | ms |", "kind differs: declared int, events carry string", "lat_ms", "slop tap c1 board check pantry --data"} {
			if !strings.Contains(r, want) {
				t.Fatalf("board contract: no %q in %s", want, r)
			}
		}
		// a text verb: --json prints the object as JSON text
		j, _ := verb(og, "c1", "board contract", map[string]any{"name": "pantry", "json": true}).(string)
		var c map[string]any
		if err := json.Unmarshal([]byte(j), &c); err != nil || c["board"] != "pantry" || !strings.Contains(j, `"status": "kind differs"`) {
			t.Fatalf("board contract --json: %v %s", err, j)
		}
	})

	sub("GET /api/boards/:name/contract on a mount with an API policy", func(t *testing.T) {
		live := h.cfg.Hosts.Live[0]
		h.call(admin, "mount.set", map[string]any{"host": live, "path": "/c1", "store": "c1", "api": map[string]any{"prefix": "/api", "routes": []string{"POST /api/events", "GET /api/head", "GET /api/boards/:name/contract"}, "middleware": []map[string]any{{"name": "apiToken", "config": map[string]any{"required": true}}}}})
		get := func(path, tok, accept string) (int, string) {
			req, _ := http.NewRequest("GET", h.ts.URL+"/c1"+path, nil)
			req.Host = live
			if tok != "" {
				req.Header.Set("Authorization", "Bearer "+tok)
			}
			if accept != "" {
				req.Header.Set("Accept", accept)
			}
			res, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			b, _ := io.ReadAll(res.Body)
			return res.StatusCode, res.Header.Get("Content-Type") + "\n" + string(b)
		}
		if r := asJSON(verb(og, "c1", "endpoint", nil)); !strings.Contains(r, "/c1/api/boards/:name/contract") || !strings.Contains(r, "a board's contract") {
			t.Fatalf("endpoint lists no contract route: %s", r)
		}
		code, body := get("/api/boards/pantry/contract", og, "")
		if code != 200 || !strings.HasPrefix(body, "text/plain") || !strings.Contains(body, "# Board pantry") || !strings.Contains(body, "/c1/api/events") {
			t.Fatalf("GET contract: %d %s", code, body)
		}
		code, body = get("/api/boards/pantry/contract?format=json", og, "")
		if code != 200 || !strings.Contains(body, `"board":"pantry"`) {
			t.Fatalf("GET contract json: %d %s", code, body)
		}
		if code, body = get("/api/boards/pantry/contract", "", ""); code != 401 {
			t.Fatalf("GET contract without a token: %d %s", code, body)
		}
		if code, body = get("/api/boards/nope/contract", og, ""); code != 404 || !strings.Contains(body, "pantry") {
			t.Fatalf("GET contract of no board: %d %s", code, body)
		}
	})

	sub("events that do not match their declaration are stored, with warnings in the answer", func(t *testing.T) {
		verb(og, "c1", "board save", map[string]any{"code": "tap.type('job.done', { run: 'required', fields: { ms: 'number', state: { type: 'string', values: ['ok', 'failed'] }, id: { type: 'string', required: true } } })\ndash('jobs').view(ui.stat(tap.events('job.done').count()).id('n')).register()"})
		waitFor(t, "types/job.done", func() bool { return boardsOf("job.done")["jobs"] != nil })
		r := asJSON(verb(og, "c1", "push", map[string]any{"type": "job.done", "set": []string{"ms=fast", "state=done"}}))
		for _, want := range []string{`job.done: ms is declared number, got string, e.g. \"fast\"`, `job.done: state is not one of the declared values ok, failed, e.g. \"done\"`, "job.done: id is required", "job.done: events need a run (board jobs shows one run at a time)"} {
			if !strings.Contains(r, want) {
				t.Fatalf("push: no %q in %s", want, r)
			}
		}
		verb(og, "c1", "run start", map[string]any{"id": "r1"})
		if r := asJSON(verb(og, "c1", "push", map[string]any{"type": "job.done", "run": "r1", "set": []string{"ms=12", "state=ok", "id=a1"}})); strings.Contains(r, "warnings") {
			t.Fatalf("a matching push warned: %s", r)
		}
		st, out := api(t, h, og, "app.verb", map[string]any{"store": "c1", "verb": "batch", "values": map[string]any{"json": `{"type":"job.done","run":"r1","data":{"ms":"1","id":"a"}}` + "\n" + `{"type":"job.done","run":"r1","data":{"ms":"2","id":"b"}}` + "\n" + `{"type":"other.kind","data":{}}`}})
		if b := asJSON(out); st != 200 || !strings.Contains(b, `job.done: ms is declared number, got string, e.g. \"1\" (2 events)`) {
			t.Fatalf("batch: %d %s", st, b)
		}
	})

	// boards saved before the app (or this feature) existed: setup publishes the ones saved with
	// their facts (hand-made here), and skips the rest without breaking the version
	sub("setup publishes boards saved with facts; boards without facts are skipped", func(t *testing.T) {
		h.call(admin, "store.new", map[string]any{"id": "c2"})
		h.call(admin, "docs.set", map[string]any{"store": "c2", "path": "boards/old", "data": map[string]any{"name": "old", "source": "dash('old').view(ui.stat(1)).register()",
			"facts": map[string]any{"board": "old", "types": []any{map[string]any{"type": "old.kind", "decl": map[string]any{"run": "optional", "fields": []any{[]any{"v", map[string]any{"type": "number"}}}}}}}}})
		h.call(admin, "docs.set", map[string]any{"store": "c2", "path": "boards/nofacts", "data": map[string]any{"name": "nofacts", "source": "tap.type('nf.kind', { fields: { a: 'int' } })\ndash('nofacts').view(ui.stat(1)).register()"}})
		h.call(admin, "docs.set", map[string]any{"store": "c2", "path": "boards/garbage", "data": map[string]any{"name": "garbage", "source": "x", "facts": "not facts"}})
		h.push(admin, map[string]any{"store": "c2", "files": appDir(t, "tap")})
		waitFor(t, "types/old.kind in c2", func() bool {
			code, res := api(t, h, admin, "docs.get", map[string]any{"store": "c2", "path": "types/old.kind"})
			return code == 200 && res["result"].(map[string]any)["body"].(map[string]any)["boards"] != nil
		})
		if code, _ := api(t, h, admin, "docs.get", map[string]any{"store": "c2", "path": "types/nf.kind"}); code == 200 {
			t.Fatal("a board without facts was published: the actor evaluated its source")
		}
	})

	// the review's exploit: board source an interact user writes never runs in the actor (as the
	// store, where it could reach sql and db)
	sub("board source written at interact does not run in the actor", func(t *testing.T) {
		verb(og, "c1", "push", map[string]any{"type": "keep.me", "set": []string{"a=1"}})
		evil := "sql.run('DELETE FROM events'); use('db').doc('handlers/evil').set({ x: 1 }); dash('evil').view(ui.stat(1)).register()"
		st, out := api(t, h, og, "docs.set", map[string]any{"store": "c1", "path": "boards/evil", "data": map[string]any{"name": "evil", "source": evil}})
		if st != 200 {
			t.Fatalf("docs.set boards/evil: %d %v", st, out)
		}
		// a later commit: the board reactor has seen boards/evil by the time this push answers
		verb(og, "c1", "push", map[string]any{"type": "keep.me", "set": []string{"a=2"}})
		if r := asJSON(verb(og, "c1", "status", map[string]any{"type": "keep.me"})); !strings.Contains(r, `"events":2`) {
			t.Fatalf("events after the evil board: %s", r)
		}
		if code, _ := api(t, h, admin, "docs.get", map[string]any{"store": "c1", "path": "handlers/evil"}); code == 200 {
			t.Fatal("board source ran in the actor: handlers/evil exists")
		}
		// the CLI computes facts from the source in the verb's runtime, where sql is not defined
		if st2, out2 := api(t, h, og, "app.verb", map[string]any{"store": "c1", "verb": "board contract", "values": map[string]any{"name": "evil"}}); st2 == 200 || !strings.Contains(asJSON(out2), "does not build") {
			t.Fatalf("board contract evil: %d %s", st2, asJSON(out2))
		}
	})

	sub("describe keeps the boards' declarations", func(t *testing.T) {
		verb(og, "c1", "describe", map[string]any{"type": "job.done", "summary": "a job finished"})
		if b := boardsOf("job.done"); b == nil || b["jobs"] == nil {
			t.Fatalf("describe dropped types/job.done.boards: %v", typeDoc("job.done"))
		}
		r := asJSON(verb(og, "c1", "push", map[string]any{"type": "job.done", "run": "r1", "set": []string{"ms=slow", "state=ok", "id=x"}}))
		if !strings.Contains(r, "ms is declared number") {
			t.Fatalf("no warning after describe: %s", r)
		}
	})

	sub("a push naming a run nobody started warns", func(t *testing.T) {
		r := asJSON(verb(og, "c1", "push", map[string]any{"type": "keep.me", "run": "nope-not-a-run", "set": []string{"a=3"}}))
		if !strings.Contains(r, "run nope-not-a-run was never started") {
			t.Fatalf("push --run nope-not-a-run: %s", r)
		}
	})
}
