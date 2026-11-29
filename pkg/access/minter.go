package access

import (
	"errors"
	"fmt"
	"slices"
)

// minterKind is the kind of root a Minter makes.
type minterKind uint8

const (
	mintNone        minterKind = iota
	mintCredentials            // people and anonymous visitors, from what they presented: identity
	mintApps                   // a store acting as itself: the actor runtime's Self
	mintKernel                 // the kernel acting on its own account
)

func (k minterKind) String() string {
	switch k {
	case mintCredentials:
		return "credentials"
	case mintApps:
		return "apps"
	case mintKernel:
		return "kernel"
	}
	return "no"
}

// Minter makes roots (SLOP3-028 §10.2, §10.5): the only principals that do
// not derive from another. There are three kinds, and a Minter refuses
// roots of another kind: credentials (a session, a delegate chain, an
// anonymous visitor: identity holds it), apps (a store acting as itself:
// the actor runtime), the kernel (system: the kernel). The zero Minter
// makes nothing. Only the host calls NewMinters, once per server, and
// hands each its own; internal/archtest checks that no other package
// calls it or names the type, so every root in the running system comes
// from one of those three places.
type Minter struct{ kind minterKind }

// NewMinters is one server's three minters. Only pkg/host calls it.
func NewMinters() (credentials, apps, kernel Minter) {
	return Minter{mintCredentials}, Minter{mintApps}, Minter{mintKernel}
}

// ErrWrongMinter is a Minter's refusal of a root of another kind.
var ErrWrongMinter = errors.New("this minter does not make that kind of root")

// Root is a root principal: subject s, presenting c, narrowed by chain
// (stored delegates of s, root first), with cause as its provenance. It
// has no door: the door adds it.
//
//	credentials  a person with a session (no chain) or a delegate chain;
//	             an anonymous visitor (no subject, no credential, no chain)
//	apps         a store acting as itself (credential store, no chain)
//	kernel       the kernel (subject and credential system, no chain)
func (m Minter) Root(s Subject, c Cred, chain []Delegate, cause string) (Principal, error) {
	ok := false
	switch m.kind {
	case mintCredentials:
		switch s.Kind {
		case SubjectPerson:
			ok = s.Person != nil && s.Person.ID == s.ID &&
				((c.Kind == CredSession && len(chain) == 0) || (c.Kind == CredDelegate && len(chain) > 0))
		case SubjectNone:
			ok = s.ID == "" && c.Kind == CredNone && len(chain) == 0
		}
	case mintApps:
		ok = s.Kind == SubjectStore && s.Store() != "" && c.Kind == CredStore && len(chain) == 0
	case mintKernel:
		ok = s == SystemSubject && c.Kind == CredSystem && len(chain) == 0
	}
	if !ok {
		return Principal{}, fmt.Errorf("%w: the %s minter, subject %s %q, credential %s", ErrWrongMinter, m.kind, s.Kind, s.ID, c.Kind)
	}
	for _, d := range chain {
		if d.id == "" || d.subject.Kind != s.Kind || d.subject.ID != s.ID {
			return Principal{}, fmt.Errorf("%w: a root's chain is its subject's stored delegates", ErrWrongMinter)
		}
	}
	if c.Kind == CredDelegate && c.Delegate != chain[len(chain)-1].id {
		return Principal{}, fmt.Errorf("%w: a delegate credential is its chain's last link", ErrWrongMinter)
	}
	return Principal{subject: s.clone(), cred: c, chain: slices.Clone(chain), cause: cause, root: true}, nil
}

// Delegate is a stored delegate, as identity loads it from its row: only
// the credentials minter makes one with an id.
func (m Minter) Delegate(r DelegateRecord) (Delegate, error) {
	if m.kind != mintCredentials || r.ID == "" {
		return Delegate{}, fmt.Errorf("%w: a stored delegate needs the credentials minter and an id", ErrWrongMinter)
	}
	d := Delegate{id: r.ID, parent: r.Parent, name: r.Name, issuedBy: r.IssuedBy, subject: r.Subject.clone(),
		holder: r.Holder, limits: r.Limits.clone(), created: r.Created, revoked: r.Revoked}
	if r.Claims != nil {
		d.claims = Delegate{claims: r.Claims}.Claims()
	}
	return d, nil
}

// Ref is a credential reference identity sealed and unsealed (a preview
// row keeps one): only the credentials minter makes one from its parts.
func (m Minter) Ref(subject string, kind CredKind, sessionID string, chain []string) (Ref, error) {
	if m.kind != mintCredentials {
		return Ref{}, fmt.Errorf("%w: a ref needs the credentials minter", ErrWrongMinter)
	}
	return Ref{ok: true, subject: subject, kind: kind, sessionID: sessionID, chain: slices.Clone(chain)}, nil
}

// Trust is p, a store acting as itself, admitted as an admin by a live
// trust row (an admin trusted its app with the module it calls through):
// only the apps minter, for the actor runtime's module bridge, which
// checks the row first. Phase 5 replaces this with a trust delegate.
func (m Minter) Trust(p Principal) (Principal, error) {
	if m.kind != mintApps || p.Nobody() || p.subject.Kind != SubjectStore {
		return p, fmt.Errorf("%w: trust is the apps minter's, for a store", ErrWrongMinter)
	}
	p.trusted = true
	return p, nil
}
