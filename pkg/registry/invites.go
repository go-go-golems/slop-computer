package registry

// Invitations (SLOP3-028 §9.6, SLOP3-007's share links): a secret URL that
// gives whoever opens it a level on one store. Opening it writes a grant
// via the invite, issued by the invite's issuer, so the grant counts only
// while the invite stands and its issuer still holds the level (access's
// deadGrant). A share link is an invite without an email or a bound on
// its uses.

import (
	"context"
	"database/sql"
	"errors"
	"strconv"

	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// InviteSpec is what CreateInvite makes.
type InviteSpec struct {
	Store     string
	Level     string // view or interact
	Email     string // recorded only
	ExpiresAt int64  // ms; 0: never
	MaxUses   int    // 0: no bound
}

// CreateInvite makes an invite issued by actor and returns it with its
// secret, which is shown once and kept only as a hash.
func (d *Registry) CreateInvite(ctx context.Context, actor, via string, spec InviteSpec) (sysdb.Invite, string, error) {
	if spec.Level != "view" && spec.Level != "interact" {
		return sysdb.Invite{}, "", errors.New("an invite gives view or interact")
	}
	if spec.MaxUses < 0 {
		return sysdb.Invite{}, "", errors.New("uses is a positive number (0: no bound)")
	}
	secret := ids.Secret("k_")
	inv := sysdb.Invite{ID: ids.New("inv_", 12), Store: spec.Store, Level: spec.Level, Issuer: actor, Email: spec.Email,
		MaxUses: spec.MaxUses, CreatedAt: d.NowMs(), ExpiresAt: spec.ExpiresAt}
	err := d.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `INSERT INTO invites (id, store, level, issuer, secret_hash, email, max_uses, created_at, expires_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			inv.ID, inv.Store, inv.Level, actor, ids.Hash(secret), sysdb.NullStr(spec.Email), positive(int64(spec.MaxUses)), inv.CreatedAt, positive(spec.ExpiresAt)); err != nil {
			return err
		}
		_, err := sysdb.Log(ctx, tx, inv.CreatedAt, actor, via, "invite "+inv.ID+" ("+inv.Level+") on "+inv.Store,
			sysdb.Change{Kind: "invite", Key: inv.ID, Op: "create", After: inv.Level})
		return err
	})
	return inv, secret, err
}

const inviteCols = `i.id, i.store, i.level, i.issuer, coalesce(i.email, ''), coalesce(i.max_uses, 0), i.used, i.created_at,
	coalesce(i.expires_at, 0), coalesce(i.revoked_at, 0),
	(SELECT count(*) FROM grants g WHERE g.store = i.store AND g.via = i.id)`

func scanInvite(row interface{ Scan(...any) error }) (sysdb.Invite, error) {
	var i sysdb.Invite
	err := row.Scan(&i.ID, &i.Store, &i.Level, &i.Issuer, &i.Email, &i.MaxUses, &i.Used, &i.CreatedAt, &i.ExpiresAt, &i.RevokedAt, &i.Uses)
	if errors.Is(err, sql.ErrNoRows) {
		return i, sysdb.ErrNotFound
	}
	return i, err
}

// Invites lists a store's invites, newest first.
func (d *Registry) Invites(ctx context.Context, store string) ([]sysdb.Invite, error) {
	rows, err := d.QueryContext(ctx, `SELECT `+inviteCols+` FROM invites i WHERE i.store = ? ORDER BY i.created_at DESC, i.id`, store)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []sysdb.Invite{}
	for rows.Next() {
		i, err := scanInvite(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, i)
	}
	return out, rows.Err()
}

// InviteByID returns one invite.
func (d *Registry) InviteByID(ctx context.Context, id string) (sysdb.Invite, error) {
	return scanInvite(d.QueryRowContext(ctx, `SELECT `+inviteCols+` FROM invites i WHERE i.id = ?`, id))
}

// RevokeInvite stops an invite and removes the grants made through it. It
// returns the store, whose open views need review.
func (d *Registry) RevokeInvite(ctx context.Context, actor, via, id string) (string, error) {
	var store string
	err := d.Tx(ctx, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx, `SELECT store FROM invites WHERE id = ?`, id).Scan(&store); errors.Is(err, sql.ErrNoRows) {
			return sysdb.ErrNotFound
		} else if err != nil {
			return err
		}
		now := d.NowMs()
		if _, err := tx.ExecContext(ctx, `UPDATE invites SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, now, id); err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, `DELETE FROM grants WHERE store = ? AND via = ?`, store, id)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		_, err = sysdb.Log(ctx, tx, now, actor, via, "revoked invite "+id+" on "+store, sysdb.Change{Kind: "invite", Key: id, Op: "revoke", Before: strconv.FormatInt(n, 10) + " grants"})
		return err
	})
	return store, err
}

// RedeemInvite gives subject the level of the invite whose secret this is,
// on store, unless they already hold as much there: have is their
// effective level (by ownership, role or any grant). It returns the
// invite id and whether a grant was written; a revoked, expired or used
// up invite is ErrNotFound. Only a written grant uses the invite up.
func (d *Registry) RedeemInvite(ctx context.Context, store, secret, subject, have string) (string, bool, error) {
	var id string
	wrote := false
	err := d.Tx(ctx, func(tx *sql.Tx) error {
		now := d.NowMs()
		var level, issuer string
		err := tx.QueryRowContext(ctx, `SELECT id, level, issuer FROM invites WHERE secret_hash = ? AND store = ? AND revoked_at IS NULL
			AND (expires_at IS NULL OR expires_at > ?) AND (max_uses IS NULL OR used < max_uses)`,
			ids.Hash(secret), store, now).Scan(&id, &level, &issuer)
		if errors.Is(err, sql.ErrNoRows) {
			return sysdb.ErrNotFound
		}
		if err != nil {
			return err
		}
		if sysdb.LevelRank[have] >= sysdb.LevelRank[level] {
			return nil // an invite never lowers, and adds nothing here
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO grants (store, subject, level, via, issuer, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (store, subject, via) DO UPDATE SET level = excluded.level, issuer = excluded.issuer, created_at = excluded.created_at`,
			store, subject, level, id, issuer, subject, now); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE invites SET used = used + 1 WHERE id = ?`, id); err != nil {
			return err
		}
		wrote = true
		_, err = sysdb.Log(ctx, tx, now, subject, "invite", "grant "+subject+" "+level+" on "+store+" by invite "+id,
			sysdb.Change{Kind: "grant", Key: store + " " + subject, Op: "set", After: level})
		return err
	})
	return id, wrote, err
}

// positive is a nullable column value: NULL for zero.
func positive(n int64) any {
	if n <= 0 {
		return nil
	}
	return n
}
