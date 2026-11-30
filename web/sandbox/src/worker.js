// worker.js: the sandbox's Web Worker (SLOP3-027 G3b). It loads QuickJS
// (WebAssembly, bundled into this file: no network), then evaluates what
// the page sends, one fresh runtime per evaluation (engine.js). The
// evaluated code sees only what the page's prelude builds over
// sandbox.call; every call comes back to the page as a message, and the
// page answers it or refuses it. The worker's own globals (fetch,
// WebSocket, importScripts…) are removed once QuickJS is loaded: the code
// cannot reach them anyway, and nothing else here needs them.
//
// Messages (the page's side is host.js):
//   page → worker  {type: 'prelude', id, source}      keep a prelude by id
//                  {type: 'eval', id, prelude, code, limits}
//                  {type: 'reply', cid, ok, value | error}
//   worker → page  {type: 'ready', ok, error?}
//                  {type: 'call', id, cid, name, args}   (args: JSON text)
//                  {type: 'result', id, ok, value, error, logs, ms, cpuMs, calls, recycle}
// recycle: the module's memory grew past half its cap, or a runtime could
// not be disposed cleanly; the page replaces this worker.
import { getQuickJS } from '@tootallnate/quickjs-emscripten';
import { capMemory, evaluate } from './engine.js';

const CAP = 256 * 1024 * 1024;
capMemory(CAP);

let QJS = null;
const preludes = new Map();
const replies = new Map();
let cseq = 0;

const ready = getQuickJS().then(q => {
  QJS = q;
  for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'RTCPeerConnection', 'navigator']) {
    try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch (e) { try { delete self[k]; } catch (e2) { /* not there */ } }
  }
  self.postMessage({ type: 'ready', ok: true });
}, err => {
  self.postMessage({ type: 'ready', ok: false, error: String(err && err.message || err) });
});

self.onmessage = async e => {
  const m = e.data || {};
  if (m.type === 'reply') {
    const r = replies.get(m.cid);
    if (!r) return;
    replies.delete(m.cid);
    let json;
    try { json = m.ok ? JSON.stringify({ value: m.value === undefined ? null : m.value }) : JSON.stringify({ error: m.error || { message: 'refused' } }); }
    catch (err) { json = JSON.stringify({ error: { name: 'HostError', message: 'the answer was not JSON' } }); }
    r(json);
    return;
  }
  if (m.type === 'prelude') { preludes.set(m.id, String(m.source || '')); return; }
  if (m.type !== 'eval') return;
  await ready;
  if (!QJS) { self.postMessage({ type: 'result', id: m.id, ok: false, error: { name: 'Unavailable', message: 'the sandbox could not start' }, logs: [] }); return; }
  const call = (name, args) => new Promise(resolve => {
    const cid = ++cseq;
    replies.set(cid, resolve);
    self.postMessage({ type: 'call', id: m.id, cid, name, args });
  });
  const out = await evaluate(QJS, { prelude: preludes.get(m.prelude) || '', code: m.code, call, limits: m.limits || {} });
  const recycle = out.broken || out.heapBytes > CAP / 2;
  self.postMessage({ type: 'result', id: m.id, ok: out.ok, value: out.value, error: out.error, logs: out.logs, ms: out.ms, cpuMs: out.cpuMs, calls: out.calls, recycle });
};
