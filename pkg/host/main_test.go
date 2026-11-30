package host

import (
	"fmt"
	"os"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/jseval"
)

// TestMain makes the test binary an eval worker when the pool starts it
// (the re-exec pattern, SLOP3-029 §13): os.Executable is this binary, not
// slop, so the pool's command is the binary with SLOP_EVAL_WORKER_TEST=1,
// the one variable a worker inherits, and only in tests.
func TestMain(m *testing.M) {
	if os.Getenv("SLOP_EVAL_WORKER_TEST") == "1" {
		if err := jseval.WorkerMain(os.Args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		os.Exit(0)
	}
	evalWorker = func() (jseval.Command, error) {
		return jseval.Command{Path: os.Args[0], Env: []string{"SLOP_EVAL_WORKER_TEST=1"}}, nil
	}
	os.Exit(m.Run())
}
