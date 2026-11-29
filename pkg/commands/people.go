package commands

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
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
					out.Claims = chainClaims(p)
					out.About = aboutDelegate(p, out.Limits, out.Claims)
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
				if err != nil {
					return nil, err
				}
				if !in.All {
					rows = reachable(p, rows)
				}
				now := time.Now().UnixMilli()
				kept := rows[:0:0]
				for _, r := range rows {
					r.State = r.StateAt(now)
					if in.Live && r.State != "live" && r.State != "pairing" {
						continue
					}
					kept = append(kept, r)
				}
				rows = kept
				if !in.Tree {
					return rows, nil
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
				return DelegateNewOut{Secret: secret, Info: row, Note: expiryNote(req.Principal, spec.Lifetime, row), Keep: SecretKeep, Conduct: Conduct}, nil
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
		verbs.Def[DelegateShowIn, DelegateShowOut]{Name: "delegate.show", Doc: "One delegate in full: its limits, stores, claims, expiry and use, the chain above it and the live delegates made from it (which delegate rm would end too).", Action: authz.Account,
			Run: func(req verbs.Req, in DelegateShowIn) (DelegateShowOut, error) {
				return e.showDelegate(req, in.ID)
			}}.Verb(),
		verbs.Def[DelegateRmIn, DelegateRmOut]{Name: "delegate.rm", Doc: "Revoke a delegate and every delegate made from it (its subject or an admin); --dryRun lists what it would revoke and revokes nothing.", Effect: access.EffectWrite, Action: authz.Account,
			Run: func(req verbs.Req, in DelegateRmIn) (DelegateRmOut, error) {
				if in.DryRun {
					sh, err := e.showDelegate(req, in.ID)
					if err != nil {
						return DelegateRmOut{}, err
					}
					if sh.Delegate.RevokedAt != nil {
						return DelegateRmOut{}, verbs.Errf("not_found", "delegate %s is already revoked", in.ID)
					}
					out := DelegateRmOut{DryRun: true, Revoked: []string{in.ID}}
					for _, d := range sh.Below {
						out.Revoked = append(out.Revoked, d.ID)
					}
					return out, nil
				}
				revoked, err := e.People.Revoke(req.Context, req.Principal, in.ID)
				if err != nil {
					return DelegateRmOut{}, mintErr(err)
				}
				return DelegateRmOut{Revoked: revoked}, nil
			}}.Verb(),
		verbs.Def[PeopleLsIn, []sysdb.Person]{Name: "people.ls", Doc: "List people: users, or guests with --kind guest.", Action: authz.PlatformAdmin,
			Refused: "a store's owner or admin: slop grant ls <store> lists who holds what there, and slop explain can <store> view --subject <email|usr_…|@member|anonymous> says why someone can or cannot open it",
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
	Live bool `json:"live,omitempty" jsonschema_description:"only live ones (and ones waiting to be paired), not revoked or expired"`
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
	Claims      Claims     `json:"claims,omitempty" jsonschema_description:"facts for apps, keyed by app id: app='{json}' or a JSON object; each app's claims are a JSON object, which slop itself never reads"`
	Budget      *int64     `json:"budget,omitempty" jsonschema_description:"a cap on the model tokens slop meters for this delegate (input and output, through slop's own LLM capability: an app's sample or agent), its children's included; not the agent's own provider account or spend, which slop does not see; -1 = no cap of its own (default: the calling delegate's, or none)"`
}

// DelegateCodeIn is delegate.code's input.
type DelegateCodeIn struct {
	ID string `json:"id" slop:"pos=1" jsonschema_description:"the pairing delegate (dlg_…, from delegate pair or delegate ls)"`
}

// DelegateRmIn is delegate.rm's input.
type DelegateRmIn struct {
	ID     string `json:"id" slop:"pos=1"`
	DryRun bool   `json:"dryRun,omitempty" jsonschema_description:"revoke nothing: list the delegate and the live delegates made from it, which it would revoke"`
}

// DelegateShowIn is delegate.show's input.
type DelegateShowIn struct {
	ID string `json:"id" slop:"pos=1"`
}

// DelegateShowOut is delegate.show's result (round g-2 G2-13: auditing a
// tree took delegate ls --tree -o json, its claims cut in a table).
type DelegateShowOut struct {
	Delegate identity.DelegateRow   `json:"info"`  // as delegate new and pair name it (G3-13: one envelope)
	Above    []identity.DelegateRow `json:"above"` // its chain, root first, without it
	Below    []identity.DelegateRow `json:"below"` // the live delegates made from it, at any depth (each with depth)
}

// reachable is the rows p may see (identity.Accounts.Reaches): all of
// them for a session or an admin, else the caller's delegate and the ones
// made from it (round g-3 G3-0).
func reachable(p access.Principal, rows []identity.DelegateRow) []identity.DelegateRow {
	if p.IsAdmin() || p.Cred().Kind != access.CredDelegate {
		return rows
	}
	for _, r := range rows {
		if r.ID == p.Cred().Delegate && identity.IsLogin(r) {
			return rows
		}
	}
	parent := map[string]string{}
	for _, r := range rows {
		parent[r.ID] = r.Parent
	}
	self := p.Cred().Delegate
	out := []identity.DelegateRow{}
	for _, r := range rows {
		for cur, n := r.ID, 0; cur != "" && n < 64; cur, n = parent[cur], n+1 {
			if cur == self {
				out = append(out, r)
				break
			}
		}
	}
	return out
}

// showDelegate is delegate.show: the caller's own delegate (an admin: anyone's).
func (e peopleEnv) showDelegate(req verbs.Req, id string) (DelegateShowOut, error) {
	p := req.Principal
	who := p.ID()
	if p.IsAdmin() {
		who = ""
	}
	rows, err := e.People.Delegates(req.Context, who)
	if err != nil {
		return DelegateShowOut{}, err
	}
	// a delegate sees itself and below; the chain above it is the person's
	if seen := reachable(p, rows); !slices.ContainsFunc(seen, func(r identity.DelegateRow) bool { return r.ID == id }) &&
		slices.ContainsFunc(rows, func(r identity.DelegateRow) bool { return r.ID == id }) {
		return DelegateShowOut{}, &verbs.Error{Code: "permission_denied", Message: fmt.Sprintf("%s is not this delegate or one made from it: a delegate sees only itself and its own descendants", id),
			Extra: map[string]any{"fix": identity.OutsideSubtreeFix}}
	} else {
		rows = seen
	}
	byID := map[string]identity.DelegateRow{}
	for _, r := range rows {
		byID[r.ID] = r
	}
	d, ok := byID[id]
	if !ok {
		return DelegateShowOut{}, &verbs.Error{Code: "not_found", Message: "no delegate " + id + " of yours", Extra: map[string]any{"fix": "slop delegate ls --tree lists yours"}}
	}
	d.State = d.StateAt(time.Now().UnixMilli())
	out := DelegateShowOut{Delegate: d, Above: []identity.DelegateRow{}, Below: []identity.DelegateRow{}}
	for cur := d; cur.Parent != ""; {
		up, ok := byID[cur.Parent]
		if !ok {
			break
		}
		out.Above = append([]identity.DelegateRow{up}, out.Above...)
		cur = up
	}
	now := time.Now().UnixMilli()
	for _, r := range delegateTree(rows) {
		if r.ID == id {
			continue
		}
		for cur, depth := r, 1; cur.Parent != ""; depth++ {
			if cur.Parent == id {
				if r.Live(now) {
					r.Depth = depth
					out.Below = append(out.Below, r)
				}
				break
			}
			if cur, ok = byID[cur.Parent]; !ok {
				break
			}
		}
	}
	return out, nil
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
	// About leads (round g-2 G2-12): who a delegate is, in one line: its
	// name, its person, its stores, level, effects and expiry, its claims.
	About    string                     `json:"about,omitempty"`
	ID       string                     `json:"id"`
	Kind     string                     `json:"kind"`
	Person   *sysdb.Person              `json:"person,omitempty"`   // set only when there is one
	Delegate *string                    `json:"delegate,omitempty"` // the credential's delegate
	Chain    []string                   `json:"chain,omitempty"`    // its chain, root first
	Limits   *LimitsOut                 `json:"limits,omitempty"`   // the chain's meet
	Claims   map[string]json.RawMessage `json:"claims,omitempty"`   // by app: the nearest link's (what each app reads)
	Via      string                     `json:"via"`
}

// chainClaims is, for each app, the claims of the nearest link that has
// some: what that app's actor sees as ctx.visitor.claims.
func chainClaims(p access.Principal) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	for _, d := range p.Chain() {
		for app, c := range d.Claims() {
			out[app] = c
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// aboutDelegate is whoami's first line for a delegate.
func aboutDelegate(p access.Principal, l *LimitsOut, claims map[string]json.RawMessage) string {
	_, name := p.Token()
	person := p.ID()
	if pp := p.Subject().Person; pp != nil && pp.Name != "" {
		person = pp.Name
	}
	stores := "any store"
	if l.Stores != nil {
		stores = strings.Join(l.Stores, ", ")
	}
	s := fmt.Sprintf("you are %s, a delegate of %s: %s at most %s, effects %s", name, person, stores, l.MaxLevel, l.Effects)
	if l.ExpiresAt != nil {
		s += ", until " + time.UnixMilli(*l.ExpiresAt).UTC().Format("2006-01-02T15:04Z")
	}
	apps := []string{}
	for app := range claims {
		apps = append(apps, app)
	}
	sort.Strings(apps)
	for _, app := range apps {
		s += fmt.Sprintf("; claims for %s: %s", app, claims[app])
	}
	return s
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
	Info    identity.DelegateRow `json:"info"`
	Secret  string               `json:"secret"`
	Keep    string               `json:"keep"`           // what to do with the secret (round g-2 G2-12)
	Conduct string               `json:"conduct"`        // what the agent holding it does not do (round g-3 G3-A/B)
	Note    string               `json:"note,omitempty"` // its expiry was cut by its chain: which link, until when
}

// DelegatePairOut is delegate.pair's and delegate.code's result.
type DelegatePairOut struct {
	Info          identity.DelegateRow `json:"info"`
	Code          string               `json:"code"`          // exchanged once: slop auth pair <code>
	CodeExpiresAt int64                `json:"codeExpiresAt"` // ms
	Note          string               `json:"note,omitempty"`
	Next          string               `json:"next"`
}

// Conduct is what an agent holding a delegate does not do (round g-3
// G3-A/B: an agent signed in as the person, and another granted @member
// view on her lab, to see her page): delegate new and auth pair say it.
const Conduct = "the agent acts only as this delegate: it does not sign in as the person or use their login, and does not widen who can see a store (grants, policies, mounts) to look at a page; if the person needs to see a page, it asks them to open it. " + SecretRule + ". " + CredentialRule + " (" + ConductHelp + ")"

// CredentialRule is about every other credential on the machine (round g-5
// G5-A: an agent copied the person's model-provider credential file into
// each agent's home and printed it).
const CredentialRule = "Never read, copy or print a model provider's credentials (API keys, auth.json, .env files) or any other credential file in the environment, the person's or another agent's: if an agent needs a model account, the person sets it up for it"

// SecretRule is how a delegate's secret or pairing code travels (round g-4
// G4-12: an agent pasted four live secrets into its first reply).
const SecretRule = "Never paste a delegate's secret or a pairing code into a chat, a brief, an issue or a file others read, and never show it to the person in a reply: hand it to the agent by an environment variable (SLOP_TOKEN) or a file only the agent reads (slop delegate new --secretFile <path> writes one, mode 0600, and prints no secret)"

// ConductHelp is where Conduct is explained.
const ConductHelp = "slop help access-control"

// SecretKeep is what delegate new says about the secret it shows once.
const SecretKeep = "shown once: hand it to the agent's environment (SLOP_TOKEN, or a file only it reads: --secretFile <path> writes one and prints no secret), not into a chat, a brief, a reply or a committed file; anyone holding it acts as this delegate until it is revoked (slop delegate rm)"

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
	DryRun  bool     `json:"dryRun,omitempty"` // nothing was revoked: what would be
	Revoked []string `json:"revoked"`          // the delegate, then its live descendants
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
