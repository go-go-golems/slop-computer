package appverbs

import (
	"os"
	"path/filepath"
	"testing"
)

// SLOP3-038: without an app.json, every .js and .ts file of the folder is a
// verb file, except under node_modules and dot directories; with one in the
// folder's parent, its include globs choose, relative to it.
func TestFolderSource(t *testing.T) {
	dir := t.TempDir()
	for p, body := range map[string]string{
		"a.js": "function a() {}", "sub/b.ts": "function b() {}", "notes.md": "#",
		"node_modules/x/x.js": "x", ".hidden/y.js": "y",
	} {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(dir, p)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, p), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	src, err := FolderSource(dir)
	if err != nil {
		t.Fatal(err)
	}
	got := []string{}
	for _, f := range src.Files {
		got = append(got, f.Path)
	}
	if len(got) != 2 || got[0] != "a.js" || got[1] != "sub/b.ts" {
		t.Fatalf("files: %v", got)
	}

	app := t.TempDir()
	if err := os.WriteFile(filepath.Join(app, "app.json"), []byte(`{"type": "kit", "slop": {"verbs": {"alias": "kt", "include": ["verbs/*.js"], "title": "meta"}}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"verbs/one.js", "verbs/lib/two.js", "actor.js"} {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(app, p)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(app, p), []byte("function f() {}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	src, err = FolderSource(filepath.Join(app, "verbs"))
	if err != nil {
		t.Fatal(err)
	}
	if len(src.Files) != 1 || src.Files[0].Path != "verbs/one.js" || src.Alias != "kt" || src.Type != "kit" || src.Title != "meta" {
		t.Fatalf("with app.json: %+v", src)
	}
}
