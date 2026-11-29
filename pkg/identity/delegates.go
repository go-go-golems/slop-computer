package identity

// Delegates (SLOP3-028 §7.3, §8.2-8.3): a delegate lets its holder act as
// its subject within its limits. A root delegate is minted from a session;
// a delegate minted by a delegate is its child, narrower than the chain
// that made it, and dies with it. Ids: tokens moved here by the delegates
// migration keep their tok_ ids; every delegate minted since is dlg_.

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// MaxDays bounds a delegate's lifetime; MaxAdminDays one with admin power.
const (
	MaxDays      = 366
	MaxAdminDays = 90
)

// Day is a day, for lifetimes.
const Day = 24 * time.Hour

// maxChain bounds how far Authenticate walks up parents.
const maxChain = 32

// ScopesForRole are the scope words a user with role may ask the device
// login for; nil when the role cannot make delegates at all.
func ScopesForRole(role string) []string {
	switch role {
	case sysdb.RoleAdmin:
		return []string{sysdb.ScopeRead, sysdb.ScopeWrite, sysdb.ScopeAdmin}
	case sysdb.RoleMember:
		return []string{sysdb.ScopeRead, sysdb.ScopeWrite}
	}
	return nil
}

// MintError explains why a delegate cannot be made or revoked.
type MintError struct{ Code, Message, Fix string }

func (e *MintError) Error() string { return e.Code + ": " + e.Message }

// claimsShape names what a claims value is, for a refusal.
func claimsShape(c json.RawMessage) string {
	switch {
	case len(c) == 0:
		return "empty"
	case !json.Valid(c):
		return "not JSON"
	case c[0] == '[':
		return "a list"
	case c[0] == '"':
		return "a string"
	case string(c) == "null":
		return "null"
	case string(c) == "true" || string(c) == "false":
		return "a boolean"
	}
	return "a number"
}

func refuse(code, format string, args ...any) error {
	return &MintError{Code: code, Message: fmt.Sprintf(format, args...)}
}

// CheckScopes validates the device login's scope words for role: each one
// the role allows, at least one, without repeats.
func CheckScopes(role string, scopes []string) ([]string, error) {
	allowed := ScopesForRole(role)
	if len(allowed) == 0 {
		return nil, refuse("permission_denied", "this account cannot create delegates")
	}
	out := []string{}
	for _, sc := range scopes {
		if !slices.Contains(allowed, sc) {
			return nil, refuse("invalid_argument", "scopes must be chosen from: %s", strings.Join(allowed, ", "))
		}
		if !slices.Contains(out, sc) {
			out = append(out, sc)
		}
	}
	if len(out) == 0 {
		return nil, refuse("invalid_argument", "choose at least one scope from: %s", strings.Join(allowed, ", "))
	}
	return out, nil
}

// DelegateSpec is what Mint makes.
type DelegateSpec struct {
	Name     string
	Limits   access.Limits // Expires is ignored: Lifetime sets it
	Lifetime time.Duration // 0: never; a delegate never outlives its chain
	Claims   map[string]json.RawMessage
	// App is the app a person mints it through (use('agents') in its
	// actor), recorded with it; "" when minted directly. Only the actor
	// door sets it.
	App string
	// login marks the person's CLI login; only the device login sets it
	// (ApproveDevice), so no verb can ask for it.
	login bool
}

