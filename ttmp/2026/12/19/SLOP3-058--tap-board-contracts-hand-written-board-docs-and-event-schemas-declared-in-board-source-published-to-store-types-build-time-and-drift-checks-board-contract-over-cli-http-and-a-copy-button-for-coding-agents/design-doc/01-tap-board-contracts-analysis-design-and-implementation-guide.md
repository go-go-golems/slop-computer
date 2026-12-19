---
Title: 'Tap board contracts: analysis, design and implementation guide'
Ticket: SLOP3-058
Status: active
Topics:
    - tap
    - slop
    - agents
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/actor.js
      Note: types() and typeDoc, the describe action, HTTP routes, ingest; the board reactor, setup and the contract route go here
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/js/app.js
      Note: board header, drawer panes, evalDocs; the contract pane and Copy go here
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/board.js
      Note: board save, check, inspect; board contract and printed build warnings go here
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/lib/core.js
      Note: query specs and expression nodes (field paths), inferFields, storeRows; field-use extraction goes here
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/lib/dsl.js
      Note: tap.type, dash().doc, node .doc, build() and the IR; declarations and build-time checks go here
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/lib/contract.js
      Note: the contract object, markdown, endpoint rows
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/pkg/host/tap_contract_test.go
      Note: 'host tests: publishing, CLI and HTTP contract, ingest warnings'
ExternalSources: []
Summary: 'For a new intern: the parts of Tap that a board contract touches, what exists today, and the design and implementation plan for hand-written board docs, event schemas declared in JavaScript, their publication to the store, build-time and drift checks, and one contract served to the CLI, HTTP, the page and the page agent.'
LastUpdated: 2026-12-19T15:00:00-05:00
WhatFor: Implementing SLOP3-058 and reviewing it
WhenToUse: Before changing how Tap boards document and check the events they read
---

# Tap board contracts: analysis, design and implementation guide

## 1. Purpose

