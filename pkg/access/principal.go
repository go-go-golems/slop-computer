// Package access answers who is acting (principals and audiences) and
// whether they may do something (levels, grants, rules, policy, LLM access).
package access

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// SubjectKind says whose authority a principal acts with.
type SubjectKind string

// Kinds of subject. The zero value is nobody: a visitor without an id.
const (
	SubjectNone   SubjectKind = ""
	SubjectPerson SubjectKind = "person" // a user or a guest
	SubjectStore  SubjectKind = "store"  // a store's actor acting on its own
	SubjectSystem SubjectKind = "system" // the kernel
)

// Subject is whose authority a principal acts with (SLOP3-028 §7.1).
type Subject struct {
	Kind SubjectKind
	// ID is usr_… or vis_… for a person, store:<id> for a store, "system"
	// for the kernel, "" for nobody. Logs and grants record it.
	ID     string
	Person *sysdb.Person // persons only
}

// PersonSubject is a person acting as themselves.
func PersonSubject(p sysdb.Person) Subject {
	return Subject{Kind: SubjectPerson, ID: p.ID, Person: &p}
}

// StoreSubject is a store acting as itself.
func StoreSubject(id string) Subject { return Subject{Kind: SubjectStore, ID: "store:" + id} }

// SystemSubject is the kernel.
var SystemSubject = Subject{Kind: SubjectSystem, ID: "system"}

// Store is the store's id for a store subject, "" for any other.
func (s Subject) Store() string {
	if s.Kind != SubjectStore {
		return ""
	}
	return strings.TrimPrefix(s.ID, "store:")
}

// IsUser reports a signed-in person (not a guest).
func (s Subject) IsUser() bool { return s.Person != nil && s.Person.Kind != "guest" }

// IsGuest reports a guest's account (not a visitor without one).
func (s Subject) IsGuest() bool { return s.Person != nil && s.Person.Kind == "guest" }

// CredKind says what a caller presented to prove who they are.
type CredKind string

// Kinds of credential. The zero value is none.
const (
	CredNone     CredKind = ""
	CredSession  CredKind = "session"  // a browser's cookie: the person themselves
	CredDelegate CredKind = "delegate" // a bearer secret: a chain of delegates
	CredStore    CredKind = "store"    // a store acting on its own (alarms, reactors, setup)
	CredSystem   CredKind = "system"   // the kernel
)

// Cred is what a caller presented.
type Cred struct {
	Kind      CredKind
	SessionID string // the session row, when there is one
	Delegate  string // the last delegate's id
}

// HolderKind says who may present a delegate.
type HolderKind string

// Kinds of holder (SLOP3-028 §7.3).
const (
	HolderBearer  HolderKind = "bearer"  // whoever presents its secret
	HolderPairing HolderKind = "pairing" // a code exchanged once for a bearer secret
	HolderStore   HolderKind = "store"   // one store's actor, from inside slop
	HolderApp     HolderKind = "app"     // the actor of every store that runs one app
	HolderAdmin   HolderKind = "admin"   // an admin acting as someone else (identity.As): transient links only
)

// Holder names who may present a delegate.
type Holder struct {
	Kind HolderKind
	Ref  string
}

// Delegate is a ceiling held by someone: its holder may act as its
// subject, within its limits (SLOP3-028 §7.3). A personal token is a chain
// of one.
type Delegate struct {
	ID, Parent, Name, IssuedBy string
	Subject                    Subject
	Holder                     Holder
	Limits                     Limits
	Claims                     map[string]json.RawMessage // by app id; never read by slop's decisions
	Created, Revoked           int64                      // ms; Revoked 0 while live
}

// Live reports a delegate that is neither revoked nor expired at now (ms).
func (d Delegate) Live(now int64) bool {
	return d.Revoked == 0 && (d.Limits.Expires == 0 || now < d.Limits.Expires)
}

// Effect is what an operation does, ordered for limits: none < read <
// write < govern. Program is not on the ladder: a verb whose work is
// other verbs (eval, app.verb), each checked as it runs.
type Effect string

// Effects.
const (
	EffectNone    Effect = "none" // a limit only: may do nothing
	EffectRead    Effect = "read"
	EffectWrite   Effect = "write"
	EffectGovern  Effect = "govern"  // grants, roles, policy: an app's call needs the person's confirmation
	EffectProgram Effect = "program" // eval, app.verb: each step is checked as it runs
)

// rank orders the effects a limit can hold; "" is none.
func (e Effect) rank() int {
	switch e {
	case EffectRead:
		return 1
	case EffectWrite:
		return 2
	case EffectGovern:
		return 3
	}
	return 0
}

// Within reports whether e is allowed under a limit of lim. A program is
// always within: its steps are checked.
func (e Effect) Within(lim Effect) bool {
	return e == EffectProgram || e.rank() <= lim.rank()
}

// Limits is a delegate's ceiling. The zero value allows nothing on any
// store; NoLimits cuts nothing.
type Limits struct {
	Stores      []string // nil: any store; empty: none
	MaxLevel    rt.Level // owner: no cap
	Effects     Effect   // the highest effect allowed (a program verb is not compared)
	Admin       bool     // may use admin power (today's admin scope)
	Expires     int64    // ms; 0: never
	Budget      int64    // model tokens; -1: no cap of its own
	CanDelegate bool     // may mint stored delegates
}

