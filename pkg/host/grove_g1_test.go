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
	out, _, msg := cliOn3(t, h, token, store, args...)
	return out, msg
}

// cliOn3 is cliOn with stderr too (warnings, notes).
func cliOn3(t *testing.T, h *harness, token, store string, args ...string) (string, string, string) {
	t.Helper()
	c := &client.Client{Server: h.ts.URL, Token: token, HTTP: &http.Client{Transport: hostTransport{h.cfg.Hosts.Main}}}
	src, err := appverbs.Fetch(c, store, "")
	if err != nil {
		t.Fatalf("app.verbs %s: %v", store, err)
	}
	var out, errw bytes.Buffer
	b := appverbs.Board{ID: store, Type: src.Type, App: src.App, Via: "cli"}
	// Glazed writes a verb's rows to os.Stdout; help goes to out.
	r, w, perr := os.Pipe()
	if perr != nil {
		t.Fatal(perr)
	}
	old := os.Stdout
	os.Stdout = w
	done := make(chan string)
	go func() { var rb bytes.Buffer; _, _ = rb.ReadFrom(r); done <- rb.String() }()
	err = appverbs.Execute(context.Background(), src, c, b, []string{"slop", "on", store}, "", args, &out, &errw)
	os.Stdout = old
	_ = w.Close()
	printed := <-done + out.String()
	if err != nil {
		return printed, errw.String(), client.Describe(err)
	}
	return printed, errw.String(), ""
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
		{[]string{"rec", "add", "result", "T2", "--title", "x", "--outcome", "speedup"},
			[]string{"not_found: no outcome 'speedup'", "\n  fix: outcomes: proof, counterexample, computation, implementation, design, partial, dead_end"}},
		{[]string{"rec", "add", "result", "T3", "--title", "x", "--outcome", "design"},
			[]string{"permission_denied: T3 is outside cal-e2's questions (T2)", "\n  fix: ask the person who paired or minted you for a delegate whose Grove claims include T3"}},
	}
	for _, c := range cases {
		_, msg := cliOn(t, h, agent, "lab-cw", c.args...)
		for _, w := range c.want {
			if !strings.Contains(msg, w) {
				t.Errorf("slop on lab-cw %s:\n%s\nwants %q", strings.Join(c.args, " "), msg, w)
			}
		}
		if strings.Count(msg, "fix:") != 1 {
			t.Errorf("slop on lab-cw %s prints its fix %d times:\n%s", strings.Join(c.args, " "), strings.Count(msg, "fix:"), msg)
		}
	}

	// rec add result --metrics: each kind's verb takes only its fields (P-6).
	if _, msg := cliOn(t, h, agent, "lab-cw", "rec", "add", "result", "T2", "--title", "x", "--outcome", "design", "--metrics", "a=1"); !strings.Contains(msg, "unknown flag: --metrics") {
		t.Errorf("rec add result --metrics: %s", msg)
	}

	// slop call lab-cw call '{"op":"record.add",…}': the actor's error, its extra kept.
	c := &client.Client{Server: h.ts.URL, Token: agent, HTTP: &http.Client{Transport: hostTransport{h.cfg.Hosts.Main}}}
	_, err := c.Call("actor.call", map[string]any{"store": "lab-cw", "action": "call", "args": map[string]any{"op": "record.add",
		"args": map[string]any{"kind": "result", "question": "T2", "title": "x", "outcome": "speedup"}}})
	if msg := client.Describe(err); !strings.Contains(msg, "no outcome 'speedup'") || !strings.Contains(msg, "\n  fix: outcomes: proof,") {
		t.Errorf("slop call: %s", msg)
	}
	_, err = c.Call("actor.call", map[string]any{"store": "lab-cw", "action": "call", "args": map[string]any{"op": "record.add",
		"args": map[string]any{"kind": "result", "question": "T2", "title": "x", "outcome": "design", "metrics": map[string]any{"a": 1}}}})
	if msg := client.Describe(err); !strings.Contains(msg, "a result record has no field 'metrics'") || !strings.Contains(msg, "\n  fix: fields: kind, question, title, body, source, revision, claims, tools, ai_use, outcome") {
		t.Errorf("slop call with metrics: %s", msg)
	}

	// MCP: the app verb as a tool; the fix is in the tool error's text.
	res := mcpResult(t, mcpPost(t, h, agent, map[string]any{"id": 1, "method": "tools/call",
		"params": map[string]any{"name": "grove_rec_add_result", "arguments": map[string]any{"store": "lab-cw", "question": "T2", "title": "x", "outcome": "speedup"}}}, nil))
	if res["isError"] != true || !strings.Contains(asJSON(res["content"]), "fix: outcomes: proof") {
		t.Errorf("mcp grove_rec_add_result: %v", res)
	}
}

