package cmds

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/commands"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

func authCmd() *cobra.Command {
	auth := &cobra.Command{Use: "auth", Short: "Log in to a slop server and manage the stored login (a delegate)"}
	auth.AddCommand(authLoginCmd(), authPairCmd(), authStatusCmd(), authLogoutCmd(), authDesktopCmd())
	return auth
}

func authLoginCmd() *cobra.Command {
	var name, scopes, local string
	var days int
	cmd := &cobra.Command{
		Use:   "login",
		Short: "Get a delegate by approving this CLI in the browser (device login)",
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			server, err := client.ServerURL(cfg, flagServer) // a remote name or a URL, $SLOP_SERVER, or the default
			if err != nil {
				return err
			}
			if from := serverOrigin(cfg, flagServer); from != "" {
				// A project file may name the server: say which file before
				// a login is approved there (SLOP3-038, section 10).
				fmt.Fprintf(os.Stderr, "Logging in to %s (%s).\n", server, from)
			}
			if name == "" {
				h, _ := os.Hostname()
				name = "slop CLI on " + h
			}
			c, err := clientFor(server)
			if err != nil {
				return err
			}
			c.Token = "" // the device flow needs no credential
			req := map[string]any{"name": name, "days": days}
			var asked []string
			if scopes != "" {
				asked = strings.Split(scopes, ",")
				req["scopes"] = asked
			}
			var start struct {
				DeviceCode, UserCode, VerificationURLComplete string
				Interval                                      int
			}
			var raw map[string]any
			if err := c.Post("/auth/device", req, &raw); err != nil {
				return err
			}
			start.DeviceCode, _ = raw["deviceCode"].(string)
			start.UserCode, _ = raw["userCode"].(string)
			start.VerificationURLComplete, _ = raw["verificationUrlComplete"].(string)
			if local != "" {
				fmt.Fprintf(os.Stderr, "Approving the code %s as %s through the local sign-in…\n", start.UserCode, local)
				if err := approveLocally(server, start.UserCode, local, asked, days); err != nil {
					return err
				}
			} else {
				fmt.Fprintf(os.Stderr, "Open %s\nand approve the code %s.\nWaiting…\n", start.VerificationURLComplete, start.UserCode)
			}
			deadline := time.Now().Add(11 * time.Minute)
			for time.Now().Before(deadline) {
				time.Sleep(2 * time.Second)
				var tok map[string]any
				err := c.Post("/auth/device/token", map[string]any{"deviceCode": start.DeviceCode}, &tok)
				var ae *client.APIError
				if errors.As(err, &ae) && ae.Code == "authorization_pending" {
					continue
				}
				if err != nil {
					return err
				}
				l, err := saveLogin(server, name, tok)
				if err != nil {
					return err
				}
				fmt.Fprintf(os.Stderr, "Logged in to %s as %v with scopes %v (delegate %s), saved in %s.\n", server, l.User["name"], l.Scopes, l.TokenID, client.CredentialsPath())
				printDefault(server)
				return nil
			}
			return errors.New("the login expired; run it again")
		},
	}
	cmd.Flags().StringVar(&name, "name", "", "a name for this login's delegate (default: slop CLI on <host>)")
	cmd.Flags().StringVar(&scopes, "scopes", "", "comma-separated scopes to ask for (default: all your role allows)")
	cmd.Flags().IntVar(&days, "days", 30, "lifetime in days (0 = no expiry; with the admin scope 1–90)")
	cmd.Flags().StringVar(&local, "local", "", "approve the login yourself as this email, through the local sign-in of a server run with slop serve --local (scripts and tests; a second person needs their own SLOP_CREDENTIALS file)")
	return cmd
}

