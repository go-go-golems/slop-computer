package kernel

import (
	"context"
	"fmt"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/store"
)

// Open is the checked way from a principal to a store's data: p must hold
// need on store id (what names the use, for the decision's trace), and
// then the store is opened. hidden makes a refusal read as not_found. The
// decision carries a read permit (access.Checker.Decide): a write needs a
// permit decided for its effect, which the verb table hands a verb's Run.
//
// A refusal is not an error: it returns a nil store and the decision (its
// Code and Trace say why), and the caller words it for its door. Store,
// unchecked, is for the kernel's own work and for code that already holds
// a permit (a view, an actor's own store).
func (k *Kernel) Open(ctx context.Context, p access.Principal, id string, need rt.Level, what string, hidden bool) (*store.Store, access.Decision, error) {
	d, err := k.Access.Decide(ctx, p, access.Op{Store: id, Need: need, Name: what, Hidden: hidden})
	if err != nil || !d.OK {
		return nil, d, err
	}
	s, err := k.Store(ctx, id)
	return s, d, err
}

// Permit is a write permit for p on store id at whatever level p holds
// there, for writes the kernel makes on someone's behalf (a store's meta
// when it is created or retyped): access.Checker.Decide, refused when p's
// limits do not reach write.
func (k *Kernel) Permit(ctx context.Context, p access.Principal, id string) (access.Permit, error) {
	d, err := k.Access.Decide(ctx, p, access.Op{Store: id, Effect: access.EffectWrite, Name: "writing " + id})
	if err != nil {
		return access.Permit{}, err
	}
	if !d.OK {
		return access.Permit{}, fmt.Errorf("%s: %s", d.Code, d.Trace[len(d.Trace)-1])
	}
	return d.Permit, nil
}

// systemPermit is the kernel's own permit for store id (activation, the
// guest sweep), labelled with via and the app running.
func (k *Kernel) systemPermit(ctx context.Context, id, via, app string) (access.Permit, error) {
	pm, err := k.Permit(ctx, k.system, id)
	return pm.Labelled(via, app), err
}
