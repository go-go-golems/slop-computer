---
Title: 'Review: actors and the JavaScript runtimes'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:00.974890934-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: actors and the JavaScript runtimes

## Scope and method

**Area.** `pkg/actor` (6,036 lines of Go, plus `express.js` and `storage.js`),
`pkg/doors/actors` (1,435), `pkg/jseval` (1,789), `pkg/jsrt` (22),
`pkg/tscompile` (271), `pkg/npmvendor` (1,315); the help pages
`pkg/doc/topics/40-actors.md` and `42-alarms.md`; and, because an intern will
read it first, the actor sections of `doc/design/slop-v3.md` (§6.3-6.5,
§8.4, §15.3-15.4). Revision d16fc496.

**What I read.** Every non-test Go file of `pkg/actor`, `pkg/jseval`,
`pkg/jsrt` and `pkg/tscompile`; the main files of `pkg/doors/actors` and
`pkg/npmvendor`; the callers that close the loop (`pkg/kernel/apps.go`,
`pkg/store/turn.go:73-135`, `pkg/commands/actors.go:56-99`,
`pkg/commands/eval.go`, `pkg/doors/pages/actors.go:150-323`,
`pkg/host/host.go`, `pkg/config/config.go:63-172`); the shared deadcode and
lint output filtered to these packages.

**What I ran.** Thirteen experiments as tests added through
`go test -overlay` (the test files live in
`/tmp/claude-1000/actors-review-MgIX/`; nothing was added to the
repository), using the in-process harness of `pkg/host/harness_test.go`:

```sh
cd /home/manuel/code/wesen/slop-computer
GOWORK=off go test -tags sqlite_fts5 -overlay /tmp/claude-1000/actors-review-MgIX/overlay.json ./pkg/host/ -run TestReview -v -count=1
GOWORK=off go test -tags sqlite_fts5 -overlay /tmp/claude-1000/actors-review-MgIX/overlay2.json ./pkg/jseval/ -run TestReview -v -count=1
```

Each `wrong` finding below says which experiment verified it. The diary
(`reference/12-diary-actors-reviewer.md`) has the exact outputs.

**Not covered in depth.** `pkg/doors/actors/agents.go` and
`modworkshop.go` beyond their structure (the doors reviewer also covers
actor modules); `pkg/npmvendor` and `pkg/tscompile` were read but yielded
nothing worth a finding beyond a duplicated constant
(`npmvendor/vendor.go:29` copies `store.MaxTreeFiles`).

## How it works

### Purpose and place

An **actor** is the server half of an app: the app's `actor.js` (or `.ts`),
run on the server once per store that runs the app. `pkg/actor` is the
runtime that loads it, feeds it events one at a time, and makes each event
one SQLite transaction (a **turn**) on the store. `pkg/doors/actors` adds the
modules that reach outside the store (room, sample, platform, agents,
system, workshop).

Who calls the runtime:

- the `actor.call` verb (`pkg/commands/actors.go:56-99`), which the CLI,
  MCP, `/api/v1` and app verbs all reach;
- the page RPC of `claude.use('slop')` (`pkg/doors/pages/actors.go:81`);
- HTTP routes on mounts (`pkg/doors/pages/actors.go:168-324` →
  `Manager.MatchRoute`, `Manager.Serve`);
- another store's actor through `use('stores')` (`modules.go:824-841`);
- the kernel: `k.Activate`, `k.OnActivated`, `k.OnDeleted` and a commit
  subscription, all installed by `actor.New` (`manager.go:104-113`);
- the alarm scheduler `Manager.Start` (`manager.go:1125`), started only by
  `Server.Serve` (`pkg/host/host.go:299-301`), not by the test harness.

What the runtime calls: the kernel (`Running`, `Store`, `Access`,
`Registry`, `Ledger`, `People`), the store's turn API (`store.Turn`:
`Query`, `Exec`, `GetDoc`, `SetDoc`, `PutFile`, …), and go-go-goja's
`engine.Runtime`, which owns the goja VM and its event-loop goroutine.

### The main types

