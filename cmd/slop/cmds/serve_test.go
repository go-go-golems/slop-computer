package cmds

import (
	"context"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/config"
)

// freeAddr is a loopback address with a port nothing listens on now.
func freeAddr(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := ln.Addr().String()
	_ = ln.Close()
	return addr
}

func localConfig(t *testing.T, listen string) *config.Config {
	t.Helper()
	cfg := &config.Config{Local: true, Data: t.TempDir(), Listen: listen, AdminEmails: []string{"admin@example.com"}}
	cfg.Defaults()
	return cfg
}

// SLOP3-037: --pidfile holds the server's own PID once the port is bound,
// a second server that cannot bind leaves it alone, and a shutdown removes it.
func TestServePidfile(t *testing.T) {
	addr := freeAddr(t)
	pidfile := filepath.Join(t.TempDir(), "server.pid")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- runServer(ctx, localConfig(t, addr), pidfile) }()

	deadline := time.Now().Add(60 * time.Second)
	for {
		if b, err := os.ReadFile(pidfile); err == nil && len(b) > 0 {
			if got := strings.TrimSpace(string(b)); got != strconv.Itoa(os.Getpid()) {
				t.Fatalf("pidfile = %q, want this process's PID %d", got, os.Getpid())
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("no pidfile after 60 s")
		}
		time.Sleep(50 * time.Millisecond)
	}
	// The file means the port is bound: a request connects at once.
	if resp, err := http.Get("http://" + addr + "/"); err != nil {
		t.Fatalf("the pidfile exists but the port does not answer: %v", err)
	} else {
		_ = resp.Body.Close()
	}

	// A second server on the same port fails to bind and does not touch the file.
	if err := os.WriteFile(pidfile, []byte("first\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := runServer(context.Background(), localConfig(t, addr), pidfile); err == nil || !strings.Contains(err.Error(), "address already in use") {
		t.Fatalf("second server on %s: %v, want address already in use", addr, err)
	}
	if b, err := os.ReadFile(pidfile); err != nil || string(b) != "first\n" {
		t.Fatalf("after the second server: %q, %v; want the first server's file untouched", b, err)
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("server: %v", err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("the server did not stop within 30 s")
	}
	if _, err := os.Stat(pidfile); !os.IsNotExist(err) {
		t.Fatalf("pidfile after shutdown: %v, want it removed", err)
	}
}
