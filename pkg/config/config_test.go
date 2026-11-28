package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEvalAccess(t *testing.T) {
	load := func(yaml string) (*Config, error) {
		p := filepath.Join(t.TempDir(), "slop.yaml")
		if err := os.WriteFile(p, []byte(yaml), 0o600); err != nil {
			t.Fatal(err)
		}
		return Load(p)
	}
	c, err := load("listen: 127.0.0.1:18300\n")
	if err != nil || c.Eval.Access != "everyone" || c.EvalAdminsOnly() {
		t.Fatalf("default: %v %+v", err, c.Eval)
	}
	if c, err = load("eval: {access: admins}\n"); err != nil || !c.EvalAdminsOnly() {
		t.Fatalf("admins: %v %+v", err, c.Eval)
	}
	if _, err = load("eval: {access: members}\n"); err == nil || !strings.Contains(err.Error(), "eval.access") {
		t.Fatalf("a bad value: %v", err)
	}
	var none *Config
	if none.EvalAdminsOnly() {
		t.Fatal("a nil config keeps eval to admins")
	}
}
