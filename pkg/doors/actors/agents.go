package actors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/dop251/goja"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/actor"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/rt"
)

// use('agents') in actors (SLOP3-028 §8.6, §9.5): an app lets the person
// in the page pair an agent for themselves. The rules:
//
//   - The app declares "agents" in app.json capabilities, and the agents
//     policy cell is on for the caller's audience.
//   - The caller is a person in a session, with no chain: never a delegate
//     (an agent cannot mint agents through an app; it has delegate.new),
//     never a store event (an alarm, a reactor, another store's call), never
//     an admin's actor.call --as.
//   - The delegate is a root delegate of that person, held by a pairing
//     code, recorded as minted through the app (delegates.app).
//   - Its stores are the running store only (the store whose actor mints:
//     the app's own data, nothing the person holds elsewhere); its level at
//     most the person's own level there, view or interact; its effects read
//     or write; no admin power, no delegating; at most MaxAgentHours.
//   - Its claims are the running app's only: the object given is stored
//     under the app's id.
//   - Each pairing is allowed by the person in a confirmation slop words
//     (the shell's sheet: only a session allows it, never a delegate), once.
//
// ls and revoke see only the delegates this person minted through this
// app.

// MaxAgentHours bounds the lifetime of an agent paired through an app.
const MaxAgentHours = 30 * 24

// agentSpec is pair's argument, as the person is asked to allow it.
type agentSpec struct {
	Name    string          `json:"name"`
	Stores  []string        `json:"stores"`
	Level   string          `json:"level"`
	Effects string          `json:"effects"`
	Hours   int64           `json:"hours"`
	Budget  int64           `json:"budget"`
	Claims  json.RawMessage `json:"claims,omitempty"`
}

func (s *Door) agentsModule(a *actor.Actor) goja.Value {
	if !a.Manifest().Caps.Declared["agents"] || !a.AllowedAny("agents") {
		return nil
	}
	o := a.VM().NewObject()
	_ = o.Set("pair", func(arg goja.Value) goja.Value { return a.ToJS(s.agentsPair(a, arg)) })
	_ = o.Set("ls", func() goja.Value { return a.ToJS(s.agentsList(a)) })
	_ = o.Set("revoke", func(id string) goja.Value { return a.ToJS(s.agentsRevoke(a, id)) })
	return o
}

// agentsPerson is the caller when it is a person in a session, for op.
func (s *Door) agentsPerson(a *actor.Actor, op string) access.Principal {
	a.Need("agents")
	p := a.Principal()
	if !p.IsSession() || p.Subject().Person == nil {
		a.ThrowError(&actor.Error{Code: "permission_denied", Message: "agents." + op + " is for a person in the page (a session); this call came with " + credWords(p),
			Extra: map[string]any{"fix": "from the person's login: slop delegate ls lists the agents they paired (app shows through which), slop delegate rm <id> revokes one; the lab's page pairs new ones"}})
	}
	return p
}

// credWords says what came instead of a session.
func credWords(p access.Principal) string {
	switch {
	case p.Subject().Kind == access.SubjectStore:
		return "the store " + p.Subject().Store() + " acting on its own"
	case p.Cred().Kind == access.CredDelegate:
		id, _ := p.Token()
		return "a delegate (" + id + ")"
	case p.Cred().Kind == access.CredSession:
		return "a session passed on by a store or an admin"
	case p.ID() == "":
		return "nobody signed in"
	}
	return "a " + string(p.Cred().Kind)
}

