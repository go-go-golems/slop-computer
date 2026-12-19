/* A board's contract (SLOP3-058): what the board is for, which event types and fields it
   reads and how, what each field means, how to send them, and whether what arrived matches.
   One object, computed here from the board's IR and the store's state, and one markdown
   rendering of it, for the CLI (board contract), HTTP (GET /api/boards/:name/contract), the
   page (For agents, Copy) and the page agent (ws.contract).

   Hand-written parts come from the board's source (dash().doc, panel .doc, tap.type) and
   describe's notes; derived parts from the queries (C.fieldUse), the events (the actor's
   types()), the handlers and the mounts. No DOM, no I/O: callers pass the state in. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.TapContract = factory(root.TapCore);
})(this, function (C) {
  'use strict';

  const firstDoc = (docs) => {
    const ds = (docs || []).map(C.docOf);
    const o = ds.find((d) => d && typeof d === 'object' && (d.summary || d.body));
    return { doc: o ? { summary: o.summary || '', body: o.body || '' } : null, computed: !o && ds.some((d) => typeof d === 'function') };
  };
  const panelOf = (ref) => String(ref).split(':')[0];
  const plain = (v) => (v === undefined || v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : C.srcOf(v));

  // a value of a kind, from an example that may have arrived as another kind ('200' for an int)
  function coerce(v, kind) {
    if (v === undefined || v === null) return undefined;
    if ((kind === 'int' || kind === 'number') && typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (kind === 'boolean' && (v === 'true' || v === 'false')) return v === 'true';
    if (kind === 'string' && typeof v !== 'string' && typeof v !== 'object') return String(v);
    if (kind === 'int' && (typeof v !== 'number' || !Number.isInteger(v))) return undefined;
    if (kind === 'number' && typeof v !== 'number') return undefined;
    if (kind === 'boolean' && typeof v !== 'boolean') return undefined;
    if (kind === 'string' && typeof v !== 'string') return undefined;
    return v;
  }
  const seenAgrees = (kind, seen) => kind === 'any' || (seen !== 'mixed' && seen !== 'null' && C.kindsAgree(kind, seen));

  const uniq = (a) => a.filter((x, i) => a.indexOf(x) === i);
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

  /* ---------- facts: what a board reads, computed from its IR where the board is evaluated ---------- */
  // The actor never evaluates board source: boards/ is written at interact, and code the actor
  // runs, runs as the store (SLOP3-058 review). Whoever saves a board evaluates it in its own
  // runtime, with its own rights (the page, a verb), and stores these facts in the board's
  // document; the actor publishes declarations and serves contracts from them. JSON only, and
  // lists rather than objects where order matters (a document's keys come back sorted).
  function facts(ir, warnings) {
    const qs = Object.keys(ir.queries || {}).map((k) => ir.queries[k]);
    const panelsOf = (q) => uniq((q.nodes || []).map(panelOf));
    const panelReads = {};
    qs.forEach((q) => panelsOf(q).forEach((p) => {
      const r = panelReads[p] = panelReads[p] || [];
      ((q.reads || {}).types || []).concat(((q.reads || {}).views || []).map((v) => 'view ' + v)).forEach((t) => { if (r.indexOf(t) < 0) r.push(t); });
    }));
    const panels = (ir.order || Object.keys(ir.nodes || {})).filter((id) => panelReads[id]).map((id) => {
      const n = ir.nodes[id], a = n.attrs || {};
      const d = firstDoc(n.docs);
      return { id, kind: n.kind, title: n.title || (typeof a.label === 'string' ? a.label : ''), doc: d.doc ? d.doc.summary : d.computed ? '(computed in the page)' : '', reads: panelReads[id] };
    });
    const types = [], byT = {}, uses = {}, globs = [], views = [];
    const tp = (t) => byT[t] || (types.push(byT[t] = { type: t, decl: null, uses: [], panels: [], selects: false }), byT[t]);
    const addAll = (into, xs) => xs.forEach((x) => { if (into.indexOf(x) < 0) into.push(x); });
    qs.forEach((q) => {
      const sp = q.spec || {}, ps = panelsOf(q);
      if (sp.source === 'events') ((q.reads || {}).types || []).forEach((t) => {
        if (/[*?]/.test(t)) { let g = globs.find((x) => x.type === t); if (!g) globs.push(g = { type: t, panels: [] }); addAll(g.panels, ps); return; }
        const x = tp(t);
        addAll(x.panels, ps);
        if (sp.run !== undefined && sp.run !== null) x.selects = true;
        const u = C.fieldUse(sp), m = uses[t] = uses[t] || {};
        Object.keys(u).forEach((k) => {
          const e = m[k] = m[k] || { kinds: [], used: [] };
          addAll(e.kinds, u[k].kinds);
          ps.forEach((p) => u[k].uses.forEach((w) => { if (!e.used.some((o) => o.panel === p && o.use === w)) e.used.push({ panel: p, use: w }); }));
        });
      });
      ((q.reads || {}).views || []).forEach((v) => { let x = views.find((y) => y.view === v); if (!x) views.push(x = { view: v, panels: [] }); addAll(x.panels, ps); });
    });
    Object.keys(ir.types || {}).forEach((t) => {
      const d = ir.types[t];
      tp(t).decl = { summary: d.summary || '', body: d.body || '', run: d.run || 'optional', fields: Object.keys(d.fields || {}).map((k) => [k, d.fields[k]]) };
    });
    types.forEach((x) => { const m = uses[x.type] || {}; x.uses = Object.keys(m).map((k) => [k, m[k]]); });
    const d = firstDoc(ir.docs);
    return {
      v: 1, board: ir.board, title: ir.title || '', doc: d.doc, docComputed: d.computed,
      params: (ir.params || []).map((p) => ({ name: p.name, kind: p.kind, default: plain(p.default) })),
      selects: qs.some((q) => q.spec && q.spec.run !== undefined && q.spec.run !== null),
      panels, types, globs, views, warnings: uniq((warnings || []).map(String)),
    };
  }
  // facts as read from a board's document: anyone with interact may have written them, so keep
  // only the known shape, cut long strings and lists, and validate declarations as tap.type
  // does (a declaration that does not validate is dropped). null when they are not facts.
  function cleanFacts(f) {
    if (!isObj(f)) return null;
    try { if (JSON.stringify(f).length > 262144) return null; } catch (e) { return null; }
    const S = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
    const A = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
    const strs = (x, n, m) => A(x, n).filter((y) => typeof y === 'string').map((y) => y.slice(0, m));
    const val = (v) => (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : undefined);
    const out = {
      v: 1, board: S(f.board, 64), title: S(f.title, 200), docComputed: !!f.docComputed, selects: !!f.selects,
      doc: isObj(f.doc) ? { summary: S(f.doc.summary, 4000), body: S(f.doc.body, 40000) } : null,
      params: A(f.params, 50).filter(isObj).map((p) => ({ name: S(p.name, 64), kind: S(p.kind, 32), default: val(p.default) })),
      panels: A(f.panels, 300).filter(isObj).map((p) => ({ id: S(p.id, 64), kind: S(p.kind, 32), title: S(p.title, 200), doc: S(p.doc, 4000), reads: strs(p.reads, 50, 120) })),
      types: [],
      globs: A(f.globs, 50).filter(isObj).map((g) => ({ type: S(g.type, 120), panels: strs(g.panels, 300, 64) })),
      views: A(f.views, 50).filter(isObj).map((v) => ({ view: S(v.view, 120), panels: strs(v.panels, 300, 64) })),
      warnings: strs(f.warnings, 50, 600),
    };
    A(f.types, 200).forEach((t) => {
      if (!isObj(t) || !C.TYPE.test(String(t.type))) return;
      let decl = null;
      if (isObj(t.decl)) {
        try {
          const fs = {};
          A(t.decl.fields, 300).forEach((e) => { if (Array.isArray(e) && typeof e[0] === 'string') fs[e[0].slice(0, 200)] = e[1]; });
          const o = C.typeSpec(t.type, { summary: S(t.decl.summary, 4000), body: S(t.decl.body, 40000), run: t.decl.run || 'optional', fields: fs });
          decl = { summary: o.summary || '', body: o.body || '', run: o.run || 'optional', fields: Object.keys(o.fields || {}).map((k) => [k, o.fields[k]]) };
        } catch (e) { decl = null; }
      }
      out.types.push({
        type: t.type, decl, selects: !!t.selects, panels: strs(t.panels, 300, 64),
        uses: A(t.uses, 500).filter((e) => Array.isArray(e) && typeof e[0] === 'string').map((e) => [e[0].slice(0, 200), {
          kinds: strs(e[1] && e[1].kinds, 8, 16).filter((k) => C.KINDS.indexOf(k) >= 0),
          used: A(e[1] && e[1].used, 50).filter(isObj).map((x) => ({ panel: S(x.panel, 64), use: S(x.use, 120) })),
        }]),
      });
    });
    return out;
  }
  // a board's declarations as the store keeps them (types/TYPE.boards[board]), from its facts
  function declsOf(f) {
    const out = {};
    ((f && f.types) || []).forEach((t) => {
      if (!t.decl) return;
      const fields = {};
      t.decl.fields.forEach(([k, v]) => { fields[k] = v; });
      out[t.type] = { summary: t.decl.summary, body: t.decl.body, run: t.decl.run, fields };
    });
    return out;
  }

  // contract(facts | ir, state): state = { store, board: {name, version, by, at}, records: {type:
  // the store's types/TYPE}, observed: the actor's types(), paths: {type: {dotted path: seen}},
  // handlers: handlerList(), endpoints, warnings }
  function contract(src, state) {
    state = state || {};
    const f = src && src.queries ? facts(src, state.warnings) : src;
    if (!f || !Array.isArray(f.types)) throw new Error('contract: give a board\'s IR or its facts');
    const store = state.store || '<store>';
    const records = state.records || {}, observed = state.observed || {}, paths = state.paths || {};
    const meta = state.board || {};
    const name = f.board || meta.name;
    const warnings = uniq((f.warnings || []).concat(src && src.queries ? [] : (state.warnings || [])));
    const warn = (w) => { if (warnings.indexOf(w) < 0) warnings.push(w); };
    let runsRequired = false;

    const types = f.types.map((ft) => {
      const t = ft.type, own = ft.decl;
      // the store's record, with this board's declaration as its source says now
      const rec = Object.assign({ type: t }, records[t] || {});
      const boards = Object.assign({}, rec.boards || {});
      if (own) boards[name] = declsOf({ types: [ft] })[t]; else delete boards[name];
      rec.boards = boards;
      const decl = records[t] || own ? C.typeDecl(rec) : null;
      const obs = observed[t] || null, pth = paths[t] || {};
      const seenOf = (k) => { const x = (obs && obs.fields && obs.fields[k]) || pth[k]; return x && x.n > 0 && x.type ? x : null; };
      const use = {};
      ft.uses.forEach(([k, u]) => { use[k] = u; });
      const schema = !!(decl && decl.schema);
      const ownF = {};
      if (own) own.fields.forEach(([k, v]) => { ownF[k] = v; });
      // this board's declared order, then what other boards and describe declared, then what it reads
      const names = [];
      const add = (k) => { if (names.indexOf(k) < 0) names.push(k); };
      Object.keys(ownF).forEach(add);
      Object.keys(decl ? decl.fields : {}).forEach(add);
      Object.keys(use).forEach(add);
      // a field under one declared object or any: covered by it, its kind unknown
      const covered = (k) => { const ps = k.split('.'); for (let i = ps.length - 1; i > 0; i--) { const x = decl && decl.fields[ps.slice(0, i).join('.')]; if (x && (x.type === 'object' || x.type === 'any') && x.by.some((b) => b.indexOf('board:') === 0)) return true; } return false; };
      const note = (k) => { const n = records[t] && records[t].fields && records[t].fields[k]; return typeof n === 'string' ? n : n && typeof n.doc === 'string' ? n.doc : ''; };
      const fields = names.map((k) => {
        const fd = decl && decl.fields[k] ? decl.fields[k] : null;
        const byBoard = !!(fd && fd.by.some((x) => x.indexOf('board:') === 0));
        const dk = schema && byBoard && fd.type !== 'any' ? fd.type : null;
        const uk = use[k] && use[k].kinds.length ? use[k].kinds[0] : null;
        const s = seenOf(k);
        const kind = dk || uk || (s && s.type) || 'any';
        const kindFrom = dk ? 'declared' : uk ? 'use' : s ? 'seen' : null;
        const o = { name: k, kind, kindFrom };
        // this board's words first, then the store's (describe's note, other boards)
        const mine = ownF[k] || {};
        ['unit', 'doc', 'example', 'values', 'required'].forEach((p) => { const v = mine[p] !== undefined ? mine[p] : fd ? fd[p] : undefined; if (v !== undefined) o[p] = v; });
        const nt = note(k);
        if (nt && nt !== o.doc) { if (o.doc) o.note = nt; else o.doc = nt; }
        o.used = use[k] ? use[k].used : [];
        o.seen = s ? { kind: s.type, example: s.example } : null;
        o.status = schema && !byBoard && !covered(k) && use[k] ? 'not declared'
          : !s ? 'not seen'
          : kindFrom === 'seen' || seenAgrees(kind, s.type) ? 'ok' : 'kind differs';
        return o;
      });
      const alsoSeen = obs && obs.fields ? Object.keys(obs.fields).filter((k) => seenOf(k) && names.indexOf(k) < 0 && !names.some((n) => n.indexOf(k + '.') === 0)).sort() : [];
      if (decl) decl.conflicts.forEach((c) => warn(t + ': boards disagree: ' + c));
      const run = (own && own.run === 'required') || (decl && decl.run === 'required') ? 'required' : ft.selects ? 'selected' : 'optional';
      if (run === 'required') runsRequired = true;
      return {
        type: t, summary: (own && own.summary) || (decl ? decl.summary : ''), body: (own && own.body) || (decl ? decl.body : ''),
        declared: schema, declaredBy: decl ? decl.declaredBy : [], run,
        seen: obs && obs.n ? { n: obs.n, rate: obs.rate, last: obs.last } : null,
        fields, alsoSeen, panels: ft.panels,
      };
    });
    (f.globs || []).forEach((g) => types.push({ type: g.type, glob: true, panels: g.panels }));
    const views = (f.views || []).map((v) => {
      const h = (state.handlers || []).find((x) => x.name === v.view);
      return { view: v.view, handler: h ? h.name : null, on: h ? [].concat(h.on || []) : [], doc: h && h.doc ? (typeof h.doc === 'string' ? h.doc : h.doc.summary || '') : '', panels: v.panels };
    });
    // the store's other types: what else arrives, that this board does not read
    const others = Object.keys(observed).filter((t) => !types.some((x) => x.type === t || (x.glob && C.globRe(x.type).test(t))))
      .sort((a, b) => (observed[b].n || 0) - (observed[a].n || 0)).slice(0, 30)
      .map((t) => ({ type: t, n: observed[t].n || 0, summary: observed[t].summary || '' }));

    const runs = runsRequired ? 'required' : f.selects || types.some((t) => t.run === 'selected') ? 'selected' : 'optional';
    const c = {
      board: name, title: f.title || '', store, version: meta.version || null, by: meta.by || null, at: meta.at || null,
      doc: f.doc || null, docComputed: !!f.docComputed, params: f.params || [],
      runs, types, views, panels: f.panels || [], others,
      send: { endpoints: state.endpoints || [], examples: [], push: [], batch: 'slop tap ' + store + ' batch < events.ndjson' },
      check: 'slop tap ' + store + ' board check ' + name + ' --data',
      warnings,
    };
    types.filter((t) => !t.glob).forEach((t) => {
      const data = {};
      t.fields.filter((x) => !t.fields.some((y) => y.name.indexOf(x.name + '.') === 0)).forEach((x) => {
        let v = coerce(x.example, x.kind);
        if (v === undefined && x.seen) v = coerce(x.seen.example, x.kind);
        data[x.name] = v === undefined ? '<' + x.name + '>' : v;
      });
      const withRun = t.run === 'required' || t.run === 'selected';
      const ex = { type: t.type };
      if (withRun) ex.run = '<run>';
      ex.data = nest(data);
      c.send.examples.push(ex);
      c.send.push.push(pushCommand(store, t.type, data, withRun));
    });
    return c;
  }
  // dotted names nest, as --set mm.zone=Normal and e.data.mm.zone do
  function nest(flat) {
    const o = {};
    Object.keys(flat).forEach((k) => {
      const ks = k.split('.'); let cur = o;
      ks.slice(0, -1).forEach((x) => { cur = cur[x] = cur[x] && typeof cur[x] === 'object' ? cur[x] : {}; });
      cur[ks[ks.length - 1]] = flat[k];
    });
    return o;
  }
  // a shell word: as it is when it is plain (placeholders like <run> included), else quoted
  const SAFE = /^([\w\/:.,@%+=-]|<[\w.-]+>)*$/;
  const shq = (s) => (SAFE.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'");
  function pushCommand(store, type, data, run) {
    // --set turns plain decimals and true/false/null into JSON values; a string that looks like
    // one, or an object, goes in --data instead
    const keys = Object.keys(data);
    const lossy = keys.some((k) => { const v = data[k]; return (typeof v === 'string' && (/^(-?(0|[1-9]\d*)(\.\d+)?|true|false|null)$/.test(v) || /^\s*[[{]/.test(v))) || (v && typeof v === 'object'); });
    const head = 'slop tap ' + store + ' push ' + type + (run ? ' --run <run>' : '');
    if (lossy) return head + ' --data ' + shq(JSON.stringify(nest(data)));
    return head + keys.map((k) => ' --set ' + shq(k + '=' + String(data[k]))).join('');
  }

  /* ---------- markdown ---------- */
  // an example event as one JSON line: type, run, data, and data's fields in the table's order
  // (the actor's answer comes back through Go with its keys sorted)
  function exampleLine(ex, t) {
    const data = {}, src = ex.data || {};
    t.fields.forEach((f) => { const k = f.name.split('.')[0]; if (k in src && !(k in data)) data[k] = src[k]; });
    Object.keys(src).forEach((k) => { if (!(k in data)) data[k] = src[k]; });
    const o = { type: ex.type };
    if (ex.run !== undefined) o.run = ex.run;
    o.data = data;
    return JSON.stringify(o);
  }
  const cell = (s) => String(s === undefined || s === null ? '' : s).replace(/\|/g, '\\|').replace(/\n+/g, ' ');
  const ago = (ms) => { if (!ms) return ''; const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 90 ? s + 's ago' : s < 5400 ? Math.round(s / 60) + 'm ago' : s < 129600 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
  function markdown(c) {
    const L = [];
    L.push('# Board ' + c.board + (c.title && c.title !== c.board ? ' — ' + c.title : '') + ' (store ' + c.store + (c.version ? ', version ' + c.version : '') + ')');
    L.push('');
    if (c.doc) { L.push(c.doc.summary); if (c.doc.body) { L.push(''); L.push(c.doc.body); } L.push(''); }
    else if (c.docComputed) { L.push('(The board\'s description is computed in the page.)'); L.push(''); }
    L.push('This is the board\'s contract: the events it reads and how to send them. Read it whole before instrumenting; check with the command at the end.');
    L.push('');
    L.push('## What to send');
    L.push('');
    L.push('Each event is a JSON object {"type", "data", "run"?, "ts"?}; the fields below go in "data" (a dotted name nests: a.b is {"a": {"b": …}}).');
    L.push('');
    L.push('- From a shell: `slop tap ' + c.store + ' push TYPE --set field=value …` (one --set per field; plain numbers and true/false become JSON values), or NDJSON, one event per line: `… | slop tap ' + c.store + ' batch`.');
    const eps = (c.send.endpoints || []).filter((e) => e.method === 'POST' && e.allowed === 'yes');
    eps.forEach((e) => L.push('- Over HTTP: POST ' + e.url + ' with ' + e.auth + '; the body is NDJSON or a JSON array of events.'));
    if (!eps.length) L.push('- Over HTTP: `slop tap ' + c.store + ' endpoint` lists the URL per mount and whether it takes POST /api/events.');
    if (c.runs === 'required' || c.runs === 'selected') {
      L.push('- Runs: this board shows one run at a time' + (c.runs === 'required' ? ' (its types require a run)' : '') + '. Open one before sending: `slop tap ' + c.store + ' run start NAME` (and `run end` after), or give each event a run (--run NAME, or "run" in the JSON).');
    }
    L.push('');
    c.types.forEach((t) => {
      if (t.glob) { L.push('### ' + t.type); L.push(''); L.push('Panels ' + t.panels.join(', ') + ' read every event type matching ' + t.type + '.'); L.push(''); return; }
      const how = [];
      how.push(t.declared ? 'declared by ' + t.declaredBy.map((x) => x.replace(/^board:/, 'board ')).join(', ') : t.declaredBy.length ? 'described, not declared' : 'not declared');
      how.push(t.seen ? t.seen.n + ' seen' + (t.seen.last ? ', last ' + ago(t.seen.last) : '') : 'never seen');
      L.push('### ' + t.type + (t.summary ? ' — ' + t.summary : '') + ' (' + how.join('; ') + ')');
      L.push('');
      if (t.body) { L.push(t.body); L.push(''); }
      if (!t.declared) { L.push('(' + t.type + ' is not declared: kinds below come from how the board uses each field, or from the events seen.)'); L.push(''); }
      if (t.fields.length) {
        L.push('| field | kind | unit | meaning | read by | seen |');
        L.push('|---|---|---|---|---|---|');
        t.fields.forEach((f) => {
          const m = [f.doc || ''];
          if (f.note) m.push('note: ' + f.note);
          if (f.example !== undefined) m.push('e.g. ' + JSON.stringify(f.example));
          if (f.values) m.push('one of ' + f.values.map((v) => JSON.stringify(v)).join(', '));
          if (f.required) m.push('required');
          const by = f.used.map((u) => u.panel + ' (' + u.use + ')').join('; ');
          L.push('| ' + [f.name, f.kind, f.unit || '', m.filter(Boolean).join('; '), by || '—', f.seen ? f.seen.kind : '—'].map(cell).join(' | ') + ' |');
        });
        L.push('');
      } else { L.push('The board reads no fields of ' + t.type + ' (it counts events).'); L.push(''); }
      const notes = [];
      t.fields.forEach((f) => {
        if (f.status === 'kind differs') notes.push('⚠ ' + f.name + ': kind differs: ' + (f.kindFrom === 'declared' ? 'declared ' + f.kind : 'the board uses it as a ' + f.kind) + ', events carry ' + f.seen.kind + (f.seen.example !== undefined ? ' (e.g. ' + JSON.stringify(f.seen.example) + ')' : ''));
        else if (f.status === 'not declared') notes.push('⚠ ' + f.name + ': not declared: ' + f.used.map((u) => u.panel).join(', ') + ' read' + (f.used.length === 1 ? 's' : '') + ' it, but ' + t.type + ' does not declare it');
        else if (f.status === 'not seen' && t.seen) notes.push('⚠ ' + f.name + ': not in the recent events' + (f.used.length ? ' (read by ' + f.used.map((u) => u.panel).join(', ') + ')' : ''));
      });
      notes.forEach((n) => L.push(n));
      if (t.alsoSeen.length) L.push('Also in the events, not read by this board: ' + t.alsoSeen.join(', ') + '.');
      if (notes.length || t.alsoSeen.length) L.push('');
      const i = c.send.examples.findIndex((e) => e.type === t.type);
      if (i >= 0) {
        L.push('Example (values in <…> are yours to fill):');
        L.push('');
        L.push('    ' + c.send.push[i]);
        L.push('    ' + exampleLine(c.send.examples[i], t));
        L.push('');
      }
    });
    if (c.views.length) {
      L.push('## Views (computed by handlers)');
      L.push('');
      c.views.forEach((v) => L.push('- ' + v.view + ': ' + (v.handler ? 'handler ' + v.handler + ' reduces ' + (v.on.join(', ') || 'events') + (v.doc ? ' — ' + v.doc : '') : 'no handler named ' + v.view + ' is installed') + '; read by ' + v.panels.join(', ') + '.'));
      L.push('');
    }
    if (c.others && c.others.length) {
      L.push('## Other event types in the store (this board does not read them)');
      L.push('');
      L.push(c.others.map((o) => o.type + ' (' + o.n + (o.summary ? ': ' + o.summary : '') + ')').join(' · '));
      L.push('');
    }
    L.push('## Panels');
    L.push('');
    c.panels.forEach((p) => L.push('- ' + p.id + ' (' + p.kind + (p.title ? ', "' + p.title + '"' : '') + ')' + (p.doc ? ': ' + p.doc : '') + ' · reads ' + p.reads.join(', ')));
    L.push('');
    if (c.params.length) {
      L.push('## Params');
      L.push('');
      c.params.forEach((p) => L.push('- ' + p.name + ' (' + p.kind + (p.default !== undefined ? ', default ' + JSON.stringify(p.default) : '') + ')'));
      L.push('');
    }
    L.push('## Check');
    L.push('');
    L.push('After sending, see that every panel has data and every query runs: `' + c.check + '`. `slop tap ' + c.store + ' fields TYPE` shows the fields as they arrive.');
    L.push('');
    if (c.warnings.length) {
      L.push('## Warnings');
      L.push('');
      c.warnings.forEach((w) => L.push('⚠ ' + w));
      L.push('');
    }
    return L.join('\n');
  }

  /* ---------- endpoints: where a program sends events (the endpoint verb, board contract) ---------- */
  // the actor's routes a program may need; a mount's API policy lists the ones it serves
  const ROUTES = ['POST /api/events', 'GET /api/head', 'GET /api/boards/:name/contract'];
  function routeRe(g) { return new RegExp('^' + String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'); }
  function allows(routes, key) { return routes === null || routes === undefined || routes.some((r) => routeRe(r).test(key)); }
  // show: the board's show() (its apis: mounts with their policies); id: the store
  function endpointRows(show, id) {
  const rows = [];
  (show.apis || []).forEach((m) => {
    const prefix = m.prefix || "";
    ROUTES.forEach((key) => {
      const [method, path] = key.split(" ");
      const under = !prefix || path === prefix || path.indexOf(prefix.replace(/\/$/, "") + "/") === 0;
      const ok = under && allows(m.policy ? m.routes : null, key);
      rows.push({
        url: String(m.url).replace(/\/$/, "") + path,
        method,
        allowed: ok ? "yes" : "no",
        auth: (m.middleware || []).indexOf("apiToken") >= 0 ? "Authorization: Bearer <a slop token: SLOP_TOKEN, the file SLOP_TOKEN_FILE names, or slop login's>" : m.policy ? "per the mount's floors" : "a slop token as Authorization: Bearer, or a browser session",
        note: !m.policy ? "no API policy on this mount: every actor route is served" : ok ? (method === "POST" ? "NDJSON or a JSON array; at most " + Math.round((m.maxBodyBytes || 1048576) / 1048576) + " MiB per request" : /contract$/.test(path) ? "a board's contract, :name a board (markdown; ?format=json for JSON)" : "the newest seq and the open run") : "the mount's API does not allow " + key + (ROUTES.every((k) => !allows(m.routes, k)) ? "" : "; slop runs an actor only when its mounts allow all its routes: add it with slop mount set (slop app status " + id + ")"),
      });
    });
  });
  if (!rows.some((r) => r.method === "POST" && r.allowed === "yes")) {
    rows.push({ url: "", method: "", allowed: "no", auth: "", note: (rows.length ? "no mount of " + id + " takes POST /api/events" : id + " is not mounted") + ": pipe NDJSON to slop tap " + id + " batch instead, or ask an admin to mount it with --api '{\"prefix\":\"/api\",\"routes\":" + JSON.stringify(ROUTES) + ",\"middleware\":[{\"name\":\"apiToken\",\"config\":{\"required\":true}}]}'" });
  }
    return rows;
  }

  return { facts, cleanFacts, declsOf, contract, markdown, pushCommand, exampleLine, endpointRows, ROUTES };
});
