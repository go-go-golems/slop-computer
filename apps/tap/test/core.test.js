// node --test apps/tap/test/core.test.js
// The shared core: symbolic rows → SQL (run against a real SQLite through node:sqlite),
// diagnostics, percentiles, and handlers over events.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../verbs/lib/core.js');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function db() {
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  let ts = 1000000;
  for (let i = 0; i < 400; i++) {
    ts += 25;
    ins.run(ts, i < 200 ? 'boot-16' : 'boot-17', 'og', 'mm.fault', JSON.stringify({ cpu: i % 4, addr: '0x7f' + (i % 7), lat_us: 10 + (i * 37) % 500 }));
    if (i % 10 === 0) ins.run(ts, i < 200 ? 'boot-16' : 'boot-17', 'og', 'sched.switch', JSON.stringify({ cpu: i % 4, prev: i, next: i + 1 }));
  }
  return d;
}
const run = (d, q, params) => { const c = q.toSQL(params); return d.prepare(c.sql).all(...c.args); };

test('where/select compile to json_extract with bound args', () => {
  const q = C.events('mm.fault').where((e) => e.data.lat_us.gt(100)).select((e) => ({ cpu: e.data.cpu, lat: e.data.lat_us })).latest(5);
  const c = q.toSQL();
  assert.match(c.sql, /json_extract\(data, '\$\.lat_us'\) > \?/);
  assert.deepStrictEqual(c.args, ['mm.fault', 100]);
  const rows = run(db(), q);
  assert.strictEqual(rows.length, 5);
  assert.ok(rows.every((r) => r.lat > 100 && 'cpu' in r));
});

test('select args come before where args (text order)', () => {
  const q = C.events('mm.fault').where((e) => e.data.cpu.eq(2)).select((e) => ({ slow: e.data.lat_us.gt(250), lat: e.data.lat_us })).limit(50);
  const c = q.toSQL();
  assert.deepStrictEqual(c.args, [250, 'mm.fault', 2]);
  const rows = run(db(), q);
  assert.ok(rows.length > 0 && rows.every((r) => (r.slow === 1) === (r.lat > 250)));
});

test('params bind values; run, since and x.when', () => {
  const q = C.events('mm.fault').run({ _isParam: true, name: 'run' }).since({ _isParam: true, name: 'window' })
    .where((e, p) => C.x.when(p.onlySlow, e.data.lat_us.gt(p.threshold), true)).count();
  const d = db();
  const all = run(d, q, { run: 'boot-17', window: '1h', onlySlow: false, threshold: 250 })[0].v;
  const slow = run(d, q, { run: 'boot-17', window: '1h', onlySlow: true, threshold: 250 })[0].v;
  assert.strictEqual(all, 200);
  assert.ok(slow > 0 && slow < all);
  const lastSecond = run(d, q, { run: 'boot-17', window: '1s', onlySlow: false, threshold: 0 })[0].v;
  assert.strictEqual(lastSecond, 41, 'a 1 s window anchored at the run’s newest event: 40 events + the one on the edge');
  assert.deepStrictEqual(q.toSQL({ run: 'x', window: '5m', onlySlow: true, threshold: 1 }).params.sort(), ['onlySlow', 'run', 'threshold', 'window']);
});

test('percentiles are nearest rank, in SQL', () => {
  const q = C.events('mm.fault').bucket('1s').agg({ n: C.x.count(), p50: (e) => e.data.lat_us.p(50), p95: (e) => e.data.lat_us.p(95), worst: (e) => e.data.lat_us.max() });
  const c = q.toSQL();
  assert.match(c.sql, /row_number\(\) OVER \(PARTITION BY g0 ORDER BY v1 IS NULL, v1\)/);
  const d = db();
  const rows = d.prepare(c.sql).all(...c.args);
  const raw = d.prepare("SELECT (ts/1000)*1000 AS t, json_extract(data,'$.lat_us') AS v FROM events WHERE type='mm.fault'").all();
  for (const r of rows) {
    const vs = raw.filter((x) => x.t === r.t).map((x) => x.v).sort((a, b) => a - b);
    const nr = (p) => vs[Math.ceil((p / 100) * vs.length) - 1];
    assert.strictEqual(r.n, vs.length);
    assert.strictEqual(r.p50, nr(50));
    assert.strictEqual(r.p95, nr(95));
    assert.strictEqual(r.worst, vs[vs.length - 1]);
  }
});

