/* Grove workbench (SLOP3-027 G3a): the header, the dock, the views of one lab, the workbench API (wb) and lab: links.
   The lab is GroveLab's snapshot of the store (lab.js), live; every write goes through the lab's actor, and a
   refusal shows the actor's message and fix. What stays in this browser, per viewer: the layout, the selection,
   the filters, and the widgets and notes this viewer pins. */
(function () {
'use strict';
const { h, svg, md, hl, ui, renderWidget, stateMark } = GroveUI;
const Lab = GroveLab;
const { GroveError, near, refusal } = Lab;
const store = {
  get(k, d) { try { const v = localStorage.getItem('grove.v1.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('grove.v1.' + k, JSON.stringify(v)); } catch { /* storage unavailable: this page load only */ } },
};
// per viewer and per lab, in this browser
const labKey = k => (Lab.S ? Lab.S.store : '-') + '.' + k;
const local = {
  widgets: () => store.get(labKey('widgets'), []),
  setWidgets: ws => store.set(labKey('widgets'), ws),
  notes: () => store.get(labKey('notes'), ''),
  setNotes: t => store.set(labKey('notes'), String(t)),
};

const App = window.GroveApp = {
  store, local, sel: { q: null, rec: null }, hl: new Set(), hlNote: '', layout: null, layoutName: null, cache: {}, pendingAdopt: null,
};

// ------------------------------------------------------------------ small helpers
const segc = (labels, on, init = 0) => {
  const el = h('div', { class: 'seg sm', role: 'group' }); let cur = init;
  const btns = labels.map((l, i) => h('button', { class: i === init ? 'on' : null, type: 'button', onclick: () => { set(i); on(i, l); } }, l));
  const set = i => { cur = i; btns.forEach((b, j) => b.classList.toggle('on', j === i)); };
  el.append(...btns); return { el, set, get: () => cur };
};
// pressable: a row or a graph node that is a control (round g-3 G3-1: tree,
// record and graph rows were click-only): focusable, named, Enter and Space
// press it. The element keeps its own role semantics where it has them.
const pressable = (fn, label, extra) => Object.assign({ role: 'button', tabindex: '0', 'aria-label': label, onclick: fn,
  onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); } } }, extra || {});
// keepFocus: re-render body with build(), and give focus back to the control
// that had it (by its data-key), since a press re-renders the list.
function keepFocus(body, build) {
  const k = document.activeElement && body.contains(document.activeElement) ? document.activeElement.getAttribute('data-key') : null;
  build();
  if (k) { const n = body.querySelector(`[data-key="${CSS.escape(k)}"]`); if (n) n.focus(); }
}
const tog = (label, on, init) => { const b = h('button', { class: 'tog' + (init ? ' on' : ''), type: 'button' }, label); b.onclick = () => { b.classList.toggle('on'); on(b.classList.contains('on')); }; return b; };
const markOf = state => {
  const c = Lab.S.config;
  if (c.marks && c.marks[state]) return c.marks[state];
  if (state === c.settled) return 'filled';
  if (state === 'partial') return 'half';
  if (state === 'background' || state === c.group) return 'dotted';
  return 'hollow';
};
const flagChip = f => ({ disputed: h('span', { class: 'chip bad' }, 'disputed'), 'fresh-review-needed': h('span', { class: 'chip bad' }, 'fresh review'), 'decision-waiting': h('span', { class: 'chip ink' }, 'decision waiting') }[f] || h('span', { class: 'chip' }, f));
// byText: who filed r; the page's assistant's records say so (round g-4 G4-3:
// the contribution log showed the assistant's record as the person's)
const byText = r => (r.by || []).map(b => (b.label || b.id) + ((b.roles || []).includes('assistant') ? ' (assistant)' : '')).join(', ');
const whoEl = a => h('span', { class: 'who' + (a && Lab.isPerson(a) ? ' person' : ''), title: a || '' }, Lab.label(a) || '—');
const qlink = (k, text) => h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:select?id=' + encodeURIComponent(k) }, text || k);
const rlink = (k, text) => h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + encodeURIComponent(k) }, text || k);
const dfs = () => {
  const S = Lab.S; const out = [];
  const walk = (k, d) => { out.push([k, d]); (S.kids[k] || []).forEach(c => walk(c, d + 1)); };
  (S.kids[''] || []).forEach(r => walk(r, 0));
  // a question whose parent is missing still shows, at the root
  const seen = new Set(out.map(x => x[0])); for (const k of S.order) if (!seen.has(k)) out.push([k, 0]);
  return { out, kids: S.kids };
};
const attention = f => f.includes('decision-waiting') || f.includes('disputed') || f.includes('fresh-review-needed');
const waitingCount = () => Lab.S.order.filter(k => attention(Lab.flags(k))).length;
App.toast = (text, bad) => {
  const box = document.querySelector('.toasts'); if (!box) return;
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, text); box.append(t);
  setTimeout(() => t.remove(), bad ? 6500 : 2600);
};
App.markOf = markOf;
// a refusal as the page shows it: the actor's message, then its fix
const refusalEl = r => h('div', { class: 'refusal', role: 'alert' }, h('b', null, r.code === 'permission_denied' ? 'Refused' : 'Not done'), ' · ', r.message, r.fix ? h('div', { class: 'fix' }, h('span', { class: 'k' }, 'fix'), ' ', r.fix) : null);
const notesEl = (list, cls) => (list || []).length ? h('ul', { class: 'said ' + (cls || '') }, list.map(x => h('li', null, x))) : null;

// form: a small form whose submit calls the actor. fields: [{name, label, type, options, value, required, placeholder}].
// It keeps its own node across refreshes, so a live update never wipes what the person typed.
function form(title, fields, submit, o = {}) {
  const out = h('div', { class: 'fout', 'aria-live': 'polite' });
  const inputs = {};
  const row = f => {
    let input;
    if (f.type === 'select') input = h('select', { name: f.name }, (f.options || []).map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return h('option', { value: v, selected: v === f.value ? true : null }, l); }));
    else if (f.type === 'textarea') input = h('textarea', { name: f.name, rows: 3, placeholder: f.placeholder || null });
    else if (f.type === 'checks') input = h('div', { class: 'checks' }, (f.options || []).map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return h('label', null, h('input', { type: 'checkbox', value: v }), ' ', l); }));
    else input = h('input', { name: f.name, type: 'text', placeholder: f.placeholder || null, required: f.required ? true : null });
    if (f.value != null && f.type !== 'select' && f.type !== 'checks') input.value = f.value;
    inputs[f.name] = { f, input };
    return f.type === 'checks' ? h('div', { class: 'frow wide', role: 'group', 'aria-label': f.label }, h('span', null, f.label), input) : h('label', { class: 'frow' }, h('span', null, f.label), input);
  };
  const el = h('form', { class: 'gform', onsubmit: async e => {
    e.preventDefault();
    const v = {};
    for (const [k, { f, input }] of Object.entries(inputs)) {
      if (f.type === 'checks') v[k] = [...input.querySelectorAll('input:checked')].map(x => x.value);
      else { const x = input.value.trim(); if (x !== '') v[k] = x; }
    }
    btn.disabled = true; out.replaceChildren(h('p', { class: 'note' }, 'Asking the lab…'));
    try {
      const r = await submit(v);
      out.replaceChildren(h('p', { class: 'ok' }, typeof o.done === 'function' ? o.done(r) : 'Done.'), notesEl(r && r.warnings, 'warn'), notesEl(r && r.notes));
      if (!(r && r.warnings && r.warnings.length)) for (const { f, input } of Object.values(inputs)) { if (f.type === 'checks') input.querySelectorAll('input').forEach(x => { x.checked = false; }); else if (f.type !== 'select' && f.keep !== true) input.value = f.value || ''; }
    } catch (err) { out.replaceChildren(refusalEl(refusal(err))); }
    btn.disabled = false;
  } }, h('div', { class: 'fhead' }, h('b', null, title), o.sub ? h('span', { class: 'note' }, o.sub) : null), fields.map(row));
  const btn = h('button', { class: 'btn primary sm', type: 'submit' }, o.submit || 'Save');
  el.append(h('div', { class: 'actions' }, btn, o.cancel ? h('button', { class: 'btn sm', type: 'button', onclick: o.cancel }, 'Close') : null), out);
  return el;
}

