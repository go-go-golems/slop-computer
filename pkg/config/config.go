// Package config is slop.yaml plus flags.
package config

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"gopkg.in/yaml.v3"
)

// Hosts are the domains the server answers, with their kind.
type Hosts struct {
	Main    string   `yaml:"main"`    // back office, sign-in, /api/v1
	Live    []string `yaml:"live"`    // apps for visitors: shell, sessions, guests
	Static  []string `yaml:"static"`  // files only, no sessions
	Sandbox string   `yaml:"sandbox"` // s<label>.<sandbox>, one origin per store+app
}

// OIDC is the sign-in provider (Zitadel in production).
type OIDC struct {
	Issuer           string `yaml:"issuer"`
	ClientIDFile     string `yaml:"client_id_file"`
	ClientSecretFile string `yaml:"client_secret_file"`
	Scope            string `yaml:"scope"`
}

// Stripe enables subscriptions through Stripe Checkout.
type Stripe struct {
	SecretKeyFile     string   `yaml:"secret_key_file"`
	WebhookSecretFile string   `yaml:"webhook_secret_file"`
	Prices            []string `yaml:"prices"`
	Trials            bool     `yaml:"trials"`
}

// Config is the whole server configuration.
type Config struct {
	Listen      string   `yaml:"listen"`
	Data        string   `yaml:"data"`
	Scheme      string   `yaml:"scheme"` // http or https: how browsers reach the hosts
	Hosts       Hosts    `yaml:"hosts"`
	AdminEmails []string `yaml:"admin_emails"`
	Signup      string   `yaml:"signup"` // open (default) or approval
	// GuestsPerHour caps the new guests one address may create in an hour
	// (0: identity.GuestsPerHour, 30).
	GuestsPerHour int    `yaml:"guests_per_hour"`
	Local         bool   `yaml:"local"` // local sign-in form instead of OIDC (development)
	Test          bool   `yaml:"test"`  // defaults llm to fake; nothing else yet
	TrustProxy    bool   `yaml:"trust_proxy_headers"`
	OIDC          OIDC   `yaml:"oidc"`
	Stripe        Stripe `yaml:"stripe"`
	SecretKey     string `yaml:"secret_key_file"` // HMAC key for sandbox labels and secrets
	LLM           string `yaml:"llm"`             // "" (off), "pi" (Pi's models through Geppetto) or "fake"
	Pi            Pi     `yaml:"pi"`
	Actors        Actors `yaml:"actors"`
	Eval          Eval   `yaml:"eval"`
	// Desktop is Slop Desktop's mode (SLOP-014): set by the desktop app's
	// generated slop.yaml, never by hand on a reachable server.
	Desktop Desktop `yaml:"desktop"`
	// DesktopSecret is the launch secret of desktop mode, from
	// $SLOP_DESKTOP_SECRET (slop serve); never read from a file.
	DesktopSecret string `yaml:"-"`
}

// DesktopSecretEnv is the variable the desktop app passes its launch
// secret in (an argument would be visible to other users in ps).
const DesktopSecretEnv = "SLOP_DESKTOP_SECRET"

// MinDesktopSecret is the shortest launch secret accepted, in bytes.
const MinDesktopSecret = 32

// Desktop is the desktop mode (SLOP-014): one owner, signed in by the app
// that started the server, which proves it holds the launch secret. The
// owner is an admin. Without OwnerEmail the mode is off.
type Desktop struct {
	OwnerEmail string `yaml:"owner_email"`
	OwnerName  string `yaml:"owner_name"`
}

// DesktopMode reports whether the server runs for Slop Desktop.
func (c *Config) DesktopMode() bool { return c != nil && c.Desktop.OwnerEmail != "" }

// CheckDesktop refuses a desktop mode that cannot be safe: without a
// launch secret of at least MinDesktopSecret bytes, an owner email without
// @, or together with the local sign-in (which signs anyone in without a
// secret).
func (c *Config) CheckDesktop() error {
	if !c.DesktopMode() {
		return nil
	}
	switch {
	case !strings.Contains(c.Desktop.OwnerEmail, "@"):
		return fmt.Errorf("desktop.owner_email is %q: use an email address", c.Desktop.OwnerEmail)
	case c.Local:
		return errors.New("desktop mode and local: true cannot be combined: the local sign-in needs no secret")
	case len(c.DesktopSecret) < MinDesktopSecret:
		return fmt.Errorf("desktop mode needs a launch secret of at least %d bytes in $%s", MinDesktopSecret, DesktopSecretEnv)
	}
	return nil
}

