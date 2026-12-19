---
Title: "Tap: an event bus and dashboard workbench for agent telemetry"
Slug: "tap"
Short: "Deploy apps/tap, push events (any JSON) from a CLI or an HTTP endpoint, query them with a small JavaScript DSL, derive state with handlers, and build live boards by hand or with the in-page agent."
Topics:
- apps
- agent
- verbs
- actors
- dashboards
Commands:
- store
- push
- mount
- policy
- tap
Flags:
- api
- code
- run
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: Application
---
Tap (`apps/tap`) collects events from a program (a coding agent instrumenting
a kernel under QEMU, a test runner, a build) and shows them on live boards.
An event is a **type** (`mm.fault`, `boot.stage`) and a **JSON object**; Tap
stores it with a sequence number, a time and a **run** (a boot, a session).
Everything else is derived from that log and can be rebuilt from it:

- **queries** read the log (or a handler's rows) and compile to read-only SQL;
- **handlers** fold events into keyed rows, or pair start/end events into
  spans, as events arrive; a new version replays the log;
- **boards** are JavaScript: `dash(name)` with params, components and queries.
  They live in the store's db and are drawn by the page, which redraws a
  panel when an event it reads arrives;
- **the agent** (the ✦ Agent button) builds and changes boards, queries and
  handlers through one tool, `run_js`.

Each Tap store is one log. Make one per project or machine.

## Set up

```bash
slop store new tap && slop push apps/tap --store tap
slop mount set apps.example.com /tap tap \
  --api '{"prefix":"/api","routes":["POST /api/events","GET /api/head","GET /api/boards/:name/contract"],"middleware":[{"name":"apiToken","config":{"required":true}}],"maxBodyBytes":8388608}'
slop policy set tap sample @member on      # the in-page agent, for members
slop tap tap demo seed                     # optional: five boots of demo data
slop tap tap examples install --all        # optional: 17 example boards, 6 handlers
```

`slop tap <store> …` are Tap's verbs (`slop tap tap --help`). Without
`"prefix":"/api"`, the whole mount, page included, asks for a bearer token.
The routes list all three of Tap's routes. slop refuses to run an actor with a
route that no serving mount allows: a mount whose API leaves one out leaves the
actor broken (`slop app status tap` says which route is in no allowlist), and
every call then answers `no route`. Upgrading a Tap from before board
contracts (which added `GET /api/boards/:name/contract`): add the route to the
mount's API with `slop mount set` first, then push the app.

## Push events

From the command line (the store's owner, or anyone with `interact`):

```bash
slop tap tap run start boot-20 --title "mm_init patch"     # new events land in this run
slop tap tap push mm.fault --set cpu=2 --set lat_us=140 --set comm=bash
slop tap tap push boot.stage --data '{"stage":"initcalls","phase":"start"}'
slop tap tap push og.note --set "text=switched to a join, 40x faster" --set step=3   # one key=value per --set; commas stay
slop tap tap batch < events.ndjson                        # one {"type","data","ts"?,"run"?} per line (--source S: who sent them)
tail -f trace.ndjson | slop tap tap batch                 # read as it comes: stored every 250 ms or 1,000 events
slop tap tap batch --json '[{"type":"irq","data":{"irq":11,"cpu":0,"us":4}}]'   # inline
slop tap tap run end
```

Over HTTP, from a program that cannot run the CLI (a QEMU plugin, a script in
the guest, a service), with a token from `slop login` or `slop token new`.
`slop tap <store> endpoint` prints the URL of each mount of the store, whether
its API takes `POST /api/events`, and how to authenticate (never the token):

```bash
curl -s -X POST https://apps.example.com/tap/api/events \
  -H "Authorization: Bearer $(cat "$SLOP_TOKEN_FILE")" -H 'Content-Type: application/x-ndjson' \
  --data-binary @events.ndjson           # one {"type","data","ts"?,"run"?} per line
```

The token is the one the CLI uses: `$SLOP_TOKEN`, or the file `$SLOP_TOKEN_FILE`
names. Read it where it is needed (as above) instead of printing it. The URL is on
the apps (live) host, where mounts are served; a POST to the same path on slop's
own host answers 404 with the right URL.

It answers `201 {"n", "first", "seq"}`, `400` for a malformed line (nothing
is stored), `401` without a token. At most 5,000 events per request and 64
KiB per event. `ts` defaults to now (ms since the epoch), `run` to the open
run.

Look at what arrived:

```bash
slop tap tap types                      # types, counts, rates, inferred fields
slop tap tap fields mm.fault            # one type's fields: type, range, an example
slop tap tap peek mm.fault --limit 5    # the newest (--run R: of one run)
slop tap tap tail --after 1200          # follow: repeat with the last seq
slop tap tap status --type mm.fault     # still arriving? per run: events, newest seq, age, rate, sources
slop tap tap status --all               # also declared types, boards (what they read), handlers
slop tap tap describe mm.fault --summary "A page fault in the guest" \
  --field "lat_us=µs in the handler, from entry to return" --field "kind=minor|major|cow"
```

`describe` writes notes that the page, the agent and `fields` show next to
inferred types. Write them for the types you push: the agent reads them.
`--set`, `--field` and `--param` take one `key=value` per occurrence, split at
the first `=`, so a note keeps its commas; repeat the flag for each field. A
value is a number only when it is a plain decimal (`12`, `-3`, `4.5`);
`true`, `false`, `null` and JSON (`[1,2]`, `{"a":1}`) are parsed too. Anything
else stays text: a commit `68e5503`, a zip code `01234`, an integer too large
for a float, `1e3`. Give a number in another form with `--data`.

## Query

The query language is JavaScript over **symbolic rows**: `e.data.lat_us`
is not a number but a column, so compare with methods, not operators.

```bash
slop tap tap q "events('mm.fault').where(e => e.data.lat_us.gt(500)).latest(10)"
slop tap tap q "events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count(), p95: e => e.data.lat_us.p(95) })" --run boot-19
slop tap tap q "events('mm.fault').bucket('1s').agg({ p95: e => e.data.lat_us.p(95) })" --explain   # the SQL
slop tap tap sql "SELECT type, count(*) AS n FROM events GROUP BY type"                            # read-only
```

| Part | Methods |
| --- | --- |
| source | `events(type or [types] or 'mm.*')`, `derived(view)`, `tap.query(name)` (saved) |
| filter | `.where(e => …)`, `.run(id)`, `.since('2m')` (before the newest event), `.until(…)` |
| shape | `.select(e => ({…}))`, `.groupBy(e => ({…}))`, `.bucket('1s')`, `.agg({…})`, `.order(k, 'desc')`, `.latest(n)`, `.limit(n)`, `.count()` |
| values | `.gt .gte .lt .lte .eq .ne .in .like .glob`, `.add .sub .mul .div`, `.round(n) .abs() .lower()` |
| aggregates | `x.count()`, `x.countIf(cond)`, `x.pct(cond)` (percent of rows, 0-100), `x.countDistinct(v)`, `.avg() .sum() .min() .max()`, `.p(95)` (nearest rank), `.first() .last()`, `.series(bucket, how)`; arithmetic chains on them: `x.countIf(e => …).num().mul(100).div(x.count())`, also beside percentiles in one `.agg`: `{ fail_pct: x.pct(…), p95: e => e.data.ms.p(95), spread: e => e.data.ms.p(95).sub(e.data.ms.p(50)) }` |
| helpers | `x.when(cond, a, b)`, `x.and/or/not`, `x.runStart(e.run)` (to align runs), `x.now()` |

A typo gets a suggestion (`latency is not a method … did you mean lat_us?`),
and comparing with `>` is caught with the method to use instead.

## Handlers

A handler runs in the store's actor on every new event of its types, keeps
one row per key, and may emit new events (alerts, summaries). Installing,
rebuilding, removing and resuming handlers need **admin** on the store; with
`interact`, read their rows, or let the page's agent install one with the
person's approval:

```bash
slop tap tap handler install --code "handler('faults-max').on('mm.fault')
  .key(e => e.run + '/' + e.data.cpu)
  .reduce((s, e) => ({ n: s.n + 1, max: Math.max(s.max, e.data.lat_us) }), { n: 0, max: 0 })"
slop tap tap handler ls                 # state, lag, rows
slop tap tap handler show faults-max    # its where/key/reduce, and what it emitted
slop tap tap handler rows faults-max
slop tap tap q "derived('faults-max').order('max', 'desc')"
```

- Its lambdas run in the actor, not where you wrote them: they cannot see
  your variables. Pass values with `.const({ threshold: 500 })` and read
  `c.const.threshold`. `c.emit(type, data)` pushes an event.
- `.key(e => …)` names a row. Events whose key is null or undefined (an
  event without a run, keyed by `e.run`) count under the key `""`; skip
  events with `.where(…)`.
- `handler.spans(name).start('irq.enter').end('irq.exit').by(e => e.data.irq)`
  pairs events into rows with `start`, `end` and `dur`.
- Install runs the code on recent events first and refuses it with the event
  that failed. A new `.version(n)` replays the whole log into new rows and
  swaps them in when it has caught up; the old rows serve until then. The
  same version with different code is refused (`--keep` continues the old
  rows with the new code). `.retain('15m')` drops older rows.

## Boards

A board is JavaScript: params, queries over them, and a `dash(name)` with a
view. Queries and params are symbolic (⚙ build time); the lambdas given to
`.sub`, `.tone`, `.rule`, `.highlight` run in the page with the rows (▶):

A run picker's `latest` is the newest run that has events, and `previous` the
one before it: a run just opened shows nothing until its first event, so the
board stays on the last run with data and moves to the new one when its first
event arrives. `current` is the open run, events or not.

```js
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })

const faults = tap.events('mm.fault').run(run)
const slow = faults.where((e, p) => e.data.lat_us.gt(p.threshold))
  .select(e => ({ cpu: e.data.cpu, comm: e.data.comm, lat: e.data.lat_us }))
  .order(e => e.data.lat_us, 'desc').limit(20)

dash('faults')
  .title('Faults').group('kernel')
  .params(run, threshold)
  .view(ui.grid(
    ui.stat(faults.count()).label('Faults').id('n'),
    ui.stat(faults.agg({ v: e => e.data.lat_us.p(95) })).label('p95').unit('µs').id('p95')
      .tone((v, c) => v > c.params.threshold ? 'bad' : 'ok'),
    ui.chart.line(faults.bucket('1s').agg({ p95: e => e.data.lat_us.p(95) })).x('t').y('p95').unit('µs')
      .rule(c => c.params.threshold, { label: 'threshold' }).title('p95 per second').id('lat').span(2),
    ui.table(slow).title('Slow faults').unit('lat', 'µs').id('slow').span(2),
  ).cols(2))
  .register()
```

```bash
slop tap tap board check --code "$(cat faults.js)"         # build it: diagnostics, nodes, queries (saves nothing)
slop tap tap board check --code "$(cat faults.js)" --data  # also run each panel's query: rows, what it shows, problems
slop tap tap board save --code "$(cat faults.js)"          # creates the board or replaces its source
slop tap tap board set faults lat.query.since 5m          # an override, kept beside the source
slop tap tap board show faults > faults.js                # its source, starting with its version
slop tap tap board save --code "$(cat faults.js)"          # refused if it changed since that version
slop tap tap board check faults --data                     # the saved board, with its overrides
slop tap tap board inspect faults -o json                  # the board as data: version, panels, what they read, overrides
slop tap tap examples ls && slop tap tap examples show kernel-boot   # 17 boards to start from
slop tap tap examples show kernel-boot --source > board.js           # only the board's source
```

`board save` answers `{saved, created, version, nodes, overrides}` and keeps
the board's overrides (edits made in the page). `board show` starts with a
comment line naming the board's version; saving that text, or passing
`--if-version N`, is refused if the board changed since (someone saved it, or
the page added overrides), with who changed it and when. Read it again, merge,
save. Without a version, a save replaces only a board the command line saved
last: a board the page's agent or the person saved needs its version. The
page's agent checks the same way before it writes, and a replacement there keeps
the page edits that still apply.

A board that builds can still show nothing, or the wrong number: `board check
--data` runs its queries the way the page does and prints what each panel shows,
computed by the page's own code (a stat's text and the column it comes from, a
table's first row, a tail's first line), with problems: a failed query, no rows,
a `.value`/`.format`/`.sub` callback that throws, a stat over several rows, a
stat over a query that returns events (it would show a field of the first event,
such as its `seq`: count them with `.count()`). Its last line counts the panels
it checked; run, handler and type lists are not checked. A stat shows its
query's first column (or `v`), unless `.value` picks; the page shows the same
warnings under the stat.

Recipes for common tasks (a test suite, HTTP before and after, a live service,
an order alert) are in `slop tap tap api show recipes`; `api show live-service`
or `examples show http-before-after` prints one by name.

Components: `ui.stat`, `ui.table`, `ui.tail`, `ui.chart.line/area/bar`,
`ui.timeline`, `ui.heat`, `ui.spark`, `ui.grid/row/stack/section/tabs`,
`ui.each` (a tile per row), `ui.md`, `ui.json`, `ui.handlers`, `ui.runs`,
`ui.types`. The page's **{ } Source** drawer edits a board with completion;
**IR** shows its nodes, queries, edges ("what reruns when mm.fault arrives")
and overrides; ⓘ on a panel shows its docs and SQL.

## Board contracts

A board knows which events it needs; the program that sends them usually does
not. A board's **contract** is one document that says it: what the board
answers, the event types and fields it reads and how (compared with a number,
taken as a percentile, grouped by), what each field means, how to send them,
and whether what arrived so far matches. Hand it to whoever instruments a
program, a coding agent included:

```bash
slop tap tap board contract pantry           # markdown, what to send first
slop tap tap board contract pantry --json    # the same object as JSON
```

The page's **⧉ For agents** button shows it as tables, with **Copy for an
agent** (the markdown), **Copy command** and **Copy URL**. Over HTTP it is
`GET /api/boards/<name>/contract` on the mount (markdown as text/plain;
`?format=json` for JSON), with a bearer token; the mount's API lists that
route (see Set up). The page agent has `await ws.contract(name)`.

Part of a contract is derived and cannot drift: the fields each panel's
queries read, from the board's source, and what the events carried, from the
store. The other part is written in the board's source, next to the queries:

```js
const req = tap.type('pantry.request', {
  doc: 'One per HTTP request pantry serves, sent after the response.',
  run: 'required',                         // the board picks runs: events need one
  fields: {
    route:  { type: 'string', doc: 'Express route pattern, not the URL', example: '/items/:id' },
    ms:     { type: 'number', unit: 'ms', doc: 'time in the handler' },
    status: ['int', 'HTTP status sent'],   // short for { type, doc }
    cache:  'boolean',                     // short for { type }
  },
})
dash('pantry')
  .doc(`Answers: is pantry healthy right now?

Read p95 per route first; errors are 5xx only.`)   // first paragraph: the summary
  .view(ui.stat(tap.events(req).where(e => e.data.status.gte(500)).count()).id('errors'))
  .register()
```

Kinds are `string`, `int`, `number`, `boolean`, `array`, `object` and
`any`; a field also takes `unit`, `example`, `values` (the allowed ones) and
`required`. Dotted names (`'mm.zone'`) declare nested fields. Declarations
shared by several boards go in a lib (`lib('pantry-types')`).

Declaring has four effects:

- Saving the board publishes its declarations to the store, beside
  `describe`'s notes (whose text wins for a field's meaning). `slop tap tap
  fields pantry.request` answers before the first event; `status --all` says
  which board declares how many fields. Removing a declaration, or the board,
  removes exactly what it added.