A Tap board shows live data computed from events that some program sends. Today the person who builds a board knows which events it needs, and the program that sends them (usually a coding agent instrumenting a service) has to be told, in conversation, what to send. This ticket gives every board a **contract**: one document, readable by a person or an agent, that says what the board is for, which event types and fields it reads, what each field means, how to send them, and whether the data that has arrived so far matches. One should be able to point a coding agent at a board ("read `slop tap tap board contract pantry`", or paste the page's copied text) and have the agent instrument the service correctly without further questions.

The contract has two kinds of content, and the design depends on keeping them apart:

- **Hand-written knowledge.** What the board answers and how to read it; what one event of a type means; what a field holds, its unit, an example, allowed values. Only a person (or the agent that wrote the board) knows this. It is written in the board's JavaScript source, next to the queries that use it.
- **Derived knowledge.** Which fields each panel's queries read and how (compared with a number, aggregated as a percentile, grouped by), which events have actually arrived, with which field types, and where the declaration and the data disagree. Tap computes this from the board and the store; nobody writes it, so it cannot drift.

The rest of this document explains the parts of Tap you need to know (section 2), what exists today and where (section 3), the design (section 4), the implementation plan and tests (sections 5 and 6), and reference material (sections 7 to 9).

## 2. The parts of the system

### 2.1 slop, stores and apps

slop is a Go server that hosts JavaScript apps. An **app** is a directory of files (HTML, JavaScript, SQL migrations, a manifest `app.json`) pushed into a **store** with `slop push DIR --store ID`. A store holds the app's files, a set of **documents** (JSON bodies at paths like `boards/pantry`, each with a version), SQL tables private to the store, and a log of **commits** (every change a turn made). A store can be **mounted** at a URL path on the live host (`https://apps.slop.f.scapegoat.dev/tap`); a mount may carry an **API policy** that lists which HTTP routes of the app are served and which middleware (for example a required bearer token) protects them.

Three runtimes execute an app's JavaScript:

| Runtime | Where | What runs there | How it reaches the store |
|---|---|---|---|
| **The page** | the browser | `index.html` and `js/*.js` | `st.db` (documents, live snapshots), `call(action, args)` to the actor |
| **The actor** | slop's goja runtime, one per store | `actor.js` | `db.doc(path)` (documents), `sql` (tables), `room` (broadcast), `alarm` |
| **App verbs** | slop's goja runtime, per CLI call | `verbs/*.js` (jsverbs) | `require("slop").board()`: `b.docs`, `b.call(action, args)`, `b.show()` |

Each document path has read and write levels in `app.json` (`"write": "interact"` means anyone with interact access; `"write": "self"` means only the store itself, that is, the actor). The actor declares **actions** (`requires: 'view' | 'interact' | 'admin'`), **HTTP routes** (`'GET /api/x/:p': { level, run(ctx, req) }` returning `{status, headers, json | text | html}`), **alarms**, **reactors** (`on: { 'doc:boards/*'(ctx, commit) {…} }`, called once per matching commit, with `commit.changes = [{kind, key, op}]`), and `setup(ctx)`, which runs once per new app version. These are documented in `slop help actors` (`pkg/doc/topics/40-actors.md`).

### 2.2 Tap

Tap is a slop app (`apps/tap/`) that keeps an **event log** and draws **boards** over it.

```mermaid
flowchart LR
  OG[coding agent / service] -->|slop tap STORE push, batch| V[verbs: goja]
  OG -->|POST /api/events| R[actor HTTP route]
  V --> A[actor: ingest, query, types, handlers]
  R --> A
  A --> E[(events table)]
  A --> T[(documents: types/*, handlers/*)]
  P[page: boards, editor, agent] -->|st.db| B[(documents: boards/*, lib/*, queries/*)]
  P -->|call queryMany, state, types| A
  V -->|b.docs| B
  style E fill:#e8f0fe
  style B fill:#e8f0fe
  style T fill:#e8f0fe
```

- **Events.** One row per event in the `events` table: `seq` (increasing), `ts`, `run` (a named session such as a load test; optional), `source`, `type` (a name like `pantry.request`), and `data` (any JSON object). They arrive through `push`, `batch` and `POST /api/events`, all of which call `ingest()` in `actor.js`.
- **Runs.** `slop tap STORE run start NAME` opens a run; events pushed while it is open belong to it. Boards usually have a run picker.
- **Type notes.** `slop tap STORE describe TYPE --summary … --field name=note` stores a document `types/TYPE = {type, summary, fields: {name: note}, by, at}` through the actor's `describe` action. `types()` in the actor infers each type's fields from the newest 200 events (`C.inferFields`: `int`, `number`, `string`, `boolean`, `array`, `object`, `null`, `mixed`) and merges the notes in.
- **Handlers.** Reducers that run in the actor on new events and write **derived** rows (`derived` table, keyed by view name). A board can read a handler's view with `tap.derived(view)`.
- **Boards.** A board is a document `boards/NAME = {name, source, title, group, overrides, by, at}`. `source` is JavaScript in Tap's board language; `overrides` are edits made in the page, kept beside the source.

### 2.3 The board language and the IR

A board's source is evaluated by `dsl.js` (`D.create(env).evaluateBoard(source)`), in any of the three runtimes. Two times matter, and the source marks them:

- **⚙ Build time.** Everything in the source runs once when the board is evaluated. Queries are *symbolic*: `tap.events('pantry.request').where(e => e.data.status.gte(500))` does not filter anything; the lambda receives a proxy row, and `e.data.status` returns an expression node. The result is a query **spec**: a plain object with `source`, `types`, `where`, `select`, `groupBy`, `bucket`, `agg`, `having`, `order`, `limit`, `run`, … whose values are expression trees.
- **▶ Runtime.** Lambdas given to `.value`, `.format`, `.sub`, `.tone` and similar run later in the page, with real rows.

```js
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const reqs = tap.events('pantry.request').run(run)
dash('pantry')
  .params(run)
  .view(ui.grid(
    ui.stat(reqs.count()).label('requests').id('n'),
    ui.chart.line(reqs.bucket('10s').agg({ p95: e => e.data.ms.p(95) })).x('t').y('p95').id('p95'),
  ))
  .register()
```

`board.build(opts)` turns the evaluated board into the **IR** (`dsl.js`, `build()`): `{board, title, root, nodes, order, queries, edges, params, values, docs}`. Each query becomes `queries[qid] = {id, sql, args, reads: {types, views}, params, spec, nodes}`. The page draws the IR (`render.js`), `board check` validates it, and `board inspect` summarizes it.

Expression nodes in a spec (from `core.js`) are small objects:

| Node | Shape | Made by |
|---|---|---|
| field | `{k: 'path', base: 'data', path: ['ms']}` | `e.data.ms` |
| column | `{k: 'col', name: 'run'}` | `e.run`, `e.ts` |
| literal | `{k: 'lit', v: 500}` | a value in a method call |
| param | `{k: 'param', name: 'threshold'}` | `p.threshold` |
| binary op | `{k: 'op', op: '>=', a, b}` | `.gte(500)`, `.add(1)`, `.like('a%')` (`BINOPS` in `core.js`) |
| function | `{k: 'fn', fn: 'lower', args}` | `.lower()`, `.round(1)`, `.num()` |
| aggregate | `{k: 'agg', fn: 'p', pct: 95, a}` | `.p(95)`, `.avg()`, `x.count()` |
| others | `in`, `between`, `bool`, `not`, `when`, `out`, `now` | `.in([…])`, `x.and(…)`, `x.when(…)`, `.having(r => r.n…)` |

The important property for this ticket: **every field a query reads appears in its spec as a `path` node, and the node above it says how it is used.** `e.data.ms.p(95)` is `{k:'agg', fn:'p', a:{k:'path', path:['ms']}}`, which tells us that `ms` must be a number.

### 2.4 The page and the page agent

The page (`js/app.js`) keeps live snapshots of the board documents (`st.boards`), builds the open board's IR, runs its queries through the actor (`queryMany`), and draws it. The board header (`boardHead()`) has buttons that open drawer panes (`drawer(which)`, `panes.source`, `panes.ir`, `panes.docs`, `panes.agent`). Docs are shown through `evalDocs(docs, c)`, which reads objects `{summary, body, facts, see, highlights}` or functions of the panel context `c`.

The page agent (`js/agent.js`) is a model with one tool, `run_js`, whose code runs in the page with `ws` (the workspace API): `ws.types()`, `ws.describe(name)`, `ws.board(name).show()`, `ws.create(source)`, `ws.status()`, and others.

### 2.5 The CLI verbs

`slop tap STORE VERB` runs a function in `apps/tap/verbs/*.js` on the server. Verbs declare their flags (`__verb__("name", {fields: {...}})`); a verb's output is either **rows** (glaze: `-o json|yaml|table`) or **text** (`output: "text"`), fixed per verb. `verbs/board.js` holds `board ls|show|save|check|inspect|set|rm`; `verbs/index.js` holds `push`, `batch`, `types`, `fields`, `describe`, `status`, `endpoint` and others.

## 3. What exists today

The pieces of a contract are mostly present, scattered, and in three places broken or disconnected. Each item has its file.

| What | Where | State |
|---|---|---|
| `tap.type(t).doc(d)` in board source | `dsl.js:309` | Stores `d` in `env.typeDocs[t]`. **Nothing reads `env.typeDocs`.** |
| `dash(name).doc(x)` | `dsl.js:329`; shown by `boardDocs()` in `app.js` | Takes `{summary, body, facts}` or a function. The header shows `summary` and `facts`. **A string is silently ignored** (`evalDocs` reads `x.summary`). |
| `.doc(x)` on a panel | `dsl.js:22, 175`; `panes.docs` in `app.js` | Same object form; same silent drop of strings. |
| Type notes | `describe` verb (`index.js`), `describe` action (`actor.js`) | `types/TYPE = {summary, fields: {name: "note"}}`. Notes are plain strings: no kind, unit or example. |
| Observed fields | `types()` in `actor.js`, `C.inferFields` | Inferred from the newest 200 events. **`fields TYPE` fails for a declared type with no events** ("no events of type … yet"; round 3: 7 of 14 calls). |
| Declared types without events | `status --all` (`C.storeRows`) | Listed by name and summary only. |
| Which types a board reads | `reads(spec)` in `core.js`; `board inspect` | Types and views per panel. **Not fields.** |
| Field validation | `extend()` in `core.js` | `e.data.anything` is accepted; there is no list of known fields at build time. |
| Build warnings | `create()` in `dsl.js` (`warnings`, `env.warn`) | The page shows them (`#warnings`). **`board check` and `board save` do not print them.** |
| Where to send | `endpoint` verb (`index.js`, `ROUTES`, `allows`) | URL, method, allowed, auth per mount. |
| HTTP routes | `http:` in `actor.js` | `POST /api/events`, `GET /api/head`. A mount's API policy must list a route for it to be served (slop.f's `tap` mount lists exactly these two). |

