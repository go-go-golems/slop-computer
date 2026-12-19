package host

import (
	"strings"
	"testing"
)

// Tap on a server (SLOP3-052): events go in through the actor; a query in the
// app's DSL compiles to SQL in its verbs and runs read-only (writes are
// refused); an example installs its handler and board; the handler's build
// runs on the build alarm and its rows read back; a handler whose code
// changed without a version bump is refused.
func TestTap(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "tap"})
	h.push(admin, map[string]any{"store": "tap", "files": appDir(t, "tap")})
	call := func(action string, args map[string]any) any {
		t.Helper()
		return h.call(admin, "actor.call", map[string]any{"store": "tap", "action": action, "args": args})
	}
	verb := func(path string, values map[string]any) any {
		t.Helper()
		return h.call(admin, "app.verb", map[string]any{"store": "tap", "verb": path, "values": values}).(map[string]any)["result"]
	}

	// Events in: one, then a batch; a run opens and the events land in it.
	call("runStart", map[string]any{"id": "boot-1"})
	if out := call("push", map[string]any{"type": "mm.fault", "data": map[string]any{"cpu": 0, "lat_us": 40}}).(map[string]any); out["seq"] != 1.0 {
		t.Fatalf("push: %v", out)
	}
	items := []any{}
	for i := 0; i < 99; i++ {
		items = append(items, map[string]any{"type": "mm.fault", "data": map[string]any{"cpu": i % 2, "lat_us": i + 1}})
	}
	if out := call("batch", map[string]any{"events": items}).(map[string]any); out["n"] != 99.0 || out["seq"] != 100.0 {
		t.Fatalf("batch: %v", out)
	}
	h.fail(admin, "actor.call", map[string]any{"store": "tap", "action": "push", "args": map[string]any{"type": "", "data": map[string]any{}}}, "invalid_argument")

	// The DSL through the q verb: p95 per CPU, nearest rank.
	rows := verb("q", map[string]any{"code": "events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count(), p95: e => e.data.lat_us.p(95) }).order('cpu')", "run": "boot-1"}).([]any)
	if len(rows) != 2 {
		t.Fatalf("q: %v", rows)
	}
	r0 := rows[0].(map[string]any)
	// cpu 0: 40 plus 1, 3, …, 99 (50 values): nearest rank 95 of 51 is the 49th, 95.
	if r0["cpu"] != 0.0 || r0["n"] != 51.0 || r0["p95"] != 95.0 {
		t.Fatalf("q cpu 0: %v", r0)
	}
	// Read-only: a write, two statements, a pragma.
	for _, bad := range []string{"DELETE FROM events", "SELECT 1; DELETE FROM events", "PRAGMA table_info(events)", "WITH x AS (SELECT 1) UPDATE events SET type = 'x'"} {
		e := h.fail(admin, "actor.call", map[string]any{"store": "tap", "action": "query", "args": map[string]any{"sql": bad}}, "invalid_argument")
		if !strings.Contains(asJSON(e), "read-only") && !strings.Contains(asJSON(e), "one statement") && !strings.Contains(asJSON(e), "SELECT") {
			t.Fatalf("%s: %v", bad, e)
		}
	}
	if n := call("query", map[string]any{"sql": "SELECT count(*) AS n FROM events"}).(map[string]any)["rows"].([]any)[0].(map[string]any)["n"]; n != 100.0 {
		t.Fatalf("events after the refused writes: %v", n)
	}

	// An example: alerts installs slow-alert and saves its board.
	inst := verb("examples install", map[string]any{"names": []any{"alerts"}}).([]any)
	if !strings.Contains(asJSON(inst), "slow-alert") || !strings.Contains(asJSON(inst), "\"alerts\"") {
		t.Fatalf("examples install: %v", inst)
	}
	if d := docBody(h, admin, "tap", "boards/alerts"); d == nil || !strings.Contains(d["source"].(string), "dash('alerts')") {
		t.Fatalf("boards/alerts: %v", d)
	}
	// Its build runs on the build alarm: fire it until the handler is live.
	live := func() map[string]any {
		for _, x := range call("handlers", map[string]any{}).([]any) {
			if m := x.(map[string]any); m["name"] == "slow-alert" {
				return m
			}
		}
		return nil
	}
	waitFor(t, "slow-alert live", func() bool {
		if m := live(); m != nil && m["state"] == "live" {
			return true
		}
		h.call(admin, "alarm.fire", map[string]any{"store": "tap", "name": "build"})
		return false
	})
	// 99 faults over 0…99 µs with a threshold of 500: no alert yet. Push a burst.
	burst := []any{}
	for i := 0; i < 6; i++ {
		burst = append(burst, map[string]any{"type": "mm.fault", "data": map[string]any{"cpu": 1, "lat_us": 900 + i}})
	}
	call("batch", map[string]any{"events": burst})
	waitFor(t, "an alert from slow-alert", func() bool {
		r := call("query", map[string]any{"sql": "SELECT count(*) AS n FROM events WHERE type = 'alert.slow_faults'"}).(map[string]any)["rows"].([]any)
		if r[0].(map[string]any)["n"].(float64) > 0 {
			return true
		}
		h.call(admin, "alarm.fire", map[string]any{"store": "tap", "name": "live"})
		return false
	})

	// The same version with other code is refused; keep continues.
	spec := live()["spec"].(map[string]any)
	spec["const"].(map[string]any)["threshold_us"] = 400
	e := h.fail(admin, "actor.call", map[string]any{"store": "tap", "action": "handlerInstall", "args": map[string]any{"spec": spec}}, "failed_precondition")
	if !strings.Contains(asJSON(e), "Bump .version(2)") {
		t.Fatalf("a changed handler: %v", e)
	}
}
