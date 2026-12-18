---
Title: '14. Templates, slots and functions that return builders'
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
Summary: 'Plain functions are the unit of reuse; ui.slot/fill leave holes in a template; lib() shares functions between boards; docs follow the template''s attributes.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 14 of Tap''s JS API: building many similar panels and boards from one definition.'
WhenToUse: 'Reading the Tap API examples in order; repeating a section per subsystem or per run.'
---

# 14. Templates, slots and functions that return builders

**Level:** extending · **Shows:** functions as templates, `ui.slot` and `.fill`, `lib()`, docs that follow parameters

Because builders are values, the main tool for reuse is a JavaScript function. A function
that takes a subsystem name and returns a section is a template. When most of the section
is the same everywhere but one part differs, the template leaves a **slot**. Each use
fills it, and a slot left empty disappears.

Functions that more than one board uses go in a library document, `lib/common.js`, which
boards load with `lib('common')`. A library is evaluated once per build and returns its
exports. Editing it rebuilds the boards that load it (the IR records the dependency).

![wireframe](14-composition.svg)

```js
// lib/common.js
exports.subsystem = (s) =>
  ui.section(s,
    ui.stat(tap.events(s + '.*').run(param.ref('run')).count()).label('events').id(s + '-n'),
    ui.chart.area(tap.events(s + '.*').run(param.ref('run')).since('5m').bucket('5s').agg({ n: x.count() }))
      .x('t').y('n').id(s + '-rate'),
    ui.slot('extra'),                                             // a hole each use may fill
  ).set('subsystem', s).id(s)
   .doc(c => ({ summary: `${c.attr('subsystem')} at a glance`,
                facts: [`${c.board.value(s + '-n').toLocaleString()} events this run`] }))

// boards/subsystems.js
const { subsystem } = lib('common')
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })

const extras = {
  mm:    ui.timeline(tap.derived('fault-bursts').run(run)).lane('cpu').start('t0').end('t1'),
  sched: ui.chart.line(tap.derived('runqueue').run(run)).x('ts').y('len').split('cpu'),
  irq:   ui.chart.bar(tap.derived('irq-spans').run(run).groupBy(d => ({ irq: d.irq }))
           .agg({ p95: d => d.dur_us.p(95) })).x('irq').y('p95'),
}

dash('subsystems')
  .params(run)
  .view(ui.row(
    ...ui.list(Object.keys(extras), s => subsystem(s).fill('extra', extras[s]))   // ⚙
  ))
  .register()
```

## Notes

- `param.ref('run')` is a placeholder for a parameter the template does not declare: it
  binds to the board's `run` when the board is built, and building fails if the board has
  none (`subsystem uses param "run"; declare it with .params(param.select('run', …))`).
- `.fill('extra', node)` on a builder that has no such slot fails with the slots it has:
  `section has no slot "extras". Slots here: extra.`
- Ids made from arguments (`s + '-n'`) stay unique across uses; a template that hard-codes
  an id fails at the second use, with both paths.
- A whole board can be a template too: `lib('common').runBoard(runId)` returning a
  `dash(...)` lets the agent stamp out "the same board for boot-18" in one call.
