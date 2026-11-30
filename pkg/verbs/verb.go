// Package verbs is the table of every operation of the platform: the
// machinery only (SLOP3-010 PR 1). The commands live with their owners
// (pkg/commands until their domains take them) and are registered into a
// Table by the host; the CLI, the HTTP API, MCP and eval programs are all
// generated from that table. This package imports only core packages.
package verbs

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/invopop/jsonschema"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
)

// Arg describes one argument.
type Arg struct {
	Name     string `json:"name"`
	Type     string `json:"type"` // string, int, bool, json
	Pos      int    `json:"pos,omitempty"`
	Required bool   `json:"required,omitempty"`
	Doc      string `json:"doc,omitempty"`
}

// Verb is one operation.
type Verb struct {
	Name string `json:"name"` // group.name
	Doc  string `json:"doc"`
	Args []Arg  `json:"args"`
	// Action is what the verb does; Call checks its floor before Run. For
	// an action on a store, StoreArg names the argument holding the store
	// ("store" when empty); "-" means the store is found from other
	// arguments, and Run checks it.
	Action   authz.Action `json:"action"`
	StoreArg string       `json:"-"`
	Refused  string       `json:"-"` // the gate's fix when it refuses (Def.Refused)
	// Effect is what the verb does: read, write, govern (an app's call
	// needs the person's confirmation) or program (eval, app.verb: each
	// verb it runs is checked). A credential's limits cap it; Register
	// defaults it to read. Stream says the result arrives in parts
	// (Req.Emit), then whole.
	Effect access.Effect `json:"effect,omitempty"`
	Stream bool          `json:"stream,omitempty"`
	// Input and Output (SLOP3-009) are the argument and result schemas. A
	// typed verb (Def) has both; an untyped one has neither.
	Input  *jsonschema.Schema `json:"input,omitempty"`
	Output *jsonschema.Schema `json:"output,omitempty"`

	Run Run `json:"-"`
}

// Run is a verb's body: r carries the caller and, for a verb on one store,
// the permit Call decided for it. Its dependencies are captured when the
// verb is built (a command's Env), not passed per call.
type Run func(r Req, a Args) (any, error)

// Group is the part before the dot ("grant" of "grant.set").
func (v *Verb) Group() string { g, _, _ := strings.Cut(v.Name, "."); return g }

// Short is the part after the dot, or the whole name.
func (v *Verb) Short() string {
	if _, s, ok := strings.Cut(v.Name, "."); ok {
		return s
	}
	return v.Name
}

// Table is a set of verbs. A host owns one; Default serves the package
// functions.
type Table struct {
	// Access decides calls on a store (nil: verbs on a store cannot be
	// called, only listed).
	Access *access.Checker
	byName map[string]*Verb
}

// NewTable is an empty table.
func NewTable() *Table { return &Table{byName: map[string]*Verb{}} }

// Default is the CLI's table: the commands, unbound, for listing. A host
// builds its own (there are no package-level Call or Get, so a door cannot
// reach Default by accident).
var Default = NewTable()

// Register adds verbs to the table.
func (t *Table) Register(vs ...*Verb) {
	for _, v := range vs {
		if _, dup := t.byName[v.Name]; dup {
			panic("duplicate verb " + v.Name)
		}
		if v.Effect == "" {
			v.Effect = access.EffectRead
		}
		t.byName[v.Name] = v
	}
}

// Get returns a verb by name.
func (t *Table) Get(name string) (*Verb, bool) { v, ok := t.byName[name]; return v, ok }

