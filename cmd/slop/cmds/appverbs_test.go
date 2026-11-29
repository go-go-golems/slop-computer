package cmds

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"
)

// SLOP3-017 F5: cached verbs are per server URL, not per host.
func TestServerKeyKeepsSchemeAndPath(t *testing.T) {
	key := serverKey
	distinct := []string{"http://example.com", "https://example.com", "https://example.com/a", "https://example.com/b", "https://example.com:8443"}
	seen := map[string]string{}
	for _, s := range distinct {
		k := key(s)
		if other, ok := seen[k]; ok {
			t.Fatalf("%s and %s share %s", s, other, k)
		}
		seen[k] = s
	}
	if key("https://Example.com/") != key("https://example.com") || key("https://example.com/a/") != key("https://example.com/a") {
		t.Fatal("equivalent URLs differ")
	}
	if k := key("https://example.com:8443/x"); !strings.HasPrefix(k, "example.com_8443-") || strings.ContainsAny(k, "/:") {
		t.Fatalf("not a readable directory name: %s", k)
	}
}

// SLOP3-026 G9: an unknown top-level command says how aliases are learned.
func TestUnknownCommandHintsAtAliases(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir()) // no learned aliases
	root := Root()
	root.SetArgs([]string{"zzalias", "board", "describe"})
	root.SetOut(&strings.Builder{})
	root.SetErr(&strings.Builder{})
	err := root.Execute()
	if err == nil {
		t.Fatal("an unknown command succeeded")
	}
	if got := Explain(err); !strings.Contains(got, "name a store after it") || !strings.Contains(got, "using-app-verbs") {
		t.Fatalf("no alias hint: %s", got)
	}
	// cobra adds suggestions after the first line when a name is close.
	root = Root()
	root.SetArgs([]string{"ap", "kitchen"}) // close to "app"
	root.SetOut(&strings.Builder{})
	root.SetErr(&strings.Builder{})
	if err := root.Execute(); err == nil || !strings.Contains(Explain(err), "name a store after it") {
		t.Fatalf("no alias hint for a name with suggestions: %v", err)
	}
	if got := Explain(errFor("permission_denied: no")); got != "permission_denied: no" {
		t.Fatalf("other errors change: %s", got)
	}
}

type errFor string

func (e errFor) Error() string { return string(e) }

func TestMdEscapeKeepsHelpTextLiteral(t *testing.T) {
	got := mdEscape("Give store:<id> to @member, not `<x>`.\n\n  slop vendor add preact@10.24.3\n  slop vendor rm preact\n\nDone.")
	want := "Give store:\\<id\\> to &#64;member, not `<x>`.\n\n```\n  slop vendor add preact@10.24.3\n  slop vendor rm preact\n```\n\nDone."
	if got != want {
		t.Fatalf("mdEscape:\n%q\nwant\n%q", got, want)
	}
}

// Round g-1 P-14: the forms persona agents typed are answered with the
// command they meant (suggested, never run), and --format on a slop
// command says slop's own take -o. P-12: auth logout says what it revoked.
func TestUnknownFormsSuggestTheCommand(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	for args, want := range map[string]string{
		"log lab-cw":                   "did you mean `slop log show lab-cw`?",
		"docs show lab-cw x":           `did you mean "get"?`,
		"auth whoami":                  "did you mean `slop whoami`?",
		"actor ls":                     "did you mean `slop store show <store>, whose actions lists them`?",
		"delegate new x --format json": "slop's own commands take -o/--output yaml, json or table; --format is an app verb's",
	} {
		root := Root()
		root.SetArgs(strings.Fields(args))
		root.SetOut(&strings.Builder{})
		root.SetErr(&strings.Builder{})
		err := root.Execute()
		if err == nil || !strings.Contains(Explain(err), want) {
			t.Errorf("slop %s: %v, want %q", args, err, want)
		}
	}
	if got := logoutSummary("https://s", "dlg_a", map[string]any{"revoked": []any{"dlg_a", "dlg_b", "dlg_c"}}); got != "logged out of https://s: revoked this login's delegate dlg_a and 2 delegates made from it: dlg_b, dlg_c" {
		t.Errorf("logout: %s", got)
	}
	if got := logoutSummary("https://s", "dlg_a", map[string]any{"revoked": []any{"dlg_a"}}); !strings.Contains(got, "no delegates were made from it") {
		t.Errorf("logout alone: %s", got)
	}
}

// Round g-1 H-1: slop grove <lab> --help names the app's page in slop help.
func TestAppVerbsHelpNamesTheGuide(t *testing.T) {
	if g := appGuide(&appverbs.Source{App: "grove", Alias: "grove"}); g != " (what it is, its rules and refusals: slop help grove)" {
		t.Errorf("grove: %q", g)
	}
	if g := appGuide(&appverbs.Source{App: "jot"}); g != "" {
		t.Errorf("an app without a page: %q", g)
	}
}

