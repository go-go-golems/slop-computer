package cmds

// slop config show / paths: the CLI's own configuration (SLOP3-038), merged
// from the user file and the .slop.yml / .slop.local.yml files between the
// git work-tree root and the current directory (pkg/cliconfig).

import (
	"context"
	"fmt"
	"os"
	"sort"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
)

func configCmd() *cobra.Command {
	cfg := &cobra.Command{Use: "config", Short: "The CLI's configuration: remotes, the default remote and aliases, from the user file and .slop.yml files"}
	cfg.AddCommand(&cobra.Command{
		Use:   "show",
		Short: "The merged configuration for this directory, each value with the file it came from",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			c, err := loadConfig()
			if err != nil {
				return err
			}
			return printOut(configRows(c))
		},
	})
	cfg.AddCommand(&cobra.Command{
		Use:   "paths",
		Short: "Every configuration file read in this directory, in precedence order (lowest first), and whether it exists",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			cwd, err := os.Getwd()
			if err != nil {
				return err
			}
			rows := []any{}
			for _, c := range cliconfig.Candidates(cwd) {
				rows = append(rows, map[string]any{"path": c.Path, "layer": c.Layer, "found": c.Found})
			}
			return printOut(rows)
		},
	})
	return cfg
}

// loadConfig is the configuration for the current directory.
func loadConfig() (*cliconfig.Config, error) {
	cwd, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	return cliconfig.Load(context.Background(), cwd)
}

// configRows is the merged configuration as rows: one per key, with its
// value and the file it came from.
func configRows(c *cliconfig.Config) []any {
	rows := []any{}
	if c.Default != "" {
		rows = append(rows, map[string]any{"key": "default", "value": c.Default, "from": c.Origins["default"]})
	}
	for _, n := range sortedKeys(c.Remotes) {
		rows = append(rows, map[string]any{"key": "remotes." + n, "value": c.Remotes[n], "from": c.Origins["remotes."+n]})
	}
	for _, n := range sortedKeys(c.Aliases) {
		rows = append(rows, map[string]any{"key": "aliases." + n, "value": describeAlias(c.Aliases[n]), "from": c.Origins["aliases."+n]})
	}
	return rows
}

// describeAlias is an alias in one line: its kind, remote, app and where
// its verbs come from.
func describeAlias(a cliconfig.Alias) string {
	s := a.Kind() + " on " + a.Remote
	if a.App != "" {
		s += ", app " + a.App
	}
	switch a.Kind() {
	case cliconfig.KindPinned:
		s += fmt.Sprintf(", from %s at @%d (%s)", a.PinnedStore(), a.Snapshot, a.Digest)
	case cliconfig.KindFolder:
		s += ", folder " + a.Folder()
	}
	return s
}

func sortedKeys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
