---
Title: '4. Buckets and a line chart'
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
Summary: 'since/bucket/agg turn events into a time series; percentiles compile to SQL window functions (nearest rank); ui.chart.line draws it and live ticks append buckets.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 4 of Tap''s JS API: time windows, buckets, aggregates and charts.'
WhenToUse: 'Reading the Tap API examples in order.'
---

# 4. Buckets and a line chart

**Level:** basics · **Shows:** `.since`, `.bucket`, `.agg`, aggregates on columns, `ui.chart.line`, `.explain()`

A time series is a query with a window, a bucket size and aggregates. `.since('5m')`
keeps the last five minutes (by the event's server timestamp). `.bucket('1s')` adds a
`t` column and groups by it. `.agg({...})` names the values per bucket. Aggregates are
methods on columns (`e.data.lat_us.p(95)`) or helpers (`x.count()`), and they are
build-time (⚙) like everything inside a query.

SQLite has no percentile function, but it has window functions. The compiler numbers
the values inside each bucket (`row_number() OVER (PARTITION BY t ORDER BY v)`) and
keeps, per percentile, the smallest value whose rank reaches it: the nearest-rank
percentile, exact, computed entirely in SQL. There is no post step, and no values travel
to JavaScript. `.explain()` shows the generated SQL. On a live board, a tick re-runs only
the buckets newer than the last one drawn (the query knows its window, so it appends).

![wireframe](04-time-series.svg)

```js
const lat = tap.events('mm.fault')
  .since('5m')
  .bucket('1s')                                       // adds t (bucket start, ms)
  .agg({
    n:   x.count(),
    p50: e => e.data.lat_us.p(50),                    // ⚙ aggregate on a JSON column
    p95: e => e.data.lat_us.p(95),
  })
  .id('lat')
  .doc({ summary: 'p50 and p95 of lat_us per second.' })

ui.chart.line(lat)
  .x('t')
  .y('p50', 'p95')                                    // one line each, labelled in place
  .yLabel('µs')
  .title('Fault latency')

lat.explain()
// plan lat:
//   sql:  WITH b AS (SELECT (ts/1000)*1000 AS t, json_extract(data,'$.lat_us') AS v
//                    FROM events WHERE type = ? AND ts >= ?),
//              r AS (SELECT t, v, row_number() OVER (PARTITION BY t ORDER BY v) AS rn,
//                           count(*) OVER (PARTITION BY t) AS n FROM b)
//         SELECT t, max(n) AS n,
//                min(CASE WHEN rn * 100 >= 50 * n THEN v END) AS p50,
//                min(CASE WHEN rn * 100 >= 95 * n THEN v END) AS p95
//         FROM r GROUP BY t ORDER BY t
//   percentiles: nearest rank, in SQL (window functions), no post step
//   live: append buckets with t >= last drawn t
//   reads: type mm.fault
```

## Notes

- `rn * 100 >= 95 * n` is "rank at least 95% of the count" in integers, so it needs no
  `ceil` (which SQLite has only with its math extension). Percentiles of two fields in
  one query number each field in its own window.
- Other aggregates: `.avg()`, `.sum()`, `.min()`, `.max()`, `.first()`, `.last()`,
  `.countDistinct()`, `x.count()`, `x.rate()` (events per second in the bucket).
- `.groupBy(e => ({ cpu: e.data.cpu }))` with `.bucket` gives one series per CPU;
  `ui.chart.line(q).x('t').y('p95').split('cpu')` draws them (example 7 shows
  small multiples instead).
- Durations are strings (`'500ms'`, `'1s'`, `'5m'`, `'2h'`) or milliseconds, or a
  parameter (next example). A wrong one says so:
  `bucket('1 sec'): a duration is a number of ms or "500ms", "1s", "5m", "2h"`.
