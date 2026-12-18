---
Title: 'Tap''s JS API by example: queries, handlers, dashboards, fragments, docs and the agent''s mutations'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
    - agent
    - runtime
    - sqlite
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/pinboard/js/dsl.js
      Note: the grammar Tap's builders follow (immutable Proxy builders, fragments, IR, diagnostics)
    - Path: repo://apps/relay/js/core.js
      Note: run_js, model-facing summaries and errors, Auto/Ask/Read-only, which the builder agent reuses
    - Path: repo://apps/grove/ui.js
      Note: the YAML printer the agent reads results with
    - Path: repo://ttmp/2026/12/18/SLOP3-052--tap-a-local-event-bus-and-dashboard-workbench-for-agent-telemetry-the-js-api-by-example/scripts/01-wireframes.mjs
      Note: generates every wireframe SVG in examples/
    - Path: repo://ttmp/2026/12/18/SLOP3-052--tap-a-local-event-bus-and-dashboard-workbench-for-agent-telemetry-the-js-api-by-example/scripts/02-build-artifact.mjs
      Note: builds artifact/index.html (the published page) from examples/
ExternalSources: []
Summary: 'Tap (a local event bus and dashboard workbench for agent telemetry) described only through 19 examples, simple to complex: ingest, queries over JSON, params, boards, build-time vs runtime lambdas, doc(), handlers, rebuilds, spans, alerts, fragments, templates, the IR/DAG, and the builder agent''s read and mutation APIs.'
LastUpdated: 2026-12-18T13:10:12.297594605-05:00
WhatFor: 'Reviewing the proposed JS API for Tap before implementing it; the index of the examples in examples/.'
WhenToUse: 'Before building Tap (apps/tap), or when writing boards, handlers or agent tools for it.'
---

# Tap's JS API by example

