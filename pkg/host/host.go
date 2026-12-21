// Package host assembles slop (SLOP3-010 PR 3): it builds the verb table,
// installs the commands, makes every door, and dispatches each request on
// its Host header to the main host (back office, sign-in, /api/v1, /mcp),
// live hosts, static hosts and sandbox origins. It is the one place besides
// cmd/ that imports pkg/commands.
package host

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/actor"
	"github.com/go-go-golems/slop-computer/pkg/billing"
	"github.com/go-go-golems/slop-computer/pkg/billing/stripe"
	"github.com/go-go-golems/slop-computer/pkg/commands"
	"github.com/go-go-golems/slop-computer/pkg/config"
	actorsdoor "github.com/go-go-golems/slop-computer/pkg/doors/actors"
	apidoor "github.com/go-go-golems/slop-computer/pkg/doors/api"
	authdoor "github.com/go-go-golems/slop-computer/pkg/doors/auth"
	billingdoor "github.com/go-go-golems/slop-computer/pkg/doors/billing"
	mcpdoor "github.com/go-go-golems/slop-computer/pkg/doors/mcp"
	officedoor "github.com/go-go-golems/slop-computer/pkg/doors/office"
	"github.com/go-go-golems/slop-computer/pkg/doors/pages"
	"github.com/go-go-golems/slop-computer/pkg/doors/web"
	"github.com/go-go-golems/slop-computer/pkg/httpx"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/jseval"
	"github.com/go-go-golems/slop-computer/pkg/kernel"
	"github.com/go-go-golems/slop-computer/pkg/llm"
	"github.com/go-go-golems/slop-computer/pkg/llm/gepp"
	"github.com/go-go-golems/slop-computer/pkg/policy"
	"github.com/go-go-golems/slop-computer/pkg/registry"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Server holds the doors and what they share.
type Server struct {
	Cfg *config.Config
	Sys *sysdb.DB
	// system.db's domains: the kernel's, or built over Sys without one.
	People   *identity.Accounts
	Registry *registry.Registry
	Ledger   *llm.Ledger
	Gov      *policy.Governance
	Book     *billing.Book
	Env      *commands.Env
	// Verbs is the table every door calls (the commands installed with Env).
	Verbs *verbs.Table
	// Pages is the page door (live, static and sandbox hosts).
	Pages *pages.Door
	// Host handlers for live, static and sandbox hosts (the page door's).
	Live, Static, Sandbox http.Handler

	main *http.ServeMux
	// web resolves requests to principals (pkg/doors/web).
	web *web.Sessions
	// auth is the sign-in door (pkg/doors/auth).
	auth *authdoor.Door
	// billingDoor is the subscription door (pkg/doors/billing).
	billingDoor *billingdoor.Door
	billing     *stripe.Service
}

// Build makes the server with everything the configuration enables.
func Build(ctx context.Context, cfg *config.Config, sys *sysdb.DB, env *commands.Env) (*Server, error) {
	s := New(cfg, sys, env)
	if err := s.auth.Setup(); err != nil {
		return nil, err
	}
	if err := s.setupBilling(); err != nil {
		return nil, err
	}
	if err := s.setupLLM(ctx); err != nil {
		return nil, err
	}
	return s, nil
}

// setupLLM starts the model backend the config names.
func (s *Server) setupLLM(ctx context.Context) error {
	if s.Env.A == nil {
		return nil
	}
	switch s.Cfg.LLM {
	case "":
		return nil
	case "fake":
		s.Env.A.SetLLM(&llm.Fake{})
	case "pi":
		agent := s.Cfg.Pi.AgentDir
		if agent == "" {
			home, _ := os.UserHomeDir()
			agent = filepath.Join(home, ".pi", "agent")
		}
		b, err := gepp.New(gepp.Config{AgentDir: agent, Tiers: s.Cfg.Pi.Models, LocalProviders: s.Cfg.Pi.LocalProviders})
		if err != nil {
			return fmt.Errorf("load Pi's models from %s: %w", agent, err)
		}
		if s.Cfg.Pi.LocalProviders {
			log.Printf("Pi providers may use plain HTTP and local networks (pi.local_providers)")
		}
		log.Printf("Pi models ready (Geppetto): %d", len(b.Models()))
		s.Env.A.SetLLM(b)
	default:
		return fmt.Errorf("unknown llm %q (pi or fake)", s.Cfg.LLM)
	}
	return nil
}

// Open makes what a server runs on over system.db: the kernel, the actor
// runtime and the commands' Env. It is where the server's roots come from
// (SLOP3-028 §10.5): the one call of access.NewMinters, whose credentials
// minter goes to identity (through the kernel), the apps minter to the
// actor runtime (Self) and the kernel's to the kernel. internal/archtest
// checks that nothing else calls it.
//
// It also makes the pool of eval's worker processes (SLOP3-029), which
// starts none until the server starts (ListenAndServe warms it) or a
// program runs; ListenAndServe closes it when it stops, and so must a
// caller that never serves.
func Open(cfg *config.Config, sys *sysdb.DB) (*commands.Env, error) {
	credentials, apps, kern := access.NewMinters()
	k, err := kernel.New(cfg, sys, credentials, kern)
	if err != nil {
		return nil, err
	}
	pool, err := evalPool(cfg)
	if err != nil {
		k.Close()
		return nil, err
	}
	return &commands.Env{Cfg: cfg, K: k, A: actor.New(k, apps), Eval: pool}, nil
}

