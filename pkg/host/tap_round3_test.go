package host

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

// Fixtures from round 3 of the OG persona runs (SLOP3-057, after the round), on a real
// server with an interact user, as the OG was. Each failed on 1d62dc9b the way the agents
// saw it fail.
func TestTapRound3(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	og := h.tokenFor("og@example.com", "read", "write")
	for _, s := range []string{"t1", "t2"} {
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
	call := func(tok, store, action string, args map[string]any) any {
		cur.Helper()
		st, out := api(cur, h, tok, "actor.call", map[string]any{"store": store, "action": action, "args": args})
		if st != 200 {
			cur.Fatalf("%s %v: %d %v", action, args, st, out)
		}
		return out["result"]
	}
	sub := func(name string, f func(t *testing.T)) {
		t.Run(name, func(t *testing.T) { was := cur; cur = t; defer func() { cur = was }(); f(t) })
	}

	// r3b/flaky-tests: --set commit=68e5503 became +Inf ("json: unsupported value: +Inf"), three pushes
	sub("push --set keeps text that is not a plain number", func(t *testing.T) {
		verb(og, "t1", "push", map[string]any{"type": "ci.build", "set": []any{"commit=68e5503", "zip=01234", "id=12345678901234567890", "ms=12.5", "n=7", "neg=-3", "ok=true", "e=1e3"}})
		res := call(og, "t1", "query", map[string]any{"sql": "SELECT data FROM events WHERE type = 'ci.build'", "args": []any{}}).(map[string]any)
		var d map[string]any
		if err := json.Unmarshal([]byte(res["rows"].([]any)[0].(map[string]any)["data"].(string)), &d); err != nil {
			t.Fatal(err)
		}
		want := map[string]any{"commit": "68e5503", "zip": "01234", "id": "12345678901234567890", "ms": 12.5, "n": 7.0, "neg": -3.0, "ok": true, "e": "1e3"}
		for k, v := range want {
			if d[k] != v {
				t.Errorf("%s: got %#v, want %#v (all: %v)", k, d[k], v, d)
			}
		}
	})

	// r3c/instrument-live: "run=latest landed on leak-2-off, which has 0 events, so every panel is blank"
	sub("a board's latest run is the newest run with events", func(t *testing.T) {
		call(og, "t2", "runStart", map[string]any{"id": "lr-a"})
		for i := 0; i < 3; i++ {
			call(og, "t2", "push", map[string]any{"type": "lr.x", "data": map[string]any{"i": i}})
		}
		call(og, "t2", "runStart", map[string]any{"id": "lr-b"})
		code := "const run = param.select('run', tap.runs().latest(20), { default: 'latest' })\n" +
			"dash('lr').params(run).view(ui.stat(tap.events('lr.x').run(run).count()).label('events').id('n')).register()"
		r := asJSON(verb(og, "t2", "board check", map[string]any{"code": code, "data": true}))
		if !regexp.MustCompile(`n\s+stat\s+1\s+3\\n`).MatchString(r) || !strings.Contains(r, `run=\"lr-a\"`) {
			t.Fatalf("board check --data: %s", r)
		}
	})

	// r3b/oversell-alert: an alerts stat over tap.events('alert.orders') read "4,184" (the first event's seq)
	sub("board check --data says a stat shows a field of a raw event", func(t *testing.T) {
		code := "dash('al').view(ui.stat(tap.events('lr.x')).label('alerts').id('a')).register()"
		r := asJSON(verb(og, "t2", "board check", map[string]any{"code": code, "data": true}))
		if !strings.Contains(r, "returns events") {
			t.Fatalf("board check --data: %s", r)
		}
	})

	// six runs, both agents: x.pct beside a percentile in one .agg
	sub("q: x.pct beside p(95)", func(t *testing.T) {
		for i, s := range []string{"pass", "fail", "pass", "pass"} {
			call(og, "t1", "push", map[string]any{"type": "tc", "data": map[string]any{"name": "a", "status": s, "ms": 10 * (i + 1)}})
		}
		r := asJSON(verb(og, "t1", "q", map[string]any{"code": "events('tc').groupBy(e => ({ name: e.data.name })).agg({ fail_pct: x.pct(e => e.data.status.eq('fail')), p95: e => e.data.ms.p(95) })"}))
		if !strings.Contains(r, `"fail_pct":25`) || !strings.Contains(r, `"p95":40`) {
			t.Fatalf("q: %s", r)
		}
	})
}
