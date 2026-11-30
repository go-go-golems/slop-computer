// engine.js: one evaluation of untrusted JavaScript in a fresh QuickJS
// runtime (SLOP3-027 G3b). The worker (worker.js) runs it in the browser;
// the tests run it under Node.
//
// What the code can reach is only what the runtime has: the language, and
// what the host's prelude builds from two functions the engine installs,
// __host(name, argsJSON) → Promise<replyJSON> and __log(level, text). The
// base prelude (BASE) takes both off the global object and leaves
//
//   sandbox.call(name, args)   a promise of the host's answer; a refusal
//                              rejects with an Error carrying name, code, fix
//   sandbox.log(level, ...a)   and console.log/info/warn/error/debug
//
// for the host's prelude to wrap. There is no window, document, fetch,
// timer, module loader or worker global in a QuickJS runtime.
//
// Limits, per evaluation (DEFAULTS; a host may lower or raise them):
//   cpuMs        time spent running JavaScript (not waiting on the host);
//                over it the runtime is interrupted
//   wallMs       the whole evaluation, waits included
//   memoryBytes  the runtime's heap, and how far the module's WebAssembly
//                memory may grow during one evaluation (QuickJS's own
//                limit counts allocations, not their size, in this
//                build: a few big strings pass it); over it the runtime
//                is interrupted and the module is reported broken, so the
//                worker that holds it is replaced
//   stackBytes   its stack (below the browser's own, or the engine aborts)
//   calls        host calls in all; inflight at once; argBytes per call
//   valueBytes   the returned value, as JSON
//   logLines, logBytes
// Each evaluation gets its own runtime, disposed after: nothing carries
// over between evaluations.
//
// capMemory(bytes) caps every WebAssembly memory in this realm (the
// worker's): a grow past it fails, which QuickJS sees as malloc failing,
// so even an allocation its own limit does not count ends in "out of
// memory" instead of growing the worker to 2 GB.

// capMemory makes WebAssembly.Memory.prototype.grow refuse to grow a
// memory past max bytes (once per realm).
export function capMemory(max) {
  const proto = WebAssembly.Memory.prototype, grow = proto.grow;
  if (grow.capped) return;
  const capped = function (pages) {
    if (this.buffer.byteLength + pages * 65536 > max) throw new RangeError(`the sandbox's memory is capped at ${max} bytes`);
    return grow.call(this, pages);
  };
  capped.capped = max;
  proto.grow = capped;
}

export const DEFAULTS = Object.freeze({
  cpuMs: 4000, wallMs: 25000, memoryBytes: 48 * 1024 * 1024, stackBytes: 256 * 1024,
  calls: 300, inflight: 16, argBytes: 256 * 1024, replyBytes: 8 * 1024 * 1024, valueBytes: 64 * 1024,
  logLines: 200, logBytes: 4000,
});

// The base prelude: the host's two functions, off the global object.
export const BASE = `(() => {
  const host = globalThis.__host, out = globalThis.__log;
  delete globalThis.__host; delete globalThis.__log;
  const fmt = v => { if (typeof v === 'string') return v; try { const s = JSON.stringify(v); return s === undefined ? String(v) : s; } catch (e) { return String(v); } };
  const call = async (name, args) => {
    const r = JSON.parse(await host(String(name), JSON.stringify(args === undefined ? null : args)));
    if (r && r.error) {
      const e = new Error(String(r.error.message || 'refused'));
      e.name = String(r.error.name || 'Error');
      if (r.error.code != null) e.code = String(r.error.code);
      if (r.error.fix != null) e.fix = String(r.error.fix);
      throw e;
    }
    return r ? r.value : null;
  };
  const log = (level, ...a) => out(String(level), a.map(fmt).join(' '));
  globalThis.sandbox = Object.freeze({ call, log });
  globalThis.console = Object.freeze({ log: (...a) => log('log', ...a), info: (...a) => log('log', ...a), debug: (...a) => log('log', ...a), warn: (...a) => log('warn', ...a), error: (...a) => log('error', ...a) });
  globalThis.__result = v => { try { const s = JSON.stringify(v === undefined ? null : v); return s === undefined ? 'null' : s; } catch (e) { return JSON.stringify('[not JSON: ' + String(e && e.message || e) + ']'); } };
})();
`;

