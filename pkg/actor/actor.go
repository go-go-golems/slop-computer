// Package actor runs a store's server half: actor.js on goja, one runtime
// per active store, owned by one goroutine that takes events from the
// store's inbox.
// Every event is a turn (one store transaction). An await on real I/O ends
// the turn: the I/O finishes on another goroutine, which posts a
// continuation event; that event's turn resolves the promise, and goja runs
// the code after the await inside the new transaction.
package actor

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/dop251/goja"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/kernel"
	"github.com/go-go-golems/slop-computer/pkg/llm"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/store"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
	"github.com/go-go-golems/slop-computer/pkg/tscompile"
)

// Limits of one actor.
var (
	TurnLimit   = 5 * time.Second  // a turn's JavaScript is interrupted after this
	IdleTimeout = 60 * time.Second // an actor without events is retired
	CallTimeout = 60 * time.Second // how long a caller waits for an awaited result
)

// Visitor is who an event acts for, as ctx.visitor shows them.
type Visitor struct {
	ID         string `json:"id,omitempty"`
	Name       string `json:"name"`
	Audience   string `json:"audience"`
	Level      string `json:"level"`
	Guest      bool   `json:"guest"`
	Subscribed bool   `json:"subscribed"`
	// Email is the signed-in person's email. Seen drops it; a handler
	// sees it (ctx.visitor.email) only when its app declares the user
	// email scope and the user.email policy cell is on for the visitor's
	// audience: the rule that already lets the app's page show it
	// (SLOP3-048).
	Email string   `json:"email,omitempty"`
	LLM   *llm.LLM `json:"llm,omitempty"`
	// Cause is, when the store acts as itself (a reactor, or another
	// store's call made as itself), the id of whoever made it act:
	// provenance, never authority (SLOP3-028 §10.5).
	Cause string `json:"cause,omitempty"`
	// Payer is who an LLM call is charged to: the subject, a person or
	// the store itself (alarms, reactors, setup), never its owner.
	Payer string `json:"-"`
	// View is the page's view when the event came from one: approvals of
	// governance calls are per view.
	View string `json:"-"`
	// Claims is, on the copy a handler sees (ctxObject), what the caller's
	// chain claims for the running app: the nearest link that has claims
	// for it wins (a child narrows its parent; the app judges how, slop
	// never reads them). null without a delegate or without such claims.
	Claims json.RawMessage `json:"claims"`
	// Cred is how the caller proved who they are (session, delegate,
	// store, system or none), and Delegate the credential's delegate when
	// it is one (never its secret): ctx.visitor.via.
	Cred     string           `json:"-"`
	Delegate *CredentialChain `json:"-"`
	// Agent is set when the call came from an assistant acting for the
	// visitor inside their page (the page's slop.call with via: 'agent'):
	// ctx.visitor.via.agent. A page can only add it; the person's own
	// calls come without it.
	Agent bool `json:"-"`
	// Via is set only on the copy a handler sees (ctxObject).
	Via *Via `json:"via,omitempty"`
}

// CredentialChain is the delegate a caller presented and its stored chain
// up to the root, with each link's claims for every app; ctx.visitor.via
// shows the running app's.
type CredentialChain struct {
	ID, Name, Parent string
	Links            []ChainLink // root first, the credential's delegate last
}

// ChainLink is one stored delegate of a credential's chain.
type ChainLink struct {
	ID     string
	Claims map[string]json.RawMessage // by app id
}

// Via is how an event's caller came in, as ctx.visitor.via shows it. Door
// is informational: the CLI's door is a header the client sets. Kind says
// what the credential was; an app that keeps an operation to a person's own
// hand (adopting a result, say) checks kind === 'session'.
type Via struct {
	// Door: cli, http, mcp, eval, office or page for calls (an app verb's
	// calls keep the door the verb was reached by; verb when it had none);
	// route for an HTTP route; actor for a call from another store's actor;
	// alarm, reactor or setup for the store's own events.
	Door string `json:"door"`
	// Kind: session (a person in a browser, a guest's account included:
	// ctx.visitor.guest says which), delegate (a delegate's secret; also
	// an admin's call as someone else, and a person whose call another
	// store passed on), store, system, or none (a visitor without an id).
	Kind string `json:"kind"`
	// Delegate is the credential's delegate when kind is delegate and the
	// caller presented one; omitted otherwise.
	Delegate *ViaDelegate `json:"delegate,omitempty"`
	// Agent: an assistant made this call for the visitor from inside their
	// page (slop.call(action, args, {via: 'agent'})), or a store passed
	// such a call on. Omitted otherwise. An app keeps what is the person's
	// own (adopting, say) to calls with kind session and no agent.
	Agent bool `json:"agent,omitempty"`
}

// ViaDelegate is ctx.visitor.via.delegate: the delegate the caller
// presented, its parent, its chain (ids, root first), the running app's
// claims at each link (null where a link has none) and whether each link
// has claims for it at all (claimed).
type ViaDelegate struct {
	ID string `json:"id"`
	// Name is the name its person gave it, with the profile scope (like
	// the visitor's name); otherwise null.
	Name   *string           `json:"name"`
	Parent *string           `json:"parent"`
	Chain  []string          `json:"chain"`
	Claims []json.RawMessage `json:"claims"`
	// Claimed says, for each link, whether it has claims for the app:
	// the one way to tell a link without claims from one whose claims
	// are null. slop refuses claims that are not a JSON object when a
	// delegate is made, but a delegate made before it did may carry null,
	// a list or a scalar; an app that gives claims meaning treats a
	// claimed link whose claims it cannot read as wrong, never as none.
	Claimed []bool `json:"claimed"`
}