| Type | Where | What it is |
| --- | --- | --- |
| `Manager` | `manager.go:32` | One per server. `actors` (store → running `Actor`), `inboxes` (store → queue), `broken` (store → why, keyed `app@n`), caches of app files and logs, `gen` (bumped on every restart so stale builds are dropped), and hooks set by other packages: `Policy`, `Secret`, `Paths`, `Grant`, `Around`, `TurnLimit`, `ReactorBudget`; `provided` (`Provide`) and `modules` (`Register`). |
| `Actor` | `actor.go:346` | One per running store. `host`/`vm` (the runtime), `def` (the object passed to `defineActor`), Go copies of its shape (`groups`, `routes`, `requires`, `undeclared`, `schemas`) that other goroutines may read, per-actor module state (`storage`, `database`, `express`, `loaded`, `fs`, `savepoints`), the loop's channels (`wake`, `stop`), `cur` (the turn in progress), `parks` (handlers waiting on I/O), crash times, and reactor-queued flags. |
| `inbox` | `inbox.go:15` | A store's queue of `*event`, at most 256 (`inboxLimit`, continuations excepted). It belongs to the store, not the actor, so a replaced or retired actor's successor takes what is queued. |
| `event` | `actor.go:237` | One thing to do: `kind` (`action`, `http`, `alarm`, `reactor`, `setup`, `cont`), `name`, the `principal` (who it acts for) and `visitor` (its projection for JavaScript), `via`, `run` (the Go closure that calls into JavaScript), `reply`, `park`, `parent`/`owner` (for continuations), `failed` and `watches` (for sample's tool calls). |
| `turn` | `actor.go:327` | The turn in progress: the `store.Turn`, its event, `out` (functions released after commit, such as room messages), `rev`, `alarms` (refresh the schedule), and the db `view`. |
| `park` | `actor.go:320` | An event whose handler returned a pending promise: the root promise, the event, its `ctx` object. |
| `vmHost` / `engineHost` | `host.go:21`, `enginehost.go:74` | The interface every entry into the VM goes through (`Run`, `Interrupt`, `Close`) and its one implementation over a go-go-goja engine runtime. |
| `Visitor`, `Via` | `actor.go:41`, `actor.go:96` | What `ctx.visitor` shows; built by `Manager.VisitorOf` (`manager.go:413`). Authority always comes from the event's `access.Principal`, never from the Visitor. |
| `Module`, `Class`, `Grant` | `catalog.go:38-87` | The catalog of Go modules with a class (`data`, `own`, `scoped`, `trusted`) saying where their safety comes from. |
| `Error` | `actor.go:218` | An error with a code; in JavaScript an `Error` with `.code`. |

```text
Manager ── actors ──▶ Actor (one per store) ── host ──▶ engineHost ──▶ engine.Runtime (goja VM + loop goroutine)
   │                    │  def: the defineActor object (touched only on the actor's goroutine)
   │                    │  groups/routes/requires/schemas: Go copies, read by other goroutines
   ├── inboxes ──▶ inbox (one per store; outlives any one Actor)
   ├── broken, files, logs (caches; logs are the only actor log there is)
   ├── hooks: Policy, Secret (host), Paths (pages door), Grant (actors door), Around/TurnLimit (tests)
   ├── provided: room, sample, platform, agents (Provide, from the actors door)
   └── modules: database, express, fs, path, yaml, crypto, events, buffer, system, workshop (Register)
```

### One action call, end to end

`slop call t1 count '{"name":"coffee"}'` arrives as the `actor.call` verb.

1. `actor.call` (`pkg/commands/actors.go:56-99`) checks that the caller may
   view the store, handles `--as`, builds the Visitor with
   `Manager.VisitorOf` (`manager.go:413`: level and audience on the store,
   LLM access, how they came in), and calls `Manager.Call`.
2. `Manager.Call` (`manager.go:656`) calls `Manager.Get` (`manager.go:189`).
   `get` asks the kernel which version runs (`kernel.Running`,
   `pkg/kernel/apps.go:58`); **this call activates a newer pushed snapshot
   if there is one**. If no actor runs that `app@n`, it reads the version's
   code files (`appFiles`, `manager.go:151`), builds an actor (`build`,
   `actor.go:411`: `newHost` makes an engine runtime, `load` installs
   `defineActor`, `use`, `require`, `console`, `Date.now`, runs
   `actor.js` under the turn limit, merges express routes, and
   `readShape` copies the definition's keys, `requires` and schemas to Go),
   checks route policies (`routes.go:41`), installs it in `m.actors` and
   starts its goroutine (`go a.loop()`).
3. Still in `Call`: the action must exist; `mayCall` (`manager.go:688`)
   checks the visitor's level against `requires` (an action without one
   needs admin; a caller with no level gets `not_found`); `checkArgs`
   (`argschema.go:119`) validates against the action's `args` schema.
4. `Actor.send` (`actor.go:1233`) gives the event a reply channel and calls
   `Manager.push` (`inbox.go:31`), which appends it to the store's inbox and
   wakes the actor. `send` then waits up to `CallTimeout` (60 s); if the
   actor stops meanwhile it follows the next one (the event stays queued).
5. The actor's goroutine (`loop`, `actor.go:687`) `take`s the event
   (`inbox.go:54`) and calls `handle` (`actor.go:734`), which enters the VM
   through `enter` (`host.go:38`) → `engineHost.Run` (`enginehost.go:91`,
   one `Owner.Call` on the engine's loop).
6. `turnFor` (`actor.go:760`) decides the turn's permit (`turnPermit`,
   `manager.go:380`: the principal's level on the store, write only if the
   principal's limits allow writes) and opens the transaction with
   `Store.Do` (`pkg/store/turn.go:73`: the store mutex, `BEGIN IMMEDIATE`).
   Inside, it builds `ctx` (`ctxObject`, `actor.go:990`) and runs the
   event's closure under `limited` (`host.go:50`: a timer interrupts the VM
   after 5 s). The closure calls `actions.count.run(ctx, args)`.
7. Module calls inside the handler (`sql.run`, `db.doc().set`) run on the
   same `store.Turn`. When the handler returns, open `database.begin()`
   savepoints roll back, and `Store.Do` commits: one rev, the changes to the
   log, then `Store.OnCommit` → the kernel's subscribers → `Manager.onCommit`
   (reactors).
8. Back in `turnFor`: released outputs (`cur.out`) run, and the return value
   is exported through `JSON.stringify` and sent on the reply channel. If the
   handler returned a **pending promise** instead, the event is parked.

```mermaid
sequenceDiagram
  participant V as actor.call verb
  participant M as Manager
  participant K as kernel
  participant Q as store inbox
  participant L as Actor.loop
  participant H as engineHost (loop goroutine)
  participant S as store.Turn
  V->>M: Call(store, action, args, principal, visitor)
  M->>K: Running(store) (may activate a new version)
  M->>M: Get: build actor if needed (load actor.js)
  M->>M: mayCall (requires), checkArgs (schema)
  M->>Q: send → push(event{kind: action, reply})
  Q-->>L: wake
  L->>Q: take
  L->>H: enter("turn action")
  H->>S: turnFor: turnPermit, Store.Do (BEGIN IMMEDIATE)
  H->>H: limited(5 s): actions[name].run(ctx, args)
  S-->>H: COMMIT (rev, log, OnCommit → reactors)
  H-->>V: reply (value), or park if the promise is pending
```

### Awaiting I/O: continuations and parks

A module that does real I/O (`fetch`, `sample`, `time.sleep`, another
store's `call`, the verb-backed `system`/`workshop` functions) calls
`Actor.io` (`actor.go:924`, exported as `IO`): it returns a goja promise and
runs the work on a new goroutine. When the work ends, `continueWith`
(`actor.go:917`) pushes a `cont` event whose `parent` is the original event
and whose `owner` is this actor. Its turn runs `resolve` or `reject`, which
makes goja run the code after the `await` inside a **new transaction**.
`turnFor` then looks at the root promise kept in the parent's `park`:
pending, it stays parked; settled, the reply goes to the original caller.
Writes before the `await` are already committed; the help page's
troubleshooting row ("re-read before writing after an await") is the
practical consequence.

`sample` with tools needs more: the model calls tools while the handler is
parked. `Actor.Later` (`modules.go:103`) posts each tool call as its own
continuation turn with a `failed` callback, and `Actor.Watch`
(`modules.go:121`) makes the event wait on the tool's promise; both are used
only by `pkg/doors/actors/sample.go:199-269`.

An actor stops taking events when it is replaced (a new version, a
restart, a policy or trust change bumps `gen` and closes `stop`), retired
(60 s idle, only when `parks == 0`), or broken (three interrupted or
panicked turns within a minute, `crashed`, `actor.go:949`). A continuation
that arrives at a new actor finds `owner != a` and fails its caller with
`actor_error: lost`.

### Activation

`kernel.Running` notices that the store's ref points at a snapshot newer
than `app_version` and runs `kernel.activate` (`pkg/kernel/apps.go:225`):
one store turn, as `system`, that calls `Manager.activate`
(`manager.go:492`):

1. Pending migrations `sql/*.sql` in name order; an applied one whose
   sha256 changed fails the activation.
2. If the app has an actor, a throwaway actor is built (loading `actor.js`)
   and `Manager.setup` (`manager.go:545`) runs `setup(ctx)` and `smoke(ctx)`
   as the store itself (a pending promise is an error), records `every`
   alarms in `_alarms` (dropping undeclared recurring ones), inserts cursors
   for new reactors at the current head, and writes the store meta `claims`
   when a reactor is keyed `claim`.
3. `app_version` is set; the turn commits; `onActivated` stops the old
   version's actor and refreshes the schedule. The real actor is built again
   on first use.

### Reactors

`Manager.onCommit` (`manager.go:881`) runs for every commit of every store
(except those made by reactors or activation). It builds or finds the
store's actor, and if some `on` key selects the commit (`selects`,
`manager.go:1013`: `doc:<glob>`, `file:<glob>`, `table:`, `ref:`,
`snapshot`, `schema`, `claim`, `*`), queues one reactor event
(`queueReactor`, at most one queued). Its turn (`react`, `manager.go:943`)
walks every reactor key, reads `_cursors`, reads the log after it 200
commits at a time (at most 5,000 commits or a quarter of the turn limit),
calls the matching handler for each commit, and moves the cursor in the
same transaction. That is what makes delivery exactly once. If it stops
at its budget, it queues another turn after the commit.

`system:<kind>` reactors (`sysreact.go`) follow `system.db`'s log instead,
only for apps that declare and are trusted with the `system` module
(`followsSystem`); `followSystem` wakes the running actors on every
`system.db` commit, and a rebuilt actor catches up in `get`.

### Alarms

`_alarms` (in each store) holds one-shot alarms (`alarm.at`) and
recurring ones (`every`, from `setup`, or `alarm.every`). After a turn that
touched them, `refreshSchedule` (`manager.go:1109`) mirrors the store's
earliest `at` into `system.db`'s schedules. `Manager.Start` ticks every
second, asks the registry for due stores and calls `Fire` →
`FireAt` (`manager.go:1154`), which pushes the schedule a minute ahead and
queues an `alarm` event. Its turn (`alarm`, `manager.go:1229`) takes the
first due alarm, reschedules (recurring) or deletes (one-shot) it, and calls
`every.<name>.run` or `alarms.<name>`. `alarmDone` (`manager.go:1179`)
records the outcome in `_alarm_runs` in its own turn and, for a failed
scheduled run, moves it a minute ahead. Cron specs run in the server's zone
unless prefixed `CRON_TZ=`.

### HTTP routes and calls between stores

Routes are the `http` keys (`'GET /api/x'`) plus what `require('express')`
registered while `actor.js` loaded (`express.go`, merged into `def.http`).
`MatchRoute` (`manager.go:774`) picks the best pattern within the mount's
API allowlist; the pages door checks the route's level and audience, reads
the body, and `Serve` (`manager.go:802`) runs it as an `http` event; `toRes`
maps `{status, headers, json|html|text|body|asset}` to a response.

`use('stores').open(alias, {as})` (`modules.go:691`) resolves a binding
and returns a handle whose every call re-decides access in the calling turn
(`fresh`). Reads (`docs.get`, `docs.query`, `files.text`, …) run
synchronously against the other store; `call(action, args)` is I/O: it
calls `Manager.Call` for the target from a goroutine, as the caller narrowed
by a transient link (`viaBinding`) or as the store itself.

### Modules: how `use(name)` resolves

`Actor.module` (`modules.go:28`) answers `use(name)`:

1. a hard-coded switch for the store's own modules: `sql`, `db`, `files`,
   `alarm`, `storage`, `time`, `log`, `stores`, and the policy-gated
   `fetch` and `secrets`;
2. `Manager.provided` (filled by `Provide`, `registry.go:10`): `room`,
   `sample`, `platform`, `agents`, bound by `pkg/doors/actors`;
3. `Manager.modules`, the catalog (`Register`, `catalog.go:182`):
   `database`, `express`, `fs`, `path` (`builtins.go`), `yaml`, `crypto`,
   `events`, `buffer` (`bridge.go`, wrapped from go-go-goja and goja_nodejs),
   and `system`, `workshop` (`pkg/doors/actors/modules.go:48-70`).
   Catalog modules are built once per actor and, unless `Plain`, wrapped so
   each call is counted and, for granted classes, the grant is re-checked.

`require(name)` (`actor.go:586`) resolves only the eight names in
`reservedModules` (`database.go:39`) as modules, then names vendored in
`app.json` `slop.imports.actor`, then files of the app's tree (`.js`,
`.cjs`, `.json`, TypeScript compiled per file by `tscompile`).

