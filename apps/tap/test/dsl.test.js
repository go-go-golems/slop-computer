// node --test apps/tap/test/dsl.test.js
// The board DSL: build → IR, edges, explain, diff, fragments, libs, overrides, diagnostics, source.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../verbs/lib/dsl.js');

const KERNEL_BOOT = `
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const win = param.slider('window', '5m', { steps: ['1m', '5m', '15m', '1h'] })
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })
const faults = tap.events('mm.fault').run(run)
const lat = faults.since(win).bucket('1s').agg({ p50: e => e.data.lat_us.p(50), p95: e => e.data.lat_us.p(95) })
const slow = faults.since(win).where((e, p) => e.data.lat_us.gt(p.threshold))
  .select(e => ({ cpu: e.data.cpu, addr: e.data.addr, lat: e.data.lat_us })).order(e => e.data.lat_us, 'desc').limit(20)
dash('kernel-boot').title('Kernel boot').params(run, win, threshold)
  .view(ui.grid(
    ui.stat(faults.count()).label('Faults').id('faults'),
    ui.stat(faults.since(win).agg({ v: e => e.data.lat_us.p(95) })).label('p95 latency').format(v => v + ' µs').id('p95')
      .tone((v, c) => v > c.params.threshold ? 'bad' : 'ok'),
    ui.stat(tap.events('boot.stage').run(run).latest(1).select(e => ({ v: e.data.stage }))).label('Stage').id('phase'),
    ui.chart.line(lat).x('t').y('p50', 'p95').yLabel('µs').rule(c => c.params.threshold).title('Fault latency').id('lat').span(3),
    ui.table(slow).title('Slowest faults').id('slow').span(2).format('lat', v => v.toLocaleString()),
    ui.tail(tap.events().run(run)).title('Events').id('tail'),
  ).cols(3))
  .register()`;

function scope(extra) { return D.create(Object.assign({}, extra)); }

test('a board builds to nodes, queries and edges', () => {
  const s = scope();
  const b = s.evaluateBoard(KERNEL_BOOT);
  const ir = b.build({ runs: ['boot-17', 'boot-16'] });
  assert.deepStrictEqual(ir.order, ['grid-1', 'faults', 'p95', 'phase', 'lat', 'slow', 'tail']);
  assert.strictEqual(ir.values.run, 'boot-17', 'select default latest → the newest run');
  assert.ok(ir.queries[ir.nodes.lat.query].window, 'percentiles plan as window functions');
  assert.ok(ir.edges.some((e) => e[0] === 'param:threshold' && e[1] === 'lat' && e[2] && e[2].runtime));
  assert.ok(ir.edges.some((e) => e[0] === 'param:threshold' && e[1] === ir.nodes.slow.query));
  assert.match(ir.toYAML(), /lat:\n\s+kind: chart.line/);
});

test('explain: a type reruns its readers; a param splits rerun and repaint', () => {
  const ir = scope().evaluateBoard(KERNEL_BOOT).build({ runs: ['boot-17'] });
  const t = ir.explain({ type: 'mm.fault' });
  assert.deepStrictEqual(t.rerun, ['faults', 'p95', 'lat', 'slow', 'tail']);
  assert.deepStrictEqual(t.skip, ['phase']);
  const p = ir.explain({ param: 'threshold' });
  assert.deepStrictEqual(p.rerun, ['slow']);
  assert.deepStrictEqual(p.repaint.sort(), ['lat', 'p95']);
});

test('diff and edit', () => {
  const b = scope().evaluateBoard(KERNEL_BOOT);
  const ir = b.build({ runs: ['r'] });
  const next = b.edit('lat', (n) => n.title('Latency (15 m)')).build({ runs: ['r'] });
  assert.deepStrictEqual(ir.diff(next), [{ op: 'set', at: 'lat/title', from: 'Fault latency', to: 'Latency (15 m)' }]);
});

test('overrides: set on a query, add after, remove, move; with diagnostics', () => {
  const s = scope();
  const b = s.evaluateBoard(KERNEL_BOOT);
  const ops = [
    { op: 'set', at: 'lat/query/since', value: '15m' },
    { op: 'set', at: 'p95/label', value: 'p95' },
    { op: 'add', src: "ui.chart.bar(tap.derived('faults-by-cpu')).x('key').y('n').title('Faults per CPU').id('percpu')", after: 'lat' },
    { op: 'remove', id: 'phase' },
    { op: 'move', id: 'tail', before: 'faults' },
  ];
  const ir = b.build({ overrides: ops, runs: ['r'] });
  assert.deepStrictEqual(ir.nodes['grid-1'].children, ['tail', 'faults', 'p95', 'lat', 'percpu', 'slow']);
  assert.strictEqual(ir.queries[ir.nodes.lat.query].spec.since.ms, 15 * 60000);
  assert.strictEqual(ir.nodes.p95.attrs.label, 'p95');
  assert.throws(() => b.build({ overrides: [{ op: 'set', at: 'lat/since', value: '15m' }] }), /"since" belongs to its query. Use 'lat.query.since'/);
  assert.throws(() => b.build({ overrides: [{ op: 'add', src: "ui.table(tap.events('x'))", after: 'lat' }] }), /an added node needs an id/);
  assert.throws(() => b.build({ overrides: [{ op: 'add', src: "ui.table(tap.events('x')).id('t2')", after: 'latency' }] }), /no node "latency". Did you mean "lat"\?/);
});

