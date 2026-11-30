// The engine under Node: what code in the sandbox can reach, and that the
// limits stop it (SLOP3-027 G3b). node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { newQuickJSWASMModule } from '@tootallnate/quickjs-emscripten';
import { capMemory, evaluate } from '../src/engine.js';

capMemory(256 * 1024 * 1024);   // as the worker does

const QJS = await newQuickJSWASMModule();
// a host that answers echo and refuses everything else
const host = async (name, args) => name === 'echo' ? JSON.stringify({ value: JSON.parse(args) }) : JSON.stringify({ error: { name: 'Refused', message: `no ${name}`, code: 'not_found', fix: 'call echo' } });
const run = (code, o = {}) => evaluate(o.QJS || QJS, Object.assign({ code, call: host, prelude: 'const api = { echo: x => sandbox.call("echo", x), nope: () => sandbox.call("nope") };' }, o));

test('values, logs and host calls', async () => {
  const r = await run('console.log("hi", { a: 1 }); return await api.echo({ n: 6 * 7 });');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.value, { n: 42 });
  assert.deepEqual(r.logs, [{ level: 'log', text: 'hi {"a":1}' }]);
  assert.equal(r.calls, 1);
});

test('a refusal arrives as an Error with name, code and fix', async () => {
  const r = await run('try { await api.nope(); } catch (e) { return [e.name, e.message, e.code, e.fix, e instanceof Error]; }');
  assert.deepEqual(r.value, ['Refused', 'no nope', 'not_found', 'call echo', true]);
  const r2 = await run('await api.nope();');
  assert.equal(r2.ok, false);
  assert.deepEqual([r2.error.name, r2.error.code, r2.error.fix], ['Refused', 'not_found', 'call echo']);
});

test('nothing of the page or the worker is there', async () => {
  const names = ['window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'postMessage', 'self', 'parent', 'top', 'claude', 'slop', 'process', 'require', 'module', 'setTimeout', 'Worker', 'navigator', 'location', '__host', '__log', 'std', 'os'];
  const r = await run(`return ${JSON.stringify(names)}.filter(n => typeof globalThis[n] !== 'undefined');`);
  assert.deepEqual(r.value, []);
  const r2 = await run('return [typeof globalThis.parent, typeof this, Object.getOwnPropertyNames(globalThis).filter(n => !/^[A-Z]/.test(n)).sort()]');
  assert.equal(r2.value[0], 'undefined');
  assert.deepEqual(r2.value[2].filter(n => !['api', 'console', 'sandbox', 'globalThis', 'escape', 'unescape', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'eval', 'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', '__result', '__date_clock', 'undefined', 'NaN', 'Infinity'].includes(n)), []);
  const r3 = await run('claude.use("slop")');
  assert.equal(r3.ok, false); assert.match(r3.error.message, /claude/);
  const r4 = await run('document.querySelector("button").click()');
  assert.equal(r4.ok, false); assert.match(r4.error.message, /document/);
});

test('an infinite loop is stopped by its CPU budget', async () => {
  const r = await run('while (true) {}', { limits: { cpuMs: 300 } });
  assert.equal(r.ok, false);
  assert.equal(r.error.name, 'TimeLimit');
  assert.ok(r.ms < 2000, `took ${r.ms} ms`);
  const r2 = await run('for (;;) { try { for (;;) {} } catch (e) {} }', { limits: { cpuMs: 300 } });
  assert.equal(r2.ok, false, 'catching the interrupt does not keep it running');
  const r3 = await run('const f = async () => { await null; return f(); }; await f();', { QJS: await newQuickJSWASMModule(), limits: { cpuMs: 300 } });
  assert.equal(r3.ok, false, 'an endless chain of promise jobs is stopped too');
  assert.equal(r3.error.name, 'TimeLimit');
  assert.equal((await run('return 1 + 1')).value, 2, 'the module still works');
});

test('waiting on the host counts against the wall clock, not the CPU', async () => {
  const slow = async (name, args) => { await new Promise(r => setTimeout(r, 120)); return host(name, args); };
  const r = await run('for (let i = 0; i < 5; i++) await api.echo(i); return "done"', { call: slow, limits: { cpuMs: 100 } });
  assert.equal(r.value, 'done');
  const r2 = await run('while (true) await api.echo(1);', { call: slow, limits: { wallMs: 500 } });
  assert.equal(r2.ok, false); assert.match(r2.error.message, /in all/);
  const r3 = await run('for (let i = 0; i < 400; i++) await api.echo(i);', { limits: { calls: 50 } });
  assert.equal(r3.ok, false); assert.match(r3.error.message, /more than 50 calls/);
});

test('memory bombs are stopped; a bomb that grew the module says so', async () => {
  const M = await newQuickJSWASMModule();
  const mb = { memoryBytes: 16 * 1024 * 1024 };
  // many small objects: QuickJS's own limit
  const r = await run('const a = []; for (;;) a.push({ x: a.length, y: [1, 2, 3] });', { QJS: M, limits: mb });
  assert.equal(r.ok, false); assert.equal(r.error.name, 'MemoryLimit', JSON.stringify(r.error));
  // doubling a string
  const r2 = await run('let s = "x"; for (;;) s = s + s;', { QJS: M, limits: mb });
  assert.equal(r2.ok, false); assert.equal(r2.error.name, 'MemoryLimit', JSON.stringify(r2.error));
  const ok = await run('return [1, 2, 3].map(x => x * 2)', { QJS: M });
  assert.deepEqual(ok.value, [2, 4, 6], 'the module still works');
  // big strings, which this build's QuickJS does not count: the module's memory grows to its cap, then malloc fails
  const M2 = await newQuickJSWASMModule();
  const r3 = await run('const a = []; for (;;) a.push("x".repeat(1 << 20) + a.length);', { QJS: M2, limits: mb });
  assert.equal(r3.ok, false); assert.equal(r3.error.name, 'MemoryLimit', JSON.stringify(r3.error));
  assert.ok(r3.heapBytes <= 256 * 1024 * 1024, `the module's memory: ${r3.heapBytes}`);
  assert.ok(r3.ms < 4000, `took ${r3.ms} ms`);
  const r4 = await run('return "x".repeat(1 << 29).length', { QJS: M2, limits: mb });
  assert.equal(r4.ok, false); assert.equal(r4.error.name, 'MemoryLimit', 'one allocation past the cap: ' + JSON.stringify(r4.error));
});

test('deep recursion is a stack overflow, not an abort', async () => {
  const M = await newQuickJSWASMModule();
  const r = await run('const f = n => f(n + 1); f(0);', { QJS: M });
  assert.equal(r.ok, false); assert.match(r.error.message, /stack/i);
  assert.equal(r.broken, false);
  assert.equal((await run('const f = n => n <= 0 ? 0 : 1 + f(n - 1); return f(500)', { QJS: M })).value, 500);
});

test('errors say their line; a value too large is refused', async () => {
  const r = await run('const a = 1;\nconst b = 2;\nnull.x;');
  assert.equal(r.ok, false); assert.equal(r.error.name, 'TypeError'); assert.equal(r.error.line, 3);
  const r2 = await run('return "y".repeat(200000)');
  assert.equal(r2.ok, false); assert.match(r2.error.message, /over 65536 bytes/);
  const r3 = await run('return {');
  assert.equal(r3.ok, false); assert.equal(r3.error.name, 'SyntaxError');
});

test('each evaluation starts clean', async () => {
  await run('globalThis.leak = 1; api.echo = () => "mine"; return 1');
  const r = await run('return [typeof leak, await api.echo(2)]');
  assert.deepEqual(r.value, ['undefined', 2]);
});
