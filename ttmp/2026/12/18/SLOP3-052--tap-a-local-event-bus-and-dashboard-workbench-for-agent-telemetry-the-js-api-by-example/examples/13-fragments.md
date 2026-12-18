---
Title: '13. Fragments: new methods on existing components'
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
Summary: 'fragment(name).for(kinds).attr().method(fn, {doc}).decorate() adds methods and attributes to components, queries or handlers; .use() opts in, .global() applies everywhere; the Proxy points at the missing fragment.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 13 of Tap''s JS API: extending the grammar without changing it.'
WhenToUse: 'Reading the Tap API examples in order; adding a reusable behaviour to panels or queries.'
---

# 13. Fragments: new methods on existing components

**Level:** extending · **Shows:** `fragment()`, `.for`, `.attr`, `.method` with docs, `.decorate`, `.use`, `.global`, fragments on queries

The grammar is closed (a fixed set of kinds), but it can be extended. A **fragment** adds
attributes and methods to components of the kinds it names. Once a component has
`.use(thresholds)`, it has `.warn()` and `.crit()`. The fragment's `decorate` runs at build
time (⚙) and turns those attributes into behaviour: a tone on stats, a band and a rule on
charts. The component kinds themselves do not change. Fragments are how Tap stays small
while boards grow vocabulary.

Fragments live in `fragments/*.js` documents, which are loaded before boards, the same as
`types.js`. Their methods carry docs, so autocomplete offers `.warn` with its line of help
as soon as `.use(thresholds)` is typed, and the agent finds them in `ws.describe()`.

![wireframe](13-fragments.svg)

```js
// fragments/thresholds.js
fragment('thresholds')
  .for('stat', 'chart.*', 'timeline')
  .attr('warn', null).attr('crit', null)
  .method('warn', (b, v) => b.set('warn', v), { doc: { summary: 'Amber at or above this value.', examples: ['.warn(250)'] } })
  .method('crit', (b, v) => b.set('crit', v), { doc: { summary: 'Red at or above this value.' } })
  .decorate(b => b.kind === 'stat'                                       // ⚙ once per component
    ? b.tone((v, c) => v >= c.attr('crit') ? 'bad' : v >= c.attr('warn') ? 'warn' : 'ok')   // ▶
    : b.band(c => [c.attr('warn'), c.attr('crit')]).rule(c => c.attr('crit'), { label: 'crit' }))
  .doc({ summary: 'warn and crit levels for stats and charts.' })

// fragments/units.js: global, so every component has .unit()
const fmtUnit = (v, u) => u === 'µs' && v >= 1000 ? (v / 1000).toFixed(1) + ' ms' : v.toLocaleString() + ' ' + u
fragment('units').global()
  .method('unit', (b, u) => b.set('unit', u).format(v => fmtUnit(v, u)),   // ▶ in the page: closures are fine
          { doc: { summary: 'Format values in this unit; µs, ns, ms, B, KiB, %.' } })

// fragments/per-run.js: fragments extend queries too
fragment('per-run').for('query')
  .method('perRun', (q, runs) => q.where((e, p) => e.run.in(runs)).groupBy(e => ({ run: e.run })),
          { doc: { summary: 'Split the query by run; with .compare in example 18.' } })

// a board
ui.stat(p95).label('p95 latency').unit('µs')
  .use('thresholds').warn(250).crit(threshold)                   // a param works as a value
ui.chart.line(lat).x('t').y('p95').use('thresholds').warn(250).crit(400)
```

## Diagnostics

```js
ui.stat(p95).warn(250)
// Error: stat has no method "warn". It comes from fragment thresholds; add .use('thresholds') first.

ui.table(slow).use('thresholds')
// Error: fragment thresholds is for stat, chart.*, timeline; this is a table.

fragment('thresholds').method('tone', …)
// Error: fragment thresholds: "tone" is a built-in method of stat; a fragment adds methods,
//   it does not replace them. Name it differently, or use .decorate(b => b.tone(…)).
```

## Notes

- `b.set(k, v)` / `c.attr(k)`: attributes are the fragment's own state on the node; they
  are in the IR (`attrs: {warn: 250, crit: 400}`), so overrides and the agent can change
  them by id: `ws.board('kernel-boot').set('p95.attrs.warn', 300)`.
- `.decorate(fn)` must return a builder; it may call any method the kind has, including
  other fragments' methods it `.use`s itself.
- Fragments are versioned with the document that holds them. A board that uses a
  fragment that is missing fails at build with the fragment's name and where to find it.
