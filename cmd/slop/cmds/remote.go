package cmds

// slop remote: names for slop servers (SLOP3-038). A remote is a name and a
// URL in a configuration file; --server, $SLOP_SERVER, the default and every
// alias take a remote's name. Logins stay in credentials.json, one per URL:
// a remote shows the login stored for its URL and never its token.

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
)

// commandName is what a remote's or an alias's name may be: a word that
// works as a command and in YAML without quoting.
var commandName = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,39}$`)

func remoteCmd() *cobra.Command {
	r := &cobra.Command{Use: "remote", Short: "Names for slop servers: --server, $SLOP_SERVER, the default and aliases take them"}
	r.AddCommand(&cobra.Command{
		Use:   "add <name> <url>",
		Short: "Name a server in your configuration file (" + cliconfig.UserPath() + ")",
		Args:  cobra.ExactArgs(2),
		RunE: func(cmd *cobra.Command, args []string) error {
			name, raw := args[0], args[1]
			if !commandName.MatchString(name) {
				return fmt.Errorf("invalid_argument: %q: a remote's name is lower-case letters, digits, - and _, starting with a letter", name)
			}
			u, err := url.Parse(raw)
			if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				return fmt.Errorf("invalid_argument: %q is not a server URL (http://… or https://…)", raw)
			}
			norm := cliconfig.NormalizeURL(raw)
			err = cliconfig.UpdateUser(func(f *cliconfig.File) error {
				if old, ok := f.Remotes[name]; ok && cliconfig.NormalizeURL(old) != norm {
					return fmt.Errorf("conflict: remote %s is %s; slop remote rm %s first", name, old, name)
				}
				if f.Remotes == nil {
					f.Remotes = map[string]string{}
				}
				f.Remotes[name] = norm
				return nil
			})
			if err != nil {
				return err
			}
			fmt.Fprintf(os.Stderr, "Remote %s is %s. Log in with: slop auth login --server %s\n", name, norm, name)
			return nil
		},
	})
	r.AddCommand(&cobra.Command{
		Use:   "ls",
		Short: "The remotes for this directory, with the file that names each, the default, and the login stored for its URL (never the token)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			creds, err := client.LoadCredentials()
			if err != nil {
				return err
			}
			def := effectiveDefault()
			rows := []any{}
			named := map[string]bool{}
			for _, n := range sortedKeys(cfg.Remotes) {
				u := cliconfig.NormalizeURL(cfg.Remotes[n])
				named[u] = true
				rows = append(rows, remoteRow(n, u, cfg.Origins["remotes."+n], u == def, creds))
			}
			// Logins for servers no remote names: still usable with --server <url>.
			urls := sortedKeys(creds.Servers)
			for _, k := range urls {
				if u := cliconfig.NormalizeURL(k); !named[u] {
					named[u] = true
					rows = append(rows, remoteRow("", u, client.CredentialsPath(), u == def, creds))
				}
			}
			return printOut(rows)
		},
	})
	r.AddCommand(&cobra.Command{
		Use:   "rm <name>",
		Short: "Remove a remote from your configuration file (refused while an alias there uses it)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			name := args[0]
			return cliconfig.UpdateUser(func(f *cliconfig.File) error {
				if _, ok := f.Remotes[name]; !ok {
					if cfg, err := loadConfig(); err == nil && cfg.Origins["remotes."+name] != "" {
						return fmt.Errorf("not_found: remote %s is named in %s, not in %s; edit that file", name, cfg.Origins["remotes."+name], cliconfig.UserPath())
					}
					return fmt.Errorf("not_found: no remote %s in %s", name, cliconfig.UserPath())
				}
				users := []string{}
				for a, al := range f.Aliases {
					if al.Remote == name {
						users = append(users, a)
					}
				}
				if len(users) > 0 {
					sort.Strings(users)
					return fmt.Errorf("conflict: the aliases %s use remote %s; slop alias rm them first", strings.Join(users, ", "), name)
				}
				delete(f.Remotes, name)
				if f.Default == name {
					f.Default = ""
				}
				return nil
			})
		},
	})
	r.AddCommand(&cobra.Command{
		Use:   "default <name>",
		Short: "Make a remote the default in your configuration file (a .slop.yml with a default still wins in its directories)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			name := args[0]
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			if _, err := cfg.RemoteURL(name); err != nil {
				return err
			}
			// Your file's default applies everywhere: a remote only a
			// project file names would point nowhere outside that
			// project's directories (review on PR #64).
			if !strings.Contains(name, "://") {
				user, err := cliconfig.ReadFile(cliconfig.UserPath())
				if err != nil {
					return err
				}
				if _, ok := user.Remotes[name]; !ok {
					return fmt.Errorf("invalid_argument: remote %s is defined in %s, not in your file (%s): a default there would point nowhere outside that project; slop remote add %s <url> first, or set the default in that file", name, cfg.Origins["remotes."+name], cliconfig.UserPath(), name)
				}
			}
			if err := cliconfig.UpdateUser(func(f *cliconfig.File) error { f.Default = name; return nil }); err != nil {
				return err
			}
			if cfg, err = loadConfig(); err == nil && cfg.Default != name {
				fmt.Fprintf(os.Stderr, "Saved; but here %s makes %s the default.\n", cfg.Origins["default"], cfg.Default)
			}
			return nil
		},
	})
	return r
}

// remoteRow is one row of slop remote ls.
func remoteRow(name, u, from string, isDefault bool, creds *client.Credentials) map[string]any {
	row := map[string]any{"name": name, "url": u, "from": from, "default": isDefault, "login": "none: slop auth login --server " + orURL(name, u)}
	if k, ok := creds.LoginKey(u); ok {
		l := creds.Servers[k]
		who := fmt.Sprint(l.User["name"])
		if e, ok := l.User["email"].(string); ok && e != "" {
			who = e
		}
		row["login"] = fmt.Sprintf("%s %v, expires %s", who, l.Scopes, expiry(l.ExpiresAt))
	}
	return row
}

func orURL(name, u string) string {
	if name != "" {
		return name
	}
	return u
}

// expiry is a login's expiresAt as a date, marked when it has passed:
// credentials.json keeps it as the server sent it, milliseconds since the
// epoch (0 or absent: never).
func expiry(v any) string {
	var ms int64
	switch x := v.(type) {
	case float64:
		ms = int64(x)
	case int64:
		ms = x
	case json.Number:
		ms, _ = x.Int64()
	case string:
		if x != "" {
			return x
		}
	}
	if ms == 0 {
		return "never"
	}
	d := time.UnixMilli(ms).UTC().Format("2006-01-02")
	if time.Now().UnixMilli() > ms {
		return d + " (expired: slop auth login again)"
	}
	return d
}
