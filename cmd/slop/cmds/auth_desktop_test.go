package cmds

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/config"
)

const testDesktopSecret = "0123456789abcdef0123456789abcdef0123456789abcdef"

func desktopServer(t *testing.T) string {
	t.Helper()
	return startServer(t, func(c *config.Config) {
		c.Desktop = config.Desktop{OwnerEmail: "me@desktop.local", OwnerName: "Me"}
		c.DesktopSecret = testDesktopSecret
	})
}

// noRedirects is the CLI's HTTP client (it reaches *.localhost names) that
// shows redirects instead of following them.
func noRedirects() *http.Client {
	hc := client.HTTPClient(time.Minute)
	hc.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return hc
}

func postDesktop(t *testing.T, url, secret string, body any) *http.Response {
	t.Helper()
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", url, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	if secret != "" {
		req.Header.Set("Authorization", "Desktop "+secret)
	}
	resp, err := noRedirects().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

// SLOP-014: desktop mode refuses to start when it would not be safe.
func TestDesktopModeRefusesUnsafeStarts(t *testing.T) {
	for name, change := range map[string]func(*config.Config){
		"no secret":    func(c *config.Config) {},
		"short secret": func(c *config.Config) { c.DesktopSecret = "short" },
		"with local":   func(c *config.Config) { c.DesktopSecret = testDesktopSecret; c.Local = true },
		"bad owner":    func(c *config.Config) { c.DesktopSecret = testDesktopSecret; c.Desktop.OwnerEmail = "me" },
	} {
		t.Run(name, func(t *testing.T) {
			cfg := &config.Config{Data: t.TempDir(), Listen: freeAddr(t), Desktop: config.Desktop{OwnerEmail: "me@desktop.local"}}
			change(cfg)
			cfg.Defaults()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			if err := runServer(ctx, cfg, ""); err == nil {
				t.Fatal("the server started")
			}
		})
	}
}

// SLOP-014: the holder of the launch secret gets a one-time link that signs
// the owner in on the main host, as an admin.
func TestDesktopHandoffSignsTheOwnerIn(t *testing.T) {
	main := desktopServer(t)

	resp := postDesktop(t, main+"/auth/desktop/handoff", "wrong-secret", map[string]any{"return": "/"})
	if resp.StatusCode != 401 {
		t.Fatalf("wrong secret: %s", resp.Status)
	}
	resp = postDesktop(t, main+"/auth/desktop/handoff", "", map[string]any{"return": "/"})
	if resp.StatusCode != 401 {
		t.Fatalf("no secret: %s", resp.Status)
	}

	resp = postDesktop(t, main+"/auth/desktop/handoff", testDesktopSecret, map[string]any{"return": "/agents"})
	var link struct{ URL string }
	if err := json.NewDecoder(resp.Body).Decode(&link); err != nil || resp.StatusCode != 200 {
		t.Fatalf("handoff: %s %v", resp.Status, err)
	}
	if !strings.HasPrefix(link.URL, main+"/auth/desktop/callback?code=hnd_") {
		t.Fatalf("link = %q", link.URL)
	}

	resp, err := noRedirects().Get(link.URL)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusSeeOther || resp.Header.Get("Location") != "/agents" {
		t.Fatalf("callback: %s → %q", resp.Status, resp.Header.Get("Location"))
	}
	var cookie *http.Cookie
	for _, c := range resp.Cookies() {
		if c.Value != "" {
			cookie = c
		}
	}
	if cookie == nil || !cookie.HttpOnly {
		t.Fatalf("no HttpOnly session cookie: %v", resp.Cookies())
	}

	// The session is the owner's, an admin.
	req, _ := http.NewRequest("GET", main+"/auth/session", nil)
	req.AddCookie(cookie)
	resp, err = noRedirects().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var sess struct {
		SignedIn bool
		Person   struct{ Email, Role string }
	}
	_ = json.NewDecoder(resp.Body).Decode(&sess)
	if !sess.SignedIn || sess.Person.Email != "me@desktop.local" || sess.Person.Role != "admin" {
		t.Fatalf("session: %+v", sess)
	}

	// The code works once.
	resp, err = noRedirects().Get(link.URL)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("second use: %s", resp.Status)
	}

	// The login page says where to sign in; there is no password-less form.
	resp, err = noRedirects().Get(main + "/auth/login")
	if err != nil {
		t.Fatal(err)
	}
	page, _ := io.ReadAll(resp.Body)
	if !strings.Contains(string(page), "Open Slop Desktop to sign in") || strings.Contains(string(page), `name="email"`) {
		t.Fatalf("login page: %s", page)
	}
	resp = postDesktop(t, main+"/auth/local", "", nil)
	if resp.StatusCode != 404 {
		t.Fatalf("local sign-in on a desktop server: %s", resp.Status)
	}
}

// SLOP-014: without desktop mode the desktop routes do not exist.
func TestDesktopRoutesOffWithoutDesktopMode(t *testing.T) {
	main := startServer(t, func(c *config.Config) { c.Local = true })
	resp := postDesktop(t, main+"/auth/desktop/handoff", testDesktopSecret, map[string]any{})
	if resp.StatusCode != 404 {
		t.Fatalf("handoff without desktop mode: %s", resp.Status)
	}
	resp, err := noRedirects().Get(main + "/auth/desktop/callback?code=hnd_x")
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != 404 {
		t.Fatalf("callback without desktop mode: %s", resp.Status)
	}
}