test('series: one array of sub-bucket values per group', () => {
  const q = C.events('mm.fault').groupBy((e) => ({ cpu: e.data.cpu })).agg({ n: C.x.count(), s: (e) => e.data.lat_us.series('1s'), c: (e) => e.seq.series('1s', 'count') });
  const rows = C.shapeRows(q.spec(), run(db(), q));
  assert.strictEqual(rows.length, 4);
  rows.forEach((r) => { assert.ok(Array.isArray(r.s) && r.s.length >= 9); assert.strictEqual(r.c.reduce((a, b) => a + b, 0), r.n); });
});

test('x.runStart aligns each run at its own start', () => {
  const q = C.events('mm.fault').bucket('1s', { by: (e) => e.ts.sub(C.x.runStart(e.run)) }).groupBy((e) => ({ run: e.run })).agg({ n: C.x.count() });
  const rows = run(db(), q);
  const byRun = {}; rows.forEach((r) => { (byRun[r.run] = byRun[r.run] || []).push(r.t); });
  assert.deepStrictEqual(Object.keys(byRun).sort(), ['boot-16', 'boot-17']);
  Object.keys(byRun).forEach((k) => assert.strictEqual(Math.min(...byRun[k]), 0, k + ' starts at 0'));
});

test('groupBy with aggregates, and order by an output column', () => {
  const q = C.events('mm.fault').groupBy((e) => ({ cpu: e.data.cpu })).agg({ n: C.x.count(), avg: (e) => e.data.lat_us.avg() }).order('n', 'desc');
  const rows = run(db(), q);
  assert.strictEqual(rows.length, 4);
  assert.ok(rows[0].n >= rows[3].n);
});

test('globs and lists of types; latest(n) is newest first', () => {
  const d = db();
  assert.strictEqual(run(d, C.events('sched.*').count())[0].v, 40);
  assert.strictEqual(run(d, C.events(['mm.fault', 'sched.switch']).count())[0].v, 440);
  const r = run(d, C.events().latest(3));
  assert.ok(r[0].seq > r[1].seq && r[1].seq > r[2].seq);
});

test('derived rows: flattened data fields', () => {
  const d = db();
  d.prepare("INSERT INTO derived(view, key, data, seq, ts, run) VALUES ('faults-by-cpu', '3', '{\"n\":7,\"worst\":400}', 1, 1, 'boot-17')").run();
  const q = C.derived('faults-by-cpu').where((r) => r.n.gt(5));
  const rows = C.shapeRows(q.spec(), run(d, q));
  assert.strictEqual(rows[0].n, 7);
  assert.strictEqual(rows[0].key, '3');
});

test('diagnostics name the fix', () => {
  assert.throws(() => C.events('mm.fault').where((e) => e.data.lat_us > 100), /is a column while the query is built.*\.gt\(100\)/s);
  assert.throws(() => C.events('mm.fault').select((e) => ({ lat: e.data.lat_us.toFixed(1) })), /toFixed is a number method/);
  assert.throws(() => C.events('mm.fault').wehre(() => 1), /Did you mean "where"/);
  assert.throws(() => C.events('mm.fault').where((e) => e.lat_us.gt(1)), /JSON fields are under e\.data/);
  assert.throws(() => C.events('mm.fault').where((e) => e.data.lat_us.avg()), /belongs in \.agg/);
  assert.throws(() => C.events('mm.fault').where((e, p) => e.data.x.gt(p.treshold)).toSQL({ threshold: 1 }), /param "treshold" has no value/);
  assert.throws(() => C.events('mm.fault').params(['threshold']).where((e, p) => e.data.x.gt(p.treshold)), /Did you mean p\.threshold/);
  assert.throws(() => C.events('mm.fault').bucket('1 sec'), /a duration is a number of ms/);
  assert.throws(() => C.events('mm.fault').agg({ n: (e) => e.data.cpu }), /must be an aggregate/);
});

