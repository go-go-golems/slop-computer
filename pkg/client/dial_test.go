package client

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestIsLocalhost(t *testing.T) {
	for host, want := range map[string]bool{
		"localhost":               true,
		"LOCALHOST.":              true,
		"slop.localhost":          true,
		"s0123abcd.sbx.localhost": true,
		"localhost.example.com":   false,
		"notlocalhost":            false,
		"slop.example.com":        false,
		"127.0.0.1":               false,
		"":                        false,
	} {
		if got := IsLocalhost(host); got != want {
			t.Errorf("IsLocalhost(%q) = %v, want %v", host, got, want)
		}
	}
}

// SLOP-014: the CLI reaches a server on a *.localhost name even where the
// system resolver does not map it (macOS), and the server still sees the
// name in Host.
func TestHTTPClientDialsLocalhostNamesOnLoopback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, r.Host)
	}))
	defer srv.Close()
	_, port, err := net.SplitHostPort(strings.TrimPrefix(srv.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"slop.localhost", "s0123.sbx.localhost"} {
		resp, err := HTTPClient(10 * time.Second).Get("http://" + name + ":" + port + "/")
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		b, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if got, want := string(b), name+":"+port; got != want {
			t.Fatalf("Host seen by the server = %q, want %q", got, want)
		}
	}
}
