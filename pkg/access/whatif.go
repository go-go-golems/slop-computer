package access

import (
	"context"

	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// WhatIf is an imagined principal (SLOP3-028 §10.4): explain.can asks
// "what would @member get?" and llm.usage "what is this person's
// audience?" with one. The Checker's Explain methods accept it; Allowed,
// Decide and the verb table take a Principal, so a what-if can never act.
// There is no way back from a WhatIf to a Principal.
type WhatIf struct{ p Principal }

// Imagine is p as a what-if: what p itself would get, asked without
// acting.
func Imagine(p Principal) WhatIf { return WhatIf{p: p} }

// ImaginePerson is person acting as themselves in a browser (a session,
// no delegate): what they hold, ignoring any credential's limits.
func ImaginePerson(person sysdb.Person) WhatIf { return WhatIf{p: personRoot(person, "")} }

// ImagineStore is store id's actor acting as itself.
func ImagineStore(id string) WhatIf { return WhatIf{p: storeRoot(id, "")} }

// ImagineAnonymous is a visitor who presented no credential (what @guest
// is given).
func ImagineAnonymous() WhatIf { return WhatIf{p: anonymousRoot()} }

// ID is the imagined subject's id.
func (w WhatIf) ID() string { return w.p.ID() }

// Explain is what Allowed would answer for the imagined principal.
func (c *Checker) Explain(ctx context.Context, w WhatIf, v VerbSpec, st *sysdb.StoreRow) Decision {
	return c.allowed(ctx, w.p, v, st)
}

// ExplainLevel is what Level would answer for the imagined principal.
func (c *Checker) ExplainLevel(ctx context.Context, w WhatIf, st sysdb.StoreRow) Decision {
	return c.Level(ctx, w.p, st)
}

// ExplainAudience is the imagined principal's audience.
func (c *Checker) ExplainAudience(ctx context.Context, w WhatIf) Audience {
	return c.AudienceOf(ctx, w.p)
}

// ExplainCan is what Can would answer for the imagined principal: "does
// anonymous hold view on this store?" is how a door asks whether a store
// is public.
func (c *Checker) ExplainCan(ctx context.Context, w WhatIf, store string, need rt.Level, what string, hidden bool) (Decision, sysdb.StoreRow, error) {
	return c.Can(ctx, w.p, store, need, what, hidden)
}