test('handlers: reduce per key, emit, put; skip own events', () => {
  const h = C.compileHandler({
    name: 'faults-by-cpu', on: ['mm.fault'], key: 'e => e.data.cpu',
    reduce: '(s, e, c) => { const n = s.n + 1; if (e.data.lat_us > c.const.t && !s.alerted) c.emit("alert.slow", { cpu: e.data.cpu }); return { n, worst: Math.max(s.worst, e.data.lat_us), alerted: s.alerted || e.data.lat_us > c.const.t } }',
    init: { n: 0, worst: 0, alerted: false }, const: { t: 450 },
  });
  const state = new Map(), emitted = [];
  const io = { get: (v, k) => state.get(v + '/' + k), put: (v, k, d) => state.set(v + '/' + k, d), emit: (t, d) => emitted.push([t, d]) };
  const evs = [];
  for (let i = 0; i < 100; i++) evs.push({ seq: i + 1, ts: i, run: 'r', source: 'og', type: i % 5 ? 'mm.fault' : 'sched.switch', data: { cpu: i % 2, lat_us: i * 5 } });
  evs.push({ seq: 200, ts: 200, run: 'r', source: 'handler:faults-by-cpu', type: 'mm.fault', data: { cpu: 0, lat_us: 1 } });
  const n = C.runHandler(h, evs, io, 'faults-by-cpu');
  assert.strictEqual(n, 80);
  assert.strictEqual(state.get('faults-by-cpu/0').n + state.get('faults-by-cpu/1').n, 80);
  assert.strictEqual(emitted.length, 2, 'one alert per cpu');
});

test('handlers: spans pair start and end by key', () => {
  const h = C.compileHandler({ name: 'irq-spans', kind: 'spans', on: ['irq.*'], spans: { start: 'irq.enter', end: 'irq.exit', by: 'e => e.data.cpu + ":" + e.data.irq', fields: '(a, b) => ({ cpu: a.data.cpu, irq: a.data.irq, t0: a.data.t_ns, t1: b.data.t_ns })' } });
  const state = new Map();
  const io = { get: (v, k) => state.get(v + '/' + k) || undefined, put: (v, k, d) => d === null ? state.delete(v + '/' + k) : state.set(v + '/' + k, d), emit() {} };
  const evs = [
    { seq: 1, ts: 1, type: 'irq.enter', data: { cpu: 0, irq: 11, t_ns: 100 } },
    { seq: 2, ts: 2, type: 'irq.enter', data: { cpu: 1, irq: 11, t_ns: 150 } },
    { seq: 3, ts: 3, type: 'irq.exit', data: { cpu: 0, irq: 11, t_ns: 400 } },
    { seq: 4, ts: 4, type: 'irq.exit', data: { cpu: 1, irq: 11, t_ns: 900 } },
  ];
  C.runHandler(h, evs, io, 'irq-spans');
  const spans = [...state.entries()].filter(([k]) => k.startsWith('irq-spans/')).map(([, v]) => v);
  assert.strictEqual(spans.length, 2);
  assert.deepStrictEqual(spans.map((s) => s.dur).sort((a, b) => a - b), [300, 750]);
});

test('handler lambdas cannot see outer variables', () => {
  const h = C.compileHandler({ name: 'x', on: 'a', key: 'e => threshold', reduce: '(s) => s', init: 0 });
  assert.throws(() => C.runHandler(h, [{ seq: 1, type: 'a', data: {} }], { get() {}, put() {}, emit() {} }, 'x'), /threshold is not defined/);
});

