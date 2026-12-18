---
Title: '2. A number that keeps itself current'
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
Summary: 'ui.stat over a counting query, with a first doc(): a static object, then a lambda that reads live context.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 2 of Tap''s JS API: queries that return one value, and doc() in its two forms.'
WhenToUse: 'Reading the Tap API examples in order.'
---

# 2. A number that keeps itself current

**Level:** basics · **Shows:** `tap.events(type)`, `.count()`, `ui.stat`, the two forms of `.doc()`

`tap.events('mm.fault')` is a **query**: an immutable value that describes rows of the
`events` table. It runs nothing until a panel shows it. Every method returns a new query,
so you can keep one in a variable and derive others from it. `.count()` turns it into a
query that returns a single number, which is the shape `ui.stat` expects.

Every construct in the API takes `.doc()`. Given an object, the doc is fixed. Given a
function, the doc is computed each time someone looks at it (a hover card, the agent
reading the board), from a context that knows the live values. Here the card says what
the number means, and the lambda adds the current total and rate.

![wireframe](02-stat.svg)

```js
const faults = tap.events('mm.fault').run(param.current('run'));   // the open run

dash('first')
  .title('Kernel boot')
  .view(ui.row(
    ui.stat(faults.count())
      .label('Page faults')
      .sub((n, c) => '+' + c.rate('1m').toFixed(0) + ' per second')   // ▶ runtime, in the page
      .doc({ summary: 'Count of mm.fault events in this run.',
             body: 'Pushed by the OG from the QEMU tracepoint hook, one per fault.' })
      .doc(c => ({ facts: [`type mm.fault · ${c.value.toLocaleString()} so far`,
                           `rate ${c.rate('1m').toFixed(0)}/s over the last minute`] })),

    ui.stat(tap.events('boot.phase').latest(1)
              .select(e => ({ name: e.data.name, ts: e.ts })))           // ⚙ build time
      .label('Boot phase')
      .value(r => r.name)                                               // ▶ the row → the big text
      .sub((v, c) => 'since ' + c.clock(c.row.ts)),
  ))
  .register()
```

## Notes

- **Two docs on one node merge**, in order: the object gives `summary` and `body`, and the
  lambda adds `facts`. A doc lambda gets `c` with `c.value` (what the panel shows),
  `c.rows`, `c.params`, `c.rate(window)` and `c.node` (the panel's IR node).
- **The marks used in all examples:** ⚙ build time means the lambda runs once, while the
  board is built, usually against a symbolic row (`e => e.data.name` becomes SQL).
  ▶ runtime means it runs in the page, or in the actor for handlers, on real values,
  every time they change.
- `param.current('run')` is a hidden parameter: it follows the run the OG has open. A
  later example makes it a visible select.
- A mistake is reported where it is made:
  `ui.stat(tap.events('mm.fault'))` fails with
  `stat shows one value; this query returns rows. Use .count(), .latest(1).select(…) or .agg({…}) first.`