- `board check` and `board save` warn when a query reads a field the type does
  not declare (`e.data.lat_ms is not a declared field of pantry.request
  (declared: route, ms, status). Did you mean ms?`) or uses one against its
  kind (`status is declared string, but .gte(500) uses it as a number`), and
  when two boards declare a field with different kinds.
- Pushed events that do not match are stored, and the answer of `push`,
  `batch` and `POST /api/events` has `warnings` (`ms is declared number, got
  string, e.g. "fast" (3 events)`).
- The contract marks each field `ok`, `not declared`, `not seen` or `kind
  differs`. A string where a number is declared matters: SQLite orders every
  text above every number, so `status >= 500` counts a status of `"ok"` as an
  error.

A board that declares nothing still has a contract: every field it reads, with
the kind its use implies.

Filling a board someone else made:

```bash
slop tap tap board contract pantry-load     # what to send, field by field
# instrument the program; then, while it runs under load:
slop tap tap run start load-1               # if the board picks runs
slop tap tap board check pantry-load --data # every panel shows a value
slop tap tap board contract pantry-load     # every field it reads: ok
slop tap tap run end
```

`board show` is the source, for when the contract leaves a question open.

Tap's actor never runs board source: anyone with interact can write a board,
and code the actor ran would run as the store. Whoever saves a board (the page,
its agent, `board save`, `board set`, `examples install`) evaluates it with
their own rights and saves its **facts** beside the source: what it declares
and reads. The actor publishes declarations and serves the HTTP contract from
those facts. A board saved before board contracts, or written into the store
by hand, has none: it publishes nothing and its HTTP contract answers 409
until it is saved again (`board contract`, which computes them, still works).
Board source does run in the page of whoever opens the board and in the verbs
of whoever checks it, with their rights: open and check boards from people you
trust.

