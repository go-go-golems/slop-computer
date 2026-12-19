/* Tap's page: boards from db documents, evaluated with the DSL, built to an IR, filled
   by the actor's read-only queries, repainted when room ticks say the log grew. */
(function () {
  'use strict';
  const C = window.TapCore, D = window.TapDSL, CAT = window.TapCatalog, SC = window.TapScenarios;
  const R = window.TapRender, h = R.h, esc = R.esc;
  const $ = (s) => document.querySelector(s);

  const st = {
    slop: null, db: null, room: null, me: null,
    boards: {}, libs: {}, frags: {}, queries: {}, notes: {},
    view: null, cur: null, board: null, ir: null, data: {}, qerr: {}, render: null, scope: null,
    params: JSON.parse(localStorage.getItem('tap.params') || '{}'),
    extra: { types: {}, runs: [], handlers: [] }, head: { seq: 0, run: null },
    preview: null, drawer: null, drawerArg: null, dirty: new Set(), lastFlush: 0, timer: null,
    onSeq: 0, ticks: [], warnings: [], tiles: {},
  };
  const call = (a, args, o) => st.slop.call(a, args || {}, o);

  /* ---------- environment for the DSL ---------- */
  function env(extra) {
    return Object.assign({
      libSource: (n) => st.libs[n] && st.libs[n].source, libNames: () => Object.keys(st.libs),
      querySource: (n) => st.queries[n] && st.queries[n].source, queryNames: () => Object.keys(st.queries),
      boardSource: (n) => st.boards[n] && st.boards[n].source,
      fragmentSources: () => Object.keys(st.frags).map((k) => ({ name: k, source: st.frags[k].source })),
      install: (spec, opts) => call('handlerInstall', Object.assign({ spec }, opts || {})),
      warn: (m) => st.warnings.push(m),
    }, extra || {});
  }
  // the runs a board's latest and previous resolve to: newest first, with events (verbs/board.js
  // runs). A run just opened has none yet; the board moves to it with its first event (runKey)
  function runIds() { return st.extra.runs.filter((r) => r.n > 0).map((r) => r.id); }

  /* ---------- live state ---------- */
  async function refreshState(types) {
    try {
      const s = await call('state', { types: !!types });
      st.head = s.head; st.extra.runs = s.runs || []; st.extra.handlers = s.handlers || [];
      if (s.types) st.extra.types = s.types;
      liveText();
      followRuns();
      return s;
    } catch (e) { console.warn('state', e); }
  }
  // A run param set to latest, previous or current is resolved to a run id when the board is
  // built, so its SQL names that run. When a run starts (or the open run changes), such a
  // board is built again; one whose run params name runs stays as it is.
  function runKey() { return runIds().slice(0, 2).join(',') + '|' + (st.head.run || ''); }
  function followsRuns(ir) {
    const vals = paramsFor(ir.board);
    return (ir.params || []).some((p) => (p.kind === 'current' || (p.kind === 'select' && p.options && p.options._isRuns)) && ['latest', 'previous', 'current'].indexOf(p.name in vals ? vals[p.name] : p.default) >= 0);
  }
  function followRuns() {
    if (st.view !== 'board' || !st.ir || st.preview !== null || st.irRuns === undefined || st.irRuns === runKey()) return;
    st.irRuns = runKey();
    if (followsRuns(st.ir)) openBoard(st.cur);
  }
  function liveText() {
    const now = Date.now();
    st.ticks = st.ticks.filter((t) => now - t.at < 10000);
    const n = st.ticks.reduce((a, t) => a + t.n, 0);
    $('#live-text').innerHTML = 'seq <b>' + R.fmtNum(st.head.seq || 0) + '</b> · ' + (n ? '<b>' + R.fmtNum(Math.round(n / 10)) + '</b> ev/s' : 'idle') + (st.head.run ? ' · run <b>' + esc(st.head.run) + '</b>' : '');
  }
  let stateTimer = null, typesAt = 0;
  const tickHooks = [];   // live widgets and tiles (live.js) follow the same ticks
  function onTick(t) {
    if (!t) return;
    const n = Object.keys(t.types || {}).reduce((a, k) => a + (t.types[k] || 0), 0);
    if (n) st.ticks.push({ at: Date.now(), n });
    if (t.seq) st.head.seq = Math.max(st.head.seq, t.seq);
    const live = $('#live'); live.classList.remove('on'); void live.offsetWidth; live.classList.add('on');
    liveText();
    if (!stateTimer) stateTimer = setTimeout(async () => { stateTimer = null; const wantTypes = Date.now() - typesAt > 5000; if (wantTypes) typesAt = Date.now(); await refreshState(wantTypes); if (st.render) { ['handlers', 'runs', 'types'].forEach((k) => st.ir && st.ir.order.forEach((id) => { if (st.ir.nodes[id].kind === k) st.render.paint(id); })); } }, 1500);
    if (t.reset) { location.reload(); return; }
    tickHooks.forEach((f) => { try { f(t); } catch (e) { console.warn('tick hook', e); } });
    if (st.view !== 'board' || !st.ir) return;
    const types = Object.keys(t.types || {}), views = Object.keys(t.views || {});
    Object.keys(st.ir.queries).forEach((qid) => {
      const q = st.ir.queries[qid];
      if (q.runs) { if (t.runs || types.length) st.dirty.add(qid); return; }
      if (q.reads.types.some((x) => types.some((ty) => x === '*' || C.globRe(x).test(ty))) || q.reads.views.some((v) => views.indexOf(v) >= 0)) st.dirty.add(qid);
    });
    if ((st.ir.ons || []).some((o) => types.some((ty) => C.globRe(o.glob).test(ty)))) st.onPending = true;
    schedule();
  }
  function schedule() {
    if (st.timer || (!st.dirty.size && !st.onPending)) return;
    st.timer = setTimeout(flush, Math.max(50, 1000 - (Date.now() - st.lastFlush)));
  }
  // st.pending counts work that is about to change what the board shows (opening, a param, a tick's
  // reruns): the agent waits for it to reach 0 instead of a fixed delay (synthesis of rounds 1-3)
  async function busy(f) { st.pending = (st.pending || 0) + 1; try { return await f(); } finally { st.pending--; st.paintedAt = Date.now(); } }
  function flush() { return busy(flush0); }
  async function flush0() {
    st.timer = null; st.lastFlush = Date.now();
    const ir = st.ir; if (!ir) return;
    const qids = Array.from(st.dirty); st.dirty.clear();
    const fresh = st.render ? st.render._seen : 0;
    if (qids.length) {
      await fetchQueries(ir, qids);
      if (ir !== st.ir) return;
      const touched = new Set();
      qids.forEach((q) => (ir.queries[q].nodes || []).forEach((n) => touched.add(n.split(':')[0])));
      st.render._fresh = fresh; st.render._seen = st.head.seq;
      ir.order.forEach((id) => st.render.paint(id));
      touched.forEach((id) => st.render.pulse(id));
      boardDocs();
    }
    if (st.onPending) { st.onPending = false; runOns(); }
    if (st.dirty.size) schedule();
  }
  async function runOns() {
    const ir = st.ir; if (!ir || !ir.ons.length) return;
    const evs = await call('tail', { after: st.onSeq, type: ir.ons.map((o) => o.glob), n: 50 }).catch(() => []);
    evs.forEach((e) => {
      st.onSeq = Math.max(st.onSeq, e.seq);
      ir.ons.forEach((o) => { if (C.globRe(o.glob).test(e.type)) { try { o.fn(e, st.render.ctx({ id: 'board', attrs: {} }, [e])); } catch (err) { console.warn('on', err); } } });
    });
  }

  /* ---------- queries ---------- */
  async function fetchQueries(ir, qids) {
    const sqlq = qids.filter((q) => ir.queries[q] && !ir.queries[q].runs);
    qids.filter((q) => ir.queries[q] && ir.queries[q].runs).forEach((q) => { st.data[q] = st.extra.runs; });
    if (!sqlq.length) return;
    let res;
    // first the newest seq, so the rows include at least every event up to it (ws.status: is a
    // panel up to date? SLOP3-057)
    try { res = await call('queryMany', { queries: [{ sql: 'SELECT max(seq) AS seq FROM events', args: [] }].concat(sqlq.map((q) => ({ sql: ir.queries[q].sql, args: ir.queries[q].args }))) }); }
    catch (e) { sqlq.forEach((q) => { st.qerr[q] = e.message; }); return; }
    const top = res.shift(), seen = top && top.rows && top.rows[0] ? top.rows[0].seq || 0 : st.head.seq;
    st.fetched = st.fetched || {};
    sqlq.forEach((q) => { st.fetched[q] = { seq: seen, at: Date.now() }; });
    sqlq.forEach((q, i) => {
      const r = res[i], x = ir.queries[q];
      if (r.error) { st.qerr[q] = r.error; st.data[q] = []; return; }
      delete st.qerr[q];
      let rows = C.shapeRows(x.spec, r.rows || []);
      if (x.spec.post && x.spec.post.length) { try { rows = C.applyPost(x.spec, rows, { params: ir.values }); } catch (e) { st.qerr[q] = '▶ ' + e.message; } }
      st.data[q] = rows;
    });
  }

  /* ---------- boards ---------- */
  function evaluate(source) {
    st.warnings = [];
    const scope = D.create(env());
    const board = scope.evaluateBoard(source);
    return { scope, board };
  }
  function paramsFor(name) { return st.params[name] || (st.params[name] = {}); }
  // a board's facts (what it declares and reads), computed here and saved with the board: the
  // actor publishes and serves contracts from them, and never runs board source, which anyone
  // with interact can write (SLOP3-058 review). null when the board does not build.
  function factsFor(doc) {
    try {
      const sc = D.create(env({ warn: () => {}, install: () => ({ notInstalled: 'facts only' }) }));
      const ir = sc.evaluateBoard(doc.source || '').build({ overrides: doc.overrides || [], runs: runIds(), openRun: st.head.run });
      return TapContract.facts(ir, sc.warnings);
    } catch (e) { return null; }
  }
  const withFacts = (doc) => Object.assign({}, doc, { facts: factsFor(doc) });
  st.withFacts = withFacts;
  function build(board, doc) {
    return board.build({ params: paramsFor(board.name), overrides: (doc && doc.overrides) || [], runs: runIds(), openRun: st.head.run });
  }
  function openBoard(name, opts) { return busy(() => openBoard0(name, opts)); }
  async function openBoard0(name, opts) {
    opts = opts || {};
    st.view = 'board'; st.cur = name; st.boardError = null;
    const doc = st.boards[name];
    side();
    const main = $('#main');
    if (!doc && !opts.source) { main.innerHTML = ''; main.append(h('div', { class: 'board-err', text: 'No board "' + name + '". Open Examples to install some.' })); return; }
    const source = opts.source !== undefined ? opts.source : doc.source;
    st.preview = opts.source !== undefined ? opts.source : null;
    let ev;
    try { ev = evaluate(source); } catch (e) { showBoardError(name, e); return; }
    st.scope = ev.scope; st.board = ev.board;
    let ir;
    try { ir = build(ev.board, opts.noOverrides ? null : doc); } catch (e) { showBoardError(name, e); return; }
    st.ir = ir; st.irRuns = runKey(); st.data = {}; st.qerr = {}; st.fetched = {}; st.dirty.clear();
    st.onSeq = st.head.seq;
    // a board that builds can still throw while it renders (round 1: param.select with a
    // query threw on every render and the board stayed blank): show the error instead
    try {
      main.innerHTML = '';
      main.append(boardHead(), h('div', { class: 'warnings', id: 'warnings' }, st.warnings.map((w) => h('div', { text: '⚠ ' + w }))), h('div', { class: 'board', id: 'board' }, [h('div', { class: 'empty', text: 'running ' + Object.keys(ir.queries).length + ' queries…' })]));
      await fetchQueries(ir, Object.keys(ir.queries));
      if (ir !== st.ir) return;
      mountRender();
      boardDocs();
    } catch (e) { console.warn('render', e); showBoardError(name, e); return; }
    if (st.drawer) drawer(st.drawer, st.drawerArg);
  }
  function mountRender() {
    const ir = st.ir;
    st.render = new R.BoardRender($('#board'), {
      ir, data: st.data, extra: st.extra,
      onDoc: (id) => drawer('docs', id),
      onAction: async (a, args) => { try { await call(a, args); R.toast(a.replace('handler', '').toLowerCase() + ' ' + (args.name || '')); refreshState(); } catch (e) { R.toast(e.message, 'bad'); } },
      sub: (node, id) => st.scope.buildView(node._state.id ? node : node.id(id.replace(/[^\w-]/g, '-')), { params: ir.values }),
      onMenu: (id, btn) => window.TapLive && window.TapLive.panelMenu(id, btn),
    });
    st.render._seen = st.head.seq;
    st.render.mount();
    Object.keys(st.qerr).forEach((q) => (ir.queries[q].nodes || []).forEach((n) => { const node = ir.nodes[n.split(':')[0]]; if (node) st.render.err(node, st.qerr[q]); }));
  }
  function showBoardError(name, e) {
    st.ir = null; st.render = null; st.boardError = name;
    const main = $('#main'); main.innerHTML = '';
    main.append(boardHead(name), h('div', { class: 'board-err', text: e.message + (st.preview !== null ? '\n\n(preview of unsaved source)' : '') }));
    if (st.drawer !== 'source') drawer('source');
  }
  function evalDocs(docs, c) {
    const out = { summary: '', body: '', facts: [], see: [], highlights: [] };
    (docs || []).forEach((d) => {
      let x = d;
      if (typeof d === 'function') { try { x = d(c); } catch (e) { x = { facts: ['doc ▶ ' + e.message] }; } }
      if (!x) return;
      if (x.summary) out.summary = x.summary;
      if (x.body) out.body = x.body;
      out.facts = out.facts.concat(x.facts || []); out.see = out.see.concat(x.see || []); out.highlights = out.highlights.concat(x.highlights || []);
    });
    return out;
  }
  function boardHead(name) {
    const ir = st.ir, doc = st.boards[st.cur] || {};
    const title = ir ? ir.title : doc.title || name || st.cur;
    const ov = (doc.overrides || []).length;
    const head = h('div', { class: 'bhead' }, [
      h('div', { style: 'display:flex;align-items:center;gap:10px' }, [
        h('h1', null, [title, h('span', { class: 'bname', text: st.cur }), st.preview !== null ? h('span', { class: 'pill st-building', text: 'preview, unsaved' }) : null, ov ? h('span', { class: 'pill', title: 'the agent’s changes, kept beside the source', text: ov + ' override' + (ov > 1 ? 's' : '') }) : null]),
        h('div', { class: 'acts' }, [
          h('button', { class: 'btn', text: '{ } Source', onclick: () => drawer('source') }),
          h('button', { class: 'btn', text: '⌗ IR', onclick: () => drawer('ir') }),
          h('button', { class: 'btn', text: '⧉ For agents', title: 'The board’s contract: the events it reads, what each field means, how to send them. Copy it for a coding agent.', onclick: () => drawer('contract') }),
        ]),
      ]),
      h('p', { class: 'summary', id: 'bsummary' }),
      h('div', { class: 'facts', id: 'bfacts' }),
      ir ? paramsBar(ir) : null,
    ]);
    return head;
  }
  function boardDocs() {
    if (!st.ir || !st.render) return;
    const c = st.render.ctx({ id: 'board', attrs: {} }, []);
    const d = evalDocs(st.ir.docs, c);
    const s = $('#bsummary'), f = $('#bfacts');
    if (s) s.textContent = d.summary || (CAT.find(st.cur) || {}).summary || '';
    if (f) { f.innerHTML = ''; d.facts.forEach((x) => f.append(h('span', { text: x }))); }
  }

  /* ---------- params ---------- */
  function paramsBar(ir) {
    const bar = h('div', { class: 'params' });
    ir.params.forEach((p) => bar.append(paramControl(p, ir)));
    return ir.params.length ? bar : null;
  }
  function paramControl(p, ir) {
    const raw = paramsFor(ir.board)[p.name] !== undefined ? paramsFor(ir.board)[p.name] : p.default;
    const label = (p.opts && p.opts.label) || p.name;
    const set = (v) => setParam(p.name, v);
    const wrap = h('div', { class: 'param', 'data-param': p.name, title: p.docs && p.docs[0] && p.docs[0].summary || '' }, [h('label', { text: label })]);
    if (p.kind === 'slider') {
      const steps = p.opts.steps;
      const out = h('output', { text: steps ? String(raw) : R.fmtUnit(raw, p.opts.unit) });
      const inp = steps ? h('input', { type: 'range', min: 0, max: steps.length - 1, step: 1, value: Math.max(0, steps.indexOf(raw)) })
        : h('input', { type: 'range', min: p.opts.min || 0, max: p.opts.max || 100, step: p.opts.step || 1, value: raw });
      inp.addEventListener('input', () => { const v = steps ? steps[+inp.value] : +inp.value; out.textContent = steps ? v : R.fmtUnit(v, p.opts.unit); set(v); });
      wrap.append(inp, out);
    } else if (p.kind === 'select' || p.kind === 'current') {
      const sel = h('select');
      let opts;
      if (p.kind === 'current' || (p.options && p.options._isRuns)) {
        const ids = runIds(), all = st.extra.runs.map((r) => r.id);
        opts = (p.kind === 'current' ? [{ v: 'current', l: 'open run' + (st.head.run ? ' (' + st.head.run + ')' : '') }] : [])
          .concat([{ v: 'latest', l: 'latest' + (ids[0] ? ' (' + ids[0] + ')' : '') }, { v: 'previous', l: 'previous' + (ids[1] ? ' (' + ids[1] + ')' : '') }])
          .concat(all.map((id) => ({ v: id, l: id }))).concat([{ v: 'all', l: 'all runs' }]);
      } else if (p.options && p.options._isQuery) {
        // options from a query (its first column), filled when it answers
        opts = [{ v: raw, l: String(raw) }];
        queryOptions(sel, p, raw, ir);
      } else opts = (Array.isArray(p.options) ? p.options : []).map((o) => (o && typeof o === 'object' ? { v: o.value, l: o.label || o.value } : { v: o, l: String(o) }));
      opts.forEach((o) => sel.append(h('option', { value: o.v, text: o.l, selected: String(o.v) === String(raw) })));
      // a query's options keep their type (a pid 11 is a number: '11' would match nothing in SQL)
      sel.addEventListener('change', () => set(sel._typed && sel.value in sel._typed ? sel._typed[sel.value] : sel.value));
      wrap.append(sel);
    } else if (p.kind === 'toggle') {
      const b = h('button', { class: 'switch' + (raw ? ' on' : ''), role: 'switch', 'aria-checked': String(!!raw), 'aria-label': label });
      b.addEventListener('click', () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); set(v); });
      wrap.append(b);
    } else {
      const inp = h('input', { type: 'text', value: raw });
      inp.addEventListener('change', () => set(inp.value));
      wrap.append(inp);
    }
    return wrap;
  }
  // param.select(name, query): run the query once and list the distinct values of its first column
  async function queryOptions(sel, p, raw, ir) {
    try {
      const c = p.options.toSQL(ir.values || {});
      const r = (await call('queryMany', { queries: [{ sql: c.sql, args: c.args }] }))[0] || {};
      if (r.error) throw new Error(r.error);
      let rows = C.shapeRows(p.options.spec(), r.rows || []);
      rows = C.applyPost(p.options.spec(), rows, { params: ir.values || {} });
      const col = rows.length ? Object.keys(rows[0])[0] : null;
      const vals = [], typed = {};
      rows.forEach((row) => { const v = row[col]; if (v !== null && v !== undefined && !(String(v) in typed)) { vals.push(String(v)); typed[String(v)] = v; } });
      sel.innerHTML = '';
      sel._typed = typed;
      if (!vals.length) { sel.append(h('option', { value: raw, text: String(raw) + ' (the query has no rows)' })); return; }
      vals.forEach((v) => sel.append(h('option', { value: v, text: v, selected: v === String(raw) })));
      // the DSL's default for a non-list is 'latest': take the first value instead
      if (vals.indexOf(String(raw)) < 0) setParam(p.name, typed[vals[0]]);
    } catch (e) {
      sel.title = 'options query failed: ' + e.message;
      R.toast('param ' + p.name + ': options query failed: ' + e.message, 'bad');
    }
  }
  let paramTimer = null;
  function setParam(name, v) {
    paramsFor(st.cur)[name] = v;
    localStorage.setItem('tap.params', JSON.stringify(st.params));
    clearTimeout(paramTimer);
    paramTimer = setTimeout(() => applyParam(name), 120);
  }
  // the agent's change: applied now (no debounce), awaited, and the bar shows it. v undefined resets to the default
  async function setParamNow(name, v) {
    const vals = paramsFor(st.cur);
    if (v === undefined) delete vals[name]; else vals[name] = v;
    localStorage.setItem('tap.params', JSON.stringify(st.params));
    clearTimeout(paramTimer);
    await applyParam(name);
    const old = document.querySelector('#main .params');
    if (old && st.ir) { const nb = paramsBar(st.ir); if (nb) old.replaceWith(nb); }
  }
  function applyParam(name) { return busy(() => applyParam0(name)); }
  async function applyParam0(name) {
    if (!st.board) return;
    const old = st.ir;
    let ir;
    try { ir = build(st.board, st.preview !== null ? null : st.boards[st.cur]); } catch (e) { R.toast(e.message, 'bad'); return; }
    const ex = ir.explain({ param: name });
    const changed = Object.keys(ir.queries).filter((q) => !old.queries[q] || old.queries[q].sql !== ir.queries[q].sql || JSON.stringify(old.queries[q].args) !== JSON.stringify(ir.queries[q].args));
    st.ir = ir; st.irRuns = runKey(); st.render.opts.ir = ir;
    await fetchQueries(ir, changed);
    ir.order.forEach((id) => st.render.paint(id));
    // show what moved: SQL reruns vs runtime repaints (the IR's edges)
    ex.rerun.forEach((id) => flash(id, 'rerun')); ex.repaint.forEach((id) => flash(id, 'repaint'));
    boardDocs();
    if (st.drawer === 'ir') drawer('ir', { param: name });
  }
  function flash(id, cls) { const el = st.render && st.render.els[id]; if (!el) return; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 900); }

  /* ---------- the drawer: source, IR, docs (agent.js adds the agent) ---------- */
  const panes = {};
  function drawer(which, arg) {
    const d = $('#drawer');
    if (!which) { d.classList.remove('open'); st.drawer = null; $('#btn-agent').classList.remove('on'); return; }
    st.drawer = which; st.drawerArg = arg;
    d.classList.add('open');
    $('#btn-agent').classList.toggle('on', which === 'agent');
    d.innerHTML = '';
    const tabs = h('div', { class: 'dtabs' }, [['source', '{ } Source'], ['ir', '⌗ IR'], ['docs', 'i Docs'], ['contract', '⧉ For agents'], ['agent', '✦ Agent']].map(([k, l]) => h('button', { class: k === which ? 'on' : '', text: l, onclick: () => drawer(k, k === 'docs' ? st.drawerArg : undefined) })));
    tabs.append(h('button', { class: 'x', text: '✕', title: 'close', onclick: () => drawer(null) }));
    const pane = h('div', { class: 'dpane' });
    d.append(tabs, pane);
    (panes[which] || (() => pane.append(h('div', { class: 'muted', text: 'loading…' }))))(pane, arg);
  }
  panes.source = function (pane) {
    const doc = st.boards[st.cur] || {};
    const openedAt = doc.at;   // SLOP3-057: save only onto the board this source was opened from
    const src = st.preview !== null ? st.preview : doc.source || '';
    const gut = h('div', { class: 'gut' });
    const ta = h('textarea', { spellcheck: 'false', 'aria-label': 'board source' });
    ta.value = src;
    const lines = () => { gut.textContent = ta.value.split('\n').map((_, i) => i + 1).join('\n'); };
    ta.addEventListener('input', lines); ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; });
    lines();
    const diag = h('div', { class: 'diag', hidden: true });
    const run = async () => {
      diag.hidden = true;
      try { evaluate(ta.value).board.build({ runs: runIds(), params: paramsFor(st.cur) }); diag.className = 'diag ok'; diag.textContent = '✓ builds'; diag.hidden = false; }
      catch (e) { diag.className = 'diag err'; diag.textContent = errText(e); diag.hidden = false; return false; }
      await openBoard(st.cur, { source: ta.value });
      return true;
    };
    const save = async () => {
      const ok = await run(); if (!ok) return;
      const name = st.board.name;
      const snap = await st.db.doc('boards/' + name).get(), fresh = snap.exists ? snap.data() : null;
      if (fresh && name === doc.name && fresh.at !== openedAt) { R.toast('not saved: ' + name + ' changed since you opened its source (saved by ' + (fresh.by || '?') + ' at ' + R.clock(fresh.at) + '). Copy your text, reopen the source and merge.', 'bad'); return; }
      await st.db.doc('boards/' + name).set(withFacts(Object.assign({}, fresh || st.boards[name] || {}, { name, title: st.board.title, group: st.board.group || (st.boards[name] || {}).group || '', source: ta.value, overrides: (st.boards[name] || {}).overrides || [], at: Date.now(), by: st.me })));
      st.preview = null; R.toast('saved ' + name);
      location.hash = '#/b/' + name;
    };
    ta.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); run(); }
      if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); }
      if (e.key === 'Tab' && !ac.el.parentNode) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); }
    });
    const ed = h('div', { class: 'editor' }, [gut, ta]);
    const ac = autocomplete(ta, ed);
    pane.append(
      h('div', { class: 'row-btns' }, [h('button', { class: 'btn primary', text: '▶ Run  ⌘↵', onclick: run }), h('button', { class: 'btn', text: 'Save  ⌘S', onclick: save }),
        st.preview !== null ? h('button', { class: 'btn', text: 'Revert', onclick: () => openBoard(st.cur) }) : null,
        h('span', { class: 'muted small', text: 'type . for completions: components, query methods, e.data fields from your events' })]),
      ed, diag,
      h('details', null, [h('summary', { class: 'muted small', text: 'Grammar' }), grammarView()]));
  };
  function errText(e) {
    let line = '';
    const m = /<anonymous>:(\d+):(\d+)/.exec(e.stack || '');
    if (m) line = ' (line ' + (Number(m[1]) - 2) + ')';
    return (e.name === 'SyntaxError' ? 'SyntaxError: ' : '') + e.message + line;
  }
  function grammarView() {
    const g = (st.scope || D.create(env())).grammar();
    const box = h('div', { class: 'small' });
    Object.keys(g.components).forEach((k) => box.append(h('div', { style: 'margin:6px 0' }, [h('b', { class: 'mono', text: 'ui.' + k }), ' ', h('span', { class: 'muted', text: g.components[k].doc }), h('div', { class: 'mono muted', text: g.components[k].methods.map((m) => '.' + m.split(':')[0]).join(' ') })])));
    box.append(h('div', { style: 'margin-top:10px' }, [h('b', { text: 'Queries' })]), h('pre', { class: 'yaml', text: g.query.join('\n') }));
    box.append(h('div', { style: 'margin-top:10px' }, [h('b', { text: 'Fragments' })]), h('pre', { class: 'yaml', text: C.yaml(g.fragments) }));
    return box;
  }
  // completions from the grammar, the query methods, and the fields the OG actually sends
  function autocomplete(ta, host) {
    const box = h('div', { class: 'ac' });
    let items = [], sel = 0, from = 0;
    const g = () => (st.scope || D.create(env())).grammar();
    function context() {
      const pos = ta.selectionStart, text = ta.value.slice(0, pos);
      const m = /([\w$.]*)\.(\w*)$/.exec(text);
      if (!m) return null;
      const word = m[2], base = m[1];
      from = pos - word.length;
      let depth = 0, i = text.length - word.length - 1;
      for (; i >= 0; i--) { const ch = text[i]; if (ch === ')') depth++; else if (ch === '(') { if (!depth) break; depth--; } else if ((ch === ';' || ch === '\n' && text[i + 1] !== ' ' && text[i + 1] !== '.' && text[i + 1] !== '\t') && !depth) break; }
      const chain = text.slice(i + 1, text.length - word.length);
      const list = [];
      const GR = g();
      const add = (name, doc) => list.push({ name, doc });
      if (/(^|[^\w.])ui\.$/.test(chain.trim() ? ' ' + chain.trim() : '') || base === 'ui') Object.keys(GR.components).forEach((k) => add(k.indexOf('.') > 0 ? k : k + '(', GR.components[k].doc));
      else if (base === 'ui.chart') ['line(', 'bar(', 'area('].forEach((k) => add(k, GR.components['chart.' + k.slice(0, -1)].doc));
      else if (base === 'param') GR.params.forEach((p) => add(p.split('(')[0] + '(', p));
      else if (base === 'tap') [['events(', 'events of a type (or glob, or list)'], ['derived(', 'rows a handler keeps'], ['runs()', 'the runs'], ['query(', 'a saved query'], ['board(', 'a registered board']].forEach((x) => add(x[0], x[1]));
      else if (base === 'x') [['count()', 'count rows'], ['countDistinct(', 'distinct values'], ['when(', 'expr when cond, else true'], ['and(', ''], ['or(', ''], ['not(', ''], ['runStart(', 'the first ts of a run'], ['now()', '']].forEach((x) => add(x[0], x[1]));
      else if (/(^|\W)e\.data$/.test(base) || /(^|\W)[a-z]\.data$/.test(base)) {
        const tys = []; let mm; const re = /events\(\s*['"]([\w.*:-]+)['"]/g;
        while ((mm = re.exec(ta.value.slice(0, pos)))) tys.push(mm[1]);
        const types = st.extra.types || {};
        const seen = {};
        Object.keys(types).filter((t) => !tys.length || tys.some((x) => C.globRe(x).test(t))).forEach((t) => Object.keys(types[t].fields || {}).forEach((f) => { if (!seen[f]) { seen[f] = 1; const x = types[t].fields[f]; add(f, x.type + (x.note ? ' · ' + x.note : '') + ' · ' + t); } }));
      } else if (/(^|\W)e$/.test(base)) ['seq', 'ts', 'run', 'source', 'type', 'data'].forEach((k) => add(k, 'event column'));
      else {
        const k = /ui\.(chart\.\w+|\w+)\(/.exec(chain);
        if (k && GR.components[k[1]]) { GR.components[k[1]].methods.concat(GR.common).forEach((mx) => add(mx.split(':')[0] + '(', mx.split(': ')[1] || '')); Object.keys(GR.fragments).forEach((f) => GR.fragments[f].methods.forEach((mx) => add(mx.split(':')[0] + '(', 'fragment ' + f + (mx.indexOf(':') > 0 ? ': ' + mx.split(': ')[1] : '')))); }
        else if (/(tap\.events|tap\.derived|events|derived)\(|\b(q|faults|lat|slow|spans|allocs|rq|st|alerts|bad|builds)\b/.test(chain)) GR.query.slice(1).join(' ').match(/\.(\w+)\(/g).filter((v, i, a) => a.indexOf(v) === i).forEach((mx) => add(mx.slice(1), 'query'));
        else if (/dash\(/.test(chain)) ['title(', 'group(', 'params(', 'view(', 'on(', 'doc(', 'register()'].forEach((x) => add(x, 'board'));
        else if (/handler(\.spans)?\(/.test(chain)) ['on(', 'where(', 'key(', 'reduce(', 'const(', 'version(', 'retain(', 'doc(', 'start(', 'end(', 'by(', 'fields(', 'install()'].forEach((x) => add(x, 'handler'));
      }
      return list.filter((x) => x.name.toLowerCase().indexOf(word.toLowerCase()) === 0).slice(0, 40);
    }
    function show() {
      items = context() || [];
      if (!items.length) { box.remove(); return; }
      sel = 0; box.innerHTML = '';
      items.forEach((it, i) => { const d = h('div', { class: i ? '' : 'on' }, [h('b', { text: it.name }), h('span', { text: it.doc || '' })]); d.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); }); box.append(d); });
      const lines = ta.value.slice(0, ta.selectionStart).split('\n');
      box.style.top = Math.min(host.clientHeight - 40, (lines.length) * 18.6 + 12 - ta.scrollTop) + 'px';
      box.style.left = Math.min(host.clientWidth - 320, 44 + lines[lines.length - 1].length * 7.2) + 'px';
      host.append(box);
    }
    function pick(i) { const it = items[i]; if (!it) return; ta.setRangeText(it.name, from, ta.selectionStart, 'end'); box.remove(); ta.dispatchEvent(new Event('input')); ta.focus(); }
    ta.addEventListener('input', (e) => { if (e.inputType === 'insertText' && (e.data === '.' || /\w/.test(e.data))) show(); else if (e.inputType) box.remove(); });
    ta.addEventListener('keydown', (e) => {
      if (!box.parentNode) { if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); show(); } return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; Array.from(box.children).forEach((d, i) => d.classList.toggle('on', i === sel)); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); pick(sel); }
      else if (e.key === 'Escape') box.remove();
    }, true);
    ta.addEventListener('blur', () => setTimeout(() => box.remove(), 150));
    return { el: box };
  }
  panes.ir = function (pane, arg) {
    const ir = st.ir;
    if (!ir) { pane.append(h('div', { class: 'muted', text: 'No board built.' })); return; }
    const pick = h('select');
    pick.append(h('option', { value: '', text: 'explain: what reruns when…' }));
    ir.params.forEach((p) => pick.append(h('option', { value: 'param:' + p.name, text: 'param ' + p.name + ' changes', selected: arg && arg.param === p.name })));
    const types = {}; Object.keys(ir.queries).forEach((q) => (ir.queries[q].reads.types || []).forEach((t) => { types[t] = 1; }));
    Object.keys(types).forEach((t) => pick.append(h('option', { value: 'type:' + t, text: 'a ' + t + ' event arrives', selected: arg && arg.type === t })));
    const out = h('div');
    const show = () => {
      out.innerHTML = '';
      st.render && Object.keys(st.render.els).forEach((id) => st.render.els[id].classList.remove('rerun', 'repaint'));
      if (!pick.value) return;
      const [k, v] = [pick.value.slice(0, pick.value.indexOf(':')), pick.value.slice(pick.value.indexOf(':') + 1)];
      const ex = ir.explain(k === 'param' ? { param: v } : { type: v });
      out.append(h('dl', { class: 'kv-list' }, [h('dt', { text: 'rerun (SQL)' }), h('dd', { class: 'mono', text: ex.rerun.join(', ') || '—' }), h('dt', { text: 'repaint (▶)' }), h('dd', { class: 'mono', text: ex.repaint.join(', ') || '—' }), h('dt', { text: 'untouched' }), h('dd', { class: 'mono', text: ex.skip.join(', ') || '—' }), h('dt', { text: 'statements' }), h('dd', { class: 'mono', text: String(ex.statements) })]));
      if (st.render) { ex.rerun.forEach((id) => st.render.els[id] && st.render.els[id].classList.add('rerun')); ex.repaint.forEach((id) => st.render.els[id] && st.render.els[id].classList.add('repaint')); }
    };
    pick.addEventListener('change', show);
    const doc = st.boards[st.cur] || {};
    const ovs = doc.overrides || [];
    pane.append(
      h('div', { class: 'row-btns' }, [pick]), out,
      h('h4', { style: 'margin:6px 0 0', text: 'Nodes and queries' }), h('pre', { class: 'yaml', text: ir.toYAML() }),
      h('h4', { style: 'margin:6px 0 0', text: 'Edges' }), h('div', null, ir.edges.map((e) => h('span', { class: 'edge' + (e[2] && e[2].runtime ? ' rt' : ''), text: e[0] + ' → ' + e[1] + (e[2] && e[2].runtime ? ' ▶' : '') }))),
      h('h4', { style: 'margin:6px 0 0', text: 'Overrides (' + ovs.length + ')' }),
      ovs.length ? h('ol', { class: 'ov-list' }, ovs.map((o, i) => h('li', null, [o.op + ' ' + (o.at || o.id || '') + (o.value !== undefined ? ' = ' + JSON.stringify(o.value) : '') + (o.src ? ' ' + o.src : '') + (o.after ? ' after ' + o.after : o.before ? ' before ' + o.before : o.into ? ' into ' + o.into : '') + (o.by ? ' · ' + o.by : '') + ' ', h('button', { class: 'mini', text: 'remove', onclick: () => setOverrides(ovs.filter((_, j) => j !== i)) })]))) : h('div', { class: 'muted small', text: 'None. The agent’s changes in Auto or Ask mode land here, beside the source.' }),
      ovs.length ? h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: 'Clear overrides', onclick: () => setOverrides([]) })]) : null);
    if (arg) show();
  };
  async function setOverrides(ovs) {
    const doc = st.boards[st.cur]; if (!doc) return;
    await st.db.doc('boards/' + st.cur).set(withFacts(Object.assign({}, doc, { overrides: ovs, at: Date.now() })));
  }
  panes.docs = function (pane, id) {
    const ir = st.ir, n = ir && ir.nodes[id];
    if (!n) { pane.append(h('div', { class: 'muted', text: 'Click the i on a panel for its docs, its query and what it depends on.' })); return; }
    const c = st.render.ctx(n, st.render.rowsOf(id) || []);
    c.value = st.render.vals[id];
    const d = evalDocs(n.docs, c);
    const q = n.query && ir.queries[n.query];
    const edges = ir.edges.filter((e) => e[1] === id || (q && e[1] === n.query));
    const card = h('div', { class: 'doccard' }, [
      h('div', { class: 'kind', text: n.kind + ' · ' + id }), h('h4', { text: n.title || n.attrs.label || id }),
      h('div', { class: 'muted', text: D.KIND_DOCS[n.kind] || '' }),
      d.summary ? h('p', { text: d.summary }) : null, d.body ? h('div', { html: R.md(d.body) }) : null,
      d.facts.length ? h('ul', { class: 'facts' }, d.facts.map((f) => h('li', { text: f }))) : null,
    ]);
    pane.append(card);
    if (q) pane.append(h('h4', { style: 'margin:4px 0 0', text: 'Query ' + n.query + (q.window ? ' · percentiles in SQL (window functions)' : '') }), h('pre', { class: 'yaml', text: q.src || '' }), h('pre', { class: 'yaml', text: q.sql + '\n-- args: ' + JSON.stringify(q.args) }), h('div', { class: 'small muted', text: 'reads ' + q.reads.types.concat(q.reads.views.map((v) => 'view ' + v)).join(', ') + (q.params.length ? ' · params ' + q.params.join(', ') : '') + ' · ' + (st.data[n.query] || []).length + ' rows' }));
    const lam = Object.keys(n.fns).filter((k) => typeof n.fns[k] === 'function');
    if (lam.length || n.rules.length) pane.append(h('h4', { style: 'margin:4px 0 0', text: 'Runtime lambdas ▶' }), h('div', null, lam.concat(n.rules.length ? ['rule'] : []).map((k) => h('span', { class: 'edge rt', text: k.replace('format:', 'format ') }))));
    if (edges.length) pane.append(h('h4', { style: 'margin:4px 0 0', text: 'Edges in' }), h('div', null, edges.map((e) => h('span', { class: 'edge' + (e[2] && e[2].runtime ? ' rt' : ''), text: e[0] + ' → ' + e[1] + (e[2] && e[2].runtime ? ' (repaint)' : '') }))));
    if (n.uses.length) pane.append(h('h4', { style: 'margin:4px 0 0', text: 'Fragments' }), h('div', null, n.uses.map((u) => { const f = st.scope.frags[u]; return h('div', { class: 'small' }, [h('b', { text: u }), ' ', (f && f.docs[0] && f.docs[0].summary) || '', ' · attrs ', h('span', { class: 'mono', text: JSON.stringify(Object.keys(f ? f.attrs : {}).reduce((o, k) => { const v = n.attrs[k]; o[k] = v && v._isParam ? 'p.' + v.name + ' = ' + ir.values[v.name] : v; return o; }, {})) })]); })));
    pane.append(h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: '✦ Ask the agent about ' + id, onclick: () => { drawer('agent', { about: id }); } })]));
  };

  /* ---------- the board's contract, for whoever instruments a program (SLOP3-058) ---------- */
  // the mount the visitor opened (the page runs framed on a sandbox origin; the shell tells it
  // its address): the API routes live under it. null under a server without pageUrl.
  const mountBase = () => { const u = st.slop && typeof st.slop.pageUrl === 'function' ? st.slop.pageUrl() : ''; return u ? u.replace(/\/+$/, '') : null; };
  async function contractOf(name) {
    const base = mountBase();
    const doc = st.boards[name];
    const facts = doc ? factsFor(doc) : null;
    if (doc && !facts) throw new Error('board ' + name + ' does not build: open its source to see why');
    const c = await call('contract', { board: name, facts, endpoints: base ? [{ url: base + '/api/events', method: 'POST', allowed: 'yes', auth: 'Authorization: Bearer <a slop token> (slop tap <store> endpoint says whether this mount takes it)' }] : [] });
    return Object.assign(c, { markdown: TapContract.markdown(c) });
  }
  // the clipboard: navigator.clipboard needs a secure context and the frame's clipboard-write
  // permission (slop's app frame allows it); without them, a selected textarea and execCommand
  function copyByCommand(text) {
    const ta = h('textarea', { style: 'position:fixed;top:-1000px;opacity:0' });
    ta.value = text; document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    if (!ok) throw new Error('the browser refused to copy');
  }
  async function copyText(text, what) {
    try {
      try { await navigator.clipboard.writeText(text); } catch (e) { copyByCommand(text); }
      R.toast('copied ' + what);
    } catch (e) { R.toast('could not copy ' + what + ': ' + e.message, 'bad'); }
  }
  panes.contract = async function (pane) {
    const name = st.cur;
    if (!name || !st.boards[name]) { pane.append(h('div', { class: 'muted', text: 'Open a saved board: its contract says what to send it.' })); return; }
    const wait = h('div', { class: 'muted', text: 'building the contract…' });
    pane.append(wait);
    let c;
    try { c = await contractOf(name); } catch (e) { wait.textContent = 'contract: ' + e.message; return; }
    if (st.drawer !== 'contract' || st.cur !== name) return;
    wait.remove();
    const cmd = 'slop tap ' + c.store + ' board contract ' + name;
    const base = mountBase(), url = base ? base + '/api/boards/' + name + '/contract' : null;
    pane.append(h('div', { class: 'ctr-head' }, [
      h('p', { class: 'small', text: 'Everything a coding agent needs to send this board its data: the event types and fields it reads, what they mean, how to send them, and whether what arrived matches. Copy it into the agent’s prompt, or point the agent at the command or URL.' }),
      h('div', { class: 'row-btns' }, [
        h('button', { class: 'btn primary', text: '⧉ Copy for an agent', title: 'the contract as markdown', onclick: () => copyText(c.markdown, 'the contract (' + c.markdown.split('\n').length + ' lines)') }),
        h('button', { class: 'btn', text: 'Copy command', title: cmd, onclick: () => copyText(cmd, 'the command') }),
        url ? h('button', { class: 'btn', text: 'Copy URL', title: url + ' (GET with a bearer token, on a mount whose API allows it)', onclick: () => copyText(url, 'the URL') }) : null,
      ]),
      st.preview !== null ? h('div', { class: 'warn small', text: 'This is the saved board’s contract; your unsaved preview is not in it.' }) : null,
    ]));
    if (c.doc) pane.append(h('div', { class: 'doccard' }, [h('p', { text: c.doc.summary }), c.doc.body ? h('div', { html: R.md(c.doc.body) }) : null]));
    const STATUS = { ok: 'st-live', 'not seen': '', 'not declared': 'st-error', 'kind differs': 'st-error' };
    c.types.forEach((t) => {
      if (t.glob) { pane.append(h('div', { class: 'small muted', text: t.panels.join(', ') + ' read every type matching ' + t.type })); return; }
      const sub = [t.declared ? 'declared by ' + t.declaredBy.map((x) => x.replace(/^board:/, 'board ')).join(', ') : 'not declared: kinds come from how the board uses each field',
        t.seen ? t.seen.n + ' seen' : 'never seen', t.run === 'required' ? 'needs a run' : t.run === 'selected' ? 'the board picks a run' : ''].filter(Boolean).join(' · ');
      const card = h('div', { class: 'doccard ctr-type' }, [
        h('div', { class: 'kind', text: sub }),
        h('h4', null, [h('code', { text: t.type }), t.summary ? ' — ' + t.summary : '']),
        t.body ? h('div', { class: 'small', html: R.md(t.body) }) : null,
      ]);
      if (t.fields.length) {
        card.append(h('div', { class: 'tbl-wrap' }, [h('table', { class: 'tbl' }, [
          h('thead', null, [h('tr', null, ['field', 'kind', 'unit', 'meaning', 'read by', 'seen', ''].map((x) => h('th', { text: x })))]),
          h('tbody', null, t.fields.map((f) => h('tr', { class: f.status === 'ok' || f.status === 'not seen' ? '' : 'tone-bad' }, [
            h('td', null, [h('code', { text: f.name })]),
            h('td', { class: f.kindFrom === 'declared' ? '' : 'cell-dim', title: f.kindFrom ? 'from ' + (f.kindFrom === 'use' ? 'how the board uses it' : f.kindFrom === 'seen' ? 'the events seen' : 'the declaration') : '', text: f.kind }),
            h('td', { text: f.unit || '' }),
            h('td', { text: [f.doc, f.example !== undefined ? 'e.g. ' + JSON.stringify(f.example) : '', f.values ? 'one of ' + f.values.join(', ') : '', f.required ? 'required' : ''].filter(Boolean).join('; ') }),
            h('td', { class: 'small', text: f.used.map((u) => u.panel + ' ' + u.use).join('; ') || '—' }),
            h('td', { class: 'cell-dim', text: f.seen ? f.seen.kind : '—' }),
            h('td', null, [h('span', { class: 'pill ' + (STATUS[f.status] || ''), text: f.status })]),
          ]))),
        ])]));
      } else card.append(h('div', { class: 'small muted', text: 'Read for its count only: no fields.' }));
      if (t.alsoSeen.length) card.append(h('div', { class: 'small muted', text: 'Also in the events, not read here: ' + t.alsoSeen.join(', ') }));
      const i = c.send.examples.findIndex((e) => e.type === t.type);
      if (i >= 0) card.append(h('pre', { class: 'yaml', text: c.send.push[i] + '\n' + TapContract.exampleLine(c.send.examples[i], t) }));
      pane.append(card);
    });
    if (c.views.length) pane.append(h('div', { class: 'doccard' }, [h('h4', { text: 'Views (handlers)' }), h('ul', { class: 'facts' }, c.views.map((v) => h('li', { text: v.view + ': ' + (v.handler ? 'reduces ' + (v.on.join(', ') || 'events') : 'no handler installed') + ' → ' + v.panels.join(', ') })))]));
    if (c.warnings.length) pane.append(h('div', { class: 'doccard' }, [h('h4', { text: 'Warnings' }), h('ul', { class: 'facts' }, c.warnings.map((w) => h('li', { class: 'warn', text: w })))]));
    pane.append(h('details', null, [h('summary', { class: 'small', text: 'The markdown an agent gets' }), h('pre', { class: 'yaml', text: c.markdown })]));
  };
  // the page agent's ws.contract
  st.contractOf = contractOf;

  /* ---------- side bar ---------- */
  const GROUPS = ['start', 'kernel', 'boot', 'og', 'compare', ''];
  function side() {
    const nav = $('#side'); nav.innerHTML = '';
    nav.append(h('a', { href: '#/examples', class: st.view === 'examples' ? 'on' : '' }, [h('span', { class: 'ic', text: '◇' }), 'Examples']));
    nav.append(h('a', { href: '#/explore', class: st.view === 'explore' ? 'on' : '' }, [h('span', { class: 'ic', text: '⌕' }), 'Explorer']));
    const nt = Object.keys(st.tiles || {}).length;
    nav.append(h('a', { href: '#/tiles', class: st.view === 'tiles' ? 'on' : '' }, [h('span', { class: 'ic', text: '⊞' }), 'Tiles', nt ? h('span', { class: 'ov', text: String(nt) }) : null]));
    const byGroup = {};
    Object.keys(st.boards).forEach((k) => { const b = st.boards[k]; const g = b.group || ''; (byGroup[g] = byGroup[g] || []).push(b); });
    const order = (b) => { const i = CAT.boards.findIndex((x) => x.name === b.name); return i < 0 ? 1000 : i; };
    GROUPS.concat(Object.keys(byGroup).filter((g) => GROUPS.indexOf(g) < 0)).forEach((g) => {
      const list = byGroup[g]; if (!list) return;
      nav.append(h('h3', { text: g || 'boards' }));
      list.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)).forEach((b) => nav.append(h('a', { href: '#/b/' + b.name, class: st.view === 'board' && st.cur === b.name ? 'on' : '' }, [h('span', { class: 'ic', text: '▦' }), b.title || b.name, (b.overrides || []).length ? h('span', { class: 'ov', title: 'overrides', text: '+' + b.overrides.length }) : null])));
    });
    nav.append(h('button', { class: 'btn new', text: '+ New board', onclick: newBoard }));
  }
  async function newBoard() {
    let name = 'board-' + (Object.keys(st.boards).length + 1);
    while (st.boards[name]) name += 'x';
    const src = "const run = param.select('run', tap.runs().latest(20), { default: 'latest' })\n\ndash('" + name + "')\n  .title('New board')\n  .params(run)\n  .view(ui.grid(\n    ui.stat(tap.events().run(run).count()).label('Events').id('n'),\n    ui.tail(tap.events().run(run)).title('Events').id('tail').span(2),\n  ).cols(3))\n  .register()\n";
    await st.db.doc('boards/' + name).set(withFacts({ name, title: 'New board', group: '', source: src, overrides: [], at: Date.now(), by: st.me }));
    st.drawer = 'source';
    location.hash = '#/b/' + name;
  }

  /* ---------- examples ---------- */
  async function installExamples(names) {
    const s = D.create(env());
    const hs = names ? CAT.handlersFor(names) : Object.keys(CAT.handlers);
    for (const k of hs) { try { await s.evaluate('return (' + CAT.handlers[k].source + ');'); } catch (e) { R.toast('handler ' + k + ': ' + e.message, 'bad'); } }
    const list = names ? CAT.boards.filter((b) => names.indexOf(b.name) >= 0) : CAT.boards;
    for (const b of list) await st.db.doc('boards/' + b.name).set(withFacts({ name: b.name, title: b.title, group: b.group, source: b.source, overrides: (st.boards[b.name] || {}).overrides || [], example: true, at: Date.now(), by: st.me }));
    R.toast('installed ' + list.length + ' board' + (list.length > 1 ? 's' : '') + (hs.length ? ' and ' + hs.length + ' handler' + (hs.length > 1 ? 's' : '') : ''));
    refreshState();
  }
  async function seed(btn) {
    btn.disabled = true;
    const plan = SC.seedPlan(Date.now());
    let n = 0;
    for (const p of plan) {
      if (p.runStart) await call('runStart', p.runStart);
      for (let i = 0; i < p.events.length; i += 2000) { const r = await call('batch', { events: p.events.slice(i, i + 2000), source: p.source }); n += r.n; btn.textContent = 'Seeding… ' + R.fmtNum(n); }
    }
    for (const t of Object.keys(SC.TYPE_NOTES)) await call('describe', { type: t, summary: SC.TYPE_NOTES[t][0], fields: SC.TYPE_NOTES[t][1] });
    btn.textContent = 'Seeded ' + R.fmtNum(n) + ' events'; btn.disabled = false;
    refreshState(true);
  }
  function examples() {
    st.view = 'examples'; st.ir = null; st.render = null; side();
    const main = $('#main'); main.innerHTML = '';
    const page = h('div', { class: 'page' });
    const installed = (n) => !!st.boards[n];
    page.append(h('div', { class: 'hero' }, [
      h('h2', { text: 'Examples' }),
      h('div', { class: 'muted', text: 'Each board reads telemetry a kernel-instrumenting coding agent (the OG) might push. Install them, then feed them: from the CLI with the commands on each card, or from here with demo data.' }),
      h('div', { class: 'row-btns' }, [
        h('button', { class: 'btn primary', text: 'Install all ' + CAT.boards.length + ' boards and ' + Object.keys(CAT.handlers).length + ' handlers', onclick: async (e) => { e.target.disabled = true; await installExamples(null); e.target.disabled = false; } }),
        h('button', { class: 'btn', text: 'Seed demo data', onclick: (e) => seed(e.target) }),
        h('button', { class: 'btn', text: '▶ Live demo: kernel, 5 min', onclick: async () => { await call('simStart', { scenario: 'kernel', seconds: 300 }); R.toast('the actor pushes a running guest, one slice a second'); } }),
        h('button', { class: 'btn', text: '■ Stop', onclick: async () => { await call('simStop', {}); R.toast('stopped'); } }),
      ]),
      h('pre', { class: 'yaml', text: '# the same from a shell (slop tap is the verbs alias; <store> is this store)\nslop tap <store> examples install --all\nslop tap <store> demo seed\nslop tap <store> demo live kernel --seconds 300\nslop tap <store> push mm.fault --set cpu=2 --set lat_us=140 --set kind=minor' }),
    ]));
    const cards = h('div', { class: 'cards' });
    CAT.boards.forEach((b) => cards.append(h('div', { class: 'card' }, [
      h('div', { class: 'grp', text: b.group }),
      h('h3', null, [b.title, installed(b.name) ? h('span', { class: 'pill st-live', text: 'installed' }) : null]),
      h('div', { class: 'muted', text: b.summary }),
      b.handlers ? h('div', { class: 'hs', text: 'handlers: ' + b.handlers.join(', ') }) : null,
      h('pre', { text: b.feed.join('\n') }),
      h('div', { class: 'row-btns' }, [
        h('button', { class: 'btn', text: installed(b.name) ? 'Reinstall' : 'Install', onclick: () => installExamples([b.name]) }),
        installed(b.name) ? h('a', { class: 'btn', href: '#/b/' + b.name, text: 'Open →' }) : null,
        h('details', null, [h('summary', { class: 'small muted', text: 'source' }), h('pre', { text: b.source })]),
      ]),
    ])));
    page.append(cards);
    page.append(h('h3', { text: 'Handlers' }), h('div', { class: 'cards' }, Object.keys(CAT.handlers).map((k) => h('div', { class: 'card' }, [h('h3', { text: k }), h('div', { class: 'muted', text: CAT.handlers[k].summary }), h('pre', { text: CAT.handlers[k].source })]))));
    main.append(page);
  }

  /* ---------- explorer ---------- */
  async function explore(type) {
    st.view = 'explore'; st.ir = null; st.render = null; side();
    await refreshState(true);
    const types = st.extra.types;
    const keys = Object.keys(types).sort((a, b) => types[b].n - types[a].n);
    type = type || keys[0];
    const main = $('#main'); main.innerHTML = '';
    const page = h('div', { class: 'page' });
    const list = h('div', { class: 'typelist panel', style: 'padding:6px' }, keys.map((k) => h('a', { href: '#/explore/' + encodeURIComponent(k), class: k === type ? 'on' : '' }, [k, h('small', { text: R.fmtNum(types[k].n) })])));
    const right = h('div', { style: 'display:grid;gap:14px;min-width:0' });
    page.append(h('div', { class: 'split' }, [list, right]));
    main.append(page);
    if (!type) { right.append(h('div', { class: 'empty', text: 'No events yet. Push some: slop tap <store> push og.note --set text=hello' })); return; }
    const ty = types[type];
    const fields = Object.keys(ty.fields || {}).sort();
    right.append(h('section', { class: 'panel' }, [h('header', { class: 'panel-head' }, [h('span', { class: 'panel-title mono', text: type }), h('span', { class: 'muted small', text: R.fmtNum(ty.n) + ' events · ' + R.fmtNum(ty.rate) + '/s · first ' + R.clock(ty.first) + ' · last ' + R.clock(ty.last) })]),
      h('div', { class: 'panel-body' }, [ty.summary ? h('p', { text: ty.summary }) : h('p', { class: 'muted', text: 'No summary yet: slop tap <store> describe ' + type + ' --summary "…" --field "name=note"' }),
        h('table', { class: 'tbl' }, [h('thead', null, [h('tr', null, ['field', 'type', 'range', 'example', 'note'].map((k) => h('th', { text: k })))]), h('tbody', null, fields.map((f) => { const x = ty.fields[f]; return h('tr', null, [h('td', { class: 'mono', text: 'e.data.' + f }), h('td', { class: 'mono', text: x.type }), h('td', { class: 'mono', text: x.min !== undefined ? R.fmtNum(x.min) + ' … ' + R.fmtNum(x.max) : '' }), h('td', { class: 'mono', text: String(x.example).slice(0, 40) }), h('td', { text: x.note || '' })]); }))])])]));
    const peek = await call('peek', { type, n: 6 }).catch(() => []);
    right.append(h('section', { class: 'panel' }, [h('header', { class: 'panel-head' }, [h('span', { class: 'panel-title', text: 'Newest ' + peek.length })]), h('div', { class: 'panel-body' }, [h('pre', { class: 'yaml', text: C.yaml(peek.map((e) => ({ seq: e.seq, at: R.clock(e.ts, true), run: e.run, data: e.data }))) })])]));
    // a query console in the DSL
    const num = fields.find((f) => ty.fields[f].type === 'int' || ty.fields[f].type === 'number');
    const start = num ? "tap.events('" + type + "')\n  .bucket('10s')\n  .agg({ n: x.count(), p95: e => e.data." + num + '.p(95) })' : "tap.events('" + type + "').latest(20)";
    const ta = h('textarea', { spellcheck: 'false', style: 'width:100%;min-height:96px;font:12px/1.5 var(--mono);border:1px solid var(--line);border-radius:8px;padding:8px;background:var(--tint)' });
    ta.value = start;
    const out = h('div');
    const runQ = async (explainOnly) => {
      out.innerHTML = '';
      let q;
      try { q = D.create(env()).evaluate('return (' + ta.value + ');'); if (!q || !q._isQuery) throw new TypeError('the code must evaluate to a query'); }
      catch (e) { out.append(h('div', { class: 'diag err', text: e.message })); return; }
      const c = q.toSQL({});
      out.append(h('pre', { class: 'yaml', text: c.sql + '\n-- args: ' + JSON.stringify(c.args) }));
      if (explainOnly) return;
      try {
        const r = await call('query', { sql: c.sql, args: c.args });
        const rows = C.applyPost(q.spec(), C.shapeRows(q.spec(), r.rows), { params: {} });
        const ir = { nodes: { t: { id: 't', kind: 'table', attrs: {}, fns: {}, docs: [], rules: [], marks: [], uses: [], children: [], query: 'q', runtimeParams: [] } }, order: ['t'], queries: { q: { nodes: ['t'] } }, values: {}, root: 't', edges: [] };
        const host = h('div');
        out.append(host);
        const rr = new R.BoardRender(host, { ir, data: { q: rows }, extra: st.extra });
        rr.mount();
      } catch (e) { out.append(h('div', { class: 'diag err', text: e.message })); }
    };
    ta.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); runQ(); } });
    const qname = h('input', { type: 'text', placeholder: 'query name', style: 'border:1px solid var(--line);border-radius:7px;padding:3px 8px' });
    right.append(h('section', { class: 'panel' }, [h('header', { class: 'panel-head' }, [h('span', { class: 'panel-title', text: 'Query console' }), h('span', { class: 'muted small', text: 'Tap’s query DSL, compiled to SQL in the page, run read-only in the actor' })]),
      h('div', { class: 'panel-body', style: 'display:grid;gap:8px' }, [ta, h('div', { class: 'row-btns' }, [h('button', { class: 'btn primary', text: '▶ Run  ⌘↵', onclick: () => runQ() }), h('button', { class: 'btn', text: 'SQL', onclick: () => runQ(true) }), qname, h('button', { class: 'btn', text: 'Save query', onclick: async () => { if (!/^[a-z][\w-]*$/.test(qname.value)) { R.toast('a query name is a lowercase word', 'bad'); return; } await st.db.doc('queries/' + qname.value).set({ name: qname.value, source: ta.value, by: st.me, at: Date.now() }); R.toast('saved queries/' + qname.value + ': tap.query(\'' + qname.value + '\')'); } })]), out])]));
    runQ();
  }

  /* ---------- routing ---------- */
  function route() {
    const hsh = decodeURIComponent(location.hash || '');
    let m;
    if (window.TapLive && hsh !== '#/tiles') window.TapLive.leaveTiles();
    if (hsh === '#/tiles' && window.TapLive) return window.TapLive.tilesView();
    if ((m = /^#\/b\/(.+)$/.exec(hsh))) return openBoard(m[1]);
    if (hsh === '#/examples') return examples();
    if ((m = /^#\/explore(?:\/(.+))?$/.exec(hsh))) return explore(m[1]);
    const names = Object.keys(st.boards);
    location.hash = names.length ? '#/b/' + (st.boards['kernel-boot'] ? 'kernel-boot' : names[0]) : '#/examples';
  }

  /* ---------- start ---------- */
  async function start() {
    const theme = localStorage.getItem('tap.theme'); if (theme) document.documentElement.dataset.theme = theme;
    $('#btn-theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; localStorage.setItem('tap.theme', t); if (st.render) st.ir.order.forEach((id) => st.render.paint(id)); };
    $('#btn-agent').onclick = () => drawer(st.drawer === 'agent' ? null : 'agent');
    const use = (n) => (window.claude && claude.use ? claude.use(n).catch(() => null) : Promise.resolve(null));
    const [slop, db, room, user] = await Promise.all([use('slop'), use('db'), use('room'), use('user')]);
    if (!slop || !db) { $('#main').append(h('div', { class: 'board-err', text: 'Tap runs on a slop store (it needs its actor and db).' })); return; }
    st.slop = slop; st.db = db; st.room = room;
    try { const me = user && (await user.me()); st.me = me && (me.name || me.email || me.id); } catch (e) { /* anonymous */ }
    await refreshState(true);
    let first = true;
    const boardsReady = new Promise((res) => {
      db.collection('boards').onSnapshot((snap) => {
        const prev = st.boards; st.boards = {};
        snap.docs.forEach((d) => { const x = d.data(); st.boards[x.name || d.id] = x; });
        if (first) { first = false; res(); return; }
        side();
        // the open board was deleted (b.delete(), board rm): go to the default board
        if (st.view === 'board' && st.cur && prev[st.cur] && !st.boards[st.cur]) { location.hash = '#/'; return; }
        const a = prev[st.cur], b = st.boards[st.cur];
        if (st.view === 'board' && st.preview === null && b && (!a || a.source !== b.source || JSON.stringify(a.overrides) !== JSON.stringify(b.overrides))) openBoard(st.cur);
        if (st.view === 'examples') examples();
      });
    });
    const coll = (name, key) => db.collection(name).onSnapshot((snap) => { st[key] = {}; snap.docs.forEach((d) => { st[key][d.id] = d.data(); }); });
    coll('lib', 'libs'); coll('fragments', 'frags'); coll('queries', 'queries'); coll('notes', 'notes');
    db.collection('tiles').onSnapshot((snap) => { const before = JSON.stringify(st.tiles); st.tiles = {}; snap.docs.forEach((d) => { st.tiles[d.id] = d.data(); }); if (JSON.stringify(st.tiles) === before) return; side(); if (st.view === 'tiles' && window.TapLive) window.TapLive.tilesView(); });
    if (room) room.on('tick', (m) => onTick(m.data));
    await boardsReady;
    window.addEventListener('hashchange', route);
    route();
    setInterval(() => { liveText(); if (!st.ticks.length) refreshState(false); }, 15000);
  }

  window.TapApp = { st, call, env, evaluate, openBoard, drawer, panes, refreshState, installExamples, setOverrides, runIds, build, fetchQueries, boardDocs, setParam, setParamNow, paramsFor, flash, side, tickHooks };
  start();
})();
