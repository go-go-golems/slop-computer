// node --test apps/tap/test/round3.test.js
// Fixtures from round 3 of the OG persona runs (SLOP3-057, after the round): each failed on
// 1d62dc9b the way an agent saw it fail, and passes after the fix.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../verbs/lib/core.js');
const D = require('../verbs/lib/dsl.js');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function db() {
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  return d;
}
const rows = (d, q, params) => { const c = q.toSQL(params); return d.prepare(c.sql).all(...c.args); };
const sorted = (r) => Object.keys(r).sort().reduce((o, k) => { o[k] = r[k]; return o; }, {});
const view = () => require('../verbs/lib/view.js');

// r3a/flaky-tests and five more runs, both agents: x.pct beside a percentile failed with
// 'agg "fail_pct": with percentiles, each value is one aggregate (no arithmetic between them)'
test('arithmetic and x.pct beside percentiles in one .agg', () => {
  const d = db();
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  [['a', 'pass', 10], ['a', 'fail', 20], ['a', 'pass', 30], ['a', 'pass', 40], ['b', 'pass', 5], ['b', 'pass', 5], ['b', 'pass', 100], ['b', 'pass', 5]]
    .forEach(([name, status, ms], i) => ins.run(1000 + i, 'r1', 'og', 'test.case', JSON.stringify({ name, status, ms })));
  const q = C.events('test.case').groupBy((e) => ({ name: e.data.name })).agg({
    runs: C.x.count(),
    failed: C.x.countIf((e) => e.data.status.eq('fail')),
    fail_pct: C.x.pct((e) => e.data.status.eq('fail')),
    p95: (e) => e.data.ms.p(95),
    spread: (e) => e.data.ms.p(95).sub(e.data.ms.p(50)),
  });
  const r = rows(d, q).sort((x, y) => (x.name < y.name ? -1 : 1));
  assert.deepStrictEqual(r.map((x) => [x.name, x.runs, x.failed, x.fail_pct, x.p95, x.spread]), [['a', 4, 1, 25, 40, 20], ['b', 4, 0, 0, 100, 95]]);
  // the output columns keep the order of .agg (the page and board check read the first one)
  assert.deepStrictEqual(Object.keys(r[0]), ['name', 'runs', 'failed', 'fail_pct', 'p95', 'spread']);
  // .having and .count() of groups work on it too
  assert.strictEqual(rows(d, q.having((x) => x.fail_pct.gt(0)))[0].name, 'a');
});

// r3b/oversell-alert: ui.stat(tap.events('alert.orders')) showed "4,184": the seq of the first event
test('a stat over a query that returns events says so', () => {
  const V = view();
  const src = "dash('al').view(ui.grid(ui.stat(tap.events('alert.orders')).label('alerts').id('a'), ui.stat(tap.events('alert.orders').count()).label('n').id('n'), ui.stat(tap.events('alert.orders').latest(1)).value(r => r.length).label('v').id('v'))).register()";
  const ir = D.create({ install: () => ({}) }).evaluateBoard(src).build({ runs: [] });
  const [qa, qn, qv] = ['a', 'n', 'v'].map((id) => ir.nodes[id].query);
  const ev = sorted({ seq: 4184, ts: 1, run: 'r', source: 'handler:alerts', type: 'alert.orders', data: {} });
  const one = V.display(ir, { [qa]: [ev], [qn]: [{ v: 1 }], [qv]: [ev] });
  assert.match(one.a.warning || '', /returns events/);
  assert.match(one.a.warning, /seq/);
  assert.strictEqual(one.n.warning, undefined);
  assert.strictEqual(one.v.warning, undefined);   // .value(…) chose what to show
  // before any event arrives too: the query decides, not the rows
  const none = V.display(ir, { [qa]: [], [qn]: [{ v: 0 }], [qv]: [] });
  assert.match(none.a.warning || '', /returns events/);
  assert.match(V.shows(one.a), /returns events/);
});
