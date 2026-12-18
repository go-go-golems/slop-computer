---
Title: '12. Derived events and alerts'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - actors
    - agent
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'c.emit() appends derived events (source handler:<name>) to the same log; boards mark them on charts, list them, and toast them; the OG can follow them from the CLI.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 12 of Tap''s JS API: handlers that produce events, alerts and the loop back to the OG.'
WhenToUse: 'Reading the Tap API examples in order; adding alerts.'
---

# 12. Derived events and alerts

**Level:** handlers · **Shows:** `c.emit`, `.retain`, `.marks`, event-driven page reactions, the OG following alerts

A handler can also produce **events**. `c.emit(type, data)` appends a row to the same
`events` log, with `source: 'handler:slow-alert'` and the run of the event that caused
it. Derived events are ordinary events. They show up in the tail, queries read them, other
handlers can consume them, and boards mark them on charts. A handler never receives the
events it emitted itself, so it cannot loop.

That makes alerts a pattern, not a feature: a handler that decides, an event type
`alert.*`, and panels that show it. Because alerts are in the log, the OG can see them
too. It can follow `alert.*` from its terminal and react, for example by stopping a run
that has gone wrong.

![wireframe](12-emit-alerts.svg)

```js
handler('slow-alert')
  .on('mm.fault')
  .const({ threshold_us: 1000, burst: 20 })
  .key(e => e.ts - e.ts % 1000)                                       // one state per second
  .reduce((s, e, c) => {
    const slow = s.slow + (e.data.lat_us > c.const.threshold_us ? 1 : 0)
    if (slow === c.const.burst)                                       // once per second, at the 20th
      c.emit('alert.slow_faults', { second: c.key, slow, worst_cpu: e.data.cpu })
    return { slow }
  }, { slow: 0 })
  .retain('2m')                                                       // drop per-second state after 2 minutes
  .doc({ summary: '20 or more faults over 1 ms within one second.' })
  .install()

const alerts = tap.events('alert.*').run(run).since(win)

ui.row(
  ui.chart.line(lat).x('t').y('p95')
    .marks(alerts, { at: 'ts', label: a => `${a.data.slow} slow` })   // ▶ a marker per alert
    .title('Fault latency').id('lat'),
  ui.table(alerts.select(e => ({ time: e.ts, what: e.type, slow: e.data.slow })))
    .format('time', (t, c) => c.clock(t)).title('Alerts').id('alerts'),
)

// the page reacts to new events as they arrive: a toast, once per alert
dash('kernel-boot').on('alert.*', (e, c) => c.toast(`${e.type}: ${e.data.slow} slow faults`))   // ▶
```

```sh
# the OG, from its terminal: block until the next alert of this run, print it, exit
slop tap k1 tail --type 'alert.*' --run boot-17 --follow --max 1
```

## Notes

- `.retain('2m')` deletes state rows whose key has not been touched for two minutes,
  so per-second keys do not grow without bound. Emitted events stay; they are the record.
- `dash().on(type, fn)` runs in each open page (▶) when a tick names that type, with the
  new events; `c.toast`, `c.focus(id)` and `c.flash(id)` are the page-side reactions.
- `tail --follow` is built on `slop log wait` (a long poll on the store's log), so it costs
  nothing while nothing happens.