So a coding agent pointed at a board today must combine `board show` (source), `board inspect` (types), `fields` (observed only), `describe` notes (strings), and `endpoint`, and infer the meaning of each field from query code.

## 4. Design

### 4.1 The model: four sources, one contract

```mermaid
flowchart TB
  H1[board source: dash.doc, panel .doc] --> K
  H2[board source or lib: tap.type declarations] --> K
  H3[describe: store notes] --> K
  D1[queries in the IR: fields and their use] --> K
  D2[events: observed fields, counts, last seen] --> K
  D3[handlers: views and the types they listen to] --> K
  D4[mounts: endpoint URLs and auth] --> K
  K[C.contract: one object] --> M[markdown]
  K --> J[JSON]
  M --> CLI[board contract NAME]
  M --> HTTP[GET /api/boards/:name/contract]
  M --> PAGE[page: For agents pane, Copy]
  J --> WS[ws.contract]
  style K fill:#fdf3e1
```

The contract is computed in one place (`verbs/lib/contract.js`, loaded by the actor, the verbs and the page) from the board's IR and the store's state. Every surface prints the same object, so a check that passes in the page passes in the CLI.

### 4.2 Declaring an event type in JavaScript

`tap.type(name)` becomes a declaration. It keeps its current `.doc(d)` and gains field specifications. Both a chained and an object form are accepted:

