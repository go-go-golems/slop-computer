package commands

// delegate.new's arguments as a spec for identity.Mint, and the listing
// as a tree (SLOP3-028 phase 3).

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/invopop/jsonschema"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Claims are facts for apps, keyed by app id: a JSON object or, as the
// CLI passes one app's, the string app={json}.
type Claims map[string]json.RawMessage

// UnmarshalJSON accepts a JSON object keyed by app id or "app={json}".
func (c *Claims) UnmarshalJSON(b []byte) error {
	bad := errors.New(`claims are app='{json}' or a JSON object keyed by app id`)
	var s string
	if json.Unmarshal(b, &s) == nil {
		app, raw, ok := strings.Cut(s, "=")
		if !ok || strings.TrimSpace(app) == "" || !json.Valid([]byte(raw)) {
			return bad
		}
		*c = Claims{strings.TrimSpace(app): json.RawMessage(raw)}
		return nil
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(b, &m); err != nil {
		return bad
	}
	*c = m
	return nil
}

// JSONSchema is the claims' schema: an object, or one app's as a string.
func (Claims) JSONSchema() *jsonschema.Schema {
	return &jsonschema.Schema{OneOf: []*jsonschema.Schema{
		{Type: "object"},
		{Type: "string", Description: "app={json}"},
	}}
}

// spec is the delegate these arguments ask for. What is not given is the
// caller's own (stores, level, budget), effects default to write (or the
// caller's, when lower), and the lifetime to 30 days.
func (in DelegateNewIn) spec(caller access.Limits) (identity.DelegateSpec, error) {
	lim := access.Limits{Stores: caller.Stores, MaxLevel: caller.MaxLevel, Effects: access.EffectWrite,
		Admin: in.Admin, CanDelegate: in.CanDelegate, Budget: caller.Budget}
	if in.Store != nil {
		lim.Stores = []string(in.Store)
	}
	if in.Budget != nil {
		lim.Budget = *in.Budget
	}
	if in.Level != "" {
		l, ok := rt.ParseLevel(in.Level)
		if !ok {
			return identity.DelegateSpec{}, verbs.Errf("invalid_argument", "the level must be view, interact, admin or owner")
		}
		lim.MaxLevel = l
	}
	switch {
	case in.Effects != "":
		lim.Effects = access.Effect(in.Effects)
	case !access.EffectWrite.Within(caller.Effects):
		lim.Effects = caller.Effects
	}
	life := 30 * identity.Day
	switch {
	case in.Hours != nil && in.Days != nil:
		return identity.DelegateSpec{}, verbs.Errf("invalid_argument", "give --hours or --days, not both")
	case in.Hours != nil:
		life = time.Duration(*in.Hours) * time.Hour
	case in.Days != nil:
		life = time.Duration(*in.Days) * identity.Day
	}
	return identity.DelegateSpec{Name: in.Name, Limits: lim, Lifetime: life, Claims: in.Claims}, nil
}

// mintErr is identity's refusal as a verb error.
func mintErr(err error) error {
	var me *identity.MintError
	if errors.As(err, &me) {
		e := verbs.Errf(me.Code, "%s", me.Message)
		if me.Fix != "" {
			e.Extra = map[string]any{"fix": me.Fix}
		}
		return e
	}
	return err
}

// delegateTree orders rows (newest first) so each delegate follows its
// parent, with its depth; a delegate whose parent is not listed is a root
// of the listing.
func delegateTree(rows []identity.DelegateRow) []identity.DelegateRow {
	listed := map[string]bool{}
	for _, r := range rows {
		listed[r.ID] = true
	}
	kids := map[string][]identity.DelegateRow{}
	var roots []identity.DelegateRow
	for _, r := range rows {
		if r.Parent != "" && listed[r.Parent] {
			kids[r.Parent] = append(kids[r.Parent], r)
		} else {
			roots = append(roots, r)
		}
	}
	out := make([]identity.DelegateRow, 0, len(rows))
	var walk func(r identity.DelegateRow, depth int)
	walk = func(r identity.DelegateRow, depth int) {
		r.Depth = depth
		out = append(out, r)
		for _, k := range kids[r.ID] {
			walk(k, depth+1)
		}
	}
	for _, r := range roots {
		walk(r, 0)
	}
	return out
}
