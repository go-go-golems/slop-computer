// Package jseval runs eval programs (SLOP3-029): the scope a program sees
// (slop.<group>.<verb>, console, args), the wrapper that keeps its line
// numbers, and the conversion of values and errors. The verb functions call
// a Caller, never the verb table: in a worker process (Serve) the caller is
// the pipe to the server, which checks each call as the person who sent the
// program. The principal never enters this package.
package jseval

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dop251/goja"

	"github.com/go-go-golems/slop-computer/pkg/jsrt"
	"github.com/go-go-golems/slop-computer/pkg/tscompile"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Caller runs one verb a program called, with its arguments as decoded
// JSON (numbers as json.Number), and answers its result or its error.
type Caller func(verb string, args map[string]any) (any, *verbs.Error)

// VerbInfo is one verb a program can call: slop.<Group>.<Short>, or
// slop.<Name> for a verb without a group.
type VerbInfo struct {
	Name  string `json:"name"`
	Group string `json:"group"`
	Short string `json:"short"`
}

// Log receives a program's console lines. Full says no further line is
// kept, so console stops formatting them.
type Log interface {
	Full() bool
	Add(line string)
}

// Lines is a Log that keeps at most MaxLines lines and MaxBytes bytes of
// them (0: no byte limit).
type Lines struct {
	Lines    []string
	MaxLines int
	MaxBytes int
	bytes    int
}

// Full reports that no further line is kept.
func (l *Lines) Full() bool {
	return len(l.Lines) >= l.MaxLines || (l.MaxBytes > 0 && l.bytes >= l.MaxBytes)
}

// Add keeps line unless the log is full. A line that would pass MaxBytes
// is cut to fit.
func (l *Lines) Add(line string) {
	if l.Full() {
		return
	}
	if l.MaxBytes > 0 && l.bytes+len(line) > l.MaxBytes {
		line = line[:l.MaxBytes-l.bytes]
	}
	l.bytes += len(line)
	l.Lines = append(l.Lines, line)
}

// Scope sets the program's globals on vm: console, whose lines go to log,
// and slop, whose functions call call. args is set by Run.
func Scope(vm *goja.Runtime, vs []VerbInfo, call Caller, log Log) {
	console := vm.NewObject()
	for _, level := range []string{"log", "info", "warn", "error", "debug"} {
		prefix := ""
		if level == "warn" || level == "error" {
			prefix = level + ": "
		}
		_ = console.Set(level, func(c goja.FunctionCall) goja.Value {
			if log.Full() {
				return goja.Undefined()
			}
			parts := make([]string, len(c.Arguments))
			for i, arg := range c.Arguments {
				parts[i] = logString(vm, arg)
			}
			log.Add(prefix + strings.Join(parts, " "))
			return goja.Undefined()
		})
	}
	_ = vm.Set("console", console)

	slop := vm.NewObject()
	groups := map[string]*goja.Object{}
	for _, v := range vs {
		name := v.Name
		fn := func(c goja.FunctionCall) goja.Value {
			args := map[string]any{}
			if arg := c.Argument(0); !goja.IsUndefined(arg) && !goja.IsNull(arg) {
				m, ok := norm(arg.Export()).(map[string]any)
				if !ok {
					Throw(vm, verbs.Errf("invalid_argument", "%s takes one object of arguments", name))
				}
				args = m
			}
			res, err := call(name, args)
			if err != nil {
				Throw(vm, err)
			}
			return toJS(vm, res)
		}
		if v.Group == v.Name || v.Group == "" {
			_ = slop.Set(v.Name, fn)
			continue
		}
		g, ok := groups[v.Group]
		if !ok {
			g = vm.NewObject()
			groups[v.Group] = g
			_ = slop.Set(v.Group, g)
		}
		_ = g.Set(v.Short, fn)
	}
	_ = vm.Set("slop", slop)
}

// Program is what Run runs.
type Program struct {
	Source string
	Args   any
	TS     bool // the source is TypeScript
}

// Run runs p on vm, whose scope Scope set, and answers the result as
// JSON (JSON.stringify's rules; nil for undefined and null). ctx ending
// interrupts it with "eval cancelled", timeout with "eval timed out". Its
// error is a *verbs.Error without extra (the caller adds the logs).
func Run(ctx context.Context, vm *goja.Runtime, p Program, timeout time.Duration) ([]byte, *verbs.Error) {
	_ = vm.Set("args", toJS(vm, p.Args))
	timer := time.AfterFunc(timeout, func() { vm.Interrupt("eval timed out") })
	defer timer.Stop()
	stop := context.AfterFunc(ctx, func() { vm.Interrupt("eval cancelled") })
	defer stop()

	// Same first line as the source, so error positions match it.
	name, program := "eval.js", "(function(){"+p.Source+"\n})()"
	if p.TS {
		// Wrapped first: a top-level return parses only inside a function.
		out, err := tscompile.Compile("eval.ts", []byte(program), tscompile.Eval, nil)
		if err != nil {
			return nil, &verbs.Error{Code: "eval_error", Message: err.Error()}
		}
		name, program = "eval.ts", string(out.Code)
	}
	val, err := vm.RunScript(name, program)
	if err != nil {
		return nil, evalError(err)
	}
	return exportJSON(vm, val), nil
}

