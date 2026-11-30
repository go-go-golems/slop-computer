package host

import (
	"strings"
	"testing"
)

// The assistant in Grove's page (SLOP3-027 G3b): its sandbox reaches the
// lab only through the page, which tags every call it makes for the
// assistant with via "agent" (slop.call(action, args, {via: 'agent'})).
// The actor sees ctx.visitor.via.agent: such a call cannot adopt, by any
// action or plan, nor add directions or change the vocabulary; what it
// files says AI was used and names the assistant, whatever the call sent;
// its review does not count for adopting. The person's own calls, from
// the same view, still adopt. A via other than agent is refused.
func TestGroveAssistantCallsAreTagged(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "grove"})
	h.push(admin, map[string]any{"store": "grove", "files": appDir(t, "grove")})
	ada := h.tokenFor("ada@example.com")
	h.call(ada, "store.new", map[string]any{"id": "lab-a", "type": "grove", "app": "grove"})
	verb := func(tok, path string, values map[string]any) any {
		t.Helper()
		return h.call(tok, "app.verb", map[string]any{"store": "lab-a", "verb": path, "values": values}).(map[string]any)["result"]
	}
	verb(ada, "q add", map[string]any{"id": "T", "title": "Tensor track"})
	verb(ada, "q add", map[string]any{"id": "T2", "parent": "T", "title": "a lowering"})
	out := h.call(ada, "delegate.new", map[string]any{"name": "cell", "store": "lab-a", "level": "interact", "hours": 8,
		"claims": map[string]any{"grove": map[string]any{"role": "research", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra"}}}).(map[string]any)
	res := verb(out["secret"].(string), "rec add result", map[string]any{"question": "T2", "title": "it runs", "outcome": "implementation"}).(map[string]any)
	rid := res["id"].(string)

	live := h.cfg.Hosts.Live[0]
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/lab-a", "store": "lab-a"})
	b := h.browser()
	b.signIn("ada@example.com")
	s := h.site(live)
	signInSite(t, h, s, b, live, "/lab-a")
	_, v := openView(s, live, "/lab-a", "")
	page := func(action string, args map[string]any) map[string]any {
		t.Helper()
		return rpc(s, v, "slop.call", map[string]any{"action": action, "args": args})
	}
	bot := func(action string, args map[string]any) map[string]any {
		t.Helper()
		return rpc(s, v, "slop.call", map[string]any{"action": action, "args": args, "via": "agent"})
	}
	op := func(call func(string, map[string]any) map[string]any, name string, args map[string]any) map[string]any {
		return call("call", map[string]any{"op": name, "args": args})
	}
	refused := func(r map[string]any, code, says string) {
		t.Helper()
		e, _ := r["error"].(map[string]any)
		if e == nil || e["code"] != code || !strings.Contains(e["message"].(string), says) {
			t.Fatalf("want %s (%q), got %v", code, says, r)
		}
	}

	who := op(bot, "whoami", nil)["result"].(map[string]any)
	if who["assistant"] != true || who["via"] != "page:assistant" || !strings.HasPrefix(who["adopt"].(string), "no: adopt needs the person's own hand") {
		t.Fatalf("the assistant's whoami: %v", who)
	}
	// What it files is disclosed by the actor, not by the page.
	att := op(bot, "record.add", map[string]any{"kind": "attempt", "question": "T2", "title": "read the lowering", "phase": "reported"})["result"].(map[string]any)
	rec := op(page, "record.get", map[string]any{"id": att["id"]})["result"].(map[string]any)
	if rec["ai_use"] != "used" || !strings.Contains(asJSON(rec["tools"]), `"name":"the workbench assistant"`) || !strings.Contains(asJSON(rec["by"]), `"roles":["assistant"]`) || rec["via"] != "page:assistant" {
		t.Fatalf("the assistant's attempt: %v", rec)
	}
	refused(op(bot, "record.add", map[string]any{"kind": "attempt", "question": "T2", "title": "x", "by": []any{"usr_someone"}}), "permission_denied", "not the assistant's to set")
	refused(op(bot, "record.add", map[string]any{"kind": "attempt", "question": "T2", "title": "x", "ai_use": "none"}), "invalid_argument", "AI was used")

	// Its review does not count; a decision on it cannot be adopted.
	bv := op(bot, "record.add", map[string]any{"kind": "review", "question": "T2", "title": "looks right", "target": rid, "verdict": "supports"})["result"].(map[string]any)
	d0 := op(bot, "record.add", map[string]any{"kind": "decision", "question": "T2", "title": "T2 is done", "action": "resolve", "basis": []any{rid, bv["id"]}})["result"].(map[string]any)
	refused(page("adopt", map[string]any{"question": "T2", "decision": d0["id"]}), "invalid_argument", "the assistant's review is its work")

	// The person reviews; the assistant still cannot adopt, by any route.
	pv := op(page, "record.add", map[string]any{"kind": "review", "question": "T2", "title": "reproduced by hand", "target": rid, "verdict": "reproduced"})["result"].(map[string]any)
	d1 := op(bot, "record.add", map[string]any{"kind": "decision", "question": "T2", "title": "T2 is done", "action": "resolve", "basis": []any{rid, pv["id"]}})["result"].(map[string]any)
	adopt := map[string]any{"question": "T2", "decision": d1["id"]}
	refused(bot("adopt", adopt), "permission_denied", "the person's own hand")
	refused(op(bot, "adopt", adopt), "permission_denied", "the person's own hand")
	refused(op(bot, "apply", map[string]any{"ops": []any{map[string]any{"op": "adopt", "args": adopt}}}), "invalid_argument", "cannot be a step of a plan")
	refused(op(bot, "direction.add", map[string]any{"id": "D1", "person": "Ada"}), "permission_denied", "comes from the assistant")
	refused(op(bot, "config.set", map[string]any{"set": map[string]any{"title": "mine"}}), "permission_denied", "comes from the assistant")
	refused(rpc(s, v, "slop.call", map[string]any{"action": "adopt", "args": adopt, "via": "person"}), "invalid_argument", "via is agent or absent")
	if q := verb(ada, "q show", map[string]any{"id": "T2"}).(map[string]any); q["state"] == "settled" {
		t.Fatalf("T2 settled: %v", q)
	}
	// The person, in the same view, adopts the decision the assistant proposed.
	if q, _ := page("adopt", adopt)["result"].(map[string]any); q == nil || q["state"] != "settled" {
		t.Fatalf("the person's adopt: %v", q)
	}
}
