package host

import (
	"strings"
	"testing"
)

// SLOP3-006: an app store made without a type joins a typed parameter
// mount once an admin sets its type, so one /f/:id mount serves every
// imported app instead of one exact mount each.
func TestStoreTypeJoinsTypedMount(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	adminNoScope := h.tokenFor("admin@example.com", "read", "write")
	member := h.tokenFor("member@example.com", "read", "write")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "orrery"})
	h.push(admin, map[string]any{"store": "orrery", "files": files(map[string]string{
		"app.json":   `{"title":"Orrery","capabilities":{"db":{}}}`,
		"index.html": `<!doctype html><title>o</title>orrery`,
	})})
	h.call(admin, "grant.set", map[string]any{"store": "orrery", "subject": "@guest", "level": "interact"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/f/:id", "storeParam": "id", "type": "release"})

	guest := h.site(live)
	if st, _ := openView(guest, live, "/f/orrery", ""); st == 200 {
		t.Fatal("an untyped store must not be served by a typed mount")
	}

	h.fail(member, "store.type", map[string]any{"id": "orrery", "type": "release"}, "permission_denied")
	h.fail(adminNoScope, "store.type", map[string]any{"id": "orrery", "type": "release"}, "permission_denied")
	h.fail(admin, "store.type", map[string]any{"id": "nope", "type": "release"}, "not_found")

	row := h.call(admin, "store.type", map[string]any{"id": "orrery", "type": "release"}).(map[string]any)
	if row["type"] != "release" {
		t.Fatalf("store.type returned %v", row)
	}
	meta := h.call(admin, "store.meta", map[string]any{"id": "orrery"}).(map[string]any)
	if m, _ := meta["meta"].(map[string]any); m["type"] != "release" {
		t.Fatalf("store meta type: %v", meta["meta"])
	}
	if st, v := openView(guest, live, "/f/orrery", ""); st != 200 {
		t.Fatalf("typed store through /f/:id: %d %v", st, v)
	}
	// Setting it again changes nothing; clearing takes it off the mount.
	h.call(admin, "store.type", map[string]any{"id": "orrery", "type": "release"})
	h.call(admin, "store.type", map[string]any{"id": "orrery", "type": ""})
	if st, _ := openView(h.site(live), live, "/f/orrery", ""); st == 200 {
		t.Fatal("a cleared type must leave the typed mount")
	}
}

// SLOP3-059: store.show names every address that serves a store, those of
// :param mounts too, and only those: a view of each of them reads that store.
func TestStoreShowNamesParamMounts(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "diary", "type": "diary"})
	h.push(admin, map[string]any{"store": "diary", "files": files(map[string]string{
		"app.json":   `{"title":"Diary","type":"diary","capabilities":{"db":{}}}`,
		"index.html": `<!doctype html><title>d</title>diary`,
	})})
	h.call(admin, "store.new", map[string]any{"id": "lab", "app": "diary", "type": "diary"})
	h.call(admin, "store.new", map[string]any{"id": "help", "app": "diary", "type": "diary"})
	h.call(admin, "store.new", map[string]any{"id": "other", "app": "diary", "type": "other"})
	for _, id := range []string{"diary", "lab", "help", "other"} {
		h.call(admin, "grant.set", map[string]any{"store": id, "subject": "@guest", "level": "view"})
		h.call(admin, "docs.set", map[string]any{"store": id, "path": "site/name", "data": map[string]any{"is": id}})
	}
	mount := func(args map[string]any) {
		args["host"] = live
		h.call(admin, "mount.set", args)
	}
	mount(map[string]any{"path": "/diary", "store": "diary"})
	mount(map[string]any{"path": "/diary/:site", "storeParam": "site", "type": "diary"})
	mount(map[string]any{"path": "/diary/help", "store": "diary"})        // hides :site for the store help
	mount(map[string]any{"path": "/by/:who/:site", "storeParam": "site"}) // who is anybody: no one address
	mount(map[string]any{"path": "/d/:site/*", "storeParam": "site", "type": "diary"})

	for id, want := range map[string]string{
		"diary": "/d/diary /diary /diary/diary /diary/help",
		"lab":   "/d/lab /diary/lab",
		"help":  "/d/help",
		"other": "",
	} {
		show := h.call(admin, "store.show", map[string]any{"store": id}).(map[string]any)
		paths := []string{}
		for i, u := range show["mounted"].([]any) {
			at := strings.TrimPrefix(u.(string), h.cfg.Origin(live))
			paths = append(paths, at)
			if api := show["apis"].([]any)[i].(map[string]any); api["url"] != u {
				t.Fatalf("%s: apis has %v for %v", id, api["url"], u)
			}
			guest := h.site(live)
			st, v := openView(guest, live, at, "")
			if st != 200 {
				t.Fatalf("%s is said to be at %s: %d %v", id, at, st, v)
			}
			if doc := asJSON(rpc(guest, v, "db.get", map[string]any{"path": "site/name"})); !strings.Contains(doc, `"is":"`+id+`"`) {
				t.Fatalf("%s is said to be at %s, which shows %s", id, at, doc)
			}
		}
		if got := strings.Join(paths, " "); got != want {
			t.Fatalf("%s is mounted at %q, want %q", id, got, want)
		}
		if unmounted := strings.Contains(asJSON(show["next"]), "is not mounted"); unmounted != (want == "") {
			t.Fatalf("%s: next = %v", id, show["next"])
		}
	}
}