// DelegateRow is a delegate as stored and listed (never with its secret).
type DelegateRow struct {
	ID          string         `json:"id"`
	Parent      string         `json:"parent,omitempty"` // "" for a root
	Subject     string         `json:"subject"`
	IssuedBy    string         `json:"issuedBy"`
	Holder      string         `json:"holder"` // bearer, pairing, store or app
	Name        string         `json:"name"`
	Stores      []string       `json:"stores"` // null: any store
	MaxLevel    string         `json:"maxLevel"`
	Effects     string         `json:"effects"`
	Admin       bool           `json:"admin"`
	CanDelegate bool           `json:"canDelegate"`
	Budget      int64          `json:"budget"` // -1: no cap of its own
	Spent       int64          `json:"spent"`
	Claims      map[string]any `json:"claims,omitempty"`
	CreatedAt   int64          `json:"createdAt"`
	ExpiresAt   *int64         `json:"expiresAt,omitempty"`
	LastUsedAt  *int64         `json:"lastUsedAt,omitempty"`
	RevokedAt   *int64         `json:"revokedAt,omitempty"`
	Depth       int            `json:"depth,omitempty"` // in a tree listing: 0 for a root
	// Module is the Go module a trust delegate is for (holder app); ""
	// for every other delegate.
	Module string `json:"module,omitempty"`
	// App is the app it was minted through (use('agents')); "" otherwise.
	App string `json:"app,omitempty"`
	// PairExpiresAt is when a pairing delegate's code stops working (ms);
	// nil once it was exchanged, and for every other holder.
	PairExpiresAt *int64 `json:"pairExpiresAt,omitempty"`
	// State is live, revoked, expired or pairing (waiting for its code),
	// set when it is listed (round g-3 G3-13: a table of delegates showed
	// revoked ones as if live).
	State string `json:"state,omitempty"`
	// Login is a person's CLI login (made by the device login: slop auth
	// login): it sees and revokes all of its person's delegates.
	Login     bool `json:"login,omitempty"`
	holderRef string
}

// StateAt is the row's state at now (ms).
func (r DelegateRow) StateAt(now int64) string {
	switch {
	case r.RevokedAt != nil:
		return "revoked"
	case r.ExpiresAt != nil && now >= *r.ExpiresAt:
		return "expired"
	case r.Holder == string(access.HolderPairing):
		return "pairing"
	}
	return "live"
}

// Live reports a delegate neither revoked nor expired at now (ms).
func (r DelegateRow) Live(now int64) bool {
	return r.RevokedAt == nil && (r.ExpiresAt == nil || now < *r.ExpiresAt)
}

// Limits is the row's ceiling.
func (r DelegateRow) Limits() access.Limits {
	l := access.Limits{Stores: r.Stores, Effects: access.Effect(r.Effects), Admin: r.Admin,
		CanDelegate: r.CanDelegate, Budget: r.Budget}
	l.MaxLevel, _ = rt.ParseLevel(r.MaxLevel)
	if r.ExpiresAt != nil {
		l.Expires = *r.ExpiresAt
	}
	return l
}

// record is the row as a stored delegate of subj (the row's subject),
// for the credentials minter.
func (r DelegateRow) record(subj access.Subject) access.DelegateRecord {
	d := access.DelegateRecord{ID: r.ID, Parent: r.Parent, Name: r.Name, IssuedBy: r.IssuedBy, Subject: subj,
		Holder: access.Holder{Kind: access.HolderKind(r.Holder), Ref: r.holderRef}, Limits: r.Limits(), Created: r.CreatedAt}
	if len(r.Claims) > 0 {
		d.Claims = map[string]json.RawMessage{}
		for app, c := range r.Claims {
			raw, _ := json.Marshal(c)
			d.Claims[app] = raw
		}
	}
	if r.RevokedAt != nil {
		d.Revoked = *r.RevokedAt
	}
	return d
}

const delegateCols = `id, coalesce(parent, ''), subject, issued_by, holder_kind, coalesce(holder_ref, ''), name, stores,
	max_level, effects, admin, can_delegate, budget, spent, claims, created_at, expires_at, last_used_at, revoked_at, coalesce(module, ''),
	coalesce(app, ''), pair_expires_at, login`

func scanDelegate(row interface{ Scan(...any) error }) (DelegateRow, error) {
	var r DelegateRow
	var stores, claims sql.NullString
	var exp, used, rev, pair sql.NullInt64
	err := row.Scan(&r.ID, &r.Parent, &r.Subject, &r.IssuedBy, &r.Holder, &r.holderRef, &r.Name, &stores,
		&r.MaxLevel, &r.Effects, &r.Admin, &r.CanDelegate, &r.Budget, &r.Spent, &claims, &r.CreatedAt, &exp, &used, &rev, &r.Module,
		&r.App, &pair, &r.Login)
	if errors.Is(err, sql.ErrNoRows) {
		return r, sysdb.ErrNotFound
	}
	if err != nil {
		return r, err
	}
	if stores.Valid {
		if err := json.Unmarshal([]byte(stores.String), &r.Stores); err != nil {
			return r, fmt.Errorf("delegate %s: stores: %w", r.ID, err)
		}
		if r.Stores == nil {
			r.Stores = []string{}
		}
	}
	if claims.Valid && claims.String != "" {
		if err := json.Unmarshal([]byte(claims.String), &r.Claims); err != nil {
			return r, fmt.Errorf("delegate %s: claims: %w", r.ID, err)
		}
	}
	for _, v := range []struct {
		n   sql.NullInt64
		out **int64
	}{{exp, &r.ExpiresAt}, {used, &r.LastUsedAt}, {rev, &r.RevokedAt}, {pair, &r.PairExpiresAt}} {
		if v.n.Valid {
			n := v.n.Int64
			*v.out = &n
		}
	}
	return r, nil
}

