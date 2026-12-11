package cmds

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/config"
)

// authDesktopCmd is slop auth desktop (SLOP-014): Slop Desktop's CLI login
// for the server it started. It is a device login (POST /auth/device, then
// /auth/device/token), approved as the server's owner with the launch
// secret (POST /auth/desktop/approve) instead of in the browser, so the
// stored login is an ordinary login delegate: listed among the person's
// delegates and ended by slop auth logout. It also names the server as a
// remote. A renewal stores the new login and leaves the old one to expire:
// revoking it would end the agents minted from it.
func authDesktopCmd() *cobra.Command {
	var remote, name string
	cmd := &cobra.Command{
		Use:   "desktop",
		Short: "Slop Desktop's CLI login: approve a device login with the launch secret in $" + config.DesktopSecretEnv + " (used by the desktop app)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			secret := os.Getenv(config.DesktopSecretEnv)
			if secret == "" {
				return fmt.Errorf("invalid_argument: $%s is empty: this command is run by Slop Desktop with its launch secret", config.DesktopSecretEnv)
			}
			if flagServer == "" {
				return errors.New("invalid_argument: --server <url> names the desktop server, e.g. http://slop.localhost:18300")
			}
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			server, err := client.ServerURL(cfg, flagServer)
			if err != nil {
				return err
			}
			if remote != "" && !commandName.MatchString(remote) {
				return fmt.Errorf("invalid_argument: %q: a remote's name is lower-case letters, digits, - and _, starting with a letter", remote)
			}
			if name == "" {
				h, _ := os.Hostname()
				name = "Slop Desktop CLI on " + h
			}
			c := &client.Client{Server: server, HTTP: client.HTTPClient(time.Minute)}
			var start map[string]any
			if err := c.Post("/auth/device", map[string]any{"name": name}, &start); err != nil {
				return err
			}
			userCode, _ := start["userCode"].(string)
			deviceCode, _ := start["deviceCode"].(string)
			if err := c.PostAuth("/auth/desktop/approve", "Desktop "+secret, map[string]any{"userCode": userCode}, nil); err != nil {
				return err
			}
			var tok map[string]any
			if err := c.Post("/auth/device/token", map[string]any{"deviceCode": deviceCode}, &tok); err != nil {
				return err
			}
			l, err := saveLogin(server, name, tok)
			if err != nil {
				return err
			}
			if remote != "" {
				err := cliconfig.UpdateUser(func(f *cliconfig.File) error {
					if f.Remotes == nil {
						f.Remotes = map[string]string{}
					}
					// The desktop app owns this remote: a new port moves it.
					f.Remotes[remote] = server
					return nil
				})
				if err != nil {
					return err
				}
			}
			fmt.Fprintf(os.Stderr, "Logged in to %s as %v with scopes %v (delegate %s), saved in %s.\n", server, l.User["name"], l.Scopes, l.TokenID, client.CredentialsPath())
			printDefault(server)
			// One JSON line on stdout for the desktop app: when to renew.
			return json.NewEncoder(cmd.OutOrStdout()).Encode(map[string]any{
				"server": server, "remote": remote, "tokenId": l.TokenID, "expiresAt": l.ExpiresAt, "scopes": l.Scopes,
			})
		},
	}
	cmd.Flags().StringVar(&remote, "remote", "desktop", "the remote name to give the server (\"\": none)")
	cmd.Flags().StringVar(&name, "name", "", "a name for the login's delegate (default: Slop Desktop CLI on <host>)")
	return cmd
}
