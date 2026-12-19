// node --test apps/tap/test/round1.test.js
// Fixtures from round 1 of the OG persona runs (SLOP3-055, SLOP3-056): each failed on
// 127ed441 the way an agent saw it fail, and passes after the fix.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../verbs/lib/core.js');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// three suite runs, newest last: 4, 5 and 1 failures (r1a/flaky-tests showed 10 for the last)
function suites() {
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  [[4, 7], [5, 6], [1, 10]].forEach(([fail, pass], i) => ins.run(1000 + i, 'suite-' + (i + 1), 'og', 'test.run', JSON.stringify({ fail, pass, max: 100 + i })));
  return d;
}
const rows = (d, q, params) => { const c = q.toSQL(params); return d.prepare(c.sql).all(...c.args); };

test('latest(1) before agg aggregates the newest event only', () => {
  const q = C.events('test.run').latest(1).agg({ v: (e) => e.data.fail.sum() });
  assert.deepStrictEqual(rows(suites(), q).map((r) => r.v), [1]);
});

test('latest(n) before count, groupBy, bucket and a percentile', () => {
  const d = suites();
  assert.strictEqual(rows(d, C.events('test.run').latest(2).count())[0].v, 2);
  assert.deepStrictEqual(rows(d, C.events('test.run').latest(2).groupBy((e) => ({ run: e.run })).agg({ n: C.x.count() }).order('run')).map((r) => r.run), ['suite-2', 'suite-3']);
  assert.strictEqual(rows(d, C.events('test.run').latest(2).agg({ p: (e) => e.data.fail.p(100) }))[0].p, 5);
  assert.strictEqual(rows(d, C.events('test.run').where((e) => e.data.fail.gt(1)).latest(1).agg({ v: (e) => e.data.fail.sum() }))[0].v, 5);
});

test('a field named like an aggregate: every misuse names e.data.at(…)', () => {
  const sel = () => C.events('test.run').select((e) => ({ worst: e.data.max }));
  assert.throws(sel, /at\('max'\)/);
  assert.throws(() => C.events('test.run').agg({ m: (e) => e.data.max.max() }), /at\('max'\)/);
  assert.throws(() => C.events('test.run').groupBy((e) => ({ c: e.data.count })), /at\('count'\)/);
  // the escape works, and the methods still work
  assert.deepStrictEqual(rows(suites(), C.events('test.run').agg({ m: (e) => e.data.at('max').max() }))[0].m, 102);
  assert.deepStrictEqual(rows(suites(), C.events('test.run').agg({ m: (e) => e.data.fail.max() }))[0].m, 5);
});

test('a handler key of null counts the event under the key ""', () => {
  const h = C.compileHandler({ name: 'fails', on: ['order.failed'], key: '(e) => e.run', reduce: '(s, e) => ({ n: s.n + 1 })', init: { n: 0 } });
  const store = new Map();
  const io = { get: (v, k) => store.get(k), put: (v, k, d) => store.set(k, d), emit: () => {} };
  const evs = [{ seq: 1, run: 'r1', type: 'order.failed', data: {} }, { seq: 2, run: null, type: 'order.failed', data: {} }, { seq: 3, run: null, type: 'order.failed', data: {} }];
  assert.strictEqual(C.runHandler(h, evs, io, 'fails'), 3);
  assert.deepStrictEqual(store.get(''), { n: 2 });
  assert.deepStrictEqual(store.get('r1'), { n: 1 });
});

// r1c/flaky-tests copied examples show into a board file: its # headings failed to parse
// five times. Both outputs are JavaScript that evaluates and builds now.
test('examples show (and --source) is a board file for every example', () => {
  const D = require('../verbs/lib/dsl.js');
  const CAT = require('../verbs/lib/catalog.js');
  const src = fs.readFileSync(path.join(__dirname, '..', 'verbs', 'examples.js'), 'utf8');
  const local = (p) => require(path.join(__dirname, '..', 'verbs', p));
  const { show } = new Function('require', '__verb__', 'doc', src + '\nreturn { show };')(local, () => {}, () => {});
  for (const b of CAT.boards) {
    for (const onlySource of [false, true]) {
      const out = show(b.name, onlySource);
      assert.ok(!/^\s*#/m.test(out), b.name + ': a # line');
      const s = D.create({ install: () => ({}) });
      s.evaluateBoard(out).build({ runs: [] });
    }
  }
});

// The task recipes added after round 1 are code an agent copies: the board recipes build,
// and every query they compile runs on Tap's tables.
test('the round 1 recipes build and their SQL runs', () => {
  const D = require('../verbs/lib/dsl.js');
  const H = require('../verbs/lib/help.js');
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  const help = H.create({ types: () => ({}), boards: () => [] });
  for (const name of ['recipe: a test suite', 'recipe: a live service']) {
    const e = help(name);
    const code = (e && (e.example || e.ex || (typeof e === 'string' ? e : ''))) || '';
    assert.ok(/dash\(/.test(code), name + ': no board code in ' + JSON.stringify(e).slice(0, 200));
    const ir = D.create({ install: () => ({}) }).evaluateBoard(code).build({ runs: ['r1'] });
    for (const q of Object.values(ir.queries)) if (q.sql) d.prepare(q.sql).all(...q.args);
  }
});
