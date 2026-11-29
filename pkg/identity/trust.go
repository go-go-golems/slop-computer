package identity

// Trust delegates (SLOP3-028 §10.5 root switch #4, O6). An admin's trust in
// an app for a Go module (app.trust) is a delegate: held by the app (holder
// app, holder_ref the app store's id), its subject the admin, its limits
// read effects with admin power at most admin, its module column the
// module it is for and module_config the admin's configuration of it. It
// is the module's gate and configuration, and, with nobody behind an
// event (an alarm, a reactor), the authority the app's actor acts with
// through a trusted module (UseTrust): the trusting admin's, read-only. It
// is current while it is not revoked and its subject is still an admin,
// which is what a trust row's "current" meant (SLOP3-007).

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// TrustLimits are a trust delegate's limits: what a trusted module could
// do with nobody behind the event before trust delegates (read, as an
// admin), on any store, never delegating, for as long as it stands.
var TrustLimits = access.Limits{MaxLevel: rt.LevelAdmin, Effects: access.EffectRead, Admin: true, Budget: -1}

// ModuleTrust is an app's trust delegate for one module, as app.modules
// lists it.
type ModuleTrust struct {
	Delegate  string `json:"delegate"` // its id
	App       string `json:"app"`
	Module    string `json:"module"`
	Config    string `json:"config"` // JSON; the caller validated it against the module (SLOP3-012)
	GrantedBy string `json:"grantedBy"`
	GrantedAt int64  `json:"grantedAt"`
	// Current: not revoked, and the admin who trusted it is still an admin
	// (or it is the system's).
	Current bool `json:"current"`
}

// ErrNotTrusted is UseTrust's refusal: no current trust delegate.
var ErrNotTrusted = errors.New("not trusted")

// trustCols reads a live trust delegate with whether its subject is still
// an admin (or the system).
const trustCols = `d.id, d.holder_ref, d.module, coalesce(d.module_config, '{}'), d.subject, d.created_at,
	(d.subject = 'system' OR coalesce(p.role, '') = 'admin')`

const trustFrom = ` FROM delegates d LEFT JOIN people p ON p.id = d.subject
	WHERE d.holder_kind = 'app' AND d.module IS NOT NULL AND d.revoked_at IS NULL`

func scanTrust(row interface{ Scan(...any) error }) (ModuleTrust, error) {
	var m ModuleTrust
	err := row.Scan(&m.Delegate, &m.App, &m.Module, &m.Config, &m.GrantedBy, &m.GrantedAt, &m.Current)
	if errors.Is(err, sql.ErrNoRows) {
		return m, sysdb.ErrNotFound
	}
	return m, err
}