// Round g-1's forms, as the agents typed them: rec ls and lab export take
// the question positionally (P-5); rec add <kind> --help shows that kind's
// fields only (P-6); a --value with a comma is kept (P-7); a review that
// would not count, a decision adopting would refuse and a result without an
// attempt are filed with a warning or a note on stderr (P-2, P-9); lab
// check and q show say why (P-2); lab schema says adopt needs a person
// (P-3); the adopt refusal lists everything (P-4); lab brief ends with what
// to file (P-9).
func TestGroveVerbsAsAgentsTriedThem(t *testing.T) {
	h, ada := groveLab(t)
	mint := func(tok, name string, grove map[string]any) (string, string) {
		t.Helper()
		out := h.call(tok, "delegate.new", map[string]any{"name": name, "store": "lab-cw", "level": "interact", "hours": 24,
			"claims": map[string]any{"grove": grove}}).(map[string]any)
		return out["secret"].(string), out["info"].(map[string]any)["id"].(string)
	}
	cell, _ := mint(ada, "CELL-A", map[string]any{"role": "implementation", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra"})
	mate, _ := mint(ada, "REVIEW-B", map[string]any{"role": "review", "questions": []any{"T2"}, "provider": "Anthropic", "model": "Claude Opus 5.5"})
	must := func(tok string, args ...string) (string, string) {
		t.Helper()
		out, errw, msg := cliOn3(t, h, tok, "lab-cw", args...)
		if msg != "" {
			t.Fatalf("slop on lab-cw %s: %s", strings.Join(args, " "), msg)
		}
		return out, errw
	}

	// P-9: the brief says what to file; a result without an attempt is filed with a note.
	if b, _ := must(cell, "lab", "brief", "T2"); !strings.Contains(b, "### Filing your work") || !strings.Contains(b, "rec add attempt T2 --title '…' --phase reported") {
		t.Errorf("lab brief T2:\n%s", b)
	}
	out, errw := must(cell, "rec", "add", "result", "T2", "--title", "lowered", "--outcome", "implementation", "--output", "json")
	if !strings.Contains(errw, "note: no attempt is filed on T2: work is filed as an attempt") {
		t.Errorf("a result without an attempt, stderr: %q", errw)
	}
	rid := between(out, `"id": "`, `"`)
	// P-2: a teammate's review is filed, with a warning naming the rule.
	out, errw = must(mate, "rec", "add", "review", "T2", "--title", "looks right", "--target", rid, "--verdict", "supports", "--output", "json")
	if !strings.Contains(errw, "warning: this review will not count for adopting "+rid+": REVIEW-B, who wrote") || !strings.Contains(errw, "independence: a review counts for adopting a result only if") {
		t.Errorf("a teammate's review, stderr: %q", errw)
	}
	vid := between(out, `"id": "`, `"`)
	_, errw = must(ada, "rec", "add", "decision", "T2", "--title", "T2 is done?", "--action", "resolve", "--basis", rid+","+vid)
	if !strings.Contains(errw, "warning: this decision cannot be adopted as it stands: REVIEW-B") {
		t.Errorf("a decision on it, stderr: %q", errw)
	}
	if c, _ := must(ada, "lab", "check", "--output", "json"); !strings.Contains(c, "cannot be adopted: REVIEW-B") || !strings.Contains(c, `"level": "warning"`) {
		t.Errorf("lab check:\n%s", c)
	}
	if q, _ := must(ada, "q", "show", "T2", "--output", "json"); !strings.Contains(q, `"independent_review": "no: REVIEW-B, who wrote `+vid) || !strings.Contains(q, "(resolve): cannot be adopted: REVIEW-B") {
		t.Errorf("q show T2:\n%s", q)
	}

	// P-3, P-4: lab schema and the adopt refusal.
	if s, _ := must(cell, "lab", "schema", "--output", "json"); !strings.Contains(between(s, `"op": "adopt"`, "}"), `"person": true`) || !strings.Contains(between(s, `"op": "adopt"`, "}"), `"session": true`) {
		t.Errorf("lab schema's adopt:\n%s", s)
	}
	if _, msg := cliOn(t, h, mate, "lab-cw", "q", "adopt", "T2", "r0001"); !strings.Contains(msg, "adopt needs a person: you are REVIEW-B, a review identity") ||
		!strings.Contains(msg, "in the lab's page") || !strings.Contains(msg, "admin on the lab: you have interact") || !strings.Contains(msg, "\n  fix: record a decision") {
		t.Errorf("adopt as REVIEW-B: %s", msg)
	}

	// P-5: the question positionally.
	if ls, _ := must(ada, "rec", "ls", "T2", "--output", "json"); !strings.Contains(ls, rid) || strings.Contains(ls, `"question": "T3"`) {
		t.Errorf("rec ls T2:\n%s", ls)
	}
	if p, _ := must(ada, "lab", "export", "T2", "--format", "page"); !strings.Contains(p, "## T2 · lowering to the GPU") {
		t.Errorf("lab export T2 --format page:\n%s", p)
	}

	// P-6: rec add result --help lists a result's fields, not a review's.
	help, _ := must(cell, "rec", "add", "result", "--help")
	if !strings.Contains(help, "--outcome") || strings.Contains(help, "--verdict") || strings.Contains(help, "--metrics") || strings.Contains(help, "--basis") {
		t.Errorf("rec add result --help:\n%s", help)
	}

	// P-7: a comma inside a --value.
	if _, msg := cliOn(t, h, ada, "lab-cw", "q", "set", "T4", "--value", "state=ready", "--value", "notes=settled in the lab, not in the Markdown"); msg != "" {
		t.Errorf("q set with a comma: %s", msg)
	}
	if d := docBody(h, ada, "lab-cw", "q/T4"); d["notes"] != "settled in the lab, not in the Markdown" || d["state"] != "ready" {
		t.Errorf("q/T4 = %v", d)
	}
}

// between is the text after from up to the next to.
func between(s, from, to string) string {
	i := strings.Index(s, from)
	if i < 0 {
		return ""
	}
	s = s[i+len(from):]
	if j := strings.Index(s, to); j >= 0 {
		return s[:j]
	}
	return s
}

// P-11: a pairing delegate whose code expired or was not exchanged gets a
// fresh one (slop delegate code <id>); the old code stops; once exchanged,
// or from an agent beside it, there is none. P-12: a lifetime cut by the
// chain says so and names the link.
func TestDelegateCodeAndCappedExpiry(t *testing.T) {
	h := newHarness(t)
	ada := h.tokenFor("ada@example.com")
	// a coordinator that lives a day and may make delegates
	co := h.call(ada, "delegate.new", map[string]any{"name": "laptop", "hours": 24, "canDelegate": true}).(map[string]any)
	coSecret, coID := co["secret"].(string), co["info"].(map[string]any)["id"].(string)
	if co["note"] != nil {
		t.Errorf("a delegate within its parent's lifetime has a note: %v", co["note"])
	}
	// P-12: --days 14 under it
	kid := h.call(coSecret, "delegate.new", map[string]any{"name": "T2 implementer", "days": 14}).(map[string]any)
	if n, _ := kid["note"].(string); !strings.Contains(n, "not in 14 days as asked: capped by "+coID+" (laptop), which expires then") {
		t.Errorf("delegate new --days 14 under a day: note %q", n)
	}
	pr := h.call(coSecret, "delegate.pair", map[string]any{"name": "T2 reviewer", "days": 14}).(map[string]any)
	if n, _ := pr["note"].(string); !strings.Contains(n, "capped by "+coID) {
		t.Errorf("delegate pair --days 14 under a day: note %q", n)
	}
	id := pr["info"].(map[string]any)["id"].(string)
	if nx, _ := pr["next"].(string); !strings.Contains(nx, "slop delegate code "+id) || !strings.Contains(nx, "slop delegate new hands you a secret") {
		t.Errorf("delegate pair's next: %q", nx)
	}
	old := pr["code"].(string)

	// P-11: a fresh code, from the delegate above it; the old one stops.
	fresh := h.call(coSecret, "delegate.code", map[string]any{"id": id}).(map[string]any)
	code := fresh["code"].(string)
	if code == old || fresh["info"].(map[string]any)["id"] != id {
		t.Fatalf("delegate code: %v", fresh)
	}
	if st, _ := pairExchange(t, h, old); st == 200 {
		t.Fatal("the old code still pairs")
	}
	// an agent beside it (no canDelegate, not above it) gets none
	h.fail(kid["secret"].(string), "delegate.code", map[string]any{"id": id}, "permission_denied")
	// someone else gets nothing
	bob := h.tokenFor("bob@example.com")
	h.fail(bob, "delegate.code", map[string]any{"id": id}, "permission_denied")
	// Ada's CLI login is the root of its chain: it may; the code before stops
	again := h.call(ada, "delegate.code", map[string]any{"id": id}).(map[string]any)
	if st, _ := pairExchange(t, h, code); st == 200 {
		t.Fatal("a replaced code still pairs")
	}
	code = again["code"].(string)
	st, tok := pairExchange(t, h, code)
	if st != 200 {
		t.Fatalf("the fresh code: %d %v", st, tok)
	}
	// exchanged: no more codes
	e := h.fail(coSecret, "delegate.code", map[string]any{"id": id}, "invalid_argument")
	if !strings.Contains(asJSON(e), "already exchanged") {
		t.Errorf("delegate code after the exchange: %v", e)
	}
	// a bearer delegate is not waiting for a code
	h.fail(coSecret, "delegate.code", map[string]any{"id": kid["info"].(map[string]any)["id"]}, "invalid_argument")
}

// P-13: store show <lab> as a member who cannot read the app store sends
// them to the app's verbs and guide, not to slop pull grove; app ls lists
// the app their store runs.
func TestStoreShowForAMember(t *testing.T) {
	h, ada := groveLab(t)
	show := h.call(ada, "store.show", map[string]any{"store": "lab-cw"}).(map[string]any)
	code := show["app"].(map[string]any)["code"].(string)
	if strings.Contains(code, "slop pull grove") || !strings.Contains(code, "which you cannot read") || !strings.Contains(code, "slop grove lab-cw --help") || !strings.Contains(code, "slop app verbs lab-cw") {
		t.Errorf("store show lab-cw's app code for a member: %q", code)
	}
	// round g-4 G4-7: the verbs' help, then the guide, and the source last,
	// as the way to change the app, not to use it
	next := asJSON(show["next"])
	at := -1
	for _, want := range []string{"slop grove lab-cw --help (the app's verbs, run as you)", "slop help grove (the app's guide", "slop app verbs lab-cw (the verbs' source: to change the app, not to use it)"} {
		i := strings.Index(next, want)
		if i < 0 || i < at {
			t.Errorf("store show lab-cw's next has no %q after the ones before: %s", want, next)
		}
		at = i
	}
	// the admin, who can read grove, is told where its code is
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	if c := h.call(admin, "store.show", map[string]any{"store": "lab-cw"}).(map[string]any)["app"].(map[string]any)["code"].(string); !strings.Contains(c, "slop pull grove <dir>") {
		t.Errorf("store show lab-cw's app code for the admin: %q", c)
	}
	apps := h.call(ada, "app.ls", nil).([]any)
	if len(apps) != 1 || asJSON(apps[0]) != `{"app":"grove","readable":false,"runs":["lab-cw"],"title":"Grove Workbench","type":"grove"}` {
		t.Errorf("app ls for a member: %s", asJSON(apps))
	}
}
