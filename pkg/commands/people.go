package commands

import (
	"errors"
	"fmt"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

func peopleVerbs(e peopleEnv) []*verbs.Verb {
	return []*verbs.Verb{
		verbs.Def[WhoamiIn, WhoamiOut]{Name: "whoami", Doc: "Who this call acts as: person, role, and the delegate chain with its limits (slop explain can shows your audience and level on a store).", Action: authz.Account,
			Run: func(req verbs.Req, in WhoamiIn) (WhoamiOut, error) {
				p := req.Principal
				out := WhoamiOut{Kind: kindOf(p), ID: p.ID(), Via: p.ViaLabel()}
				if p.Subject().Person != nil {
					out.Person = p.Subject().Person
				}
				if id, _ := p.Token(); id != "" {
					out.Delegate = ptr[string](id)
					chain := []string{}
					for _, d := range p.Chain() {
						chain = append(chain, d.ID())
					}
					out.Chain = chain
					out.Limits = limitsOut(p.Limits())
				}
				return out, nil
			}}.Verb(),
		verbs.Def[DelegateLsIn, []identity.DelegateRow]{Name: "delegate.ls", Doc: "List your delegates, newest first, revoked ones too (--tree: each under its parent; admins: --all for everyone's).", Action: authz.Account,
			Run: func(req verbs.Req, in DelegateLsIn) ([]identity.DelegateRow, error) {
				ctx := req.Context
				p := req.Principal
				who := p.ID()
				if in.All {
					if !p.IsAdmin() {
						return nil, verbs.Errf("permission_denied", "only admins list everyone's delegates")
					}
					who = ""
				}
				rows, err := e.People.Delegates(ctx, who)
				if err != nil || !in.Tree {
					return rows, err
				}
				return delegateTree(rows), nil
			}}.Verb(),
		verbs.Def[DelegateNewIn, DelegateNewOut]{Name: "delegate.new", Doc: "Make a delegate: a secret that acts as you within limits (stores, level, effects, lifetime). From a delegate it is a narrower child that dies with it. Its secret is shown once.", Effect: access.EffectWrite, Action: authz.Account,
			Run: func(req verbs.Req, in DelegateNewIn) (DelegateNewOut, error) {
				spec, err := in.spec(req.Principal.Limits())
				if err != nil {
					return DelegateNewOut{}, err
				}
				row, secret, err := e.People.Mint(req.Context, req.Principal, spec)
				if err != nil {
					return DelegateNewOut{}, mintErr(err)
				}
				return DelegateNewOut{Secret: secret, Info: row, Note: expiryNote(req.Principal, spec.Lifetime, row)}, nil
			}}.Verb(),
		verbs.Def[DelegateNewIn, DelegatePairOut]{Name: "delegate.pair", Doc: "Make a delegate held by a pairing code instead of a secret: give the code to an agent, which exchanges it once, within 10 minutes, for its own secret (slop auth pair <code>); slop delegate code <id> gives it a fresh code until then. The limits are delegate new's.", Effect: access.EffectWrite, Action: authz.Account,
			Run: func(req verbs.Req, in DelegateNewIn) (DelegatePairOut, error) {
				spec, err := in.spec(req.Principal.Limits())
				if err != nil {
					return DelegatePairOut{}, err
				}
				row, code, err := e.People.StartPairing(req.Context, req.Principal, spec)
				if err != nil {
					return DelegatePairOut{}, mintErr(err)
				}
				return pairOut(row, code, expiryNote(req.Principal, spec.Lifetime, row)), nil
			}}.Verb(),
		verbs.Def[DelegateCodeIn, DelegatePairOut]{Name: "delegate.code", Doc: "A fresh pairing code for a delegate made with delegate pair whose code expired or was not exchanged yet (the old code stops working); from a session of its person or a delegate above it that can make delegates.", Effect: access.EffectWrite, Action: authz.Account,
			Run: func(req verbs.Req, in DelegateCodeIn) (DelegatePairOut, error) {
				row, code, err := e.People.NewPairCode(req.Context, req.Principal, in.ID)
				if err != nil {
					return DelegatePairOut{}, mintErr(err)
				}
				return pairOut(row, code, ""), nil
			}}.Verb(),
		verbs.Def[DelegateRmIn, DelegateRmOut]{Name: "delegate.rm", Doc: "Revoke a delegate and every delegate made from it (its subject or an admin).", Effect: access.EffectWrite, Action: authz.Account,
			Run: func(req verbs.Req, in DelegateRmIn) (DelegateRmOut, error) {
				revoked, err := e.People.Revoke(req.Context, req.Principal, in.ID)
				if err != nil {
					return DelegateRmOut{}, mintErr(err)
				}
				return DelegateRmOut{Revoked: revoked}, nil
			}}.Verb(),
		verbs.Def[PeopleLsIn, []sysdb.Person]{Name: "people.ls", Doc: "List people: users, or guests with --kind guest.", Action: authz.PlatformAdmin,
			Run: func(req verbs.Req, in PeopleLsIn) ([]sysdb.Person, error) {
				ctx := req.Context
				kind := in.Kind
				if kind == "" {
					kind = "user"
				}
				return e.People.People(ctx, kind)
			}}.Verb(),
		verbs.Def[PeopleRoleIn, sysdb.Person]{Name: "people.role", Effect: access.EffectGovern, Doc: "Set a user's role: pending, member, admin or disabled.", Action: authz.PlatformAdmin,
			Run: func(req verbs.Req, in PeopleRoleIn) (sysdb.Person, error) {
				ctx := req.Context
				p := req.Principal
				if in.ID == p.ID() && in.Role != sysdb.RoleAdmin {
					return sysdb.Person{}, verbs.Errf("invalid_argument", "you cannot demote yourself")
				}
				pp, err := e.People.SetRole(ctx, p.ID(), p.ViaLabel(), in.ID, in.Role)
				if errors.Is(err, sysdb.ErrNotFound) {
					return sysdb.Person{}, verbs.Errf("not_found", "no person %s", in.ID)
				}
				if err != nil {
					return sysdb.Person{}, verbs.Errf("invalid_argument", "%s", err.Error())
				}
				return pp, nil
			}}.Verb(),
		verbs.Def[LogSystemIn, []sysdb.LogEntry]{Name: "log.system", Doc: "The platform log: sign-ups, roles, tokens, grants, mounts, policy.", Action: authz.PlatformAdmin,
			Run: func(req verbs.Req, in LogSystemIn) ([]sysdb.LogEntry, error) {
				ctx := req.Context
				return e.Sys.Logs(ctx, int(or(in.Limit, 100)))
			}}.Verb(),
	}
}

// WhoamiIn is whoami's input.
type WhoamiIn struct {
}

// DelegateLsIn is delegate.ls's input.
type DelegateLsIn struct {
	All  bool `json:"all,omitempty" jsonschema_description:"every person's delegates (admins)"`
	Tree bool `json:"tree,omitempty" jsonschema_description:"each delegate under its parent, with its depth"`
}

// DelegateNewIn is delegate.new's input.
type DelegateNewIn struct {
	Name        string     `json:"name" slop:"pos=1"`
	Store       verbs.List `json:"store,omitempty" jsonschema_description:"the stores it may act on, comma-separated (default: the calling delegate's, or any). With a list it makes no new store, mount or policy; inside the stores it does what its level and each app's db rules allow"`
	Level       string     `json:"level,omitempty" jsonschema_description:"the most it holds on a store: view, interact, admin or owner (default: the calling delegate's, or owner)"`
	Effects     string     `json:"effects,omitempty" jsonschema_description:"the most it may do: read, write or govern (default: write, or less if the calling delegate has less)"`
	Admin       bool       `json:"admin,omitempty" jsonschema_description:"may use your admin power (platform admins; must expire within 90 days)"`
	CanDelegate bool       `json:"canDelegate,omitempty" jsonschema_description:"may make delegates of its own"`
	Hours       *int64     `json:"hours,omitempty" jsonschema_description:"lifetime in hours (instead of --days)"`
	Days        *int64     `json:"days,omitempty" jsonschema_description:"lifetime in days (default 30); 0 = no expiry (not with --admin)"`
	Claims      Claims     `json:"claims,omitempty" jsonschema_description:"facts for apps, keyed by app id: app='{json}' or a JSON object; slop itself never reads them"`
	Budget      *int64     `json:"budget,omitempty" jsonschema_description:"model tokens it may spend in all (input and output, as LLM usage counts them), its children's included; -1 = no cap of its own (default: the calling delegate's, or none)"`
}

// DelegateCodeIn is delegate.code's input.
type DelegateCodeIn struct {
	ID string `json:"id" slop:"pos=1" jsonschema_description:"the pairing delegate (dlg_…, from delegate pair or delegate ls)"`
}

// DelegateRmIn is delegate.rm's input.
type DelegateRmIn struct {
	ID string `json:"id" slop:"pos=1"`
}

// PeopleLsIn is people.ls's input.
type PeopleLsIn struct {
	Kind string `json:"kind,omitempty" jsonschema_description:"user or guest (default: user)"`
}

// PeopleRoleIn is people.role's input.
type PeopleRoleIn struct {
	ID   string `json:"id" slop:"pos=1"`
	Role string `json:"role" slop:"pos=2"`
}

// LogSystemIn is log.system's input.
type LogSystemIn struct {
	Limit *int64 `json:"limit,omitempty"`
}

// WhoamiOut is whoami's result.
type WhoamiOut struct {
	ID       string        `json:"id"`
	Kind     string        `json:"kind"`
	Person   *sysdb.Person `json:"person,omitempty"`   // set only when there is one
	Delegate *string       `json:"delegate,omitempty"` // the credential's delegate
	Chain    []string      `json:"chain,omitempty"`    // its chain, root first
	Limits   *LimitsOut    `json:"limits,omitempty"`   // the chain's meet
	Via      string        `json:"via"`
}

// LimitsOut is a chain's limits as whoami shows them.
type LimitsOut struct {
	Stores      []string `json:"stores"` // null: any store
	MaxLevel    string   `json:"maxLevel"`
	Effects     string   `json:"effects"`
	Admin       bool     `json:"admin"`
	CanDelegate bool     `json:"canDelegate"`
	ExpiresAt   *int64   `json:"expiresAt,omitempty"`
	Budget      *int64   `json:"budget,omitempty"` // the smallest budget of the chain (model tokens); absent: none
}

func limitsOut(l access.Limits) *LimitsOut {
	out := &LimitsOut{Stores: l.Stores, MaxLevel: l.MaxLevel.String(), Effects: string(l.Effects), Admin: l.Admin, CanDelegate: l.CanDelegate}
	if l.Budget >= 0 {
		out.Budget = &l.Budget
	}
	if l.Expires != 0 {
		out.ExpiresAt = &l.Expires
	}
	return out
}

// DelegateNewOut is delegate.new's result.
type DelegateNewOut struct {
	Info   identity.DelegateRow `json:"info"`
	Secret string               `json:"secret"`
	Note   string               `json:"note,omitempty"` // its expiry was cut by its chain: which link, until when
}

// DelegatePairOut is delegate.pair's and delegate.code's result.
type DelegatePairOut struct {
	Info          identity.DelegateRow `json:"info"`
	Code          string               `json:"code"`          // exchanged once: slop auth pair <code>
	CodeExpiresAt int64                `json:"codeExpiresAt"` // ms
	Note          string               `json:"note,omitempty"`
	Next          string               `json:"next"`
}

func pairOut(row identity.DelegateRow, code, note string) DelegatePairOut {
	return DelegatePairOut{Code: code, CodeExpiresAt: *row.PairExpiresAt, Info: row, Note: note,
		Next: fmt.Sprintf("the agent runs slop auth pair %s within %d minutes; the code works once. Expired or not used yet: slop delegate code %s gives a fresh one. For an agent you start later, slop delegate new hands you a secret instead", code, identity.PairMinutes, row.ID)}
}

// expiryNote says when a delegate's chain cut the lifetime it asked for
// (round g-1 P-12: --days 14 under a one-day login silently gave a day),
// naming the link that limits it.
func expiryNote(p access.Principal, life time.Duration, row identity.DelegateRow) string {
	if row.ExpiresAt == nil {
		return ""
	}
	got := *row.ExpiresAt
	if life > 0 && got >= row.CreatedAt+life.Milliseconds() {
		return ""
	}
	by := "the credential that made it"
	for _, l := range p.Chain() {
		if l.Limits().Expires == got {
			by = l.ID()
			if l.Name() != "" {
				by += " (" + l.Name() + ")"
			}
			break
		}
	}
	asked := "no expiry"
	if life > 0 {
		asked = fmt.Sprintf("in %d hours", life/time.Hour)
		if life >= identity.Day {
			asked = fmt.Sprintf("in %d days", life/identity.Day)
		}
	}
	return fmt.Sprintf("expires %s, not %s as asked: capped by %s, which expires then (a delegate never outlives the one that makes it)",
		time.UnixMilli(got).UTC().Format("2006-01-02T15:04Z"), asked, by)
}

// DelegateRmOut is delegate.rm's result.
type DelegateRmOut struct {
	Revoked []string `json:"revoked"` // the delegate, then its live descendants
}

// kindOf is whoami's kind: user, guest, delegate, store or system.
func kindOf(p access.Principal) string {
	switch {
	case p.Cred().Kind == access.CredDelegate:
		return "delegate"
	case p.Subject().Kind == access.SubjectStore:
		return "store"
	case p.Subject().Kind == access.SubjectSystem:
		return "system"
	case p.Subject().IsUser():
		return "user"
	}
	return "guest"
}
