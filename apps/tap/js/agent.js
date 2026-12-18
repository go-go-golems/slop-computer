/* Tap's dashboard agent: use('agent') with one tool, run_js. The code it sends runs here,
   in the page, with ws (the workspace: types, rows, boards, handlers, plans) and the DSL in
   scope. Changes go through ws and follow the mode: Auto applies them at once, Ask collects
   them into a plan the person applies or discards, Read-only refuses them. A board change
   is an override kept beside the source (ws.bake folds them in). */
(function () {
  'use strict';
  const A = window.TapApp, C = window.TapCore, D = window.TapDSL, CAT = window.TapCatalog, R = window.TapRender;
  if (!A) return;
  const h = R.h, st = A.st;
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

  // trace: what happened, as data (tests and persona runs read it; the panel shows log)
  const ag = { cap: null, session: null, mode: localStorage.getItem('tap.agent.mode') || 'ask', log: [], trace: [], running: false, ctl: null, about: null, applied: [] };

  /* ---------- the workspace ---------- */
  let run = null;   // the run_js call in progress: { pending: [], plan: title|null }
  const note = (m) => { if (run && run.notes.indexOf(m) < 0) run.notes.push(m); };
  function mutate(label, apply, detail) {
    if (ag.mode === 'read') throw new Error('read-only mode: ' + label + ' was not done. Ask the person to switch to Ask or Auto.');
    if (ag.mode === 'ask' && run) { run.pending.push({ label, apply, plan: run.plan, detail: detail || [] }); return { planned: label, note: 'waits for the person: this tool call returns their decision in plan.status' }; }
    if (run) run.applied++;
    const p = Promise.resolve().then(apply).then((r) => { ag.applied.push(label); return r === undefined ? { applied: label } : r; });
    // a change the code did not await still finishes before the tool returns, and its error is reported
    if (run) { const tracked = p.catch((e) => { throw new Error(label + ': ' + e.message); }); tracked.catch(() => {}); run.inflight.push(tracked); }
    return p;
  }
  function boardDoc(name) { const d = st.boards[name]; if (!d) { const near = C.nearest(name, Object.keys(st.boards)); throw new Error('no board ' + JSON.stringify(name) + (near ? '. Did you mean "' + near + '"?' : '. Boards: ' + Object.keys(st.boards).join(', '))); } return d; }
  function check(name, source, overrides) {
    const ev = A.evaluate(source);
    ev.board.build({ overrides: overrides || [], runs: A.runIds(), params: A.paramsFor(name) });
    return ev.board;
  }
  async function writeBoard(name, patch) {
    const d = st.boards[name] || {};
    await st.db.doc('boards/' + name).set(Object.assign({}, d, patch, { name, at: Date.now() }));
  }
  // ops of one run_js call build on each other: each sees the ones before it, applied or planned
  const virt = {};
  function addOp(name, op, detail) {
    const d = boardDoc(name);
    const base = (run && run.virtual[name]) || virt[name] || d.overrides || [];
    const ops = base.concat([Object.assign({}, op, { by: 'agent', ts: Date.now() })]);
    check(name, d.source, ops);   // diagnostics now, before anything is written
    if (run) run.virtual[name] = ops; else virt[name] = ops;
    const label = name + ': ' + op.op + ' ' + (op.at || op.id || (op.src || '').slice(0, 60)) + (op.value !== undefined ? ' = ' + JSON.stringify(op.value) : '') + (op.after ? ' after ' + op.after : op.before ? ' before ' + op.before : '');
    return mutate(label, async () => { await writeBoard(name, { overrides: ops }); delete virt[name]; return { op: op.op, board: name, overrides: ops.length, check: 'ws.board(' + JSON.stringify(name) + ').show()' }; }, detail);
  }
  // what the person sees on the open board: params, and every panel's value, rows, emptiness, error
  function screenOf(name) {
    const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const panels = [...document.querySelectorAll('#board .panel[data-node]')].map((el) => {
      const rows = el.querySelectorAll('tbody tr').length, items = el.querySelectorAll('.tail li').length;
      const o = { id: el.dataset.node, title: txt(el.querySelector('.panel-title')) || undefined };
      if (el.querySelector('.stat-value')) o.shows = txt(el.querySelector('.stat-value')) + ' ' + txt(el.querySelector('.stat-label'));
      else if (rows) o.shows = rows + ' rows';
      else if (items) o.shows = items + ' events';
      else if (el.querySelector('svg')) o.shows = 'chart' + (el.querySelectorAll('.legend span').length ? ' (' + [...el.querySelectorAll('.legend span')].map(txt).join(', ') + ')' : '');
      if (el.querySelector('.empty')) o.shows = 'EMPTY: ' + txt(el.querySelector('.empty'));
      const er = txt(el.querySelector('.panel-err')), nt = txt(el.querySelector('.panel-note'));
      if (er) o.error = er;
      if (nt) o.note = nt;
      return o;
    });
    return { board: name, open: true, params: st.ir ? st.ir.values : {}, boardError: txt(document.querySelector('.board-err')) || undefined, warnings: txt(document.querySelector('#warnings')) || undefined, panels };
  }
  function describePlanBoard(src) {
    try { const b = check('new', src, []); const ir = b.build({ runs: A.runIds() }); return ['board ' + ir.board + ' "' + (ir.title || '') + '"'].concat(Object.values(ir.nodes).filter((n) => !/^(grid|row|stack|section|tabs)$/.test(n.kind)).map((n) => n.kind + (n.title ? ' "' + n.title + '"' : '') + (n.query ? ' ← ' + (ir.queries[n.query].src || '').slice(0, 110) : ''))); } catch (e) { return []; }
  }
  function pos(p) { p = p || {}; const o = {}; ['after', 'before', 'into'].forEach((k) => { if (p[k]) o[k] = String(p[k]); }); return o; }
  function boardHandle(name) {
    boardDoc(name);
    const self = {
      source: (text, opts) => {
        const d = boardDoc(name);
        if (text === undefined) return d.source;
        if (opts && opts.bake) {
          const a = check(name, d.source, d.overrides || []).build({ overrides: d.overrides || [], runs: A.runIds() });
          const b = check(name, text, []).build({ runs: A.runIds() });
          const df = a.diff(b);
          if (df.length) throw new Error('bake refused: the new source differs from source + ' + (d.overrides || []).length + ' overrides:\n' + C.yaml(df));
          return mutate(name + ': bake ' + (d.overrides || []).length + ' overrides into the source', () => writeBoard(name, { source: text, overrides: [] }));
        }
        const b = check(name, text, d.overrides || []);
        if (b.name !== name) throw new Error('the source registers dash(' + JSON.stringify(b.name) + '); this is board ' + name + '. Use ws.create(source) for a new board.');
        return mutate(name + ': new source (' + text.split('\n').length + ' lines)', () => writeBoard(name, { source: text, title: b.title, group: b.group || d.group }));
      },
      set: (path, value) => addOp(name, { op: 'set', at: String(path).replace(/\./g, '/'), value }),
      add: (node, p) => {
        const src = typeof node === 'string' ? node : node && node._isNode ? node.toSource() : null;
        if (!src) throw new Error('ws.board(…).add(node, {after}): a node built with ui.…, or its source as a string');
        return addOp(name, Object.assign({ op: 'add', src }, pos(p)), [src.slice(0, 220)]);
      },
      remove: (id) => addOp(name, { op: 'remove', id: String(id) }),
      move: (id, p) => addOp(name, Object.assign({ op: 'move', id: String(id) }, pos(p))),
      param: (p) => ({ value: (v) => { if (st.cur !== name) A.openBoard(name); A.setParam(p, v); return { param: p, value: v, note: "the person's view only; not saved to the board" }; } }),
      overrides: () => boardDoc(name).overrides || [],
      // what the person sees (opens the board if it is not open)
      show: async () => {
        if (st.cur !== name) { location.hash = '#/b/' + name; await new Promise((r) => setTimeout(r, 2500)); }
        await new Promise((r) => setTimeout(r, 600));
        return screenOf(name);
      },
      ir: () => check(name, boardDoc(name).source, boardDoc(name).overrides).build({ overrides: boardDoc(name).overrides || [], runs: A.runIds(), params: A.paramsFor(name) }).summary(),
      explain: (w) => check(name, boardDoc(name).source, boardDoc(name).overrides).build({ overrides: boardDoc(name).overrides || [], runs: A.runIds(), params: A.paramsFor(name) }).explain(typeof w === 'string' ? (st.extra.types[w] || /\./.test(w) ? { type: w } : { param: w }) : w),
      rows: (id) => { if (st.cur !== name || !st.render) throw new Error('open the board first: ws.open(' + JSON.stringify(name) + ')'); return st.render.rowsOf(id); },
      open: () => { location.hash = '#/b/' + name; return { opened: name }; },
    };
    return self;
  }
  const ws = {
    describe: (o) => {
      if (typeof o === 'string') {
        if (st.boards[o]) return { board: o, source: st.boards[o].source, overrides: st.boards[o].overrides || [], hint: 'ws.board(' + JSON.stringify(o) + ').show() for what it shows now' };
        const h = st.extra.handlers.find((x) => x.name === o); if (h) return ws.handler(o);
        if (st.extra.types[o]) return ws.types()[o];
        throw new Error('ws.describe(name): no board, handler or event type ' + JSON.stringify(o) + '. Boards: ' + Object.keys(st.boards).join(', ') + '; handlers: ' + st.extra.handlers.map((x) => x.name).join(', '));
      }
      return describe(o || {});
    },
    handler: (name) => {
      const h = st.extra.handlers.find((x) => x.name === name);
      if (!h) throw new Error('no handler ' + JSON.stringify(name) + '. Handlers: ' + st.extra.handlers.map((x) => x.name).join(', '));
      const sp = h.spec || {};
      return { name, version: h.version, state: h.state, rows: h.rows, lag: h.lag, error: h.error || undefined, on: sp.on, kind: sp.kind || 'reduce', key: sp.key, where: sp.where, reduce: sp.reduce, init: sp.init, const: sp.const, retain: sp.retain, spans: sp.spans, doc: sp.doc,
        change: 'reinstall with the same name: handler(' + JSON.stringify(name) + ')…version(' + ((h.version || 1) + 1) + ') replays the log into new rows; same version with other code needs { keep: true }' };
    },
    types: () => {
      const t = st.extra.types, out = {};
      Object.keys(t).sort((a, b) => t[b].n - t[a].n).forEach((k) => {
        out[k] = { n: t[k].n, rate: t[k].rate + '/s', summary: t[k].summary || undefined, fields: Object.keys(t[k].fields).sort().map((f) => { const x = t[k].fields[f]; return f + ':' + x.type + (x.min !== undefined ? ' ' + R.fmtNum(x.min) + '…' + R.fmtNum(x.max) : '') + (x.note ? ' (' + x.note + ')' : ''); }).join(', ') };
      });
      return out;
    },
    peek: async (type, n) => (await A.call('peek', { type, n: n || 3 })).map((e) => ({ seq: e.seq, at: R.clock(e.ts, true), run: e.run, data: e.data })),
    sql: async (q, args) => {
      if (q && q._isQuery) { note('ws.sql(query) ran ws.rows(query): ws.sql takes SQL text'); return ws.rows(q, args && !Array.isArray(args) ? args : undefined); }
      if (typeof q !== 'string') throw new Error('ws.sql(text, args): a SELECT as a string; for a query built with tap.events(…), use ws.rows(query, params)');
      return (await A.call('query', { sql: q, args: args || [] })).rows;
    },
    rows: async (q, params) => {
      if (q && q._isRuns) return ws.runs();
      if (!q || !q._isQuery) throw new Error('ws.rows(query, params): a query built with tap.events(…) or tap.derived(…); for runs, ws.runs(); for SQL text, ws.sql(text)');
      const P = Object.assign({}, st.ir ? st.ir.values : {}, params || {});
      let c;
      try { c = q.toSQL(P); } catch (e) { throw new Error(e.message + (/has no value/.test(e.message) ? '. Give it: ws.rows(query, { ' + (/param "(\w+)"/.exec(e.message) || [0, 'name'])[1] + ': … })' : '')); }
      const r = await A.call('query', { sql: c.sql, args: c.args });
      const sp = q.spec();
      if (r.rows.length === 2000 && !sp.limit && !sp.latest && !(sp.agg || sp.bucket || sp.groupBy || sp.count)) note('ws.rows: 2000 rows, the default limit: there may be more. Aggregate in SQL (.agg, .bucket, .having, .count) or pass .limit(n) (at most 10000)');
      return C.applyPost(sp, C.shapeRows(sp, r.rows), { params: P });
    },
    runs: () => st.extra.runs.slice(0, 20).map((r) => ({ id: r.id, n: r.n, started: R.clock(r.started), open: r.open || undefined })),
    boards: () => Object.keys(st.boards).map((k) => ({ name: k, title: st.boards[k].title, group: st.boards[k].group, overrides: (st.boards[k].overrides || []).length || undefined })),
    board: (name) => boardHandle(name || st.cur),
    create: (source) => {
      if (typeof source === 'function') { const t = source.toString(); const i = t.indexOf('{'), j = t.lastIndexOf('}'); source = /^\s*(async\s*)?\(?[^)]*\)?\s*=>\s*[^{]/.test(t) ? t.slice(t.indexOf('=>') + 2) : t.slice(i + 1, j); }
      if (typeof source !== 'string') throw new Error('ws.create(source): the board\'s source code as a string (a template literal `…`) or as () => { … }, ending in dash(name)….register(). A built dash(…) object cannot be saved: its source is what is stored.');
      const b = check('new', source, []);
      if (st.boards[b.name]) throw new Error('board ' + b.name + ' exists; change it with ws.board(' + JSON.stringify(b.name) + ').source(text) or .set/.add');
      return mutate('create board ' + b.name, async () => { await writeBoard(b.name, { source, title: b.title, group: b.group || 'agent', overrides: [], by: 'agent' }); location.hash = '#/b/' + b.name; return { created: b.name, check: 'ws.board(' + JSON.stringify(b.name) + ').show()' }; }, describePlanBoard(source));
    },
    open: (name) => { boardDoc(name); location.hash = '#/b/' + name; return { opened: name }; },
    install: (hb, opts) => {
      let spec;
      if (typeof hb === 'string') { const s = D.create(A.env({ install: (sp) => { spec = sp; return sp; } })); s.evaluate('return (' + hb.replace(/\.install\(\s*\)\s*;?\s*$/, '') + ').install();'); }
      else if (hb && hb._isHandler) spec = hb.spec();
      else throw new Error('ws.install(handler(name)…): a handler built with handler(…) or handler.spans(…), or its source');
      C.compileHandler(spec);
      const o = Object.assign({}, opts || {}); const wait = o.wait; delete o.wait;
      const cur = st.extra.handlers.find((x) => x.name === spec.name);
      const detail = ['on ' + [].concat(spec.on || []).join(' ') + (spec.key ? ', key ' + spec.key : ''), spec.const ? 'const ' + JSON.stringify(spec.const) : '', cur ? (cur.version === (spec.version || 1) ? (o.keep ? 'same version, keeps its rows' : 'same version') : 'v' + cur.version + ' → v' + (spec.version || 1) + ': replays the log into new rows') : 'new handler: replays the log'].filter(Boolean);
      return mutate('install handler ' + spec.name + ' v' + (spec.version || 1) + ' on ' + [].concat(spec.on || [spec.spans && spec.spans.start]).join(' '), async () => {
        const r = await A.call('handlerInstall', Object.assign({ spec }, o));
        if (wait && r.building) {
          for (let i = 0; i < 60; i++) { await new Promise((z) => setTimeout(z, 1000)); const hs = await A.call('handlers', {}); const h = hs.find((x) => x.name === spec.name); if (h && h.state === 'live' && h.version === (spec.version || 1)) { r.state = 'live'; r.rows = h.rows; break; } if (h && h.error) { r.error = h.error; break; } }
        }
        await A.refreshState(); return r;
      }, detail);
    },
    handlers: () => st.extra.handlers.map((x) => ({ name: x.name, v: x.version, state: x.state, on: x.on.join(' '), lag: x.lag, rows: x.rows, error: x.error ? x.error.message : undefined })),
    rebuild: (name) => mutate('rebuild handler ' + name, () => A.call('handlerRebuild', { name })),
    save: {
      query: (name, q) => {
        if (!/^[a-z][\w-]{0,40}$/.test(String(name))) throw new Error('ws.save.query(name, q): a name like slow-faults');
        if (!q || !q._isQuery || !q._spec.src) throw new Error('ws.save.query(name, q): a query built with tap.events(…)');
        return mutate('save query ' + name, () => st.db.doc('queries/' + name).set({ name, source: q._spec.src, doc: (q._spec.docs || []).filter((d) => typeof d !== 'function')[0] || null, by: 'agent', at: Date.now() }).then(() => ({ saved: 'queries/' + name, use: "tap.query('" + name + "')" })));
      },
      note: (title, text) => mutate('save note ' + title, () => st.db.doc('notes/' + String(title).toLowerCase().replace(/[^\w-]+/g, '-').slice(0, 40)).set({ title, text, by: 'agent', at: Date.now() })),
    },
    pin: async (q, title) => {
      const rows = await ws.rows(q);
      return mutate('pin ' + title + ' (' + rows.length + ' rows)', () => st.db.doc('pins/' + Date.now().toString(36)).set({ title, source: q._spec.src, rows: rows.slice(0, 200), at: Date.now(), by: 'agent' }));
    },
    plan: async (title, fn) => {
      if (!run) throw new Error('ws.plan runs inside run_js');
      const was = run.plan, a0 = run.applied; run.plan = String(title);
      try { await fn(); await Promise.allSettled(run.inflight); } finally { run.plan = was; }
      return ag.mode === 'ask' ? { plan: title, ops: run.pending.filter((p) => p.plan === title).length, status: 'waits for the person: this tool call returns their decision in plan.status' } : { plan: title, applied: run.applied - a0, mode: ag.mode };
    },
    undo: (name) => {
      name = name || st.cur;
      const d = boardDoc(name), ops = d.overrides || [];
      if (!ops.length) throw new Error(name + ' has no overrides to undo');
      return mutate(name + ': undo ' + ops[ops.length - 1].op + ' ' + (ops[ops.length - 1].at || ops[ops.length - 1].id || ''), () => writeBoard(name, { overrides: ops.slice(0, -1) }));
    },
    bake: (name) => { const d = boardDoc(name || st.cur); return { source: d.source, overrides: d.overrides || [], hint: 'write the new source with ws.board(name).source(text, { bake: true }); it is accepted only if it builds to the same IR' }; },
    examples: () => CAT.boards.map((b) => ({ name: b.name, summary: b.summary, installed: !!st.boards[b.name] || undefined })),
    example: (name) => { name = name && name.name || name; const b = CAT.find(name); if (!b) throw new Error('no example ' + JSON.stringify(name) + '. Examples: ' + CAT.boards.map((x) => x.name).join(', ')); return { name, source: b.source, handlers: (b.handlers || []).map((k) => CAT.handlers[k].source), feed: b.feed }; },
  };

  function describe(o) {
    const g = (st.scope || D.create(A.env())).grammar();
    const parts = [];
    if (o.grammar !== false) {
      parts.push('## Components (ui.*)\n' + Object.keys(g.components).map((k) => 'ui.' + k + ': ' + g.components[k].doc + '\n  methods: ' + g.components[k].methods.map((m) => '.' + m.split(':')[0]).join(' ')).join('\n') +
        '\nevery node: ' + g.common.map((m) => '.' + m.split(':')[0]).join(' '));
      parts.push('## Queries\n' + g.query.join('\n'));
      parts.push('## Params\nparam.' + g.params.join('\nparam.'));
      parts.push('## Fragments\n' + C.yaml(g.fragments));
    }
    if (o.types !== false) parts.push('## Event types now\n' + C.yaml(ws.types()));
    if (o.boards !== false) parts.push('## Boards\n' + C.yaml(ws.boards()) + '\n## Handlers\n' + C.yaml(ws.handlers()));
    if (o.board) {
      const d = st.boards[o.board];
      if (d) {
        parts.push('## The open board: ' + o.board + '\n```js\n' + d.source + '\n```' + ((d.overrides || []).length ? '\noverrides: ' + JSON.stringify(d.overrides) : ''));
        if (st.ir && st.ir.board === o.board) parts.push('params now: ' + JSON.stringify(st.ir.values) + '\nIR:\n' + st.ir.toYAML());
      }
    }
    return parts.join('\n\n');
  }

  const PROMPT = [
    'You are the dashboard builder inside Tap, a local telemetry workbench. A coding agent (the OG) instruments a Linux kernel under QEMU and pushes events (a type and any JSON) into Tap, each with a seq, ts (ms) and run (a boot). You help the person explore those events and build boards, queries and handlers.',
    'You act through one tool, run_js: an async function body that runs in the page with ws, tap, ui, param, x, dash, handler, fragment, lib and console in scope. return a value and it comes back as YAML, with console.log lines and notes (warnings from ws). Everything you need is in ws and below: do not inspect ws or the DOM to find methods; ws.describe(name) explains a board, handler or event type.',
    `ws (await every call that returns a promise):
- look: ws.types() → types with fields and notes · await ws.peek(type, n) · await ws.rows(query, params?) → rows (2000 unless .limit(n); count in SQL, not in JS) · await ws.sql('SELECT …', args?) on tables events(seq, ts, run, source, type, data JSON) and derived(view, key, data, seq, ts, run) · ws.runs() · ws.boards() · ws.handlers() · ws.handler(name) → its spec (on, key, reduce, const, version) · ws.describe(name)
- a board: const b = ws.board(name); await b.show() → what the person sees now: params and every panel's value, rows, EMPTY or error (check your work with it) · b.source() · b.ir() · b.explain('mm.fault' | 'threshold') · await b.set('lat.query.since', '5m') / ('p95.label', 'p95') / ('p95.attrs.warn', 300) · await b.add(ui.….id('new-id'), { after: 'lat' }) · await b.remove(id) · await b.move(id, { before | after | into: id }) · await b.param('run').value('boot-18') (the person's view, not saved) · ws.undo(name)
- a new board: await ws.create(\`…source…\`) with the source as a string (or a function () => { … }) that ends in dash('name')….register(); ws.examples() and ws.example(name).source to start from
- handlers: await ws.install(handler('name').on('type').key(e => …).reduce((s, e, c) => ({ … }), { init }).const({ k: 1 }).version(n), { wait: true }) → { state: 'live', rows }. Reinstalling a name with the same version and other code is refused: bump .version(n + 1) (replays the whole log into new rows; old emitted events stay) or pass { keep: true } (old rows continue with the new code). Lambdas run in the actor: no outside variables; pass them with .const and read c.const.k. c.emit(type, data) pushes an event.
- group changes: await ws.plan('title', async () => { … }) · ws.save.query(name, q) · ws.save.note(title, text)`,
    'Modes: Auto applies each change at once. Ask shows the changes as a plan card and your tool call waits for the person: when it returns, plan.status says applied or discarded, with their reason; change the plan to their reason. Never tell the person a plan is still waiting after the call returned. Read-only: only look.',
    `Queries are symbolic while they are built (⚙): e.data.lat_us is a column; compare with methods (.gt .gte .lt .lte .eq .ne .in([…]) .between(a, b) .like), combine with x.and/x.or/x.not, and aggregate inside .agg({ … }). Runtime lambdas (▶: .value, .format, .tone, .sub, .label, .highlight, filter, map) get real values: (v or row, c) with c.rows, c.params, c.fmt, c.clock(ts).
Recipes:
- per-group counts: tap.events('kernel.oops').groupBy(e => ({ comm: e.data.comm })).agg({ n: x.count() }).order('n', 'desc')
- seconds with ≥ 4 slow faults, counted in SQL: tap.events('mm.fault').groupBy(e => ({ run: e.run })).bucket('1s').agg({ slow: e => x.when(e.data.lat_us.gt(500), 1).count() }).having(r => r.slow.gte(4)).count()
- two runs side by side per stage: tap.events('boot.stage').where(e => e.run.in(['boot-16', 'boot-17'])).groupBy(e => ({ stage: e.data.stage })).agg({ a: e => x.when(e.run.eq('boot-16'), e.data.dur_ms).sum(), b: e => x.when(e.run.eq('boot-17'), e.data.dur_ms).sum() }) (x.when without an else is NULL, so sums skip it)
- a stat shows the first column of the first row: aggregate to one row (.agg({ v: … }), .count()) or pick with .value((v, c) => …)
- params: param.select('run', tap.runs().latest(20), { default: 'latest' }) (default 'latest', 'previous' or a run id), param.slider('threshold', 250, { min, max, unit: 'µs' }); in a query: .run(run), .where((e, p) => e.data.lat_us.gt(p.threshold)); in ws.rows give them: ws.rows(q, { run: 'boot-19' })
- a chart: ui.chart.line(q.bucket('1s').agg({ p95: e => e.data.lat_us.p(95) })).x('t').y('p95').unit('µs').rule(250).marks(tap.events('mm.oom'), { at: 'ts', label: e => e.data.victim }); bars: ui.chart.bar(q).x('cpu').y('n'); every node needs .id('…') to be addressed`,
    'Keep answers short and concrete: numbers from the data, what you changed and where to look. Check a change with b.show() before you say it is done.',
  ].join('\n\n');

  /* ---------- the tool ---------- */
  async function runJs(args) {
    const code = String(args && args.code || '');
    const card = toolCard(code);
    const logs = [];
    const cons = { log: function () { logs.push(Array.prototype.map.call(arguments, (a) => typeof a === 'string' ? a : C.yaml(a)).join(' ')); }, warn: function () { cons.log.apply(null, arguments); }, error: function () { cons.log.apply(null, arguments); } };
    run = { pending: [], plan: null, virtual: {}, inflight: [], notes: [], applied: 0 };
    const t0 = Date.now();
    const scope = D.create(A.env());
    let result, error = null;
    try {
      const f = new AsyncFunction('ws', 'tap', 'ui', 'param', 'x', 'dash', 'handler', 'fragment', 'lib', 'console', code);
      result = await f(ws, scope.tap, scope.ui, scope.param, scope.x, scope.dash, scope.handler, scope.fragment, scope.lib, cons);
      if (result && typeof result.then === 'function') result = await result;
    } catch (e) { error = e; }
    const late = (await Promise.allSettled(run.inflight)).filter((x) => x.status === 'rejected').map((x) => x.reason.message);
    if (!error && late.length) error = new Error(late.join('\n'));
    const pending = run.pending, notes = run.notes; run = null;
    let plan = null;
    if (!error && pending.length) {
      const d = await approve(card, pending);
      if (d.ok) {
        const done = [];
        for (const p of pending) { try { await p.apply(); done.push(p.label); } catch (e) { done.push(p.label + ' → error: ' + e.message); } }
        plan = { status: 'applied', ops: done };
        await A.refreshState();
      } else plan = { status: 'discarded by the person', reason: d.reason || '(none given)', ops: pending.map((p) => p.label) };
    }
    const out = error ? 'error: ' + error.message + (/is not defined/.test(error.message) ? '\n(in scope: ws, tap, ui, param, x, dash, handler, fragment, lib, console)' : '') : C.yaml(cleanse({ result: result === undefined ? null : result, log: logs.length ? logs : undefined, notes: notes.length ? notes : undefined, plan: plan || undefined }));
    finishCard(card, out, !!error);
    ag.trace.push({ kind: 'tool', code, out, error: !!error, ms: Date.now() - t0, plan: plan ? plan.status : null, mode: ag.mode, at: Date.now() });
    return out.length > 24000 ? out.slice(0, 24000) + '\n… (truncated)' : out;
  }
  function cleanse(v) {
    if (v && (v._isQuery || v._isNode || v._isBoard)) return v._isQuery ? v.describe() : v._isNode ? v.describe() : { board: v.name };
    if (Array.isArray(v)) return v.map(cleanse);
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = cleanse(v[k]); }); return o; }
    return v;
  }

  /* ---------- the panel ---------- */
  let chatEl = null;
  function paneFn(pane, arg) {
    if (arg && arg.about) ag.about = arg.about;
    const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'agent mode' }, [['auto', 'Auto'], ['ask', 'Ask'], ['read', 'Read-only']].map(([k, l]) => h('button', { class: ag.mode === k ? 'on' : '', text: l, title: k === 'auto' ? 'changes apply at once' : k === 'ask' ? 'changes wait for your Apply' : 'the agent only looks', onclick: () => { ag.mode = k; localStorage.setItem('tap.agent.mode', k); A.drawer('agent'); } })));
    chatEl = h('div', { class: 'chat' });
    ag.log.forEach((m) => chatEl.append(m.el));
    if (!ag.log.length) chatEl.append(h('div', { class: 'muted small', html: 'Ask about your events or have it build: <i>“what do the faults carry?”</i>, <i>“add a per-CPU bar of slow faults after the latency chart”</i>, <i>“make a handler that counts oopses per comm and a board for it”</i>.<br><br>With the fake model (local tests), <code>/tool run_js {"code":"return ws.types()"}</code> calls the tool directly.' }));
    const ta = h('textarea', { placeholder: ag.about ? 'about ' + ag.about + ': …' : 'Message the agent (⌘↵ to send)', 'aria-label': 'message' });
    const send = h('button', { class: 'btn primary', text: ag.running ? 'Stop' : 'Send' });
    send.onclick = () => { if (ag.running) { if (ag.ctl) ag.ctl.abort(); return; } const t = ta.value.trim(); if (t) { ta.value = ''; message(t); } };
    ta.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send.click(); } });
    pane.append(h('div', { class: 'row-btns' }, [modes, h('span', { class: 'muted small', text: st.cur ? 'board: ' + st.cur + (ag.about ? ' · node: ' + ag.about : '') : '' }), h('span', { style: 'flex:1' }), h('button', { class: 'btn', text: 'New chat', onclick: newChat })]), chatEl, h('div', { class: 'compose' }, [ta, send]));
    chatEl.scrollTop = chatEl.scrollHeight;
    ta.focus();
  }
  A.panes.agent = paneFn;
  function push(kind, content) {
    const el = h('div', { class: 'msg ' + kind });
    if (typeof content === 'string') el.textContent = content; else el.append(content);
    const m = { kind, el }; ag.log.push(m);
    if (chatEl) { if (ag.log.length === 1) chatEl.innerHTML = ''; chatEl.append(el); chatEl.scrollTop = chatEl.scrollHeight; }
    return m;
  }
  function toolCard(code) {
    const out = h('div', { class: 'out', text: 'running…' });
    const m = push('tool', h('div', null, [h('div', { class: 'code', text: '▶ run_js\n' + code }), out]));
    m.out = out; return m;
  }
  function finishCard(card, text, err) { card.out.textContent = text; card.out.classList.toggle('err', err); if (chatEl) chatEl.scrollTop = chatEl.scrollHeight; }
  function approve(card, pending) {
    return new Promise((resolve) => {
      const titles = {}; pending.forEach((p) => { titles[p.plan || 'changes'] = 1; });
      const box = h('div', null, [h('b', { text: '✦ Plan: ' + Object.keys(titles).join(' · ') }), h('ol', null, pending.map((p) => h('li', null, [h('div', { class: 'mono small', text: p.label })].concat((p.detail || []).map((d) => h('div', { class: 'mono small muted plan-detail', text: d }))))))]);
      const why = h('input', { class: 'plan-why', placeholder: 'why not? (optional, goes to the agent)', 'aria-label': 'reason' });
      const btns = h('div', { class: 'row-btns' }, [
        h('button', { class: 'btn primary', text: 'Apply ' + pending.length, onclick: () => { btns.replaceWith(h('div', { class: 'small', text: '✓ applied' })); resolve({ ok: true }); } }),
        h('button', { class: 'btn', text: 'Discard', onclick: () => { const reason = why.value.trim(); btns.replaceWith(h('div', { class: 'small', text: '✗ discarded' + (reason ? ': ' + reason : '') })); resolve({ ok: false, reason }); } }),
        why,
      ]);
      box.append(btns);
      push('plan', box);
      if (!document.querySelector('#drawer.open')) A.drawer('agent');
    });
  }
  async function session() {
    if (ag.session) return ag.session;
    if (!ag.cap) ag.cap = window.claude && claude.use ? await claude.use('agent').catch(() => null) : null;
    if (!ag.cap) throw new Error('The agent is not available here (the store needs the agent capability and the sample policy cell for you).');
    ag.session = await ag.cap.open('tap:builder', {
      title: 'Tap builder', maxRounds: 30,
      system: PROMPT + '\n\n' + describe({ types: false, boards: false }),
      tools: [{ name: 'run_js', description: "Run JavaScript in the Tap page (an async function body) with ws, tap, ui, param, x, dash, handler, fragment, lib, console in scope. Return a value; it comes back as YAML. Changes go through ws and follow the person's mode (Auto, Ask, Read-only).", inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'the function body' } }, required: ['code'] }, execute: runJs }],
    });
    return ag.session;
  }
  async function newChat() {
    if (ag.session) { try { await ag.session.delete(); } catch (e) { /* gone */ } }
    ag.session = null; ag.log = []; ag.about = null;
    A.drawer('agent');
  }
  async function message(text) {
    push('user', text);
    ag.trace.push({ kind: 'user', text, board: st.cur, mode: ag.mode, at: Date.now() });
    const reply = push('agent', '…');
    ag.running = true; ag.ctl = new AbortController(); A.drawer('agent');
    try {
      const s = await session();
      const ctx = describe({ grammar: false, board: st.cur }) + (ag.about ? '\n\nThe person is asking about node ' + ag.about + ' on board ' + st.cur + '.' : '') + '\n\nMode: ' + ag.mode;
      const r = await s.send(text, { context: ctx.length > 60000 ? ctx.slice(0, 60000) : ctx, signal: ag.ctl.signal, onText: ({ text: t }) => { reply.el.textContent = t; } });
      reply.el.textContent = r.text || '(no text)';
      ag.trace.push({ kind: 'agent', text: r.text || '', usage: r.usage || null, at: Date.now() });
      // the answer goes after the tool cards it led to
      const i = ag.log.findIndex((m) => m.el === reply.el);
      if (i >= 0) { ag.log.splice(i, 1); ag.log.push({ kind: 'agent', el: reply.el }); }
    } catch (e) { reply.el.textContent = (e.code ? e.code + ': ' : '') + e.message; reply.el.classList.add('err'); ag.trace.push({ kind: 'agent', text: '', error: (e.code ? e.code + ': ' : '') + e.message, at: Date.now() }); }
    ag.running = false; ag.ctl = null;
    if (st.drawer === 'agent') A.drawer('agent');
  }

  window.TapAgent = { ws, runJs, describe, ag, PROMPT, message };
})();
