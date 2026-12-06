package host

import (
	"context"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/store"
)

// notesApp keeps notes under the visitor's id and, with withClaim, moves
// them on a claim: the shape of an app whose data names a person.
func notesApp(withClaim bool) []any {
	claim := ""
	if withClaim {
		claim = `
  on: {
    claim(ctx, commit) {
      for (const ch of commit.changes) {
        if (ch.kind !== 'claim') continue;
        for (const d of db.collection('notes').where('by', '==', ch.key).get().docs) db.doc('notes/' + d.id).update({ by: commit.principal });
        const seen = db.doc('claims/' + ch.key).get();
        db.doc('claims/' + ch.key).set({ to: commit.principal, cause: ctx.visitor.cause, times: (seen.exists ? seen.data().times : 0) + 1 });
      }
    },
  },`
	}
	return files(map[string]string{
		"app.json":   `{"title":"notes","type":"notes","actor":"actor.js","capabilities":{"db":{}}}`,
		"index.html": "<!doctype html><title>notes</title>",
		"actor.js": `const db = use('db');
defineActor({
  actions: {
    note: { requires: 'interact', run(ctx, a) { db.doc('notes/n' + ctx.now.toString(36)).set({ by: ctx.visitor.id, text: String(a.text) }); return {}; } },
  },` + claim + `
});
`,
	})
}

