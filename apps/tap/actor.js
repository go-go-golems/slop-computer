// Tap's actor: the event log, read-only queries, event types and runs, and handlers.
//
// - push/batch (and POST /api/events) append to `events` and emit a room tick
// - query runs SQL the page (or a verb) compiled, read-only (SELECT/WITH, rolled back)
// - handlers: a reactor on table:events runs the live ones after each ingest commit;
//   installs and rebuilds replay the log in chunks, one alarm turn per chunk, into
//   view@<tag>, and swap the rows in when they catch up
const sql = use('sql'), db = use('db'), room = use('room'), alarm = use('alarm');
const C = require('./verbs/lib/core.js');
const K = require('./verbs/lib/contract.js');
const SC = require('./verbs/lib/scenarios.js');

const CHUNK = 2000;            // events per handler turn
const MAX_BATCH = 5000;        // events per push/batch call
const MAX_DATA = 64 * 1024;    // bytes of one event's JSON

function head() { const r = sql.one('SELECT max(seq) AS s FROM events'); return (r && r.s) || 0; }
function openRun() { const r = sql.one('SELECT id FROM runs WHERE ended IS NULL ORDER BY started DESC LIMIT 1'); return r ? r.id : null; }
function str(v, max) { return v === undefined || v === null ? '' : String(v).slice(0, max || 200); }

/* ---------- ingest ---------- */
// what an event does not match in its type's declaration (SLOP3-058): a field of another kind,
// a value outside the declared values, a required field missing, no run where a board needs
// one. Events are stored anyway; the answer carries the messages.
function eventKind(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'number') : typeof v; }
function atPath(o, path) { return path.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o); }
// a type's checker, built once per call from its declaration: the fields boards declared (describe's
// notes carry no kind), as [path split, field] pairs, so each event costs one walk per field
function checker(decl, type) {
  const fs = Object.keys(decl.fields).filter((k) => decl.fields[k].by.some((x) => x.indexOf('board:') === 0)).map((k) => [k, k.split('.'), decl.fields[k]]);
  const bs = decl.declaredBy.filter((x) => x.indexOf('board:') === 0).map((x) => x.slice(6));
  const needRun = decl.run === 'required' ? type + ': events need a run (board' + (bs.length === 1 ? ' ' : 's ') + bs.join(', ') + ' shows one run at a time): open one with run start, or give each event a run' : null;
  return (data, run, out) => {
    if (needRun && !run) out.push(needRun);
    for (const [k, ps, f] of fs) {
      let v = data;
      for (const p of ps) v = v && typeof v === 'object' ? v[p] : undefined;
      if (v === undefined) { if (f.required) out.push(type + ': ' + k + ' is required'); continue; }
      const kind = eventKind(v);
      // one message per mismatch, whatever the value: the first value seen is its example
      if (f.type !== 'any' && !C.kindsAgree(f.type, kind)) out.push([type + ': ' + k + ' is declared ' + f.type + ', got ' + kind, v]);
      else if (f.values && f.values.indexOf(v) < 0) out.push([type + ': ' + k + ' is not one of the declared values ' + f.values.join(', '), v]);
    }
  };
}
function ingest(ctx, items, source) {
  if (!Array.isArray(items) || !items.length) ctx.fail('invalid_argument', 'nothing to push: give {type, data} or a list of them');
  if (items.length > MAX_BATCH) ctx.fail('invalid_argument', 'at most ' + MAX_BATCH + ' events per call; got ' + items.length);
  const dflt = openRun();
  const types = {};
  let first = 0, last = 0;
  const checks = {}, warned = {}, known = {};
  const checkOf = (t) => { if (!(t in checks)) { const d = C.typeDecl(typeDoc(t)); checks[t] = d && d.schema ? checker(d, t) : null; } return checks[t]; };
  // a run named in an event that nobody started: it is made by the event, and becomes the latest
  // run with events (round 4: a probe push with --run nope-not-a-run became a board's latest run)
  const isRun = (r) => { if (!(r in known)) known[r] = !!sql.one('SELECT 1 AS x FROM runs WHERE id = ?', r); return known[r]; };
  items.forEach((it, i) => {
    if (!it || typeof it !== 'object') ctx.fail('invalid_argument', 'event ' + i + ' is not an object');
    const type = String(it.type || '');
    if (!C.TYPE.test(type)) ctx.fail('invalid_argument', 'event ' + i + ': a type is a name like "mm.fault"; got ' + JSON.stringify(it.type));
    let data = it.data === undefined ? {} : it.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { ctx.fail('invalid_argument', 'event ' + i + ': data is not JSON: ' + e.message); } }
    const json = JSON.stringify(data);
    if (json.length > MAX_DATA) ctx.fail('invalid_argument', 'event ' + i + ': data is ' + json.length + ' bytes; at most ' + MAX_DATA);
    let ts = it.ts === undefined || it.ts === null ? ctx.now : Number(it.ts);
    if (!isFinite(ts)) ctx.fail('invalid_argument', 'event ' + i + ': ts must be milliseconds');
    const run = it.run === undefined || it.run === null || it.run === '' ? dflt : str(it.run, 80);
    const ws = [];
    const chk = checkOf(type);
    if (chk) chk(data, run, ws);
    if (run && run !== dflt && !isRun(run)) ws.push('run ' + run + ' was never started (run start): these events made it, and it is now the latest run with events');
    ws.forEach((w) => {
      const [m, ex] = Array.isArray(w) ? w : [w];
      const o = warned[m] = warned[m] || { n: 0, ex: Array.isArray(w) ? ', e.g. ' + JSON.stringify(ex).slice(0, 40) : '' };
      o.n++;
    });
    const r = sql.run('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)', Math.round(ts), run, str(it.source || source, 80), type, json);
    if (!first) first = r.lastRowid;
    last = r.lastRowid;
    types[type] = (types[type] || 0) + 1;
  });
  room.emit('tick', { seq: last, types: fitTypes(types) });
  const out = { first, seq: last, n: items.length, types };
  const ws = Object.keys(warned);
  if (ws.length) {
    out.warnings = ws.slice(0, 5).map((w) => w + warned[w].ex + (warned[w].n > 1 ? ' (' + warned[w].n + ' events)' : ''));
    if (ws.length > 5) out.warnings.push((ws.length - 5) + ' more; slop tap <store> board contract NAME says what each board expects');
  }
  return out;
}
function fitTypes(t) { const k = Object.keys(t); if (k.length <= 40) return t; const o = {}; k.slice(0, 40).forEach((x) => { o[x] = t[x]; }); o['*'] = 1; return o; }