// the forms a person (or an identity) writes with, on one question
function recordForm(qid, kind, close) {
  const c = Lab.S.config;
  const recs = Lab.recordsOf(qid).filter(r => r.kind !== 'question');
  const rank = r => ({ result: 0, review: 1, attempt: 2, decision: 3 }[r.kind] ?? 4);
  const opts = recs.slice().sort((a, b) => rank(a) - rank(b) || b.seq - a.seq).map(r => [r.id, `${r.id} · ${r.kind} · ${r.title}`.slice(0, 90)]);
  const F = {
    attempt: [{ name: 'phase', label: 'phase', type: 'select', options: ['reported', 'started', 'abandoned'] }],
    result: [{ name: 'outcome', label: 'outcome', type: 'select', options: c.outcomes }],
    review: [{ name: 'target', label: 'reviews', type: 'select', options: opts.length ? opts : [['', 'no record to review yet']] }, { name: 'verdict', label: 'verdict', type: 'select', options: c.verdicts }],
    decision: [{ name: 'action', label: 'action', type: 'select', options: ['resolve', 'reopen'] }, { name: 'basis', label: 'basis', type: 'checks', options: opts }],
  }[kind];
  return form(`File a ${kind} on ${qid}`, [{ name: 'title', label: 'title', required: true }, ...F, { name: 'body', label: 'body (Markdown)', type: 'textarea' }],
    v => Lab.record(kind, qid, v), { submit: 'File it', cancel: close, sub: 'as you; the lab checks it', done: r => `Filed ${r.id}.` });
}
function questionForm(parent, close) {
  return form(parent ? `Add a question under ${parent}` : 'Add a question', [{ name: 'id', label: 'id', placeholder: 'T7', required: true }, { name: 'title', label: 'title', required: true }, { name: 'summary', label: 'summary', type: 'textarea' }],
    v => Lab.question(v.id, Object.assign({ title: v.title, parent: parent || null }, v.summary ? { summary: v.summary } : {})), { submit: 'Add it', cancel: close, done: q => `Added ${q.id}.` });
}
function linkForm(qid, close) {
  return form(`Link ${qid} to another question`, [{ name: 'verb', label: 'verb', value: 'needs', keep: true }, { name: 'target', label: 'target', type: 'select', options: Lab.S.order.filter(k => k !== qid).map(k => [k, `${k} · ${Lab.S.questions[k].title}`.slice(0, 80)]) },
    { name: 'reason', label: 'reason', required: true }, { name: 'source', label: 'source' }],
    v => Lab.link(qid, v.verb, v.target, { reason: v.reason, source: v.source }), { submit: 'Link', cancel: close, done: l => `Linked: ${l.origin} ${l.verb} ${l.target}.` });
}
function directionForm(qid, close) {
  const who = Lab.S.who;
  return form(`Record a direction for ${qid}`, [{ name: 'id', label: 'id', placeholder: 'dir-2026-11-tiles', required: true }, { name: 'person', label: 'who gave it', value: who.label, keep: true }, { name: 'date', label: 'date', placeholder: '2026-11-29' },
    { name: 'quote', label: 'what they said' }, { name: 'title', label: 'or a title' }],
    v => Lab.direction(v.id, Object.assign({}, v, { id: undefined, questions: [qid] })), { submit: 'Record it', cancel: close, sub: 'people only', done: d => `Recorded ${d.id}.` });
}

