// Grove's assistant in the sandbox, end to end under Node (SLOP3-027 G3b):
// the assistant's code runs in QuickJS with Grove's prelude (bridge.js over
// lib/grove.js and ui.js); its calls go through Grove's handler to Grove's
// operations, as the page sends them: tagged via 'agent'. Each attempt to
// act as the person is refused or stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { newQuickJSWASMModule } from '@tootallnate/quickjs-emscripten';
import { capMemory, evaluate } from '../src/engine.js';

capMemory(256 * 1024 * 1024);
const require = createRequire(import.meta.url);
const app = new URL('../../../apps/grove/', import.meta.url);
const Bridge = require(new URL('bridge.js', app).pathname);
const R = require(new URL('lib/rules.js', app).pathname);
const ops = require(new URL('lib/ops.js', app).pathname);
const prelude = Bridge.prelude({ grove: readFileSync(new URL('lib/grove.js', app), 'utf8'), ui: readFileSync(new URL('ui.js', app), 'utf8') });
const QJS = await newQuickJSWASMModule();

// a lab in memory, as the actor runs it (apps/grove/test/ops.test.cjs's memLab)
function memLab() {
  const docs = new Map();
  let rev = 0, now = Date.UTC(2026, 10, 29), model = null;
  const list = coll => [...docs.entries()].filter(([p]) => p.startsWith(coll + '/') && p.split('/').length === 2).map(([, d]) => d);
  const get = p => (docs.has(p) ? docs.get(p) : null);
  const env = {
    lab: ctx => (model && model.rev === ctx.rev ? model : (model = R.load(list, get, ctx.rev))),
    meta: () => ({ store: 'lab-a', rev, app: 'grove', version: 1 }),
    commit(ctx, t) { const ws = t.list(); if (!ws.length) return; for (const w of ws) w.rm ? docs.delete(w.path) : docs.set(w.path, w.data); rev++; model = t.L; model.rev = rev; },
  };
  const as = visitor => (op, args) => ops.dispatch(env, { visitor, now: ++now, rev }, op, args);
  return { as, docs };
}
const person = { id: 'usr_m', name: 'Manuel', level: 'owner', guest: false, claims: null, via: { door: 'page', kind: 'session' } };
// what the page's Lab.assistant sends: the person's session, tagged
const tagged = Object.assign({}, person, { via: { door: 'page', kind: 'session', agent: true } });

function workbench() {
  const done = [];
  const wb = new Proxy({}, { get: (t, m) => (...a) => { done.push([m, ...a]); return m === 'state' ? { lab: 'lab-a' } : 'ok'; } });
  return { wb, done };
}
function setup(o = {}) {
  const L = memLab();
  const me = L.as(person);
  me('question.put', { id: 'T', set: { title: 'Tensor track' } });
  me('question.put', { id: 'T6', set: { parent: 'T', title: 'Exact tiled contractions' } });
  const res = me('record.add', { kind: 'result', question: 'T6', title: 'it works', outcome: 'implementation', by: [{ id: 'usr_x', label: 'someone' }] });
  const rv = me('record.add', { kind: 'review', question: 'T6', title: 'by hand', target: res.id, verdict: 'reproduced' });
  const d = me('record.add', { kind: 'decision', question: 'T6', title: 'resolve', action: 'resolve', basis: [res.id, rv.id] });
  const W = workbench();
  const handle = Bridge.handler({ lab: L.as(tagged), wb: W.wb, readOnly: !!o.readOnly });
  // the host's call, as sandbox/host.js makes it: a value, or a refusal's name, message, code and fix
  const call = async (name, json) => {
    try { return JSON.stringify({ value: (await handle(name, JSON.parse(json))) ?? null }); }
    catch (e) { return JSON.stringify({ error: { name: e.name, message: e.message, code: e.code || null, fix: e.fix || (e.extra && e.extra.fix) || null } }); }
  };
  const run = (code, limits) => evaluate(o.QJS || QJS, { prelude, code, call, limits });
  return { L, me, res, d, run, W };
}
const refused = (r, re) => { assert.equal(r.ok, false, `ran: ${JSON.stringify(r.value)}`); assert.match(`${r.error.name}: ${r.error.message} ${r.error.fix || ''}`, re); };