```js
const request = tap.type('pantry.request', {
  doc: 'One per HTTP request pantry serves, sent by the request middleware after the response.',
  run: 'required',                       // the board picks runs: events must belong to one
  fields: {
    route:  { type: 'string', doc: 'Express route pattern, not the URL', example: '/items/:id' },
    ms:     { type: 'number', unit: 'ms', doc: 'time in the handler, without the network' },
    status: { type: 'int', doc: 'HTTP status sent; 409 is a refusal, not an error' },
    cache:  'boolean',                    // shorthand: just the kind
    method: ['string', 'HTTP method'],    // shorthand: kind and doc
  },
})

const mem = tap.type('proc.mem').doc('Memory of the service, every 2 s')
  .field('rss_mb', { type: 'number', unit: 'MB' })
  .field('heap_used_mb', { type: 'number', unit: 'MB', doc: 'after the last GC' })
```

Rules:

- **Kinds** use the vocabulary `inferFields` already reports: `string`, `int`, `number`, `boolean`, `array`, `object`, `any`. `int` is compatible with `number` in both directions for drift checks (an observed `int` satisfies a declared `number`).
- **Field spec** keys: `type` (required in object form), `doc`, `unit`, `example`, `values` (allowed values), `required` (boolean). Unknown keys throw a build error naming the allowed ones, as other DSL methods do.
- **Nested fields** are declared with dotted names (`'mm.zone': 'string'`), matching how `--set mm.zone=Normal` nests and how `e.data.mm.zone` becomes `path: ['mm', 'zone']`.
- **`run`**: `'required'`, `'optional'` (default) or `'none'`.
- **Repeated declarations** of the same type in one evaluation merge field by field; a field declared twice with different kinds is a build warning.
- `tap.events(request)` accepts the declaration in place of the type name; `tap.events('pantry.request')` keeps working and finds the declaration by name.
- Declarations shared by several boards go in a **lib** (`lib/pantry-types`, loaded with `lib('pantry-types')`), which Tap already supports: the lib's `exports` can hold the declarations, and declaring inside a lib registers them in the evaluating scope.

The scope (`create(env)` in `dsl.js`) keeps a registry `decls[type] = {type, summary, body, fields: {name: spec}, run, from}`, where `from` is `'board'` or `'lib:NAME'`. `build()` copies the declarations of the board's evaluation into the IR as `ir.types`.

### 4.3 Board and panel docs as text

`dash(name).doc(x)` and `.doc(x)` on panels accept a **string** of markdown in addition to the existing object and function forms. A string is normalized by `C.docOf(text)`: the first paragraph becomes `summary`, the rest `body`. This fixes the silent drop of strings, which is also what an agent writing a board will naturally type. Function docs (computed from live values) stay as they are; the contract shows them as "computed in the page".

### 4.4 Publishing declarations to the store

A coding agent that never opens the board's source should still see the declarations in `fields`, `types`, `status --all` and the page agent's `ws.types()`. Those read the store-level record `types/TYPE`, so declarations must be copied there. Three facts shape how:

1. `types/` is writable only by the actor (`"write": "self"` in `app.json`).
2. Boards are written from four places in two runtimes: the page's editor, the page agent (`ws.create`, overrides), the page's own override edits, and the CLI (`board save`, `board set`).
3. An actor can react to document commits (`on: {'doc:boards/*'}`) and runs `setup` once per app version.

> **Changed after the code review (Step 8 of the diary).** The first implementation had the
> actor evaluate the changed board's source in a reactor. That was a security hole: the actor's
> `sql`, `db` and `use` are globals in its runtime, board source is written at `interact`, and
> code the actor runs, runs as the store. An interact user's board emptied the event log in a
> test. Handlers, the other code the actor runs, need `admin`. The design below is the fixed one:
> **the actor never evaluates board source.**

Every writer already evaluates the board it saves, in its own runtime and with its own rights:
the page to draw it, the CLI to check it. So the writer also computes the board's **facts**
(`TapContract.facts(ir, warnings)`: its declarations, which fields each panel reads and how,
panels, params, docs, views, build warnings; plain JSON, lists where order matters) and saves
them in the board's document. The actor validates them (`cleanFacts`) and publishes from them:

```mermaid
sequenceDiagram
  participant W as a writer (page, page agent, CLI)
  participant S as store
  participant A as actor: reactor doc:boards/*
  participant T as types/TYPE
  W->>W: evaluate the source, build the IR, facts(ir)
  W->>S: set boards/pantry { source, overrides, facts }
  S-->>A: commit { changes: [{ kind:'doc', key:'boards/pantry', op:'set' }] }
  A->>A: cleanFacts(doc.facts): known shape, cut strings, tap.type's validation
  A->>T: types/pantry.request.boards.pantry = { summary, body, run, fields, at }
  A->>T: remove boards.pantry from types it no longer declares
```

