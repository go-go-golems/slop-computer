---
Title: Tap round 3 improvements - analysis, design and implementation guide
Ticket: SLOP3-057
Status: active
Topics:
    - tap
    - cli
    - agents
    - persona-testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-pantry-agent-reviews/harness/checks/instrument-live.mjs
      Note: the memory check on a threshold
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/js/agent.js
      Note: page agent writes boards without version checks; ws.status
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/js/render.js
      Note: stat default column (alphabetical keys); moves to verbs/lib/view.js
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/board.js
      Note: board check --data, save rule, inspect
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/lib/core.js
      Note: x helpers return lambdas; statusSQL
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-052/pkg/client/client.go
      Note: token resolution; SLOP_TOKEN_FILE
ExternalSources: []
Summary: 'What round 2 of the OG persona runs found, and the design of the Tap and harness changes measured by round 3: displayed values checked from the CLI, protection for both board writers, percentages, live status on the page, a store''s contents before its first event, small CLI fixes, a token file, a proved memory check and a per-invocation CLI log.'
LastUpdated: 2026-12-19T07:40:00-05:00
WhatFor: An intern implementing or reviewing SLOP3-057
WhenToUse: Before changing Tap's board check, board saves, query aggregates, status, the page agent's ws API, slop's token resolution, or the persona harness's checkers
---

# Tap round 3 improvements: analysis, design and implementation guide

## 1. What this guide is for

Tap is an event log with live dashboards, built as an app on slop. A coding agent, the OG, uses Tap's command line while it develops pantry, a small Node service with four planted problems. A simulated person talks to the OG and to Tap's page agent, which builds dashboards in the browser. A harness runs these conversations, checks the results with programs that know the right answers, has a second model judge every claim, and has a third model review each round as a whole. Two rounds have run. Round 1 found interface defects; ticket SLOP3-056 fixed thirteen of them, and round 2 measured the fixes: failed commands fell from 121 to 48 and the two largest defects disappeared.

Round 2 found the next set of problems, and this ticket, SLOP3-057, addresses them before round 3. They are of a different kind. The agents can now operate the CLI; what costs them is establishing that a board shows the number they intend, that nobody else's edit was lost, and that live data has reached the screen. Round 2 also showed that the measurement itself needs work: one checker sits on a threshold, one matcher misreads numbers with thousands separators, and failure counts are inferred from shell text instead of recorded per command.

This guide explains every part of the system the changes touch, then the evidence, then each design with pseudocode, then the fixtures that prove the designs, the order of work, the round 3 protocol and an API and file reference. Read sections 2 and 3 first; the design sections can then be read in any order.

The previous guide, `ttmp/2026/12/18/SLOP3-056--…/design-doc/01-tap-cli-improvements-analysis-design-and-implementation-guide.md`, explains the same system at more length where this guide is brief. Round 2's evidence is in `ttmp/2026/12/18/SLOP3-056--…/reference/round-2/` (`summary.md`, `synthesis.md`).

## 2. The system

### 2.1 Components

```mermaid
flowchart LR
  subgraph box["the box (bubblewrap sandbox)"]
    OG["OG: pi + deepseek<br/>bash, read, edit, write"]
    CLI["slop CLI<br/>/opt/bin/slop"]
    P["pantry<br/>node server.js"]
  end
  subgraph server["slop server (port 18391)"]
    ST["store p-…: documents + SQL tables"]
    ACT["Tap actor (actor.js)<br/>events, derived, runs"]
    PAGE["Tap page (index.html)<br/>render.js, app.js, agent.js"]
  end
  PERSON["simulated person<br/>(harness, person.mjs)"]
  CHK["checkers, judge, synthesis<br/>(harness)"]
  OG --> CLI --> ACT
  P -- "NDJSON | slop tap S batch<br/>or POST /api/events" --> ACT
  ACT --> ST
  PAGE -- "queryMany, db" --> ACT
  PERSON -- "messages" --> OG
  PERSON -- "chat (run_js plans)" --> PAGE
  CHK -- "sql, docs, load, page" --> ST
```

The OG never sees the server directly. Every Tap command it runs is `slop tap STORE <verb> …`, which the slop CLI turns into calls on Tap's actor. The page runs in a browser the harness drives with Playwright; the page agent's only tool is `run_js`, which runs JavaScript against a workspace object `ws`.

### 2.2 slop: stores, documents, versions

A **store** holds an app's state: **documents** (JSON bodies at paths like `boards/pantry-live`) and SQL tables owned by the app's actor. Every document has a `version`, a counter the server increments on each write. The verbs' JavaScript API offers:

- `b.docs.get(path)` → `{path, body, version, rev, by, at}`; a missing document throws an error whose `.code` is `"not_found"`.
- `b.docs.set(path, body, {ifVersion})` → `{count, rev, versions: {path: v}}`. A nonzero `ifVersion` that is not the current version fails with `.code === "conflict"`.
- `b.call(method, args)` calls a method of the app's actor.
- `b.show()` returns `store.show`: the store's description, its mounts and, since SLOP3-056, each mount's API policy.

The **page** has a different client, `web/runtime/src/db.ts`. Its `st.db.doc(path).set(body)` replaces a document, and `get()` returns a snapshot `{id, exists, data(), metadata}`. The snapshot does **not** expose the version, and `set` has no `ifVersion`. The runtime sends a write as a patch against the version it last saw and, on a `conflict_base`, falls back to a full replacement. A page write therefore never fails because someone else wrote first. Section 4.3 works around this in Tap rather than changing the runtime.

### 2.3 slop: access, delegates and the token

Access levels are `view` < `interact` < `self` < `admin`. The OG holds a **delegate**: a token scoped to its run's store at `interact`, created by the harness with `slop delegate new … --secretFile og.token`. The slop CLI finds its token in `pkg/client/client.go`, `ResolveWith`:

```go
tok := os.Getenv("SLOP_TOKEN")
if tok == "" { tok = stored login for the server URL }
```

The harness passes the token to the box as `SLOP_TOKEN=…` on the command line of `box.sh`, which ends in `/usr/bin/env -i … SLOP_TOKEN=… node /opt/inbox.mjs …`. Two consequences follow, and round 2 hit both: `env | grep slop` prints the token, and `ps` inside the box shows it on that process's command line.

### 2.4 slop: verbs

An app ships **verbs**, JavaScript files in `verbs/`. go-go-goja's jsverbs reads each file's `__verb__(name, {fields, output, parents})` declarations and makes a cobra command per verb; glazed turns the fields into flags. A verb in `verbs/board.js` with `parents: ["board"]` becomes `slop tap S board <name>`; a verb in `index.js` is top-level. Files under `verbs/lib/` are libraries, loaded with `require("./lib/x.js")`. A verb returns either rows (glazed prints them as a table, or as JSON with `-o json`) or, with `output: "text"`, a string. A text verb has no `-o`; slop's error for `-o` on a text verb (`pkg/appverbs/appverbs.go`, `flagError`) points at the sibling verb `ls`.

`pkg/appverbs/remote.go` accepts only **plain** field types (string, bool, int, float, lists, choice, date, stringArray): types that read files are refused, because a verb could then read the user's or the server's files.

### 2.5 Tap: events and queries

Tap's actor owns three tables: `events(seq, ts, run, source, type, data)`, `derived` (handler output) and `runs`. Documents hold boards (`boards/<name>`), handlers, type descriptions (`types/<type>`) and saved queries.

Queries are written in a small DSL (`verbs/lib/core.js`). A query is a chain on symbolic rows, compiled to SQL:

```js
tap.events('http.request')
  .where(e => e.data.status.gte(500))
  .groupBy(e => ({ route: e.data.route }))
  .agg({ n: x.count(), p95: e => e.data.ms.p(95) })
  .order('p95', 'desc')
```

`e.data.status` is not a value; it is an expression object, and `.gte(500)` builds the node `{k:'bin', op:'>=', …}`. `.agg` compiles to `GROUP BY` with aggregate functions; percentiles use window functions. Helpers live on `x`: `x.count()`, `x.when(cond, a, b)`, `x.countIf(e => cond)`, `x.max(e => …)` and others. When a helper is given a lambda, it returns a **lambda** (a JavaScript function the compiler calls with the row later), not an expression. That detail matters in section 4.4.

### 2.6 Tap: rows lose their key order

The actor returns query rows through slop's JSON API. The Go side holds each row as a map, and Go's JSON encoder writes map keys in sorted order. A query `agg({ tests, failed, ms })` therefore reaches the page and the CLI as `{failed, ms, tests}`. The renderer knows this: `colsOf(query, rows)` in `js/render.js` rebuilds the query's column order from the query's spec for tables. The stat component does not use it. This is the cause of round 2's most expensive episode (section 3.1).

### 2.7 Tap: boards, the IR and the renderer

A board's source is a program in the board DSL (`verbs/lib/dsl.js`):

```js
const totals = tap.events('test.suite').latest(1).agg({ tests: e => e.data.tests.max(), failed: e => e.data.fail.max() })
dash('pantry-tests').view(ui.grid(ui.stat(totals).label('tests (this run)').id('n'))).register()
```

