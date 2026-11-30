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

// clone is s with its own copy of the person, so that no caller can
// change a principal's person (its role) through a Subject it was given.
func (s Subject) clone() Subject {
	if s.Person != nil {
		p := *s.Person
		s.Person = &p
	}
	return s
}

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
// of one. Its fields are unexported: a stored delegate (one with an id,
// which a principal's credential and the log name) comes only from the
// credentials Minter, which identity holds; a transient link (no id: a
// binding's, an admin's --as) from Link. Either can only narrow (Narrow).
type Delegate struct {
	id, parent, name, issuedBy string
	subject                    Subject
	holder                     Holder
	limits                     Limits
	claims                     map[string]json.RawMessage // by app id; never read by slop's decisions
	created, revoked           int64                      // ms; revoked 0 while live
}

// DelegateRecord is a stored delegate as identity loads it, for
// Minter.Delegate.
type DelegateRecord struct {
	ID, Parent, Name, IssuedBy string
	Subject                    Subject
	Holder                     Holder
	Limits                     Limits
	Claims                     map[string]json.RawMessage
	Created, Revoked           int64
}

// Link is a transient link: a delegate with no id and no row, held by h
// and issued by issuedBy, for whichever principal it narrows (Narrow gives
// it that principal's subject). It ends with what it was made for.
func Link(name, issuedBy string, h Holder, l Limits) Delegate {
	return Delegate{name: name, issuedBy: issuedBy, holder: h, limits: l.clone()}
}

// ID is the delegate's id ("" for a transient link).
func (d Delegate) ID() string { return d.id }

// Parent is the delegate it was minted from ("" for a root delegate).
func (d Delegate) Parent() string { return d.parent }

// Name is the delegate's name.
func (d Delegate) Name() string { return d.name }

// IssuedBy is who made it.
func (d Delegate) IssuedBy() string { return d.issuedBy }

// Subject is whose authority it carries.
func (d Delegate) Subject() Subject { return d.subject.clone() }

// Holder is who may present it.
func (d Delegate) Holder() Holder { return d.holder }

// Limits is its own ceiling (a chain's is the meet of its links).
func (d Delegate) Limits() Limits { return d.limits.clone() }

// Claims is what apps attached to it, by app id (a copy).
func (d Delegate) Claims() map[string]json.RawMessage {
	if d.claims == nil {
		return nil
	}
	out := make(map[string]json.RawMessage, len(d.claims))
	for k, v := range d.claims {
		out[k] = slices.Clone(v)
	}
	return out
}

// Created is when it was minted (ms).
func (d Delegate) Created() int64 { return d.created }

// Revoked is when it was revoked (ms; 0 while live).
func (d Delegate) Revoked() int64 { return d.revoked }