### The JavaScript runtimes slop has

| Runtime | Package | Live? | Runs |
| --- | --- | --- | --- |
| Actor runtime: go-go-goja `engine.Runtime` with its own event loop, built empty (no default modules or globals) | `pkg/actor/enginehost.go` | yes, the only actor runtime | `actor.js` per store, in the server process |
| "direct" host (goja driven by the actor's goroutine) | was `pkg/actor/host.go` | removed in SLOP3-021; the config key `actors.runtime` and the `vmHost` interface remain | — |
| Eval workers: a fresh plain `goja.Runtime` per program in a `slop eval-worker` child process with rlimits (RLIMIT_DATA, RLIMIT_CPU, NOFILE 16, FSIZE 0), a heap watchdog, a minimal environment and an empty directory | `pkg/jseval` | yes | `slop eval` programs; each `slop.<group>.<verb>()` call goes back over a JSON-lines pipe to the server, which runs the verb as the caller (`pkg/commands/eval.go:31-48`) |
| App verbs | `pkg/appverbs` | yes (CLI side) | app-defined CLI verbs, in the `slop` client |

All three live runtimes call `jsrt.ForAppCode` (`pkg/jsrt/jsrt.go`), which
makes goja ignore source-map URLs that would read the host's disk. All three
compile TypeScript with `tscompile.Compile` (profiles `Page`, `Actor`,
`Eval`: esbuild transform per file, no type checking, a 64 MiB LRU keyed by
content, profile, tsconfig and compiler version). `pkg/npmvendor` is
CLI-only: `slop vendor add` downloads an npm package, bundles it with
esbuild into `vendor/<name>@<version>/` (ES modules for pages, CommonJS for
the actor) and writes `slop.imports` in `app.json`.

The eval pool (`jseval/pool.go`) keeps up to `Workers` processes (4), each
retired after 100 jobs, a timeout, a protocol violation or a job whose heap
passed half its limit; per-credential and per-person slots
(`slots.go`) bound one caller's share. The protocol (`protocol.go`) carries
no principal: the worker cannot claim to be anyone.

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | wrong | medium | S | An action's `requires` and args schema are checked against one version's actor; the event can run on the next version's |
| 2 | wrong | medium | S | `sql.transaction` rolls back document and file writes but not their change records: the log reports changes that never happened |
| 3 | wrong | medium | M | One reactor that throws stalls every reactor of the store, on every later commit |
| 4 | wrong | medium | S | Async reactors are accepted; what runs after their `await` is outside exactly-once, and a throw there is committed and logged nowhere |
| 5 | wrong | medium | S | A failed continuation turn does not end its handler: later continuations commit after the caller got the error, and the actor never retires |
| 6 | wrong | low | S | Eval results, `fetch().json()`, `sample.json()` and alarm data are wrapped Go maps: `push` on a nested array is silently lost |
| 7 | complexity | medium | S | Every commit to a store whose actor is idle builds the actor, only to learn whether a reactor wants the commit |
| 8 | wrong | low | S | `mount.routes` on a store broken by a route policy leaks a runtime per call |
| 9 | wrong | low | S | The scheduler runs one empty extra turn per alarm, and retries (and logs) a broken store's due alarm every second forever |
| 10 | docs | medium | S | The actors page says `require()` resolves every module name; only eight resolve |
| 11 | docs | low | S | Smaller help-page mismatches: `system:` reactors, `alarm fire` moving interval alarms, `late`, the 4 MiB response limit, `running` |
| 12 | docs | medium | M | The design doc describes an actor runtime that was not built (250 ms turns, async_reactor, ctx.exclusive, running alarms, leases, fetch IP checks) |
| 13 | remove | low | S | Dead state and fields: `_alarms.running`, `_cursors.epoch`, `modFunc.Confirm`, `jseval.Serve` |
| 14 | legacy | low | S | Leftovers of the removed direct runtime and old names: `actors.runtime`, `RuntimeEngine`, "direct host" comments, `ctx.principal`, `every.cron` |
| 15 | complexity | low | S | `vmHost` (one implementation) and `turnOwner` (runtimebridge bridging) serve no production module |
| 16 | remove | low | M | The go-go-goja compatibility modules (fs, path, database, storage, yaml, crypto, events, buffer) are used by no app in the repository |
| 17 | refactor | medium | M | Four mechanisms resolve a module name, with duplicate caches; `slop app modules` shows a part |
| 18 | refactor | medium | M | `manager.go` and `actor.go` mix six concerns each; the seams are clear |
| 19 | refactor | low | S | The Manager is configured by mutation from three packages; a nil `Policy` allows everything |
| 20 | complexity | low | M | Activation loads `actor.js` in a throwaway runtime, then again on first use |
| 21 | wrong | low | S | Plain `http:` routes' `level` and `audience` are not validated at load (express's are): a typo makes a route unreachable silently |
| 22 | confusing | low | S | File names and comments that mislead (`types.go`, `registry.go`, `util.go`, misplaced doc comments, a wrong path in `actor.d.ts`) |

