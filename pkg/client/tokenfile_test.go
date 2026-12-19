package client

import (
	"path/filepath"
	"strings"
	"testing"
)

// SLOP3-057: a token from the file $SLOP_TOKEN_FILE names, so that a sandboxed agent's
// environment (env, ps) holds a path and not the secret (round 2: 60 tokens printed).
func TestTokenFile(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("SLOP_SERVER", "http://slop.localhost:18300")
	t.Setenv("SLOP_TOKEN", "")
	t.Setenv("SLOP_CONFIG", filepath.Join(dir, "config.yaml"))
	t.Setenv("SLOP_CREDENTIALS", filepath.Join(dir, "credentials.json"))
	writeFile(t, filepath.Join(dir, "config.yaml"), "")
	writeFile(t, filepath.Join(dir, "credentials.json"), `{"version": 1, "servers": {"http://slop.localhost:18300": {"token": "tok-login"}}}`)
	writeFile(t, filepath.Join(dir, "token"), "tok-file\n")
	t.Chdir(dir)

	t.Setenv("SLOP_TOKEN_FILE", filepath.Join(dir, "token"))
	if c, err := Resolve(""); err != nil || c.Token != "tok-file" {
		t.Fatalf("SLOP_TOKEN_FILE: %v %+v", err, c)
	}
	// SLOP_TOKEN still wins
	t.Setenv("SLOP_TOKEN", "tok-env")
	if c, err := Resolve(""); err != nil || c.Token != "tok-env" {
		t.Fatalf("SLOP_TOKEN and SLOP_TOKEN_FILE: %v %+v", err, c)
	}
	// a file that is not there is an error that names the variable, not the stored login
	t.Setenv("SLOP_TOKEN", "")
	t.Setenv("SLOP_TOKEN_FILE", filepath.Join(dir, "missing"))
	if c, err := Resolve(""); err == nil || !strings.Contains(err.Error(), "SLOP_TOKEN_FILE") {
		t.Fatalf("a missing token file: %v %+v", err, c)
	}
}
