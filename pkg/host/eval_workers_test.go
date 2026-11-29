package host

// eval in worker processes (SLOP3-029 §13): a program can exhaust only
// its own worker; the server, and everyone else's requests, keep running.

import (
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/config"
)

func TestEvalMemoryBombKillsOnlyItsWorker(t *testing.T) {
	h := newHarness(t) // workers of 128 MiB (the harness)
	tok := h.tokenFor("bob@example.com")
	e := h.fail(tok, "eval", map[string]any{"source": `console.log('start'); const a = []; for (;;) a.push(new Array(1e6));`}, "resource_exhausted")
	if !strings.Contains(e["message"].(string), "memory limit (128 MiB)") {
		t.Fatalf("message = %v", e)
	}
	if logs := e["extra"].(map[string]any)["logs"].([]any); len(logs) != 1 || logs[0] != "start" {
		t.Fatalf("logs = %v", e)
	}
	// The server answers, and runs the next program.
	if me := h.call(tok, "whoami", nil).(map[string]any); me["person"].(map[string]any)["email"] != "bob@example.com" {
		t.Fatalf("whoami = %v", me)
	}
	if res := h.call(tok, "eval", map[string]any{"source": `return slop.whoami().person.email`}).(map[string]any); res["result"] != "bob@example.com" {
		t.Fatalf("eval after = %v", res)
	}
}

func TestEvalRegexpIsKilledAtTheTimeout(t *testing.T) {
	h := newHarnessWith(t, func(c *config.Config) { c.Eval.TimeoutS = 1 })
	tok := h.tokenFor("bob@example.com")
	start := time.Now()
	// The backtracking regexp of §3.2: goja's interrupt does not reach it.
	e := h.fail(tok, "eval", map[string]any{"source": `return /(a+)+$/.test('a'.repeat(32) + 'b')`}, "unavailable")
	if d := time.Since(start); d > 2*time.Second || e["message"] != "eval timed out" {
		t.Fatalf("after %v: %v", d, e)
	}
	if s := h.srv.Env.Eval.Stats(); s.Killed != 1 {
		t.Fatalf("stats = %+v", s)
	}
}

func TestEvalInfiniteLoop(t *testing.T) {
	h := newHarnessWith(t, func(c *config.Config) { c.Eval.TimeoutS = 1 })
	tok := h.tokenFor("bob@example.com")
	e := h.fail(tok, "eval", map[string]any{"source": `console.log('looping'); for (;;) {}`}, "unavailable")
	if e["message"] != "eval timed out" || len(e["extra"].(map[string]any)["logs"].([]any)) != 1 {
		t.Fatalf("loop = %v", e)
	}
	// Retired, not reused, though its own timer ended the loop cleanly.
	deadline := time.Now().Add(3 * time.Second)
	for h.srv.Env.Eval.Stats().Retired != 1 {
		if time.Now().After(deadline) {
			t.Fatalf("the worker was not retired: %+v", h.srv.Env.Eval.Stats())
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestEvalLargeResultIsRefused(t *testing.T) {
	// 512 MiB workers, so that the 64 MiB string and its JSON fit and the
	// worker, not the memory limit, refuses the result.
	h := newHarnessWith(t, func(c *config.Config) { c.Eval.MemoryMB = 512 })
	tok := h.tokenFor("bob@example.com")
	heap := func() uint64 {
		runtime.GC()
		var m runtime.MemStats
		runtime.ReadMemStats(&m)
		return m.HeapAlloc
	}
	before := heap()
	e := h.fail(tok, "eval", map[string]any{"source": `return 'x'.repeat(64 << 20)`}, "invalid_argument")
	if e["message"] != "eval produced a value larger than 16 MiB" {
		t.Fatalf("message = %v", e)
	}
	if after := heap(); after > before+32<<20 {
		t.Fatalf("the server's heap grew from %d to %d MiB", before>>20, after>>20)
	}
}

func TestEvalCallCap(t *testing.T) {
	h := newHarness(t)
	tok := h.tokenFor("bob@example.com")
	res := h.call(tok, "eval", map[string]any{"source": `let n = 0; try { for (;;) { slop.whoami(); n++ } } catch (e) { return [n, e.code, e.message] }`}).(map[string]any)
	got := res["result"].([]any)
	if got[0] != 1000.0 || got[1] != "quota_exceeded" || got[2] != "an eval makes at most 1000 verb calls" {
		t.Fatalf("result = %v", got)
	}
}

func TestEvalSourceCap(t *testing.T) {
	h := newHarness(t)
	tok := h.tokenFor("bob@example.com")
	h.fail(tok, "eval", map[string]any{"source": "return 1;" + strings.Repeat(" ", 256<<10)}, "invalid_argument")
}
