/* The workbench kit: a JavaScript API that people, programs and an agent can share.
   The guide is `slop help agent-workbench`. No dependencies; runs in a page, in node and in goja. */
(function (root) {
'use strict';

const STATE = Symbol('state');
const STOPPED = 'Stopped before it was finished. Nothing after this point has run.';
const SHOW = Symbol.for('workbench.show');      // obj[SHOW]() is what a reader sees of obj
const PROBES = new Set(['then', 'toJSON', 'inspect', 'nodeType', '$$typeof', 'constructor']);   // asked by the language, not by people
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = x => !!x && typeof x === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(x));

/* ---- 1. Names: a wrong name fails, and the error has the right one ---- */

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function nearest(name, list) {
  const n = String(name).toLowerCase();
  const near = x => { const y = String(x).toLowerCase(); return n.length > 2 && (y.includes(n) || n.includes(y)) ? 1 : distance(n, y); };
  return list.map(x => [x, near(x)]).filter(([, d]) => d <= Math.max(1, Math.floor(n.length / 3)))
    .sort((a, b) => a[1] - b[1]).slice(0, 3).map(([x]) => x);
}
/* hints: known wrong guesses, each with the right call */
function unknown(lead, name, list, hints = {}) {
  const near = nearest(name, list);
  return new TypeError([`${lead} ${JSON.stringify(String(name))}.`,
    own(hints, name) ? hints[name] : near.length ? `Did you mean ${near.join(' or ')}?` : '',
    list.length ? `Valid: ${list.join(', ')}.` : 'There are none.'].filter(Boolean).join(' '));
}
const pick = (lead, name, list, hints) => { if (!list.includes(name)) throw unknown(lead, name, list, hints); return name; };

function strict(target, label, hints, onNull) {
  return new Proxy(target, {
    get(t, k) {
      if (onNull && t[k] === null && own(t, k)) onNull();
      if (typeof k === 'symbol' || own(t, k) || PROBES.has(k)) return t[k];
      if (k === 'toString') return () => `[${label}]`;
      throw unknown(`${label} has no member`, k, Object.keys(t), hints);
    },
    set(t, k) { throw new TypeError(`${label}.${String(k)} cannot be assigned. Call a method that changes it.`); },
  });
}
/* a row of a query: strict at every depth. onNull hears when somebody reads a value that is not known. */
const deep = (v, label, onNull) => Array.isArray(v) ? v.map(x => deep(x, `an item of ${label}`, onNull)) : !plain(v) ? v
  : strict(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x, `${k} in ${label}`, onNull)])), label, undefined, onNull);

/* true, false, or null for "not known". JavaScript takes null for false, so !null is true: use these instead. */
const anyOf = list => list.includes(true) ? true : list.some(x => x === null || x === undefined) ? null : false;
const not = x => x === null || x === undefined ? null : !x;

/* a method that explains itself when it is used as a value, or printed */
function method(fn, label, about) {
  return new Proxy(fn, { get(t, k) {
    if (k === 'toString') return () => about;
    if (typeof k === 'symbol' || PROBES.has(k) || k === 'call' || k === 'apply' || k === 'bind') return t[k];
    throw new TypeError(`${label} is a method. Call it first: ${label}().${k}`);
  } });
}

/* ---- 2. Text: what the reader sees of a value ---- */

