---
Title: '7. Build-time and runtime lambdas'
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
Summary: 'The same grammar takes lambdas that run once at build (ui.list, .map, query lambdas) and lambdas that run on live data (ui.each, .tone, .format, .when, .bind); a table of which is which.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 7 of Tap''s JS API: when each lambda runs, and how to choose.'
WhenToUse: 'Reading the Tap API examples in order; deciding where a piece of logic goes.'
---

# 7. Build-time and runtime lambdas

**Level:** boards · **Shows:** `ui.list` vs `ui.each`, `.map(b => …)` vs `.bind(c => …)`, `.tone`, `.when`

Lambdas appear everywhere in the grammar, and each one runs at one of two times. A
**build-time** lambda (⚙) runs once, while the board is built. It shapes the tree or the
SQL, and its result is fixed in the IR until the board is built again (on edit or on a
parameter that changes the tree's shape). A **runtime** lambda (▶) is stored in the IR as
a function and runs whenever its data changes: on every tick, every parameter move,
every row.

The pair that shows the difference best: `ui.list(array, fn)` expands at build time over
a JavaScript array, and makes three panels for three subsystems you know in advance.
`ui.each(query, fn)` expands at runtime, one child per row the query returns now: eight
tiles today, sixteen if the OG boots QEMU with sixteen vCPUs tomorrow.

![wireframe](07-lambdas.svg)

```js
const subsystems = ['mm', 'sched', 'irq']

// ⚙ build time: three panels, fixed in the IR as mm, sched, irq
const overview = ui.list(subsystems, s =>
  ui.chart.area(tap.events(s + '.*').since('5m').bucket('5s').agg({ n: x.count() }))
    .x('t').y('n').title(s).id(s))

// ▶ runtime: one tile per CPU the query finds
const perCpu = tap.events('mm.fault').since('1m')
  .groupBy(e => ({ cpu: e.data.cpu }))
  .agg({ p95: e => e.data.lat_us.p(95), spark: e => e.data.lat_us.series('5s') })

const tiles = ui.each(perCpu, r =>                                   // ▶ per row
    ui.spark(r.spark).title(`cpu ${r.cpu}` + (r.p95 > 1000 ? ` · p95 ${(r.p95 / 1000).toFixed(1)} ms` : ''))
      .tone((_, c) => r.p95 > c.params.threshold ? 'hot' : 'ok'))   // ▶ per row, per change
  .key(r => r.cpu)                                                   // stable identity across ticks
  .id('cpus')

dash('lambdas').params(param.slider('threshold', 250, { min: 0, max: 2000, unit: 'µs' }))
  .view(ui.row(ui.stack(overview), ui.grid(tiles).cols(2)))
  .register()
```

## Which lambda runs when

| Where the lambda goes | Runs | Gets |
|---|---|---|
| `.where`, `.select`, `.agg`, `.groupBy`, `.order` on a query | ⚙ once, at build | a symbolic row `e`, symbolic params `p` |
| `ui.list(array, fn)`, `.map(b => b…)` on a component, `fragment().decorate(fn)` | ⚙ once, at build | values and builders |
| `.map(r => …)`, `.filter(r => …)` on a query | ▶ per refresh, in the page | the real rows |
| `ui.each(q, fn)`, `ui.when(c => …, a, b)`, `.bind(c => …)` | ▶ per refresh, in the page | rows, context `c` |
| `.format`, `.tone`, `.value`, `.sub`, `.label(fn)`, `.highlight` | ▶ per value, in the page | the value, context `c` |
| `.doc(c => …)` | ▶ when someone looks (hover, agent) | context `c` |
| `handler().where/key/reduce/emit` | ▶ per event, in the actor | the real event, handler context |

## Notes

- `.map(b => …)` on a component is the build-time escape hatch: it receives the builder
  and must return one (`b => wide ? b.span(3) : b`). Returning anything else throws
  `chart.map(b => …) must return a builder; got undefined.`
- `ui.each` needs `.key()` so a tile keeps its identity (and its hover state, its overrides)
  when rows reorder. Without one, strict mode says
  `cpus has a runtime lambda but no .key(); tiles would be rebuilt on every tick.`
- A runtime lambda that throws shows an inline error in that panel only, with the row
  that caused it; the rest of the board keeps working.
- `e.data.lat_us.series('5s')` is an aggregate that returns a small array per group,
  meant for sparklines.