// viaOf is ev's Via, as v (already Seen) shows it, with app's claims.
func viaOf(ev *event, v Visitor, app string) *Via {
	root := ev
	for root.parent != nil {
		root = root.parent
	}
	kind := v.Cred
	if kind == "" { // a Visitor built by hand (tests)
		switch {
		case strings.HasPrefix(v.ID, "store:"):
			kind = "store"
		case v.ID == "":
			kind = "none"
		default:
			kind = "session"
		}
	}
	out := &Via{Door: door(root), Kind: kind, Agent: v.Agent || root.visitor.Agent}
	if c := v.Delegate; kind == "delegate" && c != nil && c.ID != "" {
		d := &ViaDelegate{ID: c.ID, Chain: []string{}, Claims: []json.RawMessage{}, Claimed: []bool{}}
		if c.Name != "" {
			name := c.Name
			d.Name = &name
		}
		if c.Parent != "" {
			parent := c.Parent
			d.Parent = &parent
		}
		for _, l := range c.Links {
			d.Chain = append(d.Chain, l.ID)
			c, ok := l.Claims[app]
			d.Claims = append(d.Claims, c) // nil marshals as null
			d.Claimed = append(d.Claimed, ok)
		}
		out.Delegate = d
	}
	return out
}

// claimsOf is what v's chain claims for app: the claims of the nearest
// link that has any for it, whatever they are. A link that has null for
// app (a delegate made before slop refused claims that are not an
// object) hides its parents' claims like any other: the app sees null
// there and, in via.delegate.claimed, that the link has claims.
func claimsOf(v Visitor, app string) json.RawMessage {
	if v.Delegate == nil {
		return nil
	}
	for i := len(v.Delegate.Links) - 1; i >= 0; i-- {
		if c, ok := v.Delegate.Links[i].Claims[app]; ok {
			return c
		}
	}
	return nil
}

// door names the door an event came through, from its via label (cli,
// cli:tok_…, cli (as …), store:<id>, alarm fire, activate, …).
func door(ev *event) string {
	if ev.kind == "http" {
		return "route"
	}
	via := ev.via
	if strings.HasPrefix(via, "store:") {
		return "actor"
	}
	if i := strings.IndexAny(via, ": "); i >= 0 {
		via = via[:i]
	}
	switch via {
	case "":
		return "http"
	case "activate":
		return "setup"
	}
	return via
}

