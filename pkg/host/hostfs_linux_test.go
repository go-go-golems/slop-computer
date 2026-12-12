package host

import (
	"context"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/actor"
	"github.com/go-go-golems/slop-computer/pkg/config"
)

func TestHostFS(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(dir+"/demo", []byte("abcd"), 0600); err != nil {
		t.Fatal(err)
	}
	h := newHarnessWith(t, func(c *config.Config) {
		c.Local = false
		c.Desktop.OwnerEmail = "admin@example.com"
		c.DesktopSecret = strings.Repeat("x", config.MinDesktopSecret)
		c.Actors.HostFS.Root = "lab"
		c.Actors.HostFS.Path = dir
	})
	t.Cleanup(func() { _ = h.srv.root.Close() })
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "disk"})
	h.push(admin, map[string]any{"store": "disk", "files": files(map[string]string{
		"app.json":   `{"title":"disk","type":"disk","actor":"actor.js","capabilities":{"db":{}}}`,
		"actor.js":   `const disk=use("hostfs");defineActor({actions:{list: {requires:"admin", async run(){return disk?(await disk.walk(".","")).entries[0].name:null}}}})`,
		"index.html": "<title>test</title>"})})
	h.call(admin, "store.new", map[string]any{"id": "other", "app": "disk", "type": "disk"})
	call := func(store string) any {
		return h.call(admin, "actor.call", map[string]any{"store": store, "action": "list"})
	}
	trust := func(n int) {
		h.call(admin, "app.trust", map[string]any{"app": "disk", "module": "hostfs", "config": map[string]any{"store": "disk", "root": "lab", "version": n}})
	}
	if call("disk") != nil {
		t.Fatal("without grant")
	}
	trust(2)
	if call("disk") != nil {
		t.Fatal("wrong version")
	}
	trust(1)
	if got := call("disk"); got != "demo" {
		t.Fatalf("granted: %v", got)
	}
	if call("other") != nil {
		t.Fatal("sibling")
	}
	// The module is loaded. First check is intercept, second is dispatch,
	// third is settlement. Simulate delegate replacement during I/O.
	original := h.a.Grant
	var checks atomic.Int32
	h.a.Grant = func(ctx context.Context, app, name string) (actor.Grant, bool) {
		g, ok := original(ctx, app, name)
		if name == "hostfs" && checks.Add(1) >= 3 {
			g.Delegate = "replacement"
		}
		return g, ok
	}
	h.fail(admin, "actor.call", map[string]any{"store": "disk", "action": "list"}, "permission_denied")
	h.a.Grant = original
	h.call(admin, "app.untrust", map[string]any{"app": "disk", "module": "hostfs"})
	if call("disk") != nil {
		t.Fatal("revoked")
	}
}