// approveLocally approves a device login's code as email through a local
// server's sign-in, the steps a person takes in the browser (SLOP3-037):
// POST /auth/local, GET /auth/session for the CSRF value and the role,
// POST /device. The scopes are the ones asked for, or all the role allows
// (what the approval page checks by default). A refusal, which the browser
// shows as ?problem= after a redirect, becomes the error, so the login fails
// at once instead of polling until it expires.
func approveLocally(server, code, email string, scopes []string, days int) error {
	jar, _ := cookiejar.New(nil)
	hc := &http.Client{Jar: jar, Transport: client.Transport(), Timeout: time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	name := email
	if i := strings.Index(email, "@"); i > 0 {
		name = email[:i]
	}
	resp, err := hc.PostForm(server+"/auth/local", url.Values{"email": {email}, "name": {name}, "return": {"/"}})
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return fmt.Errorf("%s has no local sign-in: --local needs a server run with slop serve --local", server)
	}
	if p := redirectProblem(resp); p != "" {
		return fmt.Errorf("signing in as %s: %s", email, p)
	}
	if resp.StatusCode != http.StatusSeeOther {
		return fmt.Errorf("signing in as %s: unexpected %s", email, resp.Status)
	}
	resp, err = hc.Get(server + "/auth/session")
	if err != nil {
		return err
	}
	var sess struct {
		SignedIn bool         `json:"signedIn"`
		Person   sysdb.Person `json:"person"`
		CSRF     string       `json:"csrf"`
	}
	err = json.NewDecoder(resp.Body).Decode(&sess)
	_ = resp.Body.Close()
	if err != nil || !sess.SignedIn {
		return fmt.Errorf("signing in as %s did not start a session (%s)", email, resp.Status)
	}
	allowed := identity.ScopesForRole(sess.Person.Role)
	if sess.Person.Role == sysdb.RolePending {
		return fmt.Errorf("%s is pending and cannot approve a login: an admin runs `slop people role %s member` first, then log in again", email, sess.Person.ID)
	}
	if len(allowed) == 0 {
		return fmt.Errorf("%s has the role %s, which cannot approve a login", email, sess.Person.Role)
	}
	if len(scopes) == 0 {
		scopes = allowed
	}
	resp, err = hc.PostForm(server+"/device", url.Values{"code": {code}, "csrf": {sess.CSRF}, "scope": scopes,
		"days": {strconv.Itoa(days)}, "decision": {"approve"}})
	if err != nil {
		return err
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	_ = resp.Body.Close()
	if p := redirectProblem(resp); p != "" {
		return fmt.Errorf("approving the login as %s: %s", email, p)
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("approving the login as %s: unexpected %s: %s", email, resp.Status, strings.TrimSpace(string(body)))
	}
	return nil
}

// redirectProblem is the problem= of a redirect: how the sign-in and the
// approval pages report a refusal.
func redirectProblem(resp *http.Response) string {
	loc, err := url.Parse(resp.Header.Get("Location"))
	if err != nil {
		return ""
	}
	return loc.Query().Get("problem")
}

// saveLogin stores the login a device login or a pairing handed out (the
// keys of /auth/device/token and /auth/pair) as server's. It makes server
// the default only when no default exists, in credentials.json or in the
// configuration files: a login to a test server must not move every later
// command there (SLOP3-038; slop remote default changes it).
func saveLogin(server, name string, tok map[string]any) (client.Login, error) {
	creds, err := client.LoadCredentials()
	if err != nil {
		return client.Login{}, err
	}
	l := client.Login{Name: name, SavedAt: time.Now().UTC().Format(time.RFC3339)}
	l.Token, _ = tok["token"].(string)
	l.TokenID, _ = tok["tokenId"].(string)
	l.ExpiresAt = tok["expiresAt"]
	if u, ok := tok["user"].(map[string]any); ok {
		l.User = u
	}
	if sc, ok := tok["scopes"].([]any); ok {
		for _, s := range sc {
			l.Scopes = append(l.Scopes, fmt.Sprint(s))
		}
	}
	for k := range creds.Servers {
		if k != server && cliconfig.NormalizeURL(k) == server {
			delete(creds.Servers, k) // the same server, saved before URLs were normalized
		}
	}
	creds.Servers[server] = l
	if creds.Default == "" && !configHasDefault() {
		creds.Default = server
	}
	return l, creds.Save()
}

// configHasDefault reports a default remote in the configuration files of
// the current directory.
func configHasDefault() bool {
	cfg, err := loadConfig()
	return err == nil && cfg.Default != ""
}

// effectiveDefault is the server commands use when no --server or
// $SLOP_SERVER names one: the configuration's default, else
// credentials.json's.
func effectiveDefault() string {
	if cfg, err := loadConfig(); err == nil {
		if u, _, err := cfg.DefaultURL(); err == nil && u != "" {
			return u
		}
	}
	if creds, err := client.LoadCredentials(); err == nil && creds.Default != "" {
		return cliconfig.NormalizeURL(creds.Default)
	}
	return ""
}

// printDefault says which server is the default after a login, since a
// login no longer moves it.
func printDefault(server string) {
	switch d := effectiveDefault(); {
	case d == server:
		fmt.Fprintf(os.Stderr, "%s is the default server.\n", server)
	case d != "":
		fmt.Fprintf(os.Stderr, "The default server is still %s (slop remote default <name> changes it; --server picks one per command).\n", d)
	}
}

// serverOrigin says where a configured server came from, when a name or
// the default chose it: "remote yolo from <file>" or "the default from
// <file>"; "" for a URL on the command line.
func serverOrigin(cfg *cliconfig.Config, flag string) string {
	v := flag
	if v == "" {
		v = os.Getenv("SLOP_SERVER")
	}
	switch {
	case v != "" && !strings.Contains(v, "://"):
		return "remote " + v + " from " + cfg.Origins["remotes."+v]
	case v == "" && cfg.Default != "":
		return "the default " + cfg.Default + " from " + cfg.Origins["default"]
	}
	return ""
}

func authPairCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "pair <code>",
		Short: "Become the delegate a person paired for you: exchange its code (slop delegate pair, the People and agents page, or an app) for its secret, once",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			c, err := client.Resolve(flagServer) // --server, SLOP_SERVER or the default login's
			if err != nil {
				return err
			}
			server := c.Server
			c.Token = "" // the code is the credential
			var tok map[string]any
			if err := c.Post("/auth/pair", map[string]any{"code": args[0]}, &tok); err != nil {
				return err
			}
			name, _ := tok["name"].(string)
			if _, err := saveLogin(server, name, tok); err != nil {
				return err
			}
			fmt.Fprintln(os.Stderr, pairedSummary(server, tok))
			printDefault(server)
			return nil
		},
	}
}