```js
// actor.js (shape)
on: { 'doc:boards/*'(ctx, commit) { for (const ch of commit.changes) publishBoard(ctx, name(ch), ch.op === 'delete'); } },
setup(ctx) { const recs = typeRecords(); boards().forEach((b) => { const f = K.cleanFacts(b.facts); if (f) publish(ctx, b.name, K.declsOf(f), recs); }); },
```

A board without facts (saved by an older client, or written into the store by hand) publishes
nothing, and its HTTP contract answers 409 with how to refresh it; `board contract` and the page
compute fresh facts and pass them to the actor's `contract` action. Facts written by a
malicious user can only make the contract say false things, which that user could already do by
writing the board's docs.

The record keeps each board's declaration separately, so a board that drops a field or is deleted removes exactly what it added, and the `describe` notes stay untouched:

```json
{
  "type": "pantry.request",
  "summary": "describe's summary, if any",
  "fields": { "route": "describe's note" },
  "by": "manuel", "at": 1797700000000,
  "boards": {
    "pantry": { "summary": "One per HTTP request …", "body": "", "run": "required", "at": 1797700100000,
                "fields": { "route": { "type": "string", "doc": "…", "example": "/items/:id" }, "ms": { "type": "number", "unit": "ms" } } }
  }
}
```

**The effective declaration** of a type, used by every reader, is computed by one helper, `C.typeDecl(record)`:

- `summary`: describe's, else the first board's.
- per field: kind, unit, example and values from the boards' declarations; `doc` from describe's note if there is one, else from the boards; `declaredBy: ['describe', 'board:pantry']`.
- `conflicts`: fields that two boards declare with different kinds (`int` and `number` do not conflict).

Readers change accordingly: `types()` in the actor adds declared fields that have not been seen (`seen: false`) and a `declared` object per field; the `fields TYPE` verb answers for a declared type with no events; `status --all` shows declared field counts; `ws.types()` and the editor's completions see declared fields.

### 4.5 Which fields a board reads, and how

`C.fieldUse(spec)` walks a query spec and returns, per field path, the kinds its use implies and a short description of each use:

```js
function fieldUse(spec) {
  const out = {};                                   // 'ms' → { kinds: Set, uses: [] }
  const visit = (n, ctx) => {
    if (!n || typeof n !== 'object') return;
    if (n.k === 'path' && n.base === 'data') { note(n.path.join('.'), ctx); return; }
    if (n.k === 'agg') return visit(n.a, { kind: AGG_KIND[n.fn], use: aggUse(n) });  // p, avg, sum → number
    if (n.k === 'op') {
      const k = ARITH[n.op] ? 'number' : LIKE[n.op] ? 'string' : litKind(n.b) || litKind(n.a);
      visit(n.a, { kind: k, use: opUse(n) }); visit(n.b, { kind: k, use: opUse(n) }); return;
    }
    if (n.k === 'fn') return n.args.forEach((a, i) => visit(a, { kind: i === 0 ? FN_KIND[n.fn] : null, use: '.' + n.fn + '()' }));
    if (n.k === 'in') return visit(n.a, { kind: listKind(n.list), use: '.in([…])' });
    if (n.k === 'between') return visit(n.a, { kind: 'number', use: '.between()' });
    Object.keys(n).forEach((key) => { const v = n[key]; if (Array.isArray(v)) v.forEach((x) => visit(x, ctx)); else if (v && typeof v === 'object') visit(v, ctx); });
  };
  // groupBy values are keys, select values are shown, bucket.by is a time in ms
  Object.entries(spec.groupBy || {}).forEach(([k, n]) => visit(n, { kind: null, use: 'grouped by' }));
  Object.entries(spec.select || {}).forEach(([k, n]) => visit(n, { kind: null, use: 'shown as ' + k }));
  (spec.where || []).forEach((n) => visit(n, { kind: null, use: 'filter' }));
  Object.entries(spec.agg || {}).forEach(([k, n]) => visit(n, { kind: null, use: 'in ' + k }));
  if (spec.bucket && spec.bucket.by) visit(spec.bucket.by, { kind: 'number', use: 'time buckets' });
  return out;
}
```

| Use | Implied kind |
|---|---|
| `.p(n)`, `.avg()`, `.sum()`, `x.series(…)` | number |
| `.min()`, `.max()` | number (strings also compare; the contract says "number") |
| `.add .sub .mul .div .mod`, `.round()`, `.abs()`, `.between()` | number |
| `.gt .gte .lt .lte .eq .ne` against a literal | the literal's kind (`500` → number, `'fail'` → string, `true` → boolean) |
| `.like()`, `.glob()`, `.lower()`, `.upper()`, `.length()` | string |
| `.in([…])` | the kind of the list's values |
| `.num()`, `.int()` | any (the field may arrive as text: "cast with .num()") |
| `groupBy`, `x.countDistinct`, `select`, `x.count(field)` | any (a key, a shown value, a counted value) |

