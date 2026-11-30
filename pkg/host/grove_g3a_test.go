package host

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Grove's workbench page on a real lab (SLOP3-027 G3a), as the page talks
// to the server: it reads the lab as one snapshot by revision
// (lab.snapshot through the actor), follows the lab's collections with a
// db subscription, and writes through the actor. An agent files a result
// from the CLI with its delegate; the open page hears the change and its
// next snapshot (since the revision it holds) has the result and the
// agent as an identity; an adopt the actor refuses reaches the page with
// its fix; the person reviews, decides and adopts from the page; the CLI
// sees the question settled.
func TestGroveWorkbenchOnARealLab(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "grove"})
	h.push(admin, map[string]any{"store": "grove", "files": appDir(t, "grove")})
	ada := h.tokenFor("ada@example.com")
	h.call(ada, "store.new", map[string]any{"id": "lab-cw", "type": "grove", "app": "grove"})
	verb := func(tok, path string, values map[string]any) any {
		t.Helper()
		return h.call(tok, "app.verb", map[string]any{"store": "lab-cw", "verb": path, "values": values}).(map[string]any)["result"]
	}
	text, err := os.ReadFile(filepath.Join("..", "..", "apps", "grove", "test", "testdata", "BACKLOG.md"))
	if err != nil {
		t.Fatal(err)
	}
	verb(ada, "lab import-backlog", map[string]any{"text": string(text), "root": "CW", "apply": true})

	// Ada opens the lab's page.
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/lab-cw", "store": "lab-cw"})
	b := h.browser()
	b.signIn("ada@example.com")
	s := h.site(live)
	signInSite(t, h, s, b, live, "/lab-cw")
	_, v := openView(s, live, "/lab-cw", "")
	call := func(op string, args map[string]any) map[string]any {
		t.Helper()
		return rpc(s, v, "slop.call", map[string]any{"action": "call", "args": map[string]any{"op": op, "args": args}})
	}
	snap := func(since any) map[string]any {
		t.Helper()
		a := map[string]any{}
		if since != nil {
			a["since"] = since
		}
		out, _ := call("lab.snapshot", a)["result"].(map[string]any)
		if out == nil {
			t.Fatalf("lab.snapshot: %v", call("lab.snapshot", a))
		}
		return out
	}
	s0 := snap(nil)
	who := s0["who"].(map[string]any)
	if who["kind"] != "person" || who["session"] != true || who["adoptable"] != true || who["writes"] != true {
		t.Fatalf("the page's who: %v", who)
	}
	if n := len(s0["questions"].([]any)); n != 15 {
		t.Fatalf("questions in the snapshot: %d", n)
	}
	rev0 := s0["rev"]
	if again := snap(rev0); again["unchanged"] != true || len(again) != 2 {
		t.Fatalf("since the same revision: %v", again)
	}
	// The page follows the lab: a record bumps lab/seq.
	if out := rpc(s, v, "db.subscribe", map[string]any{"sub": "lab", "path": "lab", "coll": true}); out["result"] == nil {
		t.Fatalf("subscribe: %v", out)
	}
	st := openStream(t, s, v)

	// An agent, from the CLI, with a delegate Ada minted for it.
	out := h.call(ada, "delegate.new", map[string]any{"name": "TIMING-1", "store": "lab-cw", "level": "interact", "hours": 8,
		"claims": map[string]any{"grove": map[string]any{"role": "research", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra", "client": "Codex CLI"}}}).(map[string]any)
	agent := out["secret"].(string)
	res := verb(agent, "rec add result", map[string]any{"question": "T2", "title": "a lowering that runs on the GB10", "outcome": "implementation"}).(map[string]any)
	rid := res["id"].(string)
	deadline := time.After(5 * time.Second)
	for heard := false; !heard; {
		select {
		case e, ok := <-st.ch:
			if !ok {
				t.Fatal("the stream ended")
			}
			heard = e["_type"] == "doc" && e["path"] == "lab/seq"
		case <-deadline:
			t.Fatal("the page heard nothing of the agent's record")
		}
	}
	s1 := snap(rev0)
	if s1["unchanged"] == true || s1["rev"].(float64) <= rev0.(float64) {
		t.Fatalf("after the agent's record: %v", s1["rev"])
	}
	if !strings.Contains(asJSON(s1["records"]), `"id":"`+rid+`"`) {
		t.Fatalf("the snapshot has no %s", rid)
	}
	if c := asJSON(s1["contributors"]); !strings.Contains(c, `"label":"TIMING-1"`) || !strings.Contains(c, `"kind":"identity"`) || !strings.Contains(c, `"model":"OpenAI gpt-6.2-astra · Codex CLI"`) {
		t.Fatalf("contributors: %s", c)
	}
	if ev := asJSON(s1["events"]); !strings.Contains(ev, `"text":"result `+rid+` on T2 (implementation): a lowering that runs on the GB10"`) || !strings.Contains(ev, `"by":"TIMING-1"`) {
		t.Fatalf("events: %s", ev)
	}

	// A decision on the result alone: the page's adopt is refused, with the
	// actor's fix (the runtime passes an actor's extra to the page).
	d0 := call("record.add", map[string]any{"kind": "decision", "question": "T2", "title": "T2 is done?", "action": "resolve", "basis": []any{rid}})["result"].(map[string]any)
	e := rpc(s, v, "slop.call", map[string]any{"action": "adopt", "args": map[string]any{"question": "T2", "decision": d0["id"]}})["error"].(map[string]any)
	if fix, _ := e["extra"].(map[string]any)["fix"].(string); e["code"] != "invalid_argument" || !strings.Contains(e["message"].(string), "cites no current supporting review") || !strings.Contains(fix, "then a person adopts it in the lab's page") {
		t.Fatalf("the refused adopt: %v", e)
	}
	// Ada reproduces it, decides, adopts: from the page.
	rv := call("record.add", map[string]any{"kind": "review", "question": "T2", "title": "reproduced by hand", "target": rid, "verdict": "reproduced"})["result"].(map[string]any)
	d1 := call("record.add", map[string]any{"kind": "decision", "question": "T2", "title": "T2 is done", "action": "resolve", "basis": []any{rid, rv["id"]}})["result"].(map[string]any)
	if w := asJSON(snap(nil)["waiting"]); !strings.Contains(w, `{"action":"resolve","id":"`+d1["id"].(string)+`","problems":[]}`) {
		t.Fatalf("waiting: %s", w)
	}
	if q, _ := rpc(s, v, "slop.call", map[string]any{"action": "adopt", "args": map[string]any{"question": "T2", "decision": d1["id"]}})["result"].(map[string]any); q == nil || q["state"] != "done" {
		t.Fatalf("adopt from the page: %v", q)
	}
	// The CLI sees it settled; the agent cannot adopt.
	if q := verb(ada, "q show", map[string]any{"id": "T2"}).(map[string]any); q["state"] != "done" || !strings.Contains(asJSON(q["adopted"]), d1["id"].(string)) {
		t.Fatalf("the CLI's T2: %v", q)
	}
	h.fail(agent, "app.verb", map[string]any{"store": "lab-cw", "verb": "q adopt", "values": map[string]any{"question": "T2", "decision": d1["id"]}}, "permission_denied")
}