Tap is a slop app that runs locally. Producer agents (the OG, a coding agent that
instruments a kernel under QEMU) push arbitrary JSON events into it through a CLI, and
the person, working with a builder agent in the page, turns those events into handlers,
derived data and live dashboards. This document is the index. The design itself is the
**19 examples** in [`examples/`](../examples/), from simple to complex, each with an
explanation, code and an SVG wireframe. They are also published as one page:
**[Tap API examples](https://claude.ai/artifact/LSAJaWz34y6PW3xN364z1x)**.

Step 1 is "events + JSON": one `events` table and one `derived` table, both fixed by
migrations, with JSON columns. Typed tables created at runtime are SLOP3-051, and appear
only in example 19.

![overview](../examples/00-overview.svg)

## How to read the examples

- **⚙ build time** marks a lambda that runs once while a board is built. Inside a query it
  receives a symbolic row (`e => e.data.lat_us.gt(100)` becomes SQL); elsewhere it shapes
  the tree (`ui.list`, `.map(b => …)`, `fragment().decorate`).
- **▶ runtime** marks a lambda that runs on real data whenever it changes: in the page for
  panels and docs (`.format`, `.tone`, `ui.each`, `.doc(c => …)`), in the actor for handlers.
- Everything is a fluent, immutable builder wrapped in a Proxy. Misuse throws an error that
  names the fix (examples 3, 9, 13, 17 show them).
- Every construct takes `.doc({…})` or `.doc(c => …)` (example 8).

| In scope | What it is |
|---|---|
| `tap` | data: `events(type)`, `derived(view)`, `runs()`, `type(name)`, `query(name)`, `board(name)`, later `table(name)` |
| `ui` | components: `tail stat table chart.line/bar/area timeline spark grid row stack tabs section list each when slot handlers` |
| `param` | `select slider toggle text number range current ref` |
| `dash(name)` | a board: `.title .params .view .on .doc .register` |
| `handler(name)` | `.on .where .key .reduce .const .version .replay .retain .sweep .install`, with `c.emit` and `c.put` inside; `handler.spans()` |
| `fragment(name)` | `.for .attr .method .decorate .global .doc` |
| `x` | SQL-side helpers: `count when and or not lit runStart` |
| `lib(name)` | a shared library document's exports |
| `ws` | the agent's workspace (examples 16–17): read, save, install, plan, mutate, bake |

## The examples

| Example | Level | Shows |
|---|---|---|
| [1. Push one event, watch it arrive](../examples/01-push-and-tail.md) | basics | the OG's CLI, the `events` table, the room tick, `ui.tail` |
| [2. A number that keeps itself current](../examples/02-stat.md) | basics | `tap.events(type)`, `.count()`, `ui.stat`, the two forms of `.doc()` |
| [3. Reaching into arbitrary JSON](../examples/03-json-fields.md) | basics | the symbolic row, `.where`, `.select`, `.toSQL()`, Proxy diagnostics |
| [4. Buckets and a line chart](../examples/04-time-series.md) | basics | `.since`, `.bucket`, `.agg`, aggregates on columns, `ui.chart.line`, `.explain()` |
| [5. Sliders and selects](../examples/05-params.md) | basics | `param.*`, `p` in build-time lambdas, `c.params` in runtime lambdas, the edges they create |
| [6. A dashboard: layout, ids, registration](../examples/06-dashboard.md) | boards | `dash()`, `ui.grid/row/stack`, `.span`, `.id`, shared queries, `.register()` |
| [7. Build-time and runtime lambdas](../examples/07-lambdas.md) | boards | `ui.list` vs `ui.each`, `.map(b => …)` vs `.bind(c => …)`, `.tone`, `.when` |
| [8. doc(): hover cards, autocomplete, highlights](../examples/08-docs.md) | boards | docs on event types, inferred fields, `complete`, `highlights`, method docs, the three readers |
| [9. A handler: from events to derived rows](../examples/09-handler.md) | handlers | `handler()`, `.on`, `.key`, `.reduce`, `.const`, `.install()`, `tap.derived()` |
| [10. Changing a handler and rebuilding](../examples/10-rebuild.md) | handlers | `.version`, rebuild beside the live version, `.replay`, `ui.handlers()` |
| [11. Pairing events into spans](../examples/11-spans.md) | handlers | `handler.spans()`, how it is built from `handler()`, `c.put`, `ui.timeline` |
| [12. Derived events and alerts](../examples/12-emit-alerts.md) | handlers | `c.emit`, `.retain`, `.marks`, event-driven page reactions, the OG following alerts |
| [13. Fragments: new methods on existing components](../examples/13-fragments.md) | extending | `fragment()`, `.for`, `.attr`, `.method` with docs, `.decorate`, `.use`, `.global`, fragments on queries |
| [14. Templates, slots and functions that return builders](../examples/14-composition.md) | extending | functions as templates, `ui.slot` and `.fill`, `lib()`, docs that follow parameters |
| [15. The IR and its DAG](../examples/15-ir-dag.md) | extending | `board.build()`, nodes and edges, `ir.explain`, re-run vs repaint, `ir.diff`, `toYAML` |
| [16. The agent looks around and saves what it finds](../examples/16-agent-explore.md) | agent | the builder agent's `run_js` tool, `ws` for reading, YAML results built from docs, `ws.save.*`, `ws.pin` |
| [17. The agent changes the board by mutation](../examples/17-agent-mutate.md) | agent | `ws.board().set/add/remove/move`, ops and undo, `ws.plan`, overrides, `ws.bake` |
| [18. Comparing two boots](../examples/18-capstone.md) | together | handlers, fragments, params, templates, runtime lambdas, docs and the agent, on one question |
| [19. Later: materializing into a typed table (SLOP3-051)](../examples/19-runtime-tables.md) | later | `.materialize()`, `tap.table()`, what the compiler does differently, rebuild by table swap |

## Where things run (summary of the examples)

| Piece | Runs in | Built on |
|---|---|---|
| `slop tap … push/batch/tail/describe` | the OG's machine | app verbs (`verbs/index.js`) calling actor actions |
| NDJSON ingest | the actor | an `http` route, `POST /api/events`, with the CLI's token as bearer |
| `events`, `derived` | the store's SQLite | migrations `sql/001_events.sql`, `sql/002_derived.sql` |
| handlers | the actor, a reactor on `table:events` | stored source compiled with `new Function` |
| live updates | every open page | `room.emit('tick', {seq, types, views})` after commits |
| boards, queries, docs | the page | builders → IR → SQL sent to a read-only `query` action |
| builder agent | the page and the server's agent session | `agent` capability, one `run_js` tool with `ws` |
| percentiles | SQLite | window functions in the compiled SQL (nearest rank) |

## Decisions the examples encode

- The room is a signal, not a bus: the log (`events`) is the bus, because room events are
  not stored, not replayed and at most 4 KB.
- Handlers run in a reactor turn after ingest, never in the ingest turn: a failing handler
  cannot lose an event, and it resumes from its cursor.
- Query lambdas are symbolic and compile to bound SQL; handler lambdas are real JavaScript in
  the actor and cannot close over page variables (`.const` passes values); panel lambdas are
  real JavaScript in the page and may close over anything.
- Boards are source (authored, built into an IR) plus overrides (ops by node id from the agent
  and the person); `ws.bake` folds overrides into source, accepted only when the IRs match.
- Rebuilds happen beside the live version and swap in when caught up (views now, tables
  with SLOP3-051).

## Decided after the first review

- **Handlers run as `new Function` in the actor.** Unsandboxed JavaScript is fine for Tap
  (examples 9–12).
- **Percentiles are SQL window functions**, nearest rank: `row_number() OVER (PARTITION BY
  bucket ORDER BY v)` and `min(CASE WHEN rn * 100 >= p * n THEN v END)`. Exact, no post step,
  no SQLite extension, no values sent to JavaScript, and it works in the read-only query
  action (example 4). Checked against a brute-force nearest-rank computation on SQLite 3.45.
- **The builder agent has one tool, `run_js`**, with `ws` and the grammar in scope (examples
  16–17); Ask/Auto/Read-only apply to the `ws` calls that write.
- **The OG uses the person's own slop login locally**: the CLI's stored token for `slop tap …`,
  and the same token as a bearer on the NDJSON route (the mount's API policy enables
  `apiToken`). Pairing a separate login for the OG is later (example 1).

## Open questions

- None outstanding from the first review.
