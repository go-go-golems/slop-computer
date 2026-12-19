---
Title: 'Tap CLI improvements: analysis, design and implementation guide'
Ticket: SLOP3-056
Status: active
Topics:
    - cli
    - apps
    - agents
    - experiment
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/tap/verbs/index.js
      Note: the top-level verbs (push, describe, q, sql, …); --set/--field/--param
    - Path: apps/tap/verbs/board.js
      Note: board save/check/show; the missing-board defect
    - Path: apps/tap/verbs/lib/core.js
      Note: the query DSL and compiler; latest before agg; the expression proxy; handler keys
    - Path: apps/tap/actor.js
      Note: the store's actor; the read-only SQL check; POST /api/events
    - Path: apps/tap/js/app.js
      Note: the page; board render and param controls
    - Path: pkg/appverbs/appverbs.go
      Note: how a verb runs: cobra flags, the slop module, docs.get/set
    - Path: pkg/commands/mounts.go
      Note: store.show (mounted URLs), the mount API policy
    - Path: pkg/doc/applications/04-tap.md
      Note: slop help tap
ExternalSources: []
Summary: "What a new contributor needs to understand Tap's CLI and fix the fourteen problems round 1 of the OG persona runs found: the system, the evidence, a design per change with pseudocode and files, the fixtures that prove each fix, and round 2."
LastUpdated: 2026-12-18T23:00:00-05:00
WhatFor: "Implementing SLOP3-056 and reviewing it"
WhenToUse: "Before changing Tap's verbs, its query compiler, its actor's SQL check or its page; before running round 2"
---

# Tap CLI improvements: analysis, design and implementation guide

## 1. What this guide is for

Round 1 of the OG persona runs (ticket SLOP3-055) measured how a coding agent uses Tap's command-line interface while it fixes a small Node service. The agent used Tap heavily and mostly well, but a handful of interface defects cost it most of its failed commands, and a few query and board behaviours produced wrong answers without any error. A Codex model (`gpt-6.3-astra`) read all twelve runs and ranked twelve improvements; the checker found two more defects. This ticket implements them, proves each with a test that failed before the change, and then runs round 2 to measure the result.

This guide is written for someone who has not worked on slop or Tap. It explains the parts of the system the changes touch, in the order you need them: what slop is (stores, apps, actors, verbs, delegates, mounts), how Tap is built on it (the event log, the query DSL, boards, handlers, the page and its agent), and how a Tap verb runs from a shell command to a SQL statement. Then it takes each problem in turn: the evidence from round 1, the cause in the code, the design of the fix, pseudocode, the files to change and the test that proves it. The last sections are the implementation order and the plan for round 2.

You should be able to read sections 2 and 3 once, then use sections 5 to 8 as a reference while you work.

Conventions:

