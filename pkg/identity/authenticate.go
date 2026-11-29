package identity

import (
	"context"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Presented is what a request presented, as a door reads it (pkg/doors/web
// Presented reads an *http.Request: identity knows nothing of HTTP). Which
// credentials a door reads is the door's: the main host a bearer secret
// and its session cookie, a live host's pages their site cookie only, an
// API mount a bearer secret only.
type Presented struct {
	Host      string // the request's host: a session is valid on one host
	HasBearer bool   // an Authorization: Bearer header was read
	Bearer    string // its secret
	Cookie    string // the host's session cookie's value ("" for none)
}

// Authenticate is the one function that turns a request into a principal
// (SLOP3-028 §9.1). A bearer secret is its delegate's chain; a bad one is
// ErrUnauthenticated, never a fall-back to the cookie. A cookie is its
// session (bound to the request's host) and the person themselves; a
// stale cookie, or one whose person is gone or disabled, is nobody, as is
// a request with neither. The principal has no door: the door adds it.
// The session is returned for CSRF checks and guest renewal.
func (d *Accounts) Authenticate(ctx context.Context, c Presented) (access.Principal, *Session, error) {
	if c.HasBearer {
		p, err := d.bearer(ctx, c.Bearer)
		return p, nil, err
	}
	if c.Cookie == "" {
		return access.Principal{}, nil, nil
	}
	sess, err := d.SessionBySecret(ctx, c.Cookie, c.Host)
	if err != nil {
		return access.Principal{}, nil, nil
	}
	person, err := d.Person(ctx, sess.Person)
	if err != nil || person.Role == sysdb.RoleDisabled {
		return access.Principal{}, nil, nil
	}
	p := access.PersonPrincipal(person, "")
	p.Cred.SessionID = sess.ID
	return p, &sess, nil
}