func (s *Door) agentsPair(a *actor.Actor, arg goja.Value) map[string]any {
	p := s.agentsPerson(a, "pair")
	spec := s.agentSpecOf(a, arg)
	title := a.App()
	if m := a.Manifest(); m != nil && m.Title != "" {
		title = m.Title
	}
	args := map[string]any{}
	raw, _ := json.Marshal(spec)
	_ = json.Unmarshal(raw, &args)
	person := p.Subject().Person.ID
	c, ok := s.Confirm.CheckSaying(person, a.Visitor().View, a.App(), title, "agents.pair", args, agentWords(spec))
	if !ok {
		a.ThrowError(&actor.Error{Code: "confirmation_required", Message: title + " asks to " + c.Summary, Confirm: c.ID})
	}
	lvl, _ := rt.ParseLevel(spec.Level)
	ds := identity.DelegateSpec{Name: spec.Name, App: a.App(), Lifetime: time.Duration(spec.Hours) * time.Hour,
		Limits: access.Limits{Stores: spec.Stores, MaxLevel: lvl, Effects: access.Effect(spec.Effects), Budget: spec.Budget}}
	if len(spec.Claims) > 0 {
		ds.Claims = map[string]json.RawMessage{a.App(): spec.Claims}
	}
	row, code, err := s.People.StartPairing(context.Background(), p.Through("app:"+a.App()), ds)
	if err != nil {
		if me := (*identity.MintError)(nil); errors.As(err, &me) {
			a.Throw(me.Code, me.Message)
		}
		a.Throw("unavailable", err.Error())
	}
	s.Confirm.Spend(c.ID)
	out := agentOut(row, a.App())
	out["code"] = code
	return out
}

// agentSpecOf reads pair's argument: name (required), stores (default:
// the running store), level (interact), effects (write), hours (24),
// budget (-1: no cap of its own), claims (the app's own). It throws what
// the rules above refuse.
func (s *Door) agentSpecOf(a *actor.Actor, arg goja.Value) agentSpec {
	in, ok := a.FromJS(arg).(map[string]any)
	if !ok {
		a.Throw("invalid_argument", "pair takes {name, stores, level, effects, hours, budget, claims}")
	}
	own := a.Store().ID
	spec := agentSpec{Stores: []string{own}, Level: "interact", Effects: "write", Hours: 24, Budget: -1}
	for k, v := range in {
		switch k {
		case "name":
			spec.Name, _ = v.(string)
		case "stores":
			list, ok := v.([]any)
			if !ok {
				a.Throw("invalid_argument", "stores is a list of store ids")
			}
			spec.Stores = nil
			for _, x := range list {
				id, _ := x.(string)
				if id != own {
					a.Throw("permission_denied", fmt.Sprintf("an agent paired through %s may act on %s only, not %q: pair one for other stores with slop delegate pair", a.App(), own, x))
				}
				spec.Stores = []string{own}
			}
			if len(spec.Stores) == 0 {
				a.Throw("invalid_argument", "stores names at least one store")
			}
		case "level":
			spec.Level, _ = v.(string)
		case "effects":
			spec.Effects, _ = v.(string)
		case "hours":
			spec.Hours = intOf(a, k, v)
		case "budget":
			spec.Budget = intOf(a, k, v)
		case "claims":
			if v == nil {
				continue
			}
			if _, ok := v.(map[string]any); !ok {
				a.Throw("invalid_argument", "claims is an object: this app's claims (slop keeps them under "+a.App()+")")
			}
			spec.Claims, _ = json.Marshal(v)
		default:
			keys := []string{"name", "stores", "level", "effects", "hours", "budget", "claims"}
			a.Throw("invalid_argument", fmt.Sprintf("pair has no %q; it takes %s", k, strings.Join(keys, ", ")))
		}
	}
	spec.Name = strings.TrimSpace(spec.Name)
	if spec.Name == "" || len(spec.Name) > 80 {
		a.Throw("invalid_argument", "pair needs a name of at most 80 characters")
	}
	lvl, ok := rt.ParseLevel(spec.Level)
	if !ok || (lvl != rt.LevelView && lvl != rt.LevelInteract) {
		a.Throw("invalid_argument", "an agent paired through an app holds view or interact")
	}
	if mine, _ := rt.ParseLevel(a.Visitor().Level); lvl > mine {
		a.Throw("permission_denied", fmt.Sprintf("you hold %s on %s; an agent you pair holds at most that", orNothing(a.Visitor().Level), own))
	}
	if spec.Effects != string(access.EffectRead) && spec.Effects != string(access.EffectWrite) {
		a.Throw("invalid_argument", "effects is read or write")
	}
	if spec.Hours < 1 || spec.Hours > MaxAgentHours {
		a.Throw("invalid_argument", fmt.Sprintf("hours is between 1 and %d", MaxAgentHours))
	}
	if spec.Budget < -1 {
		a.Throw("invalid_argument", "budget is -1 (no cap of its own) or more model tokens")
	}
	return spec
}

