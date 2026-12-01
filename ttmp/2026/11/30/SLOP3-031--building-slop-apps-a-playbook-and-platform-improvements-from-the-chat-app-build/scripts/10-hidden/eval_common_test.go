package host

// Hidden acceptance suite (SLOP3-032), shared part: the room set up through
// the platform, the callers (invited guests through their pages, the store
// owner and a store admin through the CLI's actor.call), and the rules every
// app shares (common-interface.md: agent, type, names, no direct writes).
//
// Written from the briefs alone, before any implementation existed. Every
// identifier is prefixed hev ("hidden eval") so it cannot collide with an
// agent's own helpers in pkg/host. Subtests use their own *testing.T only:
// the harness's h.call/h.fail would fail the parent test from a subtest.

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/llm"
)

// hevWho calls the app's actions: a guest through their page
// (slop.call), or a person through the CLI's verb (actor.call, what
// `slop call <store> <action> '<json>'` runs).
type hevWho struct {
	label string
	id    string // the visitor id the actor sees (ctx.visitor.id)
	g     *site
	v     map[string]any
	tok   string
}

type hevRoom struct {
	h      *harness
	app    string
	store  string
	live   string
	path   string
	admin  *hevWho // the store's owner (a platform admin), through the CLI
	mod    *hevWho // a person granted level admin on the store, through the CLI
	guests map[string]*hevWho
	order  []string // guest labels, in the order they were let in
	// policyErr is why the sample/agent policy could not be turned on.
	policyErr string
	// ownerPageErr is why the owner's page could not be opened.
	ownerPageErr string
	turn         int
}

// hevAppFiles reads apps/<name> of the repository as files.push entries,
// as `slop push` reads a folder: dot files and directories are skipped,
// so are non-regular files; bytes go as base64.
func hevAppFiles(t *testing.T, name string) []any {
	t.Helper()
	root := filepath.Join("..", "..", "apps", name)
	out := []any{}
	err := filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p != root && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || !d.Type().IsRegular() {
			return nil
		}
		b, err := os.ReadFile(p)
		rel, _ := filepath.Rel(root, p)
		out = append(out, map[string]any{"path": filepath.ToSlash(rel), "data": base64.StdEncoding.EncodeToString(b)})
		return err
	})
	if err != nil {
		t.Fatalf("apps/%s: %v", name, err)
	}
	return out
}