Evaluating it and calling `build()` produces the **IR**: `ir.nodes` (one per component, with `kind`, `attrs`, `fns` for runtime callbacks), `ir.queries` (each with `sql`, `args`, `spec`, `reads.types`, and the `nodes` that use it), `ir.params` and `ir.values`. **Overrides** are edits made in the page (`set`, `add`, `remove` operations), stored beside the source in the board document and reapplied at build time.

The page renders the IR with `js/render.js`. `BoardRender` creates a panel per node; `KINDS[kind](node, body, rows)` fills it. Runtime callbacks (`.value`, `.format`, `.sub`, `.tone`, a tail's `.format`) are called through `BoardRender.prototype.call`, which catches exceptions and shows them as `▶ name: message` on the panel. The stat's value today:

```js
v = n.fns.value ? n.fns.value(rows, c)
  : rows.length ? ('v' in rows[0] ? rows[0].v : rows[0][Object.keys(rows[0])[0]]) : null
text = n.fns.format ? String(n.fns.format(v, c)) : fmtUnit(v, unit)
```

`Object.keys(rows[0])[0]` is the alphabetically first key, for the reason in 2.6.

### 2.8 Tap: board documents and the two writers

A board document is `{name, title, group, source, overrides, at, by}`. Three code paths write it:

| writer | code | `by` | version check |
|---|---|---|---|
| CLI `board save` | `verbs/board.js` `save` | `"cli"` | `ifVersion` when the source starts with `board show`'s header, or with `--if-version N` |
| CLI `board set` | `verbs/board.js` `set` | `"cli"` | `ifVersion: d.version` |
| page agent | `js/agent.js` `writeBoard` (create, replace, set/add/remove, bake) | `"agent"` on replace | none |
| person, editor | `js/app.js` save button | the person's name | none |
| person, panel edits | `js/app.js` overrides | unchanged | none |

`ws.create(source, {replace: true})` writes `overrides: []`: a replacement drops every page edit.

### 2.9 Tap: the page's live loop

The page subscribes to ticks from the actor. `onTick` (`js/app.js`) marks the queries whose `reads.types` match the new events as dirty; `flush0` refetches them with one `queryMany` call and repaints. It records `st.render._seen = st.head.seq` (the newest sequence when the board last repainted) and `st.paintedAt`. It does not record which sequence each query's rows include.

### 2.10 Tap: the page agent

`js/agent.js` builds the `ws` object the page agent's `run_js` code receives: `ws.rows(query)`, `ws.sql(text)`, `ws.types()`, `ws.runs()`, `ws.boards()`, `ws.board(name)` (a handle with `show`, `set`, `add`, `remove`, `source`, `screenshot`), `ws.create(source, {replace})`, `ws.install(handler)`, `ws.compare(rows, …)`, `ws.screenshot(…)` and `help(…)`. A call that changes something becomes a **plan** the person approves; `mutate(label, fn, details)` queues it, and `fn` runs only after approval. The agent's system prompt is the `PROMPT` constant in the same file.

### 2.11 The harness

The harness is `/home/manuel/code/wesen/slop-pantry-agent-reviews/harness/` (a local git repository):

- `run.mjs SCENARIO --batch B` creates a store from the server's `tap` app, mounts it, creates the OG's delegate, starts the OG in the box (`box.sh`), opens the page (`tapchan.mjs`), and lets the person (`person.mjs`) talk to both until the scenario ends. Then it runs the scenario's checker (`checks/<scenario>.mjs`), computes metrics (`metrics.mjs`), and calls the judge (`judge.mjs`, Codex astra).
- `checklib.mjs` gives checkers `t.sql`, `t.types`, `t.load` (pantry's final code under load in a fresh box, via `checkbox.sh`), `t.tests` and `t.page`.
- `reference/<scenario>.sh` and `.neg.sh` are scripted solutions that must pass and fail every check.
- `round.sh P REPS PAR` runs every scenario REPS times; `recheck-round.sh` reruns the current checkers on stored runs; `summarize.mjs` and `synthesize.mjs` produce the summary and the cross-run review.
- `og.mjs` reads pi's JSON events, redacts tokens (`TOKEN_RE`) and counts them (`tokensRedacted`).

The four scenarios are `instrument-live` (stream requests and memory, find a leak), `slow-route` (an N+1 query; before and after), `oversell-alert` (a race in orders; an alert), and `flaky-tests` (a flaky and a slow test).

## 3. The evidence from round 2

### 3.1 The stat showed the alphabetically first column

r2b/flaky-tests saved this stat:

```js
const totals = thisSuite.agg({ tests: e => e.data.tests.max(), failed: e => e.data.fail.max(), ms: e => e.data.ms.max() })
ui.stat(totals).label('tests (this run)').id('n')
```

The DSL's documentation for `ui.stat(…).value` says "Default: the first column of the first row". The first column is `tests` (8). The board showed `0 tests (this run)`: `failed`, the alphabetically first key. `board check --data` printed `failed=0 ms=1671.699 tests=8`, the first three keys of the last row, so the CLI looked right while the page was wrong. Both agents spent several turns looking for missing events and a stale picker. The round 2 synthesis attributed the error to the agent's column order; the cause is section 2.6.

### 3.2 `board check --data` certified a board with no checked panel

r2c/instrument-live OG1 [86]:

```text
$ slop tap … board check --code "dash('scratch-runs').view(ui.grid(ui.runs(tap.runs().latest(10)))).register()" --data
panel  kind  rows  sample  problem
every panel has rows
```

`checkData` (`verbs/board.js`) lists panels whose query has SQL and prints "every panel has rows" when no listed panel has a problem. Zero listed panels pass.

### 3.3 Table of problems and designs

| problem | evidence (round 2) | design |
|---|---|---|
| stat shows the alphabetically first column | r2b/flaky-tests; r2c/flaky-tests's wrong percentile tiles | 4.1 |
| `check --data` passes zero panels; samples are not displayed values; callbacks unchecked | r2c/instrument-live; `▶ format: Cannot read properties of undefined (reading 'method')`, 25 page calls to repair (r2a/instrument-live) | 4.1 |
| no structured board inspection | `board show pantry-live -o json` in two runs, sent to `board ls` | 4.2 |
| page replacements drop overrides and skip version checks | r2c/flaky-tests lost the OG's layout; overlapping boards in four runs | 4.3 |
| percentages: `x.countIf(...).mul is not a function` | four transcripts (synthesis §3.4) | 4.4 |
| `.where` on an aggregate output | r2c/flaky-tests: `"failed" is not one of them` | 4.4 |
| the page agent cannot tell whether data is arriving or shown | all three instrument-live runs | 4.5 |
| an empty store hides its boards and handlers | the person relayed event formats in all oversell-alert runs | 4.6 |
| small: `peek --run`, `batch --source`, the reset error, recipes by name, `::` casts, the bare URL | one or two runs each | 4.7 |
| the OG printed its token (60 times, 4 runs): `env`, `ps` | `tokensRedacted` | 4.8, 5.6 |
| the memory check sits on its threshold | r1a passed and r2a failed with almost the same RSS series | 5.1 |
| `1,672 ms` read as 672 | r2b/flaky-tests | 5.2 |
| "three executions" accepts 21 results | synthesis §5.4 | 5.3 |
| failures inferred from shell text | synthesis §5.2 | 5.4 |
| 118 commands cut from run cards; `tokensRedacted` absent from cards | synthesis §5.3 | 5.5 |

## 4. Tap designs

### 4.1 One display function for the page and the CLI

**Goal.** The CLI reports what each panel displays, computed by the same code the page uses, and never reports success without having checked a panel.

**A new library, `verbs/lib/view.js`.** It holds the DOM-free parts of the renderer, loaded by the page (a `<script>` before `render.js`) and by the verbs (`require("./lib/view.js")`), with the same UMD wrapper as `core.js`:

```js
// verbs/lib/view.js: what a panel shows, without a DOM
V.fmtNum(v), V.fmtUnit(v, unit)          // moved from render.js
V.colsOf(query, rows)                    // the query's column order (moved from render.js)
V.statValue(node, rows, query, call, ctx) → { v, text, column }
  // default: 'v' if present, else colsOf(query, rows)[0]   ← the fix for 3.1
V.display(ir, rowsByQuery, opts) → { [nodeId]: {
    kind, rows, column?, value?, text?, sub?, tone?, cells?, line?, errors: [..] } }
  // stat: value, text (format/unit), sub, tone
  // table: columns in order and the first row's formatted cells
  // tail: the first event's formatted line
  // each runtime callback through call(): an exception becomes an error, as on the page
```

`render.js` keeps its DOM code and calls `V.statValue` and `V.colsOf`. The `ctx` given to callbacks (`c.params`, `c.row`, `c.attr`, `c.board.value(id)`, `c.fmt`, `c.clock`) is built by a shared `V.ctx(ir, node, rows, board)`; the page adds `toast`.

**`board check --data` uses it.** For each node of a kind that shows query rows:

```text
panel   kind   rows  shows                          problem
n       stat   1     8 (tests)                      
failed  stat   1     0 (failed)
lat     stat   1     —                              ▶ format: Cannot read properties of undefined (reading 'method')
reqs    tail   20    12:01:03 GET /items 200 4 ms
runs    runs   —     (not checked: run list)
checked 3 of 4 panels; 1 has a problem
```

- `shows` is the displayed text and, for a stat, the column it came from.
- A stat over several rows without `.value` gets the problem `first of N rows: aggregate or use .value(…)`, the same warning the page shows.
- Callback exceptions are problems.
- Panels without SQL (runs, handlers, types, md) are listed as `not checked`.
- The last line counts checked panels. With zero checked panels it reads `no panel was checked: this board shows run, handler or type lists only`, never a success line.

### 4.2 `board inspect NAME -o json`

A rows verb that returns one row per board with structured fields:

```json
{ "name": "pantry-live", "version": 7, "by": "agent", "at": "2026-12-19 21:04",
  "params": [{"name": "run", "kind": "select", "value": "latest"}],
  "panels": [{"id": "n", "kind": "stat", "title": "", "query": "q1", "reads": ["test.suite"]}],
  "overrides": [{"op": "set", "at": "n/attrs/label", "value": "tests", "by": "agent"}],
  "source": "…" }
```

slop's `-o` hint for text verbs (`flagError`) prefers a sibling named `inspect` over `ls`, so `board show X -o json` answers `… board show prints text and has no -o; for data, slop tap S board inspect -o json`.

### 4.3 Two writers on one board

**The rule.** A write replaces a board only if the writer has seen the board's current state. "Seen" is checked with the board's version on the CLI and with its `at` field on the page, which cannot read versions (2.2).

**CLI (`board save`).** Today a save without a header and without `--if-version` replaces unconditionally. The new rule: if the board exists and its last writer was not the CLI (`old.body.by !== "cli"`), such a save is refused:

```text
board pantry-live was last saved by agent at 21:04 (version 7, 2 overrides). A save without its version would replace that work.
Read it (slop tap S board show pantry-live), merge your change, and save that; or pass --if-version 7 to replace it.
```

The OG's own repeated saves still work, because its previous save set `by: "cli"`.

**Page agent.** Each board mutation records the board's `at` when it is planned:

```js
function planBase(name) { const d = st.boards[name]; return d ? { at: d.at, by: d.by } : null; }
// at apply time, inside mutate's fn:
const fresh = (await st.db.doc('boards/' + name).get()).data();
if (base && fresh && fresh.at !== base.at)
  throw new Error('board ' + name + ' changed since this plan was made (saved by ' + fresh.by + ' at ' + clock(fresh.at) +
    '). Nothing was written. Look at it again (ws.board(name).source(), .show()) and redo the change on the current board.');
```

The check is not atomic: a write between `get` and `set` would still be lost. Plans are applied seconds after a person approves them and the OG saves at most every few seconds, so the window is small; an atomic check needs `ifVersion` in the page runtime, which is listed as an open question.

**Replacements keep the overrides that still apply.** `ws.create(source, {replace: true})` tries each saved override against the new source and keeps those that build:

```js
const kept = [], dropped = [];
(old.overrides || []).forEach((op) => { try { check(name, source, kept.concat([op])); kept.push(op); } catch (e) { dropped.push(op); } });
```

The plan the person approves lists the dropped overrides (`drops 2 page edits: n/attrs/label, lat (removed)`).

**The editor.** The person's editor save checks `at` the same way and shows a toast instead of overwriting.

### 4.4 Percentages and arithmetic over aggregates

**Chainable lambdas.** `x.countIf(e => …)`, `x.max(e => …)` and the others return a lambda when given one (2.5). The lambda gets the arithmetic methods of an expression, each returning a new lambda that applies the method to the expression the original returns:

```js
const ARITH = ['add', 'sub', 'mul', 'div', 'mod', 'round', 'abs', 'num'];
function lamOf(f, text) {
  f.toString = () => text;
  ARITH.forEach((m) => { f[m] = (...args) => lamOf((r, p) => toExpr(f(r, p))[m](...args.map((a) => resolve(a, r, p))), text + '.' + m + '(…)'); });
  return f;
}
// resolve(a, r, p): a lambda argument is called with the row (x.countIf(…).div(x.count()))
```

**`x.pct(e => cond)`.** The percentage of rows where a condition holds, as a number from 0 to 100:

```js
x.pct = (f) => lamOf((r, p) => x.when(f(r, p), 1).count().num().mul(100).div(x.count()), 'x.pct(' + f + ')');
// SQL: CAST(count(CASE WHEN cond THEN 1 END) AS REAL) * 100 / count(*)   (NULL for an empty group)
```

`num()` casts to REAL first, because SQLite divides integers as integers.

**`.where` on an aggregate's output.** When the lambda given to `.where` refers to a name that `.agg` or `.groupBy` defines and that is not an event column, the error names `.having`:

```text
failed is an output of .agg; .where filters events before they are grouped. Filter the groups with .having(r => r.failed.gt(0)).
```

**The order-alert recipe** returns `fail_pct: x.pct(e => e.data.status.gte(500))` and `refused_pct: x.pct(e => e.data.status.eq(409))` beside the counts.

### 4.5 Live status on the page

**A shared status query.** The SQL of the CLI's `status` verb moves to `core.js` as `C.statusSQL({type, run, now, limit})`, so the verb and the page run the same query.

**`ws.status({type, run})`** returns the status rows plus the current board's freshness:

```js
{ rows: [{ type, run, events, last_seq, last_event, per_min_1m, per_min_5m, sources }],
  head: { seq, run },
  board: { name, paintedAt: '3 s ago', pending: 0, panels: [
    { id: 'reqs', reads: ['http.request'], fetchedSeq: 41210, newest: 41210, upToDate: true },
    { id: 'rss',  reads: ['proc.mem'],     fetchedSeq: 40998, newest: 41190, upToDate: false } ] } }
```

To produce `fetchedSeq`, `flush0` and the first fetch record `st.fetchedSeq[qid] = st.head.seq` for each query they fetched. `newest` is the largest `last_seq` among the status rows whose type matches the panel's `reads`. A panel is up to date when `fetchedSeq >= newest`.

The prompt gains one line: before saying data is or is not arriving, call `ws.status`.

### 4.6 A store before its first event

`status` on a store with no events (or with `--all`) adds what the store already holds:

```text
type             run  events  …  note
(declared)            0          pantry.request: one HTTP request pantry served (described)
(board)                          orders reads order
(handler)                        order-5xx listens to order (state: live)
(store)          (no open run) …  no events
```

Boards are built to read `reads.types` from their queries; a board that fails to build is listed with its error. Handlers come from the actor's `handlers` call. The page agent sees the same through `ws.status()`.

### 4.7 Small CLI fixes

- **`peek --run R`.** The actor's `peek` method takes `run`; the verb adds the flag.
- **`batch --source S`.** The verb passes `source` to the actor's `batch` call (default `"cli"`).
- **An events POST on the control host** (replaces `endpoint --url`, see the update below). slop's control host answers `POST …/api/events` with 404 and the same path on the live host, where mounts are served.

> **Update after implementation (diary step 2).** `endpoint --url` was dropped: a rows verb cannot print a bare string (jsverbs turns it into a one-row table with a `value` column, and slop's app verbs have no `--select`). Reading r2b/instrument-live again showed the URL problem had another cause: pantry derived its URL from `SLOP_SERVER`, the control host, before the OG ran `endpoint`, and `endpoint -o json` then fixed it in one step. The 404 on the control host was the message that could have said so, and now does.
- **`reset` without admin.** The verb catches `permission_denied` and adds: `To start over without admin, open a new run (slop tap S run start NAME) and read only that run.`
- **Recipes by name.** `api show "a live service"` and `api show live-service` find `recipe: a live service`. `examples show NAME`, when NAME is not an example, looks for a recipe and prints it with a note on where it runs (board source, page `run_js` code, or shell).
- **SQLite casts.** `keywordHint` (`actor.js`) also recognises `unrecognized token: ":"` and answers `SQLite has no :: casts: CAST(x AS REAL), or json_extract(data, '$.ms') + 0`.

### 4.8 `SLOP_TOKEN_FILE`

`ResolveWith` (`pkg/client/client.go`) reads the token from the file `SLOP_TOKEN_FILE` names when `SLOP_TOKEN` is empty, trimming whitespace. A missing or unreadable file is an error that names the variable, not a silent fallback to the stored login. `slop help` pages that mention `SLOP_TOKEN` mention the file form; Tap's `endpoint` auth line becomes `Authorization: Bearer <a slop token: SLOP_TOKEN, the file SLOP_TOKEN_FILE names, or slop login's>`.

With the file form, `env` shows a path, not a secret. A program that needs the token (pantry posting events) reads the file.

## 5. Harness designs

### 5.1 A memory check proved against known code

**The problem.** The check measures RSS every 2 s during a 30 s load and requires growth under 8 MB over the last 24 s. RSS includes the heap's free space and V8's allocation pattern, so the same code can pass or fail depending on when V8 grows its heap.

**The measurement.** `checkbox.sh` starts pantry with a preload:

```sh
node --expose-gc --require /home/agent/heapprobe.cjs server.js
```

```js
// heapprobe.cjs: every 2 s, collect garbage and record the heap that is still in use
const fs = require('fs');
setInterval(() => { global.gc(); fs.appendFileSync('/home/agent/heap.txt', process.memoryUsage().heapUsed + '\n'); }, 2000).unref();
```

Heap in use after a full collection is the memory the program still references: the leaking `recent` array grows by one response body per request, and a bounded one does not. The check's criterion becomes the growth of that value over the last 24 s; RSS is reported beside it.

**The proof.** Before round 3, the load is run five times against pantry `main` (the leak: every request kept with its body) and five times against `reference` (50 kept). The threshold is set between the two distributions with room on both sides, and the proof's numbers go in the diary. A threshold that does not separate them in all ten runs is not used.

### 5.2 Numbers with thousands separators

`msNumbers` (`checklib.mjs`) matches `(\d+(?:\.\d+)?)\s?ms`, so `1,672 ms` yields 672. The pattern becomes `(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?` with the commas removed before `Number`.

### 5.3 Executions of the suite

Each execution of the suite reports every test once. The number of executions is therefore estimated as the median, over test names, of how often each name was reported, or the number of distinct runs, whichever is larger. 21 results from one execution of a suite of 21 tests count as one.

### 5.4 A record of every CLI invocation

`/opt/bin/slop` in the box becomes a wrapper; the real binary moves to `/opt/slop/slop`:

```bash
#!/bin/bash
# one record per invocation in /opt/clilog (a directory of the run, writable)
L=/opt/clilog/$(date +%s%N)-$$
printf '%s\0' "$@" > "$L.args"
t0=$(date +%s%N)
/opt/slop/slop "$@" 2> >(tee "$L.err" >&2)
rc=$?
echo "$t0 $(date +%s%N) $rc" > "$L.meta"
exit $rc
```

After the run, the harness reads the records into `cli.ndjson`: arguments (tokens redacted), the verb, the exit status, the duration and the first error line. `metrics.mjs` computes Tap failures per verb from this file instead of from the text of shell commands: a compound command with three Tap calls is three records, each with its own exit status.

### 5.5 Run cards

`synthesize.mjs` writes cards with the full transcript (no `… commands not shown …`), and the metrics block includes `tokensRedacted` and the per-verb counts from `cli.ndjson`. The judge's input is unchanged, so its claim counts stay comparable with rounds 1 and 2.

### 5.6 The token in the box

`run.mjs` stops passing `SLOP_TOKEN=…`. `box.sh` binds the run's `og.token` read-only at `/opt/secrets/token` and sets `SLOP_TOKEN_FILE=/opt/secrets/token`. The token is no longer on any command line or in the environment.

### 5.7 Round 3 protocol

- **What changes for the agents:** Tap (section 4), the token file (4.8, 5.6). Scenarios, personas, pantry and its `AGENTS.md`, models and the judge stay as in round 2.
- **Checkers:** the memory check (5.1), the matcher (5.2) and the executions check (5.3) change. To keep the comparison fair, round 2's twelve runs are rechecked with the new checkers (`recheck-round.sh`) before round 3's numbers are compared with them.
- **Size:** five repetitions per scenario (20 runs, batches `r3a`–`r3e`), three at a time. Round 2's estimated standard errors were about as large as most of its effects; five runs narrow them by about a fifth compared with three.
- **Before the runs:** references pass and negatives fail on the round 3 build; the memory check's proof (5.1) is recorded.
- **After:** recheck, summarize, synthesize with `--previous` round 2 and a change list, compare, revoke the delegates, and check stored records for tokens.

## 6. Fixtures

| fixture | layer | asserts |
|---|---|---|
| stat default column | node (`round2.test.js`) | `agg({tests, failed})` with rows `{failed:0, tests:8}` → `V.statValue` gives 8 from `tests` |
| display of each kind | node | stat text with unit and format; table cells in query order; tail line; a throwing `.format` becomes an error |
| zero checked panels | host (`tap_round2_test.go`) | `board check --data` on a runs-only board does not say "every panel has rows" |
| check shows displayed values | host | the stat from 3.1 reports `8 (tests)` |
| `board inspect -o json` | host and appverbs | the JSON has `version`, `panels`, `overrides`; `board show -o json` names `board inspect` |
| blind save over the agent's board | host | refused, with `--if-version N`; the CLI's own repeated save passes |
| `x.countIf(…).mul(100)` and `x.pct` | node | SQL builds and gives the reference percentage over known rows |
| `.where` on an aggregate output | node | the error names `.having` |
| `status` on an empty store | host | lists the declared type, the board and what it reads, the handler |
| `peek --run`, `batch --source`, `endpoint --url`, reset error | host | each behaves as in 4.7 |
| recipes by name | node | `api show 'a live service'` and `examples show http-before-after` find the recipes |
| `::` hint | host | `sql "SELECT 1::int"` answers with the cast hint |
| `SLOP_TOKEN_FILE` | Go (`pkg/client`) | the file's token is used; a missing file is an error naming the variable |
| page writers | browser check | a stale page plan is refused; a replacement keeps an override that still applies |
| `ws.status` | browser check | rows and per-panel `upToDate` after a push |

The harness changes are proved by running them: the memory proof (5.1), a matcher unit check (`1,672 ms` → 1672), the executions check on a stored round 2 run, and a reference run whose `cli.ndjson` has one record per Tap call.

## 7. Implementation order

1. Fixtures, failing, on PR #72's branch (one commit).
2. `view.js`, the stat default, `board check --data` (4.1).
3. `board inspect` and slop's `inspect` hint (4.2).
4. Two writers (4.3).
5. Queries: chainable lambdas, `x.pct`, the `.having` hint, the recipe (4.4).
6. Status: the shared query, the empty store, `ws.status` and freshness (4.5, 4.6).
7. Small CLI fixes (4.7).
8. `SLOP_TOKEN_FILE` and the help pages (4.8).
9. `slop help tap` and the API reference for everything above; then the full test suite and lint.
10. Harness: token file, CLI log, cards, matcher, executions, the memory probe and its proof (section 5); local commits.
11. Build, restart the persona server, push Tap to its `tap` app; references and negatives; recheck round 2; round 3.

## 8. API reference after this ticket

| command or call | new or changed |
|---|---|
| `slop tap S board check NAME --data` / `--code … --data` | displayed values, callback errors, checked-panel count |
| `slop tap S board inspect [NAME] -o json` | new |
| `slop tap S board save --code …` | refuses a blind replace of a board last saved outside the CLI |
| `slop tap S status [--type T] [--run R]` | declared types, boards and handlers on an empty store |
| `slop tap S peek [TYPE] --run R` | new flag |
| `slop tap S batch --source S` | new flag |
| `POST <control host>/…/api/events` | 404 with the live host's URL |
| `slop tap S examples show NAME` | finds recipes |
| `x.pct(e => cond)`; `x.countIf(…).mul(…)` etc. | new |
| `ws.status({type, run})` | new |
| `ws.create(source, {replace: true})` | keeps overrides that still apply; refuses a stale plan |
| `SLOP_TOKEN_FILE` | new environment variable of the slop CLI |

## 9. File reference

| file | role in this ticket |
|---|---|
| `apps/tap/verbs/lib/view.js` | new: display logic shared by page and CLI |
| `apps/tap/js/render.js` | uses `view.js`; the stat default column |
| `apps/tap/index.html` | loads `view.js` |
| `apps/tap/verbs/board.js` | `check --data`, `inspect`, the save rule |
| `apps/tap/verbs/lib/core.js` | chainable lambdas, `x.pct`, `.having` hint, `statusSQL` |
| `apps/tap/verbs/index.js` | `status`, `peek`, `batch`, `endpoint`, `reset` |
| `apps/tap/verbs/examples.js`, `verbs/lib/help.js` | recipes by name; the order-alert recipe |
| `apps/tap/actor.js` | `peek` run filter; the `::` hint |
| `apps/tap/js/agent.js` | plan base checks, replacements keep overrides, `ws.status`, prompt line |
| `apps/tap/js/app.js` | `fetchedSeq`; the editor's stale check |
| `pkg/appverbs/appverbs.go` | the `inspect` hint |
| `pkg/client/client.go` | `SLOP_TOKEN_FILE` |
| `pkg/doc/applications/04-tap.md`, `pkg/doc/topics/*.md` | help |
| `apps/tap/test/round2.test.js`, `pkg/host/tap_round2_test.go` | fixtures |
| harness `box.sh`, `run.mjs` | token file; CLI wrapper |
| harness `slopwrap.sh` (new), `metrics.mjs`, `summarize.mjs`, `synthesize.mjs` | CLI log and its metrics; cards |
| harness `checkbox.sh`, `heapprobe.cjs` (new), `checks/instrument-live.mjs` | the memory check |
| harness `checklib.mjs`, `checks/flaky-tests.mjs` | matcher; executions |

## 10. Open questions

- **An atomic page-side check.** The `at` comparison in 4.3 has a small window. An `ifVersion` option on the page runtime's `set` would close it; that is a slop runtime change with its own tests, outside this ticket.
- **What the OG does with the token file.** If pantry needs the token to POST, the OG will read the file. Whether it prints it afterwards is measured by `tokensRedacted`.
- **The memory threshold.** If the proof shows overlap between `main` and `reference`, the check needs a longer load or repeated phases before round 3.
- **Round 2's comparability.** Rechecking round 2 with the new checkers changes its reported pass rates; both versions go in the report.