/* ---------- read-only queries ---------- */
// A query is read-only when its statement is a SELECT (or VALUES): SQLite has no write
// inside a SELECT, so the check reads the statement's verb, the first of select, values,
// insert, update, delete, replace outside parentheses (a WITH's CTEs are in parentheses).
// It does not refuse words: round 1 refused "… AS commit" and replace() (SLOP3-056).
// Every query also runs in a transaction that is rolled back.
const STATEMENT_VERBS = ['select', 'values', 'insert', 'update', 'delete', 'replace'];
function statementVerb(bare) {
  let depth = 0;
  const re = /[()]|[A-Za-z_][A-Za-z0-9_]*/g;
  let m;
  while ((m = re.exec(bare))) {
    if (m[0] === '(') depth++;
    else if (m[0] === ')') depth--;
    else if (depth === 0 && STATEMENT_VERBS.indexOf(m[0].toLowerCase()) >= 0) return m[0].toLowerCase();
  }
  return null;
}
function readOnlyRows(text, args) {
  const q = String(text || '').trim().replace(/;\s*$/, '');
  const bare = q.replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""').replace(/`(?:[^`]|``)*`/g, '""').replace(/\[[^\]]*\]/g, '""').replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, ' ');
  if (!/^(select|with|values)\b/i.test(bare)) throw new Error('only SELECT (or WITH … SELECT) queries; got ' + q.slice(0, 40));
  if (bare.indexOf(';') >= 0) throw new Error('one statement at a time');
  const verb = statementVerb(bare);
  if (verb !== 'select' && verb !== 'values') throw new Error('queries are read-only; this one is ' + (verb ? (/^[iu]/.test(verb) ? 'an ' : 'a ') + verb.toUpperCase() + ' statement' : 'not a SELECT'));
  let rows = null;
  try {
    sql.transaction(() => { rows = sql.all(q, ...(Array.isArray(args) ? args : [])); throw { tapRollback: true }; });
  } catch (e) { if (!e || !e.tapRollback) throw new Error('query failed: ' + (e && e.message || e) + keywordHint(e)); }
  return rows;
}
// near "commit": syntax error → an alias or column named like an SQL keyword: quote it
const SQL_KEYWORDS = 'abort action add after all alter analyze and as asc attach autoincrement before begin between by cascade case cast check collate column commit conflict constraint create cross current database default deferred delete desc detach distinct do drop each else end escape except exclusive exists explain fail filter for foreign from full glob group having if ignore immediate in index indexed initially inner insert instead intersect into is isnull join key left like limit match natural no not notnull null of offset on or order outer over plan pragma primary query raise recursive references regexp reindex release rename replace restrict right rollback row rows savepoint select set table temp then to transaction trigger union unique update using vacuum values view virtual when where window with without'.split(' ');
function keywordHint(e) {
  // r2a/flaky-tests: (data->>'ms')::numeric, a PostgreSQL cast
  if (/unrecognized token: ":"/.test(String(e && e.message || ''))) return ". SQLite has no :: casts: CAST(x AS REAL), CAST(x AS INTEGER), or json_extract(data, '$.ms') + 0";
  const m = /near "(\w+)": syntax error/.exec(String(e && e.message || ''));
  return m && SQL_KEYWORDS.indexOf(m[1].toLowerCase()) >= 0 ? '. "' + m[1] + '" is an SQL keyword: as a name, quote it (AS "' + m[1] + '") or choose another (AS ' + m[1] + '_)' : '';
}
function readOnly(ctx, text, args) {
  try { return readOnlyRows(text, args); } catch (e) { ctx.fail('invalid_argument', e.message); }
}