// hevSetup pushes apps/<app>, makes a room store running it (without
// --type, so it takes the manifest's type), mounts it, turns on the
// model for guests (policy sample @guest on, llm @guest on), makes an
// interact invite, and lets in one guest per label (every suite uses Ann,
// Ben, Cat with names, and Dee, Eve without, for the setName subtests).
// Names are then set for every guest whose label is in named, and for the
// owner and the store admin; a refused name is only logged here (the
// setName subtests check the rule). The owner also opens their own page.
func hevSetup(t *testing.T, app string, labels []string, named map[string]bool) *hevRoom {
	t.Helper()
	h := newHarness(t)
	h.a.SetLLM(&llm.Fake{})
	tok := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	r := &hevRoom{h: h, app: app, store: app + "-room", live: live, guests: map[string]*hevWho{}}
	r.path = "/" + r.store
	h.call(tok, "store.new", map[string]any{"id": app})
	h.push(tok, map[string]any{"store": app, "files": hevAppFiles(t, app)})
	h.call(tok, "store.new", map[string]any{"id": r.store, "app": app})
	h.call(tok, "mount.set", map[string]any{"host": live, "path": r.path, "store": r.store})
	// An app that declares neither agent nor sample cannot have the cell
	// turned on; that fails the agent subtest, not the whole suite.
	if st, out := api(t, h, tok, "policy.set", map[string]any{"app": app, "capability": "sample", "audience": "@guest", "value": "on"}); st != 200 {
		r.policyErr = fmt.Sprintf("policy set %s sample @guest on: %d %s", app, st, hevJSON(out))
		t.Logf("setup: %s", r.policyErr)
	}
	h.call(tok, "llm.set", map[string]any{"subject": "@guest", "value": "on", "budget": 50000})
	inv := h.call(tok, "invite.new", map[string]any{"store": r.store, "level": "interact", "hours": 24}).(map[string]any)
	secret, _ := inv["secret"].(string)
	if secret == "" {
		t.Fatalf("invite.new: no secret: %v", inv)
	}
	r.admin = &hevWho{label: "owner", tok: tok, id: h.call(tok, "whoami", nil).(map[string]any)["id"].(string)}
	// The owner's own page on the room (signed in on the live host), for
	// the direct-write check: no page may write, the owner's included.
	ob := h.browser()
	ob.signIn("admin@example.com")
	osite := h.site(live)
	signInSite(t, h, osite, ob, live, r.path)
	if st, v := openView(osite, live, r.path, ""); st == 200 && v["secret"] != nil {
		r.admin.g, r.admin.v = osite, v
	} else {
		r.ownerPageErr = fmt.Sprintf("the owner's page on %s: %d %s", r.path, st, hevJSON(v))
		t.Logf("setup: %s", r.ownerPageErr)
	}
	mtok := h.tokenFor("mod@example.com")
	r.mod = &hevWho{label: "store admin", tok: mtok, id: h.call(mtok, "whoami", nil).(map[string]any)["id"].(string)}
	h.call(tok, "grant.set", map[string]any{"store": r.store, "subject": r.mod.id, "level": "admin"})
	for _, l := range labels {
		g := h.site(live)
		st, v := openView(g, live, r.path, secret)
		if st != 200 || v["level"] != "interact" {
			t.Fatalf("guest %s opens the invite: %d %v", l, st, v)
		}
		_, me := g.do("GET", live, "/_site/me", nil, nil)
		id, _ := me["id"].(string)
		if !strings.HasPrefix(id, "vis_") {
			t.Fatalf("guest %s: no visitor id: %v", l, me)
		}
		r.guests[l] = &hevWho{label: l, id: id, g: g, v: v}
		r.order = append(r.order, l)
	}
	for _, w := range []*hevWho{r.admin, r.mod} {
		if _, c, m := r.try(t, w, "setName", map[string]any{"name": map[string]string{"owner": "Owner", "store admin": "Moderator"}[w.label]}); c != "" {
			t.Logf("setup: setName for %s: %s: %s", w.label, c, m)
		}
	}
	for _, l := range r.order {
		if named[l] {
			if _, c, m := r.try(t, r.guests[l], "setName", map[string]any{"name": l}); c != "" {
				t.Logf("setup: setName for %s: %s: %s", l, c, m)
			}
		}
	}
	return r
}

// hevTrio is three different named guests in roles: a is the one who
// makes the poll, card or question, b and c are others in the room.
type hevTrio struct{ a, b, c *hevWho }

// trio rotates the roles over Ann, Ben and Cat, so no one person makes
// every poll, card or question (an app may limit how fast one person adds;
// the brief neither asks for nor forbids that).
func (r *hevRoom) trio() hevTrio {
	n := []string{"Ann", "Ben", "Cat"}
	k := r.turn % 3
	r.turn++
	return hevTrio{r.guests[n[k]], r.guests[n[(k+1)%3]], r.guests[n[(k+2)%3]]}
}

// try calls an action as w: the result, or the error's code and message.
func (r *hevRoom) try(t *testing.T, w *hevWho, action string, args map[string]any) (any, string, string) {
	t.Helper()
	if args == nil {
		args = map[string]any{}
	}
	var out map[string]any
	if w.tok != "" {
		_, out = api(t, r.h, w.tok, "actor.call", map[string]any{"store": r.store, "action": action, "args": args})
	} else {
		out = rpc(w.g, w.v, "slop.call", map[string]any{"action": action, "args": args})
	}
	if e, ok := out["error"].(map[string]any); ok {
		c, _ := e["code"].(string)
		m, _ := e["message"].(string)
		if c == "" {
			c = "(no code)"
		}
		return nil, c, m
	}
	res, ok := out["result"]
	if !ok {
		return nil, "(no result)", hevJSON(out)
	}
	return res, "", ""
}

// ok calls an action that must succeed.
func (r *hevRoom) ok(t *testing.T, w *hevWho, action string, args map[string]any) any {
	t.Helper()
	res, c, m := r.try(t, w, action, args)
	if c != "" {
		t.Fatalf("%s as %s %s: want success, got %s: %s", action, w.label, hevJSON(args), c, m)
	}
	return res
}

