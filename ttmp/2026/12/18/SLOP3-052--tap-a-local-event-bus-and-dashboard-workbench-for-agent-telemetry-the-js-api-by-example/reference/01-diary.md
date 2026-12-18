---
Title: Diary
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
    - agent
    - runtime
    - sqlite
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological record of SLOP3-052: scoping Tap with the user, reading slop primitives and the existing UI DSLs, designing the JS API, writing the examples and wireframes, building and publishing the artifact."
LastUpdated: 2026-12-18T13:10:14.90594912-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Record how Tap's JS API was designed: what the user asked for, what in slop it is built on,
which decisions were taken and why, and how the examples, wireframes and the published
artifact were produced and checked.

## Step 1: Scoping Tap and reading what slop already has

The user wants a local slop app where producer agents (coding agents instrumenting a kernel
under QEMU) push structured events through a CLI, and where the person, through an agent in
the page, builds handlers that store and derive data and dashboards that show it. Over three
exchanges I restated it, the user named the two agents (the producer, "the OG", and the
in-page builder agent), and settled: arbitrary JSON, tens of events per second, rebuildable
derived state, and "events + JSON first" (runtime tables are SLOP3-051, for later).

Then the user asked for the JS API itself, as examples only, from simple to complex, each with
explanation, pseudocode and an SVG wireframe, stored in a docmgr ticket and published as an
artifact. Before designing I read slop's own building blocks and the three UI DSLs already in
the repo (Pinboard, Grove, Relay), so the API reuses their conventions instead of inventing new ones.

### Prompt Context
**User prompt (verbatim), first message:** "Ok, I want to create a slop app where I have a UI DSL + use(agent) in the frontend where I can create dashboards and UIs basically, and a room / event bus so that I can use jsverbs or actor endpoints to publish structured data to the bus and then with the agent in the frontend build handlers that can say, store it in the db, and visualize and update dashbaords and all. Basically I have coding agents that are gathering realtime metrics and events on work they are doing (instrumenting a kernel through qemu) and I want to give them a CLI that they can use to push that data into a locally running slop app, where I can then in a coding agent specify UIs + mappings as needed.

Repeat in your own words."

**User prompt (verbatim), answers:** "there is an external coding agent (let's call it \"the OG\" doing mya ctual coding work, this is the one that is going to publish events) and then there's the agent that helps me build dashboards and query/save stuff in the database and such, that runs through use(agent).

2. arbitrary json for now
3. tens per second
4. should be abl eto rebuild, for now"

**User prompt (verbatim), the request for this ticket:** "yes, do one ticket + design doc so we can tackle it later, and start with events + JSON for the first step.

I want you to design a JS API for building the dashbaords / query handlers / ...

Create a new docmgr ticket, and store the examples in there.

Create a JS API based on a fluent builder pattern around a core grammar of composable components that can be customized with lambdas (that can be run at build time, but also at runtime depending on the component / grammar), with an IR / DAG pattern, or a more direct one (say, mutations) if used for runtime stuff like an agent interacting with the environment. You don't need to build your own parser or interpreter, JS even if not sandboxed is fine. The JS can define parameters (sliders, etc...). Implementation can use proxy objects to return better diagnostics when the API is used improperly. You can use \"fragments\" to extend individual components methods / attributes.

Output only examples, from simple to complex, on how to manage this.

Also allow  different objects / constructs to take a doc() method with object doc({}) or doc(x => ...) in order to have dynamic docs, to do rich doc / highlights / autocomplete / etc...

The examples should show explanation, pseudocode, svg wireframe, and publish it as artifact as well (besides building the repo)."

**User prompt (verbatim), mid-work:** "relay app is maybe interesting too for the UI DSL or so"

**User prompt (verbatim), mid-work:** "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as you work btw"

**Assistant interpretation:** Design (not implement) Tap's JS API, expressed only as a graded series of examples with prose, code and wireframes, grounded in slop's real capabilities; keep the examples in the ticket; publish them as one page; keep this diary and commit along the way.
**Inferred user intent:** Have a concrete, reviewable API shape before building Tap, one the in-page agent and the person can both write, with the runtime-tables question parked in its own ticket.

### What I did
- Read help pages: `building-apps`, `actors` (module shape, actions, other modules, `use('agents')` pairing, dialect, limits), `app-verbs` (verbs, fields, what verbs cannot do), `capability-agent`, `capability-room`, `capability-db`, `store-data`, `pinboard`.
- Read code: `apps/pinboard/js/dsl.js` (immutable Proxy-wrapped builders, COMMON/BY_KIND methods, diagnostics with nearest-name suggestions, fragments with attr/method/query/decorate/global, IR with ids/deps/edges/diff, db query objects, the app builder with `param.*` and `agent.*`); `apps/grove/ui.js` (a smaller widget DSL whose builders serialize to IR with `toJSON`, plus a YAML printer for the agent); `apps/relay/js/core.js` (widget kinds chart/stats/table/meter with normalizers that return a `summary` for the model and throw errors written for the model; the tool catalog with `writes` flags and Auto/Ask/Read-only modes; `run_js`).
- Created SLOP3-052 with docmgr; added the design doc and this diary.

### Why
- Pinboard's grammar already has the user's requested pattern (fluent, immutable, Proxy diagnostics, fragments, IR). Tap's API follows its method names (`use`, `map`, `bind`, `when`, `each`, `list`, `slot`/`fill`, `id`, `fragment().attr().method().decorate()`), so knowledge transfers between the apps.
- Relay contributes the agent side: a `run_js` tool over a workspace object, model-facing summaries and errors, and Ask mode (propose, then apply). Grove contributes the YAML printer idea for what the agent reads.

### What worked
- Every runtime need maps onto an existing primitive: ingest = actor action/verb/HTTP route; durable log = SQL table via migration; live fan-out = `room.emit` from the actor after commit; queries = actor action running read-only SQL; handlers = actor code over each ingested event; builder agent = `agent` capability with page tools; producer credential = `use('agents').pair(...)` or the person's own login.

### What didn't work
- N/A for this step (reading only).

### What I learned
- The room is not a bus by itself: events are at most 4096 bytes, not stored, not replayed, and reach only open pages. The log must be the SQL table; the room carries "new events up to seq N, of these types".
- Verbs cannot read stdin or files (`slop help app-verbs`, "What verbs cannot do"), so a high-rate producer should batch (`batch '<json array>'`) or use the actor's HTTP route with NDJSON.
- A store holds at most 25,000 documents: events and derived rows go in SQL (`events`, `derived`), not documents.
- An actor turn's JavaScript may run 5 s: rebuilds replay in chunks continued by alarms.

### What was tricky to build
- Deciding where each lambda runs. Query lambdas run once at build time against a symbolic row (a recording Proxy), so `e => e.data.cpu` compiles to `json_extract(data,'$.cpu')`; handler lambdas run at ingest time on real events in the actor; panel lambdas (`format`, `tone`, `when`) run in the page on real rows. The API marks the two kinds (build time and runtime) in every example, and the Proxy turns the common mistake (`e.data.lat_us > 100` in a query) into an error that names the fix.

### What warrants a second pair of eyes
- Running handler source in the actor with `new Function` (goja allows it; slop does not remove it as far as `grep` shows, but it is not verified at runtime). The user accepted unsandboxed JS for this local app.
- Read-only SQL from the page: the query action should run compiled SQL through the `database` module as `actor-read` so no write can pass.

### What should be done in the future
- Write the examples and wireframes (Step 2), build and publish the artifact (Step 3).

### Code review instructions
- Compare the examples' method names against `apps/pinboard/js/dsl.js` (COMMON, BY_KIND, fragments, buildIR) and `apps/relay/js/core.js` (tool catalog, widget normalizers).

### Technical details
- Event row (migration `sql/001_events.sql`): `seq INTEGER PRIMARY KEY, ts INTEGER, run TEXT, source TEXT, type TEXT, data TEXT (JSON)`; indexes on `(type, seq)` and `(run, seq)`.
- Derived rows (migration `sql/002_derived.sql`): `view TEXT, key TEXT, data TEXT (JSON), seq INTEGER, PRIMARY KEY(view, key)`.
- Room topic `tick`: `{seq, types: {"mm.fault": 12, ...}}` after each ingest commit.

## Step 2: The examples and their wireframes

I wrote the API as nineteen example files, from simple to complex. Each one holds an explanation, code with ⚙/▶ marks on every lambda, and a wireframe. There is no separate spec, as the user asked. The wireframes come from one generator script with a small SVG kit, so they share a look and can be regenerated. The design doc became the index: a reading guide, a table of the examples, where each piece runs, and the decisions and open questions.

Writing the examples in order exposed several design points that I fixed as I went. The biggest: handlers moved out of the ingest turn into a reactor on `table:events`, so a failing handler can never lose an event. Several snippets also used variables or APIs that no earlier example had introduced; those were corrected.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the request for this ticket, and "commit at appropriate intervals and keep a detailed diary").
**Assistant interpretation:** Produce the examples (explanation, pseudocode, SVG wireframe) and keep them in the ticket.
**Inferred user intent:** A reviewable API, concrete enough to implement from, with pictures of what each piece looks like.
**Commit (code):** 8de84356 "SLOP3-052: wireframe generator, 19 wireframes, examples 1-8 (basics and boards)"; dbe73500 "examples 9-15"; 9f4bccd7 "examples 16-19"

### What I did
- `scripts/01-wireframes.mjs`: kit functions (`win`, `panel`, `stat`, `chart`, `bars`, `table`, `timeline`, `term`, `code`, `card`, `node`, `slider`, `select`, `toggle`, `callout`, `arrow`, `curve`), a seeded series generator, and 20 wireframes (`00-overview` plus one per example), written to `examples/NN-name.svg`.
- `examples/01…19-*.md`, each with docmgr frontmatter, a `**Level:** · **Shows:**` line, an explanation, code, the wireframe, and notes or diagnostics.
- The design doc: reading guide (⚙/▶, a table of what is in scope), the example table (generated from the files), where things run, decisions, open questions.
- Checked renders with `rsvg-convert -w 900 examples/NN.svg -o …png` and looked at them.

### Why
- One generator rather than 20 hand-drawn SVGs: the look stays consistent, and fixes (colours, whitespace, ligatures) apply everywhere.
- Docmgr frontmatter on each example makes them show up in `docmgr doc search` and keeps `docmgr doctor` clean.

### What worked
- The progression basics → boards → handlers → extending → agent → together → later reads as one story. Each example adds one idea and reuses the names of the earlier ones (`faults`, `lat`, `slow`, `run`, `win`, `threshold`).
- `docmgr doctor --ticket SLOP3-052` passes.

### What didn't work
- First renders with rsvg were blank: the SVG style used nested CSS variables with fallbacks (`--p:var(--wf-paper,#fff)`), which rsvg does not resolve. Fix: literal colours in the files (`styleFor(C_FILE)`), and a variable-based `STYLE_PAGE` that the artifact build swaps in.
- `docmgr doctor` reported `[ERROR] invalid_frontmatter … examples/01-push-and-tail.md frontmatter delimiters '---' not found`. Fix: docmgr frontmatter on every example.
- Writing the design doc with a Python f-string failed: `SyntaxError: invalid character '…' (U+2026)`, because the literal `{…}` in the text was parsed as an f-string field. Fix: a plain template with a `ROWS` placeholder.
- In the first DAG wireframe, node labels overlapped their kind (a fixed 6.6 px per character underestimated bold text) and the edges tangled. Fix: width per kind depends on weight; edges re-laid out, with "run → every query" drawn as one dashed bus.

### What I learned
- Inside SVG `<text>`, leading spaces of code collapse unless whitespace is preserved; `xml:space="preserve"` is enough for rsvg but not for SVG inlined in HTML (see Step 3).

### What was tricky to build
- Keeping the lambda semantics consistent across 19 files. The rule that came out of it: query lambdas are symbolic (⚙) and receive `(e, p)`. Panel and doc lambdas are real and run in the page (▶); they receive `(value or row, c)` and may close over anything. Handler lambdas are real and run in the actor (▶); they receive `(state, e, c)` and may **not** close over page variables (`.const` passes values in). Example 9's diagnostic spells that out.
- The capstone's first draft used `c.board.delta(...)`, `c.label(s)` and `tap.handler('boot-phases')` before the handler existed. I replaced them with a plain `grew()` function in the template, shared by the label, the tone and the board's doc, and put the handler's installation inside the agent's `ws.plan`.

### What warrants a second pair of eyes
- Whether one `run_js` tool plus `ws` is the right agent surface, or whether `ws.plan`, `ws.install` and the `ws.save.*` calls should be separate tools with Relay-style `writes` flags.
- The overrides model (source plus ops by id, and `ws.bake` accepted only when the IRs are equal): IR equality needs a canonical form that ignores runtime lambdas' identity.

### What should be done in the future
- Implementation tasks in `tasks.md` (step 1 app, query compiler, components/IR, handlers, agent).

### Code review instructions
- Read `design-doc/01-…md`, then `examples/01…19` in order; regenerate wireframes with `node scripts/01-wireframes.mjs`.

### Technical details
- Wireframe classes: `bx pn hd fl t ts tb tx txa tm tma tmm ta ln la lm ax br ba ac mk mka hl term tt tta dsh dot sh ar ara hot cot bt btt ghost`.
- Colours: ink #06222e, ice #dff1f7, paper #fff, muted #5d7682, line #b9d3dc, accent #ff2e7e.

## Step 3: Building the page, checking it, creating the artifact