- Paths are relative to the slop-computer repository unless they start with `/`. Tap is `apps/tap/`.
- The branch is `task/slop3-052-tap` (PR #72), checked out in `/home/manuel/code/wesen/slop-worktrees/slop3-052`. Round 1 tested commit `127ed441`; glazed v1.5.0 is in at `8f4609d6`.
- `S` stands for a store id in command examples: `slop tap S push …`.
- The round 1 evidence is in `ttmp/2026/12/18/SLOP3-055--…/reference/round-1/` (`summary.md`, `synthesis.md`) and in the vault note "PROJECT REPORT - SLOP3-055 - Tap's CLI under a coding agent - Round 1 …".

## 2. The parts of slop you need

slop is a server that hosts small applications on **stores**. Everything in this section exists so that the later sections can name it without explanation.

### 2.1 Stores, documents and SQL tables

A **store** is one unit of data with an owner and grants. It holds two kinds of data:

- **Documents**: JSON bodies at paths like `boards/pantry-live` or `types/pantry.request`, read and written with `docs.get`, `docs.set`, `docs.query`, `docs.rm`. Each document has a `version`, incremented on every write. A write may pass `ifVersion: N`; the store then refuses it with the code `conflict` ("the document is at version 7, not 5") unless the document is still at version N (`pkg/registry/documents.go:255-257`). A read of a missing document fails with the code `not_found`.
- **SQL tables** that the store's app declares in `sql/*.sql` migrations. Tap declares `events`, `derived` and `runs` (`apps/tap/sql/`).

The document type, as the server returns it (`pkg/store/docs.go:14`):

```go
type Doc struct {
    Path    string         `json:"path"`
    Body    map[string]any `json:"body"`
    Version int64          `json:"version"`
    Rev     int64          `json:"rev"`
    By      string         `json:"by,omitempty"`
    At      int64          `json:"at"`
}
```

### 2.2 Apps, actors and the manifest

An **app** is a folder pushed to a store: an `app.json` manifest, a page (`index.html` and its scripts), an **actor** (`actor.js`) and verbs. Tap's manifest (`apps/tap/app.json`) declares, among other things, which document paths each access level may write:

```json
{ "path": "boards",   "read": "view", "write": "interact" },
{ "path": "handlers", "read": "view", "write": "self" },
{ "path": "types",    "read": "view", "write": "self" }
```

`self` means only the actor itself writes there. An actor is JavaScript that runs on the server with the store's SQL and documents. It declares **actions** (named functions a client calls with `actor.call`), **HTTP routes** (`'POST /api/events'`), **alarms** (timers) and **table triggers**. Each action declares the level it requires; Tap's `push` requires `interact`, `handlerInstall` requires `admin` (`apps/tap/actor.js:290-391`).

### 2.3 Access levels, tokens and delegates

A caller holds one of four levels on a store: `view`, `interact`, `self`, `admin`. A **delegate** is a credential that a store's owner creates for a program, limited to one store, a level and a lifetime:

```bash
slop delegate new og-run --store S --level interact --effects write --hours 4 --secretFile og.token
```

The program presents it in the environment variable `SLOP_TOKEN` (the CLI reads it in `pkg/client/client.go:132`). In the persona runs the OG holds an `interact` delegate: it can push, query, save boards and describe types, but it cannot install handlers, reset the store or list mount routes.

### 2.4 Verbs: how `slop tap S push …` runs

A Tap command is an **app verb**. The app's `verbs/*.js` files declare functions and describe their flags; slop turns them into cobra commands at run time. Following one command end to end:

```mermaid
sequenceDiagram
  participant Sh as shell
  participant CLI as slop CLI (cmd/slop)
  participant AV as pkg/appverbs
  participant J as go-go-goja jsverbs
  participant G as glazed + cobra
  participant VM as goja VM (the verb's JS)
  participant Srv as slop server
  participant A as Tap actor
  Sh->>CLI: slop tap S push og.note --set text="a, b"
  CLI->>Srv: fetch the store's app verbs (source files)
  CLI->>AV: Execute(src, caller, board, args)
  AV->>J: scan verbs/*.js: __verb__("push", {fields})
  J->>G: one glazed field per declared field (type → flag kind)
  G->>G: cobra parses the flags into values
  AV->>VM: call push(type, data, set, run, ts, source)
  VM->>Srv: require("slop").board().call("push", {...}) = actor.call
  Srv->>A: action push, at the caller's level
  A-->>VM: {first, seq, n}
  VM-->>CLI: the return value, printed as rows (glazed) or text
```

The pieces, with files:

- **Declaration** (`apps/tap/verbs/index.js`): a plain function and a `__verb__(name, {short, fields, output})` call. A field has a `type` (`stringList`, `int`, `bool`, `keyValue`, `stdin` …), `help`, `default`, and `argument: true` for a positional argument. A `doc\`…\`` block before a function is its long help.
- **Scanning** (`go-go-goja/pkg/jsverbs/command.go`, `glazedFieldType`): each field type becomes a glazed field type. `stringList` becomes `fields.TypeStringList`, `keyValue` becomes `fields.TypeKeyValue`.
- **Flags** (glazed, `pkg/cmds/fields/cobra.go`): glazed registers each field as a pflag flag. Until glazed v1.5.0, `stringList` and `keyValue` were pflag `StringSlice` flags, which read every value as a line of CSV, so a comma split one argument in two. Since v1.5.0, `keyValue` is a `StringArray` flag: each occurrence is exactly one `key=value` (or `key:value`) pair, split at the first `=`, and the verb receives an object `{key: value}`. `stringList` is unchanged.
- **Running** (`pkg/appverbs/appverbs.go`, `invoker` and `Module`): the verb runs in a goja VM. `require("slop").board()` returns the store the command runs on, with `call(action, args)` (an actor action), `docs.get/query/set/update/rm`, `me()` and `meta()` (`boardObject`, line 641). A server error becomes a JavaScript `Error` with `.code` (`not_found`, `permission_denied`, `conflict` …) (`jsError`).
- **Output**: a verb that returns rows is printed by glazed (`-o json`, `-o yaml`, tables); a verb with `output: "text"` prints its string.

Two consequences matter for this ticket. A verb cannot read the network or the file system: everything it learns comes through the board object. And a field type change in `verbs/*.js` changes how the shell's arguments are split before the verb's code ever runs.

### 2.5 Mounts and the HTTP API

A **mount** serves a store's page and actor routes at a host and path:

```bash
slop mount set apps.localhost:18391 /S S --api '{"prefix":"/api","routes":["POST /api/events","GET /api/head"],
  "middleware":[{"name":"apiToken","config":{"required":true}}],"maxBodyBytes":8388608}'
```

The `--api` block is the mount's API policy (`registry.MountAPI`, `pkg/registry/api.go`): a path prefix below the mount, an allowlist of route keys, middlewares, body limits. Two rules surprised round 1:

- The allowlist must contain every route the actor declares. Tap declares two, `POST /api/events` and `GET /api/head`; a mount that allows only the first leaves the actor broken (`slop app status S` says `route GET /api/head is in no API allowlist`), and HTTP callers see only `no route POST /api/events on this API`.
- `mount.ls` and `mount.routes` require platform or admin rights. A delegate cannot list mounts. It can read `store.show`, which includes `mounted`: the URLs where the store is mounted (`pkg/commands/mounts.go:731-737`).

With the mount above, the events URL is `http://apps.localhost:18391/S/api/events`: the mount's origin and path, the API prefix, and the route.

## 3. Tap

Tap (`apps/tap/`) is an event bus with live dashboards. A program pushes **events**; Tap keeps them in an append-only log and computes everything else from that log.

### 3.1 The data model

| Table or document | What it holds | Written by |
|---|---|---|
| `events(seq, ts, run, source, type, data)` | every event; `data` is JSON | `push`, `batch`, `POST /api/events`, handler emits |
| `runs(id, title, started, ended, meta)` | named runs; events without a run join the open one | `run start`, `run end` |
| `derived(view, key, data, seq, ts, run)` | handler rows, one per key | the actor, while a handler runs |
| `boards/<name>` | `{name, title, group, source, overrides, at, by}` | `board save`, the page, the page agent |
| `handlers/<name>` | a handler's spec and state (cursor, lag, error, build) | the actor (`self`) |
| `types/<type>` | notes on a type and its fields | `describe` (through the actor) |

A **run** groups the events of one attempt (a boot, a benchmark, a test-suite execution). In the persona runs the OG names a run per attempt (`baseline`, `fix1`), so that the page and the checker can compare them.

### 3.2 Queries: symbolic rows compiled to SQL

Boards, the `q` verb and the page agent all read events through a small JavaScript DSL in `apps/tap/verbs/lib/core.js`, shared by the page (`window.TapCore`), the actor and the verbs. A query is an immutable builder:

```js
events('pantry.request')
  .where(e => e.data.route.eq('/items'))
  .groupBy(e => ({ run: e.run }))
  .agg({ n: x.count(), p95: e => e.data.ms.p(95) })
```

The lambdas do not run on events. They receive a **symbolic row**: a `Proxy` whose property reads build an expression tree (`E(node)` in core.js:116-160). `e.data.ms` is `{k: 'path', base: 'data', path: ['ms']}`; `.p(95)` wraps it in `{k: 'agg', fn: 'p', pct: 95, a: …}`. `compile(spec, params)` (core.js:510) turns the builder's spec into SQL and arguments. Percentiles, `first` and `last` use window functions (nearest rank). The rows come back through the actor's read-only `query` action.

Three details of the proxy matter later:

- A property name that is an aggregate (`count`, `countDistinct`, `avg`, `sum`, `min`, `max`, `p`, `last`, `first`) is a method, not a JSON field: `e.data.max` is a function that builds `max(e.data)`. The escape is `e.data.at('max')` (or `e.data.$('max')`), core.js:154.
- `.latest(n)` keeps the newest n events by `seq`. It is refused after `.agg` (core.js:357-361), but before `.agg` the aggregate branch of the compiler ignores it (section 5.4).
- `.select(fn)` refuses a value that is not an expression with `select: "max" must be a column expression like e.data.max` (core.js:331), which suggests the expression that just failed when the field is named like a method.

### 3.3 The actor

`apps/tap/actor.js` holds the server side: ingestion (`push`, `batch`, `POST /api/events` all call `ingest`), read-only queries (`query`, `queryMany` → `readOnlyRows`), types and runs, handler installation and the live and build passes, board saving, the simulator, `reset`. Its read-only check (actor.js:48-60) strips string literals and comments, requires the text to start with `SELECT` or `WITH`, refuses a `;`, refuses any of a list of keywords anywhere in what is left, and runs the query inside a transaction it always rolls back.

### 3.4 Handlers

A **handler** folds events into keyed rows, as events arrive:

```js
handler('order-fails').on('pantry.order.failed')
  .key(e => e.run)
  .reduce((s, e) => ({ n: s.n + 1 }), { n: 0 })
```

Its lambdas are shipped as source text and run in the actor (`compileHandler`, `runHandler`, core.js:670-722). A handler may emit events (`c.emit('alert.orders', {...})`), which is how alerts work. Installing requires `admin`. A new `.version(n)` replays the whole log into new rows and swaps them in when it has caught up. `runHandler` skips an event whose key is `null` or `undefined` (core.js:706).

### 3.5 Boards and the IR

A board is JavaScript source kept in `boards/<name>`:

```js
const run = param.select('run', tap.runs());
const reqs = tap.events('pantry.request').run(run);
dash('pantry-live').title('pantry, live')
  .view(ui.row(
    ui.stat(reqs.count()).title('requests'),
    ui.chart.line(reqs.bucket('10s').agg({ p95: e => e.data.ms.p(95) })).title('p95')))
  .register();
```

`apps/tap/verbs/lib/dsl.js` evaluates it (`evaluateBoard`) and **builds** an IR: nodes (the components), params with their resolved values, queries with their SQL (`ir.queries[id] = {sql, args, nodes, spec}`). **Overrides** are edits kept beside the source (`{op: 'set', at: 'p95/attrs/warn', value: 300}`): the page and the page agent change a board by adding overrides, so the source a program saved stays as it was. `board save` carries the old overrides forward to the new source.

### 3.6 The page and the page agent

The page (`apps/tap/index.html`, `js/app.js`, `js/render.js`) evaluates a board's source in the browser, builds the IR, runs every query in one `queryMany` call, and draws the components. It subscribes to the store's room and reruns the queries whose event types changed.

The page agent (`js/agent.js`) has one tool, `run_js`: an async function body run in the page with `ws` (the workspace: `ws.types()`, `ws.rows(q)`, `ws.sql(text)`, `ws.compare(rows, o)`, `ws.install(handler)`, `ws.board(name)`, `ws.preview(...)` …), `tap`, `ui`, `param`, `x`, `dash` and `handler` in scope. Changes go through plans the person approves. Its system prompt is `PROMPT` in agent.js:526, and its API reference is `verbs/lib/help.js` (the same entries `slop tap S api show|search` prints).

### 3.7 The help

`slop help tap` is `pkg/doc/applications/04-tap.md`, a glazed help page. Each verb's `--help` comes from its `short` and its `doc\`…\`` block. `slop tap S api show|search` prints the API reference in `help.js`, which also indexes the example boards (`verbs/lib/catalog.js`) and the store's own types.

## 4. The evidence, in one table

Round 1 ran four scenarios three times each against Tap at `127ed441`. The OG ran 973 shell commands, 484 of them with Tap; 121 failed. The table lists what this ticket addresses, with the evidence and the section of this guide.

| # | Problem | Round 1 evidence | Section |
|---|---|---|---|
| 1 | `--set`, `--field`, `--param` split prose at commas | 47 errors, 10 of 12 runs; Tap's own help example fails | 5.1 |
| 2 | `board save` cannot create a board | 20 errors, every run that saved; the workaround lost edits | 5.2 |
| 3 | the ingestion URL cannot be found; the help's mount command is refused | 5 runs, up to 20 commands each; the OG printed its token while searching | 5.3 |
| 4 | `.latest(1).agg(…)` aggregates everything; `e.data.max` is a method | "10 Failures in last run" for 1; `max` collisions in 4 runs | 5.4 |
| 5 | `board check` passes a board whose panels are empty or broken | r1b/instrument-live rendered blank | 5.5 |
| 6 | two writers overwrite each other's board edits | 2 runs | 5.6 |
| 7 | no way to see whether events are still arriving | all instrument-live runs | 5.7 |
| 8 | no way to see a handler's effective spec and emissions; null keys skipped | r1a/oversell-alert silent outside a run | 5.8 |
| 9 | SQL refused for an alias named `commit`; page API retries | 2 refusals; `ws.types().map`, `ws.compare`, `internal: undefined` | 5.9 |
| 10 | example output is not executable source | 5 parse failures in one run | 5.10 |
| 11 | admin-only verbs do not say so | `handler install` refused in 6 runs, `reset` in 5 | 5.11 |
| 12 | the page agent's prompt describes a Linux kernel | every run (pantry is a Node service) | 5.12 |
| D1 | a board's render exception leaves it blank; `param.select` with a query crashes | r1b/instrument-live | 5.13 |

Two corrections to the synthesis, found while writing this guide:

- The SQL refusal (`queries are read-only; this one contains COMMIT`) did not come from the JSON path `'$.commit'`: the check already strips string literals. It came from an unquoted alias: `json_extract(data,'$.commit') AS commit` (r1a/oversell-alert Tap turn 3, r1b/oversell-alert Tap turn 2). The same check refuses `SELECT replace(type, '.', '_')`, because `replace` is on its keyword list.
- Improvement 1 does not need a go-go-goja release: jsverbs already maps `keyValue` to glazed's `TypeKeyValue`, which since v1.5.0 takes one pair per occurrence.

## 5. The changes

Each subsection has the same structure: what went wrong, why, the design, pseudocode, files, and the test that proves it. The tests are the "fixtures" of section 6; each one fails on `127ed441` and passes after the change.

### 5.1 Literal `key=value` flags

**Evidence.** `slop tap S describe test.result --field "attempt=which execution of the whole suite, 1..N"` answers `error: Error: --field takes name=note`. `push --set text="switched to a join, faster"` answers `--set takes key=value …:  faster`.

**Cause.** `set`, `field` and `param` are declared `type: "stringList"` (`index.js:49,146,198`). glazed registered `stringList` as a pflag `StringSlice`, which parses each value as CSV: the note arrives as two list items, and the second has no `=`. Tap's own `kv()` and `describe()` then refuse it with a message that does not mention commas.

> **Update after implementation (diary step 2).** `keyValue` cannot be used: slop refuses it in app verbs (`pkg/appverbs/remote.go`, `plainTypes`), because glazed loads a file for a `keyValue` value that starts with `@`, so an app's verb could read the person's files, or the server's files through `app.verb`. The fields are `type: "stringArray"` instead (glazed v1.5.0's `TypeStringArray`: one item per occurrence, no file reading), mapped by go-go-goja PR #109 and accepted as a plain type by slop. Tap splits each item at its first `=` in its own code. The rest of this section describes the first design.

