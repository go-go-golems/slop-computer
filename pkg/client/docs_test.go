package client

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

// SLOP3-054: slop push refuses an app whose help pages do not load, before
// it sends anything; an app without slop.docs, or whose pages load, is
// pushed as before.
func TestPushChecksHelpPages(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"result": {"n": 1}}`))
	}))
	defer srv.Close()
	c := &Client{Server: srv.URL, Token: "t", HTTP: srv.Client()}
	dir := t.TempDir()
	write := func(p, body string) {
		_ = os.MkdirAll(filepath.Dir(filepath.Join(dir, p)), 0o755)
		if err := os.WriteFile(filepath.Join(dir, p), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("app.json", `{"slop": {"docs": ["docs/*.md"]}}`)
	write("docs/a.md", "---\nSlug: a\nTitle: A\n---\nfine\n")
	write("docs/b.md", "---\nSlug: a\nTitle: B\nComands: [x]\n---\n")
	write("docs/c.md", "---\nSlug: c\nTitle: C\n---\nsee \x1b]0;pwned\x07 here\n")
	write("docs/notes.txt", "not a page")
	_, err := c.Push("app", dir, map[string]any{"ifAt": 0})
	if err == nil || calls.Load() != 0 {
		t.Fatalf("pushed: %v, %d calls", err, calls.Load())
	}
	for _, w := range []string{
		"invalid_argument: app.json's slop.docs: 2 help pages do not load:",
		`docs/b.md: line 4: unknown key "Comands"`,
		"docs/c.md: line 5: a control character (U+001B)",
		"Nothing was pushed.",
	} {
		if !strings.Contains(err.Error(), w) {
			t.Fatalf("no %q in %v", w, err)
		}
	}
	write("docs/b.md", "---\nSlug: b\nTitle: B\n---\n")
	write("docs/c.md", "---\nSlug: c\nTitle: C\n---\nfine\n")
	if _, err := c.Push("app", dir, map[string]any{"ifAt": 0}); err != nil || calls.Load() == 0 {
		t.Fatalf("good pages: %v, %d calls", err, calls.Load())
	}
	// a manifest that does not parse is the server's to report
	write("app.json", `{"slop": {"docs": 3}}`)
	if _, err := c.Push("app", dir, map[string]any{"ifAt": 0}); err != nil {
		t.Fatalf("bad manifest: %v", err)
	}
}