/* ---------- types and runs ---------- */
function typeDoc(type) { const s = db.doc('types/' + type).get(); return s.exists ? s.data() : null; }
function types(ctx, a) {
  const sample = Math.min(1000, Math.max(10, Number(a && a.sample) || 200));
  const rows = sql.all('SELECT type, count(*) AS n, min(ts) AS first, max(ts) AS last, max(seq) AS seq FROM events GROUP BY type ORDER BY n DESC');
  const newest = (sql.one('SELECT max(ts) AS t FROM events') || {}).t || 0;
  const out = {};
  for (const r of rows) {
    const recent = sql.all('SELECT data FROM events WHERE type = ? ORDER BY seq DESC LIMIT ?', r.type, sample).map((x) => { try { return JSON.parse(x.data); } catch (e) { return null; } });
    const lastMin = sql.one('SELECT count(*) AS n FROM events WHERE type = ? AND ts >= ?', r.type, newest - 60000).n;
    const d = typeDoc(r.type) || {};
    const decl = C.typeDecl(typeDoc(r.type));
    const inferred = C.inferFields(recent);
    const fields = {};
    Object.keys(inferred).forEach((k) => { fields[k] = Object.assign({}, inferred[k], d.fields && d.fields[k] ? { note: d.fields[k] } : {}); });
    // declared fields (SLOP3-058): the declared kind and unit beside what was seen, and the
    // fields declared but not seen yet
    if (decl) Object.keys(decl.fields).forEach((k) => {
      const f = decl.fields[k], o = fields[k] = fields[k] || { type: null, n: 0, seen: false };
      if (decl.schema && f.type !== 'any') o.declared = f.type;
      if (f.unit) o.unit = f.unit;
      if (f.doc && !o.note) o.note = f.doc;
    });
    out[r.type] = { n: r.n, rate: Math.round(lastMin / 60 * 10) / 10, first: r.first, last: r.last, seq: r.seq, summary: d.summary || (decl && decl.summary) || '', fields, declared: decl && decl.declaredBy.length ? decl.declaredBy : undefined };
  }
  return out;
}
function runs() {
  const ev = sql.all('SELECT run AS id, count(*) AS n, min(ts) AS started, max(ts) AS last, count(DISTINCT type) AS types FROM events WHERE run IS NOT NULL GROUP BY run ORDER BY started DESC');
  const meta = {}; sql.all('SELECT id, title, started, ended, meta FROM runs').forEach((r) => { meta[r.id] = r; });
  const out = ev.map((r) => Object.assign({}, r, meta[r.id] ? { title: meta[r.id].title, ended: meta[r.id].ended, open: meta[r.id].ended === null } : {}));
  Object.keys(meta).forEach((id) => { if (!out.some((r) => r.id === id)) out.unshift({ id, n: 0, started: meta[id].started, title: meta[id].title, open: meta[id].ended === null }); });
  return out;
}

/* ---------- the event types boards declare (SLOP3-058) ---------- */
// A board declares event types in its source (tap.type). The actor never evaluates board source:
// boards/ is written at interact, and code the actor runs, runs as the store. Whoever saves a
// board evaluates it in its own runtime and stores its facts (TapContract.facts) in the board's
// document; the actor validates them (cleanFacts) and keeps each board's declarations in
// types/TYPE.boards[board], beside describe's notes. A reactor follows boards/*, and setup
// republishes once per app version.
function docBody(path) { const x = db.doc(path).get(); return x.exists ? x.data() : null; }
// the types/ records, read once per publish
function typeRecords() {
  const out = {};
  db.collection('types').get().docs.forEach((x) => { const r = x.data() || {}; out[r.type || x.id] = r; });
  return out;
}
// publish one board's declarations (decls: type → {summary, body, run, fields}; null: none)
function publish(ctx, name, decls, recs) {
  decls = decls || {};
  const entry = (x) => ({ summary: x.summary || '', body: x.body || '', run: x.run || 'optional', fields: x.fields || {} });
  Object.keys(decls).forEach((t) => {
    const rec = recs[t] || { type: t, summary: '', fields: {} };
    const boards = Object.assign({}, rec.boards || {});
    const want = entry(decls[t]);
    // unchanged: no write (the page writes a board on every override)
    if (boards[name] && JSON.stringify(entry(boards[name])) === JSON.stringify(want)) return;
    boards[name] = Object.assign(want, { at: ctx.now });
    recs[t] = Object.assign({}, rec, { type: t, boards });
    db.doc('types/' + t).set(recs[t]);
  });
  // the types this board declared before and does not any more
  Object.keys(recs).forEach((t) => {
    const rec = recs[t];
    if (!rec.boards || !rec.boards[name] || decls[t]) return;
    const boards = Object.assign({}, rec.boards); delete boards[name];
    if (!rec.summary && !Object.keys(rec.fields || {}).length && !Object.keys(boards).length) { db.doc('types/' + t).delete(); delete recs[t]; }
    else { recs[t] = Object.assign({}, rec, { boards }); db.doc('types/' + t).set(recs[t]); }
  });
}
// a board document's facts, validated; null when it has none (saved by an older client, or by
// hand): its declarations then stay as they were
function boardFacts(doc) { return doc ? K.cleanFacts(doc.facts) : null; }
function publishBoard(ctx, name, deleted, recs) {
  recs = recs || typeRecords();
  if (deleted) { publish(ctx, name, null, recs); return; }
  const f = boardFacts(docBody('boards/' + name));
  if (!f) return;
  publish(ctx, name, K.declsOf(f), recs);
}

