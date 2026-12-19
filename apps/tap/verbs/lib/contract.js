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

  // contract(ir, state): state = { store, board: {name, version, by, at}, records: {type: the
  // store's types/TYPE}, observed: the actor's types(), handlers: handlerList(), endpoints,
  // warnings: build warnings }
  function contract(ir, state) {
    state = state || {};
    const store = state.store || '<store>';
    const records = state.records || {}, observed = state.observed || {};
    const meta = state.board || {};
    const qs = Object.keys(ir.queries || {}).map((k) => ir.queries[k]);

    // panels: nodes that run a query, in the board's order
    const panelReads = {};
    qs.forEach((q) => (q.nodes || []).forEach((ref) => {
      const p = panelReads[panelOf(ref)] = panelReads[panelOf(ref)] || [];
      ((q.reads || {}).types || []).concat(((q.reads || {}).views || []).map((v) => 'view ' + v)).forEach((t) => { if (p.indexOf(t) < 0) p.push(t); });
    }));
    const panels = (ir.order || Object.keys(ir.nodes || {})).filter((id) => panelReads[id]).map((id) => {
      const n = ir.nodes[id], a = n.attrs || {};
      const d = firstDoc(n.docs);
      return { id, kind: n.kind, title: n.title || (typeof a.label === 'string' ? a.label : ''), doc: d.doc ? d.doc.summary : d.computed ? '(computed in the page)' : '', reads: panelReads[id] };
    });

    // the types the board reads, in order, then those it declares and does not read
    const order = [];
    qs.forEach((q) => ((q.spec || {}).source === 'events' ? ((q.reads || {}).types || []) : []).forEach((t) => { if (order.indexOf(t) < 0) order.push(t); }));
    Object.keys(ir.types || {}).forEach((t) => { if (order.indexOf(t) < 0) order.push(t); });

    const warnings = (state.warnings || []).slice();
    const warn = (w) => { if (warnings.indexOf(w) < 0) warnings.push(w); };
    let runsRequired = false;
    const types = order.map((t) => {
      if (/[*?]/.test(t)) return { type: t, glob: true, panels: panels.filter((p) => p.reads.indexOf(t) >= 0).map((p) => p.id) };
      // the store's record, with this board's declaration as the source says now
      const rec = Object.assign({ type: t }, records[t] || {});
      if (ir.types && ir.types[t]) rec.boards = Object.assign({}, rec.boards || {}, { [ir.board || meta.name]: ir.types[t] });
      const decl = records[t] || (ir.types && ir.types[t]) ? C.typeDecl(rec) : null;
      const obs = observed[t] || null;
      const seenOf = (k) => { const f = obs && obs.fields && obs.fields[k]; return f && f.n > 0 && f.type ? f : null; };
      // how the board's queries use each field
      const use = {};
      qs.forEach((q) => {
        const sp = q.spec || {};
        if (sp.source !== 'events' || (sp.types || []).indexOf(t) < 0) return;
        const u = C.fieldUse(sp), ps = (q.nodes || []).map(panelOf).filter((p, i, a) => a.indexOf(p) === i);
        Object.keys(u).forEach((k) => {
          const e = use[k] = use[k] || { kinds: [], used: [] };
          u[k].kinds.forEach((x) => { if (e.kinds.indexOf(x) < 0) e.kinds.push(x); });
          ps.forEach((p) => u[k].uses.forEach((x) => { if (!e.used.some((o) => o.panel === p && o.use === x)) e.used.push({ panel: p, use: x }); }));
        });
      });
      const schema = !!(decl && decl.schema);
      const names = Object.keys(decl ? decl.fields : {});
      Object.keys(use).forEach((k) => { if (names.indexOf(k) < 0) names.push(k); });
      const fields = names.map((k) => {
        const f = decl && decl.fields[k] ? decl.fields[k] : null;
        const byBoard = !!(f && f.by.some((x) => x.indexOf('board:') === 0));
        const dk = schema && byBoard && f.type !== 'any' ? f.type : null;
        const uk = use[k] && use[k].kinds.length ? use[k].kinds[0] : null;
        const s = seenOf(k);
        const kind = dk || uk || (s && s.type) || 'any';
        const o = { name: k, kind, kindFrom: dk ? 'declared' : uk ? 'use' : s ? 'seen' : null };
        if (f) ['unit', 'doc', 'example', 'values', 'required'].forEach((p) => { if (f[p] !== undefined) o[p] = f[p]; });
        o.used = use[k] ? use[k].used : [];
        o.seen = s ? { kind: s.type, example: s.example } : null;
        o.status = schema && !byBoard && use[k] ? 'not declared' : !s ? 'not seen' : !seenAgrees(kind, s.type) ? 'kind differs' : 'ok';
        return o;
      });
      const alsoSeen = obs && obs.fields ? Object.keys(obs.fields).filter((k) => seenOf(k) && names.indexOf(k) < 0).sort() : [];
      if (decl) decl.conflicts.forEach((c) => warn(t + ': boards disagree: ' + c));
      // required by the declaration, or selected: a query reading the type picks a run
      const run = decl && decl.run === 'required' ? 'required' : qs.some((q) => q.spec && q.spec.source === 'events' && (q.spec.types || []).indexOf(t) >= 0 && q.spec.run !== undefined && q.spec.run !== null) ? 'selected' : decl ? decl.run : 'optional';
      if (run === 'required') runsRequired = true;
      return {
        type: t, summary: decl ? decl.summary : '', body: decl ? decl.body : '', declared: schema, declaredBy: decl ? decl.declaredBy : [], run,
        seen: obs && obs.n ? { n: obs.n, rate: obs.rate, last: obs.last } : null,
        fields, alsoSeen, panels: panels.filter((p) => p.reads.indexOf(t) >= 0).map((p) => p.id),
      };
    });
    const selectsRuns = qs.some((q) => q.spec && q.spec.run !== undefined && q.spec.run !== null);

    // the handlers' views the board reads
    const views = [];
    qs.forEach((q) => ((q.reads || {}).views || []).forEach((v) => {
      if (views.some((x) => x.view === v)) return;
      const h = (state.handlers || []).find((x) => x.name === v);
      views.push({ view: v, handler: h ? h.name : null, on: h ? [].concat(h.on || []) : [], doc: h && h.doc ? String(h.doc) : '', panels: panels.filter((p) => p.reads.indexOf('view ' + v) >= 0).map((p) => p.id) });
    }));

    const runs = runsRequired ? 'required' : selectsRuns ? 'selected' : 'optional';
    const d = firstDoc(ir.docs);
    const c = {
      board: ir.board || meta.name, title: ir.title || '', store, version: meta.version || null, by: meta.by || null, at: meta.at || null,
      doc: d.doc, docComputed: d.computed,
      params: (ir.params || []).map((p) => ({ name: p.name, kind: p.kind, default: plain(p.default) })),
      runs, types, views, panels,
      send: { endpoints: state.endpoints || [], examples: [], push: [], batch: 'slop tap ' + store + ' batch < events.ndjson' },
      check: 'slop tap ' + store + ' board check ' + (ir.board || meta.name) + ' --data',
      warnings,
    };
    types.filter((t) => !t.glob).forEach((t) => {
      const data = {};
      t.fields.forEach((f) => {
        let v = coerce(f.example, f.kind);
        if (v === undefined && f.seen) v = coerce(f.seen.example, f.kind);
        data[f.name] = v === undefined ? '<' + f.name + '>' : v;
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
    const lossy = keys.some((k) => { const v = data[k]; return (typeof v === 'string' && /^(-?(0|[1-9]\d*)(\.\d+)?|true|false|null)$/.test(v)) || (v && typeof v === 'object'); });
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
        if (f.status === 'kind differs') notes.push('⚠ ' + f.name + ': kind differs: declared ' + f.kind + ', events carry ' + f.seen.kind + (f.seen.example !== undefined ? ' (e.g. ' + JSON.stringify(f.seen.example) + ')' : ''));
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

  return { contract, markdown, pushCommand, exampleLine, endpointRows, ROUTES };
});