// ------------------------------------------------------------------ views
const VIEWS = {
  tree: { title: 'Tree', about: 'the questions, curated', mount(el) {
    let mode = 0, text = '', adding = null;
    const f = h('input', { class: 'filter', placeholder: 'filter questions', 'aria-label': 'filter questions', oninput: e => { text = e.target.value; up(); } });
    const s = segc(['All', 'Open', 'Flagged'], i => { mode = i; up(); });
    const lbl = h('span', { class: 'lbl' });
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, f, s.el, lbl), body);
    App.filters = App.filters || {}; App.filters.tree = t => { f.value = t; text = t; up(); };
    function up() {
      const S = Lab.S, c = S.config; const { out } = dfs();
      if (!S.order.length) {
        lbl.textContent = '0 questions';
        if (!adding && S.who.writes) adding = questionForm(null);
        body.replaceChildren(h('div', { class: 'doc padded' }, h('h2', { style: { marginTop: 0 } }, 'This lab has no questions yet'),
          h('p', null, 'Import a backlog from the CLI, or add the first question here. Agents then file their work on it from the CLI or MCP, and it shows here as they do.'),
          h('pre', { class: 'src', style: { whiteSpace: 'pre-wrap' } }, `slop grove ${S.store} lab import-backlog --text "$(cat BACKLOG.md)" --root CW          # dry: what it would write\nslop grove ${S.store} lab import-backlog --text "$(cat BACKLOG.md)" --root CW --apply\nslop grove ${S.store} q add T --title 'A first question'`),
          S.who.writes ? adding : h('p', { class: 'note' }, 'You can read this lab; adding questions needs interact on it.')));
        return;
      }
      const t = text.trim().toLowerCase(); const keep = new Set();
      if (t) for (const [k] of out) { const q = S.questions[k]; if (k.toLowerCase().includes(t) || q.title.toLowerCase().includes(t)) { let p = k; while (p) { keep.add(p); p = S.questions[p]?.parent; } } }
      const rows = out.filter(([k]) => {
        const q = S.questions[k]; if (t && !keep.has(k)) return false;
        if (mode === 1) return q.state !== c.settled && q.state !== 'background' && q.state !== c.group;
        if (mode === 2) return Lab.flags(k).length > 0;
        return true;
      });
      const nrec = {}; for (const r of S.records) if (Lab.current(r) && r.kind !== 'question') nrec[r.question] = (nrec[r.question] || 0) + 1;
      keepFocus(body, () => body.replaceChildren(...rows.map(([k, d]) => {
        const q = S.questions[k]; const fl = Lab.flags(k);
        return h('div', Object.assign({ class: 'trow' + (App.sel.q === k ? ' sel' : '') + (App.hl.has(k) ? ' hl' : ''), style: { paddingLeft: (12 + d * 16) + 'px' }, title: `${k} · ${q.state}`, 'data-key': k },
          pressable(() => App.select(k), `${k} ${q.title}, ${q.state}${fl.length ? ', ' + fl.join(', ') : ''}`, App.sel.q === k ? { 'aria-current': 'true' } : null)),
          stateMark(q.state, { markOf }), h('span', { class: 'qid' }, k), h('span', { class: 'tt' }, q.title), fl.map(flagChip), nrec[k] ? h('span', { class: 'n' }, nrec[k]) : null);
      })));
      if (!rows.length) body.append(h('p', { class: 'empty padded' }, 'No question matches.'));
      const settled = S.order.filter(k => S.questions[k].state === c.settled).length;
      lbl.textContent = `${S.order.length} questions · ${settled} ${c.settled}`;
    }
    return { update: up };
  } },

  question: { title: 'Question', about: 'the selected question, as a page', mount(el) {
    const body = h('div', { class: 'scroll' }); el.append(body);
    let brief = null, briefFor = null, open = null;   // open: { key, el } survives live updates
    const opener = (key, make) => () => { open = open && open.key === key + App.sel.q ? null : { key: key + App.sel.q, el: make(App.sel.q, () => { open = null; up(); }) }; up(); };
    function up() {
      const S = Lab.S, id = App.sel.q;
      if (!id || !S.questions[id]) { body.replaceChildren(h('p', { class: 'empty padded' }, S.order.length ? 'Select a question in the Tree or the Graph, or follow a link in an answer.' : 'No questions yet: the Tree says how to add some.')); return; }
      if (open && !open.key.endsWith(id)) open = null;
      const q = S.questions[id]; const c = S.config; const who = S.who;
      const doc = h('div', { class: 'doc' });
      const path = Lab.path(id);
      doc.append(h('div', { class: 'note' }, path.slice(0, -1).map(k => [qlink(k), ' › ']), h('span', { class: 'qid' }, id)));
      doc.append(h('h1', null, q.title));
      doc.append(h('div', { class: 'qhead' }, h('span', { class: 'st' }, stateMark(q.state, { markOf }), q.state), h('span', { class: 'note' }, c.states[q.state] || ''),
        q.adopted ? h('span', { class: 'note' }, '· adopted ', rlink(q.adopted.decision)) : q.imported_decision ? h('span', { class: 'note' }, '· imported as settled by ', rlink(q.imported_decision.decision), ' (the backlog\'s word, not adopted here)') : null, (q.flags || []).map(flagChip)));
      if (q.summary) doc.append(h('p', { html: GroveUI.inline(q.summary) }));
      for (const f of c.fields || []) if (q[f] != null && q[f] !== '' && !(Array.isArray(q[f]) && !q[f].length)) doc.append(h('h3', null, f), Array.isArray(q[f]) ? h('ul', null, q[f].map(x => h('li', { html: GroveUI.inline(String(x)) }))) : h('p', { html: GroveUI.inline(String(q[f])) }));
      if (q.next) doc.append(h('h3', null, 'Next'), h('p', { html: GroveUI.inline(q.next) }));
      if (S.independent[id]) doc.append(h('p', { class: 'note' }, 'independent review: ', S.independent[id]));
      const acts = h('div', { class: 'actions' },
        h('button', { class: 'btn sm', onclick: async () => {
          if (briefFor === id) { briefFor = null; brief = null; up(); return; }
          briefFor = id; brief = 'Asking the lab…'; up();
          try { brief = await Lab.app.brief(id); } catch (e) { const r = refusal(e); brief = r.message + (r.fix ? '\nfix: ' + r.fix : ''); }
          up();
        } }, briefFor === id ? 'Hide the brief' : 'Brief for an agent'),
        h('button', { class: 'btn sm', onclick: () => App.link('lab:ask?q=' + encodeURIComponent(`What is the state of ${id}, and what should happen next?`)) }, 'Ask the assistant'),
        q.source ? h('span', { class: 'note', style: { alignSelf: 'center' } }, 'source · ', h('code', null, q.source)) : null);
      doc.append(acts);
      if (briefFor === id && brief) doc.append(h('pre', { class: 'src', style: { whiteSpace: 'pre-wrap' } }, brief));
      if (who.writes) {
        doc.append(h('div', { class: 'actions writes' }, h('span', { class: 'note' }, 'write:'),
          ['attempt', 'result', 'review', 'decision'].map(k => h('button', { class: 'btn sm' + (open && open.key === 'rec-' + k + id ? ' on' : ''), 'aria-label': `File ${k === 'attempt' ? 'an' : 'a'} ${k} on ${id}`, onclick: opener('rec-' + k, (qq, close) => recordForm(qq, k, close)) }, '+ ' + k)),
          h('button', { class: 'btn sm', onclick: opener('q', (qq, close) => questionForm(qq, close)) }, 'sub-question'),
          h('button', { class: 'btn sm', onclick: opener('link', (qq, close) => linkForm(qq, close)) }, 'link'),
          who.person ? h('button', { class: 'btn sm', onclick: opener('dir', (qq, close) => directionForm(qq, close)) }, 'direction') : null));
        if (open) doc.append(open.el);
      }
      const ws = S.waiting[id];
      if (ws) doc.append(h('h2', null, 'Waiting for a person'), h('ul', null, ws.map(d => h('li', null, rlink(d.id), ` ${d.action} · `, d.problems.length ? h('span', { class: 'bad' }, 'cannot be adopted: ' + d.problems.join('; ')) : 'a person can adopt it', ' · ', h('a', { href: '#', class: 'lablink', 'data-lab': `lab:adopt?q=${id}&d=${d.id}` }, 'review it')))));
      const kids = Lab.children(id); if (kids.length) doc.append(h('h2', null, 'Questions under it'), h('ul', null, kids.map(k => h('li', null, stateMark(k.state, { markOf }), ' ', qlink(k.id), ' ', k.title, ' · ', h('span', { class: 'dim' }, k.state), ' ', (k.flags || []).map(flagChip)))));
      const ls = Lab.linksOf(id); if (ls.length) doc.append(h('h2', null, 'Relevant work'), h('ul', null, ls.map(l => h('li', null, l.origin === id ? h('b', null, id) : qlink(l.origin), ' ', h('b', null, l.verb), ' ', l.target === id ? h('b', null, id) : qlink(l.target), ' · ', l.reason, l.source ? h('span', { class: 'dim' }, ' (', l.source, ')') : null))));
      const ds = Lab.directionsOf(id); if (ds.length) doc.append(h('h2', null, 'Where the direction came from'), h('ul', null, ds.map(d => h('li', null, h('b', null, d.person), d.date ? ' · ' + d.date : '', d.role ? ' · ' + d.role : '', d.quote ? h('span', null, ' · “', d.quote, '”') : d.title ? ' · ' + d.title : ''))));
      const rs = Lab.recordsOf(id, true).filter(r => r.kind !== 'question');
      if (rs.length) {
        doc.append(h('h2', null, 'Contribution log'));
        doc.append(h('div', { class: 'tablewrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['record', 'when', 'kind', 'title', 'result', 'by'].map(x => h('th', null, x)))),
          h('tbody', null, rs.map(r => h('tr', { class: 'click' + (r.superseded_by || r.withdrawn ? ' dimrow' : r.verdict === 'challenged' ? ' badrow' : ''), onclick: () => { App.select(r.id); } },
            h('td', { class: 'mono' }, h('button', { class: 'linkbtn mono', type: 'button', 'aria-label': `${r.id} ${r.kind}: ${r.title}`, onclick: e => { e.stopPropagation(); App.select(r.id); } }, r.id)), h('td', { class: 'mono' }, Lab.when(r.at)), h('td', null, r.kind), h('td', { class: 't' }, r.title, r.superseded_by ? h('span', { class: 'note' }, ` → ${r.superseded_by}`) : null, r.withdrawn ? h('span', { class: 'note' }, ' (withdrawn)') : null),
            h('td', null, r.outcome || r.verdict || r.action || r.phase || ''), h('td', null, byText(r))))))));
      } else doc.append(h('p', { class: 'note' }, 'No records on it yet.'));
      const ws2 = local.widgets().filter(w => w.anchor === id); if (ws2.length) { doc.append(h('h2', null, 'Widgets about it')); ws2.forEach(w => doc.append(widgetCard(w))); }
      const st = body.scrollTop; body.replaceChildren(doc); body.scrollTop = st;
    }
    return { update: up };
  } },

  graph: { title: 'Graph', about: 'the tree and its links, by depth', mount(el) {
    let links = true, titles = true;
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, tog('Links', v => { links = v; up(); }, true), tog('Titles', v => { titles = v; up(); }, true), h('span', { class: 'lbl' }, 'Columns are depth. Solid lines: parent to child. Dashed: links, by verb.')), body);
    function up() {
      const S = Lab.S; const { kids } = dfs();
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
        const q = S.questions[k], p = pos[k]; if (!p) continue; const fl = Lab.flags(k);
        const cls = 'n' + (q.state === S.config.settled ? ' settled' : '') + (fl.includes('disputed') || fl.includes('fresh-review-needed') ? ' bad' : '') + (App.hl.has(k) ? ' hl' : '') + (App.sel.q === k ? ' sel' : '');
        const gg = svg('g', { class: cls, transform: `translate(${X(p.d)},${Y(p.y)})`, role: 'button', tabindex: '0', 'aria-label': `${k} ${q.title}, ${q.state}`, 'data-key': k });
        gg.addEventListener('click', () => App.select(k));
        gg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); App.select(k); } });
        gg.append(svg('rect', { width: nw, height: 22, rx: 4 }), svg('title', null, `${k} · ${q.title} · ${q.state}`));
        const m = markOf(q.state);
        gg.append(svg('rect', { x: 7, y: 6.5, width: 9, height: 9, rx: 2, style: `fill:${m === 'filled' ? 'var(--ink)' : m === 'live' ? 'var(--live-wash)' : 'var(--bg)'};stroke:${m === 'live' ? 'var(--live)' : 'var(--ink-2)'}${m === 'dotted' ? ';stroke-dasharray:1.5 1.5' : ''}` }));
        if (m === 'half') gg.append(svg('rect', { x: 7, y: 6.5, width: 4.5, height: 9, style: 'fill:var(--ink)' }));
        gg.append(svg('text', { class: 'id', x: 22, y: 15 }, k));
        if (titles) { const max = Math.floor((nw - 30 - k.length * 6.3) / 5.9); const t = q.title.length > max ? q.title.slice(0, Math.max(0, max - 1)) + '…' : q.title; gg.append(svg('text', { x: 28 + k.length * 6.3, y: 15 }, t)); }
        g.append(gg);
      }
      const st = [body.scrollTop, body.scrollLeft]; keepFocus(body, () => body.replaceChildren(g)); [body.scrollTop, body.scrollLeft] = st;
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
      const rs = Lab.S.records.filter(r => (kind === 0 || r.kind === kinds[kind]) && (!text || (r.id + ' ' + r.title + ' ' + r.question + ' ' + byText(r)).toLowerCase().includes(text))).slice().reverse();
      lbl.textContent = `${rs.length} shown · newest first · never edited, only superseded`;
      const rows = [];
      for (const r of rs) {
        const pick = () => { App.sel.rec = App.sel.rec === r.id ? null : r.id; saveSel(); up(); };
        rows.push(h('tr', { class: 'click' + (App.sel.rec === r.id ? ' sel' : '') + (r.superseded_by || r.withdrawn ? ' dimrow' : r.verdict === 'challenged' ? ' badrow' : ''), onclick: pick },
          h('td', { class: 'mono' }, h('button', { class: 'linkbtn mono', type: 'button', 'data-key': r.id, 'aria-expanded': App.sel.rec === r.id ? 'true' : 'false', 'aria-label': `${r.id} ${r.kind} on ${r.question}: ${r.title}`, onclick: e => { e.stopPropagation(); pick(); } }, r.id)), h('td', { class: 'mono' }, Lab.when(r.at)), h('td', null, r.kind), h('td', null, h('span', { class: 'qid' }, r.question)), h('td', { class: 't' }, r.title), h('td', null, r.outcome || r.verdict || r.action || r.phase || ''), h('td', null, byText(r))));
        if (App.sel.rec === r.id) rows.push(h('tr', null, h('td', { colspan: 7, style: { padding: 0 } }, recordDetail(r))));
      }
      const st = body.scrollTop;
      keepFocus(body, () => body.replaceChildren(rs.length ? h('div', { class: 'pad' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['id', 'when', 'kind', 'question', 'title', 'result', 'by'].map(x => h('th', null, x)))), h('tbody', null, rows))) : h('p', { class: 'empty padded' }, 'No records match. Agents file them from the CLI (slop grove <lab> rec add …) or MCP; you file them from a question\'s page.')));
      body.scrollTop = st;
    }
    App.filters = App.filters || {}; App.filters.records = t => { f.value = t; text = t.toLowerCase(); up(); };
    return { update: up };
  } },

  review: { title: 'Review', about: 'what waits for a person', mount(el) {
    const body = h('div', { class: 'scroll' });
    const lbl = h('span', { class: 'lbl' });
    el.append(h('div', { class: 'toolbar' }, lbl), body);
    const results = {};     // decision id → the last refusal or answer, kept across live updates
    async function adopt(q, d) {
      results[d] = { pending: true }; App.pendingAdopt = null; up();
      try { const n = await Lab.adopt(q, d); results[d] = { ok: `Adopted ${d}: ${q} is ${n.state}.` }; App.toast(`Adopted ${d} · ${q} is ${n.state}`); }
      catch (e) { results[d] = { err: refusal(e) }; }
      up();
    }
    function up() {
      const S = Lab.S, who = S.who; const items = [];
      lbl.textContent = who.adoptable ? 'Decisions wait here until you adopt one. A resolve needs a result and a supporting review by an independent contributor.' : `You cannot adopt here: ${who.adopt.replace(/^no: /, '')}`;
      for (const k of S.order) {
        const fl = Lab.flags(k), q = S.questions[k];
        for (const w of S.waiting[k] || []) {
          const d = S.byId[w.id]; if (!d) continue;
          const basis = (d.basis || []).map(b => S.byId[b]).filter(Boolean);
          const res = results[d.id], asking = App.pendingAdopt && App.pendingAdopt.d === d.id && !w.problems.length;
          items.push(h('div', { class: 'qitem live' + (asking ? ' asking' : '') }, h('h3', null, h('span', { class: 'chip ink' }, 'decision'), qlink(k), ' ', d.title),
            h('div', { class: 'note' }, `${d.id} · ${d.action} · by ${byText(d)} · ${Lab.when(d.at)}`),
            h('ul', { class: 'wlist' }, basis.map(b => h('li', null, rlink(b.id), ` ${b.kind}${b.outcome ? ' (' + b.outcome + ')' : b.verdict ? ' (' + b.verdict + ' ' + b.target + ')' : ''} · ${b.title} · by ${byText(b)}${Lab.current(b) ? '' : ' · not current'}`))),
            w.problems.length ? h('div', Object.assign({ class: 'ok-line bad' }, App.pendingAdopt && App.pendingAdopt.d === d.id ? { tabindex: '-1', 'data-focus': 'confirm' } : {}), 'Adopting will be refused: ' + w.problems.join('; ')) : d.action === 'resolve' ? h('div', { class: 'ok-line' }, 'A current result and an independent supporting review: a person can adopt it.') : null,
            // a decision adopting would refuse offers no Adopt (round g-3
            // G3-2); each control names its decision and question
            asking ? h('div', { class: 'confirm' }, h('p', { tabindex: '-1', 'data-focus': 'confirm' }, h('b', null, `Adopt ${d.id} on ${k}?`), ` “${d.title}”: ${k} becomes ${d.action === 'resolve' ? S.config.settled : S.config.reopened}. This is yours to decide: check the basis above.`),
              h('div', { class: 'actions' }, h('button', { class: 'btn primary sm', onclick: () => adopt(k, d.id) }, `Yes, adopt ${d.id} on ${k}`), h('button', { class: 'btn sm', 'aria-label': `Cancel adopting ${d.id}`, onclick: () => { App.pendingAdopt = null; up(); } }, 'Cancel')))
              : who.person ? h('div', { class: 'actions' }, w.problems.length ? null : h('button', { class: 'btn primary sm', disabled: res && res.pending ? true : null, onclick: () => { App.pendingAdopt = { q: k, d: d.id }; up(); } }, `Adopt ${d.id} (${k})…`), h('button', { class: 'btn sm', 'aria-label': `Open ${k}`, onclick: () => App.select(k, { focus: true }) }, 'Open the question')) : null,
            res && res.err ? refusalEl(res.err) : res && res.ok ? h('p', { class: 'ok' }, res.ok) : null));
        }
        if (fl.includes('disputed')) {
          const ch = Lab.recordsOf(k).filter(r => r.kind === 'review' && r.verdict === 'challenged');
          items.push(h('div', { class: 'qitem bad' }, h('h3', null, h('span', { class: 'chip bad' }, 'disputed'), qlink(k), ' ', q.title), ch.map(c => h('div', { class: 'note' }, rlink(c.id), ` challenges ${c.target}: ${c.title}`))));
        }
        if (fl.includes('fresh-review-needed')) items.push(h('div', { class: 'qitem bad' }, h('h3', null, h('span', { class: 'chip bad' }, 'fresh review'), qlink(k), ' ', q.title), h('div', { class: 'note' }, 'Evidence behind the adopted decision was corrected or withdrawn since it was adopted.')));
      }
      // an adopt link for a decision that no longer waits (adopted meanwhile, or never a decision)
      if (App.pendingAdopt && !(S.waiting[App.pendingAdopt.q] || []).some(w => w.id === App.pendingAdopt.d)) {
        const d = S.byId[App.pendingAdopt.d];
        items.unshift(h('div', { class: 'qitem bad' }, h('h3', null, 'Nothing to adopt'), h('p', { class: 'note' }, d ? `${App.pendingAdopt.d} is not a decision waiting on ${App.pendingAdopt.q}.` : `There is no record ${App.pendingAdopt.d}.`), h('div', { class: 'actions' }, h('button', { class: 'btn sm', onclick: () => { App.pendingAdopt = null; up(); } }, 'OK'))));
      }
      const st = body.scrollTop;
      const hadFocus = body.contains(document.activeElement);
      body.replaceChildren(...(items.length ? items : [h('p', { class: 'empty padded' }, 'Nothing waits for you. Decisions appear here when an agent, a coordinator or you file one.')]));
      body.scrollTop = st;
      // keyboard users land in the confirmation, or back on the panel's
      // first control after it closes (round g-3 G3-1)
      const ask = body.querySelector('[data-focus="confirm"]');
      if (ask) ask.focus();
      else if (hadFocus) { const first = body.querySelector('button, a[href]'); if (first) first.focus(); }
    }
    return { update: up };
  } },

  events: { title: 'Events', about: 'who did what, when (from the records)', mount(el) {
    const types = ['All', 'record', 'correct', 'withdraw', 'question', 'link', 'direction', 'adopt']; let type = 0, text = '';
    const f = h('input', { class: 'filter', placeholder: 'filter events', oninput: e => { text = e.target.value.toLowerCase(); up(); } });
    const s = segc(types, i => { type = i; up(); }); const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, f, s.el, h('span', { class: 'lbl' }, 'read from the records, links, directions and adoptions')), body);
    function up() {
      const es = Lab.S.events.filter(e => (type === 0 || e.type === types[type]) && (!text || ((e.by || '') + ' ' + e.text).toLowerCase().includes(text))).slice(-500).reverse();
      body.replaceChildren(...es.map(e => h('div', { class: 'evrow' }, h('span', { class: 't' }, Lab.when(e.at)), e.assistant ? h('span', { title: 'the assistant in the lab\'s page, for this person' }, whoEl(e.by), ' ', h('span', { class: 'chip' }, 'assistant')) : whoEl(e.by), h('span', { class: 'k' }, e.type),
        h('span', { class: 'x' }, e.ref && Lab.S.byId[e.ref] ? h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:record?id=' + e.ref }, e.text) : e.question ? h('a', { href: '#', class: 'lablink', 'data-lab': 'lab:select?id=' + e.question }, e.text) : e.text))));
      if (!es.length) body.append(h('p', { class: 'empty padded' }, 'No events yet.'));
    }
    return { update: up };
  } },

  people: { title: 'People', about: 'who works in this lab, as the records say', mount(el) {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, h('span', { class: 'lbl' }, 'Contributors as their records name them; an identity is a delegate with Grove claims (role, questions, the model it discloses).')), body);
    function up() {
      const S = Lab.S, w = S.who;
      const you = h('div', { class: 'doc' }, h('h3', { style: { marginTop: 0 } }, 'You'),
        h('p', null, h('b', null, w.label || w.id), ` · ${w.kind}${w.role && w.role !== w.kind ? ' (' + w.role + ')' : ''} · ${w.level || 'no level'} on ${S.store}${w.session ? ' · in the page' : ''}`),
        h('p', { class: 'note' }, w.writes ? 'You can file records, add questions and link them here.' : 'You can read this lab.', ' Adopt: ', w.adopt));
      const cs = S.contributors.slice().sort((a, b) => b.records - a.records);
      body.replaceChildren(you, cs.length ? h('div', { class: 'pad people-table' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['who', 'kind', 'roles', 'discloses', 'records', 'questions', 'last'].map(x => h('th', null, x)))),
        h('tbody', null, cs.map(c => h('tr', null, h('td', null, h('b', null, c.label), c.label !== c.id ? h('div', { class: 'mono dim' }, c.id) : null, c.parent ? h('div', { class: 'note' }, 'minted by ', c.parent) : null),
          h('td', null, c.kind), h('td', null, c.roles.join(', ')), h('td', null, c.model || (c.kind === 'identity' ? '—' : ''), c.assisted ? h('div', { class: 'note' }, `${c.assisted} with the page's assistant`) : null),
          h('td', { class: 'num' }, c.records, h('div', { class: 'note' }, Object.entries(c.kinds).map(([k, n]) => `${n} ${k}`).join(', '))),
          h('td', null, c.questions.slice(0, 8).map((q, i) => [i ? ', ' : '', qlink(q)]), c.questions.length > 8 ? ` … ${c.questions.length - 8} more` : ''), h('td', { class: 'mono' }, Lab.when(c.last))))))) : h('p', { class: 'empty padded' }, 'No records yet, so no contributors.'),
        h('p', { class: 'note padded' }, 'Pair an agent (in the header) gives an agent its own delegate on this lab with a role; slop delegate ls lists every delegate you made.'));
    }
    return { update: up };
  } },

  runs: { title: 'Runs', about: 'agent sessions, one per cell (not built yet)', mount(el) {
    el.append(h('div', { class: 'scroll' }, h('div', { class: 'doc padded' }, h('h2', { style: { marginTop: 0 } }, 'Runs are not built yet'),
      h('p', null, 'Runs (layer 2 of Grove) will list the agent sessions working on the lab\'s questions, with their briefs, progress and what they filed, read from the store. Until they exist, agents file attempts and results directly; the Records and Events views show them as they arrive.'),
      h('p', { class: 'note' }, 'The prototype\'s simulated runs are gone: nothing in this view was ever real.'))));
    return { update() {}, once: true, always: true };
  } },

  matrices: { title: 'Matrices', about: 'one brief, many configurations (not built yet)', mount(el) {
    el.append(h('div', { class: 'scroll' }, h('div', { class: 'doc padded' }, h('h2', { style: { marginTop: 0 } }, 'Matrices are not built yet'),
      h('p', null, 'A matrix (layer 3 of Grove) will give one brief to several agent configurations, judge them blind and rank them. It needs runs first. Until then, a coordinator can brief several identities on one question by hand (slop help grove: coordinators) and the Review view shows what they decide.'))));
    return { update() {}, once: true, always: true };
  } },

  widgets: { title: 'Widgets', about: 'pinned in this browser', mount(el) {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, h('span', { class: 'lbl' }, 'Widgets the assistant or you pinned (wb.pin), kept in this browser for this lab. Others do not see them.')), body);
    function up() {
      const ws = local.widgets();
      body.replaceChildren(ws.length ? h('div', { class: 'wgrid' }, ws.slice().reverse().map(widgetCard)) : h('p', { class: 'empty padded' }, 'No widgets pinned. Ask the assistant to pin a chart.'));
    }
    return { update: up };
  } },

  notes: { title: 'Notes', about: 'yours, in this browser', mount(el) {
    let edit = false; const s = segc(['Read', 'Edit'], i => { edit = i === 1; up(true); }); const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'toolbar' }, s.el, h('span', { class: 'lbl' }, 'Your notes on this lab, kept in this browser; the assistant reads them with wb.notes().')), body);
    function up(force) {
      if (edit) { if (!force && body.querySelector('textarea')) return; const ta = h('textarea', { style: { width: '100%', height: '100%', border: 0, padding: '14px 18px', font: '400 12px/1.6 var(--code)', background: 'var(--code-bg)', outline: 'none', resize: 'none' } }); ta.value = local.notes(); ta.oninput = () => local.setNotes(ta.value); body.replaceChildren(ta); return; }
      body.replaceChildren(h('div', { class: 'doc', html: md(local.notes() || '_No notes._', { toc: true, prefix: 'n-' }) }));
    }
    return { update: up };
  } },

  reference: { title: 'Reference', about: 'the library, one page', mount(el) {
    const body = h('div', { class: 'scroll' }); el.append(body);
    body.append(h('div', { class: 'doc', html: md(window.GROVE_REFERENCE || '', { toc: true, prefix: 'ref-' }) }));
    return { update() {}, once: true, always: true };
  } },

  agent: { title: 'Assistant', about: 'an agent with an eval tool, acting for you', mount(el) { const v = window.GroveAgent.mount(el); v.always = true; return v; } },
};
App.VIEWS = VIEWS;
// what widgets see: the lab now, read only
const ctx = () => ({ lab: { node: k => { const q = Lab.S.questions[k]; if (!q) throw new GroveError('no question ' + k); return Object.assign({}, q, { children: () => Lab.children(k) }); } }, markOf });
function widgetCard(w) {
  let inner; try { inner = renderWidget(w.ir, ctx()); } catch (e) { inner = h('div', { class: 'fail' }, e.message); }
  return h('section', { class: 'wcard' }, h('header', null, h('b', null, w.title), h('span', { class: 'sub' }, `${w.id} · by ${w.by}${w.anchor ? ' · about ' : ''}`, w.anchor ? qlink(w.anchor) : null), h('span', { class: 'sp' }), h('button', { class: 'linkbtn', title: 'Unpin this widget', onclick: () => { App.wb().unpin(w.id); refresh(); } }, 'unpin')), h('div', { class: 'wbody' }, inner));
}
function recordDetail(r) {
  const kv = h('dl', { class: 'kv' });
  const add = (k, v) => { if (v == null || v === '' || (Array.isArray(v) && !v.length)) return; kv.append(h('dt', null, k), h('dd', null, v)); };
  add('kind', r.kind); add('question', qlink(r.question)); add('when', Lab.when(r.at)); add('by', (r.by || []).map(b => `${b.label || b.id}${b.label && b.label !== b.id ? ' (' + b.id + ')' : ''}${b.roles?.length ? ' · ' + b.roles.join(', ') : ''}`).join('; '));
  add('via', r.via ? h('code', null, r.via) : null);
  add('outcome', r.outcome); add('phase', r.phase); add('verdict', r.verdict);
  if (r.target) add('target', rlink(r.target));
  add('action', r.action); if (r.basis) add('basis', r.basis.map((b, i) => [i ? ', ' : '', rlink(b)]));
  add('source', r.source ? h('code', null, r.source) : null); add('revision', r.revision ? h('code', null, r.revision) : null); add('ai use', r.ai_use);
  if (r.tools && r.tools.length) add('tools', h('div', null, r.tools.map(t => h('div', null, h('b', null, [t.provider, t.name].filter(Boolean).join(' · ')), t.client ? ` · ${t.client}` : '', t.effort && t.effort !== 'default' ? ` · ${t.effort}` : ''))));
  if (r.metrics) add('metrics', Object.entries(r.metrics).map(([k, v]) => `${k} ${v}`).join(' · '));
  if (r.claims) add('claims', Array.isArray(r.claims) ? r.claims.join(' · ') : Object.entries(r.claims).map(([k, v]) => `${k} ${v}`).join(' · '));
  if (r.imported) add('imported', 'from the backlog');
  if (r.supersedes) add('supersedes', rlink(r.supersedes));
  if (r.superseded_by) add('superseded by', rlink(r.superseded_by));
  if (r.withdrawn) add('withdrawn', r.withdrawn);
  return h('div', { class: 'detail' }, kv, r.body ? h('div', { class: 'doc-inline', html: md(r.body) }) : null);
}

