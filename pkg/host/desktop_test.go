package host

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/go-go-golems/slop-computer/pkg/config"
	"github.com/go-go-golems/slop-computer/pkg/registry"
)

// desktopNotesFiles is apps/examples/desktop-notes as push files: text as
// text, the icons in base64.
func desktopNotesFiles(t *testing.T) []any {
	t.Helper()
	root := filepath.Join("..", "..", "apps", "examples", "desktop-notes")
	out := []any{}
	err := filepath.WalkDir(root, func(p string, e os.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		if utf8.Valid(b) {
			out = append(out, map[string]any{"path": filepath.ToSlash(rel), "text": string(b)})
		} else {
			out = append(out, map[string]any{"path": filepath.ToSlash(rel), "data": base64.StdEncoding.EncodeToString(b)})
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// SLOP-015: app.desktop hands out the desktop file and what it includes,
// icons in base64, and says so when an app has no desktop capability.
func TestAppDesktopVerb(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "desktop-notes"})
	h.push(admin, map[string]any{"store": "desktop-notes", "files": desktopNotesFiles(t)})

	out := h.call(admin, "app.desktop", map[string]any{"store": "desktop-notes"}).(map[string]any)
	if out["entry"] != "desktop.js" || out["level"] != "admin" {
		t.Fatalf("app.desktop = %v", out)
	}
	if got := out["features"].([]any); len(got) != 6 || got[0] != "drop" || got[1] != "files" {
		t.Fatalf("features = %v", got)
	}
	paths := []string{}
	var icon map[string]any
	for _, f := range out["files"].([]any) {
		m := f.(map[string]any)
		paths = append(paths, m["path"].(string))
		if m["path"] == "icons/tray.png" {
			icon = m
		}
	}
	slices.Sort(paths)
	want := []string{"desktop.js", "fragments/confirm.js", "icons/tray.png", "icons/tray@2x.png", "templates/idea.md", "templates/meeting.md"}
	if !slices.Equal(paths, want) {
		t.Fatalf("files = %v, want %v", paths, want)
	}
	if icon["encoding"] != "base64" {
		t.Fatalf("icon = %v", icon)
	}
	if b, _ := base64.StdEncoding.DecodeString(icon["source"].(string)); len(b) < 8 || string(b[1:4]) != "PNG" {
		t.Fatal("the icon did not come back as its PNG bytes")
	}
	have := h.call(admin, "app.desktop", map[string]any{"store": "desktop-notes", "have": "desktop-notes@1"}).(map[string]any)
	if have["unchanged"] != true || len(have["files"].([]any)) != 0 {
		t.Fatalf("have = %v", have)
	}

	h.call(admin, "store.new", map[string]any{"id": "plain"})
	h.push(admin, map[string]any{"store": "plain", "files": files(map[string]string{"app.json": `{"title":"P","capabilities":{"db":{}}}`})})
	none := h.call(admin, "app.desktop", map[string]any{"store": "plain"}).(map[string]any)
	if !strings.Contains(none["note"].(string), "declares no desktop capability") {
		t.Fatalf("note = %v", none)
	}
}

// SLOP-015: use('desktop') in the actor replaces the document
// desktop/state/values/<name> ({value}), which d.state(name) follows; an
// object value is replaced, not merged (review of PR #68, finding 1).
func TestActorDesktopState(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "desktop-notes"})
	h.push(admin, map[string]any{"store": "desktop-notes", "files": desktopNotesFiles(t)})
	r := h.call(admin, "actor.call", map[string]any{"store": "desktop-notes", "action": "add", "args": map[string]any{"text": "hello"}}).(map[string]any)
	if r["unread"].(float64) != 1 {
		t.Fatalf("add = %v", r)
	}
	doc := h.call(admin, "docs.get", map[string]any{"store": "desktop-notes", "path": "desktop/state/values/unread"}).(map[string]any)
	if body := doc["body"].(map[string]any); body["value"].(float64) != 1 {
		t.Fatalf("desktop/state/values/unread = %v", doc)
	}
	h.call(admin, "actor.call", map[string]any{"store": "desktop-notes", "action": "markAllRead"})
	doc = h.call(admin, "docs.get", map[string]any{"store": "desktop-notes", "path": "desktop/state/values/unread"}).(map[string]any)
	if body := doc["body"].(map[string]any); body["value"].(float64) != 0 {
		t.Fatalf("after markAllRead = %v", doc)
	}
}

