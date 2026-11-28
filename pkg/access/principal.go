// Package access answers who is acting (principals and audiences) and
// whether they may do something (levels, grants, rules, policy, LLM access).
package access

import (
	"slices"

	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Kinds of principal.
const (
	KindUser   = "user"
	KindGuest  = "guest"
	KindToken  = "token"
	KindStore  = "store"
	KindSystem = "system"
)

// Principal is whoever acts on a request or a turn.
type Principal struct {
	Kind    string        // user, guest, token, store, system; guest with an empty Person is an id-less visitor
	Person  *sysdb.Person // the user or guest (the token's user for tokens)
	TokenID string        // tokens only
	// TokenName is the name its person gave the token (tokens only), which
	// an actor sees as ctx.visitor.via.tokenName.
	TokenName string
	Scopes    []string // tokens only
	Store     string   // store principals: the store id
	// Trusted marks a store principal admitted by a live trust row (an
	// admin trusted its app with the module it is calling through): set
	// only by the module bridge, never from a request.
	Trusted bool
	Via     string // how the request came in: cli, http, eval, page, actor, ...
}

// PersonPrincipal is the principal a person acts as through via: a user, or
// a guest when the account is a guest's. It does not refuse a disabled
// account (its audience is none, so it holds nothing); code that
// authenticates someone refuses one before acting.
func PersonPrincipal(p sysdb.Person, via string) *Principal {
	kind := KindUser
	if p.Kind == "guest" {
		kind = KindGuest
	}
	return &Principal{Kind: kind, Person: &p, Via: via}
}

// ID is what logs and slop_principal() record: the person for users, guests
// and tokens (a token acts as its user), store:<id> for stores, "system".
func (p *Principal) ID() string {
	switch {
	case p == nil:
		return ""
	case p.Kind == KindSystem:
		return "system"
	case p.Kind == KindStore:
		return "store:" + p.Store
	case p.Person != nil:
		return p.Person.ID
	}
	return ""
}

// ViaLabel is the log's via column: the door, plus the token id for agents.
func (p *Principal) ViaLabel() string {
	v := p.Via
	if v == "" {
		v = "http"
	}
	if p.TokenID != "" {
		v += ":" + p.TokenID
	}
	return v
}

// Role is the platform role p acts with ("" for id-less guests, stores,
// system): the person's role, except that a token without the admin scope
// acts as a member even for an admin. The scope is the token's ceiling on
// the role, so admin-only verbs, an admin's level on every store and the
// right to push app code (D9) all need an admin token.
func (p *Principal) Role() string {
	if p == nil || p.Person == nil {
		return ""
	}
	if p.Kind == KindToken && p.Person.Role == sysdb.RoleAdmin && !slices.Contains(p.Scopes, sysdb.ScopeAdmin) {
		return sysdb.RoleMember
	}
	return p.Person.Role
}

// IsAdmin reports someone acting as an admin: a signed-in admin, an
// admin's token with the admin scope, or the kernel.
func (p *Principal) IsAdmin() bool {
	return p != nil && (p.Kind == KindSystem || p.Role() == sysdb.RoleAdmin || (p.Kind == KindStore && p.Trusted))
}

// HasScope reports whether a token carries a scope; sessions carry all.
// Scopes are ordered: admin implies write implies read.
func (p *Principal) HasScope(need string) bool {
	if p == nil || p.Kind != KindToken {
		return true
	}
	switch need {
	case sysdb.ScopeRead:
		return len(p.Scopes) > 0
	case sysdb.ScopeWrite:
		return slices.Contains(p.Scopes, sysdb.ScopeWrite) || slices.Contains(p.Scopes, sysdb.ScopeAdmin)
	case sysdb.ScopeAdmin:
		return slices.Contains(p.Scopes, sysdb.ScopeAdmin)
	}
	return false
}

// System is the kernel acting on its own behalf.
var System = &Principal{Kind: KindSystem, Via: "kernel"}
