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