### 1. An action's `requires` is checked against one version and run by another

- **Category:** wrong. **Severity:** medium (an authorization check; a narrow window). **Effort:** S.
- **Evidence:** `Manager.Call` (`pkg/actor/manager.go:656-685`) checks `a.mayCall(action, vis)` and `a.checkArgs` on the actor `Get` returned, then `a.send` queues the event on the **store's** inbox. By design the next actor takes what is queued (`inbox.go:9-14`: "when a new version replaces the actor … the next actor takes what is still queued"), and `send` follows it (`actor.go:1247-1256`). The event's `run` closure looks up `a.fn("actions", action)` on whichever actor runs it, but neither the level nor the args are checked again.
- **Scenario, verified** (`TestReviewRequiresAcrossVersions`): v1 has `x: {requires: 'view'}`; the actor is busy with another action (held in `Manager.Around`); mia (view) calls `x` and passes the v1 check; v2 (`x: {requires: 'admin'}`) is pushed and activated; the turn is released. Result: `200 {level: view, version: 2}`: v2's admin-only code ran for a viewer. Called again directly: `403 x needs admin; you have view`. The same applies to the `args` schema (same code path; by reading).
- **Suggestion:** redo `mayCall` and `checkArgs` inside the event's `run` closure against the actor that runs it (the closure already receives it), or store the checked `a.key` on the event and fail with `unavailable: the app changed, retry` when it differs.

### 2. `sql.transaction` leaves change records for writes it rolled back