// New is a fresh runtime for a program: one per program, so nothing one
// defines survives into the next.
func New() *goja.Runtime {
	vm := goja.New()
	jsrt.ForAppCode(vm)
	return vm
}

// Throw raises a verb error as a JS Error with .code (and .trace, .extra).
func Throw(vm *goja.Runtime, e *verbs.Error) {
	obj, err := vm.New(vm.Get("Error"), vm.ToValue(e.Message))
	if err != nil {
		panic(vm.NewGoError(e))
	}
	_ = obj.Set("code", e.Code)
	if len(e.Trace) > 0 {
		_ = obj.Set("trace", e.Trace)
	}
	if e.Extra != nil {
		_ = obj.Set("extra", toJS(vm, e.Extra))
	}
	panic(obj)
}

// evalError turns an uncaught exception into a verb error, keeping a
// verb's code when the program let it escape.
func evalError(err error) *verbs.Error {
	var ie *goja.InterruptedError
	if errors.As(err, &ie) {
		return &verbs.Error{Code: "unavailable", Message: fmt.Sprint(ie.Value())}
	}
	var ex *goja.Exception
	if errors.As(err, &ex) {
		out := &verbs.Error{Code: "eval_error", Message: ex.Error()}
		if obj, ok := ex.Value().(*goja.Object); ok {
			if c := obj.Get("code"); c != nil && !goja.IsUndefined(c) {
				out.Code = c.String()
				if m := obj.Get("message"); m != nil {
					out.Message = m.String()
				}
				if tv := obj.Get("trace"); tv != nil {
					if t, ok := tv.Export().([]any); ok {
						for _, line := range t {
							out.Trace = append(out.Trace, fmt.Sprint(line))
						}
					}
				}
			}
		}
		return out
	}
	return &verbs.Error{Code: "eval_error", Message: err.Error()}
}

// toJS converts a Go value to plain JS data through JSON.
func toJS(vm *goja.Runtime, v any) goja.Value {
	if v == nil {
		return goja.Null()
	}
	if raw, ok := v.(json.RawMessage); ok { // a worker's reply: JSON already
		return jsonToJS(vm, raw)
	}
	b, err := json.Marshal(v)
	if err != nil {
		return goja.Null()
	}
	return jsonToJS(vm, b)
}

// jsonToJS converts JSON text to plain JS data (numbers as float64, as
// toJS gives them).
func jsonToJS(vm *goja.Runtime, b []byte) goja.Value {
	var out any
	if len(b) == 0 || json.Unmarshal(b, &out) != nil {
		return goja.Null()
	}
	return vm.ToValue(out)
}

// exportJSON is a JS value as JSON text with JSON.stringify's rules (nil
// for undefined, null and what stringify refuses).
func exportJSON(vm *goja.Runtime, v goja.Value) []byte {
	if v == nil || goja.IsUndefined(v) || goja.IsNull(v) {
		return nil
	}
	s := jsonStringify(vm, v)
	if s == "" {
		return nil
	}
	return []byte(s)
}

func jsonStringify(vm *goja.Runtime, v goja.Value) string {
	j := vm.Get("JSON").ToObject(vm)
	stringify, ok := goja.AssertFunction(j.Get("stringify"))
	if !ok {
		return ""
	}
	out, err := stringify(j, v)
	if err != nil || goja.IsUndefined(out) {
		return ""
	}
	return out.String()
}

func logString(vm *goja.Runtime, v goja.Value) string {
	if _, ok := v.(*goja.Object); ok && !isError(v) {
		if s := jsonStringify(vm, v); s != "" {
			return s
		}
	}
	return v.String()
}

func isError(v goja.Value) bool {
	obj, ok := v.(*goja.Object)
	return ok && obj.ClassName() == "Error"
}

// norm round-trips a value through JSON so numbers are json.Number, as
// they are when read back from a store.
func norm(v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		return v
	}
	return DecodeJSON(b)
}

// DecodeJSON decodes JSON text with numbers as json.Number (nil for
// nothing or bad JSON).
func DecodeJSON(b []byte) any {
	if len(b) == 0 {
		return nil
	}
	var out any
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.UseNumber()
	if dec.Decode(&out) != nil {
		return nil
	}
	return out
}
