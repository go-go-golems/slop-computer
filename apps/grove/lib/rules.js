// Grove's rules: pure functions over a lab model (plain objects), shared by
// the actor (actor.js, through ops.js) and by anything that wants to compute
// what the actor would. Nothing here touches the store: load() reads through
// the functions it is given, and the write rules collect their writes in a
// transaction (tx) that the caller applies.
//
// Ported from the prototype's grove-core.js (layer 1), with three fixes the
// prototype map found (SLOP3-027 reference/04): record fields are a
// whitelist (callers could set id, seq, at, actor and supersedes), there is
// no handle to a live record, and a decision's basis must be on its own
// question.
'use strict';

// ------------------------------------------------------------------ errors
function fail(code, message, extra) {
  throw Object.assign(new Error(message), { code, extra: extra || undefined });
}
const lev = (a, b) => {
  a = String(a).toLowerCase(); b = String(b).toLowerCase();
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; }
  }
  return d[b.length];
};
// near: the closest name in list, when it is close enough to be a typo.
function near(k, list) {
  const best = list.map(x => [lev(k, x), x]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(2, Math.floor(String(k).length / 3)) ? best[1] : null;
}
function unknown(what, k, list, fix) {
  const n = near(String(k), list);
  return fail('not_found', `no ${what} '${k}'${n ? `; did you mean '${n}'?` : ''}`,
    { near: n || undefined, fix: fix || (list.length <= 16 ? `${what}s: ${list.join(', ')}` : undefined) });
}

// ------------------------------------------------------------------ helpers
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const pad = (n, w) => String(n).padStart(w, '0');
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const VERB = /^[a-z][a-z-]{0,31}$/;
const TOKEN = /^(tok|dlg)_[A-Za-z0-9]{1,64}$/; // a delegate's id: tok_ for tokens migrated to delegates, dlg_ since

const DEFAULT_CONFIG = {
  title: 'Untitled lab',
  states: { open: 'no result yet', partial: 'some results, more to do', settled: 'settled by an adopted decision', background: 'context only' },
  initial: 'open', settled: 'settled', reopened: 'open', settleBy: 'decision',
  outcomes: ['proof', 'counterexample', 'computation', 'implementation', 'design', 'partial', 'dead_end'],
  verdicts: ['supports', 'reproduced', 'challenged'],
  fields: [],
  // who passes adopt: sessions (a person in the page; the default) or
  // people (also a person's own unregistered token, from the CLI)
  adopters: 'sessions',
  // a state for questions that only group others (a track, a section): the
  // tree shows how many under them are settled instead of the state
  group: null,
};
const KINDS = ['question', 'attempt', 'result', 'review', 'decision'];
const QFIELDS = ['parent', 'title', 'state', 'summary', 'next', 'source', 'issue'];
const ROLES = ['coordinator', 'research', 'implementation', 'review', 'evaluator'];
const RANK = { person: 4, coordinator: 3, research: 1, implementation: 1, review: 1, evaluator: 1 };
// What a registered identity's role may do (design 12.1). Persons may do
// everything; adoption, directions, config and import are theirs alone.
const ROLE = {
  coordinator: { ops: ['question.put', 'link.add', 'link.rm', 'record.add', 'record.correct', 'record.withdraw', 'identity.register', 'identity.rm', 'apply'], kinds: KINDS },
  research: { ops: ['record.add', 'record.correct', 'record.withdraw', 'link.add', 'apply'], kinds: ['attempt', 'result', 'question'], own: true },
  implementation: { ops: ['record.add', 'record.correct', 'record.withdraw', 'link.add', 'apply'], kinds: ['attempt', 'result', 'question'], own: true },
  review: { ops: ['record.add', 'record.correct', 'record.withdraw', 'apply'], kinds: ['review'], own: true },
  evaluator: { ops: ['record.add', 'apply'], kinds: ['review'], own: true, aiUse: 'none' },
};
// Record fields by kind; COMMON for every kind. Anything else is refused.
const COMMON = ['kind', 'question', 'title', 'body', 'source', 'revision', 'claims', 'tools', 'ai_use'];
const BY_KIND = {
  question: ['id', 'summary'],
  attempt: ['phase'],
  result: ['outcome'],
  review: ['target', 'verdict', 'metrics'],
  decision: ['action', 'basis'],
};
const PERSON_FIELDS = ['by'];          // a person may record others' work
const IMPORT_FIELDS = ['at', 'imported'];

// ------------------------------------------------------------------ the model
function empty() {
  return { rev: 0, config: clone(DEFAULT_CONFIG), seq: { records: 0, questions: 0 }, q: {}, order: [], records: {}, rorder: [],
    succ: {}, withdrawn: {}, links: {}, directions: {}, identities: {} };
}

// load builds a model from the store: list(coll) gives a collection's
// documents' bodies, get(path) one document's body (or null).
function load(list, get, rev) {
  const L = empty();
  L.rev = rev;
  L.config = Object.assign(clone(DEFAULT_CONFIG), get('lab/config') || {});
  L.seq = Object.assign(L.seq, get('lab/seq') || {});
  for (const q of list('q')) L.q[q.id] = q;
  L.order = Object.values(L.q).sort((a, b) => (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1)).map(q => q.id);
  for (const r of list('records')) L.records[r.id] = r;
  L.rorder = Object.values(L.records).sort((a, b) => a.seq - b.seq).map(r => r.id);
  for (const id of L.rorder) { const r = L.records[id]; if (r.supersedes) L.succ[r.supersedes] = r.id; }
  for (const w of list('withdrawals')) L.withdrawn[w.record] = w;
  for (const l of list('links')) L.links[linkKey(l.origin, l.verb, l.target)] = l;
  for (const d of list('directions')) L.directions[d.id] = d;
  for (const i of list('identities')) L.identities[i.token] = i;
  return L;
}

const linkKey = (o, v, t) => `${o}~${v}~${t}`;
const qOr = (L, id, what) => L.q[id] || unknown(what || 'question', id, L.order);
const recOr = (L, id) => L.records[id] || unknown('record', id, L.rorder.slice(-16), 'records are named r0001, r0002, …: records() lists them');
const isCurrent = (L, r) => !!r && !L.succ[r.id] && !L.withdrawn[r.id];
function current(L, id) { let r = recOr(L, id); while (L.succ[r.id]) r = L.records[L.succ[r.id]]; return r; }
const byIds = r => (r.by || []).map(b => b.id);
const children = (L, id) => L.order.filter(k => L.q[k].parent === id);
function path(L, id) { const p = []; let k = id; while (k && L.q[k] && p.length < 64) { p.unshift(k); k = L.q[k].parent; } return p; }
const under = (L, id, root) => path(L, id).includes(root);

// ------------------------------------------------------------------ derived
// flags: what needs attention on a question (design 9.6).
function flags(L, id) {
  const f = [];
  const recs = L.rorder.map(k => L.records[k]).filter(r => r.question === id && isCurrent(L, r));
  for (const c of recs.filter(r => r.kind === 'review' && r.verdict === 'challenged')) {
    const later = recs.find(r => r.kind === 'review' && r.target === c.target && r.verdict !== 'challenged' && r.seq > c.seq);
    const tgt = L.records[c.target];
    if (!later && !(tgt && !isCurrent(L, tgt))) { f.push('disputed'); break; }
  }
  const q = L.q[id];
  const ad = q && q.adopted && L.records[q.adopted.decision];
  if (ad && (ad.basis || []).some(b => !isCurrent(L, L.records[b]))) f.push('fresh-review-needed');
  const after = ad ? ad.seq : -1;
  if (recs.some(r => r.kind === 'decision' && r.id !== (ad && ad.id) && r.seq > after)) f.push('decision-waiting');
  return f;
}

// ------------------------------------------------------------------ reads
function node(L, id) {
  const q = qOr(L, id);
  const links = Object.values(L.links).filter(l => l.origin === id || l.target === id).map(clone);
  const dirs = Object.values(L.directions).filter(d => (d.questions || []).includes(id)).map(d => d.id);
  const recs = L.rorder.map(k => L.records[k]).filter(r => r.question === id);
  const count = {};
  for (const r of recs) if (isCurrent(L, r)) count[r.kind] = (count[r.kind] || 0) + 1;
  return Object.assign(clone(q), { flags: flags(L, id), path: path(L, id), children: children(L, id), links, directions: dirs, records: count });
}

function find(L, f) {
  f = f || {};
  return L.order.filter(k => {
    const q = L.q[k];
    for (const [key, v] of Object.entries(f)) {
      if (v === undefined || v === null || v === '') continue;
      if (key === 'flag') { if (!flags(L, k).includes(v)) return false; continue; }
      if (key === 'under') { if (!under(L, k, v) || k === v) return false; continue; }
      const val = q[key];
      if (Array.isArray(v) ? !v.includes(val) : val !== v) return false;
    }
    return true;
  }).map(k => Object.assign(clone(L.q[k]), { flags: flags(L, k) }));
}

function recordView(L, r) {
  const o = clone(r);
  if (L.withdrawn[r.id]) o.withdrawn = L.withdrawn[r.id].why;
  if (L.succ[r.id]) o.superseded_by = L.succ[r.id];
  return o;
}
function records(L, f) {
  f = f || {};
  let rs = L.rorder.map(k => L.records[k]).filter(r => f.all || isCurrent(L, r));
  for (const [k, v] of Object.entries(f)) {
    if (k === 'all' || k === 'last' || v === undefined || v === null || v === '') continue;
    rs = rs.filter(r => k === 'by' ? byIds(r).includes(v) : Array.isArray(v) ? v.includes(r[k]) : r[k] === v);
  }
  if (f.last) rs = rs.slice(-f.last);
  return rs.map(r => recordView(L, r));
}

function links(L, f) {
  f = f || {};
  return Object.values(L.links).filter(l => Object.entries(f).every(([k, v]) => v === undefined || v === null || v === '' || l[k] === v)).map(clone);
}

// brief: the Markdown an agent is given for a question (the prototype's).
function brief(L, id) {
  const n = node(L, id);
  const out = [`## ${n.id} · ${n.title}  (${n.state})`, `Path: ${n.path.join(' › ')}`];
  if (n.summary) out.push(n.summary);
  for (const f of L.config.fields) if (n[f] != null && n[f] !== '') out.push(`### ${f}\n` + (Array.isArray(n[f]) ? n[f].map(x => '- ' + x).join('\n') : n[f]));
  if (n.next) out.push(`### Next\n${n.next}`);
  if (n.links.length) out.push('### Related\n' + n.links.map(l => `- ${l.origin} ${l.verb} ${l.target} · ${l.reason}`).join('\n'));
  const ds = n.directions.map(k => L.directions[k]);
  if (ds.length) out.push('### Direction\n' + ds.map(d => `- ${d.person}${d.date ? ', ' + d.date : ''}: ${d.quote ? '“' + d.quote + '”' : d.title}`).join('\n'));
  const dead = records(L, { question: id }).filter(r => r.outcome === 'dead_end' || r.phase === 'abandoned');
  out.push('### Already tried, do not repeat\n' + (dead.length ? dead.map(r => `- ${r.title} (${r.id})`).join('\n') : '- (none recorded)'));
  return out.join('\n\n');
}

// check: what breaks the invariants (design 8.4), for direct edits and imports.
function check(L) {
  const P = [];
  const add = (level, where, message, fix) => P.push(Object.assign({ level, where, message }, fix ? { fix } : {}));
  for (const k of L.order) {
    const q = L.q[k];
    if (!(q.state in L.config.states)) add('error', k, `unknown state '${q.state}'`, `states: ${Object.keys(L.config.states).join(', ')}`);
    if (q.parent && !L.q[q.parent]) add('error', k, `parent ${q.parent} is missing`);
    if (q.state === L.config.settled && !q.adopted && L.config.settleBy !== 'curation') add('error', k, `${L.config.settled} without an adopted decision`);
    if (q.adopted && !L.records[q.adopted.decision]) add('error', k, `adopted decision ${q.adopted.decision} is missing`);
    for (const f of flags(L, k)) if (f === 'disputed' || f === 'fresh-review-needed') add('warning', k, f);
  }
  for (const l of Object.values(L.links)) {
    if (!l.reason) add('error', linkKey(l.origin, l.verb, l.target), 'link has no reason');
    if (!L.q[l.origin] || !L.q[l.target]) add('error', linkKey(l.origin, l.verb, l.target), 'link names a missing question');
  }
  for (const id of L.rorder) {
    const r = L.records[id];
    if (!L.q[r.question]) add('error', id, `record on missing question ${r.question}`);
    if (r.ai_use === 'used' && !(r.tools || []).length) add('error', id, 'ai_use is used but no tools are disclosed');
    if (r.kind === 'review' && r.target !== r.question && !(L.records[r.target] && L.records[r.target].question === r.question)) add('error', id, `review target ${r.target} is not on ${r.question}`);
    if (r.kind === 'decision') for (const b of r.basis || []) if (!L.records[b]) add('error', id, `basis ${b} is missing`);
  }
  return P;
}

// ------------------------------------------------------------------ views (Markdown)
// groupCount: "9 of 19 done" for a group question: the questions under it
// that are not groups themselves, and how many of them are settled.
function groupCount(L, id) {
  const all = L.order.filter(k => k !== id && under(L, k, id) && L.q[k].state !== L.config.group);
  return `${all.filter(k => L.q[k].state === L.config.settled).length} of ${all.length} ${L.config.settled}`;
}

function treeLines(L, roots) {
  const out = [];
  const walk = (k, pre, last, top, depth) => {
    const q = L.q[k];
    const f = flags(L, k);
    const state = L.config.group && q.state === L.config.group ? groupCount(L, k) : q.state;
    out.push(`${top ? '' : pre + (last ? '└─ ' : '├─ ')}${q.id}  ${q.title}  · ${state}${f.length ? ' · ' + f.join(', ') : ''}`);
    if (depth > 32) return;
    const kids = children(L, k);
    kids.forEach((c, i) => walk(c, top ? '' : pre + (last ? '   ' : '│  '), i === kids.length - 1, false, depth + 1));
  };
  roots.forEach(r => walk(r, '', true, true, 0));
  return out;
}

function page(L, id) {
  const q = qOr(L, id);
  const n = node(L, id);
  const out = [`## ${q.id} · ${q.title}`, `**${q.state}**${q.adopted ? ` · settled by ${q.adopted.decision}${q.adopted.imported ? ' (imported)' : ''}` : ''}${n.flags.length ? ' · ' + n.flags.join(', ') : ''}`];
  if (q.summary) out.push(q.summary);
  if (q.parent) out.push(`Parent · ${q.parent} · ${L.q[q.parent] ? L.q[q.parent].title : '(missing)'}`);
  for (const f of L.config.fields) if (q[f] != null && q[f] !== '') out.push(`**${f}**` + (Array.isArray(q[f]) ? '\n' + q[f].map(x => '- ' + x).join('\n') : ` · ${q[f]}`));
  if (q.next) out.push(`**Next** · ${q.next}`);
  const kids = n.children;
  if (kids.length) out.push('### Questions under it\n' + kids.map(k => `- ${k} · ${L.q[k].title} · ${L.q[k].state}`).join('\n'));
  if (n.links.length) out.push('### Relevant work\n' + n.links.map(l => `- ${l.origin} **${l.verb}** ${l.target} · ${l.reason}${l.source ? ` (${l.source})` : ''}`).join('\n'));
  const ds = n.directions.map(k => L.directions[k]);
  if (ds.length) out.push('### Where the direction came from\n' + ds.map(d => `- ${d.person} · ${d.date || ''}${d.quote ? ` · “${d.quote}”` : d.title ? ` · ${d.title}` : ''}`).join('\n'));
  const rs = records(L, { question: id });
  if (rs.length) out.push('### Contribution log\n' + rs.map(r => `- ${r.id} ${r.title} · ${r.kind}${r.outcome ? ' · ' + r.outcome : ''}${r.verdict ? ' · ' + r.verdict : ''}${r.action ? ' · ' + r.action : ''} · ${(r.by || []).map(b => b.label || b.id).join(', ')}`).join('\n'));
  return out.join('\n\n');
}

// exportText: a lab, or a subtree, as Markdown (design 14.4). meta names the
// lab, its revision and the app version for the generated header.
function exportText(L, o, meta) {
  o = o || {};
  const fmt = o.format || 'tree';
  if (o.root) qOr(L, o.root);
  const roots = o.root ? [o.root] : L.order.filter(k => !L.q[k].parent);
  const head = `<!-- Generated by Grove from ${meta.store} at revision ${meta.rev} (app ${meta.app}@${meta.version}). Do not edit: change the lab and export again. -->`;
  if (fmt === 'tree') return `# ${L.config.title}\n\n${head}\n\n\`\`\`text\n${treeLines(L, roots).join('\n')}\n\`\`\`\n`;
  if (fmt === 'page') { if (!o.root) fail('invalid_argument', 'the page format exports one question: give root'); return `${head}\n\n${page(L, o.root)}\n`; }
  if (fmt === 'pages') {
    const ids = [];
    const walk = k => { ids.push(k); children(L, k).forEach(walk); };
    roots.forEach(walk);
    return `# ${L.config.title}\n\n${head}\n\n` + ids.map(k => page(L, k)).join('\n\n---\n\n') + '\n';
  }
  return unknown('export format', fmt, ['tree', 'page', 'pages']);
}

// ------------------------------------------------------------------ who may
// independent: may the reviews by V count for the result by A? Not the same
// contributor, and not one A registered (directly or below). Returns null,
// or why not.
function dependence(A, V) {
  for (const a of A.by || []) for (const v of V.by || []) {
    if (a.id === v.id) return `${a.label || a.id} wrote both ${A.id} and ${V.id}`;
    if ((v.lineage || []).includes(a.id)) return `${v.label || v.id}, who wrote ${V.id}, was registered by ${a.label || a.id}, who wrote ${A.id}`;
  }
  return null;
}

// covers: is question q inside an identity's scope?
function covers(L, scope, q) {
  if (!scope || !(scope.questions || []).length) return true;
  return scope.questions.some(s => s === q || (scope.subtree && under(L, q, s)));
}

// ------------------------------------------------------------------ transactions
// tx: a copy of L that write rules change, and the writes they made.
function tx(L, who, now, opts) {
  opts = opts || {};
  const writes = new Map();
  return {
    L: clone(L), who, now, imp: !!opts.import, writes,
    put(path, data) { writes.set(path, clone(data)); },
    del(path) { writes.set(path, null); },
    list() { return [...writes.entries()].map(([path, data]) => data === null ? { path, rm: true } : { path, data }); },
  };
}
function bump(t, name) { t.L.seq[name] = (t.L.seq[name] || 0) + 1; t.put('lab/seq', t.L.seq); return t.L.seq[name]; }

// ------------------------------------------------------------------ write rules
function setConfig(t, a) {
  const c = Object.assign(clone(t.L.config), a.set || {});
  for (const k of Object.keys(a.set || {})) if (!(k in DEFAULT_CONFIG)) unknown('config field', k, Object.keys(DEFAULT_CONFIG));
  if (typeof c.states !== 'object' || !Object.keys(c.states).length) fail('invalid_argument', 'config.states must name at least one state');
  for (const k of ['initial', 'settled', 'reopened']) if (!(c[k] in c.states)) fail('invalid_argument', `config.${k} '${c[k]}' is not one of the states`, { fix: `states: ${Object.keys(c.states).join(', ')}` });
  if (!['decision', 'curation'].includes(c.settleBy)) unknown('settleBy', c.settleBy, ['decision', 'curation']);
  if (!['sessions', 'people'].includes(c.adopters)) unknown('adopters value', c.adopters, ['sessions', 'people']);
  if (c.group !== null && !(c.group in c.states)) fail('invalid_argument', `config.group '${c.group}' is not one of the states`, { fix: 'group: null, or a state such as track' });
  for (const k of ['outcomes', 'verdicts', 'fields']) if (!Array.isArray(c[k])) fail('invalid_argument', `config.${k} must be a list`);
  t.L.config = c;
  t.put('lab/config', c);
  return clone(c);
}

// questionPut adds a question or changes one (the prototype's question()).
function questionPut(t, a) {
  const L = t.L, who = t.who, id = a.id;
  if (typeof id !== 'string' || !ID.test(id)) fail('invalid_argument', `a question id is a letter or digit, then letters, digits, _ . - (got '${id}')`, { fix: "question.put({ id: 'T6', parent: 'T', title: '…' })" });
  const fields = Object.assign({}, a.set || {});
  const allowed = QFIELDS.concat(L.config.fields);
  for (const k of Object.keys(fields)) if (!allowed.includes(k) && !(t.imp && k === 'at')) unknown('question field', k, allowed, `fields: ${allowed.join(', ')} (add more with config.set({ set: { fields: [...] } }))`);
  if (fields.state !== undefined && !(fields.state in L.config.states)) unknown('state', fields.state, Object.keys(L.config.states));
  const q = L.q[id];
  const settling = fields.state === L.config.settled && (!q || q.state !== L.config.settled);
  if (settling && !t.imp && !(who.kind === 'person' && L.config.settleBy === 'curation')) {
    fail('permission_denied', `a question becomes ${L.config.settled} only through an adopted decision`,
      { fix: who.kind === 'person' ? `record a decision with a result and an independent review as its basis, then adopt it in the workbench` : `record a decision and ask the person to adopt it` });
  }
  if (fields.parent) { qOr(L, fields.parent, 'parent question'); if (fields.parent === id || under(L, fields.parent, id)) fail('invalid_argument', `${id} cannot be under ${fields.parent}: that is a loop`); }
  if (who.kind === 'identity' && !covers(L, who.scope, fields.parent || (q && q.parent) || id) && !covers(L, who.scope, id)) fail('permission_denied', `${id} is outside ${who.label}'s questions`, { fix: `its questions: ${(who.scope.questions || []).join(', ')}` });
  if (!q) {
    if (!fields.title) fail('invalid_argument', `new question ${id} needs a title`);
    const nq = Object.assign({ id, parent: null, title: '', state: L.config.initial }, clone(fields), { n: bump(t, 'questions'), at: t.imp && fields.at ? fields.at : t.now, by: who.id });
    L.q[id] = nq; L.order.push(id);
    t.put('q/' + id, nq);
    return clone(nq);
  }
  delete fields.at;
  // an import updates a question's fields; it does not unsettle it
  if (t.imp && q.adopted && fields.state !== undefined && fields.state !== L.config.settled) delete fields.state;
  Object.assign(q, clone(fields));
  t.put('q/' + id, q);
  return clone(q);
}

function contributor(who, roles) {
  return { id: who.id, label: who.label, roles: roles || [who.role], lineage: (who.lineage || []).filter(x => x !== who.id) };
}

function recordAdd(t, a) {
  const L = t.L, who = t.who, kind = a.kind;
  if (!KINDS.includes(kind)) unknown('record kind', kind, KINDS);
  const allowed = COMMON.concat(BY_KIND[kind], who.kind === 'person' ? PERSON_FIELDS : [], t.imp ? IMPORT_FIELDS : []);
  for (const k of Object.keys(a)) if (!allowed.includes(k)) {
    const n = near(k, allowed);
    fail('invalid_argument', `a ${kind} record has no field '${k}'${n ? `; did you mean '${n}'?` : ''}`, { near: n || undefined, fix: `fields: ${allowed.join(', ')}` });
  }
  if (!a.title) fail('invalid_argument', `a ${kind} record needs a title`, { fix: `record('${kind}', '${a.question || 'T6'}', { title: '…' })` });
  if (who.kind === 'identity') {
    const role = ROLE[who.role];
    if (!role.kinds.includes(kind)) fail('permission_denied', `the role '${who.role}' may not file a ${kind}`, { fix: kind === 'review' ? 'reviews come from an identity with the role review or evaluator, a coordinator, or a person' : `the role ${who.role} files: ${role.kinds.join(', ')}` });
    if (!covers(L, who.scope, a.question)) fail('permission_denied', `${a.question} is outside ${who.label}'s questions`, { fix: `its questions: ${(who.scope.questions || []).join(', ')}${who.scope.subtree ? ' and everything under them' : ''}` });
    if (kind === 'review' && (who.scope.targets || []).length && !who.scope.targets.includes(a.target)) fail('permission_denied', `${who.label} reviews only ${who.scope.targets.join(', ')}`);
  }
  let qid = a.question;
  if (kind === 'question') {
    if (a.question) qOr(L, a.question, 'parent question');
  } else qOr(L, qid);
  if (kind === 'result' && !L.config.outcomes.includes(a.outcome)) unknown('outcome', a.outcome, L.config.outcomes);
  if (kind === 'attempt' && a.phase !== undefined && !['started', 'reported', 'abandoned'].includes(a.phase)) unknown('phase', a.phase, ['started', 'reported', 'abandoned']);
  if (kind === 'review') {
    if (!L.config.verdicts.includes(a.verdict)) unknown('verdict', a.verdict, L.config.verdicts);
    if (!a.target) fail('invalid_argument', 'a review needs a target', { fix: "target: the id of the record it reviews (target: 'r0007'), or the question's id with a revision" });
    if (a.target !== qid) { const tg = recOr(L, a.target); if (tg.question !== qid) fail('invalid_argument', `review target ${tg.id} is on ${tg.question}, not ${qid}`); }
    else if (!a.revision) fail('invalid_argument', 'a review of the question itself needs the revision it reviewed');
  }
  if (kind === 'decision') {
    if (!['resolve', 'reopen'].includes(a.action)) unknown('decision action', a.action, ['resolve', 'reopen']);
    if (!t.imp || !a.imported) {
      if (!Array.isArray(a.basis) || !a.basis.length) fail('invalid_argument', 'a decision needs a basis', { fix: "basis: ['r0007', 'r0009'] (a result and a supporting review)" });
      for (const b of a.basis) { const r = recOr(L, b); if (r.question !== qid) fail('invalid_argument', `basis ${b} is on ${r.question}, not ${qid}`); }
    }
  }
  if (a.imported && !t.imp) fail('permission_denied', 'only lab.import records imported decisions');
  // importing again: a question an import already settled keeps its decision
  if (a.imported && kind === 'decision' && L.q[qid] && L.q[qid].adopted && L.q[qid].adopted.imported) return recordView(L, L.records[L.q[qid].adopted.decision]);
  // contributors, tools and AI use
  let by, tools = a.tools, ai = a.ai_use;
  if (who.kind === 'identity') {
    by = [contributor(who)];
    const role = ROLE[who.role];
    if (role.aiUse === 'none') { ai = 'none'; tools = a.tools || []; } else { ai = 'used'; tools = [Object.assign({ kind: 'model' }, who.disclose)]; }
    if (a.tools || (a.ai_use && a.ai_use !== ai)) fail('invalid_argument', `${who.label}'s tools and AI use come from its registration`, { fix: 'leave tools and ai_use out' });
  } else {
    by = a.by ? a.by.map(b => typeof b === 'string' ? { id: b, roles: [] } : { id: String(b.id), label: b.label, roles: b.roles || [] }) : [contributor(who, t.imp ? ['import'] : ['person'])];
    if (!ai) ai = (tools || []).length ? 'used' : 'none';
    if (!['used', 'none', 'unknown'].includes(ai)) unknown('ai_use value', ai, ['used', 'none', 'unknown']);
    if (ai === 'used' && !(tools || []).length) fail('invalid_argument', 'a record with ai_use: used discloses its tools', { fix: "tools: [{ kind: 'model', provider: 'Anthropic', name: 'Claude Opus 5.5', client: 'Claude Code' }]" });
  }
  // a question record makes the question
  if (kind === 'question') {
    const nid = a.id || 'Q' + pad(t.L.seq.questions + 1, 4);
    if (L.q[nid]) fail('conflict', `question ${nid} exists`, { fix: 'give a new id' });
    questionPut(t, { id: nid, set: { parent: a.question || null, title: a.title, summary: a.summary } });
    qid = nid;
  }
  const n = bump(t, 'records');
  const r = { id: 'r' + pad(n, 4), seq: n, kind, question: qid, title: a.title };
  for (const k of COMMON.concat(BY_KIND[kind])) if (a[k] !== undefined && !['kind', 'question', 'title', 'tools', 'ai_use', 'id'].includes(k)) r[k] = clone(a[k]);
  Object.assign(r, { by, tools: tools || [], ai_use: ai, at: t.imp && a.at ? a.at : t.now, via: who.via });
  if (a.imported) r.imported = true;
  if (a.supersedes) r.supersedes = a.supersedes;
  L.records[r.id] = r; L.rorder.push(r.id);
  t.put('records/' + r.id, r);
  // an imported decision settles its question (design 14.1)
  if (kind === 'decision' && r.imported) {
    const q = L.q[qid];
    q.adopted = { decision: r.id, by: who.id, at: r.at, imported: true };
    q.state = r.action === 'resolve' ? L.config.settled : L.config.reopened;
    t.put('q/' + qid, q);
  }
  return recordView(L, r);
}

function ownOr(t, r) {
  const who = t.who;
  if (who.kind === 'identity' && ROLE[who.role].own && !byIds(r).includes(who.id)) fail('permission_denied', `${r.id} is not ${who.label}'s record`, { fix: 'an identity corrects and withdraws only its own records' });
}

function recordCorrect(t, a) {
  const L = t.L;
  const old = recOr(L, a.id);
  if (L.succ[a.id]) fail('conflict', `${a.id} is already superseded by ${L.succ[a.id]}`, { fix: `correct ${current(L, a.id).id}, the current version` });
  if (L.withdrawn[a.id]) fail('conflict', `${a.id} is withdrawn`);
  if (old.kind === 'question') fail('invalid_argument', `${a.id} made question ${old.question}: change the question with question.put`);
  ownOr(t, old);
  const base = {};
  for (const k of COMMON.concat(BY_KIND[old.kind])) if (old[k] !== undefined && !['tools', 'ai_use'].includes(k)) base[k] = clone(old[k]);
  if (t.who.kind !== 'identity') { base.tools = old.tools; base.ai_use = old.ai_use; }
  const set = Object.assign({}, a.set || {});
  for (const k of ['kind', 'question', 'id']) if (k in set) fail('invalid_argument', `a correction cannot change ${k}`, { fix: 'withdraw the record and file a new one' });
  const r = recordAdd(t, Object.assign(base, set, { kind: old.kind, question: old.question }));
  const nr = L.records[r.id];
  nr.supersedes = old.id;
  L.succ[old.id] = nr.id;
  t.put('records/' + nr.id, nr);
  return recordView(L, nr);
}

function recordWithdraw(t, a) {
  const L = t.L;
  const r = recOr(L, a.id);
  if (!a.why) fail('invalid_argument', 'say why the record is withdrawn', { fix: "withdraw('r0007', 'the timing ran on the wrong GPU')" });
  if (L.withdrawn[r.id]) fail('conflict', `${r.id} is already withdrawn`);
  ownOr(t, r);
  const w = { record: r.id, why: a.why, by: t.who.id, at: t.now };
  L.withdrawn[r.id] = w;
  t.put('withdrawals/' + r.id, w);
  return recordView(L, r);
}

function linkAdd(t, a) {
  const L = t.L;
  qOr(L, a.origin); qOr(L, a.target);
  if (!VERB.test(a.verb || '')) fail('invalid_argument', `a link's verb is a lowercase word (got '${a.verb}')`, { fix: "link('T3b', 'extends', 'T3', { reason, source })" });
  if (!a.reason) fail('invalid_argument', `link ${a.origin} ${a.verb} ${a.target} has no reason`, { fix: "{ reason: 'why it holds, one sentence', source: 'where it is shown' }" });
  if (t.who.kind === 'identity' && !covers(L, t.who.scope, a.origin)) fail('permission_denied', `${a.origin} is outside ${t.who.label}'s questions`);
  const key = linkKey(a.origin, a.verb, a.target);
  const ex = L.links[key];
  const l = ex ? Object.assign(ex, { reason: a.reason, source: a.source || ex.source || null })
    : { origin: a.origin, verb: a.verb, target: a.target, reason: a.reason, source: a.source || null, by: t.who.id, at: t.now };
  L.links[key] = l;
  t.put('links/' + key, l);
  return clone(l);
}

function linkRm(t, a) {
  const key = linkKey(a.origin, a.verb, a.target);
  if (!t.L.links[key]) fail('not_found', `no link ${a.origin} ${a.verb} ${a.target}`);
  delete t.L.links[key];
  t.del('links/' + key);
  return { removed: key };
}

function directionAdd(t, a) {
  const L = t.L;
  if (typeof a.id !== 'string' || !ID.test(a.id)) fail('invalid_argument', `a direction id is a letter or digit, then letters, digits, _ . - (got '${a.id}')`);
  if (!a.person) fail('invalid_argument', 'a direction needs the person who gave it', { fix: "{ person: 'Manuel', date, role, quote or title, questions: [...] }" });
  for (const k of a.questions || []) qOr(L, k);
  const d = { id: a.id, person: a.person, date: a.date || null, role: a.role || null, quote: a.quote || null, title: a.title || null, account: a.account || null, questions: a.questions || [], by: t.who.id, at: t.now };
  L.directions[a.id] = d;
  t.put('directions/' + a.id, d);
  return clone(d);
}

function identityRegister(t, a) {
  const L = t.L, who = t.who;
  if (!TOKEN.test(a.token || '')) fail('invalid_argument', `register a delegate by its id (dlg_… or tok_…), never its secret (got '${a.token}')`, { fix: 'slop delegate ls shows the ids' });
  if (who.token && who.token === a.token) fail('invalid_argument', 'you are calling with that token: registering it would take away your own permissions', { fix: 'register the agent’s token from your own session or token' });
  if (!ROLES.includes(a.role)) unknown('role', a.role, ROLES);
  if (who.kind === 'identity' && !(RANK[a.role] < RANK[who.role])) fail('permission_denied', `a ${who.role} cannot register a ${a.role}`);
  if (!a.name) fail('invalid_argument', 'an identity needs a name (the ticket or cell, e.g. IRWB-033-B)');
  for (const q of a.questions || []) qOr(L, q);
  if (who.kind === 'identity') for (const q of a.questions || []) if (!covers(L, who.scope, q)) fail('permission_denied', `${q} is outside ${who.label}'s questions`);
  if (a.role !== 'evaluator' && !(a.disclose && a.disclose.name)) fail('invalid_argument', `a ${a.role} discloses the model behind it`, { fix: "disclose: { provider: 'OpenAI', name: 'gpt-6.2-astra', client: 'Codex CLI', effort: 'medium' }" });
  const i = { token: a.token, name: a.name, role: a.role, questions: a.questions || [], subtree: !!a.subtree, targets: a.targets || [],
    disclose: a.disclose || null, lineage: (who.lineage || []).slice(), by: who.id, at: t.now };
  L.identities[a.token] = i;
  t.put('identities/' + a.token, i);
  return clone(i);
}

function identityRm(t, a) {
  const i = t.L.identities[a.token];
  if (!i) unknown('identity', a.token, Object.keys(t.L.identities));
  if (t.who.kind === 'identity' && !i.lineage.includes(t.who.id)) fail('permission_denied', `${t.who.label} did not register ${i.name}`);
  delete t.L.identities[a.token];
  t.del('identities/' + a.token);
  return { removed: a.token };
}

// adopt: the one way to settle a question (design 9.7). The caller checks
// that who may adopt at all; this checks the decision.
function adopt(t, a) {
  const L = t.L;
  const q = qOr(L, a.question);
  const d = current(L, a.decision);
  if (d.kind !== 'decision' || d.question !== q.id) fail('invalid_argument', `${a.decision} is not a decision on ${q.id}`);
  if (L.withdrawn[d.id]) fail('conflict', `${d.id} is withdrawn`);
  if (d.action === 'resolve') {
    const basis = (d.basis || []).map(b => L.records[b]);
    const results = basis.filter(r => r && r.kind === 'result' && r.question === q.id && isCurrent(L, r));
    if (!results.length) fail('invalid_argument', `decision ${d.id} cites no current result on ${q.id}`, { fix: 'a resolve cites a current result and a supporting review of it' });
    const reasons = [];
    const ok = basis.some(v => {
      if (!v || v.kind !== 'review' || !['supports', 'reproduced'].includes(v.verdict) || !isCurrent(L, v)) return false;
      const r = results.find(x => x.id === v.target);
      if (!r) return false;
      const why = dependence(r, v);
      if (why) reasons.push(why);
      return !why;
    });
    if (!ok) fail('invalid_argument', `decision ${d.id} cannot resolve ${q.id}: ${reasons.length ? reasons.join('; ') : 'its basis has no current supporting review of a current result it cites'}`,
      { fix: 'cite a current result and a supporting review of it by an independent contributor (not its author, and not registered by its author)' });
  }
  q.adopted = { decision: d.id, by: t.who.id, at: t.now };
  q.state = d.action === 'resolve' ? L.config.settled : L.config.reopened;
  t.put('q/' + q.id, q);
  return Object.assign(clone(q), { flags: flags(L, q.id) });
}

module.exports = {
  fail, near, unknown, clone, DEFAULT_CONFIG, KINDS, ROLES, ROLE, RANK, ID,
  empty, load, flags, node, find, records, links, brief, check, page, exportText, current, isCurrent, covers, dependence,
  tx, setConfig, questionPut, recordAdd, recordCorrect, recordWithdraw, linkAdd, linkRm, directionAdd, identityRegister, identityRm, adopt,
};