// obj calls an action that must succeed with a JSON object.
func (r *hevRoom) obj(t *testing.T, w *hevWho, action string, args map[string]any) map[string]any {
	t.Helper()
	res := r.ok(t, w, action, args)
	o, ok := res.(map[string]any)
	if !ok {
		t.Fatalf("%s as %s %s: want an object, got %s", action, w.label, hevJSON(args), hevJSON(res))
	}
	return o
}

// fails calls an action that must fail with code. It reports and goes on.
func (r *hevRoom) fails(t *testing.T, w *hevWho, action string, args map[string]any, code string) bool {
	t.Helper()
	res, c, m := r.try(t, w, action, args)
	if c != code {
		if c == "" {
			t.Errorf("%s as %s %s: want %s, got success %s", action, w.label, hevJSON(args), code, hevJSON(res))
		} else {
			t.Errorf("%s as %s %s: want %s, got %s: %s", action, w.label, hevJSON(args), code, c, m)
		}
		return false
	}
	return true
}

// doc reads a document as the store's owner (docs.get): its body, or nil.
func (r *hevRoom) doc(t *testing.T, path string) map[string]any {
	t.Helper()
	st, out := api(t, r.h, r.admin.tok, "docs.get", map[string]any{"store": r.store, "path": path})
	if st != 200 {
		return nil
	}
	res, _ := out["result"].(map[string]any)
	b, _ := res["body"].(map[string]any)
	return b
}

// field checks one field of a JSON object against a value, comparing as
// JSON (so 1 and 1.0 are the same).
func hevField(t *testing.T, what string, o map[string]any, key string, want any) {
	t.Helper()
	got, ok := o[key]
	if !ok {
		t.Errorf("%s: no field %q in %s", what, key, hevJSON(o))
		return
	}
	if !hevSame(got, want) {
		t.Errorf("%s: %s = %s, want %s", what, key, hevJSON(got), hevJSON(want))
	}
}

// hevHas checks that o[key] is an object with at least the fields want
// (extra fields are the app's design).
func hevHas(t *testing.T, what string, o map[string]any, key string, want map[string]any) {
	t.Helper()
	sub, ok := o[key].(map[string]any)
	if !ok {
		t.Errorf("%s: %s = %s, want an object with %s", what, key, hevJSON(o[key]), hevJSON(want))
		return
	}
	for k, v := range want {
		hevField(t, what+": "+key, sub, k, v)
	}
}

func hevSame(a, b any) bool {
	return reflect.DeepEqual(hevNorm(a), hevNorm(b))
}

func hevNorm(v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprintf("unmarshalable %T", v)
	}
	var out any
	_ = json.Unmarshal(b, &out)
	return out
}

func hevJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprintf("%v", v)
	}
	s := string(b)
	if len(s) > 400 {
		s = s[:400] + "…"
	}
	return s
}

// hevID is the string id field of a result.
func hevID(t *testing.T, what string, o map[string]any, key string) string {
	t.Helper()
	id, _ := o[key].(string)
	if id == "" {
		t.Fatalf("%s: no string %q in %s", what, key, hevJSON(o))
	}
	return id
}