**Design.** Declare the three fields `type: "keyValue"`. With glazed v1.5.0 each occurrence is one pair, split at the first `=` (else the first `:`), and the verb receives an object. The verb code accepts the object (and, for safety, the old list form):

```js
// index.js
function pairs(v) {            // {k: v} from keyValue, or ["k=v"] from an old CLI
  if (!v) return [];
  if (Array.isArray(v)) return v.map((s) => { const i = s.indexOf("="); return [s.slice(0, i), s.slice(i + 1)]; });
  return Object.keys(v).map((k) => [k, v[k]]);
}
function kv(v, into, flag) {   // dots make nested keys; values parsed by value()
  const o = into || {};
  for (const [k, s] of pairs(v)) {
    if (!k) throw new Error(flag + " takes key=value, one per occurrence: " + flag + " a=1 " + flag + " b=2");
    setPath(o, k.trim().split("."), value(String(s)));
  }
  return o;
}
```

A malformed occurrence is refused by glazed before the verb runs (`Could not parse argument X as key=value pair`). The error must name the flag; section 6 checks what the CLI prints and, if glazed's message lacks the flag, the verb's help says "one key=value per occurrence; repeat the flag" so the agent has the rule next to the flag.

The help text changes with it: `push`'s `--set` help, `describe`'s example (keep the comma: `--field "lat_us=time in the fault handler, µs"` now works), and `q`'s `--param`.

