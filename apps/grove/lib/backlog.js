// backlog.js: the compiler workbench's BACKLOG.md as a lab.import plan
// (design 14.2). Pure: text in, plan steps out, so it runs in a CLI verb,
// in the actor's tests and in Node.
//
// What it reads:
//   - the "## Index" table: | ID | item | status | size | (range rows such
//     as F1–F41 stand for items defined below, and are skipped);
//   - "## N. Title" sections, each a question under the root;
//   - "### ID: title _(status)_" items with "- **What we know:**" style
//     fields, and "- **ID: title** _(status)_" bullet items with
//     "_Known:_" style sub-fields;
//   - "### Title (person, YYYY-MM-DD)" blocks, as directions;
//   - "Depends on:" fields, as `uses` links.
'use strict';

const STATES = {
  idea: 'not yet sized', prep: 'the coordinator must build something first', decision: "needs the person's call",
  ready: 'can be briefed now', queued: 'ordered in the queue', running: 'agents are on it', done: 'settled',
  track: 'a group of questions (the backlog itself, and its sections)',
};
const FIELDS = ['status', 'size', 'know', 'unknown', 'approach', 'measure', 'depends', 'hypothesis', 'prior', 'notes'];
const SECTION_IDS = { 1: 'T', 2: 'TY', 3: 'F', 4: 'M' };
const ITEM = /^[A-Z][A-Za-z]?[0-9]+[a-z]?$/;      // an item id: T6, T3b, F23, A0 (sections are T, TY, F, M)

const strip = s => String(s).replace(/\*\*/g, '').replace(/^_+|_+$/g, '').trim();
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);

// stateOf: the state a status cell names (its first word).
function stateOf(status) {
  const w = String(status || '').toLowerCase().replace(/^was /, '').match(/[a-z]+/);
  const word = w ? w[0] : '';
  if (word in STATES) return word;
  if (word === 'ran') return 'done';
  return 'idea';
}
const sizeOf = s => { const m = String(s || '').match(/(?:^|[\s,(;])((?:S|M|L)(?:–(?:S|M|L))?)(?=$|[\s,);])/); return m ? m[1] : undefined; };

// fieldOf maps a bullet's label to a question field.
function fieldOf(label) {
  const l = label.toLowerCase();
  if (/^what we know|^known/.test(l)) return 'know';
  if (/^what we don.t know|^unknown/.test(l)) return 'unknown';
  if (/^approach|^needed/.test(l)) return 'approach';
  if (/^measure/.test(l)) return 'measure';
  if (/^depends on/.test(l)) return 'depends';
  if (/^hypothesis/.test(l)) return 'hypothesis';
  if (/^prior art/.test(l)) return 'prior';
  return 'notes';
}

// fields reads an item's bullets into question fields. A top-level bullet
// with a label ("- **What we know:**", "- _Known:_") starts a field; so does
// an italic label one level down (the F and M items: "  - _Needed:_ …").
// Other sub-bullets, bold labels included ("  - **The gap:** …"), belong to
// the field above them. Prose paragraphs are not fields.
function fields(lines) {
  const out = {};
  let cur = null;
  const push = (k, v) => { if (v) (out[k] = out[k] || []).push(v); };
  const labelled = (label, rest) => { cur = fieldOf(label); push(cur, cur === 'notes' ? `${label.trim()}: ${strip(rest)}` : strip(rest)); };
  for (const raw of lines) {
    const m = raw.match(/^( *)- (.*)$/);
    if (!m) continue;
    const depth = m[1].length, body = m[2];
    const it = body.match(/^_([^_]+?):_\s*(.*)$/), bold = body.match(/^\*\*([^*]+?):\*\*\s*(.*)$/);
    if (depth === 0 && (bold || it)) { labelled(...(bold || it).slice(1)); continue; }
    if (depth === 2 && it) { labelled(...it.slice(1)); continue; }
    if (depth === 0) { cur = 'notes'; push('notes', strip(body)); continue; }
    push(cur || 'notes', strip(body));
  }
  for (const k of Object.keys(out)) if (k !== 'know' && k !== 'notes' && out[k].length === 1) out[k] = out[k][0];
  return out;
}