// SLOP-014: slop auth desktop stores an admin CLI login for the desktop
// server and names it as a remote; without the secret it is refused.
func TestAuthDesktopStoresALogin(t *testing.T) {
	main := desktopServer(t)
	dir := t.TempDir()
	creds := filepath.Join(dir, "creds.json")
	cfgPath := filepath.Join(dir, "config.yaml")
	t.Setenv("SLOP_CREDENTIALS", creds)
	t.Setenv("SLOP_CONFIG", cfgPath)
	t.Chdir(dir)

	run := func(secret string) (string, error) {
		t.Setenv(config.DesktopSecretEnv, secret)
		old := flagServer
		flagServer = main
		defer func() { flagServer = old }()
		cmd := authDesktopCmd()
		cmd.SilenceUsage, cmd.SilenceErrors = true, true
		var out bytes.Buffer
		cmd.SetOut(&out)
		cmd.SetErr(io.Discard)
		cmd.SetArgs(nil)
		err := cmd.Execute()
		return out.String(), err
	}

	if _, err := run("wrong-secret-wrong-secret-wrong-secret"); err == nil || !strings.Contains(err.Error(), "launch secret") {
		t.Fatalf("wrong secret: %v", err)
	}
	if _, err := run(""); err == nil {
		t.Fatal("no secret: accepted")
	}

	out, err := run(testDesktopSecret)
	if err != nil {
		t.Fatalf("slop auth desktop: %v", err)
	}
	var res struct {
		Server, Remote, TokenID string
		ExpiresAt               any
		Scopes                  []string
	}
	if err := json.Unmarshal([]byte(out), &res); err != nil {
		t.Fatalf("stdout %q: %v", out, err)
	}
	if res.Server != main || res.Remote != "desktop" || !strings.HasPrefix(res.TokenID, "dlg_") || res.ExpiresAt == nil {
		t.Fatalf("result: %+v", res)
	}
	if got := savedScopes(t, creds, main); !slices.Equal(got, []string{"read", "write", "admin"}) {
		t.Fatalf("scopes = %v", got)
	}
	f, err := cliconfig.ReadFile(cfgPath)
	if err != nil || f.Remotes["desktop"] != main {
		t.Fatalf("remotes: %+v, %v", f.Remotes, err)
	}

	// The stored login works, and is the owner's.
	c, err := clientFor(main)
	if err != nil {
		t.Fatal(err)
	}
	who, err := c.Call("whoami", nil)
	if err != nil {
		t.Fatalf("whoami with the desktop login: %v", err)
	}
	if b, _ := json.Marshal(who); !strings.Contains(string(b), "me@desktop.local") {
		t.Fatalf("whoami: %s", b)
	}
}

// The review of PR #68 (SLOP-014 14.3): Slop Desktop's installations get
// root delegates from the launch secret, not children of the CLI login,
// narrowed to one store and a level; revoke ends them.
func TestDesktopDelegatesAreRoots(t *testing.T) {
	main := desktopServer(t)
	if r := postDesktop(t, main+"/auth/desktop/delegate", "", map[string]any{"name": "x", "store": "notes", "level": "interact", "days": 30}); r.StatusCode != 401 {
		t.Fatalf("no secret: %s", r.Status)
	}
	if r := postDesktop(t, main+"/auth/desktop/delegate", testDesktopSecret, map[string]any{"name": "x", "store": "notes", "level": "owner", "days": 30}); r.StatusCode != 400 {
		t.Fatalf("level owner: %s", r.Status)
	}
	r := postDesktop(t, main+"/auth/desktop/delegate", testDesktopSecret, map[string]any{"name": "Slop Desktop: notes", "store": "notes", "level": "interact", "days": 30})
	var d struct {
		ID, Secret string
		ExpiresAt  int64
	}
	if err := json.NewDecoder(r.Body).Decode(&d); err != nil || r.StatusCode != 200 || d.Secret == "" {
		t.Fatalf("delegate: %s %v %+v", r.Status, err, d)
	}
	whoami := func(secret string) (int, map[string]any) {
		req, _ := http.NewRequest("POST", main+"/api/v1/whoami", strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+secret)
		resp, err := noRedirects().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var out struct {
			Result map[string]any `json:"result"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&out)
		return resp.StatusCode, out.Result
	}
	st, who := whoami(d.Secret)
	if st != 200 {
		t.Fatalf("whoami: %d %v", st, who)
	}
	chain, _ := who["chain"].([]any)
	lim, _ := who["limits"].(map[string]any)
	if len(chain) != 1 || lim["maxLevel"] != "interact" || lim["admin"] != false || lim["canDelegate"] != false {
		t.Fatalf("not a narrow root: chain %v limits %v", chain, lim)
	}
	if stores, _ := lim["stores"].([]any); len(stores) != 1 || stores[0] != "notes" {
		t.Fatalf("stores = %v", lim["stores"])
	}
	if r := postDesktop(t, main+"/auth/desktop/revoke", testDesktopSecret, map[string]any{"id": d.ID}); r.StatusCode != 200 {
		t.Fatalf("revoke: %s", r.Status)
	}
	if st, _ := whoami(d.Secret); st != 401 {
		t.Fatalf("a revoked delegate still answers: %d", st)
	}
}
