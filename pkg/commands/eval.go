package commands

import (
	"context"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/jseval"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

func evalVerbs(e evalEnv) []*verbs.Verb {
	// Effect program: a read token may start it, because each verb the
	// program calls is checked as it runs, and MCP clients do not take it
	// for a read-only tool, because it may write.
	return []*verbs.Verb{verbs.Def[EvalIn, any]{Name: "eval", Doc: "Run a JavaScript program on the server with every verb in scope as slop.<group>.<verb>(args).", Effect: access.EffectProgram, Action: authz.Program,
		Run: func(req verbs.Req, in EvalIn) (any, error) {
			ctx := req.Context
			p := req.Principal
			if e.Cfg.EvalAdminsOnly() && !p.IsAdmin() {
				return nil, verbs.Errf("permission_denied", "eval is for admins on this server (eval.access: admins)")
			}
			return runEval(ctx, e, p, in.Source, in.Args, in.ReadOnly, in.TS)
		}}.Verb()}
}

// runEval runs a program in a worker process (pkg/jseval, SLOP3-029).
// Each verb it calls comes back here and is a separate, synchronous call
// with the caller's identity (via eval), so every check applies exactly as
// from the CLI; the worker holds no principal.
func runEval(ctx context.Context, e evalEnv, p access.Principal, source string, args any, readOnly, ts bool) (any, error) {
	if e.Pool == nil {
		return nil, verbs.Errf("unavailable", "eval has no worker pool on this server")
	}
	inner := p.Through("eval")
	job := jseval.Job{Who: evalWho(p), Source: source, Args: args, TS: ts, Verbs: evalScope(e.Verbs)}
	return e.Pool.Run(ctx, job, func(ctx context.Context, name string, a map[string]any) (any, error) {
		v, ok := e.Verbs.Get(name)
		if !ok || v.Name == "eval" {
			return nil, verbs.Errf("internal", "eval cannot call %s", name)
		}
		// Each step by its effect: a program (app.verb) may write.
		if readOnly && v.Effect != access.EffectRead {
			return nil, verbs.Errf("permission_denied", "%s may write, and this program is read-only", v.Name)
		}
		return e.Verbs.Call(ctx, inner, name, a)
	})
}

// evalWho is whose slots a program takes: the credential (the delegate,
// else the browser session, else the subject) and the person.
func evalWho(p access.Principal) jseval.Who {
	cred := "sub:" + p.ID()
	if id, _ := p.Token(); id != "" {
		cred = "dlg:" + id
	} else if c := p.Cred(); c.SessionID != "" {
		cred = "ses:" + c.SessionID
	}
	return jseval.Who{Credential: cred, Person: p.ID(), Admin: p.IsAdmin()}
}

// evalScope is every verb a program can call: all but eval itself.
func evalScope(t *verbs.Table) []jseval.VerbInfo {
	var out []jseval.VerbInfo
	for _, v := range t.All() {
		if v.Name == "eval" {
			continue
		}
		out = append(out, jseval.VerbInfo{Name: v.Name, Group: v.Group(), Short: v.Short()})
	}
	return out
}

// EvalIn is eval's input.
type EvalIn struct {
	Source   string `json:"source" jsonschema_description:"the program body; top-level return gives the result"`
	Args     any    `json:"args,omitempty" jsonschema_description:"passed to the program as args"`
	ReadOnly bool   `json:"readOnly,omitempty" jsonschema_description:"writing verbs throw permission_denied"`
	TS       bool   `json:"ts,omitempty" jsonschema_description:"the source is TypeScript: its types are removed before it runs (nothing is type-checked)"`
}
