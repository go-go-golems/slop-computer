---
Title: '11. Pairing events into spans'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - actors
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'handler.spans() pairs start and end events by a key into span rows (guest timestamps, duration, open spans on timeout); it is a library built on handler() with c.put(); ui.timeline draws lanes.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 11 of Tap''s JS API: stateful handlers, combinators built from handlers, timelines.'
WhenToUse: 'Reading the Tap API examples in order; turning enter/exit events into durations.'
---

# 11. Pairing events into spans

**Level:** handlers · **Shows:** `handler.spans()`, how it is built from `handler()`, `c.put`, `ui.timeline`

Kernel instrumentation produces pairs: `irq.enter`/`irq.exit`, `boot.phase` begin/end,
`sched.switch` in/out. `handler.spans()` pairs a start event with the next end event that
has the same key, and writes one derived row per span, with the guest's own timestamps
(so QEMU's clock and the server's clock never mix). A start with no end within the timeout
becomes an open span (`open: true`), drawn as a bar running off the edge.

`handler.spans` is not special. It is a few lines over `handler()`: the state of a key is
the open start event, and each completed pair is written with `c.put(view, key, data)`,
a second output beside the state. Your own combinators are written the same way, and can
be shared as fragments (example 13).

![wireframe](11-spans.svg)

```js
handler.spans('irq-spans')
  .start('irq.enter').end('irq.exit')
  .by(e => `${e.data.cpu}:${e.data.irq}`)                        // ▶ pairs per cpu and irq
  .fields((a, b) => ({ cpu: a.data.cpu, irq: a.data.irq,
                       t0: a.data.t_ns, t1: b.data.t_ns,
                       dur_us: (b.data.t_ns - a.data.t_ns) / 1000 }))
  .timeout('1s')
  .doc({ summary: 'IRQ handling time, one row per enter/exit pair.' })
  .install()

const spans = tap.derived('irq-spans').run(run).since(win)
ui.timeline(spans)
  .lane('cpu').start('t0').end('t1').clock('ns')
  .label(s => s.dur_us > 1000 ? `irq ${s.irq} · ${(s.dur_us / 1000).toFixed(1)} ms` : '')   // ▶
  .tone(s => s.dur_us > 1000 ? 'hot' : 'ok')                                                // ▶
  .title('IRQ spans').id('irqs')

// what handler.spans expands to, roughly (it is a library function, not core):
handler('irq-spans')
  .on(['irq.enter', 'irq.exit'])
  .const({ timeout_ns: 1e9 })
  .key(e => `${e.data.cpu}:${e.data.irq}`)
  .reduce((open, e, c) => {
    if (e.type === 'irq.enter') return { start: e }                     // state: the open start
    if (open && open.start) c.put('irq-spans', c.key + ':' + open.start.seq, {
      cpu: open.start.data.cpu, irq: open.start.data.irq,
      t0: open.start.data.t_ns, t1: e.data.t_ns, dur_us: (e.data.t_ns - open.start.data.t_ns) / 1000 })
    return null                                                         // nothing open now
  }, null)
  .sweep((open, c) => open && c.now_ns - open.start.data.t_ns > c.const.timeout_ns
                      ? c.put('irq-spans', c.key + ':' + open.start.seq, { /* …, */ open: true }) : null)
```

## Notes

- State rows live in the view `irq-spans.state` (hidden); span rows in `irq-spans`. A view
  is just a value of the `view` column, so this needs no new table.
- `.sweep(fn)` runs on an alarm (every second by default) over keys with state; it is how
  timeouts and windows close without a new event.
- Timeline clocks: `'ns' | 'us' | 'ms' | 'server'`. With `'server'` the bars use `ts`, the
  time the event reached Tap.
- An end without a start is counted in the handler's status (`unpaired: 3`) instead of
  being dropped silently.
