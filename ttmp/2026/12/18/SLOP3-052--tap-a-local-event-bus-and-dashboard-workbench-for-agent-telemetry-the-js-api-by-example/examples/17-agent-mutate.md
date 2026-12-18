---
Title: '17. The agent changes the board by mutation'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - agent
    - frontend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Direct mode: ws.board(name).set/add/remove/move apply ops by node id as overrides beside the source, each with undo; ws.plan() collects ops for the person to apply in Ask mode; ws.bake() folds overrides into new source, accepted only when the IRs match.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 17 of Tap''s JS API: the mutation API, plans, overrides, undo and baking.'
WhenToUse: 'Reading the Tap API examples in order; letting the agent edit live boards.'
---

# 17. The agent changes the board by mutation

**Level:** agent · **Shows:** `ws.board().set/add/remove/move`, ops and undo, `ws.plan`, overrides, `ws.bake`

So far boards were written as source and built into an IR. That suits authoring, and
it is awkward for a conversation: "make that window 15 minutes" should not mean
rewriting a file. The agent therefore also has a **direct** mode. `ws.board(name)` is a
live handle, and its methods apply operations to the built board by node id: `set` a
prop or attribute, `add` a node next to another, `remove`, `move`. Each call returns the
operation, with its undo. The person's own edits (dragging a panel, changing a chart's y
in its menu) go through the same operations.

Operations are stored as **overrides** next to the source, in the board's document
`{source, overrides, version}`. Building applies them after the source, by id. The two
modes meet there: source for what was designed, overrides for what was adjusted. When
overrides pile up, `ws.bake()` has the agent rewrite the source to include them. Tap
accepts the new source only if building it gives the same IR as the old source plus the
overrides.

![wireframe](17-agent-mutate.svg)

```js
// Auto mode: each call applies at once; everyone looking at the board sees it
const b = ws.board('kernel-boot')
b.set('lat.query.since', '15m')
// { op: 'set', at: 'lat/query/since', from: '5m', to: '15m', by: 'agent', undo: λ }
b.set('p95.attrs.warn', 300)                       // a fragment attribute (example 13)
b.param('run').value('boot-16')                    // the person's view only, not the board

// Ask mode: the same calls inside ws.plan(...) are collected; the card shows them with Apply / Discard
await ws.plan('Per-CPU faults and a longer window', () => {
  const b = ws.board('kernel-boot')
  b.set('lat.query.since', '15m')
  ws.install(handler('faults-by-cpu').on('mm.fault').key(e => e.data.cpu)
    .reduce((s, e) => ({ n: s.n + 1 }), { n: 0 }))
  b.add(ui.chart.bar(tap.derived('faults-by-cpu')).x('key').y('n')
          .title('Faults per CPU').id('percpu').span(3),
        { after: 'lat' })
})
// → { status: 'applied', ops: 3 }        (or 'discarded'; the tool call waits for the person)

ws.undo()                                  // the last op on this board, by anyone; returns it

// later: fold the overrides into the source
const { source, overrides } = ws.bake('kernel-boot')        // the agent reads both…
ws.board('kernel-boot').source(newSource)                    // …and writes the new source
// accepted: build(newSource) equals build(source) + 4 overrides; overrides cleared
// (refused otherwise, with ir.diff of the difference)
```

## Diagnostics

```js
b.set('lat.since', '15m')
// Error: lat is a chart.line; "since" belongs to its query. Use 'lat.query.since'.
//   Settable here: title, x, y, yLabel, span, attrs.*, query.since, query.limit, …

b.add(ui.table(q), { after: 'latency' })
// Error: kernel-boot has no node "latency". Did you mean "lat"? Ids: faults, p95, phase, lat, slow, tail.

b.add(ui.table(q))
// Error: an added node needs an id, so later ops can address it: ui.table(q).id('…').
```

## Notes

- An override whose target disappeared from the source (someone removed `lat`) is kept,
  marked `stale`, and listed by `ws.describe('kernel-boot')`, so the agent can drop or
  re-aim it.
- Ops are small JSON (`{op, at, from, to, node?}`), so a plan card can show them, the log
  records them, and `ws.history('kernel-boot')` lists who changed what.
- The mutation API is for live, conversational edits. For larger changes the agent writes
  source like a person does (`ws.board(name).source(text)`), and the build gives the
  same diagnostics a person sees.