**Files.** `apps/tap/verbs/index.js`; `pkg/doc/applications/04-tap.md` (the `describe` example).

**Test.** `pkg/appverbs` with Tap's real verb files: run `describe` with `--field "a=x, y" --field "b=z"` through cobra and assert the actor call carries `{a: "x, y", b: "z"}`; `push --set "text=a, b" --set n=2` carries `{text: "a, b", n: 2}`.

### 5.2 `board save` creates a missing board

**Evidence.** `error: not_found: no document boards/pantry-tests`, in every run that saved a board, for every role.

**Cause.** `save` (board.js:45-51) reads the old board to carry its overrides:

```js
const old = b.docs.get("boards/" + board.name);   // throws not_found for a new board
```

`docs.get` throws; the code below it, which expects `old` to be absent for a new board, never runs. `board check` does not read the old board, so it passes.

**Design.** One helper, used by every board verb that reads a board:

```js
function getBoard(b, name) {          // the document, or null when there is none
  try { return b.docs.get("boards/" + name); }
  catch (e) { if (e && e.code === "not_found") return null; throw e; }
}
```

`save` returns what happened, so the agent does not need a second command to find out:

```js
function save(code, title, group, ifVersion) {
  const b = tap(), board = scope(b).evaluateBoard(stripHeader(code));
  const built = board.build({ runs: runs(b) });
  const old = getBoard(b, board.name);
  checkVersion(old, ifVersion, board.name);            // 5.6
  const r = b.docs.set("boards/" + board.name, {...}, old && ifVersion ? { ifVersion } : undefined);
  return { saved: board.name, created: !old, version: r.versions["boards/" + board.name],
           nodes: Object.keys(built.nodes).length, overrides: kept.length };
}
```

Permission and storage errors still propagate: only `not_found` means "new board". `show`, `set` and `rm` use the same helper, so "no board X" is one message everywhere.

**Files.** `apps/tap/verbs/board.js`.

**Test.** Go, `pkg/host`: as an `interact` delegate on a fresh store, `board save` creates (`created: true`, version 1), a second save updates (`created: false`), and `board ls` lists it.

### 5.3 `slop tap S endpoint`

**Evidence.** Five runs looked for the events URL with `slop mount routes` (refused: admin), guessed hosts, and `env | grep` (which printed the token); one traced the CLI with `strace`. The help's mount command is refused by the server and, with one route, breaks the actor.

**Design.** A verb that answers the question the agent was asking:

```text
$ slop tap S endpoint
url                                          method  allowed  auth
http://apps.localhost:18391/S/api/events     POST    yes      Authorization: Bearer <a slop token: the CLI's SLOP_TOKEN or slop login>
http://apps.localhost:18391/S/api/head       GET     yes      (same)
```

Rows per mount and route, with `allowed` from the mount's API policy, a `body` note (NDJSON, one `{type, data, run?, ts?}` per line, at most 5,000 events and 8 MiB), and never a credential value. If the store is not mounted, or no mount allows `POST /api/events`, one row says so and gives the alternative that always works: `… | slop tap S batch`.