function noBoard(name) {
  const names = db.collection('boards').get().docs.map((x) => x.id);
  const near = C.nearest(String(name || ''), names);
  return 'no board ' + JSON.stringify(String(name || '')) + '.' + (near ? ' Did you mean ' + near + '?' : '') + ' Boards: ' + (names.join(', ') || 'none');
}
// the newest events' values at dotted paths (mm.zone): what types() cannot say, as it reads
// top-level fields only
function pathsSeen(f) {
  const out = {};
  f.types.forEach((t) => {
    const ps = t.uses.map((u) => u[0]).concat(t.decl ? t.decl.fields.map((x) => x[0]) : []).filter((k, i, a) => k.indexOf('.') > 0 && a.indexOf(k) === i);
    if (!ps.length) return;
    const recent = sql.all('SELECT data FROM events WHERE type = ? ORDER BY seq DESC LIMIT 200', t.type).map((r) => { try { return JSON.parse(r.data); } catch (e) { return null; } });
    const flat = recent.map((d) => { const o = {}; ps.forEach((k) => { const v = atPath(d, k); if (v !== undefined) o[k] = v; }); return o; });
    out[t.type] = C.inferFields(flat);
  });
  return out;
}
// a board's contract, null when there is no such board. given: facts the caller computed from the
// board (a verb, the page: fresh, with their rights); else the facts saved with the board
function boardContract(ctx, name, endpoints, given) {
  const snap = C.NAME.test(String(name || '')) ? db.doc('boards/' + name).get() : null;
  if (!snap || !snap.exists) return null;
  const d = snap.data() || {};
  const f = K.cleanFacts(given) || boardFacts(d);
  if (!f) return { missing: true };
  const records = {};
  f.types.forEach((t) => { const r = typeDoc(t.type); if (r) records[t.type] = r; });
  return K.contract(f, {
    store: (ctx.store && ctx.store.id) || '<store>',
    board: { name: d.name || name, version: snap.version, by: d.by || null, at: d.at || null },
    records, observed: types(ctx, {}), paths: pathsSeen(f), handlers: handlerList(), endpoints: endpoints || [],
  });
}
const NO_FACTS = ' was saved without its facts (by a client from before board contracts, or by hand): save it again (slop tap <store> board save, or Save in the page), or read slop tap <store> board contract NAME, which computes them';