// ------------------------------------------------------------------ layouts and the dock
const T = (views, size) => ({ t: 'tile', views, active: views[0], size });
const SPLIT = (dir, kids) => ({ t: 'split', dir, kids });
const ALL = Object.keys(VIEWS);
const LAYOUTS = {
  'Tree, page and agent': () => SPLIT('row', [T(['tree', 'graph'], .23), T(['question', 'records', 'events', 'people', 'widgets', 'notes', 'runs', 'matrices'], .44), T(['agent', 'review', 'reference'], .33)]),
  'Review first': () => SPLIT('row', [T(['review', 'tree'], .3), T(['question', 'records', 'events'], .4), T(['agent', 'people', 'reference'], .3)]),
  'Graph first': () => SPLIT('row', [T(['graph', 'tree'], .58), SPLIT('col', [T(['question', 'records', 'notes'], .55), T(['agent', 'review', 'events', 'people'], .45)])]),
  'Reading': () => SPLIT('row', [T(['tree'], .22), T(['question', 'notes', 'reference', 'records'], .46), T(['agent', 'widgets', 'review'], .32)]),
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
// badgeWords: a tab's count in words, its description (G3-4: "Review 2"
// was the tab's name, and three controls were called Review)
function badgeWords(v) {
  const S = GroveLab.S; if (!S) return null;
  if (v === 'review') { const n = waitingCount(); return n ? `${n} need your attention` : null; }
  if (v === 'widgets') { const n = local.widgets().length; return n ? `${n} pinned` : null; }
  return null;
}
function badge(v) {
  const S = GroveLab.S; if (!S) return null;
  if (v === 'review') { const n = waitingCount(); return n ? h('span', { class: 'count bad' }, n) : null; }
  if (v === 'widgets') { const n = local.widgets().length; return n ? h('span', { class: 'count' }, n) : null; }
  return null;
}
function drawStrip(t) {
  const grip = h('button', { class: 'grip', title: 'Drag to move this tile: onto another tile’s middle to merge, onto an edge to split', 'aria-label': 'Move this tile' });
  grip.addEventListener('pointerdown', e => startDrag(e, { tile: t }, t.views.map(v => VIEWS[v].title).join(' · ') || 'Empty tile'));
  const tabs = h('div', { class: 'dtabs', role: 'tablist' }, t.views.map(v => h('div', { class: 'dtab' + (t.active === v ? ' on' : ''), onpointerdown: e => { if (e.pointerType !== 'touch' && !e.target.closest('.x')) startDrag(e, { view: v }, VIEWS[v].title); } },
    h('button', { class: 'lbl', role: 'tab', 'aria-selected': t.active === v ? 'true' : 'false', 'aria-label': VIEWS[v].title, 'aria-description': badgeWords(v) || null, title: VIEWS[v].about, onclick: () => { t.active = v; drawStrip(t); showActive(t); saveLayout(); } }, VIEWS[v].title, badge(v)),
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
  if (!VIEWS[view]) throw new GroveError(`no view '${view}'${near(view, ALL) ? `; did you mean '${near(view, ALL)}'?` : ''}`, 'views: ' + ALL.join(', '), 'LookupError');
  if (App.layout.narrow) throw new GroveError('the screen is narrow, so every view shares one tile', 'wb.show(view) brings one forward');
  const sides = ['center', 'left', 'right', 'top', 'bottom'];
  if (o.edge) { if (!sides.slice(1).includes(o.edge)) throw new GroveError(`edge is one of left, right, top, bottom`); if (!App.tiles().some(t => t.views.includes(view))) App.focus(view); dockDrop({ view }, { root: o.edge }); return App.visible(); }
  const side = o.side || 'center'; if (!sides.includes(side)) throw new GroveError(`side is one of ${sides.join(', ')}`);
  if (!o.to) throw new GroveError('say where: { to: view, side } or { edge }', "wb.dock('graph', { to: 'question', side: 'right' })");
  const tile = App.tiles().find(t => t.views.includes(o.to)); if (!tile) throw new GroveError(`view '${o.to}' is not open`, 'wb.show(view) opens it first');
  if (!App.tiles().some(t => t.views.includes(view))) App.focus(view);
  dockDrop({ view }, side === 'center' ? { tile, zone: 'center' } : { tile, zone: side });
  return App.visible();
};
function showActive(t) {
  if (!t.active) { t.body.replaceChildren(h('div', { class: 'picker' }, h('p', { class: 'empty' }, 'An empty tile. Open a view:'), h('div', { class: 'pgrid' }, ALL.map(v => h('button', { onclick: () => { removeEverywhere(v); t.views.push(v); t.active = v; renderDock(); saveLayout(); } }, h('b', null, VIEWS[v].title), h('small', null, VIEWS[v].about)))))); return; }
  let c = App.cache[t.active];
  if (!c) { const el = h('div', { class: 'view' }); c = App.cache[t.active] = { el, inst: VIEWS[t.active].mount(el) }; }
  if (c.el.parentNode !== t.body) t.body.replaceChildren(c.el);
  if (GroveLab.S || c.inst.always) try { c.inst.update(); } catch (e) { console.error(e); }
}
App.visible = () => App.tiles().map(t => t.active).filter(Boolean);
App.focus = v => {
  if (!VIEWS[v]) throw new GroveError(`no view '${v}'${near(v, ALL) ? `; did you mean '${near(v, ALL)}'?` : ''}`, 'views: ' + ALL.join(', '), 'LookupError');
  let t = App.tiles().find(x => x.views.includes(v));
  if (!t) { const ts = App.tiles(); t = ts.find(x => x.views.includes('question')) || ts.sort((a, b) => b.views.length - a.views.length)[0]; t.views.push(v); }
  t.active = v; drawStrip(t); showActive(t); saveLayout(); return v;
};
// focusBeside shows view v without hiding the assistant (round g-5 G5-1:
// the assistant's wb.show('review') replaced its own tile, its answer and
// the adopt link in it): when v would open in the tile the assistant is
// showing, v moves to another tile. On a narrow screen there is one tile.
App.focusBeside = v => {
  const keep = App.tiles().find(t => t.active === 'agent');
  const t = App.tiles().find(x => x.views.includes(v));
  if (keep && v !== 'agent' && !App.layout.narrow && (!t || t === keep)) {
    const others = App.tiles().filter(x => x !== keep);
    if (others.length) {
      const dest = others.find(x => x.views.includes('question')) || others.slice().sort((a, b) => b.views.length - a.views.length)[0];
      removeEverywhere(v); dest.views.push(v); drawStrip(keep);
    }
  }
  return App.focus(v);
};
function saveLayout() { if (App.layout.narrow) return; store.set('layout', { name: App.layoutName, tree: strip(App.layout) }); }
const strip = n => n.t === 'tile' ? { t: 'tile', views: n.views, active: n.active, size: n.size } : { t: 'split', dir: n.dir, size: n.size, kids: n.kids.map(strip) };
App.setLayout = (nameOrTree, quiet) => {
  if (typeof nameOrTree === 'string') { if (!LAYOUTS[nameOrTree]) throw new GroveError(`no layout '${nameOrTree}'`, 'layouts: ' + Object.keys(LAYOUTS).join(', '), 'LookupError'); App.layout = LAYOUTS[nameOrTree](); App.layoutName = nameOrTree; }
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
  const r = walk(n); if (!r) throw new GroveError('that layout has no known views', 'views: ' + ALL.join(', '));
  return r;
}


// ------------------------------------------------------------------ selection, highlight, links (per viewer)
function saveSel() { if (Lab.S) store.set(labKey('sel'), { q: App.sel.q, rec: App.sel.rec }); }
App.select = (id, o = {}) => {
  const S = Lab.S;
  if (S.questions[id]) { App.sel.q = id; saveSel(); refresh(); setTimeout(() => { try { App.graphReveal?.(); } catch {} }, 60); if (o.focus) App.focus('question'); return { question: id, title: S.questions[id].title }; }
  const r = S.byId[id];
  if (r) { App.sel.rec = id; App.sel.q = r.question; saveSel(); refresh(); if (o.focus !== false) App.focus('records'); return { record: id, question: r.question }; }
  throw new GroveError(`nothing called '${id}'${near(id, S.order) ? `; did you mean '${near(id, S.order)}'?` : ''}`, 'select takes a question id or a record (r0012)', 'LookupError');
};
// askAdopt opens Review with decision d on question q asking to be adopted.
// Review may not be mounted yet (round g-4 G4-1: a lab:adopt link did
// nothing when Review had never been shown): the request is kept in
// App.pendingAdopt, and focusing Review mounts it and shows it.
App.askAdopt = (q, d) => { App.pendingAdopt = { q, d }; App.select(q, { focus: false }); App.focusBeside('review'); };
// link follows a lab: link. from: 'agent' when the assistant follows one itself: it cannot adopt.
App.link = (href, from) => {
  let u; try { u = new URL(String(href).replace(/^lab:/, 'lab://x/')); } catch { App.toast('unknown lab link ' + href, true); return; }
  const a = u.pathname.replace(/^\//, ''); const p = Object.fromEntries(u.searchParams);
  try {
    switch (a) {
      case 'select': case 'node': App.select(p.id, { focus: true }); break;
      case 'record': App.select(p.id); break;
      case 'show': case 'tile': App.focus(p.view); break;
      case 'layout': App.setLayout(p.name); break;
      case 'adopt':
        if (from === 'agent') throw new GroveError('adopting is the person\'s: the assistant cannot follow an adopt link', `put [adopt ${p.d}](lab:adopt?q=${p.q}&d=${p.d}) in your answer; the page asks the person`);
        App.askAdopt(p.q, p.d); break;    // the person confirms in the Review view: a link's text can say anything
      case 'ask': window.GroveAgent.prefill(p.q || ''); App.focus('agent'); break;
      case 'highlight': App.wb().highlight((p.ids || '').split(',').filter(Boolean)); break;
      default: throw new GroveError('unknown lab link ' + href, 'links: select, record, show, layout, highlight, ask, adopt');
    }
  } catch (e) { if (from === 'agent') throw e; App.toast(e.message, true); }
};
document.addEventListener('click', e => {
  const a = e.target.closest('[data-lab]'); if (a) { e.preventDefault(); App.link(a.getAttribute('data-lab')); return; }
  const j = e.target.closest('[data-jump]'); if (j) { e.preventDefault(); const t = document.getElementById(j.getAttribute('data-jump')); if (t) t.scrollIntoView({ block: 'start' }); }
});

// ------------------------------------------------------------------ the workbench API (wb), for the assistant
// o.readOnly: the writing calls throw; o.agent: the assistant's (lab: links cannot adopt). The assistant reaches
// it only through its sandbox's bridge (bridge.js), which allows the methods it lists.
App.wb = (o = {}) => {
  const off = name => () => { throw new GroveError(`read-only mode: wb.${name}() is off`); };
  const who = o.agent ? 'assistant' : 'you';
  const W = {
    state: () => ({ lab: Lab.S && Lab.S.store, rev: Lab.S && Lab.S.rev, layout: App.layoutName, visible: App.visible(), selection: Object.fromEntries(Object.entries(App.sel).filter(([, v]) => v)), highlight: [...App.hl] }),
    views: () => ALL.map(v => ({ id: v, title: VIEWS[v].title, about: VIEWS[v].about, visible: App.visible().includes(v) })),
    show: v => o.agent ? App.focusBeside(v) : App.focus(v),
    select: id => App.select(id, { focus: false }),
    layout: x => App.setLayout(x),
    dock: (view, d) => App.dock(view, d),
    layouts: () => Object.keys(LAYOUTS),
    highlight: (ids = [], note) => { ids = [].concat(ids); for (const k of ids) if (!Lab.S.questions[k]) throw new GroveError(`no question '${k}'`); App.hl = new Set(ids); App.hlNote = note || ''; refresh(); return ids.length ? `highlighted ${ids.length}` : 'cleared'; },
    filter: (view, text) => { if (!App.filters?.[view]) throw new GroveError(`view '${view}' has no filter`, 'filters: ' + Object.keys(App.filters || {}).join(', ')); o.agent ? App.focusBeside(view) : App.focus(view); App.filters[view](String(text || '')); return 'ok'; },
    pin: (widget, p = {}) => {
      const ir = ui.ir(widget); if (!ir || !ir.t) throw new GroveError('pin takes a widget', "wb.pin(ui.card('Title').body(ui.bars(rows)), { title, anchor })");
      const live = x => !!x && (x.t === 'live' || (x.body || []).some(live));
      if (live(ir)) throw new GroveError('live widgets are off: a live widget would run code in every viewer\'s page', 'compute the rows now and pin a static widget');
      if (p.anchor && !Lab.S.questions[p.anchor]) throw new GroveError(`no question '${p.anchor}' to anchor to`);
      renderWidget(ir, ctx());
      const ws = local.widgets();
      const id = 'w' + (ws.reduce((m, w) => Math.max(m, +w.id.slice(1)), 0) + 1);
      ws.push({ id, title: p.title || ir.title || 'Widget', anchor: p.anchor || null, by: who, at: Date.now(), ir });
      local.setWidgets(ws); refresh();
      return id;
    },
    unpin: id => { const ws = local.widgets(); const i = ws.findIndex(w => w.id === id); if (i < 0) throw new GroveError(`no widget '${id}'`); ws.splice(i, 1); local.setWidgets(ws); refresh(); return id; },
    widgets: () => local.widgets().map(w => ({ id: w.id, title: w.title, anchor: w.anchor, by: w.by, type: w.ir.t })),
    toast: t => { App.toast(String(t)); return 'shown'; },
    notes: () => local.notes(),
    setNotes: m => { local.setNotes(String(m)); refresh(); return String(m).length; },
    appendNotes: m => { const t = (local.notes() ? local.notes() + '\n\n' : '') + String(m); local.setNotes(t); refresh(); return t.length; },
    link: href => { App.link(href, o.agent ? 'agent' : undefined); return 'followed'; },
  };
  if (o.readOnly) for (const k of ['pin', 'unpin', 'setNotes', 'appendNotes']) W[k] = off(k);
  return W;
};

// ------------------------------------------------------------------ header
let H = {};
function header() {
  const bar = document.querySelector('.bar');
  const title = h('div', { class: 'labtitle' });
  const pills = h('div', { class: 'pills' });
  const you = h('div', { class: 'you' });
  const lay = h('button', { class: 'ibtn', title: 'Layouts', onclick: e => { e.stopPropagation(); openMenu(lay, layoutMenu(), true); } }, '▦');
  bar.replaceChildren(h('div', { class: 'brand' }, 'Grove', h('i', null, 'research workbench')), title, h('span', { class: 'sp' }), pills, you, h('div', { class: 'rel' }, lay));
  H = { title, pills, you };
}
function updateHeader() {
  const S = Lab.S;
  const banner = document.querySelector('.banner');
  if (Lab.error) { banner.hidden = false; banner.replaceChildren(refusalEl(Lab.error)); } else banner.hidden = true;
  if (!S) { H.title.replaceChildren(h('span', { class: 'ptitle' }, Lab.error ? 'No lab' : 'Opening the lab…')); return; }
  H.title.replaceChildren(h('span', { class: 'ptitle' }, S.config.title || S.store), h('span', { class: 'pcode', title: 'the store and its revision: the page follows it live' }, `${S.store} · rev ${S.rev}`));
  const settled = S.order.filter(k => S.questions[k].state === S.config.settled).length;
  const waiting = waitingCount();
  H.pills.replaceChildren(
    h('button', { class: 'pill', title: 'Questions; settled ones have an adopted decision, or one imported from the backlog', onclick: () => App.focus('tree') }, h('b', null, S.order.length), h('span', null, `questions · ${settled} ${S.config.settled}`)),
    h('button', { class: 'pill' + (waiting ? ' bad' : ''), title: 'Questions with a waiting decision, a dispute or a review to renew: Review lists them', 'aria-label': `${waiting} need your attention`, onclick: () => App.focus('review') }, h('b', null, waiting), h('span', null, 'need your attention')));
  const w = S.who;
  H.you.replaceChildren(h('button', { class: 'pill', title: `adopt: ${w.adopt}`, onclick: () => App.focus('people') }, h('b', null, w.label || w.id), h('span', null, w.level || 'guest'), w.adoptable ? h('span', { class: 'chip ink' }, 'can adopt') : w.writes ? null : h('span', { class: 'chip' }, 'read only')));
}
function layoutMenu() { return [h('div', { class: 'grp' }, 'Layouts'), ...Object.keys(LAYOUTS).map(n => h('button', { class: 'plain' + (App.layoutName === n ? ' on' : ''), onclick: () => App.setLayout(n) }, h('span', { class: 't' }, n))), h('div', { class: 'note' }, 'Drag a tab, or a tile by its ⠿ grip, onto another tile: its middle merges, an edge splits; the dock’s edges put it beside everything. Drag a gutter to resize; + opens a view. The layout is kept in this browser.')]; }
let openM = null;
function openMenu(anchor, items, right) {
  closeMenu(); const m = h('div', { class: 'menu' + (right ? ' right' : '') }, items); anchor.parentNode.style.position = 'relative'; anchor.parentNode.append(m); openM = m;
  m.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(closeMenu, 0); });
}
function closeMenu() { if (openM) { openM.remove(); openM = null; } }
document.addEventListener('click', e => { if (openM && !openM.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

// ------------------------------------------------------------------ refresh
let rq = false;
function refresh() {
  if (rq) return; rq = true;
  requestAnimationFrame(() => {
    rq = false; updateHeader();
    for (const t of App.tiles()) { drawStrip(t); const c = t.active && App.cache[t.active]; if (c && !c.inst.once && (Lab.S || c.inst.always)) try { c.inst.update(); } catch (e) { console.error(e); } }
  });
}
App.refresh = refresh;

// ------------------------------------------------------------------ boot
function boot() {
  header();
  const saved = store.get('layout', null);
  try { if (saved && saved.tree) { App.layout = clean(saved.tree); App.layoutName = saved.name; } } catch { App.layout = null; }
  if (!App.layout) { App.layout = LAYOUTS['Tree, page and agent'](); App.layoutName = 'Tree, page and agent'; }
  renderDock();
  let first = true;
  Lab.onChange(S => {
    if (S && first) {
      first = false;
      const sel = store.get(labKey('sel'), {});
      const want = decodeURIComponent(location.hash.slice(1));
      App.sel.q = S.questions[want] ? want : S.questions[sel.q] ? sel.q : (S.kids[''] || [])[0] || null;
      App.sel.rec = S.byId[sel.rec] ? sel.rec : null;
      setTimeout(() => { try { App.graphReveal?.(); } catch {} }, 120);
    }
    if (S && App.sel.q && !S.questions[App.sel.q]) App.sel.q = null;
    refresh();
  });
  refresh();
  Lab.connect();
}
window.addEventListener('DOMContentLoaded', boot);
})();