function parse(text, opts) {
  opts = opts || {};
  const source = opts.source || 'BACKLOG.md';
  const lines = String(text).replace(/\r/g, '').split('\n');
  const h1 = lines.find(l => /^# /.test(l));
  const root = opts.root || 'BACKLOG';
  const title = h1 ? h1.slice(2).trim() : 'Backlog';

  // the index table
  const index = [];
  const ix = lines.findIndex(l => /^## Index/.test(l));
  if (ix >= 0) for (let i = ix + 1; i < lines.length && !/^## /.test(lines[i]); i++) {
    const l = lines[i].trim();
    if (!l.startsWith('|') || /^\|\s*-/.test(l)) continue;
    const c = l.split('|').slice(1, -1).map(x => x.trim());
    if (c.length < 3 || c[0] === 'ID' || !ITEM.test(c[0])) continue;   // header, and range rows (F1–F41)
    index.push({ id: c[0], title: strip(c[1]), status: c[2].replace(/`/g, ''), size: c[3] && c[3] !== '—' ? c[3] : undefined });
  }

  // sections, items and directions
  const sections = [];
  const items = {};
  const order = [];
  const directions = [];
  let sec = null, block = null;
  const close = () => {
    if (!block) return;
    if (block.kind === 'item') Object.assign(items[block.id], fields(block.lines));
    if (block.kind === 'dir') {
      const body = block.lines.join('\n');
      const quote = body.match(/"([^"]{8,400})"/) || body.match(/“([^”]{8,400})”/);
      const para = body.split(/\n\s*\n/).map(s => s.trim()).find(s => s && !s.startsWith('-'));
      directions.push({ title: block.title, person: block.person, date: block.date, quote: quote ? quote[1] : null, account: para ? strip(para).slice(0, 600) : null, text: block.title + '\n' + body });
    }
    block = null;
  };
  for (const l of lines) {
    let m;
    if ((m = l.match(/^## (\d+)\. (.*)$/))) {
      close();
      sec = { n: +m[1], id: SECTION_IDS[m[1]] || 'S' + m[1], title: strip(m[2]) };
      sections.push(sec);
      continue;
    }
    if (/^## /.test(l)) { close(); sec = null; continue; }
    if (!sec) continue;
    if ((m = l.match(/^### ([A-Z][A-Za-z]?[0-9]+[a-z]?): (.*?)(?:\s+_\((.*)\)_)?\s*$/))) {
      close();
      const id = m[1];
      if (!items[id]) { items[id] = { id, section: sec.id }; order.push(id); }
      Object.assign(items[id], { heading: strip(m[2]), headingStatus: m[3] });
      block = { kind: 'item', id, lines: [] };
      continue;
    }
    if ((m = l.match(/^### (.*?) \(([^,()]+), (\d{4}-\d{2}-\d{2})\)\s*$/))) {
      close();
      block = { kind: 'dir', title: strip(m[1]), person: m[2].trim(), date: m[3], lines: [] };
      continue;
    }
    if (/^### /.test(l)) { close(); continue; }
    if ((m = l.match(/^- \*\*([A-Z][A-Za-z]?[0-9]+[a-z]?): (.*?)\*\*\s*(?:_\((.*?)\)_)?\.?\s*(.*)$/))) {
      close();
      const id = m[1];
      if (!items[id]) { items[id] = { id, section: sec.id }; order.push(id); }
      Object.assign(items[id], { heading: strip(m[2]), headingStatus: m[3] });
      block = { kind: 'item', id, lines: m[4] ? ['- ' + m[4]] : [] };
      continue;
    }
    if (block) block.lines.push(l);
  }
  close();

  // the questions, in index order, then those only in sections
  const ids = [];
  const byId = {};
  const sectionOf = id => {
    if (items[id]) return items[id].section;
    const p = id.match(/^[A-Z][a-z]?/)[0];
    const sib = order.find(k => items[k].id.match(/^[A-Z][a-z]?/)[0] === p);
    return sib ? items[sib].section : root;
  };
  for (const r of index) { byId[r.id] = Object.assign({ id: r.id, title: r.title, status: r.status, size: r.size }, items[r.id] ? { item: items[r.id] } : {}); ids.push(r.id); }
  for (const id of order) if (!byId[id]) { const it = items[id]; byId[id] = { id, title: it.heading, status: it.headingStatus || 'idea', size: sizeOf(it.headingStatus), item: it }; ids.push(id); }
  const known = new Set(ids);
  // an item whose index row and section heading name different states: the
  // index wins; the import says so (round g-1 P-10)
  const disagree = [];
  for (const r of index) {
    const it = items[r.id];
    if (it && it.headingStatus && stateOf(it.headingStatus) !== stateOf(r.status)) {
      disagree.push({ id: r.id, index: r.status, heading: it.headingStatus, used: `index: ${stateOf(r.status)}` });
    }
  }

  // the plan
  const steps = [];
  const add = (op, args) => steps.push({ op, args });
  add('config.set', { set: { title, states: STATES, initial: 'idea', settled: 'done', reopened: 'ready', fields: FIELDS, group: 'track' } });
  add('question.put', { id: root, set: { title, state: 'track', source } });
  for (const s of sections) add('question.put', { id: s.id, set: { parent: root, title: s.title, state: 'track', source: `${source}#${s.n}` } });
  const links = [];
  for (const id of ids) {
    const q = byId[id], it = q.item || {};
    const st = stateOf(q.status);
    // a done item is put as done (the import may settle; its decision follows),
    // so importing again finds it settled and does not report a conflict
    const set = { parent: sectionOf(id), title: q.title, state: st, status: q.status, source: `${source}#${id.toLowerCase()}` };
    if (q.size) set.size = q.size;
    for (const f of ['know', 'unknown', 'approach', 'measure', 'depends', 'hypothesis', 'prior', 'notes']) if (it[f] !== undefined) set[f] = it[f];
    add('question.put', { id, set });
    if (st === 'done') add('record.add', { kind: 'decision', action: 'resolve', imported: true, question: id, title: `done: ${q.status}`, source: `${source}#${id.toLowerCase()}` });
    const dep = Array.isArray(it.depends) ? it.depends.join(' ') : it.depends;
    if (dep) {
      const targets = [...new Set((dep.match(/\b[A-Z][A-Za-z]?[0-9]+[a-z]?\b/g) || []).filter(t => t !== id && known.has(t)))];
      for (const t of targets) links.push({ origin: id, verb: 'uses', target: t, reason: `Depends on (${source}): ${dep}`.slice(0, 400), source: `${source}#${id.toLowerCase()}` });
    }
  }
  for (const l of links) add('link.add', l);
  for (const d of directions) {
    const qs = [...new Set((d.text.match(/\b[A-Z][A-Za-z]?[0-9]+[a-z]?\b/g) || []).filter(t => known.has(t)))];
    add('direction.add', { id: 'dir-' + slug(d.title), person: d.person, date: d.date, title: d.title, quote: d.quote, account: d.account, questions: qs });
  }
  return { title, root, steps, disagree, counts: { questions: ids.length + sections.length + 1, items: ids.length, sections: sections.length, root: 1,
    links: links.length, directions: directions.length, settled: ids.filter(id => stateOf(byId[id].status) === 'done').length } };
}

module.exports = { parse, stateOf, STATES, FIELDS };
