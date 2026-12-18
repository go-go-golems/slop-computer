---
Title: '19. Later: materializing into a typed table (SLOP3-051)'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - sqlite
    - actors
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'With runtime tables (SLOP3-051), handler().materialize() writes typed rows into t_* tables with indexes; tap.table() queries them with plain columns; rebuilds swap tables; nothing else in the API changes.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 19 of Tap''s JS API: the step after events + JSON, once slop.tables exists.'
WhenToUse: 'Reading the Tap API examples in order; planning SLOP3-051''s use in Tap.'
---

# 19. Later: materializing into a typed table (SLOP3-051)

**Level:** later · **Shows:** `.materialize()`, `tap.table()`, what the compiler does differently, rebuild by table swap

Step 1 keeps everything as JSON: events in `events.data`, derived state in `derived.data`.
That holds up at tens of events per second for a long time. When one type becomes the
center of the work (millions of `mm.fault` rows, queried by cpu and latency all day), it
deserves a table of its own with real columns and an index. SLOP3-051 lets Tap's actor
create tables named `t_*` at runtime. On Tap's side, one new handler method and one new
query source are the whole change.

`.materialize(name, columns)` makes a handler write one typed row per event (or per key,
with `reduce`) into `t_<name>`. `tap.table(name)` is a query source like `tap.events`,
but its symbolic row has plain columns, so `t.lat_us.gt(250)` compiles to `lat_us > ?`
and the index is used. A new version rebuilds into `t_<name>__v2` and swaps it in with a
rename, the same swap as example 10 with tables in place of views.

![wireframe](19-runtime-tables.svg)

```js
handler('faults-table')
  .on('mm.fault')
  .materialize('faults', {                        // → CREATE TABLE t_faults (seq INTEGER PRIMARY KEY, ts, run, cpu, addr, lat_us, ip)
    cpu: 'INTEGER', addr: 'TEXT', lat_us: 'INTEGER', ip: 'TEXT',
  }, { index: [['cpu', 'lat_us'], ['run', 'seq']] })
  .row(e => ({ cpu: e.data.cpu, addr: e.data.addr, lat_us: e.data.lat_us, ip: e.data.ip }))   // ▶ per event
  .version(1)
  .install()
// installed faults-table v1: created t_faults and 2 indexes; backfilling 1,290,000 events beside the live stream

const slow = tap.table('faults')
  .where((t, p) => t.lat_us.gt(p.threshold))     // ⚙ a real column now
  .select(t => ({ cpu: t.cpu, addr: t.addr, lat: t.lat_us }))
  .order(t => t.lat_us, 'desc').limit(20)

slow.toSQL().sql
// SELECT cpu, addr, lat_us AS lat FROM t_faults WHERE lat_us > ? ORDER BY lat_us DESC LIMIT 20
// (example 6's version: json_extract(data,'$.lat_us') on events, filtered by type)

// boards switch by changing the source of a query; panels, params, docs and fragments stay
ws.board('kernel-boot').set('slow.query', slow)
```

## Notes

- Creating the table is an actor action with `requires: 'admin'`, so only the person
  (or the agent acting for them in a plan they approve) can shape storage.
- Column types are checked against the type's inferred fields before the table is made:
  `lat_us is int in 1,000 of 1,000 mm.fault events; INTEGER fits` or
  `addr is a hex string; TEXT, not INTEGER`.
- The JSON path keeps working: `tap.events('mm.fault')` still reads the log, which stays the
  source of truth. Dropping `t_faults` loses nothing that a rebuild cannot make again.
- Until SLOP3-051 lands, `.materialize` fails with
  `this server does not let apps create tables (slop.tables); derived rows stay JSON (tap.derived).`