// Actors configures the actors' JavaScript runtime.
type Actors struct {
	// Runtime is engine, the only one (a go-go-goja engine runtime;
	// SLOP3-016 design doc 02). direct, the bare goja runtime kept for one
	// release as the way back, was removed in SLOP3-021.
	Runtime string `yaml:"runtime"`
}

// Eval configures the eval verb (SLOP3-029): who may run it, and the
// worker processes its programs run in, with their limits. Every field has
// a default (Defaults), so a slop.yaml without the block keeps working.
type Eval struct {
	// Access is everyone (the default: anyone signed in) or admins. Programs
	// run in worker processes with hard limits, so a server no longer needs
	// admins for safety; it can still keep eval to its admins.
	Access string `yaml:"access"`
	// Workers is the most worker processes at once (4).
	Workers int `yaml:"workers"`
	// Idle is how many started workers wait for a program (1; 0: none).
	Idle *int `yaml:"idle"`
	// MemoryMB is what a program may add to an idle worker's memory (256):
	// RLIMIT_DATA on Linux, and the heap watchdog's limit.
	MemoryMB int `yaml:"memory_mb"`
	// TimeoutS bounds one program, in seconds (60); the worker's CPU limit
	// is this plus 10 s.
	TimeoutS int `yaml:"timeout_s"`
	// MaxCalls is the most verb calls one program makes (1000).
	MaxCalls int `yaml:"max_calls"`
	// Slots bound one caller's share of the workers.
	Slots EvalSlots `yaml:"slots"`
}

// EvalSlots bound one caller's evals: at once per credential (a delegate,
// or a browser session) and per person, and started per credential per
// minute.
type EvalSlots struct {
	PerCredential int `yaml:"per_credential"` // 2
	PerPerson     int `yaml:"per_person"`     // 6
	PerMinute     int `yaml:"per_minute"`     // 120
}

// EvalAdminsOnly reports whether eval is for admins only (eval.access: admins).
func (c *Config) EvalAdminsOnly() bool { return c != nil && c.Eval.Access == "admins" }

// Pi configures the sample capability's models: Pi's agent directory, read
// by Geppetto's Pi provider (pkg/llm/gepp).
type Pi struct {
	AgentDir string            `yaml:"agent_dir"` // ~/.pi/agent (models, credentials, settings)
	Models   map[string]string `yaml:"models"`    // tier (quick, default, complex, and vision for calls with images) -> provider/model
	// LocalProviders lets the agent directory's providers use plain HTTP and
	// loopback or private-network addresses: a model server inside the
	// same cluster or on the same host. Off by default, because it also lets
	// whoever controls the agent directory point slop at internal services.
	LocalProviders bool `yaml:"local_providers"`
}

// Load reads a YAML file (optional) and applies defaults.
func Load(path string) (*Config, error) {
	c := &Config{}
	if path != "" {
		b, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		if err := yaml.Unmarshal(b, c); err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
	}
	c.Defaults()
	switch r := c.Actors.Runtime; r {
	case "engine":
	case "direct":
		return nil, fmt.Errorf("%s: actors.runtime: direct was removed (SLOP3-021): use engine, or leave it unset", path)
	default:
		return nil, fmt.Errorf("%s: actors.runtime is %q: the only runtime is engine", path, r)
	}
	if err := c.Eval.check(); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return c, nil
}