// Trust makes by's trust delegate for app and module with a configuration
// (JSON, "{}" for none), revoking the app's earlier one for the module.
// Only a platform admin trusts (the verb's floor says so too).
func (d *Accounts) Trust(ctx context.Context, by access.Principal, app, module, config string) (ModuleTrust, error) {
	person := by.Subject().Person
	if by.Subject().Kind != access.SubjectPerson || person == nil || !by.IsAdmin() {
		return ModuleTrust{}, refuse("permission_denied", "only a platform admin trusts an app")
	}
	if app == "" || module == "" {
		return ModuleTrust{}, refuse("invalid_argument", "an app and a module")
	}
	if config == "" {
		config = "{}"
	}
	id := ids.New("dlg_", 12)
	err := d.Tx(ctx, func(tx *sql.Tx) error {
		now := d.NowMs()
		before := ""
		_ = tx.QueryRowContext(ctx, `SELECT coalesce(module_config, '{}') FROM delegates WHERE holder_kind = 'app' AND holder_ref = ? AND module = ? AND revoked_at IS NULL`, app, module).Scan(&before)
		if _, err := tx.ExecContext(ctx, `UPDATE delegates SET revoked_at = ? WHERE holder_kind = 'app' AND holder_ref = ? AND module = ? AND revoked_at IS NULL`, now, app, module); err != nil {
			return err
		}
		l := TrustLimits
		if _, err := tx.ExecContext(ctx, `INSERT INTO delegates (id, subject, issued_by, holder_kind, holder_ref, name, max_level, effects,
			admin, can_delegate, budget, created_at, module, module_config) VALUES (?, ?, ?, 'app', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, person.ID, by.ID(), app, "trust "+app+" with "+module, l.MaxLevel.String(), string(l.Effects),
			l.Admin, l.CanDelegate, l.Budget, now, module, config); err != nil {
			return err
		}
		_, err := sysdb.Log(ctx, tx, now, by.ID(), by.ViaLabel(), "trust "+app+" with "+module,
			sysdb.Change{Kind: "module", Key: app + " " + module, Op: "set", Before: before, After: config},
			sysdb.Change{Kind: "delegate", Key: id, Op: "create", After: describe(l, "") + ", held by app " + app + " for " + module})
		return err
	})
	if err != nil {
		return ModuleTrust{}, err
	}
	m, _ := d.ModuleTrust(ctx, app, module)
	return m, nil
}

// Untrust revokes an app's trust delegate for a module (ErrNotFound when
// there is none).
func (d *Accounts) Untrust(ctx context.Context, by access.Principal, app, module string) error {
	return d.Tx(ctx, func(tx *sql.Tx) error {
		var id, before string
		err := tx.QueryRowContext(ctx, `SELECT id, coalesce(module_config, '{}') FROM delegates WHERE holder_kind = 'app' AND holder_ref = ? AND module = ? AND revoked_at IS NULL`, app, module).Scan(&id, &before)
		if errors.Is(err, sql.ErrNoRows) {
			return sysdb.ErrNotFound
		}
		if err != nil {
			return err
		}
		now := d.NowMs()
		if _, err := tx.ExecContext(ctx, `UPDATE delegates SET revoked_at = ? WHERE id = ?`, now, id); err != nil {
			return err
		}
		_, err = sysdb.Log(ctx, tx, now, by.ID(), by.ViaLabel(), "untrust "+app+" with "+module,
			sysdb.Change{Kind: "module", Key: app + " " + module, Op: "remove", Before: before},
			sysdb.Change{Kind: "delegate", Key: id, Op: "revoke"})
		return err
	})
}

// ModuleTrust is an app's live trust delegate for a module, current or
// not (a lapsed one of a module that is on by default still restricts it).
func (d *Accounts) ModuleTrust(ctx context.Context, app, module string) (ModuleTrust, bool) {
	m, err := scanTrust(d.QueryRowContext(ctx, `SELECT `+trustCols+trustFrom+` AND d.holder_ref = ? AND d.module = ?`, app, module))
	return m, err == nil
}

// Trusted reports whether an app holds a current trust delegate for a
// module.
func (d *Accounts) Trusted(ctx context.Context, app, module string) bool {
	m, ok := d.ModuleTrust(ctx, app, module)
	return ok && m.Current
}

// AppModules lists live trust delegates, of one app or (app "") of all.
func (d *Accounts) AppModules(ctx context.Context, app string) ([]ModuleTrust, error) {
	rows, err := d.QueryContext(ctx, `SELECT `+trustCols+trustFrom+` AND (? = '' OR d.holder_ref = ?) ORDER BY d.holder_ref, d.module`, app, app)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []ModuleTrust{}
	for rows.Next() {
		m, err := scanTrust(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// UseTrust is the principal self, a store acting as itself (the actor
// runtime's Self) whose app is app, acts with through module: the
// trusting admin as subject, the trust delegate as credential and chain,
// self as its cause. It is a root (§10.5: a credential held by an app), so
// it is made here, with the credentials minter. It is ErrNotTrusted
// unless the app holds a current trust delegate for the module (not
// revoked, its subject a person who is still an admin). The principal
// has self's door.
func (d *Accounts) UseTrust(ctx context.Context, self access.Principal, app, module string) (access.Principal, error) {
	if self.Kind() != access.SubjectStore || self.Cred().Kind != access.CredStore || len(self.Chain()) > 0 || app == "" {
		return access.Principal{}, fmt.Errorf("%w: only a store acting as itself uses its app's trust", ErrNotTrusted)
	}
	m, ok := d.ModuleTrust(ctx, app, module)
	if !ok || !m.Current {
		return access.Principal{}, fmt.Errorf("%w: %s is not trusted with %s", ErrNotTrusted, app, module)
	}
	r, err := d.Delegate(ctx, m.Delegate)
	if err != nil {
		return access.Principal{}, err
	}
	person, err := d.Person(ctx, r.Subject)
	if err != nil || person.Role != sysdb.RoleAdmin || !r.Live(d.NowMs()) {
		return access.Principal{}, fmt.Errorf("%w: %s's trust in %s has lapsed", ErrNotTrusted, app, module)
	}
	subj := access.PersonSubject(person)
	dl, err := d.mint.Delegate(r.record(subj))
	if err != nil {
		return access.Principal{}, err
	}
	p, err := d.mint.Root(subj, access.Cred{Kind: access.CredDelegate, Delegate: r.ID}, []access.Delegate{dl}, self.ID())
	if err != nil {
		return access.Principal{}, err
	}
	return p.Via(self.Door()), nil
}