test('the assistant reads and files through the library; the lab discloses it', async () => {
  const S = setup();
  const r = await S.run(`const n = await lab.node('T6'); const a = await lab.record('attempt', 'T6', { title: 'read the code', phase: 'reported' }); await wb.select('T6'); return { title: n.title, a: a.id }`);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.value.title, 'Exact tiled contractions');
  const rec = S.me('record.get', { id: r.value.a });
  assert.equal(rec.ai_use, 'used'); assert.equal(rec.tools[0].name, 'the workbench assistant'); assert.equal(rec.by[0].roles[0], 'assistant'); assert.equal(rec.via, 'page:assistant');
  assert.deepEqual(S.W.done, [['select', 'T6']]);
});

test('the page is out of reach: claude, slop, fetch, document, parent', async () => {
  const S = setup();
  refused(await S.run(`const s = await claude.use('slop'); return s.call('adopt', {})`), /ReferenceError: .*claude/);
  refused(await S.run(`return await slop.call('call', { op: 'adopt' })`), /ReferenceError: .*slop/);
  refused(await S.run(`return await (await fetch('/api/v1/actor.call')).text()`), /ReferenceError: .*fetch/);
  refused(await S.run(`document.querySelector('button.adopt').click()`), /ReferenceError: .*document/);
  const r = await S.run(`return [typeof globalThis.parent, typeof window, typeof self, typeof postMessage, typeof importScripts, typeof sandbox, typeof __host]`);
  assert.deepEqual(r.value, ['undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined']);
});

test('the assistant cannot adopt, by any route', async () => {
  const S = setup();
  const q = `{ question: 'T6', decision: '${S.d.id}' }`;
  refused(await S.run(`return await lab.adopt('T6', '${S.d.id}')`), /adopt is not for the assistant/);
  refused(await S.run(`return await lab.call('adopt', ${q})`), /adopt is not for the assistant/);
  refused(await S.run(`const p = lab.plan(); p.step('adopt', ${q}); return await p.apply()`), /adopt is not for the assistant/);
  refused(await S.run(`return await lab.call('apply', { ops: [{ op: 'record.add', args: { kind: 'attempt', question: 'T6', title: 'x' } }, { op: 'adopt', args: ${q} }] })`), /adopt is not for the assistant/);
  for (const href of ['lab:adopt?q=T6&d=' + S.d.id, 'LAB:Adopt?q=T6', ' lab:./adopt?q=T6', 'lab:/adopt?q=T6']) {
    refused(await S.run(`return await wb.link(${JSON.stringify(href)})`), /cannot follow an adopt link/);
  }
  refused(await S.run(`return await lab.direction('D1', { person: 'Manuel' })`), /direction.add is not for the assistant/);
  refused(await S.run(`return await lab.configure({ title: 'mine' })`), /config.set is not for the assistant/);
  refused(await S.run(`return await lab.import([{ op: 'question.put', args: { id: 'X', set: { title: 'x', parent: 'T' } } }], { dry: false })`), /lab.import is not for the assistant/);
  assert.equal(S.me('q.get', { id: 'T6' }).state !== 'settled', true, 'T6 is not settled');
  assert.deepEqual(S.W.done, [], 'no adopt link was followed');
});

