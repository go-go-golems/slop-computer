// node --test apps/tap/test/catalog.test.js
// Every example board evaluates, builds, and its SQL runs on demo data (handlers included).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const C = require('../verbs/lib/core.js');
const D = require('../verbs/lib/dsl.js');
const SC = require('../verbs/lib/scenarios.js');
const CAT = require('../verbs/lib/catalog.js');

function loaded() {
  const d = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'sql')).sort()) d.exec(fs.readFileSync(path.join(__dirname, '..', 'sql', f), 'utf8'));
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  const push = (evs, run, source) => evs.forEach((e) => ins.run(e.ts, run, source, e.type, JSON.stringify(e.data)));
  const t0 = 1_800_000_000_000;
  for (let i = 0; i < 4; i++) {
    push(SC.generate('boot', { seed: 11 + i, t0: t0 + i * 60000, seconds: 10, slow: i >= 2 ? { mm_init: 1.55 } : {} }), 'boot-' + (14 + i), 'demo');
    push(SC.generate('faults', { seed: 100 + i, t0: t0 + i * 60000, seconds: 4 }), 'boot-' + (14 + i), 'demo');
  }
  push(SC.generate('boot', { seed: 19, t0: t0 + 290000, seconds: 10 }), 'boot-19', 'demo');
  push(SC.generate('kernel', { seed: 19, t0: t0 + 300000, seconds: 60 }), 'boot-19', 'demo');
  push(SC.generate('og', { seed: 5, t0: t0 + 300000, seconds: 60, every: 2500 }), 'boot-19', 'og');
  push(SC.generate('oops', { seed: 3, t0: t0 + 300000, seconds: 60, rate: 0.3 }), 'boot-19', 'demo');
  return d;
}
// run the catalog's handlers over the log, the way the actor's build does (one pass)
function runHandlers(d) {
  const installed = [];
  const s = D.create({ install: (spec) => installed.push(spec) });
  Object.keys(CAT.handlers).forEach((k) => s.evaluate(CAT.handlers[k].source));
  const evs = d.prepare('SELECT seq, ts, run, source, type, data FROM events ORDER BY seq').all().map((r) => Object.assign({}, r, { data: JSON.parse(r.data) }));
  const up = d.prepare('INSERT INTO derived(view, key, data, seq, ts, run) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(view, key) DO UPDATE SET data = excluded.data, seq = excluded.seq, ts = excluded.ts, run = excluded.run');
  const del = d.prepare('DELETE FROM derived WHERE view = ? AND key = ?');
  const get = d.prepare('SELECT data FROM derived WHERE view = ? AND key = ?');
  const emitted = [];
  installed.forEach((spec) => {
    const h = C.compileHandler(spec);
    C.runHandler(h, evs, {
      get: (v, k) => { const r = get.get(v, k); return r ? JSON.parse(r.data) : undefined; },
      put: (v, k, data, e) => data === null ? del.run(v, k) : up.run(v, k, JSON.stringify(data), e.seq, e.ts, e.run),
      emit: (type, data, e, src) => emitted.push([e.ts, e.run, src, type, JSON.stringify(data)]),
    }, spec.name);
  });
  const ins = d.prepare('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)');
  emitted.forEach((r) => ins.run(...r));
  return { installed, emitted: emitted.length };
}

test('every example board builds and its queries run', () => {
  const d = loaded();
  const hs = runHandlers(d);
  assert.strictEqual(hs.installed.length, Object.keys(CAT.handlers).length);
  assert.ok(hs.emitted > 0, 'slow-alert emitted alerts');
  const runs = d.prepare('SELECT run FROM events WHERE run IS NOT NULL GROUP BY run ORDER BY min(ts) DESC').all().map((r) => r.run);
  const report = [];
  for (const b of CAT.boards) {
    const s = D.create({});
    const board = s.evaluateBoard(b.source);
    assert.strictEqual(board.name, b.name);
    const params = b.name === 'boot-compare' ? { a: 'boot-16', b: 'boot-17' } : {};
    const ir = board.build({ runs, params });
    let rows = 0, empty = [];
    for (const q of Object.values(ir.queries)) {
      if (q.runs) continue;
      let r;
      try { r = d.prepare(q.sql).all(...q.args); } catch (e) { assert.fail(b.name + ' ' + q.id + ' (' + q.nodes.join(',') + '): ' + e.message + '\n' + q.sql); }
      rows += r.length;
      if (!r.length || (r.length === 1 && Object.values(r[0]).every((v) => v === null || v === 0))) empty.push(q.nodes.join(','));
    }
    report.push(b.name + ': ' + Object.keys(ir.nodes).length + ' nodes, ' + Object.keys(ir.queries).length + ' queries, ' + rows + ' rows' + (empty.length ? ', empty: ' + empty.join(' ') : ''));
  }
  console.log(report.join('\n'));
});

test('the catalog names its handlers and feeds', () => {
  CAT.boards.forEach((b) => {
    assert.ok(b.feed && b.feed.length, b.name + ' has feed commands');
    (b.handlers || []).forEach((h) => assert.ok(CAT.handlers[h], b.name + ' needs handler ' + h));
  });
});