test('yaml prints compactly', () => {
  const y = C.yaml({ types: { 'mm.fault': { n: 12, fields: { cpu: { type: 'int' } } } }, list: [1, 2, 3] });
  assert.match(y, /mm\.fault:\n\s+n: 12/);
  assert.match(y, /list: \[1, 2, 3\]/);
});

test('persona round 1: having, count of groups, countDistinct with a lambda, when without else', () => {
  const d = db();
  // seconds with at least 4 faults over 100 µs, per run: brute force against having + count
  const ev = d.prepare("SELECT run, ts, json_extract(data,'$.lat_us') AS lat FROM events WHERE type = 'mm.fault'").all();
  const per = {}; ev.forEach((e) => { const k = e.run + '/' + (e.ts - e.ts % 1000); per[k] = (per[k] || 0) + (e.lat > 100 ? 1 : 0); });
  const want = Object.values(per).filter((n) => n >= 4).length;
  const secs = C.events('mm.fault').groupBy((e) => ({ run: e.run })).bucket('1s').agg({ slow: (e) => C.x.when(e.data.lat_us.gt(100), 1).count() });
  const got = run(d, secs.having((r) => r.slow.gte(4)).count())[0].v;
  assert.strictEqual(got, want);
  assert.strictEqual(run(d, secs.having((r) => r.slow.gte(4))).length, want);
  // count() of groups is the number of groups
  assert.strictEqual(run(d, C.events('mm.fault').groupBy((e) => ({ cpu: e.data.cpu })).count())[0].v, new Set(ev.map(() => 0)).size && d.prepare("SELECT count(DISTINCT json_extract(data,'$.cpu')) AS n FROM events WHERE type='mm.fault'").get().n);
  // countDistinct takes a lambda as well as an expression
  const nd = d.prepare("SELECT count(DISTINCT run) AS n FROM events WHERE type='mm.fault'").get().n;
  assert.strictEqual(run(d, C.events('mm.fault').agg({ n: C.x.countDistinct((e) => e.run) }))[0].n, nd);
  assert.strictEqual(run(d, C.events('mm.fault').agg({ n: (e) => C.x.countDistinct(e.run) }))[0].n, nd);
  // x.when without an else is NULL: a conditional sum sums only the matching rows
  const s17 = d.prepare("SELECT sum(json_extract(data,'$.lat_us')) AS s FROM events WHERE type='mm.fault' AND run='boot-17'").get().s;
  assert.strictEqual(run(d, C.events('mm.fault').agg({ s: (e) => C.x.when(e.run.eq('boot-17'), e.data.lat_us).sum() }))[0].s, s17);
  // a lambda where a value belongs, and count() after a page filter, say what to do
  assert.throws(() => C.events('mm.fault').where((e) => C.x.when((r) => r, 1, 0)), /a function where a value is expected/);
  assert.throws(() => C.events('mm.fault').bucket('1s').agg({ n: C.x.count() }).filter((r) => r.n > 3).count(), /having/);
});

test('percentiles rank only values that are there (review of PR #72)', () => {
  // [null, null, 10, 20, 30, 40]: count(v) is 4, so nulls must not take ranks 1 and 2
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  [null, null, 10, 20, 30, 40].forEach((v, i) => ins.run(1000 + i, 'r', 'og', 'm', JSON.stringify(v === null ? { other: 1 } : { lat: v })));
  ins.run(1010, 'r', 'og', 'm', JSON.stringify({ lat: null }));
  const [row] = run(d, C.events('m').agg({ p50: (e) => e.data.lat.p(50), p95: (e) => e.data.lat.p(95), p100: (e) => e.data.lat.p(100), n: C.x.count() }));
  assert.deepStrictEqual({ p50: row.p50, p95: row.p95, p100: row.p100, n: row.n }, { p50: 20, p95: 40, p100: 40, n: 7 });
  // per bucket too: one bucket all null gives null, not a value
  ins.run(5000, 'r', 'og', 'm', JSON.stringify({ other: 2 }));
  const rows = run(d, C.events('m').bucket('1s').agg({ p95: (e) => e.data.lat.p(95) }));
  assert.deepStrictEqual(rows.map((r) => [r.t, r.p95]), [[1000, 40], [5000, null]]);
});

