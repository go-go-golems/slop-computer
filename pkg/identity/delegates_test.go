package identity_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

const host = "slop.test"

// testCred is the credentials minter the tests' Accounts mint with.
var testCred, _, _ = accesstest.Minters()

func accounts(t *testing.T) (*identity.Accounts, *sysdb.DB) {
	t.Helper()
	db, err := sysdb.Open(context.Background(), filepath.Join(t.TempDir(), "system.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return identity.NewAccounts(db, testCred), db
}

func person(t *testing.T, a *identity.Accounts, email string, admin bool) sysdb.Person {
	t.Helper()
	var admins []string
	if admin {
		admins = []string{email}
	}
	p, _, err := a.SignInUser(context.Background(), email, "", "", admins, true)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// presented is a request on host with a bearer secret and a session
// cookie (either may be ""), as the main host reads one.
func presented(bearer, cookie string) identity.Presented {
	return identity.Presented{Host: host, HasBearer: bearer != "", Bearer: bearer, Cookie: cookie}
}

func mint(t *testing.T, a *identity.Accounts, from access.Principal, spec identity.DelegateSpec) (identity.DelegateRow, string) {
	t.Helper()
	if spec.Name == "" {
		spec.Name = "d"
	}
	if spec.Limits.Effects == "" {
		spec.Limits = access.Limits{MaxLevel: rt.LevelOwner, Effects: access.EffectWrite, Budget: -1, CanDelegate: spec.Limits.CanDelegate, Stores: spec.Limits.Stores}
	}
	row, secret, err := a.Mint(context.Background(), from, spec)
	if err != nil {
		t.Fatal(err)
	}
	return row, secret
}

func auth(t *testing.T, a *identity.Accounts, secret string) (access.Principal, error) {
	t.Helper()
	p, _, err := a.Authenticate(context.Background(), presented(secret, ""))
	return p, err
}

// Authenticate: a bearer is its chain, a bad bearer an error (never the
// cookie), a cookie its session on its own host, a stale cookie nobody.
func TestAuthenticate(t *testing.T) {
	ctx := context.Background()
	a, _ := accounts(t)
	ada := person(t, a, "ada@example.com", false)
	cookie, _, err := a.CreateSession(ctx, ada.ID, host, "")
	if err != nil {
		t.Fatal(err)
	}
	_, secret := mint(t, a, accesstest.Person(ada, ""), identity.DelegateSpec{Lifetime: identity.Day})

	if p, s, err := a.Authenticate(ctx, presented("", "")); err != nil || s != nil || p.ID() != "" {
		t.Fatalf("nothing: %v %v %v", p, s, err)
	}
	p, s, err := a.Authenticate(ctx, presented("", cookie))
	if err != nil || s == nil || !p.IsSession() || p.ID() != ada.ID || p.Cred().SessionID != s.ID || len(p.Chain()) != 0 {
		t.Fatalf("cookie: %+v %v %v", p, s, err)
	}
	if p, s, err := a.Authenticate(ctx, presented("", "ses_stale")); err != nil || s != nil || p.ID() != "" {
		t.Fatalf("stale cookie: %v %v %v", p, s, err)
	}
	other := presented("", cookie)
	other.Host = "elsewhere.test"
	if p, _, _ := a.Authenticate(ctx, other); p.ID() != "" {
		t.Fatalf("a session on another host: %v", p)
	}
	p, s, err = a.Authenticate(ctx, presented(secret, cookie))
	if err != nil || s != nil || p.Cred().Kind != access.CredDelegate || len(p.Chain()) != 1 || p.Chain()[0].ID() != p.Cred().Delegate || p.Subject().Person == nil {
		t.Fatalf("bearer: %+v %v %v", p, s, err)
	}
	if p, s, err := a.Authenticate(ctx, presented("slp_bad", cookie)); !errors.Is(err, identity.ErrUnauthenticated) || s != nil || p.ID() != "" {
		t.Fatalf("a bad bearer fell back to the cookie: %v %v %v", p, s, err)
	}
	// A disabled person: the bearer is refused, a session is nobody.
	admin := person(t, a, "admin@example.com", true)
	if _, err := a.SetRole(ctx, admin.ID, "test", ada.ID, sysdb.RoleDisabled); err != nil {
		t.Fatal(err)
	}
	cookie, _, _ = a.CreateSession(ctx, ada.ID, host, "")
	if _, err := auth(t, a, secret); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatalf("a disabled person's bearer: %v", err)
	}
	if p, _, err := a.Authenticate(ctx, presented("", cookie)); err != nil || p.ID() != "" {
		t.Fatalf("a disabled person's cookie: %v %v", p, err)
	}
}

// Mint: a root from a session, a child from a delegate with canDelegate,
// never wider, never longer; the role rules for making delegates and for
// admin power.
func TestMint(t *testing.T) {
	ctx := context.Background()
	a, db := accounts(t)
	ada := person(t, a, "ada@example.com", false)
	boss := person(t, a, "boss@example.com", true)
	sess := accesstest.Person(ada, "")
	refused := func(from access.Principal, spec identity.DelegateSpec, code, msg string) {
		t.Helper()
		if spec.Name == "" {
			spec.Name = "x"
		}
		_, _, err := a.Mint(ctx, from, spec)
		var me *identity.MintError
		if !errors.As(err, &me) || me.Code != code || !strings.Contains(me.Message, msg) {
			t.Fatalf("%+v: want %s %q, got %v", spec.Limits, code, msg, err)
		}
	}
	write := access.Limits{MaxLevel: rt.LevelOwner, Effects: access.EffectWrite, Budget: -1}

	root, rootSecret := mint(t, a, sess, identity.DelegateSpec{Limits: access.Limits{Stores: []string{"lab", "kitchen"}, MaxLevel: rt.LevelAdmin,
		Effects: access.EffectWrite, Budget: -1, CanDelegate: true}, Lifetime: time.Hour})
	if root.Parent != "" || root.IssuedBy != ada.ID || root.Subject != ada.ID || !strings.HasPrefix(root.ID, "dlg_") || root.Holder != "bearer" {
		t.Fatalf("root: %+v", root)
	}
	p, err := auth(t, a, rootSecret)
	if err != nil {
		t.Fatal(err)
	}
	// A child: a day asked for, the parent's hour given.
	child, childSecret := mint(t, a, p, identity.DelegateSpec{Limits: access.Limits{Stores: []string{"lab"}, MaxLevel: rt.LevelInteract,
		Effects: access.EffectRead, Budget: -1}, Lifetime: identity.Day})
	if child.Parent != root.ID || *child.ExpiresAt != *root.ExpiresAt {
		t.Fatalf("child: %+v (root %+v)", child, root)
	}
	cp, err := auth(t, a, childSecret)
	if err != nil || len(cp.Chain()) != 2 || cp.Chain()[0].ID() != root.ID || cp.Chain()[1].ID() != child.ID {
		t.Fatalf("child's chain: %+v %v", cp.Chain(), err)
	}
	if l := cp.Limits(); l.MaxLevel != rt.LevelInteract || len(l.Stores) != 1 || l.Effects != access.EffectRead {
		t.Fatalf("child's limits: %+v", l)
	}
	// Never wider than the presenting chain.
	refused(p, identity.DelegateSpec{Limits: write}, "permission_denied", "wider") // any store
	refused(p, identity.DelegateSpec{Limits: access.Limits{Stores: []string{"lab"}, MaxLevel: rt.LevelOwner, Effects: access.EffectWrite, Budget: -1}}, "permission_denied", "wider")
	refused(p, identity.DelegateSpec{Limits: access.Limits{Stores: []string{"lab"}, MaxLevel: rt.LevelAdmin, Effects: access.EffectGovern, Budget: -1}}, "permission_denied", "wider")
	// canDelegate is a limit too: a child may have it only if its parent
	// does, and without it a delegate makes nothing.
	if _, _, err := a.Mint(ctx, cp, identity.DelegateSpec{Name: "grandchild", Limits: access.Limits{Stores: []string{"lab"}, MaxLevel: rt.LevelView,
		Effects: access.EffectRead, Budget: -1}}); err == nil || !strings.Contains(err.Error(), "canDelegate") {
		t.Fatalf("a child without canDelegate minted: %v", err)
	}
	// Who may make delegates, and admin power.
	pat, _, _ := a.SignInUser(ctx, "pat@example.com", "", "", nil, false) // pending
	refused(accesstest.Person(pat, ""), identity.DelegateSpec{Limits: write}, "permission_denied", "cannot create delegates")
	guest, _ := a.CreateGuest(ctx, "10.0.0.1")
	refused(accesstest.Person(guest, ""), identity.DelegateSpec{Limits: write}, "permission_denied", "only signed-in people")
	refused(accesstest.Store("lab"), identity.DelegateSpec{Limits: write}, "permission_denied", "only signed-in people")
	adminPower := write
	adminPower.Admin = true
	refused(sess, identity.DelegateSpec{Limits: adminPower, Lifetime: identity.Day}, "permission_denied", "platform admins")
	bossSess := accesstest.Person(boss, "")
	refused(bossSess, identity.DelegateSpec{Limits: adminPower}, "invalid_argument", "within 90 days")
	refused(bossSess, identity.DelegateSpec{Limits: adminPower, Lifetime: 91 * identity.Day}, "invalid_argument", "within 90 days")
	mint(t, a, bossSess, identity.DelegateSpec{Limits: adminPower, Lifetime: 90 * identity.Day})
	refused(sess, identity.DelegateSpec{Limits: write, Lifetime: 367 * identity.Day}, "invalid_argument", "366 days")
	refused(sess, identity.DelegateSpec{Limits: access.Limits{MaxLevel: rt.LevelOwner, Effects: access.EffectNone, Budget: -1}}, "invalid_argument", "effects")
	refused(sess, identity.DelegateSpec{Name: " ", Limits: write}, "invalid_argument", "name")
	noStores := write
	noStores.Stores = []string{}
	refused(sess, identity.DelegateSpec{Limits: noStores}, "invalid_argument", "at least one store")
	// An app's claims are a JSON object: null, a list or a scalar would
	// read as no claims to an app that asks whether there are any.
	for raw, shape := range map[string]string{`null`: "null", `[]`: "a list", `"coordinator"`: "a string", `0`: "a number", `false`: "a boolean"} {
		refused(sess, identity.DelegateSpec{Limits: write, Claims: map[string]json.RawMessage{"grove": json.RawMessage(raw)}}, "invalid_argument", "the claims for grove are "+shape+", not a JSON object")
	}
	mint(t, a, sess, identity.DelegateSpec{Limits: write, Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{}`)}})

	// The mint is in the platform log with who made it and how.
	var via, summary string
	if err := db.QueryRowContext(ctx, `SELECT via, summary FROM _log WHERE summary LIKE ? ORDER BY rev DESC LIMIT 1`, "delegate "+child.ID+"%").Scan(&via, &summary); err != nil {
		t.Fatal(err)
	}
	if via != "http:"+root.ID {
		t.Fatalf("the child's log via = %q (%s)", via, summary)
	}
}

// Revoking a delegate revokes its descendants, not its parent; an expired
// parent refuses its child too.
func TestRevokeCascades(t *testing.T) {
	ctx := context.Background()
	a, db := accounts(t)
	ada := person(t, a, "ada@example.com", false)
	bob := person(t, a, "bob@example.com", false)
	sess := accesstest.Person(ada, "")
	can := access.Limits{MaxLevel: rt.LevelOwner, Effects: access.EffectWrite, Budget: -1, CanDelegate: true}
	root, rootSecret := mint(t, a, sess, identity.DelegateSpec{Limits: can})
	rp, _ := auth(t, a, rootSecret)
	mid, midSecret := mint(t, a, rp, identity.DelegateSpec{Limits: can})
	mp, _ := auth(t, a, midSecret)
	leaf, leafSecret := mint(t, a, mp, identity.DelegateSpec{})
	_, sibSecret := mint(t, a, rp, identity.DelegateSpec{})

	if _, err := a.Revoke(ctx, accesstest.Person(bob, ""), mid.ID); err == nil {
		t.Fatal("bob revoked ada's delegate")
	}
	got, err := a.Revoke(ctx, sess, mid.ID)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(got, ",") != mid.ID+","+leaf.ID {
		t.Fatalf("revoked %v", got)
	}
	for name, sec := range map[string]string{"mid": midSecret, "leaf": leafSecret} {
		if _, err := auth(t, a, sec); !errors.Is(err, identity.ErrUnauthenticated) {
			t.Fatalf("%s still authenticates: %v", name, err)
		}
	}
	for name, sec := range map[string]string{"root": rootSecret, "sibling": sibSecret} {
		if _, err := auth(t, a, sec); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if r, _ := a.Delegate(ctx, leaf.ID); r.RevokedAt == nil {
		t.Fatal("the leaf is not marked revoked")
	}
	if _, err := a.Revoke(ctx, sess, mid.ID); err == nil {
		t.Fatal("revoked twice")
	}
	// The root expires: its other child, which never expires itself, is
	// refused with it.
	if _, err := db.ExecContext(ctx, `UPDATE delegates SET expires_at = ? WHERE id = ?`, db.NowMs()-1, root.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := auth(t, a, sibSecret); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatalf("the child of an expired root: %v", err)
	}
}

// The delegates migration (013): a tokens row becomes a root delegate held
// by the same secret, with its scopes as limits; tokens is gone and device
// logins point at delegates.
func TestTokensMigrateToDelegates(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "system.db")
	raw, err := sql.Open("sqlite3", "file:"+path+"?_foreign_keys=on")
	if err != nil {
		t.Fatal(err)
	}
	names, _ := filepath.Glob("../sysdb/migrations/*.sql")
	sort.Strings(names)
	if _, err := raw.Exec(`CREATE TABLE _schema (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if filepath.Base(n) >= "013" {
			break
		}
		body, err := os.ReadFile(n)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := raw.Exec(string(body)); err != nil {
			t.Fatalf("%s: %v", n, err)
		}
		if _, err := raw.Exec(`INSERT INTO _schema (name, at) VALUES (?, 0)`, "migrations/"+filepath.Base(n)); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Now().UnixMilli()
	rw, ro, gov, none := ids.Secret("slp_"), ids.Secret("slp_"), ids.Secret("slp_"), ids.Secret("slp_")
	for _, q := range []struct {
		q    string
		args []any
	}{
		{`INSERT INTO people (id, kind, email, name, role, created_at, last_seen_at) VALUES ('usr_ada', 'user', 'ada@example.com', 'Ada', 'admin', 1, 1)`, nil},
		{`INSERT INTO tokens (id, hash, person, name, scopes, created_at, expires_at, last_used_at) VALUES ('tok_rw', ?, 'usr_ada', 'laptop', 'read write', 5, ?, 6)`, []any{ids.Hash(rw), now + 3600_000}},
		{`INSERT INTO tokens (id, hash, person, name, scopes, created_at) VALUES ('tok_ro', ?, 'usr_ada', 'reader', 'read', 5)`, []any{ids.Hash(ro)}},
		{`INSERT INTO tokens (id, hash, person, name, scopes, created_at, expires_at) VALUES ('tok_gov', ?, 'usr_ada', 'admin', 'read write admin', 5, ?)`, []any{ids.Hash(gov), now + 3600_000}},
		{`INSERT INTO tokens (id, hash, person, name, scopes, created_at) VALUES ('tok_none', ?, 'usr_ada', 'empty', '', 5)`, []any{ids.Hash(none)}},
		{`INSERT INTO device_codes (device_hash, user_code, name, scopes, days, approved_by, token_id, created_at, expires_at) VALUES ('d1', 'AAAA-BBBB', 'cli', '', 30, 'usr_ada', 'tok_rw', 1, 2)`, nil},
		{`INSERT INTO device_codes (device_hash, user_code, name, scopes, days, approved_by, token_id, token_plain, created_at, expires_at) VALUES ('d2', 'CCCC-DDDD', 'cli', '', 30, 'usr_ada', 'tok_gone', 'slp_x', 1, 2)`, nil},
	} {
		if _, err := raw.Exec(q.q, q.args...); err != nil {
			t.Fatalf("%s: %v", q.q, err)
		}
	}
	_ = raw.Close()

	db, err := sysdb.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a := identity.NewAccounts(db, testCred)
	check := func(secret, id string, effects access.Effect, admin bool) access.Principal {
		t.Helper()
		p, err := auth(t, a, secret)
		if err != nil {
			t.Fatalf("%s: %v", id, err)
		}
		l := p.Limits()
		if p.Cred().Delegate != id || p.ID() != "usr_ada" || len(p.Chain()) != 1 || l.Effects != effects || l.Admin != admin ||
			l.Stores != nil || l.MaxLevel != rt.LevelOwner || !l.CanDelegate {
			t.Fatalf("%s: %+v limits %+v", id, p, l)
		}
		return p
	}
	p := check(rw, "tok_rw", access.EffectWrite, false)
	if p.Limits().Expires != now+3600_000 || p.Chain()[0].Name() != "laptop" || p.Chain()[0].IssuedBy() != "usr_ada" {
		t.Fatalf("tok_rw: %+v", p.Chain()[0])
	}
	check(ro, "tok_ro", access.EffectRead, false)
	check(gov, "tok_gov", access.EffectGovern, true)
	if _, err := auth(t, a, none); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatalf("a token without scopes: %v", err)
	}
	if _, err := db.ExecContext(ctx, `SELECT count(*) FROM tokens`); err == nil {
		t.Fatal("tokens is still there")
	}
	var d1, d2 sql.NullString
	_ = db.QueryRowContext(ctx, `SELECT delegate_id FROM device_codes WHERE device_hash = 'd1'`).Scan(&d1)
	_ = db.QueryRowContext(ctx, `SELECT delegate_id FROM device_codes WHERE device_hash = 'd2'`).Scan(&d2)
	if d1.String != "tok_rw" || d2.Valid {
		t.Fatalf("device codes: %v %v", d1, d2)
	}
	// A migrated delegate mints a dlg_ child.
	child, _ := mint(t, a, p, identity.DelegateSpec{})
	if child.Parent != "tok_rw" || !strings.HasPrefix(child.ID, "dlg_") {
		t.Fatalf("child: %+v", child)
	}
}

// Resume: a ref loads its rows again. A session ends with its row, a
// delegate with its revocation or its parent's, a person when disabled; a
// ref names the chain it was made from, and nobody is nobody.
func TestResume(t *testing.T) {
	ctx := context.Background()
	a, _ := accounts(t)
	ada := person(t, a, "ada@example.com", false)
	bob := person(t, a, "bob@example.com", false)
	resume := func(ref access.Ref) (access.Principal, error) { return a.Resume(ctx, ref) }
	ended := func(what string, ref access.Ref) {
		t.Helper()
		if _, err := resume(ref); !errors.Is(err, identity.ErrUnauthenticated) {
			t.Errorf("%s: want ErrUnauthenticated, got %v", what, err)
		}
	}

	// An anonymous visitor's ref resumes an anonymous visitor; the zero Ref
	// (nobody's: nobody has none) resumes nothing.
	anonRef, ok := a.Anonymous().Ref()
	if p, err := resume(anonRef); !ok || err != nil || p.ID() != "" || p.Nobody() {
		t.Fatalf("anonymous: %v %v %v", p, ok, err)
	}
	ended("the zero ref", access.Ref{})
	if _, ok := (access.Principal{}).Ref(); ok {
		t.Error("nobody has a ref")
	}

	cookie, _, err := a.CreateSession(ctx, ada.ID, host, "")
	if err != nil {
		t.Fatal(err)
	}
	sess, _, _ := a.Authenticate(ctx, presented("", cookie))
	ref, ok := sess.Ref()
	if !ok || ref.Kind() != access.CredSession || ref.SessionID() == "" {
		t.Fatalf("a session's ref: %v %v", ref, ok)
	}
	if p, err := resume(ref); err != nil || p.ID() != ada.ID || !p.IsSession() || p.Cred().SessionID != ref.SessionID() {
		t.Fatalf("a live session: %v %v", p, err)
	}
	other, err := testCred.Ref(bob.ID, ref.Kind(), ref.SessionID(), nil)
	if err != nil {
		t.Fatal(err)
	}
	ended("a session of someone else", other)
	if err := a.DeleteSession(ctx, cookie); err != nil {
		t.Fatal(err)
	}
	ended("a signed-out session", ref)

	cookie, _, _ = a.CreateSession(ctx, ada.ID, host, "")
	sess, _, _ = a.Authenticate(ctx, presented("", cookie))
	root, rootSecret := mint(t, a, sess, identity.DelegateSpec{Limits: access.Limits{CanDelegate: true}})
	parent, _ := auth(t, a, rootSecret)
	child, childSecret := mint(t, a, parent, identity.DelegateSpec{})
	cp, _ := auth(t, a, childSecret)
	cref, ok := cp.Ref()
	if !ok || cref.Kind() != access.CredDelegate || len(cref.Chain()) != 2 || cref.Chain()[0] != root.ID || cref.Chain()[1] != child.ID {
		t.Fatalf("a delegate's ref: %v %v", cref, ok)
	}
	p, err := resume(cref)
	if err != nil || p.ID() != ada.ID || p.Cred().Delegate != child.ID || len(p.Chain()) != 2 || p.Limits().CanDelegate {
		t.Fatalf("a live delegate: %+v %v", p, err)
	}
	short, err := testCred.Ref(cref.ID(), cref.Kind(), "", cref.Chain()[1:])
	if err != nil {
		t.Fatal(err)
	}
	ended("a chain that is not the delegate's", short)
	if _, err := a.Revoke(ctx, sess, root.ID); err != nil {
		t.Fatal(err)
	}
	ended("a delegate whose root was revoked", cref)

	// A transient link has no row: such a principal has no ref.
	link := access.Link("s via c", "", access.Holder{}, access.NoLimits)
	if q, err := sess.Narrow(link); err != nil {
		t.Fatal(err)
	} else if _, ok := q.Ref(); ok {
		t.Fatal("a principal with a transient link has a ref")
	}

	admin := person(t, a, "admin@example.com", true)
	if _, err := a.SetRole(ctx, admin.ID, "test", ada.ID, sysdb.RoleDisabled); err != nil {
		t.Fatal(err)
	}
	ended("a disabled person's session", func() access.Ref { r, _ := sess.Ref(); return r }())
}

// As (actor.call --as, D8): only an admin by audience, read-only unless
// write, the admin as the cause; a disabled or unknown person is not found.
func TestAs(t *testing.T) {
	ctx := context.Background()
	a, _ := accounts(t)
	ada := person(t, a, "ada@example.com", true)
	bea := person(t, a, "bea@example.com", false)
	cookie, _, err := a.CreateSession(ctx, ada.ID, host, "")
	if err != nil {
		t.Fatal(err)
	}
	admin, _, err := a.Authenticate(ctx, presented("", cookie))
	if err != nil {
		t.Fatal(err)
	}
	q, err := a.As(ctx, admin, "bea@example.com", false)
	if err != nil {
		t.Fatal(err)
	}
	if q.ID() != bea.ID || q.Cause() != ada.ID || q.Limits().Effects != access.EffectRead || q.IsSession() || q.Limits().CanDelegate {
		t.Fatalf("as bea: id %s, cause %s, limits %+v, session %v", q.ID(), q.Cause(), q.Limits(), q.IsSession())
	}
	if _, ok := q.Ref(); ok {
		t.Error("a call as someone else can be kept as a ref")
	}
	if w, err := a.As(ctx, admin, bea.ID, true); err != nil || w.Limits().Effects != access.EffectWrite {
		t.Fatalf("as bea --write: %v %+v", err, w.Limits())
	}
	if anon, err := a.As(ctx, admin, "anonymous", false); err != nil || anon.ID() != "" || anon.Cause() != ada.ID || anon.Limits().Effects != access.EffectRead {
		t.Fatalf("as anonymous: %v %s %+v", err, anon.Cause(), anon.Limits())
	}
	// Not an admin; an admin's delegate without admin power.
	beaCookie, _, _ := a.CreateSession(ctx, bea.ID, host, "")
	bp, _, _ := a.Authenticate(ctx, presented("", beaCookie))
	if _, err := a.As(ctx, bp, ada.ID, false); !errors.Is(err, identity.ErrNotAdmin) {
		t.Errorf("a member as someone else: %v", err)
	}
	_, narrow := mint(t, a, admin, identity.DelegateSpec{Name: "narrow"})
	np, err := auth(t, a, narrow)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.As(ctx, np, bea.ID, false); !errors.Is(err, identity.ErrNotAdmin) {
		t.Errorf("an admin's delegate without admin power as someone else: %v", err)
	}
	// Gone and disabled.
	if _, err := a.As(ctx, admin, "nobody@example.com", false); !errors.Is(err, sysdb.ErrNotFound) {
		t.Errorf("as nobody: %v", err)
	}
	if _, err := a.SetRole(ctx, ada.ID, "test", bea.ID, sysdb.RoleDisabled); err != nil {
		t.Fatal(err)
	}
	if _, err := a.As(ctx, admin, bea.ID, false); !errors.Is(err, sysdb.ErrNotFound) {
		t.Errorf("as a disabled account: %v", err)
	}
}