// evalWorker is how the pool starts a worker: this binary's eval-worker
// (the tests' TestMain makes the test binary one).
var evalWorker = jseval.SelfCommand

// evalPool makes the eval worker pool for cfg.
func evalPool(cfg *config.Config) (*jseval.Pool, error) {
	cmd, err := evalWorker()
	if err != nil {
		return nil, fmt.Errorf("eval workers: %w", err)
	}
	e := cfg.Eval
	idle := 1
	if e.Idle != nil {
		idle = *e.Idle
	}
	return jseval.NewPool(jseval.Config{Command: cmd, Workers: e.Workers, Idle: idle, MemoryMB: e.MemoryMB,
		Timeout: time.Duration(e.TimeoutS) * time.Second, MaxCalls: e.MaxCalls,
		Slots: jseval.SlotLimits{PerCredential: e.Slots.PerCredential, PerPerson: e.Slots.PerPerson, PerMinute: e.Slots.PerMinute}})
}

// New builds a server.
func New(cfg *config.Config, sys *sysdb.DB, env *commands.Env) *Server {
	s := &Server{Cfg: cfg, Sys: sys, Env: env, main: http.NewServeMux(), Verbs: verbs.NewTable()}
	if env != nil && env.K != nil {
		s.People, s.Registry, s.Ledger, s.Gov, s.Book = env.K.People, env.K.Registry, env.K.Ledger, env.K.Gov, env.K.Book
	} else if sys != nil {
		credentials, _, _ := access.NewMinters() // no kernel, no actors: only people
		s.People, s.Registry, s.Ledger, s.Gov, s.Book = identity.NewAccounts(sys, credentials), registry.NewRegistry(sys), llm.NewLedger(sys), policy.NewGovernance(sys), billing.NewBook(sys)
	}
	s.web = &web.Sessions{Cfg: cfg, People: s.People}
	s.auth = &authdoor.Door{Cfg: cfg, Web: s.web, People: s.People}
	s.billingDoor = &billingdoor.Door{Cfg: cfg, Web: s.web, Book: s.Book}
	if env != nil {
		s.billingDoor.K = env.K
	}
	if env != nil {
		if env.Verbs == nil {
			commands.Install(verbs.NewTable(), env) // not verbs.Default: the CLI lists its commands there
		}
		s.Verbs = env.Verbs
	}
	s.auth.Verbs = s.Verbs
	if env != nil {
		s.auth.Confirm = env.Confirm
	}
	key, err := cfg.Key()
	if err != nil {
		log.Printf("server key: %v (using a temporary one: sandbox labels change on restart)", err)
		key = []byte(ids.Secret("key_"))
	}
	p := &pages.Door{Cfg: cfg, Sys: sys, People: s.People, Registry: s.Registry, Ledger: s.Ledger, Gov: s.Gov, Book: s.Book,
		Web: s.web, Verbs: s.Verbs, Key: key}
	if env != nil {
		p.K, p.A, p.Confirm = env.K, env.A, env.Confirm
	}
	s.Pages = pages.New(p)
	if env != nil && env.A != nil {
		env.A.Policy = func(app, capability, audience string) bool {
			return s.Gov.Policy(context.Background(), app, capability, audience)
		}
		env.A.Secret = func(ctx context.Context, app, name string) (string, error) { return s.Gov.Secret(ctx, key, app, name) }
		s.Pages.InstallActors(env.A)
		(&actorsdoor.Door{Web: s.web, People: s.People, Verbs: s.Verbs, Confirm: env.Confirm, Ledger: s.Ledger, Rooms: s.Pages.Rooms(),
			Embed: s.Pages.Embed, RenewEmbed: s.Pages.RenewEmbed, CloseEmbed: s.Pages.CloseEmbed}).Install(env.A)
	}
	s.mainRoutes(s.main)
	s.Static = http.HandlerFunc(s.Pages.ServeStatic)
	s.Live = http.HandlerFunc(s.Pages.ServeLive)
	s.Sandbox = http.HandlerFunc(s.Pages.ServeSandbox)
	return s
}

