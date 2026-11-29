package cmds

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/client"
)

func authCmd() *cobra.Command {
	auth := &cobra.Command{Use: "auth", Short: "Log in to a slop server and manage the stored login (a delegate)"}
	auth.AddCommand(authLoginCmd(), authPairCmd(), authStatusCmd(), authLogoutCmd())
	return auth
}

func authLoginCmd() *cobra.Command {
	var name, scopes string
	var days int
	cmd := &cobra.Command{
		Use:   "login",
		Short: "Get a delegate by approving this CLI in the browser (device login)",
		RunE: func(cmd *cobra.Command, args []string) error {
			server := strings.TrimRight(flagServer, "/")
			if server == "" {
				server = os.Getenv("SLOP_SERVER")
			}
			if server == "" {
				return errors.New("--server is required the first time")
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
			if scopes != "" {
				req["scopes"] = strings.Split(scopes, ",")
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
			fmt.Fprintf(os.Stderr, "Open %s\nand approve the code %s.\nWaiting…\n", start.VerificationURLComplete, start.UserCode)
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
				fmt.Fprintf(os.Stderr, "Logged in to %s as %v with scopes %v (delegate %s).\n", server, l.User["name"], l.Scopes, l.TokenID)
				return nil
			}
			return errors.New("the login expired; run it again")
		},
	}
	cmd.Flags().StringVar(&name, "name", "", "a name for this login's delegate (default: slop CLI on <host>)")
	cmd.Flags().StringVar(&scopes, "scopes", "", "comma-separated scopes to ask for (default: all your role allows)")
	cmd.Flags().IntVar(&days, "days", 30, "lifetime in days (0 = no expiry; with the admin scope 1–90)")
	return cmd
}

// saveLogin stores the login a device login or a pairing handed out (the
// keys of /auth/device/token and /auth/pair) as server's, and makes it the
// default.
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
	creds.Servers[server] = l
	creds.Default = server
	return l, creds.Save()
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
			l, err := saveLogin(server, name, tok)
			if err != nil {
				return err
			}
			fmt.Fprintf(os.Stderr, "Paired with %s as %v: delegate %s (%s), scopes %v.\n", server, l.User["name"], l.TokenID, name, l.Scopes)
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
			for url, l := range creds.Servers {
				rows = append(rows, map[string]any{"server": url, "default": url == creds.Default, "delegate": l.TokenID, "name": l.Name, "scopes": l.Scopes})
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
			l := creds.Servers[c.Server]
			if l.TokenID != "" {
				res, err := c.Call("delegate.rm", map[string]any{"id": l.TokenID})
				if err != nil {
					fmt.Fprintln(os.Stderr, "could not revoke the delegate:", err)
				} else {
					fmt.Fprintln(os.Stderr, logoutSummary(c.Server, l.TokenID, res))
				}
			}
			delete(creds.Servers, c.Server)
			if creds.Default == c.Server {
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
