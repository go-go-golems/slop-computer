package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

// A work tree with files at its root and in a subdirectory, run from below
// both: nearer files win, .local wins over its committed neighbour, keys
// merge, and every key knows its file.
func TestLoadPrecedence(t *testing.T) {
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	user := filepath.Join(t.TempDir(), "config.yaml")
	t.Setenv("SLOP_CONFIG", user)
	write(t, user, "default: stage\nremotes:\n  stage: https://slop.example.com\n  yolo: https://slop.yolo.example\naliases:\n  pb: {remote: yolo, app: pinboard}\n")
	write(t, filepath.Join(root, ProjectFile), "default: local\nremotes:\n  local: http://slop.localhost:18300\naliases:\n  chat-dev: {remote: local, source: ./apps/chat/verbs}\n")
	write(t, filepath.Join(root, LocalProjectFile), "default: yolo\n")
	write(t, filepath.Join(root, "apps", "chat", ProjectFile), "remotes:\n  local: http://slop.localhost:18400\n")
	cwd := filepath.Join(root, "apps", "chat", "verbs")
	if err := os.MkdirAll(cwd, 0o755); err != nil {
		t.Fatal(err)
	}

	c, err := Load(context.Background(), cwd)
	if err != nil {
		t.Fatal(err)
	}
	if c.Default != "yolo" || c.Origins["default"] != filepath.Join(root, LocalProjectFile) {
		t.Fatalf("default %q from %q, want yolo from the root's .local file", c.Default, c.Origins["default"])
	}
	if c.Remotes["local"] != "http://slop.localhost:18400" || c.Origins["remotes.local"] != filepath.Join(root, "apps", "chat", ProjectFile) {
		t.Fatalf("local = %q from %q, want the nearer file's", c.Remotes["local"], c.Origins["remotes.local"])
	}
	if c.Remotes["stage"] == "" || c.Aliases["pb"].Remote != "yolo" {
		t.Fatalf("the user file's keys are lost: %+v", c.File)
	}
	dev := c.Aliases["chat-dev"]
	if dev.Kind() != KindFolder || dev.Folder() != filepath.Join(root, "apps", "chat", "verbs") {
		t.Fatalf("chat-dev: kind %s, folder %s", dev.Kind(), dev.Folder())
	}
	want := []string{user, filepath.Join(root, ProjectFile), filepath.Join(root, LocalProjectFile), filepath.Join(root, "apps", "chat", ProjectFile)}
	if strings.Join(c.Files, "\n") != strings.Join(want, "\n") {
		t.Fatalf("files read:\n%s\nwant:\n%s", strings.Join(c.Files, "\n"), strings.Join(want, "\n"))
	}
	if u, from, err := c.DefaultURL(); err != nil || u != "https://slop.yolo.example" || from != filepath.Join(root, LocalProjectFile) {
		t.Fatalf("DefaultURL = %q, %q, %v", u, from, err)
	}
}

// Outside a work tree only the current directory's files apply: a file in
// a parent directory does not leak in.
func TestNoWalkOutsideAWorkTree(t *testing.T) {
	t.Setenv("SLOP_CONFIG", filepath.Join(t.TempDir(), "none.yaml"))
	parent := t.TempDir()
	write(t, filepath.Join(parent, ProjectFile), "default: parent\n")
	cwd := filepath.Join(parent, "sub")
	write(t, filepath.Join(cwd, ProjectFile), "default: here\n")
	c, err := Load(context.Background(), cwd)
	if err != nil {
		t.Fatal(err)
	}
	if c.Default != "here" || len(c.Files) != 1 {
		t.Fatalf("default %q from %v, want only the current directory's file", c.Default, c.Files)
	}
	if got := Candidates(cwd); len(got) != 3 || !got[1].Found || got[2].Found {
		t.Fatalf("candidates: %+v", got)
	}
}

