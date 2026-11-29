// Package web is the HTTP plumbing every door shares (SLOP3-010 PR 3):
// who a request is on the main host (identity.Authenticate through the
// http door), the person an id acts as, cookies, the client's address,
// server-sent events, safe redirects and secret files. A door imports this
// package and nothing of another door.
package web

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/config"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Sessions resolves requests to principals.
type Sessions struct {
	Cfg    *config.Config
	People *identity.Accounts
}

// CookieName is the main host's session cookie name.
func (w *Sessions) CookieName() string {
	if w.Cfg.SecureCookies() {
		return "__Host-slop_session"
	}
	return "slop_session"
}

// SetCookie sets an HttpOnly cookie on the whole host.
func (w *Sessions) SetCookie(rw http.ResponseWriter, name, value string, maxAge int, sameSite http.SameSite) {
	http.SetCookie(rw, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: maxAge, HttpOnly: true,
		Secure: w.Cfg.SecureCookies(), SameSite: sameSite})
}

// Presented is what r presents to a door that reads a bearer secret
// (bearer) and the session cookie named cookie ("" reads none), for
// identity.Authenticate.
func Presented(r *http.Request, bearer bool, cookie string) identity.Presented {
	c := identity.Presented{Host: r.Host}
	if h := r.Header.Get("Authorization"); bearer && strings.HasPrefix(h, "Bearer ") {
		c.HasBearer, c.Bearer = true, strings.TrimPrefix(h, "Bearer ")
	}
	if cookie != "" {
		if k, err := r.Cookie(cookie); err == nil {
			c.Cookie = k.Value
		}
	}
	return c
}

// Principal is the caller on the main host (identity.Authenticate of a
// bearer secret, else the main host's session cookie) through the door
// http: the zero principal for nobody, the session for CSRF checks, and an
// error for a bearer secret that does not authenticate.
func (w *Sessions) Principal(r *http.Request) (access.Principal, *identity.Session, error) {
	p, sess, err := w.People.Authenticate(r.Context(), Presented(r, true, w.CookieName()))
	if err != nil {
		return access.Principal{}, nil, err
	}
	return p.Via("http"), sess, nil
}

// PersonAs is the principal person id acts as through door, or false when
// the person is gone or their account is disabled. Views, previews and
// apps acting for their payer turn a stored person id into someone who
// acts here (until views keep their credential, SLOP3-028 phase 4), so a
// disabled account is refused as identity.Authenticate refuses it.
func (w *Sessions) PersonAs(ctx context.Context, id, door string) (access.Principal, bool) {
	p, err := w.People.Person(ctx, id)
	if err != nil || p.Role == sysdb.RoleDisabled {
		return access.Principal{}, false
	}
	return access.PersonPrincipal(p, door), true
}

// ClientIP is the caller's address (X-Forwarded-For only behind a trusted
// proxy).
func (w *Sessions) ClientIP(r *http.Request) string {
	if w.Cfg.TrustProxy {
		if f := r.Header.Get("X-Forwarded-For"); f != "" {
			return strings.TrimSpace(strings.Split(f, ",")[0])
		}
	}
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}

// WriteSSE writes one server-sent event.
func WriteSSE(w http.ResponseWriter, typ string, data any) error {
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", typ, raw)
	return err
}

// SafeReturn keeps redirects on this host.
func SafeReturn(p string) string {
	if p == "" || !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") || strings.Contains(p, "\\") {
		return "/"
	}
	return p
}

// ReadSecret reads a secret file (trimmed; empty is an error).
func ReadSecret(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	v := strings.TrimSpace(string(b))
	if v == "" {
		return "", fmt.Errorf("%s is empty", path)
	}
	return v, nil
}
