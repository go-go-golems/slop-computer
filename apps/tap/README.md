# Tap

An event bus and dashboard workbench for agent telemetry: a program pushes
events (a type and any JSON) through `slop tap <store> …` or `POST /api/events`;
boards (JavaScript, `dash(name)…`) query them live; handlers derive keyed rows
and spans that can be rebuilt from the log; an in-page agent builds boards,
queries and handlers through one tool, `run_js`.

The user's guide is `slop help tap` (`pkg/doc/applications/04-tap.md`).

| File | What |
| --- | --- |
| `actor.js` | ingest, read-only queries, handlers (live and rebuild on the `build` alarm), runs, the simulator, `POST /api/events` |
| `sql/` | `events`, `derived`, `runs` |
| `verbs/lib/core.js` | the query DSL (symbolic rows → SQL), handler compile and run, diagnostics |
| `verbs/lib/dsl.js` | components, params, `dash`, handlers, fragments, libs, the IR (nodes, queries, edges), explain, diff, overrides |
| `verbs/lib/catalog.js` | 17 example boards and 6 handlers, each with the commands that feed it |
| `verbs/lib/scenarios.js` | seeded demo generators (boot, faults, irq, sched, alloc, lock, blk, qemu, og, oops, kernel) |
| `verbs/*.js` | the CLI: push, batch, tail, peek, types, fields, describe, q, sql, run, demo, examples, board, handler |
| `index.html`, `style.css`, `js/render.js`, `js/app.js` | the page: boards, SVG charts, params, the Source / IR / Docs drawers, examples, explorer |
| `js/agent.js` | the agent: `ws`, `run_js`, Auto / Ask / Read-only |

```bash
node --test apps/tap/test/*.test.js                                   # DSL, handlers, every example board on demo data
GOWORK=off go test -tags sqlite_fts5 -run TestTap ./pkg/host/
```

The design and its examples: ticket SLOP3-052 (`ttmp/2026/12/18/SLOP3-052--…`).
