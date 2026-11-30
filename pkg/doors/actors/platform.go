package actors

import (
	"context"
	"strings"

	"github.com/dop251/goja"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/actor"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// platformOps maps app.json slop.platform entries to the verbs they call.
var platformOps = map[string]string{"stores.create": "store.new", "mounts.set": "mount.set", "grants.set": "grant.set"}

// platformModule is use('platform') in actors: an app that creates stores,
// sets mounts or grants. Each call goes through the bridge (the operation
// listed in app.json slop.platform, the policy on for the visitor's
// audience) and runs as the event's principal (the store itself for alarms
// and reactors) through the verb of the same meaning, so it can do only
// what they could. Unlike system and workshop, it answers within the turn.
func (s *Door) platformModule(a *actor.Actor) goja.Value {
	vm := a.VM()
	op := func(name string) func(goja.Value) goja.Value {
		return func(arg goja.Value) goja.Value {
			p := s.bridge(a, "platform", name, access.EffectWrite)
			ctx := context.Background()
			args, _ := a.FromJS(arg).(map[string]any)
			if args == nil {
				args = map[string]any{}
			}
			out, err := s.Verbs.Call(ctx, p, platformOps[name], args)
			if err != nil {
				code, msg := "actor_error", err.Error()
				if ve, ok := err.(*verbs.Error); ok {
					code, msg = ve.Code, ve.Message
				}
				a.Throw(code, msg)
			}
			return a.ToJS(out)
		}
	}
	o := vm.NewObject()
	for name := range platformOps {
		group, fn, _ := strings.Cut(name, ".")
		g, _ := o.Get(group).(*goja.Object)
		if g == nil {
			g = vm.NewObject()
			_ = o.Set(group, g)
		}
		_ = g.Set(fn, op(name))
	}
	return o
}
