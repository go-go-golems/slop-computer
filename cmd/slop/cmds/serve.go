package cmds

import (
	"context"
	"fmt"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/config"
	"github.com/go-go-golems/slop-computer/pkg/host"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

func serveCmd() *cobra.Command {
	var cfgPath, listen, data, llmBackend, pidfile string
	var local, test bool
	var admins []string
	cmd := &cobra.Command{
		Use:   "serve",
		Short: "Run the slop server",
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := config.Load(cfgPath)
			if err != nil {
				return err
			}
			if listen != "" {
				cfg.Listen = listen
				cfg.Hosts = config.Hosts{} // re-derive *.localhost hosts for the new port
				if cfgPath != "" {
					c2, _ := config.Load(cfgPath)
					cfg.Hosts = c2.Hosts
				}
			}
			if data != "" {
				cfg.Data = data
			}
			cfg.Local = cfg.Local || local
			cfg.Test = cfg.Test || test
			cfg.AdminEmails = append(cfg.AdminEmails, admins...)
			if llmBackend != "" {
				cfg.LLM = llmBackend
			}
			if cfg.Test && cfg.LLM == "" {
				cfg.LLM = "fake"
			}
			if cfg.DesktopMode() {
				// The launch secret is read once and removed from the
				// environment, so that the processes the server starts
				// (eval workers) never inherit it (SLOP-014).
				cfg.DesktopSecret = os.Getenv(config.DesktopSecretEnv)
				_ = os.Unsetenv(config.DesktopSecretEnv)
			}
			cfg.Defaults()
			return runServer(cmd.Context(), cfg, pidfile)
		},
	}
	cmd.Flags().StringVar(&cfgPath, "config", "", "slop.yaml")
	cmd.Flags().StringVar(&listen, "listen", "", "address to listen on (default 127.0.0.1:18300)")
	cmd.Flags().StringVar(&data, "data", "", "data directory (default ./data)")
	cmd.Flags().BoolVar(&local, "local", false, "local sign-in form instead of OIDC (development)")
	cmd.Flags().BoolVar(&test, "test", false, "test mode: the fake LLM unless --llm is given")
	cmd.Flags().StringArrayVar(&admins, "admin-email", nil, "an email that becomes admin when it signs in (repeatable)")
	cmd.Flags().StringVar(&pidfile, "pidfile", "", "write the server's PID to this file once the port is bound; removed when the server exits")
	cmd.Flags().StringVar(&llmBackend, "llm", "", "model backend for sample: pi (Pi's models through Geppetto, from ~/.pi/agent) or fake (default: off)")
	return cmd
}

// runServer runs the server until SIGINT or SIGTERM. With pidfile set, it
// writes the server's own PID there once the port is bound (the PID a shell
// gets from $! is go run's or a wrapper's, and killing it leaves the server
// running) and removes the file on exit. A second server that cannot bind
// never touches the first one's file (SLOP3-037).
func runServer(parent context.Context, cfg *config.Config, pidfile string) error {
	if parent == nil {
		parent = context.Background()
	}
	if err := cfg.CheckDesktop(); err != nil {
		return err
	}
	if cfg.DesktopMode() && !slices.ContainsFunc(cfg.AdminEmails, func(e string) bool { return strings.EqualFold(e, cfg.Desktop.OwnerEmail) }) {
		cfg.AdminEmails = append(cfg.AdminEmails, cfg.Desktop.OwnerEmail)
	}
	ctx, stop := signal.NotifyContext(parent, os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := os.MkdirAll(cfg.Data, 0o755); err != nil {
		return err
	}
	sys, err := sysdb.Open(ctx, filepath.Join(cfg.Data, "system.db"))
	if err != nil {
		return err
	}
	defer func() { _ = sys.Close() }()
	env, err := host.Open(cfg, sys)
	if err != nil {
		return err
	}
	defer env.K.Close()
	defer env.Eval.Close()
	srv, err := host.Build(ctx, cfg, sys, env)
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", cfg.Listen)
	if err != nil {
		return err
	}
	if pidfile != "" {
		if err := os.WriteFile(pidfile, []byte(strconv.Itoa(os.Getpid())+"\n"), 0o644); err != nil {
			_ = ln.Close()
			return err
		}
		defer func() { _ = os.Remove(pidfile) }()
	}
	fmt.Fprintf(os.Stderr, "slop serving on %s\n  main    %s\n  live    %v\n  static  %v\n  sandbox *.%s\n",
		cfg.Listen, cfg.MainURL(), cfg.Hosts.Live, cfg.Hosts.Static, cfg.Hosts.Sandbox)
	return srv.Serve(ctx, ln)
}