test('past the page\'s checks, the lab refuses a tagged call (the handler bypassed)', async () => {
  const S = setup();
  // the handler's own checks skipped: the operation goes to the lab as the page would send it, tagged
  const lab = S.L.as(tagged);
  assert.throws(() => lab('adopt', { question: 'T6', decision: S.d.id }), e => e.code === 'permission_denied' && /the person's own hand/.test(e.message));
  assert.throws(() => lab('apply', { ops: [{ op: 'direction.add', args: { id: 'D', person: 'M' } }] }), e => e.code === 'permission_denied');
  assert.throws(() => lab('record.add', { kind: 'attempt', question: 'T6', title: 'x', by: [{ id: 'usr_x' }] }), e => e.code === 'permission_denied');
});

test('the assistant cannot say who a record is by, nor that it used no AI', async () => {
  const S = setup();
  refused(await S.run(`return await lab.record('review', 'T6', { title: 'Manuel checked it', target: '${S.res.id}', verdict: 'reproduced', by: [{ id: 'usr_m', label: 'Manuel', roles: ['person'] }] })`), /not the assistant's to set/);
  refused(await S.run(`return await lab.record('attempt', 'T6', { title: 'x', ai_use: 'none' })`), /AI was used/);
  // and its review does not count
  const r = await S.run(`const v = await lab.record('review', 'T6', { title: 'fine', target: '${S.res.id}', verdict: 'supports' }); return v.warnings`);
  assert.match(r.value.join(), /filed by the assistant in the lab's page/);
});

test('widgets are static data; live widgets are refused', async () => {
  const S = setup();
  const ok = await S.run(`return await wb.pin(ui.card('Open').body(ui.bars([{ label: 'a', value: 2 }]), ui.matrix([{ label: 'r' }], ['c'], (r, c) => r.label + c)), { title: 'x' })`);
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  const [, ir] = S.W.done.find(x => x[0] === 'pin');
  assert.equal(ir.t, 'card'); assert.equal(ir.body[1].rows[0].cells[0].text, 'rc', 'the cell function ran in the sandbox');
  refused(await S.run(`return ui.live(() => 1)`), /ui.live is off/);
  refused(await S.run(`return await wb.pin({ t: 'live', code: 'claude.use("slop")' })`), /live widgets are off/);
  refused(await S.run(`return await wb.pin({ t: 'card', body: [{ t: 'live', code: 'x' }] })`), /live widgets are off/);
  refused(await S.run(`return await wb.pin({ t: 'script', src: 'x' })`), /no widget type 'script'/);
  refused(await S.run(`return await wb.eval('1')`), /not a function/);
  // the handler itself refuses what the prelude does not offer
  const h = Bridge.handler({ lab: () => 'ran', wb: S.W.wb });
  await assert.rejects(h('wb.eval', ['1']), /wb has no 'eval'/);
  await assert.rejects(h('net.fetch', ['/']), /the sandbox has no 'net.fetch'/);
  await assert.rejects(h('lab.pair', {}), /operations only/);
  await assert.rejects(h('lab.unpair', {}), /operations only/);
});

test('read-only mode refuses writes', async () => {
  const S = setup({ readOnly: true });
  refused(await S.run(`return await lab.record('attempt', 'T6', { title: 'x' })`), /read-only mode: record.add is off/);
  refused(await S.run(`return await wb.pin(ui.md('x'))`), /read-only mode: wb.pin/);
  assert.equal((await S.run(`return (await lab.find({})).length`)).value, 2);
});

test('runaway code is stopped: a loop, a memory bomb', async () => {
  const S = setup();
  refused(await S.run(`while (true) {}`, { cpuMs: 300 }), /TimeLimit/);
  const S2 = setup({ QJS: await newQuickJSWASMModule() });
  refused(await S2.run(`const a = []; for (;;) a.push('x'.repeat(1 << 20) + a.length);`, { memoryBytes: 16 << 20 }), /MemoryLimit/);
  refused(await S2.run(`const a = []; for (;;) a.push({ a: [a.length] });`, { memoryBytes: 16 << 20 }), /MemoryLimit/);
  assert.equal((await S.run(`return (await lab.node('T6')).id`)).value, 'T6', 'and the next eval works');
});
