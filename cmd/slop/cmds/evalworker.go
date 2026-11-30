//go:build unix

package cmds

import (
	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/jseval"
)

// evalWorkerCmd is `slop eval-worker`, the process the server runs eval
// programs in (SLOP3-029): started by the server's pool with an empty
// environment, never by a person. Its flags are jseval.WorkerConfig's.
func evalWorkerCmd() *cobra.Command {
	return &cobra.Command{
		Use:                "eval-worker",
		Short:              "Run eval programs for the server (started by slop serve)",
		Hidden:             true,
		DisableFlagParsing: true,
		Args:               cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return jseval.WorkerMain(args)
		},
	}
}
