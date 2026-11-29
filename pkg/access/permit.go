package access

import (
	"context"
	"errors"
	"fmt"

	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Op is what Decide is asked: may a principal act on one store, at least
// at a level, with an effect.
type Op struct {
	Store  string
	Need   rt.Level // the least level there (LevelNone: whatever it holds)
	Effect Effect   // read (the default), write, govern, or program (whose permit does not write)
	Admin  bool     // the caller must be an admin by audience
	Name   string   // the verb or use, for the trace
	Hidden bool     // a refusal reads as not_found
}

// Permit is proof that Decide ran (SLOP3-028 §10.3): a principal may act
// on one store, at the level decided, with the effect asked. Only Decide
// makes one; its fields are unexported, so no other package can fill one
// in, and its zero value permits nothing. The store takes writes only
// with a permit for itself, and reads from it who acts (the log), the
// level slop_level() sees and the right to change app code (D9).
type Permit struct {
	p     Principal
	store string
	level rt.Level
	write bool   // the effect asked reached write
	code  bool   // the right to change app code: the principal is an admin
	via   string // a label for the log's via column ("": the principal's)
	app   string // app@version running, for the log
}

// Store is the store the permit is for ("" for the zero permit).
func (pm Permit) Store() string { return pm.store }

// For reports a permit for store id.
func (pm Permit) For(id string) bool { return pm.store != "" && pm.store == id }

// Principal is who the permit was decided for.
func (pm Permit) Principal() Principal { return pm.p }

// ID is who acts, as the log records it.
func (pm Permit) ID() string { return pm.p.ID() }

// Cause is who made a store act as itself, for the log.
func (pm Permit) Cause() string { return pm.p.cause }

// Level is the level decided (capped by Cap), for slop_level().
func (pm Permit) Level() rt.Level { return pm.level }

// Writes reports a permit that may change the store: the effect asked
// was write or govern, within the principal's limits.
func (pm Permit) Writes() bool { return pm.write }

// Code reports the right to change app code (D9): an admin's, the kernel's.
func (pm Permit) Code() bool { return pm.code }

// ViaLabel is the log's via column.
func (pm Permit) ViaLabel() string {
	if pm.via != "" {
		return pm.via
	}
	return pm.p.ViaLabel()
}

// App is the app@version running, for the log.
func (pm Permit) App() string { return pm.app }

// Cap is the permit at no more than level l: a route's ceiling, a view's
// level. It never raises.
func (pm Permit) Cap(l rt.Level) Permit {
	pm.level = min(pm.level, l)
	return pm
}

// ReadOnly is the permit without its write.
func (pm Permit) ReadOnly() Permit {
	pm.write = false
	return pm
}

// Labelled is the permit with the log's labels: via ("" keeps the
// principal's) and the app@version running. Labels are not authority.
func (pm Permit) Labelled(via, app string) Permit {
	if via != "" {
		pm.via = via
	}
	pm.app = app
	return pm
}

// Decide is the one maker of permits (SLOP3-028 §10.3): it loads the
// store itself (a row passed in could say anything), applies the verb
// gate (the effect within the principal's limits, admin by audience) and
// p's level there. The decision carries the permit when it is OK. A
// refusal's last trace line says why; with op.Hidden, or when p holds
// nothing there, its code is not_found.
func (c *Checker) Decide(ctx context.Context, p Principal, op Op) (Decision, error) {
	st, err := c.Dir.StoreByID(ctx, op.Store)
	if errors.Is(err, sysdb.ErrNotFound) {
		return Decision{Code: "not_found", Trace: []string{"no store " + op.Store}}, nil
	}
	if err != nil {
		return Decision{}, err
	}
	eff := op.Effect
	if eff == "" {
		eff = EffectRead
	}
	name := op.Name
	if name == "" {
		name = "acting on " + op.Store
	}
	d := c.allowed(ctx, p, VerbSpec{Name: name, Effect: eff, Store: true, Level: op.Need, Admin: op.Admin}, &st)
	if d.OK && op.Need == rt.LevelSelf {
		d.OK, d.Code = false, "permission_denied"
		d.Trace = append(d.Trace, fmt.Sprintf("%s needs {self}: a rule decides it per document", name))
	}
	if !d.OK {
		if op.Hidden || d.Level == rt.LevelNone {
			d.Code = "not_found"
		}
		return d, nil
	}
	d.Permit = Permit{p: p, store: st.ID, level: d.Level, write: eff.rank() >= EffectWrite.rank(), code: p.IsAdmin()}
	return d, nil
}
