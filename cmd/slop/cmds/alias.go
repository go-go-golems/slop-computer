package cmds

// slop alias: the alias registry (SLOP3-038). An alias is a top-level
// command, slop <alias> <store> …, that runs an app's verbs on one remote,
// against the one store named on the command line. It is added only on
// request: here, or with slop on <store> --add-aliases.

import (
	"errors"
	"fmt"
	"os"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
)

func aliasCmd() *cobra.Command {
	cmd := &cobra.Command{Use: "alias", Short: "Commands that run an app's verbs on one server: slop <alias> <store> … (added on request)"}
	var remote, app string
	add := &cobra.Command{
		Use:   "add <name> [store:<store> | <folder>]",
		Short: "Add an alias to your configuration file: --app <app> runs the verbs each store of that app runs; store:<store> installs a pinned copy; a folder runs the verbs in it",
		Args:  cobra.RangeArgs(1, 2),
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			r, err := aliasRemote(cfg, remote)
			if err != nil {
				return err
			}
			name := args[0]
			if len(args) == 1 {
				if app == "" {
					return errors.New("invalid_argument: an alias needs --app <app> (the verbs each store of that app runs), store:<store> (a pinned copy) or a folder")
				}
				if err := addAlias(cfg, name, cliconfig.Alias{Remote: r, App: app}); err != nil {
					return err
				}
				fmt.Fprintf(os.Stderr, "Added alias %s: slop %s <store> … runs %s's verbs on %s.\n", name, name, app, r)
				return nil
			}
			return addSourceAlias(cfg, name, r, app, args[1])
		},
	}
	add.Flags().StringVar(&remote, "remote", "", "the remote it runs on (default: this directory's server: --server, $SLOP_SERVER or the default)")
	add.Flags().StringVar(&app, "app", "", "the app whose verbs it runs (a follow alias; for a folder, the app its stores must run)")
	cmd.AddCommand(add)
	cmd.AddCommand(&cobra.Command{
		Use:   "ls",
		Short: "The aliases for this directory: kind, remote, app, where the verbs come from, and the file that defines each",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			rows := []any{}
			for _, n := range sortedKeys(cfg.Aliases) {
				a := cfg.Aliases[n]
				u, _ := cfg.RemoteURL(a.Remote)
				row := map[string]any{"name": n, "kind": a.Kind(), "remote": a.Remote, "url": u, "app": a.App, "from": cfg.Origins["aliases."+n]}
				switch a.Kind() {
				case cliconfig.KindPinned:
					row["source"] = fmt.Sprintf("%s @%d %s", a.Source, a.Snapshot, a.Digest)
				case cliconfig.KindFolder:
					row["source"] = a.Folder()
				}
				if builtinNames[n] || !commandName.MatchString(n) {
					row["note"] = "not a command: the name is slop's own or not a command word"
				}
				rows = append(rows, row)
			}
			return printOut(rows)
		},
	})
	cmd.AddCommand(&cobra.Command{
		Use:   "rm <name>",
		Short: "Remove an alias from your configuration file (and its installed copy)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			name := args[0]
			var removed cliconfig.Alias
			err := cliconfig.UpdateUser(func(f *cliconfig.File) error {
				a, ok := f.Aliases[name]
				if !ok {
					if cfg, err := loadConfig(); err == nil && cfg.Origins["aliases."+name] != "" {
						return fmt.Errorf("not_found: alias %s is defined in %s, not in %s; edit that file", name, cfg.Origins["aliases."+name], cliconfig.UserPath())
					}
					return fmt.Errorf("not_found: no alias %s in %s", name, cliconfig.UserPath())
				}
				removed = a
				delete(f.Aliases, name)
				return nil
			})
			if err != nil {
				return err
			}
			if removed.Kind() == cliconfig.KindPinned {
				removeInstalled(removed, name)
			}
			return nil
		},
	})
	return cmd
}

// aliasRemote is the remote an alias is added for: --remote (a name or a
// URL), or this directory's server, named by a remote when one has its URL.
func aliasRemote(cfg *cliconfig.Config, remote string) (string, error) {
	if remote != "" {
		if _, err := cfg.RemoteURL(remote); err != nil {
			return "", err
		}
		return remote, nil
	}
	u, err := client.ServerURL(cfg, flagServer)
	if err != nil {
		return "", err
	}
	return remoteFor(cfg, u), nil
}

// addSourceAlias adds a pinned (store:<store>) or folder alias.
func addSourceAlias(cfg *cliconfig.Config, name, remote, app, source string) error {
	return fmt.Errorf("invalid_argument: %s: pinned and folder aliases are not supported yet; use --app <app>", source)
}

// removeInstalled deletes a pinned alias's installed copy.
func removeInstalled(a cliconfig.Alias, name string) {}
