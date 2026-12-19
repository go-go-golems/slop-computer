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

// phase 2: which fields a query reads, and how
test('fieldUse: the fields a query reads and the kinds their use implies', () => {
  const q = C.events('x').where((e) => e.data.status.eq('fail').and(e.data.name.like('a%')))
    .groupBy((e) => ({ n: e.data.name }))
    .agg({ p: (e) => e.data.ms.p(95), pct: C.x.pct((e) => e.data.ok.eq(true)), m: (e) => e.data.mm.zone.lower().max(), n: C.x.count() });
  const u = C.fieldUse(q.spec());
  assert.deepStrictEqual(u.status, { kinds: ['string'], uses: [".eq('fail')"] });
  assert.deepStrictEqual(u.name, { kinds: ['string'], uses: [".like('a%')", 'grouped by'] });
  assert.deepStrictEqual(u.ms, { kinds: ['number'], uses: ['.p(95)'] });
  assert.deepStrictEqual(u.ok, { kinds: ['boolean'], uses: ['.eq(true)'] });
  assert.deepStrictEqual(u['mm.zone'], { kinds: ['string'], uses: ['.lower()'] });
  assert.deepStrictEqual(Object.keys(u).sort(), ['mm.zone', 'ms', 'name', 'ok', 'status']);
  const b = C.fieldUse(C.events('y').where((e) => e.data.v.gte(500).and(e.data.k.in(['a', 'b']))).select((e) => ({ t: e.data.t.add(1), w: e.data.w })).spec());
  assert.deepStrictEqual(b.v.kinds, ['number']);
  assert.deepStrictEqual(b.k.kinds, ['string']);
  assert.deepStrictEqual(b.t.kinds, ['number']);
  assert.deepStrictEqual(b.w, { kinds: [], uses: ['shown as w'] });
});

test('build checks: an undeclared field of a declared type, and a use against its declared kind', () => {
  const s = D.create({ install: () => ({}) });
  s.evaluateBoard(`
const req = tap.type('pantry.request', { fields: { route: 'string', ms: 'number', status: 'string' } })
const doc = tap.type('only.doc', { doc: 'a type with a doc and no fields' })
dash('w').view(ui.grid(
  ui.chart.line(tap.events(req).bucket('10s').agg({ p95: e => e.data.lat_ms.p(95) })).x('t').y('p95').id('p95'),
  ui.stat(tap.events(req).where(e => e.data.status.gte(500)).count()).id('errors'),
  ui.stat(tap.events(req).where(e => e.data.ms.gt(250)).count()).id('slow'),
  ui.stat(tap.events(doc).where(e => e.data.anything.gt(1)).count()).id('free'),
  ui.stat(tap.events('undeclared.type').where(e => e.data.whatever.gt(1)).count()).id('free2'),
)).register()`).build({ runs: [] });
  const w = s.warnings.join('\n');
  assert.match(w, /panel p95: e\.data\.lat_ms is not a declared field of pantry\.request \(declared: route, ms, status\)\. Did you mean ms\?/);
  assert.match(w, /panel errors: status is declared string, but \.gte\(500\) uses it as a number/);
  assert.doesNotMatch(w, /slow|free|anything|whatever/);
});

test('build checks use the store\'s declarations too (env.typeDecl)', () => {
  const s = D.create({ install: () => ({}), typeDecl: (t) => (t === 'ci.build' ? { type: t, fields: { commit: { type: 'string' }, ms: { type: 'number' } } } : null) });
  s.evaluateBoard("dash('ci').view(ui.stat(tap.events('ci.build').where(e => e.data.comit.eq('x')).count()).id('n')).register()").build({ runs: [] });
  assert.match(s.warnings.join('\n'), /panel n: e\.data\.comit is not a declared field of ci\.build \(declared: commit, ms\)\. Did you mean commit\?/);
});

