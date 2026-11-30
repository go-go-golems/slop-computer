package identity

import (
	"context"
	"database/sql"
	"errors"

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
		return d.Anonymous(), nil, nil
	}
	sess, err := d.SessionBySecret(ctx, c.Cookie, c.Host)
	if err != nil {
		return d.Anonymous(), nil, nil
	}
	person, err := d.Person(ctx, sess.Person)
	if err != nil || person.Role == sysdb.RoleDisabled {
		return d.Anonymous(), nil, nil
	}
	p, err := d.session(person, sess.ID)
	if err != nil {
		return access.Principal{}, nil, err
	}
	return p, &sess, nil
}

// Anonymous is a visitor who presented no credential (what @guest is
// given): a root of the credentials minter, unlike the zero principal,
// which is nobody.
func (d *Accounts) Anonymous() access.Principal {
	p, err := d.mint.Root(access.Subject{}, access.Cred{}, nil, "")
	if err != nil {
		panic("identity: " + err.Error()) // only a zero minter refuses this
	}
	return p
}

// session is person in a browser, by the session row id.
func (d *Accounts) session(person sysdb.Person, id string) (access.Principal, error) {
	return d.mint.Root(access.PersonSubject(person), access.Cred{Kind: access.CredSession, SessionID: id}, nil, "")
}

// Resume is the principal ref refers to, loaded again from the rows it
// names (SLOP3-028 §10.4): a page view keeps a ref and resumes it on every
// call. A session must still be live and the person's; a delegate's chain
// must be the same links, all still live; the person must exist and not
// be disabled. Otherwise it is ErrUnauthenticated: the credential ended
// (signed out, revoked, expired). Nothing can widen, since the limits come
// from the rows. A ref of nobody is nobody. The principal has no door.
func (d *Accounts) Resume(ctx context.Context, ref access.Ref) (access.Principal, error) {
	if !ref.Valid() {
		return access.Principal{}, ErrUnauthenticated
	}
	switch ref.Kind() {
	case access.CredNone:
		if ref.ID() == "" {
			return d.Anonymous(), nil
		}
	case access.CredSession:
		var person string
		err := d.QueryRowContext(ctx, `SELECT person FROM sessions WHERE id_hash = ? AND expires_at > ?`, ref.SessionID(), d.NowMs()).Scan(&person)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && person != ref.ID()) {
			return access.Principal{}, ErrUnauthenticated
		}
		if err != nil {
			return access.Principal{}, err
		}
		pp, err := d.Person(ctx, person)
		if errors.Is(err, sysdb.ErrNotFound) || (err == nil && pp.Role == sysdb.RoleDisabled) {
			return access.Principal{}, ErrUnauthenticated
		}
		if err != nil {
			return access.Principal{}, err
		}
		return d.session(pp, ref.SessionID())
	case access.CredDelegate:
		ids := ref.Chain()
		if len(ids) == 0 {
			break
		}
		last, err := d.Delegate(ctx, ids[len(ids)-1])
		if errors.Is(err, sysdb.ErrNotFound) {
			return access.Principal{}, ErrUnauthenticated
		}
		if err != nil {
			return access.Principal{}, err
		}
		p, err := d.chainOf(ctx, last)
		if err != nil {
			return access.Principal{}, err
		}
		chain := p.Chain()
		if p.ID() != ref.ID() || len(chain) != len(ids) {
			return access.Principal{}, ErrUnauthenticated
		}
		for i, l := range chain {
			if l.ID() != ids[i] {
				return access.Principal{}, ErrUnauthenticated
			}
		}
		return p, nil
	}
	return access.Principal{}, ErrUnauthenticated
}
