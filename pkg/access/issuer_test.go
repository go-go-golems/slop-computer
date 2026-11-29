package access_test

import (
	"context"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/registry"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// issuers is a system.db with an admin, an owner and a store of theirs.
type issuers struct {
	t      *testing.T
	ctx    context.Context
	sys    *sysdb.DB
	people *identity.Accounts
	reg    *registry.Registry
	c      *access.Checker
	admin  sysdb.Person
	owner  sysdb.Person
}

func newIssuers(t *testing.T) *issuers {
	t.Helper()
	ctx := context.Background()
	d, err := sysdb.Open(ctx, filepath.Join(t.TempDir(), "system.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = d.Close() })
	cred, _, _ := accesstest.Minters()
	x := &issuers{t: t, ctx: ctx, sys: d, people: identity.NewAccounts(d, cred), reg: registry.NewRegistry(d)}
	x.c = &access.Checker{Dir: dir{x.reg, x.people}}
	if x.admin, _, err = x.people.SignInUser(ctx, "root@example.com", "", "sub-root", []string{"root@example.com"}, true); err != nil {
		t.Fatal(err)
	}
	x.owner = x.person("olga")
	if _, err := x.reg.AddStore(ctx, sysdb.StoreRow{ID: "notes", Owner: x.owner.ID, MadeBy: x.owner.ID}, "test"); err != nil {
		t.Fatal(err)
	}
	return x
}

func (x *issuers) person(name string) sysdb.Person {
	x.t.Helper()
	p, _, err := x.people.SignInUser(x.ctx, name+"@example.com", "", "sub-"+name, nil, true)
	if err != nil {
		x.t.Fatal(err)
	}
	return p
}

func (x *issuers) role(p sysdb.Person, role string) {
	x.t.Helper()
	if _, err := x.people.SetRole(x.ctx, x.admin.ID, "test", p.ID, role); err != nil {
		x.t.Fatal(err)
	}
}

// grant is by giving to subject level on notes.
func (x *issuers) grant(by, subject, level string) {
	x.t.Helper()
	if _, err := x.reg.SetGrant(x.ctx, by, "test", sysdb.Grant{Store: "notes", Subject: subject, Level: level}); err != nil {
		x.t.Fatal(err)
	}
}

// level is p's level on notes, as a session has it, with the trace.
func (x *issuers) level(p sysdb.Person) access.Decision {
	x.t.Helper()
	person, err := x.people.Person(x.ctx, p.ID)
	if err != nil {
		x.t.Fatal(err)
	}
	st, err := x.reg.StoreByID(x.ctx, "notes")
	if err != nil {
		x.t.Fatal(err)
	}
	return x.c.Level(x.ctx, accesstest.Person(person, ""), st)
}

func (x *issuers) want(p sysdb.Person, l rt.Level, why string) access.Decision {
	x.t.Helper()
	d := x.level(p)
	if d.Level != l {
		x.t.Fatalf("%s: %s holds %s, want %s\n%s", why, p.Email, d.Level, l, strings.Join(d.Trace, "\n"))
	}
	return d
}

func traced(d access.Decision, part string) bool {
	return slices.ContainsFunc(d.Trace, func(s string) bool { return strings.Contains(s, part) })
}

// SLOP3-028 D3: a grant counts only while its issuer still holds its
// level; it stops when the issuer loses it and counts again when they
// regain it, with a trace line saying why it was ignored.
func TestGrantDiesWithItsIssuersLevel(t *testing.T) {
	x := newIssuers(t)
	ada, bob := x.person("ada"), x.person("bob")
	x.grant(x.owner.ID, ada.ID, "admin")
	x.grant(ada.ID, bob.ID, "view")
	x.want(bob, rt.LevelView, "ada holds admin by the owner's grant")

	x.grant(x.owner.ID, ada.ID, "view") // still enough for a view grant
	x.want(bob, rt.LevelView, "ada holds view")
	x.grant(ada.ID, bob.ID, "interact") // more than ada holds
	d := x.want(bob, rt.LevelNone, "ada holds view, bob's grant is interact")
	if !traced(d, "ignored: its issuer "+ada.ID+" no longer holds interact") {
		t.Fatalf("no trace line for the ignored grant:\n%s", strings.Join(d.Trace, "\n"))
	}
	x.grant(x.owner.ID, ada.ID, "interact")
	x.want(bob, rt.LevelInteract, "ada regained interact")

	x.role(ada, sysdb.RoleDisabled)
	x.want(bob, rt.LevelNone, "ada is disabled")
	x.role(ada, sysdb.RoleMember)
	x.want(bob, rt.LevelInteract, "ada is a member again")

	// grant.ls says why, through GrantInactive.
	x.grant(x.owner.ID, ada.ID, "view")
	st, _ := x.reg.StoreByID(x.ctx, "notes")
	gs, _ := x.reg.Grants(x.ctx, "notes")
	for _, g := range gs {
		if g.Subject == bob.ID {
			if why := x.c.GrantInactive(x.ctx, g, st); why != "its issuer "+ada.ID+" no longer holds interact" {
				t.Fatalf("GrantInactive: %q", why)
			}
			if g.Issuer != ada.ID {
				t.Fatalf("issuer: %q", g.Issuer)
			}
		}
	}
}

// A grant issued by a member who was since removed from the store (their
// grant revoked), or who is gone from the server, stops counting.
func TestGrantOfARemovedMember(t *testing.T) {
	x := newIssuers(t)
	ada, bob, cara, dan := x.person("ada"), x.person("bob"), x.person("cara"), x.person("dan")
	x.grant(x.owner.ID, ada.ID, "interact")
	x.grant(ada.ID, bob.ID, "view")
	x.grant(x.owner.ID, cara.ID, "interact")
	x.grant(cara.ID, dan.ID, "interact")
	x.want(bob, rt.LevelView, "ada holds interact")
	x.want(dan, rt.LevelInteract, "cara holds interact")
	if _, err := x.reg.RemoveGrant(x.ctx, x.owner.ID, "test", "notes", cara.ID, ""); err != nil {
		t.Fatal(err)
	}
	x.want(dan, rt.LevelNone, "cara was removed from notes")
	x.want(bob, rt.LevelView, "ada's grant still counts")
	if _, err := x.sys.ExecContext(x.ctx, `DELETE FROM people WHERE id = ?`, ada.ID); err != nil {
		t.Fatal(err)
	}
	d := x.want(bob, rt.LevelNone, "ada is gone")
	if !traced(d, "its issuer "+ada.ID+" is gone") {
		t.Fatalf("trace:\n%s", strings.Join(d.Trace, "\n"))
	}
}

// The owner's, the system's and a platform admin's grants are unaffected
// while they stay owner and admin; an owner disabled takes theirs along.
func TestOwnerAndAdminGrantsSurvive(t *testing.T) {
	x := newIssuers(t)
	ada, bob, cara, dan := x.person("ada"), x.person("bob"), x.person("cara"), x.person("dan")
	x.grant(x.owner.ID, ada.ID, "admin")
	x.grant(x.admin.ID, bob.ID, "admin")
	x.grant("", cara.ID, "interact") // the kernel's: issuer system
	x.want(ada, rt.LevelAdmin, "the owner's grant")
	x.want(bob, rt.LevelAdmin, "an admin's grant")
	x.want(cara, rt.LevelInteract, "the system's grant")

	// A platform admin who is demoted no longer holds admin here: their
	// grants go with it, unless they hold the level some other way.
	x.grant(x.admin.ID, dan.ID, "view")
	x.grant(x.owner.ID, x.admin.ID, "view")
	x.role(x.admin, sysdb.RoleMember)
	x.want(bob, rt.LevelNone, "the demoted admin held admin by role")
	x.want(dan, rt.LevelView, "the demoted admin still holds view by the owner's grant")

	x.role(x.owner, sysdb.RoleDisabled)
	x.want(ada, rt.LevelNone, "the owner is disabled")
	x.want(cara, rt.LevelInteract, "the system's grant does not depend on the owner")
}

// Guide O8: grants cannot hold each other up. A grants B and B grants A
// (each also holding the level only through the other) ends in one step:
// neither counts. A chain through a grant that the owner did not issue
// ends there too: the issuer is judged by their other sources and the
// owner's grants alone.
func TestIssuerCyclesTerminate(t *testing.T) {
	x := newIssuers(t)
	ada, bob, cara, dan := x.person("ada"), x.person("bob"), x.person("cara"), x.person("dan")
	x.grant(ada.ID, bob.ID, "interact")
	x.grant(bob.ID, ada.ID, "interact")
	x.want(ada, rt.LevelNone, "a cycle")
	x.want(bob, rt.LevelNone, "a cycle")

	// With the owner behind one of them, the other's grant counts.
	x.grant(x.owner.ID, ada.ID, "interact")
	x.want(bob, rt.LevelInteract, "ada now holds interact by the owner's grant")
	x.want(ada, rt.LevelInteract, "ada by the owner's grant")

	// Depth two: bob's grant to ada is live (bob holds interact by ada's
	// grant, which the owner did not issue, and by nothing else), but
	// when bob is judged as an issuer only the owner's grants count: so
	// bob's grant to cara is ignored, and so is cara's to dan.
	x.grant(bob.ID, cara.ID, "view")
	x.grant(cara.ID, dan.ID, "view")
	x.want(cara, rt.LevelNone, "bob is judged without ada's grant")
	x.want(dan, rt.LevelNone, "cara holds nothing")
	x.grant(x.owner.ID, bob.ID, "view")
	x.want(cara, rt.LevelView, "bob now holds view by the owner's grant")
	x.want(dan, rt.LevelNone, "cara is judged without bob's grant")

	// A group grant from the owner is a source when judging.
	x.grant(x.owner.ID, "@member", "view")
	x.want(dan, rt.LevelView, "cara holds view by the owner's @member (and so does dan)")
}