// phase 3: the store's record types/TYPE keeps describe's notes and each board's declaration
test('typeDecl: the effective declaration of a type, from describe and each board, with conflicts', () => {
  const rec = { type: 't.x', summary: 'described', fields: { a: 'note for a', z: 'only described' },
    boards: { b1: { summary: 's1', run: 'required', fields: { a: { type: 'int', unit: 'ms' }, b: { type: 'string' } } },
              b2: { fields: { a: { type: 'number', doc: 'doc a' }, b: { type: 'int' } } } } };
  const d = C.typeDecl(rec);
  assert.strictEqual(d.summary, 'described');
  assert.strictEqual(d.run, 'required');
  assert.strictEqual(d.schema, true);
  assert.deepStrictEqual(d.fields.a, { type: 'int', unit: 'ms', doc: 'note for a', by: ['board:b1', 'board:b2', 'describe'] });
  assert.deepStrictEqual(d.fields.z, { type: 'any', doc: 'only described', by: ['describe'] });
  assert.deepStrictEqual(d.declaredBy, ['describe', 'board:b1', 'board:b2']);
  assert.match(d.conflicts.join('\n'), /b: board:b1 declares string, board:b2 declares int/);
  assert.doesNotMatch(d.conflicts.join('\n'), /^a:/m);                 // int and number agree
  // notes alone are not a schema: build checks do not fire on described-only types
  assert.strictEqual(C.typeDecl({ type: 't', summary: 's', fields: { a: 'n' } }).schema, false);
  assert.strictEqual(C.typeDecl(null), null);
});

// phase 4: the contract
const K = require('../verbs/lib/contract.js');
function pantryContract() {
  const ir = build(PANTRY);
  return K.contract(ir, {
    store: 'tap',
    board: { name: 'pantry', version: 7, by: 'cli', at: 0 },
    records: { 'pantry.request': { type: 'pantry.request', fields: { route: 'pattern as registered in express' } } },
    observed: { 'pantry.request': { n: 120, rate: 2, last: 1000, fields: {
      route: { type: 'string', n: 120, example: '/items/:id' }, ms: { type: 'number', n: 120, example: 3.5 },
      status: { type: 'string', n: 120, example: '200' }, user: { type: 'string', n: 120, example: 'u1' } } } },
    handlers: [],
    endpoints: [{ url: 'https://h.example/tap/api/events', method: 'POST', allowed: 'yes', auth: 'Authorization: Bearer <token>' }],
    warnings: ['a build warning'],
  });
}

test('contract: types, fields with declared kind, use and what was seen, panels, how to send', () => {
  const c = pantryContract();
  assert.strictEqual(c.board, 'pantry');
  assert.strictEqual(c.version, 7);
  assert.deepStrictEqual(c.doc, { summary: 'Answers: is pantry healthy right now?', body: 'Read p95 per route first. Errors are 5xx only.' });
  assert.strictEqual(c.runs, 'required');
  assert.deepStrictEqual(c.types.map((t) => t.type), ['pantry.request', 'proc.mem']);
  const req = c.types[0];
  assert.strictEqual(req.declared, true);
  assert.deepStrictEqual(req.seen, { n: 120, rate: 2, last: 1000 });
  const f = Object.fromEntries(req.fields.map((x) => [x.name, x]));
  assert.deepStrictEqual(Object.keys(f), ['route', 'ms', 'status', 'cache', 'method']);
  assert.strictEqual(f.route.doc, 'Express route pattern, not the URL');    // the board's own words first
  assert.strictEqual(f.route.note, 'pattern as registered in express');    // describe's note beside them
  assert.strictEqual(f.ms.unit, 'ms');
  assert.deepStrictEqual(f.ms.used, [{ panel: 'p95', use: '.p(95)' }]);
  assert.strictEqual(f.ms.status, 'ok');
  assert.strictEqual(f.status.status, 'kind differs');                   // declared int, seen string
  assert.deepStrictEqual(f.status.seen, { kind: 'string', example: '200' });
  assert.strictEqual(f.cache.status, 'not seen');
  assert.deepStrictEqual(req.alsoSeen, ['user']);
  assert.deepStrictEqual(req.panels, ['n', 'p95', 'errors']);
  const mem = c.types[1];
  assert.strictEqual(mem.seen, null);
  assert.deepStrictEqual(mem.fields.map((x) => [x.name, x.status]), [['rss_mb', 'not seen'], ['heap_used_mb', 'not seen']]);
  assert.deepStrictEqual(c.panels.find((p) => p.id === 'n'), { id: 'n', kind: 'stat', title: 'requests', doc: 'Requests in the selected run', reads: ['pantry.request'] });
  assert.match(c.send.push[0], /^slop tap tap push pantry\.request --run <run> --set route=\/items\/:id --set ms=3\.5 --set status=200 /);
  assert.strictEqual(c.check, 'slop tap tap board check pantry --data');
  assert.deepStrictEqual(c.warnings, ['a build warning']);
});

