/* Grove workbench: header, dock, views, the workbench API (wb) and lab: links. */
(function () {
'use strict';
const { h, svg, esc, md, hl, ui, renderWidget, stateMark } = GroveUI;
const G = Grove;
const store = {
  get(k, d) { try { const v = localStorage.getItem('grove.v1.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('grove.v1.' + k, JSON.stringify(v)); } catch { /* storage unavailable: this page load only */ } },
};

const App = window.GroveApp = {
  lab: null, you: null, preset: null, store,
  sel: { q: null, rec: null, run: null, matrix: null },
  hl: new Set(), hlNote: '', playing: false, speed: 10, layout: null, layoutName: null, cache: {}, baseVersion: 0, loading: false,
};

// ------------------------------------------------------------------ small helpers
const segc = (labels, on, init = 0) => {
  const el = h('div', { class: 'seg sm', role: 'group' }); let cur = init;
  const btns = labels.map((l, i) => h('button', { class: i === init ? 'on' : null, type: 'button', onclick: () => { set(i); on(i, l); } }, l));
  const set = i => { cur = i; btns.forEach((b, j) => b.classList.toggle('on', j === i)); };
  el.append(...btns); return { el, set, get: () => cur };
};
const tog = (label, on, init) => { const b = h('button', { class: 'tog' + (init ? ' on' : ''), type: 'button' }, label); b.onclick = () => { b.classList.toggle('on'); on(b.classList.contains('on')); }; return b; };
const markOf = state => {
  const c = App.lab.S.config;
  if (c.marks && c.marks[state]) return c.marks[state];
  if (state === c.settled) return 'filled';
  if (state === 'partial') return 'half';
  if (state === 'background') return 'dotted';
  return 'hollow';
};
const flagChip = f => ({ running: h('span', { class: 'chip live' }, 'running'), disputed: h('span', { class: 'chip bad' }, 'disputed'), 'fresh-review-needed': h('span', { class: 'chip bad' }, 'fresh review'), 'decision-waiting': h('span', { class: 'chip ink' }, 'decision waiting') }[f] || h('span', { class: 'chip' }, f));
const whoEl = a => h('span', { class: 'who' + (App.lab.isPerson(a) ? ' person' : '') }, a);
const qlink = (k, text) => h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:select?id=' + encodeURIComponent(k) }, text || k);
const dfs = () => {
  const S = App.lab.S; const out = [];
  const kids = {}; for (const k of S.order) { const p = S.questions[k].parent; (kids[p || ''] = kids[p || ''] || []).push(k); }
  const walk = (k, d) => { out.push([k, d]); (kids[k] || []).forEach(c => walk(c, d + 1)); };
  (kids[''] || []).forEach(r => walk(r, 0));
  return { out, kids };
};
App.toast = (text, bad) => {
  const box = document.querySelector('.toasts'); if (!box) return;
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, text); box.append(t);
  setTimeout(() => t.remove(), bad ? 5200 : 2600);
};
App.markOf = markOf;

// ------------------------------------------------------------------ views
const VIEWS = {
  tree: { title: 'Tree', about: 'the questions, curated', mount(el) {
    let mode = 0, text = '';
    const f = h('input', { class: 'filter', placeholder: 'filter questions', 'aria-label': 'filter questions', oninput: e => { text = e.target.value; up(); } });
    const s = segc(['All', 'Open', 'Flagged'], i => { mode = i; up(); });
    const lbl = h('span', { class: 'lbl' });
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, f, s.el, lbl), body);
    App.filters = App.filters || {}; App.filters.tree = t => { f.value = t; text = t; up(); };
    function up() {
      const L = App.lab, S = L.S, c = S.config; const { out } = dfs();
      const t = text.trim().toLowerCase(); const keep = new Set();
      if (t) for (const [k] of out) { const q = S.questions[k]; if (k.toLowerCase().includes(t) || q.title.toLowerCase().includes(t)) { let p = k; while (p) { keep.add(p); p = S.questions[p]?.parent; } } }
      const rows = out.filter(([k]) => {
        const q = S.questions[k]; if (t && !keep.has(k)) return false;
        if (mode === 1) return q.state !== c.settled && q.state !== 'background';
        if (mode === 2) return L.flags(k).length > 0;
        return true;
      });
      const nrec = {}; for (const r of S.records) nrec[r.question] = (nrec[r.question] || 0) + 1;
      body.replaceChildren(...rows.map(([k, d]) => {
        const q = S.questions[k]; const fl = L.flags(k);
        return h('div', { class: 'trow' + (App.sel.q === k ? ' sel' : '') + (App.hl.has(k) ? ' hl' : ''), style: { paddingLeft: (12 + d * 16) + 'px' }, onclick: () => App.select(k), title: `${k} · ${q.state}` },
          stateMark(q.state, { markOf }), h('span', { class: 'qid' }, k), h('span', { class: 'tt' }, q.title), fl.map(flagChip), nrec[k] ? h('span', { class: 'n' }, nrec[k]) : null);
      }));
      if (!rows.length) body.append(h('p', { class: 'empty padded' }, S.order.length ? 'No question matches.' : 'No questions yet. Ask the agent to set up a tree, or call lab.question(id, { title }) in its eval.'));
      const settled = S.order.filter(k => S.questions[k].state === c.settled).length;
      lbl.textContent = `${S.order.length} questions · ${settled} ${c.settled}`;
    }
    return { update: up };
  } },

  question: { title: 'Question', about: 'the selected question, as a page', mount(el) {
    const body = h('div', { class: 'scroll' }); el.append(body);
    let showBrief = false;
    function up() {
      const L = App.lab, S = L.S, id = App.sel.q;
      if (!id || !S.questions[id]) { body.replaceChildren(h('p', { class: 'empty padded' }, 'Select a question in the Tree or the Graph, or follow a link in an answer.')); return; }
      const q = S.questions[id]; const n = App.you.node(id); const c = S.config;
      const doc = h('div', { class: 'doc' });
      const path = n.path();
      doc.append(h('div', { class: 'note' }, path.slice(0, -1).map((k, i) => [qlink(k), ' › ']), h('span', { class: 'qid' }, id)));
      doc.append(h('h1', null, q.title));
      doc.append(h('div', { class: 'qhead' }, h('span', { class: 'st' }, stateMark(q.state, { markOf }), q.state), h('span', { class: 'note' }, c.states[q.state] || ''), S.adopted[id] ? h('span', { class: 'note' }, '· settled by ', h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + S.adopted[id] }, S.adopted[id])) : null, n.flags.map(flagChip)));
      if (q.summary) doc.append(h('p', { html: GroveUI.inline(q.summary) }));
      for (const f of c.fields) if (q[f] != null && q[f] !== '' && !(Array.isArray(q[f]) && !q[f].length)) doc.append(h('h3', null, f), Array.isArray(q[f]) ? h('ul', null, q[f].map(x => h('li', { html: GroveUI.inline(String(x)) }))) : h('p', { html: GroveUI.inline(String(q[f])) }));
      if (q.next) doc.append(h('h3', null, 'Next'), h('p', { html: GroveUI.inline(q.next) }));
      doc.append(h('div', { class: 'actions' },
        h('button', { class: 'btn sm', onclick: () => { showBrief = !showBrief; up(); } }, showBrief ? 'Hide the brief' : 'Brief for an agent'),
        h('button', { class: 'btn sm', onclick: () => App.link('lab:ask?q=' + encodeURIComponent(`What is the state of ${id}, and what should happen next?`)) }, 'Ask the agent about this'),
        q.source ? h('span', { class: 'note', style: { alignSelf: 'center' } }, 'source · ', h('code', null, q.source)) : null));
      if (showBrief) doc.append(h('pre', { class: 'src', style: { whiteSpace: 'pre-wrap' } }, App.you.brief(id)));
      const kids = n.children(); if (kids.length) doc.append(h('h2', null, 'Questions under it'), h('ul', null, kids.map(k => h('li', null, stateMark(k.state, { markOf }), ' ', qlink(k.id), ' ', k.title, ' · ', h('span', { class: 'dim' }, k.state), ' ', k.flags.map(flagChip)))));
      const ls = n.links(); if (ls.length) doc.append(h('h2', null, 'Relevant work'), h('ul', null, ls.map(l => h('li', null, l.origin === id ? h('b', null, id) : qlink(l.origin), ' ', h('b', null, l.verb), ' ', l.target === id ? h('b', null, id) : qlink(l.target), ' · ', l.reason, l.source ? h('span', { class: 'dim' }, ' (', l.source, ')') : null))));
      const ds = n.directions(); if (ds.length) doc.append(h('h2', null, 'Where the direction came from'), h('ul', null, ds.map(d => h('li', null, h('b', null, d.person), d.date ? ' · ' + d.date : '', d.role ? ' · ' + d.role : '', d.quote ? h('span', null, ' · “', d.quote, '”') : d.title ? ' · ' + d.title : ''))));
      const rs = App.you.records({ question: id, all: true });
      if (rs.length) {
        doc.append(h('h2', null, 'Contribution log'));
        doc.append(h('div', { class: 'tablewrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['record', 'when', 'kind', 'title', 'result', 'by'].map(x => h('th', null, x)))),
          h('tbody', null, rs.map(r => h('tr', { class: 'click' + (r.superseded_by || r.withdrawn ? ' dimrow' : r.verdict === 'challenged' ? ' badrow' : ''), onclick: () => { App.select(r.id); App.focus('records'); } },
            h('td', { class: 'mono' }, r.id), h('td', { class: 'mono' }, r.when), h('td', null, r.kind), h('td', { class: 't' }, r.title, r.superseded_by ? h('span', { class: 'note' }, ` → ${r.superseded_by}`) : null),
            h('td', null, r.outcome || r.verdict || r.action || r.phase || ''), h('td', null, (r.by || []).map(b => b.id).join(', '))))))));
      }
      const runs = n.runs(); if (runs.length) doc.append(h('h2', null, 'Runs'), h('ul', null, runs.map(r => h('li', null, h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:run?id=' + r.ticket }, r.ticket), ` · ${r.harness} ${r.model} ${r.effort} · ${r.state}${r.state === 'running' ? ' ' + Math.round(r.progress * 100) + '%' : ''}`))));
      const ws = S.widgets.filter(w => w.anchor === id); if (ws.length) { doc.append(h('h2', null, 'Widgets about it')); ws.forEach(w => doc.append(widgetCard(w))); }
      const st = body.scrollTop; body.replaceChildren(doc); body.scrollTop = st;
    }
    return { update: up };
  } },

  graph: { title: 'Graph', about: 'the tree and its links, by depth', mount(el) {
    let links = true, titles = true;
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, tog('Links', v => { links = v; up(); }, true), tog('Titles', v => { titles = v; up(); }, true), h('span', { class: 'lbl' }, 'Columns are depth. Solid lines: parent to child. Dashed: links, by verb.')), body);
    function up() {
      const L = App.lab, S = L.S; const { kids } = dfs();
      const pos = {}; let leaf = 0, maxd = 0;
      const place = (k, d) => { maxd = Math.max(maxd, d); const ks = kids[k] || []; if (!ks.length) pos[k] = { d, y: leaf++ }; else { ks.forEach(c => place(c, d + 1)); pos[k] = { d, y: (pos[ks[0]].y + pos[ks[ks.length - 1]].y) / 2 }; } };
      (kids[''] || []).forEach(r => place(r, 0));
      if (!S.order.length) { body.replaceChildren(h('p', { class: 'empty padded' }, 'No questions to draw.')); return; }
      const avail = body.clientWidth || 900;
      const colW = titles ? Math.max(178, Math.min(250, Math.floor((avail - 70) / (maxd + 1)))) : 92, nw = titles ? colW - 28 : 66, rh = 30, X = d => 16 + d * colW, Y = y => 18 + y * rh;
      const W = X(maxd) + nw + 60, H = Y(leaf) + 10;
      const g = svg('svg', { class: 'graph', width: W, height: H, viewBox: `0 0 ${W} ${H}` });
      for (const k of S.order) { const p = S.questions[k].parent; if (p && pos[p] && pos[k]) { const x1 = X(pos[p].d) + nw, y1 = Y(pos[p].y) + 11, x2 = X(pos[k].d), y2 = Y(pos[k].y) + 11; g.append(svg('path', { class: 'e', d: `M${x1} ${y1}C${x1 + 18} ${y1},${x2 - 18} ${y2},${x2} ${y2}` })); } }
      if (links) for (const l of S.links) {
        const a = pos[l.origin], b = pos[l.target]; if (!a || !b) continue;
        const x1 = X(a.d) + nw, y1 = Y(a.y) + 11, x2 = X(b.d) + nw, y2 = Y(b.y) + 11; const bend = 26 + Math.min(120, Math.abs(y2 - y1) * 0.25);
        const on = App.sel.q && (l.origin === App.sel.q || l.target === App.sel.q);
        g.append(svg('path', { class: 'l' + (on ? ' hl' : ''), d: `M${x1} ${y1}C${x1 + bend} ${y1},${x2 + bend} ${y2},${x2 + 4} ${y2}` }, svg('title', null, `${l.origin} ${l.verb} ${l.target}: ${l.reason}`)));
        if (titles && on) g.append(svg('text', { class: 'vb', x: Math.max(x1, x2) + bend * 0.75 + 4, y: (y1 + y2) / 2 + 3 }, l.verb));
      }
      for (const k of S.order) {
        const q = S.questions[k], p = pos[k]; if (!p) continue; const fl = L.flags(k);
        const cls = 'n' + (q.state === S.config.settled ? ' settled' : '') + (fl.includes('running') ? ' running' : '') + (fl.includes('disputed') || fl.includes('fresh-review-needed') ? ' bad' : '') + (App.hl.has(k) ? ' hl' : '') + (App.sel.q === k ? ' sel' : '');
        const gg = svg('g', { class: cls, transform: `translate(${X(p.d)},${Y(p.y)})` });
        gg.addEventListener('click', () => App.select(k));
        gg.append(svg('rect', { width: nw, height: 22, rx: 4 }), svg('title', null, `${k} · ${q.title} · ${q.state}`));
        const m = markOf(q.state);
        gg.append(svg('rect', { x: 7, y: 6.5, width: 9, height: 9, rx: 2, style: `fill:${m === 'filled' ? 'var(--ink)' : m === 'live' ? 'var(--live-wash)' : 'var(--bg)'};stroke:${m === 'live' ? 'var(--live)' : 'var(--ink-2)'}${m === 'dotted' ? ';stroke-dasharray:1.5 1.5' : ''}` }));
        if (m === 'half') gg.append(svg('rect', { x: 7, y: 6.5, width: 4.5, height: 9, style: 'fill:var(--ink)' }));
        gg.append(svg('text', { class: 'id', x: 22, y: 15 }, k));
        if (titles) { const max = Math.floor((nw - 30 - k.length * 6.3) / 5.9); const t = q.title.length > max ? q.title.slice(0, Math.max(0, max - 1)) + '…' : q.title; gg.append(svg('text', { x: 28 + k.length * 6.3, y: 15 }, t)); }
        g.append(gg);
      }
      const st = [body.scrollTop, body.scrollLeft]; body.replaceChildren(g); [body.scrollTop, body.scrollLeft] = st;
    }
    App.graphReveal = () => { const n = body.querySelector('.n.sel'); if (!n) return; const b = body.getBoundingClientRect(), r = n.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) body.scrollTop += r.top - b.top - b.height / 2; if (r.left < b.left || r.right > b.right) body.scrollLeft += r.right - b.right + 40; };
    return { update: up };
  } },

  records: { title: 'Records', about: 'append-only contributions', mount(el) {
    const kinds = ['All', 'result', 'review', 'decision', 'attempt', 'question']; let kind = 0, text = '';
    const f = h('input', { class: 'filter', placeholder: 'filter records', oninput: e => { text = e.target.value.toLowerCase(); up(); } });
    const s = segc(kinds, i => { kind = i; up(); }); const lbl = h('span', { class: 'lbl' });
    const body = h('div', { class: 'scroll' }); el.append(h('div', { class: 'toolbar' }, f, s.el, lbl), body);
    function up() {
      const rs = App.you.records({ all: true }).filter(r => (kind === 0 || r.kind === kinds[kind]) && (!text || (r.id + ' ' + r.title + ' ' + r.question + ' ' + (r.by || []).map(b => b.id).join(' ')).toLowerCase().includes(text))).reverse();
      lbl.textContent = `${rs.length} shown · newest first · never edited, only superseded`;
      const rows = [];
      for (const r of rs) {
        rows.push(h('tr', { class: 'click' + (App.sel.rec === r.id ? ' sel' : '') + (r.superseded_by || r.withdrawn ? ' dimrow' : r.verdict === 'challenged' ? ' badrow' : ''), onclick: () => { App.sel.rec = App.sel.rec === r.id ? null : r.id; up(); } },
          h('td', { class: 'mono' }, r.id), h('td', { class: 'mono' }, r.when), h('td', null, r.kind), h('td', null, h('span', { class: 'qid' }, r.question)), h('td', { class: 't' }, r.title), h('td', null, r.outcome || r.verdict || r.action || r.phase || ''), h('td', null, (r.by || []).map(b => b.id).join(', '))));
        if (App.sel.rec === r.id) rows.push(h('tr', null, h('td', { colspan: 7, style: { padding: 0 } }, recordDetail(r))));
      }
      const st = body.scrollTop;
      body.replaceChildren(rs.length ? h('div', { class: 'pad' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['id', 'when', 'kind', 'question', 'title', 'result', 'by'].map(x => h('th', null, x)))), h('tbody', null, rows))) : h('p', { class: 'empty padded' }, 'No records match. Agents and people add them with lab.record(kind, question, fields).'));
      body.scrollTop = st;
    }
    App.filters = App.filters || {}; App.filters.records = t => { f.value = t; text = t.toLowerCase(); up(); };
    return { update: up };
  } },

  runs: { title: 'Runs', about: 'agent sessions, one per cell', mount(el) {
    let mode = 0; const s = segc(['All', 'Running', 'Ended'], i => { mode = i; up(); }); const lbl = h('span', { class: 'lbl' });
    const body = h('div', { class: 'scroll' }); el.append(h('div', { class: 'toolbar' }, s.el, lbl), body);
    function up() {
      const L = App.lab; const all = App.you.runs();
      const rs = all.filter(r => mode === 0 || (mode === 1 ? r.state === 'running' : r.state !== 'running'));
      lbl.textContent = all.length ? `${all.filter(r => r.state === 'running').length} running · ${all.length} in all · runs in this page are simulated` : '';
      if (!all.length) { body.replaceChildren(h('p', { class: 'empty padded' }, 'No runs yet. Start one with lab.run(question, { harness, … }) or launch a matrix; the clock in the header drives them.')); return; }
      const rows = [];
      for (const r of rs) {
        const mins = Math.round((r.ended ?? L.S.clock) - r.started);
        rows.push(h('tr', { class: 'click' + (App.sel.run === r.ticket ? ' sel' : '') + (r.state === 'cut' ? ' badrow' : ''), onclick: () => { App.sel.run = App.sel.run === r.ticket ? null : r.ticket; up(); } },
          h('td', { class: 'mono' }, r.ticket), h('td', null, `${r.harness} · ${r.model} · ${r.effort}`), h('td', null, h('span', { class: 'qid' }, r.question)),
          h('td', null, h('span', { class: 'meter' + (r.state === 'cut' ? ' bad' : r.state === 'running' ? '' : ' ink') }, h('i', { style: { width: Math.round(r.progress * 100) + '%' } })), r.state === 'running' ? h('span', { class: 'chip live' }, Math.round(r.progress * 100) + '%') : r.state),
          h('td', { class: 'num' }, mins + ' min'), h('td', { class: 'num' }, `+${r.lines.add} −${r.lines.del}`), h('td', { class: 'num' }, r.commits)));
        if (App.sel.run === r.ticket) rows.push(h('tr', null, h('td', { colspan: 7, style: { padding: 0 } }, runDetail(r))));
      }
      const st = body.scrollTop;
      body.replaceChildren(h('div', { class: 'pad' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['ticket', 'cell', 'question', 'state', 'time', 'lines', 'commits'].map((x, i) => h('th', { class: i > 3 ? 'num' : null }, x)))), h('tbody', null, rows))));
      body.scrollTop = st;
    }
    return { update: up };
  } },

  matrices: { title: 'Matrices', about: 'one brief, many configurations', mount(el) {
    const top = h('div', { class: 'toolbar' }); const body = h('div', { class: 'scroll' }); el.append(top, body);
    function up() {
      const ms = App.you.matrices();
      if (!ms.length) { top.replaceChildren(h('span', { class: 'lbl' }, 'A matrix gives one brief to several agent configurations and judges them blind.')); body.replaceChildren(h('p', { class: 'empty padded' }, 'No matrices yet. Ask the agent to set one up, or call lab.matrix(question).cells(…).evaluate(…).launch().')); return; }
      if (!App.sel.matrix || !ms.find(m => m.id === App.sel.matrix)) App.sel.matrix = ms[ms.length - 1].id;
      const m = ms.find(x => x.id === App.sel.matrix); const M = App.lab.S.matrices.find(x => x.id === m.id);
      top.replaceChildren(h('div', { class: 'seg sm' }, ms.map(x => h('button', { class: x.id === m.id ? 'on' : null, onclick: () => { App.sel.matrix = x.id; up(); } }, `${x.id} · ${x.question}`))), h('span', { class: 'lbl' }, `${m.cells} cells · ${m.state}${m.evaluator ? ' · evaluator ' + m.evaluator : ''}`));
      const rows = m.results(); const by = M.spec.rank?.by; const units = M.spec.evaluate?.units || {};
      const metricKeys = [...new Set(rows.flatMap(r => Object.keys(r).filter(k => !['letter', 'ticket', 'cell', 'state', 'minutes', 'result', 'review', 'verdict', 'rank'].includes(k))))];
      const doc = h('div', { class: 'wgrid' });
      const done = rows.filter(r => r.state === 'done').length, cut = rows.filter(r => r.state === 'cut').length, running = rows.filter(r => r.state === 'running').length;
      doc.append(renderWidget(ui.stats([{ label: 'cells', value: rows.length }, { label: 'running', value: running }, { label: 'done', value: done }, { label: 'cut', value: cut }, ...(by ? [{ label: `best ${by}`, value: rows[0]?.[by] != null && rows[0].rank ? rows[0][by] + (units[by] || '') : '—', sub: rows[0]?.rank ? rows[0].cell : null }] : [])]), ctx()));
      doc.append(h('div', { class: 'tablewrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['rank', 'cell', 'config', 'state', 'time', ...metricKeys, 'verdict'].map(x => h('th', null, x.replace(/_/g, ' '))))),
        h('tbody', null, rows.map(r => h('tr', { class: (r.verdict === 'challenged' || r.state === 'cut' ? 'badrow' : '') + (M.merged === r.ticket ? ' sel' : '') + ' click', onclick: () => { App.sel.run = r.ticket; App.focus('runs'); } },
          h('td', { class: 'num' }, r.rank ?? '—'), h('td', { class: 'mono', title: r.ticket }, r.letter), h('td', { title: r.ticket }, r.cell.replace(/\/default$/, '')), h('td', null, r.state), h('td', { class: 'num' }, r.minutes + ' min'), metricKeys.map(k => h('td', { class: 'num' }, r[k] == null ? '—' : r[k] === true ? '✓' : r[k] === false ? '✗' : r[k] + (units[k] || ''))), h('td', null, r.verdict || '—')))))));
      if (by && rows.some(r => r[by] != null)) doc.append(renderWidget(ui.card(`${by} against wall time`).sub(metricKeys.includes('worst') ? 'dot: ' + by + ' · tick: worst' : 'dot: ' + by).body(ui.dumbbell(rows.filter(r => r[by] != null)).x('minutes').y(by).y2(metricKeys.includes('worst') ? 'worst' : null).label(r => r.cell.split('/')[1]).group(r => r.cell.split('/')[0]).threshold(M.spec.rank?.threshold ?? null).mark(r => M.merged === r.ticket).xLabel('minutes').yLabel(by)), ctx()));
      if (m.state === 'evaluated' && !M.merged) doc.append(h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { try { const d = App.lab.api('coordinator').matrices().find(x => x.id === m.id).top().merge(); App.toast(`Decision ${d.id} written; adopt it in Review`); } catch (e) { App.toast(e.message, true); } } }, 'Propose merging the top cell'), h('span', { class: 'note', style: { alignSelf: 'center' } }, 'writes a decision as the coordinator; adopting it is yours')));
      if (M.merged) doc.append(h('p', { class: 'note' }, `Merge of ${M.merged} proposed as `, h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + M.decision }, M.decision), App.lab.S.adopted[m.question] === M.decision ? ' · adopted' : h('span', null, ' · ', h('a', { href: '#', class: 'lablink', 'data-lab': `lab:adopt?q=${m.question}&d=${M.decision}` }, 'adopt it'))));
      const st = body.scrollTop; body.replaceChildren(doc); body.scrollTop = st;
    }
    return { update: up };
  } },

  review: { title: 'Review', about: 'what waits for a person', mount(el) {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, h('span', { class: 'lbl' }, 'Decisions wait here until a person adopts them. A resolve needs a result and a supporting review by a different contributor.')), body);
    function up() {
      const L = App.lab, S = L.S; const items = [];
      for (const k of S.order) {
        const fl = L.flags(k);
        if (fl.includes('decision-waiting')) {
          const ds = App.you.records({ question: k, kind: 'decision' }).filter(d => S.adopted[k] !== d.id && !d.superseded_by);
          for (const d of ds) {
            const basis = d.basis.map(b => S.records.find(x => x.id === b)).filter(Boolean);
            const res = basis.find(b => b.kind === 'result'), rev = basis.find(b => b.kind === 'review');
            const indep = res && rev ? !(res.by || []).some(a => (rev.by || []).some(b => b.id === a.id)) : null;
            items.push(h('div', { class: 'qitem live' }, h('h3', null, h('span', { class: 'chip ink' }, 'decision'), qlink(k), d.title),
              h('div', { class: 'note' }, `${d.id} · ${d.action} · by ${(d.by || []).map(b => b.id).join(', ')} · ${L.when(d.at)}`),
              h('ul', { class: 'wlist' }, basis.map(b => h('li', null, h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + b.id }, b.id), ` ${b.kind} · ${b.title} · by ${(b.by || []).map(x => x.id).join(', ')}`))),
              d.action === 'resolve' ? h('div', { class: 'ok-line' + (indep ? '' : ' bad') }, indep == null ? 'basis lacks a result or a review' : indep ? 'the review is by a different contributor than the result' : 'the review and the result share a contributor: adoption will be refused') : null,
              h('div', { class: 'actions' }, h('button', { class: 'btn primary sm', onclick: () => { try { App.you.adopt(k, d.id); App.toast(`Adopted ${d.id} · ${k} is ${S.questions[k].state}`); } catch (e) { App.toast(e.message + (e.fix ? ' · ' + e.fix : ''), true); } } }, 'Adopt'), h('button', { class: 'btn sm', onclick: () => App.select(k) }, 'Open the question'))));
          }
        }
        if (fl.includes('disputed')) {
          const ch = App.you.records({ question: k, kind: 'review', verdict: 'challenged' });
          items.push(h('div', { class: 'qitem bad' }, h('h3', null, h('span', { class: 'chip bad' }, 'disputed'), qlink(k), S.questions[k].title), ch.map(c => h('div', { class: 'note' }, h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + c.id }, c.id), ` challenges ${c.target}: ${c.title}`))));
        }
        if (fl.includes('fresh-review-needed')) items.push(h('div', { class: 'qitem bad' }, h('h3', null, h('span', { class: 'chip bad' }, 'fresh review'), qlink(k), S.questions[k].title), h('div', { class: 'note' }, 'Evidence behind the adopted decision was corrected or withdrawn since it was adopted.')));
      }
      body.replaceChildren(...(items.length ? items : [h('p', { class: 'empty padded' }, 'Nothing waits for you. Decisions appear here when an agent or the coordinator proposes one.')]));
    }
    return { update: up };
  } },

  events: { title: 'Events', about: 'who did what, when', mount(el) {
    const types = ['All', 'record', 'run', 'adopt', 'question', 'widget']; let type = 0, text = '';
    const f = h('input', { class: 'filter', placeholder: 'filter events', oninput: e => { text = e.target.value.toLowerCase(); up(); } });
    const s = segc(types, i => { type = i; up(); }); const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, f, s.el), body);
    function up() {
      const L = App.lab; const es = L.S.events.filter(e => (type === 0 || e.type === types[type]) && (!text || (e.actor + ' ' + e.text).toLowerCase().includes(text))).slice(-500).reverse();
      body.replaceChildren(...es.map(e => h('div', { class: 'evrow' }, h('span', { class: 't' }, L.when(e.t)), whoEl(e.actor), h('span', { class: 'k' }, e.type), h('span', { class: 'x' }, e.text))));
      if (!es.length) body.append(h('p', { class: 'empty padded' }, 'No events yet.'));
    }
    return { update: up };
  } },

  widgets: { title: 'Widgets', about: 'pinned by agents and people', mount(el) {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, h('span', { class: 'lbl' }, 'Widgets are data in the lab: wb.pin(ui.card(…)) adds one, and live widgets recompute from the lab.')), body);
    function up() {
      const ws = App.lab.S.widgets;
      body.replaceChildren(ws.length ? h('div', { class: 'wgrid' }, ws.slice().reverse().map(widgetCard)) : h('p', { class: 'empty padded' }, 'No widgets pinned. Ask the agent to pin a chart, or call wb.pin(ui.card(title).body(…)).'));
    }
    return { update: up };
  } },

  setup: { title: 'Setup', about: 'the script that built this preset', mount(el) {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, h('span', { class: 'lbl' }, 'The preset is built by this script, through the same API the agent uses. Its recorded threads then ran in the Agent tab.'), h('span', { class: 'sp' }), h('button', { class: 'btn sm', onclick: () => App.load(App.preset.id) }, 'Run it again')), body);
    function up() {
      const p = App.preset; if (!p) return;
      const src = dedent(p.build.toString().replace(/^[^{]*\{\n?/, '').replace(/\}\s*$/, ''));
      const helpers = [].concat(p.uses || []).map(f => [h('h3', null, 'Helper it calls: ', h('code', null, f.name)), h('pre', { class: 'src', style: { maxHeight: 'none' }, html: hl(dedent(f.toString())) })]);
      body.replaceChildren(h('div', { class: 'doc', style: { maxWidth: 'none' } }, h('h3', { style: { marginTop: 0 } }, `${p.id} · ${p.title}`), h('p', { class: 'note' }, p.about), h('pre', { class: 'src', style: { maxHeight: 'none' }, html: hl(src) }), helpers.flat()));
    }
    return { update: up, once: true };
  } },

  notes: { title: 'Notes', about: 'what this preset is about', mount(el) {
    let edit = false; const s = segc(['Read', 'Edit'], i => { edit = i === 1; up(true); }); const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, s.el, h('span', { class: 'lbl' }, 'Notes belong to the lab; the agent reads them with wb.notes().')), body);
    function up(force) {
      if (edit) { if (!force && body.querySelector('textarea')) return; const ta = h('textarea', { style: { width: '100%', height: '100%', border: 0, padding: '14px 18px', font: '400 12px/1.6 var(--code)', background: 'var(--code-bg)', outline: 'none', resize: 'none' } }); ta.value = App.lab.S.notes; ta.oninput = () => { App.lab.S.notes = ta.value; }; ta.onblur = () => App.lab.bump(); body.replaceChildren(ta); return; }
      body.replaceChildren(h('div', { class: 'doc', html: md(App.lab.S.notes || '_No notes._', { toc: true, prefix: 'n-' }) }));
    }
    return { update: up };
  } },

  reference: { title: 'Reference', about: 'the API, one page', mount(el) {
    const body = h('div', { class: 'scroll' }); el.append(body);
    body.append(h('div', { class: 'doc', html: md(window.GROVE_REFERENCE || '', { toc: true, prefix: 'ref-' }) }));
    return { update() {}, once: true };
  } },

  agent: { title: 'Agent', about: 'a general agent with an eval tool', mount(el) { return window.GroveAgent.mount(el); } },
};
App.VIEWS = VIEWS;
const ctx = () => ({ lab: App.lab.api('you'), views: App.lab.views, markOf });
function dedent(s) { const ls = s.replace(/^\n+|\s+$/g, '').split('\n'); const ind = Math.min(...ls.filter(l => l.trim()).map(l => l.match(/^\s*/)[0].length)); return ls.map(l => l.slice(ind)).join('\n'); }
App.dedent = dedent;
function widgetCard(w) {
  let inner; try { inner = renderWidget(w.ir, ctx()); } catch (e) { inner = h('div', { class: 'fail' }, e.message); }
  return h('section', { class: 'wcard' }, h('header', null, h('b', null, w.title), h('span', { class: 'sub' }, `${w.id} · by ${w.by}${w.anchor ? ' · about ' : ''}`, w.anchor ? qlink(w.anchor) : null), h('span', { class: 'sp' }), h('button', { class: 'linkbtn', title: 'Unpin this widget', onclick: () => { App.wb(false).unpin(w.id); } }, 'unpin')), h('div', { class: 'wbody' }, inner));
}
function recordDetail(r) {
  const kv = h('dl', { class: 'kv' });
  const add = (k, v) => { if (v == null || v === '' || (Array.isArray(v) && !v.length)) return; kv.append(h('dt', null, k), h('dd', null, v)); };
  add('kind', r.kind); add('question', qlink(r.question)); add('when', r.when); add('by', (r.by || []).map(b => `${b.id}${b.roles?.length ? ' (' + b.roles.join(', ') + ')' : ''}`).join('; '));
  add('outcome', r.outcome); add('phase', r.phase); add('verdict', r.verdict);
  if (r.target) add('target', h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + r.target }, r.target));
  add('action', r.action); if (r.basis) add('basis', r.basis.map((b, i) => [i ? ', ' : '', h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + b }, b)]));
  add('source', r.source ? h('code', null, r.source) : null); add('revision', r.revision ? h('code', null, r.revision) : null); add('ai use', r.ai_use);
  if (r.tools) add('tools', h('div', null, r.tools.map(t => h('div', null, h('b', null, [t.provider, t.name].filter(Boolean).join(' · ')), t.client ? ` · ${t.client}` : '', t.effort && t.effort !== 'default' ? ` · ${t.effort}` : '', t.contribution ? h('div', { class: 'note' }, 'contributed: ' + t.contribution) : null, t.check ? h('div', { class: 'note' }, 'checked: ' + t.check) : null))));
  if (r.metrics) add('metrics', Object.entries(r.metrics).map(([k, v]) => `${k} ${v}`).join(' · '));
  if (r.claims) add('claims', Object.entries(r.claims).map(([k, v]) => `${k} ${v}`).join(' · '));
  if (r.run) add('run', `${r.run.id} · ${r.run.minutes} min · ${r.run.commits} commits · ${r.run.lines}`);
  if (r.supersedes) add('supersedes', h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + r.supersedes }, r.supersedes));
  if (r.superseded_by) add('superseded by', h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + r.superseded_by }, r.superseded_by));
  if (r.withdrawn) add('withdrawn', r.withdrawn);
  return h('div', { class: 'detail' }, kv, r.body ? h('div', { class: 'doc-inline', html: md(r.body) }) : null);
}
function runDetail(r) {
  const L = App.lab; const kv = h('dl', { class: 'kv' });
  const add = (k, v) => { if (v == null || v === '') return; kv.append(h('dt', null, k), h('dd', null, v)); };
  add('question', qlink(r.question)); add('harness', `${r.harness} · ${r.model} · ${r.effort}`); add('base', h('code', null, r.base)); add('policy', r.policy ? h('code', null, r.policy) : null);
  add('started', L.when(r.started)); add('ended', r.ended != null ? L.when(r.ended) : null); add('cap', r.cap ? r.cap + ' min' : null); add('turns', r.turns); add('matrix', r.matrix);
  add('records', r.records.length ? r.records.map((id, i) => [i ? ', ' : '', h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + id }, id)]) : null);
  if (r.cutWhy) add('cut', r.cutWhy === 'stream' ? 'upstream stream failed before completion' : 'time cap reached');
  const acts = h('div', { class: 'actions' });
  const act = (label, fn) => acts.append(h('button', { class: 'btn sm', onclick: () => { try { fn(); } catch (e) { App.toast(e.message, true); } } }, label));
  const R = App.you.runs({ ticket: r.ticket })[0];
  if (r.state === 'running') act('Stop', () => R.stop('stopped from the Runs view'));
  if (r.state !== 'running' && !r.records.length) act('Collect the report', () => R.collect());
  if (r.state !== 'running') act('Resume the session', () => R.resume({ prompt: 'resumed from the Runs view' }));
  return h('div', { class: 'detail' }, kv, acts, r.brief ? h('details', null, h('summary', { class: 'note' }, 'the brief this run received'), h('pre', { class: 'src', style: { whiteSpace: 'pre-wrap' } }, r.brief)) : null);
}

