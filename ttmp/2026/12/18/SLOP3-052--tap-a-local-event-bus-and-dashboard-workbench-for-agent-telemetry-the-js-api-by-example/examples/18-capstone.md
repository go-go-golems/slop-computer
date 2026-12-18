---
Title: '18. Comparing two boots'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
    - agent
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Everything together: two run params, a compare fragment for stats, runs aligned at their start, split series, boot phases as spans from a handler, alerts, docs that state the finding; built by the agent from a template in one plan.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 18 of Tap''s JS API: a complete board that answers "what changed between boot-16 and boot-17?".'
WhenToUse: 'Reading the Tap API examples in order; seeing how the pieces combine.'
---

# 18. Comparing two boots

**Level:** together · **Shows:** handlers, fragments, params, templates, runtime lambdas, docs and the agent, on one question

The OG has just changed an initcall and booted again. The question is the one Tap exists
for: what changed between boot-16 and boot-17? This board answers it with pieces from
every earlier example. Two run parameters and an "align at start" toggle make the runs
comparable. A `compare` fragment turns any stat over both runs into "B's value, and its
difference from A". A spans handler turns `boot.phase` begin/end events into phases. The
board's doc states the finding in one line, so the hover card and the agent both lead with it.

The person did not write this board by hand. They asked "compare the last two boots",
and the agent made one `ws.plan`, shown at the end, that installs the phases handler
and registers `lib('common').compareBoard(...)`. Both appear on one card for approval.

![wireframe](18-capstone.svg)

```js
// fragments/compare.js: a stat over rows {run, v}; shows B, and B's difference from A
fragment('compare').for('stat')
  .attr('better', 'lower')
  .decorate(b => b
    .value((rows, c) => rows.find(r => r.run === c.params.b)?.v)                             // ▶
    .sub((v, c) => {
      const a = c.rows.find(r => r.run === c.params.a)?.v
      if (a == null) return `${c.params.a} has none`
      const d = v - a, pct = a ? Math.round(100 * d / a) : 0
      return `B ${d >= 0 ? '+' : '−'}${c.fmt(Math.abs(d))} (${pct}%) vs A`
    })
    .tone((v, c) => { const a = c.rows.find(r => r.run === c.params.a)?.v
                      return a == null ? 'ok' : (c.attr('better') === 'lower' ? v > a * 1.05 : v < a * 0.95) ? 'bad' : 'ok' }))

// lib/common.js
exports.compareBoard = (name) => {
  const a = param.select('a', tap.runs().latest(20), { default: 'previous', label: 'run A' })
  const b = param.select('b', tap.runs().latest(20), { default: 'latest', label: 'run B' })
  const align = param.toggle('align', true, { label: 'align at start' })
  const both = (q) => q.where((e, p) => e.run.in([p.a, p.b]))
  const byRun = (q, agg) => both(q).groupBy(e => ({ run: e.run })).agg(agg)
  const t = (e, p) => x.when(p.align, e.ts.sub(x.runStart(e.run)), e.ts)                    // ⚙ SQL
  const grew = (s, rows) => {                    // ▶ seconds this phase took longer than in the other run
    const o = rows.find(r => r.name === s.name && r.run !== s.run)
    return o ? (s.t1 - s.t0 - (o.t1 - o.t0)) / 1e9 : 0
  }

  const phases = both(tap.derived('boot-phases'))

  return dash(name).title('Boot compare').params(a, b, align)
    .view(ui.stack(
      ui.grid(
        ui.stat(byRun(phases, { v: d => d.t1.max().sub(d.t0.min()).div(1e9) })).use('compare').label('Boot time').unit('s').id('boot'),
        ui.stat(byRun(tap.events('mm.fault'), { v: x.count() })).use('compare').label('Faults').id('faults'),
        ui.stat(byRun(tap.events('mm.fault'), { v: e => e.data.lat_us.p(95) })).use('compare').label('p95 latency').unit('µs').id('p95'),
        ui.stat(byRun(tap.events('alert.*'), { v: x.count() })).use('compare').label('Alerts').id('alerts-n'),
      ).cols(4),
      ui.chart.line(both(tap.events('mm.fault')).bucket('100ms', { by: t })
          .groupBy(e => ({ run: e.run })).agg({ p95: e => e.data.lat_us.p(95) }))
        .x('t').y('p95').split('run').unit('µs').title('Fault latency p95 · A vs B').id('cmp'),
      ui.grid(
        ui.timeline(phases).lane('run').start('t0').end('t1').clock('ns')
          .label((s, c) => s.run === c.params.b && grew(s, c.rows) > 0.1 ? `${s.name} +${grew(s, c.rows).toFixed(1)} s` : s.name)
          .tone((s, c) => s.run === c.params.b && grew(s, c.rows) > 0.1 ? 'hot' : 'ok')
          .title('Boot phases').id('phases').span(2),
        ui.table(tap.events('alert.*').run(b).select(e => ({ time: e.ts.sub(x.runStart(e.run)), what: e.data.slow })))
          .format('time', v => '+' + (v / 1000).toFixed(1) + ' s').title('Alerts in B').id('alerts'),
      ).cols(3),
    ))
    .doc(c => {                                                                                // ▶ the finding first
      const rows = c.board.rows('phases')
      const worst = rows.filter(s => s.run === c.params.b)
        .map(s => ({ s, d: grew(s, rows) })).sort((p, q) => q.d - p.d)[0]
      return { summary: `${c.params.b} vs ${c.params.a}: boot ${c.board.text('boot')}` +
                        (worst && worst.d > 0.1 ? `, ${worst.d.toFixed(1)} s of it in ${worst.s.name}` : ''),
               see: ['kernel-boot', 'queries/slow-faults'] }
    })
}

// what the agent ran, for "compare the last two boots"
await ws.plan('Compare boot-16 and boot-17', () => {
  ws.install(handler.spans('boot-phases')
    .start('boot.phase').end('boot.phase')                    // same type: a phase ends where the next begins
    .by(e => e.run)
    .fields((a, b) => ({ name: a.data.name, t0: a.data.t_ns, t1: b.data.t_ns })))
  ws.register(lib('common').compareBoard('boot-compare'))
})
// → the card: install handler boot-phases v1 (dry run: 28 phases in 2 runs) · register board boot-compare
```

## Notes

- Every stat over two runs shares one shape, rows `{run, v}`, so one fragment handles
  them all. That is the value of putting the comparison in a fragment instead of in each panel.
- `x.runStart(run)` is the first event's `ts` of that run (an indexed lookup);
  `bucket('100ms', { by: t })` buckets on the aligned time instead of `ts`.
- `grew` is an ordinary function in the template, shared by the timeline's label, its tone
  and the board's doc: runtime lambdas in the page may close over anything in scope
  (only handler lambdas, which run in the actor, may not). `c.board.text('boot')` returns
  what another node shows, so the doc reads like the stat tiles.
- The board is a template (`compareBoard(name)`), so "the same for boot-18 vs boot-19" is
  a parameter change, and "a compare board per subsystem" is `ui.list` over `subsystem()`
  (example 14) inside it.