function toText(v, pad = '', seen = []) {
  if (v && typeof v[SHOW] === 'function') v = v[SHOW]();
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return String(v).split('\n')[0].slice(0, 120);
  if (typeof v === 'string') {
    if (v.includes('\n')) return '|\n' + v.replace(/\n$/, '').split('\n').map(l => pad + l).join('\n');
    return /^$|^[\s\-?:,[\]{}#&*!|>'"%@`]|: | #|\s$|^(true|false|null|undefined|~|[-+.\d]+)$/.test(v) ? JSON.stringify(v) : v;
  }
  if (v === null || typeof v !== 'object') return String(v);
  if (seen.includes(v)) return '(the same object again)';
  if (v instanceof Error) return toText(v.message, pad);
  const down = [...seen, v], list = Array.isArray(v);
  const items = list ? v.map(x => ['-', x]) : Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k + ':', x]);
  if (!items.length) return list ? '[]' : '{}';
  if (list && v.every(x => x === null || typeof x !== 'object' && !/[\n,]/.test(String(x)))) {
    const line = '[' + v.map(x => toText(x, '', down)).join(', ') + ']';
    if (line.length < 90) return line;
  }
  return items.map(([k, x], i) => {
    const text = toText(x, pad + '  ', down), y = x && typeof x[SHOW] === 'function' ? x[SHOW]() : x;
    const block = y && typeof y === 'object' && !(y instanceof Error) && !/^(\[|\{\}|\()/.test(text);
    return (i ? pad : '') + k + (block && k !== '-' ? '\n' + pad + '  ' : ' ') + text;
  }).join('\n');
}

/* ---- 3. Documentation: a text, an object, or a lambda that returns one when it is read ---- */

function readDoc(d, ctx) {
  const x = typeof d === 'function' ? d(ctx) : d;
  if (typeof x === 'string') return { text: x };
  if (!plain(x)) throw new TypeError('doc() takes a text, { text, example, source, see }, or a lambda that returns one');
  for (const k of Object.keys(x)) pick('doc() has no field', k, ['text', 'example', 'source', 'see']);
  return x;
}

/* ---- 4. Parameters: values that a person sets with a control ---- */

const param = strict({
  slider: o => ({ type: 'slider', min: 0, max: 10, step: 1, default: (o && o.min) || 0, ...o }),
  select: (options, o) => ({ type: 'select', options, default: options[0], ...o }),
  toggle: (on, o) => ({ type: 'toggle', default: !!on, ...o }),
  text: (value, o) => ({ type: 'text', default: value || '', ...o }),
}, 'param');
function checkParam(name, p, v) {
  if (p.type === 'slider' && !(typeof v === 'number' && v >= p.min && v <= p.max)) throw new TypeError(`${name} must be a number from ${p.min} to ${p.max}, got ${JSON.stringify(v)}`);
  if (p.type === 'select') pick(`${name} has no option`, v, p.options);
  if (p.type === 'toggle' && typeof v !== 'boolean') throw new TypeError(`${name} must be true or false, got ${JSON.stringify(v)}`);
  if (p.type === 'text' && typeof v !== 'string') throw new TypeError(`${name} must be a text, got ${JSON.stringify(v)}`);
  return v;
}

/* ---- 5. Layouts: rows, columns and tabs, as plain data ---- */

function layout(input, { tiles, keep = [] }) {
  const [a, b = a, c = b] = tiles, example = `Pass a function, which gets l: set(l => l.row('${a}', l.col('${b}', '${c}').sizes(3, 1)))`;
  const stack = names => ({ t: 'stack', tabs: names.map(n => pick('There is no tile', n, tiles)), active: names[0] });
  const check = n => {
    if (typeof n === 'string') return stack([n]);
    if (n && n.t === 'stack' && Array.isArray(n.tabs) && n.tabs.length) return { ...stack(n.tabs), active: n.tabs.includes(n.active) ? n.active : n.tabs[0] };
    if (n && n.t === 'split' && Array.isArray(n.kids) && n.kids.length) {
      const sizes = Array.isArray(n.sizes) ? n.sizes : n.kids.map(() => 1);
      if (sizes.length !== n.kids.length || !sizes.every(s => s > 0)) throw new TypeError(`sizes needs one positive number for each of the ${n.kids.length} children, got ${JSON.stringify(sizes)}`);
      return { t: 'split', dir: pick('A split has no direction', n.dir, ['row', 'col']), sizes, kids: n.kids.map(check) };
    }
    throw new TypeError(`A layout is a tile name, l.row(…), l.col(…) or l.tabs(…), got ${JSON.stringify(n)}. ${example}`);
  };
  const split = dir => (...kids) => ({ t: 'split', dir, kids, sizes: (...s) => ({ t: 'split', dir, kids, sizes: s }) });
  const l = strict({ row: split('row'), col: split('col'), tabs: (...names) => ({ t: 'stack', tabs: names }) }, 'l');
  let tree = check(typeof input === 'function' ? input(l) : input);
  const open = () => { const out = []; (function walk(n) { n.t === 'stack' ? out.push(...n.tabs) : n.kids.forEach(walk); })(tree); return out; };
  const twice = open().find((t, i, a) => a.indexOf(t) !== i);
  if (twice) throw new TypeError(`The tile "${twice}" is in the layout twice. A tile can be in one place only.`);
  const added = keep.filter(t => !open().includes(t));
  if (added.length) tree = { t: 'split', dir: 'row', sizes: [3, 1], kids: [tree, stack(added)] };
  return { tree, open: open(), added };
}

/* ---- 6. The bench: components, queries, public members, and running code against them ---- */

function createBench(name, { limit = 12000 } = {}) {
  const kinds = new Map(), records = new Map(), groups = new Map(), target = {}, api = strict(target, name);
  let call = null, readOnly = false;                  // call: the piece of code that evaluate() is running
  const note = text => { if (call && !call.notes.includes(text)) call.notes.push(text); };

  /* A kind of fluent object. does: (state, ...args) => what changes in the state. reads: (state, ...args) => a value. */
  function kind(id, { init, does = {}, reads = {}, docs = {}, hints = {} }) {
    if (does.then || reads.then) throw new TypeError(`${id}.then: an object with a then method is taken for a promise. Choose another name.`);
    kinds.set(id, { does: { ...does, doc: (s, d) => ({ doc: d }) }, reads, docs, hints, added: {} });
    return (...args) => make(id, init(...args));
  }
  const namesOf = k => [...Object.keys(k.does), ...Object.keys(k.reads), ...Object.keys(k.added)];
  function make(id, state) {
    const k = kinds.get(id);
    const self = new Proxy({}, {
      get(_, key) {
        if (key === STATE) return state;
        const fn = own(k.does, key) ? (...a) => make(id, { ...state, ...k.does[key](state, ...a) })
          : own(k.reads, key) ? (...a) => k.reads[key](state, ...a)
          : own(k.added, key) ? (...a) => k.added[key].apply(self, a) : null;
        if (fn) return typeof key === 'symbol' ? fn : method(fn, `${id}(…).${key}`, `${id}(…).${key}${k.docs[key] || '(…)'}`);
        if (key === SHOW) return () => ({ kind: id, ...Object.fromEntries(Object.entries(state).filter(([, v]) => !(v && typeof v === 'object' && !Object.keys(v).length))) });
        if (key === 'toString') return () => `[${id} ${state.id || ''}]`;
        if (typeof key === 'symbol' || PROBES.has(key)) return undefined;
        throw unknown(`${id} has no method`, key, namesOf(k), k.hints);
      },
      set(_, key) { throw new TypeError(`${id}.${String(key)} cannot be assigned. Call ${id}.${String(key)}(…).`); },
      ownKeys: () => namesOf(k),                        // so that Object.keys(x) shows the methods
      getOwnPropertyDescriptor: (_, key) => namesOf(k).includes(key) ? { configurable: true, enumerable: true, value: self[key] } : undefined,
    });
    return self;
  }

  /* A fragment adds methods to kinds: fragment('shop', { step: { canary() { … } }, steps: { … } }) */
  const fragment = (id, methods) => ({ fragment: id, methods });
  function use(f) {
    if (!f || !f.fragment) throw new TypeError(`${name}.use() takes a fragment: fragment('name', { step: { … } })`);
    for (const [id, methods] of Object.entries(f.methods)) {
      const k = kinds.get(pick('There is no kind', id, [...kinds.keys()]));
      for (const m of Object.keys(methods)) if (namesOf(k).includes(m)) throw new TypeError(`fragment "${f.fragment}": ${id}.${m} exists already`);
      Object.assign(k.added, methods);
    }
    return { using: f.fragment, adds: Object.entries(f.methods).flatMap(([id, m]) => Object.keys(m).map(x => `${id}.${x}`)) };
  }

  /* A query: conditions kept as data over rows that are joined when it is read. A word returns { say, test };
     test(row) is true, false, or null for "cannot know", which is reported and never counted. Each row needs an id. */
  function query(id, { rows, words, brief = r => r, hints = {}, docs }) {
    let read = false, blind = [];                       // conditions that read null and answered yes or no
    const all = () => rows().map(r => deep(r, `a row of ${id}`, () => { read = true; }));
    const run = tests => {
      const yes = [], maybe = []; blind = [];
      for (const r of all()) {
        const said = tests.map(t => t.test(r));
        if (said.some(x => x === false)) continue;
        (said.some(x => x === null || x === undefined) ? maybe : yes).push(r);
      }
      if (blind.length) note(`The condition in .where() read a value that is not known (null) for ${[...new Set(blind)].join(', ')}. JavaScript takes null for false, and !null is true. Return null there to say "cannot know".`);
      return { yes, maybe };
    };
    const say = tests => tests.map(t => t.say).join(' and ');
    const sure = s => {
      const { yes, maybe } = run(s.tests);
      if (maybe.length) note(`${maybe.length} of the ${id} cannot be decided and ${maybe.length > 1 ? 'are' : 'is'} left out here: ${maybe.map(r => r.id).join(', ')}. Say so in your answer.`);
      return yes;
    };
    const report = s => {
      const { yes, maybe } = run(s.tests), out = { matched: `${yes.length} of ${all().length} ${id}${maybe.length ? `, and ${maybe.length} that cannot be decided` : ''}` };
      if (s.tests.length) out.asked = say(s.tests);
      if (yes.length) out[id] = yes.slice(0, 40).map(brief);
      if (maybe.length) out.undecided = maybe.slice(0, 40).map(brief);
      if (yes.length > 40) out.more = `${yes.length - 40} more: use .rows().slice(40)`;
      for (let n = s.tests.length - 1; !yes.length && !maybe.length && n > 0; n--) {
        const near = run(s.tests.slice(0, n)).yes;
        if (near.length) { out.nearest = { [`${near.length} that ${say(s.tests.slice(0, n))}`]: near.slice(0, 5).map(brief) }; break; }
      }
      return out;
    };
    const does = { where: (s, test, text) => {
      if (typeof test !== 'function') throw new TypeError(`${id}.where() takes a lambda: .where(row => …)`);
      return { tests: [...s.tests, { say: text || `pass ${test}`, test: r => {
        read = false; const x = test(r);
        if (read && x !== null && !/null/.test(String(test))) blind.push(r.id);
        return x === null ? null : !!x;
      } }] };
    } };
    for (const [w, fn] of Object.entries(words)) does[w] = (s, ...a) => ({ tests: [...s.tests, fn(...a)] });
    return kind(id, {
      does, docs,
      init: (...ids) => {
        ids.forEach(x => pick(`There is nothing in ${id} named`, x, all().map(r => r.id)));
        return { tests: ids.length ? [{ say: `are ${ids.join(' or ')}`, test: r => ids.includes(r.id) }] : [] };
      },
      reads: {
        rows: s => sure(s), ids: s => sure(s).map(r => r.id), count: s => sure(s).length,
        one: s => { const r = sure(s); if (r.length !== 1) throw new TypeError(`Expected one of ${id}, found ${r.length}: ${r.map(x => x.id).join(', ') || 'none'}`); return r[0]; },
        [SHOW]: report,
      },
      hints: { filter: 'Use .where(row => …).', map: 'Use .rows().map(…).', length: 'Use .count().', find: 'Use .where(row => …).rows()[0].', ...hints },
    });
  }

  /* The result of an asynchronous member. Using it without await fails, or is reported when the code ends. */
  function later(label, promise, c) {
    if (c) promise = Promise.race([promise, c.stopped]);
    const job = { label, promise, awaited: false };
    if (c) c.jobs.push(job);
    promise.catch(() => {});
    const t = {};
    for (const m of ['then', 'catch', 'finally']) t[m] = (...a) => { job.awaited = true; return promise[m](...a); };
    return new Proxy(t, { get(_, k) {
      if (own(t, k)) return t[k];
      if (k === SHOW) return () => '(not awaited)';
      if (typeof k === 'symbol' || PROBES.has(k)) return undefined;
      throw new TypeError(`${label}() is asynchronous. Write (await ${label}(…)).${k}`);
    } });
  }

  /* Public members, one record each: { args, doc, example, changes, run } or { doc, get }. 'files.edit' is edit in the
     group files. A text instead of a record describes a group. */
  const usage = (path, r) => `${r.async ? 'await ' : ''}${name}.${path}${r.get ? '' : `(${(r.args || []).join(', ')})`}`;
  function define(defs) {
    for (const [path, r] of Object.entries(defs)) {
      const [g, m] = path.includes('.') ? path.split('.') : ['', path];
      if (typeof r === 'string') { groups.set(path, r); target[path] = target[path] || strict({}, `${name}.${path}`); continue; }
      if (!r.doc || !(r.run || r.get)) throw new TypeError(`${path} needs doc, and run or get`);
      if (g && !groups.has(g)) throw new TypeError(`${path}: describe the group first: '${g}': 'what it is for'`);
      if (records.has(path)) throw new TypeError(`${path} is defined twice`);
      records.set(path, r);
      member(g ? groupTarget(g) : target, m, path, r, null);
    }
  }
  /* Puts one member on an object. c is the code that calls it there, or null for the page itself: its tiles act for
     the person, so they are never read-only, and what they change is not reported as the work of the code. */
  function member(on, m, path, r, owner) {
    const label = `${name}.${path}`, need = (r.args || []).filter(a => !/\?$|^\.\.\./.test(a));
    /* A fragment keeps the view of the call that defined it. When that call has ended, it works for the current one. */
    const caller = () => {
      const c = owner && owner.ended && call ? call : owner;
      if (c && c.over) throw new Error(STOPPED);
      return c;
    };
    const receipt = (c, x) => {
      const to = !r.changes ? null : c ? c.changes : call && call.meanwhile;
      if (to) to.push({ [path]: x });
      return x;
    };
    Object.defineProperty(on, m, { enumerable: true, ...(r.get ? { get: () => { caller(); return r.get(); } } : { value: method((...args) => {
      const c = caller();
      if (args.length < need.length) throw new TypeError(`${usage(path, r)} got ${args.length} of ${need.length} arguments.${readDoc(r.doc).example ? ` For example: ${readDoc(r.doc).example}` : ''}`);
      if (r.changes && readOnly && c && c.agent) throw new Error(`${label} changes something, and the person has set this page to read-only. Say what you would change instead.`);
      const out = r.run.apply({ signal: c ? c.signal : undefined }, args);
      return out && typeof out.then === 'function' ? later(label, Promise.resolve(out).then(x => receipt(c, x)), c) : receipt(c, out);
    }, label, `${usage(path, r)}: ${readDoc(r.doc).text}`) }) });
  }
  /* The API for one piece of code. When the code is stopped, every member of its view fails, so that code which is
     still waiting somewhere cannot go on and change things. */
  function view(c) {
    const all = {}, parts = {};
    for (const g of groups.keys()) all[g] = strict(parts[g] = {}, `${name}.${g}`);
    for (const [path, r] of records) { const [g, m] = path.includes('.') ? path.split('.') : ['', path]; member(g ? parts[g] : all, m, path, r, c); }
    return strict(all, name);
  }
  const raw = new Map();
  function groupTarget(g) {
    if (!raw.has(g)) { const t = {}; raw.set(g, t); Object.defineProperty(target, g, { enumerable: true, configurable: true, writable: true, value: strict(t, `${name}.${g}`) }); }
    return raw.get(g);
  }

  /* Everything below reads the same records, so it cannot disagree with the code. */
  const first = t => t.split(/(?<=\.)\s/)[0];
  const entry = (path, r) => { const d = readDoc(r.doc); return { use: usage(path, r), changes: r.changes ? 'yes' : undefined, ...d }; };
  function help(topic) {
    const list = [...records], line = ([p, r]) => [usage(p, r) + (r.changes ? ' *' : ''), first(readDoc(r.doc).text)];
    if (topic === undefined) return { topics: [...groups.keys(), ...kinds.keys()], members: Object.fromEntries(list.map(line)), '*': 'changes something' };
    const t = String(topic).replace(new RegExp(`^${name}\\.`), '').replace(/\(.*$/, '');
    if (records.has(t)) return entry(t, records.get(t));
    if (groups.has(t)) return { about: groups.get(t), members: Object.fromEntries(list.filter(([p]) => p.startsWith(t + '.')).map(line)) };
    if (kinds.has(t)) { const k = kinds.get(t); return { methods: Object.fromEntries(namesOf(k).map(m => [m, k.docs && k.docs[m] || (k.added[m] ? 'from a fragment' : '-')])) }; }
    const words = [...kinds].flatMap(([id, k]) => namesOf(k).map(m => ({ id, m, use: `${id}(…).${m}`, text: k.docs && k.docs[m] || '-' })));
    const same = words.filter(w => w.m === t || `${w.id}.${w.m}` === t), has = s => s.toLowerCase().includes(t.toLowerCase());
    const hit = same.length ? [] : list.filter(([p, r]) => has(p + ' ' + JSON.stringify(readDoc(r.doc))));
    const more = same.length ? same : words.filter(w => has(w.m + ' ' + w.text));
    if (!hit.length && !more.length) throw unknown('There is no help for', topic, [...new Set([...groups.keys(), ...kinds.keys(), ...records.keys()])]);
    return Object.fromEntries([...hit.map(line), ...more.map(w => [w.use, w.text])]);
  }
  const index = () => [...records].map(([p, r]) => `${usage(p, r)}${r.changes ? ' *' : ''}: ${first(readDoc(r.doc).text)}`).join('\n');

  /* Runs the body of an async function with the API in scope and returns text: error, result, changed, notes, log.
     signal stops it: the text comes back at once, with what had changed until then. agent: read-only mode applies. */
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  let turn = Promise.resolve();
  const evaluate = (code, scope, options) => { const p = turn.then(() => evaluateNow(code, scope || {}, options || {})); turn = p.catch(() => {}); return p; };
  async function evaluateNow(code, scope, { signal, agent = false }) {
    const c = call = { notes: [], log: [], changes: [], meanwhile: [], jobs: [], signal, agent, over: false }, out = {};
    let stop;
    c.stopped = new Promise((_, no) => { stop = () => { c.over = true; no(new Error(STOPPED)); }; });
    c.stopped.catch(() => {});
    if (signal && signal.aborted) stop(); else if (signal) signal.addEventListener('abort', stop);
    const unlessStopped = p => Promise.race([p, c.stopped]);
    const say = (...a) => { c.log.push(a.map(x => typeof x === 'string' ? x : toText(x)).join(' ')); };
    const vars = { [name]: view(c), ...scope, console: { log: say, warn: say, error: say, info: say } };
    let result;
    try {
      const body = new AsyncFunction(...Object.keys(vars), code);
      if (!c.over) result = await unlessStopped(body(...Object.values(vars)));
    }
    catch (e) {
      out.error = String(e && e.message || e);
      if (e instanceof SyntaxError) out.error = `This is not valid JavaScript, so nothing ran: ${out.error}`;
      if (/ is not defined/.test(out.error)) out.error += `. Each call starts fresh: variables of earlier calls are gone. In scope: ${Object.keys(vars).join(', ')}.`;
    }
    for (const j of c.jobs) if (!j.awaited && !c.over) {
      const end = await j.promise.then(() => 'It has finished now. Values that were read after it may be old: read them again.', e => 'It failed: ' + e.message);
      note(`${j.label}() was not awaited. ${end}`);
    }
    if (signal) signal.removeEventListener('abort', stop);      // a later stop is not about this code
    if (c.over) out.error = STOPPED; else c.ended = true;
    if (!out.error) {
      const receipt = c.changes.some(x => Object.values(x)[0] === result && result !== undefined);
      if (!receipt) out.result = result === undefined ? c.changes.length || c.log.length ? undefined : 'nothing. Add return, or the value does not exist.' : result;
    }
    if (c.changes.length) out.changed = c.changes;
    if (c.meanwhile.length) out['changed by the person meanwhile'] = c.meanwhile;
    if (c.log.length) out.log = c.log;
    let text;
    try { text = toText(out); } catch (e) { text = toText({ error: e.message }); }
    if (c.notes.length) text += '\n' + toText({ notes: c.notes });
    call = null;
    return text.length <= limit ? text : text.slice(0, limit) + `\ncut: ${text.length - limit} more characters. Return less: a count, some fields, or .slice(…).`;
  }

  /* The agent's one tool. A call that was made before and gives the same result again says nothing new, also when some
     calls take turns (A, B, A, B). It gets a note; after two of them in a row the next known call is refused, and the one
     after that ends the run with stop(). */
  function tool({ scope, stop = () => {}, after = () => '' } = {}) {
    let seen = new Map(), stale = 0, refused = false;
    return {
      reset() { seen = new Map(); stale = 0; refused = false; },
      name: 'run_js',
      description: `Runs JavaScript in the page: the body of an async function with ${[name, ...Object.keys(scope || {})].join(', ')} in scope. Return a value; it comes back as YAML. Each call starts fresh.`,
      inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
      async execute({ code }, { signal } = {}) {
        if (seen.has(code) && stale >= 2) {
          if (refused) stop();
          refused = true;
          throw new Error('Not run: you made this call before, and your last calls gave the same results again. Answer now with what you know, and say what is missing.');
        }
        let text = await evaluate(code, scope, { signal, agent: true });
        const same = seen.get(code) === text;
        seen.set(code, text); stale = same ? stale + 1 : 0;
        if (same) text += '\nsame: you made this call before, and its result is the same.';
        const extra = after();
        return extra ? `${text}\nnote: ${extra}` : text;
      },
    };
  }

  return { name, api, kind, query, fragment, use, define, help, index, evaluate, tool, note, kinds, records, groups,
    get readOnly() { return readOnly; }, set readOnly(v) { readOnly = !!v; } };
}

const kit = { createBench, strict, method, nearest, unknown, pick, anyOf, not, toText, readDoc, param, checkParam, layout, STATE, SHOW };
if (typeof module === 'object' && module.exports) module.exports = kit; else root.Workbench = kit;
})(typeof globalThis === 'object' ? globalThis : this);
