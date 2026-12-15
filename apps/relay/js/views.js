/* ---------- widgets (generative UI) ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WIDGETS = {};
function slider(id, label, st, k, o, after) {
  const out = h('b', null, o.fmt(st[k]));
  const inp = h('input', { type: 'range', id, min: o.min, max: o.max, step: o.step || 1, value: st[k] });
  inp.addEventListener('input', () => { st[k] = +inp.value; out.textContent = o.fmt(st[k]); after(); });
  return h('label', { class: 'ctrl', for: id }, h('span', { class: 'l' }, label, out), inp);
}
function segCtl(label, st, k, opts, after) {
  return h('div', { class: 'ctrl' }, h('span', { class: 'l' }, label), seg(opts.map(o => [o, String(o)]), st[k], v => { st[k] = v; after(); }));
}
// What a person changes in a widget (sliders, choices, sorting) is its
// state: save it, debounced, wherever the widget is drawn in a workspace.
function persistWidget(el, w) {
  const save = () => { if (!READONLY) ST.saveObjSoon(w); };
  for (const ev of ['input', 'change', 'click']) el.addEventListener(ev, save);
}
function statsEl(items, wide) {
  return h('div', { class: 'stats' + (wide ? ' wide' : '') }, items.map(s => h('div', { class: 'stat' }, h('span', { class: 'l' }, s.l), h('span', { class: 'n' }, s.n), s.d && h('span', { class: 'd' }, s.d))));
}
function mortgage(P, rate, years, extra = 0) {
  const r = rate / 100 / 12, n = years * 12, pay = r ? P * r / (1 - (1 + r) ** -n) : P / n;
  let bal = P, tot = 0, months = 0; const rows = [];
  for (let y = 1; y <= years && bal > 0.5; y++) {
    let pi = 0, ii = 0;
    for (let k = 0; k < 12 && bal > 0.5; k++) { const int = bal * r; let pr = pay + extra - int; if (pr > bal) pr = bal; bal -= pr; pi += pr; ii += int; months++; }
    tot += ii; rows.push({ y, pi, ii, bal });
  }
  return { pay, rows, tot, months };
}
function niceStep(x) { const p = 10 ** Math.floor(Math.log10(x)), f = x / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
function shortNum(v) { return v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v)); }
function lineChart(rows, xk, yks, labels, H, fmt = v => fmtUsd(v)) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const tip = h('div', { class: 'tip' }, 'Point at the chart to read values');
  const wrap = h('div', { class: 'chart' }, svg, tip);
  let geo = null;
  const draw = () => {
    const W = wrap.clientWidth; if (W < 60) return;
    const L = 46, R = 10, T = 8, B = 20, vals = rows.flatMap(r => yks.map(k => r[k]));
    let lo = Math.min(...vals), hi = Math.max(...vals); const sp = hi - lo || 1; lo = lo >= 0 ? Math.max(0, lo - sp * .2) : lo - sp * .1; hi += sp * .1;
    const st = niceStep((hi - lo) / 4), t0 = Math.ceil(lo / st) * st;
    const X = i => L + i * (W - L - R) / Math.max(1, rows.length - 1), Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let s = '';
    for (let v = t0; v <= hi; v += st) s += `<line class="gr" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${L - 6}" y="${Y(v) + 3}" text-anchor="end">${shortNum(v)}</text>`;
    // label every k-th point so labels keep ~56 px apart
    const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((W - L - R) / 56))));
    rows.forEach((r, i) => { if (i % every) return; const x = String(r[xk]); const lab = /^\d{4}-\d{2}$/.test(x) ? MONTHS.at(+x.slice(5) - 1) : x; s += `<text class="ax" x="${X(i)}" y="${H - 5}" text-anchor="middle">${esc(lab)}</text>`; });
    yks.forEach((k, j) => {
      s += `<path class="s${j + 1}" d="${rows.map((r, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(r[k]).toFixed(1)).join('')}"/>`;
      if (yks.length > 1) { const lr = rows[rows.length - 1]; s += `<text class="ax" x="${W - R}" y="${Y(lr[k]) - 6}" text-anchor="end">${esc(labels[j])}</text>`; }
    });
    s += `<line class="cur" y1="${T}" y2="${H - B}" x1="0" x2="0" opacity="0"/>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('height', H); svg.innerHTML = s;
    geo = { X, n: rows.length, L, R, W };
  };
  svg.addEventListener('pointermove', e => {
    if (!geo) return; const r = svg.getBoundingClientRect(), x = e.clientX - r.left;
    const i = Math.max(0, Math.min(geo.n - 1, Math.round((x - geo.L) / (geo.W - geo.L - geo.R) * (geo.n - 1))));
    const c = svg.querySelector('.cur'); c.setAttribute('x1', geo.X(i)); c.setAttribute('x2', geo.X(i)); c.setAttribute('opacity', 1);
    tip.textContent = rows[i][xk] + ' · ' + yks.map((k, j) => labels[j] + ' ' + fmt(rows[i][k])).join(' · ');
  });
  svg.addEventListener('pointerleave', () => svg.querySelector('.cur')?.setAttribute('opacity', 0));
  const ro = new ResizeObserver(draw); ro.observe(wrap);
  return wrap;
}
WIDGETS.chart = (el, w, size) => {
  const p = w.props;
  el.append(h('div', { class: 'legend' }, p.labels.map((l, j) => h('span', null, h('i', { style: { background: 'none', borderTop: j ? '1.5px dashed var(--ink-2)' : '1.5px solid var(--ink)', height: '0', verticalAlign: '3px' } }), l))),
    lineChart(p.rows, p.x, p.ys, p.labels, size === 'tile' ? 300 : 180, p.format === 'usd' ? v => fmtUsd(v) : p.format === 'percent' ? v => (+v).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%' : v => shortNum(v)));
};
WIDGETS.stats = (el, w) => el.append(statsEl(w.props.items));
WIDGETS.calc = (el, w, size) => {
  const st = w.state; Object.assign(st, { P: 400000, rate: 6.25, years: 30, ...st });
  const out = h('div');
  const draw = () => {
    const m = mortgage(st.P, st.rate, st.years);
    out.textContent = '';
    out.append(statsEl([{ l: 'Monthly payment', n: fmtUsd(m.pay) }, { l: 'Total interest', n: fmtUsd(m.tot) }, { l: 'Interest share', n: Math.round(m.tot / (m.tot + st.P) * 100) + '%' }], size === 'tile'));
    const share = m.tot / (m.tot + st.P) * 100;
    out.append(h('div', { class: 'bars', style: { marginTop: '8px' } }, h('div', { class: 'brw' }, h('span', null, 'Paid'), h('span', { class: 'tr' }, h('span', { class: 'a', style: { width: (100 - share) + '%' } }), h('span', { class: 'b', style: { width: share + '%' } })), h('span', { class: 'v' }, Math.round(share) + '% interest'))));
    if (size === 'tile') out.append(h('p', { class: 'h3', style: { margin: '14px 0 6px' } }, 'Paid each year'), yearBars(m.rows));
  };
  el.append(h('div', { class: 'ctrls' },
    slider(`${w.id}-${size}-P`, 'Principal', st, 'P', { min: 50000, max: 1000000, step: 5000, fmt: v => fmtUsd(v) }, draw),
    slider(`${w.id}-${size}-r`, 'Rate', st, 'rate', { min: .5, max: 10, step: .05, fmt: v => v.toFixed(2) + '%' }, draw),
    segCtl('Years', st, 'years', [10, 15, 20, 30], draw)), out);
  draw();
};
function yearBars(rows) {
  const mx = Math.max(...rows.map(r => r.pi + r.ii));
  return h('div', null, h('div', { class: 'legend', style: { marginBottom: '6px' } }, h('span', null, h('i', { style: { background: 'var(--ink)' } }), 'principal'), h('span', null, h('i', { style: { background: 'var(--faint)' } }), 'interest')),
    h('div', { class: 'bars' }, rows.map(r => h('div', { class: 'brw' }, h('span', null, 'Year ' + r.y), h('span', { class: 'tr' }, h('span', { class: 'a', style: { width: r.pi / mx * 100 + '%' } }), h('span', { class: 'b', style: { width: r.ii / mx * 100 + '%' } })), h('span', { class: 'v' }, fmtUsd(r.bal))))));
}
WIDGETS.table = (el, w) => {
  const p = w.props, st = w.state; st.sort ||= p.sort || p.cols[0].k; st.dir ||= -1;
  const t = h('table', { class: 'rt' }), wrap = h('div', { class: 'tw' }, t);
  const draw = () => {
    const rows = [...p.rows].sort((a, b) => (a[st.sort] > b[st.sort] ? 1 : a[st.sort] < b[st.sort] ? -1 : 0) * st.dir);
    t.innerHTML = '';
    t.append(h('thead', null, h('tr', null, p.cols.map(c => h('th', { class: 'sortable', onclick: () => { st.dir = st.sort === c.k ? -st.dir : -1; st.sort = c.k; draw(); } }, c.l + (st.sort === c.k ? (st.dir > 0 ? ' ↑' : ' ↓') : ''))))),
      h('tbody', null, rows.map(r => h('tr', null, p.cols.map(c => h('td', { style: c.n ? { textAlign: 'right' } : null }, c.f ? c.f(r[c.k], r) : r[c.k]))))));
  };
  draw(); el.append(wrap);
};
WIDGETS.pricing = (el, w, size) => {
  const st = w.state; Object.assign(st, { plan: 'Pro', seats: 25, ...st });
  const out = h('div');
  const draw = () => {
    const plans = w.props.plans || { Free: 0, Pro: 20, Team: 30 };
    if (!(st.plan in plans)) st.plan = Object.keys(plans)[0];
    const list = plans[st.plan] * st.seats, disc = st.seats >= 100 ? .2 : st.seats >= 50 ? .1 : 0, tot = list * (1 - disc);
    out.textContent = '';
    out.append(statsEl([{ l: 'Monthly total', n: fmtUsd(tot), d: disc ? `after a ${disc * 100}% volume discount` : 'no volume discount under 50 seats' }, { l: 'Per seat', n: fmtUsd(st.seats ? tot / st.seats : 0, 2) }], size === 'tile'));
    out.append(h('p', { class: 'h3', style: { margin: '12px 0 4px' } }, 'how the total is computed'),
      h('table', { class: 'rt' }, h('thead', null, h('tr', null, h('th', null, 'node'), h('th', null, 'depends on'), h('th', { style: { textAlign: 'right' } }, 'value'))),
        h('tbody', null, [['plan', 'input', st.plan], ['seats', 'input', st.seats], ['list', 'plan, seats', fmtUsd(list)], ['discount', 'seats', disc * 100 + '%'], ['total', 'list, discount', fmtUsd(tot)]].map(([n, d, v]) =>
          h('tr', null, h('td', null, h('code', null, n)), h('td', { class: 'dim' }, d), h('td', { style: { textAlign: 'right', fontWeight: n === 'total' ? 700 : 400 } }, v))))));
  };
  el.append(h('div', { class: 'ctrls' }, segCtl('Plan', st, 'plan', Object.keys(w.props.plans || { Free: 0, Pro: 20, Team: 30 }), draw), slider(`${w.id}-${size}-s`, 'Seats', st, 'seats', { min: 1, max: 500, fmt: v => String(v) }, draw)), out);
  draw();
};
WIDGETS.meter = (el, w) => {
  const st = w.state; st.target ??= 60; const sc = w.props.scores;
  const out = h('div', { class: 'bars', style: { marginTop: '10px' } });
  const draw = () => {
    out.textContent = '';
    for (const [k, v] of Object.entries(sc)) out.append(h('div', { class: 'brw' }, h('span', null, k), h('span', { class: 'tr', style: { position: 'relative' } }, h('span', { class: v >= st.target ? 'a' : 'hot', style: { width: v + '%' } }), h('span', { style: { position: 'absolute', left: st.target + '%', top: '-3px', bottom: '-3px', width: '1px', background: 'var(--ink)' } })), h('span', { class: 'v' }, v + (v >= st.target ? ' · on target' : ' · below'))));
  };
  el.append(h('div', { class: 'ctrls' }, slider(`${w.id}-t`, 'Target', st, 'target', { min: 0, max: 100, fmt: v => String(v) }, draw)), out);
  draw();
};
VIEWS.widget = t => {
  const w = S.objs.get(t.ref);
  const body = h('div', { class: 'app' });
  const el = h('div', { class: 'view' },
    h('div', { class: 'bar' }, h('span', { style: { color: 'var(--ui)' } }, '◇'), h('b', { class: 'ttl' }, w.title), h('span', { class: 'dim' }, w.kind + ' · state is shared with the chat'), h('span', { class: 'sp' }),
      !(READONLY && !S.objs.has(w.chat)) && h('button', { class: 'btn sm', onclick: () => closeTab(t.key) }, 'Back to the chat')),
    h('div', { class: 'sc prev' }, body));
  w.location = 'tile'; if (w.part) bump(w.part);
  WIDGETS[w.kind](body, w, 'tile');
  persistWidget(body, w);
  return { el };
};

/* ---------- artifacts: model-written HTML in an opaque-origin frame (design 7.4) ---------- */
function diffLines(a, b) {
  const A = a.split('\n'), B = b.split('\n'), n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push([' ', A[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(['-', A[i++]]); else out.push(['+', B[j++]]); }
  while (i < n) out.push(['-', A[i++]]); while (j < m) out.push(['+', B[j++]]);
  return out;
}
// sandbox without allow-same-origin: an opaque origin, no access to this page,
// its storage or the view's credentials; no top navigation, no popups.
const ART_SANDBOX = 'allow-scripts allow-forms';
function artFrame(a, code) {
  const doc = /<html[\s>]|<!doctype/i.test(code) ? code : '<!doctype html><meta charset="utf-8"><body>' + code;
  return h('iframe', { class: 'artf', sandbox: ART_SANDBOX, srcdoc: doc, title: a.title, referrerpolicy: 'no-referrer', loading: 'lazy' });
}
VIEWS.artifact = t => {
  const a = S.objs.get(t.ref);
  let mode = null, vi = null, key = '', frameKey = '';
  const ttl = h('b', { class: 'ttl' }), vseg = h('span'), mseg = h('span'), stat = h('span', { class: 'dim' });
  const body = h('div', { class: 'sc artsc' });
  const el = h('div', { class: 'view' }, h('div', { class: 'bar' }, h('span', { style: { color: 'var(--ui)' } }, '▢'), ttl, vseg, mseg, stat, h('span', { class: 'sp' }),
    h('button', { class: 'btn sm', title: 'Run the code again from scratch', onclick: () => { frameKey = ''; draw(true); } }, 'Reload'),
    h('button', { class: 'btn sm', onclick: async () => copyText(await ST.loadCode(a, idx())) }, 'Copy code')), body);
  const idx = () => vi ?? a.versions.length - 1;
  function draw(force) {
    const n = a.versions.length, i = idx(), v = a.versions[i];
    const md_ = mode || 'preview';
    if (typeof v.code !== 'string') ST.loadCode(a, i);
    if (md_ === 'diff' && i > 0 && typeof a.versions[i - 1].code !== 'string') ST.loadCode(a, i - 1);   // independently of v
    const ready = typeof v.code === 'string' && (md_ !== 'diff' || typeof a.versions[i - 1]?.code === 'string');
    const k = [n, i, md_, ready, v.code?.length].join(':');
    ttl.textContent = a.title;
    stat.textContent = 'app · ' + (v.lines ?? '') + ' lines' + (v.note ? ' · ' + v.note : '');
    if (k === key && !force) return; key = k;
    vseg.textContent = ''; mseg.textContent = '';
    if (n > 1) vseg.append(seg(a.versions.map((_, j) => [j, 'v' + (j + 1)]), i, x => { vi = x === n - 1 ? null : x; draw(); }));
    mseg.append(seg([['preview', 'Preview'], ['code', 'Code'], ...(i > 0 ? [['diff', 'Diff']] : [])], md_, x => { mode = x; draw(); }));
    if (!ready) { body.textContent = ''; body.append(h('div', { class: 'building' }, 'Loading v' + (i + 1) + '…')); frameKey = ''; return; }
    if (md_ === 'preview') {
      const fk = a.id + ':' + i + ':' + v.code.length;
      if (fk === frameKey && !force) return;
      frameKey = fk; body.textContent = '';
      body.append(artFrame(a, v.code));
      return;
    }
    frameKey = '';
    body.textContent = '';
    if (md_ === 'code') body.append(h('div', { class: 'code' }, v.code.split('\n').map(l => h('div', { html: '<span>' + (hl(l, 'html') || ' ') + '</span>' }))));
    else {
      const d = diffLines(a.versions[i - 1].code, v.code);
      const adds = d.filter(x => x[0] === '+').length, dels = d.filter(x => x[0] === '-').length;
      body.append(h('div', { class: 'note', style: { padding: '8px 12px 0' } }, `v${i} → v${i + 1} · ${adds} lines added · ${dels} removed`),
        h('div', { class: 'code' }, d.map(([sg, l]) => h('div', { class: sg === '+' ? 'add' : sg === '-' ? 'del' : '', html: '<span>' + (sg === ' ' ? '  ' : sg + ' ') + hl(l, 'html') + '</span>' }))));
    }
  }
  const off = on('obj:' + a.id, () => draw());
  draw();
  return { el, destroy: off };
};

/* ---------- docs ---------- */
function docMarkdown(d) { return `# ${d.title}\n\n` + d.sections.map(s => `## ${s.h}\n\n${s.state === 'pending' ? '_(pending) ' + s.intent + '_' : s.body}`).join('\n\n'); }
VIEWS.doc = t => {
  const d = S.objs.get(t.ref); let raw = false;
  const ttl = h('b', { class: 'ttl' }), rev = h('span', { class: 'dim' });
  const body = h('div', { class: 'sc' });
  const el = h('div', { class: 'view' }, h('div', { class: 'bar' }, h('span', { style: { color: 'var(--docc)' } }, '¶'), ttl, rev, h('span', { class: 'sp' }),
    seg([['read', 'Read'], ['md', 'Markdown']], 'read', v => { raw = v === 'md'; draw(); }), h('button', { class: 'btn sm', onclick: () => copyText(docMarkdown(d)) }, 'Copy markdown')), body);
  function draw() {
    ttl.textContent = d.title; rev.textContent = 'rev ' + d.rev;
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
    body.textContent = '';
    if (raw) { body.append(h('pre', { class: 'src', style: { maxHeight: 'none', padding: '18px 22px' }, html: esc(docMarkdown(d)) })); return; }
    const pend = d.sections.filter(s => s.state !== 'done').length;
    const doc = h('article', { class: 'doc' }, h('h1', null, d.title), h('div', { class: 'by' }, `rev ${d.rev} · ${d.sections.length} sections${pend ? ' · ' + pend + ' still to write' : ''} · updated ${d.at || clock()}`));
    let nextSeen = false;
    for (const s of d.sections) {
      if (s.state === 'pending') { doc.append(h('div', { class: 'pend' + (!nextSeen && d.writing ? ' next' : '') }, h('b', { style: { color: 'var(--ink)' } }, s.h), ' · ' + s.intent)); nextSeen = true; continue; }
      doc.append(h('h2', null, s.h, s.state === 'writing' && h('span', { class: 'note' }, 'writing')));
      const b = mdEl(s.body, s.state === 'writing');
      for (const mk of s.marks || []) { const node = [...b.querySelectorAll('li,p')].find(x => x.textContent.includes(mk.text)); if (node) { node.classList.add(mk.cls); node.append(h('span', { class: mk.cls === 'human' ? 'htag' : 'mtag' }, mk.tag)); } }
      doc.append(b);
    }
    body.append(doc);
    if (d.writing && atBottom) body.scrollTop = body.scrollHeight;
  }
  const off = on('obj:' + d.id, draw);
  draw();
  return { el, destroy: off };
};

/* ---------- library ---------- */
VIEWS.library = t => {
  let q = '', type = 'all';
  const list = h('div', { class: 'sc' });
  const inp = h('input', { type: 'search', id: 'lib-' + t.key, placeholder: 'Filter by title', 'aria-label': 'Filter the library', style: { width: '180px' } });
  inp.addEventListener('input', () => { q = inp.value.toLowerCase(); draw(); });
  const el = h('div', { class: 'view' }, h('div', { class: 'bar' }, h('b', { class: 'ttl' }, 'Library'), inp,
    seg([['all', 'All'], ['chat', 'Chats'], ['artifact', 'Artifacts'], ['doc', 'Docs'], ['widget', 'Widgets'], ['image', 'Images']], type, v => { type = v; draw(); })), list);
  function draw() {
    list.textContent = '';
    const objs = [...S.objs.values()].filter(o => (type === 'all' || o.type === type) && o.title.toLowerCase().includes(q)).reverse();
    if (!objs.length) { list.append(h('div', { class: 'emptyd' }, S.objs.size ? 'Nothing matches the filter.' : 'Nothing made yet. Chats, artifacts, docs, widgets and images collect here as you work.')); return; }
    for (const o of objs) {
      const from = o.chat ? S.objs.get(o.chat) : o.parent ? S.objs.get(o.parent) : null;
      const sub = [o.type, o.type === 'artifact' ? 'app · v' + o.versions.length : o.type === 'doc' ? o.sections.length + ' sections · rev ' + o.rev : o.type === 'chat' ? o.msgs.length + ' messages' : o.type === 'image' ? `${o.w}×${o.h} · ${fmtBytes(o.bytes)} · ${o.source}` : o.kind + (o.location === 'tile' ? ' · in a tile' : ''), from && 'from ' + from.title].filter(Boolean).join(' · ');
      const thumb = o.type === 'image' && h('img', { class: 'lthumb', src: o.src, alt: '', draggable: 'false' });
      const r = h('div', { class: 'lrow', tabindex: 0, title: 'Click to open, drag to place' }, h('span', { class: 'g' }, GLYPH[o.type]), h('b', null, o.title), h('span', { class: 'dim' }, new Date(o.created).toTimeString().slice(0, 5)), h('span', { class: 's' }, sub), thumb);
      r.addEventListener('pointerdown', e => startDrag(e, { kind: 'open', view: o.type, ref: o.id }, GLYPH[o.type] + ' ' + o.title));
      r.addEventListener('click', () => { if (!S.justDragged) openTab(o.type, o.id, { side: o.type !== 'chat', from: t.key }); });
      r.addEventListener('keydown', e => { if (e.key === 'Enter') openTab(o.type, o.id, { side: true }); });
      list.append(r);
    }
  }
  const off = on('objs', draw);
  draw();
  return { el, destroy: off };
};

/* ---------- events inspector ---------- */
const CAT = { thinking: 'think', text: 'text', tool: 'tool', ui: 'ui', doc: 'doc', error: 'err', meta: 'meta' };
function focusedChatId() {
  const t = S.tabs.get(focusTile()?.active);
  if (t?.view === 'chat') S.lastChat = t.ref;
  if (t?.view === 'inspector' && t.ref) return t.ref;
  return S.lastChat && S.objs.has(S.lastChat) ? S.lastChat : [...S.objs.values()].find(o => o.type === 'chat')?.id;
}
VIEWS.inspector = t => {
  let follow = !t.ref, cid = t.ref || focusedChatId(), filter = 'all', count = 0;
  const open = new Set();
  const sel = h('select', { id: 'ins-' + t.key, 'aria-label': 'Chat to inspect', style: { maxWidth: '200px' } });
  sel.addEventListener('change', () => { follow = sel.value === ''; cid = follow ? focusedChatId() : sel.value; full(); });
  const n = h('span', { class: 'dim' });
  const list = h('div', { class: 'sc' });
  const el = h('div', { class: 'view' }, h('div', { class: 'bar' }, h('b', null, 'Events'), sel,
    seg([['all', 'All'], ['stream', 'Stream'], ['tool', 'Tools'], ['ui', 'UI'], ['meta', 'Meta']], filter, v => { filter = v; full(); }), n, h('span', { class: 'sp' }),
    h('button', { class: 'btn sm', onclick: () => { const c = S.objs.get(cid); if (c) copyText(JSON.stringify(c.events, null, 1)); } }, 'Copy JSON')), list);
  const keep = e => filter === 'all' || (filter === 'stream' ? ['think', 'text'].includes(CAT[e.cat]) : filter === 'tool' ? e.cat === 'tool' : filter === 'ui' ? ['ui', 'doc'].includes(e.cat) : ['meta', 'error'].includes(e.cat));
  function opts() {
    sel.textContent = '';
    sel.append(h('option', { value: '', selected: follow }, 'Follow the focused chat'));
    [...S.objs.values()].filter(o => o.type === 'chat').forEach(c => sel.append(h('option', { value: c.id, selected: !follow && c.id === cid }, c.title)));
  }
  function row(e, i) {
    const r = h('div', { class: 'ev' }, h('span', { class: 't' }, '+' + e.t.toFixed(3)), h('i', { class: 'q k-' + CAT[e.cat] }), h('b', null, e.type), h('span', { class: 'd' }, e.sum || ''));
    if (open.has(i)) r.append(h('pre', null, JSON.stringify(e.data ?? {}, null, 2)));
    r.addEventListener('click', () => { open.has(i) ? open.delete(i) : open.add(i); full(); });
    return r;
  }
  function full() {
    opts(); list.textContent = ''; count = 0; append();
  }
  function append() {
    const c = S.objs.get(cid);
    if (!c) { n.textContent = ''; if (!list.firstChild) list.append(h('div', { class: 'emptyd' }, 'No chat to inspect yet.')); return; }
    if (!c.events.length && !list.firstChild) list.append(h('div', { class: 'emptyd' }, 'No events yet in this page. Send a message in ' + c.title + ' to see its stream; events are not kept across reloads.'));
    if (count > c.events.length) { list.textContent = ''; count = 0; }
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    if (count === 0 && c.events.length) list.textContent = '';
    for (; count < c.events.length; count++) { const e = c.events[count]; if (keep(e)) list.append(row(e, count)); }
    n.textContent = c.events.length + ' events';
    if (atBottom) list.scrollTop = list.scrollHeight;
  }
  const offs = [on('any', ids => { if (ids.includes(cid)) append(); }), on('objs', opts), on('focus', () => { if (follow) { const x = focusedChatId(); if (x !== cid) { cid = x; full(); } } }), on('dock', () => { if (follow) { const x = focusedChatId(); if (x !== cid) { cid = x; full(); } } })];
  full();
  return { el, destroy: () => offs.forEach(f => f()), shown: () => { list.scrollTop = list.scrollHeight; } };
};

/* ---------- starters ---------- */
VIEWS.starters = t => {
  const list = h('div', { class: 'sc' });
  const groups = {};
  STARTERS.filter(s => !s.hidden).forEach(s => (groups[s.group] ||= []).push(s));
  list.append(h('p', { class: 'dim', style: { margin: '12px 16px 0', maxWidth: '64ch' } }, 'Prompts that show what Relay can do. Each one is an ordinary message: Send it in a new chat, or drag a row into the dock. Some set the chat\'s Mode or attach a sample image first.'));
  for (const [g, ss] of Object.entries(groups)) {
    list.append(h('div', { class: 'scg' }, g));
    for (const s of ss) {
      const r = h('div', { class: 'scr' }, h('b', null, s.title), h('div', { class: 'row' },
        h('button', { class: 'btn sm pri', onpointerdown: e => e.stopPropagation(), onclick: () => runStarterSomewhere(s.id) }, 'Send'),
        h('button', { class: 'btn sm', onpointerdown: e => e.stopPropagation(), onclick: () => { const c = mkChat(); openTab('chat', c.id, { side: true }); runStarter(c, s.id); } }, 'New tile')),
        h('p', null, s.blurb + (s.mode ? ' · sets Mode to ' + (s.mode === 'read' ? 'Read-only' : 'Ask') : '') + ' · ', h('code', null, '/' + s.id)));
      r.addEventListener('pointerdown', e => startDrag(e, { kind: 'starter', id: s.id }, '▸ ' + s.title));
      list.append(r);
    }
  }
  return { el: h('div', { class: 'view' }, h('div', { class: 'bar' }, h('b', { class: 'ttl' }, 'Starters'), h('span', { class: 'dim' }, STARTERS.filter(s => !s.hidden).length + ' prompts')), list) };
};