The verb needs the mounts and their API policies, which a delegate cannot list. Two server changes, both read-only and at `view` level:

1. `store.show` (`pkg/commands/mounts.go`, `show`) adds `apis`: for each mount of the store, `{url, prefix, routes, middleware}` where `middleware` is names only (a middleware's config can hold secrets; the names cannot).
2. The verbs' board object (`pkg/appverbs/appverbs.go`, `boardObject`) gains `show()`, which calls `store.show` for this store.

```js
// verbs/endpoint.js (new)
function endpoint() {
  const b = tap(), s = b.show();
  const routes = ["POST /api/events", "GET /api/head"];
  const rows = [];
  for (const m of s.apis || []) for (const r of routes) {
    const [method, path] = r.split(" ");
    rows.push({ url: join(m.url, path), method, allowed: m.routes === null || m.routes.includes(r) ? "yes" : "no",
                auth: m.middleware.includes("apiToken") ? "Authorization: Bearer <slop token>" : "none" });
  }
  if (!rows.some((r) => r.method === "POST" && r.allowed === "yes"))
    rows.push({ url: "", method: "", allowed: "no", auth: "", note: "no mount takes POST /api/events: pipe NDJSON to slop tap " + b.id + " batch" });
  return rows;
}
```

The URL join must respect the API prefix: a mount at `/S` with prefix `/api` serves route `/api/events` at `/S/api/events` (the route key already includes the prefix). The help's mount command (04-tap.md) gets `"routes":["POST /api/events","GET /api/head"]`, with one sentence on why both.

**Files.** `pkg/commands/mounts.go`, `pkg/appverbs/appverbs.go`, `apps/tap/verbs/endpoint.js` (or `index.js`), `pkg/doc/applications/04-tap.md`.

**Test.** Go, `pkg/host`: mount the store with the policy above and with no `--api`; `endpoint` as an `interact` delegate returns the URL and `allowed: yes`, contains no `slp_` string, and on an unmounted store returns the `batch` row.

### 5.4 Queries that say what they compute

**Evidence.** In r1a/flaky-tests, `suites.latest(1).agg({ v: e => e.data.fail.sum() })` showed 10 failures for the last suite run, which had 1. `e.data.max` gave `select: "max" must be a column expression like e.data.max` and `e.data.max.max is not a function` (4 runs).

**Cause.** In `compile` (core.js:510-600), the aggregate branch (`s.agg || s.bucket || s.groupBy`) and the count branch never read `s.latest`; only the plain-select branch applies `ORDER BY seq DESC LIMIT n`. The `having` path even clears it (`latest: null`). And the proxy turns any aggregate name into a method.

**Design.**

- `latest(n)` before an aggregate restricts the input, as its documentation says ("keeps the newest n events"). The compiler wraps the source:

```js
// compile(): after W (the WHERE clause) is built
let from = table;
if (s.latest && (s.agg || s.bucket || s.groupBy || s.count)) {
  from = "(SELECT * FROM " + table + W + " ORDER BY seq DESC LIMIT " + s.latest + ") AS " + table;
  W = "";                                   // the conditions are inside; args keep their order
}
// … every "FROM " + table + W below becomes "FROM " + from + W
```

  Argument order is unchanged: in the text, the select list's placeholders come before the subquery's, as they came before the WHERE clause. The `having` path keeps `latest` for its inner query.

- Fields named like aggregates. Keep the methods (changing them would break every board that writes `e.data.lat.max()`), and make every place that receives one say what to write. The proxy returns a tagged function for an aggregate name read on a path:

```js
if (AGGS.indexOf(name) >= 0) {
  const f = () => E({ k: 'agg', fn: name, a: node }, ctx);
  f._aggOf = { node, name };                // so a misuse can name the field
  return new Proxy(f, { get(t, p) {
    if (p in t || typeof p === 'symbol') return t[p];
    throw new TypeError(describeNode(node) + '.' + name + ' is the aggregate ' + name + '(), not a field. A JSON field named ' + name + ': ' + describeNode(node) + ".at('" + name + "')");
  } });
}
```

  `select`, `groupBy`, `agg` and `lit()` check for `_aggOf` and throw the same message ("`e.data.max` is the aggregate max(); the field named max is `e.data.at('max')`") instead of their generic ones.

- Two more hints from round 1: a `where` that reads an aggregate's output name after `.agg` points to `.having`; arithmetic between percentiles points to a post-aggregation `.map`.

**Files.** `apps/tap/verbs/lib/core.js`; `apps/tap/verbs/lib/help.js` (entries for `latest` and `at`).

**Test.** Node, `apps/tap/test/core.test.js`: compile `events('t').latest(1).agg({v: e => e.data.fail.sum()})` and run it on an in-memory SQLite (`node:sqlite`) with three events (fail 4, 5, 1): `v` is 1. `latest(2).count()` is 2. `e.data.max` in select, agg and `.max.max()` throw messages that contain `at('max')`.

### 5.5 `board check --data`

**Evidence.** r1b/instrument-live's final board passed `board check` and rendered blank. In r1a/flaky-tests a stat showed a wrong number that `board check` could not see, because `board check` only builds the IR.

**Design.** `board check` gains `--data` and accepts a saved board's name instead of `--code`. With `--data` it runs every query of the built IR the way the page does, with the params' resolved values, and prints one row per panel:

```text
panel     kind   query   rows  sample                  problem
reqs      stat   q1      1     count=1843
p95       chart  q2      0                             no rows: run=latest resolves to note-1, which has no pantry.request events
mem       chart  q3      —                             query failed: no such column …
params: run=latest (note-1) · window=5m · warn_ms=200 (unused: no query reads it)
```

Pseudocode:

```js
function check(code, name, data, explain) {
  const b = tap(), doc = name ? getBoard(b, name) : null;
  if (name && !doc) throw new Error("no board " + name + "; boards: " + names(b).join(", "));
  const src = doc ? doc.body.source : stripHeader(code);
  const built = scope(b).evaluateBoard(src).build({ runs: runs(b), overrides: doc ? doc.body.overrides : [] });
  if (!data) return yaml(built);                        // as before
  const res = b.call("queryMany", { queries: ids.map((q) => ({ sql: built.queries[q].sql, args: built.queries[q].args })) });
  return panels(built).map((p) => rowFor(p, res, built.values));   // rows, a sample value, problems
}
```

`queryMany` already exists (actor.js:296) and answers `{rows}` or `{error}` per query. "Problems" are: an error, zero rows, a param that no query reads, a `param.select` default that is not among its options, and a `run` param that resolves to a run with no events of the query's types.

**Files.** `apps/tap/verbs/board.js`.

**Test.** Go, `pkg/host`: a board whose second panel reads a type that has no events reports `rows 0` and a problem; a board with a valid query reports its row count.

### 5.6 Revision-aware saves

**Evidence.** In r1b/instrument-live the page agent applied a board at the person's request; later the OG saved its own source over it. In r1a/flaky-tests the OG's direct document write erased overrides. Neither agent read the board's current state first.

**Design.** Use the store's document versions (section 2.1). `board show` starts with a header line, valid JavaScript, that names the version:

```js
// tap board pantry-live · version 7 · saved by page at 2026-12-18 21:04 · 3 overrides — board save checks this version
```

`board save` reads the version from `--if-version N` or, when that flag is absent, from this header if the code starts with it, strips the header, and passes `ifVersion` to `docs.set`. A conflict is reported with what changed:

```text
error: conflict: board pantry-live changed since version 7 (now version 9, saved by page at 21:11, 4 overrides).
Read it again (slop tap S board show pantry-live), merge your change, and save with --if-version 9.
```

A save without a header and without `--if-version` keeps today's behaviour (last writer wins, overrides carried forward), so scripts that only save their own boards keep working. `board ls` adds a `version` column.

**Files.** `apps/tap/verbs/board.js`.

**Test.** Go, `pkg/host`: save (version 1), `board set` an override (version 2), save again with `--if-version 1` → `conflict` naming version 2; save with the header from `board show` → succeeds.

### 5.7 `slop tap S status`

**Evidence.** "It says Tap is receiving about 0 events per minute. Is pantry still streaming…?" (r1c/instrument-live); the page agent explained data from a stale window (r1b/instrument-live). `head` reports only the newest seq and the open run.

**Design.** One verb, computed with read-only SQL through the existing `query` action:

```text
$ slop tap S status --type pantry.request
type             run        events  last seq  last event  per min (1m / 5m)  sources
pantry.request   leak-1     21017   24812     3s ago      1200 / 1180        http
open run: leak-1 · newest event 1s ago (seq 24830) · latest run with pantry.request: leak-1
```

```sql
SELECT type, run, count(*) AS n, max(seq) AS last_seq, max(ts) AS last_ts,
       sum(ts >= :now - 60000) AS m1, sum(ts >= :now - 300000) AS m5,
       group_concat(DISTINCT source) AS sources
FROM events WHERE (:type IS NULL OR type GLOB :type) AND (:run IS NULL OR run = :run)
GROUP BY type, run ORDER BY last_seq DESC LIMIT 50
```

Ages are computed against the server's clock as the verb sees it (`Date.now()` in the VM), which is the clock that stamped `ts` when the producer gave none.

**Files.** `apps/tap/verbs/index.js` (or a new `status.js`).

**Test.** Go: push events in two runs with known timestamps; `status --type t` lists both runs with the right counts and the latest run.

### 5.8 `handler show`, and null keys

**Evidence.** In r1a/oversell-alert the page agent's alert keyed its state by `e.run`; orders outside a run had `run = null`, so `runHandler` skipped them (core.js:706) and the alert never fired for them. Its board said "59 real failures → paged" with an empty alert list. The OG had no way to see a handler's effective spec or what it emitted.

**Design.**

- A null or undefined key is the key `""`: the events count, in one row. Skipping silently was never documented (`help.js` documents `.where` as the way to skip), and an alert that ignores some failures is worse than a row with an empty key. The handler's `.key` help says so.
- `handler show NAME` prints, from the existing `handlers` action and two queries: version, state, lag, processed, rows, error, the spec (`on`, `where`, `key`, `reduce`, `const`), and emissions: `SELECT type, count(*), max(seq), max(ts) FROM events WHERE source = 'handler:<name>' GROUP BY type`.

**Files.** `apps/tap/verbs/lib/core.js` (`runHandler`), `apps/tap/verbs/handler.js`, `apps/tap/verbs/lib/help.js`.

**Test.** Node: `runHandler` with a spec keyed by `e.run` over events with and without a run counts all of them (key `""` for the runless ones). Go: install a handler, push, `handler show` reports its rows and emissions.

### 5.9 The SQL check, and page API diagnostics

**Evidence.** `queries are read-only; this one contains COMMIT` for `… AS commit` (2 runs). Page agent retries: `ws.types(...).map is not a function`, `ws.compare: baseline is one of …`, `error: internal: undefined`.

**Design of the SQL check.** In SQLite a `SELECT` cannot contain a write; a write can only be the statement itself. So the check reads the statement's verb, not every word:

```js
// actor.js readOnlyRows: after stripping literals, comments and quoted identifiers
const VERB = /\b(select|values|insert|update|delete|replace)\b/gi;
function mainVerb(bare) {            // the first statement verb at parenthesis depth 0
  let depth = 0;
  for (let i = 0; i < bare.length; i++) {
    const ch = bare[i];
    if (ch === "(") depth++; else if (ch === ")") depth--;
    else if (depth === 0 && /[a-z]/i.test(ch) && (i === 0 || /\W/.test(bare[i - 1]))) {
      const w = /^[a-z_]+/i.exec(bare.slice(i))[0].toLowerCase();
      if (["select", "values", "insert", "update", "delete", "replace"].includes(w)) return w;
      i += w.length - 1;
    }
  }
}
// must start with select|with|values; one statement; mainVerb must be select or values
```

The scan returns the first statement verb outside parentheses. `WITH x AS (SELECT 1) DELETE FROM events` is still refused: the CTE's `SELECT` is inside parentheses, so the first verb at depth 0 is `delete`. `SELECT … AS commit` and `SELECT replace(type, '.', '_') …` pass: their first verb is `select`, and later words are never looked at. `PRAGMA`, `ATTACH`, `VACUUM` cannot start a statement that starts with `SELECT`. The rollback stays as a second line of defence.

**Design of the page diagnostics.** Each is one line in `js/agent.js` or `help.js`:

- `ws.types()` returns an object: its help entry shows `Object.entries(ws.types())`, and `ws.types().map` is impossible to intercept, so the prompt line that describes it says "an object keyed by type".
- `ws.compare`: the error for a missing `by`/`value` shows the complete long-form call.
- `internal: undefined` (r1b/slow-route) is a widget error without a message; the renderer's catch must report the widget id and the error's `name` when `message` is empty.

**Files.** `apps/tap/actor.js`, `apps/tap/js/agent.js`, `apps/tap/js/render.js`, `apps/tap/verbs/lib/help.js`.

**Test.** Go (`TestTap`'s existing read-only block): the four refusals still fail; `SELECT json_extract(data,'$.commit') AS commit FROM events` and `SELECT replace(type,'.','_') AS t FROM events` succeed.

### 5.10 `examples show --source` and recipes

**Evidence.** r1c/flaky-tests copied `examples show` output into a board file; its `#` headings made the board fail to parse five times (`SyntaxError … Line 4:1 Unexpected token ILLEGAL`).

**Design.** `examples show NAME --source` prints only the board's JavaScript (and with `--handlers`, only the handlers' source). The default output turns its headings into `//` comments, so that even a full copy parses. Four task-shaped recipes go into `help.js`'s recipe section and `slop help tap`: a test suite (per-attempt results, failure count and rate, the latest suite, slowest tests), an HTTP before/after comparison (two named runs, p95 per route), a live Node service (the endpoint, NDJSON, a memory sample with a process id), an order alert (failure rate, 409 versus 5xx, a handler that fires with and without a run).

**Files.** `apps/tap/verbs/examples.js`, `apps/tap/verbs/lib/help.js`, `pkg/doc/applications/04-tap.md`.

**Test.** Node: for every example, `show --source` output evaluates with `evaluateBoard` and builds; the default output also evaluates.

### 5.11 Say which verbs need admin

**Evidence.** `permission_denied: handlerInstall needs admin; you have interact` (6 runs), `reset needs admin` (5 runs); SQL over `boards` or `handlers` answered `no such table`.

**Design.** The short help of `reset`, `handler install`, `handler rebuild`, `handler rm` and `handler resume` starts with "(admin)". `reset`'s long help gives the alternative: "To set a measurement apart, start a new run (`run start NAME`) and filter by it; old events stay." `sql`'s error for `no such table: boards|handlers|types` names the verbs that read them (`board ls`, `handler ls`, `types`).

**Files.** `apps/tap/verbs/index.js`, `apps/tap/verbs/handler.js`.

**Test.** Node or Go: the help text of the five verbs contains "admin"; `sql "SELECT * FROM boards"` fails with a message containing `board ls`.

### 5.12 A domain-neutral page agent

`PROMPT` in `js/agent.js:526` opens with "A coding agent (the OG) instruments a Linux kernel under QEMU". Tap is used for any program; the first sentence becomes "A program or a coding agent pushes events (a type and any JSON) into Tap…", with the kernel as an example. pantry's `AGENTS.md` (the demo's instructions to the OG) does not change in this ticket: round 2 must measure Tap, not new instructions.

