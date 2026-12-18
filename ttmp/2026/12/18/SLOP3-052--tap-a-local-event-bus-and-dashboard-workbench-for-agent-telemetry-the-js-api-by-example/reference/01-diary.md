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
