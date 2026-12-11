package cmds

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/desktopapi"
)

// desktopCmd is slop desktop (SLOP-015): an app's desktop file, evaluated
// here the way Slop Desktop evaluates it.
func desktopCmd() *cobra.Command {
	d := &cobra.Command{Use: "desktop", Short: "An app's desktop file (capabilities.desktop): plan and check it as Slop Desktop would (slop help capability-desktop)"}
	var folder, platform string
	var summary bool
	plan := &cobra.Command{
		Use:   "plan [store]",
		Short: "Evaluate the desktop file of the app a store runs (or of an app folder) and print its plan: nodes, signals, edges, lambdas",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			var src *desktopapi.Source
			var err error
			switch {
			case folder != "" && len(args) == 0:
				src, err = desktopapi.FolderSource(folder)
			case folder == "" && len(args) == 1:
				c, cerr := clientFor(flagServer)
				if cerr != nil {
					return cerr
				}
				src, err = desktopapi.Fetch(c, args[0])
			default:
				return fmt.Errorf("invalid_argument: give a store, or --folder <app folder>, not both")
			}
			if err != nil {
				return err
			}
			ir, err := desktopapi.Plan(cmd.Context(), src, desktopapi.Options{Platform: platform})
			if err != nil {
				return err
			}
			if summary {
				return printSummary(cmd.OutOrStdout(), ir)
			}
			var pretty any
			if err := json.Unmarshal(ir, &pretty); err != nil {
				return err
			}
			enc := json.NewEncoder(cmd.OutOrStdout())
			enc.SetIndent("", "  ")
			return enc.Encode(pretty)
		},
	}
	plan.Flags().StringVar(&folder, "folder", "", "an app folder (with app.json) instead of a store")
	plan.Flags().StringVar(&platform, "platform", hostPlatform(), "darwin, win32 or linux")
	plan.Flags().BoolVar(&summary, "summary", false, "one line per node instead of the IR")
	d.AddCommand(plan)

	var out string
	kit := &cobra.Command{
		Use:   "kit",
		Short: "Write the testing kit (desktop-testing.mjs: plan, simulate, file, text) into an app folder, to test its desktop file with node --test",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			p := filepath.Join(out, "desktop-testing.mjs")
			if err := os.WriteFile(p, []byte(desktopapi.Kit), 0o644); err != nil {
				return err
			}
			fmt.Fprintf(cmd.OutOrStdout(), "wrote %s\n  import { simulate, file, text } from './desktop-testing.mjs';\n  slop help capability-desktop: \"Testing a desktop file\"\n", p)
			return nil
		},
	}
	kit.Flags().StringVar(&out, "out", ".", "the folder to write it into (the app folder)")
	d.AddCommand(kit)
	return d
}

func hostPlatform() string {
	switch runtime.GOOS {
	case "windows":
		return "win32"
	case "darwin", "linux":
		return runtime.GOOS
	}
	return "linux"
}

func printSummary(w io.Writer, raw json.RawMessage) error {
	var ir struct {
		App         string                     `json:"app"`
		Snapshot    int64                      `json:"snapshot"`
		Features    []string                   `json:"features"`
		Nodes       []map[string]any           `json:"nodes"`
		Signals     map[string]json.RawMessage `json:"signals"`
		Edges       [][2]string                `json:"edges"`
		Lambdas     map[string]json.RawMessage `json:"lambdas"`
		Diagnostics []string                   `json:"diagnostics"`
	}
	if err := json.Unmarshal(raw, &ir); err != nil {
		return err
	}
	fmt.Fprintf(w, "%s@%d: %d nodes, %d signals, %d edges, %d lambdas; features: %s\n", ir.App, ir.Snapshot,
		len(ir.Nodes), len(ir.Signals), len(ir.Edges), len(ir.Lambdas), strings.Join(ir.Features, ", "))
	for _, n := range ir.Nodes {
		props, _ := n["props"].(map[string]any)
		keys := make([]string, 0, len(props))
		for k := range props {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		on := ""
		if evs, ok := n["on"].(map[string]any); ok {
			names := make([]string, 0, len(evs))
			for e := range evs {
				names = append(names, e)
			}
			sort.Strings(names)
			on = "  on: " + strings.Join(names, ", ")
		}
		fmt.Fprintf(w, "  %-10s %-34s %s%s\n", n["kind"], n["id"], strings.Join(keys, " "), on)
	}
	for _, dg := range ir.Diagnostics {
		fmt.Fprintf(w, "warning: %s\n", dg)
	}
	return nil
}