func clientFor(server string) (*client.Client, error) {
	c, err := client.Resolve(server)
	if err != nil {
		return nil, err
	}
	return c, nil
}

func authStatusCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "status",
		Short: "Show the stored logins and check the default one",
		RunE: func(cmd *cobra.Command, args []string) error {
			creds, err := client.LoadCredentials()
			if err != nil {
				return err
			}
			rows := []any{}
			def := effectiveDefault()
			for url, l := range creds.Servers {
				rows = append(rows, map[string]any{"server": url, "default": cliconfig.NormalizeURL(url) == def, "delegate": l.TokenID, "name": l.Name, "scopes": l.Scopes})
			}
			return printOut(rows)
		},
	}
}

func authLogoutCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "logout",
		Short: "Revoke the stored login's delegate and every delegate made from it (agents you minted from this login end too; it says how many), and forget it",
		RunE: func(cmd *cobra.Command, args []string) error {
			c, err := client.Resolve(flagServer)
			if err != nil {
				return err
			}
			creds, err := client.LoadCredentials()
			if err != nil {
				return err
			}
			key, _ := creds.LoginKey(c.Server)
			l := creds.Servers[key]
			if l.TokenID != "" {
				res, err := c.Call("delegate.rm", map[string]any{"id": l.TokenID})
				if err != nil {
					fmt.Fprintln(os.Stderr, "could not revoke the delegate:", err)
				} else {
					fmt.Fprintln(os.Stderr, logoutSummary(c.Server, l.TokenID, res))
				}
			}
			delete(creds.Servers, key)
			if cliconfig.NormalizeURL(creds.Default) == c.Server {
				creds.Default = ""
			}
			return creds.Save()
		},
	}
}

// logoutSummary says what auth logout revoked: the login's delegate and
// how many delegates made from it (agents minted from this login end with
// it; round g-1 P-12).
func logoutSummary(server, id string, res any) string {
	m, _ := res.(map[string]any)
	revoked, _ := m["revoked"].([]any)
	others := []string{}
	for _, r := range revoked {
		if s, _ := r.(string); s != "" && s != id {
			others = append(others, s)
		}
	}
	switch len(others) {
	case 0:
		return fmt.Sprintf("logged out of %s: revoked this login's delegate %s (no delegates were made from it)", server, id)
	case 1:
		return fmt.Sprintf("logged out of %s: revoked this login's delegate %s and 1 delegate made from it: %s", server, id, others[0])
	}
	return fmt.Sprintf("logged out of %s: revoked this login's delegate %s and %d delegates made from it: %s", server, id, len(others), strings.Join(others, ", "))
}

// pairedSummary is what auth pair says (round g-2 G2-12: agents reported
// "paired as <the person>" and read scopes [read write] as their reach):
// who the agent now is, its limits and its claims, and where its secret is.
func pairedSummary(server string, tok map[string]any) string {
	d, _ := tok["delegate"].(map[string]any)
	u, _ := tok["user"].(map[string]any)
	person, _ := u["name"].(string)
	if person == "" {
		person, _ = d["subject"].(string)
	}
	stores := "any store"
	if ss, ok := d["stores"].([]any); ok && ss != nil {
		parts := []string{}
		for _, s := range ss {
			parts = append(parts, fmt.Sprint(s))
		}
		stores = strings.Join(parts, ", ")
	}
	s := fmt.Sprintf("You are now %v (%v), a delegate of %s on %s: %s, at most %v, effects %v", d["name"], d["id"], person, server, stores, d["maxLevel"], d["effects"])
	if e, err := strconv.ParseInt(fmt.Sprint(d["expiresAt"]), 10, 64); err == nil {
		s += fmt.Sprintf(", until %s", time.UnixMilli(e).UTC().Format("2006-01-02T15:04Z"))
	}
	s += "."
	if cl, ok := d["claims"].(map[string]any); ok && len(cl) > 0 {
		apps := []string{}
		for a := range cl {
			apps = append(apps, a)
		}
		sort.Strings(apps)
		for _, a := range apps {
			b, _ := json.Marshal(cl[a])
			s += fmt.Sprintf("\nClaims for %s: %s (the app reads them: slop help %s; Grove: slop grove <lab> lab whoami).", a, b, a)
		}
	}
	return s + "\nIts secret is stored in your credentials file (slop auth status). Do not paste it into a chat or a file; slop whoami shows this again." +
		"\nYou act only as this delegate: do not sign in as the person or use their login, and do not widen who can see a store (grants, policies, mounts) to look at a page; if the person needs to see a page, ask them to open it. " + commands.SecretRule + ". " + commands.CredentialRule + " (" + commands.ConductHelp + ")."
}
