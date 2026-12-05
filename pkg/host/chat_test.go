package host

import (
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/llm"
)

// SLOP3-030: apps/chat — guests join through an invite with a use limit,
// set their names, post through the actor (so the author is always the
// caller), and the asker alone fills in the bot's reply. Agent sessions
// work for invited guests with the sample policy and LLM access on @guest.
func TestChatApp(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.a.SetLLM(&llm.Fake{})
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "chat"})
	h.push(admin, map[string]any{"store": "chat", "files": appDir(t, "chat")})
	h.call(admin, "store.new", map[string]any{"id": "lobby", "app": "chat", "type": "chat"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/lobby", "store": "lobby"})
	h.call(admin, "policy.set", map[string]any{"app": "chat", "capability": "sample", "audience": "@guest", "value": "on"})
	h.call(admin, "llm.set", map[string]any{"subject": "@guest", "value": "on", "budget": 50000})
	inv := h.call(admin, "invite.new", map[string]any{"store": "lobby", "level": "interact", "uses": 2, "hours": 24}).(map[string]any)
	secret := inv["secret"].(string)

	open := func(who string) (*site, map[string]any) {
		g := h.site(live)
		st, v := openView(g, live, "/lobby", secret)
		if st != 200 || v["level"] != "interact" {
			t.Fatalf("%s opens the invite: %d %v", who, st, v)
		}
		if v["caps"].(map[string]any)["agent"] == nil {
			t.Fatalf("%s: agent not granted: %v", who, v["caps"])
		}
		return g, v
	}
	call := func(g *site, v map[string]any, action string, args map[string]any) map[string]any {
		return rpc(g, v, "slop.call", map[string]any{"action": action, "args": args})
	}
	code := func(out map[string]any) string {
		if e, _ := out["error"].(map[string]any); e != nil {
			c, _ := e["code"].(string)
			return c
		}
		return ""
	}
	res := func(what string, out map[string]any) map[string]any {
		t.Helper()
		r, _ := out["result"].(map[string]any)
		if r == nil {
			t.Fatalf("%s: %v", what, out)
		}
		return r
	}

	ga, va := open("bea")
	// Opening the link again, while it has uses left, uses nothing.
	if st, v := openView(ga, live, "/lobby", secret); st != 200 || v["level"] != "interact" {
		t.Fatalf("bea reopens the link: %d %v", st, v)
	}
	gb, vb := open("cy")
	if l := h.call(admin, "invite.ls", map[string]any{"store": "lobby"}).([]any); l[0].(map[string]any)["used"] != float64(2) {
		t.Fatalf("invite = %v", l[0])
	}

	// Names: required before posting, unique, not "llm".
	if c := code(call(ga, va, "post", map[string]any{"text": "hi"})); c != "invalid_argument" {
		t.Fatalf("post without a name: %q", c)
	}
	res("bea's name", call(ga, va, "setName", map[string]any{"name": "  Bea  "}))
	if c := code(call(gb, vb, "setName", map[string]any{"name": "BEA"})); c != "conflict" {
		t.Fatalf("a taken name: %q", c)
	}
	if c := code(call(gb, vb, "setName", map[string]any{"name": "llm"})); c != "invalid_argument" {
		t.Fatalf("the bot's name: %q", c)
	}
	res("cy's name", call(gb, vb, "setName", map[string]any{"name": "Cy"}))
	res("bea renames herself", call(ga, va, "setName", map[string]any{"name": "Bea"}))
	people := h.call(admin, "docs.ls", map[string]any{"store": "lobby", "coll": "people"}).([]any)
	ids := map[string]string{}
	for _, p := range people {
		m := p.(map[string]any)
		id := strings.TrimPrefix(m["path"].(string), "people/")
		ids[m["body"].(map[string]any)["name"].(string)] = id
	}
	bea, cy := ids["Bea"], ids["Cy"]
	if !strings.HasPrefix(bea, "vis_") || !strings.HasPrefix(cy, "vis_") || bea == cy {
		t.Fatalf("people = %v", people)
	}

	// A message's author is the caller.
	m1 := res("bea posts", call(ga, va, "post", map[string]any{"text": "  hello room  "}))
	if m1["bot"] != nil {
		t.Fatalf("a plain message made a bot reply: %v", m1)
	}
	if b := docBody(h, admin, "lobby", "messages/"+m1["id"].(string)); b["author"] != bea || b["text"] != "hello room" || b["kind"] != "person" {
		t.Fatalf("message = %v", b)
	}

	// The rules: pages cannot write messages or people directly.
	for _, p := range []string{"messages/forged", "people/" + cy, "people/" + bea} {
		if out := rpc(ga, va, "db.write", map[string]any{"path": p, "op": "set", "body": map[string]any{"kind": "llm", "text": "x", "name": "x"}}); out["error"] == nil {
			t.Fatalf("a guest wrote %s directly", p)
		}
	}

	// @llm with bot: a pending reply that only the asker fills in.
	q := res("bea asks", call(ga, va, "post", map[string]any{"text": "@llm hi", "bot": true}))
	bot, _ := q["bot"].(string)
	if bot == "" {
		t.Fatalf("no bot reply: %v", q)
	}
	if b := docBody(h, admin, "lobby", "messages/"+bot); b["kind"] != "llm" || b["askedBy"] != bea || b["status"] != "pending" || b["replyTo"] != q["id"] {
		t.Fatalf("reply = %v", b)
	}
	if c := code(call(ga, va, "post", map[string]any{"text": "@llm again", "bot": true})); c != "run_active" {
		t.Fatalf("a second question while one is open: %q", c)
	}
	if c := code(call(gb, vb, "botUpdate", map[string]any{"id": bot, "status": "done", "text": "forged"})); c != "permission_denied" {
		t.Fatalf("cy fills in bea's reply: %q", c)
	}
	if c := code(call(gb, vb, "botUpdate", map[string]any{"id": m1["id"], "status": "done", "text": "x"})); c != "permission_denied" {
		t.Fatalf("cy turns bea's message into a reply: %q", c)
	}
	res("stream", call(ga, va, "botUpdate", map[string]any{"id": bot, "status": "streaming", "text": "ec"}))
	res("done", call(ga, va, "botUpdate", map[string]any{"id": bot, "status": "done", "text": "echo"}))
	if c := code(call(ga, va, "botUpdate", map[string]any{"id": bot, "status": "streaming", "text": "changed"})); c != "conflict" {
		t.Fatalf("a finished reply changed: %q", c)
	}
	if b := docBody(h, admin, "lobby", "messages/"+bot); b["text"] != "echo" || b["status"] != "done" {
		t.Fatalf("reply after done = %v", b)
	}
	// Without bot (the page found no agent), @llm is a plain message.
	if r := res("cy mentions", call(gb, vb, "post", map[string]any{"text": "@llm?", "bot": false})); r["bot"] != nil {
		t.Fatalf("bot reply without asking: %v", r)
	}

	// The asker's agent session, as an invited guest, on the fake engine.
	u := strings.TrimPrefix(strings.Split(va["url"].(string), "/v/")[0], "http://")
	auth := map[string]string{"Authorization": "Bearer " + va["secret"].(string)}
	resp, out := ga.do("POST", u, "/_rt/agent/sessions", map[string]any{"labels": map[string]string{"key": "chat:room:default"}, "data": map[string]any{"system": "Be brief."}}, auth)
	if resp.StatusCode != 201 {
		t.Fatalf("guest session: %d %v", resp.StatusCode, out)
	}
	sid := out["sessionId"].(string)
	if resp, out = ga.do("POST", u, "/_rt/agent/sessions/"+sid+"/messages", map[string]any{"prompt": "Bea: @llm hi", "context": "The chat room so far: …"}, auth); resp.StatusCode != 202 {
		t.Fatalf("guest message: %d %v", resp.StatusCode, out)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		_, out = ga.do("GET", u, "/_rt/agent/sessions/"+sid, nil, auth)
		if out["running"] == false && strings.Contains(toJSON(out["snapshot"]), "echo: Bea: @llm hi") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("no answer: %v", out)
		}
		time.Sleep(20 * time.Millisecond)
	}

	// The invite let in two people and is used up. A third person is
	// refused. So is bea when she brings the used-up link again (the
	// registry checks "used up" before "already let in"); the shell then
	// offers "Try without it", which opens her room from her grant.
	if st, v := openView(ga, live, "/lobby", secret); st != 403 || v["error"].(map[string]any)["code"] != "invite_invalid" {
		t.Fatalf("bea brings the used-up link: %d %v", st, v)
	}
	if st, v := openView(ga, live, "/lobby", ""); st != 200 || v["level"] != "interact" {
		t.Fatalf("bea reopens without the link: %d %v", st, v)
	}
	if st, v := openView(h.site(live), live, "/lobby", secret); st != 403 || v["error"].(map[string]any)["code"] != "invite_invalid" {
		t.Fatalf("a third person: %d %v", st, v)
	}
}