- **Category:** wrong. **Severity:** medium (the store's log, reactors and live pages see a change that did not happen). **Effort:** S.
- **Evidence:** `sql.transaction` (`pkg/actor/modules.go:272-287`) opens `SAVEPOINT spN`, runs the callback, and on a throw does `ROLLBACK TO`. Document and file writes record their change in the turn's change list as they happen; `database.begin()` exists with exactly this hazard in mind and refuses them while a savepoint is open (`database.go:167-175`, called from `ownPath`, `modules.go:363`, and `files.write`, `modules.go:535`). `sql.transaction` does not.
- **Scenario, verified** (`TestReviewSQLTransactionDocs`): `try { sql.transaction(() => { db.doc('t/1').set({a: 1}); throw new Error('undo'); }); } catch (e) {}` → the action sees `t/1` absent, `docs.get t/1` is 404, and the log's rev 4 says `changes: [{key: t/1, kind: doc, op: set, version: 1}], summary: set doc t/1`. The same code with `database.begin()` is refused: `documents cannot change while a database transaction is open`. `storage.transactionSync` uses `sql.transaction` too (`storage.js:254-266`), but buffers its writes, so it is not affected.
- **Suggestion:** make `sql.transaction` share `database.begin`'s savepoint list (push onto `a.savepoints`), so `noOpenTransaction` covers both; better, keep one savepoint mechanism (see finding 17).

### 3. One reactor that throws stalls every reactor of the store

- **Category:** wrong. **Severity:** medium (a bug in one handler silently stops all of an app's reactions, the `claim` reactor included). **Effort:** M.
- **Evidence:** `react` (`pkg/actor/manager.go:943-998`) runs every reactor key in one turn and returns the first handler error, so the whole turn rolls back, every cursor included. Nothing queues a retry; the next commit that any reactor selects queues the turn again (`onCommit`, `manager.go:881-898`), which re-reads up to 5,000 commits and fails at the same place.
- **Scenario, verified** (`TestReviewReactorStall`): reactors `doc:a/*` (throws for a poison document) and `doc:b/*` (writes `stats/b`). After one poison write to `a/1`, three more writes to `b/*` leave `stats/b` at its old rev; `app.logs` has one `reactor failed: Error: poison` per commit. The help page describes the retry for one reactor (`40-actors.md:385-387`) but not that it blocks the others.
- **Suggestion:** give each reactor key its own turn (cursor and writes together, as now), so a failing reactor stops only itself; and decide what a reactor that fails N times on the same commit does (skip with a log line and an `app.status` warning, or mark the reactor broken) instead of retrying on every commit forever.

### 4. Async reactors run outside exactly-once and fail silently

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `react` and `reactSystem` ignore the value a handler returns (`manager.go:982`, `sysreact.go:138`). An `async` reactor's code after `await` therefore runs in a continuation turn of an event nobody parked (`turnFor` with `pk == nil`, `actor.go:762-765`): it commits on its own, after the cursor has moved; a throw there only rejects a promise nobody watches, so the turn commits what was written before the throw and nothing is logged. The design doc promises the opposite: "An `on` handler that returns a pending promise is an error … `actor_error: async_reactor`" (`doc/design/slop-v3.md:518`); `setup` already refuses a pending promise (`manager.go:570-578`).
- **Scenario, verified** (`TestReviewAsyncReactor`): `async 'doc:a/*'(ctx, c) { db.doc('before/'+c.rev).set(…); await time.sleep(10); db.doc('after/'+c.rev).set(…); if (bad) throw … }` → `before/*` and `after/*` both written for the bad commit, `app.logs` empty, the next commit delivered normally.
- **Suggestion:** after calling a reactor, fail the turn if it returned a pending promise (`reactors must not await I/O; set an alarm`), as `setup` does. Separately, install goja's `SetPromiseRejectionTracker` on the actor VM to log rejections nobody handles (fire-and-forget I/O in actions has the same silent-failure shape).

### 5. A failed continuation turn does not end its handler

- **Category:** wrong. **Severity:** medium (the turn model's promise "the caller gets the error" holds while the handler keeps committing; the actor leaks). **Effort:** S.
- **Evidence:** on a failed turn of a parked event, `turnFor` replies with the error and decrements `parks` (`actor.go:832-838`) but leaves `target.park` set. A later continuation of the same event (a second awaited I/O started before the first finished) finds the park (`actor.go:763-765`), runs the rest of the handler, commits, and decrements `parks` again (`actor.go:884-886`), so `parks` goes to -1 and the idle check `a.parks == 0` (`actor.go:700`) never passes again.
- **Scenario, verified** (`TestReviewParkAfterFailure`, turn limit 200 ms, idle timeout 500 ms): `time.sleep(10).then(() => { while (true) {} }); await time.sleep(600); db.doc('after/1').set(…)` → the caller got `actor_error: turn took longer than 200ms` after 212 ms; `after/1` was written ~400 ms later; two seconds later the actor was still in memory while a control actor had retired.
- **Suggestion:** when a turn of a parked event fails, clear `target.park` and mark the root event finished; drop (or log) continuations whose root is finished, as `loop` already does for `ev.gone` and foreign owners (`actor.go:710-718`).

### 6. Wrapped Go data loses in-place changes

- **Category:** wrong. **Severity:** low (silent data loss in a common idiom, but only in these paths). **Effort:** S.
- **Evidence:** the actor's own converter goes through `JSON.parse` precisely because "values wrapped from Go maps and slices would not keep in-place changes (push on a nested array would be lost …)" (`pkg/actor/actor.go:1140-1142`). Four paths use `vm.ToValue` on decoded JSON instead: every verb result in `slop eval` (`pkg/jseval/scope.go:232-240`), `fetch(...).json()` (`pkg/actor/modules.go:936-942`), `sample.json()` (`pkg/doors/actors/sample.go:105-112`) and alarm `data` (`pkg/actor/manager.go:1267-1273`).
- **Scenario, verified** (`TestReviewWrappedResult` in `pkg/jseval`): a program `const d = slop.docs.get({}); d.items.push(2); …` returns `"items":[1]` and `d.items.length` 1 after the push; the same on `JSON.parse` data gives `[1,2]`; `vm.ToValue(map)` as `fetch().json()` builds it gives `{"items":[1]}`.
- **Suggestion:** convert with `JSON.parse` everywhere (export the actor's `toJS` logic to `jsrt` and use it in all four places).

### 7. Commits build idle actors to look for reactors

- **Category:** complexity (performance). **Severity:** medium. **Effort:** S to M.
- **Evidence:** `onCommit` (`pkg/actor/manager.go:881-898`) calls `m.Get` for every commit of every store, which builds the actor (loading `actor.js`, up to the 5 s limit) when none runs, just to read `a.keys("on")`. Actors retire after 60 s idle, so a page or CLI write after a quiet minute pays a full load even when the app has no reactor. `m.Get` also calls `kernel.Running`, so a document write can activate a pushed version.
- **Scenario, verified** (`TestReviewOnCommitBuilds`): an actor without `on`, stopped before each of five `docs.set` calls → `actor.js` loaded five times.
- **Suggestion:** record the version's self-reactor selectors in store meta at activation (`setup` already writes `claims` this way, `manager.go:636-646`) and have `onCommit` match against that before building anything.

### 8. `mount.routes` leaks a runtime per call on a route-policy-broken store

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `Manager.Routes` (`pkg/actor/routes.go:73-101`) builds a throwaway actor with `build(..., false)` to list a broken store's routes and never calls `a.release()`. Each engine runtime starts an event-loop goroutine (`go-go-goja/pkg/engine/factory.go:216`, `loop.Start()`).
- **Scenario, verified** (`TestReviewRoutesLeak`): 20 `mount.routes` calls → goroutines 20 → 40.
- **Suggestion:** `defer a.release()` for the throwaway build (only when it is not the running actor).

### 9. The alarm scheduler: an extra turn per alarm, and a busy retry for broken stores

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence (extra turn):** inside an alarm's turn, `alarm` starts a goroutine that counts due alarms on a read connection (`pkg/actor/manager.go:1274-1283`); the turn has not committed, so it still sees the alarm being run and queues another `Fire`, whose turn finds nothing due. Verified (`TestReviewAlarmTurns`): one due one-shot alarm fired by `Manager.Fire(ctx, id, "")` → 2 alarm turns, 1 handler run. `refreshSchedule` after the commit already makes the scheduler pick up the next due alarm on its next tick, so the goroutine is unnecessary.
- **Evidence (broken store):** `FireAt` returns at `m.Get`'s error before pushing the schedule forward (`manager.go:1155-1165`), so `Start` (`manager.go:1125-1146`) retries and `log.Printf`s every second. Verified (`TestReviewSchedulerBroken`): a one-shot alarm due and the actor broken by a route policy → 4 `schedule sb: actor_error: the actor is broken: …` lines in ~4 s, with no end.
- **Suggestion:** drop the goroutine (or queue the follow-up in `cur.out`, after commit); in `FireAt`, push the schedule forward (or clear it until the actor is fixed) before returning a build error.

### 10. The actors page says `require()` resolves every module name

- **Category:** docs. **Severity:** medium (an author following the page gets `require: no db.js in the app`). **Effort:** S.
- **Evidence:** `pkg/doc/topics/40-actors.md:521-523`: "`require(name)` resolves these names too, before the app's own files", above a table of every module. The code resolves only `reservedModules` (`pkg/actor/database.go:39-40`: database, express, fs, path, yaml, crypto, events, buffer; `actor.go:592-597`); the types agree with the code (`types.go:46-48` adds only those to `SlopRequire`; `pkg/apptypes/actor.d.ts:304` declares `interface SlopRequire {}`). Verified (`TestReviewRequireDB`): `typeof use('db')` → `object`; `require('db')` → `actor_error: GoError: require: no db.js in the app`.
- **Suggestion:** say which eight names `require` resolves, or make `require` accept every `use` name (one line in `requirer`), whichever the owner prefers; the second removes a distinction authors must learn.

### 11. Smaller mismatches in the actors and alarms pages

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:**
  - `system:<kind>` reactors (`pkg/actor/sysreact.go`, used by `apps/backoffice/actor.js:23`) are not in the selector list (`40-actors.md:74-77`) or anywhere in the help.
  - `42-alarms.md:111-114`: with `alarm fire --at` "The schedule is not moved". For an interval alarm, any `alarm fire` restarts its period from now (`manager.go:1244-1252`). Verified (`TestReviewAlarmFireMoves`): `tick` (`every: '1h'`) moved by the 1.1 s between push and fire; a cron alarm did not move.
  - `40-actors.md:280`: "`late` is true for an alarm that fired after the server was down". It is computed only for recurring alarms (`manager.go:1243-1250`); a one-shot alarm is never late. (Read only.)
  - `40-actors.md:620`: "HTTP request body / response | 1 MiB / 4 MiB". The 4 MiB response limit exists only on mounts with an API policy (`pkg/doors/pages/actors.go:295-298`); without one a route's response is unbounded. (Read only.)
  - `42-alarms.md:80` shows `running: 0` in `alarm ls`; the field never has another value (finding 13).
- **Suggestion:** fix the pages; for `alarm fire`, either document that it restarts an interval or keep `at` when firing by hand.

### 12. The design doc describes a different actor runtime

- **Category:** docs. **Severity:** medium (it is the intern's entry point, and one item is a security claim). **Effort:** M.
- **Evidence** (`doc/design/slop-v3.md`), each checked by grep or test:
  - §6.3 item 4 (`:514`): `ctx.exclusive(...)`. Not implemented (`grep -rn exclusive pkg` → only a comment).
  - §6.3 item 7 (`:518`): async reactors are refused with `actor_error: async_reactor`. They are accepted (finding 4).
  - §6.3 item 8 (`:521`) and §8.4 (`:734`): an alarm "is marked `running` until its handler's last turn … A crash in between makes the alarm fire again". `running` is never set (finding 13); a one-shot alarm is deleted in its first turn.
  - §15.3 (`:1506`) and the limits table (`:215`): 250 ms per turn. The code has 5 s (`actor.go:35`).
  - §15.3 (`:1510`): a lease epoch checked in every turn. Not implemented; `Store.Epoch()` is always 1.
  - §6.5 (`:551`): globals include `TextEncoder`/`TextDecoder` and `structuredClone`. The help page says they are absent, and they are: `typeof TextEncoder`, `TextDecoder`, `structuredClone`, `Intl`, `URL`, `atob` are all `undefined` in an action (`TestReviewGlobals`).
  - §15.4 (`:1516`) and §6 (`:638`): `fetch` "only to allowed origins, after DNS, never to private or loopback addresses, 10 s, 5 MiB". The code checks the origin allowlist and redirects only, with 30 s and 10 MiB (`modules.go:872-947`); `grep -rn "IsLoopback\|IsPrivate" pkg` finds nothing.
- **Suggestion:** rewrite §6.3-6.5 and §15.3 from the code (or this review's Part A), and mark unbuilt items as plans. Decide whether `fetch` should refuse private and loopback addresses (an allowed origin whose DNS points inward reaches the host's network); if not, remove the claim.

### 13. Dead state and fields

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence:**
  - `_alarms.running` (`pkg/store/store.go:48`): every write sets 0 (`modules.go:582-583`, `592`; `manager.go:601`) and every read filters `running = 0`; `grep -rn "running" pkg/actor pkg/store pkg/commands` finds no other value. It is shown in `alarm ls` and `alarm.list()`.
  - `_cursors.epoch` is written (`manager.go:628`, `991`; `sysreact.go:143`) and never read; `Store.Epoch()` returns the meta `epoch`, set once to `"1"` at creation (`store.go:119`) and never changed (`grep -rn '"epoch"' pkg`).
  - `modFunc.Confirm` (`pkg/doors/actors/modules.go:43`, read at `:153`) is never true: `grep -rn "Confirm:" pkg/doors/actors` finds only the copy in `modsystem.go:61`; confirmation comes from `EffectGovern`.
  - `jseval.Serve` (`pkg/jseval/serve.go:22`) is reached only by `serve_test.go` (`sources/deadcode.txt`: "unreachable func: Serve").
- **Suggestion:** drop the columns (no compatibility obligations) and the field; make `Serve` a test helper.

### 14. Leftovers of the removed runtime and of old names

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence:**
  - `actors.runtime` (`pkg/config/config.go:63-68`, `127-133`, `171-173`) accepts one value, `engine`, and rejects `direct` with a migration message; `actor.RuntimeEngine` (`enginehost.go:33-35`) is used only by `pkg/host/actor_runtime_test.go:98`; `60-server-configuration.md:104,131,328` documents the key.
  - Comments still compare with the removed host: "as on the direct host" (`enginehost.go:11`, `:90`), "on either runtime" (`bridge.go:8`), "on both runtimes" (`pkg/host/actor_runtime_test.go:4,178`, `bridged_modules_test.go:5`).
  - `ctx.principal`, "the lab's name for it" (`actor.go:998`), an alias of `ctx.visitor` kept for `apps/examples/journal/actor.js:36,45`.
  - `every: {x: {cron: '…'}}` is read as an undocumented alias of `every` (`manager.go:591`, since the first actor commit 34f35c0f).
- **Suggestion:** remove the config key, the constant and the comments; move journal to `ctx.visitor` and drop `ctx.principal`; drop the `cron` alias.

### 15. `vmHost` and `turnOwner` serve no production module

- **Category:** complexity. **Severity:** low. **Effort:** S.
- **Evidence:** `vmHost` (`host.go:21-34`) has one implementation since the direct host was removed. `turnOwner` (`enginehost.go:127-170`) makes go-go-goja's `runtimebridge` `Call`/`Post` safe for modules that settle through the bridge, and needs a goroutine-id parser (`goid`, `enginehost.go:173`). No bridged module uses the bridge (`grep -rln runtimebridge` over go-go-goja's `modules/crypto`, `modules/events` and `modules/yaml` finds nothing); the only user is a test module in `pkg/host/actor_runtime_test.go:104-136`.
- **Suggestion:** keep the bridge only if a planned module needs it; otherwise remove `turnOwner` and `goid` and let `Actor` hold the `engineHost` directly.

### 16. The go-go-goja compatibility modules are unused

- **Category:** remove. **Severity:** low. **Effort:** M.
- **Evidence:** a grep for `use('X')`/`require('X')` over `apps/` (excluding `node_modules`) finds: fs 0 (the 9 hits are Node build scripts of `apps/upstream/pinup`), path 0, database 0, storage 0 (and `ctx.storage` 0), yaml 0, crypto 0, events 0, buffer 0; express 1 (`apps/catalog-data`). These modules exist so "scripts written for go-go-host or xgoja run here" (`database.go:3-10`): `memfs.go` (524 lines), `pathmod.go` (94), `database.go` (194), `storage.go` (69) + `storage.js` (296), `bridge.go` (130), the TypeScript of `builtins.go`, the `FSConfig`/`DatabaseConfig` grant configuration, and about 560 lines of host tests (`fs_module_test.go`, `database_module_test.go`, `durable_storage_test.go`, `bridged_modules_test.go`).
- **Suggestion:** decide whether go-go-goja script compatibility is a goal. If not, remove these modules (keep `express`, which `catalog-data` uses) and their catalog entries; `sql` and `db` cover the store, and `memfs`'s tree, which empties after 60 s idle, has no use an app could rely on.

### 17. Four ways to resolve a module name

- **Category:** refactor. **Severity:** medium (adding a module means choosing among four mechanisms; two savepoint APIs follow from it). **Effort:** M.
- **Evidence:** `use(name)` goes through a hard-coded switch (`modules.go:28-69`), then `Manager.provided` (`registry.go:10`), then the catalog (`catalog.go:182`, `224`); `require(name)` has its own list (`reservedModules`, `database.go:39`). Per-actor caching is duplicated: `catalogModule` caches in `a.loaded`, and `databaseModule` and `expressModule` cache again in `a.database` and `a.express` (`database.go:45-47`, `express.go:32-34`); the switch's modules are rebuilt on every `use()` call. `slop app modules` and `modules.d.ts` (`types.go:21`) list only the catalog, so `db`, `sql`, `stores`, `sample`, … are typed by hand in `pkg/apptypes/actor.d.ts`. Two savepoint APIs (`sql.transaction`, `database.begin`) with different rules (finding 2) are a consequence.
- **Suggestion:** register every module in the catalog (built-ins as `own`, policy-gated ones with a gate function, door-provided ones through `Register`), cache per actor in one place, let `require` resolve any catalog name, and keep one savepoint mechanism.

### 18. `manager.go` and `actor.go` mix six concerns each

- **Category:** refactor. **Severity:** medium (1,289 and 1,259 lines; most changes touch one of them). **Effort:** M (moves, no logic changes).
- **Evidence and seams:**
  - `manager.go`: the actor table and lifecycle (`Get`, `get`, `retire`, `markBroken`, `Restart*`, `onActivated`, `:187-360`); visitors (`VisitorOf`, `CameWith`, `credOf`, `withLLM`, `:395-485`), which belong with the `Visitor` type in `actor.go:41-192`; activation (`activate`, `setup`, `:487-648`); actions and HTTP (`Call`, `mayCall`, `Requires`, `Actions`, `Req`/`Res`/`Route`, `MatchRoute`, `Serve`, `toRes`, `:650-856`); logs (`:858-876`); reactors (`:878-1037`, next to `sysreact.go`); alarms and the scheduler (`:1039-1285`).
  - `actor.go`: visitor/via/claims types (`:40-192`); errors (`:216-229`, `:1054-1129`); the event, turn and park machinery (`:231-394`, `:685-947`, `send` `:1229-1259`); building and loading, `require` included (`:409-683`); `ctx` (`:989-1045`); JS↔Go conversion (`:1131-1196`).
  - `modules.go` (970 lines) starts with the exported API other packages use (`Turn`, `VM`, `IO`, `Later`, `Watch`, `Principal`, `Self`, `AfterCommit`, …, `:71-213`), which is an interface in all but name, then one section per module.
- **Suggestion:** split along these seams (`lifecycle.go`, `visitor.go`, `activation.go`, `actions.go`, `routes.go`, `reactors.go`, `alarms.go`, `turn.go`, `load.go`, `ctx.go`, `convert.go`, `errors.go`, one file per module), and declare the module-facing API as an interface so `pkg/doors/actors` depends on it rather than on `*Actor`.

### 19. The Manager is configured by mutation from three packages

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `pkg/host/host.go:198-201` sets `Policy` and `Secret`; `pkg/doors/pages/door.go:107` sets `Paths`; `pkg/doors/actors/modules.go:48-70` sets `Grant` and calls `Provide`/`Register`. `SetLLM` is locked "because actors may already run" (`manager.go:76-83`), but the other hooks are plain fields set at the same time. A nil `Policy` allows every capability (`manager.go:117-140`: `if m.Policy == nil { return true }`), while a nil `Grant` refuses (`catalog.go:209-214`).
- **Suggestion:** pass the hooks to `actor.New` in a config struct (or set them before any actor can start), and make a missing `Policy` refuse.

### 20. Activation loads `actor.js` twice

- **Category:** complexity. **Severity:** low. **Effort:** M.
- **Evidence:** `Manager.activate` builds an actor to run `setup`/`smoke` and releases it (`manager.go:530-540`: "This actor only runs setup"); `onActivated` then stops the old actor and the next event builds the version again (`manager.go:234`). Each new version costs two runtimes and two loads per store; the design doc's "build a candidate runtime, activate, swap" (`slop-v3.md` §15.3) describes keeping one.
- **Suggestion:** after the activation turn commits, install the activation's actor as the store's actor (start its loop) instead of releasing it.

### 21. Plain `http:` routes are not validated at load

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `readShape` copies `level` and `audience` of `http:` routes as given (`actor.go:545-557`); express routes are checked by `checkRouteLevel` and `sysdb.ValidGroup` (`express.go:48-80`). The pages door refuses an unknown level (`pkg/doors/pages/actors.go:211-222`: 404 for no level, 403 otherwise), so `level: 'Public'` makes a route unreachable for everyone with no load error. (Read only.)
- **Suggestion:** validate `http:` routes in `readShape` with the same functions, so a typo breaks the version visibly in `app.status`.

### 22. Misleading names and comments

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:**
  - `pkg/actor/types.go` holds TypeScript generation (`ModulesTypeScript`, `ActionsTypeScript`), not types; `registry.go` holds only `Provide` (the catalog's `Register` is in `catalog.go`); `util.go` holds one wrapper around `sha256.Sum256`.
  - `manager.go:295-299`: `Restart`'s doc comment is glued above `RestartApp`, and `Restart` (`:320`) has none; `Logs` has two doc lines (`:858-859`).
  - `pkg/apptypes/actor.d.ts:7` says it lives at "pkg/actor/types/actor.d.ts".
  - `jseval.WorkerMain` "returns only on a protocol error … the caller exits non-zero" (`worker.go:36-37`), but it calls `os.Exit(ExitBroken)` itself (`:49-50`).
  - `Manager.selects`'s comment (`manager.go:1011-1012`) omits `claim`.
- **Suggestion:** rename (`typescript.go`, merge `registry.go` into `catalog.go`, inline `util.go`), fix the comments.

## What a newcomer needs

What I needed and found nowhere:

1. **The turn model as a picture.** One event, one transaction; an `await`
   on real I/O ends the turn and a continuation turn resumes it; writes before
   the await are committed; the store's write lock is held for the whole JS
   run of a turn. The actors page states the consequences (troubleshooting
   row) but never the mechanism; Part A's sequence and the park paragraph
   above are what a developer guide should carry, with the list of what
   counts as real I/O (`fetch`, `sample`, `time.sleep`, `stores…call`,
   `system`/`workshop` functions) and what does not (`db`, `sql`, `files`,
   `platform`, which answer inside the turn).
2. **Where an actor's code comes from and when it changes.** Activation is
   lazy: the first request that calls `kernel.Running` activates a pushed
   snapshot, and the actor is built twice per version. The 60 s idle retire,
   the `gen` restarts (policy, trust, grants restart actors) and the fact
   that globals reset are scattered across comments.
3. **How to add a module**, and which of the four mechanisms to use
   (finding 17); today the answer is in package comments only
   (`pkg/doors/actors/door.go:1-8`, `catalog.go:1-21`).
4. **How to test actor behavior.** The in-process harness
   (`pkg/host/harness_test.go`: `newHarness`, `tokenFor`, `push`, `call`,
   `fail`) and the Manager's test hooks (`Around`, `TurnLimit`,
   `ReactorBudget`; `actor.IdleTimeout` is a package variable) are what make
   timing questions testable; the harness does not run the alarm scheduler
   (call `Manager.Fire` yourself). None of this is written down.
5. **That `slop eval` is not an actor.** Eval programs run in worker
   processes with rlimits and call verbs back over a pipe (`pkg/jseval`);
   actors run in the server process with only a turn timer. A table like the
   runtimes table in Part A belongs in the developer guide.
6. **Error codes and where they surface:** `actor_error` vs
   `permission_denied` vs `unavailable` (`asError`, `actor.go:1099-1129`),
   and that reactor and alarm failures appear only in `slop app logs`, which
   is in memory (500 lines, lost on restart).

Pages that already do this well: `slop help actors` is a thorough and mostly
accurate API reference (its ctx table, the `via` section and the limits
table are good); `slop help alarms` is a model task page (declare, time zone,
try it now, check it ran). `slop help building-an-app-playbook` is the right
entry for app authors. Nothing explains the runtime to someone changing slop
itself; the design doc's §6.3 and §15.3 would be that place once corrected
(finding 12).

## Open questions

- **Is go-go-goja script compatibility a goal?** Findings 15 and 16 depend
  on it: if yes, the bridge and the modules stay and need users; if no,
  about 1,400 lines of code and 560 of tests can go.
- **Should a reactor that keeps failing be skipped?** Finding 3's fix needs
  a policy (skip after N attempts with a log line, or mark the reactor
  broken in `app.status`); I did not find one in the tickets.
- **`fetch` and private addresses.** Is the origin allowlist plus the
  admin's policy cell considered enough, or should resolved addresses be
  checked (DNS rebinding)? The design doc claims the latter.
- **Two actors for one store at once.** During a version change the old
  actor finishes its turn in progress while the new one starts taking
  events (seen in `TestReviewRequiresAcrossVersions`); the store mutex keeps
  their turns apart, but module state (the `fs` tree, `storage` overlays) is
  per actor. I did not find a case where this matters beyond finding 1.
- **A failed alarm handler after an `await`.** A one-shot alarm is deleted
  in its first turn, so if its handler fails after an await, `alarmDone`'s
  retry (`UPDATE … WHERE name = ?`) finds no row and the alarm is lost,
  contrary to "a scheduled run that failed runs again a minute later"
  (`42-alarms.md:156-160`). Read only; not tested.
- **`time.sleep` up to 24 h** (`modules.go:617`) keeps the actor in memory
  (and a goroutine sleeping) for that long; whether that bound is intended
  I could not tell.