### 5.13 The page: render exceptions and query options (D1)

**Evidence.** r1b/instrument-live's board threw `TypeError: query has no method "forEach"` on every render, and the page showed nothing.

**Cause.** `param.select(name, query)` is accepted by the DSL (`dsl.js:273`), but the page's control (`js/app.js:258`) calls `(p.options || []).map(…)`: on a query, `.map` is the query's post-processing method, and `.forEach` on the result throws. `openBoard0` (app.js:150-172) catches errors in evaluate and build, but not in `mountRender`.

**Design.** `openBoard0` wraps everything after the build in a `try` that calls `showBoardError(name, e)` (which shows the message and opens the source drawer). The select control, for a query, starts with the current value as its only option and fills itself from the query's first column when the query answers (one `queryMany` call); a default of `latest` (the DSL's default for non-lists) becomes the first value.

**Files.** `apps/tap/js/app.js`.

**Test.** A browser check (Playwright) on a local server: a board with `param.select('pid', tap.events('proc.mem').select(e => ({ pid: e.data.pid })))` renders its panels and a select with the pids; a board whose component throws shows the error text.

## 6. Fixtures: the tests that prove the fixes

The synthesis asked for deterministic fixtures before any model is called again. They live where the code they test can run:

| Layer | Where | Runs | What it can test |
|---|---|---|---|
| Node | `apps/tap/test/*.test.js` | `node --test apps/tap/test/` | the DSL, the compiler (with `node:sqlite` for real SQL), handlers, examples |
| appverbs | `pkg/appverbs/*_test.go` | `go test ./pkg/appverbs` | cobra flag parsing of real verb files with a fake caller |
| host | `pkg/host/tap_test.go` | `go test -tags sqlite_fts5 -run TestTap ./pkg/host` | a real server: the actor, delegates and levels, documents, mounts, `app.verb` |