// ------------------------------------------------------------------ layouts and the dock
const T = (views, size) => ({ t: 'tile', views, active: views[0], size });
const SPLIT = (dir, kids) => ({ t: 'split', dir, kids });
const ALL = Object.keys(VIEWS);
const LAYOUTS = {
  'Tree, page and agent': () => SPLIT('row', [T(['tree', 'graph'], .23), T(['question', 'records', 'runs', 'matrices', 'events', 'widgets', 'setup', 'notes'], .44), T(['agent', 'review', 'reference'], .33)]),
  'Runs and matrices': () => SPLIT('row', [SPLIT('col', [T(['runs', 'records'], .55), T(['events', 'tree'], .45)]), T(['matrices', 'question', 'graph', 'widgets'], .38), T(['agent', 'review', 'setup', 'notes', 'reference'], .3)]),
  'Graph first': () => SPLIT('row', [T(['graph', 'tree'], .58), SPLIT('col', [T(['question', 'records', 'notes'], .55), T(['agent', 'review', 'widgets', 'events'], .45)])]),
  'Reading': () => SPLIT('row', [T(['tree'], .22), T(['question', 'notes', 'setup', 'reference', 'records'], .46), T(['agent', 'widgets', 'review'], .32)]),
  'Everything in one tile': () => T(ALL.slice()),
};
App.LAYOUTS = LAYOUTS;
const sizesOf = n => n.kids.map(k => k.size || 1 / n.kids.length);
function tiles(n, out = []) { if (n.t === 'tile') out.push(n); else n.kids.forEach(k => tiles(k, out)); return out; }
App.tiles = () => tiles(App.layout);
// on a narrow screen every view goes into one tile; the wide layout comes back when there is room
const NARROW = 760; let wideLayout = null;
function fitLayout() {
  const narrow = window.innerWidth < NARROW;
  if (narrow && !App.layout.narrow) {
    wideLayout = App.layout; const ts = tiles(App.layout);
    const act = ts.map(t => t.active).filter(Boolean), pref = act.find(v => v !== 'tree' && v !== 'graph') || act[0];
    const vs = [...new Set([pref, ...act, ...ts.flatMap(t => t.views)].filter(Boolean))];
    App.layout = Object.assign(T(vs), { active: pref, narrow: true });
  } else if (!narrow && App.layout.narrow) { App.layout = wideLayout || LAYOUTS['Tree, page and agent'](); wideLayout = null; }
}
window.addEventListener('resize', () => { const n = window.innerWidth < NARROW; if (App.layout && n !== !!App.layout.narrow) renderDock(); });
// the sizes of a split's children always add up to 1, so flex fills the row and the gutters' arithmetic holds
function normalize(n) { if (!n || n.t !== 'split') return; const sz = sizesOf(n), tot = sz.reduce((a, b) => a + b, 0) || 1; n.kids.forEach((k, i) => { k.size = sz[i] / tot; normalize(k); }); }
function renderDock() {
  fitLayout(); normalize(App.layout);
  const dock = document.getElementById('dock'); dock.classList.toggle('narrow', !!App.layout.narrow); dock.replaceChildren(build(App.layout));
  function build(n) {
    if (n.t === 'tile') return tileEl(n);
    const el = h('div', { class: 'dsplit ' + n.dir });
    const sz = sizesOf(n); const cells = [];
    n.kids.forEach((k, i) => {
      if (i) { const gt = h('div', { class: 'gutter ' + n.dir, tabindex: 0 }); gutter(gt, n, i, cells, el); el.append(gt); }
      const c = h('div', { class: 'dcell', style: { flex: `${sz[i]} 1 0` } }, build(k)); cells.push(c); el.append(c);
    });
    return el;
  }
}
function gutter(gt, n, i, cells, parent) {
  gt.addEventListener('pointerdown', e => {
    e.preventDefault(); gt.setPointerCapture(e.pointerId);
    const rect = parent.getBoundingClientRect(); const total = n.dir === 'row' ? rect.width : rect.height; const sz = sizesOf(n); const sum = sz[i - 1] + sz[i];
    const start = n.dir === 'row' ? e.clientX : e.clientY; const a0 = sz[i - 1];
    const mv = ev => { const d = ((n.dir === 'row' ? ev.clientX : ev.clientY) - start) / total; const a = Math.max(.08, Math.min(sum - .08, a0 + d)); n.kids[i - 1].size = a; n.kids[i].size = sum - a; cells[i - 1].style.flex = `${a} 1 0`; cells[i].style.flex = `${sum - a} 1 0`; };
    const upf = () => { gt.removeEventListener('pointermove', mv); gt.removeEventListener('pointerup', upf); saveLayout(); };
    gt.addEventListener('pointermove', mv); gt.addEventListener('pointerup', upf);
  });
}
function tileEl(t) {
  const strip = h('div', { class: 'dstrip' }); const body = h('div', { class: 'tilebody' });
  const el = h('div', { class: 'tile' }, strip, body);
  t.el = el; t.strip = strip; t.body = body;
  drawStrip(t); showActive(t);
  return el;
}
function badge(v) {
  const L = App.lab; if (!L) return null;
  if (v === 'runs') { const n = L.S.runs.filter(r => r.state === 'running').length; return n ? h('span', { class: 'count live' }, n) : null; }
  if (v === 'review') { const n = L.S.order.filter(k => { const f = L.flags(k); return f.includes('decision-waiting') || f.includes('disputed') || f.includes('fresh-review-needed'); }).length; return n ? h('span', { class: 'count bad' }, n) : null; }
  if (v === 'widgets') { const n = L.S.widgets.length; return n ? h('span', { class: 'count' }, n) : null; }
  return null;
}
function drawStrip(t) {
  const grip = h('button', { class: 'grip', title: 'Drag to move this tile: onto another tile’s middle to merge, onto an edge to split', 'aria-label': 'Move this tile' });
  grip.addEventListener('pointerdown', e => startDrag(e, { tile: t }, t.views.map(v => VIEWS[v].title).join(' · ') || 'Empty tile'));
  const tabs = h('div', { class: 'dtabs', role: 'tablist' }, t.views.map(v => h('div', { class: 'dtab' + (t.active === v ? ' on' : ''), onpointerdown: e => { if (e.pointerType !== 'touch' && !e.target.closest('.x')) startDrag(e, { view: v }, VIEWS[v].title); } },
    h('button', { class: 'lbl', role: 'tab', title: VIEWS[v].about, onclick: () => { t.active = v; drawStrip(t); showActive(t); saveLayout(); } }, VIEWS[v].title, badge(v)),
    h('button', { class: 'x', title: 'Close ' + VIEWS[v].title, onclick: () => closeView(t, v) }, '×'))));
  const plus = h('button', { class: 'plus', title: 'Open a view in this tile', onclick: e => { e.stopPropagation(); openMenu(plus, menuViews(t), true); } }, '+');
  t.strip.replaceChildren(grip, tabs, h('span', { class: 'sp' }), plus);
}
function menuViews(t) {
  const shown = new Set(App.tiles().flatMap(x => x.views));
  const list = ALL.filter(v => !t.views.includes(v));
  return [h('div', { class: 'grp' }, 'Open a view here'), ...list.map(v => h('button', { class: 'plain', onclick: () => { removeEverywhere(v); t.views.push(v); t.active = v; renderDock(); saveLayout(); } }, h('span', { class: 't' }, VIEWS[v].title + (shown.has(v) ? ' (moves here)' : '')), h('small', null, VIEWS[v].about)))];
}
function removeEverywhere(v) { for (const x of App.tiles()) { const i = x.views.indexOf(v); if (i >= 0) { x.views.splice(i, 1); if (x.active === v) x.active = x.views[0] || null; } } }
function closeView(t, v) { t.views = t.views.filter(x => x !== v); if (t.active === v) t.active = t.views[0] || null; drawStrip(t); showActive(t); saveLayout(); }

