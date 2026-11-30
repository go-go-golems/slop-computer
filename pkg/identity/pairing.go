package identity

// Pairing (SLOP3-028 §9.5): a delegate held by a short code until an agent
// exchanges the code, once, for a bearer secret. The code is typed by a
// person, so it is short (ids.UserCode: eight letters and digits); it is
// stored hashed, works for PairMinutes, and the exchange is rate-limited
// by the door that offers it.

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// ErrPairing is a code that does not pair: unknown, already exchanged,
// expired, or its delegate (or one above it) ended. The four are one
// answer, so a guess learns nothing.
var ErrPairing = &MintError{Code: "not_found", Message: "that pairing code is unknown, already used or expired"}

// PairCode is a typed code as ids.UserCode writes it: upper case, without
// spaces, with its dash after the fourth character.
func PairCode(typed string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(typed) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	s := b.String()
	if len(s) == 8 {
		return s[:4] + "-" + s[4:]
	}
	return s
}

// Pair exchanges a pairing code for a bearer secret, once: the delegate
// keeps its id, limits and claims, and is held by the new secret from now
// on (holder bearer); the code no longer works. It returns the secret,
// shown once, and the delegate.
func (d *Accounts) Pair(ctx context.Context, code string) (string, DelegateRow, error) {
	hash := ids.Hash(PairCode(code))
	row, err := scanDelegate(d.QueryRowContext(ctx, `SELECT `+delegateCols+` FROM delegates WHERE holder_kind = 'pairing' AND holder_ref = ?`, hash))
	if errors.Is(err, sysdb.ErrNotFound) {
		return "", DelegateRow{}, ErrPairing
	}
	if err != nil {
		return "", DelegateRow{}, err
	}
	now := d.NowMs()
	if row.PairExpiresAt == nil || now >= *row.PairExpiresAt || !row.Live(now) {
		return "", DelegateRow{}, ErrPairing
	}
	// Its chain must still authenticate (every link live, the person
	// there and not disabled): otherwise the secret would act as nobody.
	if _, err := d.chainOf(ctx, row); err != nil {
		return "", DelegateRow{}, ErrPairing
	}
	secret := ids.Secret("slp_")
	err = d.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `UPDATE delegates SET holder_kind = 'bearer', holder_ref = ?, pair_expires_at = NULL
			WHERE id = ? AND holder_kind = 'pairing' AND holder_ref = ?`, ids.Hash(secret), row.ID, hash)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrPairing // exchanged by a concurrent request
		}
		_, err = sysdb.Log(ctx, tx, now, row.Subject, "pair", "delegate "+row.ID+" ("+row.Name+") paired",
			sysdb.Change{Kind: "delegate", Key: row.ID, Op: "pair"})
		return err
	})
	if err != nil {
		return "", DelegateRow{}, err
	}
	row, err = d.Delegate(ctx, row.ID)
	return secret, row, err
}

// NewPairCode gives a pairing delegate whose code was not exchanged yet a
// fresh code, for another PairMinutes (round g-1 P-11: codes for an agent
// started later expired, and there was no way back but a new delegate).
// The old code stops working. Only who could have made it asks: a session
// of its person, or a delegate above it in its chain that may make
// delegates; never the agent holding a sibling, and never an admin for
// someone else (the code would let them act as that person).
func (d *Accounts) NewPairCode(ctx context.Context, by access.Principal, id string) (DelegateRow, string, error) {
	row, err := d.Delegate(ctx, id)
	if errors.Is(err, sysdb.ErrNotFound) {
		return DelegateRow{}, "", refuse("not_found", "no delegate %s", id)
	}
	if err != nil {
		return DelegateRow{}, "", err
	}
	if row.Subject != by.ID() {
		return DelegateRow{}, "", refuse("permission_denied", "that delegate is not yours")
	}
	now := d.NowMs()
	if !row.Live(now) {
		return DelegateRow{}, "", refuse("invalid_argument", "%s has ended (revoked or expired): make a new one with slop delegate pair", id)
	}
	if row.Holder != string(access.HolderPairing) {
		return DelegateRow{}, "", refuse("invalid_argument", "%s is not waiting for a code: its agent already exchanged it (holder %s); slop delegate rm %s, then slop delegate pair again", id, row.Holder, id)
	}
	chain, err := d.chainOf(ctx, row)
	if err != nil {
		return DelegateRow{}, "", refuse("invalid_argument", "%s's chain has ended: make a new one with slop delegate pair", id)
	}
	switch by.Cred().Kind {
	case access.CredSession:
	case access.CredDelegate:
		above := false
		links := chain.Chain()
		for _, l := range links[:len(links)-1] {
			if l.ID() == by.Cred().Delegate {
				above = true
			}
		}
		if !above || !by.Limits().CanDelegate {
			return DelegateRow{}, "", refuse("permission_denied", "a new code for %s comes from a session of its person or from a delegate above it that can make delegates", id)
		}
	default:
		return DelegateRow{}, "", refuse("permission_denied", "only a session or a delegate gets a new pairing code")
	}
	code := ids.UserCode()
	exp := now + PairMinutes*time.Minute.Milliseconds()
	err = d.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `UPDATE delegates SET holder_ref = ?, pair_expires_at = ? WHERE id = ? AND holder_kind = 'pairing'`,
			ids.Hash(code), exp, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return refuse("conflict", "%s was paired meanwhile", id)
		}
		_, err = sysdb.Log(ctx, tx, now, by.ID(), by.ViaLabel(), "delegate "+id+" ("+row.Name+"): a new pairing code",
			sysdb.Change{Kind: "delegate", Key: id, Op: "code"})
		return err
	})
	if err != nil {
		return DelegateRow{}, "", err
	}
	row, err = d.Delegate(ctx, id)
	return row, code, err
}
