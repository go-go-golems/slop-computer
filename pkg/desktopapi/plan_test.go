package desktopapi

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// strip removes source locations, which differ between goja and V8.
func strip(v any) any {
	switch x := v.(type) {
	case map[string]any:
		out := map[string]any{}
		for k, val := range x {
			if k != "src" {
				out[k] = strip(val)
			}
		}
		return out
	case []any:
		for i := range x {
			x[i] = strip(x[i])
		}
	}
	return v
}

// SLOP-015: the example app plans in goja to the same IR as in Node
// (web/desktop-api/test/parity.test.ts writes and checks the golden file).
func TestPlanMatchesNode(t *testing.T) {
	src, err := FolderSource(filepath.Join("..", "..", "apps", "examples", "desktop-notes"))
	if err != nil {
		t.Fatal(err)
	}
	src.Store = "desktop-notes"
	raw, err := Plan(context.Background(), src, Options{Platform: "darwin"})
	if err != nil {
		t.Fatal(err)
	}
	var got, want any
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join("testdata", "desktop-notes.ir.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &want); err != nil {
		t.Fatal(err)
	}
	g, _ := json.MarshalIndent(strip(got), "", "  ")
	w, _ := json.MarshalIndent(want, "", "  ")
	if string(g) != string(w) {
		t.Fatalf("goja's IR differs from Node's:\n--- goja\n%s\n--- node\n%s", g, w)
	}
	var ir struct {
		Nodes []struct {
			Src string `json:"src"`
		} `json:"nodes"`
	}
	_ = json.Unmarshal(raw, &ir)
	if !strings.HasPrefix(ir.Nodes[3].Src, "desktop.js:") {
		t.Fatalf("source location %q does not name desktop.js", ir.Nodes[3].Src)
	}
}

// SLOP-015: a DesktopError comes back as an *Error with its code, message,
// hint and location in the app's file.
func TestPlanError(t *testing.T) {
	src := &Source{App: "bad", Store: "bad", Entry: "desktop.js", Features: []string{"tray"}, Files: []File{{
		Path: "desktop.js", Source: "export default (d) => {\n  d.tray('t').tooltp('x');\n};\n",
	}}}
	_, err := Plan(context.Background(), src, Options{})
	var de *Error
	if !errors.As(err, &de) {
		t.Fatalf("err = %v (%T)", err, err)
	}
	if de.Code != "unknown_method" || de.Message != "tray has no method 'tooltp'. Did you mean 'tooltip'?" || !strings.HasPrefix(de.At, "desktop.js:2:") {
		t.Fatalf("error = %+v", de)
	}
	src.Files[0].Source = "export default () => { for (;;) {} };"
	if _, err := Plan(context.Background(), src, Options{Timeout: 200e6}); err == nil || !strings.Contains(err.Error(), "did not finish its plan") {
		t.Fatalf("a loop: %v", err)
	}
}

// The focus timer example plans in goja: a timer, a radio menu from a
// parameter, a dock badge from a runtime signal.
func TestPlanFocusExample(t *testing.T) {
	src, err := FolderSource(filepath.Join("..", "..", "apps", "examples", "desktop-focus"))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := Plan(context.Background(), src, Options{Platform: "darwin"})
	if err != nil {
		t.Fatal(err)
	}
	var ir struct {
		Nodes []struct {
			ID   string `json:"id"`
			Kind string `json:"kind"`
		} `json:"nodes"`
		Diagnostics []string `json:"diagnostics"`
	}
	if err := json.Unmarshal(raw, &ir); err != nil {
		t.Fatal(err)
	}
	kinds := map[string]int{}
	for _, n := range ir.Nodes {
		kinds[n.Kind]++
	}
	if kinds["timer"] != 1 || kinds["dock"] != 1 || kinds["tray"] != 1 || kinds["item"] != 7 || len(ir.Diagnostics) != 0 {
		t.Fatalf("kinds %v, diagnostics %v", kinds, ir.Diagnostics)
	}
}