// Live reports a delegate that is neither revoked nor expired at now (ms).
func (d Delegate) Live(now int64) bool {
	return d.revoked == 0 && (d.limits.Expires == 0 || now < d.limits.Expires)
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

// clone is l with its own stores slice.
func (a Limits) clone() Limits {
	if a.Stores != nil {
		a.Stores = slices.Clone(a.Stores)
	}
	return a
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

// Principal is whoever acts on a request or a turn (SLOP3-028 §8.1, §10.2):
// a subject, the credential it presented, the chain of delegates that
// narrowed it (root first; empty for a session), and how it travelled.
//
// It is opaque: no exported field, no exported constructor. Every principal
// is a root that a Minter made (a credential, the app itself, the kernel),
// or a derivation of one by Narrow, Through or Via, none of which adds
// authority. The zero value is nobody: it holds nothing on any store and
// passes no verb (an anonymous visitor is a root, identity's Anonymous).
// It is a value: copies are cheap and a derivation never changes the
// original; what the accessors return are copies.
type Principal struct {
	subject Subject
	cred    Cred
	chain   []Delegate
	door    string   // how the request came in: cli, http, mcp, page, office, actor, …; never a permission
	steps   []string // derivations after the door: eval, app:<app>, …
	// cause is, for a store acting as itself (the actor runtime's Self),
	// the id of the principal whose event made it act, and for an admin's
	// identity.As the admin: provenance for logs and callees, never
	// authority.
	cause string
	root  bool // a Minter made it, or what it derives from; false: nobody
}

// Subject is whose authority p acts with (a copy).
func (p Principal) Subject() Subject { return p.subject.clone() }

// Kind is the subject's kind.
func (p Principal) Kind() SubjectKind { return p.subject.Kind }

// Person is the subject's person (a copy), when the subject is one.
func (p Principal) Person() (sysdb.Person, bool) {
	if p.subject.Person == nil {
		return sysdb.Person{}, false
	}
	return *p.subject.Person, true
}

// Cred is what p presented.
func (p Principal) Cred() Cred { return p.cred }

// Chain is p's delegates, root first (a copy).
func (p Principal) Chain() []Delegate { return slices.Clone(p.chain) }

// Door is how the request came in.
func (p Principal) Door() string { return p.door }

// Steps are the derivations after the door (a copy).
func (p Principal) Steps() []string { return slices.Clone(p.steps) }

// Cause is who made p act: a store's Self names the event's principal, an
// admin's identity.As the admin. Provenance, never authority.
func (p Principal) Cause() string { return p.cause }

// Nobody reports the zero principal: no credential and no authority. An
// anonymous visitor is not nobody (it holds what @guest is given).
func (p Principal) Nobody() bool { return !p.root }

// Ref refers to the credential a principal was authenticated with, for
// what outlives a request (a page view keeps one): identity.Resume loads
// exactly those rows again on each use. A ref of a credential that ended
// (signed out, revoked, expired) resumes to an error, and a ref never
// widens: its limits come from the rows, not from the ref. Its fields are
// unexported: a ref comes from Principal.Ref, or from the credentials
// Minter (identity unsealing one it sealed), so no code can name someone's
// session or delegates by their ids. The zero Ref resumes nothing.
type Ref struct {
	ok        bool
	subject   string   // the subject's id
	kind      CredKind // none, session or delegate
	sessionID string   // a session's row
	chain     []string // a delegate's chain of ids, root first
}

// ID is the subject's id.
func (r Ref) ID() string { return r.subject }

// Kind is the credential's kind (none for an anonymous visitor).
func (r Ref) Kind() CredKind { return r.kind }

// SessionID is a session's row.
func (r Ref) SessionID() string { return r.sessionID }

// Chain is a delegate chain's ids, root first (a copy).
func (r Ref) Chain() []string { return slices.Clone(r.chain) }

// Valid reports a ref that Principal.Ref or a Minter made.
func (r Ref) Valid() bool { return r.ok }

// Ref is p's credential as a Ref, or false when p cannot be resumed from
// rows: nobody, a store or the kernel acting, or a chain with a transient
// link (one that has no row).
func (p Principal) Ref() (Ref, bool) {
	if p.Nobody() {
		return Ref{}, false
	}
	r := Ref{ok: true, subject: p.ID(), kind: p.cred.Kind}
	switch {
	case p.ID() == "" && len(p.chain) == 0:
		return Ref{ok: true}, true
	case p.cred.Kind == CredSession && len(p.chain) == 0 && p.cred.SessionID != "":
		r.sessionID = p.cred.SessionID
		return r, true
	case p.cred.Kind == CredDelegate && len(p.chain) > 0:
		for _, d := range p.chain {
			if d.id == "" {
				return Ref{}, false
			}
			r.chain = append(r.chain, d.id)
		}
		return r, true
	}
	return Ref{}, false
}

// personRoot is a person acting as themselves, as their session does
// (for what-ifs and the dead-link check inside this package; outside it a
// person's root comes from the credentials Minter).
func personRoot(p sysdb.Person, door string) Principal {
	return Principal{subject: PersonSubject(p), cred: Cred{Kind: CredSession}, door: door, root: true}
}

// storeRoot is a store acting as itself.
func storeRoot(id, door string) Principal {
	return Principal{subject: StoreSubject(id), cred: Cred{Kind: CredStore}, door: door, root: true}
}

// anonymousRoot is a visitor who presented no credential.
func anonymousRoot() Principal { return Principal{root: true} }

// nothing is what nobody's limits are: no store, no level, no effect.
var nothing = Limits{Stores: []string{}, MaxLevel: rt.LevelNone, Effects: EffectNone}

// ID is what logs and slop_principal() record: the person (a delegate acts
// as its person), store:<id> for stores, "system", "" for nobody and for
// an anonymous visitor.
func (p Principal) ID() string { return p.subject.ID }

// Limits is the meet over the chain: NoLimits without one, nothing for
// nobody.
func (p Principal) Limits() Limits {
	if p.Nobody() {
		return nothing.clone()
	}
	l := NoLimits
	for _, d := range p.chain {
		l = l.Meet(d.limits)
	}
	return l
}

// IsSession reports a person in a browser: a session not narrowed by a
// transient link (a store calling another on their behalf).
func (p Principal) IsSession() bool { return p.cred.Kind == CredSession && len(p.chain) == 0 }

// Token is the credential's delegate id and that delegate's name, or ""
// when the credential is not a delegate. Transient links after it (a
// store passing the call on) do not rename it.
func (p Principal) Token() (id, name string) {
	if p.cred.Kind != CredDelegate {
		return "", ""
	}
	for _, d := range p.chain {
		if d.id == p.cred.Delegate {
			name = d.name
		}
	}
	return p.cred.Delegate, name
}

// Budgets are the stored links of p's chain that have a model budget of
// their own (Limits.Budget >= 0), root first: the delegates a model call
// made as p charges besides its subject (SLOP3-028 §7.5 rule 5). A
// transient link has no row to charge, so it is never listed.
func (p Principal) Budgets() []string {
	var out []string
	for _, d := range p.chain {
		if d.id != "" && d.limits.Budget >= 0 {
			out = append(out, d.id)
		}
	}
	return out
}

// Via is a copy of p that came in through door.
func (p Principal) Via(door string) Principal {
	p.door = door
	return p
}

// Through is a copy of p with step appended to its steps: the same
// authority, labelled with how it travelled.
func (p Principal) Through(step string) Principal {
	p.steps = append(slices.Clone(p.steps), step)
	return p
}

// ErrWiden is Narrow's refusal.
var ErrWiden = errors.New("a delegate cannot widen its principal")

// Narrow is p with d appended to its chain: d must be for p's subject (a
// transient link takes it) and within p's limits, so the result never
// holds more than p. Nobody stays nobody.
func (p Principal) Narrow(d Delegate) (Principal, error) {
	if p.Nobody() {
		return p, errors.New("nobody cannot be narrowed")
	}
	if d.id == "" {
		d.subject = p.subject
	}
	if d.subject.Kind != p.subject.Kind || d.subject.ID != p.subject.ID {
		return p, errors.New("a delegate must be for its principal's subject")
	}
	if !d.limits.Within(p.Limits()) {
		return p, ErrWiden
	}
	p.chain = append(slices.Clone(p.chain), d)
	if d.id != "" {
		p.cred = Cred{Kind: CredDelegate, Delegate: d.id}
	}
	return p, nil
}

// IsAdmin reports someone acting as an admin: the kernel, or an admin
// whose chain (if any) allows admin power (a trust delegate is such a
// chain: its app acts as the admin who trusted it).
func (p Principal) IsAdmin() bool {
	switch {
	case p.Nobody():
		return false
	case p.subject.Kind == SubjectSystem:
		return true
	case p.subject.Kind == SubjectPerson:
		return p.subject.Person != nil && p.subject.Person.Role == sysdb.RoleAdmin && p.Limits().Admin
	}
	return false
}

// ViaLabel is the log's via column: the last step (eval, app:<app>) or
// else the door, plus the delegate's id when the credential is one.
func (p Principal) ViaLabel() string {
	v := p.door
	if n := len(p.steps); n > 0 {
		v = p.steps[n-1]
	}
	if v == "" {
		v = "http"
	}
	if id, _ := p.Token(); id != "" {
		v += ":" + id
	}
	return v
}
