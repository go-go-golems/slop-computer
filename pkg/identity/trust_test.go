package identity_test

import (
	"context"
	"errors"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// A trust delegate (SLOP3-028 §10.5 #4): the app's store, acting as
// itself, uses it as the trusting admin, read-only with admin power; it
// lapses while that admin is not one, and ends when revoked. Nothing else
// can act with it: not a person, not another store's principal, not a
// resumed chain.
func TestTrustDelegate(t *testing.T) {
	ctx := context.Background()
	a, _ := accounts(t)
	root := person(t, a, "root@example.com", true)
	ada := person(t, a, "ada@example.com", false)
	if _, err := a.SetRole(ctx, root.ID, "test", ada.ID, sysdb.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	ada, _ = a.Person(ctx, ada.ID)
	if _, err := a.Trust(ctx, accesstest.Person(ada, "cli"), "tool", "system", ""); err != nil {
		t.Fatal(err)
	}
	member := person(t, a, "mia@example.com", false)
	if _, err := a.Trust(ctx, accesstest.Person(member, "cli"), "tool", "workshop", ""); err == nil {
		t.Fatal("a member trusted an app")
	}

	self := accesstest.Store("s1").Via("actor")
	p, err := a.UseTrust(ctx, self, "tool", "system")
	if err != nil {
		t.Fatal(err)
	}
	l := p.Limits()
	if p.ID() != ada.ID || p.Cred().Kind != access.CredDelegate || len(p.Chain()) != 1 || p.Cause() != "store:s1" || p.Door() != "actor" ||
		l.Effects != access.EffectRead || !l.Admin || l.MaxLevel != rt.LevelAdmin || l.CanDelegate || !p.IsAdmin() {
		t.Fatalf("trust principal: id %s cred %+v chain %d cause %q door %q limits %+v", p.ID(), p.Cred(), len(p.Chain()), p.Cause(), p.Door(), l)
	}
	m, ok := a.ModuleTrust(ctx, "tool", "system")
	if !ok || !m.Current || m.Delegate != p.Cred().Delegate || m.GrantedBy != ada.ID || m.Config != "{}" {
		t.Fatalf("ModuleTrust: %+v %v", m, ok)
	}
	// Only the store acting as itself, and only for the module trusted.
	for _, q := range []access.Principal{accesstest.Person(ada, ""), p} {
		if _, err := a.UseTrust(ctx, q, "tool", "system"); !errors.Is(err, identity.ErrNotTrusted) {
			t.Fatalf("UseTrust from %s: %v", q.ID(), err)
		}
	}
	if _, err := a.UseTrust(ctx, self, "tool", "workshop"); !errors.Is(err, identity.ErrNotTrusted) {
		t.Fatalf("another module: %v", err)
	}
	// Never resumed as a chain.
	ref, err := testCred.Ref(ada.ID, access.CredDelegate, "", []string{m.Delegate})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.Resume(ctx, ref); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatalf("Resume of a trust delegate: %v", err)
	}

	// Ada demoted: it lapses (it still exists, so a default module's
	// restriction would hold); promoted again, it is current again.
	if _, err := a.SetRole(ctx, root.ID, "test", ada.ID, sysdb.RoleMember); err != nil {
		t.Fatal(err)
	}
	if _, err := a.UseTrust(ctx, self, "tool", "system"); !errors.Is(err, identity.ErrNotTrusted) {
		t.Fatalf("after demotion: %v", err)
	}
	if m, ok := a.ModuleTrust(ctx, "tool", "system"); !ok || m.Current || a.Trusted(ctx, "tool", "system") {
		t.Fatalf("after demotion: %+v %v", m, ok)
	}
	if _, err := a.SetRole(ctx, root.ID, "test", ada.ID, sysdb.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	if _, err := a.UseTrust(ctx, self, "tool", "system"); err != nil {
		t.Fatalf("promoted again: %v", err)
	}

	// Trusting again replaces it; untrusting revokes it.
	again, err := a.Trust(ctx, accesstest.Person(root, "cli"), "tool", "system", `{"x":1}`)
	if err != nil {
		t.Fatal(err)
	}
	if again.Delegate == m.Delegate || again.GrantedBy != root.ID || again.Config != `{"x":1}` {
		t.Fatalf("trusted again: %+v", again)
	}
	if old, _ := a.Delegate(ctx, m.Delegate); old.RevokedAt == nil {
		t.Fatal("the replaced trust delegate is not revoked")
	}
	if err := a.Untrust(ctx, accesstest.Person(root, "cli"), "tool", "system"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.UseTrust(ctx, self, "tool", "system"); !errors.Is(err, identity.ErrNotTrusted) {
		t.Fatalf("after untrust: %v", err)
	}
	if _, ok := a.ModuleTrust(ctx, "tool", "system"); ok {
		t.Fatal("ModuleTrust after untrust")
	}
	if err := a.Untrust(ctx, accesstest.Person(root, "cli"), "tool", "system"); !errors.Is(err, sysdb.ErrNotFound) {
		t.Fatalf("untrust twice: %v", err)
	}
}

// The trust delegates migration (017): each app_modules row becomes a
// trust delegate of its admin, held by its app, for its module, with its
// configuration; current as the row was (its admin still an admin, or the
// system's); app_modules is gone.
func TestTrustRowsMigrateToDelegates(t *testing.T) {
	ctx := context.Background()
	db := schemaBefore(t, "017",
		`INSERT INTO people (id, kind, email, role, created_at, last_seen_at) VALUES ('usr_ada', 'user', 'a@x', 'admin', 1, 1), ('usr_bo', 'user', 'b@x', 'member', 1, 1)`,
		`INSERT INTO app_modules (app, module, granted_by, granted_at, config) VALUES
			('tool', 'system', 'usr_ada', 5, '{}'), ('tool', 'database', 'usr_bo', 6, '{"readOnly":true}'), ('cat', 'fs', 'system', 7, '{}')`)
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name = 'app_modules'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("app_modules still there: %d %v", n, err)
	}
	a := identity.NewAccounts(db, testCred)
	ms, err := a.AppModules(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]identity.ModuleTrust{
		"cat fs":        {App: "cat", Module: "fs", Config: "{}", GrantedBy: "system", GrantedAt: 7, Current: true},
		"tool database": {App: "tool", Module: "database", Config: `{"readOnly":true}`, GrantedBy: "usr_bo", GrantedAt: 6, Current: false},
		"tool system":   {App: "tool", Module: "system", Config: "{}", GrantedBy: "usr_ada", GrantedAt: 5, Current: true},
	}
	if len(ms) != len(want) {
		t.Fatalf("trusts: %+v", ms)
	}
	for _, m := range ms {
		w := want[m.App+" "+m.Module]
		w.Delegate = m.Delegate
		if m != w {
			t.Fatalf("%s %s: %+v, want %+v", m.App, m.Module, m, w)
		}
		r, err := a.Delegate(ctx, m.Delegate)
		if err != nil || r.Holder != "app" || r.Subject != m.GrantedBy || r.Module != m.Module || r.Effects != "read" || !r.Admin || r.MaxLevel != "admin" || r.CanDelegate {
			t.Fatalf("%s's delegate: %+v %v", m.Module, r, err)
		}
	}
	if _, err := a.UseTrust(ctx, accesstest.Store("tool"), "tool", "system"); err != nil {
		t.Fatalf("the migrated trust: %v", err)
	}
}