// ------------------------------------------------------------------ dragging tabs and tiles
// A tab carries one view; the grip at the left of a strip carries the whole tile. Drop on a tile's middle or its tab strip
// to join it, on one of its edges to split it, or on an edge of the dock to put it beside everything else.
function parentOf(node, root = App.layout) {
  if (!root || root.t !== 'split') return null;
  const i = root.kids.indexOf(node); if (i >= 0) return [root, i];
  for (const k of root.kids) { const r = parentOf(node, k); if (r) return r; }
  return null;
}
function detach(node) {
  const p = parentOf(node); if (!p) return;
  const [sp, i] = p; const sz = sizesOf(sp); sp.kids.forEach((k, j) => { k.size = sz[j]; }); sp.kids.splice(i, 1);
  if (sp.kids.length === 1) { const only = sp.kids[0]; only.size = sp.size; const pp = parentOf(sp); if (pp) pp[0].kids[pp[1]] = only; else App.layout = only; }
}
function placeBeside(target, node, side) {
  const dir = side === 'left' || side === 'right' ? 'row' : 'col', before = side === 'left' || side === 'top';
  const p = parentOf(target);
  const into = (sp, i) => { const sz = sizesOf(sp); sp.kids.forEach((k, j) => { k.size = sz[j]; }); return i; };
  if (target === App.layout && target.t === 'split' && target.dir === dir) {        // an edge of the dock, same direction
    into(target, 0); node.size = 1 / (target.kids.length + 1) * 1.2; target.kids.splice(before ? 0 : target.kids.length, 0, node); return;
  }
  if (p && p[0].dir === dir) { const [sp, i] = p; into(sp, i); const half = target.size / 2; target.size = half; node.size = half; sp.kids.splice(before ? i : i + 1, 0, node); return; }
  const split = { t: 'split', dir, size: target.size, kids: before ? [node, target] : [target, node] };
  const edge = target === App.layout; target.size = edge ? .75 : .5; node.size = edge ? .25 : .5;
  if (p) p[0].kids[p[1]] = split; else App.layout = split;
}
function dockDrop(src, drop) {
  const tileOf = v => App.tiles().find(t => t.views.includes(v));
  let moved = null;
  if (src.view) {
    const v = src.view, from = tileOf(v);
    if (drop.zone === 'center') {
      const to = drop.tile; let at = drop.index ?? to.views.length;
      if (from === to) { const k = to.views.indexOf(v); if (k < at) at--; }
      removeEverywhere(v); to.views.splice(Math.min(at, to.views.length), 0, v); to.active = v;
    } else {
      if (!drop.root && from === drop.tile && from.views.length === 1) return false;
      removeEverywhere(v); placeBeside(drop.root ? App.layout : drop.tile, T([v]), drop.root || drop.zone);
    }
    moved = v;
  } else {
    const t = src.tile; if (t === drop.tile || (drop.root && t === App.layout)) return false;
    detach(t);
    if (drop.zone === 'center') { const to = drop.tile; t.views.forEach(v => { if (!to.views.includes(v)) to.views.push(v); }); to.active = t.active || to.active; }
    else placeBeside(drop.root ? App.layout : drop.tile, t, drop.root || drop.zone);
    moved = t.active;
  }
  for (const x of App.tiles()) if (!x.views.length && App.tiles().length > 1) detach(x);
  App.layoutName = 'custom'; renderDock(); saveLayout();
  return moved;
}
function hitDrop(x, y, src) {
  const dock = document.getElementById('dock').getBoundingClientRect();
  if (x < dock.left || x > dock.right || y < dock.top || y > dock.bottom) return null;
  const E = 16, many = App.tiles().length > 1;
  const edge = x - dock.left < E ? 'left' : dock.right - x < E ? 'right' : dock.bottom - y < E ? 'bottom' : null;   // the top edge belongs to the tab strips
  if (edge && (src.view || many)) {
    const w = dock.width * .25, hh = dock.height * .25;
    const r = edge === 'left' ? [dock.left, dock.top, w, dock.height] : edge === 'right' ? [dock.right - w, dock.top, w, dock.height] : [dock.left, dock.bottom - hh, dock.width, hh];
    return { root: edge, rect: r };
  }
  for (const t of App.tiles()) {
    if (!t.el) continue;
    const r = t.el.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const from = src.view && t.views.includes(src.view);
    if (src.tile === t) return null;
    const sr = t.strip.getBoundingClientRect();
    if (y <= sr.bottom) {                                                     // over the tab strip: a place among the tabs
      const tabs = [...t.strip.querySelectorAll('.dtab')]; let index = tabs.length, bx = tabs.length ? tabs[tabs.length - 1].getBoundingClientRect().right : sr.left + 30;
      for (let i = 0; i < tabs.length; i++) { const b = tabs[i].getBoundingClientRect(); if (x < b.left + b.width / 2) { index = i; bx = b.left; break; } }
      return { tile: t, zone: 'center', index, rect: [bx - 1, sr.top + 5, 3, sr.height - 10], bar: true };
    }
    const b = t.body.getBoundingClientRect(); const fx = (x - b.left) / b.width, fy = (y - b.top) / b.height;
    const m = Math.min(fx, 1 - fx, fy, 1 - fy);
    const zone = m > .25 ? 'center' : m === fx ? 'left' : m === 1 - fx ? 'right' : m === fy ? 'top' : 'bottom';
    if (from && (zone === 'center' || t.views.length === 1)) return null;     // nothing would change
    const rect = zone === 'center' ? [b.left, b.top, b.width, b.height] : zone === 'left' ? [b.left, b.top, b.width / 2, b.height] : zone === 'right' ? [b.left + b.width / 2, b.top, b.width / 2, b.height] : zone === 'top' ? [b.left, b.top, b.width, b.height / 2] : [b.left, b.top + b.height / 2, b.width, b.height / 2];
    return { tile: t, zone, rect };
  }
  return null;
}
function startDrag(e, src, label) {
  if (e.button !== 0 || !App.layout || App.layout.narrow) return;
  const x0 = e.clientX, y0 = e.clientY; let on = false, drop = null, ghost = null, zone = null;
  const stop = (ev, apply) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true);
    if (!on) return;
    ghost.remove(); zone.remove(); document.body.classList.remove('dragging');
    const eat = c => { c.stopPropagation(); c.preventDefault(); }; window.addEventListener('click', eat, true); setTimeout(() => window.removeEventListener('click', eat, true), 0);
    if (apply && drop) dockDrop(src, drop);
  };
  const move = ev => {
    if (!on) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      on = true; closeMenu(); document.body.classList.add('dragging'); window.getSelection()?.removeAllRanges();
      ghost = h('div', { class: 'dragghost' }, label); zone = h('div', { class: 'dropzone', hidden: true }); document.body.append(zone, ghost);
    }
    ev.preventDefault();
    ghost.style.transform = `translate(${ev.clientX + 14}px, ${ev.clientY + 12}px)`;
    drop = hitDrop(ev.clientX, ev.clientY, src);
    zone.hidden = !drop;
    if (drop) { const [l, t2, w, hh] = drop.rect; Object.assign(zone.style, { left: l + 'px', top: t2 + 'px', width: w + 'px', height: hh + 'px' }); zone.className = 'dropzone' + (drop.bar ? ' bar' : ''); }
  };
  const up = ev => stop(ev, true), cancel = ev => stop(ev, false);
  const key = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); stop(ev, false); } };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true);
}
App.dock = (view, o = {}) => {
  if (!VIEWS[view]) throw new G.GroveError(`no view '${view}'${G.near(view, ALL) ? `; did you mean '${G.near(view, ALL)}'?` : ''}`, 'views: ' + ALL.join(', '), 'LookupError');
  if (App.layout.narrow) throw new G.GroveError('the screen is narrow, so every view shares one tile', 'wb.show(view) brings one forward');
  const sides = ['center', 'left', 'right', 'top', 'bottom'];
  if (o.edge) { if (!sides.slice(1).includes(o.edge)) throw new G.GroveError(`edge is one of left, right, top, bottom`); if (!App.tiles().some(t => t.views.includes(view))) App.focus(view); dockDrop({ view }, { root: o.edge }); return App.visible(); }
  const side = o.side || 'center'; if (!sides.includes(side)) throw new G.GroveError(`side is one of ${sides.join(', ')}`);
  if (!o.to) throw new G.GroveError('say where: { to: view, side } or { edge }', "wb.dock('graph', { to: 'question', side: 'right' })");
  const tile = App.tiles().find(t => t.views.includes(o.to)); if (!tile) throw new G.GroveError(`view '${o.to}' is not open`, 'wb.show(view) opens it first');
  if (!App.tiles().some(t => t.views.includes(view))) App.focus(view);
  dockDrop({ view }, side === 'center' ? { tile, zone: 'center' } : { tile, zone: side });
  return App.visible();
};
function showActive(t) {
  if (!t.active) { t.body.replaceChildren(h('div', { class: 'picker' }, h('p', { class: 'empty' }, 'An empty tile. Open a view:'), h('div', { class: 'pgrid' }, ALL.map(v => h('button', { onclick: () => { removeEverywhere(v); t.views.push(v); t.active = v; renderDock(); saveLayout(); } }, h('b', null, VIEWS[v].title), h('small', null, VIEWS[v].about)))))); return; }
  let c = App.cache[t.active];
  if (!c) { const el = h('div', { class: 'view' }); c = App.cache[t.active] = { el, inst: VIEWS[t.active].mount(el) }; }
  if (c.el.parentNode !== t.body) t.body.replaceChildren(c.el);
  if (App.lab) try { c.inst.update(); } catch (e) { console.error(e); }
}
App.visible = () => App.tiles().map(t => t.active).filter(Boolean);
App.focus = v => {
  if (!VIEWS[v]) throw G.near ? new G.GroveError(`no view '${v}'${G.near(v, ALL) ? `; did you mean '${G.near(v, ALL)}'?` : ''}`, 'views: ' + ALL.join(', '), 'LookupError') : new Error('no view ' + v);
  let t = App.tiles().find(x => x.views.includes(v));
  if (!t) { const ts = App.tiles(); t = ts.find(x => x.views.includes('question')) || ts.sort((a, b) => b.views.length - a.views.length)[0]; t.views.push(v); }
  t.active = v; drawStrip(t); showActive(t); saveLayout(); return v;
};
function saveLayout() { if (App.layout.narrow) return; store.set('layout', { name: App.layoutName, tree: strip(App.layout) }); }
const strip = n => n.t === 'tile' ? { t: 'tile', views: n.views, active: n.active, size: n.size } : { t: 'split', dir: n.dir, size: n.size, kids: n.kids.map(strip) };
App.setLayout = (nameOrTree, quiet) => {
  if (typeof nameOrTree === 'string') { if (!LAYOUTS[nameOrTree]) throw new G.GroveError(`no layout '${nameOrTree}'`, 'layouts: ' + Object.keys(LAYOUTS).join(', '), 'LookupError'); App.layout = LAYOUTS[nameOrTree](); App.layoutName = nameOrTree; }
  else { App.layout = clean(nameOrTree); App.layoutName = 'custom'; }
  renderDock(); if (!quiet) saveLayout(); return App.layoutName;
};
function clean(n) {
  const seen = new Set();
  const walk = x => {
    if (!x) return null;
    if (x.t === 'tile' || Array.isArray(x.views)) { const vs = (x.views || []).filter(v => VIEWS[v] && !seen.has(v)); vs.forEach(v => seen.add(v)); return vs.length ? { t: 'tile', views: vs, active: vs.includes(x.active) ? x.active : vs[0], size: x.size } : null; }
    const kids = (x.kids || []).map(walk).filter(Boolean);
    if (!kids.length) return null; if (kids.length === 1) return Object.assign(kids[0], { size: x.size });
    return { t: 'split', dir: x.dir === 'col' ? 'col' : 'row', kids, size: x.size };
  };
  const r = walk(n); if (!r) throw new G.GroveError('that layout has no known views', 'views: ' + ALL.join(', '));
  return r;
}

