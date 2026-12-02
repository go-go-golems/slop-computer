package cmds

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/config"
)

// startServer runs a server with cfg on a free port until the test ends and
// returns its main URL once it listens (its --pidfile is the readiness
// signal, as in a test script).
func startServer(t *testing.T, change func(*config.Config)) string {
	t.Helper()
	cfg := &config.Config{Data: t.TempDir(), Listen: freeAddr(t), AdminEmails: []string{"admin@example.com"}}
	change(cfg)
	cfg.Defaults()
	pidfile := filepath.Join(t.TempDir(), "server.pid")
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- runServer(ctx, cfg, pidfile) }()
	t.Cleanup(func() { cancel(); <-done })
	for deadline := time.Now().Add(60 * time.Second); ; time.Sleep(50 * time.Millisecond) {
		if b, err := os.ReadFile(pidfile); err == nil && len(b) > 0 {
			return cfg.MainURL()
		}
		if time.Now().After(deadline) {
			t.Fatal("the server did not listen within 60 s")
		}
	}
}

// loginLocal runs `slop auth login --local email` against server with the
// credentials file creds, and returns the error and how long it took.
func loginLocal(t *testing.T, server, creds, email string, extra ...string) (error, time.Duration) {
	t.Helper()
	t.Setenv("SLOP_CREDENTIALS", creds)
	old := flagServer
	flagServer = server
	defer func() { flagServer = old }()
	cmd := authLoginCmd()
	cmd.SilenceUsage, cmd.SilenceErrors = true, true
	cmd.SetOut(io.Discard)
	cmd.SetErr(io.Discard)
	cmd.SetArgs(append([]string{"--local", email, "--name", "test"}, extra...))
	start := time.Now()
	err := cmd.Execute()
	return err, time.Since(start)
}

// savedScopes is the scopes of the login stored for server in creds.
func savedScopes(t *testing.T, creds, server string) []string {
	t.Helper()
	t.Setenv("SLOP_CREDENTIALS", creds)
	c, err := client.LoadCredentials()
	if err != nil {
		t.Fatal(err)
	}
	l, ok := c.Servers[server]
	if !ok {
		t.Fatalf("%s has no login for %s", creds, server)
	}
	return l.Scopes
}

// SLOP3-037: slop auth login --local approves its own device login through a
// local server's sign-in, and a refusal fails at once instead of polling.
func TestAuthLoginLocal(t *testing.T) {
	dir := t.TempDir()
	quick := func(what string, d time.Duration) {
		t.Helper()
		if d > 15*time.Second {
			t.Fatalf("%s took %s; a refusal must not wait for the login to expire", what, d)
		}
	}

	// An open sign-up (the default): the admin email gets every scope, a new
	// email becomes a member with read and write, in its own credentials file.
	open := startServer(t, func(c *config.Config) { c.Local = true })
	admin := filepath.Join(dir, "admin.json")
	if err, _ := loginLocal(t, open, admin, "admin@example.com"); err != nil {
		t.Fatalf("admin login: %v", err)
	}
	if got := savedScopes(t, admin, open); !slices.Equal(got, []string{"read", "write", "admin"}) {
		t.Fatalf("admin scopes = %v", got)
	}
	bea := filepath.Join(dir, "bea.json")
	if err, _ := loginLocal(t, open, bea, "bea@example.com"); err != nil {
		t.Fatalf("a new member's login: %v", err)
	}
	if got := savedScopes(t, bea, open); !slices.Equal(got, []string{"read", "write"}) {
		t.Fatalf("member scopes = %v", got)
	}
	if got := savedScopes(t, admin, open); !slices.Contains(got, "admin") {
		t.Fatalf("the second person's login changed the admin's file: %v", got)
	}
	// A member asking for admin is refused by the approval, at once.
	err, d := loginLocal(t, open, filepath.Join(dir, "bea2.json"), "bea@example.com", "--scopes", "read,write,admin")
	if err == nil || !strings.Contains(err.Error(), "scopes must be chosen from: read, write") {
		t.Fatalf("member asking for admin: %v", err)
	}
	quick("the refused admin scope", d)

	// Sign-up by approval: a new email is pending and is told how to fix it.
	approval := startServer(t, func(c *config.Config) { c.Local = true; c.Signup = "approval" })
	cy := filepath.Join(dir, "cy.json")
	err, d = loginLocal(t, approval, cy, "cy@example.com")
	quick("the pending login", d)
	m := regexp.MustCompile("is pending .*`slop people role (usr_[0-9a-z]+) member`").FindStringSubmatch(fmt.Sprint(err))
	if m == nil {
		t.Fatalf("pending person: %v", err)
	}
	admin2 := filepath.Join(dir, "admin2.json")
	if err, _ := loginLocal(t, approval, admin2, "admin@example.com"); err != nil {
		t.Fatalf("admin login on the approval server: %v", err)
	}
	t.Setenv("SLOP_CREDENTIALS", admin2)
	c, err := clientFor(approval)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Call("people.role", map[string]any{"id": m[1], "role": "member"}); err != nil {
		t.Fatalf("people.role: %v", err)
	}
	if err, _ := loginLocal(t, approval, cy, "cy@example.com"); err != nil {
		t.Fatalf("login after people role member: %v", err)
	}
	if got := savedScopes(t, cy, approval); !slices.Equal(got, []string{"read", "write"}) {
		t.Fatalf("promoted member scopes = %v", got)
	}

	// A server without local sign-in.
	oidc := startServer(t, func(c *config.Config) {})
	err, d = loginLocal(t, oidc, filepath.Join(dir, "x.json"), "admin@example.com")
	if err == nil || !strings.Contains(err.Error(), "has no local sign-in") {
		t.Fatalf("server without --local: %v", err)
	}
	quick("the server without local sign-in", d)
}