// Error is an actor failure with a code (permission_denied, actor_error…).
// In JavaScript it is an Error with .code, and .confirm and .extra when set.
type Error struct {
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Confirm string         `json:"confirm,omitempty"` // confirmation_required: the confirmation's id
	Extra   map[string]any `json:"extra,omitempty"`   // a verb error's details (conflict: at, conflicts; missing_blobs: missing)
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func fail(code, format string, args ...any) *Error {
	return &Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

type result struct {
	v   any
	err error
}

// event is one thing for the actor to do in a turn.
type event struct {
	kind string // action http alarm reactor cont
	name string
	// principal is who the event acts for, as authenticated and derived
	// (SLOP3-028 §8.5), and visitor its projection for JavaScript: modules
	// and store calls derive from the principal, never from the visitor.
	principal access.Principal
	visitor   Visitor
	via       string
	late      bool
	// now, when set, is the time the handler sees as ctx.now (slop alarm
	// fire --at); the store's own clock (timestamps, rescheduling) stays real.
	now int64
	// run calls into JavaScript inside the turn; its value may be a promise.
	run    func(a *Actor, ctx *goja.Object) (goja.Value, error)
	reply  chan result
	park   *park       // set (on the actor's goroutine) when the handler awaits I/O
	parent *event      // a continuation resumes this event's handler
	owner  *Actor      // a continuation's runtime: no other actor can resume it
	gone   atomic.Bool // its caller stopped waiting: do not run it
	// failed, on a turn posted through Later, takes that turn's error
	// (it rolled back); the handler it continues stays parked.
	failed func(error)
	// watches, on an event's root, are promises it waits on besides its
	// handler's (Actor.Watch). Only the actor's goroutine touches them.
	watches []*watch
}

// watch is a promise an event waits on besides its handler's, such as a
// tool call that awaits I/O (SLOP3-017): a turn of the event in which it
// rejects rolls back, as one in which the handler's own promise rejects.
type watch struct {
	p    *goja.Promise
	done func(v goja.Value, err error)
}

// errWatchRejected rolls back a turn in which a watched promise rejected.
var errWatchRejected = errors.New("a promise this event watches rejected")

// root is the event a continuation resumes, or the event itself.
func (ev *event) root() *event {
	if ev.parent != nil {
		return ev.parent
	}
	return ev
}

// rejectedWatch reports whether a promise the event watches has rejected.
func (ev *event) rejectedWatch() bool {
	for _, w := range ev.watches {
		if w.p.State() == goja.PromiseStateRejected {
			return true
		}
	}
	return false
}

// takeSettled removes and returns the watches whose promise has settled.
func (ev *event) takeSettled() []*watch {
	var settled, pending []*watch
	for _, w := range ev.watches {
		if w.p.State() == goja.PromiseStatePending {
			pending = append(pending, w)
		} else {
			settled = append(settled, w)
		}
	}
	ev.watches = pending
	return settled
}

// dropWatches reports err to every watch of the event: its runtime will not
// run again.
func (ev *event) dropWatches(err error) {
	ws := ev.watches
	ev.watches = nil
	for _, w := range ws {
		w.done(nil, err)
	}
}

// park is an event whose handler awaits real I/O: its root promise settles
// in a later turn.
type park struct {
	root *goja.Promise
	ev   *event
	ctx  *goja.Object
}

// turn is the turn in progress.
type turn struct {
	t      *store.Turn
	ev     *event
	out    []func() // released after the commit: room messages, replies
	rev    int64    // the store's rev when the turn began
	alarms bool     // _alarms changed: refresh the schedule after the commit
	view   *rt.View // the turn as a view of the store by its visitor (dbView)
}

// now is the time the handler sees: the turn's, or the one alarm fire --at
// gave its event.
func (t *turn) now() int64 {
	if n := t.ev.root().now; n != 0 {
		return n
	}
	return t.t.Now
}

// Actor is one store's running actor.
type Actor struct {
	m   *Manager
	st  *store.Store
	run kernel.Running
	key string // app@n it was built from

	// host owns the VM (host.go): every entry into it from Go is one
	// host.Run. vm is the host's runtime, for code already inside a Run.
	host vmHost
	vm   *goja.Runtime
	def  *goja.Object
	// groups and routes are the definition's shape as Go data, read once at
	// build: other goroutines (callers, the commit and system-log
	// followers) consult them; only the actor's goroutine touches def.
	groups map[string][]string
	routes map[string]Route
	// requires is the level each action needs, checked by the kernel
	// before the action runs (SLOP3-007 phase 3); undeclared lists the
	// actions that declare none, which need admin.
	requires   map[string]rt.Level
	undeclared []string
	// schemas: the actions that declare args or result (argschema.go).
	schemas map[string]*actionSchema

	storage  goja.Value            // use('storage'), built on first use (storage.go)
	database goja.Value            // use('database'), built on first use (database.go)
	express  goja.Value            // use('express'), built on first use (express.go)
	loaded   map[string]goja.Value // catalog modules built for this actor (catalog.go)
	fs       *memFS                // use('fs')'s tree (memfs.go)
	// loading is true while actor.js (and what it requires) runs: the only
	// time express routes may register; pending holds them until build
	// merges them into def.http.
	loading bool
	pending []pendingRoute
	// savepoints are the open database.begin() handles of the current
	// turn, outermost first; seq names them.
	savepoints []*savepoint
	seq        int

	wake  chan struct{} // capacity 1: the store's inbox has something
	stop  chan struct{}
	cur   *turn
	parks int

	mu        sync.Mutex
	crashes   []time.Time
	reactor   bool // a reactor event is queued
	sysQueued bool // a system reactor event is queued
}

// LogLine is one line of an actor's log.
type LogLine struct {
	At    int64  `json:"at"`
	Level string `json:"level"`
	Text  string `json:"text"`
}

// log keeps a line in the manager, so the log outlives the runtime (an
// idle retire, a crash, a restart).
func (a *Actor) log(level, text string) {
	a.m.log(a.run.Store, level, text)
}

// build makes the runtime: it runs the app's actor.js, which must call
// defineActor once.
func build(ctx context.Context, m *Manager, st *store.Store, run kernel.Running, files map[string][]byte, checkPolicy bool) (*Actor, error) {
	a := &Actor{m: m, st: st, run: run, key: run.App + "@" + strconv.FormatInt(run.N, 10),
		wake: make(chan struct{}, 1), stop: make(chan struct{})}
	h, err := m.newHost(a)
	if err != nil {
		return nil, fail("actor_error", "runtime: %v", err)
	}
	a.host, a.vm = h, h.VM()
	entry := run.Manifest.Actor
	src, ok := files[entry]
	if !ok {
		a.release()
		return nil, fail("actor_error", "%s is not in %s", entry, a.key)
	}
	if err := a.enter(ctx, "load", func(vm *goja.Runtime) error { return a.load(files, entry, src) }); err != nil {
		a.release()
		return nil, err
	}
	if checkPolicy {
		if err := a.checkRoutePolicies(ctx); err != nil {
			a.release()
			return nil, fail("actor_error", "%v", err)
		}
	}
	return a, nil
}

// load installs the globals, runs actor.js and reads the definition's
// shape (inside the host's "load" run).
func (a *Actor) load(files map[string][]byte, entry string, src []byte) error {
	a.vm.SetFieldNameMapper(goja.TagFieldNameMapper("json", true))
	g := a.vm.GlobalObject()
	_ = g.Set("defineActor", func(call goja.FunctionCall) goja.Value {
		obj, ok := call.Argument(0).(*goja.Object)
		if !ok {
			panic(a.vm.NewTypeError("defineActor takes an object"))
		}
		a.def = obj
		return obj // so a declaration can say defineActor<D>(def: D): D (SLOP3-024)
	})
	// defineAction returns its argument: in TypeScript it types run's args
	// from the action's args schema (actor.d.ts's FromSchema).
	_ = g.Set("defineAction", func(call goja.FunctionCall) goja.Value {
		obj, ok := call.Argument(0).(*goja.Object)
		if !ok {
			panic(a.vm.NewTypeError("defineAction takes an object"))
		}
		return obj
	})
	_ = g.Set("use", func(name string) goja.Value { return a.module(name) })
	_ = g.Set("require", a.requirer(files, entry))
	console := a.vm.NewObject()
	for _, lv := range []string{"log", "info", "warn", "error", "debug"} {
		lv := lv
		_ = console.Set(lv, func(call goja.FunctionCall) goja.Value {
			a.log(lv, joinArgs(a.vm, call.Arguments))
			return goja.Undefined()
		})
	}
	_ = g.Set("console", console)
	_ = g.Set("__slopNow", func() int64 {
		if a.cur != nil {
			return a.cur.now() // with alarm fire --at, the time given
		}
		return time.Now().UnixMilli()
	})
	if _, err := a.vm.RunString(`Date.now = function () { return __slopNow(); };`); err != nil {
		return err
	}
	err := a.limited("actor.js took too long to load", func() error {
		a.loading = true
		defer func() { a.loading = false }()
		if tscompile.Is(entry) {
			// A TypeScript entry is a module like the files it requires: its
			// compiled form may refer to module.exports (SLOP3-024).
			_, err := a.vm.RunScript("load", "require("+strconv.Quote("./"+path.Base(entry))+")")
			return err
		}
		_, err := a.vm.RunScript(entry, string(src))
		return err
	})
	if err != nil {
		return fail("actor_error", "%s: %v", entry, err)
	}
	if a.def == nil {
		return fail("actor_error", "%s did not call defineActor", entry)
	}
	if err := a.mergeRoutes(); err != nil {
		return fail("actor_error", "%s: %v", entry, err)
	}
	if err := a.readShape(); err != nil {
		return fail("actor_error", "%s: %v", entry, err)
	}
	return nil
}

// readShape copies the definition's group keys and route options to Go.
func (a *Actor) readShape() error {
	a.groups, a.routes = map[string][]string{}, map[string]Route{}
	for _, group := range []string{"actions", "on", "every", "alarms", "http"} {
		if obj, ok := a.def.Get(group).(*goja.Object); ok {
			a.groups[group] = obj.Keys()
		}
	}
	// Each action's requires: { requires: 'view' | 'interact' | 'admin' |
	// 'owner', run }. A plain function, or an object without requires,
	// needs admin: an action fails closed (decision 4, amended).
	a.requires, a.undeclared, a.schemas = map[string]rt.Level{}, nil, map[string]*actionSchema{}
	actions, _ := a.def.Get("actions").(*goja.Object)
	for _, name := range a.groups["actions"] {
		need, declared := rt.LevelAdmin, false
		if o, ok := actions.Get(name).(*goja.Object); ok {
			if _, isFn := goja.AssertFunction(o); !isFn {
				s, err := readSchema(a.vm, name, o)
				if err != nil {
					return err
				}
				if s != nil {
					a.schemas[name] = s
				}
				if v := o.Get("requires"); v != nil && !goja.IsUndefined(v) {
					l, ok := rt.ParseLevel(v.String())
					if !ok || l == rt.LevelNone || l == rt.LevelSelf {
						return fmt.Errorf("action %s requires %q: use view, interact, admin or owner", name, v.String())
					}
					need, declared = l, true
				}
			}
		}
		a.requires[name] = need
		if !declared {
			a.undeclared = append(a.undeclared, name)
		}
	}
	routes, _ := a.def.Get("http").(*goja.Object)
	for _, key := range a.groups["http"] {
		r := Route{Key: key, Level: "view"}
		if o, ok := routes.Get(key).(*goja.Object); ok {
			if v := o.Get("level"); v != nil && !goja.IsUndefined(v) {
				r.Level = v.String()
			}
			if v := o.Get("audience"); v != nil && !goja.IsUndefined(v) {
				r.Audience = v.String()
			}
		}
		a.routes[key] = r
	}
	return nil
}

// codeFile lists the extensions of the files an actor may require (and the
// manager reads): JavaScript, CommonJS bundles (slop vendor --actor),
// TypeScript, JSON and the migrations.
var codeFile = map[string]bool{".js": true, ".cjs": true, ".json": true, ".sql": true,
	".ts": true, ".tsx": true, ".mts": true, ".cts": true}

// TsconfigActor is the tsconfig that governs how an actor's TypeScript
// compiles (the pages' is tsconfig.json).
const TsconfigActor = "tsconfig.actor.json"

// resolveFile is the file a require of p (a path in the tree) loads: p
// itself when it names its extension, otherwise p.ts or p.js.
func resolveFile(files map[string][]byte, p string) string {
	if ext := path.Ext(p); codeFile[ext] && ext != ".sql" {
		return p
	}
	if _, ok := files[p+".ts"]; ok {
		return p + ".ts"
	}
	return p + ".js"
}

// requirer gives actor.js CommonJS require of other files in its tree:
// JavaScript, compiled TypeScript and JSON; names the app has vendored
// (slop.imports.actor) resolve to their bundles.
func (a *Actor) requirer(files map[string][]byte, entry string) func(string) goja.Value {
	cache := map[string]goja.Value{}
	var req func(from, name string) goja.Value
	req = func(from, name string) goja.Value {
		// Module names resolve before tree files, as native modules do
		// in goja_nodejs: require('database') is use('database').
		if reservedModules[name] {
			if v := a.module(name); v != nil && !goja.IsNull(v) {
				return v
			}
			panic(a.vm.NewGoError(fail("not_found", "%s is not available to %s", name, a.run.App)))
		}
		p := name
		if vendored, ok := a.actorImport(name); ok {
			p = vendored
		} else if strings.HasPrefix(name, "./") || strings.HasPrefix(name, "../") {
			dir := from[:strings.LastIndex(from, "/")+1]
			p = cleanPath(dir + name)
		}
		p = resolveFile(files, p)
		if v, ok := cache[p]; ok {
			return v
		}
		src, ok := files[p]
		if !ok {
			panic(a.vm.NewGoError(fmt.Errorf("require: no %s in the app", p)))
		}
		if strings.HasSuffix(p, ".json") {
			v, err := a.vm.RunString("(" + string(src) + ")")
			if err != nil {
				panic(err)
			}
			cache[p] = v
			return v
		}
		if tscompile.Is(p) {
			out, err := tscompile.Compile(p, src, tscompile.Actor, files[TsconfigActor])
			if err != nil {
				panic(a.syntaxError(err.Error()))
			}
			src = out.Code
		}
		fn, err := a.vm.RunScript(p, "(function (module, exports, require) {"+string(src)+"\n})")
		if err != nil {
			panic(err)
		}
		call, _ := goja.AssertFunction(fn)
		module := a.vm.NewObject()
		exports := a.vm.NewObject()
		_ = module.Set("exports", exports)
		cache[p] = exports
		local := func(n string) goja.Value { return req(p, n) }
		if _, err := call(goja.Undefined(), module, exports, a.vm.ToValue(local)); err != nil {
			panic(err)
		}
		cache[p] = module.Get("exports")
		return cache[p]
	}
	return func(name string) goja.Value { return req(entry, name) }
}

// syntaxError is a JavaScript SyntaxError: what a file that does not
// compile throws where it is required.
func (a *Actor) syntaxError(msg string) *goja.Object {
	ctor, _ := goja.AssertConstructor(a.vm.Get("SyntaxError"))
	o, err := ctor(nil, a.vm.ToValue(msg))
	if err != nil {
		return a.vm.NewGoError(errors.New(msg))
	}
	return o
}

// actorImport is the file a bare name the app has vendored for its actor
// maps to (slop.imports.actor).
func (a *Actor) actorImport(name string) (string, bool) {
	m := a.run.Manifest
	if m == nil || m.Slop.Imports == nil {
		return "", false
	}
	p, ok := m.Slop.Imports.Actor[name]
	return p, ok
}

func cleanPath(p string) string {
	out := []string{}
	for _, s := range strings.Split(p, "/") {
		switch s {
		case "", ".":
		case "..":
			if len(out) > 0 {
				out = out[:len(out)-1]
			}
		default:
			out = append(out, s)
		}
	}
	return strings.Join(out, "/")
}

// loop is the actor's goroutine: one event at a time, from the store's
// inbox, until the actor no longer runs the store.
func (a *Actor) loop() {
	defer a.release() // nothing runs on this runtime once its loop ends
	idle := time.NewTimer(IdleTimeout)
	defer idle.Stop()
	for {
		ev, ok := a.m.take(a)
		if !ok {
			return // replaced, retired or stopped: the queue stays with the store
		}
		if ev == nil {
			select {
			case <-a.wake:
			case <-idle.C:
				if a.parks == 0 && a.m.retire(a) {
					return
				}
				idle.Reset(IdleTimeout)
			case <-a.stop:
				return
			}
			continue
		}
		switch {
		case ev.gone.Load():
		case ev.owner != nil && ev.owner != a:
			// the rest of a handler that awaited I/O in a runtime that stopped
			ev.root().dropWatches(fail("actor_error", "lost: the actor stopped"))
			if ev.failed != nil {
				ev.failed(fail("actor_error", "lost: the actor stopped"))
			} else if ev.parent != nil && ev.parent.reply != nil {
				ev.parent.reply <- result{err: fail("actor_error", "lost: the actor stopped")}
			}
		default:
			a.handle(ev)
		}
		if !idle.Stop() {
			select {
			case <-idle.C:
			default:
			}
		}
		idle.Reset(IdleTimeout)
	}
}

// handle runs one event as one turn: the transaction, the JavaScript and
// the reply, in one run of the host.
func (a *Actor) handle(ev *event) {
	ctx := context.Background()
	err := a.enter(ctx, "turn "+ev.kind, func(*goja.Runtime) error {
		a.turnFor(ctx, ev)
		return nil
	})
	if err != nil {
		// The host could not run the turn at all (its runtime is closed).
		lost := fail("actor_error", "the actor could not run: %v", err)
		ev.root().dropWatches(lost)
		a.log("error", ev.kind+" not run: "+err.Error())
		if ev.failed != nil { // a Later turn's failure is its own
			ev.failed(lost)
			return
		}
		target := ev
		if ev.parent != nil && ev.parent.park != nil {
			target = ev.parent.park.ev
		}
		if target.reply != nil {
			target.reply <- result{err: lost}
		}
	}
}

// turnFor runs ev in one store transaction, then replies or parks it.
func (a *Actor) turnFor(ctx context.Context, ev *event) {
	pm, perr := a.m.turnPermit(ctx, a, ev)
	var pk *park
	if ev.parent != nil {
		pk = ev.parent.park // nil: nobody awaits this I/O
	}
	var val goja.Value
	cur := &turn{ev: ev}
	var ctxObj *goja.Object
	_, err := a.st.Do(ctx, pm, func(t *store.Turn) error {
		cur.t, cur.rev = t, t.Rev-1
		a.cur = cur
		defer func() { a.cur = nil }()
		if pk != nil {
			ctxObj = pk.ctx
		} else if ev.parent == nil {
			ctxObj = a.ctxObject(ev)
		}
		return a.limited("turn took longer than "+a.m.turnLimit().String(), func() error {
			v, err := ev.run(a, ctxObj)
			if err != nil {
				a.dropSavepoints()
				return err
			}
			// A database handle never outlives its turn: one still open
			// (the handler returned, or awaited I/O) rolls back here.
			a.closeSavepoints()
			val = v
			// A handler that threw after an await of something already
			// resolved: its promise is rejected now, so this turn rolls back.
			root := pk.rootOr(v)
			if root != nil && root.State() == goja.PromiseStateRejected {
				return a.jsError(root.Result())
			}
			// So does one the event watches (a tool call that awaited
			// I/O, wrote, then threw): its writes in this turn are undone.
			if ev.root().rejectedWatch() {
				return errWatchRejected
			}
			return nil
		})
	})
	if perr != nil {
		err = perr // no permit: the turn never ran
	}
	a.fs.end(err == nil) // the fs module's writes follow the turn
	settled := ev.root().takeSettled()
	if err != nil {
		// Watched promises that settled in a turn that rolled back: a
		// rejection reports its own error, a fulfilment the turn's.
		for _, w := range settled {
			if w.p.State() == goja.PromiseStateRejected {
				w.done(nil, a.jsError(w.p.Result()))
			} else {
				w.done(nil, a.asError(err))
			}
		}
		if errors.Is(err, errWatchRejected) {
			// Only a watched promise failed: the handler, parked or not,
			// is unaffected, and this turn's error has been reported.
			a.m.afterTurn(a, cur)
			return
		}
		var ie *goja.InterruptedError
		if errors.As(err, &ie) || strings.Contains(err.Error(), "turn panicked") {
			a.crashed()
		}
		if ev.failed != nil { // a Later turn: its own failure, not its handler's
			ev.failed(a.asError(err))
			a.m.afterTurn(a, cur)
			return
		}
		target := ev
		if pk != nil {
			target = pk.ev
			a.parks--
		}
		if target.reply != nil {
			target.reply <- result{err: a.asError(err)}
		} else {
			// Nobody waits for a reactor or an alarm: the log is where
			// its failure shows. Its turn rolled back; a scheduled alarm is
			// retried a minute later (alarmDone).
			what := target.kind
			if target.name != "" {
				what += " " + target.name
			}
			a.log("error", what+" failed: "+a.asError(err).Message)
			a.alarmDone(target, a.asError(err).Message)
		}
		a.m.afterTurn(a, cur)
		return
	}
	for _, f := range cur.out {
		f()
	}
	// A watched promise that fulfilled is reported once its turn committed.
	for _, w := range settled {
		w.done(w.p.Result(), nil)
	}
	a.m.afterTurn(a, cur)
	if ev.failed != nil {
		// A Later turn runs while its I/O is in flight; that I/O's own
		// continuation, which always follows, settles or keeps the park.
		return
	}
	// Settle, or park.
	root := pk.rootOr(val)
	target := ev
	if pk != nil {
		target = pk.ev
	}
	switch {
	case root == nil:
		a.alarmDone(target, "")
		if target.reply != nil {
			target.reply <- result{v: a.export(val)}
		}
	case root.State() == goja.PromiseStatePending:
		if pk == nil {
			a.parks++
			target.park = &park{root: root, ev: target, ctx: ctxObj}
		}
	default:
		if pk != nil {
			a.parks--
		}
		if root.State() == goja.PromiseStateFulfilled {
			a.alarmDone(target, "")
		} else {
			a.alarmDone(target, a.jsError(root.Result()).Message)
		}
		if target.reply != nil {
			if root.State() == goja.PromiseStateFulfilled {
				target.reply <- result{v: a.export(root.Result())}
			} else {
				target.reply <- result{err: a.jsError(root.Result())}
			}
		}
	}
}

func (pk *park) rootOr(v goja.Value) *goja.Promise {
	if pk != nil {
		return pk.root
	}
	if v == nil {
		return nil
	}
	if p, ok := v.Export().(*goja.Promise); ok {
		return p
	}
	return nil
}

// continueWith posts the turn that resumes a parked handler: resolve runs
// (inside that turn) the JavaScript after the await.
func (a *Actor) continueWith(ev *event, resolve func() error) {
	_ = a.m.push(a.st.ID, &event{kind: "cont", principal: ev.principal, visitor: ev.visitor, via: ev.via, parent: ev, owner: a,
		run: func(a *Actor, _ *goja.Object) (goja.Value, error) { return nil, resolve() }})
}

// io starts real I/O from inside a turn and returns its promise. work runs
// on its own goroutine; settle runs in the continuation turn.
func (a *Actor) io(work func() (any, error), settle func(v any) (goja.Value, error)) goja.Value {
	if a.cur == nil {
		panic(a.vm.NewTypeError("I/O is only possible while handling an event"))
	}
	p, resolve, reject := a.vm.NewPromise()
	ev := a.cur.ev
	if ev.parent != nil {
		ev = ev.parent
	}
	go func() {
		v, err := work()
		a.continueWith(ev, func() error {
			if err != nil {
				return reject(a.errValue(a.asError(err)))
			}
			out, err := settle(v)
			if err != nil {
				return reject(a.errValue(a.asError(err)))
			}
			return resolve(out)
		})
	}()
	return a.vm.ToValue(p)
}

func (a *Actor) crashed() {
	now := time.Now()
	a.mu.Lock()
	a.crashes = append(a.crashes, now)
	recent := 0
	for _, t := range a.crashes {
		if now.Sub(t) < time.Minute {
			recent++
		}
	}
	a.mu.Unlock()
	if recent >= 3 {
		a.m.markBroken(a, "3 crashed turns in a minute")
	}
}

// Seen is the visitor as an app with these capabilities may see them
// (SLOP3-014): the person's name only with the user capability's profile
// scope, and, for a page, their id only when it declares user (the
// claude.ai contract). An actor always gets the id: it is the app's own
// server half, and apps key their data on it. The store acting as itself
// (alarms, reactors, setup) is not a person and is shown as it is.
func (v Visitor) Seen(caps rt.Caps, page bool) Visitor {
	v.Email = "" // only ctxObject adds it back, under the email scope and policy
	if strings.HasPrefix(v.ID, "store:") {
		return v
	}
	if !caps.Scopes["profile"] {
		v.Name = ""
		if v.Delegate != nil {
			c := *v.Delegate
			c.Name = ""
			v.Delegate = &c
		}
	}
	if page && !caps.Declared["user"] {
		v.ID = ""
	}
	return v
}

// ctxObject is the ctx a handler receives.
func (a *Actor) ctxObject(ev *event) *goja.Object {
	vm := a.vm
	o := vm.NewObject()
	seen := ev.visitor.Seen(a.run.Manifest.Caps, false)
	if a.run.Manifest.Caps.Scopes["email"] && a.m.allowedFor(a.run.App, "user.email", ev.visitor.Audience) {
		seen.Email = ev.visitor.Email
	}
	seen.Via = viaOf(ev, seen, a.run.App)
	seen.Claims = claimsOf(seen, a.run.App)
	vis := a.toJS(seen)
	_ = o.Set("visitor", vis)
	_ = o.Set("principal", vis) // the lab's name for it
	_ = o.Set("store", a.toJS(map[string]any{"id": a.st.ID, "type": a.st.Meta("type")}))
	_ = o.Set("app", a.toJS(map[string]any{"id": a.run.App, "version": a.run.N}))
	_ = o.Set("event", a.toJS(map[string]any{"kind": ev.kind, "name": ev.name, "late": ev.late}))
	// ctx.storage, as a Durable Object's state.storage (storage.go).
	_ = o.DefineAccessorProperty("storage", vm.ToValue(func() goja.Value { return a.storageModule() }), nil, goja.FLAG_FALSE, goja.FLAG_TRUE)
	_ = o.DefineAccessorProperty("now", vm.ToValue(func() int64 {
		if a.cur != nil {
			return a.cur.now()
		}
		if ev.root().now != 0 {
			return ev.root().now
		}
		return time.Now().UnixMilli()
	}), nil, goja.FLAG_FALSE, goja.FLAG_TRUE)
	_ = o.DefineAccessorProperty("rev", vm.ToValue(func() int64 {
		if a.cur != nil {
			return a.cur.rev
		}
		return a.st.Head()
	}), nil, goja.FLAG_FALSE, goja.FLAG_TRUE)
	_ = o.Set("need", func(level string) goja.Value {
		need, ok := rt.ParseLevel(level)
		have, _ := rt.ParseLevel(ev.visitor.Level)
		if !ok {
			a.throw(fail("invalid_argument", "unknown level %q", level))
		}
		if have < need {
			a.throw(fail("permission_denied", "this needs %s; you have %s", level, orNone(ev.visitor.Level)))
		}
		return goja.Undefined()
	})
	_ = o.Set("needAudience", func(aud string) goja.Value {
		if !sysdb.InGroup(ev.visitor.Audience, aud) {
			a.throw(fail("audience_required", "this is for %ss", aud))
		}
		return goja.Undefined()
	})
	_ = o.Set("fail", func(code, msg string) goja.Value {
		a.throw(fail(code, "%s", msg))
		return goja.Undefined()
	})
	_ = o.Set("log", func(call goja.FunctionCall) goja.Value {
		a.log("log", joinArgs(vm, call.Arguments))
		return goja.Undefined()
	})
	return o
}

func orNone(s string) string {
	if s == "" {
		return "none"
	}
	return s
}

// throw raises an Error as a JS exception with .code.
func (a *Actor) throw(e *Error) {
	panic(a.errValue(e))
}

func (a *Actor) errValue(e *Error) goja.Value {
	obj, err := a.vm.New(a.vm.Get("Error"), a.vm.ToValue(e.Message))
	if err != nil {
		return a.vm.ToValue(e.Error())
	}
	_ = obj.Set("code", e.Code)
	if e.Confirm != "" {
		_ = obj.Set("confirm", e.Confirm)
	}
	if e.Extra != nil {
		_ = obj.Set("extra", a.toJS(e.Extra))
	}
	return obj
}

// jsError turns a thrown JS value into an Error, keeping its .code.
func (a *Actor) jsError(v goja.Value) *Error {
	if obj, ok := v.(*goja.Object); ok {
		msg := ""
		if m := obj.Get("message"); m != nil {
			msg = m.String()
		}
		if c := obj.Get("code"); c != nil && !goja.IsUndefined(c) && c.String() != "" {
			e := &Error{Code: c.String(), Message: msg}
			if cf := obj.Get("confirm"); cf != nil && !goja.IsUndefined(cf) {
				e.Confirm = cf.String()
			}
			if x := obj.Get("extra"); x != nil && !goja.IsUndefined(x) {
				e.Extra, _ = a.fromJS(x).(map[string]any) // a rethrown verb error keeps its details
			}
			return e
		}
		if msg != "" {
			return &Error{Code: "actor_error", Message: msg}
		}
	}
	return &Error{Code: "actor_error", Message: v.String()}
}

// asError converts any error from a turn into an *Error.
func (a *Actor) asError(err error) *Error {
	var e *Error
	if errors.As(err, &e) {
		return e
	}
	var ex *goja.Exception
	if errors.As(err, &ex) {
		e := a.jsError(ex.Value())
		if e.Code == "actor_error" {
			e.Message = ex.Error()
		}
		return e
	}
	var ie *goja.InterruptedError
	if errors.As(err, &ie) {
		return fail("actor_error", "%v", ie.Value())
	}
	if errors.Is(err, store.ErrAppCode) {
		return fail("permission_denied", "%v", err)
	}
	if errors.Is(err, store.ErrReadOnly) {
		// The event's principal may only read (a read-only delegate, an
		// admin's actor.call --as without --write): the action wrote.
		return fail("permission_denied", "this action writes, and its caller may only read (a read-only credential, or --as without --write); nothing was written")
	}
	var de *store.DocError
	if errors.As(err, &de) {
		return fail("invalid_argument", "%s", de.Msg)
	}
	return fail("actor_error", "%v", err)
}

// toJS converts Go data to plain JS data through JSON.
func (a *Actor) toJS(v any) goja.Value {
	if v == nil {
		return goja.Null()
	}
	b, err := json.Marshal(v)
	if err != nil {
		return goja.Null()
	}
	// JSON.parse makes native objects and arrays: values wrapped from Go
	// maps and slices would not keep in-place changes (push on a nested
	// array would be lost when the object is written back).
	parse, ok := goja.AssertFunction(a.vm.Get("JSON").ToObject(a.vm).Get("parse"))
	if !ok {
		return goja.Null()
	}
	out, err := parse(goja.Undefined(), a.vm.ToValue(string(b)))
	if err != nil {
		return goja.Null()
	}
	return out
}

// export converts a JS value to JSON data (JSON.stringify's rules).
func (a *Actor) export(v goja.Value) any {
	if v == nil || goja.IsUndefined(v) || goja.IsNull(v) {
		return nil
	}
	if p, ok := v.Export().(*goja.Promise); ok {
		return a.export(p.Result())
	}
	j := a.vm.Get("JSON").ToObject(a.vm)
	stringify, _ := goja.AssertFunction(j.Get("stringify"))
	s, err := stringify(j, v)
	if err != nil || goja.IsUndefined(s) {
		return nil
	}
	var out any
	dec := json.NewDecoder(strings.NewReader(s.String()))
	dec.UseNumber()
	if dec.Decode(&out) != nil {
		return nil
	}
	return out
}

// fromJS converts a JS argument to plain Go data (numbers as json.Number).
func (a *Actor) fromJS(v goja.Value) any {
	return a.export(v)
}

func joinArgs(vm *goja.Runtime, args []goja.Value) string {
	parts := make([]string, len(args))
	for i, v := range args {
		if obj, ok := v.(*goja.Object); ok && obj.ClassName() != "Error" {
			j := vm.Get("JSON").ToObject(vm)
			stringify, _ := goja.AssertFunction(j.Get("stringify"))
			if s, err := stringify(j, v); err == nil && !goja.IsUndefined(s) {
				parts[i] = s.String()
				continue
			}
		}
		parts[i] = v.String()
	}
	return strings.Join(parts, " ")
}

// fn returns def.<group>.<name> (or def.<group> when name is "") as a
// function, or nil.
func (a *Actor) fn(group, name string) goja.Callable {
	v := a.def.Get(group)
	if v == nil || goja.IsUndefined(v) {
		return nil
	}
	if name != "" {
		obj, ok := v.(*goja.Object)
		if !ok {
			return nil
		}
		v = obj.Get(name)
		if v == nil {
			return nil
		}
		if o, ok := v.(*goja.Object); ok {
			if run := o.Get("run"); run != nil {
				if f, ok := goja.AssertFunction(run); ok {
					return f
				}
			}
		}
	}
	f, _ := goja.AssertFunction(v)
	return f
}

// keys lists the own keys of def.<group> (any goroutine).
func (a *Actor) keys(group string) []string { return a.groups[group] }

// send queues an event on the store's inbox and waits for its result. If
// the actor stops meanwhile (a new version, a restart, an idle retire), the
// event stays queued for the actor that replaces it: it is never sent
// twice.
func (a *Actor) send(ctx context.Context, ev *event) (any, error) {
	ev.reply = make(chan result, 1)
	ctx, cancel := context.WithTimeout(ctx, CallTimeout)
	defer cancel()
	if err := a.m.push(a.st.ID, ev); err != nil {
		return nil, err
	}
	for cur := a; ; {
		select {
		case r := <-ev.reply:
			return r.v, r.err
		case <-ctx.Done():
			ev.gone.Store(true)
			return nil, fail("unavailable", "the actor did not answer in time")
		case <-cur.stop:
			next, err := a.m.Get(ctx, a.st.ID)
			if err == nil && next == nil {
				err = fail("not_found", "%s has no actor", a.st.ID)
			}
			if err != nil {
				ev.gone.Store(true)
				return nil, err
			}
			cur = next
		}
	}
}