test('contract markdown: what to send first, a table per type, panels, the check', () => {
  const md = K.markdown(pantryContract());
  const at = (s) => { const i = md.indexOf(s); assert.ok(i >= 0, 'markdown has ' + s + '\n' + md); return i; };
  assert.ok(at('# Board pantry') < at('## What to send') && at('## What to send') < at('### pantry.request') && at('### proc.mem') < at('## Panels') && at('## Panels') < at('## Check'));
  at('POST https://h.example/tap/api/events');
  at('| status | int |');
  at('kind differs: declared int, events carry string');
  at('Memory of the service, every 2 s');
  at('never seen');
  at('slop tap tap board check pantry --data');
  at('⚠ a build warning');
});

test('contract of a board that declares nothing: every field it reads, with the kinds its use implies', () => {
  const ir = build("dash('free').view(ui.grid(ui.stat(tap.events('ci.build').where(e => e.data.ok.eq(false)).count()).id('fails'), ui.chart.line(tap.events('ci.build').bucket('1h').agg({ p50: e => e.data.secs.p(50) })).x('t').y('p50').id('dur'))).register()");
  const c = K.contract(ir, { store: 's', board: { name: 'free' }, records: {}, observed: {}, handlers: [] });
  const t = c.types[0];
  assert.strictEqual(t.declared, false);
  assert.deepStrictEqual(t.fields.map((x) => [x.name, x.kind, x.kindFrom, x.status]), [['ok', 'boolean', 'use', 'not seen'], ['secs', 'number', 'use', 'not seen']]);
  assert.match(K.markdown(c), /not declared: kinds below come from how the board uses each field/);
});

// the SLOP3-058 review: the actor never evaluates board source, so the facts a writer stores
// must survive a round trip through a document and garbage written by anyone must not
test('facts: from an IR, through JSON and cleanFacts, give the same contract; garbage gives null or less', () => {
  const ir = build(PANTRY);
  const f = K.facts(ir, ['w1']);
  const back = K.cleanFacts(JSON.parse(JSON.stringify(f)));
  const st = { store: 'tap', board: { name: 'pantry' }, records: {}, observed: {}, handlers: [] };
  assert.deepStrictEqual(K.contract(back, st), K.contract(ir, Object.assign({ warnings: ['w1'] }, st)));
  assert.deepStrictEqual(back.types[0].decl.fields.map((x) => x[0]), ['route', 'ms', 'status', 'cache', 'method']);   // order kept
  assert.strictEqual(K.cleanFacts('x'), null);
  assert.strictEqual(K.cleanFacts([1]), null);
  const bad = K.cleanFacts({ types: [{ type: 'ok.t', decl: { fields: [['a', 'float']] } }, { type: 'Not A Type' }, 7], panels: [{ id: 1, reads: 'x' }], warnings: [{}, 'w'] });
  assert.deepStrictEqual(bad.types.map((t) => [t.type, t.decl]), [['ok.t', null]]);   // the invalid declaration is dropped
  assert.deepStrictEqual(bad.panels, [{ id: '', kind: '', title: '', doc: '', reads: [] }]);
  assert.deepStrictEqual(bad.warnings, ['w']);
  assert.deepStrictEqual(K.declsOf(K.cleanFacts(f))['proc.mem'].fields.rss_mb, { type: 'number', unit: 'MB' });
});

