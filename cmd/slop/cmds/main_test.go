package cmds

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/jseval"
)

// TestMain keeps every test of this package away from the developer's own
// configuration and logins (SLOP3-038): the CLI now reads the user
// configuration file and resolves servers from it. A test that needs its
// own files sets SLOP_CONFIG or SLOP_CREDENTIALS with t.Setenv.
//
// A test that runs a server (TestServePidfile) makes it start its eval
// workers as `<this binary> eval-worker`. This binary is the tests, so
// without the first lines each worker would run every test again, and with
// them another server and its workers.
func TestMain(m *testing.M) {
	if len(os.Args) > 1 && os.Args[1] == "eval-worker" {
		if err := jseval.WorkerMain(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		os.Exit(0)
	}
	dir, err := os.MkdirTemp("", "slop-cmds-test-")
	if err != nil {
		panic(err)
	}
	os.Setenv("SLOP_CONFIG", filepath.Join(dir, "config.yaml"))
	os.Setenv("SLOP_CREDENTIALS", filepath.Join(dir, "credentials.json"))
	// The verb cache and the aliases.json migration use os.UserConfigDir.
	os.Setenv("XDG_CONFIG_HOME", dir)
	os.Unsetenv("SLOP_SERVER")
	os.Unsetenv("SLOP_TOKEN")
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}