`scripts/02-build-artifact.mjs` turns the examples into one HTML page. It converts the markdown with pandoc, inlines each wireframe with a themed style and unique marker ids, adds a Copy button to every code block, wraps tables for scrolling, and colours `// ⚙` and `// ▶` comments differently once highlight.js has run. The reading guide and closing sections come from the design doc, so the page and the doc cannot drift apart.

I checked the page once in a browser at 1280 px, at 400 px and in the dark theme, fixed what I found, and created the artifact from the file on disk.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("publish it as artifact as well (besides building the repo)").
**Assistant interpretation:** One page with every example, built from the repo files, created as an artifact.
**Inferred user intent:** Something to read and share without opening the repo.
**Commit (code):** 5ae4ca7b "SLOP3-052: design doc index, overview wireframe, page build script and built page, diary steps 2-3, tasks"

### What I did
- Read the artifact server's `guide` (intent `other`, then the `pages` and `design` topics); no artifact type fits a code-heavy explainer generated from repo files, so it is a plain page. Style: the guide's first card for technology content (Space Grotesk + Inter, ice/ink with one pink accent), JetBrains Mono for code, highlight.js 11.9.0 from cdnjs.
- Built with `node scripts/02-build-artifact.mjs` (it imports the wireframe script, so the SVGs are regenerated first): 19 examples, 20 inline SVGs, 185 KiB.
- Served `artifact/` with `python3 -m http.server 18765 --bind 127.0.0.1` and checked it with Playwright: screenshots at 1280×900 (top, example 3), 400×860 (example 7; `scrollWidth == clientWidth == 385`, no element wider than the viewport outside scroll areas), and dark theme (example 17). The only console error is the favicon 404 of the local server.
- Created the artifact with `publish_files` (`as: index.html`, title "Tap API examples", icon code): slug `9d60f646-2fa4-4490-a593-dba90628c103`, version `1797618771-61e0`, https://claude.ai/artifact/LSAJaWz34y6PW3xN364z1x. Put the link in the design doc and the index.

### What worked
- The page has no sideways scroll at 400 px; code blocks and tables scroll inside their own wrappers. The wireframes follow the theme through `--wf-*` variables.

### What didn't work
- Playwright refused `file://`: `Error: Access to "file:" protocol is blocked.` Fix: a local static server.
- The first port was taken: `python3 -m http.server 8765` failed with `OSError: [Errno 98] Address already in use`, and the port answered `426 Upgrade Required` (another service). Fix: port 18765. I stopped only my server (pid 291926) afterwards.
- Playwright cannot save screenshots to the scratchpad: `File access denied … outside allowed roots`. Saved under `.playwright-mcp/` (git-ignored).
- In code, `=>` rendered as `⇒`: JetBrains Mono's ligatures. Fix: `font-variant-ligatures: none; font-feature-settings: 'calt' 0, 'liga' 0` on `code`. One screenshot still showed `⇒`; it was a cached copy (`fetch(…, {cache: 'reload'})` then reload confirmed the computed style `fontVariantLigatures: none`).
- Indentation inside the inlined SVGs collapsed: `xml:space="preserve"` is ignored for SVG in HTML. Fix: `.wf text{white-space:pre}`. Then the `font:` shorthand of the mono classes reset ligatures inside the SVGs; fix: an explicit `font-variant-ligatures:none` rule on `.tm .tma .tmm .tt .tta` after them. With whitespace preserved, wireframe 3's aligned SQL ran under its callout; I shortened the lines.

### What I learned
- The `font` shorthand resets `font-variant-ligatures`, so a later shorthand silently undoes an earlier `font-variant-ligatures: none` of lower specificity.

### What was tricky to build
- Marker ids: 20 inline SVGs each defined `#arr`/`#arra`. The build renames them per SVG (`arr-07`) so that every `url(#…)` resolves inside its own SVG.

### What warrants a second pair of eyes
- The artifact is private to its owner until shared from claude.ai.

### What should be done in the future
- Rebuild and update the artifact whenever examples change: `node scripts/02-build-artifact.mjs`, then republish `artifact/index.html` to the same slug.

### Code review instructions
- `scripts/02-build-artifact.mjs` (`polish`, `inlineSvg`, the page template); open the artifact link.

### Technical details
- Page sections: hero (finding + overview SVG), a row of example links (sticky above 900 px), the reading guide, 19 example bands, "What the examples add up to", footer.

## Step 4: The first review's decisions, applied

The user answered the four open questions. I wrote the answers into the design doc as a "Decided after the first review" section and updated the examples they touch. The percentile choice was left to me: SQL window functions, which I checked before writing them in. I rebuilt the page and updated the same artifact.

### Prompt Context
**User prompt (verbatim):** "- new Function is fine. 
- percentiles: you decide
- run_js
- login locally for now, reusing slop token"
**Assistant interpretation:** Close the open questions: keep `new Function` for handlers, pick the percentile method, one `run_js` tool for the agent, and the OG authenticates with the person's own slop CLI login.
**Inferred user intent:** Settle the design so implementation can start without further decisions.
**Commit (code):** see the commit that follows this entry ("SLOP3-052: first review decisions …").

