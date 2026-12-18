---
Title: '3. Reaching into arbitrary JSON'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
    - sqlite
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Build-time lambdas over a symbolic row compile to json_extract SQL; the Proxy turns misuse (>, number methods, typos, unknown types) into errors that name the fix.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 3 of Tap''s JS API: where, select, the symbolic row and its diagnostics.'
WhenToUse: 'Reading the Tap API examples in order.'
---

# 3. Reaching into arbitrary JSON

**Level:** basics · **Shows:** the symbolic row, `.where`, `.select`, `.toSQL()`, Proxy diagnostics

The JSON the OG sends has no schema, so queries reach into it by path. Inside
`.where(...)` and `.select(...)` the lambda receives `e`, a **symbolic row**: a Proxy
that records the paths you touch. `e.data.lat_us` is not a number but a column
expression, `json_extract(data, '$.lat_us')`. The lambda runs once, at build time (⚙),
and what it returns becomes SQL. Comparisons are methods (`.gt`, `.eq`, `.in`,
`.between`), because JavaScript's `>` cannot be intercepted.

When you need plain JavaScript on real rows, add a runtime step after the SQL:
`.filter(r => …)` or `.map(r => …)` (▶). They run in the page on the rows that came
back, and the IR shows them as post-processing steps after the query.

![wireframe](03-json-fields.svg)

```js
const slow = tap.events('mm.fault')
  .where(e => e.data.lat_us.gt(100))                  // ⚙ → json_extract(data,'$.lat_us') > ?
  .select(e => ({ cpu: e.data.cpu,                    // ⚙ → one SQL column per key
                  addr: e.data.addr,
                  lat: e.data.lat_us }))
  .latest(50)                                         // ORDER BY seq DESC LIMIT 50
  .map(r => ({ ...r, page: r.addr.slice(0, -3) }))   // ▶ runtime, on the 50 rows
  .doc({ summary: 'The 50 most recent faults slower than 100 µs.' })

slow.toSQL()
// { sql: "SELECT json_extract(data,'$.cpu') AS cpu, json_extract(data,'$.addr') AS addr,
//          json_extract(data,'$.lat_us') AS lat FROM events
//         WHERE type = ? AND json_extract(data,'$.lat_us') > ? ORDER BY seq DESC LIMIT 50",
//   args: ['mm.fault', 100], post: ['map'] }

ui.table(slow).title('slow faults').sort('lat', 'desc')
```

## Diagnostics (what the Proxy says)

```js
tap.events('mm.fault').where(e => e.data.lat_us > 100)
// TypeError: e.data.lat_us is a column while the query is built (⚙), not a number.
//   Compare with a method: e.data.lat_us.gt(100).
//   For JavaScript on real rows, use .filter(r => r.lat > 100) after .select(…) (▶).

tap.events('mm.fault').select(e => ({ lat: e.data.lat_us.toFixed(1) }))
// TypeError: toFixed is a number method; e.data.lat_us is a column here (⚙).
//   Format on the panel: ui.table(q).format('lat', v => v.toFixed(1)) (▶),
//   or round in SQL: e.data.lat_us.round(1).

tap.events('mm.fault').wehre(e => e.data.cpu.eq(3))
// Error: query has no method "wehre". Did you mean "where"?

tap.events('mm.falt')
// warning (not an error: types appear when the OG first sends them):
//   no events of type "mm.falt" yet. Near it: mm.fault (12,408 events).

tap.events('mm.fault').where(e => e.data.latency.gt(100))
// warning at first run: mm.fault events never had data.latency
//   (fields seen in the last 1,000: cpu, addr, lat_us, ip). Did you mean lat_us?
```

## Notes

- Paths: `e.data.a.b`, `e.data['odd-key']`, `e.data.stack[0]`. Top-level columns:
  `e.seq`, `e.ts`, `e.run`, `e.source`, `e.type`.
- Casts and helpers: `.num()`, `.int()`, `.str()`, `.round(n)`, `.lower()`, `.like('ext4_%')`,
  `.isNull()`, `x.and(a, b)`, `x.or(a, b)`, `x.not(a)`, `x.lit(v)`.
- Values from your code (`gt(100)`) become bound SQL arguments, never text in the SQL.
- The page sends `{sql, args}` to the actor's `query` action, which runs it read-only (the
  `database` module as `actor-read`), so a query can never write.
