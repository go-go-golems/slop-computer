---
Title: '5. Sliders and selects'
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
Summary: 'param.select/slider/toggle declared on a board; used symbolically in queries as p.name (bound SQL args) and as c.params in runtime lambdas; each use is a DAG edge.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 5 of Tap''s JS API: parameters and how they flow into queries and panels.'
WhenToUse: 'Reading the Tap API examples in order.'
---

# 5. Sliders and selects

**Level:** basics · **Shows:** `param.*`, `p` in build-time lambdas, `c.params` in runtime lambdas, the edges they create

A board declares its parameters once. Each parameter is a control in the board's
parameter bar, and a value the board's queries and panels can read. There are two ways
to read one, matching the two kinds of lambda:

- In a query (⚙), lambdas receive a second argument `p`, a symbolic view of the
  parameters: `(e, p) => e.data.lat_us.gt(p.threshold)` compiles to `> ?`, with
  the slider's current value bound. `.since(p.window)` and `.run(p.run)` take one directly.
- In a runtime lambda (▶), the context has the values: `(v, c) => v > c.params.threshold`.

Each use is recorded as an edge from the parameter to the query or panel. Moving the
slider therefore re-runs exactly the queries that read it (example 15 shows the graph).

![wireframe](05-params.svg)

```js
const run       = param.select('run', tap.runs().latest(20), { default: 'latest' })
                    .doc({ summary: 'Which QEMU boot to show.' })
const win       = param.slider('window', '5m', { steps: ['30s', '1m', '5m', '15m', '1h'] })
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })
                    .doc(c => ({ summary: 'Faults slower than this count as slow.',
                                 facts: [`now ${c.value} µs`, `${c.board.rows('lat').filter(r => r.p95 > c.value).length} buckets above it`] }))
const onlySlow  = param.toggle('onlySlow', false, { label: 'only slow' })

const lat = tap.events('mm.fault').id('lat')
  .run(run).since(win)                                       // a param object works as a value
  .where((e, p) => x.when(p.onlySlow, e.data.lat_us.gt(p.threshold)))   // ⚙ no-op when off
  .bucket('1s')
  .agg({ p95: e => e.data.lat_us.p(95) })

dash('latency')
  .params(run, win, threshold, onlySlow)
  .view(
    ui.chart.line(lat).x('t').y('p95')
      .rule((c) => c.params.threshold, { label: v => `threshold ${v} µs` })   // ▶ a horizontal line
      .title('Fault latency')
  )
  .register()
```

## Notes

- Parameter kinds: `select`, `slider` (numbers or `steps`), `toggle`, `text`, `number`,
  `range` (two handles), `current` (hidden; follows the OG's open run).
- Options can be a query (`tap.runs().latest(20)`): the select's choices update when the
  OG starts a run.
- The values live in the URL hash of the board view (`#latency`) and per viewer, so two
  people can look at different runs. `ws.board('latency').param('run').value('boot-16')`
  (example 17) sets it for the person the agent works for.
- `x.when(cond, expr)` is the SQL-side if: it adds `expr` only when the toggle is on, so
  the query does not branch in JavaScript.
- The variable is named `win`, not `window`: a board's source runs in the page, where
  `window` is the browser's. The parameter's name (`'window'`) is what `p.window` uses.
- Misuse: `.where(e => e.data.lat_us.gt(threshold.value))` fails with
  `threshold.value is read at build time, so the query would never see the slider move. Use (e, p) => … p.threshold.`