Each fixture is written first, run against the code as it is, and kept with its failure recorded in the diary.

| Fixture | Layer | Fails today with |
|---|---|---|
| comma notes through `--field` / `--set` | appverbs | `--field takes name=note` |
| first `board save` as `interact`, then an update | host | `not_found: no document boards/x` |
| stale save after an override | host | the save succeeds and drops the override's base |
| `latest(1).agg` over three suites | node | `v = 10` instead of 1 |
| `e.data.max` in select/agg | node | a message without `at('max')` |
| SQL `AS commit`, `replace()` | host | `contains COMMIT`, `contains REPLACE` |
| `endpoint` without credentials | host | `unknown command "endpoint"` |
| `status` on a store with two runs | host | `unknown command "status"` |
| a handler keyed by run, events without a run | node | the runless events are not counted |
| `examples show --source` for every example | node | `unknown flag --source` |

## 7. Implementation order and commits

The order follows the ranking, cheap and widespread first, with the fixtures in front:

1. Fixtures (one commit): they fail.
2. 5.1 flags, 5.2 board save, 5.11 admin help (one commit each; small).
3. 5.4 queries and 5.8 handler keys (core.js; node tests).
4. 5.9 SQL check and page diagnostics.
5. 5.3 endpoint (the only Go server change besides tests), with the help's mount command.
6. 5.5 board check --data and 5.6 revision-aware saves (board.js).
7. 5.7 status, 5.8 handler show, 5.10 examples --source and recipes.
8. 5.12 and 5.13 (the page), checked in a browser.
9. `slop help tap` and the API reference read once more end to end.

