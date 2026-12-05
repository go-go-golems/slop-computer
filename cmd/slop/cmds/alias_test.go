package cmds

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/config"
)

// repoRoot is the repository's root, found before any test changes the
// working directory.
var repoRoot = func() string {
	wd, _ := os.Getwd()
	return filepath.Join(wd, "..", "..", "..")
}()

// pinboardServer starts a local server, logs the admin in (into creds),
// pushes apps/pinboard and makes one store that runs it.
func pinboardServer(t *testing.T, creds, store string) string {
	t.Helper()
	url := startServer(t, func(c *config.Config) { c.Local = true })
	if err, _ := loginLocal(t, url, creds, "admin@example.com"); err != nil {
		t.Fatal(err)
	}
	c, err := client.Resolve(url)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Call("store.new", map[string]any{"id": "pinboard"}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Push("pinboard", filepath.Join(repoRoot, "apps", "pinboard"), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Call("store.new", map[string]any{"id": store, "app": "pinboard", "type": "pinboard"}); err != nil {
		t.Fatal(err)
	}
	return url
}

// slop runs the whole CLI, built afresh (aliases come from the
// configuration at build time), and returns what it printed. Verb output
// (glazed) and printOut write to os.Stdout itself, so stdout is a pipe for
// the call.
func slop(args ...string) (string, string, error) {
	flagServer = ""
	root := Root()
	var errb bytes.Buffer
	r, w, err := os.Pipe()
	if err != nil {
		return "", "", err
	}
	saved := os.Stdout
	os.Stdout = w
	done := make(chan string)
	go func() { b, _ := io.ReadAll(r); done <- string(b) }()
	root.SetOut(w)
	root.SetErr(&errb)
	root.SetArgs(args)
	err = root.Execute()
	os.Stdout = saved
	_ = w.Close()
	return <-done, errb.String(), err
}

// SLOP3-038: an alias runs on its own server whatever the default is, refuses
// another server, and is added only on request.
func TestAliasesAreBoundToTheirServer(t *testing.T) {
	dir := t.TempDir()
	creds := filepath.Join(dir, "creds.json")
	one := pinboardServer(t, creds, "kitchen")
	two := pinboardServer(t, creds, "attic")
	t.Setenv("SLOP_CREDENTIALS", creds)
	cfgPath := filepath.Join(dir, "config.yaml")
	t.Setenv("SLOP_CONFIG", cfgPath)
	if err := os.WriteFile(cfgPath, []byte("default: two\nremotes:\n  one: "+one+"\n  two: "+two+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Chdir(dir)

	// The first command after an upgrade, with pb still in an old
	// aliases.json for server one: the unknown-command fallback migrates it
	// and runs it as the alias, bound to one (the default is two).
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	old := filepath.Join(os.Getenv("XDG_CONFIG_HOME"), "slop", "verbs", serverKey(one), "aliases.json")
	if err := os.MkdirAll(filepath.Dir(old), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(old, []byte(`{"pb": {"app": "pinboard", "type": "pinboard", "title": "board/meta"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	words := []string{"pb", "kitchen", "board", "describe"}
	_, _, err := slop(words...)
	if err == nil || !strings.Contains(err.Error(), "unknown command") {
		t.Fatalf("pb before the migration: %v", err)
	}
	if handled, err := RunUnknownAlias(err, words); !handled || err != nil {
		t.Fatalf("the unknown-command fallback: %v, %v", handled, err)
	}
	if f, _ := cliconfig.ReadFile(cfgPath); f.Aliases["pb"] != (cliconfig.Alias{Remote: "one", App: "pinboard"}) {
		t.Fatalf("migrated: %+v", f.Aliases)
	}

	if _, _, err := slop("alias", "add", "pb", "--app", "pinboard", "--remote", "one"); err != nil {
		t.Fatalf("alias add: %v", err)
	}
	out, _, err := slop("pb", "kitchen", "board", "describe")
	if err != nil || !strings.Contains(out, "(kitchen)") {
		t.Fatalf("pb on its own server, with two as the default: %q, %v", out, err)
	}
	if _, _, err := slop("pb", "kitchen", "--server", "two", "board", "describe"); err == nil || !strings.Contains(err.Error(), "pb runs on one") {
		t.Fatalf("pb with --server two: %v", err)
	}
	t.Setenv("SLOP_SERVER", "two")
	if _, _, err := slop("pb", "kitchen", "board", "describe"); err == nil || !strings.Contains(err.Error(), "pb runs on one") {
		t.Fatalf("pb with SLOP_SERVER=two: %v", err)
	}
	t.Setenv("SLOP_SERVER", "")

	out, errOut, err := slop("on", "attic", "board", "describe")
	if err != nil || !strings.Contains(out, "(attic)") || !strings.Contains(errOut, "slop alias add pb --app pinboard --remote two") {
		t.Fatalf("slop on attic: %q, %q, %v", out, errOut, err)
	}
	if f, _ := cliconfig.ReadFile(cfgPath); f.Aliases["pb"].Remote != "one" || len(f.Aliases) != 1 {
		t.Fatalf("slop on wrote an alias: %+v", f.Aliases)
	}
	_, errOut, err = slop("on", "attic", "--add-aliases", "board", "describe")
	if err != nil || !strings.Contains(errOut, "Alias pb not added: conflict: pb is one's pinboard") {
		t.Fatalf("--add-aliases with pb taken: %q, %v", errOut, err)
	}
	if _, _, err := slop("alias", "rm", "pb"); err != nil {
		t.Fatal(err)
	}
	_, errOut, err = slop("on", "attic", "--add-aliases", "board", "describe")
	if err != nil || !strings.Contains(errOut, "Added alias pb") {
		t.Fatalf("--add-aliases: %q, %v", errOut, err)
	}
	if f, _ := cliconfig.ReadFile(cfgPath); f.Aliases["pb"].Remote != "two" || f.Aliases["pb"].App != "pinboard" {
		t.Fatalf("after --add-aliases: %+v", f.Aliases)
	}
	if out, _, err := slop("pb", "attic", "board", "describe"); err != nil || !strings.Contains(out, "(attic)") {
		t.Fatalf("pb on two: %q, %v", out, err)
	}
	if _, _, err := slop("alias", "add", "store", "--app", "pinboard"); err == nil || !strings.Contains(err.Error(), "one of slop's own commands") {
		t.Fatalf("an alias named like a built-in: %v", err)
	}
}

// The aliases.json files of the old cache become follow aliases of the
// server whose cache directory they were in, once.
func TestMigrateAliases(t *testing.T) {
	home := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", home)
	creds := filepath.Join(t.TempDir(), "creds.json")
	t.Setenv("SLOP_CREDENTIALS", creds)
	cfgPath := filepath.Join(t.TempDir(), "config.yaml")
	t.Setenv("SLOP_CONFIG", cfgPath)
	if err := os.WriteFile(creds, []byte(`{"version": 1, "servers": {"https://slop.yolo.example": {"token": "x"}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	known := filepath.Join(home, "slop", "verbs", serverKey("https://slop.yolo.example"), "aliases.json")
	gone := filepath.Join(home, "slop", "verbs", "gone.example-0123456789ab", "aliases.json")
	for p, m := range map[string]map[string]any{known: {"pb": map[string]any{"app": "pinboard", "type": "pinboard", "title": "board/meta"}}, gone: {"gr": map[string]any{"app": "grove"}}} {
		b, _ := json.Marshal(m)
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// Building the CLI (what slop help does) migrates nothing; a command that
	// uses aliases does.
	_ = Root()
	if _, err := os.Stat(known); err != nil {
		t.Fatalf("building the CLI migrated: %v", err)
	}
	if _, _, err := slop("alias", "ls"); err != nil {
		t.Fatal(err)
	}
	f, err := cliconfig.ReadFile(cfgPath)
	if err != nil || len(f.Aliases) != 1 || f.Aliases["pb"] != (cliconfig.Alias{Remote: "https://slop.yolo.example", App: "pinboard"}) {
		t.Fatalf("migrated: %+v, %v", f.Aliases, err)
	}
	for _, p := range []string{known, gone} {
		if _, err := os.Stat(p + ".migrated"); err != nil {
			t.Fatalf("%s not renamed: %v", p, err)
		}
	}
}

// copyTree copies a folder (an app) to dst.
func copyTree(t *testing.T, src, dst string) {
	t.Helper()
	err := filepath.WalkDir(src, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, p)
		if d.IsDir() {
			return os.MkdirAll(filepath.Join(dst, rel), 0o755)
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		return os.WriteFile(filepath.Join(dst, rel), b, 0o644)
	})
	if err != nil {
		t.Fatal(err)
	}
}

func replaceIn(t *testing.T, path, old, new string) {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil || !strings.Contains(string(b), old) {
		t.Fatalf("%s: %q not found (%v)", path, old, err)
	}
	if err := os.WriteFile(path, []byte(strings.Replace(string(b), old, new, 1)), 0o644); err != nil {
		t.Fatal(err)
	}
}

// SLOP3-038: a pinned alias runs its installed copy (checked by digest),
// warns when the store runs another snapshot, and is refreshed by slop alias
// update; a folder alias reads its folder on every run.
func TestPinnedAndFolderAliases(t *testing.T) {
	dir := t.TempDir()
	if repoRoot == "" {
		t.Fatal("repoRoot not set")
	}
	creds := filepath.Join(dir, "creds.json")
	one := pinboardServer(t, creds, "kitchen")
	t.Setenv("SLOP_CREDENTIALS", creds)
	cfgPath := filepath.Join(dir, "config.yaml")
	t.Setenv("SLOP_CONFIG", cfgPath)
	if err := os.WriteFile(cfgPath, []byte("default: one\nremotes:\n  one: "+one+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Chdir(dir)
	app := filepath.Join(repoRoot, "apps", "pinboard")

	if _, _, err := slop("alias", "add", "pbx", "store:kitchen"); err != nil {
		t.Fatalf("install: %v", err)
	}
	f, _ := cliconfig.ReadFile(cfgPath)
	pinned := f.Aliases["pbx"]
	if pinned.Kind() != cliconfig.KindPinned || pinned.App != "pinboard" || pinned.Snapshot == 0 || !strings.HasPrefix(pinned.Digest, "tree-") {
		t.Fatalf("pinned entry: %+v", pinned)
	}
	if out, _, err := slop("pbx", "kitchen", "board", "describe"); err != nil || !strings.Contains(out, "Untitled board  (kitchen)") {
		t.Fatalf("pinned run: %q, %v", out, err)
	}

	c, err := client.Resolve(one)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Call("store.new", map[string]any{"id": "attic", "app": "pinboard", "type": "pinboard"}); err != nil {
		t.Fatal(err)
	}
	copies := func() []string {
		m, _ := filepath.Glob(filepath.Join(verbsDir(one), "installed", "pbx@*.json"))
		return m
	}
	if got := copies(); len(got) != 1 || got[0] != installedPath(one, "pbx", pinned.Digest) {
		t.Fatalf("copies: %v", got)
	}

	// A conflicting add (the same name, another store) is refused before
	// anything is written: the alias keeps working (review on PR #64).
	if _, _, err := slop("alias", "add", "pbx", "store:attic"); err == nil || !strings.Contains(err.Error(), "conflict: pbx is") {
		t.Fatalf("a conflicting pinned add: %v", err)
	}
	if out, _, err := slop("pbx", "kitchen", "board", "describe"); err != nil || !strings.Contains(out, "Untitled board") {
		t.Fatalf("pbx after a refused add: %q, %v", out, err)
	}

	// A new app snapshot: kitchen moves to it on its next use; the pinned
	// alias still runs its copy and says so.
	next := filepath.Join(dir, "pinboard-next")
	copyTree(t, app, next)
	replaceIn(t, filepath.Join(next, "verbs", "board.js"), `"Untitled board"`, `"Renamed board"`)
	if _, err := c.Push("pinboard", next, nil); err != nil {
		t.Fatal(err)
	}
	out, errOut, err := slop("pbx", "kitchen", "board", "describe")
	if err != nil || !strings.Contains(out, "Untitled board") || !strings.Contains(errOut, fmt.Sprintf("pbx is pinned at @%d", pinned.Snapshot)) {
		t.Fatalf("after a new snapshot: %q, %q, %v", out, errOut, err)
	}

	// Adding the same pinned alias again installs it again: the new digest is
	// recorded and the old copy goes (review on PR #64).
	if _, _, err := slop("alias", "add", "pbx", "store:kitchen"); err != nil {
		t.Fatalf("a repeated add: %v", err)
	}
	f, _ = cliconfig.ReadFile(cfgPath)
	again := f.Aliases["pbx"]
	if again.Snapshot <= pinned.Snapshot || again.Digest == pinned.Digest {
		t.Fatalf("after a repeated add: %+v (was %+v)", again, pinned)
	}
	if got := copies(); len(got) != 1 || got[0] != installedPath(one, "pbx", again.Digest) {
		t.Fatalf("copies after a repeated add: %v", got)
	}
	out, errOut, err = slop("pbx", "kitchen", "board", "describe")
	if err != nil || !strings.Contains(out, "Renamed board") || strings.Contains(errOut, "pinned at") {
		t.Fatalf("after a repeated add: %q, %q, %v", out, errOut, err)
	}

	// A copy changed on disk is refused; update installs it again.
	replaceIn(t, installedPath(one, "pbx", again.Digest), "Renamed board", "Tampered board")
	if _, _, err := slop("pbx", "kitchen", "board", "describe"); err == nil || !strings.Contains(err.Error(), "changed on disk") {
		t.Fatalf("a tampered copy: %v", err)
	}
	if _, _, err := slop("alias", "update", "pbx"); err != nil {
		t.Fatalf("update: %v", err)
	}
	if out, _, err := slop("pbx", "kitchen", "board", "describe"); err != nil || !strings.Contains(out, "Renamed board") {
		t.Fatalf("after update: %q, %v", out, err)
	}

	// An update that fails for one alias changes none: pbx keeps its digest
	// and its copy even though kitchen runs a newer snapshot now.
	if _, _, err := slop("alias", "add", "pby", "store:attic"); err != nil {
		t.Fatal(err)
	}
	third := filepath.Join(dir, "pinboard-third")
	copyTree(t, next, third)
	replaceIn(t, filepath.Join(third, "verbs", "board.js"), `"Renamed board"`, `"Third board"`)
	if _, err := c.Push("pinboard", third, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Call("store.rm", map[string]any{"id": "attic"}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := slop("alias", "update"); err == nil || !strings.Contains(err.Error(), "no alias was changed") {
		t.Fatalf("an update with a missing store: %v", err)
	}
	if f, _ := cliconfig.ReadFile(cfgPath); f.Aliases["pbx"] != again {
		t.Fatalf("pbx after a failed update: %+v, want %+v", f.Aliases["pbx"], again)
	}
	if got := copies(); len(got) != 1 {
		t.Fatalf("copies after a failed update: %v", got)
	}
	if out, _, err := slop("pbx", "kitchen", "board", "describe"); err != nil || !strings.Contains(out, "Renamed board") {
		t.Fatalf("pbx after a failed update: %q, %v", out, err)
	}
	if _, _, err := slop("alias", "rm", "pby"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := slop("alias", "rm", "pbx"); err != nil {
		t.Fatal(err)
	}
	if got := copies(); len(got) != 0 {
		t.Fatalf("copies after rm: %v", got)
	}

	// A folder alias: the verbs on disk, read on every run.
	folder := filepath.Join(dir, "pinboard-dev")
	copyTree(t, app, folder)
	if _, _, err := slop("alias", "add", "pbf", filepath.Join(folder, "verbs"), "--app", "pinboard"); err != nil {
		t.Fatalf("folder alias: %v", err)
	}
	if out, _, err := slop("pbf", "kitchen", "board", "describe"); err != nil || !strings.Contains(out, "Untitled board") {
		t.Fatalf("folder run: %q, %v", out, err)
	}
	replaceIn(t, filepath.Join(folder, "verbs", "board.js"), `"Untitled board"`, `"Folder board"`)
	if out, _, err := slop("pbf", "kitchen", "board", "describe"); err != nil || !strings.Contains(out, "Folder board") {
		t.Fatalf("folder run after an edit: %q, %v", out, err)
	}
}
