package host

import (
	"bytes"
	"context"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"
	"github.com/go-go-golems/slop-computer/pkg/client"
)

// groveLab is a server with Grove pushed and Ada's lab-cw imported from the
// test backlog: what persona round g-1's agents worked on (SLOP3-027).
func groveLab(t *testing.T) (*harness, string) {
	t.Helper()
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "grove"})
	h.push(admin, map[string]any{"store": "grove", "files": appDir(t, "grove")})
	ada := h.tokenFor("ada@example.com")
	h.call(ada, "store.new", map[string]any{"id": "lab-cw", "type": "grove", "app": "grove"})
	text, err := os.ReadFile(filepath.Join("..", "..", "apps", "grove", "test", "testdata", "BACKLOG.md"))
	if err != nil {
		t.Fatal(err)
	}
	h.call(ada, "app.verb", map[string]any{"store": "lab-cw", "verb": "lab import-backlog", "values": map[string]any{"text": string(text), "root": "CW", "apply": true}})
	return h, ada
}

// cli runs one command line of a lab's verbs as the CLI does (slop on
// lab-cw …): the verbs fetched, run locally, their calls over HTTP. It
// returns stdout and the error as the CLI prints it (client.Describe).
func cliOn(t *testing.T, h *harness, token, store string, args ...string) (string, string) {
	t.Helper()
	c := &client.Client{Server: h.ts.URL, Token: token, HTTP: &http.Client{Transport: hostTransport{h.cfg.Hosts.Main}}}
	src, err := appverbs.Fetch(c, store, "")
	if err != nil {
		t.Fatalf("app.verbs %s: %v", store, err)
	}
	var out, errw bytes.Buffer
	b := appverbs.Board{ID: store, Type: src.Type, App: src.App, Via: "cli"}
	err = appverbs.Execute(context.Background(), src, c, b, []string{"slop", "on", store}, "", args, &out, &errw)
	if err != nil {
		return out.String(), client.Describe(err)
	}
	return out.String(), ""
}

// P-1: an actor's refusal reaches the CLI with its fix: through the app's
// verbs (run locally, as slop on <lab> does), through slop call
// (actor.call), and as an MCP tool error.
func TestGroveErrorsCarryTheirFix(t *testing.T) {
	h, ada := groveLab(t)
	out := h.call(ada, "delegate.new", map[string]any{"name": "cal-e2", "store": "lab-cw", "level": "interact", "hours": 24,
		"claims": map[string]any{"grove": map[string]any{"role": "implementation", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra"}}}).(map[string]any)
	agent := out["secret"].(string)

	cases := []struct {
		args []string
		want []string
	}{
		{[]string{"rec", "add", "result", "T2", "--title", "x", "--outcome", "implementation", "--metrics", "a=1"},
			[]string{"error", "a result record has no field 'metrics'", "\n  fix: fields: kind, question, title, body, source, revision, claims, tools, ai_use, outcome"}},
		{[]string{"rec", "add", "result", "T2", "--title", "x", "--outcome", "speedup"},
			[]string{"not_found: no outcome 'speedup'", "\n  fix: outcomes: proof, counterexample, computation, implementation, design, partial, dead_end"}},
		{[]string{"rec", "add", "result", "T3", "--title", "x", "--outcome", "design"},
			[]string{"permission_denied: T3 is outside cal-e2's questions", "\n  fix: its questions: T2"}},
	}
	for _, c := range cases {
		_, msg := cliOn(t, h, agent, "lab-cw", c.args...)
		for _, w := range c.want {
			if w == "error" {
				continue
			}
			if !strings.Contains(msg, w) {
				t.Errorf("slop on lab-cw %s:\n%s\nwants %q", strings.Join(c.args, " "), msg, w)
			}
		}
		if strings.Count(msg, "fix:") != 1 {
			t.Errorf("slop on lab-cw %s prints its fix %d times:\n%s", strings.Join(c.args, " "), strings.Count(msg, "fix:"), msg)
		}
	}

	// slop call lab-cw call '{"op":"record.add",…}': the actor's error, its extra kept.
	c := &client.Client{Server: h.ts.URL, Token: agent, HTTP: &http.Client{Transport: hostTransport{h.cfg.Hosts.Main}}}
	_, err := c.Call("actor.call", map[string]any{"store": "lab-cw", "action": "call", "args": map[string]any{"op": "record.add",
		"args": map[string]any{"kind": "result", "question": "T2", "title": "x", "outcome": "speedup"}}})
	if msg := client.Describe(err); !strings.Contains(msg, "no outcome 'speedup'") || !strings.Contains(msg, "\n  fix: outcomes: proof,") {
		t.Errorf("slop call: %s", msg)
	}

	// MCP: the app verb as a tool; the fix is in the tool error's text.
	res := mcpResult(t, mcpPost(t, h, agent, map[string]any{"id": 1, "method": "tools/call",
		"params": map[string]any{"name": "grove_rec_add", "arguments": map[string]any{"store": "lab-cw", "kind": "result", "question": "T2", "title": "x", "outcome": "speedup"}}}, nil))
	if res["isError"] != true || !strings.Contains(asJSON(res["content"]), "fix: outcomes: proof") {
		t.Errorf("mcp grove_rec_add: %v", res)
	}
}