`e.run`, `e.ts` and the other columns are not fields; `.run(param)` on a query is recorded as "the board selects runs". Queries over `tap.derived(view)` read a handler's rows, not events; their fields are listed under the view, not under a type.

### 4.6 Build-time checks

With declarations and field use known at build time, `build()` warns (it does not throw) when:

1. A query reads a field of a declared type that is not declared:
   `panel p95: e.data.lat_ms is not a declared field of pantry.request (declared: route, ms, status). Did you mean ms?`
2. A field is used as a kind its declaration contradicts:
   `panel errors: status is declared string, but .gte(500) compares it with a number`.
3. The board declares `run: 'required'` but has no run param, or the reverse is not checked (a board may read every run).

Declarations come from the board's own evaluation (`ir.types`) and, when the caller provides it, from the store (`env.typeDecl(type)`): the verbs read `types/` through `b.docs`, the actor through `db`, the page from its live snapshot of `types/`. A type nobody declared produces no warnings: the checks never fire on boards that do not opt in.

`board check` and `board save` currently drop build warnings. Both start printing them (check: a `warnings:` block before the IR or after the `--data` table; save: a `warnings` field in its answer). The page already shows them.

### 4.7 The contract

`C.contract(ir, state)` lives in a new module `verbs/lib/contract.js` (UMD: `window.TapContract` in the page, `require` elsewhere). Its input:

```js
state = {
  store: 'tap',
  board: { name, version, by, at },          // the document's metadata
  decls: { 'pantry.request': typeDecl(…) },   // effective declarations from types/ (4.4)
  observed: types(),                          // the actor's observed types (n, last, rate, fields)
  handlers: [{ name, on, doc }],              // for tap.derived views
  endpoints: [{ url, method, allowed, auth }],// optional: from the endpoint verb, the HTTP request or the page's location
}
```

Its output:

```js
{
  board: 'pantry', title, version, doc: { summary, body },
  params: [{ name, kind, default, doc }],
  runs: 'required' | 'optional',                       // a run picker, or a declaration, asks for runs
  types: [{
    type, summary, body, declared: true|false,
    seen: { n, last, rate } | null,
    fields: [{ name, kind, unit, doc, example, values, required,
               used: [{ panel, use }],                    // from fieldUse over every query of the board
               seen: { type, example } | null,
               status: 'ok' | 'not declared' | 'not seen' | 'kind differs' }],
    panels: ['p95', 'n'],
  }],
  views: [{ view, handler, on: ['pantry.order'], panels: ['alerts'] }],
  panels: [{ id, kind, title, doc, reads }],
  send: { endpoints, push: 'slop tap tap push pantry.request --set route=/items/:id --set ms=12.5 --set status=200', example: { type, run, data } },
  check: 'slop tap tap board check pantry --data',
  warnings: [ /* the build warnings of 4.6 and conflicts of 4.4 */ ],
}
```

`C.contractMarkdown(contract)` renders it for people and agents. The layout puts what an agent needs first, and every section is short:

```markdown
# Board pantry — pantry: live service (store tap)

Answers: is pantry healthy right now, and did the last change make it faster? …

## What to send
Events go to POST https://apps.slop.f.scapegoat.dev/tap/api/events (NDJSON or a JSON array, Authorization: Bearer <token>),
or: slop tap tap push TYPE --set key=value … (one --set per field) · slop tap tap batch < events.ndjson
Runs: this board picks runs. Open one before sending: slop tap tap run start NAME; slop tap tap run end.

### pantry.request — One per HTTP request pantry serves … (declared; 4,210 seen, last 2m ago)
| field  | kind   | unit | meaning                                 | read by            | seen   |
|--------|--------|------|-----------------------------------------|--------------------|--------|
| route  | string |      | Express route pattern, not the URL      | p95 (grouped by)   | string |
| ms     | number | ms   | time in the handler, without the network| p95 (.p(95))       | number |
| status | int    |      | HTTP status sent; 409 is a refusal      | errors (.gte(500)) | int    |
Example: {"type":"pantry.request","run":"load-1","data":{"route":"/items/:id","ms":12.5,"status":200}}

### proc.mem — Memory of the service, every 2 s (declared; never seen)
…
⚠ heap_used_mb: declared, read by memory, never seen in an event

## Panels
- n (stat, requests): count of pantry.request in the selected run
- p95 (chart.line): p95 of handler time per 10 s, all routes
…

## Check
slop tap tap board check pantry --data
```

Statuses per field:

| Status | Meaning |
|---|---|
| `ok` | declared (or read) and seen with a compatible kind |
| `not declared` | a query reads it, the type has a declaration, the field is not in it |
| `not seen` | declared or read, but no recent event has it |
| `kind differs` | declared one kind, events carry another (an observed `mixed` always differs) |

A board with no declarations at all still gets a contract: every field it reads, with the kinds its use implies and what has been seen. That is the fully derived contract from the ticket's first sketch, and it is never worse than what exists today.

