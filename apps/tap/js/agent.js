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

  const ag = { cap: null, session: null, mode: localStorage.getItem('tap.agent.mode') || 'ask', log: [], running: false, ctl: null, about: null, applied: [] };

  /* ---------- the workspace ---------- */
  let run = null;   // the run_js call in progress: { pending: [], plan: title|null }
  function mutate(label, apply) {
    if (ag.mode === 'read') throw new Error('read-only mode: ' + label + ' was not done. Ask the person to switch to Ask or Auto.');
    if (ag.mode === 'ask' && run) { run.pending.push({ label, apply, plan: run.plan }); return { planned: label }; }
    return Promise.resolve(apply()).then((r) => { ag.applied.push(label); return r === undefined ? { applied: label } : r; });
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
  function addOp(name, op) {
    const d = boardDoc(name);
    const base = (run && run.virtual[name]) || virt[name] || d.overrides || [];
    const ops = base.concat([Object.assign({}, op, { by: 'agent', ts: Date.now() })]);
    check(name, d.source, ops);   // diagnostics now, before anything is written
    if (run) run.virtual[name] = ops; else virt[name] = ops;
    const label = name + ': ' + op.op + ' ' + (op.at || op.id || (op.src || '').slice(0, 60)) + (op.value !== undefined ? ' = ' + JSON.stringify(op.value) : '') + (op.after ? ' after ' + op.after : op.before ? ' before ' + op.before : '');
    return mutate(label, async () => { await writeBoard(name, { overrides: ops }); delete virt[name]; return { op: op.op, board: name, overrides: ops.length }; });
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
        return addOp(name, Object.assign({ op: 'add', src }, pos(p)));
      },
      remove: (id) => addOp(name, { op: 'remove', id: String(id) }),
      move: (id, p) => addOp(name, Object.assign({ op: 'move', id: String(id) }, pos(p))),
      param: (p) => ({ value: (v) => { if (st.cur !== name) A.openBoard(name); A.setParam(p, v); return { param: p, value: v, note: "the person's view only; not saved to the board" }; } }),
      overrides: () => boardDoc(name).overrides || [],
      ir: () => check(name, boardDoc(name).source, boardDoc(name).overrides).build({ overrides: boardDoc(name).overrides || [], runs: A.runIds(), params: A.paramsFor(name) }).summary(),
      explain: (w) => check(name, boardDoc(name).source, boardDoc(name).overrides).build({ overrides: boardDoc(name).overrides || [], runs: A.runIds(), params: A.paramsFor(name) }).explain(typeof w === 'string' ? (st.extra.types[w] || /\./.test(w) ? { type: w } : { param: w }) : w),
      rows: (id) => { if (st.cur !== name || !st.render) throw new Error('open the board first: ws.open(' + JSON.stringify(name) + ')'); return st.render.rowsOf(id); },
      open: () => { location.hash = '#/b/' + name; return { opened: name }; },
    };
    return self;
  }
  const ws = {
    describe: (o) => describe(o || {}),
    types: () => {
      const t = st.extra.types, out = {};
      Object.keys(t).sort((a, b) => t[b].n - t[a].n).forEach((k) => {
        out[k] = { n: t[k].n, rate: t[k].rate + '/s', summary: t[k].summary || undefined, fields: Object.keys(t[k].fields).sort().map((f) => { const x = t[k].fields[f]; return f + ':' + x.type + (x.min !== undefined ? ' ' + R.fmtNum(x.min) + '…' + R.fmtNum(x.max) : '') + (x.note ? ' (' + x.note + ')' : ''); }).join(', ') };
      });
      return out;
    },
    peek: async (type, n) => (await A.call('peek', { type, n: n || 3 })).map((e) => ({ seq: e.seq, at: R.clock(e.ts, true), run: e.run, data: e.data })),
    sql: async (q, args) => (await A.call('query', { sql: q, args: args || [] })).rows,
    rows: async (q, params) => {
      if (!q || !q._isQuery) throw new Error('ws.rows(query): a query, tap.events(…)… or tap.derived(…)…');
      const c = q.toSQL(params || (st.ir ? st.ir.values : {}));
      const r = await A.call('query', { sql: c.sql, args: c.args });
      return C.applyPost(q.spec(), C.shapeRows(q.spec(), r.rows), { params: params || {} });
    },
    runs: () => st.extra.runs.slice(0, 20).map((r) => ({ id: r.id, n: r.n, started: R.clock(r.started), open: r.open || undefined })),
    boards: () => Object.keys(st.boards).map((k) => ({ name: k, title: st.boards[k].title, group: st.boards[k].group, overrides: (st.boards[k].overrides || []).length || undefined })),
    board: (name) => boardHandle(name || st.cur),
    create: (source) => {
      const b = check('new', source, []);
      if (st.boards[b.name]) throw new Error('board ' + b.name + ' exists; change it with ws.board(' + JSON.stringify(b.name) + ').source(text) or .set/.add');
      return mutate('create board ' + b.name, async () => { await writeBoard(b.name, { source, title: b.title, group: b.group || 'agent', overrides: [], by: 'agent' }); location.hash = '#/b/' + b.name; return { created: b.name }; });
    },
    open: (name) => { boardDoc(name); location.hash = '#/b/' + name; return { opened: name }; },
    install: (hb, opts) => {
      let spec;
      if (typeof hb === 'string') { const s = D.create(A.env({ install: (sp) => { spec = sp; return sp; } })); s.evaluate('return (' + hb.replace(/\.install\(\s*\)\s*;?\s*$/, '') + ').install();'); }
      else if (hb && hb._isHandler) spec = hb.spec();
      else throw new Error('ws.install(handler(name)…): a handler built with handler(…) or handler.spans(…), or its source');
      C.compileHandler(spec);
      return mutate('install handler ' + spec.name + ' v' + (spec.version || 1) + ' on ' + [].concat(spec.on || [spec.spans && spec.spans.start]).join(' '), () => A.call('handlerInstall', Object.assign({ spec }, opts || {})).then((r) => { A.refreshState(); return r; }));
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
      const was = run.plan; run.plan = String(title);
      try { await fn(); } finally { run.plan = was; }
      return { plan: title, ops: run.pending.filter((p) => p.plan === title).length, mode: ag.mode };
    },
    undo: (name) => {
      name = name || st.cur;
      const d = boardDoc(name), ops = d.overrides || [];
      if (!ops.length) throw new Error(name + ' has no overrides to undo');
      return mutate(name + ': undo ' + ops[ops.length - 1].op + ' ' + (ops[ops.length - 1].at || ops[ops.length - 1].id || ''), () => writeBoard(name, { overrides: ops.slice(0, -1) }));
    },
    bake: (name) => { const d = boardDoc(name || st.cur); return { source: d.source, overrides: d.overrides || [], hint: 'write the new source with ws.board(name).source(text, { bake: true }); it is accepted only if it builds to the same IR' }; },
    examples: () => CAT.boards.map((b) => ({ name: b.name, summary: b.summary, installed: !!st.boards[b.name] || undefined })),
    example: (name) => { const b = CAT.find(name); if (!b) throw new Error('no example ' + name); return { source: b.source, handlers: (b.handlers || []).map((k) => CAT.handlers[k].source), feed: b.feed }; },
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
    'You are the dashboard builder inside Tap, a local telemetry workbench. A coding agent (the OG) instruments a Linux kernel under QEMU and pushes events (type + arbitrary JSON) into Tap. You help the person explore those events and build boards, queries and handlers.',
    'You act through one tool, run_js. Its code runs in the page as an async function body with these in scope: ws (the workspace), tap, ui, param, x, dash, handler, fragment, lib, console. Return a value: it comes back to you as YAML. console.log lines come back too.',
    'Look before you build: ws.types() (types, rates, fields), await ws.peek(type, n), await ws.rows(query), await ws.sql(select). Queries are symbolic (⚙ build time): compare with methods, e.data.lat_us.gt(100), never with >; aggregates go in .agg({...}); percentiles are .p(95).',
    "Change things only through ws: ws.board(name).set(path, value) (paths like lat.query.since, p95.label, p95.attrs.warn), .add(ui.….id('x'), {after: id}), .remove(id), .move(id, {before|after|into}), .source(text); ws.create(source) for a new board (dash(name)….register()); ws.install(handler(…)…) for a handler; ws.save.query(name, q); ws.save.note(title, text); ws.plan(title, async () => {...}) to group changes; ws.undo(); ws.bake(name).",
    'Board changes are overrides kept beside the source; the person sees them at once (Auto) or after approving your plan (Ask). In Read-only mode only look. An added node needs an .id(). Handlers run in the actor: their lambdas cannot see your variables; pass values with .const({...}) and read c.const.x. Runtime lambdas (▶: .format, .tone, .sub, .label, .highlight, ui.each) get (value or row, c) with c.params, c.rows, c.board.rows(id), c.clock(ts), c.fmt(v).',
    "ws.examples() lists the example boards; ws.example(name) gives one's source to start from. Keep answers short; say what you changed and where to look.",
  ].join('\n\n');

  /* ---------- the tool ---------- */
  async function runJs(args) {
    const code = String(args && args.code || '');
    const card = toolCard(code);
    const logs = [];
    const cons = { log: function () { logs.push(Array.prototype.map.call(arguments, (a) => typeof a === 'string' ? a : C.yaml(a)).join(' ')); }, warn: function () { cons.log.apply(null, arguments); }, error: function () { cons.log.apply(null, arguments); } };
    run = { pending: [], plan: null, virtual: {} };
    const scope = D.create(A.env());
    let result, error = null;
    try {
      const f = new AsyncFunction('ws', 'tap', 'ui', 'param', 'x', 'dash', 'handler', 'fragment', 'lib', 'console', code);
      result = await f(ws, scope.tap, scope.ui, scope.param, scope.x, scope.dash, scope.handler, scope.fragment, scope.lib, cons);
      if (result && typeof result.then === 'function') result = await result;
    } catch (e) { error = e; }
    const pending = run.pending; run = null;
    let plan = null;
    if (!error && pending.length) {
      const ok = await approve(card, pending);
      if (ok) {
        const done = [];
        for (const p of pending) { try { await p.apply(); done.push(p.label); } catch (e) { done.push(p.label + ' → error: ' + e.message); } }
        plan = { status: 'applied', ops: done };
        await A.refreshState();
      } else plan = { status: 'discarded by the person', ops: pending.map((p) => p.label) };
    }
    const out = error ? 'error: ' + error.message + (/is not defined/.test(error.message) ? '\n(in scope: ws, tap, ui, param, x, dash, handler, fragment, lib, console)' : '') : C.yaml(cleanse({ result: result === undefined ? null : result, log: logs.length ? logs : undefined, plan: plan || undefined }));
    finishCard(card, out, !!error);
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
      const box = h('div', null, [h('b', { text: '✦ Plan: ' + Object.keys(titles).join(' · ') }), h('ol', null, pending.map((p) => h('li', { class: 'mono small', text: p.label })))]);
      const btns = h('div', { class: 'row-btns' }, [
        h('button', { class: 'btn primary', text: 'Apply ' + pending.length, onclick: () => { btns.replaceWith(h('div', { class: 'small', text: '✓ applied' })); resolve(true); } }),
        h('button', { class: 'btn', text: 'Discard', onclick: () => { btns.replaceWith(h('div', { class: 'small', text: '✗ discarded' })); resolve(false); } }),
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
    const reply = push('agent', '…');
    ag.running = true; ag.ctl = new AbortController(); A.drawer('agent');
    try {
      const s = await session();
      const ctx = describe({ grammar: false, board: st.cur }) + (ag.about ? '\n\nThe person is asking about node ' + ag.about + ' on board ' + st.cur + '.' : '') + '\n\nMode: ' + ag.mode;
      const r = await s.send(text, { context: ctx.length > 60000 ? ctx.slice(0, 60000) : ctx, signal: ag.ctl.signal, onText: ({ text: t }) => { reply.el.textContent = t; } });
      reply.el.textContent = r.text || '(no text)';
      // the answer goes after the tool cards it led to
      const i = ag.log.findIndex((m) => m.el === reply.el);
      if (i >= 0) { ag.log.splice(i, 1); ag.log.push({ kind: 'agent', el: reply.el }); }
    } catch (e) { reply.el.textContent = (e.code ? e.code + ': ' : '') + e.message; reply.el.classList.add('err'); }
    ag.running = false; ag.ctl = null;
    if (st.drawer === 'agent') A.drawer('agent');
  }

  window.TapAgent = { ws, runJs, describe, ag, PROMPT };
})();