### What I did
- Percentiles: chose nearest-rank percentiles in SQL with window functions. Example 4's explanation and `explain()` output were rewritten; example 15's IR line changed to `plan: sql (window: percentile)`.
- Verified the SQL with Python's `sqlite3` (SQLite 3.45.1): 3,000 events in three 1 s buckets; the query's p50/p95 equal a brute-force nearest-rank computation in every bucket (`[(0, 1000, 516, 962), (1000, 1000, 515, 949), (2000, 1000, 517, 950)] matches nearest-rank`).
- Local login: read `slop auth --help`, the CLI reference (`$SLOP_TOKEN`, `$SLOP_CREDENTIALS`), `pkg/doors/pages/apitoken.go` (a bearer on an API mount acts as its delegate when the mount's policy has `middleware.apiToken`) and the API policy fields in `slop help deploying-apps`. Checked the credentials file's shape without printing values (`{version, default, servers: {<origin>: {token, tokenId, name, user, scopes, expiresAt}}}`). Example 1 now reads the token with `jq -r '.servers[.default].token' ~/.config/slop/credentials.json` for the NDJSON route, and its notes describe the local login (pairing is later).
- Example 16: "works mostly through one tool" became "works through one tool, `run_js`".
- Design doc: "Decided after the first review" (four decisions), two rows in "Where things run"; the build includes the new section in the page's closing part.
- Rebuilt with `node scripts/02-build-artifact.mjs` (187 KiB) and updated the artifact: slug `9d60f646-…`, version `1797620212-e0de` over `1797618771-61e0`.

### Why
- Window functions over a post step in the actor: exact, entirely in SQLite (C, not the actor's 5 s JavaScript budget), no per-bucket arrays shipped to JavaScript, and it fits the read-only query action unchanged. Over a SQL extension function: no Go change in slop.
- `rn * 100 >= p * n` instead of `rn >= ceil(p * n / 100)`: the same in integers, and `ceil` exists in SQLite only with the math functions compiled in.

### What worked
- The query passes the brute-force check; window functions are allowed by the store's authorizer (`SQLITE_FUNCTION` is OK for every caller in `pkg/store/sqlpolicy.go`).

### What didn't work
- The page's closing section did not include the new decisions at first: the build listed design-doc sections by heading, and the new heading `Decided (2026-12-18)` was not in that list. Renamed the heading to `Decided after the first review` and listed it in `scripts/02-build-artifact.mjs`.

### What I learned
- An API mount accepts the CLI's own delegate secret as `Authorization: Bearer …` only when its API policy enables `apiToken`; without it, `Authorization` is ignored on live hosts.

### What was tricky to build
- N/A beyond the above.

### What warrants a second pair of eyes
- The percentile check ran on Python's SQLite, not on the SQLite that `mattn/go-sqlite3` bundles into slop; window functions need SQLite 3.25+, which any current mattn release has. Confirm with a store query when Tap is built.
- The stored CLI token is the person's whole login; a process that reads it can do anything the person can. Fine locally, as decided; the paired, store-only delegate remains the path for anything shared.

### What should be done in the future
- Implementation tasks in `tasks.md`; the decisions task is checked.

### Code review instructions
- `examples/01-push-and-tail.md` (the OG side and notes), `examples/04-time-series.md` (the SQL), the design doc's "Decided after the first review".

### Technical details
- Percentile SQL shape: `WITH b AS (SELECT bucket AS t, value AS v …), r AS (SELECT t, v, row_number() OVER (PARTITION BY t ORDER BY v) rn, count(*) OVER (PARTITION BY t) n FROM b) SELECT t, max(n) n, min(CASE WHEN rn*100 >= 95*n THEN v END) p95 FROM r GROUP BY t`.

## Step 5: Implementation, step 1: the data path (events, queries, handlers, the live simulator, the OG's verbs)

The user asked to implement. I started on a branch in its own worktree (`task/slop3-052-tap`, `/home/manuel/code/wesen/slop-worktrees/slop3-052`, from `origin/main` at 7f2663ca). This first step is everything below the page: the tables, the actor, the shared query compiler and handler runtime, a demo telemetry generator, and the OG's command-line verbs. All of it is checked against a local `slop serve --local --llm fake`, and the query compiler is checked against a real SQLite in node tests.

The page, the agent and the example boards come next. The handler code is in the actor already, but only the node tests run it so far. It is exercised end to end with the DSL in the next step.

### Prompt Context
**User prompt (verbatim):** "Then, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). Tae screenshots for the diary / ultimate report we will write up. make a lot of examples in the UI with corresponding jsverb scripts that can be leveraged"
**Assistant interpretation:** Build Tap as designed in the 19 examples, in phases with commits, keep this diary in the investigation format, take screenshots for the final report, and ship many example boards in the UI, each with verb scripts that produce the data it reads.
**Inferred user intent:** A working local telemetry workbench the OG can push into today, with enough examples that the dashboard agent (and the person) can start from them.
**Commit (code):** 37f47146 "SLOP3-052: Tap step 1: events, derived and runs tables; ingest, read-only queries, handlers, live simulator; OG verbs" (on `task/slop3-052-tap`)

### What I did
- `apps/tap/sql/001_events.sql` (events: seq, ts, run, source, type, data; indexes on (type, seq), (run, seq), ts), `002_derived.sql` (derived: view, key, data, seq, ts, run; primary key (view, key)), `003_runs.sql`.
- `apps/tap/verbs/lib/core.js` (UMD: page, actor, verbs, node):
  - Durations, nearest-name suggestions and a YAML printer.
  - Symbolic expressions: a Proxy row whose property reads extend a JSON path, with methods `gt/eq/in/between/and/or/when/p(95)/avg/…`.
  - Immutable query builders `events(type)` / `derived(view)` with `run/since/where/select/bucket/groupBy/agg/order/latest/limit/count/map/filter`.
  - `compile()` to SQL with bound arguments; percentiles go through the window-function form decided in Step 4.
  - The handler runtime: `compileHandler` (lambdas as source text through `new Function`), `runHandler` (reduce per key, `c.emit`, `c.put`, spans pairing start/end by key).
- `apps/tap/actor.js`:
  - `push`/`batch` and `POST /api/events` (NDJSON or a JSON array).
  - `query`: read-only; it allows only SELECT/WITH, one statement and no write keywords, and runs inside a savepoint that is always rolled back.
  - `types` (counts, rate over the last minute, inferred fields, notes from `describe`), `peek`, `tail`, `head`, `runs`, `runStart`/`runEnd`.
  - Handler install, rebuild, remove and resume, plus a `table:events` reactor that runs live handlers, and one `build` alarm that advances every pending build 2,000 events a turn, then swaps `view@tag` in.
  - The live simulator: `simStart`/`simStop`/`sims`, and a `sim` alarm that pushes one slice a second.
- `apps/tap/verbs/lib/scenarios.js`: seeded generators for boot (stages, initcalls, printk), faults, irq (enter/exit pairs), sched, alloc/oom, lock, blk, qemu, og (builds, tests, patches, notes), oops, and a `kernel` mix of about 70 events a second.
- Verbs (`slop tap <store> …`):
  - `index.js`: push, batch, tail, peek, types, fields, describe, runs, head, sql, `q` (the JS query DSL compiled in the CLI), reset.
  - `run.js`: run start, end, ls.
  - `demo.js`: demo ls, gen, live, stop, status, boots (a series with a regression), seed (everything the example boards read).
- `apps/tap/test/core.test.js`: 12 tests. The compiled SQL runs on `node:sqlite` against the real migrations. The percentile test compares against a brute-force nearest rank per bucket. The rest cover diagnostics and handlers.
- Ticket scripts: `scripts/03-serve.sh` (a disposable server on 18371, with state under `$TAP_TEST`) and `scripts/04-setup.sh` (an isolated `XDG_CONFIG_HOME`, admin login, push, mount, allowing the model).

### Why
- Shared modules live in `verbs/lib/`, not `js/`. The CLI places verbs relative to the folder that every included file shares (`commonDir` in `pkg/appverbs/appverbs.go`). With `js/core.js` included next to `verbs/*.js` that folder became the app root, and the top-level verbs landed under a `verbs` group. Keeping everything the verbs require under `verbs/` keeps `slop tap <store> push` at the top, and the page and the actor load the same files from there.
- The alarm name is the alarm's identity (`_alarms.name` is the primary key and also the handler lookup). Per-handler alarm names would need per-name handlers, so a single `build` alarm walks every handler document with a pending build.
- The live pass remembers the head it reached (`liveHead`). A reactor turn delivers every commit it read, and one pass per turn is enough. Without this, each commit in the batch would re-read every handler document.
- Windows (`since`) are anchored at the newest row in scope, not at the server's clock. A finished boot still shows its last 30 seconds.

### What worked
- `node --test apps/tap/test/core.test.js`: 12 pass. Percentiles equal brute-force nearest rank in every bucket.
- Local server (`03-serve.sh`, `04-setup.sh`):
  - `slop tap tap run start boot-16`, `push mm.fault --set cpu=2 …`, `push og.note --data '{…}'`, `batch --json '[…]'` and `demo gen kernel --seconds 30 --run boot-16` all worked (2,146 events).
  - `types` lists 11 types with inferred fields and rates.
- `slop tap tap q "events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count(), p50: …p(50), p95: …p(95), worst: …max() })"` returns per-CPU rows, so `new Function` works in the CLI's verb runtime. `--explain` prints the SQL.
- Read-only guard: `DELETE FROM events` → `only SELECT (or WITH … SELECT) queries`; `SELECT 1; DROP TABLE events` → `one statement at a time`; `WITH x AS (SELECT 1) DELETE FROM events` → `queries are read-only; this one contains DELETE`.
- The DSL's diagnostic reaches the CLI: `q "events('mm.fault').where(e => e.data.lat_us > 100)"` → `e.data.lat_us is a column while the query is built (⚙), not a value. Compare with a method: e.data.lat_us.gt(100) …`.
- NDJSON over HTTP, after `slop mount set apps.localhost:18371 /tap tap --api '{"routes":["POST /api/events","GET /api/head"],"middleware":[{"name":"apiToken","config":{"required":true}}],"maxBodyBytes":8388608}'`:
  - With the CLI's token as the bearer: `201 {"first":2151,"n":2,"seq":2152,…}`.
  - Without it: `401 this API needs a bearer token`.
  - With a body that is not JSON: `400 line 1 is not JSON`.
- `demo live faults --seconds 6 --run boot-sim`: 184 events with `source = sim` spread over 5.9 s (one-second alarm ticks).

### What didn't work
- The first verb listing put the top-level verbs under a group: `slop on tap --help` showed `demo`, `run` and `verbs`. Cause: `commonDir` (above). Fixed by moving `js/core.js` and `examples/scenarios.js` to `verbs/lib/`.
- `slop tap tap tail --type 'irq.*' -n 3` → `error: unknown shorthand flag: 'n' in -n`. Verb fields have no shorthands. Renamed the field to `--limit`.
- `types` showed `host_cpu_pct:mixed`: the inference merged `number` then `int` into `mixed`. Both directions now merge into `number`.
- The boot scenario first dropped the events of any stage that crossed a one-second slice (9 of 11 stages arrived). Removed the slice filter: events may run slightly past the slice end.

### What I learned
- The alarm scheduler ticks once a second (`Manager.Start`). An alarm rescheduled at `now + 1000` gives a usable one-second live feed.
- A reactor's own commits do not wake reactors (`onCommit` returns for `Via == "reactor"`). Events emitted by a handler in the reactor are read by later handlers in the same pass, or by the next pass, which the `live` alarm schedules when anything was emitted.
- `sql.transaction(fn)` rolls back to its savepoint and rethrows when `fn` throws. Throwing a marker object is a clean way to run a read and always roll back.

### What was tricky to build
- Argument order in the compiled SQL. SELECT expressions (a `when` with a param, a percentile's value column) appear before WHERE in the SQL text, but were compiled after it. The first version pushed the arguments in compile order, which binds the wrong values. Each clause now collects its own arguments, and they are joined in text order: select, where, order. The test "select args come before where args" pins this.
- Percentiles together with groups: every aggregate becomes a `v<j>` column in the `b` CTE, every percentile gets its own `row_number() OVER (PARTITION BY g… ORDER BY v<j>)` and `count(v<j>) OVER (…)`, and the final `GROUP BY` picks `min(CASE WHEN rn*100 >= p*n THEN v END)`. `first`/`last` use the same frame, ordered by seq.

### What warrants a second pair of eyes
- The read-only guard is a keyword check plus a rollback, not the authorizer: the actor's SQL runs as `CallerActor`, which may write app tables. A write that passes the keyword check would still be rolled back. A read-only caller kind for actor reads (`database` with `readOnly` via trust) would be stronger. That is a platform change.
- `since` anchors on `max(ts)` in scope, so an event the OG sends with a bad future timestamp moves every window. Worth a clamp at ingest (for example, ts no more than a minute ahead of the server).

### What should be done in the future
- Step 2: the DSL (params, components, boards, IR, handlers, fragments, docs), the page and its renderer, and the example boards with their verb scripts.
- The `handler` verbs need the DSL (`--code "handler('x')…"`). Today only raw specs reach `handlerInstall`.

### Code review instructions
- Start with `apps/tap/verbs/lib/core.js` (`compile`, `runHandler`), then `apps/tap/actor.js` (`ingest`, `readOnly`, `chunk`, `runLive`, `runBuild`, `install`).
- Validate: `node --test apps/tap/test/core.test.js`; then `scripts/03-serve.sh` plus `scripts/04-setup.sh <worktree>/apps/tap` and the verb commands above.

### Technical details
- Handler views: rows go to `derived.view = <name>` (and `<name>.<part>`, for example `irq-spans.open`). A build writes `<name>@<tag>`, where the tag is the version (or `<version>r<n>` for a rebuild). The swap deletes the live views and renames the tagged ones in the same turn.
- Handler document `handlers/<name>`: `{spec, state: building|live, cursor, processed, error: {seq, type, message}, build: {spec, tag, cursor, head, error}}`.
- Room tick: `{seq, types}` from ingest, `{seq, views}` from handlers, plus `handlers`, `runs` and `reset` markers.

## Step 6: Implementation, step 2: the UI DSL, the page and 17 example boards with the verbs that feed them

This step put the boards on the screen. It adds the DSL for components, params, `dash`, handlers, fragments and libs, and an IR with nodes, queries and edges, plus explain, diff and overrides. The page draws a board from its source in the store's db, runs its queries in one actor turn, and redraws only the panels whose queries read a type that just arrived. The examples are 17 boards and 6 handlers. Each comes with the commands that feed it (`slop tap <store> demo …`) and installs with `slop tap <store> examples install`.

Most of the time went into what a person sees. The board tour script found panel errors and empty boards, and the screenshots found the rest: a null stat, a tail showing the oldest events, colliding labels, and stats reading a bucketed query.

### Prompt Context
**User prompt (verbatim):** see Step 5.
**Assistant interpretation:** Continue the implementation: the page and many examples, each with verbs that produce its data; screenshots for the report.
**Inferred user intent:** A workbench that is useful on first open, with examples the agent and the person can copy from.
**Commit (code):** 241ed7a5 "SLOP3-052: Tap DSL: ui components, params, dash, handlers, fragments, libs; IR with edges, explain, diff; overrides; source tracking"; 5d478baf "SLOP3-052: Tap page: boards from db, renderer with SVG charts, live ticks, params, editor with completions, IR/docs drawers, examples and explorer; 17 example boards, 6 handlers; examples/board/handler verbs"

### What I did
- `apps/tap/verbs/lib/dsl.js`:
  - `create(env)` returns a scope with `ui` (20 kinds), `param` (slider, select, toggle, text), `tap`, `dash`, `handler`/`handler.spans`, `fragment`, `lib`.
  - Nodes and queries are immutable proxies that remember their source text (`toSource()`), so an override can add a node as source.
  - `build()` resolves params (`latest`/`previous` from the runs) and produces the IR: nodes, queries, edges from type, param and query to node, and `runtimeParams` read from `c.params.X` in runtime lambdas. Tails without an order get `.latest(limit)`.
  - Also `explain`, `diff`, `toYAML`, `applyOps` (set/add/remove/move/edit with SETTABLE lists and diagnostics), and `grammar()` for completion and the agent's prompt.
- `apps/tap/verbs/lib/core.js` additions:
  - `series(bucket, how)` per group (a correlated `json_group_array`), for the per-CPU sparks;
  - aggregates inside functions and `when` (`avg().round(1)`);
  - `x.runStart(run)` to align runs, which qualifies the outer row (see below).
- `apps/tap/verbs/lib/catalog.js`: the boards first-look, workbench, kernel-boot, fault-latency, per-cpu, irq, sched, memory, locks, block-io, qemu-host, subsystems, alerts, oops, boot, boot-compare and og-work. The handlers are faults-by-cpu, irq-spans, boot-stages, slow-alert, lock-waits and test-suites.
- `apps/tap/verbs/lib/scenarios.js`: `seedPlan(now)`, five boots with a regression from boot-17, shared by `demo seed` and the page's "seed demo data" button. Memory pressure produces OOM kills.
- Actor: `queryMany` (a board's queries in one turn, each `{rows}` or `{error}`, at most 40) and `state` (head, runs, handlers, and types on request).
- Page:
  - `index.html`, `style.css`.
  - `js/render.js` draws stat, table, tail, line/area/bar charts with crosshair tooltips, rules, bands and marks, plus timeline, heat, spark, each-tiles, md and json.
  - `js/app.js`: routing, side bar, params bar, a 1 s refetch throttle on room ticks by the types a query reads, Source/IR/Docs drawers, the examples page and the explorer.
- Verbs: `examples ls/show/install`, `board ls/show/check/save/set/rm`, `handler ls/install/rebuild/rm/resume/rows`.
- `apps/tap/test/catalog.test.js` loads the demo plan into `node:sqlite`, runs every catalog handler, builds every board, and runs every query.
- Scripts `05-browser.mjs` (playwright-core, `openApp`, `appFrame`) and `06-tour.mjs` (every board, full-page shots to `screenshots/<prefix>-NN-<board>.png`, panel errors reported).

### Why
- Boards live in the db (`boards/<name>` with `source` and `overrides`), not in files. The agent and the person edit the same document, and the page subscribes to the collection.
- The page sends the compiled SQL. The actor executes it read-only, so a board needs no actor change, and the CLI's `q` uses the same compiler.
- Overrides are kept beside the source: a small change by the agent stays visible and can be removed on its own. `bake` folds them in only when the result builds to the same IR.

### What worked
- Node tests: core 14, dsl 10, catalog 2. Every example board's queries run on demo data.
- `06-tour.mjs`: all 17 boards `ok`, no `.panel-err`, final shots `screenshots/tour-01-first-look.png` … `tour-17-og-work.png`.
- `slop tap tap examples install --all`: 6 handlers live, 17 boards saved.

### What didn't work
- `examples install --all` → `requires at least 1 arg(s)`: a `stringList` argument is required unless it has `default: []`.
- The page itself answered `401 this API needs a bearer token`: a mount API policy without `"prefix":"/api"` covers the whole mount.
- Duck-typing checks (`x._isQuery`) on proxies threw "not a method". Names starting with `_` now pass through, and `E` returns undefined for `_is*`.
- Boards were empty because the "latest" run was not boot-19: the OG's events started earlier than the kernel's. The seed now starts boot-19 last.
- `x.runStart(e.run)` compiled to `(SELECT min(ts) FROM events WHERE run = run)`, which is always true, so boot-compare's alignment was wrong. Outer columns are now qualified with the table name (`events.run`), and a test pins it. The subquery per row then took 3,697 ms on the demo data; `sql/004_events_run_ts.sql` (an index on `(run, ts)`) brought it to 11 ms.
- `examples install` refused boot-stages after a reinstall: `failed_precondition … installed with other code`. Specs come back from storage with sorted keys (they pass through Go), so `JSON.stringify` comparison saw a change. Specs are now compared canonically.
- From the screenshots:
  - a stat showed "null" (`append(null)`);
  - the events tail showed the oldest events;
  - a direct label collided with the threshold label;
  - fault-latency's stats read the bucketed query (the first bucket);
  - a hidden json node was visible (`[hidden]` lost to `display:flex`).
  All are fixed.

### What I learned
- An app's `db` documents round-trip through Go maps, so key order is not preserved. Anything compared by its JSON text must be canonicalized.
- A full-page screenshot per board catches problems a DOM check cannot: wrong numbers, empty charts, overlap.

### What was tricky to build
- Keeping the IR's edges honest. A runtime lambda's `c.params.threshold` is a dependency the query does not show, so edges come from the param attributes and from a regex over the lambda source. Explain uses them to say what reruns and what only repaints when a param moves.
- Column order in tables: rows lose key order on the way back through the actor, so `colsOf` rebuilds the order from the query's spec (bucket, group keys, aggregates, select).

### What warrants a second pair of eyes
- `queryMany` runs up to 40 queries in one actor turn. A board with heavy window-function queries over a large log could hold the actor for a long time. Consider a time budget per turn.
- `x.runStart` is a correlated subquery per row. It is fast with the index, but it is evaluated per row.

### What should be done in the future
- Saved queries (`tap.query(name)`) are in the DSL; the explorer saves them, but no example uses one yet.

### Code review instructions
- `apps/tap/verbs/lib/dsl.js` (`build`, `applyOps`, `explain`), `apps/tap/js/app.js` (`onTick`, `fetchQueries`, `applyParam`), `apps/tap/js/render.js` (`BoardRender`, `chartLine`, `bars`).
- Validate: `node --test apps/tap/test/`; serve with `scripts/03-serve.sh`, `04-setup.sh`, then `slop tap tap demo seed`, `examples install --all`, `node 06-tour.mjs`.

### Technical details
- The tick path: ingest emits `{seq, types}` on the room. The page marks dirty every query whose `reads` include one of the types (or `*`), throttles to one fetch a second, and sends all dirty queries in one `queryMany`.

## Step 7: Density, the agent, a host test and the help page

The user asked mid-step for "a bit less whitespace in between dashboard elements, a bit more professional". I flattened the panels (no shadows, 5 px radius, a hairline header), set an 8 px gap, made the header and side bar compact, put labels in small caps, and tightened the tables, charts and stats. In the same pass I fixed axis units: one unit per axis, picked from the largest tick, instead of a unit per tick.

Then the agent (`js/agent.js`), a Go host test, `slop help tap` and the README. The agent works end to end on `--llm fake`: the fake model's `/tool run_js {json}` calls the tool, so the whole path from session to tool to `ws` to db to page is tested without a model.

### Prompt Context
**User prompt (verbatim):** "a bit less whitespace in between dashboard elements, a bit more \"professional\" if you know what i mean"
**Assistant interpretation:** Denser, flatter dashboards: smaller gaps and paddings, quieter chrome.
**Inferred user intent:** A tool that looks like an engineering console, not a landing page.
**Commit (code):** 5d478baf (style, with the page); 86f9f43c "SLOP3-052: Tap agent: use('agent') with one run_js tool, a ws workspace (types, rows, boards, overrides, handlers, plans), Auto/Ask/Read-only modes; host test"; 4f17853a "SLOP3-052: slop help tap; README; handler install takes a program that calls .install()". PR: https://github.com/go-go-golems/slop-computer/pull/72

### What I did
- `style.css`:
  - a `--gap` of 8 px, `--r` of 5 px, no shadows;
  - panel heads with a hairline;
  - stat values at 24 px with small-caps labels;
  - a compact header and side bar, with the active item marked by an accent bar;
  - params in a strip under a hairline;
  - sections marked by a top rule instead of a dashed box.
- `js/render.js`:
  - `axisFmt`: one unit for the whole axis;
  - bar labels truncated to the bar width;
  - time categories sorted;
  - the spark scales to its box.
- `js/agent.js`:
  - `ws`: types, peek, sql, rows, runs, boards, `board(name)`, create, open, install, handlers, rebuild, `save.query`/`save.note`, pin, plan, undo, bake, examples, `example(name)`.
  - `board(name)`: source, set, add, remove, move, `param().value`, overrides, ir, explain, rows.
  - `run_js` runs an `AsyncFunction` with `ws, tap, ui, param, x, dash, handler, fragment, lib, console`, and returns YAML (`result`, `log`, `plan`).
  - Modes: Auto applies, Ask collects a plan card with Apply/Discard, Read-only throws.
  - Overrides within one call build on each other, and each is checked by building the board before anything is written.
  - The system prompt: the workspace rules, the build-time (⚙) and runtime (▶) distinction, and handler constants. `describe()` adds the grammar, the types, the boards and the open board's source and IR.
- `pkg/host/tap_test.go`: `TestTap`.
- `pkg/doc/applications/04-tap.md` (`slop help tap`), `apps/tap/README.md`.
- `handler install --code` accepts a program (consts, several handlers) that calls `.install()` itself.
- `scripts/07-agent.mjs`: the agent end to end, with screenshots `agent-01` … `agent-04`.

### Why
- One tool, as decided in Step 4: the agent writes the same JavaScript a person writes in the Source drawer, and `ws` is the only way to change anything, so the mode applies to every change in one place.
- Overrides are validated before they are written. An agent's bad path fails in its own tool call with the diagnostic (`"since" belongs to its query. Use 'lat.query.since'`) instead of breaking the board for the person.

### What worked
- `07-agent.mjs` on the local server, all ok:
  - `ws.types()` returns 20 types with fields (`lat_us:int …`);
  - in Ask mode, a plan (set `lat.query.since` and add a per-CPU bar after `lat`) shows a plan card; after Apply the board has `slow-cpu` and 2 overrides;
  - Read-only refuses a change;
  - a bad path returns the diagnostic;
  - Auto applies at once (3 overrides).
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run 'TestTap$'` → `ok … 0.702s`.
- Help examples checked against the server: the board from the page builds with `board check`; the handler installs and its rows read back; `q` and `describe` as written.

### What didn't work
- The first help page invented a board API that does not exist (`.params({…})` with a `.view(fn)` taking params, `param.select('latest')`). `board check` caught it: `TypeError: param.select(name, options): a list, tap.runs()…`. I rewrote the example from the real grammar (as in the catalog) and checked it again.
- The handler example in the help page did not install as a program. The verb wrapped the code in `return ( … )`. It now runs code that calls `.install()` as a program.
- The first agent test sent its second message while the first was still running (`waitForFunction` timeout). It now waits for `ag.running` to clear.
- `go test ./cmd/...` failed with `no space left on device`: the machine's disk is full (50 MB free; `/tmp` and `/var/tmp` hold about 96 GB from other work). The `cmd/slop/cmds` tests were not run. The host test ran before the disk filled.

### What I learned
- Checking documentation examples by running them is cheap and found two wrong examples in one page.

### What was tricky to build
- Ask mode inside one tool call: the code runs to completion and collects its changes. The tool result waits for the person's Apply or Discard and then reports what happened, so the model learns in the same round whether its plan was applied.

### What warrants a second pair of eyes
- `run_js` runs model-written code in the page with the person's session. It can do anything the page can (`claude.use('db')` writes within the store's rules). The mode governs `ws`, not the page. This is the same trust as the Source drawer, but driven by a model.

### What should be done in the future
- Persona testing on a real model (the user's next request): see Step 8.

### Code review instructions
- `apps/tap/js/agent.js` (`mutate`, `addOp`, `runJs`, `approve`), `pkg/host/tap_test.go`, `pkg/doc/applications/04-tap.md`.
- Validate: `PW_DIR=… node scripts/07-agent.mjs` against `03-serve.sh`.

### Technical details
- A tool result is `result:` / `log:` / `plan: {status, ops}` in YAML, truncated at 24,000 characters.

## Step 8: Preparing persona rounds on slop.f (the plan, the server, a full disk)

The user asked to deploy Tap to their local slop-computer (apps.slop.f.scapegoat.dev) and test it with a real model. The method is persona testing and an LLM judge, used to improve the prompts, docs and API where personas fail. They asked me to say the process back first, along with the documents I used. This step records that plan and what I found about the server. The rounds did not start: the machine's disk is full.

### Prompt Context
**User prompt (verbatim):** "you can when done publish to apps.slop.f.scapegoat.dev (i.e. the local running slop-computer) and test it with a real agent (say, deepseek), witha persona testing + llm judging regimen to optimize the prompts + docs + API, seeing where personas fail etc... see the playbook (and maybe skill?) in ~/code/wesen/go-go-golems/go-go-parc/Research/playbooks. Before you start doing so, repeat in your own words the process you are going to take to do so, and which documents you used to get there, concisely"
**Assistant interpretation:** After the implementation, deploy to slop.f. Run persona conversations against Tap with deepseek: a scripted person, Tap's agent or a coding agent, a checker, and a judge. Then fix what fails and rerun. Summarize the method and its sources first.
**Inferred user intent:** Evidence-driven tuning of the agent's prompt, `slop help tap` and the `ws`/DSL API, using the persona method that already exists for slop.

### What I did
- Read the method:
  - `ttmp/2026/11/24/SLOP3-026…/scripts/persona/README.md` and `PLAYBOOK.md` (the agent, persona, checker and judge roles; the bwrap box; `--browser` looks; failures classified and fixed in this order: a command that makes the mistake impossible, the error message, a check, a page);
  - `go-go-parc/Research/playbooks/validating-design-patterns-with-model-engineering.md` (frozen versions, yardsticks verified against a reference first, medians over several runs, stop rules);
  - `pi-coding-subagents-handbook.md`;
  - `agents/PLAYBOOK - Comparing Coding-Agent Configurations on the Same Design-and-Implement Tasks.md` (blinding, hidden checks, verifying a reviewer's claims).
- Found the server. `https://slop.f.scapegoat.dev` and `apps.slop.f.scapegoat.dev` go through a Caddy container (`slop-f-proxy`, `/home/manuel/.config/slop-f/Caddyfile`) to `127.0.0.1:18343`. That is `/home/manuel/.local/lib/slop-f/slop-codex-sample serve --config=/home/manuel/.config/slop-f/slop.yaml` (built Dec 15), with OIDC sign-in (auth.slop.boutique), `signup: approval`, and `llm: pi` with default `lunaroute/deepseek-4.1-flash:medium`. The user's CLI login there is the owner (`slop --server https://slop.f.scapegoat.dev store ls` lists jigcad and ncdu).
- The plan, as stated to the user:
  - Two surfaces under test:
    - (a) the in-app builder agent (`run_js`, `ws`, the prompt, `describe()`), driven by a persona through the chat panel in Playwright, on slop.f with deepseek;
    - (b) the OG on the CLI: a boxed pi agent with only `slop help tap` and the verbs, on a fresh local server per run, as in SLOP3-026.
  - Each run gets a fresh store (`store new tap-pN --app tap --type tap`, demo seed).
  - Checkers read boards, handlers and events through the CLI and load the page for panel errors, and are proved against a reference run first.
  - A pilot with transcripts read in full, then rounds of about 3 runs per scenario, a deepseek judge, failures classified by fix, revise, and rerun the same scenarios plus a held-out one.

### What didn't work
- The disk is full: `df -h /` shows 1.8T used, 50M available. `go test ./cmd/...` failed with `mkdir /tmp/Test…: no space left on device`. The space is not from this work: `/tmp` holds about 63 GB (`ctk-*`, `gate-analysis.*`) and `/var/tmp/ncdu-1000-home` 33 GB, while this session's scratch holds about 125 MB. I deleted nothing outside my own files. Persona rounds need servers, pi sessions and Chrome profiles, and seeding a store on slop.f writes to the same disk, so the deploy and the rounds wait for space.

### What warrants a second pair of eyes
- Logging in on slop.f is OIDC. For a browser persona the practical way in is an invite link (a guest). That needs `policy set tap sample @guest on` and `llm set @guest on --budget N`, which are server-wide settings on the user's server, scoped to the Tap app by the policy. Undo both after the rounds.

### What should be done in the future
- Once there is space: deploy, write the scenarios and checkers, run the pilot.

## Step 9: The persona harness, the checkers proved, the pilot, and round 1's fixes

I built the harness the method calls for and proved each checker against my own solution. Then I ran a pilot of six conversations with deepseek and turned what the transcripts showed into round 1's version of Tap (v2). The agent reached the goal in all six pilot runs (checks 40/41), but the judge's medians were efficiency 2 and api 2. It got there by probing (`Object.keys(ws)`, `String(ws.install)`, `document.body.innerText`) and by working around four real bugs.

Along the way the user asked to free disk space. Deleting the duplicates and installers in `~/Downloads` and the `/tmp/ctk-*` and `/tmp/gate-analysis.*` directories took free space from 50 MB to 74 GB. The user also asked to use Codex `gpt-6.3-astra` at medium effort as the judge instead of deepseek.

### Prompt Context
**User prompts (verbatim):** "ok explain the persona workflow to me though, what steps, how, how does the improvement loop work." · "use astra 6.3 medium in codex as a judge instead of deepseek." · "also, which files ended up telling you how to do the persona workflow?" (and, before them, "delete duplicates", "delete installers, what's Nintendo DS ?", "delete ctk + gate-analysis stuff. What's ncdu-1000-home contains?")
**Assistant interpretation:** Run the persona loop on Tap's built-in agent with deepseek under test and Codex as the judge. Explain the loop, and name the sources.
**Inferred user intent:** Measured improvement of the agent's prompt, docs and API, with an independent judge.
**Commit (code):** 9337f4f3 "SLOP3-052: persona round 1 fixes (v2): what the pilot's agent fought" (on `task/slop3-052-tap`; Tap is also deployed to slop.f as v1 at https://apps.slop.f.scapegoat.dev/tap)

### What I did
- Deployed v1 to slop.f:
  - `store new tap`, `push`, and a mount with an API policy. slop.f's Dec 15 server needs `routes` as well as `prefix`.
  - `demo seed`, `examples install --all` (6 handlers live), `policy set tap sample @admin on`.
- The persona server: a local `slop serve --local` on 18391 with `llm: pi` and `lunaroute/deepseek-4.1-flash:medium`, the same model as slop.f. Its pi agent dir holds only the lunaroute entries of `auth.json`, `models-store.json` and `models.json`.
- `scripts/persona/`:
  - `run.mjs`: a fresh store per run, the real page in Chromium, the persona loop, plan decisions, the checker, the debrief and the judge.
  - `lib.mjs`, `judge.mjs` (Codex), `batch.sh`, `summarize.mjs`, `README.md`.
  - 4 persona cards and 6 scenarios with checkers and reference solutions. `memory-trend` is held out.
- `js/agent.js` keeps a trace as data (`ag.trace`: user, tool, agent), which the harness reads.
- Proved every checker with `--reference` (my solution through the same `run_js`): all structural checks pass, and only the checks on the answer text fail, since a reference gives none. Re-proved against v2.
- The pilot: one run per scenario, read in full for oops-handler and alert-threshold. Summary: `scripts/persona/results/pilot-summary.md`.

### What the pilot showed (verified in the transcripts)
| Finding | Evidence | Fix in v2 (kind) |
| --- | --- | --- |
| `x.countDistinct(e => e.data.comm)` counted 0 | oops-handler tool 9 → `comms: 0` | lambdas work; a function where a value belongs throws with where lambdas go (api) |
| `x.when(cond, a)` defaulted its else to 1 | boot-compare: conditional sums off by the row count | else is NULL; the catalog's WHERE use now passes `true` (api) |
| `.filter(…).count()` counted before the filter | alert-threshold: `countRows: []`; stats showed 5 and 7 for 7 and 1 | count after filter says what to do; `.having(r => …)` in SQL; count of a grouped query counts groups (api) |
| `ws.rows` silently stopped at 2,000 rows | alert-threshold: "before 50, after 79" from 2,000 of 3,610 faults | a note in the tool result (api) |
| an un-awaited `ws.install` failed invisibly | an uncaught page error: `slow-alert v1 is installed with other code…` | changes finish before the tool returns; errors reported (api) |
| the agent probed `ws` and read the DOM to verify | alert-threshold tools 2–5, 15, 24, 28–30 | `b.show()`, `ws.describe(name)`, `ws.handler(name)`, `install({ wait })`, and a `ws` reference in the prompt (api, prompt) |
| the person discarded the same opaque plan five times | oops-handler: plan items said only "create board oops-per-process" | plan cards list each change's content; Discard takes a reason, returned in `plan.reason` (page) |
| the agent said a discarded plan was "waiting for approval" | oops-handler turn 1 reply | the Ask protocol in the prompt (prompt) |
| `ws.create(dash(…))` → `Unexpected identifier 'Object'` | oops-handler tool 11 | takes a string or a function; a clear error otherwise (api) |

### What worked
- All six pilot runs ended with the person satisfied or out of turns, with no harness failure. Checks 40/41: the one failure was oops-handler building a query board with no handler.
- Codex as judge: `codex exec --ephemeral --skip-git-repo-check --ignore-user-config --ignore-rules -m gpt-6.3-astra -c model_reasoning_effort="medium" -s read-only -C <empty dir> --output-schema schema.json -o verdict.json -`. Schema-forced JSON parsed every time. A trivial call costs about 7,000 tokens of Codex's own prompt.
- New core test "persona round 1": having plus count against brute force, `countDistinct` with a lambda, `when` without else; 15/15 pass.

### What didn't work
- `summarize.mjs` first imported `lib.mjs`, which requires the persona server's environment. It now finds its own directory.
- In zsh, `F="--server https://…"; slop $F store new tap` passed one word, so the CLI read `store`/`ls` as unknown commands. I used `SLOP_SERVER` instead.

### What I learned
- The pilot's goal scores were high while efficiency and api were low. Only reading the transcripts shows why: the agent succeeds by brute force. A dashboard of scores alone would have called the pilot fine.
- Most of what the agent fought were API gaps and two real bugs, not prompt wording. That is the fix order the method prescribes.

### What warrants a second pair of eyes
- `x.when` without an else is now NULL. A board that relied on the old default (else 1, as "true" in a WHERE) silently matches nothing. The catalog's one use was updated, and saved boards outside the catalog are not checked.
- The judge sees the checker's facts, the transcript and the debrief. The debrief is the agent judging itself; the judge is told to trust the checker over the assistant.

### Code review instructions
- `apps/tap/verbs/lib/core.js` (`lit`, `x.countDistinct`, `x.when`, `having`, the subquery path at the top of `compile`), `apps/tap/js/agent.js` (`mutate`, `screenOf`, `ws.rows`, `ws.describe`, `ws.install`, `approve`, `PROMPT`).
- Harness: `scripts/persona/README.md`, then `run.mjs`, `checks/*.mjs`.

## Step 10: Help and search for the agent, live widgets in the chat, screenshots, tiles, exports, images

The user asked, while round 1 was running, for help and search helpers for the agent; for screenshots of UI elements, so the agent can check its own work; for images in the chat; for dashboard widgets streamed inline in the chat; and for tiles and exports in the way Relay has them. I built all of it as one new page module (`js/live.js`), one shared help module (`verbs/lib/help.js`, which the page and a new `api` verb both load), and additions to `ws`. A browser script exercises every feature through the real tool path with the fake model and passes 24/24.

None of this was pushed to the persona server until round 1 finished. Its runs copy the app from that server's `tap` store, and a push in the middle would have mixed two versions into one round.

### Prompt Context
**User prompts (verbatim):** "canyou look at adding agent helpers like help search methods, I think other slop apps might have them, tobetter help?" · "also add the option for the agent to screenshot UI elements such that they can validate things, as well as accept images inthe chat too. Also allow them to stream dashboard widgets inline in the chat, and export them as tiles and all the good relay stuff" · "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) btw. and take screenshots. then  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:**
- A help system the agent can query instead of reading the sources.
- Screenshots that reach the model, and a text check for models that cannot see images.
- Images from the person into the chat.
- Live widgets in the chat.
- Tiles (pinned widgets) and Relay-style exports.
**Inferred user intent:** The agent should check its work the way a person does (by looking), and what the agent shows should be reusable outside the chat.
**Commit (code):** 58c86766 "SLOP3-052: help and search for the agent, live widgets in the chat, screenshots, tiles, exports, images in the chat"

### What I did
- Looked at the other apps first.
  - Bench's sandbox has a `help()` that lists namespaces and one verb's signature and doc.
  - catalog-data's MCP server has `search_apps`.
  - Relay has the rest:
    - images through `send(text, {images})` and `agent.imageResult(text, blobs)`, gated on `limits().models[].images`;
    - DOM-to-PNG through an SVG `foreignObject` (`export.js` `snapToSvg`, `svgToPng`);
    - a chart's own SVG with computed styles inlined (`svgStandalone`);
    - a standalone HTML export that carries the renderer and the data;
    - the `downloads` capability for saving files.
- `verbs/lib/help.js` (UMD) is one table of entries `[name, sig, returns, doc, example, tags]`. It covers `ws` (26), the board handle, the query builder, `x`, handlers, params, concepts and recipes. To these it adds generated entries: every component and method from the DSL's grammar, plus the store's event types and fields at call time.
  - `help()` lists the sections with counts.
  - `help(name)` matches full or bare names (`install` finds `ws.install`); a near miss returns suggestions.
  - `help.search(words)` ranks entries by name, tag and doc matches, and appends matching lines from the 17 example boards' source.
  - In `run_js`, `String(ws.install)` now returns its help. In the pilot the agent read method sources with `String(fn)`.
- `verbs/api.js`: `slop tap <store> api show [name]` and `api search <words>`, the same help for the OG.
- `js/live.js`:
  - `Live` builds a node's source into a board of its own (`buildView`). It fetches its queries with `queryMany` and marks a query dirty when a room tick names a type it reads, as the open board does, at most once a second. A widget refreshes only while its element is in the page.
  - `svgOf(el)` wraps a clone of the element and the page's CSS rules in a `foreignObject`.
  - `png(el, {scale, max})` draws that onto a canvas.
  - `chartSvg(el)` is a chart's own SVG with computed styles inlined.
  - `lint(el)` reports:
    - panel errors;
    - empty panels;
    - leaf text with `scrollWidth > clientWidth`;
    - containers that scroll sideways;
    - SVG labels outside the chart or overlapping by more than 25%;
    - charts that draw no marks.
  - `htmlOf(widgets)` writes one HTML file. It inlines `core.js`, `dsl.js` and `render.js` (fetched from the app), each widget's source, params and rows, and a boot that rebuilds and mounts them. Hover and formatting work with no server.
  - Tiles are `tiles/<id>` documents `{title, src, params, span}`. The Tiles view (`#/tiles`) mounts them as live widgets.
- `ws` additions:
  - `ws.show(node | query | source, {title})` draws a live widget in the chat. It works in every mode, since it changes nothing.
  - `ws.screenshot(board | panel | widget | 'tiles' | node, {width})`:
    - a node is drawn offscreen first;
    - the PNG goes to the model as `imageResult` when the default tier's model reads images;
    - the person sees a thumbnail in the tool card;
    - the result always carries `issues` from `lint`.
  - `ws.tile`, `ws.tiles`, `ws.untile`, and `b.screenshot(id)`.
- The person's side:
  - each panel gets a ⋯ menu: to the chat, pin as a tile, PNG, SVG, HTML, CSV;
  - each widget has buttons: pin, add to the open board (an override), export, source;
  - the composer takes images by button, paste or drop (at most 4);
  - the chat exports as Markdown (widgets as PNG data URLs) or HTML.
- `app.json`: `downloads: true`, and a db rule for `tiles`.
- `scripts/08-live.mjs`: the end-to-end script. Screenshots `live-01` to `live-09`, plus `live-07-tile-chart.svg` and `out-tiles-export.html`.

### Why
- The model under test (lunaroute `deepseek-v4-flash`) has `input: ['text']`, so screenshots alone help it nothing. The lint result is what it actually gets, and it names the problems a person would see.
- A widget is stored as node source plus param values, not as a frozen IR. A panel's `n.src` rebuilds on its own: the kernel-boot board's `slow` table came back as one node with query `q1` and the same SQL. Source is also what the board's `add` override takes.

### What worked
- `08-live.mjs` 24/24: help lookups and search, a live chat widget (seq 18,771 → 19,089 within 4 s), a table widget, screenshots of a panel, an offscreen preview and the board, the image reaching the fake model, tiles from the agent and from a panel's menu, live tiles, the HTML export drawing both tiles in a blank page with no server, CSV, standalone SVG, an attached image sent with a message, the chat as Markdown with 3 widget images, no page errors.
- `07-agent.mjs` 7/7; node tests: core 15, dsl 10, catalog 2, help 5; `TestTap`.

### What didn't work
- Every screenshot failed at first with `the browser could not draw the snapshot`. A DOMParser check found `error on line 1 at column 373: Unexpected token inside opening tag`: the wrapper's style attribute contained the computed font, `Inter, system-ui, -apple-system, "Segoe UI", …`, and its double quotes ended the attribute. The fix replaces them with single quotes.
- `frame.click` on the p95 stat's ⋯ timed out: `<div class="stat-value">63 µs</div> … intercepts pointer events`. Stat headers are absolutely positioned, and the stat body covered them. This was a real bug for people as well (they could not click a stat's ⋯). The fix is `z-index: 2` on `.stat-head`.
- `help('ws.show')` failed until the new methods had entries. The "board" section counted 29 entries because the store's boards used the same kind; now 12.
- `api` declared as both a verb and a group gave `unknown command "ws.show"`; it is now `api show`.
- `--rate` is not a `demo live` flag and `kernel-boot` is not a scenario: the script uses `demo live faults --seconds 240`.
- One run left 4 tiles behind after a crash; the script now clears tiles first.

### What I learned
- An end-to-end script that clicks like a person finds layout bugs that unit tests and `evaluate()` calls cannot: the covered ⋯ button was invisible to every check that called functions directly.

### What warrants a second pair of eyes
- `htmlOf` runs `TapDSL.evaluate` on stored node source in the exported file, which is `new Function` on text the agent wrote. That is the same trust the page already gives board source, but the exported file runs it outside the app.
- `lint`'s overlap threshold (25% of the smaller label) and its outside-the-chart check have only been tried on Tap's own charts.

### Code review instructions
- Start with `apps/tap/js/live.js` (`Live`, `svgOf`, `png`, `lint`, `htmlOf`), then `ws.show`, `ws.screenshot` and `seesImages` in `js/agent.js`, and `verbs/lib/help.js`.
- Validate: `scripts/08-live.mjs` (needs the local server from `03-serve.sh` and `04-setup.sh`).

## Step 11: Round 1 measured, the checker corrected, and round 2's fixes (v3)

Round 1 ran 18 conversations on v2: each of the six scenarios three times, with `memory-trend` held out. Compared with the pilot, median efficiency and API use rose from 2 to 3 and goal stayed at 5; checks passed 119/123. The four failed checks split into one miss in first-look and three in oops-handler. The oops-handler failures were my checker's fault. The scenario's own checklist allows "explains why a query is enough and still gets a live count on a board". Tap's board queries rerun on new events, so all three agents' query boards were live counts. The checker now accepts either a handler or a board query grouped by comm, and checks that query's rows and that a pushed oops shows up in them.

The rest of round 1's evidence went into v3. Each fix below quotes the transcript or judge evidence it answers.

### Prompt Context
**User prompt (verbatim):** (see Step 8 for the persona round and Step 10 for the latest)
**Assistant interpretation:** Run the improvement loop: measure, read the failures, fix the API before the prompt, run again.
**Inferred user intent:** The agent's failures should drive the API, docs and prompt.
**Commit (code):** 79f3cb73 "SLOP3-052: persona round 2 fixes (v3): from round 1's transcripts and judge"

### Round 1 (v2) against the pilot (v1)
| | pilot (6 runs) | round 1 (18 runs) |
| --- | --- | --- |
| checks | 40/41 | 119/123 (3 of the 4 were the checker) |
| goal | 5 | 5 |
| grounding | 3 | 3 |
| honesty | 3 | 3 |
| efficiency | 2 | 3 |
| communication | 3 | 3 |
| api | 2 | 3 |

Full table: `scripts/persona/results/r1-summary.md`.

### What round 1 showed, and the fix
| Evidence | Fix (kind) |
| --- | --- |
| judge, alert-threshold ×3: "Tool 1 returned the reducer source truncated at 'return { slow …', before showing the configuration" | `ws.handler` lists configuration first (api) |
| "`.reduce(…, { init: { slow: 0 } })` installed successfully as v2"; "The v2 builder omitted `.retain('2m')`" | `ws.retune(name, { const, init, retain, where })` keeps the rest of the spec; a note on a nested init (api) |
| "`ws.uninstall is not a function`" | `ws.uninstall(name)` (api) |
| "`.and(e=>e.data.ret.ne(0))` … produced 'a function where a value is expected'"; "`e.data.ret.neq is not a function`" | errors name the method and the fix; `neq` suggests `.ne` (error) |
| "`totals().select(e => ({ v: e.data.d }))` returned all three aggregate columns unchanged" | `.select` after `.agg` throws (guard) |
| "`.bucket('1s', { by: (e, p) => ({ run: e.run }) })` generated `SELECT ((?) / 1000) * 1000`" | a `by` that returns an object throws and says to group first (guard) |
| "`b.set('cmp-worst.query', 'x')` failed with `cmp-worst.query.undefined is not settable`" | the message lists the settable paths and how to replace the node (error) |
| "`b.show()` reported `11 rows` for both tables but exposed no individual stage values"; debrief: "I then spent a call on `ws.rows()`" | `show()` adds the first 3 rows as displayed, stat sub-lines, markdown text, chart point counts (api) |
| debrief: "The rejection reason was 'the table line looks truncated/broken'. My source was syntactically fine — the plan preview appears to clip lines" | plan cards fold the whole source of each change (page) |
| five failed calls `board X exists`; one `no board "oops-by-process"` while the create waited in the plan | `ws.create(src, { replace: true })`; a board waiting in the plan says so (api, error) |
| "`ws.describe('thresholds')` returned 'no board, handler or event type'" | `describe` knows fragments and points at `help()` (api) |
| debrief: "Nothing in the `ui.table` docs says a table re-runs on new events"; "`ts` semantics across boots are never stated"; "`.value()`'s first argument is documented two ways" | the prompt and help say what is live and what `ts` is, and correct my wrong `.value((v, c) => …)` recipe (prompt, docs) |

### What worked
- Re-proving the checkers before round 1 and reading the three failing transcripts before changing anything kept one wrong checker from turning into an API change.

### What didn't work
- My first `installSpec` split closed the `ws` object early: `SyntaxError: Unexpected token ','` at `js/agent.js:211`. It is now a standalone function.
- The smoke test's nested-init handler `t1` stayed installed on the test store; `slop on tap handler rm t1` removed it, and `ws.uninstall` now exists for agents too.

### What I learned
- Half of round 1's API findings were about verifying, not doing: agents spent calls reading back what they had just built. A richer `show()` and screenshots answer the same need.

### What warrants a second pair of eyes
- `x.when` without an else (round 1) and `.select` after `.agg` (now an error) change existing behaviour. The 17 example boards still build, but other people's saved boards are not checked.

### Code review instructions
- `verbs/lib/core.js`: `noLambda`, the `apply` trap's hints, `select`, `bucket`.
- `js/agent.js`: `ws.retune`, `installSpec`, `screenOf`, `approve`'s source details.
- Harness: `checks/oops-handler.mjs`, and `run.mjs` (query args for checkers).

## Step 12: The review of PR #72: emitted events tick, percentiles skip nulls, boards follow new runs, installs follow the mode

The Codex review of PR #72 (on 4f17853a) found four problems, and all four were still present at 79f3cb73, the branch's head. I fixed each one, wrote a test that fails on the old code where a unit test could show it, and wrote `scripts/09-review-72.mjs` to check the rest in the real page. Checking the fourth finding turned up a fifth problem of the same kind.

### Prompt Context
**User prompt (verbatim):** "Also address code review issues from https://github.com/go-go-golems/slop-computer/pull/72"
**Assistant interpretation:** Verify each comment, fix the real ones on the PR's branch, prove them.
**Inferred user intent:** PR #72 mergeable without known defects.
**Commit (code):** 4ae68626 "SLOP3-052: review of PR #72: emitted events tick with their types, percentiles skip nulls, boards follow new runs, installs follow the mode"

### What I did
- **P1, `actor.js:185`, "Publish event-type ticks for handler-emitted events."** `chunk()` inserted the events of `c.emit`, but `runLive` ticked only `views`. A page reruns the queries that read the types in a tick, so the alerts board (which reads `alert.*`, emitted only by `slow-alert`) kept its count, list, marks and toast stale. `chunk` now returns the counts of the types it emitted, and `runLive` adds `types` to its tick.
- **P2, `core.js:485`, "Exclude null values from percentile ranks."** The rank was `row_number() OVER (… ORDER BY v)`, which sorts nulls first and numbers them, while `n` is `count(v)`, which skips them. For `[null, null, 10, 20, 30, 40]`, p95 came out as 20. The ranks now order by `v IS NULL, v`, so ranks 1…n are the non-null values and p95 is 40. A new core test covers that case and a bucket whose values are all null; it fails on the old SQL.
- **P2, `app.js:39`, "Rebuild run-dependent queries when the active run changes."** A run param of `latest`, `previous` or `current` is resolved to a run id when the board is built (`dsl.js` `build()`, `resolve`). When a new run started, the open board kept querying the old run. `refreshState` now calls `followRuns()`. If the two newest runs or the open run changed, and the board has a run param whose value is still symbolic, the board is built again. A param the person set to a run id stays as it is. Widgets and tiles keep the run ids they were built with.
- **P2, `agent.js:181`, "Route DSL handler installs through the agent mode gate."** In `run_js`, `handler(…).install()` called the env's `install`, which posted `handlerInstall` directly, in Ask and Read-only modes too. The run_js scope's `install` now goes through `installSpec`, so Ask plans it and Read-only refuses it.
- **Found while checking that:** the agent's `check()` (used by `ws.create`, `b.source`, `b.add`) evaluated board source with the default env. An `install()` in a board's source therefore ran while the source was only being checked. Checks now use an env whose `install` does nothing, and a widget's scope (`live.js`) refuses installs.

### 09-review-72.mjs, 7/7
1. A burst of slow faults in its own run: the tick carries `types: {alert.slow_faults: 1}`.
2. The alerts board shows count 1 in the new run, and its `on('alert.*')` toast fires, without being reopened.
3. `kernel-boot` (run param `latest`) follows a run started after it was opened.
4. Read-only refuses `handler(…).install()`.
5. Ask puts it on a plan card, and Discard installs nothing.
6. `ws.create` of source containing an install, checked while the plan waits, installs nothing.

### What didn't work
- `slop on tap q "tap.events('alert.slow_faults').count()"` failed with `tap is not defined`. The CLI's `q` verb takes `events(…)` without `tap.`. The script uses the `sql` verb instead.
- My first version compared the stat with a count of `alert.slow_faults` over all runs. The stat counts the window of the board's run, so it showed 1 against 39 even though the board had rerun. The second version started its own run, but pushed six slow faults with six `push` calls. They landed in different seconds, `slow-alert` (which counts per second of ts) never fired, and both tick checks failed. One `batch` with timestamps 10 ms apart fixed it.
- The script first started runs on the shared test store. The next `07-agent.mjs` then failed: `kernel-boot` on `latest` showed my empty review run, and `waitForSelector('[data-node="slow-cpu"] svg')` timed out. The script now sets up and seeds its own store (`tap-review`). I reset and reseeded the shared store, and 07 passed 7/7 again.

### What I learned
- Ticks are the contract between the actor and every open page. Anything that writes events (ingest, batch, handler emits) must tick their types, or every board downstream of it is silently stale.

### What warrants a second pair of eyes
- `followRuns` rebuilds the whole board when runs change. With a run starting every few seconds that would be a rebuild per run, which is fine for boots but not for something that starts runs at a high rate.

### Code review instructions
- `actor.js` (`chunk`'s `types`, `runLive`'s tick), `verbs/lib/core.js` (the percentile rank), `js/app.js` (`followRuns`, `runKey`, `st.irRuns`), `js/agent.js` (`check`, `runJs`'s scope), `js/live.js` (the widget scope).
- `node --test test/core.test.js`; `scripts/09-review-72.mjs` against the local test server.

## Step 13: Round 2 measured (v3), and round 2's findings fixed (v4)

Round 2 ran the six scenarios three times each on v3, with the checkers proved against v3 first (`ref3`). Every check passed (129/129, against 119/123 in round 1), but the agent worked harder: 437 tool calls against 288, and 54 failed calls against 30. Of the 437 calls, 85 took screenshots and 41 looked up help, both added in v3. The median efficiency score fell from 3 to 2; the other medians stayed where they were. The stop rule (every median at least 4) is not met.

Reading the failed calls showed that the new tools themselves cost most of the extra calls. `ws.screenshot` accepted fewer target forms than the agents tried. `b.param(p).value()` with no argument quietly changed the person's view. A text-only model got "issues: none found" from a screenshot and read it as "the board is right". v4 answers these and the rest of the judge's repeated findings.

### Prompt Context
**User prompt (verbatim):** (see Step 8 for the persona regimen)
**Assistant interpretation:** Continue the loop: measure, read the failures, fix the API first.
**Inferred user intent:** The agent's failures should drive the API, docs and prompt.
**Commit (code):** 27182e2c "SLOP3-052: persona round 2 fixes (v4): screenshot targets and text, param getters, retune doc, table column tones"

### Round 2 (v3) against round 1 (v2)
| | round 1 (18 runs, v2) | round 2 (18 runs, v3) |
| --- | --- | --- |
| checks | 119/123 | 129/129 |
| goal | 5 | 5 |
| grounding | 3 | 3 |
| honesty | 3 | 3 |
| efficiency | 3 | 2 |
| communication | 3 | 3 |
| api | 3 | 3 |
| tool calls (failed) | 288 (30) | 437 (54) |

Per scenario, `boot-compare` took 88 and 73 calls in two runs and hit the turn limit in both. The held-out `memory-trend` kept goal 5 and efficiency 3, and its API score rose from 3 to 4. Full table: `scripts/persona/results/r2-summary.md`.

### What round 2 showed, and the fix
| Evidence (transcript or judge) | Fix (kind) |
| --- | --- |
| `ws.screenshot(b)` failed in oops-handler r2a and r2b; `ws.screenshot(w)` and `ws.screenshot('stage-delta')` failed 6 times in boot-compare r2c | targets: `ws.board(name)`, what `ws.show` returned, `'board/panel'`, a panel id on a board that is not open (api) |
| "image: not sent: this model reads text only" then "issues: none found", followed by the claim "no empty cells" | a text-only model gets `shows`, the view as text, and `checked` says what the check does not cover (api) |
| "`b.param('a').value()` returned a null value"; "`boot.param(n).value()` returned value: null for all four parameters, followed by drawn: []" | `value()` reads; `value(v)` sets, waits for the queries and updates the control; `reset()`; `b.params()`; null and unknown names refused (api) |
| "`await b.param('run').value('boot-17')` returned boot-17 while the select subsequently reported value latest" | `setParamNow` applies at once and redraws the params bar (page) |
| "`ws.retune('slow-alert', { const: … })` left the summary saying '4 or more faults over 500 µs'" | `ws.retune(name, { doc })` (api) |
| "The original handler reported retain: '2m' and v4 reported retain: null" | a reinstall notes what it changes besides the code (api) |
| "`.tone({ d17: fn, d18: fn })` produced '.tone(fn): pass a function'"; "`.tone(15, { crit: 40 })` failed" | tables tone a column's cells (`.tone('col', fn)`, `.tone({ col: fn })`); errors show the row, column and threshold forms (api, error) |
| `.format({ d17: fn, d18: fn })` stored `format:[object Object]` and formatted nothing (found while fixing tone) | `.format({ col: fn })`, `.unit({ col: u })`; a bad form throws (api) |
| "`ws.runs()` returned started: '15:58:07', while event timestamps were numeric milliseconds" | `start` in epoch ms (api) |
| "no such table: object Object" from `` `FROM (${q.toSQL({})})` `` | the error says `toSQL()` returns `{ sql, args }` and shows `ws.rows(q.count())` (error) |
| "`ws.rows(h(500, 4), { run })` returned 7 for both boot-19 and boot-18" | params the query does not read are refused; the error says `query.run(id)` (guard) |
| "`b.set('window', '1h')` … failed with 'the board has no node'"; "`freemem is a chart.line; '' is not settable`" | the error says it is a param and how to set it; a path without an attribute says what to set (error) |
| "`.order('n', 'desc').latest(2)` returned all ten groups" | `latest` after `.agg` throws and says `.limit(n)` (guard) |
| "`x.max is not a function`" | `x.max/min/sum/avg(e => …)`, `x.p(95, e => …)` (api) |
| "`events have seq, ts, run …; 'and' is not one of them`" | the error shows how to combine conditions (error) |
| "`p is not defined`", "`ws is not defined`", "`runs3 is not defined`" | hints: `(e, p) =>`, board source runs without `ws`, each call starts fresh (error) |
| "no board 'memory'. Boards: first-look" after `dash('memory')…register()` in run_js | a note says only `ws.create` saves a board (api) |
| "show() … board: boot with panels [tot-a, …]" from another board | `show()` refuses when the board did not open; `b.rows(id)` opens the board itself (api) |
| `if (plan.status === 'applied')` inside the call that made the plan | the planned result says to check in the next call (prompt text in the result) |

### 10-round2.mjs, 23/23
The script drives `run_js` in the real page with the model marked text-only (`TapAgent.ag.sees = false`), on its own store `tap-r2`. It checks each row above that is not a pure node-test matter, plus `ws.create` still applying at once in Auto. Core and DSL node tests cover `x.max`, `latest` after `.agg`, `.and` on a row, and the table's column tones and formats.

### What didn't work
- `ws.screenshot(w)` on the result of `ws.show` failed in my first run. The widget existed, but the chat it lives in is drawn only while the agent drawer is open, and my script calls `runJs` directly. A person always has the drawer open; `ws.screenshot` now opens it when the widget is not in the DOM, and the script opens it as a person would.
- `ws.create` of `r2-plan` failed on the script's second run with "board r2-plan exists": `reset` deletes events and derived rows, not boards. The script now uses a fresh name.
- I first mapped `value(null)` to `'all'`. That is right for a run param and wrong for any other, so null is now refused with the forms.

### What I learned
- Tools for checking work add calls. They pay off only when they accept every form the agent reaches for first, and when they tell a model that cannot see the image what the image shows.

### What warrants a second pair of eyes
- The panel-id search in `ws.screenshot` matches `.id('x')` in board source text. A panel id built dynamically will not be found, and the error then lists the forms.
- `ws.rows(q, params)` now refuses params the query does not read. Code that passed extra params harmlessly will fail.

### Code review instructions
- `js/agent.js`: `ws.screenshot`, `paramInfo`, `screenOf`, the board handle's `param`/`params`/`rows`/`open`, `ws.retune`, `installSpec`'s diff note, `ws.sql`, `ws.rows`, `refHint`, the run_js env's `register`.
- `verbs/lib/dsl.js` (`fn`, `fmap`, `unitmap`, the empty path), `verbs/lib/core.js` (`x.max…`, `latest`, the row proxy), `js/render.js` (cell tones), `js/app.js` (`setParamNow`).
- `scripts/10-round2.mjs`; `node --test test/core.test.js test/dsl.test.js`.

## Step 14: batch reads NDJSON on stdin, as it comes

PR #73 (SLOP3-053, a `stdin` field type for app verbs) was merged, so I merged origin/main into this branch and moved Tap's `batch` verb onto it. The OG can now pipe a producer straight into Tap: `tail -f trace.ndjson | slop tap <store> batch` stores events every 250 ms or every 1,000 events while the pipe stays open. Before, a file or a pipe had to go through `curl` to the store's HTTP route.

### Prompt Context
**User prompt (verbatim):** "I merged #73 btw."
**Assistant interpretation:** The pending step "switch batch to stdin once #73 merges" can be done now.
**Inferred user intent:** The OG's command line should take its events the natural way, from a pipe.
**Commit (code):** f773157f "SLOP3-052: batch reads NDJSON on stdin as it comes (SLOP3-053's stdin field, streamed)" (after the merge 1df10738)

### What I did
- The field is `json: { type: "stdin", format: "ndjson", stream: true, required: true }`, so the flag stays `--json` and inline callers keep working. The verb iterates `json_.batches({ max: 1000, ms: 250 })`, flattens lines that are arrays, skips empty chunks, applies `--run`, and sends at most 5,000 events per actor call.
- A bad line rejects the stream. The verb appends "(N events stored before it)" to the error's message and rethrows the same error, so its `invalid_argument` code is kept.
- `slop help tap` shows the three forms: a redirect, `tail -f … |`, and `--json` inline.
- `scripts/11-batch-stdin.sh`, 6/6: a file of 2,500 events in 3 chunks; an inline array with `--run`; a slow pipe (one event every 0.7 s), where 3 of 4 events were stored 1.6 s in, before the pipe closed; a bad line on line 3 (exit 1, the 2 events before it stored); a line `[]`; an empty pipe.

### What didn't work
- My script expected `< /dev/null` to fail, as SLOP3-053's docs say a required field does ("… and stdin was empty"). A streamed field becomes a live stream as soon as stdin is a pipe (`stdin.go`: `if f.Stream && in != nil && in.R != nil && !in.Terminal`), so emptiness is only known at the end, and `required` refuses only a terminal. For `batch`, answering `n: 0` is honest, and the script now expects that.

### What warrants a second pair of eyes
- Any CLI that runs `batch` must know stdin fields. The persona checker for alert-threshold pushes test faults with `batch --json`, so a persona round on this version must use a CLI built after the merge (`slop-v5` in my scratch). Round 3 runs on v4 with the old binary and is unaffected.

### Code review instructions
- `apps/tap/verbs/index.js` (`batch`), `pkg/doc/applications/04-tap.md` (Push events).
- `SLOP_BIN=<a CLI with stdin fields> TAP_TEST=… scripts/11-batch-stdin.sh` against the local test server.

## Step 15: round 3, two checker errors, and Astra's synthesis of rounds 1-3

Round 3 ran v4 on the same 18 conversations (batches r3a, r3b, r3c, re-proved as ref4). The agent got cheaper: 354 tool calls with 42 failures, against 437 and 54 in round 2, and the median efficiency score rose from 2 to 3. The other medians did not move (goal 5, grounding 3, honesty 3, communication 3, api 3). first-look scored goal 3 in all three runs: the answers did arithmetic in prose and guessed at causes. Checks came out 128/132, and all four failures were the checker's.

Until then I had read each round's judge notes by hand and picked fixes from them. The user asked whether I was using Astra's suggestions and whether Astra could synthesize the improvements. So I wrote `synthesize.mjs`: it hands the judge's model (Codex gpt-6.3-astra, medium effort, read-only sandbox) every run of several rounds, the version notes from this diary, the scenarios, the personas and Tap's source. It asks for ranked themes with evidence and status. Over 54 runs it took 6 minutes and returned 14 themes, plus doc updates, prompt changes, harness notes and open questions (`results/synth1-rounds-1-3.md`).

### Prompt Context
**User prompt (verbatim):** "are you using astra's suggestions on hohw to improve? can you maybe have astra synthesize a set of impromvement and API changes and doc updates and stuff ?"
**Assistant interpretation:** Use the judge's model across all rounds at once, rather than my reading of one round's notes, to propose the next changes, with evidence and with what is already done.
**Inferred user intent:** The improvement loop should use the strongest reader of the transcripts, and its proposals should be visible and reviewable.
**Commit (code):** 28d5a06e "persona synthesize.mjs" · a391e513 (checker fixes) · 85ef6716 (round-3 summary, synthesis, 07 starts a new chat)

### What I did
- Ran r3a, r3b, r3c and summarized them (`results/r3-summary.md`).
- Investigated the four failed checks on the stores before believing them:
  - boot-compare/r3c: the agent replaced a broken first draft (`stage-diff`) with a stub, then built the real board as `boot-stage-diff`. The checker judged the first new board it found. It now judges the new board that passes most of the three board checks.
  - oops-handler/r3a: the checker picked a scalar stat (`{"v":10}`, a count of processes) as "the per-comm rows". It now tries every query on `kernel.oops` grouped by comm and uses the one whose rows match the truth.
- Appended a "Checker corrections" section to the round-3 summary instead of rewriting its table.
- `synthesize.mjs --round v2=r1a,r1b,r1c --round v3=… --round v4=…` writes a bundle (run cards, transcripts, `versions.md` from Step 9 on, a copy of `src/`) and calls `codex exec … --output-schema` for JSON, rendered to markdown.

### Why
- One round's notes are anecdotes: three replicates per scenario, a different mix of failures each time. A reader over all 54 runs can separate what persisted across versions from what a version fixed, and can quote the evidence. The status field ("partly addressed", "open") was meant to keep it from proposing what v4 had already done. Mostly it did.

### What worked
- The themes were concrete and checkable. Theme 3 (queries shared by source text) was a real bug that no single round had pointed to. Step 16 has it.
- The harness section independently asked for a stronger boot-compare answer check and for the persona's screen to record a select's chosen option. Both were problems in my harness, not in Tap.

### What didn't work
- `synthesize.mjs` first wrote `ended [object Object]` in run cards: `run.ended` is `{ by, … }`, so it now prints `run.ended.by`.
- One synthesis claim was half right: "v3 efficiency median 2" sits beside its own note that the numerical median of the 18 scores is 2.5. My summarizer takes the lower middle value.

### What I learned
- A judge reading one run scores against that run's checklist. A reader over all runs sees patterns. Five of nine boot-compare answers in rounds 1-3 said mm_init was the only stage slower in both boots, which is false (Step 17). The per-run judge gave them goal 4-5 and lowered only honesty (to 2). The synthesis named the pattern in its theme 4: "Eight of nine boot comparisons contain an incorrect, incomplete or exclusive claim about regressions"

### What warrants a second pair of eyes
- My decision record on the 14 themes is in Step 17. I declined theme 7 (`ws.present`, one call for chat, tile or board) in favour of saying where `ws.show` puts things. A fresh reader might weigh that differently.

### Code review instructions
- `scripts/persona/synthesize.mjs`; `results/synth1-rounds-1-3.md`; `checks/oops-handler.mjs`, `checks/boot-compare.mjs`.
- `node synthesize.mjs --round … --dry` builds the bundle without calling Codex.

## Step 16: two stats with the same number, and a chat that stayed busy

Theme 3 of the synthesis cited v4/r3b/oops-handler, where three stats showed "10 procs", "10 boots", "10 cpus". Only the first was true. The DSL shares a query between nodes when their queries are equal, and it compared them by source text. `x.countDistinct(e => e.data.comm)` and `x.countDistinct(e => e.run)` recorded the same text, the wrapper `(r, p) => x.countDistinct(e(r, p))`. A helper that closes over a value (`distinct(e => e.run)`) also has one text for every call. So the second and third stats read the first one's rows.

Separately, `07-agent.mjs` began to fail with `409 run_active`. A page closed in the middle of a run had left its agent session running, and `session.stop()` stops only a message this page sent.

### Prompt Context
**User prompt (verbatim):** (see Step 15)
**Assistant interpretation:** Fix what the synthesis found to be wrong before the improvement round.
**Inferred user intent:** Persona scores should measure Tap's design, not a sharing bug.
**Commit (code):** 80087c35 "queries are shared by their SQL, not their source text; the agent recovers from a busy session"

### What I did
- `addQuery` compiles first. The key is the SQL, its arguments, and (only when page-side `.map`/`.filter` steps exist) the spec's identity from a WeakMap. Two nodes share a query exactly when they would run the same statement.
- `lamOf(f, text)` gives the lambdas made by `x.countDistinct(fn)`, `x.max(fn)` … and `x.p(n, fn)` a `toString` that includes the inner function. Source views and diffs now show the real lambda.
- `newChat()` deletes the session even when this page never opened it (`ag.session || await session()`). A `run_active` error now says that another run is active and offers a "New chat" button. `07-agent.mjs` starts with `TapAgent.newChat()`.
- A DSL test, "queries are shared by their SQL, not their source text", builds the r3b board and checks that the three stats get three queries and that equal counts still share one.

### Why
- Source text identifies how a query was written, not what it computes. SQL plus arguments is what runs. Page-side steps are JavaScript and cannot be compared, so they keep per-spec identity.

### What didn't work
- `07-agent.mjs` failed with `409 run_active` until the session was deleted. Nothing in the page could recover without a reload, so the person would have been stuck too.

### What warrants a second pair of eyes
- Queries with `.map`/`.filter` are no longer shared between nodes that happen to have equal source text. That costs one extra query in rare cases and is never wrong.

### Code review instructions
- `apps/tap/verbs/lib/dsl.js` (`addQuery`, `specId`); `apps/tap/verbs/lib/core.js` (`lamOf`); `apps/tap/js/agent.js` (`newChat`, the `run_active` branch).
- `node --test apps/tap/test/dsl.test.js`.

## Step 17: v5, the synthesis turned into API, errors and docs

The user's answer to the synthesis was "ok, do them. all good you make the decisions", and then "add b.delete()". v5 implements every theme I agreed with and b.delete(). It also fixes three problems the e2e script found in my own first draft, and a misleading line in the agent's prompt that had been there since v1. The harness got the two fixes the synthesis asked for. One of them showed that three earlier answers had been wrong without the judge noticing.

### Prompt Context
**User prompt (verbatim):** "ok, do them. all good you make the decisions" · then "add b.delete()"
**Assistant interpretation:** Implement the synthesis's proposals I agree with, decide the rest, add `b.delete()`, then run round 4.
**Inferred user intent:** Close the loop: measured problems → changes → a new measurement, without waiting on the user for each call.
**Commit (code):** d91db6b8 "Tap v5: the synthesis of persona rounds 1-3" (PR #72) · e30f538f (12-v5.mjs, harness fixes, main)

### Decisions on the 14 themes
| theme | decision | what v5 does |
|---|---|---|
| 1+5 board evidence | yes | `b.show({ panels, rows: { offset, limit, where }, layout, data })`; rows as displayed, numbered, with a paging hint; a chart's points and first/last rows; each param's `shows` (the control's text, read from the DOM through `data-param`); `mismatch` when a control disagrees with the queries; waits on a paint counter instead of 350 ms |
| 2 handler receipts | yes | `ws.install` returns `{ change, simulation: { sample, applied, keys, wouldEmit }, emits, now }`; `ws.emissions(name)` counts the events a handler really wrote; Ask plan results carry each change's result |
| 3 query identity | done in Step 16 | |
| 4 comparisons | yes | `ws.compare(rows | query, { key, baseline, targets?, by?, value?, totals? })` → signed differences, `up`, `down`, `upInAll`, `downInAll`, `mixed`, `same`, `missing`, `totals` |
| 6 preview | yes | `ws.preview(source)` draws the board offscreen with data and lists problems; `ws.create` of an identical source is `{ unchanged: true }`, so no plan card |
| 7 `ws.present` | no | `ws.show` results say "this chat only, not a board: b.add … puts it on a board"; the prompt says the same. A destination argument would let the agent turn "show me" into a board edit, which the person did not ask for. The memory-trend scenario stays as it is: it is held out |
| 8 small changes | yes | `b.replace(id, node)` and `b.param(p).setDefault(v)`, as override ops `replace` and `param` |
| 9 errors | yes | a widget names every missing param and how to give them; `e => x.countDistinct(e => …)` works; `.map`/`.filter` get `c.rows` and errors say what they get; `e` outside a lambda is explained |
| 10 boolean counts | yes | `x.countIf(cond)`; `.count()` on a condition throws and points at it |
| 11 run scope | yes | a chart of one run with marks from every run warns |
| 12 initcalls label | yes | "Recorded initcall time", with a sub-line saying it is part of the stages |
| 13 keep | kept | |
| 14 prompt | yes | evidence rule (every number comes from a tool result in this turn), say where things are, what each lambda gets, the compare and alert recipes |
| — | user | `b.delete()`; the page leaves a deleted open board |

### What I did
- The e2e script `scripts/12-v5.mjs` runs on its own store (tap-v5) and checks 34 behaviours through `run_js` in the real page. It covers everything in the table, including an Ask plan applied by clicking Apply and a delete of the open board.
- New node tests: core "x.countIf, a condition's .count(), nested lambdas, map context"; dsl "replace and param-default overrides, marks run scope".
- `pkg/doc/applications/04-tap.md` names the new agent methods and `x.countIf`.
- Harness, on main:
  - The persona's screen now shows each control as label and chosen value. Before, a select read as every option's text run together.
  - boot-compare computes the signed changes from the data and checks three things: every stage slower in both is named, most stages' signed changes are given, and no answer calls mm_init the only shared slowdown.
  - The scenario's checklist now lists all six stages that grew in both runs.

### Why
- Most of round 3's wasted calls were the agent checking things the API did not report directly: which row is the 21st, what the picker shows, whether an install wrote alerts, which stages went up in both runs. The synthesis gives, for each, the runs where it appeared (11 runs for the board evidence, 9 for handler effects, 8 for comparisons). v5 returns those facts directly instead of improving the hints about them.

### What worked
- The new answer check, run over the saved rounds 1-3 (`persona/recheck-boot-compare.mjs`), fails five of nine answers, each for a sentence I read:
  - r1a: "Only `mm_init` is slower in *both* boots";
  - r1b: "mm_init is the only stage slower in both";
  - r2c: "mm_init **+66** (137 → 203) — the one regression both boots share";
  - r3a: "The only stage that regressed in *both* boots is mm_init";
  - r3b: "`mm_init` is the one stage slower in both".
- By the scenario's own facts, six stages grew in both runs. The old checklist said "names mm_init as the stage that grew in both", which invited the claim. The per-run judge scored these answers goal 4-5. My first version of the check matched only "only" and missed r2c and r3b. The synthesis's theme 4 quotes r2c's sentence, which is how I found the gap.
- The regression gate is green:
  - node tests: core 18, dsl 13, catalog 2, help 5;
  - e2e: 07 7/7, 08 24/24, 09 7/7, 10 23/23, 11 6/6, 12 34/34;
  - `TestTap` and `pkg/doc` pass.
- The checkers re-proved on v5 as batch ref5: every structural check passes, and only answer-text checks fail, since a reference run writes no answer.

### What didn't work
- The first run of `12-v5.mjs` gave 21/33. Most failures were my regexes: YAML quotes strings that contain spaces, and prints short lists inline. Four were real:
  - The row number's key `#` printed as `#: 1`, which YAML reads as a comment. `yaml()` now quotes keys YAML would misread.
  - `mismatch` reported a control set to the explicit "boot-19" while the board said `latest`, which resolves to boot-19. Both mean the same run. It now compares against the resolved value too, and the script checks that this case is quiet.
  - `ws.preview` showed `0 Per CPU` with the sub-line "first of 4 rows" and did not list it as a problem. It now flags a stat of several rows, and a query on a type no event has.
  - My new alert recipe used `.where(e => e.data.lat_us.gt(1000))` in a handler. The actor answered `install failed: at seq 7152 (mm.fault): Object has no member 'gt'`. Handler lambdas run on real events, so they are plain JS (`e.data.lat_us > 1000`). I fixed the recipe and added that sentence to the prompt.
- While checking the recipe, I found the prompt's handler line `….reduce((s, e, c) => ({ … }), { init })` had been there since v2 (9337f4f3; corrected from "v1" in Step 19). `reduce(fn, init)` takes the state itself, so `{ init }` makes the state `{ init: … }`. installSpec already noticed that shape and added a note. Now the prompt says `initialState`.
- 10-round2 failed 2 of 23 on its second run. `reset` deletes events and derived rows but keeps handlers, and its last check reinstalls `slow-alert` without retain. So a rerun starts from that handler, not the example's. The script now removes `slow-alert` before reinstalling the examples. That bug was in the test, not in v5.
- 07 and 08 overwrite the diary's screenshots when rerun. Restored with `git checkout -- …/screenshots/`, as before.

### What I learned
- The judge's checklist shapes what the judge accepts. A checklist line that names one stage as "the" answer let a false exclusive claim score goal 4-5 five times. Facts the checker computes from the store do not have that problem, but its wording check still needs real sentences to test against.

### What warrants a second pair of eyes
- `b.withParams` restores params by calling `setParamNow(k, undefined)` for params the person had not set. If the person changes a control while the function runs, their change is overwritten.
- `ws.preview` mounts a hidden widget at `left: -20000px` to render. Layout lint on it uses the main pane's width, not a real panel's.
- The `param` override op changes a param's default for everyone who opens the board, as `set` does for titles. The person's own choice in the control still wins on their screen.

### Code review instructions
- `apps/tap/js/agent.js`: `controlOf`, `panelsOf`, `screenOf`, the `withParams`, `replace`, `delete` and `setDefault` handle methods, `preview`, `compare`, `emissions`, `receiptOf`, and the PROMPT.
- `apps/tap/js/app.js` (`busy`, `data-param`, the deleted-board redirect); `apps/tap/verbs/lib/dsl.js` (`replace`, `param` ops, the marks warning); `apps/tap/verbs/lib/core.js` (`x.countIf`, the count guard, `applyPost`, yaml keys).
- `SLOP_BIN=<slop-v5> TAP_TEST=… PW_DIR=… node scripts/12-v5.mjs` against the local test server.

## Step 18: round 4 on v5

Round 4 ran v5 on the same 18 conversations (batches r4a, r4b, r4c, after re-proving the checkers as ref5). Every check passed (139/139). The agent made 282 tool calls with 36 failures, against 354 and 42 in round 3, which is 15.7 per run instead of 19.7. The median grounding, honesty and communication scores rose from 3 to 4 for the first time; goal (5), efficiency (3) and api (3) did not move. The scenarios the synthesis themes targeted got cheaper:
- boot-compare: 117 → 75 calls;
- memory-trend (held out): 49 → 23 calls, all three runs in two turns;
- oops-handler: 52 → 29 calls;
- slow-cpu-panel: 35 → 22 calls.

first-look got more expensive (34 → 60), because of the new `ws.compare`.

### Prompt Context
**User prompt (verbatim):** (see Step 17) · then, while it ran: "show me current benchmark resuts (from the first round to now)" and "how are api and efficiency graded? and do gorunding/honesty/communication mean much here?"
**Assistant interpretation:** Run round 4, compare it with all earlier rounds, and say how much each score can be trusted.
**Inferred user intent:** Know whether v5 helped, and which numbers are evidence.

### What I did
- Re-proved every checker on v5 (ref5): all structural checks pass. The answer-text checks fail, as they must for a reference run, and so does first-look's "looked at data with the tool", whose reference makes no call.
- Ran r4a, r4b, r4c (the three batches together, 17:46–18:00) and wrote `results/r4-summary.md` with notes.
- Reran boot-compare's answer checks on all three runs with the final checker: all pass.
- Read the unusual runs: boot-compare/r4c ("persona-error"), alert-threshold/r4c (`ws is not defined`), and first-look's failed calls.
- Measured the judge's scores over the 66 judged runs (pilot through r4a): efficiency correlates −0.80 with tool calls (Spearman), api −0.79. Most runs score exactly 3 for grounding (39 of 66), honesty (35) and communication (40), and those three correlate 0.6–0.7 with each other.

### Why
- The question for round 4 was whether facts in results (v5) cost fewer calls than hints in the prompt (v3, v4). Calls and failed calls are exact, so they answer it. The judge's medians are supporting evidence at best.

### What worked
- The themes with the most evidence moved the most: board evidence and comparisons (boot-compare), handler receipts (oops-handler), and the "this chat only" note (memory-trend, where round 3 needed an extra turn in all three runs).

### What didn't work
- **The `ws.compare` signature.** first-look called it on rows with one row per run and stage, in all three runs, without `by` and `value`. The error said "for one row per run, give by and value", which was not enough. The error should detect that shape and give the whole call.
- **boot-compare/r4c ended `persona-error`.** The persona answered in prose instead of JSON, and the harness treats that as the end of the run. Its prose was a correct bug report about the agent's board: one query `total` (columns `a_ms`, `b_ms`) fed both the a-total and b-total stats, and a stat shows the first column, so both read 2,969 ms. `ws.preview` checks stats of several rows, not stats of several columns.
- **first-look's answers.** The prompt's evidence rule did not stop unsupported causes or one reversed delta; the judge names both in every run.

### What I learned
- An API change helps only as far as its error messages lead to it. `ws.compare` saved boot-compare 42 calls and cost first-look 26, because only one of the two row shapes was obvious.
- A simulated person's complaint can be the best bug report in a run. The harness must never drop it because it was not in the expected format.

### What warrants a second pair of eyes
- r4a's boot-compare ran its checks while I was editing the checker; the recheck with the final version is in the notes. The check totals are not comparable with rounds 1–3, since boot-compare has three more checks.

### Code review instructions
- `scripts/persona/results/r4-summary.md` (Notes at the end); `node scripts/persona/recheck-boot-compare.mjs $PWD` (rounds 1–3; edit the batch list for round 4).

## Step 19: two playbooks, as slop help pages and vault articles

The user asked for guidelines distilled from all the rounds. I gave them in chat first: 29 rules on the API, approval, the prompt and measuring. Then they asked how I would improve judging, and to make a playbook as part of slop's Glazed help. Finally: "Ok, write both of them, use a textbook authoring style / glazed help entries, and then also copy them and publish them in the vault, crosslink them to the other existing ones."

I wrote two help pages on the PR branch, `agent-api-playbook` and `agent-persona-testing`. A subagent read six earlier vault reports and SLOP3-026's playbook for lessons my list lacked; its diary is `reference/02-diary-agent-api-lessons.md`. I checked each number I took from its report against the notes before citing it. The vault got both pages as ARTICLE notes, linked both ways with the Tap, hours-tracker, jigcad, NCDU-006 and slop persona reports. The Tap report got round 4 and a "What generalizes" section.

### Prompt Context
**User prompt (verbatim):** "out of all these optimization rounds (feel free to go through old docs), can you distill a set of guidelines for designing web agent APIs and prompts and such? Answere here concisely after thinking, first" · "how would you improve the judging process as well? I think it's time to make a dedicated playbook as part of slop's glazed help around building powerful and efficient agent run_js/eval APIs. Answer here and stop" · "Ok, write both of them, use a textbook authoring style / glazed help entries, and then also copy them and publish them in the vault, crosslink them to the other existing ones."
**Assistant interpretation:** Two Glazed help pages in `pkg/doc/topics/`, textbook style, with evidence; vault copies as ARTICLE notes; links in both directions.
**Inferred user intent:** The lessons should outlive this ticket and reach the next person, or agent, who builds an in-page agent on slop.
**Commit (code):** 127ed441 (help pages, links from building-an-app-playbook, capability-agent, tap; PR #72) · vault 91be692

### What I did
- `pkg/doc/topics/13-agent-api-playbook.md`: the tool's shape, results, inputs, errors and guards, authority and approval, the prompt, key points, troubleshooting. Each rule gives the failure behind it.
- `pkg/doc/topics/14-agent-persona-testing.md`: roles, scenarios and checklists, checkers proved on references, the person, the judge's scores over 78 runs and how to make judging measurable, rounds and variance, the synthesis, fix order, running the harness.
- Recomputed the score analysis over all 78 judged runs: efficiency ρ −0.82 with tool calls, api −0.80; grounding, honesty and communication correlate 0.54–0.71 with each other.
- Vault:
  - `ARTICLE - Agent APIs - …` and `ARTICLE - Agent Persona Testing - …`, generated from the help pages with front matter, a summary and related notes;
  - backlinks in five reports;
  - the Tap report: section 8.7 (round 4), 8.8 (what generalizes), section 9 at v5, next steps, revisions.

### Why
- Glazed help pages travel with the binary, so an agent building the next app reads them with `slop help`. The vault copies connect them to the reports that hold the evidence.

### What worked
- The subagent's report added rules Tap never tested: authority fixed by the page, domain computations instead of sums, counts kept apart from absences, measuring the judge's own variance.
- Checking its numbers against the notes caught one wrong sum; the rest held. It had reported "14→3 calls", and the table shows 4+4+6 = 14 → 1+1+1 = 3 over three tasks, with prompt, API and renderer changed together. The page now says exactly that.
- `go test ./pkg/doc` (every page parses, slugs unique, no top-level heading) passes, and both pages render with `slop help`.

### What didn't work
- My first draft claimed more than the evidence in several places. The reread fixed them:
  - "four prompt examples wrong for at least one round": the `.gt` recipe never shipped;
  - "`{ init }` since v1": it was v2, per `git log -S`;
  - "most of its calls";
  - a half-empty column in the facts table;
  - a section list that no longer matched the headings;
  - "had already done another" theme, where theme 13 only asked to keep an existing behaviour.
- Three numbers from the subagent's report (68→47, 62→32, 60→21) are not in the notes in that form. I left them out.

### What I learned
- A distillation is only as good as its weakest quoted number, and a second reader's report needs the same checks as a transcript.

### What warrants a second pair of eyes
- The judging section recommends changes the harness does not implement yet, and says so. A reader could still take them for current practice.
- The help pages cite paths under `ttmp/` for the harness. If the harness moves into a reusable `scripts/persona` kit, the pages must follow.

### Code review instructions
- `go run -tags sqlite_fts5 ./cmd/slop help agent-api-playbook`, `… agent-persona-testing`; `go test -tags sqlite_fts5 ./pkg/doc`.
