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
	"unicode"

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
