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
	"github.com/go-go-golems/slop-computer/pkg/registry"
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

// personRef reports whether an explain.can subject names a person (an
// email or a usr_… id), not a group, a store or anonymous.
func personRef(s string) bool {
	return !strings.HasPrefix(s, "@") && !strings.HasPrefix(s, "store:") && s != "anonymous"
}

// holdsOwnGrant reports whether the person subject names exists and owns
// store or holds a grant on it of their own. A store's admin sees these
// already (store show's owner, grant ls).
func (e actorEnv) holdsOwnGrant(ctx context.Context, store, subject string) bool {
	var per sysdb.Person
	var err error
	if strings.Contains(subject, "@") {
		per, err = e.K.People.PersonByEmail(ctx, subject)
	} else {
		per, err = e.K.People.Person(ctx, subject)
	}
	if err != nil {
		return false
	}
	if st, err := e.K.Registry.StoreByID(ctx, store); err == nil && st.Owner == per.ID {
		return true
	}
	gs, err := e.K.Registry.Grants(ctx, store)
	if err != nil {
		return false
	}
	for _, g := range gs {
		if g.Subject == per.ID {
			return true
		}
	}
	return false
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
			Run: func(req verbs.Req, in ExplainCanIn) (out ExplainCanOut, err error) {
				ctx := req.Context
				p := req.Principal
				who := access.Imagine(p)
				note := ""
				defer func() {
					if note != "" && err == nil {
						out.Trace = append([]string{note}, out.Trace...)
					}
				}()
				if s := in.Subject; s != "" {
					// a store's owner or admin asks about her own store
					// (round g-3 G3-11: why can Sam not open my lab?)
					if !p.IsAdmin() && s != p.ID() {
						d, err := e.K.Access.Decide(ctx, p, access.Op{Store: in.Store, Need: rt.LevelAdmin, Name: "explaining access", Hidden: true})
						if err != nil || !d.OK {
							return ExplainCanOut{}, &verbs.Error{Code: "permission_denied", Message: "only admins, and a store's owner or admins for that store, explain other people's access",
								Extra: map[string]any{"fix": "ask the store's owner, or explain your own access: slop explain can " + in.Store}}
						}
						// a person with no grant of their own on the store
						// is answered as any member without one, whether or
						// not the account exists: a store's admin learns
						// nothing about accounts (no probing by email)
						if personRef(s) && !e.holdsOwnGrant(ctx, in.Store, s) {
							q, _, _ := groupWhatIf("@member")
							who = q
							note = fmt.Sprintf("no grant of their own on %s (if they have an account): answered for any signed-in member without one; slop grant ls %s lists who holds what", in.Store, in.Store)
							s = ""
						}
					}
				}
				if s := in.Subject; s != "" && note == "" {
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
					// round g-2 G2-14: explain can lab-cw adopt
					return ExplainCanOut{}, &verbs.Error{Code: "invalid_argument", Message: fmt.Sprintf("unknown level %q: the levels are view, interact, admin and owner", lv),
						Extra: map[string]any{"fix": fmt.Sprintf("an actor's action is --action: slop explain can %s --action %s; an app's own rule (Grove's adopt) is the app's to explain: slop on %s --help", in.Store, lv, in.Store)}}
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
				out = ExplainCanOut{Ok: ok, Level: d.LevelName(), Need: ptr[string](need.String()), Audience: d.Audience, Groups: d.Audience.Groups(), Trace: d.Trace}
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
		verbs.Def[InviteNewIn, InviteNewOut]{Name: "invite.new", Doc: "Invite someone to a store: whoever opens the secret link gets view or interact (a guest if they are not signed in), issued by you, so it lasts while you hold that level. The secret is shown once; --email is recorded only (nothing is sent).", Effect: access.EffectWrite, Action: authz.StoreAdmin,
			Run: func(req verbs.Req, in InviteNewIn) (InviteNewOut, error) {
				ctx := req.Context
				p := req.Principal
				if _, _, err := e.open(ctx, p, in.Store, rt.LevelAdmin, "inviting"); err != nil {
					return InviteNewOut{}, err
				}
				lv := in.Level
				if lv == "" {
					lv = "view"
				}
				if in.Hours < 0 || in.Uses < 0 {
					return InviteNewOut{}, verbs.Errf("invalid_argument", "hours and uses are 0 (no bound) or more")
				}
				var until int64
				if h := in.Hours; h > 0 {
					until = time.Now().Add(time.Duration(h) * time.Hour).UnixMilli()
				}
				inv, secret, err := e.K.Registry.CreateInvite(ctx, p.ID(), p.ViaLabel(), registry.InviteSpec{
					Store: in.Store, Level: lv, Email: strings.TrimSpace(in.Email), ExpiresAt: until, MaxUses: int(in.Uses)})
				if err != nil {
					return InviteNewOut{}, verbs.Errf("invalid_argument", "%s", err.Error())
				}
				out := InviteNewOut{Invite: inv, Secret: secret}
				if u := in.URL; u != "" {
					sep := "?"
					if strings.Contains(u, "?") {
						sep = "&"
					}
					out.URL = ptr[string](u + sep + "k=" + url.QueryEscape(secret))
				}
				return out, nil
			}}.Verb(),
		verbs.Def[InviteLsIn, []sysdb.Invite]{Name: "invite.ls", Doc: "List a store's invitations (used: grants written through each; uses: those that still stand).", Action: authz.StoreAdmin,
			Run: func(req verbs.Req, in InviteLsIn) ([]sysdb.Invite, error) {
				ctx := req.Context
				if _, _, err := e.open(ctx, req.Principal, in.Store, rt.LevelAdmin, "reading invitations"); err != nil {
					return nil, err
				}
				return e.K.Registry.Invites(ctx, in.Store)
			}}.Verb(),
		verbs.Def[InviteRmIn, InviteRmOut]{Name: "invite.rm", Doc: "Revoke an invitation; the grants made through it end at once.", Effect: access.EffectWrite, Action: authz.StoreAdmin, StoreArg: "-",
			Run: func(req verbs.Req, in InviteRmIn) (InviteRmOut, error) {
				ctx := req.Context
				p := req.Principal
				inv, err := e.K.Registry.InviteByID(ctx, in.ID)
				if err != nil {
					return InviteRmOut{}, verbs.Errf("not_found", "no invite %s", in.ID)
				}
				if _, _, err := e.open(ctx, p, inv.Store, rt.LevelAdmin, "revoking invitations"); err != nil {
					return InviteRmOut{}, err
				}
				if _, err := e.K.Registry.RevokeInvite(ctx, p.ID(), p.ViaLabel(), inv.ID); err != nil {
					return InviteRmOut{}, err
				}
				return InviteRmOut{Revoked: inv.ID, Store: inv.Store}, nil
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

// InviteNewIn is invite.new's input.
type InviteNewIn struct {
	Store string `json:"store" slop:"pos=1"`
	Level string `json:"level,omitempty" jsonschema_description:"view or interact (default view)"`
	Email string `json:"email,omitempty" jsonschema_description:"whom it is for, recorded only (no mail is sent)"`
	Hours int64  `json:"hours,omitempty" jsonschema_description:"how long it opens and its grants last (0: until revoked)"`
	Uses  int64  `json:"uses,omitempty" jsonschema_description:"how many people it may let in (0: no bound)"`
	URL   string `json:"url,omitempty" jsonschema_description:"the page's address on a live host, to build the invitation's URL"`
}

// InviteLsIn is invite.ls's input.
type InviteLsIn struct {
	Store string `json:"store" slop:"pos=1"`
}

// InviteRmIn is invite.rm's input.
type InviteRmIn struct {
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

// InviteNewOut is invite.new's result.
type InviteNewOut struct {
	Invite sysdb.Invite `json:"invite"`
	Secret string       `json:"secret"`
	URL    *string      `json:"url,omitempty"`
}

// InviteRmOut is invite.rm's result.
type InviteRmOut struct {
	Revoked string `json:"revoked"`
	Store   string `json:"store"`
}

// GuestSweepOut is guest.sweep's result.
type GuestSweepOut struct {
	Deleted int `json:"deleted"`
}
