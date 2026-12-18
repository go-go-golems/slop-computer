---
Title: '15. The IR and its DAG'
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
Summary: 'board.build() gives an IR of nodes with ids, props, attrs, plans and edges; edges from types and params to queries to panels decide what re-runs on a tick or a slider move; runtime lambdas add tracked edges; ir.explain, ir.diff, toYAML.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 15 of Tap''s JS API: the intermediate representation, dependency graph and invalidation.'
WhenToUse: 'Reading the Tap API examples in order; debugging what re-runs and why.'
---

# 15. The IR and its DAG

**Level:** extending · **Shows:** `board.build()`, nodes and edges, `ir.explain`, re-run vs repaint, `ir.diff`, `toYAML`

Building a board turns the builder tree into an **IR**: plain data, with one node per
component, query and parameter. Each node has an id, its kind, props, fragment
attributes, and for queries a compiled plan. The edges between nodes form a DAG. Event
types and parameters feed queries, queries feed panels, and libraries feed the nodes they
produced. The page renders the IR, the agent reads and changes it, and the diff of two IRs
is what an edit or an override did.

The DAG is what keeps a live board cheap. A tick names event types, so only the queries
that read those types run again. A parameter that reaches SQL (a bound argument) makes
its queries run again. A parameter read only by runtime lambdas (`.rule(c => c.params.threshold)`)
just repaints. Edges of runtime lambdas are tracked as they run, the way signals work: the
first render records what `c.params` and `c.board.value(...)` the lambda read. They are
drawn dashed until then.

![wireframe](15-ir-dag.svg)

```js
const board = tap.board('kernel-boot')                 // the registered board of example 6
const ir = board.build({ params: { run: 'boot-17', window: '5m', threshold: 250 } })

ir.toYAML()
// kernel-boot:
//   params: [run (select), window (slider 5m), threshold (slider 250 µs)]
//   nodes:
//     faults: {kind: stat, query: q1, label: Faults}
//     p95:    {kind: stat, query: q2, label: p95 latency, lambdas: [format ▶, tone ▶]}
//     lat:    {kind: chart.line, query: q3, x: t, y: [p50, p95], lambdas: [rule ▶]}
//     slow:   {kind: table, query: q4, lambdas: [format ▶]}
//     tail:   {kind: tail, query: q5}
//   queries:
//     q3: {reads: [mm.fault], params: [run, window], plan: sql (window: percentile), live: append}
//     q4: {reads: [mm.fault], params: [run, window, threshold], plan: sql}

ir.edges
// [['type:mm.fault','q1'], ['type:mm.fault','q3'], ['param:threshold','q4'], ['q3','lat'],
//  ['param:threshold','lat', {runtime: true}], ['param:threshold','p95', {runtime: true}], …]

ir.explain({ type: 'mm.fault' })
// { rerun: ['faults', 'p95', 'lat', 'slow', 'tail'], skip: ['phase'], statements: 5 }
ir.explain({ param: 'threshold' })
// { rerun: ['slow'], repaint: ['lat', 'p95'] }       // SQL vs runtime lambda only

const next = board.edit('lat', n => n.query(q => q.since('15m'))).build()   // a new board; board is unchanged
ir.diff(next)
// [{ op: 'set', at: 'lat/query/since', from: '5m', to: '15m' }]
```

## Notes

- The IR is data plus functions: runtime lambdas stay functions in it (`λ` in YAML),
  and build-time lambdas are gone, replaced by what they produced (SQL, children).
- `ir.node('lat').plan()` gives the query plan of one panel (example 4's `explain()`).
- Ids are paths when not given (`kernel-boot/grid/3`), which is why the agent and
  overrides prefer explicit `.id()`: a path changes when the layout does.
- The same IR serializes for an export (`ws.export('kernel-boot')`): the rows each query
  returned, plus the IR, render a static copy of the board with no server.
