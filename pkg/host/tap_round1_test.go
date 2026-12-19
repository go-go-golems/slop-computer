package host

import (
	"strings"
	"testing"
)

// Fixtures from round 1 of the OG persona runs (SLOP3-055, SLOP3-056), on a real
// server, as the OG was: a person with interact on a Tap store (the OG's delegate
// level). Each failed on 127ed441 the way the agents saw it fail.
func TestTapRound1(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	og := h.tokenFor("og@example.com", "read", "write")
	for _, s := range []string{"t1", "t2"} {
		h.call(admin, "store.new", map[string]any{"id": s})
		h.push(admin, map[string]any{"store": s, "files": appDir(t, "tap")})
		h.call(admin, "grant.set", map[string]any{"store": s, "subject": personID(t, h, "og@example.com"), "level": "interact"})
	}
	// each subtest reports its own failure (h.call would stop the whole test)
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
	verbFails := func(tok, store, path string, values map[string]any, code string) map[string]any {
		cur.Helper()
		st, out := do(tok, "app.verb", map[string]any{"store": store, "verb": path, "values": values})
		e, _ := out["error"].(map[string]any)
		if st == 200 || e == nil || e["code"] != code {
			cur.Fatalf("%s %v: want %s, got %d %v", path, values, code, st, out)
		}
		return e
	}
	call := func(tok, action string, args map[string]any) any {
		cur.Helper()
		st, out := do(tok, "actor.call", map[string]any{"store": "t1", "action": action, "args": args})
		if st != 200 {
			cur.Fatalf("%s %v: %d %v", action, args, st, out)
		}
		return out["result"]
	}
	sub := func(name string, f func(t *testing.T)) {
		t.Run(name, func(t *testing.T) { was := cur; cur = t; defer func() { cur = was }(); f(t) })
	}
	call(og, "runStart", map[string]any{"id": "baseline"})
	for i := 0; i < 5; i++ {
		call(og, "push", map[string]any{"type": "pantry.request", "data": map[string]any{"route": "/items", "ms": 100 + i, "commit": "abc"}})
	}
	call(og, "runStart", map[string]any{"id": "fix1"})
	for i := 0; i < 3; i++ {
		call(og, "push", map[string]any{"type": "pantry.request", "data": map[string]any{"route": "/items", "ms": 5 + i}})
	}

	sub("board save creates a board, then updates it", func(t *testing.T) {
		code := "dash('first').view(ui.stat(tap.events('pantry.request').count()).id('n')).register()"
		r := asJSON(verb(og, "t1", "board save", map[string]any{"code": code}))
		if !strings.Contains(r, `"created":true`) || !strings.Contains(r, `"saved":"first"`) {
			t.Fatalf("first save: %s", r)
		}
		r = asJSON(verb(og, "t1", "board save", map[string]any{"code": code}))
		if !strings.Contains(r, `"created":false`) {
			t.Fatalf("second save: %s", r)
		}
	})

	sub("a save from a stale board show is refused", func(t *testing.T) {
		code := "dash('shared').view(ui.stat(tap.events('pantry.request').count()).id('n')).register()"
		verb(og, "t1", "board save", map[string]any{"code": code})
		shown := verb(og, "t1", "board show", map[string]any{"name": "shared"}).(string)
		if !strings.Contains(shown, "version") {
			t.Fatalf("board show names no version: %s", shown)
		}
		verb(og, "t1", "board set", map[string]any{"name": "shared", "path": "n.title", "value": "edited in the page"})
		e := verbFails(og, "t1", "board save", map[string]any{"code": shown}, "conflict")
		if !strings.Contains(asJSON(e), "board show shared") {
			t.Fatalf("conflict names no way out: %v", e)
		}
	})

	sub("SQL with aliases and functions named like statements", func(t *testing.T) {
		// round 1 wrote "AS commit": not SQL (COMMIT is a keyword), and the check said
		// "contains COMMIT"; now SQLite's error, with how to name it
		for _, q := range []string{
			`SELECT json_extract(data,'$.commit') AS "commit" FROM events WHERE type='pantry.request'`,
			"SELECT replace(type, '.', '_') AS t, count(*) AS n FROM events GROUP BY 1",
			"WITH r AS (SELECT run, count(*) AS n FROM events GROUP BY run) SELECT * FROM r",
		} {
			if rows := call(og, "query", map[string]any{"sql": q}).(map[string]any)["rows"].([]any); len(rows) == 0 {
				t.Fatalf("%s: no rows", q)
			}
		}
		st, out := do(og, "actor.call", map[string]any{"store": "t1", "action": "query", "args": map[string]any{"sql": "SELECT json_extract(data,'$.commit') AS commit FROM events"}})
		if st == 200 || !strings.Contains(asJSON(out), `AS \"commit\"`) || strings.Contains(asJSON(out), "read-only") {
			t.Fatalf("an alias named commit: %d %v", st, out)
		}
	})

	sub("endpoint names the events URL, never a credential", func(t *testing.T) {
		live := h.cfg.Hosts.Live[0]
		do(admin, "mount.set", map[string]any{"host": live, "path": "/t1", "store": "t1", "api": map[string]any{
			"prefix": "/api", "routes": []any{"POST /api/events", "GET /api/head", "GET /api/boards/:name/contract"},
			"middleware": []any{map[string]any{"name": "apiToken", "config": map[string]any{"required": true}}}}})
		r := asJSON(verb(og, "t1", "endpoint", map[string]any{}))
		if !strings.Contains(r, "/t1/api/events") || !strings.Contains(r, `"allowed":"yes"`) || strings.Contains(r, "slp_") {
			t.Fatalf("endpoint: %s", r)
		}
		if r := asJSON(verb(og, "t2", "endpoint", map[string]any{})); !strings.Contains(r, "batch") {
			t.Fatalf("endpoint of an unmounted store: %s", r)
		}
	})

	sub("status shows each run of a type with its newest event", func(t *testing.T) {
		r := asJSON(verb(og, "t1", "status", map[string]any{"type": "pantry.request"}))
		if !strings.Contains(r, `"baseline"`) || !strings.Contains(r, `"fix1"`) || !strings.Contains(r, `"events":5`) {
			t.Fatalf("status: %s", r)
		}
	})

	sub("board check --data reports each panel's rows", func(t *testing.T) {
		code := "dash('chk').view(ui.row(ui.stat(tap.events('pantry.request').count()).id('reqs'), ui.stat(tap.events('nothing.here').count()).id('none'), ui.table(tap.events('pantry.request').where(e => e.data.route.eq('/none'))).id('empty'))).register()"
		r := asJSON(verb(og, "t1", "board check", map[string]any{"code": code, "data": true}))
		if !strings.Contains(r, "reqs") || !strings.Contains(r, "empty") || !strings.Contains(r, "no rows") {
			t.Fatalf("board check --data: %s", r)
		}
	})

	sub("examples show --source is the board's JavaScript only", func(t *testing.T) {
		src := verb(og, "t1", "examples show", map[string]any{"name": "kernel-boot", "source": true}).(string)
		if !strings.Contains(src, "dash(") {
			t.Fatalf("examples show --source: %s", src)
		}
		for _, line := range strings.Split(src, "\n") {
			if strings.HasPrefix(strings.TrimSpace(line), "#") {
				t.Fatalf("a # line in --source: %q", line)
			}
		}
	})

	sub("handler show: the spec, its rows and what it emitted", func(t *testing.T) {
		verb(admin, "t1", "handler install", map[string]any{"code": "handler('per-run').on('pantry.request').key(e => e.run).reduce((s, e, c) => { if (e.data.ms > 100) c.emit('alert.slow', { ms: e.data.ms }); return { n: s.n + 1 }; }, { n: 0 })"})
		waitFor(t, "per-run live", func() bool {
			r := asJSON(call(admin, "handlers", map[string]any{}))
			if strings.Contains(r, `"state":"live"`) {
				return true
			}
			do(admin, "alarm.fire", map[string]any{"store": "t1", "name": "build"})
			return false
		})
		// a replay emits nothing; a live event over 100 ms does
		if r := asJSON(verb(og, "t1", "handler show", map[string]any{"name": "per-run"})); !strings.Contains(r, "nothing yet") || !strings.Contains(r, "e.run") {
			t.Fatalf("handler show after the build: %s", r)
		}
		call(og, "push", map[string]any{"type": "pantry.request", "data": map[string]any{"route": "/items", "ms": 250}})
		waitFor(t, "an alert.slow", func() bool {
			if strings.Contains(asJSON(verb(og, "t1", "handler show", map[string]any{"name": "per-run"})), "alert.slow ×1") {
				return true
			}
			do(admin, "alarm.fire", map[string]any{"store": "t1", "name": "live"})
			return false
		})
	})
}
