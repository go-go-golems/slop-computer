package cmds

// slop alias: the alias registry (SLOP3-038). An alias is a top-level
// command, slop <alias> <store> …, that runs an app's verbs on one remote,
// against the one store named on the command line. It is added only on
// request: here, or with slop on <store> --add-aliases.

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"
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
	cmd.AddCommand(add, updateCmd())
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

// addSourceAlias adds a pinned alias (store:<store>: a copy of the verbs that
// store runs now, installed with its digest) or a folder alias (read on
// every run).
func addSourceAlias(cfg *cliconfig.Config, name, remote, app, source string) error {
	if strings.HasPrefix(source, "store:") {
		a, err := install(cfg, name, cliconfig.Alias{Remote: remote, Source: source}, app)
		if err != nil {
			return err
		}
		if err := addAlias(cfg, name, a); err != nil {
			return err
		}
		fmt.Fprintf(os.Stderr, "Installed %s: %s's verbs from %s at @%d (%s); slop %s <store> … runs them on %s.\n", name, a.App, a.PinnedStore(), a.Snapshot, a.Digest, name, remote)
		return nil
	}
	dir, err := filepath.Abs(source)
	if err != nil {
		return err
	}
	src, err := appverbs.FolderSource(dir)
	if err != nil {
		return err
	}
	if len(src.Files) == 0 {
		return fmt.Errorf("invalid_argument: %s holds no verb files (.js or .ts, or what its app.json's slop.verbs includes)", dir)
	}
	if _, err := appverbs.Scan(src); err != nil {
		return fmt.Errorf("invalid_argument: %s: %w", dir, err)
	}
	if err := addAlias(cfg, name, cliconfig.Alias{Remote: remote, App: app, Source: dir}); err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "Added alias %s: slop %s <store> … runs the verbs in %s on %s.\n", name, name, dir, remote)
	return nil
}

// install fetches the verbs the alias's store runs now and writes them as
// the alias's installed copy; it returns the alias with its app, snapshot
// and digest. app, when given, must be the app the store runs.
func install(cfg *cliconfig.Config, name string, a cliconfig.Alias, app string) (cliconfig.Alias, error) {
	c, err := client.ResolveWith(cfg, a.Remote)
	if err != nil {
		return a, err
	}
	src, err := appverbs.Fetch(c, a.PinnedStore(), "")
	if err != nil {
		return a, err
	}
	if err := noVerbs(a.PinnedStore(), src); err != nil {
		return a, err
	}
	if app != "" && app != src.App {
		return a, fmt.Errorf("invalid_argument: %s runs %s, not %s", a.PinnedStore(), src.App, app)
	}
	a.App, a.Snapshot, a.Digest = src.App, src.Snapshot, sourceDigest(src)
	b, err := json.Marshal(src)
	if err != nil {
		return a, err
	}
	p := installedPath(c.Server, name)
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return a, err
	}
	return a, os.WriteFile(p, b, 0o600)
}

// installedPath is where a pinned alias's copy lives: next to the verb
// cache of its server, but not in it (a cache may be cleared, and app.verbs
// cannot serve an old snapshot again).
func installedPath(server, name string) string {
	return filepath.Join(verbsDir(server), "installed", name+".json")
}

// sourceDigest is a source's TreeDigest (SLOP3-034's definition).
func sourceDigest(src *appverbs.Source) string {
	m := map[string][]byte{}
	for _, f := range src.Files {
		m[f.Path] = []byte(f.Source)
	}
	return cliconfig.TreeDigest(m)
}

// readInstalled reads a pinned alias's copy and checks its digest.
func readInstalled(server, name string, a cliconfig.Alias) (*appverbs.Source, error) {
	b, err := os.ReadFile(installedPath(server, name))
	if errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("%s's installed copy is missing on this machine (%s): slop alias update %s installs it again", name, installedPath(server, name), name)
	}
	if err != nil {
		return nil, err
	}
	var src appverbs.Source
	if err := json.Unmarshal(b, &src); err != nil {
		return nil, fmt.Errorf("%s: %w", installedPath(server, name), err)
	}
	if d := sourceDigest(&src); d != a.Digest {
		return nil, fmt.Errorf("%s's installed copy is %s, but the alias records %s: it changed on disk; slop alias update %s installs it again", name, d, a.Digest, name)
	}
	return &src, nil
}

// removeInstalled deletes a pinned alias's installed copy.
func removeInstalled(a cliconfig.Alias, name string) {
	cfg, err := loadConfig()
	if err != nil {
		return
	}
	if u, err := cfg.RemoteURL(a.Remote); err == nil {
		_ = os.Remove(installedPath(u, name))
	}
}

// updateCmd is slop alias update [<name>]: the pinned aliases of the user
// file installed again from their stores.
func updateCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "update [<name>]",
		Short: "Install the pinned aliases of your configuration file again, from the snapshot their stores run now",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := loadConfig()
			if err != nil {
				return err
			}
			user, err := cliconfig.ReadFile(cliconfig.UserPath())
			if err != nil {
				return err
			}
			names := []string{}
			for _, n := range sortedKeys(user.Aliases) {
				if user.Aliases[n].Kind() == cliconfig.KindPinned && (len(args) == 0 || args[0] == n) {
					names = append(names, n)
				}
			}
			if len(args) == 1 && len(names) == 0 {
				return fmt.Errorf("not_found: %s is not a pinned alias of %s (slop alias ls)", args[0], cliconfig.UserPath())
			}
			updated := map[string]cliconfig.Alias{}
			for _, n := range names {
				old := user.Aliases[n]
				a, err := install(cfg, n, old, old.App)
				if err != nil {
					return fmt.Errorf("%s: %w", n, err)
				}
				updated[n] = a
				fmt.Fprintf(os.Stderr, "%s: %s @%d %s → @%d %s\n", n, a.App, old.Snapshot, old.Digest, a.Snapshot, a.Digest)
			}
			return cliconfig.UpdateUser(func(f *cliconfig.File) error {
				for n, a := range updated {
					f.Aliases[n] = a
				}
				return nil
			})
		},
	}
}