// All returns every verb, sorted by name.
func (t *Table) All() []*Verb {
	out := make([]*Verb, 0, len(t.byName))
	for _, v := range t.byName {
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// Args are a verb call's arguments, as decoded JSON.
type Args map[string]any

// S returns a string argument.
func (a Args) S(k string) string {
	switch v := a[k].(type) {
	case string:
		return v
	case nil:
		return ""
	case json.Number:
		return v.String()
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(v)
	}
	b, _ := json.Marshal(a[k])
	return string(b)
}

// I returns an int argument (def when absent).
func (a Args) I(k string, def int64) int64 {
	switch v := a[k].(type) {
	case float64:
		return int64(v)
	case int:
		return int64(v)
	case int64:
		return v
	case json.Number:
		n, err := v.Int64()
		if err == nil {
			return n
		}
	case string:
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			return n
		}
	}
	return def
}

// B returns a bool argument.
func (a Args) B(k string) bool {
	switch v := a[k].(type) {
	case bool:
		return v
	case string:
		return v == "true" || v == "1" || v == "yes" || v == "on"
	case float64:
		return v != 0
	}
	return false
}

// Has reports whether an argument was given.
func (a Args) Has(k string) bool { _, ok := a[k]; return ok }

// Strings returns a list argument (a JSON array, or a comma-separated string).
func (a Args) Strings(k string) []string {
	switch v := a[k].(type) {
	case []any:
		out := []string{}
		for _, x := range v {
			out = append(out, fmt.Sprint(x))
		}
		return out
	case []string:
		return v
	case string:
		if v == "" {
			return nil
		}
		out := []string{}
		for _, s := range strings.Split(v, ",") {
			if s = strings.TrimSpace(s); s != "" {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}

// Error is a verb failure with a stable code.
type Error struct {
	Code    string   `json:"code"`
	Message string   `json:"message"`
	Trace   []string `json:"trace,omitempty"`
	Extra   any      `json:"extra,omitempty"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

// Details is the error's extra (client.FixOf reads its fix).
func (e *Error) Details() any { return e.Extra }

// Status is the HTTP status for an error code.
func (e *Error) Status() int {
	switch e.Code {
	case "invalid_argument", "eval_error", "prompt_too_large":
		return 400
	case "unauthenticated":
		return 401
	case "permission_denied", "audience_required":
		return 403
	case "not_found":
		return 404
	case "conflict", "missing_blobs":
		return 409
	// resource_exhausted: a program passed a limit of what it may hold (an
	// eval's worker memory, SLOP3-029; an app's verb files): like the
	// others here, the caller should ask for less, not retry as is.
	case "quota_exceeded", "budget_exceeded", "rate_limited", "resource_exhausted":
		return 429
	case "unavailable":
		return 503
	case "upstream_error":
		return 502
	}
	return 500
}

// Errf makes an Error.
func Errf(code, format string, args ...any) *Error {
	return &Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

// AsError converts any error to an *Error (internal errors become "internal").
func AsError(err error) *Error {
	var e *Error
	if errors.As(err, &e) {
		return e
	}
	return &Error{Code: "internal", Message: err.Error()}
}

// Call runs a verb for a principal: the gate (access.Allowed: effect,
// admin, sign-in), required arguments, the floor on the verb's store, Run.
func (t *Table) Call(ctx context.Context, p access.Principal, name string, a Args) (any, error) {
	if a == nil {
		a = Args{}
	}
	if err := t.Check(ctx, p, name, a); err != nil {
		return nil, err
	}
	v, _ := t.Get(name)
	r := Req{Context: ctx, Principal: p}
	if spec := v.Spec(); spec.Store {
		if id := v.store(a); id != "" {
			if t.Access == nil {
				return nil, Errf("unavailable", "%s: this table has no stores", v.Name)
			}
			d, err := t.Access.Decide(ctx, p, spec.On(id))
			if err != nil {
				return nil, err
			}
			switch {
			case d.OK:
				r.Permit = d.Permit // what Run writes with: decided once, here
			case d.Code == "not_found":
				return nil, &Error{Code: "not_found", Message: "no store " + id}
			default:
				return nil, &Error{Code: d.Code, Message: v.Name + " on " + id + " needs " + spec.Level.String(), Trace: d.Trace}
			}
		}
	}
	return v.Run(r, a)
}

// Spec is what access.Allowed needs from v: its effect and its action's
// floor.
func (v *Verb) Spec() access.VerbSpec {
	spec, _ := authz.Of(v.Action)
	return access.VerbSpec{Name: v.Name, Effect: v.Effect, Store: spec.Store, Level: spec.Level, Admin: spec.Admin, Outside: spec.Outside}
}

// store is the store a verb's action is on ("" when Run finds it).
func (v *Verb) store(a Args) string {
	switch v.StoreArg {
	case "-":
		return ""
	case "":
		return a.S("store")
	}
	return a.S(v.StoreArg)
}

// Check runs the checks Call makes before the store's floor: the verb
// exists, the gate passes, required arguments.
func (t *Table) Check(ctx context.Context, p access.Principal, name string, a Args) error {
	v, ok := t.Get(name)
	if !ok {
		return Errf("not_found", "no verb %q", name)
	}
	if err := t.gate(ctx, p, v); err != nil {
		return err
	}
	for _, arg := range v.Args {
		if arg.Required && !a.Has(arg.Name) {
			return Errf("invalid_argument", "%s needs %s", v.Name, arg.Name)
		}
	}
	return nil
}

// Callable reports whether p may call v at all (effect, admin, sign-in),
// as Check decides before looking at arguments: what a door lists for p.
func (t *Table) Callable(ctx context.Context, p access.Principal, v *Verb) bool {
	return t.gate(ctx, p, v) == nil
}

// gate is access.Allowed without the store: what p may call at all.
func (t *Table) gate(ctx context.Context, p access.Principal, v *Verb) error {
	if _, ok := authz.Of(v.Action); !ok {
		return Errf("internal", "%s declares no action", v.Name)
	}
	if d := t.Access.Allowed(ctx, p, v.Spec(), nil); !d.OK {
		e := Errf(d.Code, "%s", d.Trace[len(d.Trace)-1])
		if fix := cmp.Or(d.Fix, v.Refused); fix != "" {
			e.Extra = map[string]any{"fix": fix}
		}
		return e
	}
	return nil
}
