// grove.js: the library agents write against (design section 10). It shapes
// calls and results and decides nothing: every rule is the actor's. One
// file for every host; all it needs is a store with call(action, args):
//
//   verbs:  grove.create(require('slop').board())     calls return values
//   page:   GroveLib.create({ call: (a, x) => slop.call(a, x) })   calls return promises
//           (the page loads this file as a script: it is window.GroveLib)
//   Node:   grove.create(grove.httpStore({ url, token, store }))
//
// Methods return what the store returns, so the library is synchronous
// over a synchronous store and asynchronous over an asynchronous one.
'use strict';

const lev = (a, b) => {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; }
  }
  return d[b.length];
};
const PASS = new Set(['then', 'catch', 'toJSON', 'constructor', 'inspect', 'valueOf', 'toString', 'nodeType', '$$typeof', 'asymmetricMatch']);
// guard: an unknown method is a TypeError naming the nearest real one.
function guard(o, what) {
  if (typeof Proxy === 'undefined') return o;
  return new Proxy(o, {
    get(t, k) {
      if (typeof k === 'symbol' || k in t || PASS.has(k)) return t[k];
      const names = Object.keys(t);
      const best = names.map(n => [lev(String(k).toLowerCase(), n.toLowerCase()), n]).sort((a, b) => a[0] - b[0])[0];
      const hint = best && best[0] <= Math.max(2, Math.floor(String(k).length / 3)) ? `; did you mean '${best[1]}'?` : '';
      throw new TypeError(`${what} has no '${String(k)}'${hint}`);
    },
  });
}

function create(store, env) {
  if (!store || typeof store.call !== 'function') throw new TypeError('grove.create takes a store with call(action, args)');
  const call = (op, args) => store.call('call', { op, args: args || {} });
  const app = {
    // raw access to any operation of the table
    call,
    // reads
    schema: () => call('schema'),
    whoami: () => call('whoami'),
    config: () => call('config'),
    node: id => call('q.get', { id }),
    find: filter => call('q.find', filter ? { filter } : {}),
    records: filter => call('records', filter || {}),
    get: id => call('record.get', { id }),
    links: filter => call('links', filter || {}),
    directions: () => call('directions'),
    brief: question => call('brief', { question }),
    check: () => call('lab.check'),
    attention: () => call('lab.attention'),
    export: o => call('lab.export', o || {}),
    // the whole lab as of the store's revision; since: the rev you hold
    snapshot: since => call('lab.snapshot', since === undefined || since === null ? {} : { since }),
    // layer 1 writes
    question: (id, set) => call('question.put', { id, set: set || {} }),
    record: (kind, question, fields) => call('record.add', Object.assign({}, fields || {}, { kind, question })),
    correct: (id, set, o) => call('record.correct', Object.assign({ id, set: set || {} }, o && o.dry ? { dry: true } : {})),
    withdraw: (id, why) => call('record.withdraw', { id, why }),
    link: (origin, verb, target, o) => call('link.add', Object.assign({}, o || {}, { origin, verb, target })),
    unlink: (origin, verb, target) => call('link.rm', { origin, verb, target }),
    direction: (id, o) => call('direction.add', Object.assign({}, o || {}, { id })),
    configure: set => call('config.set', { set }),
    adopt: (question, decision) => store.call('adopt', { question, decision }),
    // plans: many operations in one turn
    plan: () => plan(call),
    import: (p, o) => call('lab.import', { ops: p && p.steps ? p.steps : p, dry: !(o && o.dry === false) }),
  };
  return guard(app, 'app');
}

// plan records operations and sends them as one apply (or lab.import).
// A step returns a reference to its result's id: pass it to a later step.
function plan(call) {
  const steps = [];
  const add = (op, args) => { steps.push({ op, args }); return { $ref: steps.length - 1, field: 'id' }; };
  const p = {
    steps,
    question: (id, set) => add('question.put', { id, set: set || {} }),
    record: (kind, question, fields) => add('record.add', Object.assign({}, fields || {}, { kind, question })),
    importedDecision: (question, fields) => add('record.add', Object.assign({ kind: 'decision', action: 'resolve', imported: true }, fields || {}, { question })),
    correct: (id, set) => add('record.correct', { id, set: set || {} }),
    withdraw: (id, why) => add('record.withdraw', { id, why }),
    link: (origin, verb, target, o) => add('link.add', Object.assign({}, o || {}, { origin, verb, target })),
    unlink: (origin, verb, target) => add('link.rm', { origin, verb, target }),
    direction: (id, o) => add('direction.add', Object.assign({}, o || {}, { id })),
    configure: set => add('config.set', { set }),
    step: (op, args) => add(op, args || {}),
    apply: o => call('apply', { ops: steps, dry: !!(o && o.dry) }),
  };
  return guard(p, 'plan');
}

// httpStore: slop's own HTTP API, for Node 20+ scripts (no Grove server code).
function httpStore({ url, token, store }) {
  const verb = async (name, args) => {
    const r = await fetch(`${url}/api/v1/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(args) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error ? j.error.message : r.statusText), j.error || {});
    return j.result;
  };
  return { call: (action, args) => verb('actor.call', { store, action, args }) };
}

// kv turns ["a=1", "b=true", "c=x"] (a CLI list flag) into {a: 1, b: true, c: 'x'}.
// A CLI list flag splits its value on commas, so --value notes="a, b" arrives
// as ["notes=a", " b"]: a piece without '=' is the rest of the value before
// it (round g-1 P-7: it was a TypeError). flag names the flag in a refusal.
function kv(list, flag) {
  if (!list || !list.length) return undefined;
  const pairs = [];
  for (const s of list.map(String)) {
    const i = s.indexOf('=');
    if (i >= 1) { pairs.push([s.slice(0, i).trim(), s.slice(i + 1)]); continue; }
    if (!pairs.length || i === 0) {
      throw Object.assign(new Error(`--${flag || 'value'} takes name=value; '${s}' has no name`), { code: 'invalid_argument',
        extra: { fix: `--${flag || 'value'} state=ready --${flag || 'value'} "notes=a, b": one name=value per flag; a comma inside a value is kept` } });
    }
    pairs[pairs.length - 1][1] += ',' + s;
  }
  const o = {};
  for (const [k, v] of pairs) o[k] = v === 'true' ? true : v === 'false' ? false : v !== '' && !isNaN(Number(v)) ? Number(v) : v;
  return o;
}

const GroveLib = { create, plan, httpStore, kv };
if (typeof module !== 'undefined' && module.exports) module.exports = GroveLib;
else if (typeof window !== 'undefined') window.GroveLib = GroveLib;