## The agent

The ✦ Agent drawer is an `agent` session (`tap:builder`) whose one tool,
`run_js`, runs JavaScript in the page with `ws` (the workspace) and the DSL in
scope. It looks with `ws.types()`, `ws.peek()`, `ws.status()` (is data
arriving, and is each panel of the open board up to date), `ws.rows(query)` and
checks with `ws.board(name).show()` and `ws.preview(source)`, compares runs
with `ws.compare(rows, { key, baseline })`, and changes things only through
`ws`: `ws.board(name).set/add/replace/remove/move/delete`,
`b.param(name).setDefault(v)`, `ws.create(source)`, `ws.install(handler…)`
(which returns a receipt: what a dry run would emit, and the state after),
`ws.save.query`. Three modes:
**Auto** applies its changes, **Ask** (the default) shows them as a plan
with Apply and Discard, **Read-only** refuses them. In Ask mode a handler the
code installs is planned, not installed: `ws.handler(name)` and
`ws.emissions(name)` say so in the same call, and the tool result reports the
plan as `applied`, `applied with errors: k of n changes failed`, or
`discarded by the person`. Board changes are
overrides; the IR drawer lists them with who made them and removes them one
by one. The agent is paid by the person who asks (`slop help llm-access`).
With `slop serve --llm fake`, `/tool run_js {"code":"return ws.types()"}`
calls the tool directly.