// Round g-2 G2-12: auth pair says who the agent now is; G2-16: an app's
// alias before any of its stores exists names its page.
func TestPairedSummaryAndAppPage(t *testing.T) {
	got := pairedSummary("https://s", map[string]any{"user": map[string]any{"name": "Imani Okafor"},
		"delegate": map[string]any{"id": "dlg_1", "name": "TIMING-1", "stores": []any{"lab-cw"}, "maxLevel": "interact", "effects": "write", "expiresAt": "1795929581063",
			"claims": map[string]any{"grove": map[string]any{"role": "research", "questions": []any{"T3"}}}}})
	for _, want := range []string{"You are now TIMING-1 (dlg_1), a delegate of Imani Okafor on https://s: lab-cw, at most interact, effects write, until 2026-",
		`Claims for grove: {"questions":["T3"],"role":"research"}`, "Do not paste it into a chat or a file",
		"You act only as this delegate: do not sign in as the person or use their login, and do not widen who can see a store (grants, policies, mounts) to look at a page; if the person needs to see a page, ask them to open it.",
		"Never paste a delegate's secret or a pairing code into a chat, a brief, an issue or a file others read",
		"Never read, copy or print a model provider's credentials"} {
		if !strings.Contains(got, want) {
			t.Errorf("pairedSummary has no %q:\n%s", want, got)
		}
	}
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	root := Root()
	root.SetArgs([]string{"grove", "--help"})
	root.SetOut(&strings.Builder{})
	root.SetErr(&strings.Builder{})
	if err := root.Execute(); err == nil || !strings.Contains(Explain(err), "grove is an app: slop help grove explains it") || !strings.Contains(Explain(err), "Make one: slop store new <name> --app grove") {
		t.Errorf("slop grove --help with no lab: %v", err)
	}
}

// Round g-3 G3-13: preview url's usage is <store> [at] <parent>; two
// arguments are the store and the parent. G3-12: a delegate is not changed
// in place, and the error says what to do instead.
func TestPositionalsFillRequiredFirst(t *testing.T) {
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"result":{}}`))
	}))
	defer srv.Close()
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("SLOP_SERVER", srv.URL)
	t.Setenv("SLOP_TOKEN", "slp_test")
	root := Root()
	root.SetArgs([]string{"preview", "url", "dash", "https://apps.example"})
	root.SetOut(&strings.Builder{})
	root.SetErr(&strings.Builder{})
	if err := root.Execute(); err != nil {
		t.Fatal(err)
	}
	if got["store"] != "dash" || got["parent"] != "https://apps.example" || got["at"] != nil {
		t.Errorf("preview url dash <parent> sent %v", got)
	}
	root = Root()
	root.SetArgs([]string{"delegate", "set", "dlg_x", "--canDelegate=false"})
	root.SetOut(&strings.Builder{})
	root.SetErr(&strings.Builder{})
	if err := root.Execute(); err == nil || !strings.Contains(Explain(err), "a delegate cannot be changed in place: revoke it (slop delegate rm <id>") {
		t.Errorf("delegate set: %v", err)
	}
}

// Round g-4 G4-12: delegate new --secretFile writes the secret to a file
// only its owner reads, and the output has no secret.
func TestDelegateNewSecretFile(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"result":{"secret":"slp_TESTSECRET","info":{"id":"dlg_1","name":"cell"},"keep":"shown once"}}`))
	}))
	defer srv.Close()
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("SLOP_SERVER", srv.URL)
	t.Setenv("SLOP_TOKEN", "slp_test")
	path := filepath.Join(t.TempDir(), "token")
	r, w, _ := os.Pipe()
	stdout := os.Stdout
	os.Stdout = w
	root := Root()
	root.SetArgs([]string{"delegate", "new", "cell", "--secretFile", path, "-o", "json"})
	root.SetOut(w)
	root.SetErr(&strings.Builder{})
	err := root.Execute()
	w.Close()
	os.Stdout = stdout
	out, _ := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	b, rerr := os.ReadFile(path)
	st, _ := os.Stat(path)
	if rerr != nil || string(b) != "slp_TESTSECRET\n" || st.Mode().Perm() != 0o600 {
		t.Errorf("the secret file: %q %v %v", b, rerr, st.Mode())
	}
	if strings.Contains(string(out), "slp_TESTSECRET") || !strings.Contains(string(out), "written to "+path+" (mode 0600); not printed") {
		t.Errorf("the output: %s", out)
	}
}

// Round g-5 G5-5: --budget is slop's metering, not the agent's provider.
func TestDelegateNewBudgetHelp(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	root := Root()
	var out strings.Builder
	root.SetArgs([]string{"delegate", "new", "--help"})
	root.SetOut(&out)
	root.SetErr(&strings.Builder{})
	if err := root.Execute(); err != nil {
		t.Fatal(err)
	}
	h := strings.Join(strings.Fields(out.String()), " ")
	if !strings.Contains(h, "a cap on the model tokens slop meters for this delegate") || !strings.Contains(h, "not the agent's own provider account or spend") {
		t.Errorf("delegate new --help: %s", out.String())
	}
}