test('review findings: nested fields, fields under an object, min/max, kinds only seen, JSON-looking strings', () => {
  // nested: seen through state.paths (the actor samples dotted paths)
  const s1 = D.create({ install: () => ({}) });
  const ir1 = s1.evaluateBoard("tap.type('mm.fault', { fields: { 'mm.zone': 'string', meta: 'object' } })\ndash('n').view(ui.grid(ui.stat(tap.events('mm.fault').where(e => e.data.mm.zone.eq('Normal').and(e.data.meta.cpu.eq(1))).count()).id('a'), ui.stat(tap.events('ci.build').agg({ v: e => e.data.commit.max() })).id('b'))).register()").build({ runs: [] });
  assert.deepStrictEqual(s1.warnings, []);                     // meta.cpu is under the declared object; max implies no kind
  const c1 = K.contract(ir1, { store: 's', board: { name: 'n' }, records: {},
    observed: { 'mm.fault': { n: 3, fields: { mm: { type: 'object', n: 3 } } }, 'ci.build': { n: 2, fields: { commit: { type: 'string', n: 2, example: 'abc' }, err: { type: 'mixed', n: 2 } } } },
    paths: { 'mm.fault': { 'mm.zone': { type: 'string', n: 3, example: 'Normal' }, 'meta.cpu': { type: 'int', n: 3, example: 1 } } } });
  const st = (t, f) => c1.types.find((x) => x.type === t).fields.find((x) => x.name === f);
  assert.strictEqual(st('mm.fault', 'mm.zone').status, 'ok');
  assert.strictEqual(st('mm.fault', 'meta.cpu').status, 'ok');        // not "not declared": meta covers it
  assert.deepStrictEqual(c1.types[0].alsoSeen, []);                   // mm is the parent of mm.zone, not another field
  assert.strictEqual(st('ci.build', 'commit').status, 'ok');           // max of a string is fine
  assert.match(c1.send.push[1], /--set commit=abc/);
  // a field whose kind only comes from what was seen is ok, whatever it was
  const c2 = K.contract(build("dash('e').view(ui.table(tap.events('job').select(e => ({ err: e.data.err }))).id('t')).register()"),
    { store: 's', board: { name: 'e' }, records: {}, observed: { job: { n: 2, fields: { err: { type: 'mixed', n: 2, example: null } } } } });
  assert.strictEqual(c2.types[0].fields[0].status, 'ok');
  // a use against what arrived says "uses it as", not "declared"
  const c3 = K.contract(build("dash('u').view(ui.stat(tap.events('job').where(e => e.data.ms.gt(5)).count()).id('t')).register()"),
    { store: 's', board: { name: 'u' }, records: {}, observed: { job: { n: 2, fields: { ms: { type: 'string', n: 2, example: 'fast' } } } } });
  assert.match(K.markdown(c3), /ms: kind differs: the board uses it as a number, events carry string/);
  // strings that --set would turn into JSON go in --data
  assert.match(K.pushCommand('s', 't', { payload: '{"a":1}' }, false), /--data '\{"payload":"\{\\"a\\":1\}"\}'/);
});

test('the contract lists the store\'s other types', () => {
  const c = K.contract(build(PANTRY), { store: 's', board: { name: 'pantry' }, records: {}, observed: { 'pantry.note': { n: 3, summary: 'a finding' }, 'pantry.request': { n: 9, fields: {} } } });
  assert.deepStrictEqual(c.others, [{ type: 'pantry.note', n: 3, summary: 'a finding' }]);
  assert.match(K.markdown(c), /## Other event types in the store[^\n]*\n\npantry\.note \(3: a finding\)/);
});
