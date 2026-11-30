/* slop eval sandbox, built from web/sandbox: do not edit. source sha256:3c2e1dd2853f297ef4fb31edd36ec6f25b5c14dc155c845ef897a28d280255f8 */
/* QuickSandbox: the page's side of slop's eval sandbox (SLOP3-027 G3b).

   Model-written code runs in QuickJS (WebAssembly) inside a Web Worker
   (worker.js, next to this file), one fresh runtime per run: no window, no
   DOM, no fetch, no claude or slop. What it can do is what the host's
   prelude builds over sandbox.call(name, args), and every such call comes
   back here, to the host's call function, which performs it or refuses
   it. That function is the whole boundary: put the whitelist there.

     const sb = QuickSandbox.create({
       worker: 'sandbox/worker.js',          // URL of worker.js (default)
       prelude: async () => source,          // JavaScript run before each code; a string or a function giving one
       call: async (name, args, ctx) => …,   // a call from the code: return a JSON value, or throw to refuse
       limits: { cpuMs, wallMs, memoryBytes, … },   // engine.js DEFAULTS
     });
     const r = await sb.run(code, ctx);      // code: the body of an async function; ctx goes to call
     // r: {ok, value, error: {name, message, line, code?, fix?}, logs: [{level, text}], ms, calls}
     sb.stop();                              // terminate the worker

   A thrown error's name, message, code and fix (or extra.fix) reach the
   code as an Error with those fields. A run that overruns (its worker
   stuck in a loop QuickJS could not interrupt, or a worker that will not
   answer) is ended here: the worker is terminated and the next run starts
   a new one. So is a worker whose module's memory grew too far.

   Nothing in it knows an app: the prelude and call are the app's. Built
   from web/sandbox/src/host.js into each app that uses it (web/sandbox/build.mjs). */
(function (root) {
'use strict';

const DEFAULTS = { cpuMs: 4000, wallMs: 25000 };
const GRACE = 3000;   // past wallMs, the page ends a run its worker did not end

function create(o) {
  if (!o || typeof o.call !== 'function') throw new TypeError('QuickSandbox.create({ worker, prelude, call, limits }): call(name, args, ctx) is required');
  const url = o.worker || 'sandbox/worker.js';
  const limits = Object.assign({}, DEFAULTS, o.limits || {});
  let w = null, starting = null, preludeId = null, seq = 0;
  const runs = new Map();

  const endAll = (error) => {
    for (const [, r] of runs) { clearTimeout(r.timer); r.resolve({ ok: false, error, logs: [], ms: Date.now() - r.t0, calls: r.calls }); }
    runs.clear();
  };
  const kill = () => { if (w) { try { w.terminate(); } catch (e) { /* gone */ } } w = null; starting = null; preludeId = null; };

  function start() {
    if (starting) return starting;
    starting = (async () => {
      const source = typeof o.prelude === 'function' ? await o.prelude() : String(o.prelude || '');
      let worker;
      try { worker = new Worker(url); }
      catch (e1) {   // a page that may not start a worker from a URL: from the same text, as a blob
        const text = await (await fetch(url)).text();
        worker = new Worker(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })));
      }
      const ok = await new Promise(resolve => {
        const t = setTimeout(() => resolve(false), 20000);
        worker.onmessage = e => {
          const m = e.data || {};
          if (m.type === 'ready') { clearTimeout(t); resolve(!!m.ok); return; }
          onMessage(worker, m);
        };
        worker.onerror = e => { if (e && e.preventDefault) e.preventDefault(); clearTimeout(t); resolve(false); };
      });
      if (!ok) { try { worker.terminate(); } catch (e) { /* gone */ } throw new Error('the sandbox could not start in this page'); }
      worker.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (w === worker) { kill(); endAll({ name: 'SandboxError', message: 'the sandbox stopped; the next run starts it again', line: null }); } };
      preludeId = 'p' + Date.now().toString(36);
      worker.postMessage({ type: 'prelude', id: preludeId, source });
      w = worker;
      return worker;
    })();
    starting.catch(() => { starting = null; });
    return starting;
  }

  function onMessage(worker, m) {
    if (worker !== w) return;
    if (m.type === 'call') {
      const r = runs.get(m.id);
      const reply = x => { if (worker === w) worker.postMessage(Object.assign({ type: 'reply', cid: m.cid }, x)); };
      if (!r) return reply({ ok: false, error: { name: 'Gone', message: 'that run has ended' } });
      r.calls++;
      let args;
      try { args = JSON.parse(m.args); } catch (e) { return reply({ ok: false, error: { name: 'TypeError', message: 'the arguments were not JSON' } }); }
      Promise.resolve().then(() => o.call(String(m.name), args, r.ctx)).then(v => {
        let value = v === undefined ? null : v;
        try { value = JSON.parse(JSON.stringify(value)); } catch (e) { value = String(value); }
        reply({ ok: true, value });
      }, e => {
        const fix = e && (e.fix || (e.extra && e.extra.fix));
        reply({ ok: false, error: { name: (e && e.name) || 'Error', message: String((e && e.message) || e), code: (e && e.code) || null, fix: fix || null } });
      });
      return;
    }
    if (m.type === 'result') {
      const r = runs.get(m.id);
      if (!r) return;
      runs.delete(m.id); clearTimeout(r.timer);
      if (m.recycle) kill();
      r.resolve({ ok: !!m.ok, value: m.value, error: m.error || null, logs: m.logs || [], ms: m.ms, calls: m.calls });
    }
  }

  async function run(code, ctx) {
    const t0 = Date.now();
    try { await start(); }
    catch (e) { return { ok: false, error: { name: 'Unavailable', message: String(e && e.message || e), line: null }, logs: [], ms: Date.now() - t0, calls: 0 }; }
    const worker = w, id = ++seq;
    return new Promise(resolve => {
      const r = { resolve, ctx, t0, calls: 0 };
      // the worker ends a run at wallMs; past that it is stuck: replace it
      r.timer = setTimeout(() => {
        if (!runs.has(id)) return;
        kill();
        endAll({ name: 'TimeLimit', message: `the code did not stop within ${Math.round((limits.wallMs + GRACE) / 1000)} s; the sandbox was stopped and starts again on the next run`, line: null });
      }, limits.wallMs + GRACE);
      runs.set(id, r);
      worker.postMessage({ type: 'eval', id, prelude: preludeId, code: String(code), limits });
    });
  }

  return Object.freeze({ run, stop: () => { kill(); endAll({ name: 'Stopped', message: 'the sandbox was stopped', line: null }); } });
}

root.QuickSandbox = Object.freeze({ create });
})(typeof window !== 'undefined' ? window : self);
