/* Tap's renderer: an IR (dsl.js build) + rows → DOM. Charts are SVG, drawn here.
   ▶ runtime lambdas (value, sub, tone, format, label, highlight, rule, each, docs) are
   called with a context c: {params, rows, row, value, attr, board, clock, fmt, rate, toast}. */
(function () {
  'use strict';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const h = (tag, attrs, kids) => {
    const el = document.createElement(tag);
    if (attrs) for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else if (k === 'html') el.innerHTML = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
    }
    (kids || []).forEach((c) => { if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); });
    return el;
  };
  const s = (tag, attrs, kids) => {
    const el = document.createElementNS(SVGNS, tag);
    if (attrs) for (const k of Object.keys(attrs)) { const v = attrs[k]; if (v === undefined || v === null || v === false) continue; if (k === 'text') el.textContent = v; else el.setAttribute(k, v); }
    (kids || []).forEach((c) => c && el.append(c));
    return el;
  };

  /* ---------- numbers, units, time ---------- */
  function fmtNum(v) {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v !== 'number') return String(v);
    if (!isFinite(v)) return String(v);
    const a = Math.abs(v);
    if (Number.isInteger(v)) return v.toLocaleString('en-US');
    if (a >= 100) return Math.round(v).toLocaleString('en-US');
    if (a >= 10) return v.toFixed(1);
    if (a >= 1) return v.toFixed(2);
    return v.toPrecision(2);
  }
  const SCALES = {
    ns: [[1e9, 's'], [1e6, 'ms'], [1e3, 'µs'], [1, 'ns']], 'µs': [[1e6, 's'], [1e3, 'ms'], [1, 'µs']], us: [[1e6, 's'], [1e3, 'ms'], [1, 'µs']],
    ms: [[6e4, 'min'], [1e3, 's'], [1, 'ms']], s: [[3600, 'h'], [60, 'min'], [1, 's']],
    B: [[1073741824, 'GiB'], [1048576, 'MiB'], [1024, 'KiB'], [1, 'B']], KiB: [[1048576, 'GiB'], [1024, 'MiB'], [1, 'KiB']], MiB: [[1024, 'GiB'], [1, 'MiB']],
  };
  // an axis: every tick in the unit the largest one needs
  function axisFmt(u, ref) {
    const sc = SCALES[u];
    if (!u) return fmtNum;
    if (!sc) return (v) => fmtNum(v) + (u === '%' ? '%' : ' ' + u);
    const pick = sc.find((x) => Math.abs(ref) >= x[0] * (x[0] === 1 ? 0 : 1)) || sc[sc.length - 1];
    return (v) => { const x = v / pick[0]; return (Number.isInteger(x) ? x.toLocaleString('en-US') : fmtNum(x)) + ' ' + pick[1]; };
  }
  function fmtUnit(v, u) {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v !== 'number' || !u) return fmtNum(v) + (u && typeof v === 'number' ? ' ' + u : '');
    const a = Math.abs(v);
    switch (u) {
      case 'ns': return a >= 1e6 ? fmtNum(v / 1e6) + ' ms' : a >= 1e3 ? fmtNum(v / 1e3) + ' µs' : fmtNum(v) + ' ns';
      case 'µs': case 'us': return a >= 1e6 ? fmtNum(v / 1e6) + ' s' : a >= 1e3 ? fmtNum(v / 1e3) + ' ms' : fmtNum(v) + ' µs';
      case 'ms': return a >= 1e4 ? fmtNum(v / 1e3) + ' s' : fmtNum(v) + ' ms';
      case 's': return a >= 120 ? fmtNum(v / 60) + ' min' : fmtNum(v) + ' s';
      case 'B': return a >= 1048576 ? fmtNum(v / 1048576) + ' MiB' : a >= 1024 ? fmtNum(v / 1024) + ' KiB' : fmtNum(v) + ' B';
      case 'KiB': return a >= 1048576 ? fmtNum(v / 1048576) + ' GiB' : a >= 1024 ? fmtNum(v / 1024) + ' MiB' : fmtNum(v) + ' KiB';
      case 'MiB': return a >= 1024 ? fmtNum(v / 1024) + ' GiB' : fmtNum(v) + ' MiB';
      case '%': return fmtNum(v) + '%';
      default: return fmtNum(v) + ' ' + u;
    }
  }
  const pad = (n, w) => String(n).padStart(w || 2, '0');
  function clock(ts, ms) { if (typeof ts !== 'number') return String(ts == null ? '—' : ts); const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + (ms ? '.' + pad(d.getMilliseconds(), 3) : ''); }
  function ago(ts) { const s = Math.round((Date.now() - ts) / 1000); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; }
  const isTime = (v) => typeof v === 'number' && v > 1e11 && v < 1e14;

  /* ---------- scales ---------- */
  function nice(lo, hi, n) {
    if (lo === hi) { hi = lo + 1; lo = lo > 0 ? 0 : lo - 1; }
    const span = hi - lo, step0 = span / (n || 5);
    const mag = Math.pow(10, Math.floor(Math.log10(step0))), r = step0 / mag;
    const step = (r >= 5 ? 10 : r >= 2 ? 5 : r >= 1 ? 2 : 1) * mag;
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    const ticks = []; for (let v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v / step) * step);
    return { lo: a, hi: b, ticks };
  }
  function timeTicks(lo, hi, n) {
    const span = hi - lo, steps = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 900000, 1800000, 3600000, 7200000, 21600000, 86400000];
    const step = steps.find((x) => span / x <= (n || 6)) || 86400000;
    const ticks = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
    return { ticks, step };
  }
  function timeLabel(v, step) { const d = new Date(v); return step < 1000 ? pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3) : step < 60000 ? pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) : pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function relLabel(v) { return '+' + fmtNum(v / 1000) + ' s'; }

  /* ---------- tooltip and toasts ---------- */
  let tipEl = null;
  function tip(html, x, y) {
    if (!tipEl) { tipEl = h('div', { class: 'tip' }); document.body.append(tipEl); }
    if (html === null) { tipEl.style.display = 'none'; return; }
    tipEl.innerHTML = html; tipEl.style.display = 'block';
    const w = tipEl.offsetWidth, ht = tipEl.offsetHeight;
    tipEl.style.left = Math.min(window.innerWidth - w - 8, x + 14) + 'px';
    tipEl.style.top = Math.max(8, Math.min(window.innerHeight - ht - 8, y + 14)) + 'px';
  }
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function toast(msg, tone) {
    let box = document.querySelector('.toasts'); if (!box) { box = h('div', { class: 'toasts' }); document.body.append(box); }
    const t = h('div', { class: 'toast ' + (tone || '') }, [msg]); box.prepend(t);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 5000);
  }

  /* ---------- the board ---------- */
  // opts: { ir, data: {qid: rows}, extra: {handlers, runs, types}, onDoc(nodeId), onAction(name, args) }
  function BoardRender(host, opts) {
    this.host = host; this.opts = opts; this.vals = {}; this.texts = {}; this.els = {}; this.ro = new ResizeObserver((es) => es.forEach((e) => { const id = e.target.dataset.node; if (id && this._sized[id] !== Math.round(e.contentRect.width)) { this._sized[id] = Math.round(e.contentRect.width); this.paint(id); } }));
    this._sized = {};
  }
  BoardRender.prototype.ctx = function (n, rows) {
    const self = this, ir = this.opts.ir;
    const attr = (k) => { const v = n.attrs[k]; return v && v._isParam ? ir.values[v.name] : v; };
    return {
      params: ir.values, rows: rows || [], row: rows && rows[0], node: n.id, attr,
      board: { rows: (id) => self.rowsOf(id), value: (id) => self.vals[id], text: (id) => self.texts[id] || fmtNum(self.vals[id]) },
      clock: (ts) => clock(ts), ago, fmt: (v) => fmtUnit(v, attr('unit')), num: fmtNum, unit: fmtUnit,
      rate: (type) => { const t = self.opts.extra.types && self.opts.extra.types[type]; return t ? fmtNum(t.rate) : '—'; },
      toast: (m) => toast(m), now: Date.now(),
    };
  };
  BoardRender.prototype.rowsOf = function (id) {
    const n = this.opts.ir.nodes[id]; if (!n) return null;
    if (n.query) return this.opts.data[n.query] || [];
    if (n.values) return n.values;
    return null;
  };
  BoardRender.prototype.call = function (n, name, f, args, dflt) {
    if (typeof f !== 'function') return f === undefined ? dflt : f;
    try { return f.apply(null, args); } catch (e) { this.err(n, name + ': ' + e.message); return dflt; }
  };
  BoardRender.prototype.err = function (n, msg) { (this.errors = this.errors || {})[n.id] = msg; const el = this.els[n.id]; if (el) { const e = el.querySelector(':scope > .panel-err'); if (e) { e.textContent = '▶ ' + msg; e.hidden = false; } } };
  BoardRender.prototype.mount = function () {
    const ir = this.opts.ir;
    this.host.innerHTML = '';
    this.ro.disconnect();
    const root = this.node(ir.root);
    if (root) this.host.append(root);
    ir.order.forEach((id) => this.paint(id));
  };
  BoardRender.prototype.node = function (id) {
    const ir = this.opts.ir, n = ir.nodes[id];
    if (!n) return null;
    const layout = { grid: 1, row: 1, stack: 1, section: 1, tabs: 1, when: 1 };
    let el;
    if (layout[n.kind]) {
      el = h('div', { class: 'lay lay-' + n.kind, 'data-node': id });
      if (n.kind === 'grid') el.style.gridTemplateColumns = 'repeat(' + (n.attrs.cols || 2) + ', minmax(0, 1fr))';
      if (n.kind === 'section') el.append(h('div', { class: 'sec-head' }, [h('span', { class: 'sec-title', text: n.title || '' }), this.docBtn(n)]));
      if (n.kind === 'tabs') {
        const bar = h('div', { class: 'tabbar' }); el.append(bar);
        const panes = n.children.map((c) => this.node(c));
        (n.attrs.labels || []).forEach((l, i) => bar.append(h('button', { class: i ? '' : 'on', text: l, onclick: (ev) => { bar.querySelectorAll('button').forEach((b) => b.classList.remove('on')); ev.target.classList.add('on'); panes.forEach((p, j) => { p.hidden = j !== i; }); } })));
        panes.forEach((p, i) => { p.hidden = i !== 0; el.append(p); });
      } else {
        const box = n.kind === 'section' ? h('div', { class: 'sec-body' }) : el;
        if (n.kind === 'section') el.append(box);
        n.children.forEach((c) => { const k = this.node(c); if (k) box.append(k); });
      }
    } else {
      el = h('section', { class: 'panel k-' + n.kind.replace('.', '-'), 'data-node': id }, [
        h('header', { class: 'panel-head' }, [h('span', { class: 'panel-title', text: n.title || n.attrs.label && n.kind !== 'stat' && n.attrs.label || (n.kind === 'stat' ? '' : n.kind) }), h('span', { class: 'live-dot', title: 'updated' }), this.opts.onMenu ? h('span', { class: 'panel-menu' }, [h('button', { class: 'doc-btn', text: '⋯', title: 'to the chat, pin as a tile, export', 'aria-label': 'more for ' + id, onclick: (e) => { e.stopPropagation(); this.opts.onMenu(id, e.currentTarget); } })]) : null, this.docBtn(n)]),
        n.attrs.note ? h('div', { class: 'panel-note', text: n.attrs.note }) : null,
        h('div', { class: 'panel-err', hidden: true }),
        h('div', { class: 'panel-body' }),
      ]);
      if (n.kind === 'stat') el.querySelector('.panel-head').classList.add('stat-head');
      this.ro.observe(el);
    }
    if (n.attrs.span) el.style.gridColumn = 'span ' + n.attrs.span;
    this.els[id] = el;
    return el;
  };
  BoardRender.prototype.docBtn = function (n) {
    return h('button', { class: 'doc-btn', title: 'docs, query and edges', 'aria-label': 'docs for ' + n.id, text: 'i', onclick: (e) => { e.stopPropagation(); this.opts.onDoc && this.opts.onDoc(n.id); } });
  };
  // repaint one node from the rows it has
  BoardRender.prototype.paint = function (id) {
    const n = this.opts.ir.nodes[id], el = this.els[id];
    if (!n || !el) return;
    if (n.kind === 'when') { const c = this.ctx(n, []); const on = n.fns.when && n.fns.when._isParam ? !!this.opts.ir.values[n.fns.when.name] : !!this.call(n, 'when', n.fns.when, [c], true); el.hidden = !on; return; }
    if (n.fns.hide !== undefined) { const c = this.ctx(n, this.rowsOf(id) || []); const hid = typeof n.fns.hide === 'function' ? this.call(n, 'hide', n.fns.hide, [c], false) : !!n.fns.hide; el.hidden = !!hid; if (hid && n.kind !== 'stat') { this.compute(n); return; } }
    const body = el.querySelector(':scope > .panel-body');
    if (!body) return;
    const e = el.querySelector(':scope > .panel-err'); if (e) e.hidden = true;
    const rows = this.rowsOf(id);
    const fn = KINDS[n.kind];
    if (!fn) { body.textContent = n.kind; return; }
    try { fn.call(this, n, body, rows || [], el); } catch (err) { this.err(n, err.message); }
  };
  BoardRender.prototype.compute = function (n) { if (n.kind === 'stat') statValue.call(this, n, this.rowsOf(n.id) || []); };
  BoardRender.prototype.pulse = function (id) { const el = this.els[id]; if (!el) return; el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); };
  BoardRender.prototype.width = function (el) { return Math.max(160, (el.clientWidth || 400) - 2); };

  /* ---------- components ---------- */
  const TONES = { ok: 1, warn: 1, bad: 1, hot: 1, dim: 1, good: 1 };
  function statValue(n, rows) {
    const c = this.ctx(n, rows);
    let v = n.fns.value ? this.call(n, 'value', n.fns.value, [rows, c], null) : rows.length ? (('v' in rows[0]) ? rows[0].v : rows[0][Object.keys(rows[0])[0]]) : null;
    this.vals[n.id] = v;
    const unit = c.attr('unit');
    const text = n.fns.format ? String(this.call(n, 'format', n.fns.format, [v, c], v)) : fmtUnit(v, unit);
    this.texts[n.id] = text;
    return { v, c, text };
  }
  const KINDS = {
    stat(n, body, rows) {
      const { v, c, text } = statValue.call(this, n, rows);
      c.value = v;
      let tone = typeof n.fns.tone === 'string' ? n.fns.tone : n.fns.tone ? this.call(n, 'tone', n.fns.tone, [v, c], 'ok') : '';
      if (!TONES[tone]) tone = '';
      const sub = typeof n.fns.sub === 'string' ? n.fns.sub : n.fns.sub ? this.call(n, 'sub', n.fns.sub, [v, c], '') : '';
      const spark = Array.isArray(n.attrs.spark) ? n.attrs.spark : null;
      body.innerHTML = '';
      body.className = 'panel-body stat-body' + (tone ? ' tone-' + tone : '');
      body.append(h('div', { class: 'stat-value', text }), h('div', { class: 'stat-label', text: c.attr('label') || n.title || '' }));
      if (sub) body.append(h('div', { class: 'stat-sub', text: sub }));
      // a stat over many rows shows the first: say so, so nobody reads it as a total
      if (!n.fns.value && rows && rows.length > 1) body.append(h('div', { class: 'stat-sub stat-warn', text: 'first of ' + rows.length + ' rows: aggregate the query or use .value(…)' }));
      if (tone && tone !== 'ok' && tone !== 'good') body.prepend(h('span', { class: 'tone-badge', text: tone === 'warn' ? '▲ warn' : tone === 'hot' ? '● hot' : tone === 'dim' ? '' : '■ ' + tone }));
      if (spark && spark.length > 1) body.append(sparkSvg(spark, this.width(body), 34, tone));
    },
    table(n, body, rows) {
      const c = this.ctx(n, rows);
      let cols = n.attrs.columns || colsOf(this.opts.ir.queries && this.opts.ir.queries[n.query], rows);
      let data = rows.slice();
      if (n.attrs.sort) { const [k, d] = n.attrs.sort; data.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (d === 'desc' ? -1 : 1)); }
      if (n.attrs.limit) data = data.slice(0, n.attrs.limit);
      const hl = this.highlights(n, data, c);
      body.innerHTML = '';
      if (!data.length) { body.append(h('div', { class: 'empty', text: 'no rows' })); return; }
      const t = h('table', { class: 'tbl' });
      t.append(h('thead', null, [h('tr', null, cols.map((k) => h('th', { text: k, class: typeof data[0][k] === 'number' ? 'num' : '' })))]));
      const tb = h('tbody');
      data.forEach((r) => {
        const tone = n.fns.tone ? this.call(n, 'tone', n.fns.tone, [r, c], '') : '';
        const note = hl.get(r);
        const tr = h('tr', { class: (TONES[tone] ? 'tone-' + tone : '') + (note ? ' hl' : '') });
        cols.forEach((k) => {
          let v = r[k];
          const f = n.fns['format:' + k];
          const u = n.attrs['unit:' + k];
          const txt = f ? this.call(n, 'format ' + k, f, [v, c, r], v) : u ? fmtUnit(v, u) : v !== null && typeof v === 'object' ? JSON.stringify(v) : typeof v === 'number' ? fmtNum(v) : v;
          const ct = n.fns['tone:' + k] ? this.call(n, 'tone ' + k, n.fns['tone:' + k], [v, c, r], '') : '';
          tr.append(h('td', { class: (typeof v === 'number' ? 'num' : '') + (TONES[ct] && ct !== 'ok' ? ' cell-' + ct : ''), text: txt === undefined || txt === null ? '—' : String(txt), title: note || undefined }));
        });
        if (note) tr.firstChild.prepend(h('span', { class: 'hl-mark', title: note, text: '◆ ' }));
        tb.append(tr);
      });
      t.append(tb);
      body.append(h('div', { class: 'tbl-wrap' }, [t]));
    },
    tail(n, body, rows) {
      const c = this.ctx(n, rows);
      const lim = n.attrs.limit || 30;
      body.innerHTML = '';
      const list = h('ol', { class: 'tail' });
      rows.slice(0, lim).forEach((e) => {
        const tone = n.fns.tone ? this.call(n, 'tone', n.fns.tone, [e, c], '') : '';
        const text = n.fns.format ? String(this.call(n, 'format', n.fns.format, [e, c], '')) : null;
        const data = e.data && typeof e.data === 'object' ? e.data : {};
        const fields = (n.attrs.columns || Object.keys(data)).slice(0, 7).map((k) => h('span', { class: 'kv' }, [h('i', { text: k + '=' }), typeof data[k] === 'object' ? JSON.stringify(data[k]).slice(0, 40) : String(data[k])]));
        list.append(h('li', { class: (TONES[tone] ? 'tone-' + tone : '') + (this._fresh && e.seq > this._fresh ? ' fresh' : ''), title: 'seq ' + e.seq + ' · run ' + (e.run || '—') + ' · ' + (e.source || '') }, [
          h('time', { text: clock(e.ts, true) }), h('b', { class: 'ty', text: e.type }), text !== null ? h('span', { text }) : h('span', { class: 'kvs' }, fields)]));
      });
      if (!rows.length) list.append(h('li', { class: 'empty', text: 'waiting for events…' }));
      body.append(list);
    },
    'chart.line'(n, body, rows) { chart.call(this, n, body, rows, 'line'); },
    'chart.area'(n, body, rows) { chart.call(this, n, body, rows, 'area'); },
    'chart.bar'(n, body, rows) { bars.call(this, n, body, rows); },
    timeline(n, body, rows) { timeline.call(this, n, body, rows); },
    heat(n, body, rows) { heat.call(this, n, body, rows); },
    spark(n, body, rows) {
      const c = this.ctx(n, rows), y = n.attrs.y || (rows[0] ? Object.keys(rows[0]).find((k) => k !== 't') : 'v');
      const vals = rows.map((r) => r[y] !== undefined ? r[y] : r.v);
      const tone = n.fns.tone ? this.call(n, 'tone', n.fns.tone, [vals[vals.length - 1], c], '') : '';
      body.innerHTML = ''; body.append(sparkSvg(vals, this.width(body), 48, tone), h('div', { class: 'stat-sub', text: fmtUnit(vals[vals.length - 1], c.attr('unit')) }));
    },
    md(n, body) {
      const c = this.ctx(n, []);
      const text = n.fns.text ? String(this.call(n, 'text', n.fns.text, [c], '')) : n.attrs.text || '';
      body.innerHTML = md(text);
    },
    json(n, body, rows) { body.innerHTML = ''; body.append(h('pre', { class: 'json', text: JSON.stringify(rows.slice(0, n.attrs.limit || 20), null, 1) })); },
    each(n, body, rows) {
      const c = this.ctx(n, rows);
      const sub = this.opts.sub;
      body.innerHTML = '';
      const grid = h('div', { class: 'lay lay-grid each-grid' }); grid.style.gridTemplateColumns = 'repeat(' + (n.attrs.cols || 4) + ', minmax(0, 1fr))';
      const seen = {};
      rows.forEach((r, i) => {
        const node = this.call(n, 'each', n.fns.item, [r, c, i], null);
        if (!node || !node._isNode) return;
        const key = n.fns.key ? String(this.call(n, 'key', n.fns.key, [r], i)) : String(i);
        if (seen[key]) return; seen[key] = 1;
        const mini = sub(node, n.id + '-' + key);   // a one-node IR, values only
        const r2 = new BoardRender(h('div'), Object.assign({}, this.opts, { ir: mini, data: {} }));
        r2.vals = this.vals; r2.texts = this.texts;
        r2.mount();
        grid.append(r2.host.firstChild);
      });
      if (!rows.length) grid.append(h('div', { class: 'empty', text: 'no rows' }));
      body.append(grid);
    },
    handlers(n, body) {
      const list = this.opts.extra.handlers || [];
      body.innerHTML = '';
      if (!list.length) { body.append(h('div', { class: 'empty', text: 'No handlers yet. Install the examples, or ask the agent to write one.' })); return; }
      const t = h('table', { class: 'tbl' });
      t.append(h('thead', null, [h('tr', null, ['handler', 'v', 'state', 'on', 'lag', 'processed', 'rows', ''].map((k) => h('th', { text: k, class: /lag|processed|rows|^v$/.test(k) ? 'num' : '' })))]));
      const tb = h('tbody');
      list.forEach((x) => {
        const err = x.error || (x.build && x.build.error);
        const state = err ? 'error' : x.state;
        const prog = x.build ? Math.round(100 * (x.build.cursor || 0) / Math.max(1, x.build.head || 1)) + '%' : '';
        tb.append(h('tr', { class: err ? 'tone-bad' : '' }, [
          h('td', null, [h('b', { text: x.name }), x.doc && x.doc.summary ? h('div', { class: 'muted small', text: x.doc.summary }) : null, err ? h('div', { class: 'err small', text: 'seq ' + (err.seq || '?') + ': ' + err.message }) : null]),
          h('td', { class: 'num', text: x.version }), h('td', null, [h('span', { class: 'pill st-' + state.replace(/[^a-z]/g, ''), text: state + (prog ? ' ' + prog : '') })]),
          h('td', { class: 'mono small', text: (x.on || []).join(' ') }), h('td', { class: 'num', text: fmtNum(x.lag) }), h('td', { class: 'num', text: fmtNum(x.processed) }), h('td', { class: 'num', text: fmtNum(x.rows) }),
          h('td', null, [h('button', { class: 'mini', text: err ? 'resume' : 'rebuild', onclick: () => this.opts.onAction && this.opts.onAction(err ? 'handlerResume' : 'handlerRebuild', { name: x.name }) })]),
        ]));
      });
      t.append(tb); body.append(h('div', { class: 'tbl-wrap' }, [t]));
    },
    runs(n, body) {
      const list = this.opts.extra.runs || [];
      body.innerHTML = '';
      const t = h('table', { class: 'tbl' });
      t.append(h('thead', null, [h('tr', null, ['run', 'events', 'types', 'started'].map((k) => h('th', { text: k, class: /events|types/.test(k) ? 'num' : '' })))]));
      const tb = h('tbody');
      list.slice(0, 30).forEach((r) => tb.append(h('tr', null, [h('td', null, [h('b', { text: r.id }), r.open ? h('span', { class: 'pill st-live', text: 'open' }) : null, r.title && r.title !== r.id ? h('div', { class: 'muted small', text: r.title }) : null]), h('td', { class: 'num', text: fmtNum(r.n) }), h('td', { class: 'num', text: fmtNum(r.types) }), h('td', { text: r.started ? clock(r.started) : '—' })])));
      t.append(tb); body.append(h('div', { class: 'tbl-wrap' }, [t]));
    },
    types(n, body) {
      const types = this.opts.extra.types || {};
      body.innerHTML = '';
      const keys = Object.keys(types).sort((a, b) => types[b].n - types[a].n);
      if (!keys.length) { body.append(h('div', { class: 'empty', text: 'No events yet. slop tap <store> push mm.fault --set cpu=2 --set lat_us=140' })); return; }
      const t = h('table', { class: 'tbl' });
      t.append(h('thead', null, [h('tr', null, ['type', 'events', '/s', 'fields'].map((k) => h('th', { text: k, class: /events|\/s/.test(k) ? 'num' : '' })))]));
      const tb = h('tbody');
      keys.forEach((k) => {
        const ty = types[k];
        const fields = Object.keys(ty.fields || {}).sort().map((f) => { const x = ty.fields[f]; return h('span', { class: 'field', title: (x.note ? x.note + ' · ' : '') + 'e.g. ' + x.example + (x.min !== undefined ? ' · ' + x.min + '…' + x.max : '') }, [f, h('i', { text: ':' + x.type })]); });
        tb.append(h('tr', null, [h('td', null, [h('b', { class: 'mono', text: k }), ty.summary ? h('div', { class: 'muted small', text: ty.summary }) : null]), h('td', { class: 'num', text: fmtNum(ty.n) }), h('td', { class: 'num', text: fmtNum(ty.rate) }), h('td', { class: 'fields' }, fields)]));
      });
      t.append(tb); body.append(h('div', { class: 'tbl-wrap' }, [t]));
    },
  };
  BoardRender.prototype.highlights = function (n, rows, c) {
    const m = new Map();
    if (n.fns.highlight) rows.forEach((r) => { const v = this.call(n, 'highlight', n.fns.highlight, [r, c], false); if (v) m.set(r, typeof v === 'string' ? v : 'highlighted'); });
    (n.docs || []).forEach((d) => { if (typeof d !== 'function') return; const x = this.call(n, 'doc', d, [c], null); (x && x.highlights || []).forEach((hl) => { if (hl && hl.row) m.set(hl.row, hl.note || 'highlighted'); }); });
    return m;
  };

  // a table's columns in the order the query names them (rows lose key order on the way)
  function colsOf(q, rows) {
    const sp = q && q.spec;
    const have = rows[0] ? Object.keys(rows[0]) : [];
    let order = [];
    if (sp) {
      if (sp.count) order = ['v'];
      else if (sp.agg || sp.bucket || sp.groupBy) order = (sp.bucket ? ['t'] : []).concat(Object.keys(sp.groupBy || {}), Object.keys(sp.agg || { n: 1 }));
      else if (sp.select) order = Object.keys(sp.select);
      else if (sp.source === 'events') order = ['seq', 'ts', 'run', 'type', 'data'];
    }
    const out = order.filter((k) => have.indexOf(k) >= 0);
    have.forEach((k) => { if (out.indexOf(k) < 0 && !(k === 'data' && rows[0] && typeof rows[0].data === 'object')) out.push(k); });
    return sp && sp.source === 'derived' && !sp.select && !sp.agg ? out.filter((k) => ['seq', 'ts'].indexOf(k) < 0) : out;
  }

  /* ---------- charts ---------- */
  const SERIES = 8;
  function sparkSvg(vals, w, ht, tone) {
    const v = vals.filter((x) => typeof x === 'number');
    // scales to its box (an each-tile measures before layout; the viewBox keeps the shape)
    const svg = s('svg', { class: 'spark' + (tone ? ' tone-' + tone : ''), width: w, height: ht, viewBox: '0 0 ' + w + ' ' + ht, preserveAspectRatio: 'none', style: 'max-width:100%' });
    if (v.length < 2) return svg;
    const lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), sx = (i) => 2 + i * (w - 4) / (vals.length - 1), sy = (x) => ht - 3 - (hi === lo ? 0.5 : (x - lo) / (hi - lo)) * (ht - 6);
    const d = vals.map((x, i) => (i ? 'L' : 'M') + sx(i).toFixed(1) + ' ' + sy(typeof x === 'number' ? x : lo).toFixed(1)).join(' ');
    svg.append(s('path', { d: d + ' L' + sx(vals.length - 1) + ' ' + ht + ' L2 ' + ht + ' Z', class: 'spark-fill' }), s('path', { d, class: 'spark-line' }));
    return svg;
  }
  // series: [{key, label, color, points: [{x, y, r}]}]
  function seriesOf(n, rows) {
    const xk = n.attrs.x || (rows[0] && 't' in rows[0] ? 't' : rows[0] ? Object.keys(rows[0])[0] : 'x');
    let ys = n.attrs.y ? [].concat(n.attrs.y) : rows[0] ? Object.keys(rows[0]).filter((k) => k !== xk && k !== n.attrs.split && typeof rows[0][k] === 'number') : [];
    const split = n.attrs.split;
    const map = new Map();
    const keys = [];
    rows.forEach((r) => {
      ys.forEach((y) => {
        const key = split ? String(r[split]) + (ys.length > 1 ? ' ' + y : '') : y;
        if (!map.has(key)) { map.set(key, []); keys.push(key); }
        map.get(key).push({ x: r[xk], y: typeof r[y] === 'number' ? r[y] : r[y] == null ? null : Number(r[y]), r });
      });
    });
    // color follows the entity: by sorted key, not by order of appearance
    const sorted = keys.slice().sort((a, b) => (isNaN(a) || isNaN(b) ? (a > b ? 1 : a < b ? -1 : 0) : a - b));
    return { xk, ys, series: sorted.map((k) => ({ key: k, color: 'var(--s' + ((sorted.indexOf(k) % SERIES) + 1) + ')', points: map.get(k) })) };
  }
  function legend(series) {
    if (series.length < 2) return null;
    return h('div', { class: 'legend' }, series.slice(0, 12).map((x) => h('span', null, [h('i', { style: 'background:' + x.color }), x.key])));
  }
  function chart(n, body, rows, mode) {
    const c = this.ctx(n, rows);
    const W = this.width(body), H = n.attrs.height || 190, L = 50, R = 12, T = 8, B = 20;
    const { xk, series } = seriesOf(n, rows);
    body.innerHTML = '';
    if (!rows.length) { body.append(h('div', { class: 'empty', text: 'no rows' })); return; }
    const unit = c.attr('unit');
    const xs = []; series.forEach((sr) => sr.points.forEach((p) => xs.push(p.x)));
    const timeX = xs.length && isTime(xs[0]);
    const numX = xs.every((v) => typeof v === 'number');
    let xlo = Math.min.apply(null, xs), xhi = Math.max.apply(null, xs);
    const xcats = numX ? null : xs.filter((v, i) => xs.indexOf(v) === i);
    // stacked areas: cumulative per x
    if (mode === 'area' && n.attrs.stacked && series.length > 1) {
      const acc = {};
      series.forEach((sr) => sr.points.forEach((p) => { p.y0 = acc[p.x] || 0; acc[p.x] = p.y0 + (p.y || 0); p.y1 = acc[p.x]; }));
    }
    let ylo = Infinity, yhi = -Infinity;
    series.forEach((sr) => sr.points.forEach((p) => { const v = p.y1 !== undefined ? p.y1 : p.y; if (typeof v === 'number') { ylo = Math.min(ylo, v); yhi = Math.max(yhi, v); } }));
    const rules = (n.rules || []).map((r) => ({ v: r.v && r.v._isParam ? this.opts.ir.values[r.v.name] : typeof r.v === 'function' ? this.call(n, 'rule', r.v, [c], null) : r.v, opts: r.opts })).filter((r) => typeof r.v === 'number');
    const band = n.fns.band ? (typeof n.fns.band === 'function' ? this.call(n, 'band', n.fns.band, [c], null) : n.fns.band) : null;
    rules.forEach((r) => { yhi = Math.max(yhi, r.v); ylo = Math.min(ylo, r.v); });
    const log = !!n.attrs.log && ylo > 0;
    if (mode === 'area' || !log) ylo = Math.min(0, ylo);
    let yt;
    if (log) { const a = Math.floor(Math.log10(Math.max(1e-9, ylo))), b = Math.ceil(Math.log10(yhi)); yt = { lo: Math.pow(10, a), hi: Math.pow(10, b), ticks: [] }; for (let e = a; e <= b; e++) yt.ticks.push(Math.pow(10, e)); }
    else yt = nice(ylo, yhi === -Infinity ? 1 : yhi, 4);
    const sx = xcats ? (v) => L + (xcats.indexOf(v) + 0.5) * (W - L - R) / xcats.length : (v) => L + (xhi === xlo ? 0.5 : (v - xlo) / (xhi - xlo)) * (W - L - R);
    const sy = log ? (v) => T + (1 - (Math.log10(Math.max(v, yt.lo)) - Math.log10(yt.lo)) / (Math.log10(yt.hi) - Math.log10(yt.lo))) * (H - T - B) : (v) => T + (1 - (v - yt.lo) / (yt.hi - yt.lo)) * (H - T - B);
    const svg = s('svg', { class: 'chart', width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (n.title || n.kind) + ', ' + series.length + ' series' });
    const g = s('g', { class: 'axes' });
    const yfmt = axisFmt(unit, yt.ticks[yt.ticks.length - 1]);
    yt.ticks.forEach((v) => { const y = sy(v); g.append(s('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }), s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'tick', text: yfmt(v) })); });
    if (timeX) { const tt = timeTicks(xlo, xhi, Math.max(2, Math.floor((W - L) / 90))); tt.ticks.forEach((v) => g.append(s('text', { x: sx(v), y: H - 6, 'text-anchor': 'middle', class: 'tick', text: timeLabel(v, tt.step) }))); }
    else if (numX) { const nt = nice(xlo, xhi, Math.max(2, Math.floor((W - L) / 80))); nt.ticks.filter((v) => v >= xlo && v <= xhi).forEach((v) => g.append(s('text', { x: sx(v), y: H - 6, 'text-anchor': 'middle', class: 'tick', text: xk === 't' && xhi < 1e9 ? relLabel(v) : fmtNum(v) }))); }
    else xcats.forEach((v) => g.append(s('text', { x: sx(v), y: H - 6, 'text-anchor': 'middle', class: 'tick', text: String(v).slice(0, 14) })));
    g.append(s('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'base' }));
    svg.append(g);
    if (band && Array.isArray(band) && (band[0] != null || band[1] != null)) {
      const lo = band[0] != null ? band[0] : yt.lo, hi = band[1] != null ? band[1] : yt.hi;
      svg.append(s('rect', { x: L, width: W - L - R, y: sy(Math.min(hi, yt.hi)), height: Math.max(0, sy(Math.max(lo, yt.lo)) - sy(Math.min(hi, yt.hi))), class: 'band' }));
    }
    series.forEach((sr) => {
      const pts = sr.points.filter((p) => p.y !== null && p.y !== undefined && !isNaN(p.y)).sort((a, b) => (xcats ? xcats.indexOf(a.x) - xcats.indexOf(b.x) : a.x - b.x));
      if (!pts.length) return;
      const top = (p) => sy(p.y1 !== undefined ? p.y1 : p.y);
      const d = pts.map((p, i) => (i ? 'L' : 'M') + sx(p.x).toFixed(1) + ' ' + top(p).toFixed(1)).join(' ');
      if (mode === 'area') {
        const bot = pts.slice().reverse().map((p) => 'L' + sx(p.x).toFixed(1) + ' ' + sy(p.y0 !== undefined ? p.y0 : Math.max(yt.lo, 0)).toFixed(1)).join(' ');
        svg.append(s('path', { d: d + ' ' + bot + ' Z', class: 'area', style: 'fill:' + sr.color }));
      }
      svg.append(s('path', { d, class: 'line', style: 'stroke:' + sr.color }));
      if (pts.length < 40) pts.forEach((p) => svg.append(s('circle', { cx: sx(p.x), cy: top(p), r: 2.5, class: 'pt', style: 'fill:' + sr.color })));
      // direct label at the end for ≤ 4 series
      if (series.length > 1 && series.length <= 4) { const p = pts[pts.length - 1]; sr.end = { x: Math.min(W - R - 2, sx(p.x) - 4), y: top(p) - 6 }; }
    });
    // direct labels at line ends, kept apart from each other and from rule labels
    const taken = rules.map((r) => sy(r.v) - 4);
    series.filter((sr) => sr.end).sort((a, b) => a.end.y - b.end.y).forEach((sr) => {
      let y = sr.end.y;
      for (let k = 0; k < 6 && taken.some((t) => Math.abs(t - y) < 12); k++) y -= 12;
      taken.push(y);
      const left = sr.end.x - sr.key.length * 6.5 < L + 8;
      svg.append(s('text', { x: left ? sr.end.x + 10 : sr.end.x, y: Math.max(T + 10, y), 'text-anchor': left ? 'start' : 'end', class: 'dlabel', text: sr.key }));
    });
    if (n.fns.highlight) series.forEach((sr) => sr.points.forEach((p) => { if (p.y != null && this.call(n, 'highlight', n.fns.highlight, [p.r, c], false)) svg.append(s('circle', { cx: sx(p.x), cy: sy(p.y), r: 5, class: 'hlpt' })); }));
    rules.forEach((r) => { const y = sy(r.v); svg.append(s('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'rule' }), s('text', { x: W - R - 2, y: y - 4, 'text-anchor': 'end', class: 'rule-label', text: (typeof r.opts.label === 'function' ? r.opts.label(r.v) : r.opts.label || '') + ' ' + fmtUnit(r.v, unit) })); });
    // marks from another query: vertical lines at their time
    (n.marks || []).forEach((m) => {
      (this.opts.data[m.query] || []).forEach((row) => {
        const at = row[m.opts.at || 'ts']; if (typeof at !== 'number' || at < xlo || at > xhi) return;
        const x = sx(at), label = m.opts.label ? this.call(n, 'mark label', m.opts.label, [row, c], '') : '';
        const mk = s('g', { class: 'mark' }, [s('line', { x1: x, x2: x, y1: T, y2: H - B }), s('path', { d: 'M' + (x - 4) + ' ' + T + ' L' + (x + 4) + ' ' + T + ' L' + x + ' ' + (T + 6) + ' Z' })]);
        mk.addEventListener('mousemove', (e) => tip('<b>' + esc(label || row.type || 'mark') + '</b><br>' + clock(at, true), e.clientX, e.clientY));
        mk.addEventListener('mouseleave', () => tip(null));
        svg.append(mk);
      });
    });
    // hover: a crosshair and the values at the nearest x
    const hit = s('rect', { x: L, y: T, width: W - L - R, height: H - T - B, class: 'hit' });
    const cross = s('line', { y1: T, y2: H - B, class: 'cross', style: 'display:none' });
    svg.append(cross, hit);
    const allX = []; series.forEach((sr) => sr.points.forEach((p) => { if (allX.indexOf(p.x) < 0) allX.push(p.x); }));
    hit.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect(), mx = e.clientX - r.left;
      let best = null, bd = Infinity; allX.forEach((x) => { const d = Math.abs(sx(x) - mx); if (d < bd) { bd = d; best = x; } });
      if (best === null) return;
      cross.setAttribute('x1', sx(best)); cross.setAttribute('x2', sx(best)); cross.style.display = '';
      const lines = series.map((sr) => { const p = sr.points.find((q) => q.x === best); return p && p.y != null ? '<span class="sw" style="background:' + sr.color + '"></span>' + esc(sr.key) + ' <b>' + esc(fmtUnit(p.y, unit)) + '</b>' : ''; }).filter(Boolean);
      tip('<div class="tip-h">' + esc(timeX ? clock(best, true) : xk === 't' && numX ? relLabel(best) : best) + '</div>' + lines.join('<br>'), e.clientX, e.clientY);
    });
    hit.addEventListener('mouseleave', () => { cross.style.display = 'none'; tip(null); });
    body.append(legend(series) || '', svg);
  }
  function bars(n, body, rows) {
    const c = this.ctx(n, rows);
    const W = this.width(body), H = n.attrs.height || 190, L = 50, R = 8, T = 8, B = 30;
    body.innerHTML = '';
    if (!rows.length) { body.append(h('div', { class: 'empty', text: 'no rows' })); return; }
    const unit = c.attr('unit');
    let xk = n.attrs.x, ys = n.attrs.y ? [].concat(n.attrs.y) : null;
    let data = rows;
    if (!xk && ys && rows.length === 1) { data = ys.map((y) => ({ _x: y, v: rows[0][y] })); xk = '_x'; ys = ['v']; }
    xk = xk || Object.keys(rows[0])[0];
    ys = ys || Object.keys(rows[0]).filter((k) => k !== xk && typeof rows[0][k] === 'number');
    const split = n.attrs.split;
    const cats = []; data.forEach((r) => { if (cats.indexOf(r[xk]) < 0) cats.push(r[xk]); });
    if (isTime(cats[0]) || (n.attrs.x && cats.every((v) => typeof v === 'number'))) cats.sort((a, b) => a - b);
    const keys = [];
    data.forEach((r) => ys.forEach((y) => { const k = split ? String(r[split]) + (ys.length > 1 ? ' ' + y : '') : y; if (keys.indexOf(k) < 0) keys.push(k); }));
    const sorted = keys.slice().sort((a, b) => (isNaN(a) || isNaN(b) ? (a > b ? 1 : a < b ? -1 : 0) : a - b));
    const color = (k) => 'var(--s' + ((sorted.indexOf(k) % SERIES) + 1) + ')';
    const cells = []; // {cat, key, v, r}
    data.forEach((r) => ys.forEach((y) => cells.push({ cat: r[xk], key: split ? String(r[split]) + (ys.length > 1 ? ' ' + y : '') : y, v: Number(r[y]) || 0, r })));
    const stacked = !!n.attrs.stacked;
    let hi = 0; if (stacked) { const acc = {}; cells.forEach((x) => { acc[x.cat] = (acc[x.cat] || 0) + x.v; hi = Math.max(hi, acc[x.cat]); }); } else cells.forEach((x) => { hi = Math.max(hi, x.v); });
    const yt = nice(0, hi || 1, 4);
    const sy = (v) => T + (1 - (v - yt.lo) / (yt.hi - yt.lo)) * (H - T - B);
    const bw = (W - L - R) / cats.length;
    const svg = s('svg', { class: 'chart', width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (n.title || 'bars') });
    const yfmt = axisFmt(unit, yt.ticks[yt.ticks.length - 1]);
    yt.ticks.forEach((v) => { const y = sy(v); svg.append(s('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }), s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'tick', text: yfmt(v) })); });
    const timeX = isTime(cats[0]);
    const maxCh = Math.max(3, Math.floor(bw * every() / 6.6) - 1);
    function every() { return Math.ceil(cats.length / Math.max(1, Math.floor((W - L) / 64))); }
    const ev = every();
    cats.forEach((cat, i) => { if (i % ev) return; const t = String(cat); svg.append(s('text', { x: L + (i + 0.5) * bw, y: H - 18, 'text-anchor': 'middle', class: 'tick', text: timeX ? clock(cat) : t.length > maxCh ? t.slice(0, maxCh - 1) + '…' : t }, [])); });
    svg.append(s('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'base' }));
    const groupKeys = stacked ? [null] : sorted;
    const inner = Math.max(2, (bw - 6) / groupKeys.length);
    const acc = {};
    const rad = Math.min(4, inner / 3);
    cells.forEach((x) => {
      const i = cats.indexOf(x.cat);
      let x0, y0, y1;
      if (stacked) { x0 = L + i * bw + 3; y0 = acc[x.cat] || 0; y1 = y0 + x.v; acc[x.cat] = y1; }
      else { x0 = L + i * bw + 3 + groupKeys.indexOf(x.key) * inner; y0 = 0; y1 = x.v; }
      const w = stacked ? bw - 6 : inner - (groupKeys.length > 1 ? 2 : 0);
      const top = sy(y1), bot = sy(y0) - (stacked && y0 > 0 ? 2 : 0);
      const ht = Math.max(0, bot - top);
      const tone = n.fns.tone ? this.call(n, 'tone', n.fns.tone, [x.r, c], '') : '';
      const hl = n.fns.highlight ? this.call(n, 'highlight', n.fns.highlight, [x.r, c], false) : false;
      const r = Math.min(rad, ht / 2);
      const d = 'M' + x0 + ' ' + bot + ' V' + (top + r) + ' Q' + x0 + ' ' + top + ' ' + (x0 + r) + ' ' + top + ' H' + (x0 + w - r) + ' Q' + (x0 + w) + ' ' + top + ' ' + (x0 + w) + ' ' + (top + r) + ' V' + bot + ' Z';
      const bar = s('path', { d, class: 'bar' + (hl ? ' hl' : '') + (TONES[tone] && tone !== 'ok' ? ' tone-' + tone : ''), style: TONES[tone] && tone !== 'ok' ? '' : 'fill:' + color(x.key) });
      bar.addEventListener('mousemove', (e) => tip('<div class="tip-h">' + esc(timeX ? clock(x.cat, true) : x.cat) + '</div><span class="sw" style="background:' + color(x.key) + '"></span>' + esc(x.key) + ' <b>' + esc(fmtUnit(x.v, unit)) + '</b>' + (typeof hl === 'string' ? '<br><i>' + esc(hl) + '</i>' : ''), e.clientX, e.clientY));
      bar.addEventListener('mouseleave', () => tip(null));
      svg.append(bar);
    });
    body.append(legend(sorted.map((k) => ({ key: k, color: color(k) }))) || '', svg);
  }
  function timeline(n, body, rows) {
    const c = this.ctx(n, rows);
    body.innerHTML = '';
    if (!rows.length) { body.append(h('div', { class: 'empty', text: 'no spans' })); return; }
    const lk = n.attrs.lane || 'lane', sk = n.attrs.start || 't0', ek = n.attrs.end || 't1';
    const div = { ns: 1e6, us: 1e3, ms: 1, s: 1e-3 }[n.attrs.clock || 'ms'] || 1;
    const spans = rows.filter((r) => typeof r[sk] === 'number' && typeof r[ek] === 'number').map((r) => ({ r, a: r[sk] / div, b: r[ek] / div, lane: String(r[lk]) }));
    const lanes = []; spans.forEach((x) => { if (lanes.indexOf(x.lane) < 0) lanes.push(x.lane); });
    if (lanes.every((l) => !isNaN(l))) lanes.sort((a, b) => a - b);
    const W = this.width(body), LH = 22, L = 80, R = 8, T = 4, B = 20, H = T + lanes.length * LH + B;
    let lo = Math.min.apply(null, spans.map((x) => x.a)), hi = Math.max.apply(null, spans.map((x) => x.b));
    if (hi === lo) hi = lo + 1;
    const sx = (v) => L + (v - lo) / (hi - lo) * (W - L - R);
    const svg = s('svg', { class: 'chart timeline', width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': n.title || 'timeline' });
    lanes.forEach((l, i) => { const y = T + i * LH; svg.append(s('rect', { x: L, y, width: W - L - R, height: LH - 4, class: i % 2 ? 'lane alt' : 'lane' }), s('text', { x: L - 8, y: y + LH / 2 + 2, 'text-anchor': 'end', class: 'tick', text: String(l).slice(0, 12) })); });
    const nt = isTime(lo) ? timeTicks(lo, hi, Math.floor((W - L) / 90)) : null;
    if (nt) nt.ticks.forEach((v) => svg.append(s('text', { x: sx(v), y: H - 6, 'text-anchor': 'middle', class: 'tick', text: timeLabel(v, nt.step) })));
    else nice(lo, hi, Math.floor((W - L) / 80)).ticks.filter((v) => v >= lo && v <= hi).forEach((v) => svg.append(s('text', { x: sx(v), y: H - 6, 'text-anchor': 'middle', class: 'tick', text: fmtNum(v) + ' ms' })));
    spans.forEach((x) => {
      const i = lanes.indexOf(x.lane), y = T + i * LH + 3, w = Math.max(2, sx(x.b) - sx(x.a));
      const tone = n.fns.tone ? this.call(n, 'tone', n.fns.tone, [x.r, c], 'ok') : 'ok';
      const label = n.fns.label ? this.call(n, 'label', n.fns.label, [x.r, c], '') : '';
      const g = s('g', { class: 'span tone-' + (TONES[tone] ? tone : 'ok') }, [s('rect', { x: sx(x.a), y: y - 1, width: w, height: LH - 6, rx: 2 })]);
      if (label && w > label.length * 6.2 + 8) g.append(s('text', { x: sx(x.a) + 5, y: y + LH / 2 - 1, class: 'span-label', text: label }));
      else if (label && n.attrs.lane === 'stage') g.append(s('text', { x: sx(x.b) + 4, y: y + LH / 2 - 1, class: 'span-label out', text: label }));
      g.addEventListener('mousemove', (e) => tip('<div class="tip-h">' + esc(x.lane) + '</div>' + esc(label || '') + '<br>' + fmtNum(x.b - x.a) + ' ms · ' + Object.keys(x.r).filter((k) => !/^(seq|ts|key)$/.test(k)).slice(0, 6).map((k) => esc(k) + '=' + esc(typeof x.r[k] === 'number' ? fmtNum(x.r[k]) : x.r[k])).join(' '), e.clientX, e.clientY));
      g.addEventListener('mouseleave', () => tip(null));
      svg.append(g);
    });
    body.append(svg);
  }
  function heat(n, body, rows) {
    const c = this.ctx(n, rows);
    body.innerHTML = '';
    if (!rows.length) { body.append(h('div', { class: 'empty', text: 'no rows' })); return; }
    const xk = n.attrs.x || 't', yk = n.attrs.y, vk = n.attrs.v || Object.keys(rows[0]).find((k) => k !== xk && k !== yk);
    const xs = [], ys = [];
    rows.forEach((r) => { if (xs.indexOf(r[xk]) < 0) xs.push(r[xk]); if (ys.indexOf(r[yk]) < 0) ys.push(r[yk]); });
    xs.sort((a, b) => a - b); ys.sort((a, b) => (isNaN(a) || isNaN(b) ? String(a).localeCompare(String(b)) : a - b));
    const vals = rows.map((r) => r[vk]).filter((v) => typeof v === 'number');
    const lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    const W = this.width(body), L = 92, R = 12, T = 6, B = 22, CH = Math.min(26, Math.max(14, 160 / ys.length)), H = T + ys.length * CH + B;
    const cw = (W - L - R) / xs.length;
    const unit = c.attr('unit');
    const svg = s('svg', { class: 'chart heat', width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': n.title || 'heat map' });
    ys.forEach((y, i) => svg.append(s('text', { x: L - 8, y: T + i * CH + CH / 2 + 4, 'text-anchor': 'end', class: 'tick', text: String(y).slice(0, 14) })));
    const tt = isTime(xs[0]) ? timeTicks(xs[0], xs[xs.length - 1], Math.floor((W - L) / 90)) : null;
    if (tt) tt.ticks.forEach((v) => { const i = xs.findIndex((x) => x >= v); if (i >= 0) svg.append(s('text', { x: L + (i + 0.5) * cw, y: H - 6, 'text-anchor': 'middle', class: 'tick', text: timeLabel(v, tt.step) })); });
    const step = (v) => { const t = hi === lo ? 0.5 : (Math.log1p(v - lo) / Math.log1p(hi - lo)); return Math.max(1, Math.min(7, 1 + Math.round(t * 6))); };
    rows.forEach((r) => {
      const v = r[vk]; if (typeof v !== 'number') return;
      const i = xs.indexOf(r[xk]), j = ys.indexOf(r[yk]);
      const cell = s('rect', { x: L + i * cw + 1, y: T + j * CH + 1, width: Math.max(1, cw - 2), height: CH - 2, rx: 2, class: 'cell q' + step(v) });
      cell.addEventListener('mousemove', (e) => tip('<div class="tip-h">' + esc(yk + ' ' + r[yk]) + '</div>' + (isTime(r[xk]) ? clock(r[xk]) : esc(r[xk])) + ' · <b>' + esc(fmtUnit(v, unit)) + '</b>', e.clientX, e.clientY));
      cell.addEventListener('mouseleave', () => tip(null));
      svg.append(cell);
    });
    const leg = h('div', { class: 'legend heat-legend' }, [h('span', { text: fmtUnit(lo, unit) }), h('span', { class: 'ramp' }, [1, 2, 3, 4, 5, 6, 7].map((q) => h('i', { class: 'q' + q }))), h('span', { text: fmtUnit(hi, unit) })]);
    body.append(leg, svg);
  }

  /* ---------- a little markdown ---------- */
  function md(t) {
    const inline = (x) => esc(x).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
    const out = []; let list = false;
    String(t).split('\n').forEach((line) => {
      const m = /^\s*[-*] (.*)$/.exec(line);
      if (m) { if (!list) { out.push('<ul>'); list = true; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      if (list) { out.push('</ul>'); list = false; }
      if (/^#{1,3} /.test(line)) out.push('<h4>' + inline(line.replace(/^#+ /, '')) + '</h4>');
      else if (line.trim()) out.push('<p>' + inline(line) + '</p>');
    });
    if (list) out.push('</ul>');
    return out.join('');
  }

  window.TapRender = { BoardRender, fmtNum, fmtUnit, clock, ago, md, toast, tip, esc, h, s, sparkSvg };
})();
