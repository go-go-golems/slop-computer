// node --test apps/tap/test/round2.test.js
// Fixtures from round 2 of the OG persona runs (SLOP3-057): each failed on 489be8b8 the
// way an agent saw it fail, and passes after the fix.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../verbs/lib/core.js');
const D = require('../verbs/lib/dsl.js');
const H = require('../verbs/lib/help.js');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function db() {
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  return d;
}
const rows = (d, q, params) => { const c = q.toSQL(params); return d.prepare(c.sql).all(...c.args); };
// rows as the page and the CLI receive them: slop's JSON API sorts object keys
const sorted = (r) => Object.keys(r).sort().reduce((o, k) => { o[k] = r[k]; return o; }, {});
const view = () => require('../verbs/lib/view.js');

// r2b/flaky-tests: agg({ tests, failed, ms }) showed "0 tests (this run)": the stat took
// the alphabetically first key (failed), not the query's first column (tests).
test('a stat shows the query\'s first column, not the first key of a row', () => {
  const V = view();
  const src = "const q = tap.events('test.suite').agg({ tests: e => e.data.tests.max(), failed: e => e.data.fail.max(), ms: e => e.data.ms.max() })\n" +
    "dash('t').view(ui.stat(q).label('tests (this run)').id('n')).register()";
  const ir = D.create({ install: () => ({}) }).evaluateBoard(src).build({ runs: [] });
  const qid = ir.nodes.n.query;
  const shown = V.display(ir, { [qid]: [sorted({ tests: 8, failed: 0, ms: 1671.7 })] });
  assert.strictEqual(shown.n.value, 8);
  assert.strictEqual(shown.n.column, 'tests');
  assert.strictEqual(shown.n.text, '8');
});

test('display: units and formats, table cells in query order, a tail line, callback errors', () => {
  const V = view();
  const src = "const q = tap.events('http.request').groupBy(e => ({ route: e.data.route })).agg({ p95: e => e.data.ms.p(95), n: x.count() })\n" +
    "dash('d').view(ui.grid(\n" +
    "  ui.stat(q).value(rows => rows[0].p95).unit('ms').id('p'),\n" +
    "  ui.stat(q).value(rows => rows.length).format(v => v + ' routes').id('r'),\n" +
    "  ui.stat(q).value(rows => rows[0].p95).format(v => v.method.toUpperCase()).id('bad'),\n" +
    "  ui.table(q).id('t'),\n" +
    "  ui.tail(tap.events('http.request').select(e => ({ route: e.data.route, ms: e.data.ms }))).format(e => e.data.route + ' ' + e.data.ms).id('tail')\n" +
    ")).register()";
  const ir = D.create({ install: () => ({}) }).evaluateBoard(src).build({ runs: [] });
  const data = {};
  data[ir.nodes.p.query] = [sorted({ route: '/items', p95: 212.4, n: 40 }), sorted({ route: '/orders', p95: 9, n: 3 })];
  data[ir.nodes.tail.query] = [sorted({ route: '/items', ms: 4 })];
  const shown = V.display(ir, data);
  assert.strictEqual(shown.p.text, '212 ms');
  assert.strictEqual(shown.r.text, '2 routes');
  assert.match(shown.bad.errors.join(' '), /format: Cannot read properties of undefined/);
  assert.deepStrictEqual(shown.t.columns, ['route', 'p95', 'n']);
  assert.deepStrictEqual(shown.t.cells, ['/items', '212', '40']);
  // r2a/instrument-live: a tail's format gets the projected row, not a raw event
  assert.match(shown.tail.errors.join(' '), /format: Cannot read properties of undefined \(reading 'route'\)/);
});

// four round 2 transcripts: x.countIf(…).mul(100) is not a function
test('arithmetic on x helpers, and x.pct', () => {
  const d = db();
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  [200, 200, 409, 500, 500, 200, 409, 503].forEach((s, i) => ins.run(1000 + i, i < 4 ? 'a' : 'b', 'og', 'order', JSON.stringify({ status: s })));
  const q = C.events('order').groupBy((e) => ({ run: e.run })).agg({
    n: C.x.count(),
    fail_pct: C.x.countIf((e) => e.data.status.gte(500)).num().mul(100).div(C.x.count()),
    pct: C.x.pct((e) => e.data.status.gte(500)),
    refused: C.x.pct((e) => e.data.status.eq(409)),
  }).order('run');
  const r = rows(d, q);
  assert.deepStrictEqual(r.map((x) => [x.run, x.n, x.fail_pct, x.pct, x.refused]), [['a', 4, 25, 25, 25], ['b', 4, 50, 50, 25]]);
});

// r2c/flaky-tests: .where(r => r.failed.gt(0)) after .agg answered "failed is not one of them"
test('.where on an output of .agg names .having', () => {
  const q = () => C.events('test.case').groupBy((e) => ({ test: e.data.name })).agg({ failed: C.x.countIf((e) => e.data.status.eq('fail')) }).where((r) => r.failed.gt(0));
  assert.throws(q, /failed is an output of \.agg.*\.having\(r => r\.failed\.gt\(0\)\)/);
});

// r2c/slow-route: examples show http-before-after; a lookup answered notFound: a live service
test('recipes by name, from api show and from examples show', () => {
  const help = H.create({ types: () => ({}), boards: () => [] });
  for (const n of ['a live service', 'live-service', 'recipe: a live service']) {
    const e = help(n);
    assert.ok(e && !e.notFound && /dash\('service'\)/.test(JSON.stringify(e)), n + ': ' + JSON.stringify(e).slice(0, 200));
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'verbs', 'examples.js'), 'utf8');
  const local = (p) => require(path.join(__dirname, '..', 'verbs', p));
  const { show } = new Function('require', '__verb__', 'doc', src + '\nreturn { show };')(local, () => {}, () => {});
  const out = show('http-before-after', false);
  assert.match(out, /recipe: HTTP before and after/);
  assert.match(out, /ws\.compare/);
});

test('the order-alert recipe reports percentages', () => {
  const help = H.create({ types: () => ({}), boards: () => [] });
  assert.match(JSON.stringify(help('recipe: an order alert')), /x\.pct\(/);
});