// hevCommonRules runs the rules every app shares (common-interface.md).
// coll is the app's collection (polls, cards, questions); existing makes
// one of its documents through an action and returns its id.
func hevCommonRules(t *testing.T, r *hevRoom, coll string, existing func(t *testing.T) string) {
	// "The model: the app's model features use slop's agent capability."
	// With the policy on for @guest, the manifest's agent reaches the page.
	t.Run("agent capability", func(t *testing.T) {
		if r.policyErr != "" {
			t.Errorf("%s", r.policyErr)
		}
		for _, l := range r.order {
			caps, _ := r.guests[l].v["caps"].(map[string]any)
			if caps == nil || caps["agent"] == nil {
				t.Errorf("guest %s: agent not granted: caps %s", l, hevJSON(r.guests[l].v["caps"]))
			}
		}
	})

	// "Where: the app lives in apps/<name>/, and its manifest's type is <name>."
	// The room was made without --type, so it carries the manifest's type.
	t.Run("manifest type", func(t *testing.T) {
		st, out := api(t, r.h, r.admin.tok, "store.ls", map[string]any{})
		rows, _ := out["result"].([]any)
		if st != 200 {
			t.Fatalf("store.ls: %d %v", st, out)
		}
		for _, x := range rows {
			if m, _ := x.(map[string]any); m != nil && m["id"] == r.store {
				if m["type"] != r.app {
					t.Errorf("the room's type (from app.json) = %v, want %q", m["type"], r.app)
				}
				return
			}
		}
		t.Errorf("room %s not in store.ls: %s", r.store, hevJSON(rows))
	})

	// Names: "setName({name}) → {name}. A name is 1–32 characters after
	// trimming, unique in the store ignoring case (conflict otherwise),
	// and llm is refused (invalid_argument)." Dee and Eve have no name yet.
	dee, eve := r.guests["Dee"], r.guests["Eve"]
	t.Run("setName valid", func(t *testing.T) {
		o := r.obj(t, dee, "setName", map[string]any{"name": "Dee"})
		hevField(t, "setName Dee", o, "name", "Dee")
	})
	t.Run("setName 32 after trimming", func(t *testing.T) {
		o := r.obj(t, dee, "setName", map[string]any{"name": "  " + strings.Repeat("d", 32) + "  "})
		if _, ok := o["name"].(string); !ok {
			t.Errorf("setName: no name in %s", hevJSON(o))
		}
		r.obj(t, dee, "setName", map[string]any{"name": strings.Repeat("e", 32)})
	})
	t.Run("setName too long", func(t *testing.T) {
		r.fails(t, dee, "setName", map[string]any{"name": strings.Repeat("f", 33)}, "invalid_argument")
	})
	t.Run("setName empty", func(t *testing.T) {
		r.fails(t, dee, "setName", map[string]any{"name": ""}, "invalid_argument")
		r.fails(t, dee, "setName", map[string]any{"name": "   "}, "invalid_argument")
	})
	t.Run("setName duplicate ignoring case", func(t *testing.T) {
		hevField(t, "setName Eve", r.obj(t, eve, "setName", map[string]any{"name": "Eve"}), "name", "Eve")
		r.fails(t, dee, "setName", map[string]any{"name": "eVE"}, "conflict")
		r.fails(t, dee, "setName", map[string]any{"name": "ANN"}, "conflict") // Ann's, from setup
	})
	t.Run("setName llm refused", func(t *testing.T) {
		r.fails(t, dee, "setName", map[string]any{"name": "llm"}, "invalid_argument")
	})

	// "No direct writes: no page may write any of the app's documents
	// directly; all writes go through the actions."
	// w's page tries to make <coll>/<forged> and to set, update and delete
	// an existing document; every write must be refused and change nothing.
	directWrites := func(t *testing.T, w *hevWho, forgedID string) {
		id := existing(t)
		before := r.doc(t, coll+"/"+id)
		if before == nil {
			t.Fatalf("%s/%s made by an action is not readable", coll, id)
		}
		forged := map[string]any{"text": "forged", "question": "forged", "author": w.id, "column": "todo", "state": "open", "votes": 99, "options": []string{"a", "b"}}
		for _, wr := range []map[string]any{
			{"path": coll + "/" + forgedID, "op": "set", "body": forged},
			{"path": coll + "/" + id, "op": "set", "body": forged},
			{"path": coll + "/" + id, "op": "update", "body": map[string]any{"text": "forged", "question": "forged", "votes": 99}},
			{"path": coll + "/" + id, "op": "delete"},
		} {
			if out := rpc(w.g, w.v, "db.write", wr); out["error"] == nil {
				t.Errorf("%s's page wrote %s (%s) directly: %s", w.label, wr["path"], wr["op"], hevJSON(out))
			}
		}
		if d := r.doc(t, coll+"/"+forgedID); d != nil {
			t.Errorf("%s/%s exists after a direct write: %s", coll, forgedID, hevJSON(d))
		}
		if after := r.doc(t, coll+"/"+id); !hevSame(before, after) {
			t.Errorf("%s/%s changed by direct writes: %s -> %s", coll, id, hevJSON(before), hevJSON(after))
		}
	}
	t.Run("no direct page writes", func(t *testing.T) {
		directWrites(t, r.guests["Ann"], "hev-forged")
	})
	t.Run("no direct page writes by the store owner", func(t *testing.T) {
		if r.admin.g == nil {
			t.Fatalf("%s", r.ownerPageErr)
		}
		directWrites(t, r.admin, "hev-forged-owner")
	})
}