// NoLimits is what a principal without a chain has (a session, a store,
// the kernel): nothing is cut.
var NoLimits = Limits{MaxLevel: rt.LevelOwner, Effects: EffectGovern, Admin: true, Budget: -1, CanDelegate: true}

// Meet is the narrower of a and b, field by field: the common stores, the
// lower level and effect, admin and delegation only if both, the earliest
// expiry and the smaller budget.
func (a Limits) Meet(b Limits) Limits {
	out := Limits{
		MaxLevel:    min(a.MaxLevel, b.MaxLevel),
		Effects:     a.Effects,
		Admin:       a.Admin && b.Admin,
		CanDelegate: a.CanDelegate && b.CanDelegate,
	}
	if b.Effects.rank() < a.Effects.rank() {
		out.Effects = b.Effects
	}
	if out.Effects.rank() == 0 {
		out.Effects = EffectNone
	}
	switch {
	case a.Stores == nil && b.Stores == nil:
	case a.Stores == nil:
		out.Stores = sortedSet(b.Stores)
	case b.Stores == nil:
		out.Stores = sortedSet(a.Stores)
	default:
		out.Stores = []string{}
		for _, s := range sortedSet(a.Stores) {
			if slices.Contains(b.Stores, s) {
				out.Stores = append(out.Stores, s)
			}
		}
	}
	switch {
	case a.Expires == 0:
		out.Expires = b.Expires
	case b.Expires == 0:
		out.Expires = a.Expires
	default:
		out.Expires = min(a.Expires, b.Expires)
	}
	switch {
	case a.Budget < 0:
		out.Budget = b.Budget
	case b.Budget < 0:
		out.Budget = a.Budget
	default:
		out.Budget = min(a.Budget, b.Budget)
	}
	return out
}

// Within reports whether a is no wider than b in any field.
func (a Limits) Within(b Limits) bool {
	switch {
	case a.MaxLevel > b.MaxLevel, a.Effects.rank() > b.Effects.rank(),
		a.Admin && !b.Admin, a.CanDelegate && !b.CanDelegate:
		return false
	case b.Expires != 0 && (a.Expires == 0 || a.Expires > b.Expires):
		return false
	case b.Budget >= 0 && (a.Budget < 0 || a.Budget > b.Budget):
		return false
	case b.Stores != nil && a.Stores == nil:
		return false
	}
	for _, s := range a.Stores {
		if b.Stores != nil && !slices.Contains(b.Stores, s) {
			return false
		}
	}
	return true
}

// Allows reports whether the limits let a principal act on store.
func (a Limits) Allows(store string) bool {
	return a.Stores == nil || slices.Contains(a.Stores, store)
}

func sortedSet(s []string) []string {
	out := slices.Clone(s)
	slices.Sort(out)
	return slices.Compact(out)
}

// ScopeLimits are the limits the device login's scope words ask for (and
// what the delegates migration gave each token): read lets it read, write
// write, admin use its person's admin power, and governance needs write
// and admin. No scopes hold nothing.
func ScopeLimits(scopes []string, expires int64) Limits {
	l := Limits{MaxLevel: rt.LevelOwner, Effects: EffectNone, Budget: -1, Expires: expires}
	has := func(s string) bool { return slices.Contains(scopes, s) }
	switch {
	case len(scopes) == 0:
		l.MaxLevel = rt.LevelNone
	case has(sysdb.ScopeWrite) && has(sysdb.ScopeAdmin):
		l.Effects = EffectGovern
	case has(sysdb.ScopeWrite):
		l.Effects = EffectWrite
	default:
		l.Effects = EffectRead
	}
	l.Admin = has(sysdb.ScopeAdmin)
	return l
}

// Principal is whoever acts on a request or a turn (SLOP3-028 §8.1): a
// subject, the credential it presented, the chain of delegates that
// narrowed it (root first; empty for a session), and how it travelled.
// It is a value: copies are cheap and a derivation never changes the
// original. The zero value is nobody, a visitor without an id.
type Principal struct {
	Subject Subject
	Cred    Cred
	Chain   []Delegate
	Door    string   // how the request came in: cli, http, mcp, page, office, actor, …; never a permission
	Steps   []string // derivations after the door: eval, app:<app>, …
	// Trusted marks a store principal admitted by a live trust row (an
	// admin trusted its app with the module it is calling through): set
	// only by the module bridge, never from a request.
	Trusted bool
	// Cause is, for a store acting as itself (the actor runtime's Self),
	// the id of the principal whose event made it act ("" for alarms and
	// setup): provenance for logs and callees, never authority.
	Cause string
}

// Ref refers to the credential a principal was authenticated with, for
// what outlives a request (a page view keeps one): identity.Resume loads
// exactly those rows again on each use. A ref of a credential that ended
// (signed out, revoked, expired) resumes to an error, and a ref never
// widens: its limits come from the rows, not from the ref.
type Ref struct {
	Subject   string   // the subject's id
	Kind      CredKind // none, session or delegate
	SessionID string   // a session's row
	Chain     []string // a delegate's chain of ids, root first
}