test('fragments: use, methods, decorate, and their diagnostics', () => {
  const s = scope();
  const n = s.ui.stat(s.tap.events('mm.fault').count()).use('thresholds').warn(250).crit(400);
  assert.strictEqual(n._state.attrs.warn, 250);
  assert.strictEqual(typeof n._state.fns.tone, 'function');
  assert.throws(() => s.ui.stat(s.tap.events('a').count()).warn(250), /It comes from fragment thresholds; add \.use\('thresholds'\) first/);
  assert.throws(() => s.ui.table(s.tap.events('a')).use('thresholds'), /fragment thresholds is for stat, chart\.\*, timeline, spark; this is a table/);
  assert.throws(() => s.fragment('mine').for('stat').method('tone', (b) => b), /"tone" is a built-in method of stat/);
  s.fragment('per-run').for('stat').method('perRun', (b, r) => b.set('run', r));
  assert.strictEqual(s.ui.stat(s.tap.events('a').count()).use('per-run').perRun('boot-1')._state.attrs.run, 'boot-1');
});

test('libs and slots', () => {
  const s = scope();
  const src = `const { subsystem } = lib('common')
    const run = param.select('run', tap.runs(), { default: 'latest' })
    dash('subsystems').params(run).view(ui.row(...ui.list(['mm', 'sched'], k => subsystem(k).fill('extra', ui.md('more on ' + k).id(k + '-more'))))).register()`;
  const ir = s.evaluateBoard(src).build({ runs: ['r'] });
  assert.ok(ir.nodes['mm-n'] && ir.nodes['sched-rate'] && ir.nodes['mm-more']);
  assert.deepStrictEqual(ir.nodes['mm-n'].parent, ir.nodes['mm-rate'].parent);
});

test('node source round-trips through evaluate', () => {
  const s = scope();
  const n = s.ui.chart.line(s.tap.events('mm.fault').since('5m').bucket('1s').agg({ n: s.x.count() })).x('t').y('n').title('Faults/s').id('rate');
  const again = s.evaluate('return (' + n.toSource() + ');');
  assert.strictEqual(again.toSource(), n.toSource());
  assert.strictEqual(again._state.query.toSQL().sql, n._state.query.toSQL().sql);
});

test('handlers: spec from the builder; spans; closures are caught at install', () => {
  const installed = [];
  const s = scope({ install: (spec) => { installed.push(spec); return { ok: true }; } });
  s.handler('faults-by-cpu').on('mm.fault').key((e) => e.data.cpu).reduce((st, e) => ({ n: st.n + 1 }), { n: 0 }).version(2).install();
  assert.strictEqual(installed[0].version, 2);
  assert.match(installed[0].key, /e\.data\.cpu/);
  s.handler.spans('irq-spans').start('irq.enter').end('irq.exit').by((e) => e.data.cpu + ':' + e.data.irq).install();
  assert.deepStrictEqual(installed[1].on, ['irq.enter', 'irq.exit']);
  assert.throws(() => s.handler('x').on('a').reduce('not a fn'), /pass a function/);
});

test('diagnostics: unknown methods, wrong children, missing view', () => {
  const s = scope();
  assert.throws(() => s.ui.stat(s.tap.events('a').count()).lable('x'), /Did you mean "label"\?/);
  assert.throws(() => s.ui.grid(s.tap.events('a')), /but a query; wrap it/);
  assert.throws(() => s.ui.table(), /ui\.table\(query\): pass a query/);
  assert.throws(() => s.dash('x').register(), /give it a \.view/);
  assert.throws(() => s.dash('x').veiw(), /Did you mean "view"\?/);
  assert.throws(() => s.evaluateBoard("dash('a').view(ui.row(ui.md('x').id('d'), ui.md('y').id('d'))).register()").build(), /two nodes have the id "d"/);
});

test('grammar lists components, methods and fragments', () => {
  const g = scope().grammar();
  assert.ok(g.components['chart.line'].methods.some((m) => /^rule:/.test(m)));
  assert.ok(g.fragments.thresholds.methods.some((m) => /^warn/.test(m)));
});

