package cmds

import (
	"os"
	"path/filepath"
	"testing"
)

// TestMain keeps every test of this package away from the developer's own
// configuration and logins (SLOP3-038): the CLI now reads the user
// configuration file and resolves servers from it. A test that needs its
// own files sets SLOP_CONFIG or SLOP_CREDENTIALS with t.Setenv.
func TestMain(m *testing.M) {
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