// Unknown keys are errors naming the file: a typo, or a token that must not
// be in a config file.
func TestStrictDecoding(t *testing.T) {
	cwd := t.TempDir()
	t.Setenv("SLOP_CONFIG", filepath.Join(t.TempDir(), "none.yaml"))
	write(t, filepath.Join(cwd, ProjectFile), "default: yolo\ntoken: slp_secret\n")
	_, err := Load(context.Background(), cwd)
	if err == nil || !strings.Contains(err.Error(), filepath.Join(cwd, ProjectFile)) || !strings.Contains(err.Error(), "field token not found") {
		t.Fatalf("a token key: %v", err)
	}
	write(t, filepath.Join(cwd, ProjectFile), "aliases:\n  pb: {remote: yolo, ap: pinboard}\n")
	if _, err := Load(context.Background(), cwd); err == nil || !strings.Contains(err.Error(), "field ap not found") {
		t.Fatalf("a typo: %v", err)
	}
	write(t, filepath.Join(cwd, ProjectFile), "")
	if _, err := Load(context.Background(), cwd); err != nil {
		t.Fatalf("an empty file: %v", err)
	}
}

func TestRemoteURL(t *testing.T) {
	c := &Config{File: File{Remotes: map[string]string{"yolo": "https://slop.yolo.example/", "local": "http://slop.localhost:18300"}}}
	for in, want := range map[string]string{"yolo": "https://slop.yolo.example", "HTTP://Slop.Localhost:18300/": "http://slop.localhost:18300", " local ": "http://slop.localhost:18300"} {
		if got, err := c.RemoteURL(in); err != nil || got != want {
			t.Fatalf("RemoteURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	if _, err := c.RemoteURL("stage"); err == nil || !strings.Contains(err.Error(), "the remotes are local, yolo") {
		t.Fatalf("unknown remote: %v", err)
	}
	if _, err := (&Config{}).RemoteURL("stage"); err == nil || !strings.Contains(err.Error(), "slop remote add stage <url>") {
		t.Fatalf("no remotes: %v", err)
	}
}

func TestUpdateUser(t *testing.T) {
	p := filepath.Join(t.TempDir(), "slop", "config.yaml")
	t.Setenv("SLOP_CONFIG", p)
	if err := UpdateUser(func(f *File) error {
		f.Default = "yolo"
		f.Remotes = map[string]string{"yolo": "https://slop.yolo.example"}
		f.Aliases = map[string]Alias{"pb": {Remote: "yolo", App: "pinboard"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	f, err := ReadFile(p)
	if err != nil || f.Default != "yolo" || f.Aliases["pb"].App != "pinboard" {
		t.Fatalf("reread: %+v, %v", f, err)
	}
	if fi, _ := os.Stat(p); fi.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", fi.Mode().Perm())
	}
}

func TestTreeDigest(t *testing.T) {
	a := TreeDigest(map[string][]byte{"verbs/a.js": []byte("a"), "verbs/b.js": []byte("b")})
	if a != TreeDigest(map[string][]byte{"verbs/b.js": []byte("b"), "verbs/a.js": []byte("a")}) {
		t.Fatal("the digest depends on map order")
	}
	if a == TreeDigest(map[string][]byte{"verbs/a.js": []byte("a"), "verbs/b.js": []byte("c")}) {
		t.Fatal("the digest ignores content")
	}
	if a == TreeDigest(map[string][]byte{"verbs/ab.js": []byte(""), "verbs/b.js": []byte("b")}) || !strings.HasPrefix(a, "tree-") || len(a) != len("tree-")+12 {
		t.Fatalf("digest %q", a)
	}
}

func TestAliasKind(t *testing.T) {
	for _, c := range []struct {
		a    Alias
		kind string
	}{{Alias{Remote: "y", App: "pinboard"}, KindFollow}, {Alias{Remote: "y", Source: "store:kitchen"}, KindPinned}, {Alias{Remote: "y", Source: "./verbs"}, KindFolder}} {
		if c.a.Kind() != c.kind {
			t.Fatalf("%+v: kind %s, want %s", c.a, c.a.Kind(), c.kind)
		}
	}
	if (Alias{Source: "store:kitchen"}).PinnedStore() != "kitchen" {
		t.Fatal("PinnedStore")
	}
}