## Data

| Where | What |
| --- | --- |
| `events` table | `seq, ts, run, source, type, data` |
| `derived` table | `view, key, data, seq, ts, run` (handler rows; `view@tag` while rebuilding) |
| `runs` table | `id, title, started, ended, meta` |
| `boards/<name>` | `{source, overrides, title, group, at}` |
| `handlers/<name>` | the spec, its state, lag and build (actor only) |
| `queries/`, `notes/`, `types/<type>` | saved queries, notes, type notes |

`slop tap tap reset --confirm reset` deletes every event and derived row; it
needs **admin**. To set a measurement apart without deleting anything, start
a new run (`slop tap tap run start bench-2`) and read that run: old events
stay, and runs compare side by side.

In SQL (`slop tap tap sql`), the tables are `events`, `derived` and `runs`;
boards, handlers and type notes are documents, read with `board ls|show`,
`handler ls|show`, `types` and `fields`. A query is read-only when its
statement is a `SELECT` (or `WITH … SELECT`); a name that is an SQL keyword
(`commit`, `order`, `group`) is quoted: `AS "commit"`.

## Tests

```bash
node --test apps/tap/test/*.test.js                          # the DSL, handlers, every example board on demo data
GOWORK=off go test -tags sqlite_fts5 -run TestTap ./pkg/host/
```

The agent was tuned with persona runs over five versions; what they taught
is in `slop help agent-api-playbook` and `slop help agent-persona-testing`.
