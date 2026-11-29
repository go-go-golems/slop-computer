package access_test

import (
	"context"
	"fmt"
	"math/rand"
	"reflect"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// memDir is a Directory in memory: stores, their grants, people, a clock.
type memDir struct {
	stores map[string]sysdb.StoreRow
	grants map[string][]sysdb.Grant
	people map[string]sysdb.Person
	now    int64
}

func (m *memDir) StoreByID(_ context.Context, id string) (sysdb.StoreRow, error) {
	st, ok := m.stores[id]
	if !ok {
		return st, sysdb.ErrNotFound
	}
	return st, nil
}

func (m *memDir) Grants(_ context.Context, store string) ([]sysdb.Grant, error) {
	return m.grants[store], nil
}

func (m *memDir) Person(_ context.Context, id string) (sysdb.Person, error) {
	p, ok := m.people[id]
	if !ok {
		return p, sysdb.ErrNotFound
	}
	return p, nil
}

func (m *memDir) NowMs() int64 { return m.now }

var (
	effects = []access.Effect{access.EffectNone, access.EffectRead, access.EffectWrite, access.EffectGovern}
	levels  = []rt.Level{rt.LevelNone, rt.LevelView, rt.LevelInteract, rt.LevelAdmin, rt.LevelOwner}
	storeID = []string{"s0", "s1", "s2", "s3"}
)

// randLimits is any limits value, nil stores included.
func randLimits(r *rand.Rand) access.Limits {
	l := access.Limits{
		MaxLevel:    levels[r.Intn(len(levels))],
		Effects:     effects[r.Intn(len(effects))],
		Admin:       r.Intn(2) == 0,
		CanDelegate: r.Intn(2) == 0,
		Budget:      int64(r.Intn(4)) - 1,
	}
	if r.Intn(3) > 0 {
		l.Expires = int64(r.Intn(3)) * 1000 // 0 (never), 1000 (ended at now 1500), 2000
	}
	if r.Intn(2) == 0 {
		l.Stores = []string{}
		for _, s := range storeID {
			if r.Intn(2) == 0 {
				l.Stores = append(l.Stores, s)
			}
		}
	}
	return l
}

// within draws limits inside lim, so that Narrow accepts them.
func within(r *rand.Rand, lim access.Limits) access.Limits {
	for {
		if l := lim.Meet(randLimits(r)); l.Within(lim) {
			return l
		}
	}
}

func rank(a access.Audience) int {
	switch a {
	case access.AudNone:
		return 0
	case access.AudGuest:
		return 1
	case access.AudMember:
		return 2
	case access.AudSubscriber:
		return 3
	case access.AudAdmin:
		return 4
	}
	return -1
}

// Meet is a meet: commutative, associative, idempotent, and never wider
// than either side.
func TestLimitsMeetIsAMeet(t *testing.T) {
	r := rand.New(rand.NewSource(28))
	for i := 0; i < 5000; i++ {
		a, b, c := randLimits(r), randLimits(r), randLimits(r)
		ab, ba := a.Meet(b), b.Meet(a)
		if !reflect.DeepEqual(ab, ba) {
			t.Fatalf("not commutative:\n%+v\n%+v\n%+v\n%+v", a, b, ab, ba)
		}
		if l, r := ab.Meet(c), a.Meet(b.Meet(c)); !reflect.DeepEqual(l, r) {
			t.Fatalf("not associative:\n%+v\n%+v\n%+v\n%+v\n%+v", a, b, c, l, r)
		}
		if !ab.Within(a) || !ab.Within(b) {
			t.Fatalf("wider than a side:\n%+v\n%+v\n%+v", a, b, ab)
		}
		if aa := a.Meet(a); !aa.Within(a) || !a.Meet(access.NoLimits).Within(a) {
			t.Fatalf("not idempotent: %+v %+v", a, aa)
		}
		if !a.Within(access.NoLimits) {
			t.Fatalf("wider than NoLimits: %+v", a)
		}
	}
}

// No derivation widens: for random people, grants and chains, a principal
// narrowed by a delegate within its limits holds no more on any store, has
// no wider limits, no higher audience, and passes the verb gate for no
// verb its original does not.
func TestNarrowNeverWidens(t *testing.T) {
	ctx := context.Background()
	r := rand.New(rand.NewSource(3028))
	roles := []string{sysdb.RoleMember, sysdb.RoleAdmin, sysdb.RolePending, sysdb.RoleDisabled}
	specs := []access.VerbSpec{
		{Name: "read", Effect: access.EffectRead},
		{Name: "write", Effect: access.EffectWrite},
		{Name: "govern", Effect: access.EffectGovern, Admin: true},
		{Name: "program", Effect: access.EffectProgram},
		{Name: "doc.read", Effect: access.EffectRead, Store: true, Level: rt.LevelView},
		{Name: "doc.write", Effect: access.EffectWrite, Store: true, Level: rt.LevelView},
		{Name: "store.admin", Effect: access.EffectWrite, Store: true, Level: rt.LevelAdmin},
		{Name: "store.root", Effect: access.EffectWrite, Store: true, Level: rt.LevelAdmin, Admin: true},
	}
	for i := 0; i < 400; i++ {
		person := sysdb.Person{ID: fmt.Sprintf("usr_%d", i), Kind: "user", Role: roles[r.Intn(len(roles))]}
		dir := &memDir{stores: map[string]sysdb.StoreRow{}, grants: map[string][]sysdb.Grant{},
			people: map[string]sysdb.Person{person.ID: person}, now: 1500}
		for _, s := range storeID {
			owner := "usr_other"
			if r.Intn(4) == 0 {
				owner = person.ID
			}
			dir.stores[s] = sysdb.StoreRow{ID: s, Owner: owner}
			if lv := levels[r.Intn(len(levels))]; lv != rt.LevelNone {
				subject := person.ID
				if r.Intn(2) == 0 {
					subject = "@member"
				}
				dir.grants[s] = []sysdb.Grant{{Store: s, Subject: subject, Level: lv.String(), Via: "direct"}}
			}
		}
		c := &access.Checker{Dir: dir}

		p := accesstest.Person(person, "test")
		for n := r.Intn(3); n > 0; n-- {
			d := accesstest.Delegate(access.DelegateRecord{ID: fmt.Sprintf("dlg_%d_%d", i, n), Subject: p.Subject(), Limits: within(r, p.Limits())})
			var err error
			if p, err = p.Narrow(d); err != nil {
				t.Fatalf("case %d: a delegate within the limits was refused: %v", i, err)
			}
		}
		d := access.Link("leaf", "", access.Holder{}, within(r, p.Limits()))
		q, err := p.Narrow(d)
		if err != nil {
			t.Fatalf("case %d: %v", i, err)
		}
		if !q.Limits().Within(p.Limits()) {
			t.Fatalf("case %d: limits widened: %+v -> %+v", i, p.Limits(), q.Limits())
		}
		if rank(c.AudienceOf(ctx, q)) > rank(c.AudienceOf(ctx, p)) || q.IsAdmin() && !p.IsAdmin() {
			t.Fatalf("case %d: audience widened: %s -> %s", i, c.AudienceOf(ctx, p), c.AudienceOf(ctx, q))
		}
		for _, s := range storeID {
			st := dir.stores[s]
			lp, lq := c.Level(ctx, p, st), c.Level(ctx, q, st)
			if lq.Level > lp.Level {
				t.Fatalf("case %d: level on %s widened: %s -> %s\n%v\n%v", i, s, lp.Level, lq.Level, lp.Trace, lq.Trace)
			}
			for _, v := range specs {
				if c.Allowed(ctx, q, v, &st).OK && !c.Allowed(ctx, p, v, &st).OK {
					t.Fatalf("case %d: %s on %s allowed only after narrowing", i, v.Name, s)
				}
			}
		}

		// A delegate that is not within the limits, or for someone else, is
		// refused.
		wide := randLimits(r)
		if _, err := p.Narrow(access.Link("wide", "", access.Holder{}, wide)); (err == nil) != wide.Within(p.Limits()) {
			t.Fatalf("case %d: Narrow(%+v) under %+v: %v", i, wide, p.Limits(), err)
		}
		if _, err := p.Narrow(accesstest.Delegate(access.DelegateRecord{ID: "dlg_s0", Subject: access.StoreSubject("s0"), Limits: within(r, p.Limits())})); err == nil {
			t.Fatalf("case %d: a delegate for another subject was accepted", i)
		}
	}
}

// An admin's token without the admin scope is a member: the admin-only
// verbs refuse it (saying why), and the @admin source does not apply, so
// it holds nothing on a stranger's store. With the admin scope it is an
// admin; a session is one.
func TestAdminTokenWithoutTheAdminScopeIsAMember(t *testing.T) {
	ctx := context.Background()
	ada := sysdb.Person{ID: "usr_ada", Kind: "user", Role: sysdb.RoleAdmin}
	dir := &memDir{stores: map[string]sysdb.StoreRow{"bobs": {ID: "bobs", Owner: "usr_bob"}},
		people: map[string]sysdb.Person{ada.ID: ada}, now: 1}
	c := &access.Checker{Dir: dir}
	st := dir.stores["bobs"]
	people := access.VerbSpec{Name: "people.ls", Effect: access.EffectRead, Admin: true}
	root := access.VerbSpec{Name: "sql.query", Effect: access.EffectRead, Store: true, Level: rt.LevelAdmin, Admin: true}
	for _, tc := range []struct {
		name   string
		p      access.Principal
		admin  bool
		level  rt.Level
		reason string
	}{
		{"session", accesstest.Person(ada, "office"), true, rt.LevelAdmin, ""},
		{"read,write,admin token", tokenPrincipal(ada, "tok_a", "a", []string{"read", "write", "admin"}, 0, 0, "cli"), true, rt.LevelAdmin, ""},
		{"read,write token", tokenPrincipal(ada, "tok_w", "w", []string{"read", "write"}, 0, 0, "cli"), false, rt.LevelNone, "needs a token with the admin scope"},
		{"read token", tokenPrincipal(ada, "tok_r", "r", []string{"read"}, 0, 0, "cli"), false, rt.LevelNone, "needs a token with the admin scope"},
	} {
		aud := c.AudienceOf(ctx, tc.p)
		if (aud == access.AudAdmin) != tc.admin || tc.p.IsAdmin() != tc.admin || (!tc.admin && aud != access.AudMember) {
			t.Errorf("%s: audience %s, IsAdmin %v", tc.name, aud, tc.p.IsAdmin())
		}
		if l := c.Level(ctx, tc.p, st); l.Level != tc.level {
			t.Errorf("%s: level on a stranger's store %s, want %s\n%v", tc.name, l.Level, tc.level, l.Trace)
		}
		for _, v := range []access.VerbSpec{people, root} {
			d := c.Allowed(ctx, tc.p, v, &st)
			if d.OK != tc.admin {
				t.Errorf("%s: %s allowed %v\n%v", tc.name, v.Name, d.OK, d.Trace)
			}
			if !tc.admin && !strings.Contains(d.Trace[len(d.Trace)-1], tc.reason) {
				t.Errorf("%s: %s refused with %q", tc.name, v.Name, d.Trace[len(d.Trace)-1])
			}
		}
	}
}

// The chain's ceilings: an ended link and a store outside a link's stores
// give none, MaxLevel caps, a token without scopes holds nothing; each is
// in the trace.
func TestChainCeilings(t *testing.T) {
	ctx := context.Background()
	ada := sysdb.Person{ID: "usr_ada", Kind: "user", Role: sysdb.RoleMember}
	dir := &memDir{stores: map[string]sysdb.StoreRow{"lab": {ID: "lab", Owner: "usr_ada"}, "home": {ID: "home", Owner: "usr_ada"}},
		people: map[string]sysdb.Person{ada.ID: ada}, now: 1000}
	c := &access.Checker{Dir: dir}
	base := accesstest.Person(ada, "cli")
	narrow := func(l access.Limits) access.Principal {
		p, err := base.Narrow(accesstest.Delegate(access.DelegateRecord{ID: "dlg_x", Name: "cell", Subject: base.Subject(), Limits: l}))
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	lim := access.NoLimits
	lim.MaxLevel, lim.Stores = rt.LevelInteract, []string{"lab"}
	cell := narrow(lim)
	for store, want := range map[string]rt.Level{"lab": rt.LevelInteract, "home": rt.LevelNone} {
		d := c.Level(ctx, cell, dir.stores[store])
		if d.Level != want || !strings.Contains(strings.Join(d.Trace, "\n"), "delegate cell") {
			t.Errorf("%s: %s\n%v", store, d.Level, d.Trace)
		}
	}
	ended := access.NoLimits
	ended.Expires = 1000 // ends at now
	if d := c.Level(ctx, narrow(ended), dir.stores["lab"]); d.Level != rt.LevelNone || !strings.Contains(strings.Join(d.Trace, "\n"), "has ended") {
		t.Errorf("ended: %s %v", d.Level, d.Trace)
	}
	none := tokenPrincipal(ada, "tok_0", "empty", nil, 0, 0, "cli")
	if d := c.Level(ctx, none, dir.stores["lab"]); d.Level != rt.LevelNone {
		t.Errorf("no scopes: %s %v", d.Level, d.Trace)
	}
	if d := c.Allowed(ctx, none, access.VerbSpec{Name: "whoami", Effect: access.EffectRead}, nil); d.OK {
		t.Errorf("a token without scopes passes the gate: %v", d.Trace)
	}
	if got := none.ViaLabel(); got != "cli:tok_0" {
		t.Errorf("ViaLabel %q", got)
	}
	if got := none.Through("eval").ViaLabel(); got != "eval:tok_0" {
		t.Errorf("ViaLabel through eval %q", got)
	}
}

// tokenPrincipal is person acting through a root delegate whose limits
// are those the scope words ask for (as a migrated token's are).
func tokenPrincipal(person sysdb.Person, id, name string, scopes []string, created, expires int64, door string) access.Principal {
	d := accesstest.Delegate(access.DelegateRecord{ID: id, Name: name, IssuedBy: person.ID, Subject: access.PersonSubject(person),
		Holder: access.Holder{Kind: access.HolderBearer}, Limits: access.ScopeLimits(scopes, expires), Created: created})
	p, err := accesstest.Person(person, door).Narrow(d)
	if err != nil {
		panic(err)
	}
	return p
}

// Decide is the one maker of permits: it loads the store itself, applies
// the gate and the level, and its permit carries the level, the effect
// and the code right (an admin's only). The zero permit permits nothing.
func TestDecide(t *testing.T) {
	ctx := context.Background()
	ada := sysdb.Person{ID: "usr_ada", Kind: "user", Role: sysdb.RoleAdmin}
	mia := sysdb.Person{ID: "usr_mia", Kind: "user", Role: sysdb.RoleMember}
	dir := &memDir{stores: map[string]sysdb.StoreRow{"s": {ID: "s", Owner: "usr_other"}},
		grants: map[string][]sysdb.Grant{"s": {{Store: "s", Subject: mia.ID, Level: "interact", Via: "direct"}}},
		people: map[string]sysdb.Person{ada.ID: ada, mia.ID: mia}, now: 1}
	c := &access.Checker{Dir: dir}
	if (access.Permit{}).For("s") || (access.Permit{}).For("") || (access.Permit{}).Writes() || (access.Permit{}).Code() {
		t.Fatal("the zero permit permits something")
	}
	d, err := c.Decide(ctx, accesstest.Person(mia, "cli"), access.Op{Store: "s", Need: rt.LevelView, Effect: access.EffectWrite})
	if err != nil || !d.OK || !d.Permit.For("s") || d.Permit.For("t") || d.Permit.Level() != rt.LevelInteract || !d.Permit.Writes() || d.Permit.Code() || d.Permit.ID() != mia.ID {
		t.Fatalf("mia writes s: %v %+v", err, d)
	}
	if d.Permit.Cap(rt.LevelView).Level() != rt.LevelView || d.Permit.Cap(rt.LevelOwner).Level() != rt.LevelInteract {
		t.Error("Cap raised or did not lower the level")
	}
	if d, _ := c.Decide(ctx, accesstest.Person(mia, "cli"), access.Op{Store: "s", Need: rt.LevelAdmin, Effect: access.EffectWrite}); d.OK || d.Permit.For("s") {
		t.Errorf("mia at admin: %+v", d)
	}
	if d, _ := c.Decide(ctx, accesstest.Person(mia, "cli"), access.Op{Store: "nope"}); d.OK || d.Code != "not_found" {
		t.Errorf("no store: %+v", d)
	}
	if d, _ := c.Decide(ctx, accesstest.Person(ada, "cli"), access.Op{Store: "s", Effect: access.EffectRead}); !d.OK || !d.Permit.Code() || d.Permit.Writes() {
		t.Errorf("an admin's read permit: %+v (code right, no write)", d)
	}
	// A read-only delegate gets no write permit at all.
	ro := tokenPrincipal(mia, "tok_r", "r", []string{"read"}, 0, 0, "cli")
	if d, _ := c.Decide(ctx, ro, access.Op{Store: "s", Effect: access.EffectWrite}); d.OK || !strings.Contains(d.Trace[len(d.Trace)-1], "write scope") {
		t.Errorf("a read-only delegate's write: %+v", d)
	}
}
