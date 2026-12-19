/* Tap's dashboard agent: use('agent') with one tool, run_js. The code it sends runs here,
   in the page, with ws (the workspace: types, rows, boards, handlers, plans) and the DSL in
   scope. Changes go through ws and follow the mode: Auto applies them at once, Ask collects
   them into a plan the person applies or discards, Read-only refuses them. A board change
   is an override kept beside the source (ws.bake folds them in). */
(function () {
  'use strict';
  const A = window.TapApp, C = window.TapCore, D = window.TapDSL, CAT = window.TapCatalog, R = window.TapRender, HELP = window.TapHelp, L = window.TapLive;
  if (!A) return;
  const h = R.h, st = A.st;
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

  // trace: what happened, as data (tests and persona runs read it; the panel shows log)
  const ag = { cap: null, session: null, mode: localStorage.getItem('tap.agent.mode') || 'ask', log: [], trace: [], running: false, ctl: null, about: null, applied: [], attach: [] };

  /* ---------- the workspace ---------- */
  let run = null;   // the run_js call in progress: { pending: [], plan: title|null }
  const note = (m) => { if (run && run.notes.indexOf(m) < 0) run.notes.push(m); };
  function mutate(label, apply, detail) {
    if (ag.mode === 'read') throw new Error('read-only mode: ' + label + ' was not done. Ask the person to switch to Ask or Auto.');
    if (ag.mode === 'ask' && run) { run.pending.push({ label, apply, plan: run.plan, detail: detail || [] }); return { planned: label, note: 'not done yet: the person applies or discards the plan after this code returns; the tool result says which (plan: applied | applied with errors | discarded). Check the change in your next call, not in this one.' }; }
    if (run) run.applied++;
    const p = Promise.resolve().then(apply).then((r) => { ag.applied.push(label); return r === undefined ? { applied: label } : r; });
    // a change the code did not await still finishes before the tool returns, and its error is reported
    if (run) { const tracked = p.catch((e) => { throw new Error(label + ': ' + e.message); }); tracked.catch(() => {}); run.inflight.push(tracked); }
    return p;
  }
  // A handler in this call's plan (Ask mode) is installed only when the person applies the plan,
  // after this code returns. Round 3 read planned handlers in the same call and got "no handler"
  // 11 times in three runs (SLOP3-057): lookups that are safe say "planned" instead.
  function plannedHandler(name) { return run && run.handlers ? run.handlers[name] : undefined; }
  function noHandler(name) {
    const p = plannedHandler(name), d = ag.discarded && ag.discarded[name];
    if (p) return new Error('handler ' + JSON.stringify(name) + ' is in this call\'s plan (v' + p.version + '), not installed yet: the person applies or discards the plan after this code returns, and the tool result says which (plan.status). Use it in your next call.');
    return new Error('no handler ' + JSON.stringify(name) + (d ? ' (it was in a plan the person discarded at ' + R.clock(d, true) + ')' : '') + '. Handlers: ' + (st.extra.handlers.map((x) => x.name).join(', ') || 'none'));
  }
  // open a board and wait until it is painted: no queries in flight (st.pending), or its build failed
  async function openAndWait(name) {
    const ready = () => st.view === 'board' && st.cur === name && (st.boardError === name || (st.render && st.ir && st.ir.board === name && !st.pending));
    if (!(st.view === 'board' && st.cur === name)) location.hash = '#/b/' + name;
    const t0 = Date.now();
    while (Date.now() - t0 < 10000 && !ready()) await new Promise((r) => setTimeout(r, 50));
    await frames();
  }
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  function boardDoc(name) { const d = st.boards[name]; if (!d && run && run.pending.some((p) => p.label === 'create board ' + name)) throw new Error('board ' + name + ' is in this call\'s plan: it exists once the person applies it, after this code returns. The tool result says whether they did (plan: applied | discarded); look at the board in your next call.'); if (!d) { const near = C.nearest(name, Object.keys(st.boards)); throw new Error('no board ' + JSON.stringify(name) + (near ? '. Did you mean "' + near + '"?' : '. Boards: ' + Object.keys(st.boards).join(', '))); } return d; }
  // checking a board's source builds it; a handler(…).install() in it is not run here
  const noInstall = (spec) => ({ name: spec.name, notInstalled: 'board source is only checked here' });
  function check(name, source, overrides) {
    const board = D.create(A.env({ install: noInstall })).evaluateBoard(source);
    board.build({ overrides: overrides || [], runs: A.runIds(), params: A.paramsFor(name) });
    return board;
  }
  // SLOP3-057 (r2c/flaky-tests: a replacement dropped the OG's layout): a change is applied
  // only to the board it was planned on. base is the board's at when the change was planned
  // (null: no board then); a later at this page agent wrote itself still counts as planned.
  const ownAt = {};
  function planBase(name) { const d = st.boards[name]; return d ? { at: d.at || 0 } : null; }
  async function writeBoard(name, patch, base) {
    const snap = await st.db.doc('boards/' + name).get();
    const fresh = snap.exists ? snap.data() : null;
    if (base !== undefined) {
      const mine = !!fresh && ownAt[name] === fresh.at;
      const look = 'ws.board(' + JSON.stringify(name) + ')';
      if (base === null && fresh && !mine) throw new Error('board ' + name + ' was created by ' + (fresh.by || 'someone') + ' at ' + R.clock(fresh.at) + ' after this plan was made: nothing was written. Look at it (' + look + '.source(), .show()) and change that board instead.');
      if (base && (!fresh || (fresh.at !== base.at && !mine))) throw new Error('board ' + name + (fresh ? ' changed since this plan was made (saved by ' + (fresh.by || '?') + ' at ' + R.clock(fresh.at) + ')' : ' was deleted since this plan was made') + ': nothing was written. Read it again (' + look + '.source(), .show()) and redo the change on the current board.');
    }
    const at = Date.now();
    // with the board's facts: the actor publishes and serves contracts from them (SLOP3-058)
    await st.db.doc('boards/' + name).set(st.withFacts(Object.assign({}, fresh || st.boards[name] || {}, patch, { name, at })));
    ownAt[name] = at;
  }
  // ops of one run_js call build on each other: each sees the ones before it, applied or planned
  const virt = {};
  function addOp(name, op, detail) {
    const d = boardDoc(name);
    const base = (run && run.virtual[name]) || virt[name] || d.overrides || [];
    const ops = base.concat([Object.assign({}, op, { by: 'agent', ts: Date.now() })]);
    try { check(name, d.source, ops); }   // diagnostics now, before anything is written
    catch (e) {
      // r2: b.set('window', '1h') for a param
      const m = /has no node "([^"]+)"/.exec(e.message), pid = m && String(op.at || op.id || '').split('/')[0];
      if (m && paramInfo(name).some((p) => p.name === pid)) throw new Error(pid + ' is a param of ' + name + ', not a panel: await b.param(' + JSON.stringify(pid) + ').value(v) sets the person\'s view; b.param(' + JSON.stringify(pid) + ').value() reads it. Its saved default is in the source (b.source(text))');
      throw e;
    }
    if (run) run.virtual[name] = ops; else virt[name] = ops;
    const label = name + ': ' + (op.op === 'param' ? 'default of param ' + op.name + ' = ' + JSON.stringify(op.default) : op.op + ' ' + (op.at || op.id || (op.src || '').slice(0, 60))) + (op.value !== undefined ? ' = ' + JSON.stringify(op.value) : '') + (op.after ? ' after ' + op.after : op.before ? ' before ' + op.before : '');
    const planned = planBase(name);
    return mutate(label, async () => { await writeBoard(name, { overrides: ops }, planned); delete virt[name]; return { op: op.op, board: name, overrides: ops.length, check: 'ws.board(' + JSON.stringify(name) + ').show()' }; }, detail);
  }
  // what the person sees on the open board: params, and every panel's value, rows, emptiness, error
  // declared params: default, the person's choice, and the value queries use (latest → a run id)
  function paramInfo(name) {
    const d = boardDoc(name);
    const ir = st.ir && st.ir.board === name ? st.ir : check(name, d.source, d.overrides).build({ overrides: d.overrides || [], runs: A.runIds(), params: A.paramsFor(name), openRun: st.head.run });
    const view = A.paramsFor(name);
    return (ir.params || []).map((p) => { const c = st.cur === name ? controlOf(p.name) : null; return { name: p.name, kind: p.kind, default: p.default, view: p.name in view ? view[p.name] : undefined, value: ir.values[p.name], shows: c ? c.shows : undefined }; });
  }
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  // what a param's control shows (synthesis of rounds 1-3: the query's value and the picker were
  // reported as one fact; they are two)
  function controlOf(pname) {
    const el = [...document.querySelectorAll('#main .param[data-param]')].find((x) => x.dataset.param === pname);
    if (!el) return null;
    const sel = el.querySelector('select'), out = el.querySelector('output'), sw = el.querySelector('.switch'), inp = el.querySelector('input[type=text]');
    if (sel) return { raw: sel.value, shows: txt(sel.selectedOptions[0]) };
    if (out) { const r = el.querySelector('input[type=range]'); return { raw: r ? r.value : null, shows: txt(out) }; }
    if (sw) return { raw: sw.classList.contains('on'), shows: sw.classList.contains('on') ? 'on' : 'off' };
    if (inp) return { raw: inp.value, shows: inp.value };
    return null;
  }
  // the panels under root as the person reads them. o: { panels: [ids], rows: { offset, limit, where: { col: v } }, layout, data }
  function panelsOf(root, rowsOf, o) {
    o = o || {};
    const want = o.panels ? [].concat(o.panels).map(String) : null;
    const ro = o.rows || {};
    const off = Math.max(0, Number(ro.offset) || 0), lim = Math.max(1, Math.min(200, Number(ro.limit) || (want ? 20 : 3)));
    const out = [];
    [...root.querySelectorAll('.panel[data-node]')].forEach((el) => {
      const id = el.dataset.node;
      if (want && want.indexOf(id) < 0) return;
      const trs = [...el.querySelectorAll('tbody tr')], items = el.querySelectorAll('.tail li').length;
      const p = { id, title: txt(el.querySelector('.panel-title')) || undefined };
      if (el.querySelector('.stat-value')) { p.shows = txt(el.querySelector('.stat-value')) + ' ' + txt(el.querySelector('.stat-label')); const sub = el.querySelectorAll('.stat-sub'); if (sub.length) p.sub = [...sub].map(txt).join(' · '); }
      else if (trs.length) {
        // rows as the person reads them: formatted cells, in display order, numbered
        const heads = [...el.querySelectorAll('thead th')].map(txt);
        let rows = trs.map((tr, i) => { const r = { '#': i + 1 }; [...tr.children].forEach((td, j) => { const k = heads[j] || 'c' + j; r[k] = txt(td); }); return r; });
        if (ro.where && typeof ro.where === 'object') rows = rows.filter((r) => Object.keys(ro.where).every((k) => String(r[k]) === String(ro.where[k])));
        p.shows = trs.length + ' rows';
        p.rows = rows.slice(off, off + lim);
        if (rows.length > off + lim) p.more = (rows.length - off - lim) + ' more: b.show({ panels: [' + JSON.stringify(id) + '], rows: { offset: ' + (off + lim) + ', limit: 50 } })';
      }
      else if (el.querySelector('.md')) p.shows = txt(el.querySelector('.md')).slice(0, 240);
      else if (items) p.shows = items + ' events';
      else if (el.querySelector('svg')) {
        const series = [...el.querySelectorAll('.legend span')].map(txt);
        p.shows = 'chart' + (series.length ? ' (' + series.join(', ') + ')' : '');
        const r = rowsOf && rowsOf(id);
        if (r) { p.points = r.length; if ((want || o.data) && r.length) p.data = { first: r[0], last: r[r.length - 1], note: 'the query rows the chart draws (not formatted)' }; }
      }
      if (el.querySelector('.empty')) p.shows = 'EMPTY: ' + txt(el.querySelector('.empty'));
      const er = txt(el.querySelector('.panel-err')), nt = txt(el.querySelector('.panel-note'));
      if (er) p.error = er;
      if (nt) p.note = nt;
      if (o.layout) { const iss = L.lint(el); if (iss.length) p.issues = iss; }
      out.push(p);
    });
    return out;
  }
  function screenOf(name, o) {
    if (st.boardError === name) throw new Error('board ' + name + ' does not build: ' + txt(document.querySelector('.board-err')).slice(0, 400));
    // r2: show() returned another board's panels when the board had not opened
    if (!(st.ir && st.ir.board === name && st.cur === name)) throw new Error('board ' + name + ' did not open (the page shows ' + (st.cur ? 'board ' + st.cur : st.view) + ')' + (document.querySelector('.board-err') ? ': ' + document.querySelector('.board-err').textContent.trim().slice(0, 200) : '') + '. Its source may fail to build: ws.board(' + JSON.stringify(name) + ').ir() says why');
    const params = {}, mismatch = [];
    // run params read "boot-19 (latest)": the run the queries use, and what the control says
    paramInfo(name).forEach((p) => {
      const v = p.view !== undefined ? p.view : p.default;
      params[p.name] = p.value === null || p.value === undefined || String(v) === String(p.value) ? (p.value === undefined || p.value === null ? v : p.value) : p.value + ' (' + v + ')';
      const c = controlOf(p.name);
      if (c && c.raw !== null && typeof c.raw !== 'boolean' && p.kind !== 'slider' && String(c.raw) !== String(v) && String(c.raw) !== String(p.value)) mismatch.push(p.name + ': the control shows "' + c.shows + '" but the board uses ' + JSON.stringify(v));
    });
    return { board: name, open: true, params, mismatch: mismatch.length ? mismatch : undefined, boardError: txt(document.querySelector('.board-err')) || undefined, warnings: txt(document.querySelector('#warnings')) || undefined, panels: panelsOf(document.getElementById('board') || document, (id) => A.st.render && A.st.render.rowsOf(id), o) };
  }
  function describePlanBoard(src) {
    try { const b = check('new', src, []); const ir = b.build({ runs: A.runIds() }); return ['board ' + ir.board + ' "' + (ir.title || '') + '"'].concat(Object.values(ir.nodes).filter((n) => !/^(grid|row|stack|section|tabs)$/.test(n.kind)).map((n) => n.kind + (n.title ? ' "' + n.title + '"' : '') + (n.query ? ' ← ' + (ir.queries[n.query].src || '').slice(0, 110) : ''))); } catch (e) { return []; }
  }
  function dedent(t) { const ls = String(t).replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n'); const ind = Math.min.apply(null, ls.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length).concat([1e9])); return ls.map((l) => l.slice(Math.min(ind, l.length - l.trimStart().length))).join('\n') + '\n'; }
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
          const base = planBase(name);
          return mutate(name + ': bake ' + (d.overrides || []).length + ' overrides into the source', () => writeBoard(name, { source: text, overrides: [], by: 'agent' }, base));
        }
        const b = check(name, text, d.overrides || []);
        if (b.name !== name) throw new Error('the source registers dash(' + JSON.stringify(b.name) + '); this is board ' + name + '. Use ws.create(source) for a new board.');
        const base = planBase(name);
        return mutate(name + ': new source (' + text.split('\n').length + ' lines)', () => writeBoard(name, { source: text, title: b.title, group: b.group || d.group, by: 'agent' }, base));
      },
      set: (path, value) => addOp(name, { op: 'set', at: String(path).replace(/\./g, '/'), value }),
      add: (node, p) => {
        const src = typeof node === 'string' ? node : node && node._isNode ? node.toSource() : null;
        if (!src) throw new Error('ws.board(…).add(node, {after}): a node built with ui.…, or its source as a string');
        return addOp(name, Object.assign({ op: 'add', src }, pos(p)), [{ source: src }]);
      },
      remove: (id) => addOp(name, { op: 'remove', id: String(id) }),
      move: (id, p) => addOp(name, Object.assign({ op: 'move', id: String(id) }, pos(p))),
      // r2: .value() with no argument set the param to null. Now: .value() reads, .value(v) sets, .reset() returns to the default
      params: () => paramInfo(name),
      param: (p) => {
        const info = () => { const all = paramInfo(name), i = all.find((x) => x.name === p); if (!i) throw new Error('board ' + name + ' has no param ' + JSON.stringify(p) + '. Params: ' + (all.map((x) => x.name).join(', ') || 'none')); return i; };
        const setTo = async (v) => {
          info(); await openAndWait(name);
          await A.setParamNow(p, v);
          const i = info();
          return { param: p, view: i.view === undefined ? '(default) ' + i.default : i.view, value: i.value, note: "the person's view only; the saved default is in the source" };
        };
        return {
          // saves the default (an override, like set/add): the person's own choice still wins on their screen
          setDefault: (v) => { info(); if (v === undefined || v === null) throw new Error('b.param(' + JSON.stringify(p) + ').setDefault(v): a value (for a run param: \'latest\', \'previous\' or a run id)'); return addOp(name, { op: 'param', name: p, default: v }); },
          value: function (v) {
            if (arguments.length === 0) return info();
            if (v === null || v === undefined) throw new Error('b.param(' + JSON.stringify(p) + ').value(' + v + '): .reset() returns to the default; a run param takes \'all\' for every run');
            return setTo(v);
          },
          reset: () => setTo(undefined),
        };
      },
      overrides: () => boardDoc(name).overrides || [],
      // what the person sees (opens the board if it is not open)
      show: async (o) => { await openAndWait(name); return screenOf(name, o); },
      // try param values, look, and put the person's view back (also when fn throws)
      withParams: async (vals, fn) => {
        if (!vals || typeof vals !== 'object' || typeof fn !== 'function') throw new Error('b.withParams({ run: "boot-17" }, async (b) => b.show()): values, then a function; the person\'s view is put back after it');
        await openAndWait(name);
        const known = paramInfo(name).map((p) => p.name), bad = Object.keys(vals).filter((k) => known.indexOf(k) < 0);
        if (bad.length) throw new Error('board ' + name + ' has no param ' + bad.join(', ') + '. Params: ' + (known.join(', ') || 'none'));
        const before = Object.assign({}, A.paramsFor(name));
        try {
          for (const k of Object.keys(vals)) await A.setParamNow(k, vals[k]);
          await openAndWait(name);
          return await fn(self);
        } finally {
          await openAndWait(name);
          for (const k of Object.keys(vals)) await A.setParamNow(k, k in before ? before[k] : undefined);
        }
      },
      replace: (id, node) => {
        const src = typeof node === 'string' ? node : node && node._isNode ? node.toSource() : null;
        if (!src) throw new Error('b.replace(id, node): a node built with ui.…, or its source; it takes the old node\'s place (and id, unless it has its own)');
        return addOp(name, { op: 'replace', id: String(id), src }, [{ source: src }]);
      },
      delete: () => { boardDoc(name); return mutate('delete board ' + name, async () => { await st.db.doc('boards/' + name).delete(); return { deleted: name }; }); },
      screenshot: async (id, o) => { await openAndWait(name); return ws.screenshot(id || name, o); },
      ir: () => check(name, boardDoc(name).source, boardDoc(name).overrides).build({ overrides: boardDoc(name).overrides || [], runs: A.runIds(), params: A.paramsFor(name) }).summary(),
      explain: (w) => check(name, boardDoc(name).source, boardDoc(name).overrides).build({ overrides: boardDoc(name).overrides || [], runs: A.runIds(), params: A.paramsFor(name) }).explain(typeof w === 'string' ? (st.extra.types[w] || /\./.test(w) ? { type: w } : { param: w }) : w),
      // a panel's rows with the person's params (opens the board)
      rows: async (id) => {
        await openAndWait(name);
        if (!st.ir.nodes[id]) throw new Error('board ' + name + ' has no panel ' + JSON.stringify(id) + '. Panels: ' + Object.keys(st.ir.nodes).filter((k) => !/^(grid|row|stack)-/.test(k)).join(', '));
        return st.render.rowsOf(id);
      },
      open: async () => { await openAndWait(name); return { opened: name, current: st.cur === name }; },
      _isWsBoard: true, name,
    };
    return self;
  }
  const ws = {
    describe: (o) => {
      if (typeof o === 'string') {
        if (st.boards[o]) return { board: o, source: st.boards[o].source, overrides: st.boards[o].overrides || [], hint: 'ws.board(' + JSON.stringify(o) + ').show() for what it shows now' };
        const h = st.extra.handlers.find((x) => x.name === o); if (h || plannedHandler(o)) return ws.handler(o);
        if (st.extra.types[o]) return ws.types()[o];
        const g = D.create(A.env()).grammar();
        if (g.fragments[o]) return { fragment: o, spec: g.fragments[o], use: ".use('" + o + "', { … }) on a node the fragment applies to" };
        throw new Error('ws.describe(name): no board, handler, event type or fragment ' + JSON.stringify(o) + '. Boards: ' + Object.keys(st.boards).join(', ') + '; handlers: ' + st.extra.handlers.map((x) => x.name).join(', ') + '. For a method or term: help(' + JSON.stringify(o) + ')');
      }
      return describe(o || {});
    },
    handler: (name) => {
      const h = st.extra.handlers.find((x) => x.name === name), p = plannedHandler(name);
      if (!h && p) return { name, planned: true, version: p.version, on: p.on, change: p.change, state: 'planned: installed when the person applies the plan, after this code returns', next: 'read it in your next call: ws.handler(' + JSON.stringify(name) + ')' };
      if (!h) throw noHandler(name);
      const sp = h.spec || {};
      return { name, planned: p ? 'v' + p.version + ' is in this call\'s plan; this is the installed v' + h.version : undefined, version: h.version, state: h.state, rows: h.rows, lag: h.lag, error: h.error || undefined, on: sp.on, kind: sp.kind || 'reduce', const: sp.const, init: sp.init, retain: sp.retain, doc: sp.doc, spans: sp.spans, key: sp.key, where: sp.where, reduce: sp.reduce,
        change: "constants, init or retain only: await ws.retune(" + JSON.stringify(name) + ", { const: { … } }) keeps the rest and bumps the version. Other code: reinstall handler(" + JSON.stringify(name) + ")…version(" + ((h.version || 1) + 1) + ")" };
    },
    // a handler again with new constants (or init, retain, where): the rest of its spec is kept
    retune: (name, o) => {
      o = o || {};
      const h = st.extra.handlers.find((x) => x.name === name);
      if (!h) throw noHandler(name);
      const bad = Object.keys(o).filter((k) => ['const', 'init', 'retain', 'where', 'doc', 'keep', 'wait'].indexOf(k) < 0);
      if (bad.length) throw new Error('ws.retune(name, { const, init, retain, where, doc, keep, wait }): ' + bad.join(', ') + ' cannot be retuned; reinstall the handler for other changes');
      const spec = JSON.parse(JSON.stringify(h.spec || {}));
      spec.name = name; spec.version = o.keep ? (h.version || 1) : (h.version || 1) + 1;
      if (o.const) spec.const = Object.assign({}, spec.const || {}, o.const);
      ['init', 'retain', 'where'].forEach((k) => { if (o[k] !== undefined) spec[k] = o[k]; });
      // r2: a retune left the doc saying "4 or more faults over 500 µs"
      if (o.doc !== undefined) spec.doc = Object.assign({}, spec.doc || {}, typeof o.doc === 'string' ? { summary: o.doc } : o.doc);
      return installSpec(spec, { keep: !!o.keep, wait: o.wait !== false });
    },
    types: () => {
      const t = st.extra.types, out = {};
      Object.keys(t).sort((a, b) => t[b].n - t[a].n).forEach((k) => {
        // a field declared by a board (SLOP3-058) shows its declared kind and unit, and whether it was seen
        out[k] = { n: t[k].n, rate: t[k].rate + '/s', summary: t[k].summary || undefined, fields: Object.keys(t[k].fields).sort().map((f) => { const x = t[k].fields[f]; return f + ':' + (x.type || 'not seen') + (x.declared && x.declared !== x.type ? ' (declared ' + x.declared + ')' : '') + (x.unit ? ' ' + x.unit : '') + (x.min !== undefined ? ' ' + R.fmtNum(x.min) + '…' + R.fmtNum(x.max) : '') + (x.note ? ' (' + x.note + ')' : ''); }).join(', ') };
      });
      return out;
    },
    peek: async (type, n) => (await A.call('peek', { type, n: n || 3 })).map((e) => ({ seq: e.seq, at: R.clock(e.ts, true), run: e.run, data: e.data })),
    // SLOP3-057 (every round 2 live run asked whether data was arriving and whether the board
    // showed it): the CLI's status rows, and for the open board each panel's newest included
    // seq against the newest event of the types it reads
    // a saved board's contract (SLOP3-058): the object, and .markdown as the CLI prints it
    contract: async (name) => {
      name = name || st.cur;
      if (!st.boards[name]) throw new Error('ws.contract(name): no saved board ' + JSON.stringify(name) + '. Boards: ' + Object.keys(st.boards).join(', '));
      return st.contractOf(name);
    },
    status: async (o) => {
      o = o || {};
      const q = C.statusSQL({ type: o.type, run: o.run, limit: o.limit });
      const rows = C.statusRows((await A.call('query', { sql: q.sql, args: q.args })).rows, q.now);
      const out = { rows, head: { seq: st.head.seq, run: st.head.run || null } };
      if (st.view === 'board' && st.ir) {
        const latest = (await A.call('query', { sql: 'SELECT type, max(seq) AS seq FROM events GROUP BY type', args: [] })).rows;
        const newest = (types) => latest.reduce((m, r) => (types.some((t) => t === '*' || C.globRe(t).test(r.type)) ? Math.max(m, r.seq) : m), 0);
        out.board = { name: st.cur, painted: st.paintedAt ? R.ago(st.paintedAt) : 'not yet', pending: st.pending || 0, panels: [] };
        (st.ir.order || Object.keys(st.ir.nodes)).forEach((id) => {
          const n = st.ir.nodes[id], x = n && n.query ? st.ir.queries[n.query] : null;
          if (!x || x.runs) return;
          const f = (st.fetched || {})[n.query], reads = (x.reads && x.reads.types) || [], nw = newest(reads);
          out.board.panels.push({ id, reads, fetchedSeq: f ? f.seq : null, fetched: f ? R.ago(f.at) : 'not yet', newest: nw || null, upToDate: !!f && f.seq >= nw });
        });
      }
      if (!st.head.seq || o.all) {
        let types = [];
        try { types = (await st.db.collection('types').get()).docs.map((d) => d.data()).map((t) => ({ type: t.type, summary: t.summary })); } catch (e) { /* none */ }
        const boards = Object.keys(st.boards).map((name) => {
          try { const ir = check(name, st.boards[name].source, st.boards[name].overrides || []).build({ overrides: st.boards[name].overrides || [], runs: A.runIds() }); const r = {}; Object.keys(ir.queries).forEach((k) => ((ir.queries[k].reads || {}).types || []).forEach((t) => { r[t] = 1; })); return { name, reads: Object.keys(r) }; }
          catch (e) { return { name, reads: [], error: e.message }; }
        });
        out.store = C.storeRows({ types, boards, handlers: st.extra.handlers || [], seen: {} }).map((r) => r.type + ' ' + r.note);
      }
      return out;
    },
    sql: async (q, args) => {
      if (q && q._isQuery) { note('ws.sql(query) ran ws.rows(query): ws.sql takes SQL text'); return ws.rows(q, args && !Array.isArray(args) ? args : undefined); }
      if (typeof q !== 'string') throw new Error('ws.sql(text, args): a SELECT as a string; for a query built with tap.events(…), use ws.rows(query, params)');
      // r2: `FROM (${q.toSQL({})})` gave "no such table: object Object"
      if (/\[object Object\]/.test(q)) throw new Error('ws.sql: the text contains [object Object]: q.toSQL() returns { sql, args }, not text. Run the query: await ws.rows(q); count its rows: await ws.rows(q.count()). As SQL: const c = q.toSQL(params); await ws.sql(`SELECT count(*) AS n FROM (${c.sql})`, c.args)');
      return (await A.call('query', { sql: q, args: args || [] })).rows;
    },
    rows: async (q, params) => {
      if (q && q._isRuns) return ws.runs();
      if (!q || !q._isQuery) throw new Error('ws.rows(query, params): a query built with tap.events(…) or tap.derived(…); for runs, ws.runs(); for SQL text, ws.sql(text)');
      const P = Object.assign({}, st.ir ? st.ir.values : {}, params || {});
      let c;
      // r2: ws.rows(q, { run }) returned every run's rows: params bind param.… values, they do not filter
      const unread = Object.keys(params || {}).filter((k) => { try { return q.toSQL(P).params.indexOf(k) < 0; } catch (e) { return false; } });
      if (unread.length) throw new Error('ws.rows(query, params): the query reads no param ' + unread.join(', ') + ' (params fill param.… values a query uses). ' + (unread.indexOf('run') >= 0 ? "For one run: query.run('boot-18')" : 'Filter in the query: .where(e => …), .run(id), .since(\'5m\')'));
      try { c = q.toSQL(P); } catch (e) { throw new Error(e.message + (/has no value/.test(e.message) ? '. Give it: ws.rows(query, { ' + (/param "(\w+)"/.exec(e.message) || [0, 'name'])[1] + ': … })' : '')); }
      const r = await A.call('query', { sql: c.sql, args: c.args });
      const sp = q.spec();
      if (r.rows.length === 2000 && !sp.limit && !sp.latest && !(sp.agg || sp.bucket || sp.groupBy || sp.count)) note('ws.rows: 2000 rows, the default limit: there may be more. Aggregate in SQL (.agg, .bucket, .having, .count) or pass .limit(n) (at most 10000)');
      return C.applyPost(sp, C.shapeRows(sp, r.rows), { params: P });
    },
    // r2: started was a clock string; start is epoch ms, like ts (x.runStart(e.run) in a query)
    runs: () => st.extra.runs.slice(0, 20).map((r) => ({ id: r.id, n: r.n, start: r.started, started: R.clock(r.started), open: r.open || undefined })),
    boards: () => Object.keys(st.boards).map((k) => ({ name: k, title: st.boards[k].title, group: st.boards[k].group, overrides: (st.boards[k].overrides || []).length || undefined })),
    board: (name) => boardHandle(name || st.cur),
    create: (source, o) => {
      o = o || {};
      source = sourceText(source);
      if (typeof source !== 'string') throw new Error('ws.create(source): the board\'s source code as a string (a template literal `…`) or as () => { … }, ending in dash(name)….register(). A built dash(…) object cannot be saved: its source is what is stored.');
      const b = check('new', source, []);
      if (st.boards[b.name] && !o.replace) throw new Error('board ' + b.name + ' exists: ws.create(source, { replace: true }) replaces its source (page edits that still apply to it are kept), or change it with ws.board(' + JSON.stringify(b.name) + ').set/.add/.remove');
      // synthesis of rounds 1-3: an identical replacement still cost the person an approval
      if (st.boards[b.name] && st.boards[b.name].source === source && !(st.boards[b.name].overrides || []).length) return { unchanged: true, board: b.name, note: 'the saved source is the same: nothing to do' };
      const verb = st.boards[b.name] ? 'replace board ' : 'create board ';
      // SLOP3-057: a replacement keeps the page edits (overrides) that still build on the new
      // source, and the plan names the ones it drops
      const old = st.boards[b.name], kept = [], dropped = [];
      ((old && old.overrides) || []).forEach((op) => { try { check(b.name, source, kept.concat([op])); kept.push(op); } catch (e) { dropped.push(op); } });
      const edits = dropped.length ? ' (drops ' + dropped.length + ' page edit' + (dropped.length > 1 ? 's' : '') + ': ' + dropped.map((op) => op.op + ' ' + (op.at || op.id || '')).join(', ') + ')' : kept.length ? ' (keeps ' + kept.length + ' page edit' + (kept.length > 1 ? 's' : '') + ')' : '';
      const base = old ? planBase(b.name) : null;
      return mutate(verb + b.name + edits, async () => { await writeBoard(b.name, { source, title: b.title, group: b.group || (old && old.group) || 'agent', overrides: kept, by: 'agent' }, base); location.hash = '#/b/' + b.name; return { [verb === 'create board ' ? 'created' : 'replaced']: b.name, check: 'ws.board(' + JSON.stringify(b.name) + ').show()' }; }, describePlanBoard(source).concat([{ source }]));
    },
    open: (name) => { boardDoc(name); location.hash = '#/b/' + name; return { opened: name }; },
    install: (hb, opts) => {
      let spec;
      if (typeof hb === 'string') { const s = D.create(A.env({ install: (sp) => { spec = sp; return sp; } })); s.evaluate('return (' + hb.replace(/\.install\(\s*\)\s*;?\s*$/, '') + ').install();'); }
      else if (hb && hb._isHandler) spec = hb.spec();
      else throw new Error('ws.install(handler(name)…): a handler built with handler(…) or handler.spans(…), or its source');
      return installSpec(spec, opts);
    },
    handlers: () => st.extra.handlers.map((x) => ({ name: x.name, v: x.version, state: x.state, on: x.on.join(' '), lag: x.lag, rows: x.rows, error: x.error ? x.error.message : undefined }))
      .concat(Object.keys((run && run.handlers) || {}).filter((n) => !st.extra.handlers.some((x) => x.name === n)).map((n) => ({ name: n, v: run.handlers[n].version, state: 'planned (in this call\'s plan)', on: run.handlers[n].on.join(' ') }))),
    rebuild: (name) => mutate('rebuild handler ' + name, () => A.call('handlerRebuild', { name })),
    uninstall: (name) => {
      if (!st.extra.handlers.some((x) => x.name === name)) throw noHandler(name);
      return mutate('remove handler ' + name + ' and its rows', async () => { const r = await A.call('handlerRemove', { name }); await A.refreshState(); return r || { removed: name }; }, ['events it emitted stay in the log']);
    },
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
      const base = planBase(name);
      return mutate(name + ': undo ' + ops[ops.length - 1].op + ' ' + (ops[ops.length - 1].at || ops[ops.length - 1].id || ''), () => writeBoard(name, { overrides: ops.slice(0, -1) }, base));
    },
    bake: (name) => { const d = boardDoc(name || st.cur); return { source: d.source, overrides: d.overrides || [], hint: 'write the new source with ws.board(name).source(text, { bake: true }); it is accepted only if it builds to the same IR' }; },
    // a live widget in the chat: any mode (it changes nothing); the person can pin, add or export it
    // a board drawn offscreen with real data before it is saved: what b.show would say, and its problems
    preview: async (source, o) => {
      o = o || {};
      source = sourceText(source);
      const warns = [];
      const scope = D.create(A.env({ install: noInstall, warn: (m) => warns.push(m) }));
      const board = scope.evaluateBoard(source);
      const ir = board.build({ runs: A.runIds(), openRun: st.head.run, params: o.params || {} });
      const w = new L.Live({ node: board.view, where: 'shot', params: ir.values, title: board.title || board.name });
      const width = o.width || (document.getElementById('main') || {}).clientWidth || 1200;
      const host = h('div', { style: 'position:fixed;left:-20000px;top:0;width:' + width + 'px' });
      document.body.append(host);
      try {
        const el = L.frame(w, 'chat'); host.append(el); await w.ready; await frames();
        const panels = panelsOf(el, (id) => w.render && w.render.rowsOf(id), Object.assign({ layout: true }, o));
        const problems = [];
        panels.forEach((p) => {
          if (p.error) problems.push(p.id + ': ' + p.error);
          else if (/^EMPTY/.test(p.shows || '')) problems.push(p.id + ': empty (' + p.shows + ')');
          else if (/\[object Object\]|\{"/.test(p.shows || '') || /(^| · )first of \d+ rows/.test(p.sub || '')) problems.push(p.id + ': a stat of a query with several rows shows only the first: aggregate to one row (.agg({ v: … })), or pick with .value((rows, c) => …)');
          else if (/(^| · )this query returns /.test(p.sub || '')) problems.push(p.id + ': ' + p.sub.split(' · ').filter((x) => /^this query returns /.test(x))[0]);
          (p.issues || []).filter((i) => !(i.issue === 'empty' && /^EMPTY/.test(p.shows || ''))).forEach((i) => problems.push(p.id + ': ' + (i.issue || JSON.stringify(i)) + (i.text ? ' (' + i.text + ')' : '')));
        });
        warns.forEach((m) => problems.push(m));
        // a query on a type no event has: a typo, or a type the OG has not sent yet
        const known = Object.keys(st.extra.types || {});
        const none = {};
        Object.values(ir.queries).forEach((q) => (q.reads.types || []).forEach((t) => { if (!known.some((k) => C.globRe(t).test(k))) none[t] = 1; }));
        Object.keys(none).forEach((t) => problems.push('reads ' + t + ', and no event has that type (ws.types() lists them)'));
        const saved = st.boards[board.name];
        return { preview: board.name, title: board.title, params: ir.values, panels, problems: problems.length ? problems : 'none found', saved: saved && saved.source === source ? 'this is the saved source' : 'nothing saved: ' + (saved ? 'ws.create(source, { replace: true })' : 'await ws.create(source)') + ' saves it' };
      } finally { w.drop(); host.remove(); }
    },
    // signed differences against a baseline, from rows (or a query): the lists to answer with
    compare: async (rows, o) => {
      o = o || {};
      const round = (v) => Math.round(v * 1000) / 1000;
      if (rows && rows._isQuery) rows = await ws.rows(rows, o.params);
      if (!Array.isArray(rows) || !rows.length) throw new Error('ws.compare(rows | query, { key, baseline, targets?, by?, value? }): rows of a grouped query (one per stage, cpu …)');
      const key = o.key;
      if (!key || !(key in rows[0])) throw new Error('ws.compare: key is the column that names a row (stage, cpu …). Columns: ' + Object.keys(rows[0]).join(', '));
      let wide = rows, cols;
      if (o.by) {
        // long form: one row per key and run → one column per run
        if (!o.value) throw new Error('ws.compare(rows, { key, by: \'run\', value: \'ms\', baseline }): with by, value names the number to compare');
        const m = new Map(); cols = [];
        rows.forEach((r) => { const k = r[key]; if (!m.has(k)) m.set(k, { [key]: k }); const c = String(r[o.by]); if (cols.indexOf(c) < 0) cols.push(c); m.get(k)[c] = r[o.value]; });
        wide = [...m.values()];
      } else cols = Object.keys(rows[0]).filter((c) => c !== key && rows.some((r) => typeof r[c] === 'number'));
      const base = String(o.baseline);
      if (cols.indexOf(base) < 0) throw new Error('ws.compare: baseline is one of ' + cols.join(', ') + (o.by ? '' : " (the numeric columns). For rows with one row per key and run (long form), name the run column and the number: ws.compare(rows, { key: '" + key + "', by: 'run', value: '" + (cols[0] || 'p95') + "', baseline: '<a run id>' })"));
      const targets = o.targets ? [].concat(o.targets).map(String) : cols.filter((c) => c !== base);
      const bad = targets.filter((t) => cols.indexOf(t) < 0);
      if (bad.length) throw new Error('ws.compare: no column ' + bad.join(', ') + '. Columns: ' + cols.join(', '));
      const dn = (t) => t + ' - ' + base;
      const up = {}, down = {}; targets.forEach((t) => { up[t] = []; down[t] = []; });
      const same = [], mixed = [], missing = [];
      const out = wide.map((r) => {
        const row = { [key]: r[key], [base]: r[base] };
        let ups = 0, downs = 0; const miss = [];
        if (typeof r[base] !== 'number') miss.push(base);
        targets.forEach((t) => {
          row[t] = r[t];
          if (typeof r[base] !== 'number' || typeof r[t] !== 'number') { row[dn(t)] = null; if (typeof r[t] !== 'number') miss.push(t); return; }
          const d = round(r[t] - r[base]); row[dn(t)] = d;
          if (d > 0) { up[t].push(r[key]); ups++; } else if (d < 0) { down[t].push(r[key]); downs++; }
        });
        if (miss.length) missing.push({ [key]: r[key], missing: miss });
        else if (ups && downs) mixed.push(r[key]);
        else if (!ups && !downs) same.push(r[key]);
        return row;
      });
      const inAll = (m) => wide.map((r) => r[key]).filter((k) => targets.every((t) => m[t].indexOf(k) >= 0));
      const res = { baseline: base, targets, rows: out, up, down, upInAll: inAll(up), downInAll: inAll(down), mixed, same, missing: missing.length ? missing : undefined };
      if (o.totals !== false) {
        const tot = {};
        [base].concat(targets).forEach((c) => { tot[c] = round(wide.reduce((s, r) => s + (typeof r[c] === 'number' ? r[c] : 0), 0)); });
        targets.forEach((t) => { tot[dn(t)] = round(tot[t] - tot[base]); });
        res.totals = tot;
      }
      res.note = 'up lists the keys where a target is higher than ' + base + ' (down: lower). Answer from these lists and differences, not from reading the rows' + (o.totals !== false ? '; totals add the rows (give totals: false for values that do not add)' : '');
      return res;
    },
    // the events a handler wrote to the log (c.emit while live), per type and run
    emissions: async (name) => {
      const hh = st.extra.handlers.find((x) => x.name === name);
      if (!hh && plannedHandler(name)) return { handler: name, planned: true, total: 0, recorded: [], note: 'not installed yet: it is in this call\'s plan. Count its emissions in a later call, after the person applied the plan and events arrived' };
      if (!hh) throw noHandler(name);
      const rows = (await A.call('query', { sql: 'SELECT type, run, count(*) AS n, min(ts) AS first, max(ts) AS last FROM events WHERE source = ? GROUP BY type, run ORDER BY last DESC', args: ['handler:' + name] })).rows;
      return { handler: name, total: rows.reduce((s, r) => s + r.n, 0), recorded: rows.map((r) => ({ type: r.type, run: r.run, n: r.n, first: R.clock(r.first, true), last: R.clock(r.last, true) })), note: 'events in the log with source handler:' + name + '. A replay emits nothing and a dry run writes nothing, so these all came from live processing' };
    },
    show: async (x, o) => {
      o = o || {};
      if (x === undefined || x === null) throw new Error("ws.show(node | query | 'source', { title }): a ui node (ui.chart.line(q)…), a query (shown as a table) or its source");
      const w = new L.Live(Object.assign({ where: 'chat', title: o.title, params: o.params }, typeof x === 'string' ? { src: x } : { node: x }));
      const el = showWidget(w);
      await w.ready; await frames();
      return { widget: w.id, title: w.title, where: 'this chat only, not a board: b.add(node, { after }) puts it on a board, ws.tile(' + JSON.stringify(w.id) + ') pins it', shows: w.shows(), issues: L.lint(el).length ? L.lint(el) : undefined, note: 'live in the chat: it updates as events arrive. The person can pin it as a tile (⊞), add it to the open board (＋) or export it (PNG, SVG, HTML, CSV)' };
    },
    // a PNG of what the person sees, checked for clipped text, overlapping labels, empty charts, errors
    screenshot: async (target, o) => {
      o = o || {};
      let el = null, what = '', tmp = null, host = null;
      if (target && (target._isNode || target._isQuery)) {
        tmp = new L.Live({ node: target, where: 'shot', params: o.params });
        host = h('div', { style: 'position:fixed;left:-20000px;top:0;width:' + (o.width || 760) + 'px' });
        document.body.append(host); el = L.frame(tmp, 'chat'); host.append(el); await tmp.ready; await frames(); what = 'preview of ' + tmp.title;
      } else if (target && target._isWsBoard) { return ws.screenshot(target.name, o); }   // r2: ws.screenshot(ws.board('x'))
      else if (target && typeof target === 'object' && typeof target.widget === 'string') { return ws.screenshot(target.widget, o); }   // the result of ws.show
      else if (typeof target === 'string' && /^[\w-]+\/[\w-]+$/.test(target) && st.boards[target.split('/')[0]]) { await openAndWait(target.split('/')[0]); return ws.screenshot(target.split('/')[1], o); }
      else if (typeof target === 'string' && L.find(target)) {
        el = document.querySelector('[data-widget="' + target + '"]');
        if (!el) { A.drawer('agent'); await frames(); el = document.querySelector('[data-widget="' + target + '"]'); }   // the chat is drawn while the drawer is open
        what = 'widget ' + target;
      }
      else if (target === 'tiles') { location.hash = '#/tiles'; await new Promise((r) => setTimeout(r, 1500)); el = document.getElementById('main'); what = 'tiles'; }
      else if (typeof target === 'string' && st.boards[target]) { await openAndWait(target); el = document.getElementById('main'); what = 'board ' + target; }
      else if (typeof target === 'string' && st.ir && st.ir.nodes[target]) { el = document.querySelector('#board [data-node="' + target + '"]'); what = 'panel ' + target + ' on ' + st.cur; }
      else if (target === undefined && st.cur) { await openAndWait(st.cur); el = document.getElementById('main'); what = 'board ' + st.cur; }
      else if (typeof target === 'string') {
        // a panel id on a board that is not open: the boards whose source or overrides name it
        const on = Object.keys(st.boards).filter((k) => { const d = st.boards[k]; return (d.source || '').indexOf("id('" + target + "')") >= 0 || (d.source || '').indexOf('id("' + target + '")') >= 0 || JSON.stringify(d.overrides || []).indexOf("id('" + target + "')") >= 0; });
        if (on.length === 1) { await openAndWait(on[0]); if (st.ir && st.ir.nodes[target]) return ws.screenshot(target, o); }
        else if (on.length > 1) throw new Error('ws.screenshot(' + JSON.stringify(target) + '): a panel on ' + on.join(' and ') + ': name the board, ws.screenshot(' + JSON.stringify(on[0] + '/' + target) + ')');
      }
      if (!el) throw new Error('ws.screenshot(target): a board name or ws.board(name), "board/panel", a panel id, a chat widget (\'w1\' or what ws.show returned), \'tiles\', or a ui node or query to preview. Boards: ' + Object.keys(st.boards).slice(0, 8).join(', ') + (st.ir ? '. Panels on ' + st.cur + ': ' + Object.keys(st.ir.nodes).filter((k) => !/^grid-|^row-|^stack-/.test(k)).join(', ') : ''));
      try {
        const shot = await L.png(el, { scale: 1, max: 1560, width: o.width && !tmp ? o.width : undefined });
        const issues = L.lint(el);
        const sees = await seesImages();
        if (run) {
          if (run.images.length < 4) run.images.push(shot.blob);
          if (run.card) { const url = URL.createObjectURL(shot.blob); run.card.shots.append(h('img', { class: 'shot', src: url, alt: what, title: what + ' (click to enlarge)', onclick: (e) => e.target.classList.toggle('big') })); run.card.shots.hidden = false; }
        }
        // r2: a text-only model read "issues: none found" as "the board is right": give it what the image shows as text
        const out = { screenshot: what, size: shot.w + '×' + shot.h, image: sees ? 'attached: you see it after this result' : 'not sent: this model reads text only; shows is the same view as text', issues: issues.length ? issues : 'none found', checked: 'clipped text, overlapping or cut-off labels, empty charts, error messages. Not checked: whether the numbers are right (compare shows with ws.rows)' };
        if (!sees) {
          if (/^board /.test(what)) out.shows = screenOf(st.cur);
          else if (/^panel /.test(what)) out.shows = (screenOf(st.cur).panels || []).find((p) => p.id === String(target)) || null;
          else if (/^widget /.test(what)) out.shows = L.find(target).shows();
          else if (tmp) out.shows = tmp.shows();
        }
        return out;
      } finally { if (tmp) { tmp.drop(); host.remove(); } }
    },
    tile: (x, o) => {
      o = o || {};
      const w = typeof x === 'string' && L.find(x) ? L.find(x) : new L.Live(Object.assign({ where: 'shot', title: o.title, params: o.params }, typeof x === 'string' ? { src: x } : { node: x }));
      return mutate('pin tile ' + JSON.stringify(o.title || w.title), async () => { const id = await L.pin(w, { title: o.title, span: o.span, by: 'agent', quiet: true }); if (w.where === 'shot') w.drop(); return { tile: id, see: '#/tiles' }; }, [w.src.slice(0, 220)]);
    },
    tiles: () => Object.keys(st.tiles || {}).map((k) => ({ id: k, title: st.tiles[k].title, src: String(st.tiles[k].src || '').slice(0, 160), span: st.tiles[k].span || 1 })),
    untile: (id) => { if (!st.tiles || !st.tiles[id]) throw new Error('no tile ' + JSON.stringify(id) + '. Tiles: ' + Object.keys(st.tiles || {}).join(', ')); return mutate('unpin tile ' + id, () => st.db.doc('tiles/' + id).delete()); },
    examples: () => CAT.boards.map((b) => ({ name: b.name, summary: b.summary, installed: !!st.boards[b.name] || undefined })),
    example: (name) => { name = name && name.name || name; const b = CAT.find(name); if (!b) throw new Error('no example ' + JSON.stringify(name) + '. Examples: ' + CAT.boards.map((x) => x.name).join(', ')); return { name, source: b.source, handlers: (b.handlers || []).map((k) => CAT.handlers[k].source), feed: b.feed }; },
  };

  const help = HELP.create({ types: () => st.extra.types, boards: () => Object.keys(st.boards).map((k) => ({ name: k, title: st.boards[k].title, group: st.boards[k].group })), params: () => (st.ir ? st.ir.values : {}) });
  ws.help = help;
  // String(ws.install) and help(ws.install) give the method's help, not its source
  Object.keys(ws).forEach((k) => { if (typeof ws[k] === 'function') { ws[k].__help = 'ws.' + k; ws[k].toString = () => C.yaml(help('ws.' + k)); } });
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
    'You are the dashboard builder inside Tap, a telemetry workbench. A program, often a coding agent (the OG) working on the project, pushes events (a type and any JSON) into Tap, each with a seq, ts (ms) and run (one attempt: a boot, a benchmark, a test-suite run). What the events describe depends on the project (a kernel under QEMU, a web service, a test suite): read ws.types() and the type notes rather than assuming. You help the person explore those events and build boards, queries and handlers.',
    'You act through one tool, run_js: an async function body that runs in the page with ws, tap, ui, param, x, dash, handler, fragment, lib and console in scope. return a value and it comes back as YAML, with console.log lines and notes (warnings from ws). Everything you need is in ws and below: do not inspect ws or the DOM to find methods; ws.describe(name) explains a board, handler or event type.',
    `ws (await every call that returns a promise):
- look: ws.types() → an object keyed by type, { 'pantry.request': { n, rate, summary, fields } } (Object.entries(ws.types()) to list them) · await ws.peek(type, n) · await ws.status({ type, run }) → is data arriving (events, last_seq, per-minute rates per type and run) and, for the open board, each panel's upToDate: call it before you say data is or is not arriving · await ws.rows(query, params?) → rows (2000 unless .limit(n); count in SQL, not in JS) · await ws.sql('SELECT …', args?) on tables events(seq, ts, run, source, type, data JSON) and derived(view, key, data, seq, ts, run) · ws.runs() → id, n, start (epoch ms) · ws.boards() · ws.handlers() · ws.handler(name) → its spec (on, key, reduce, const, version) · await ws.contract(board) → what the board reads and how to send it (.markdown is the text the For agents button copies) · ws.describe(name)
- a board: const b = ws.board(name); await b.show() → what the person sees now: params and every panel's value, rows as displayed, EMPTY or error (check your work with it); b.show({ panels: ['id'], rows: { offset, limit } }) for more rows · await b.withParams({ run: 'boot-17' }, b => b.show()) looks under other params and puts the person's view back · b.source() · b.ir() · b.explain('mm.fault' | 'threshold') · await b.set('lat.query.since', '5m') / ('p95.label', 'p95') / ('p95.attrs.warn', 300) · await b.add(ui.….id('new-id'), { after: 'lat' }) · await b.remove(id) · await b.replace(id, ui.…) · await b.move(id, { before | after | into: id }) · await b.param('run').value('boot-18') sets the person's view (not saved); b.param('run').value() reads it; await b.param('run').reset(); await b.param('threshold').setDefault(800) saves a default · b.params() → each param's default, view and resolved value · await b.rows(panel id) → a panel's rows · await b.delete() · ws.undo(name)
- a new board: await ws.preview(\`…source…\`) draws it with real data and lists problems, changing nothing; await ws.create(\`…source…\`) saves it. The source is a string (or a function () => { … }) that ends in dash('name')….register(); ws.examples() and ws.example(name).source to start from
- a board others will feed: say what it answers with dash(name).doc('…markdown…'), and declare the event types it reads, tap.type('pantry.request', { doc, fields: { ms: { type: 'number', unit: 'ms', doc } } }), passing the declaration to tap.events; whoever instruments a program then gets it all from await ws.contract(name) (the For agents button, slop tap <store> board contract name). Declare only what you know; describe's notes add meaning without a kind
- handlers: ws.retune(name, { const: { threshold_us: 800 }, doc: 'summary' }) changes constants (or init, retain, where, doc) and keeps the rest; await ws.install(handler('name').on('type').key(e => …).reduce((s, e, c) => ({ … }), initialState).const({ k: 1 }).version(n), { wait: true }) → a receipt: change, simulation (a dry run in memory: wouldEmit, nothing written), now (state, rows). A replay emits nothing; ws.emissions(name) counts the events a handler really wrote. Reinstalling a name with the same version and other code is refused: bump .version(n + 1) (replays the whole log into new rows; old emitted events stay) or pass { keep: true } (old rows continue with the new code). Handler lambdas (.where, .key, .reduce) run in the actor on real events: plain JS (e.data.lat_us > 800, not .gt), no outside variables; pass them with .const and read c.const.k. c.emit(type, data) pushes an event.
- group changes: await ws.plan('title', async () => { … }) · ws.save.query(name, q) · ws.save.note(title, text)
- compare: await ws.compare(rows, { key: 'stage', baseline: 'boot-17' }) (or { by: 'run', value: 'ms' } for one row per run) → signed differences and the keys up, down, up in every target, mixed: answer from those lists
- show, don't only tell: await ws.show(ui.chart.line(q)… | ui.table(q) | q, { title }) draws a live widget in this chat only, on no board (any mode, changes nothing): answer with it when a chart or table says it better; b.add puts it on a board. The person can pin it as a tile, add it to the board, or export it. ws.tile(node | 'w1', { title }) pins one (a change); ws.tiles()
- see what the person sees: await ws.screenshot(board name | ws.board(name) | 'board/panel' | panel id | 'w1' or what ws.show returned | node) → issues found on screen (clipped text, overlapping or cut-off labels, empty charts, errors), and the image itself when your model reads images. b.screenshot(id?) for a board's panel
- look things up: help('ws.install'), help('having'), help('ui.stat'), help.search('per cpu count') → methods, recipes, example code, and this store's types and fields. Use them instead of reading ws's source.`,
    'Every query on a board, widget or tile is live: it reruns when events of the types it reads arrive (about once a second), so a grouped count on a board is already a live count. A handler is for state kept event by event (running totals that must survive retention, alerts with c.emit, spans) or work too costly to recompute. ts is epoch milliseconds; a run is one boot (x.runStart(e.run) aligns runs at 0).',
    'Modes: Auto applies each change at once. Ask shows the changes as a plan card and your tool call waits for the person: when it returns, plan.status says applied or discarded, with their reason; change the plan to their reason. Never tell the person a plan is still waiting after the call returned. Read-only: only look.',
    `Queries are symbolic while they are built (⚙): e.data.lat_us is a column; compare with methods (.gt .gte .lt .lte .eq .ne .in([…]) .between(a, b) .like), combine with x.and/x.or/x.not, and aggregate inside .agg({ … }). e exists only inside a lambda. In .agg a value is an aggregate or a lambda that returns one: { n: x.count(), p95: e => e.data.lat_us.p(95), procs: x.countDistinct(e => e.data.comm), failed: x.countIf(e => e.data.ret.ne(0)) }. A condition's .count() counts every row (false is not NULL): count matches with x.countIf.
Runtime lambdas (▶) get real values in the page: .value gets (rows, c); .format, .tone, .sub and .label get (v, c); .map and .filter get (row, c, i), after SQL. c has c.rows, c.params, c.fmt, c.clock(ts).
Recipes:
- per-group counts: tap.events('kernel.oops').groupBy(e => ({ comm: e.data.comm })).agg({ n: x.count() }).order('n', 'desc')
- seconds with ≥ 4 slow faults, counted in SQL: tap.events('mm.fault').groupBy(e => ({ run: e.run })).bucket('1s').agg({ slow: x.countIf(e => e.data.lat_us.gt(500)) }).having(r => r.slow.gte(4)).count()
- an alert: a handler with .where and c.emit; help('recipe: an alert handler')
- which stages changed between runs: the recipe help('recipe: compare runs') (rows per stage and run, then ws.compare)
- two runs side by side per stage: tap.events('boot.stage').where(e => e.run.in(['boot-16', 'boot-17'])).groupBy(e => ({ stage: e.data.stage })).agg({ a: e => x.when(e.run.eq('boot-16'), e.data.dur_ms).sum(), b: e => x.when(e.run.eq('boot-17'), e.data.dur_ms).sum() }) (x.when without an else is NULL, so sums skip it)
- a stat shows the first column of the first row: aggregate to one row (.agg({ v: … }), .count()) or pick with .value((rows, c) => rows.length) (.value gets the rows; .format, .tone and .sub get the value)
- params: param.select('run', tap.runs().latest(20), { default: 'latest' }) (default 'latest' = the newest run that has events, 'previous', or a run id), param.slider('threshold', 250, { min, max, unit: 'µs' }); in a query: .run(run), .where((e, p) => e.data.lat_us.gt(p.threshold)); in ws.rows give them: ws.rows(q, { run: 'boot-19' })
- a chart: ui.chart.line(q.bucket('1s').agg({ p95: e => e.data.lat_us.p(95) })).x('t').y('p95').unit('µs').rule(250).marks(tap.events('mm.oom'), { at: 'ts', label: e => e.data.victim }); bars: ui.chart.bar(q).x('cpu').y('n'); every node needs .id('…') to be addressed`,
    'Keep answers short and concrete: numbers from the data, what you changed and where to look. Every number and claim in an answer comes from a tool result in this turn: if you did not compute it, compute it or leave it out (no arithmetic in your head, no guesses about causes). Say where the person finds what you made: a board (name, panel), this chat, or a tile. Check a change with b.show() (values) or ws.screenshot (layout) before you say it is done; for a new board, ws.preview first.',
  ].join('\n\n');

  /* ---------- the tool ---------- */
  async function runJs(args) {
    const code = String(args && args.code || '');
    const card = toolCard(code);
    const logs = [];
    const cons = { log: function () { logs.push(Array.prototype.map.call(arguments, (a) => typeof a === 'string' ? a : C.yaml(a)).join(' ')); }, warn: function () { cons.log.apply(null, arguments); }, error: function () { cons.log.apply(null, arguments); } };
    run = { pending: [], plan: null, virtual: {}, inflight: [], notes: [], applied: 0, images: [], card };
    const t0 = Date.now();
    // handler(…).install() in the agent's code goes through mutate, like ws.install: Ask plans it, Read-only refuses it
    const scope = D.create(A.env({ install: (spec, o) => installSpec(spec, o), register: (b) => { if (b && b.name && !st.boards[b.name]) note('dash(' + JSON.stringify(b.name) + ').register() built the board in this call only: await ws.create(source) saves it (the source as a string, or a function)'); } }));
    let result, error = null;
    try {
      const f = new AsyncFunction('ws', 'tap', 'ui', 'param', 'x', 'dash', 'handler', 'fragment', 'lib', 'console', 'help', code);
      result = await f(ws, scope.tap, scope.ui, scope.param, scope.x, scope.dash, scope.handler, scope.fragment, scope.lib, cons, help);
      if (result && typeof result.then === 'function') result = await result;
    } catch (e) { error = e; }
    const late = (await Promise.allSettled(run.inflight)).filter((x) => x.status === 'rejected').map((x) => x.reason.message);
    if (!error && late.length) error = new Error(late.join('\n'));
    const pending = run.pending, notes = run.notes, images = run.images, plannedH = Object.keys(run.handlers || {}); run = null;
    let plan = null;
    if (!error && pending.length) {
      const d = await approve(card, pending);
      if (d.ok) {
        const done = [];
        for (const p of pending) { try { const r = await p.apply(); done.push(r && typeof r === 'object' && !Array.isArray(r) && !r._isQuery && !r._isNode ? Object.assign({ change: p.label }, r) : p.label); } catch (e) { done.push(p.label + ' → error: ' + e.message); } }
        // round 3 (SLOP3-057): a plan with a failed change read 'applied'
        const failed = done.filter((x) => typeof x === 'string' && x.indexOf(' → error: ') >= 0).length;
        plan = { status: failed ? 'applied with errors: ' + failed + ' of ' + pending.length + ' changes failed' : 'applied', ops: done };
        plannedH.forEach((n) => { if (ag.discarded) delete ag.discarded[n]; });
        await A.refreshState();
      } else {
        plan = { status: 'discarded by the person', reason: d.reason || '(none given)', ops: pending.map((p) => p.label) };
        plannedH.forEach((n) => { (ag.discarded = ag.discarded || {})[n] = Date.now(); });
      }
    }
    const out = error ? 'error: ' + error.message + refHint(error) : C.yaml(cleanse({ result: result === undefined ? null : result, log: logs.length ? logs : undefined, notes: notes.length ? notes : undefined, plan: plan || undefined }));
    finishCard(card, out, !!error);
    ag.trace.push({ kind: 'tool', code, out, error: !!error, ms: Date.now() - t0, plan: plan ? plan.status : null, mode: ag.mode, at: Date.now() });
    const text = out.length > 24000 ? out.slice(0, 24000) + '\n… (truncated)' : out;
    if (images.length && ag.cap && ag.cap.imageResult && (await seesImages())) return ag.cap.imageResult(text, images);
    return text;
  }
  // whether the model behind the agent reads images (limits().models[].images on the default tier)
  async function seesImages() {
    if (ag.sees !== undefined) return ag.sees;
    try {
      if (!ag.cap) ag.cap = window.claude && claude.use ? await claude.use('agent').catch(() => null) : null;
      const l = ag.cap ? await ag.cap.limits() : null, ms = (l && l.models) || [];
      const m = ms.find((x) => x.tier === 'default') || ms.find((x) => x.tier === 'all') || null;
      ag.sees = !!(m && m.images); ag.model = m ? (m.name || m.id) : 'the default model';
    } catch (e) { ag.sees = false; }
    return ag.sees;
  }
  // install a handler spec through mutate (Auto, Ask, Read-only); { wait } polls until live
  function installSpec(spec, opts) {
    C.compileHandler(spec);
    if (spec.init && typeof spec.init === 'object' && Object.keys(spec.init).length === 1 && spec.init.init && typeof spec.init.init === 'object') note('the initial state is { init: { … } }: .reduce(fn, init) takes the state itself, as in .reduce(fn, ' + JSON.stringify(spec.init.init) + ')');
    const o = Object.assign({}, opts || {}); const wait = o.wait; delete o.wait;
    const cur = st.extra.handlers.find((x) => x.name === spec.name);
    // r2: a hand-rebuilt spec dropped .retain('2m'): say what a reinstall changes besides the code
    if (cur && cur.spec) {
      const was = cur.spec, diff = [];
      ['retain', 'init', 'const', 'where', 'on', 'key'].forEach((k) => { const a = JSON.stringify(was[k] === undefined ? null : was[k]), b = JSON.stringify(spec[k] === undefined ? null : spec[k]); if (a !== b) diff.push(k + ': ' + a + ' → ' + b); });
      if (diff.length) note('install handler ' + spec.name + ' changes ' + diff.join('; ') + (diff.some((d) => /^retain: "/.test(d) && / → null$/.test(d)) ? '. retain is dropped: rows are kept for every key forever. ws.retune(name, { const }) keeps the rest of the spec' : ''));
    }
    const detail = ['on ' + [].concat(spec.on || []).join(' ') + (spec.key ? ', key ' + spec.key : ''), spec.const ? 'const ' + JSON.stringify(spec.const) : '', cur ? (cur.version === (spec.version || 1) ? (o.keep ? 'same version, keeps its rows' : 'same version') : 'v' + cur.version + ' → v' + (spec.version || 1) + ': replays the log into new rows') : 'new handler: replays the log'].filter(Boolean);
    const res = mutate('install handler ' + spec.name + ' v' + (spec.version || 1) + ' on ' + [].concat(spec.on || [spec.spans && spec.spans.start]).join(' '), async () => {
      const r = await A.call('handlerInstall', Object.assign({ spec }, o));
      if (wait && r.building) {
        for (let i = 0; i < 60; i++) { await new Promise((z) => setTimeout(z, 1000)); const hs = await A.call('handlers', {}); const h = hs.find((x) => x.name === spec.name); if (h && h.state === 'live' && h.version === (spec.version || 1)) { r.state = 'live'; r.rows = h.rows; break; } if (h && h.error) { r.error = h.error; break; } }
      }
      await A.refreshState();
      return receiptOf(spec, r, st.extra.handlers.find((x) => x.name === spec.name), wait);
    }, detail);
    if (res && res.planned && run) {
      const p = { version: spec.version || 1, on: [].concat(spec.on || [spec.spans && spec.spans.start]), change: detail[detail.length - 1] };
      (run.handlers = run.handlers || {})[spec.name] = p;
      return Object.assign({ handler: spec.name, version: p.version, change: p.change }, res);
    }
    return res;
  }
  // synthesis of rounds 1-3: all 9 alert runs confused a dry run, a rebuild and the log; several read
  // dryRun.emitted as alerts in the log.
  // The receipt names what was simulated, what a replay does, and the state afterwards
  function receiptOf(spec, r, hh, waited) {
    const dr = r.dryRun || {}, v = spec.version || 1;
    const out = { handler: spec.name, version: v };
    if (r.unchanged) out.change = 'none: this spec is installed already';
    else if (r.kept) out.change = 'new code continues the old rows ({ keep: true }): no replay';
    else if (r.building) out.change = 'replay: the whole log (' + r.of + ' events) into new rows' + (r.live ? '; the old version served until this one was live' : '');
    if (dr.events !== undefined) out.simulation = { sample: dr.events, applied: dr.applied, keys: dr.keys, wouldEmit: dr.emitted, note: 'a dry run on the newest ' + dr.events + ' matching events, in memory: it wrote no rows and no events' };
    out.emits = 'a replay emits nothing, so old alerts are not made again; events that arrive while it is live can emit. ws.emissions(' + JSON.stringify(spec.name) + ') counts the events it wrote';
    if (hh) out.now = { version: hh.version, state: hh.state, rows: hh.rows, lag: hh.lag, error: hh.error || undefined };
    if (waited && r.building && !(hh && hh.state === 'live' && hh.version === v)) out.now = Object.assign({}, out.now, { note: 'not live yet after waiting: look again with ws.handler(' + JSON.stringify(spec.name) + ')' });
    if (r.error) out.error = r.error;
    return out;
  }
  function sourceText(source) {
    if (typeof source === 'function') { const t = source.toString(); const i = t.indexOf('{'), j = t.lastIndexOf('}'); return dedent(/^\s*(async\s*)?\(?[^)]*\)?\s*=>\s*[^{]/.test(t) ? t.slice(t.indexOf('=>') + 2) : t.slice(i + 1, j)); }
    return source;
  }
  // r2: "p is not defined", "ws is not defined", "runs3 is not defined"
  function refHint(e) {
    const m = /^(\w+) is not defined/.exec(e && e.message || '');
    if (!m) return '';
    if (m[1] === 'e') return '\n(e exists only inside a lambda: .agg({ n: x.countDistinct(e => e.run) }) or .agg({ n: e => x.countDistinct(e.run) }))';
    if (m[1] === 'p') return "\n(a query lambda gets params as its second argument: (e, p) => e.run.eq(p.a))";
    if (m[1] === 'ws') return '\n(board and handler source is evaluated on its own, with tap, ui, param, x, dash, handler, fragment, lib: not ws, and not variables of your code)';
    return '\n(each run_js call starts fresh: variables of earlier calls are gone. In scope: ws, tap, ui, param, x, dash, handler, fragment, lib, console, help)';
  }
  function cleanse(v) {
    if (v && v._isWsBoard) return { board: v.name };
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
    const thumbs = h('div', { class: 'attach', hidden: true });
    const drawThumbs = () => { thumbs.innerHTML = ''; ag.attach.forEach((a, i) => thumbs.append(h('span', { class: 'att' }, [h('img', { src: a.url, alt: a.name, title: a.name }), h('button', { text: '×', title: 'remove', 'aria-label': 'remove ' + a.name, onclick: () => { ag.attach.splice(i, 1); drawThumbs(); } })]))); thumbs.hidden = !ag.attach.length; };
    const addFiles = (files) => { files.forEach((f) => { if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { R.toast(f.name + ': PNG, JPEG, WebP or GIF only', 'bad'); return; } if (ag.attach.length >= 4) { R.toast('at most 4 images a message', 'bad'); return; } ag.attach.push({ blob: f, url: URL.createObjectURL(f), name: f.name || 'pasted image' }); }); drawThumbs(); };
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: () => { addFiles(Array.from(file.files || [])); file.value = ''; } });
    const imgBtn = h('button', { class: 'btn', text: '＋ Image', title: 'attach images (or paste or drop them here)', 'aria-label': 'attach images', onclick: () => file.click() });
    send.onclick = () => { if (ag.running) { if (ag.ctl) ag.ctl.abort(); return; } const t = ta.value.trim(); if (t || ag.attach.length) { ta.value = ''; const imgs = ag.attach.splice(0); drawThumbs(); message(t, imgs); } };
    ta.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send.click(); } });
    ta.addEventListener('paste', (e) => { const fs = Array.from((e.clipboardData && e.clipboardData.files) || []); if (fs.length) { e.preventDefault(); addFiles(fs); } });
    pane.addEventListener('dragover', (e) => { e.preventDefault(); pane.classList.add('drop'); });
    pane.addEventListener('dragleave', () => pane.classList.remove('drop'));
    pane.addEventListener('drop', (e) => { e.preventDefault(); pane.classList.remove('drop'); addFiles(Array.from((e.dataTransfer && e.dataTransfer.files) || [])); });
    const exp = h('span', { class: 'w-export' });
    const expMenu = h('div', { class: 'w-menu', hidden: true }, [['md', 'Markdown'], ['html', 'HTML']].map(([k, l]) => h('button', { text: l, onclick: (e) => { e.stopPropagation(); expMenu.hidden = true; exportChat(k); } })));
    exp.append(h('button', { class: 'btn', text: '⤓', title: 'export the chat', 'aria-label': 'export the chat', onclick: (e) => { e.stopPropagation(); expMenu.hidden = !expMenu.hidden; } }), expMenu);
    pane.append(h('div', { class: 'row-btns' }, [modes, h('span', { class: 'muted small', text: st.cur ? 'board: ' + st.cur + (ag.about ? ' · about: ' + String(ag.about).slice(0, 40) : '') : '' }), h('span', { style: 'flex:1' }), ag.log.length ? exp : null, h('button', { class: 'btn', text: 'New chat', onclick: newChat })]), chatEl, thumbs, h('div', { class: 'compose' }, [ta, h('div', { class: 'compose-btns' }, [send, imgBtn]), file]));
    drawThumbs();
    chatEl.scrollTop = chatEl.scrollHeight;
    L.wake();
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
    const out = h('div', { class: 'out', text: 'running…' }), shots = h('div', { class: 'shots', hidden: true });
    const m = push('tool', h('div', null, [h('div', { class: 'code', text: '▶ run_js\n' + code }), out, shots]));
    m.out = out; m.shots = shots; return m;
  }
  function showWidget(w, from) {
    const el = L.frame(w, 'chat');
    if (from) el.querySelector('.w-head').append(h('span', { class: 'w-from', text: from }));
    push('widget', el);
    return el;
  }
  function finishCard(card, text, err) { card.out.textContent = text; card.out.classList.toggle('err', err); if (chatEl) chatEl.scrollTop = chatEl.scrollHeight; }
  function approve(card, pending) {
    return new Promise((resolve) => {
      const titles = {}; pending.forEach((p) => { titles[p.plan || 'changes'] = 1; });
      const det = (d) => d && typeof d === 'object' && d.source !== undefined ? h('details', { class: 'plan-src' }, [h('summary', { class: 'small', text: 'source (' + String(d.source).split('\n').length + ' lines)' }), h('pre', { class: 'mono small', text: d.source })]) : h('div', { class: 'mono small muted plan-detail', text: d });
      const box = h('div', null, [h('b', { text: '✦ Plan: ' + Object.keys(titles).join(' · ') }), h('ol', null, pending.map((p) => h('li', null, [h('div', { class: 'mono small', text: p.label })].concat((p.detail || []).map(det)))))]);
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
  // deletes the stored conversation even when this page has not opened it yet: a run left going by a
  // page that closed mid-answer keeps the session busy (run_active) until its tool times out
  async function newChat() {
    try { const s = ag.session || await session(); await s.delete(); } catch (e) { /* gone, or no agent here */ }
    ag.session = null; ag.log = []; ag.about = null; L.dropWhere('chat');
    A.drawer('agent');
  }
  async function message(text, images) {
    images = images || [];
    push('user', images.length ? h('div', null, [text ? h('div', { text }) : null, h('div', { class: 'msg-imgs' }, images.map((a) => h('img', { src: a.url, alt: a.name, title: a.name })))]) : text);
    ag.trace.push({ kind: 'user', text, images: images.length || undefined, board: st.cur, mode: ag.mode, at: Date.now() });
    const reply = push('agent', '…');
    ag.running = true; ag.ctl = new AbortController(); A.drawer('agent');
    try {
      const s = await session();
      const ctx = describe({ grammar: false, board: st.cur }) + (ag.about ? '\n\nThe person is asking about node ' + ag.about + ' on board ' + st.cur + '.' : '') + '\n\nMode: ' + ag.mode;
      let prompt = text || 'Look at the attached image' + (images.length > 1 ? 's' : '') + '.', blobs;
      if (images.length) {
        if (await seesImages()) blobs = images.map((a) => a.blob);
        else {
          const sizes = await Promise.all(images.map((a) => createImageBitmap(a.blob).then((b) => b.width + '×' + b.height + ' ' + a.blob.type).catch(() => a.blob.type)));
          prompt += '\n\n[The person attached ' + images.length + ' image' + (images.length > 1 ? 's' : '') + ' (' + sizes.join(', ') + '). The model behind this agent reads text only, so the images are not in this message: say plainly that you cannot see them, ask what they show, and use ws.screenshot to check the page yourself.]';
          push('note', 'The agent’s model (' + ag.model + ') reads text only: it is told the images’ sizes, not what they show.');
        }
      }
      const r = await s.send(prompt, { context: ctx.length > 60000 ? ctx.slice(0, 60000) : ctx, images: blobs, signal: ag.ctl.signal, onText: ({ text: t }) => { reply.el.textContent = t; } });
      reply.el.textContent = r.text || '(no text)';
      ag.trace.push({ kind: 'agent', text: r.text || '', usage: r.usage || null, at: Date.now() });
      // the answer goes after the tool cards it led to
      const i = ag.log.findIndex((m) => m.el === reply.el);
      if (i >= 0) { ag.log.splice(i, 1); ag.log.push({ kind: 'agent', el: reply.el }); }
    } catch (e) {
      reply.el.textContent = (e.code ? e.code + ': ' : '') + e.message; reply.el.classList.add('err');
      if (e.code === 'run_active') {
        reply.el.textContent = 'A message is still running in this chat: in another tab, or in a page that closed while the agent answered (that one ends by itself within 10 minutes). New chat starts over now.';
        reply.el.append(h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: 'New chat', onclick: newChat })]));
      } ag.trace.push({ kind: 'agent', text: '', error: (e.code ? e.code + ': ' : '') + e.message, at: Date.now() }); }
    ag.running = false; ag.ctl = null;
    if (st.drawer === 'agent') A.drawer('agent');
  }

  // the chat as a file: Markdown (widgets as PNG) or HTML (as it looks)
  async function exportChat(kind) {
    const name = 'tap-chat-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    try {
      if (kind === 'html') {
        const col = h('div', { class: 'chat export-chat' });
        ag.log.forEach((m) => col.append(m.el.cloneNode(true)));
        return L.save(name + '.html', L.staticHtml(col, 'Tap chat'));
      }
      const out = ['# Tap chat', '', '_' + new Date().toLocaleString() + (st.cur ? ' · board ' + st.cur : '') + ' · mode ' + ag.mode + '_', ''];
      for (const m of ag.log) {
        if (m.kind === 'user') out.push('**You:** ' + m.el.textContent.trim(), '');
        else if (m.kind === 'agent') out.push(m.el.textContent.trim(), '');
        else if (m.kind === 'tool') { const code = m.el.querySelector('.code'), o = m.el.querySelector('.out'); out.push('```js', code ? code.textContent.replace(/^▶ run_js\n/, '') : '', '```', '', '<details><summary>result</summary>', '', '```yaml', o ? o.textContent : '', '```', '', '</details>', ''); }
        else if (m.kind === 'widget') { const w = m.el.querySelector('[data-widget]'); const t = w && w.querySelector('.w-title'); try { const p = await L.png(w, { scale: 1 }); const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(p.blob); }); out.push('![' + (t ? t.textContent : 'widget') + '](' + url + ')', ''); } catch (e) { out.push('_(widget ' + (t ? t.textContent : '') + ')_', ''); } }
        else if (m.kind === 'plan') out.push('> ' + m.el.textContent.trim().replace(/\n/g, '\n> '), '');
        else if (m.kind === 'note') out.push('_' + m.el.textContent.trim() + '_', '');
      }
      return L.save(name + '.md', out.join('\n'));
    } catch (e) { R.toast('export: ' + e.message, 'bad'); }
  }
  // a widget a panel sent to the chat; the next message is about it
  function sendWidget(w, from) { showWidget(w, from); ag.about = 'widget ' + w.id + ' (' + w.title + ')'; if (st.drawer !== 'agent') A.drawer('agent'); }
  function about(text) { ag.about = text; A.drawer('agent'); }

  window.TapAgent = { ws, runJs, describe, ag, PROMPT, message, newChat, showWidget: sendWidget, about, help, seesImages };
})();