// ------------------------------------------------------------------ selection, highlight, links
App.select = (id, o = {}) => {
  const S = App.lab.S;
  if (S.questions[id]) { App.sel.q = id; refresh(); setTimeout(() => { try { App.graphReveal?.(); } catch {} }, 60); if (o.focus) App.focus('question'); return { question: id, title: S.questions[id].title }; }
  if (S.records.find(r => r.id === id)) { App.sel.rec = id; const r = S.records.find(x => x.id === id); App.sel.q = r.question; refresh(); if (o.focus !== false) App.focus('records'); return { record: id }; }
  const run = S.runs.find(r => r.id === id || r.ticket === id); if (run) { App.sel.run = run.ticket; refresh(); if (o.focus !== false) App.focus('runs'); return { run: run.ticket }; }
  const m = S.matrices.find(x => x.id === id); if (m) { App.sel.matrix = id; refresh(); if (o.focus !== false) App.focus('matrices'); return { matrix: id }; }
  throw new G.GroveError(`nothing called '${id}'${G.near(id, S.order) ? `; did you mean '${G.near(id, S.order)}'?` : ''}`, 'select takes a question id, a record (r12), a run ticket or a matrix (m1)', 'LookupError');
};
App.link = (href) => {
  let u; try { u = new URL(String(href).replace(/^lab:/, 'lab://x/')); } catch { App.toast('unknown lab link ' + href, true); return; }
  const a = u.pathname.replace(/^\//, ''); const p = Object.fromEntries(u.searchParams);
  try {
    switch (a) {
      case 'select': case 'node': App.select(p.id, { focus: true }); break;
      case 'record': App.select(p.id); break;
      case 'run': App.select(p.id); break;
      case 'matrix': App.select(p.id); break;
      case 'show': case 'tile': App.focus(p.view); break;
      case 'layout': App.setLayout(p.name); break;
      case 'preset': App.load(p.id); break;
      case 'adopt': { const n = App.you.adopt(p.q, p.d); App.toast(`Adopted ${p.d} · ${p.q} is ${n.state}`); break; }
      case 'ask': window.GroveAgent.prefill(p.q || ''); App.focus('agent'); break;
      case 'highlight': App.wb(false).highlight((p.ids || '').split(',').filter(Boolean)); break;
      case 'advance': App.lab.tick(+p.minutes || 30); break;
      default: App.toast('unknown lab link ' + href, true);
    }
  } catch (e) { App.toast(e.message, true); }
};
document.addEventListener('click', e => {
  const a = e.target.closest('[data-lab]'); if (a) { e.preventDefault(); App.link(a.getAttribute('data-lab')); return; }
  const j = e.target.closest('[data-jump]'); if (j) { e.preventDefault(); const t = document.getElementById(j.getAttribute('data-jump')); if (t) t.scrollIntoView({ block: 'start' }); }
});

// ------------------------------------------------------------------ the workbench API (wb), for the agent and for setups
App.wb = (ro) => {
  const off = name => () => { throw new G.GroveError(`read-only mode: wb.${name}() is off`); };
  const W = {
    state: () => ({ preset: App.preset?.id, layout: App.layoutName, visible: App.visible(), selection: Object.fromEntries(Object.entries(App.sel).filter(([, v]) => v)), highlight: [...App.hl], clock: App.lab.when(), playing: App.playing, speed: App.speed + ' min/s' }),
    views: () => ALL.map(v => ({ id: v, title: VIEWS[v].title, about: VIEWS[v].about, visible: App.visible().includes(v) })),
    show: v => App.focus(v),
    select: id => App.select(id, { focus: false }),
    layout: x => App.setLayout(x),
    dock: (view, o) => App.dock(view, o),
    layouts: () => Object.keys(LAYOUTS),
    highlight: (ids = [], note) => { ids = [].concat(ids); for (const k of ids) if (!App.lab.S.questions[k]) throw new G.GroveError(`no question '${k}'`); App.hl = new Set(ids); App.hlNote = note || ''; refresh(); return ids.length ? `highlighted ${ids.length}` : 'cleared'; },
    filter: (view, text) => { if (!App.filters?.[view]) throw new G.GroveError(`view '${view}' has no filter`, 'filters: ' + Object.keys(App.filters || {}).join(', ')); App.focus(view); App.filters[view](String(text || '')); return 'ok'; },
    pin: (widget, o = {}) => {
      const ir = ui.ir(widget); if (!ir || !ir.t) throw new G.GroveError('pin takes a widget', "wb.pin(ui.card('Title').body(ui.bars(rows)), { title, anchor })");
      if (o.anchor && !App.lab.S.questions[o.anchor]) throw new G.GroveError(`no question '${o.anchor}' to anchor to`);
      renderWidget(ir, ctx());
      const id = 'w' + (App.lab.S.widgets.reduce((m, w) => Math.max(m, +w.id.slice(1)), 0) + 1);
      App.lab.S.widgets.push({ id, title: o.title || ir.title || 'Widget', anchor: o.anchor || null, by: o.by || W._actor || 'you', at: App.lab.S.clock, ir });
      App.lab.log(W._actor || 'you', 'widget', `pinned ${id}: ${o.title || ir.title || 'Widget'}`, id);
      return id;
    },
    unpin: id => { const S = App.lab.S; const i = S.widgets.findIndex(w => w.id === id); if (i < 0) throw new G.GroveError(`no widget '${id}'`); S.widgets.splice(i, 1); App.lab.log(W._actor || 'you', 'widget', `unpinned ${id}`, id); return id; },
    widgets: () => App.lab.S.widgets.map(w => ({ id: w.id, title: w.title, anchor: w.anchor, by: w.by, type: w.ir.t })),
    toast: t => { App.toast(String(t)); return 'shown'; },
    notes: () => App.lab.S.notes,
    setNotes: m => { App.lab.S.notes = String(m); App.lab.bump(); return App.lab.S.notes.length; },
    appendNotes: m => { App.lab.S.notes += '\n\n' + String(m); App.lab.bump(); return App.lab.S.notes.length; },
    clock: {
      now: () => ({ minutes: Math.round(App.lab.S.clock * 10) / 10, when: App.lab.when(), playing: App.playing, speed: App.speed }),
      play: (speed) => { if (speed) App.setSpeed(speed); App.play(true); return 'playing'; },
      pause: () => { App.play(false); return 'paused'; },
      advance: (m = 30) => { App.lab.tick(G.minutes(m)); return App.lab.when(); },
      to: (t) => { const S2 = App.lab.S; const m = typeof t === 'number' ? t : (new Date(t).getTime() - new Date(S2.config.t0).getTime()) / 60000; if (!Number.isFinite(m)) throw new G.GroveError(`cannot read a time from '${t}'`, "an ISO time ('2026-11-24T09:00:00Z') or minutes since the lab's start"); if (m >= S2.clock) App.lab.tick(m - S2.clock); else { S2.clock = m; App.lab.bump(); } return App.lab.when(); },
    },
    presets: () => (window.GrovePresets || []).map(p => ({ id: p.id, group: p.group, title: p.title, about: p.about })),
    preset: id => { if (!(window.GrovePresets || []).find(p => p.id === id)) throw new G.GroveError(`no preset '${id}'`, 'wb.presets() lists them'); setTimeout(() => App.load(id), 0); return `loading ${id}; this thread ends with it`; },
    link: href => { App.link(href); return 'followed'; },
  };
  if (ro) for (const k of ['pin', 'unpin', 'setNotes', 'appendNotes']) W[k] = off(k);
  if (ro) { W.clock = Object.assign({}, W.clock, { advance: off('clock.advance'), to: off('clock.to') }); }
  return W;
};

// ------------------------------------------------------------------ header
let H = {};
function header() {
  const bar = document.querySelector('.bar');
  const projbtn = h('button', { class: 'projbtn', title: 'Load a preset', onclick: e => { e.stopPropagation(); openMenu(projbtn, presetMenu(), false); } });
  const pills = h('div', { style: { display: 'flex', gap: '6px' } });
  const t = h('span', { class: 't' });
  const playBtn = h('button', { class: 'ibtn', title: 'Run the clock: agents progress while it runs (Space)', onclick: () => App.play(!App.playing) });
  const speed = segc(['1×', '10×', '60×'], i => App.setSpeed([1, 10, 60][i]), 1);
  const adv = h('button', { class: 'btn sm', title: 'Advance the clock 30 minutes', onclick: () => App.lab.tick(30) }, '+30 min');
  const lay = h('button', { class: 'ibtn', title: 'Layouts', onclick: e => { e.stopPropagation(); openMenu(lay, layoutMenu(), true); } }, '▦');
  bar.replaceChildren(h('div', { class: 'brand' }, 'Grove', h('i', null, 'research workbench')), h('div', { class: 'rel' }, projbtn), h('span', { class: 'sp' }), pills, h('div', { class: 'clock' }, playBtn, t, h('span', { class: 'seg-wrap' }, speed.el), adv), lay);
  H = { projbtn, pills, t, playBtn, speed };
}
function updateHeader() {
  const L = App.lab, p = App.preset; if (!p || !L) return; const S = L.S;
  H.projbtn.replaceChildren(...[h('span', { class: 'pcode' }, p.id), h('span', { class: 'ptitle' }, p.title), S.version !== App.baseVersion && !App.loading ? h('span', { class: 'ed' }, 'edited') : null, h('span', { class: 'note' }, '▾')].filter(Boolean));
  const settled = S.order.filter(k => S.questions[k].state === S.config.settled).length;
  const running = S.runs.filter(r => r.state === 'running').length;
  const waiting = S.order.filter(k => { const f = L.flags(k); return f.includes('decision-waiting') || f.includes('disputed') || f.includes('fresh-review-needed'); }).length;
  H.pills.replaceChildren(
    h('button', { class: 'pill', title: 'Questions; settled ones have an adopted decision', onclick: () => App.focus('tree') }, h('b', null, S.order.length), h('span', null, `questions · ${settled} ${S.config.settled}`)),
    h('button', { class: 'pill' + (running ? ' live' : ''), title: 'Agent runs', onclick: () => App.focus('runs') }, h('b', null, running), h('span', null, `running · ${S.runs.length} runs`)),
    h('button', { class: 'pill' + (waiting ? ' bad' : ''), title: 'Questions that wait for a person', onclick: () => App.focus('review') }, h('b', null, waiting), h('span', null, 'for review')));
  H.t.textContent = L.when(); H.playBtn.textContent = App.playing ? '❚❚' : '▶';
}
function presetMenu() {
  const out = []; let g = null;
  for (const p of window.GrovePresets || []) { if (p.group !== g) { g = p.group; out.push(h('div', { class: 'grp' }, g)); } out.push(h('button', { class: App.preset?.id === p.id ? 'on' : null, onclick: () => App.load(p.id) }, h('span', { class: 'code' }, p.id), h('span', { class: 't' }, p.title), h('small', null, p.about))); }
  out.push(h('div', { class: 'note' }, 'Each preset is built by its Setup script, then its recorded agent threads run. Your changes last until you load another preset.'));
  return out;
}
function layoutMenu() { return [h('div', { class: 'grp' }, 'Layouts'), ...Object.keys(LAYOUTS).map(n => h('button', { class: 'plain' + (App.layoutName === n ? ' on' : ''), onclick: () => App.setLayout(n) }, h('span', { class: 't' }, n))), h('div', { class: 'note' }, 'Drag a tab, or a tile by its ⠿ grip, onto another tile: its middle merges, an edge splits; the dock’s edges put it beside everything. Drag a gutter to resize; + opens a view. The layout is kept in this browser.')]; }
let openM = null;
function openMenu(anchor, items, right) {
  closeMenu(); const m = h('div', { class: 'menu' + (right ? ' right' : '') }, items); anchor.parentNode.style.position = 'relative'; anchor.parentNode.append(m); openM = m;
  m.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(closeMenu, 0); });
}
function closeMenu() { if (openM) { openM.remove(); openM = null; } }
document.addEventListener('click', e => { if (openM && !openM.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); if (e.key === ' ' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName || '')) { e.preventDefault(); App.play(!App.playing); } });