After each step: `node --test apps/tap/test/`, `go test -tags sqlite_fts5 ./pkg/appverbs ./pkg/host -run 'Tap|Verb'`; at the end the full `go test -tags sqlite_fts5 ./...` and `golangci-lint`. Commits go on `task/slop3-052-tap` (PR #72). Ticket documents (this guide, the diary) go to `main`.

## 8. Round 2

Round 2 answers one question: with these changes, does the OG fail less and answer more correctly, on the same tasks? To make the comparison fair, everything except Tap stays as in round 1:

- the same four scenarios, personas, pantry (`main` at `747bd4c`), AGENTS.md, models (`deepseek-4.1-flash` for the OG, the person and the page agent; Codex `gpt-6.3-astra` medium as judge), the same box and delegate level;
- three runs per scenario (r2a, r2b, r2c), three at a time;
- a new `bin/slop` built from the branch, and the persona server restarted on it.

Before the agents: rebuild, rerun the reference and negative scripts (a fix could change what the checkers see; for example the reference for slow-route uses `board save`, which now creates the board), and check that every reference passes and every negative fails.

The harness gets one addition that does not change what the agents see: a count of redacted tokens per run (`tokensRedacted`), so that the token leak becomes a metric.

The comparison, per scenario and overall, uses round 1's tables: checks passed, goal score, OG commands / Tap commands / failed commands, failed Tap commands by cause, contradicted claims per agent, minutes. The acceptance criteria from the synthesis (section 5.4) are the targets: zero failures of literal `key=value` examples; every first board save succeeds; no raw document writes for boards; no silent loss of another writer's edits; latest-run statistics that match the data; no credentials in stored records. A synthesis over round 2 with round 1's synthesis as context ranks what remains.

## 9. API reference after this ticket

| Verb | Change |
|---|---|
| `push --set k=v` | one pair per occurrence; commas kept |
| `describe --field name=note` | one pair per occurrence; commas kept |
| `q --param name=value` | one pair per occurrence |
| `board save --code … [--if-version N]` | creates a missing board; returns `{saved, created, version, nodes, overrides}`; refuses a changed board when a version is given (or read from `board show`'s header) |
| `board show NAME` | starts with a header comment naming the version |
| `board check [NAME] [--code …] [--data]` | `--data` runs the queries and reports each panel |
| `board ls` | adds `version` |
| `endpoint` (new) | the events URL per mount, allowed routes, the auth header form |
| `status [--type T] [--run R]` (new) | per type and run: events, last seq, age, rate, sources |
| `handler show NAME` (new) | spec, state, lag, rows, error, emissions |
| `examples show NAME [--source]` | `--source`: only the board's JavaScript |
| `reset`, `handler install/rebuild/rm/resume` | help says "(admin)" |
| `sql` | accepts aliases and functions named like SQL verbs; points `boards`/`handlers` to their verbs |

Server and library changes: `store.show` gains `apis` (names of middlewares only); the verbs' board object gains `show()`; `compile` applies `latest` before aggregates; a null handler key is `""`; the actor's read-only check reads the statement's verb.

## 10. File reference

| File | Role | Changes |
|---|---|---|
| `apps/tap/verbs/index.js` | push, batch, describe, q, sql, reset, … | 5.1, 5.7, 5.11 |
| `apps/tap/verbs/board.js` | board ls/show/save/check/set/rm | 5.2, 5.5, 5.6 |
| `apps/tap/verbs/handler.js` | handler ls/install/rebuild/rm/resume/rows | 5.8, 5.11 |
| `apps/tap/verbs/examples.js` | examples ls/show/install | 5.10 |
| `apps/tap/verbs/endpoint.js` (new) | endpoint | 5.3 |
| `apps/tap/verbs/lib/core.js` | DSL, compiler, handlers | 5.4, 5.8 |
| `apps/tap/verbs/lib/help.js` | API reference | 5.4, 5.8, 5.9, 5.10 |
| `apps/tap/actor.js` | the actor | 5.9 |
| `apps/tap/js/app.js` | the page | 5.13 |
| `apps/tap/js/agent.js` | the page agent | 5.9, 5.12 |
| `apps/tap/js/render.js` | components | 5.9 |
| `pkg/appverbs/appverbs.go` | how verbs run; the board object | 5.3 |
| `pkg/commands/mounts.go` | `store.show` | 5.3 |
| `pkg/doc/applications/04-tap.md` | `slop help tap` | 5.1, 5.3, 5.10, 5.11 |
| `apps/tap/test/*.test.js` | node tests | fixtures |
| `pkg/appverbs/*_test.go`, `pkg/host/tap_test.go` | Go tests | fixtures |
| `/home/manuel/code/wesen/slop-pantry-agent-reviews/harness/` | the persona harness | round 2 (`tokensRedacted`) |

## 11. Open questions

- **Token protections beyond redaction** (a token file instead of `SLOP_TOKEN`, a box without tracing tools, shorter delegates) wait for a decision by the user; round 2 adds only the redaction count, so its results stay comparable with round 1.
- **`stringList` flags with prose** remain: `sql --arg`, `api search` words. Neither failed in round 1. A `stringArray` mapping in go-go-goja would cover them when needed.
- **Atomic first save.** Two writers creating the same new board at once: the second `docs.set` overwrites the first. `ifVersion` cannot express "must not exist" (0 means "no check"). Rare; recorded, not fixed.
