/* Tap's live widgets, tiles, screenshots and exports.
   A widget is a node's source (ui.…) built into a small board of its own (buildView) and
   kept live: its queries rerun when events of the types they read arrive, as a board's do.
   Widgets show in the agent's chat (ws.show, or "→ chat" on a panel) and as tiles (pinned,
   saved in tiles/<id>, the Tiles view). Each exports to PNG, SVG, HTML (working: hover and
   formatting, with its rows), static HTML, CSV and JSON. Screenshots rasterize the DOM
   through an SVG foreignObject, as Relay's exports do, and lint what they show (clipped
   text, overlapping or cut-off labels, empty charts, errors), for models that read text only. */
(function () {
  'use strict';
  const A = window.TapApp, C = window.TapCore, D = window.TapDSL, R = window.TapRender;
  const st = A.st, h = R.h;
  const lives = new Set();
  let seq = 0;

  /* ---------- live widgets ---------- */
  // o: { src | node | query, title, params, where: 'chat' | 'tile' | 'shot', id }
  function Live(o) {
    this.where = o.where || 'chat';
    this.id = o.id || 'w' + (++seq);
    this.scope = D.create(A.env({ install: () => { throw new Error('a widget shows a node; it does not install handlers (ws.install does)'); } }));
    let node = o.node;
    if (!node && o.src) node = this.scope.evaluate('return (' + o.src + ');');
    if (node && node._isQuery) node = this.scope.ui.table(node);
    if (!node || !node._isNode) throw new TypeError('a widget is a ui node (ui.chart.line(q)…, ui.table(q), ui.stat(q)…), a query, or the source of one');
    if (!node._state.id) node = node.id(this.id.replace(/[^\w-]/g, '-'));
    this.node = node;
    this.src = node.toSource();
    this.params = Object.assign({}, st.ir ? st.ir.values : {}, o.params || {});
    // a node that reads params nobody gave: name them all, and how to give them (synthesis of rounds 1-3)
    const missing = [];
    for (let i = 0; i < 16; i++) {
      try { this.ir = this.scope.buildView(node, { params: this.params, runs: A.runIds(), openRun: st.head.run }); break; }
      catch (e) {
        const m = /param "([^"]+)" has no value/.exec(e.message);
        if (!m || missing.indexOf(m[1]) >= 0) throw e;
        missing.push(m[1]); this.params[m[1]] = '';
      }
    }
    if (missing.length) throw new TypeError('this node reads param' + (missing.length > 1 ? 's ' : ' ') + missing.join(', ') + ', and nothing gives ' + (missing.length > 1 ? 'them' : 'it') + ' a value here: ws.show(node, { params: { ' + missing.map((m) => m + ': …').join(', ') + ' } }) (ws.screenshot(node, { params }) and ws.tile(node, { params }) too). On a board, declare it: .params(param.…(' + JSON.stringify(missing[0]) + ', …))');
    this.params = Object.assign({}, this.ir.values);
    const root = this.ir.nodes[this.ir.root];
    this.title = o.title || (root && (root.title || root.attrs.label)) || (root ? root.kind : 'widget');
    this.data = {}; this.errs = {}; this.dirty = new Set(); this.timer = null; this.last = 0; this.seq = 0;
    lives.add(this);
  }
  Live.prototype.reads = function () {
    const r = { types: {}, views: {} };
    Object.values(this.ir.queries).forEach((q) => { (q.reads.types || []).forEach((t) => { r.types[t] = 1; }); (q.reads.views || []).forEach((v) => { r.views[v] = 1; }); });
    return { types: Object.keys(r.types), views: Object.keys(r.views) };
  };
  Live.prototype.fetch = async function (qids) {
    const ir = this.ir;
    qids = qids || Object.keys(ir.queries);
    const sqlq = qids.filter((q) => ir.queries[q] && !ir.queries[q].runs);
    qids.filter((q) => ir.queries[q] && ir.queries[q].runs).forEach((q) => { this.data[q] = st.extra.runs; });
    if (sqlq.length) {
      let res;
      try { res = await A.call('queryMany', { queries: sqlq.map((q) => ({ sql: ir.queries[q].sql, args: ir.queries[q].args })) }); }
      catch (e) { sqlq.forEach((q) => { this.errs[q] = e.message; }); res = null; }
      if (res) sqlq.forEach((q, i) => {
        const r = res[i], x = ir.queries[q];
        if (r.error) { this.errs[q] = r.error; this.data[q] = []; return; }
        delete this.errs[q];
        let rows = C.shapeRows(x.spec, r.rows || []);
        if (x.spec.post && x.spec.post.length) { try { rows = C.applyPost(x.spec, rows, { params: ir.values }); } catch (e) { this.errs[q] = '▶ ' + e.message; } }
        this.data[q] = rows;
      });
    }
    this.seq = st.head.seq; this.last = Date.now();
    return qids;
  };
  Live.prototype.mount = async function (host) {
    this.host = host;
    host.innerHTML = '';
    host.append(h('div', { class: 'empty', text: 'running ' + Object.keys(this.ir.queries).length + ' queries…' }));
    await this.fetch();
    const scope = this.scope, ir = this.ir;
    this.render = new R.BoardRender(host, { ir, data: this.data, extra: st.extra, sub: (node, id) => scope.buildView(node._state.id ? node : node.id(id.replace(/[^\w-]/g, '-')), { params: ir.values }) });
    this.render.mount();
    this.errors();
    return this;
  };
  Live.prototype.errors = function () {
    Object.keys(this.errs).forEach((q) => (this.ir.queries[q].nodes || []).forEach((n) => { const node = this.ir.nodes[n.split(':')[0]]; if (node && this.render) this.render.err(node, this.errs[q]); }));
  };
  Live.prototype.repaint = function () { if (this.render) this.ir.order.forEach((id) => this.render.paint(id)); };
  Live.prototype.flush = async function () {
    this.timer = null;
    if (!this.render || !this.host || !this.host.isConnected || !this.dirty.size) return;
    const qids = Array.from(this.dirty); this.dirty.clear();
    await this.fetch(qids);
    const touched = new Set();
    qids.forEach((q) => (this.ir.queries[q].nodes || []).forEach((n) => touched.add(n.split(':')[0])));
    this.repaint(); this.errors();
    touched.forEach((id) => this.render.pulse(id));
  };
  Live.prototype.schedule = function () {
    if (this.timer || !this.dirty.size || !this.host || !this.host.isConnected) return;
    this.timer = setTimeout(() => this.flush(), Math.max(150, 1000 - (Date.now() - this.last)));
  };
  Live.prototype.drop = function () { lives.delete(this); if (this.timer) clearTimeout(this.timer); if (this.render && this.render.ro) this.render.ro.disconnect(); this.render = null; };
  // what the widget shows, as text (the agent's b.show() for one widget)
  Live.prototype.shows = function () {
    const out = [];
    this.ir.order.forEach((id) => {
      const n = this.ir.nodes[id]; const el = this.render && this.render.els[id];
      if (!el || !el.classList.contains('panel')) return;
      const o = { id, kind: n.kind };
      const body = el.querySelector(':scope > .panel-body');
      const rows = this.render.rowsOf(id);
      if (n.kind === 'stat') o.shows = (body ? body.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 120);
      else o.shows = rows ? rows.length + ' rows' : '';
      if (rows && !rows.length) o.shows = 'EMPTY (no rows)';
      const er = el.querySelector(':scope > .panel-err:not([hidden])'); if (er && er.textContent) o.error = er.textContent.trim();
      out.push(o);
    });
    return out;
  };
  Live.prototype.rows = function () { const o = {}; Object.keys(this.ir.queries).forEach((q) => { o[q] = this.data[q] || []; }); return o; };

  function onTick(t) {
    if (!t || !lives.size) return;
    const types = Object.keys(t.types || {}), views = Object.keys(t.views || {});
    lives.forEach((w) => {
      if (!w.render) return;
      Object.keys(w.ir.queries).forEach((qid) => {
        const q = w.ir.queries[qid];
        if (q.runs) { if (t.runs || types.length) w.dirty.add(qid); return; }
        if (q.reads.types.some((x) => types.some((ty) => x === '*' || C.globRe(x).test(ty))) || q.reads.views.some((v) => views.indexOf(v) >= 0)) w.dirty.add(qid);
      });
      w.schedule();
    });
  }
  A.tickHooks.push(onTick);
  function wake() { lives.forEach((w) => w.schedule()); }
  function dropWhere(where) { lives.forEach((w) => { if (w.where === where) w.drop(); }); }
  function find(id) { let f = null; lives.forEach((w) => { if (w.id === id) f = w; }); return f; }

  /* ---------- downloads ---------- */
  let dl;
  async function save(filename, data) {
    if (dl === undefined) dl = window.claude && claude.use ? await claude.use('downloads').catch(() => null) : null;
    if (dl) {
      try { await dl.save({ filename, data }); R.toast('saved ' + filename); }
      catch (e) { if (e.code !== 'declined') R.toast('could not save ' + filename + ' (' + (e.code || e.message) + ')', 'bad'); }
      return;
    }
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
    const a = h('a', { href: url, download: filename }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const slug = (s) => String(s || 'tap').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tap';

  /* ---------- rasterizing ---------- */
  let css = null;
  function pageCss() {
    if (css) return css;
    const out = [];
    for (const sh of Array.from(document.styleSheets)) { try { for (const r of Array.from(sh.cssRules)) out.push(r.cssText); } catch (e) { /* cross-origin */ } }
    return (css = out.join('\n'));
  }
  function theme() { return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; }
  // an element as a standalone SVG (foreignObject): what screenshots and PNG export draw
  function svgOf(el, o) {
    o = o || {};
    const pad = o.pad == null ? 10 : o.pad;
    const W = Math.ceil(o.width || el.getBoundingClientRect().width || el.scrollWidth);
    const H = Math.ceil(Math.max(el.scrollHeight, el.getBoundingClientRect().height));
    const clone = el.cloneNode(true);
    clone.style.width = W + 'px'; clone.style.height = 'auto'; clone.style.maxHeight = 'none'; clone.style.overflow = 'visible';
    clone.querySelectorAll('.w-acts, .w-menu, .doc-btn, .panel-menu').forEach((x) => x.remove());
    const xml = new XMLSerializer().serializeToString(clone);
    const bs = getComputedStyle(document.body);
    const w = W + 2 * pad, hh = H + 2 * pad;
    return '<svg xmlns="http://www.w3.org/2000/svg" data-theme="' + theme() + '" width="' + w + '" height="' + hh + '" viewBox="0 0 ' + w + ' ' + hh + '">' +
      '<foreignObject x="0" y="0" width="' + w + '" height="' + hh + '"><div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;width:' + w + 'px;min-height:' + hh + 'px;padding:' + pad + 'px;background:var(--ground);color:var(--ink);font:' + bs.font.replace(/"/g, "'").replace(/&/g, '&amp;') + '">' +
      '<style><![CDATA[' + pageCss().replace(/\]\]>/g, ']] >') + ']]></style>' + xml + '</div></foreignObject></svg>';
  }
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('the browser could not draw the snapshot')); i.src = src; }); }
  // PNG of an element. o.max caps the longest side (the model's images: 1568)
  async function png(el, o) {
    o = o || {};
    const svg = svgOf(el, o);
    const img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    let k = o.scale || 2;
    const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
    if (o.max) k = Math.min(k, o.max / Math.max(w0, h0));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w0 * k)); cv.height = Math.max(1, Math.round(h0 * k));
    const x = cv.getContext('2d');
    x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ground') || '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    x.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    return { blob, w: cv.width, h: cv.height };
  }
  // a chart's own SVG, standalone (computed styles inlined), else the foreignObject one
  function chartSvg(el) {
    const svgs = el.querySelectorAll('.panel-body svg');
    if (svgs.length !== 1) return svgOf(el);
    const svg = svgs[0], c = svg.cloneNode(true);
    const src = [svg].concat(Array.from(svg.querySelectorAll('*'))), dst = [c].concat(Array.from(c.querySelectorAll('*')));
    src.forEach((e, i) => {
      const cs = getComputedStyle(e), d = dst[i];
      ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline'].forEach((p) => { const v = cs.getPropertyValue(p); if (v && v !== 'normal') d.style.setProperty(p, v); });
      d.removeAttribute('class');
    });
    const r = svg.getBoundingClientRect();
    c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (!c.getAttribute('width')) c.setAttribute('width', Math.round(r.width));
    if (!c.getAttribute('height')) c.setAttribute('height', Math.round(r.height));
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', getComputedStyle(document.documentElement).getPropertyValue('--paper').trim() || '#fff');
    c.insertBefore(bg, c.firstChild);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(c);
  }

  /* ---------- what a screenshot shows, checked ---------- */
  function lint(el) {
    const issues = [], at = (x) => { const p = x.closest('[data-node]'); return p ? p.dataset.node : ''; };
    const add = (o) => { if (issues.length < 24) issues.push(o); };
    el.querySelectorAll('.panel-err').forEach((e) => { if (!e.hidden && e.textContent.trim()) add({ at: at(e), issue: 'error', text: e.textContent.trim().slice(0, 200) }); });
    el.querySelectorAll('.empty').forEach((e) => add({ at: at(e), issue: 'empty', text: e.textContent.trim().slice(0, 80) }));
    el.querySelectorAll('.panel-body *, .stat-value, .panel-title').forEach((x) => {
      if (x.closest('svg') || x.children.length || !x.textContent.trim() || !x.clientWidth) return;
      if (x.scrollWidth > x.clientWidth + 2) add({ at: at(x), issue: 'text cut off', text: x.textContent.trim().slice(0, 80) });
    });
    el.querySelectorAll('.panel-body, .panel-body *').forEach((x) => {
      if (x.closest('svg') || x.scrollWidth <= x.clientWidth + 2 || !x.clientWidth) return;
      const ox = getComputedStyle(x).overflowX;
      if (ox === 'auto' || ox === 'scroll') add({ at: at(x), issue: 'scrolls sideways', text: 'content ' + x.scrollWidth + 'px wide in ' + x.clientWidth + 'px: fewer or narrower columns, or a wider span' });
    });
    el.querySelectorAll('svg').forEach((svg) => {
      if (svg.closest('.tone-badge')) return;
      const sr = svg.getBoundingClientRect(); if (!sr.width) return;
      const ts = Array.from(svg.querySelectorAll('text')).map((t) => ({ r: t.getBoundingClientRect(), s: t.textContent.trim() })).filter((x) => x.s && x.r.width);
      let n = 0;
      ts.forEach((a) => { if (n < 4 && (a.r.left < sr.left - 2 || a.r.right > sr.right + 2 || a.r.top < sr.top - 2 || a.r.bottom > sr.bottom + 2)) { n++; add({ at: at(svg), issue: 'label outside the chart', text: a.s.slice(0, 60) }); } });
      let m = 0;
      for (let i = 0; i < ts.length && m < 4; i++) for (let j = i + 1; j < ts.length && m < 4; j++) {
        const a = ts[i].r, b = ts[j].r;
        const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ix > 2 && iy > 2 && ix * iy > 0.25 * Math.min(a.width * a.height, b.width * b.height)) { m++; add({ at: at(svg), issue: 'labels overlap', text: ts[i].s.slice(0, 40) + ' / ' + ts[j].s.slice(0, 40) }); }
      }
      const marks = svg.querySelectorAll('path, rect, circle, polyline, polygon').length;
      if (!marks && svg.closest('.panel-body') && !svg.closest('.stat-body')) add({ at: at(svg), issue: 'chart draws nothing' });
    });
    return issues;
  }

  /* ---------- exports ---------- */
  async function scriptText(path) { const r = await fetch(path); if (!r.ok) throw new Error(path + ': ' + r.status); return r.text(); }
  const scriptTag = (t) => '<script>' + t.replace(/<\/script/gi, '<\\/script') + '</script>';
  const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // a working HTML file: the renderer, the node's source, its params and rows (hover, formats)
  async function htmlOf(items, title) {
    const [core, dsl, render] = await Promise.all(['verbs/lib/core.js', 'verbs/lib/dsl.js', 'js/render.js'].map(scriptText));
    const data = items.map((w) => ({ id: w.id, title: w.title, src: w.src, params: w.params, rows: w.rows(), span: w.span || 1 }));
    const extra = { runs: st.extra.runs, handlers: st.extra.handlers, types: st.extra.types };
    const boot = 'window.addEventListener("DOMContentLoaded", function () {\n' +
      '  var X = JSON.parse(document.getElementById("tap-data").textContent), grid = document.getElementById("tiles");\n' +
      '  X.items.forEach(function (it) {\n' +
      '    var box = document.createElement("div"); box.className = "widget export-tile"; box.style.gridColumn = "span " + (it.span || 1);\n' +
      '    var head = document.createElement("div"); head.className = "w-head"; head.innerHTML = "<span class=\\"w-title\\"></span>"; head.firstChild.textContent = it.title; box.appendChild(head);\n' +
      '    var body = document.createElement("div"); body.className = "w-body"; box.appendChild(body); grid.appendChild(box);\n' +
      '    try {\n' +
      '      var s = TapDSL.create({ warn: function () {} }), node = s.evaluate("return (" + it.src + ");");\n' +
      '      var ir = s.buildView(node, { params: it.params, runs: X.extra.runs.map(function (r) { return r.id; }) });\n' +
      '      new TapRender.BoardRender(body, { ir: ir, data: it.rows, extra: X.extra }).mount();\n' +
      '    } catch (e) { body.textContent = "could not draw: " + e.message; }\n' +
      '  });\n' +
      '});';
    const json = JSON.stringify({ items: data, extra, at: Date.now(), seq: st.head.seq }).replace(/</g, '\\u003c');
    return '<!DOCTYPE html>\n<html lang="en" data-theme="' + theme() + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escHtml(title) + '</title>\n<style>' + pageCss() + '\nbody{height:auto;padding:16px 20px}.export-head{display:flex;align-items:baseline;gap:10px;margin:0 0 10px}.export-head h1{font:600 16px/1.2 var(--sans);margin:0}</style></head>\n<body><div class="export-head"><h1>' + escHtml(title) + '</h1><span class="muted small">exported from Tap, ' + escHtml(new Date().toLocaleString()) + ' · seq ' + st.head.seq + ' · a snapshot: the rows are in this file</span></div><div class="tiles-grid" id="tiles"></div>\n' +
      '<script type="application/json" id="tap-data">' + json + '</script>\n' + scriptTag(core) + '\n' + scriptTag(dsl) + '\n' + scriptTag(render) + '\n' + scriptTag(boot) + '\n</body></html>\n';
  }
  function staticHtml(el, title) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.w-acts, .w-menu, .doc-btn, .panel-menu').forEach((x) => x.remove());
    return '<!DOCTYPE html>\n<html lang="en" data-theme="' + theme() + '"><head><meta charset="utf-8"><title>' + escHtml(title) + '</title><style>' + pageCss() + '\nbody{height:auto;padding:16px}</style></head><body>' + clone.outerHTML + '</body></html>\n';
  }
  function csvOf(rows) {
    const cols = []; rows.forEach((r) => Object.keys(r).forEach((k) => { if (cols.indexOf(k) < 0) cols.push(k); }));
    const cell = (v) => { if (v == null) return ''; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [cols.join(',')].concat(rows.map((r) => cols.map((c) => cell(r[c])).join(','))).join('\n') + '\n';
  }
  async function exportAs(kind, w, el) {
    const name = slug(w.title);
    try {
      if (kind === 'png') return save(name + '.png', (await png(el, { scale: 2 })).blob);
      if (kind === 'svg') return save(name + '.svg', chartSvg(el));
      if (kind === 'html') return save(name + '.html', await htmlOf([w], w.title));
      if (kind === 'static') return save(name + '-static.html', staticHtml(el, w.title));
      const qs = Object.keys(w.ir.queries), rows = w.rows();
      if (kind === 'csv') return save(name + '.csv', qs.length === 1 ? csvOf(rows[qs[0]]) : qs.map((q) => '# ' + q + '\n' + csvOf(rows[q])).join('\n'));
      if (kind === 'json') return save(name + '.json', JSON.stringify({ title: w.title, source: w.src, params: w.params, rows: qs.length === 1 ? rows[qs[0]] : rows }, null, 2));
    } catch (e) { R.toast(kind + ': ' + e.message, 'bad'); }
  }
  function exportMenu(w, el) {
    const items = [['png', 'PNG'], ['svg', 'SVG'], ['html', 'HTML (working)'], ['static', 'HTML (no scripts)'], ['csv', 'CSV'], ['json', 'JSON']];
    const menu = h('div', { class: 'w-menu', hidden: true }, items.map(([k, l]) => h('button', { text: l, onclick: (e) => { e.stopPropagation(); menu.hidden = true; exportAs(k, w, el); } })));
    const btn = h('button', { class: 'w-btn', text: '⤓', title: 'export: PNG, SVG, HTML, CSV, JSON', 'aria-label': 'export', onclick: (e) => { e.stopPropagation(); document.querySelectorAll('.w-menu').forEach((m) => { if (m !== menu) m.hidden = true; }); menu.hidden = !menu.hidden; } });
    return h('span', { class: 'w-export' }, [btn, menu]);
  }
  document.addEventListener('click', () => document.querySelectorAll('.w-menu').forEach((m) => { m.hidden = true; }));

  /* ---------- the widget's frame ---------- */
  function frame(w, where, extra) {
    const box = h('div', { class: 'widget w-' + where, 'data-widget': w.id });
    const src = h('pre', { class: 'w-src mono small', hidden: true, text: w.src });
    const acts = h('span', { class: 'w-acts' }, [
      where !== 'tile' ? h('button', { class: 'w-btn', text: '⊞', title: 'pin as a tile', 'aria-label': 'pin as a tile', onclick: () => pin(w) }) : null,
      where !== 'tile' && st.view === 'board' && st.cur ? h('button', { class: 'w-btn', text: '＋', title: 'add to board ' + st.cur, 'aria-label': 'add to the board', onclick: () => addToBoard(w) }) : null,
      where === 'tile' ? h('button', { class: 'w-btn', text: '✦', title: 'ask the agent about this tile', 'aria-label': 'ask the agent', onclick: () => toChat(w) }) : null,
      exportMenu(w, box),
      h('button', { class: 'w-btn', text: '</>', title: 'its source', 'aria-label': 'source', onclick: () => { src.hidden = !src.hidden; } }),
    ].concat(extra || []));
    box.append(h('div', { class: 'w-head' }, [h('span', { class: 'w-title', text: w.title }), h('span', { class: 'w-id', text: w.id }), h('span', { class: 'grow' }), acts]), src);
    const body = h('div', { class: 'w-body' });
    box.append(body);
    w.ready = w.mount(body);
    return box;
  }
  async function pin(w, o) {
    o = o || {};
    const id = o.id || 't' + Date.now().toString(36);
    await st.db.doc('tiles/' + id).set({ id, title: o.title || w.title, src: w.src, params: w.params, span: o.span || 1, at: Date.now(), by: o.by || st.me || 'you' });
    if (!o.quiet) R.toast('pinned to Tiles: ' + (o.title || w.title));
    return id;
  }
  async function addToBoard(w) {
    const doc = st.boards[st.cur]; if (!doc) return;
    let id = w.ir.root, n = 1;
    while (st.ir && st.ir.nodes[id]) id = w.ir.root + '-' + (++n);
    const src = id === w.ir.root ? w.src : w.scope.evaluate('return (' + w.src + ');').id(id).toSource();
    try { await A.setOverrides((doc.overrides || []).concat([{ op: 'add', src }])); R.toast('added ' + id + ' to ' + st.cur + ' (an override: the IR drawer removes it)'); }
    catch (e) { R.toast(e.message, 'bad'); }
  }
  function toChat(w) { if (window.TapAgent) window.TapAgent.about('tile ' + w.title + ' (' + w.id + '), source: ' + w.src.slice(0, 600)); }

  // a panel on the open board as a widget's source and params
  function panelWidget(id, where) {
    const n = st.ir && st.ir.nodes[id];
    if (!n || !n.src) throw new Error('no panel ' + id + ' on the open board');
    return new Live({ src: n.src, params: st.ir.values, title: n.title || n.attrs.label || id, where });
  }
  function panelMenu(id, btn) {
    document.querySelectorAll('.w-menu').forEach((m) => { m.hidden = true; });
    const el = btn.closest('[data-node]');
    const items = [
      ['→ chat', async () => { const w = panelWidget(id, 'chat'); window.TapAgent.showWidget(w, 'from ' + st.cur); }],
      ['⊞ pin as tile', async () => { const w = panelWidget(id, 'shot'); await pin(w); w.drop(); }],
      ['PNG', () => exportPanel('png', id, el)], ['SVG', () => exportPanel('svg', id, el)], ['HTML', () => exportPanel('html', id, el)], ['CSV', () => exportPanel('csv', id, el)],
    ];
    let menu = btn.parentNode.querySelector('.w-menu');
    if (menu) { menu.remove(); return; }
    menu = h('div', { class: 'w-menu' }, items.map(([l, f]) => h('button', { text: l, onclick: (e) => { e.stopPropagation(); menu.remove(); f(); } })));
    btn.parentNode.append(menu);
  }
  async function exportPanel(kind, id, el) {
    const w = panelWidget(id, 'shot');
    try { if (kind !== 'png' && kind !== 'svg') await w.fetch(); await exportAs(kind, w, el); } finally { w.drop(); }
  }

  /* ---------- tiles ---------- */
  let tileLives = [];
  function tilesView() {
    st.view = 'tiles'; st.ir = null; st.render = null; A.side();
    tileLives.forEach((w) => w.drop()); tileLives = [];
    const main = document.getElementById('main'); main.innerHTML = '';
    const ids = Object.keys(st.tiles || {}).sort((a, b) => (st.tiles[a].at || 0) - (st.tiles[b].at || 0));
    const items = ids.map((k) => st.tiles[k]);
    const all = h('button', { class: 'btn', text: '⤓ Export all (HTML)', onclick: async () => { try { await save('tap-tiles.html', await htmlOf(tileLives, 'Tap tiles')); } catch (e) { R.toast(e.message, 'bad'); } } });
    main.append(h('div', { class: 'bhead' }, [h('div', null, [h('h1', { text: 'Tiles' }), h('div', { class: 'muted small', text: items.length ? items.length + ' pinned widgets, live. Pin from the agent’s chat (⊞) or a panel’s ⋯ menu.' : 'Nothing pinned yet. Pin a widget from the agent’s chat (⊞) or a panel’s ⋯ menu.' })]), h('span', { class: 'grow' }), items.length ? all : null]));
    const grid = h('div', { class: 'tiles-grid' });
    main.append(grid);
    items.forEach((t) => {
      let w;
      try { w = new Live({ src: t.src, params: t.params, title: t.title, where: 'tile', id: t.id }); }
      catch (e) { grid.append(h('div', { class: 'widget' }, [h('div', { class: 'w-head' }, [h('span', { class: 'w-title', text: t.title })]), h('div', { class: 'board-err', text: e.message })])); return; }
      w.span = t.span || 1;
      tileLives.push(w);
      const el = frame(w, 'tile', [h('button', { class: 'w-btn', text: '✕', title: 'unpin', 'aria-label': 'unpin', onclick: async () => { await st.db.doc('tiles/' + t.id).delete(); } })]);
      if (w.span > 1) el.style.gridColumn = 'span ' + w.span;
      grid.append(el);
    });
  }
  function leaveTiles() { tileLives.forEach((w) => w.drop()); tileLives = []; }

  window.TapLive = { Live, frame, lives, wake, dropWhere, find, png, svgOf, chartSvg, lint, htmlOf, staticHtml, csvOf, save, exportAs, pin, tilesView, leaveTiles, panelMenu, panelWidget, slug };
})();