// Delegate returns one delegate.
func (d *Accounts) Delegate(ctx context.Context, id string) (DelegateRow, error) {
	return scanDelegate(d.QueryRowContext(ctx, `SELECT `+delegateCols+` FROM delegates WHERE id = ?`, id))
}

// Delegates lists a subject's delegates ("" for everyone's), newest first.
func (d *Accounts) Delegates(ctx context.Context, subject string) ([]DelegateRow, error) {
	q := `SELECT ` + delegateCols + ` FROM delegates`
	args := []any{}
	if subject != "" {
		q += ` WHERE subject = ?`
		args = append(args, subject)
	}
	q += ` ORDER BY created_at DESC, id`
	rows, err := d.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []DelegateRow{}
	for rows.Next() {
		r, err := scanDelegate(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// Mint makes a bearer delegate for from's subject and returns it with its
// secret, shown once. From a session it is a root; from a delegate it is
// that delegate's child and needs CanDelegate on the presenting chain.
// Its limits must be within from's (only its expiry is cut to the chain's,
// since it could not outlive it anyway). Only users who may make
// delegates (members and admins) mint, admin power is for platform admins
// and must expire within MaxAdminDays.
func (d *Accounts) Mint(ctx context.Context, from access.Principal, spec DelegateSpec) (DelegateRow, string, error) {
	return d.mintHeld(ctx, from, spec, access.HolderBearer)
}

// PairMinutes is how long a pairing code can be exchanged.
const PairMinutes = 10

// StartPairing makes a delegate as Mint does, held by a pairing code
// instead of a secret (SLOP3-028 §9.5): nobody can act with it until an
// agent exchanges the code (Pair), once, within PairMinutes. It returns
// the delegate and the code, shown once; only its hash is stored.
func (d *Accounts) StartPairing(ctx context.Context, from access.Principal, spec DelegateSpec) (DelegateRow, string, error) {
	return d.mintHeld(ctx, from, spec, access.HolderPairing)
}

// mintHeld is Mint and StartPairing: the delegate, held by a new bearer
// secret or a new pairing code, which it returns.
func (d *Accounts) mintHeld(ctx context.Context, from access.Principal, spec DelegateSpec, holder access.HolderKind) (DelegateRow, string, error) {
	person := from.Subject().Person
	if from.Subject().Kind != access.SubjectPerson || person == nil || person.Kind != "user" {
		return DelegateRow{}, "", refuse("permission_denied", "only signed-in people make delegates")
	}
	if ScopesForRole(person.Role) == nil {
		return DelegateRow{}, "", refuse("permission_denied", "this account cannot create delegates")
	}
	var parent string
	switch from.Cred().Kind {
	case access.CredSession:
	case access.CredDelegate:
		if !from.Limits().CanDelegate {
			return DelegateRow{}, "", refuse("permission_denied", "this delegate cannot make delegates: it was made without canDelegate")
		}
		parent = from.Cred().Delegate
	default:
		return DelegateRow{}, "", refuse("permission_denied", "only a session or a delegate makes delegates")
	}
	name := strings.TrimSpace(spec.Name)
	if name == "" || len(name) > 80 {
		return DelegateRow{}, "", refuse("invalid_argument", "a name of at most 80 characters is required")
	}
	if spec.Lifetime < 0 || spec.Lifetime > MaxDays*Day {
		return DelegateRow{}, "", refuse("invalid_argument", "a lifetime of at most %d days (0 = no expiry) is required", MaxDays)
	}
	lim := spec.Limits
	switch lim.Effects {
	case access.EffectRead, access.EffectWrite, access.EffectGovern:
	default:
		return DelegateRow{}, "", refuse("invalid_argument", "effects must be read, write or govern")
	}
	if lim.MaxLevel < rt.LevelView || lim.MaxLevel > rt.LevelOwner {
		return DelegateRow{}, "", refuse("invalid_argument", "the level must be view, interact, admin or owner")
	}
	if lim.Stores != nil {
		// An empty list would hold nothing (nil is any store): refuse it
		// rather than let a sort turn it into nil.
		if len(lim.Stores) == 0 || slices.Contains(lim.Stores, "") {
			return DelegateRow{}, "", refuse("invalid_argument", "name at least one store, and no empty store id")
		}
		lim.Stores = slices.Compact(slices.Sorted(slices.Values(lim.Stores)))
	}
	if lim.Budget < -1 {
		return DelegateRow{}, "", refuse("invalid_argument", "a budget is -1 (no cap) or more")
	}
	if b := from.Limits().Budget; b >= 0 && (lim.Budget < 0 || lim.Budget > b) {
		return DelegateRow{}, "", refuse("permission_denied", "a budget of at most %d model tokens: the calling delegate's chain has no more", b)
	}
	if lim.Admin {
		if person.Role != sysdb.RoleAdmin {
			return DelegateRow{}, "", refuse("permission_denied", "admin power is for platform admins only")
		}
		if spec.Lifetime <= 0 || spec.Lifetime > MaxAdminDays*Day {
			return DelegateRow{}, "", refuse("invalid_argument", "a delegate with admin power must expire within %d days", MaxAdminDays)
		}
	}
	var claims sql.NullString
	if len(spec.Claims) > 0 {
		for app, c := range spec.Claims {
			if app == "" {
				return DelegateRow{}, "", refuse("invalid_argument", "claims are keyed by app id")
			}
			// An app's claims are a JSON object: what is in it is the
			// app's to read, but null, a list or a scalar would read as
			// no claims to an app that asks whether there are any.
			if c = bytes.TrimSpace(c); len(c) == 0 || c[0] != '{' || !json.Valid(c) {
				return DelegateRow{}, "", &MintError{Code: "invalid_argument",
					Message: fmt.Sprintf("the claims for %s are %s, not a JSON object", app, claimsShape(c)),
					Fix:     fmt.Sprintf(`give them as an object of the app's own fields, --claims %s='{"…":…}' (slop help %s, when the app has a help page, says which), or leave them out`, app, app)}
			}
		}
		raw, err := json.Marshal(spec.Claims)
		if err != nil {
			return DelegateRow{}, "", refuse("invalid_argument", "claims must be JSON: %v", err)
		}
		claims = sql.NullString{String: string(raw), Valid: true}
	}
	now := d.NowMs()
	lim.Expires = 0
	if spec.Lifetime > 0 {
		lim.Expires = now + spec.Lifetime.Milliseconds()
	}
	if e := from.Limits().Expires; e != 0 && (lim.Expires == 0 || lim.Expires > e) {
		lim.Expires = e
	}
	secret, pairExp := ids.Secret("slp_"), sql.NullInt64{}
	if holder == access.HolderPairing {
		secret = ids.UserCode()
		pairExp = sql.NullInt64{Int64: now + PairMinutes*time.Minute.Milliseconds(), Valid: true}
	}
	dl, err := d.mint.Delegate(access.DelegateRecord{ID: ids.New("dlg_", 12), Parent: parent, Name: name, IssuedBy: from.ID(), Subject: from.Subject(),
		Holder: access.Holder{Kind: holder, Ref: ids.Hash(secret)}, Limits: lim, Claims: spec.Claims, Created: now})
	if err != nil {
		return DelegateRow{}, "", err
	}
	if _, err := from.Narrow(dl); err != nil {
		return DelegateRow{}, "", refuse("permission_denied", "a delegate cannot be wider than the credential that makes it")
	}
	var stores sql.NullString
	if lim.Stores != nil {
		raw, _ := json.Marshal(lim.Stores)
		stores = sql.NullString{String: string(raw), Valid: true}
	}
	var exp *int64
	if lim.Expires != 0 {
		exp = &lim.Expires
	}
	err = d.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `INSERT INTO delegates (id, parent, subject, issued_by, holder_kind, holder_ref, name, stores,
			max_level, effects, admin, can_delegate, budget, claims, created_at, expires_at, pair_expires_at, app, login)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			dl.ID(), sysdb.NullStr(parent), from.ID(), dl.IssuedBy(), string(holder), dl.Holder().Ref, name, stores,
			lim.MaxLevel.String(), string(lim.Effects), lim.Admin, lim.CanDelegate, lim.Budget, claims, now, sysdb.NullInt(exp),
			pairExp, sysdb.NullStr(spec.App), spec.login && parent == ""); err != nil {
			return err
		}
		what := "delegate " + dl.ID() + " (" + name + ") created"
		if holder == access.HolderPairing {
			what += ", waiting to be paired"
		}
		if spec.App != "" {
			what += " through " + spec.App
		}
		_, err := sysdb.Log(ctx, tx, now, from.ID(), from.ViaLabel(), what,
			sysdb.Change{Kind: "delegate", Key: dl.ID(), Op: "create", After: describe(lim, parent)})
		return err
	})
	if err != nil {
		return DelegateRow{}, "", err
	}
	row, err := d.Delegate(ctx, dl.ID())
	return row, secret, err
}

// describe is a delegate's limits for the log.
func describe(l access.Limits, parent string) string {
	stores := "any store"
	if l.Stores != nil {
		stores = "stores [" + strings.Join(l.Stores, " ") + "]"
	}
	s := fmt.Sprintf("%s, at most %s, effects %s", stores, l.MaxLevel, l.Effects)
	if l.Admin {
		s += ", admin"
	}
	if l.CanDelegate {
		s += ", can delegate"
	}
	if l.Budget >= 0 {
		s += fmt.Sprintf(", budget %d", l.Budget)
	}
	if parent != "" {
		s += ", parent " + parent
	}
	return s
}

// Revoke revokes a live delegate and every live descendant, and returns
// their ids (the delegate first). Its subject may, from a session or with
// the delegate itself or one above it (Reaches); a platform admin may.
func (d *Accounts) Revoke(ctx context.Context, by access.Principal, id string) ([]string, error) {
	r, err := d.Delegate(ctx, id)
	if errors.Is(err, sysdb.ErrNotFound) {
		return nil, refuse("not_found", "no delegate %s", id)
	}
	if err != nil {
		return nil, err
	}
	if r.Subject != by.ID() && !by.IsAdmin() {
		return nil, refuse("permission_denied", "that delegate is not yours")
	}
	if ok, err := d.Reaches(ctx, by, r); err != nil {
		return nil, err
	} else if !ok {
		return nil, &MintError{Code: "permission_denied", Message: fmt.Sprintf("%s is not this delegate (%s) or one made from it: a delegate revokes only itself and its own descendants", id, by.Cred().Delegate), Fix: OutsideSubtreeFix}
	}
	if r.RevokedAt != nil {
		return nil, refuse("not_found", "delegate %s is already revoked", id)
	}
	var out []string
	err = d.Tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `WITH RECURSIVE sub(id, depth) AS (
			SELECT id, 0 FROM delegates WHERE id = ?
			UNION ALL SELECT d.id, sub.depth + 1 FROM delegates d JOIN sub ON d.parent = sub.id)
			SELECT sub.id FROM sub JOIN delegates USING (id) WHERE delegates.revoked_at IS NULL ORDER BY sub.depth, sub.id`, id)
		if err != nil {
			return err
		}
		for rows.Next() {
			var x string
			if err := rows.Scan(&x); err != nil {
				_ = rows.Close()
				return err
			}
			out = append(out, x)
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		now := d.NowMs()
		changes := []sysdb.Change{}
		for _, x := range out {
			if _, err := tx.ExecContext(ctx, `UPDATE delegates SET revoked_at = ? WHERE id = ?`, now, x); err != nil {
				return err
			}
			changes = append(changes, sysdb.Change{Kind: "delegate", Key: x, Op: "revoke"})
		}
		summary := "delegate " + id + " revoked"
		if n := len(out) - 1; n > 0 {
			summary += fmt.Sprintf(" with %d descendant(s)", n)
		}
		_, err = sysdb.Log(ctx, tx, now, by.ID(), by.ViaLabel(), summary, changes...)
		return err
	})
	return out, err
}

// IsLogin reports whether r is a person's CLI login: marked by the device
// login that made it, never recognised by its limits (a hand-made root
// delegate with no store list and canDelegate is not one).
func IsLogin(r DelegateRow) bool { return r.Login && r.Parent == "" }

// OutsideSubtreeFix is what a delegate is told when it reaches for a
// delegate outside its own subtree (SLOP3-027 round g-3 G3-0).
const OutsideSubtreeFix = "the person revokes it, from the People and agents page (/agents) or their own CLI login (slop delegate rm <id>); slop delegate ls lists the delegates this one may see"

// Reaches reports whether by may see and revoke row (round g-3 G3-0: any
// delegate of a person could revoke her other delegates and her login): a
// session of its person (an empty chain), the person's login and a platform
// admin reach every delegate of theirs; any other delegate reaches only
// itself and the delegates made from it, at any depth.
func (d *Accounts) Reaches(ctx context.Context, by access.Principal, row DelegateRow) (bool, error) {
	if by.IsAdmin() || by.Cred().Kind != access.CredDelegate {
		return true, nil
	}
	self := by.Cred().Delegate
	if me, err := d.Delegate(ctx, self); err != nil {
		return false, err
	} else if IsLogin(me) {
		return true, nil
	}
	for cur, n := row, 0; n < maxChain+1; n++ {
		if cur.ID == self {
			return true, nil
		}
		if cur.Parent == "" {
			return false, nil
		}
		next, err := d.Delegate(ctx, cur.Parent)
		if errors.Is(err, sysdb.ErrNotFound) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		cur = next
	}
	return false, nil
}

// ErrUnauthenticated is a credential that does not authenticate anyone: an
// unknown, revoked or expired bearer secret, a dead link in its chain, or
// a subject that is gone or disabled.
var ErrUnauthenticated = errors.New("unauthenticated")

// bearer is the principal a bearer secret acts as: the delegate holding
// it, its chain up to the root (every link live), and its subject (a
// person who exists and is not disabled).
func (d *Accounts) bearer(ctx context.Context, secret string) (access.Principal, error) {
	last, err := scanDelegate(d.QueryRowContext(ctx, `SELECT `+delegateCols+` FROM delegates WHERE holder_kind = 'bearer' AND holder_ref = ?`, ids.Hash(secret)))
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
	_, _ = d.ExecContext(ctx, `UPDATE delegates SET last_used_at = ? WHERE id = ?`, d.NowMs(), last.ID)
	return p, nil
}

// chainOf is the principal delegate last acts as: its chain up to the
// root, every link live and for one subject, a person who exists and is
// not disabled.
func (d *Accounts) chainOf(ctx context.Context, last DelegateRow) (access.Principal, error) {
	now := d.NowMs()
	rows := []DelegateRow{last}
	var err error
	for cur := last; cur.Parent != ""; {
		if len(rows) >= maxChain {
			return access.Principal{}, ErrUnauthenticated
		}
		cur, err = d.Delegate(ctx, cur.Parent)
		if errors.Is(err, sysdb.ErrNotFound) {
			return access.Principal{}, ErrUnauthenticated
		}
		if err != nil {
			return access.Principal{}, err
		}
		rows = append(rows, cur)
	}
	for _, r := range rows {
		// A delegate held by an app is used only through UseTrust, which
		// checks its subject is still an admin: never resumed as a chain.
		if !r.Live(now) || r.Subject != last.Subject || r.Holder == string(access.HolderApp) {
			return access.Principal{}, ErrUnauthenticated
		}
	}
	person, err := d.Person(ctx, last.Subject)
	if err != nil || person.Role == sysdb.RoleDisabled {
		return access.Principal{}, ErrUnauthenticated
	}
	subj := access.PersonSubject(person)
	chain := make([]access.Delegate, 0, len(rows))
	for i := len(rows) - 1; i >= 0; i-- {
		dl, err := d.mint.Delegate(rows[i].record(subj))
		if err != nil {
			return access.Principal{}, err
		}
		chain = append(chain, dl)
	}
	return d.mint.Root(subj, access.Cred{Kind: access.CredDelegate, Delegate: last.ID}, chain, "")
}
