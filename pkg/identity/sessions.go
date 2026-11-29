package identity

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Session is a browser session on one host.
type Session struct {
	ID        string // the row's key: the hash of the cookie's secret
	Person    string
	Host      string
	CSRF      string
	FromGuest string
	ExpiresAt int64
}

// SessionDays is the absolute lifetime of a signed-in session. A guest's
// session lasts GuestDays from the guest's last visit instead (SeeGuest).
const SessionDays = 30

const dayMs = 24 * int64(time.Hour/time.Millisecond)

// SeeGuest keeps an active guest: their session and their record (which
// the sweep deletes after GuestDays unseen) both run GuestDays from now. It
// writes at most once a day per session.
func (d *Accounts) SeeGuest(ctx context.Context, s Session) {
	now := d.NowMs()
	if now+GuestDays*dayMs-s.ExpiresAt < dayMs {
		return
	}
	_, _ = d.ExecContext(ctx, `UPDATE sessions SET expires_at = ? WHERE id_hash = ?`, now+GuestDays*dayMs, s.ID)
	_, _ = d.ExecContext(ctx, `UPDATE people SET last_seen_at = ? WHERE id = ?`, now, s.Person)
}

// CreateSession starts a session for person on host and returns its secret.
func (d *Accounts) CreateSession(ctx context.Context, person, host, fromGuest string) (string, Session, error) {
	return d.CreateSessionFor(ctx, person, host, fromGuest, SessionDays)
}

// CreateSessionFor starts a session that lasts days.
func (d *Accounts) CreateSessionFor(ctx context.Context, person, host, fromGuest string, days int) (string, Session, error) {
	secret := ids.Secret("ses_")
	now := d.NowMs()
	s := Session{ID: ids.Hash(secret), Person: person, Host: host, CSRF: ids.New("", 16), FromGuest: fromGuest,
		ExpiresAt: now + int64(days)*dayMs}
	_, err := d.ExecContext(ctx, `INSERT INTO sessions (id_hash, person, host, csrf, from_guest, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		ids.Hash(secret), person, host, s.CSRF, sysdb.NullStr(fromGuest), now, s.ExpiresAt)
	return secret, s, err
}

// SessionBySecret returns a live session for a cookie value on host.
func (d *Accounts) SessionBySecret(ctx context.Context, secret, host string) (Session, error) {
	s := Session{ID: ids.Hash(secret)}
	var from sql.NullString
	err := d.QueryRowContext(ctx, `SELECT person, host, csrf, from_guest, expires_at FROM sessions WHERE id_hash = ? AND expires_at > ?`,
		s.ID, d.NowMs()).Scan(&s.Person, &s.Host, &s.CSRF, &from, &s.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return s, sysdb.ErrNotFound
	}
	if err != nil {
		return s, err
	}
	if !strings.EqualFold(s.Host, host) {
		return s, sysdb.ErrNotFound
	}
	s.FromGuest = from.String
	return s, nil
}

// SetSessionIDToken keeps an OIDC sign-in's ID token with its session, for
// logout at the identity provider.
func (d *Accounts) SetSessionIDToken(ctx context.Context, secret, idToken string) error {
	_, err := d.ExecContext(ctx, `UPDATE sessions SET id_token = ? WHERE id_hash = ?`, sysdb.NullStr(idToken), ids.Hash(secret))
	return err
}

// SessionIDToken is the ID token kept with a session, or "".
func (d *Accounts) SessionIDToken(ctx context.Context, secret string) string {
	var tok sql.NullString
	_ = d.QueryRowContext(ctx, `SELECT id_token FROM sessions WHERE id_hash = ?`, ids.Hash(secret)).Scan(&tok)
	return tok.String
}

// DeleteSession ends a session.
func (d *Accounts) DeleteSession(ctx context.Context, secret string) error {
	_, err := d.ExecContext(ctx, `DELETE FROM sessions WHERE id_hash = ?`, ids.Hash(secret))
	return err
}
