package commands

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// subjectWhatIf is who explain.can asks about: a person by id or email,
// store:<id>, or "anonymous" (a visitor without a credential), imagined
// (access.WhatIf), so the answer can never act.
func (e kernelEnv) subjectWhatIf(ctx context.Context, subject string) (access.WhatIf, error) {
	switch {
	case subject == "anonymous":
		return access.ImagineAnonymous(), nil
	case strings.HasPrefix(subject, "store:"):
		return access.ImagineStore(strings.TrimPrefix(subject, "store:")), nil
	}
	var p sysdb.Person
	var err error
	if strings.Contains(subject, "@") {
		p, err = e.K.People.PersonByEmail(ctx, subject)
	} else {
		p, err = e.K.People.Person(ctx, subject)
	}
	if err != nil {
		// Agents typed --subject @member and --subject visitor (round 3).
		return access.WhatIf{}, verbs.Errf("not_found", "no person %s (--subject takes a person's usr_… id or email, store:<id>, or anonymous; explain can also takes @member or @admin)", subject)
	}
	return access.ImaginePerson(p), nil
}

// groupWhatIf is --subject @member or @admin for explain.can: a person of
// that role with an id no grant names, so only the group's grants count,
// "a member with no grants of their own". Four persona agents typed
// --subject @member (SLOP3-026, rounds 3-5). @guest is anonymous; @subscriber
// needs a real subscription, so it asks for a person. ok is false when s
// is not a group.
func groupWhatIf(s string) (w access.WhatIf, ok bool, err error) {
	switch s {
	case "@member", "@admin":
		role := strings.TrimPrefix(s, "@")
		return access.ImaginePerson(sysdb.Person{ID: "usr_any-" + role, Kind: "user", Name: "any " + role, Role: role}), true, nil
	case "@subscriber":
		return w, true, verbs.Errf("invalid_argument", "@subscriber depends on a subscription: name a subscriber (--subject usr_…)")
	case "@guest":
		return access.ImagineAnonymous(), true, nil
	}
	return w, false, nil
}

