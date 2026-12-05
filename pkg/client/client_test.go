package client

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

// SLOP3-038: the server a command talks to, and its token, from --server,
// $SLOP_SERVER, the configuration files' default and credentials.json's.
func TestResolveWithRemotes(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("SLOP_SERVER", "")
	t.Setenv("SLOP_TOKEN", "")
	t.Setenv("SLOP_CONFIG", filepath.Join(dir, "config.yaml"))
	t.Setenv("SLOP_CREDENTIALS", filepath.Join(dir, "credentials.json"))
	writeFile(t, filepath.Join(dir, "config.yaml"), "default: yolo\nremotes:\n  yolo: https://slop.yolo.example\n  local: http://slop.localhost:18300\n")
	// A login saved before URLs were normalized, and the old default.
	writeFile(t, filepath.Join(dir, "credentials.json"), `{"version": 1, "default": "http://old.example/",
	  "servers": {"HTTPS://Slop.Yolo.Example/": {"token": "tok-yolo"}, "http://slop.localhost:18300": {"token": "tok-local"}}}`)

	plain := filepath.Join(dir, "plain")
	project := filepath.Join(dir, "project")
	writeFile(t, filepath.Join(project, ".slop.yml"), "default: local\n")
	if err := os.MkdirAll(plain, 0o755); err != nil {
		t.Fatal(err)
	}

	check := func(what, cwd, flag, wantURL, wantTok string) {
		t.Helper()
		t.Chdir(cwd)
		c, err := Resolve(flag)
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if c.Server != wantURL || c.Token != wantTok {
			t.Fatalf("%s: %s with %q, want %s with %q", what, c.Server, c.Token, wantURL, wantTok)
		}
	}
	check("the user file's default, an old login's key", plain, "", "https://slop.yolo.example", "tok-yolo")
	check("a project file's default", project, "", "http://slop.localhost:18300", "tok-local")
	check("--server with a name", project, "yolo", "https://slop.yolo.example", "tok-yolo")
	check("--server with a URL", plain, "HTTP://Slop.Localhost:18300/", "http://slop.localhost:18300", "tok-local")
	t.Setenv("SLOP_SERVER", "local")
	check("$SLOP_SERVER with a name", plain, "", "http://slop.localhost:18300", "tok-local")
	t.Setenv("SLOP_TOKEN", "tok-env")
	check("$SLOP_TOKEN", plain, "", "http://slop.localhost:18300", "tok-env")
	t.Setenv("SLOP_SERVER", "")
	t.Setenv("SLOP_TOKEN", "")

	t.Chdir(plain)
	if _, err := Resolve("stage"); err == nil || !strings.Contains(err.Error(), "the remotes are local, yolo") {
		t.Fatalf("an unknown remote: %v", err)
	}
	// No default in any configuration file: credentials.json's, normalized.
	writeFile(t, filepath.Join(dir, "config.yaml"), "remotes:\n  yolo: https://slop.yolo.example\n")
	check("credentials.json's default", plain, "", "http://old.example", "")
}