func intOf(a *actor.Actor, name string, v any) int64 {
	var f float64
	switch n := v.(type) {
	case json.Number:
		x, err := n.Float64()
		if err != nil {
			a.Throw("invalid_argument", name+" is a number")
		}
		f = x
	case float64:
		f = n
	case int64:
		f = float64(n)
	default:
		a.Throw("invalid_argument", name+" is a number")
	}
	if f != math.Trunc(f) || math.Abs(f) > 1<<53 {
		a.Throw("invalid_argument", name+" is a whole number")
	}
	return int64(f)
}

func orNothing(level string) string {
	if level == "" {
		return "nothing"
	}
	return level
}

// agentWords is the confirmation's summary: what the person allows.
func agentWords(s agentSpec) string {
	w := fmt.Sprintf("pair an agent %q for you: %s on %s, effects %s, for %d hours", s.Name, s.Level, strings.Join(s.Stores, ", "), s.Effects, s.Hours)
	if s.Budget >= 0 {
		w += fmt.Sprintf(", at most %d model tokens", s.Budget)
	}
	if len(s.Claims) > 0 {
		c := string(s.Claims)
		if len(c) > 200 {
			c = c[:200] + "…"
		}
		w += ", claims " + c
	}
	return w
}

// agentOut is a delegate as the app sees it: its own claims only.
func agentOut(r identity.DelegateRow, app string) map[string]any {
	out := map[string]any{"id": r.ID, "name": r.Name, "holder": r.Holder, "stores": r.Stores, "level": r.MaxLevel,
		"effects": r.Effects, "budget": r.Budget, "spent": r.Spent, "createdAt": r.CreatedAt, "live": r.Live(time.Now().UnixMilli()),
		"claims": r.Claims[app]}
	for k, v := range map[string]*int64{"expiresAt": r.ExpiresAt, "codeExpiresAt": r.PairExpiresAt, "lastUsedAt": r.LastUsedAt, "revokedAt": r.RevokedAt} {
		if v != nil {
			out[k] = *v
		}
	}
	return out
}

func (s *Door) agentsList(a *actor.Actor) []map[string]any {
	p := s.agentsPerson(a, "ls")
	rows, err := s.People.Delegates(context.Background(), p.ID())
	if err != nil {
		a.Throw("unavailable", err.Error())
	}
	out := []map[string]any{}
	for _, r := range rows {
		if r.App == a.App() {
			out = append(out, agentOut(r, a.App()))
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i]["createdAt"].(int64) > out[j]["createdAt"].(int64) })
	return out
}

func (s *Door) agentsRevoke(a *actor.Actor, id string) []string {
	p := s.agentsPerson(a, "revoke")
	r, err := s.People.Delegate(context.Background(), id)
	if err != nil || r.Subject != p.ID() || r.App != a.App() {
		a.Throw("not_found", "no agent "+id+" paired through "+a.App())
	}
	revoked, err := s.People.Revoke(context.Background(), p.Through("app:"+a.App()), id)
	if err != nil {
		if me := (*identity.MintError)(nil); errors.As(err, &me) {
			a.Throw(me.Code, me.Message)
		}
		a.Throw("unavailable", err.Error())
	}
	return revoked
}