// ------------------------------------------------------------------ clock
let timer = null;
App.play = on => { App.playing = !!on; clearInterval(timer); if (on) timer = setInterval(() => App.lab.tick(App.speed * 0.25), 250); updateHeader(); };
App.setSpeed = s => { App.speed = +s; H.speed && H.speed.set([1, 10, 60].indexOf(+s) >= 0 ? [1, 10, 60].indexOf(+s) : 1); updateHeader(); };

// ------------------------------------------------------------------ refresh
let rq = false;
function refresh() { if (rq) return; rq = true; requestAnimationFrame(() => { rq = false; updateHeader(); for (const t of App.tiles()) { drawStrip(t); const c = t.active && App.cache[t.active]; if (c && !c.inst.once) try { c.inst.update(); } catch (e) { console.error(e); } } }); }
App.refresh = refresh;

// ------------------------------------------------------------------ presets
App.load = async (id) => {
  const P = (window.GrovePresets || []).find(p => p.id === id) || window.GrovePresets[0];
  App.loading = true; App.play(false);
  const lab = G.createLab(P.config || {});
  App.lab = lab; App.you = lab.api('you'); App.preset = P;
  App.sel = { q: null, rec: null, run: null, matrix: null }; App.hl = new Set();
  for (const k of Object.keys(App.cache)) if (k !== 'agent') { App.cache[k].el.remove(); delete App.cache[k]; }
  lab.S.notes = P.notes || '';
  const wbs = App.wb(false); wbs._actor = 'you';
  try { P.build({ lab: App.you, wb: wbs, ui, views: lab.views, harness: G.harness }); } catch (e) { console.error(e); App.toast(`${P.id} setup failed: ${e.message}`, true); }
  if (P.select) App.sel.q = P.select;
  await window.GroveAgent.loadPreset(P);
  if (P.after) try { P.after({ lab: App.you, wb: wbs, ui, views: lab.views, harness: G.harness }); } catch (e) { console.error(e); }
  if (P.select) App.sel.q = P.select;
  if (P.highlight) App.hl = new Set(P.highlight);
  App.baseVersion = lab.S.version;
  lab.onChange(() => refresh());
  if (P.layout) App.setLayout(P.layout, true); else renderDock();
  if (P.focus) [].concat(P.focus).forEach(v => App.focus(v));
  App.setSpeed(P.speed || 10);
  App.loading = false; store.set('preset', P.id);
  refresh();
  setTimeout(() => { try { App.graphReveal?.(); } catch {} }, 120);
  if (P.play) App.play(true);
};

// ------------------------------------------------------------------ boot
function boot() {
  header();
  const saved = store.get('layout', null);
  try { if (saved && saved.tree) { App.layout = clean(saved.tree); App.layoutName = saved.name; } } catch { App.layout = null; }
  if (!App.layout) { App.layout = LAYOUTS['Tree, page and agent'](); App.layoutName = 'Tree, page and agent'; }
  renderDock();
  const want = decodeURIComponent(location.hash.slice(1)) || store.get('preset', null);
  App.load((window.GrovePresets || []).some(p => p.id === want) ? want : 'G-01');
}
window.addEventListener('DOMContentLoaded', boot);
})();