// ServeHTTP dispatches on the Host header.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch s.Cfg.HostKind(r.Host) {
	case "main":
		s.trustedDefaults(w)
		w.Header().Set("X-Frame-Options", "DENY")
		if s.appRouteOnMain(w, r) {
			return
		}
		s.main.ServeHTTP(w, r)
	case "live":
		s.trustedDefaults(w)
		serveOr(s.Live, w, r)
	case "static":
		serveOr(s.Static, w, r)
	case "sandbox":
		serveOr(s.Sandbox, w, r)
	default:
		// probes reach the pod's address, not a configured host
		switch r.URL.Path {
		case "/healthz":
			_, _ = w.Write([]byte("ok\n"))
			return
		case "/readyz":
			s.ready(w, r)
			return
		}
		http.Error(w, "unknown host "+r.Host, http.StatusMisdirectedRequest)
	}
}

// appRouteOnMain answers a program that sends events to an app's HTTP API on the
// control host, where no app routes are served (SLOP3-057: round 2's pantry posted to
// slop.localhost and logged "404 page not found"). The answer names the same path on
// the live host, where mounts are served. slop's own API (/api/v1/…) is not touched.
func (s *Server) appRouteOnMain(w http.ResponseWriter, r *http.Request) bool {
	p := r.URL.Path
	if r.Method != http.MethodPost || !strings.HasSuffix(p, "/api/events") || strings.HasPrefix(p, "/api/v1/") || len(s.Cfg.Hosts.Live) == 0 {
		return false
	}
	httpx.Fail(w, http.StatusNotFound, "not_found", fmt.Sprintf("%s is slop's control host and serves no app routes; an app's HTTP API is served on its mount: POST %s://%s%s (slop tap <store> endpoint prints the URL of each mount)", r.Host, s.Cfg.Scheme, s.Cfg.Hosts.Live[0], p))
	return true
}

// trustedDefaults are the headers every response on a trusted origin (the
// main and live hosts, which hold sessions) starts with, deny by default:
// not framed, no MIME sniffing, no full referrers, HTTPS remembered. A
// handler may replace the CSP with its own (the shell's, an actor page's,
// the sandbox CSP of store bytes).
func (s *Server) trustedDefaults(w http.ResponseWriter) {
	h := w.Header()
	h.Set("Content-Security-Policy", "frame-ancestors 'none'")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "same-origin")
	if s.Cfg.Scheme == "https" {
		h.Set("Strict-Transport-Security", "max-age=31536000")
	}
}

// ready answers whether the system database answers.
func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	if err := s.Sys.PingContext(r.Context()); err != nil {
		httpx.Fail(w, 503, "unavailable", err.Error())
		return
	}
	httpx.JSON(w, 200, map[string]any{"ok": true})
}

func serveOr(h http.Handler, w http.ResponseWriter, r *http.Request) {
	if h == nil {
		http.NotFound(w, r)
		return
	}
	h.ServeHTTP(w, r)
}

func (s *Server) mainRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok\n")) })
	m.HandleFunc("GET /readyz", s.ready)
	s.Pages.MainRoutes(m)
	m.HandleFunc("GET /favicon.ico", web.Favicon)
	m.HandleFunc("GET /favicon.svg", web.Favicon)
	s.auth.Routes(m)
	s.billingDoor.Routes(m)
	(&apidoor.Door{Web: s.web, People: s.People, Verbs: s.Verbs}).Routes(m)
	(&mcpdoor.Door{Cfg: s.Cfg, Web: s.web, People: s.People, Verbs: s.Verbs}).Routes(m)
	(&officedoor.Door{Cfg: s.Cfg}).Routes(m)
}

// ListenAndServe runs the server until ctx ends.
// Serve serves on ln, a listener the caller bound, until ctx ends.
// slop serve binds first so that it can write --pidfile once the port is
// bound (SLOP3-037).
func (s *Server) Serve(ctx context.Context, ln net.Listener) error {
	srv := &http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}
	if s.Env.Eval != nil {
		c := s.Env.Eval.Config()
		for _, w := range jseval.Warnings(c.Workers, c.MemoryMB) {
			log.Printf("warning: %s", w)
		}
		s.Env.Eval.Warm()
	}
	if s.Env.A != nil {
		s.Env.A.Start(ctx)
	}
	if s.billing != nil {
		go func() { _ = s.billing.Run(ctx) }()
	}
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-t.C:
				s.Pages.Tick(ctx, now)           // expired views; comps and subscription periods that ended
				s.auth.Tick(now)                 // the pairing exchange's idle buckets
				_, _ = s.Ledger.ExpireHolds(ctx) // model rounds whose outcome never arrived: charged in full
			}
		}
	}()
	// Guests unseen for 90 days go, once a day (and once at start).
	go func() {
		t := time.NewTicker(24 * time.Hour)
		defer t.Stop()
		for {
			if n, err := s.Env.K.SweepGuests(ctx, identity.GuestCutoff(time.Now())); err != nil {
				log.Printf("guest sweep: %v", err)
			} else if n > 0 {
				log.Printf("swept %d guests", n)
			}
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
	go func() {
		<-ctx.Done()
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(c)
		if s.Env.Eval != nil {
			s.Env.Eval.Close() // after the requests: their programs ended with them
		}
	}()
	err := srv.Serve(ln)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