// SLOP3-039: a guest who signs in and keeps what they did has the claim
// delivered to the claim reactor of each of their places whose app has one,
// once per store and guest; stores whose app has none get nothing.
func TestClaimReactor(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	stores := map[string]bool{"lobby": true, "plain": false, "told": true}
	secrets := map[string]string{}
	for id, withClaim := range stores {
		h.call(admin, "store.new", map[string]any{"id": id})
		h.push(admin, map[string]any{"store": id, "files": notesApp(withClaim)})
		h.call(admin, "mount.set", map[string]any{"host": live, "path": "/" + id, "store": id})
		secrets[id] = h.call(admin, "invite.new", map[string]any{"store": id, "level": "interact"}).(map[string]any)["secret"].(string)
	}

	// A guest opens each through its invite and writes a note in each.
	g := h.site(live)
	var vis string
	for id := range stores {
		st, v := openView(g, live, "/"+id, secrets[id])
		if st != 200 {
			t.Fatalf("guest opens %s: %d %v", id, st, v)
		}
		if out := rpc(g, v, "slop.call", map[string]any{"action": "note", "args": map[string]any{"text": "from a guest"}}); out["error"] != nil {
			t.Fatalf("note in %s: %v", id, out)
		}
	}
	_, me := g.do("GET", live, "/_site/me", nil, nil)
	vis, _ = me["id"].(string)
	if !strings.HasPrefix(vis, "vis_") {
		t.Fatalf("me = %v", me)
	}

	ctx := context.Background()
	meta := func(id, key string) string {
		st, err := h.k.Store(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return st.Meta(key)
	}
	// Activation recorded which apps follow claims.
	if meta("lobby", "claims") != "1" || meta("plain", "claims") != "" {
		t.Fatalf("claims flags: lobby %q, plain %q", meta("lobby", "claims"), meta("plain", "claims"))
	}
	// "told" already had this guest's claim (a claim retried after a failure).
	st, err := h.k.Store(ctx, "told")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.Do(ctx, accesstest.Kernel(st.ID), func(tt *store.Turn) error { return tt.SetMeta("claim:"+vis, "usr_earlier") }); err != nil {
		t.Fatal(err)
	}

	b := h.browser()
	b.signIn("bea@example.com")
	signInSite(t, h, g, b, live, "/lobby")
	_, me = g.do("GET", live, "/_site/me", nil, nil)
	usr, _ := me["id"].(string)
	if me["kind"] != "user" || me["claim"] == nil {
		t.Fatalf("me after sign-in = %v", me)
	}
	r, out := g.do("POST", live, "/_site/claim", map[string]any{"keep": true}, nil)
	if r.StatusCode != 200 || out["apps"] != 1.0 || out["grants"] != 3.0 {
		t.Fatalf("claim: %d %v", r.StatusCode, out)
	}

	notesBy := func(id, who string) int {
		n := 0
		for _, d := range h.call(admin, "docs.ls", map[string]any{"store": id, "coll": "notes"}).([]any) {
			if body, _ := d.(map[string]any)["body"].(map[string]any); body["by"] == who {
				n++
			}
		}
		return n
	}
	waitFor(t, "lobby's reactor to move the note", func() bool { return notesBy("lobby", usr) == 1 })
	if n := notesBy("lobby", vis); n != 0 {
		t.Fatalf("lobby still has %d notes by the guest", n)
	}
	c := docBody(h, admin, "lobby", "claims/"+vis)
	if c == nil || c["to"] != usr || c["cause"] != usr || c["times"] != 1.0 {
		t.Fatalf("lobby's claim record = %v", c)
	}
	if meta("lobby", "claim:"+vis) != usr {
		t.Fatalf("lobby's claim meta = %q", meta("lobby", "claim:"+vis))
	}
	// plain has no claim reactor, told was told before: nothing moves.
	if notesBy("plain", vis) != 1 || notesBy("told", vis) != 1 || docBody(h, admin, "told", "claims/"+vis) != nil {
		t.Fatalf("plain or told changed: plain %d, told %d", notesBy("plain", vis), notesBy("told", vis))
	}
	if meta("plain", "claim:"+vis) != "" || meta("told", "claim:"+vis) != "usr_earlier" {
		t.Fatalf("claim metas: plain %q, told %q", meta("plain", "claim:"+vis), meta("told", "claim:"+vis))
	}
}

// SLOP3-039 with the chat room: a guest who joined through the invite, chose
// a name and posted, signs in and keeps it; the room's claim reactor gives
// the account the name and the messages, and the name is theirs to set again.
func TestChatClaim(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "chat"})
	h.push(admin, map[string]any{"store": "chat", "files": appDir(t, "chat")})
	h.call(admin, "store.new", map[string]any{"id": "lobby", "app": "chat", "type": "chat"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/lobby", "store": "lobby"})
	secret := h.call(admin, "invite.new", map[string]any{"store": "lobby", "level": "interact", "uses": 1, "hours": 24}).(map[string]any)["secret"].(string)
	call := func(g *site, v map[string]any, action string, args map[string]any) map[string]any {
		return rpc(g, v, "slop.call", map[string]any{"action": action, "args": args})
	}

	g := h.site(live)
	st, v := openView(g, live, "/lobby", secret)
	if st != 200 {
		t.Fatalf("guest opens the invite: %d %v", st, v)
	}
	if out := call(g, v, "setName", map[string]any{"name": "Bea"}); out["error"] != nil {
		t.Fatalf("setName: %v", out)
	}
	posted := call(g, v, "post", map[string]any{"text": "hello as a guest"})
	mid, _ := posted["result"].(map[string]any)["id"].(string)
	if mid == "" {
		t.Fatalf("post: %v", posted)
	}
	_, me := g.do("GET", live, "/_site/me", nil, nil)
	vis, _ := me["id"].(string)

	b := h.browser()
	b.signIn("bea@example.com")
	signInSite(t, h, g, b, live, "/lobby")
	_, me = g.do("GET", live, "/_site/me", nil, nil)
	usr, _ := me["id"].(string)
	if r, out := g.do("POST", live, "/_site/claim", map[string]any{"keep": true}, nil); r.StatusCode != 200 || out["apps"] != 1.0 {
		t.Fatalf("claim: %d %v", r.StatusCode, out)
	}
	waitFor(t, "the room to move the name", func() bool {
		p := docBody(h, admin, "lobby", "people/"+usr)
		return p != nil && p["name"] == "Bea"
	})
	if docBody(h, admin, "lobby", "people/"+vis) != nil {
		t.Fatal("the guest's name is still there")
	}
	if m := docBody(h, admin, "lobby", "messages/"+mid); m == nil || m["author"] != usr {
		t.Fatalf("the message = %v", m)
	}

	// Signed in, through the claimed grant (the one-use invite is spent): the
	// name is theirs, and they post as the account.
	st, v = openView(g, live, "/lobby", "")
	if st != 200 || v["level"] != "interact" {
		t.Fatalf("the account opens the room: %d %v", st, v)
	}
	if out := call(g, v, "setName", map[string]any{"name": "bea"}); out["error"] != nil {
		t.Fatalf("setName as the account: %v", out)
	}
	if out := call(g, v, "post", map[string]any{"text": "hello as myself"}); out["error"] != nil {
		t.Fatalf("post as the account: %v", out)
	}
}

// Review on PR #65: a guest in a chat room open to @guest has no grant and
// no private document, only a name and messages in the room. The offer
// still comes, and the claim reaches that room; not the room the guest only
// looked at, nor the one the guest never opened.
func TestClaimOpenRoom(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "chat"})
	h.push(admin, map[string]any{"store": "chat", "files": appDir(t, "chat")})
	for _, id := range []string{"open", "looked", "unused"} {
		h.call(admin, "store.new", map[string]any{"id": id, "app": "chat", "type": "chat"})
		h.call(admin, "grant.set", map[string]any{"store": id, "subject": "@guest", "level": "interact"})
		h.call(admin, "mount.set", map[string]any{"host": live, "path": "/" + id, "store": id})
	}

	g := h.site(live)
	if st, v := openView(g, live, "/looked", ""); st != 200 {
		t.Fatalf("guest opens looked: %d %v", st, v)
	}
	st, v := openView(g, live, "/open", "")
	if st != 200 {
		t.Fatalf("guest opens open: %d %v", st, v)
	}
	if out := rpc(g, v, "slop.call", map[string]any{"action": "setName", "args": map[string]any{"name": "Ada"}}); out["error"] != nil {
		t.Fatalf("setName: %v", out)
	}
	if out := rpc(g, v, "slop.call", map[string]any{"action": "post", "args": map[string]any{"text": "hi"}}); out["error"] != nil {
		t.Fatalf("post: %v", out)
	}
	_, me := g.do("GET", live, "/_site/me", nil, nil)
	vis, _ := me["id"].(string)

	b := h.browser()
	b.signIn("ada@example.com")
	signInSite(t, h, g, b, live, "/open")
	_, me = g.do("GET", live, "/_site/me", nil, nil)
	usr, _ := me["id"].(string)
	c, _ := me["claim"].(map[string]any)
	if c == nil || c["apps"] != 1.0 || c["grants"] != 0.0 || c["docs"] != 0.0 || c["places"] != 1.0 {
		t.Fatalf("the offer = %v", me["claim"])
	}
	if r, out := g.do("POST", live, "/_site/claim", map[string]any{"keep": true}, nil); r.StatusCode != 200 || out["apps"] != 1.0 {
		t.Fatalf("claim: %d %v", r.StatusCode, out)
	}
	waitFor(t, "the room to move the name", func() bool {
		p := docBody(h, admin, "open", "people/"+usr)
		return p != nil && p["name"] == "Ada"
	})
	ctx := context.Background()
	for _, id := range []string{"looked", "unused"} {
		s, err := h.k.Store(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if m := s.Meta("claim:" + vis); m != "" {
			t.Fatalf("%s was told: %q", id, m)
		}
	}
	// Settled: the offer is not made again.
	if _, me = g.do("GET", live, "/_site/me", nil, nil); me["claim"] != nil {
		t.Fatalf("offered again: %v", me["claim"])
	}
}
