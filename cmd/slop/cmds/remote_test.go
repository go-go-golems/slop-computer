package cmds

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/config"
)

// runQuiet executes a command tree with args, quietly.
func runQuiet(c *cobra.Command, args ...string) error {
	c.SilenceUsage, c.SilenceErrors = true, true
	c.SetOut(io.Discard)
	c.SetErr(io.Discard)
	c.SetArgs(args)
	return c.Execute()
}

// SLOP3-038: slop remote add, default and rm write the user file, and refuse
// what would leave it inconsistent.
func TestRemoteCommands(t *testing.T) {
	user := filepath.Join(t.TempDir(), "config.yaml")
	t.Setenv("SLOP_CONFIG", user)
	cwd := t.TempDir()
	t.Chdir(cwd)

	if err := runQuiet(remoteCmd(), "add", "yolo", "https://Slop.Yolo.Example/"); err != nil {
		t.Fatal(err)
	}
	f, _ := cliconfig.ReadFile(user)
	if f.Remotes["yolo"] != "https://slop.yolo.example" {
		t.Fatalf("remotes: %v", f.Remotes)
	}
	for _, c := range []struct {
		args []string
		want string
	}{
		{[]string{"add", "yolo", "https://other.example"}, "conflict: remote yolo is https://slop.yolo.example"},
		{[]string{"add", "Yolo2", "https://x.example"}, "a remote's name is lower-case"},
		{[]string{"add", "ftp", "ftp://x.example"}, "is not a server URL"},
		{[]string{"default", "nope"}, "no remote named \"nope\""},
	} {
		if err := runQuiet(remoteCmd(), c.args...); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Fatalf("%v: %v, want %q", c.args, err, c.want)
		}
	}
	if err := runQuiet(remoteCmd(), "default", "yolo"); err != nil {
		t.Fatal(err)
	}
	if err := cliconfig.UpdateUser(func(f *cliconfig.File) error {
		f.Aliases = map[string]cliconfig.Alias{"pb": {Remote: "yolo", App: "pinboard"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := runQuiet(remoteCmd(), "rm", "yolo"); err == nil || !strings.Contains(err.Error(), "the aliases pb use remote yolo") {
		t.Fatalf("rm with an alias: %v", err)
	}
	if err := cliconfig.UpdateUser(func(f *cliconfig.File) error { f.Aliases = nil; return nil }); err != nil {
		t.Fatal(err)
	}
	if err := runQuiet(remoteCmd(), "rm", "yolo"); err != nil {
		t.Fatal(err)
	}
	if f, _ := cliconfig.ReadFile(user); len(f.Remotes) != 0 || f.Default != "" {
		t.Fatalf("after rm: %+v", f)
	}
	// A remote a project file names is that file's to remove.
	if err := os.WriteFile(filepath.Join(cwd, cliconfig.ProjectFile), []byte("remotes:\n  team: http://slop.localhost:18300\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := runQuiet(remoteCmd(), "rm", "team"); err == nil || !strings.Contains(err.Error(), filepath.Join(cwd, cliconfig.ProjectFile)) {
		t.Fatalf("rm of a project remote: %v", err)
	}
	// A name only this project defines is not written into your file: the
	// default is refused, and an alias records the URL (review on PR #64).
	if err := runQuiet(remoteCmd(), "default", "team"); err == nil || !strings.Contains(err.Error(), "not in your file") {
		t.Fatalf("a project remote as your default: %v", err)
	}
	if err := runQuiet(aliasCmd(), "add", "tm", "--app", "pinboard", "--remote", "team"); err != nil {
		t.Fatal(err)
	}
	if f, _ := cliconfig.ReadFile(user); f.Aliases["tm"].Remote != "http://slop.localhost:18300" || f.Default != "" {
		t.Fatalf("your file after project-only names: %+v", f)
	}
}

// slop remote ls shows who is logged in, never the token.
func TestRemoteRowHidesTheToken(t *testing.T) {
	creds := &client.Credentials{Servers: map[string]client.Login{
		"HTTP://Slop.Localhost:18300/": {Token: "slp_secret_value", TokenID: "dlg_x", User: map[string]any{"name": "Ann", "email": "ann@example.com"}, Scopes: []string{"read"}, ExpiresAt: float64(1796237300000)},
	}}
	b, _ := json.Marshal(remoteRow("local", "http://slop.localhost:18300", "f", true, creds))
	if strings.Contains(string(b), "slp_secret_value") || !strings.Contains(string(b), "ann@example.com [read], expires 2026-12-02") {
		t.Fatalf("row: %s", b)
	}
	if got := expiry(float64(time.Now().Add(-time.Hour).UnixMilli())); !strings.HasSuffix(got, "(expired: slop auth login again)") {
		t.Fatalf("a past expiry: %q", got)
	}
	if got := expiry(float64(time.Now().Add(48 * time.Hour).UnixMilli())); strings.Contains(got, "expired") || expiry(nil) != "never" {
		t.Fatalf("a future expiry: %q", got)
	}
	b, _ = json.Marshal(remoteRow("", "https://none.example", "f", false, creds))
	if !strings.Contains(string(b), "none: slop auth login --server https://none.example") {
		t.Fatalf("row without a login: %s", b)
	}
}

// A login no longer moves the default: the first login on a machine sets it,
// later ones leave it, and a configured default means none is set.
func TestLoginKeepsTheDefault(t *testing.T) {
	dir := t.TempDir()
	one := startServer(t, func(c *config.Config) { c.Local = true })
	two := startServer(t, func(c *config.Config) { c.Local = true })
	creds := filepath.Join(dir, "creds.json")
	if err, _ := loginLocal(t, one, creds, "admin@example.com"); err != nil {
		t.Fatal(err)
	}
	if err, _ := loginLocal(t, two, creds, "admin@example.com"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SLOP_CREDENTIALS", creds)
	c, err := client.LoadCredentials()
	if err != nil || c.Default != one || len(c.Servers) != 2 {
		t.Fatalf("after two logins: default %q, %d logins, %v; want %s", c.Default, len(c.Servers), err, one)
	}

	t.Setenv("SLOP_CONFIG", filepath.Join(dir, "config.yaml"))
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte("default: two\nremotes:\n  two: "+two+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	creds2 := filepath.Join(dir, "creds2.json")
	if err, _ := loginLocal(t, one, creds2, "admin@example.com"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SLOP_CREDENTIALS", creds2)
	if c, _ := client.LoadCredentials(); c.Default != "" {
		t.Fatalf("a login with a configured default set credentials.json's: %q", c.Default)
	}
}