// accessVerbs are explain.can, share links and the guest sweep; table is
// the verb table explain.can --verb asks about.
func accessVerbs(e actorEnv, table *verbs.Table) []*verbs.Verb {
	return []*verbs.Verb{
		verbs.Def[ExplainCanIn, ExplainCanOut]{Name: "explain.can", Doc: "Explain whether someone (you, a person, store:<id> or anonymous) holds a level on a store, or may read/write a document path, with the trace.", Action: authz.Account,
			Run: func(req verbs.Req, in ExplainCanIn) (ExplainCanOut, error) {
				ctx := req.Context
				p := req.Principal
				who := access.Imagine(p)
				if s := in.Subject; s != "" {
					if !p.IsAdmin() && s != p.ID() {
						return ExplainCanOut{}, verbs.Errf("permission_denied", "only admins explain other people's access")
					}
					q, ok, err := groupWhatIf(s)
					if !ok {
						q, err = e.subjectWhatIf(ctx, s)
					}
					if err != nil {
						return ExplainCanOut{}, err
					}
					who = q
				}
				lv := in.Level
				if lv == "" {
					lv = "view"
				}
				need, ok := rt.ParseLevel(lv)
				if !ok {
					return ExplainCanOut{}, verbs.Errf("invalid_argument", "unknown level %q", lv)
				}
				id := in.Store
				st, err := e.K.Registry.StoreByID(ctx, id)
				if errors.Is(err, sysdb.ErrNotFound) {
					return ExplainCanOut{}, verbs.Errf("not_found", "no store %s", id)
				}
				if err != nil {
					return ExplainCanOut{}, err
				}
				if in.Verb != "" {
					// Exactly the dispatcher's gate (access.Allowed), so the
					// answer agrees with calling the verb.
					var v *verbs.Verb
					if table != nil {
						v, _ = table.Get(in.Verb)
					}
					if v == nil {
						return ExplainCanOut{}, verbs.Errf("invalid_argument", "no verb %q (slop help lists them)", in.Verb)
					}
					return explained(e.K.Access.Explain(ctx, who, v.Spec(), &st), nil), nil
				}
				d := e.K.Access.ExplainLevel(ctx, who, st)
				if act := authz.Action(in.Action); act != "" && !authz.Known(act) {
					return e.explainActorAction(ctx, id, in.Action, d)
				}
				if act := authz.Action(in.Action); act != "" {
					// The action's floor through the same gate, asked as a
					// read: an action names no effect (--verb checks one).
					spec, _ := authz.Of(act)
					d := e.K.Access.Explain(ctx, who, access.VerbSpec{Name: string(act), Effect: access.EffectRead,
						Store: spec.Store, Level: spec.Level, Admin: spec.Admin}, &st)
					if d.OK {
						d.Trace = append(d.Trace, fmt.Sprintf("%s: the floor holds", act))
					}
					return explained(d, &act), nil
				}
				if path := in.Path; path != "" {
					op := in.Op
					if op == "" {
						op = "read"
					}
					r, w := e.K.Rules(ctx, id).Need(path, who.ID())
					need = r
					if op == "write" {
						need = w
					}
					d.Trace = append(d.Trace, fmt.Sprintf("rule %s: %s needs %s", path, op, need))
				}
				ok = d.Level >= need && need != rt.LevelSelf
				if need == rt.LevelSelf {
					d.Trace = append(d.Trace, "only its own person ({self}) may do this")
				}
				out := ExplainCanOut{Ok: ok, Level: d.LevelName(), Need: ptr[string](need.String()), Audience: d.Audience, Groups: d.Audience.Groups(), Trace: d.Trace}
				if !ok {
					d.Trace = append(d.Trace, fmt.Sprintf("%s < %s", d.Level, need))
					out.Trace = d.Trace
					out.Code = ptr[string]("permission_denied")
					if d.Level == rt.LevelNone {
						out.Code = ptr[string]("not_found")
					}
				}
				return out, nil
			}}.Verb(),
		verbs.Def[LinkNewIn, LinkNewOut]{Name: "link.new", Doc: "Make a share link to a store: whoever opens it gets view or interact. The token is shown once.", Effect: access.EffectWrite, Action: authz.StoreOwner,
			Run: func(req verbs.Req, in LinkNewIn) (LinkNewOut, error) {
				ctx := req.Context
				p := req.Principal
				if _, _, err := e.open(ctx, p, in.Store, rt.LevelOwner, "sharing"); err != nil && !p.IsAdmin() {
					return LinkNewOut{}, err
				}
				lv := in.Level
				if lv == "" {
					lv = "view"
				}
				var until int64
				if d := in.Days; d > 0 {
					until = time.Now().Add(time.Duration(d) * 24 * time.Hour).UnixMilli()
				}
				l, token, err := e.K.Registry.CreateLink(ctx, p.ID(), p.ViaLabel(), in.Store, lv, until)
				if err != nil {
					return LinkNewOut{}, verbs.Errf("invalid_argument", "%s", err.Error())
				}
				out := LinkNewOut{Link: l, Token: token}
				if u := in.URL; u != "" {
					sep := "?"
					if strings.Contains(u, "?") {
						sep = "&"
					}
					out.URL = ptr[string](u + sep + "k=" + url.QueryEscape(token))
				}
				return out, nil
			}}.Verb(),
		verbs.Def[LinkLsIn, []sysdb.Link]{Name: "link.ls", Doc: "List a store's share links (uses: grants they gave that still stand).", Action: authz.StoreOwner,
			Run: func(req verbs.Req, in LinkLsIn) ([]sysdb.Link, error) {
				ctx := req.Context
				p := req.Principal
				if _, _, err := e.open(ctx, p, in.Store, rt.LevelOwner, "reading links"); err != nil && !p.IsAdmin() {
					return nil, err
				}
				return e.K.Registry.Links(ctx, in.Store)
			}}.Verb(),
		verbs.Def[LinkRmIn, LinkRmOut]{Name: "link.rm", Doc: "Revoke a share link; the access it gave ends at once.", Effect: access.EffectWrite, Action: authz.StoreOwner, StoreArg: "-",
			Run: func(req verbs.Req, in LinkRmIn) (LinkRmOut, error) {
				ctx := req.Context
				p := req.Principal
				l, err := e.K.Registry.LinkByID(ctx, in.ID)
				if err != nil {
					return LinkRmOut{}, verbs.Errf("not_found", "no link %s", in.ID)
				}
				if _, _, err := e.open(ctx, p, l.Store, rt.LevelOwner, "revoking links"); err != nil && !p.IsAdmin() {
					return LinkRmOut{}, err
				}
				if _, err := e.K.Registry.RevokeLink(ctx, p.ID(), p.ViaLabel(), l.ID); err != nil {
					return LinkRmOut{}, err
				}
				return LinkRmOut{Revoked: l.ID, Store: l.Store}, nil
			}}.Verb(),
		verbs.Def[GuestSweepIn, GuestSweepOut]{Name: "guest.sweep", Doc: "Delete guests unseen for 90 days (or --days), with their grants and private documents.", Effect: access.EffectWrite, Action: authz.PlatformAdmin,
			Run: func(req verbs.Req, in GuestSweepIn) (GuestSweepOut, error) {
				ctx := req.Context
				days := or(in.Days, identity.GuestDays)
				n, err := e.K.SweepGuests(ctx, time.Now().Add(-time.Duration(days)*24*time.Hour).UnixMilli())
				return GuestSweepOut{Deleted: n}, err
			}}.Verb(),
	}
}

