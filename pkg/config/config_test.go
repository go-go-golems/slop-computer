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

func TestEvalConfig(t *testing.T) {
	load := func(yaml string) (*Config, error) {
		p := filepath.Join(t.TempDir(), "slop.yaml")
		if err := os.WriteFile(p, []byte(yaml), 0o600); err != nil {
			t.Fatal(err)
		}
		return Load(p)
	}
	// Without the block: every default (SLOP3-029 §14.3).
	c, err := load("listen: 127.0.0.1:18300\n")
	if err != nil {
		t.Fatal(err)
	}
	e := c.Eval
	if e.Workers != 4 || *e.Idle != 1 || e.MemoryMB != 256 || e.TimeoutS != 60 || e.MaxCalls != 1000 ||
		e.Slots != (EvalSlots{PerCredential: 2, PerPerson: 6, PerMinute: 120}) {
		t.Fatalf("defaults: %+v idle %d", e, *e.Idle)
	}
	// idle: 0 is kept (no warm worker), the rest as given.
	if c, err = load("eval: {workers: 2, idle: 0, memory_mb: 256, timeout_s: 5, max_calls: 10, slots: {per_credential: 1}}\n"); err != nil ||
		c.Eval.Workers != 2 || *c.Eval.Idle != 0 || c.Eval.MemoryMB != 256 || c.Eval.TimeoutS != 5 || c.Eval.MaxCalls != 10 || c.Eval.Slots.PerCredential != 1 || c.Eval.Slots.PerPerson != 6 {
		t.Fatalf("set: %v %+v", err, c.Eval)
	}
	for yaml, want := range map[string]string{
		"eval: {workers: -1}\n":             "eval.workers",
		"eval: {idle: 5}\n":                 "eval.idle",
		"eval: {memory_mb: 8}\n":            "eval.memory_mb",
		"eval: {timeout_s: 7200}\n":         "eval.timeout_s",
		"eval: {max_calls: -3}\n":           "eval.max_calls",
		"eval: {slots: {per_minute: -1}}\n": "eval.slots",
	} {
		if _, err := load(yaml); err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: %v", yaml, err)
		}
	}
}

func TestPiLocalProviders(t *testing.T) {
	load := func(yaml string) *Config {
		p := filepath.Join(t.TempDir(), "slop.yaml")
		if err := os.WriteFile(p, []byte(yaml), 0o600); err != nil {
			t.Fatal(err)
		}
		c, err := Load(p)
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	if c := load("llm: pi\npi: {agent_dir: /etc/slop-pi}\n"); c.Pi.LocalProviders {
		t.Fatal("local providers are off by default")
	}
	if c := load("llm: pi\npi: {agent_dir: /etc/slop-pi, local_providers: true}\n"); !c.Pi.LocalProviders {
		t.Fatalf("pi.local_providers: %+v", c.Pi)
	}
}
