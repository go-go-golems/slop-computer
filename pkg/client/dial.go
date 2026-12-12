package client

import (
	"context"
	"net"
	"net/http"
	"strings"
	"time"
)

// IsLocalhost reports whether host is localhost or a name under it
// (RFC 6761). A slop server run locally answers on such names
// (slop.localhost, apps.localhost, s<label>.sbx.localhost), and not every
// resolver maps them to the loopback address: the macOS resolver, which Go
// uses, does not (SLOP-014).
func IsLocalhost(host string) bool {
	h := strings.ToLower(strings.TrimSuffix(host, "."))
	return h == "localhost" || strings.HasSuffix(h, ".localhost")
}

// DialContext dials like a net.Dialer, except that a localhost name is
// dialed on 127.0.0.1 without asking the resolver. The request keeps its
// Host header, so the server still routes by the name.
func DialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	if host, port, err := net.SplitHostPort(addr); err == nil && IsLocalhost(host) {
		addr = net.JoinHostPort("127.0.0.1", port)
	}
	return dialer.DialContext(ctx, network, addr)
}

var dialer = &net.Dialer{Timeout: 30 * time.Second, KeepAlive: 30 * time.Second}

// Transport is http.DefaultTransport's settings with DialContext: every
// HTTP client of the CLI uses it.
func Transport() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.DialContext = DialContext
	return t
}

// HTTPClient is an http.Client on Transport with the given timeout.
func HTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{Transport: Transport(), Timeout: timeout}
}