// ID is the subject's id.
func (r Ref) ID() string { return r.Subject }

// Ref is p's credential as a Ref, or false when p cannot be resumed from
// rows: a store or the kernel acting, or a chain with a transient link
// (one that has no row).
func (p Principal) Ref() (Ref, bool) {
	r := Ref{Subject: p.ID(), Kind: p.Cred.Kind}
	switch {
	case p.ID() == "":
		return Ref{}, true
	case p.Cred.Kind == CredSession && len(p.Chain) == 0 && p.Cred.SessionID != "":
		r.SessionID = p.Cred.SessionID
		return r, true
	case p.Cred.Kind == CredDelegate && len(p.Chain) > 0:
		for _, d := range p.Chain {
			if d.ID == "" {
				return Ref{}, false
			}
			r.Chain = append(r.Chain, d.ID)
		}
		return r, true
	}
	return Ref{}, false
}

// PersonPrincipal is a person acting as themselves (a session's principal)
// through door: a user, or a guest when the account is a guest's. It does
// not refuse a disabled account (its audience is none, so it holds
// nothing); code that authenticates someone refuses one before acting.
func PersonPrincipal(p sysdb.Person, door string) Principal { return personRoot(p, door) }

// StorePrincipal is a store acting as itself.
func StorePrincipal(id, door string) Principal { return storeRoot(id, door) }

// personRoot is a person acting as themselves, as their session does.
func personRoot(p sysdb.Person, door string) Principal {
	return Principal{Subject: PersonSubject(p), Cred: Cred{Kind: CredSession}, Door: door}
}

// storeRoot is a store acting as itself.
func storeRoot(id, door string) Principal {
	return Principal{Subject: StoreSubject(id), Cred: Cred{Kind: CredStore}, Door: door}
}

// anonymousRoot is a visitor who presented no credential.
func anonymousRoot() Principal { return Principal{} }

// ID is what logs and slop_principal() record: the person (a delegate acts
// as its person), store:<id> for stores, "system", "" for nobody.
func (p Principal) ID() string { return p.Subject.ID }

// Limits is the meet over the chain: NoLimits without one.
func (p Principal) Limits() Limits {
	l := NoLimits
	for _, d := range p.Chain {
		l = l.Meet(d.Limits)
	}
	return l
}

// IsSession reports a person in a browser: a session not narrowed by a
// transient link (a store calling another on their behalf).
func (p Principal) IsSession() bool { return p.Cred.Kind == CredSession && len(p.Chain) == 0 }

// Token is the credential's delegate id and that delegate's name, or ""
// when the credential is not a delegate. Transient links after it (a
// store passing the call on) do not rename it.
func (p Principal) Token() (id, name string) {
	if p.Cred.Kind != CredDelegate {
		return "", ""
	}
	for _, d := range p.Chain {
		if d.ID == p.Cred.Delegate {
			name = d.Name
		}
	}
	return p.Cred.Delegate, name
}

// Via is a copy of p that came in through door.
func (p Principal) Via(door string) Principal {
	p.Door = door
	return p
}

// Through is a copy of p with step appended to its steps: the same
// authority, labelled with how it travelled.
func (p Principal) Through(step string) Principal {
	p.Steps = append(slices.Clone(p.Steps), step)
	return p
}

// ErrWiden is Narrow's refusal.
var ErrWiden = errors.New("a delegate cannot widen its principal")

// Narrow is p with d appended to its chain: d must be for p's subject and
// within p's limits, so the result never holds more than p.
func (p Principal) Narrow(d Delegate) (Principal, error) {
	if d.Subject.Kind != p.Subject.Kind || d.Subject.ID != p.Subject.ID {
		return p, errors.New("a delegate must be for its principal's subject")
	}
	if !d.Limits.Within(p.Limits()) {
		return p, ErrWiden
	}
	p.Chain = append(slices.Clone(p.Chain), d)
	if d.ID != "" {
		p.Cred = Cred{Kind: CredDelegate, Delegate: d.ID}
	}
	return p, nil
}

// IsAdmin reports someone acting as an admin: the kernel, an admin whose
// chain (if any) allows admin power, or a store admitted by a trust row.
func (p Principal) IsAdmin() bool {
	switch p.Subject.Kind {
	case SubjectSystem:
		return true
	case SubjectStore:
		return p.Trusted
	case SubjectPerson:
		return p.Subject.Person != nil && p.Subject.Person.Role == sysdb.RoleAdmin && p.Limits().Admin
	}
	return false
}

// ViaLabel is the log's via column: the last step (eval, app:<app>) or
// else the door, plus the delegate's id when the credential is one.
func (p Principal) ViaLabel() string {
	v := p.Door
	if n := len(p.Steps); n > 0 {
		v = p.Steps[n-1]
	}
	if v == "" {
		v = "http"
	}
	if id, _ := p.Token(); id != "" {
		v += ":" + id
	}
	return v
}