### 4.8 Where the contract is served

One actor action computes it; every surface calls that action and adds what only it knows (endpoints):

| Surface | Form | Implementation |
|---|---|---|
| **Actor** | action `contract` (`requires: 'view'`, args `{board, format}`) | takes the caller's facts (the CLI and the page compute them fresh) or the facts saved with the board; gathers `types/`, `types()`, sampled dotted paths, handlers; returns the object, or markdown when `format: 'md'`; never evaluates board source |
| **CLI** | `slop tap STORE board contract NAME` (text verb; `--json` prints the object) | calls the action, adds endpoints from `b.show()` (the code of the `endpoint` verb, factored into a function) |
| **HTTP** | `GET /api/boards/:name/contract` (route level `view`; `?format=json` for JSON, markdown as `text/plain` otherwise) | calls the same function; the endpoint is derived from the request (`req.headers.host`, the route's own path) |
| **Page** | a **For agents** button in the board header, a `contract` drawer pane | calls the action; draws the tables from the object; **Copy** puts the markdown on the clipboard (`navigator.clipboard.writeText`, a textarea fallback); **Copy command** puts `slop tap STORE board contract NAME` there |
| **Page agent** | `ws.contract(name)` | the object plus `markdown` |
| **Endpoint verb** | `ROUTES` gains `GET /api/boards/*/contract` | lists the contract URL per mount, with whether the mount's policy allows it |

A mount with an API policy serves only the routes it lists. Adding the contract route to an existing mount is an administrator's step (`slop mount set … --api '{…"routes": [… "GET /api/boards/*/contract"]}'`); the `endpoint` verb says when a mount does not allow it.

### 4.9 Warnings at ingest (last phase)

When events arrive for a declared type, `ingest()` can say what does not match, without refusing anything: a declared field with another kind, a required field missing, a value outside `values`, a run missing where `run: 'required'`. It returns at most five distinct messages per call in a `warnings` field of its answer, which `push` and `batch` print and `POST /api/events` returns. Declarations are read once per call (one document per type in the call). This gives the agent feedback while it instruments, the moment it sends the first wrong event, instead of when someone opens the board.

## 5. Implementation plan

Each phase starts with fixtures that fail on the current code, and ends with them passing, the earlier Tap tests passing, and a commit on PR #72's branch (`task/slop3-052-tap`).

| Phase | Work | Files | Fixtures |
|---|---|---|---|
| 1 | Declarations: `tap.type(name, spec)` and the chain; normalization; registry; `ir.types`; `tap.events(decl)`; string docs (`C.docOf`) | `dsl.js`, `core.js` | node: declaring, merging, shorthand, errors; a string board doc reaches `ir.docs` as `{summary, body}` |
| 2 | Field use and build checks: `C.fieldUse`; `build()` warnings; `board check`/`save` print warnings | `core.js`, `dsl.js`, `board.js` | node: field use of the round 3 boards; did-you-mean; kind conflicts; Go: `board check` prints a warning |
| 3 | Publishing: actor loads `dsl.js`; reactor `doc:boards/*`; `setup`; `C.typeDecl`; `types()`, `fields`, `status --all` read declarations | `actor.js`, `core.js`, `index.js` | Go: save a board with a declaration → `fields TYPE` answers before any event; remove it → gone; two boards conflict → warning |
| 4 | The contract: `contract.js` (object and markdown); actor action; `board contract` verb; HTTP route; `endpoint` lists it | `contract.js`, `actor.js`, `board.js`, `index.js` | node: contract of a fixture board with declarations, observed data and drift; Go: verb output, HTTP GET with a token (markdown and JSON), the route refused without a token |
| 5 | The page: For agents pane, Copy; `ws.contract`; prompt line | `app.js`, `agent.js`, `index.html`, CSS | Chromium: pane renders, Copy writes the clipboard, `ws.contract` |
| 6 | Ingest warnings | `actor.js`, `index.js` | Go: a push with a wrong kind answers a warning; correct events answer none |
| 7 | Docs: `slop help tap`, `api show` entries, an example board with declarations in the catalog | `pkg/doc/applications/04-tap.md`, `help.js`, `catalog.js` | `catalog.test.js` builds every example |

## 6. Testing strategy

- **Node tests** (`apps/tap/test/contract.test.js`): pure functions on fixture boards and fixture store state, run with `node:sqlite` where queries must execute. They cover normalization, field use, checks, the contract object and its markdown, including a board without declarations.
- **Go host tests** (`pkg/host/tap_contract_test.go`): a real server, an interact user as the coding agent has. Publishing through the reactor is asynchronous: wait for `types/TYPE.boards.NAME` with the existing `waitFor` helper. The HTTP route is tested on a mounted store with an API policy that lists it, with and without a bearer token.
- **Browser** (a script in the ticket's `scripts/`, Playwright with `PW_DIR`): open a board with declarations, open For agents, click Copy, read `navigator.clipboard.readText()` (the context needs the clipboard permissions granted), compare with the CLI's output.
- **Regression**: every earlier Tap test (`node --test apps/tap/test/*.test.js`, `go test -tags sqlite_fts5 ./pkg/host -run TestTap`, `./pkg/appverbs`).

## 7. API reference (new and changed)

| API | Runtime | Description |
|---|---|---|
| `tap.type(name, {doc, fields, run})` | board source | declares an event type; returns a declaration |
| `decl.doc(text)`, `.field(name, spec)`, `.fields({…})`, `.run(mode)`, `.events()`, `.spec()` | board source | chained form; `.events()` is `tap.events(name)` |
| `tap.events(decl)` | board source | a query over a declared type |
| `dash(name).doc('markdown')`, `node.doc('markdown')` | board source | string docs: first paragraph summary, rest body |
| `ir.types` | IR | declarations made while the board was evaluated |
| `C.docOf(x)`, `C.fieldUse(spec)`, `C.typeDecl(record)` | core.js | normalization, field use, effective declaration |
| `TapContract.contract(ir, state)`, `.markdown(c)` | contract.js | the contract and its text |
| action `contract {board, format, facts?}` | actor | the contract of a saved board, from the caller's facts or the saved ones |
| `TapContract.facts(ir, warnings)`, `.cleanFacts(f)`, `.declsOf(f)` | contract.js | a board's facts (saved in `boards/NAME.facts` by every writer), their validation, their declarations |
| `GET /api/boards/:name/contract[?format=json]` | actor HTTP | the same over HTTP, level view |
| `slop tap STORE board contract NAME [--json]` | CLI | the same on the command line |
| `ws.contract(name)` | page agent | the same in the page |
| `types/TYPE.boards.NAME` | document | a board's published declaration |
| `fields TYPE` | CLI | answers for a declared type with no events |
| ingest answer `warnings` | actor | mismatches between events and declarations |

## 8. File reference

| File | Role in this ticket |
|---|---|
| `apps/tap/verbs/lib/dsl.js` | `tap.type`, `dash().doc`, node docs, `build()` (`ir.types`, warnings), `create(env)` (`env.typeDecl`) |
| `apps/tap/verbs/lib/core.js` | expression nodes, `events()`, `reads()`, new `docOf`, `fieldUse`, `typeDecl`, `inferFields`, `storeRows` |
| `apps/tap/verbs/lib/contract.js` | new: the contract object and markdown |
| `apps/tap/actor.js` | `types()`, `typeDoc()`, `describe`, `ingest()`, `http`; new reactor, `setup`, `contract` action and route |
| `apps/tap/verbs/board.js` | `check`, `save`, `inspect`; new `contract` verb; printed warnings |
| `apps/tap/verbs/index.js` | `fields`, `types`, `status`, `endpoint` (`ROUTES`), `push`, `batch` |
| `apps/tap/js/app.js` | `boardHead()`, `drawer()`, `panes.*`, `evalDocs()`, the `types/` snapshot |
| `apps/tap/js/agent.js` | `ws.types`, `ws.describe`, the prompt; new `ws.contract` |
| `apps/tap/index.html` | loads `verbs/lib/contract.js` |
| `apps/tap/app.json` | document rules (`types` stays `self`) |
| `pkg/doc/applications/04-tap.md` | `slop help tap` |
| `pkg/doc/topics/40-actors.md` | reference: reactors, setup, HTTP routes |
| `pkg/actor/manager.go` | reference: how a route's `{json, text, html, headers}` becomes a response |

## 9. Risks and open questions

- **Who runs board source.** The first version claimed that evaluating board source in the actor "adds no new trust level". It did: handler code (admin) was the only code the actor ran, and board source is written at interact. The code review proved the hole (a board's source deleted the event log) and the design now keeps board source out of the actor (4.4). Board source still runs in the page of whoever opens a board and in the verbs of whoever checks it, with their rights: that is Tap's existing model, and `slop help tap` says to open and check boards from people you trust.
- **Reactors start at activation.** `setup` republishes every board once per app version, so boards saved before the feature are covered; a board saved while the actor is down is processed when it comes back (reactors keep a cursor).
- **Mount policies.** A mount that lists its routes needs the contract route added before HTTP clients can read it. The `endpoint` verb reports this per mount.
- **Two boards disagree.** Each keeps its own declaration in `types/TYPE.boards`; the effective view reports the conflict and `board check` warns; nothing is overwritten.
- **Function docs** (computed in the page) cannot be shown outside the page; the contract marks them.
- **Overrides** can add panels; the contract builds the board with its overrides, so added panels' fields count too.
- **Not in scope**: rejecting events that do not match (ingest only warns), schema versions, and generating declarations from observed data (a later `board declare` could write a starting declaration from `fieldUse` and `inferFields`).
