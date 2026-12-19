package host

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

// Fixtures from round 2 of the OG persona runs (SLOP3-057), on a real server with an
// interact user, as the OG was. Each failed on 489be8b8 the way the agents saw it fail.
func TestTapRound2(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	og := h.tokenFor("og@example.com", "read", "write")
	for _, s := range []string{"t1", "t2"} {
		h.call(admin, "store.new", map[string]any{"id": s})
		h.push(admin, map[string]any{"store": s, "files": appDir(t, "tap")})
		h.call(admin, "grant.set", map[string]any{"store": s, "subject": personID(t, h, "og@example.com"), "level": "interact"})
	}
	cur := t
	do := func(tok, v string, args map[string]any) (int, map[string]any) {
		cur.Helper()
		return api(cur, h, tok, v, args)
	}
	verb := func(tok, store, path string, values map[string]any) any {
		cur.Helper()
		st, out := do(tok, "app.verb", map[string]any{"store": store, "verb": path, "values": values})
		if st != 200 {
			cur.Fatalf("%s %v: %d %v", path, values, st, out)
		}
		return out["result"].(map[string]any)["result"]
	}
	verbFails := func(tok, store, path string, values map[string]any, code string) string {
		cur.Helper()
		st, out := do(tok, "app.verb", map[string]any{"store": store, "verb": path, "values": values})
		e, _ := out["error"].(map[string]any)
		if st == 200 || e == nil || e["code"] != code {
			cur.Fatalf("%s %v: want %s, got %d %v", path, values, code, st, out)
		}
		m, _ := e["message"].(string)
		return m
	}
	call := func(tok, store, action string, args map[string]any) any {
		cur.Helper()
		st, out := do(tok, "actor.call", map[string]any{"store": store, "action": action, "args": args})
		if st != 200 {
			cur.Fatalf("%s %v: %d %v", action, args, st, out)
		}
		return out["result"]
	}
	sub := func(name string, f func(t *testing.T)) {
		t.Run(name, func(t *testing.T) { was := cur; cur = t; defer func() { cur = was }(); f(t) })
	}
	call(og, "t1", "runStart", map[string]any{"id": "baseline"})
	call(og, "t1", "push", map[string]any{"type": "test.suite", "data": map[string]any{"tests": 8, "fail": 0, "ms": 1671.7}})
	for i := 0; i < 3; i++ {
		call(og, "t1", "push", map[string]any{"type": "pantry.request", "data": map[string]any{"route": "/items", "ms": 100 + i}})
	}
	call(og, "t1", "runStart", map[string]any{"id": "fix1"})
	call(og, "t1", "push", map[string]any{"type": "pantry.request", "data": map[string]any{"route": "/items", "ms": 5}})

	// r2b/flaky-tests: the board showed "0 tests (this run)" (the alphabetically first key)
	sub("board check --data shows the value a stat displays", func(t *testing.T) {
		code := "const q = tap.events('test.suite').agg({ tests: e => e.data.tests.max(), failed: e => e.data.fail.max(), ms: e => e.data.ms.max() })\n" +
			"dash('suite').view(ui.stat(q).label('tests (this run)').id('n')).register()"
		r := asJSON(verb(og, "t1", "board check", map[string]any{"code": code, "data": true}))
		if !strings.Contains(r, "8 (tests)") {
			t.Fatalf("board check --data: %s", r)
		}
	})

	// r2c/instrument-live: a board of run lists printed "every panel has rows"
	sub("board check --data does not pass a board it did not check", func(t *testing.T) {
		code := "dash('scratch-runs').view(ui.grid(ui.runs(tap.runs().latest(10)))).register()"
		r := asJSON(verb(og, "t1", "board check", map[string]any{"code": code, "data": true}))
		if strings.Contains(r, "every panel has rows") || !strings.Contains(r, "no panel was checked") {
			t.Fatalf("board check --data: %s", r)
		}
	})

	// r2a/instrument-live: ▶ format: Cannot read properties of undefined (reading 'method'), 25 page calls
	sub("board check --data reports a callback that throws", func(t *testing.T) {
		code := "dash('tl').view(ui.tail(tap.events('pantry.request').select(e => ({ route: e.data.route, ms: e.data.ms }))).format(e => e.data.method).id('reqs')).register()"
		r := asJSON(verb(og, "t1", "board check", map[string]any{"code": code, "data": true}))
		if !strings.Contains(r, "format: Cannot read properties of undefined") {
			t.Fatalf("board check --data: %s", r)
		}
	})

	sub("board inspect returns the board as data", func(t *testing.T) {
		verb(og, "t1", "board save", map[string]any{"code": "dash('insp').view(ui.stat(tap.events('pantry.request').count()).id('n')).register()"})
		r := asJSON(verb(og, "t1", "board inspect", map[string]any{"name": "insp"}))
		for _, want := range []string{`"version":`, `"panels":`, `"overrides":`, `"reads":["pantry.request"]`} {
			if !strings.Contains(r, want) {
				t.Fatalf("board inspect: no %s in %s", want, r)
			}
		}
	})

	// r2c/flaky-tests: the page agent's board was replaced by the OG's file
	sub("a save without a version over the page agent's board is refused", func(t *testing.T) {
		h.call(admin, "docs.set", map[string]any{"store": "t1", "path": "boards/agentb", "data": map[string]any{
			"name": "agentb", "title": "", "group": "agent", "source": "dash('agentb').view(ui.stat(tap.events('pantry.request').count()).id('n')).register()",
			"overrides": []any{}, "by": "agent", "at": time.Now().UnixMilli()}})
		code := "dash('agentb').view(ui.table(tap.events('pantry.request')).id('t')).register()"
		m := verbFails(og, "t1", "board save", map[string]any{"code": code}, "conflict")
		if !strings.Contains(m, "last saved by agent") || !strings.Contains(m, "--if-version") {
			t.Fatalf("message: %s", m)
		}
		d := h.call(admin, "docs.get", map[string]any{"store": "t1", "path": "boards/agentb"}).(map[string]any)
		verb(og, "t1", "board save", map[string]any{"code": code, "if_version": d["version"]})
		// the CLI's own save, saved again: no version needed
		verb(og, "t1", "board save", map[string]any{"code": code})
	})

	// r2a/b/c oversell-alert: before the first order, the person relayed what the board and alert expect
	sub("status on an empty store lists declared types, boards and handlers", func(t *testing.T) {
		verb(og, "t2", "describe", map[string]any{"type": "order", "summary": "one order attempt", "field": []any{"status=HTTP status"}})
		verb(og, "t2", "board save", map[string]any{"code": "dash('orders').view(ui.stat(tap.events('order').count()).id('n')).register()"})
		verb(admin, "t2", "handler install", map[string]any{"code": "handler('order-5xx').on('order').where(e => e.data.status >= 500).reduce((s) => ({ n: s.n + 1 }), { n: 0 })"})
		r := asJSON(verb(og, "t2", "status", map[string]any{}))
		for _, want := range []string{"(declared)", "one order attempt", "(board)", "orders reads order", "(handler)", "order-5xx listens to order"} {
			if !strings.Contains(r, want) {
				t.Fatalf("status: no %q in %s", want, r)
			}
		}
	})

	sub("peek --run", func(t *testing.T) {
		r := asJSON(verb(og, "t1", "peek", map[string]any{"type": "pantry.request", "run": "baseline", "limit": 10}))
		if strings.Contains(r, `"fix1"`) || !strings.Contains(r, `"baseline"`) {
			t.Fatalf("peek --run baseline: %s", r)
		}
	})

	// r2b/instrument-live: pantry posted to the control host and logged "Tap answered 404: 404 page not found"
	sub("a POST of events to the control host names the live host", func(t *testing.T) {
		req, _ := http.NewRequest("POST", h.ts.URL+"/t1/api/events", strings.NewReader(`{"type":"x","data":{}}`))
		req.Host = h.cfg.Hosts.Main
		req.Header.Set("Authorization", "Bearer "+og)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		_ = res.Body.Close()
		if res.StatusCode != 404 || !strings.Contains(string(body), h.cfg.Hosts.Live[0]+"/t1/api/events") {
			t.Fatalf("%d %s", res.StatusCode, body)
		}
	})

	sub("reset without admin names the run-based alternative", func(t *testing.T) {
		m := verbFails(og, "t1", "reset", map[string]any{"confirm": "reset"}, "permission_denied")
		if !strings.Contains(m, "run start") {
			t.Fatalf("message: %s", m)
		}
	})

	sub("SQL with a PostgreSQL cast names CAST", func(t *testing.T) {
		m := verbFails(og, "t1", "sql", map[string]any{"query": "SELECT json_extract(data, '$.ms')::numeric AS ms FROM events"}, "invalid_argument")
		if !strings.Contains(m, "CAST(") {
			t.Fatalf("message: %s", m)
		}
	})
}