test('persona round 2: x.max(fn), latest after agg, .and on a row', () => {
  const d = db();
  const [r] = run(d, C.events('mm.fault').agg({ last: C.x.max((e) => e.ts), lo: C.x.min((e) => e.data.lat_us), p95: C.x.p(95, (e) => e.data.lat_us), n: C.x.count() }));
  const [t] = run(d, C.events('mm.fault').agg({ last: (e) => e.ts.max(), lo: (e) => e.data.lat_us.min(), p95: (e) => e.data.lat_us.p(95) }));
  assert.deepStrictEqual({ last: r.last, lo: r.lo, p95: r.p95 }, { ...t });
  assert.throws(() => C.events('kernel.oops').groupBy((e) => ({ comm: e.data.comm })).agg({ n: C.x.count() }).order('n', 'desc').latest(2), /\.order\('n', 'desc'\)\.limit\(2\)/);
  assert.throws(() => C.events('mm.fault').where((e) => e.and(e.data.cpu.eq(1))), /a row has no \.and: combine conditions on them/);
});

test('synthesis of rounds 1-3: x.countIf, a condition\'s .count(), nested lambdas, map context', () => {
  const d = db();
  const [a] = run(d, C.events('mm.fault').agg({ slow: C.x.countIf((e) => e.data.lat_us.gt(300)), all: C.x.count() }));
  const [b] = run(d, C.events('mm.fault').agg({ slow: (e) => C.x.when(e.data.lat_us.gt(300), 1).count() }));
  assert.strictEqual(a.slow, b.slow);
  assert.ok(a.slow > 0 && a.slow < a.all, 'countIf counts only the matching rows');
  const [c] = run(d, C.events('mm.fault').agg({ slow: C.x.countIf(C.x.lit(1).eq(1)) }));
  assert.strictEqual(c.slow, a.all, 'countIf takes a condition too');
  assert.throws(() => C.events('mm.fault').agg({ n: (e) => e.data.lat_us.gt(300).count() }), /counts every row it is not NULL for, false included[\s\S]*x\.countIf/);
  assert.throws(() => C.events('mm.fault').agg({ n: (e) => C.x.and(e.data.cpu.eq(1), e.data.lat_us.gt(3)).count() }), /counts every row/);
  // e => x.countDistinct(e => …): the lambda's lambda is called too
  const [n1] = run(d, C.events('mm.fault').agg({ cpus: (e) => C.x.countDistinct((f) => f.data.cpu) }));
  const [n2] = run(d, C.events('mm.fault').agg({ cpus: C.x.countDistinct((f) => f.data.cpu) }));
  assert.deepStrictEqual(n1, n2);
  assert.strictEqual(n1.cpus, 4);
  // .map gets c.rows (the rows before it) and errors say what it gets
  const q = C.events('mm.fault').groupBy((e) => ({ cpu: e.data.cpu })).agg({ n: C.x.count() }).map((r, c) => ({ ...r, share: r.n / c.rows.reduce((s, x) => s + x.n, 0) }));
  const rows = C.applyPost(q._spec, run(d, q), { params: {} });
  assert.strictEqual(Math.round(rows.reduce((s, r) => s + r.share, 0) * 1000), 1000);
  const bad = C.events('mm.fault').map((r, c) => c.rows.nope.x);
  assert.throws(() => C.applyPost(bad._spec, [{ a: 1 }], { params: {} }), /^Error: \.map\(…\): .*\(\.map gets \(row, c, i\) after SQL: c\.params, c\.rows\)/);
});
