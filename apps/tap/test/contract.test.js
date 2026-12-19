// node --test apps/tap/test/contract.test.js
// Board contracts (SLOP3-058): event types declared in a board's source, string docs, the
// fields a board reads and how, build-time checks, and the contract itself.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../verbs/lib/core.js');
const D = require('../verbs/lib/dsl.js');

const build = (src, env) => D.create(Object.assign({ install: () => ({}) }, env || {})).evaluateBoard(src).build({ runs: [] });

const PANTRY = `
const request = tap.type('pantry.request', {
  doc: 'One per HTTP request pantry serves.\\n\\nSent by the request middleware after the response.',
  run: 'required',
  fields: {
    route:  { type: 'string', doc: 'Express route pattern, not the URL', example: '/items/:id' },
    ms:     { type: 'number', unit: 'ms', doc: 'time in the handler' },
    status: { type: 'int', doc: 'HTTP status sent' },
    cache:  'boolean',
    method: ['string', 'HTTP method'],
  },
})
const mem = tap.type('proc.mem').doc('Memory of the service, every 2 s')
  .field('rss_mb', { type: 'number', unit: 'MB' })
  .fields({ heap_used_mb: { type: 'number', unit: 'MB', doc: 'after the last GC' } })
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
dash('pantry')
  .doc(\`Answers: is pantry healthy right now?

Read p95 per route first. Errors are 5xx only.\`)
  .params(run)
  .view(ui.grid(
    ui.stat(tap.events(request).run(run).count()).label('requests').doc('Requests in the selected run').id('n'),
    ui.chart.line(request.events().run(run).bucket('10s').agg({ p95: e => e.data.ms.p(95) })).x('t').y('p95').id('p95'),
    ui.stat(tap.events('pantry.request').run(run).where(e => e.data.status.gte(500)).count()).label('errors').id('errors'),
    ui.chart.line(tap.events(mem).bucket('10s').agg({ rss: e => e.data.rss_mb.max() })).x('t').y('rss').id('memory'),
  ))
  .register()`;

test('event types declared in a board: object form, chain, shorthand; tap.events(decl)', () => {
  const ir = build(PANTRY);
  const t = ir.types['pantry.request'];
  assert.ok(t, 'ir.types has pantry.request');
  assert.strictEqual(t.summary, 'One per HTTP request pantry serves.');
  assert.strictEqual(t.body, 'Sent by the request middleware after the response.');
  assert.strictEqual(t.run, 'required');
  assert.deepStrictEqual(t.fields.route, { type: 'string', doc: 'Express route pattern, not the URL', example: '/items/:id' });
  assert.deepStrictEqual(t.fields.ms, { type: 'number', unit: 'ms', doc: 'time in the handler' });
  assert.deepStrictEqual(t.fields.cache, { type: 'boolean' });
  assert.deepStrictEqual(t.fields.method, { type: 'string', doc: 'HTTP method' });
  const m = ir.types['proc.mem'];
  assert.strictEqual(m.summary, 'Memory of the service, every 2 s');
  assert.deepStrictEqual(Object.keys(m.fields), ['rss_mb', 'heap_used_mb']);
  // tap.events(decl) and decl.events() read the declared type
  assert.deepStrictEqual(ir.queries[ir.nodes.n.query].reads.types, ['pantry.request']);
  assert.deepStrictEqual(ir.queries[ir.nodes.p95.query].reads.types, ['pantry.request']);
  assert.deepStrictEqual(ir.queries[ir.nodes.memory.query].reads.types, ['proc.mem']);
});

test('declarations: errors name what is allowed', () => {
  assert.throws(() => build("tap.type('a.b', { fields: { ms: 'float' } }); dash('x').view(ui.stat(1)).register()"), /ms: kind "float" is not one of string, int, number, boolean, array, object, any/);
  assert.throws(() => build("tap.type('a.b', { fields: { ms: { type: 'number', units: 'ms' } } }); dash('x').view(ui.stat(1)).register()"), /ms: "units" is not a field property.*unit/);
  assert.throws(() => build("tap.type('a.b', { feilds: {} }); dash('x').view(ui.stat(1)).register()"), /"feilds" is not a type property.*fields/);
  assert.throws(() => build("tap.type('a.b', { run: 'always' }); dash('x').view(ui.stat(1)).register()"), /run: "always".*required, optional, none/);
  assert.throws(() => build("tap.type('Not A Type'); dash('x').view(ui.stat(1)).register()"), /a type is a name like/);
});

test('a type declared twice merges, and a field declared with two kinds warns', () => {
  const s = D.create({ install: () => ({}) });
  const ir = s.evaluateBoard("tap.type('a.b', { fields: { n: 'int' } }); tap.type('a.b').field('m', 'string').field('n', 'string'); dash('x').view(ui.stat(tap.events('a.b').count())).register()").build({ runs: [] });
  assert.deepStrictEqual(Object.keys(ir.types['a.b'].fields), ['n', 'm']);
  assert.ok(s.warnings.some((w) => /a\.b: field n is declared int and string/.test(w)), s.warnings.join('\n'));
});

test('only the board\'s own declarations reach its IR, libs included', () => {
  const s = D.create({ install: () => ({}), libSource: (n) => (n === 'types' ? "exports.req = tap.type('lib.req', { fields: { ms: 'number' } })" : null) });
  s.evaluateBoard("tap.type('other.one', { fields: { a: 'int' } }); dash('one').view(ui.stat(1)).register()");
  const ir = s.evaluateBoard("const T = lib('types'); dash('two').view(ui.stat(tap.events(T.req).count())).register()").build({ runs: [] });
  assert.deepStrictEqual(Object.keys(ir.types), ['lib.req']);
  assert.strictEqual(ir.types['lib.req'].from, 'lib:types');
});

test('string docs on a board and a panel: first paragraph summary, the rest body', () => {
  const ir = build(PANTRY);
  assert.deepStrictEqual(ir.docs, [{ summary: 'Answers: is pantry healthy right now?', body: 'Read p95 per route first. Errors are 5xx only.' }]);
  assert.deepStrictEqual(ir.nodes.n.docs, [{ summary: 'Requests in the selected run', body: '' }]);
  // the object form is unchanged
  const ir2 = build("dash('x').doc({ summary: 's', facts: ['f'] }).view(ui.stat(1)).register()");
  assert.deepStrictEqual(ir2.docs, [{ summary: 's', facts: ['f'] }]);
});