// Defaults fills in what is missing, for a local development setup on
// *.localhost, which browsers and curl resolve to the loopback address.
func (c *Config) Defaults() {
	if c.Listen == "" {
		c.Listen = "127.0.0.1:18300"
	}
	if c.Data == "" {
		c.Data = "data"
	}
	port := ""
	if i := strings.LastIndex(c.Listen, ":"); i >= 0 {
		port = c.Listen[i:]
	}
	if c.Hosts.Main == "" {
		c.Hosts.Main = "slop.localhost" + port
	}
	if len(c.Hosts.Live) == 0 {
		c.Hosts.Live = []string{"apps.localhost" + port}
	}
	if len(c.Hosts.Static) == 0 {
		c.Hosts.Static = []string{"site.localhost" + port}
	}
	if c.Hosts.Sandbox == "" {
		c.Hosts.Sandbox = "sbx.localhost" + port
	}
	if c.Scheme == "" {
		c.Scheme = "http"
	}
	if c.Signup == "" {
		c.Signup = "open"
	}
	if c.Actors.Runtime == "" {
		c.Actors.Runtime = "engine"
	}
	if c.Eval.Access == "" {
		c.Eval.Access = "everyone"
	}
	e := &c.Eval
	for _, f := range []struct {
		v *int
		d int
	}{{&e.Workers, 4}, {&e.MemoryMB, 256}, {&e.TimeoutS, 60}, {&e.MaxCalls, 1000},
		{&e.Slots.PerCredential, 2}, {&e.Slots.PerPerson, 6}, {&e.Slots.PerMinute, 120}} {
		if *f.v == 0 {
			*f.v = f.d
		}
	}
	if e.Idle == nil {
		idle := 1
		e.Idle = &idle
	}
}

// check refuses eval settings that cannot work.
func (e Eval) check() error {
	switch {
	case e.Access != "everyone" && e.Access != "admins":
		return fmt.Errorf("eval.access is %q: use everyone or admins", e.Access)
	case e.Workers < 1 || e.Workers > 256:
		return fmt.Errorf("eval.workers is %d: use 1 to 256", e.Workers)
	case *e.Idle < 0 || *e.Idle > e.Workers:
		return fmt.Errorf("eval.idle is %d: use 0 to eval.workers (%d)", *e.Idle, e.Workers)
	case e.MemoryMB < 32:
		return fmt.Errorf("eval.memory_mb is %d: use at least 32", e.MemoryMB)
	case e.TimeoutS < 1 || e.TimeoutS > 3600:
		return fmt.Errorf("eval.timeout_s is %d: use 1 to 3600", e.TimeoutS)
	case e.MaxCalls < 1:
		return fmt.Errorf("eval.max_calls is %d: use at least 1", e.MaxCalls)
	case e.Slots.PerCredential < 1 || e.Slots.PerPerson < 1 || e.Slots.PerMinute < 1:
		return fmt.Errorf("eval.slots: per_credential, per_person and per_minute must be at least 1")
	}
	return nil
}

// SignupOpen reports whether new users become members.
func (c *Config) SignupOpen() bool { return c.Signup != "approval" }

// MainURL is the main host's origin.
func (c *Config) MainURL() string { return c.Scheme + "://" + c.Hosts.Main }

// Origin is the origin of any host.
func (c *Config) Origin(host string) string { return c.Scheme + "://" + host }

// HostKind classifies a Host header: main, live, static, sandbox or "".
func (c *Config) HostKind(host string) string {
	h := strings.ToLower(host)
	switch {
	case h == strings.ToLower(c.Hosts.Main):
		return "main"
	case contains(c.Hosts.Live, h):
		return "live"
	case contains(c.Hosts.Static, h):
		return "static"
	case c.Hosts.Sandbox != "" && strings.HasSuffix(h, "."+strings.ToLower(c.Hosts.Sandbox)):
		return "sandbox"
	}
	return ""
}

// SecureCookies reports whether cookies get Secure and the __Host- prefix.
func (c *Config) SecureCookies() bool { return c.Scheme == "https" }

func contains(list []string, h string) bool {
	for _, x := range list {
		if strings.EqualFold(x, h) {
			return true
		}
	}
	return false
}

// Key returns the server's HMAC key: the secret key file's bytes, or a key
// generated once into <data>/secret.key.
func (c *Config) Key() ([]byte, error) {
	path := c.SecretKey
	if path == "" {
		path = filepath.Join(c.Data, "secret.key")
	}
	if b, err := os.ReadFile(path); err == nil && len(bytes.TrimSpace(b)) >= 16 {
		return bytes.TrimSpace(b), nil
	} else if c.SecretKey != "" {
		return nil, fmt.Errorf("secret key file %s: missing or shorter than 16 bytes", path)
	}
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	key := []byte(hex.EncodeToString(b))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	return key, os.WriteFile(path, key, 0o600)
}