/* ---------- handlers ---------- */
const compiled = {};   // name → {key, h}: lives as long as this actor runtime
function compiledFor(spec) {
  const key = canon(spec);
  const c = compiled[spec.name + '@' + (spec.version || 1)];
  if (c && c.key === key) return c.h;
  const h = C.compileHandler(spec);
  compiled[spec.name + '@' + (spec.version || 1)] = { key, h };
  return h;
}
function hdoc(name) { const s = db.doc('handlers/' + name).get(); return s.exists ? s.data() : null; }
function hset(name, d) { d.updated = Date.now(); db.doc('handlers/' + name).set(d); }
function typeFilter(on, args) {
  const exact = on.filter((t) => !/[*?]/.test(t)), globs = on.filter((t) => /[*?]/.test(t));
  const parts = [];
  if (exact.length) { parts.push('type IN (' + exact.map(() => '?').join(', ') + ')'); args.push(...exact); }
  globs.forEach((g) => { parts.push('type GLOB ?'); args.push(g); });
  return '(' + parts.join(' OR ') + ')';
}
function eventsAfter(on, cursor, limit) {
  const args = [cursor];
  const w = typeFilter(on, args);
  args.push(limit);
  return sql.all('SELECT seq, ts, run, source, type, data FROM events WHERE seq > ? AND ' + w + ' ORDER BY seq LIMIT ?', ...args)
    .map((r) => { try { r.data = JSON.parse(r.data); } catch (e) { r.data = {}; } return r; });
}
// run one chunk of a handler into `view`; returns {n, last, more, changed}
function chunk(spec, view, cursor, live) {
  const h = compiledFor(spec);
  const evs = eventsAfter(h.spec.on, cursor, CHUNK);
  const cache = new Map(), dirty = new Map(), emits = [];
  const io = {
    get(v, k) {
      const id = v + '\u0000' + k;
      if (cache.has(id)) return cache.get(id);
      const r = sql.one('SELECT data FROM derived WHERE view = ? AND key = ?', v, k);
      const val = r ? JSON.parse(r.data) : undefined;
      cache.set(id, val);
      return val;
    },
    put(v, k, data, e) { const id = v + '\u0000' + k; cache.set(id, data); dirty.set(id, { v, k, data, e }); },
    emit(type, data, e, src) { if (live) emits.push({ type, data, e, src }); },
    log() {},
  };
  C.runHandler(h, evs, io, view);                         // throws with err.seq on a bad event
  dirty.forEach((d) => {
    if (d.data === null) sql.run('DELETE FROM derived WHERE view = ? AND key = ?', d.v, d.k);
    else sql.run('INSERT INTO derived(view, key, data, seq, ts, run) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(view, key) DO UPDATE SET data = excluded.data, seq = excluded.seq, ts = excluded.ts, run = excluded.run',
      d.v, d.k, JSON.stringify(d.data), d.e.seq, d.e.ts, d.e.run);
  });
  emits.forEach((m) => sql.run('INSERT INTO events(ts, run, source, type, data) VALUES (?, ?, ?, ?, ?)', m.e.ts, m.e.run, m.src, m.type, JSON.stringify(m.data)));
  if (spec.retain && dirty.size) {
    const ms = C.dur(spec.retain), newest = evs.length ? evs[evs.length - 1].ts : 0;
    viewsOf(spec.name, view).forEach((v) => sql.run('DELETE FROM derived WHERE view = ? AND ts < ?', v, newest - ms));
  }
  const last = evs.length ? evs[evs.length - 1].seq : cursor;
  const types = {}; emits.forEach((m) => { types[m.type] = (types[m.type] || 0) + 1; });
  return { n: evs.length, last: Math.max(last, evs.length < CHUNK ? head() : last), more: evs.length === CHUNK, changed: dirty.size, emitted: emits.length, types };
}
// the views a run into `view` writes: name and name.<part>, with view's @tag (or none)
function viewsOf(name, view) {
  const tag = view.slice(name.length);
  return sql.all('SELECT DISTINCT view FROM derived WHERE view = ? OR view GLOB ?', name + tag, name + '.*' + tag)
    .map((r) => r.view).filter((v) => tag ? v.slice(-tag.length) === tag : v.indexOf('@') < 0);
}
function fail(name, d, err) {
  d.error = { seq: err && err.seq || null, type: err && err.type || null, message: String(err && err.message || err).slice(0, 500), at: Date.now() };
  return d;
}
// the live pass, after each ingest commit (and after a swap)
let liveHead = -1;   // the head the last live pass reached, in this runtime
function runLive(ctx) {
  const h0 = head();
  if (h0 === liveHead) return;   // a reactor turn delivers every commit; one pass is enough
  const views = {}, types = {};
  let budget = 6, again = false;
  for (const s of db.collection('handlers').get().docs) {
    const d = s.data();
    if (!d || d.state !== 'live' || d.error) continue;
    const c0 = d.cursor || 0;
    try {
      let r;
      do {
        r = chunk(d.spec, d.spec.name, d.cursor || 0, true);
        d.cursor = r.last; d.processed = (d.processed || 0) + r.n;
        if (r.changed) views[d.spec.name] = (views[d.spec.name] || 0) + r.changed;
        if (r.emitted) { again = true; Object.keys(r.types || {}).forEach((t) => { types[t] = (types[t] || 0) + r.types[t]; }); }
      } while (r.more && --budget > 0);
      if (r.more) again = true;
    } catch (err) { fail(d.spec.name, d, err); }
    if (d.cursor !== c0 || d.error) hset(d.spec.name, d);
  }
  liveHead = again ? -1 : head();
  if (again) alarm.at(ctx.now, 'live', {});
  // events a handler emitted are events like any other: pages rerun what reads their types
  const tick = {};
  if (Object.keys(views).length) tick.views = views;
  if (Object.keys(types).length) tick.types = fitTypes(types);
  if (Object.keys(tick).length) room.emit('tick', Object.assign({ seq: head() }, tick));
}
// one chunk of a build (install or rebuild); swaps the rows in when it reaches the head
function runBuilds(ctx) {
  let more = false;
  for (const s of db.collection('handlers').get().docs) {
    const d = s.data();
    if (d && d.build && !d.build.error && runBuild(ctx, d)) more = true;
  }
  if (more) alarm.at(ctx.now, 'build', {});
}
function runBuild(ctx, d) {
  const name = d.spec.name, b = d.build, view = name + '@' + b.tag;
  try {
    const r = chunk(b.spec, view, b.cursor || 0, false);
    b.cursor = r.last; b.processed = (b.processed || 0) + r.n; b.head = head();
    if (r.more) { hset(name, d); room.emit('tick', { seq: b.head, handlers: { [name]: 'building' } }); return true; }
    // caught up: replace the old rows with the new ones, in this turn
    viewsOf(name, name).forEach((v) => sql.run('DELETE FROM derived WHERE view = ?', v));
    viewsOf(name, view).forEach((v) => sql.run('UPDATE derived SET view = ? WHERE view = ?', v.slice(0, v.length - b.tag.length - 1), v));
    d.spec = b.spec; d.version = b.spec.version; d.cursor = b.cursor; d.state = 'live'; d.error = null;
    d.processed = b.processed; d.build = null; d.swapped = Date.now();
    hset(name, d);
    liveHead = -1;
    room.emit('tick', { seq: head(), views: { [name]: 1 }, handlers: { [name]: 'live' } });
  } catch (err) { b.error = fail(name, {}, err).error; hset(name, d); }
  return false;
}
function dryRun(h, ctx) {
  const args = [], w = typeFilter(h.spec.on, args);
  const evs = sql.all('SELECT seq, ts, run, source, type, data FROM (SELECT * FROM events WHERE ' + w + ' ORDER BY seq DESC LIMIT 500) ORDER BY seq', ...args)
    .map((r) => { try { r.data = JSON.parse(r.data); } catch (e) { r.data = {}; } return r; });
  const st = new Map(); let emitted = 0;
  const io = { get: (v, k) => st.get(v + '\u0000' + k), put: (v, k, d) => st.set(v + '\u0000' + k, d), emit: () => { emitted++; }, log() {} };
  const n = C.runHandler(h, evs, io, h.spec.name);
  return { events: evs.length, applied: n, keys: [...st.keys()].filter((k) => k.indexOf(h.spec.name + '\u0000') === 0).length, emitted };
}
// specs come back from storage with their keys sorted (they pass through Go): compare canonically
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined && v[k] !== null).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
function sameSpec(a, b) { return canon(Object.assign({}, a, { doc: null })) === canon(Object.assign({}, b, { doc: null })); }
function install(ctx, a) {
  let h;
  try { h = C.compileHandler(a && a.spec); } catch (e) { ctx.fail('invalid_argument', 'install failed: ' + e.message); }
  const spec = h.spec, name = spec.name;
  let dry;
  try { dry = dryRun(h, ctx); }
  catch (e) {
    const free = /(\w+) is not defined/.exec(String(e.message));
    ctx.fail('invalid_argument', 'install failed: ' + (e.seq ? 'at seq ' + e.seq + ' (' + e.type + '): ' : '') + e.message +
      (free ? '. Handlers run in the actor, so their lambdas cannot see the page\'s variables. Pass values with .const({ ' + free[1] + ': … }) and read c.const.' + free[1] + '.' : ''));
  }
  const d = hdoc(name);
  const hd = head();
  if (d && d.spec && sameSpec(d.spec, spec) && !(a && a.rebuild)) return { name, version: spec.version, unchanged: true, state: d.state, dryRun: dry };
  if (d && d.spec && d.spec.version === spec.version && !sameSpec(d.spec, spec) && !(a && (a.keep || a.rebuild))) {
    ctx.fail('failed_precondition', name + ' v' + spec.version + ' is installed with other code; its rows were made by that code. Bump .version(' + (spec.version + 1) + ') to rebuild, or .install({ keep: true }) to continue the old rows with the new code.');
  }
  if (d && a && a.keep) { d.spec = spec; d.error = null; hset(name, d); return { name, version: spec.version, kept: true, dryRun: dry }; }
  const tag = String(spec.version) + (a && a.rebuild ? 'r' + (ctx.now % 100000) : '');
  const nd = d || { state: 'building', cursor: 0, processed: 0, created: ctx.now };
  nd.build = { spec, tag, cursor: 0, head: hd, processed: 0, started: ctx.now };
  if (!d) nd.spec = spec;
  nd.doc = spec.doc || nd.doc || null;
  hset(name, nd);
  alarm.at(ctx.now, 'build', {});
  return { name, version: spec.version, building: true, of: hd, live: d ? d.state === 'live' : false, dryRun: dry };
}
function handlerList() {
  return db.collection('handlers').get().docs.map((s) => {
    const d = s.data();
    const rows = sql.one('SELECT count(*) AS n FROM derived WHERE view = ?', d.spec.name).n;
    return { name: d.spec.name, version: d.version || d.spec.version, state: d.build ? (d.state === 'live' ? 'live, rebuilding' : 'building') : d.state, kind: d.spec.kind, on: d.spec.on,
      cursor: d.cursor || 0, lag: Math.max(0, head() - (d.cursor || 0)), processed: d.processed || 0, rows, error: d.error || null,
      build: d.build ? { version: d.build.spec.version, cursor: d.build.cursor, head: d.build.head, error: d.build.error || null } : null, doc: d.doc || d.spec.doc || null, spec: d.spec };
  });
}

