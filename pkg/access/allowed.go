package access

import (
	"context"
	"fmt"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// VerbSpec is what Allowed needs from a verb: its name, its effect and its
// action's floor (authz.Of resolves the action; access does not import
// authz, which imports access).
type VerbSpec struct {
	Name   string
	Effect Effect
	Store  bool     // the action is on one store
	Level  rt.Level // the least level there
	Admin  bool     // the caller must be an admin
	// Outside: it writes outside every existing store (authz.Spec.Outside),
	// which a chain limited to some stores may not.
	Outside bool
}

// OutsideFix is what a credential limited to some stores is told when it
// tries to create a store or change the platform.
const OutsideFix = "a delegate limited to stores (--store) acts only on them: a store is made, mounted or the platform changed from a person's session (the browser) or a delegate without a store list (slop auth login)"

// On is the verb's Op on store id, for Decide.
func (v VerbSpec) On(id string) Op {
	return Op{Store: id, Need: v.Level, Effect: v.Effect, Admin: v.Admin, Name: v.Name}
}

// Allowed is the one verb gate (SLOP3-028 §9.2): the verb's effect against
// the chain's limits (a program is let start: each of its steps is
// checked), admin by audience, no writes outside a store for guests, and
// the floor on the store. st is nil when the verb is not on a store, or
// when its Run finds the store and checks it. A refusal's last trace line
// says why.
func (c *Checker) Allowed(ctx context.Context, p Principal, v VerbSpec, st *sysdb.StoreRow) Decision {
	return c.allowed(ctx, p, v, st)
}

// allowed is Allowed, for a principal or a what-if (Explain).
func (c *Checker) allowed(ctx context.Context, p Principal, v VerbSpec, st *sysdb.StoreRow) Decision {
	lim, aud := p.Limits(), c.AudienceOf(ctx, p)
	d := Decision{Audience: aud}
	deny := func(format string, args ...any) Decision {
		d.Code = "permission_denied"
		d.Trace = append(d.Trace, fmt.Sprintf(format, args...))
		return d
	}
	switch {
	case p.Nobody():
		return deny("nobody (no credential) may call %s", v.Name)
	case !v.Effect.Within(lim.Effects):
		switch {
		case lim.Effects.rank() == 0:
			return deny("this token has no scope")
		case v.Effect == EffectGovern:
			return deny("%s needs a token with the write and admin scopes", v.Name)
		}
		return deny("this token lacks the %s scope", v.Effect)
	case v.Outside && v.Effect != EffectRead && v.Effect != EffectProgram && lim.Stores != nil:
		d.Fix = OutsideFix
		return deny("%s acts outside the stores this delegate is limited to (%s)", v.Name, strings.Join(lim.Stores, ", "))
	case v.Admin && aud != AudAdmin:
		if p.subject.Person != nil && p.subject.Person.Role == sysdb.RoleAdmin {
			return deny("%s needs a token with the admin scope", v.Name)
		}
		return deny("%s is for admins", v.Name)
	case v.Effect != EffectRead && v.Effect != EffectProgram && aud == AudGuest && !v.Store:
		return deny("sign in to %s", v.Name)
	case !v.Store || st == nil:
		d.OK = true
		return d
	}
	d = c.Level(ctx, p, *st)
	d.Trace = append(d.Trace, fmt.Sprintf("%s needs %s", v.Name, v.Level))
	if d.Level >= v.Level {
		d.OK = true
		return d
	}
	d.Trace = append(d.Trace, fmt.Sprintf("%s < %s", d.Level, v.Level))
	d.Code = "permission_denied"
	if d.Level == rt.LevelNone {
		d.Code = "not_found"
	}
	return d
}