// ExplainCanIn is explain.can's input.
type ExplainCanIn struct {
	Store   string `json:"store" slop:"pos=1"`
	Level   string `json:"level,omitempty" slop:"pos=2" jsonschema_description:"view, interact, admin or owner (default view)"`
	Subject string `json:"subject,omitempty" jsonschema_description:"usr_…, vis_…, an email, store:<id>, anonymous, or @member / @admin: any person of that role with no grants of their own (default: you)"`
	Path    string `json:"path,omitempty" jsonschema_description:"a document path: apply the app's rules"`
	Op      string `json:"op,omitempty" jsonschema_description:"read or write, with path (default read)"`
	Action  string `json:"action,omitempty" jsonschema_description:"a platform action (doc.write, store.admin, code.push, …) or an action of the store's actor (sign, addClip, …): may the subject run it"`
	Verb    string `json:"verb,omitempty" jsonschema_description:"a verb (docs.set, grant.set, …): would calling it on the store pass the dispatcher's gate, with your credential's limits"`
}

// explained is explain.can's answer for a gate decision.
func explained(d access.Decision, act *authz.Action) ExplainCanOut {
	out := ExplainCanOut{Ok: d.OK, Level: d.LevelName(), Action: act, Audience: d.Audience, Groups: d.Audience.Groups(), Trace: d.Trace}
	if !d.OK {
		out.Code = ptr[string](d.Code)
	}
	return out
}

// explainActorAction answers explain.can --action for an action of the
// store's actor: its requires against the caller's level, the same check
// actor.call, a page and app verbs meet before the action runs. A name that
// is neither a platform action nor an actor action lists both kinds.
func (e actorEnv) explainActorAction(ctx context.Context, store, action string, d access.Decision) (ExplainCanOut, error) {
	if e.A == nil {
		return ExplainCanOut{}, verbs.Errf("invalid_argument", "%q is not a platform action (%s)", action, authz.Examples())
	}
	need, declared, found := e.A.Requires(ctx, store, action)
	if !found {
		acts := e.A.Actions(ctx, store)
		sort.Strings(acts)
		have := "it has no actor"
		if len(acts) > 0 {
			have = "its actor's actions: " + strings.Join(acts, ", ")
		}
		return ExplainCanOut{}, verbs.Errf("invalid_argument", "%q is neither a platform action (%s) nor an action of %s (%s)", action, authz.Examples(), store, have)
	}
	if declared {
		d.Trace = append(d.Trace, fmt.Sprintf("action %s of %s's actor requires %s", action, store, need))
	} else {
		d.Trace = append(d.Trace, fmt.Sprintf("action %s of %s's actor declares no requires, so it needs admin", action, store))
	}
	ok := d.Level >= need
	out := ExplainCanOut{Ok: ok, Level: d.LevelName(), Need: ptr[string](need.String()), Action: ptr[authz.Action](authz.Action(action)), Audience: d.Audience, Groups: d.Audience.Groups()}
	if !ok {
		d.Trace = append(d.Trace, fmt.Sprintf("%s < %s", d.Level, need))
		out.Code = ptr[string]("permission_denied")
	}
	out.Trace = d.Trace
	return out, nil
}

// LinkNewIn is link.new's input.
type LinkNewIn struct {
	Store string `json:"store" slop:"pos=1"`
	Level string `json:"level,omitempty" slop:"pos=2" jsonschema_description:"view or interact (default view)"`
	Days  int64  `json:"days,omitempty" jsonschema_description:"how long it works (0: until revoked)"`
	URL   string `json:"url,omitempty" jsonschema_description:"the page's address on a live host, to build the link's URL"`
}

// LinkLsIn is link.ls's input.
type LinkLsIn struct {
	Store string `json:"store" slop:"pos=1"`
}

// LinkRmIn is link.rm's input.
type LinkRmIn struct {
	ID string `json:"id" slop:"pos=1"`
}

// GuestSweepIn is guest.sweep's input.
type GuestSweepIn struct {
	Days *int64 `json:"days,omitempty" jsonschema_description:"unseen for at least this many days (default 90)"`
}

// ExplainCanOut is explain.can's result.
type ExplainCanOut struct {
	Action   *authz.Action   `json:"action,omitempty"`
	Audience access.Audience `json:"audience"`
	Code     *string         `json:"code,omitempty"`
	Groups   []access.Group  `json:"groups"`
	Level    string          `json:"level"`
	Need     *string         `json:"need,omitempty"`
	Ok       bool            `json:"ok"`
	Trace    []string        `json:"trace"`
}

// LinkNewOut is link.new's result.
type LinkNewOut struct {
	Link  sysdb.Link `json:"link"`
	Token string     `json:"token"`
	URL   *string    `json:"url,omitempty"`
}

// LinkRmOut is link.rm's result.
type LinkRmOut struct {
	Revoked string `json:"revoked"`
	Store   string `json:"store"`
}

// GuestSweepOut is guest.sweep's result.
type GuestSweepOut struct {
	Deleted int `json:"deleted"`
}