/* ---------- the live simulator: demo telemetry, one slice a second ---------- */
function simTick(ctx) {
  let more = false;
  for (const s of db.collection('sim').get().docs) {
    const d = s.data();
    if (!d || d.stopped) continue;
    const sc = SC.scenarios[d.scenario];
    const t1 = Math.min(ctx.now, d.until);
    if (sc && t1 > d.last) {
      d.tick = (d.tick || 0) + 1;
      const evs = sc.step(SC.rng(d.seed * 7919 + d.tick), d.last, t1, d.st, d.opts || {}).map((e) => ({ ts: e.ts, type: e.type, data: e.data, run: d.run || undefined }));
      if (evs.length) ingest(ctx, evs.slice(0, MAX_BATCH), 'sim');
      d.last = t1; d.n = (d.n || 0) + evs.length;
    }
    if (t1 >= d.until || (sc && sc.done && sc.done(d.st))) { d.stopped = ctx.now; }
    else more = true;
    db.doc('sim/' + d.scenario).set(d);
  }
  if (more) alarm.at(ctx.now + 1000, 'sim', {});
}

defineActor({
  // once per app version: boards saved before this version (or before the reactor existed)
  setup(ctx) {
    const recs = typeRecords();
    db.collection('boards').get().docs.forEach((x) => {
      try { const f = boardFacts(x.data()); if (f) publish(ctx, x.id, K.declsOf(f), recs); } catch (e) { console.log('publish ' + x.id + ': ' + e.message); }
    });
  },
  actions: {
    push: { requires: 'interact', run(ctx, a) { return ingest(ctx, [{ type: a && a.type, data: a && a.data, run: a && a.run, ts: a && a.ts }], a && a.source || 'cli'); } },
    batch: { requires: 'interact', run(ctx, a) { return ingest(ctx, Array.isArray(a) ? a : a && a.events, a && a.source || 'cli'); } },
    query: { requires: 'view', run(ctx, a) { return { rows: readOnly(ctx, a && a.sql, a && a.args) }; } },
    // a board's queries in one turn: [{sql, args}] → [{rows} | {error}]
    queryMany: { requires: 'view', run(ctx, a) {
      const qs = (a && a.queries) || [];
      if (qs.length > 40) ctx.fail('invalid_argument', 'at most 40 queries at once');
      return qs.map((q) => { try { return { rows: readOnlyRows(q.sql, q.args) }; } catch (e) { return { error: String(e.message || e) }; } });
    } },
    // what the page shows beside a board: head, runs, handlers, types (types only when asked)
    state: { requires: 'view', run(ctx, a) { return { head: { seq: head(), run: openRun() }, runs: runs(), handlers: handlerList(), types: a && a.types ? types(ctx, {}) : undefined }; } },
    types: { requires: 'view', run: (ctx, a) => types(ctx, a) },
    // a board's contract: what it reads, what each field means, how to send it (SLOP3-058)
    contract: { requires: 'view', run(ctx, a) {
      const c = boardContract(ctx, a && a.board, a && a.endpoints, a && a.facts);
      if (!c) ctx.fail('not_found', noBoard(a && a.board));
      if (c.missing) ctx.fail('failed_precondition', 'board ' + a.board + NO_FACTS);
      return a && a.format === 'md' ? { markdown: K.markdown(c) } : c;
    } },
    peek: { requires: 'view', run(ctx, a) {
      const n = Math.min(200, Math.max(1, Number(a && a.n) || 5));
      // run: SLOP3-057 (r2a/instrument-live: peek --run)
      const w = [], args = [];
      if (a && a.type) { w.push('type = ?'); args.push(String(a.type)); }
      if (a && a.run) { w.push('run = ?'); args.push(String(a.run)); }
      args.push(n);
      const rows = sql.all('SELECT seq, ts, run, source, type, data FROM events' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY seq DESC LIMIT ?', ...args);
      return rows.map((r) => { try { r.data = JSON.parse(r.data); } catch (e) { /* keep */ } return r; });
    } },
    tail: { requires: 'view', run(ctx, a) {
      const args = [Number(a && a.after) || 0]; let w = 'seq > ?';
      if (a && a.type) { w += ' AND ' + typeFilter([].concat(a.type), args); }
      if (a && a.run) { w += ' AND run = ?'; args.push(String(a.run)); }
      args.push(Math.min(1000, Number(a && a.n) || 50));
      return sql.all('SELECT seq, ts, run, source, type, data FROM events WHERE ' + w + ' ORDER BY seq LIMIT ?', ...args).map((r) => { try { r.data = JSON.parse(r.data); } catch (e) { /* keep */ } return r; });
    } },
    head: { requires: 'view', run: () => ({ seq: head(), run: openRun() }) },
    runs: { requires: 'view', run: () => runs() },
    runStart: { requires: 'interact', run(ctx, a) {
      const id = str(a && a.id, 80) || 'run-' + new Date(ctx.now).toISOString().slice(0, 19).replace(/[-:T]/g, '');
      if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(id)) ctx.fail('invalid_argument', 'a run id is a word like boot-17');
      sql.run('UPDATE runs SET ended = ? WHERE ended IS NULL AND id != ?', ctx.now, id);
      sql.run('INSERT INTO runs(id, title, started, meta) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET ended = NULL, title = excluded.title', id, str(a && a.title, 200) || id, ctx.now, JSON.stringify(a && a.meta || {}));
      room.emit('tick', { seq: head(), runs: 1 });
      return { id, open: true };
    } },
    runEnd: { requires: 'interact', run(ctx, a) {
      const id = str(a && a.id, 80) || openRun();
      if (!id) ctx.fail('not_found', 'no open run');
      sql.run('UPDATE runs SET ended = ? WHERE id = ?', ctx.now, id);
      room.emit('tick', { seq: head(), runs: 1 });
      return { id, ended: ctx.now };
    } },
    describe: { requires: 'interact', run(ctx, a) {
      const type = String(a && a.type || '');
      if (!C.TYPE.test(type)) ctx.fail('invalid_argument', 'describe(type, …): a type like mm.fault');
      const old = typeDoc(type) || {};
      const fields = Object.assign({}, old.fields || {}, a.fields || {});
      // the rest of the record stays: boards' declarations (types/TYPE.boards) are not describe's
      db.doc('types/' + type).set(Object.assign({}, old, { type, summary: a.summary !== undefined ? str(a.summary, 2000) : old.summary || '', fields, by: ctx.visitor.name || ctx.visitor.id, at: ctx.now }));
      return { type, summary: a.summary || old.summary || '', fields };
    } },
    handlerInstall: { requires: 'admin', run: (ctx, a) => install(ctx, a) },
    handlerRebuild: { requires: 'admin', run(ctx, a) { const d = hdoc(String(a && a.name)); if (!d) ctx.fail('not_found', 'no handler ' + (a && a.name)); return install(ctx, { spec: d.spec, rebuild: true }); } },
    handlerRemove: { requires: 'admin', run(ctx, a) {
      const name = String(a && a.name || ''); const d = hdoc(name); if (!d) ctx.fail('not_found', 'no handler ' + name);
      sql.run('DELETE FROM derived WHERE view = ? OR view GLOB ? OR view GLOB ?', name, name + '.*', name + '@*');
      db.doc('handlers/' + name).delete();
      room.emit('tick', { seq: head(), views: { [name]: 1 }, handlers: { [name]: 'removed' } });
      return { removed: name };
    } },
    handlerResume: { requires: 'admin', run(ctx, a) {
      const d = hdoc(String(a && a.name)); if (!d) ctx.fail('not_found', 'no handler ' + (a && a.name));
      d.error = null; if (d.build) d.build.error = null; hset(d.spec.name, d); liveHead = -1; runLive(ctx);
      if (d.build) alarm.at(ctx.now, 'build', {});
      return { resumed: d.spec.name };
    } },
    handlers: { requires: 'view', run: () => handlerList() },
    boardSave: { requires: 'interact', run(ctx, a) {
      const name = String(a && a.name || '');
      if (!C.NAME.test(name)) ctx.fail('invalid_argument', 'board names are lowercase words: kernel-boot');
      const old = db.doc('boards/' + name).get();
      const prev = old.exists ? old.data() : {};
      // facts: what the caller computed from the source (TapContract.facts); the actor does not
      // evaluate the source itself (SLOP3-058 review)
      db.doc('boards/' + name).set({ name, title: str(a.title, 200) || prev.title || name, source: String(a.source || ''), facts: K.cleanFacts(a.facts), overrides: a.keepOverrides && prev.overrides ? prev.overrides : [], group: str(a.group, 60) || prev.group || '', order: Number(a.order) || prev.order || 0, by: ctx.visitor.name || ctx.visitor.id, at: ctx.now });
      return { saved: name };
    } },
    boards: { requires: 'view', run: () => db.collection('boards').get().docs.map((s) => { const d = s.data(); return { name: d.name, title: d.title, group: d.group, overrides: (d.overrides || []).length, at: d.at }; }) },
    simStart: { requires: 'interact', run(ctx, a) {
      const name = String(a && a.scenario || '');
      if (!SC.scenarios[name]) ctx.fail('invalid_argument', 'no scenario ' + JSON.stringify(name) + '; scenarios: ' + Object.keys(SC.scenarios).join(', '));
      const secs = Math.max(1, Math.min(3600, Number(a.seconds) || 120));
      const d = { scenario: name, run: str(a.run, 80) || openRun() || null, seed: Number(a.seed) || (ctx.now % 100000), opts: a.opts || {}, st: {}, last: ctx.now, until: ctx.now + secs * 1000, started: ctx.now, n: 0 };
      db.doc('sim/' + name).set(d);
      alarm.at(ctx.now + 1000, 'sim', {});
      return { scenario: name, run: d.run, seconds: secs, until: d.until };
    } },
    simStop: { requires: 'interact', run(ctx, a) {
      const out = [];
      db.collection('sim').get().docs.forEach((s) => { const d = s.data(); if (!d.stopped && (!a || !a.scenario || a.scenario === d.scenario)) { d.stopped = ctx.now; db.doc('sim/' + d.scenario).set(d); out.push(d.scenario); } });
      return { stopped: out };
    } },
    sims: { requires: 'view', run: () => db.collection('sim').get().docs.map((s) => { const d = s.data(); return { scenario: d.scenario, run: d.run, events: d.n, running: !d.stopped, until: d.until }; }) },
    reset: { requires: 'admin', run(ctx, a) {
      if (!a || a.confirm !== 'reset') ctx.fail('invalid_argument', 'reset deletes every event and derived row; pass {confirm: "reset"}');
      const n = head();
      sql.run('DELETE FROM events'); sql.run('DELETE FROM derived'); sql.run('DELETE FROM runs');
      db.collection('handlers').get().docs.forEach((s) => { const d = s.data(); d.cursor = 0; d.processed = 0; d.error = null; d.build = null; d.state = 'live'; hset(d.spec.name, d); });
      room.emit('tick', { seq: 0, reset: true });
      return { deleted: n };
    } },
  },
  http: {
    // NDJSON (one event per line) or a JSON array; the CLI's token as a bearer
    'POST /api/events': { level: 'interact', run(ctx, req) {
      const body = String(req.body || '').trim();
      let items;
      if (body.charAt(0) === '[') { try { items = JSON.parse(body); } catch (e) { return { status: 400, json: { error: 'invalid_argument', message: 'body is not JSON: ' + e.message } }; } }
      else items = body.split('\n').filter((l) => l.trim()).map((l, i) => { try { return JSON.parse(l); } catch (e) { return { _bad: i + 1 }; } });
      const bad = items.find((x) => x && x._bad);
      if (bad) return { status: 400, json: { error: 'invalid_argument', message: 'line ' + bad._bad + ' is not JSON' } };
      return { status: 201, json: ingest(ctx, items, 'http') };
    } },
    'GET /api/head': { level: 'view', run: () => ({ status: 200, json: { seq: head(), run: openRun() } }) },
    // the contract over HTTP: markdown (text/plain), or JSON with ?format=json or Accept: application/json
    'GET /api/boards/:name/contract': { level: 'view', run(ctx, req) {
      const base = String(req.base || '').replace(/\/$/, '');
      const c = boardContract(ctx, req.params.name, [{ url: base + '/api/events', method: 'POST', allowed: 'yes', auth: 'Authorization: Bearer <a slop token> (on the host you read this from)' }]);
      if (!c) return { status: 404, text: noBoard(req.params.name) + '\n' };
      if (c.missing) return { status: 409, text: 'board ' + req.params.name + NO_FACTS + '\n' };
      const json = (req.query && req.query.format === 'json') || /application\/json/.test((req.headers && req.headers.accept) || '');
      return json ? { status: 200, json: c } : { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' }, text: K.markdown(c) };
    } },
  },
  alarms: {
    build(ctx) { runBuilds(ctx); },
    live(ctx) { runLive(ctx); },
    sim(ctx) { simTick(ctx); },
  },
  on: {
    'table:events'(ctx) { runLive(ctx); },
    // a board's declared event types follow the board (SLOP3-058)
    'doc:boards/*'(ctx, commit) {
      (commit.changes || []).forEach((ch) => {
        if (ch.kind !== 'doc' || ch.key.indexOf('boards/') !== 0) return;
        try { publishBoard(ctx, ch.key.slice('boards/'.length), ch.op === 'delete'); } catch (e) { console.log('publish ' + ch.key + ': ' + e.message); }
      });
    },
  },
});
