---
Title: '9. A handler: from events to derived rows'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - actors
    - sqlite
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'handler(name).on(type).key().reduce() runs in the actor, in a reactor turn after each ingest commit, keeping per-key state as JSON rows in the derived table; install() serializes the chain, compiles it in the actor and dry-runs it; tap.derived() reads the rows.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 9 of Tap''s JS API: handlers, derived state, install, failures.'
WhenToUse: 'Reading the Tap API examples in order; writing a first handler.'
---

# 9. A handler: from events to derived rows

**Level:** handlers · **Shows:** `handler()`, `.on`, `.key`, `.reduce`, `.const`, `.install()`, `tap.derived()`

Queries compute on demand. A **handler** computes as data arrives, and keeps the result.
It runs in the actor, on real events (▶): in a reactor turn on `table:events`, right
after each ingest commit, and never inside the ingest turn. Ingest therefore stays fast,
and a broken handler cannot lose an event. For each new event of its type, the handler
computes a key, loads that key's state, applies `reduce`, and writes the state back as
a row of the `derived` table (`view, key, data JSON, seq, ts, run`). This is step 1's
"events + JSON": no table is created at runtime.

`install()` is where the build-time/runtime split is most visible. The page sends the
chain of calls to the actor, with each lambda as its source text. The actor compiles
every lambda on its own (`new Function`), so a lambda cannot close over variables of
the page. Before going live, it dry-runs the handler on the last 500 events of its type
and reports what failed.

![wireframe](09-handler.svg)

```js
handler('faults-by-cpu')
  .on('mm.fault')                                              // a type, a glob 'mm.*', or a list
  .key(e => e.data.cpu)                                        // ▶ in the actor, per event
  .reduce((s, e) => ({ n: s.n + 1,
                       worst: Math.max(s.worst, e.data.lat_us) }),
          { n: 0, worst: 0 })                                  // state of a new key
  .version(1)
  .doc({ summary: 'Fault count and worst latency per vCPU.' })
  .install()
// installed faults-by-cpu v1: dry run on 500 mm.fault events, 4 keys, 0 errors; live from seq 1043

// a board reads derived rows like events: rows are {key, ...data, seq, ts, run}
const perCpu = tap.derived('faults-by-cpu').order(d => d.key)
ui.chart.bar(perCpu).x('key').y('n').title('Faults per CPU').id('percpu')
  .highlight((r, c) => r.worst === Math.max(...c.rows.map(o => o.worst)))   // ▶
```

## Diagnostics

```js
const threshold = 250
handler('slow-by-cpu').on('mm.fault').key(e => e.data.cpu)
  .reduce((s, e) => ({ slow: s.slow + (e.data.lat_us > threshold ? 1 : 0) }), { slow: 0 })
  .install()
// Error: install failed: reduce uses "threshold", which is not defined inside it.
//   Handlers run in the actor, so their lambdas cannot see the page's variables.
//   Pass values with .const({ threshold: 250 }) and read c.const.threshold:
//   .reduce((s, e, c) => … e.data.lat_us > c.const.threshold …)

handler('faults-by-cpu').on('mm.fault').key(e => e.data.cpu.eq(3))
// Error: install failed: key returned a function call result of e.data.cpu.eq, but e is a
//   real event in a handler (▶): e.data.cpu is the number 3, not a column. Use === .
```

## Notes

- Handler lambdas: `key(e, c)`, `where(e, c)` (skip events), `reduce(state, e, c)`.
  `c` has `c.const`, `c.key`, `c.emit(type, data)` (example 12), `c.put(view, key, data)`
  (example 11) and `c.log(...)`.
- A handler that throws at runtime stops at that event and shows
  `failing at seq 52,114: TypeError: e.data.lat_us is undefined` on its card; events keep
  arriving, and the handler resumes from its cursor once it is fixed and installed again.
- The reactor turn emits a tick with the views it changed
  (`{seq, views: {'faults-by-cpu': 4}}`), so `tap.derived('faults-by-cpu')` panels re-read.
- The source and status live in `handlers/faults-by-cpu`; `ws.handlers()` lists them for the
  agent with their docs, versions, lag and errors.
