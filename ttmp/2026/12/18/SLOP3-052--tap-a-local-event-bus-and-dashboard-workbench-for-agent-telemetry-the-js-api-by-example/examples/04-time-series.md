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
Summary: 'since/bucket/agg turn events into a time series; percentiles become a SQL step plus a post step; ui.chart.line draws it and live ticks append buckets.'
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

SQLite has no percentile function. The compiler splits the plan: SQL groups by bucket
and collects the values with `json_group_array`, and the actor computes p50 and p95 from
each array. `.explain()` shows that split. On a live board, a tick re-runs only the
buckets newer than the last one drawn (the query knows its window, so it appends).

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
//   sql:  SELECT (ts/1000)*1000 AS t, count(*) AS n,
//                json_group_array(json_extract(data,'$.lat_us')) AS _lat_us
//         FROM events WHERE type = ? AND ts >= ? GROUP BY t ORDER BY t
//   post: percentile(_lat_us, 50) → p50; percentile(_lat_us, 95) → p95   (actor, JS)
//   live: append buckets with t >= last drawn t
//   reads: type mm.fault
```

## Notes

- Other aggregates: `.avg()`, `.sum()`, `.min()`, `.max()`, `.first()`, `.last()`,
  `.countDistinct()`, `x.count()`, `x.rate()` (events per second in the bucket).
- `.groupBy(e => ({ cpu: e.data.cpu }))` with `.bucket` gives one series per CPU;
  `ui.chart.line(q).x('t').y('p95').split('cpu')` draws them (example 7 shows
  small multiples instead).
- Durations are strings (`'500ms'`, `'1s'`, `'5m'`, `'2h'`) or milliseconds, or a
  parameter (next example). A wrong one says so:
  `bucket('1 sec'): a duration is a number of ms or "500ms", "1s", "5m", "2h"`.