// SLOP-015: a page gets the desktop capability only on a desktop server,
// as an admin, with the app's desktop policy cell on.
func TestDesktopCapabilityGrant(t *testing.T) {
	for _, c := range []struct {
		name    string
		desktop bool
		policy  bool
		email   string
		want    bool
	}{
		{"desktop owner with policy", true, true, "admin@example.com", true},
		{"policy off", true, false, "admin@example.com", false},
		{"not a desktop server", false, true, "admin@example.com", false},
		{"a member", true, true, "bea@example.com", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := newHarnessWith(t, func(cfg *config.Config) {
				if c.desktop {
					cfg.Desktop = config.Desktop{OwnerEmail: "admin@example.com"}
				}
			})
			admin := h.tokenFor("admin@example.com", "read", "write", "admin")
			live := h.cfg.Hosts.Live[0]
			h.call(admin, "store.new", map[string]any{"id": "desktop-notes"})
			h.push(admin, map[string]any{"store": "desktop-notes", "files": desktopNotesFiles(t)})
			h.call(admin, "mount.set", map[string]any{"host": live, "path": "/notes", "store": "desktop-notes"})
			h.call(admin, "grant.set", map[string]any{"store": "desktop-notes", "subject": "@member", "level": "interact"})
			if c.policy {
				h.call(admin, "policy.set", map[string]any{"app": "desktop-notes", "capability": "desktop", "audience": "@admin", "value": "on"})
				h.call(admin, "policy.set", map[string]any{"app": "desktop-notes", "capability": "desktop", "audience": "@member", "value": "on"})
			}
			b := h.browser()
			b.signIn(c.email)
			s := h.site(live)
			signInSite(t, h, s, b, live, "/notes")
			st, v := openView(s, live, "/notes", "")
			if st != 200 {
				t.Fatalf("open: %d %v", st, v)
			}
			caps := v["caps"].(map[string]any)
			got, ok := caps["desktop"].(map[string]any)
			if ok != c.want {
				t.Fatalf("desktop granted = %v, want %v (caps %v)", ok, c.want, caps)
			}
			if ok && len(got["features"].([]any)) != 6 {
				t.Fatalf("features = %v", got)
			}
		})
	}
}

// SLOP-015: capabilities.desktop is checked when an app is pushed.
func TestDesktopManifestErrors(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	for i, c := range []struct{ desktop, want string }{
		{`{"features":["trays"]}`, `features: unknown "trays"`},
		{`{"entry":"/abs.js"}`, `entry: "/abs.js" is not a .js, .mjs or .ts file in the tree`},
		{`{"level":"owner"}`, `level: "owner" is not view, interact or admin`},
		{`{"include":["../x"]}`, `include: "../x" is not a relative glob`},
	} {
		id := "bad" + string(rune('a'+i))
		h.call(admin, "store.new", map[string]any{"id": id})
		h.push(admin, map[string]any{"store": id, "files": files(map[string]string{
			"app.json": `{"title":"Bad","capabilities":{"desktop":` + c.desktop + `}}`, "desktop.js": "export default () => {}"})})
		st := h.call(admin, "app.status", map[string]any{"store": id}).(map[string]any)
		if !strings.Contains(strings.ReplaceAll(st["broken"].(string), `\"`, `"`), c.want) {
			t.Errorf("%s: broken = %q, want %q", c.desktop, st["broken"], c.want)
		}
	}
}

// The review of PR #68 (SLOP-014 14.4): after a port change, mount.rehost
// moves the old host's mounts to the current one, keeping what they
// carry; a path the new host already mounts stays.
func TestMountRehost(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := h.cfg.Hosts.Live[0]
	old := "apps.localhost:9"
	for _, id := range []string{"a", "b"} {
		h.call(admin, "store.new", map[string]any{"id": id})
	}
	// mounts on a host this server no longer has (as after a port change)
	for _, m := range []registry.Mount{{Host: old, Path: "/a", Store: "a"}, {Host: old, Path: "/b", Store: "b"}} {
		if _, err := h.k.Registry.SetMount(context.Background(), "test", "test", m); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.k.Registry.SetMount(context.Background(), "test", "test", registry.Mount{Host: live, Path: "/b", Store: "a"}); err != nil {
		t.Fatal(err)
	}
	out := h.call(admin, "mount.rehost", map[string]any{"from": old, "to": live}).(map[string]any)
	if fmt.Sprint(out["moved"]) != "[/a]" || fmt.Sprint(out["kept"]) != "[/b]" {
		t.Fatalf("rehost = %v", out)
	}
	ms, err := h.k.Registry.Mounts(context.Background(), live)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, m := range ms {
		got[m.Path] = m.Store
	}
	if got["/a"] != "a" || got["/b"] != "a" {
		t.Fatalf("mounts at %s: %v", live, got)
	}
	h.fail(admin, "mount.rehost", map[string]any{"from": live, "to": "nowhere.localhost:1"}, "invalid_argument")
}
