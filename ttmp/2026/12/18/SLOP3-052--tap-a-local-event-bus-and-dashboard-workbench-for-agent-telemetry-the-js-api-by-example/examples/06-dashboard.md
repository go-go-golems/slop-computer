---
Title: '6. A dashboard: layout, ids, registration'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'dash(name) with params, a grid of panels with stable ids, shared queries, and register(), which stores the source as a document and checks it.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 6 of Tap''s JS API: composing a whole board.'
WhenToUse: 'Reading the Tap API examples in order.'
---

# 6. A dashboard: layout, ids, registration

**Level:** boards · **Shows:** `dash()`, `ui.grid/row/stack`, `.span`, `.id`, shared queries, `.register()`

A board is a program that returns one tree of components. Layout components (`ui.grid`,
`ui.row`, `ui.stack`, `ui.tabs`, `ui.section`) take children. Panels take a query. Since
queries are values, one query can feed several panels: `faults` below drives a stat, and
`slow` drives the table. The DAG (example 15) records that a query is shared, so it runs
once per tick, not once per panel.

Every panel that a person or the agent may refer to later gets an `.id()`. Ids are how
overrides, the agent's mutations, links (`#kernel-boot/lat`) and docs address a node. In
strict mode (the default for registered boards), a panel without an id is still allowed,
but anything that would need to address it, such as a runtime `ui.each`, asks for one.

`.register()` stores the source as the document `boards/kernel-boot`, builds it once to
check it, and lists it in the sidebar. Errors at that point come back with the line and
the node path (`kernel-boot/grid/2/table`).

![wireframe](06-dashboard.svg)

```js
// boards/kernel-boot.js
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const win = param.slider('window', '5m', { steps: ['1m', '5m', '15m', '1h'] })
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })

const faults = tap.events('mm.fault').run(run)
const lat = faults.since(win).bucket('1s')
  .agg({ p50: e => e.data.lat_us.p(50), p95: e => e.data.lat_us.p(95) })
const slow = faults.since(win)
  .where((e, p) => e.data.lat_us.gt(p.threshold))
  .select(e => ({ cpu: e.data.cpu, addr: e.data.addr, lat: e.data.lat_us }))
  .order(e => e.data.lat_us, 'desc').limit(20)

dash('kernel-boot')
  .title('Kernel boot')
  .params(run, win, threshold)
  .view(ui.grid(
    ui.stat(faults.count()).label('Faults').id('faults'),
    ui.stat(faults.since(win).agg({ v: e => e.data.lat_us.p(95) }))
      .label('p95 latency').format(v => v + ' µs').id('p95')
      .tone((v, c) => v > c.params.threshold ? 'bad' : 'ok'),               // ▶
    ui.stat(tap.events('boot.phase').run(run).latest(1).select(e => ({ v: e.data.name })))
      .label('Phase').id('phase'),

    ui.chart.line(lat).x('t').y('p50', 'p95').yLabel('µs')
      .rule(c => c.params.threshold).title('Fault latency').id('lat').span(3),

    ui.table(slow).title('Slowest faults').id('slow').span(2)
      .format('lat', v => v.toLocaleString()),                                // ▶
    ui.tail(tap.events().run(run)).title('Events').id('tail'),
  ).cols(3))
  .doc({ summary: 'One QEMU boot: faults, their latency, and the raw stream.' })
  .register()
```

## Notes

- `ui.grid(...).cols(3)` with `.span(n)` on children; `ui.row` and `ui.stack` for one
  line or one column; `ui.tabs({ Overview: …, Memory: … })`; `ui.section('Memory', …)`
  for a titled group that folds.
- `faults.since(win)` derives a new query from `faults`; the original is unchanged
  (queries and components are immutable; assigning to one throws
  `builders are immutable; every call returns a new one. Use q = q.since(…).`).
- A duplicate id is an error at register time:
  `two nodes have id "lat" (kernel-boot/grid/3 and kernel-boot/grid/5); ids name nodes for links, overrides and the agent.`
- The board document keeps `{source, overrides, version}`. Overrides are where the
  agent's and the person's live edits go (example 17).