test('persona round 2: a table tones and formats columns; tone errors show the forms', () => {
  const s = D.create({ warn() {} });
  const q = s.tap.events('boot.stage').groupBy((e) => ({ stage: e.data.stage })).agg({ d17: (e) => e.data.dur_ms.sum() });
  const t = s.ui.table(q).tone({ d17: (v) => (v > 0 ? 'hot' : 'ok') }).format({ d17: (v) => '+' + v }).unit({ d17: 'ms' }).tone('stage', () => 'dim').id('t');
  const ir = s.dash('x').view(t).register().build({});
  const n = ir.nodes.t;
  assert.strictEqual(typeof n.fns['tone:d17'], 'function');
  assert.strictEqual(typeof n.fns['tone:stage'], 'function');
  assert.strictEqual(typeof n.fns['format:d17'], 'function');
  assert.strictEqual(n.attrs['unit:d17'], 'ms');
  assert.ok(!Object.keys(n.fns).some((k) => /object Object/.test(k)));
  assert.throws(() => s.ui.table(q).tone(15), /a column's cells, \.tone\('d17'/);
  assert.throws(() => s.ui.stat(q).tone(15, { crit: 40 }), /\.warn\(250\)\.crit\(500\)/);
  assert.throws(() => s.ui.table(q).format('d17'), /a column, then a function/);
});

test('queries are shared by their SQL, not their source text (synthesis of rounds 1-3)', () => {
  const s = D.create({ warn() {} });
  const ir = s.evaluateBoard(`const oops = tap.events('kernel.oops')
const distinct = (f) => oops.groupBy(e => ({ v: f(e) })).count()
dash('x').view(ui.grid(
  ui.stat(distinct(e => e.data.comm)).id('procs'),
  ui.stat(distinct(e => e.run)).id('boots'),
  ui.stat(oops.agg({ n: x.countDistinct(e => e.data.comm) })).id('p2'),
  ui.stat(oops.agg({ n: x.countDistinct(e => e.run) })).id('b2'),
  ui.stat(tap.events('mm.fault').agg({ v: x.max(e => e.ts) })).id('m1'),
  ui.stat(tap.events('mm.fault').agg({ v: x.max(e => e.data.lat_us) })).id('m2'),
  ui.stat(oops.count()).id('n1'),
  ui.stat(oops.count()).id('n2'),
)).register()`).build({});
  const q = (id) => ir.nodes[id].query;
  assert.notStrictEqual(q('procs'), q('boots'));
  assert.notStrictEqual(q('p2'), q('b2'));
  assert.notStrictEqual(q('m1'), q('m2'));
  assert.strictEqual(q('n1'), q('n2'), 'the same query is still shared');
  assert.match(ir.queries[q('b2')].sql, /count\(DISTINCT run\)/);
  // the recorded source rebuilds the same query (widgets and tiles are rebuilt from it)
  const src = ir.queries[q('b2')].src;
  assert.match(src, /x\.countDistinct\(e => e\.run\)/);
  const again = s.evaluate('return (' + src + ');');
  assert.strictEqual(again.toSQL({}).sql, ir.queries[q('b2')].sql);
  assert.match(ir.queries[q('m2')].src, /x\.max\(e => e\.data\.lat_us\)/);
});

test('synthesis of rounds 1-3: replace and param-default overrides, marks run scope', () => {
  const warns = [];
  const s = D.create({ warn: (m) => warns.push(m) });
  const src = `const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const threshold = param.slider('threshold', 250, { min: 0, max: 2000 })
dash('r').params(run, threshold).view(ui.grid(
  ui.stat(tap.events('mm.fault').run(run).count()).label('Faults').id('n'),
  ui.chart.line(tap.events('mm.alloc').run(run).bucket('1s').agg({ v: x.count() })).x('t').y('v').marks(tap.events('mm.oom'), { at: 'ts' }).id('alloc'),
)).register()`;
  const d = s.evaluateBoard(src);
  const ir = d.build({ runs: ['boot-19', 'boot-18'] });
  assert.ok(warns.some((w) => /chart alloc shows one run, but its marks read every run: \.marks\(tap\.events\(…\)\.run\(run\)/.test(w)), warns.join('\n'));
  // replace keeps the id; a node with its own id takes that one
  const ov = [{ op: 'replace', id: 'n', src: "ui.table(tap.events('mm.fault').latest(5))" }, { op: 'param', name: 'threshold', default: 800 }];
  const ir2 = s.evaluateBoard(src).build({ runs: ['boot-19'], overrides: ov });
  assert.strictEqual(ir2.nodes.n.kind, 'table');
  assert.strictEqual(ir2.values.threshold, 800);
  assert.strictEqual(ir2.params.find((p) => p.name === 'threshold').default, 800);
  assert.strictEqual(ir.values.threshold, 250);
  const ir3 = s.evaluateBoard(src).build({ runs: ['boot-19'], overrides: [{ op: 'replace', id: 'n', src: "ui.stat(tap.events('mm.oom').count()).id('ooms')" }] });
  assert.ok(ir3.nodes.ooms && !ir3.nodes.n);
  assert.throws(() => s.evaluateBoard(src).build({ overrides: [{ op: 'replace', id: 'n', src: "ui.stat(tap.events('mm.oom').count()).id('alloc')" }] }), /has a node "alloc" already/);
  assert.throws(() => s.evaluateBoard(src).build({ overrides: [{ op: 'param', name: 'nope', default: 1 }] }), /no param "nope". Params: run, threshold/);
  // the person's view still wins over a saved default
  const ir4 = s.evaluateBoard(src).build({ runs: ['boot-19'], overrides: ov, params: { threshold: 300 } });
  assert.strictEqual(ir4.values.threshold, 300);
});
