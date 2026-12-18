---
Title: '10. Changing a handler and rebuilding'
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
Summary: 'A new version of a handler is rebuilt from the event log beside the old one (view@2, chunks per turn continued by alarms) and swapped in when it catches up; installing changed code without a version bump is refused with a choice.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 10 of Tap''s JS API: versions, replay, swap and partial replays.'
WhenToUse: 'Reading the Tap API examples in order; changing a handler that already has data.'
---

# 10. Changing a handler and rebuilding

**Level:** handlers · **Shows:** `.version`, rebuild beside the live version, `.replay`, `ui.handlers()`

The event log is never thrown away, so derived state can always be made again. When a
handler changes shape (here it gains a `slow` count, with the threshold passed in as a
constant), you install it with a higher version. Tap rebuilds the new version beside the
old one. v2's rows are written under the view `faults-by-cpu@2`, from seq 0, a chunk of
2,000 events per actor turn (a turn may run for 5 s), each chunk continued by an alarm.
v1 keeps serving the boards the whole time.

When v2's cursor reaches the head, one turn applies the events that arrived meanwhile,
deletes v1's rows and renames v2's view to `faults-by-cpu`. Boards see one tick naming the
view, and re-read it. Nothing on a board changes during the rebuild except the badge on
panels that read the view.

![wireframe](10-rebuild.svg)

```js
handler('faults-by-cpu')
  .on('mm.fault')
  .const({ threshold: 250 })
  .key(e => e.data.cpu)
  .reduce((s, e, c) => ({
      n: s.n + 1,
      worst: Math.max(s.worst, e.data.lat_us),
      slow: s.slow + (e.data.lat_us > c.const.threshold ? 1 : 0),   // new field
    }), { n: 0, worst: 0, slow: 0 })
  .version(2)
  .install()
// installed faults-by-cpu v2: rebuilding from seq 0 beside v1 (1,290,000 mm.fault events, ~3 min)

// only recent runs matter? replay a slice instead of the whole log
handler('faults-by-cpu') /* …same chain… */ .version(3).replay({ runs: tap.runs().latest(5) }).install()

// a board panel that shows every handler's state: version, lag, rebuild progress, errors
ui.handlers().id('handlers')

// the agent, or a button, can force a replay of the same version (a fixed bug in a lambda)
ws.rebuild('faults-by-cpu')                 // example 16 introduces ws
```

## Diagnostics

```js
// v2 is live; the code changes again but the version does not:
handler('faults-by-cpu') /* …different reduce… */ .version(2).install()
// Error: faults-by-cpu v2 is installed with other code; its rows were made by that code.
//   Bump .version(3) to rebuild, or .install({ keep: true }) to continue the old rows
//   with the new code (rows made before stay as they were).
```

## Notes

- A rebuild's status lives in the handler's document
  (`{version: 1, rebuilding: {version: 2, seq: 812000, of: 1290000}}`), which `ui.handlers()`
  and the agent both read.
- Panels that read a rebuilding view can opt into the new version early:
  `tap.derived('faults-by-cpu').version('next')`, which is useful for comparing v1 and v2
  side by side while v2 fills.
- With SLOP3-051, the same swap works on typed tables (`t_faults__v2` renamed over
  `t_faults`); see example 19.