const cut = (s, n) => (s.length > n ? s.slice(0, n) + `… [${s.length - n} more characters cut]` : s);

// errorOf: a dumped QuickJS error as {name, message, line}; line is the
// line of the code (line 1 of the code is line 2 of eval.js).
function errorOf(d, fallback) {
  const e = d && typeof d === 'object' ? d : { message: String(d) };
  const m = /eval\.js:(\d+)/.exec(String(e.stack || ''));
  const line = m ? Number(m[1]) - 1 : null;
  const out = { name: e.name && e.name !== 'Error' ? String(e.name) : fallback, message: String(e.message !== undefined ? e.message : e), line: line > 0 ? line : null };
  if (e.code != null) out.code = String(e.code);
  if (e.fix != null) out.fix = String(e.fix);
  return out;
}

// evaluate runs code (the body of an async function) after the host's
// prelude, in a fresh runtime of QJS (a QuickJSWASMModule).
//   call(name, argsJSON) → Promise<string>: the host's reply as JSON,
//     {"value": …} or {"error": {name, message, code, fix}}
// Resolves {ok, value, error, logs, ms, cpuMs, calls, heapBytes, broken};
// heapBytes is the module's memory after it (it never shrinks); broken
// means the runtime could not be disposed cleanly and the module should
// not be trusted again (the worker asks to be restarted).
export async function evaluate(QJS, { prelude = '', code, call, limits = {} }) {
  const L = Object.assign({}, DEFAULTS, limits);
  const t0 = Date.now();
  const logs = [];
  let logBytes = 0, cpu = 0, sliceAt = 0, running = false, dead = false, calls = 0, inflight = 0, broken = false, grew = false;
  // the module's WebAssembly memory: it grows and never shrinks
  const heap = () => { const m = QJS.module; return m && m.HEAP8 ? m.HEAP8.buffer.byteLength : 0; };
  const heap0 = heap();
  const rt = QJS.newRuntime();
  rt.setMemoryLimit(L.memoryBytes);
  rt.setMaxStackSize(L.stackBytes);
  rt.setInterruptHandler(() => {
    if (!running) return false;
    if (heap() - heap0 > L.memoryBytes) { grew = true; return true; }
    return cpu + (Date.now() - sliceAt) > L.cpuMs;
  });
  const vm = rt.newContext();
  const deferreds = new Set();
  // slice runs fn as JavaScript time, counted against cpuMs
  const slice = fn => { running = true; sliceAt = Date.now(); try { return fn(); } finally { cpu += Date.now() - sliceAt; running = false; } };
  const overCPU = () => cpu > L.cpuMs;
  const pump = () => { if (dead) return; const r = slice(() => rt.executePendingJobs()); if (r.error) r.error.dispose(); };
  const dump = h => { try { return vm.dump(h); } catch (e) { return { name: 'InternalError', message: 'the error could not be read: ' + (e && e.message || e) }; } finally { try { h.dispose(); } catch (e) { /* gone */ } } };
  const log = (level, text) => {
    if (logs.length >= L.logLines) { if (logs.length === L.logLines) logs.push({ level: 'warn', text: `… more output cut (over ${L.logLines} lines)` }); return; }
    const t = cut(String(text), L.logBytes);
    logBytes += t.length;
    logs.push({ level, text: t });
  };

  const hostFn = vm.newFunction('__host', (nameH, argsH) => {
    const name = vm.getString(nameH), args = vm.getString(argsH);
    const d = vm.newPromise();
    deferreds.add(d);
    const settle = json => {
      if (dead || !d.alive) return;
      const h = vm.newString(json);
      d.resolve(h); h.dispose();
    };
    const refuse = (message, name2 = 'LimitError') => JSON.stringify({ error: { name: name2, message } });
    let p;
    if (++calls > L.calls) p = Promise.resolve(refuse(`this evaluation made more than ${L.calls} calls: do less in one step`));
    else if (inflight >= L.inflight) p = Promise.resolve(refuse(`more than ${L.inflight} calls at once: await them`));
    else if (args.length > L.argBytes) p = Promise.resolve(refuse(`the arguments to ${name} are over ${L.argBytes} bytes`));
    else {
      inflight++;
      p = Promise.resolve().then(() => call(name, args)).then(
        r => (typeof r === 'string' && r.length <= L.replyBytes ? r : refuse(`the answer to ${name} is over ${L.replyBytes} bytes`)),
        e => refuse(String(e && e.message || e), 'HostError'),
      ).finally(() => { inflight--; });
    }
    p.then(settle).finally(() => { deferreds.delete(d); pump(); });
    return d.handle;
  });
  vm.setProp(vm.global, '__host', hostFn); hostFn.dispose();
  const logFn = vm.newFunction('__log', (lH, tH) => { log(vm.getString(lH), vm.getString(tH)); });
  vm.setProp(vm.global, '__log', logFn); logFn.dispose();

  const finish = out => {
    dead = true;
    for (const d of deferreds) { try { d.dispose(); } catch (e) { broken = true; } }
    try { vm.dispose(); rt.dispose(); } catch (e) { broken = true; }
    return Object.assign(out, { logs, ms: Date.now() - t0, cpuMs: cpu, calls, heapBytes: heap(), broken });
  };
  const mb = n => Math.round(n / 1024 / 1024);
  const stopped = () => (grew || heap() - heap0 > L.memoryBytes ? (broken = true, { name: 'MemoryLimit', message: `the code used over ${mb(L.memoryBytes)} MB and was stopped`, line: null })
    : { name: 'TimeLimit', message: `the code ran JavaScript for over ${L.cpuMs / 1000} s and was stopped (a loop that does not end?)`, line: null });
  // failed: the error a failed evaluation reports (out of memory reads as a
  // thrown null when QuickJS could not even make the error)
  const failed = (d, fallback) => {
    if (overCPU() || grew) return stopped();
    if (d === null || d === undefined || /out of memory/.test(String(d && d.message))) return { name: 'MemoryLimit', message: `the code ran out of memory (over ${mb(L.memoryBytes)} MB) and was stopped${d == null ? ', or it threw null' : ''}`, line: null };
    return errorOf(d, fallback);
  };

  try {
    for (const [src, file] of [[BASE, 'base.js'], [prelude, 'prelude.js']]) {
      if (!src) continue;
      const r = slice(() => vm.evalCode(src, file));
      if (r.error) { const e = errorOf(dump(r.error), 'Error'); return finish({ ok: false, error: { name: 'PreludeError', message: `the sandbox's prelude failed: ${e.name}: ${e.message}`, line: null } }); }
      r.value.dispose();
    }
    const src = '(async () => {\n' + String(code) + '\n})().then(__result)';
    const res = slice(() => vm.evalCode(src, 'eval.js'));
    if (res.error) {
      const d = dump(res.error);
      return finish({ ok: false, error: failed(d, 'SyntaxError') });
    }
    const promise = vm.resolvePromise(res.value);
    res.value.dispose();
    pump();
    let timer, ticker;
    const limit = new Promise(r => {
      timer = setTimeout(() => r({ wall: true }), Math.max(0, L.wallMs - (Date.now() - t0)));
      ticker = setInterval(() => { if (overCPU() || grew) r({ cpu: true }); }, 50);
    });
    const settled = await Promise.race([promise, limit]);
    clearTimeout(timer); clearInterval(ticker);
    if (settled.wall) return finish({ ok: false, error: { name: 'TimeLimit', message: `the code took over ${L.wallMs / 1000} s in all and was stopped`, line: null } });
    if (settled.cpu) return finish({ ok: false, error: stopped() });
    if (settled.error) {
      const d = dump(settled.error);
      return finish({ ok: false, error: failed(d, 'Error') });
    }
    let s;
    try { s = vm.getString(settled.value); } finally { settled.value.dispose(); }
    if (grew) return finish({ ok: false, error: stopped() });
    if (s.length > L.valueBytes) return finish({ ok: false, error: { name: 'LimitError', message: `the value returned is over ${L.valueBytes} bytes as JSON: return less (pick fields, slice arrays)`, line: null } });
    let value;
    try { value = JSON.parse(s); } catch (e) { value = s; }
    return finish({ ok: true, value });
  } catch (e) {
    // the module itself failed (out of memory in the engine, an abort):
    // do not use it again
    broken = true;
    const deep = /call stack|recursion/i.test(String(e && e.message));
    return finish({ ok: false, error: deep ? { name: 'StackLimit', message: 'the code recursed too deep and was stopped', line: null } : { name: 'InternalError', message: 'the sandbox failed: ' + String(e && e.message || e), line: null } });
  }
}
