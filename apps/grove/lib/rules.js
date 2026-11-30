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
// unknown: a not_found that names what there is (extra.allowed, and the
// fix the CLI prints: all of them, or the first 16 and how many more).
function unknown(what, k, list, fix) {
  const n = near(String(k), list);
  const some = list.length <= 16 ? list.join(', ') : `${list.slice(0, 16).join(', ')}, … (${list.length} in all)`;
  return fail('not_found', `no ${what} '${k}'${n ? `; did you mean '${n}'?` : ''}`,
    { near: n || undefined, allowed: list.length <= 64 ? list.slice() : undefined, fix: fix || (list.length ? `${what}s: ${some}` : `there are no ${what}s yet`) });
}

// ------------------------------------------------------------------ helpers
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const pad = (n, w) => String(n).padStart(w, '0');
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const VERB = /^[a-z][a-z-]{0,31}$/;

const DEFAULT_CONFIG = {
  title: 'Untitled lab',
  states: { open: 'no result yet', partial: 'some results, more to do', settled: 'settled by an adopted decision', background: 'context only' },
  initial: 'open', settled: 'settled', reopened: 'open', settleBy: 'decision',
  outcomes: ['proof', 'counterexample', 'computation', 'implementation', 'design', 'partial', 'dead_end'],
  verdicts: ['supports', 'reproduced', 'challenged'],
  fields: [],
  // who passes adopt: sessions (a person in the page; the default) or
  // people (also a person's own delegate without Grove claims, from the CLI)
  adopters: 'sessions',
  // a state for questions that only group others (a track, a section): the
  // tree shows how many under them are settled instead of the state
  group: null,
};
const KINDS = ['question', 'attempt', 'result', 'review', 'decision'];
const QFIELDS = ['parent', 'title', 'state', 'summary', 'next', 'source', 'issue'];
const ROLES = ['coordinator', 'research', 'implementation', 'review', 'evaluator'];
const RANK = { person: 4, coordinator: 3, research: 1, implementation: 1, review: 1, evaluator: 1 };
// What an identity's role may do (design 12.1): an identity is a delegate
// whose chain carries Grove claims (ops.js identify). Persons may do
// everything; adoption, directions, config and import are theirs alone.
const ROLE = {
  coordinator: { ops: ['question.put', 'link.add', 'link.rm', 'record.add', 'record.correct', 'record.withdraw', 'apply'], kinds: KINDS },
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
const PERSON_FIELDS = ['by'];          // a person may record others' work (not their page's assistant)
// ASSISTANT is what a record filed by the assistant in the lab's page (a
// call tagged via.agent) discloses in tools, set here, not by the page.
const ASSISTANT = { kind: 'model', name: 'the workbench assistant', client: 'Grove workbench', contribution: "filed from the lab's page for its person" };
// assisted: was r filed by the page's assistant (its by names the person with the role assistant)?
const assisted = r => (r.by || []).some(b => (b.roles || []).includes('assistant'));
const IMPORT_FIELDS = ['at', 'imported'];

// ------------------------------------------------------------------ the model
function empty() {
  return { rev: 0, config: clone(DEFAULT_CONFIG), seq: { records: 0, questions: 0 }, q: {}, order: [], records: {}, rorder: [],
    succ: {}, withdrawn: {}, links: {}, directions: {} };
}

// load builds a model from the store: list(coll) gives a collection's
// documents' bodies, get(path) one document's body (or null).
function load(list, get, rev) {
  const L = empty();
  L.rev = rev;
  L.config = Object.assign(clone(DEFAULT_CONFIG), get('lab/config') || {});
  L.seq = Object.assign(L.seq, get('lab/seq') || {});
  for (const q of list('q')) L.q[q.id] = importedApart(q);
  L.order = Object.values(L.q).sort((a, b) => (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1)).map(q => q.id);
  for (const r of list('records')) L.records[r.id] = r;
  L.rorder = Object.values(L.records).sort((a, b) => a.seq - b.seq).map(r => r.id);
  for (const id of L.rorder) { const r = L.records[id]; if (r.supersedes) L.succ[r.supersedes] = r.id; }
  for (const w of list('withdrawals')) L.withdrawn[w.record] = w;
  for (const l of list('links')) L.links[linkKey(l.origin, l.verb, l.target)] = l;
  for (const d of list('directions')) L.directions[d.id] = d;
  return L;
}

// importedApart: a question the backlog marked done is settled by an
// imported decision, kept in imported_decision, never in adopted (round g-4
// G4-2: an adopted {imported: true} read as adopted to agents and to the
// page's assistant). A lab stored before keeps it under adopted with
// imported: true; it is read into imported_decision here and written so on
// the question's next change.
function importedApart(q) {
  if (q.adopted && q.adopted.imported) {
    const { decision, by, at } = q.adopted;
    q.imported_decision = { decision, by, at };
    delete q.adopted;
  }
  return q;
}
// settlement: the decision a question is settled by, adopted or imported.
const settlement = q => q && (q.adopted || q.imported_decision);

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
  const ad = settlement(q) && L.records[settlement(q).decision];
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
  const f = flags(L, id);
  const out = Object.assign(clone(q), { flags: f, path: path(L, id), children: children(L, id), links, directions: dirs, records: count });
  if (q.state !== L.config.group) out.independent_review = independentReview(L, id);
  // decision-waiting: say whether a person could adopt each waiting decision
  if (f.includes('decision-waiting')) out.waiting = waiting(L, id).map(d => { const p = adoptProblems(L, d); return `${d.id} (${d.action}): ${p.length ? 'cannot be adopted: ' + p.join('; ') : 'a person can adopt it in the lab\'s page'}`; });
  return out;
}
// waitingWords: each waiting decision, adoptable or blocked (round g-3 G3-6:
// two questions flagged decision-waiting read as two ready for the person,
// when one would be refused).
function waitingWords(L, id) {
  return waiting(L, id).map(d => `${d.id} ${adoptProblems(L, d).length ? 'blocked: lab check says why' : 'adoptable in the page'}`);
}
// waiting: the current decisions on a question newer than the adopted one.
function waiting(L, id) {
  const q = L.q[id];
  const ad = settlement(q) && L.records[settlement(q).decision];
  return L.rorder.map(k => L.records[k]).filter(r => r.question === id && r.kind === 'decision' && isCurrent(L, r) && r.id !== (ad && ad.id) && r.seq > (ad ? ad.seq : -1));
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
  }).map(k => { const f = flags(L, k); const o = Object.assign(clone(L.q[k]), { flags: f }); if (f.includes('decision-waiting')) o.waiting = waitingWords(L, k); return o; });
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

// brief: the Markdown an agent is given for a question (the prototype's),
// ending with how the caller files its work there (round g-1 P-9).
function brief(L, id, who) {
  const n = node(L, id);
  const out = [`## ${n.id} · ${n.title}  (state: ${n.state}${n.flags.length ? '; ' + n.flags.join(', ') : ''})`, `Path: ${n.path.join(' › ')}`];
  if (n.summary) out.push(n.summary);
  // what is on record comes first: the lab's picture, not the backlog's
  // (round g-2 G2-2: a brief said "none recorded" beside a result and a challenge)
  out.push('### On record\n' + onRecord(L, id, n));
  for (const f of L.config.fields) if (n[f] != null && n[f] !== '') out.push(`### ${fieldLabel(f, n)}\n` + (Array.isArray(n[f]) ? n[f].map(x => '- ' + x).join('\n') : n[f]));
  if (n.next) out.push(`### Next\n${n.next}`);
  if (n.links.length) out.push('### Related\n' + n.links.map(l => `- ${l.origin} ${l.verb} ${l.target} · ${l.reason}`).join('\n'));
  const ds = n.directions.map(k => L.directions[k]);
  if (ds.length) out.push('### Direction\n' + ds.map(d => `- ${d.person}${d.date ? ', ' + d.date : ''}: ${d.quote ? '“' + d.quote + '”' : d.title}`).join('\n'));
  const dead = records(L, { question: id }).filter(r => r.outcome === 'dead_end' || r.phase === 'abandoned');
  out.push('### Already tried, do not repeat\n' + (dead.length ? dead.map(r => `- ${r.title} (${r.id})`).join('\n') : '- (none recorded)'));
  if (who) out.push('### Filing your work\n' + filing(L, id, who));
  return out.join('\n\n');
}

// onRecord: a question's current records by kind, for the brief.
function onRecord(L, id, n) {
  const rs = records(L, { question: id });
  const by = r => (r.by || []).map(b => b.label || b.id).join(', ');
  const lines = [];
  for (const r of rs.filter(r => r.kind === 'result')) lines.push(`- result ${r.id} (${r.outcome}) by ${by(r)}: ${r.title}`);
  for (const r of rs.filter(r => r.kind === 'review')) lines.push(`- review ${r.id} (${r.verdict} ${r.target}) by ${by(r)}: ${r.title}`);
  for (const r of rs.filter(r => r.kind === 'attempt' && r.phase !== 'abandoned')) lines.push(`- attempt ${r.id} (${r.phase || 'no phase'}) by ${by(r)}: ${r.title}`);
  for (const d of waiting(L, id)) { const p = adoptProblems(L, d); lines.push(`- decision ${d.id} (${d.action}), waiting: ${p.length ? 'cannot be adopted: ' + p.join('; ') : 'a person can adopt it in the lab\'s page'}`); }
  const q = L.q[id];
  if (q.adopted) lines.push(`- adopted: ${q.adopted.decision}`);
  if (q.imported_decision) lines.push(`- imported as ${L.config.settled}: ${q.imported_decision.decision} (the backlog's word, not adopted here; no evidence is recorded in the lab)`);
  if (n.independent_review && rs.some(r => r.kind === 'result')) lines.push(`- independent review: ${n.independent_review}`);
  return lines.length ? lines.join('\n') : '- nothing yet';
}

// fieldLabel: a field's heading in the brief. An imported backlog's free
// text status is the backlog's at import, not the lab's state (G2-2).
function fieldLabel(f, n) {
  if (f !== 'status') return f;
  const w = (String(n.status).toLowerCase().match(/[a-z]+/) || [''])[0];
  return w === n.state ? 'status (from the backlog, at import)' : `status (from the backlog, at import; the lab's state is now ${n.state})`;
}

// filing: what the caller files on a question, by its role (the brief's end).
function filing(L, id, who) {
  const role = who.kind === 'identity' ? who.role : who.kind;
  const results = records(L, { question: id, kind: 'result' });
  const work = [
    `- What you did: \`rec add attempt ${id} --title '…' --phase reported\` (started while you work, abandoned if you stop).`,
    `- What you found: \`rec add result ${id} --title '…' --outcome <${L.config.outcomes.join('|')}>\`, with --source (path#anchor or repo@commit:path) and a short --body.`,
  ];
  const review = [
    `- A review: \`rec add review ${id} --target <result> --verdict <${L.config.verdicts.join('|')}> --title '…'\`${results.length ? ` (current results: ${results.map(r => r.id).join(', ')})` : ''}.`,
    `- It counts for adopting only if ${INDEPENDENT.replace(/^a review counts for adopting a result only if /, '')}. rec add warns when it would not; q show ${id} says whether ${id} has one.`,
  ];
  const decide = `- A decision is a proposal: \`rec add decision ${id} --action resolve --basis <result>,<review> --title '…'\`; a person adopts it in the lab's page.`;
  const disclose = who.kind === 'identity' ? [`- Your records carry your delegate's disclosure (${who.disclose ? [who.disclose.provider, who.disclose.name].filter(Boolean).join(' ') : 'ai_use none'}); lab whoami shows it.`] : [];
  if (role === 'guest' || role === 'store' || who.invalid) return '- You may read this lab, not file in it (lab whoami says why).';
  // round g-4 G4-11: a brief for a question outside the caller's claims
  // read like one it could work on
  if (who.kind === 'identity' && !covers(L, who.scope, id)) return `- You may read ${id}, not file on it: it is outside ${who.label}'s questions (${(who.scope.questions || []).join(', ')}${who.scope.subtree ? ' and everything under them' : ''}). To file there, ${beyondScope(who, id)}.`;
  if (role === 'review' || role === 'evaluator') return review.concat(disclose).join('\n');
  if (role === 'research' || role === 'implementation') return work.concat(disclose, ['- Reviews come from a review identity or a person; decisions from a coordinator or a person.']).join('\n');
  return work.concat(review, [decide], disclose).join('\n');
}

// check: what breaks the invariants (design 8.4), for direct edits and imports.
function check(L) {
  const P = [];
  const add = (level, where, message, fix) => P.push(Object.assign({ level, where, message }, fix ? { fix } : {}));
  for (const k of L.order) {
    const q = L.q[k];
    if (!(q.state in L.config.states)) add('error', k, `unknown state '${q.state}'`, `states: ${Object.keys(L.config.states).join(', ')}`);
    if (q.parent && !L.q[q.parent]) add('error', k, `parent ${q.parent} is missing`);
    if (q.state === L.config.settled && !settlement(q) && L.config.settleBy !== 'curation') add('error', k, `${L.config.settled} without an adopted decision`);
    if (q.adopted && !L.records[q.adopted.decision]) add('error', k, `adopted decision ${q.adopted.decision} is missing`);
    if (q.imported_decision && !L.records[q.imported_decision.decision]) add('error', k, `imported decision ${q.imported_decision.decision} is missing`);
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
  // decisions waiting on a question: refused ones warn; adoptable ones and
  // questions in a decision state wait on a person (round g-2 G2-3: an
  // empty check read as "nothing needs you"). The words are check's; the
  // facts are attention's, which lab overview reads too.
  const at = attention(L);
  for (const w of at.waiting) {
    if (!w.adoptable) add('warning', w.decision, `decision ${w.decision} on ${w.question} cannot be adopted: ${w.problems.join('; ')}`, ADOPT_FIX);
    else add('person', w.decision, `decision ${w.decision} (${w.action}) on ${w.question} waits for a person: adopt it in the lab's page`, 'a person with admin on the lab adopts it in the workbench (the lab\'s page)');
  }
  for (const k of at.decision_state) add('person', k, `${k} is in the state decision (${L.config.states.decision})`, 'the person decides; then q set ' + k + ' --value state=…');
  return P;
}

// attention: what waits on a person or needs a look, as data (round g-5
// follow-up: lab overview parsed lab check's sentences). waiting: each
// decision newer than its question's settlement, adoptable or blocked with
// the problems; decision_state: questions in the lab's decision state;
// flagged: questions with flags.
function attention(L) {
  const out = { waiting: [], decision_state: [], flagged: [] };
  for (const k of L.order) {
    for (const d of waiting(L, k)) {
      const problems = adoptProblems(L, d);
      out.waiting.push({ decision: d.id, question: k, action: d.action, title: d.title, adoptable: !problems.length, problems });
    }
    if ('decision' in L.config.states && L.q[k].state === 'decision') out.decision_state.push(k);
    const f = flags(L, k);
    if (f.length) out.flagged.push({ id: k, state: L.q[k].state, flags: f, title: L.q[k].title });
  }
  return out;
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
    const w = f.includes('decision-waiting') ? ` (${waitingWords(L, k).join(', ')})` : '';
    out.push(`${top ? '' : pre + (last ? '└─ ' : '├─ ')}${q.id}  ${q.title}  · ${state}${!q.adopted && q.imported_decision ? ' (imported)' : ''}${f.length ? ' · ' + f.join(', ') + w : ''}`);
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
  const out = [`## ${q.id} · ${q.title}`, `**${q.state}**${q.adopted ? ` · adopted ${q.adopted.decision}` : q.imported_decision ? ` · imported as ${q.state} (${q.imported_decision.decision}; not adopted here)` : ''}${n.flags.length ? ' · ' + n.flags.join(', ') : ''}`];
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
// contributor, not one minted from A (directly or below: a person's own
// delegates, a delegate's children), and not one minted under the delegate
// that minted A (a sibling, or below one: the same coordinator's team).
// An ancestor's review counts (design 12.4). Returns null, or why not.
function dependence(A, V) {
  if (assisted(V)) return `${V.id} was filed by the assistant in the lab's page: the assistant's review is its work, not a person's independent review`;
  for (const a of A.by || []) for (const v of V.by || []) {
    if (a.id === v.id) return `${a.label || a.id} wrote both ${A.id} and ${V.id}`;
    if ((v.lineage || []).includes(a.id)) return `${v.label || v.id}, who wrote ${V.id}, was minted by ${a.label || a.id}, who wrote ${A.id}`;
    if (a.parent && (v.lineage || []).includes(a.parent)) return `${v.label || v.id}, who wrote ${V.id}, was minted under ${a.parent}, the delegate that minted ${a.label || a.id}, who wrote ${A.id}`;
  }
  return null;
}

// INDEPENDENT is the rule dependence applies, in words: what a warning,
// lab check, q show and the adopt refusal cite.
// round g-4 G4-8: "minted under the delegate that minted it: the same
// coordinator's team, or the same person's delegate" read as excluding
// everyone under a shared root; this says exactly what dependence checks.
const INDEPENDENT = 'a review counts for adopting a result only if its author is independent of the result\'s: not the same contributor, not minted from the result\'s author (at any depth), and not minted from the delegate that minted the author (its siblings and everything below them); the minter itself, its ancestors, the person and other branches count, and sharing an ancestor above the minter does not matter; a review the assistant in the lab\'s page filed never counts';
const SUPPORTS = ['supports', 'reproduced'];
// INDEPENDENT_RULE: the same rule, mechanically (round g-2 G2-4: both
// models misread "minted under the delegate that minted the author").
const INDEPENDENT_RULE = "Let A be the result's author and M the delegate that minted A (A's parent). A supporting review by V does not count if V is A, if A is in V's chain (V was minted from A, at any depth), or if M is in V's chain (V was minted from M at any depth: A's siblings and everything below them). Everything else counts: M itself, M's ancestors, the person, and delegates on other branches. A review the assistant in the lab's page filed (by names the person with the role assistant) never counts: it is the assistant's work, not the person's review.";

// reviewProblem: why the current review V would not count for adopting
// anything, or null (round g-1 P-2: the rule ran only inside adopt).
function reviewProblem(L, V) {
  if (!SUPPORTS.includes(V.verdict)) return null;   // a challenge is not a basis; nothing to warn
  const A = L.records[V.target];
  if (!A) return null;                               // a review of the question itself
  if (A.kind !== 'result') return `${V.id} reviews ${A.id}, ${A.kind === 'attempt' ? 'an attempt' : 'a ' + A.kind}: only a review of a result counts for adopting`;
  if (!isCurrent(L, A)) return `${A.id} is no longer current (${L.withdrawn[A.id] ? 'withdrawn' : 'superseded by ' + L.succ[A.id]}): review the current version`;
  return dependence(A, V);
}

// adoptProblems: why decision d could not be adopted on its question, as a
// list (empty: a person in the page can adopt it). adopt refuses with all of
// them; lab check, q show and rec add decision report them first.
function adoptProblems(L, d) {
  const P = [];
  if (!isCurrent(L, d)) P.push(L.withdrawn[d.id] ? `${d.id} is withdrawn` : `${d.id} is superseded by ${L.succ[d.id]}`);
  if (d.action !== 'resolve' || d.imported) return P;
  const basis = (d.basis || []).map(b => L.records[b]);
  const results = basis.filter(r => r && r.kind === 'result' && r.question === d.question && isCurrent(L, r));
  if (!results.length) { P.push(`${d.id} cites no current result on ${d.question}`); return P; }
  const reviews = basis.filter(v => v && v.kind === 'review' && SUPPORTS.includes(v.verdict) && isCurrent(L, v) && results.some(x => x.id === v.target));
  if (!reviews.length) { P.push(`${d.id} cites no current supporting review (supports or reproduced) of the result${results.length > 1 ? 's' : ''} it cites (${results.map(r => r.id).join(', ')})`); return P; }
  const why = reviews.map(v => dependence(L.records[v.target], v));
  if (why.every(Boolean)) P.push(...why);
  return P;
}

// independentReview: the question's current supporting reviews of its
// current results, and whether one of them is independent (q show).
function independentReview(L, id) {
  const recs = L.rorder.map(k => L.records[k]).filter(r => r.question === id && isCurrent(L, r));
  const results = recs.filter(r => r.kind === 'result');
  // an imported settlement is the backlog's word, not evidence filed here
  // (round g-3 G3-8: "no current result yet" read as work still expected)
  const q = L.q[id];
  if (!results.length && q && !q.adopted && q.imported_decision) return `no: settled by an imported decision (${q.imported_decision.decision}, the backlog's word); no result is recorded here`;
  if (!results.length) return 'no: no current result yet';
  const reviews = recs.filter(v => v.kind === 'review' && SUPPORTS.includes(v.verdict) && results.some(r => r.id === v.target));
  if (!reviews.length) return `no: no supporting review of ${results.map(r => r.id).join(', ')} yet`;
  const ok = reviews.find(v => !dependence(L.records[v.target], v));
  if (ok) return `yes: ${ok.id} (${ok.verdict} ${ok.target})`;
  return 'no: ' + reviews.map(v => dependence(L.records[v.target], v)).join('; ');
}

// beyondScope: how an identity gets past its questions (G2-5): a delegate
// whose claims include q, minted by its parent (a coordinator) or by the
// person who paired it; or a person files it.
function beyondScope(who, q) {
  const from = who.coordinator ? `your coordinator ${who.coordinator} (if its claims cover ${q}) or the person` : 'the person who paired or minted you';
  return `ask ${from} for a delegate whose Grove claims include ${q}: slop delegate pair <name> --store <lab> --level interact --claims grove='{"role":"${who.role}","questions":["${q}"],"provider":…,"model":…}' (then slop auth pair <code>); or a person files it`;
}

// covers: is question q inside an identity's scope?
function covers(L, scope, q) {
  if (!scope || !(scope.questions || []).length) return true;
  return scope.questions.some(s => s === q || (scope.subtree && under(L, q, s)));
}

// ------------------------------------------------------------------ events and contributors
// events: the lab's history, derived (design open question 9): every record,
// correction, withdrawal, question, link, direction and adoption carries
// when and by whom, so the log is read from them; nothing writes an event.
// Oldest first. at is what the document holds: ms since 1970, or an
// imported date as text.
const atMs = at => typeof at === 'number' ? at : at ? (Date.parse(at) || 0) : 0;
function events(L) {
  const E = [];
  // assistant: the assistant in the lab's page wrote it, for its person (by)
  const add = (at, by, type, text, ref, question, assistant) => E.push(Object.assign({ at: at == null ? null : at, by: by || null, type, text, ref: ref || null, question: question || null }, assistant ? { assistant: true } : {}));
  const byOf = r => (r.by || []).map(b => b.label || b.id).join(', ') || null;
  for (const id of L.order) {
    const q = L.q[id];
    add(q.at, q.by, 'question', `${id} added${q.parent ? ' under ' + q.parent : ''}: ${q.title}`, id, id, q.assistant);
    if (q.imported_decision) add(q.imported_decision.at, q.imported_decision.by, 'import', `${id} imported as ${L.config.settled} (${q.imported_decision.decision})`, q.imported_decision.decision, id);
    if (q.adopted) add(q.adopted.at, q.adopted.by, 'adopt', `adopted ${q.adopted.decision}: ${id} is ${q.state}`, q.adopted.decision, id);
  }
  for (const id of L.rorder) {
    const r = L.records[id];
    if (r.kind === 'question') continue;   // the question event says it
    const what = r.outcome || r.verdict || r.action || r.phase;
    const text = r.supersedes ? `${r.id} corrects ${r.supersedes} (${r.kind} on ${r.question}): ${r.title}`
      : `${r.kind} ${r.id} on ${r.question}${what ? ' (' + what + (r.target ? ' ' + r.target : '') + ')' : ''}: ${r.title}`;
    add(r.at, byOf(r), r.supersedes ? 'correct' : 'record', text, r.id, r.question, assisted(r));
  }
  for (const w of Object.values(L.withdrawn)) { const r = L.records[w.record]; add(w.at, w.by, 'withdraw', `withdrew ${w.record}: ${w.why}`, w.record, r && r.question, w.assistant); }
  for (const l of Object.values(L.links)) add(l.at, l.by, 'link', `${l.origin} ${l.verb} ${l.target}: ${l.reason}`, l.origin, l.origin, l.assistant);
  for (const d of Object.values(L.directions)) add(d.at, d.by, 'direction', `direction ${d.id} from ${d.person}${d.quote ? ': “' + d.quote + '”' : d.title ? ': ' + d.title : ''}`, d.id, (d.questions || [])[0]);
  return E.map((e, i) => [e, i]).sort((a, b) => atMs(a[0].at) - atMs(b[0].at) || a[1] - b[1]).map(x => x[0]);
}

// contributors: who filed the lab's records, as the records say (by, and
// for an identity its delegate's disclosure in tools): the identities a
// page can show without reading slop's delegates.
function contributors(L) {
  const C = {};
  for (const id of L.rorder) {
    const r = L.records[id];
    for (const b of r.by || []) {
      const c = C[b.id] || (C[b.id] = { id: b.id, label: b.label || b.id, roles: [], parent: b.parent || null, lineage: b.lineage || [], model: null, records: 0, kinds: {}, questions: [], first: r.at, last: r.at });
      for (const x of b.roles || []) if (!c.roles.includes(x)) c.roles.push(x);
      c.records++; c.kinds[r.kind] = (c.kinds[r.kind] || 0) + 1;
      if (!c.questions.includes(r.question)) c.questions.push(r.question);
      const t = (r.tools || []).find(x => x && x.kind === 'model');
      // an identity's disclosure is its model; a person's record that used AI (the page's assistant) counts as assisted
      if (t && r.ai_use === 'used') { if (ROLES.some(x => (b.roles || []).includes(x))) c.model = [t.provider, t.name].filter(Boolean).join(' ') + (t.client ? ' · ' + t.client : ''); else c.assisted = (c.assisted || 0) + 1; }
      if (atMs(r.at) >= atMs(c.last)) c.last = r.at;
    }
  }
  return Object.values(C).map(c => Object.assign(c, { kind: c.roles.some(x => x === 'person' || x === 'import' || x === 'assistant') ? 'person' : ROLES.some(x => c.roles.includes(x)) ? 'identity' : 'other' }));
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
  if (typeof c.states !== 'object' || !Object.keys(c.states).length) fail('invalid_argument', 'config.states must name at least one state', { fix: "states: { open: 'no result yet', settled: 'settled by an adopted decision' }" });
  for (const k of ['initial', 'settled', 'reopened']) if (!(c[k] in c.states)) fail('invalid_argument', `config.${k} '${c[k]}' is not one of the states`, { fix: `states: ${Object.keys(c.states).join(', ')}` });
  if (!['decision', 'curation'].includes(c.settleBy)) unknown('settleBy', c.settleBy, ['decision', 'curation']);
  if (!['sessions', 'people'].includes(c.adopters)) unknown('adopters value', c.adopters, ['sessions', 'people']);
  if (c.group !== null && !(c.group in c.states)) fail('invalid_argument', `config.group '${c.group}' is not one of the states`, { fix: 'group: null, or a state such as track' });
  for (const k of ['outcomes', 'verdicts', 'fields']) if (!Array.isArray(c[k])) fail('invalid_argument', `config.${k} must be a list`, { fix: `${k}: [${(DEFAULT_CONFIG[k] || []).map(x => `'${x}'`).join(', ')}]` });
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
  if (settling && !t.imp && !(who.kind === 'person' && !who.agent && L.config.settleBy === 'curation')) {
    fail('permission_denied', `a question becomes ${L.config.settled} only through an adopted decision`,
      { fix: who.kind === 'person' ? `record a decision with a result and an independent review as its basis, then adopt it in the workbench` : `record a decision and ask the person to adopt it` });
  }
  if (fields.parent) { qOr(L, fields.parent, 'parent question'); if (fields.parent === id || under(L, fields.parent, id)) fail('invalid_argument', `${id} cannot be under ${fields.parent}: that is a loop`, { fix: `${fields.parent} is ${id} or under it: pick a parent outside ${id}` }); }
  // an identity writes inside its questions: a new question where it is
  // put (under one of them, or one of them); an existing one where it is
  // now (one of them, or under one), and moved only to under one of them
  if (who.kind === 'identity') {
    const outside = k => fail('permission_denied', `${k} is outside ${who.label}'s questions (${(who.scope.questions || []).join(', ')}${who.scope.subtree ? ' and everything under them' : ''})`, { fix: beyondScope(who, k) });
    if (!q) { if (!covers(L, who.scope, fields.parent || id) && !covers(L, who.scope, id)) outside(id); }
    else {
      if (!covers(L, who.scope, id) && !(q.parent && covers(L, who.scope, q.parent))) outside(id);
      if ('parent' in fields && fields.parent !== q.parent && !covers(L, who.scope, fields.parent)) {
        if (fields.parent) outside(fields.parent);
        fail('permission_denied', `${who.label} cannot move ${id} to the lab's top level: its questions are ${who.scope.questions.join(', ')}`, { fix: `give ${id} a parent among them, or a person moves it` });
      }
    }
  }
  if (!q) {
    if (!fields.title) fail('invalid_argument', `new question ${id} needs a title`, { fix: `q add ${id} --parent … --title '…'` });
    const nq = Object.assign({ id, parent: null, title: '', state: L.config.initial }, clone(fields), { n: bump(t, 'questions'), at: t.imp && fields.at ? fields.at : t.now, by: who.id }, who.agent ? { assistant: true } : {});
    L.q[id] = nq; L.order.push(id);
    t.put('q/' + id, nq);
    return clone(nq);
  }
  delete fields.at;
  // an import updates a question's fields; it does not unsettle it, nor
  // move it backwards (round g-1 P-8): see forward
  if (t.imp && fields.state !== undefined && fields.state !== q.state) {
    if (settlement(q)) {   // settled stay settled; a backlog that disagrees is a conflict to report
      if (fields.state !== L.config.settled) (t.conflicts = t.conflicts || []).push(Object.assign({ id, state: q.state, backlog: fields.state }, q.adopted ? { adopted: q.adopted.decision } : { imported_decision: q.imported_decision.decision }));
      delete fields.state;
    } else if (fields.state === L.config.settled) delete fields.state;   // the import's decision settles it (moved is reported there)
    else if (!forward(L, q.state, fields.state)) {
      (t.kept = t.kept || []).push({ id, state: q.state, backlog: fields.state });
      delete fields.state;
    }
  }
  Object.assign(q, clone(fields));
  t.put('q/' + id, q);
  return clone(q);
}

// forward: is state b later than a in the lab's states? config.states lists
// a lab's states in the order work moves through them (a backlog's: idea,
// prep, decision, ready, queued, running, done); that order is the state
// machine an import follows: it moves an unsettled question only forward,
// so a question an agent set to running stays running when the backlog
// still says queued. Settling is not forward: only a decision settles. A
// state the order does not have (removed from config) may move anywhere.
function forward(L, a, b) {
  const order = Object.keys(L.config.states);
  const i = order.indexOf(a), j = order.indexOf(b);
  if (b === L.config.settled) return false;
  return i < 0 || j > i;
}

function contributor(who, roles) {
  const c = { id: who.id, label: who.label, roles: roles || [who.role], lineage: (who.lineage || []).filter(x => x !== who.id) };
  if (who.parent) c.parent = who.parent;
  return c;
}

function recordAdd(t, a) {
  const L = t.L, who = t.who, kind = a.kind;
  if (!KINDS.includes(kind)) unknown('record kind', kind, KINDS);
  if (who.agent && a.by !== undefined) fail('permission_denied', "the assistant files as the person it works for: who the work is by is not the assistant's to set", { fix: 'leave by out; the record names your person, with the role assistant' });
  const allowed = COMMON.concat(BY_KIND[kind], who.kind === 'person' && !who.agent ? PERSON_FIELDS : [], t.imp ? IMPORT_FIELDS : []);
  for (const k of Object.keys(a)) if (!allowed.includes(k)) {
    const n = near(k, allowed);
    fail('invalid_argument', `a ${kind} record has no field '${k}'${n ? `; did you mean '${n}'?` : ''}`, { near: n || undefined, fix: `fields: ${allowed.join(', ')}` });
  }
  if (!a.title) fail('invalid_argument', `a ${kind} record needs a title`, { fix: `record('${kind}', '${a.question || 'T6'}', { title: '…' })` });
  if (who.kind === 'identity') {
    const role = ROLE[who.role];
    if (!role.kinds.includes(kind)) fail('permission_denied', `the role '${who.role}' may not file a ${kind}`, { fix: kind === 'review' ? 'reviews come from an identity with the role review or evaluator, a coordinator, or a person' : `the role ${who.role} files: ${role.kinds.join(', ')}` });
    if (!covers(L, who.scope, a.question)) fail('permission_denied', `${a.question} is outside ${who.label}'s questions (${(who.scope.questions || []).join(', ')}${who.scope.subtree ? ' and everything under them' : ''})`, { fix: beyondScope(who, a.question) });
    if (kind === 'review' && (who.scope.targets || []).length && !who.scope.targets.includes(a.target)) fail('permission_denied', `${who.label} reviews only ${who.scope.targets.join(', ')}`, { fix: `--target ${who.scope.targets[0]}${who.scope.targets.length > 1 ? ' (or ' + who.scope.targets.slice(1).join(', ') + ')' : ''}` });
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
    if (a.target !== qid) { const tg = recOr(L, a.target); if (tg.question !== qid) fail('invalid_argument', `review target ${tg.id} is on ${tg.question}, not ${qid}`, { fix: `file the review on ${tg.question}: rec add review ${tg.question} --target ${tg.id} …` }); }
    else if (!a.revision) fail('invalid_argument', 'a review of the question itself needs the revision it reviewed', { fix: `--revision <the question's revision>, or --target the record you reviewed (rec ls ${qid})` });
  }
  if (kind === 'decision') {
    if (!['resolve', 'reopen'].includes(a.action)) unknown('decision action', a.action, ['resolve', 'reopen']);
    if (!t.imp || !a.imported) {
      if (!Array.isArray(a.basis) || !a.basis.length) fail('invalid_argument', 'a decision needs a basis', { fix: "basis: ['r0007', 'r0009'] (a result and a supporting review)" });
      for (const b of a.basis) { const r = recOr(L, b); if (r.question !== qid) fail('invalid_argument', `basis ${b} is on ${r.question}, not ${qid}`, { fix: `a decision rests on records of its own question: rec ls ${qid}` }); }
    }
  }
  if (a.imported && !t.imp) fail('permission_denied', 'only lab.import records imported decisions', { fix: 'leave imported out' });
  // importing again: a question an import already settled keeps its decision
  // (any adopted question: a decision the lab adopted is not replaced by the backlog's)
  if (a.imported && kind === 'decision' && settlement(L.q[qid])) return recordView(L, L.records[settlement(L.q[qid]).decision]);
  // contributors, tools and AI use
  let by, tools = a.tools, ai = a.ai_use;
  if (who.kind === 'identity') {
    by = [contributor(who)];
    const role = ROLE[who.role];
    if (role.aiUse === 'none') { ai = 'none'; tools = a.tools || []; } else { ai = 'used'; tools = [Object.assign({ kind: 'model' }, who.disclose)]; }
    if (a.tools || (a.ai_use && a.ai_use !== ai)) fail('invalid_argument', `${who.label}'s tools and AI use come from its delegate's Grove claims`, { fix: 'leave tools and ai_use out' });
  } else if (who.agent) {
    // the page's assistant: the person's record, disclosed as the assistant's work, whatever the page sent
    if (a.ai_use && a.ai_use !== 'used') fail('invalid_argument', 'what the assistant files says AI was used (ai_use: used)', { fix: 'leave ai_use out' });
    by = [contributor(who, ['assistant'])];
    ai = 'used';
    tools = [clone(ASSISTANT)].concat((a.tools || []).filter(x => x && typeof x === 'object' && x.name !== ASSISTANT.name).map(clone));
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
  const said = t.imp ? { warnings: [], notes: [] } : recordWarnings(L, r);
  // an imported decision settles its question (design 14.1)
  if (kind === 'decision' && r.imported) {
    const q = L.q[qid];
    q.imported_decision = { decision: r.id, by: who.id, at: r.at };
    q.state = r.action === 'resolve' ? L.config.settled : L.config.reopened;
    t.put('q/' + qid, q);
  }
  const view = recordView(L, r);
  if (said.warnings.length) view.warnings = said.warnings;
  if (said.notes.length) view.notes = said.notes;
  return view;
}

// preflight: what record.add with dry answers: the record it would file
// (nothing is written), and for a review or a decision whether it would
// count for adopting, with the rule applied.
function preflight(L, r) {
  const out = { dry: true, kind: r.kind, question: r.question, would_be: r.id, warnings: r.warnings || [], notes: r.notes || [] };
  if (r.kind === 'review') {
    const p = reviewProblem(L, r);
    out.counts = SUPPORTS.includes(r.verdict) ? (p ? `no: ${p}` : `yes: it would count for adopting ${r.target}${L.records[r.target] ? ` (${authorWords(L.records[r.target], r)})` : ''}`) : `no: a ${r.verdict} review is not a basis for adopting (it can dispute)`;
  }
  if (r.kind === 'decision') {
    const p = adoptProblems(L, r);
    out.counts = p.length ? `no: it could not be adopted: ${p.join('; ')}` : 'yes: a person could adopt it in the lab\'s page';
  }
  if (out.counts) out.rule = INDEPENDENT_RULE;
  return out;
}
// authorWords: who wrote A and V, and why they are independent.
function authorWords(A, V) {
  const a = (A.by || [])[0] || {}, v = (V.by || [])[0] || {};
  return `${v.label || v.id} is not ${a.label || a.id}, not minted from it${a.parent ? `, and not minted under ${a.parent}, the delegate that minted it` : ''}`;
}

// recordWarnings: what a record filed as asked will not do (warnings, round
// g-1 P-2), and what is usually filed with it (notes, P-9). The record is
// filed; the caller is told now, not at adoption.
function recordWarnings(L, r) {
  const W = [], N = [];
  if (r.kind === 'review') {
    const p = reviewProblem(L, r);
    if (p) W.push(`this review will not count for adopting ${r.target}: ${p} (independence: ${INDEPENDENT})`);
  }
  if (r.kind === 'decision') {
    const p = adoptProblems(L, r);
    if (p.length) W.push(`this decision cannot be adopted as it stands: ${p.join('; ')} (independence: ${INDEPENDENT})`);
  }
  if (r.kind === 'result' && !L.rorder.some(k => L.records[k].kind === 'attempt' && L.records[k].question === r.question)) {
    N.push(`no attempt is filed on ${r.question}: work is filed as an attempt (what was done: rec add attempt ${r.question} --title … --phase reported) and a result (what was found)`);
  }
  return { warnings: W, notes: N };
}

function ownOr(t, r) {
  const who = t.who;
  if (who.kind === 'identity' && ROLE[who.role].own && !byIds(r).includes(who.id)) fail('permission_denied', `${r.id} is not ${who.label}'s record`, { fix: 'an identity corrects and withdraws only its own records' });
}

function recordCorrect(t, a) {
  const L = t.L;
  const old = recOr(L, a.id);
  if (L.succ[a.id]) fail('conflict', `${a.id} is already superseded by ${L.succ[a.id]}`, { fix: `correct ${current(L, a.id).id}, the current version` });
  if (L.withdrawn[a.id]) fail('conflict', `${a.id} is withdrawn`, { fix: 'file a new record instead' });
  if (old.kind === 'question') fail('invalid_argument', `${a.id} made question ${old.question}: change the question with question.put`, { fix: `q set ${old.question} --value title=…` });
  ownOr(t, old);
  const base = {};
  // the correction is its corrector's: their own tools and AI use, never
  // the original's (round g-5 G5-3: a person's correction kept the page
  // assistant's "AI used" and its tool)
  for (const k of COMMON.concat(BY_KIND[old.kind])) if (old[k] !== undefined && !['tools', 'ai_use'].includes(k)) base[k] = clone(old[k]);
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
  if (L.withdrawn[r.id]) fail('conflict', `${r.id} is already withdrawn`, { fix: `rec show ${r.id} says why` });
  ownOr(t, r);
  const w = Object.assign({ record: r.id, why: a.why, by: t.who.id, at: t.now }, t.who.agent ? { assistant: true } : {});
  L.withdrawn[r.id] = w;
  t.put('withdrawals/' + r.id, w);
  return recordView(L, r);
}

function linkAdd(t, a) {
  const L = t.L;
  qOr(L, a.origin); qOr(L, a.target);
  if (!VERB.test(a.verb || '')) fail('invalid_argument', `a link's verb is a lowercase word (got '${a.verb}')`, { fix: "link('T3b', 'extends', 'T3', { reason, source })" });
  if (!a.reason) fail('invalid_argument', `link ${a.origin} ${a.verb} ${a.target} has no reason`, { fix: "{ reason: 'why it holds, one sentence', source: 'where it is shown' }" });
  if (t.who.kind === 'identity' && !covers(L, t.who.scope, a.origin)) fail('permission_denied', `${a.origin} is outside ${t.who.label}'s questions (${(t.who.scope.questions || []).join(', ')}): a link starts from one of them`, { fix: beyondScope(t.who, a.origin) });
  const key = linkKey(a.origin, a.verb, a.target);
  const ex = L.links[key];
  const l = ex ? Object.assign(ex, { reason: a.reason, source: a.source || ex.source || null })
    : Object.assign({ origin: a.origin, verb: a.verb, target: a.target, reason: a.reason, source: a.source || null, by: t.who.id, at: t.now }, t.who.agent ? { assistant: true } : {});
  L.links[key] = l;
  t.put('links/' + key, l);
  return clone(l);
}

function linkRm(t, a) {
  const key = linkKey(a.origin, a.verb, a.target);
  if (!t.L.links[key]) fail('not_found', `no link ${a.origin} ${a.verb} ${a.target}`, { fix: `link ls --origin ${a.origin} lists its links` });
  if (t.who.kind === 'identity' && !covers(t.L, t.who.scope, a.origin)) fail('permission_denied', `${a.origin} is outside ${t.who.label}'s questions (${(t.who.scope.questions || []).join(', ')}): a link starts from one of them`, { fix: beyondScope(t.who, a.origin) });
  delete t.L.links[key];
  t.del('links/' + key);
  return { removed: key };
}

function directionAdd(t, a) {
  const L = t.L;
  if (typeof a.id !== 'string' || !ID.test(a.id)) fail('invalid_argument', `a direction id is a letter or digit, then letters, digits, _ . - (got '${a.id}')`, { fix: 'an id such as dir-2026-11-timing' });
  if (!a.person) fail('invalid_argument', 'a direction needs the person who gave it', { fix: "{ person: 'Manuel', date, role, quote or title, questions: [...] }" });
  for (const k of a.questions || []) qOr(L, k);
  const old = L.directions[a.id];   // recorded again (an import): keeps who recorded it first, and when
  const d = { id: a.id, person: a.person, date: a.date || null, role: a.role || null, quote: a.quote || null, title: a.title || null, account: a.account || null, questions: a.questions || [], by: old ? old.by : t.who.id, at: old ? old.at : t.now };
  L.directions[a.id] = d;
  t.put('directions/' + a.id, d);
  return clone(d);
}

const ADOPT_FIX = `cite a current result and a supporting review of it by an independent contributor (${INDEPENDENT.replace(/^a review counts for adopting a result only if its author is independent of the result's: /, '')}); then a person adopts it in the lab's page`;

// adopt: the one way to settle a question (design 9.7). The caller checks
// that who may adopt at all; this checks the decision.
function adopt(t, a) {
  const L = t.L;
  const q = qOr(L, a.question);
  const d = current(L, a.decision);
  if (d.kind !== 'decision' || d.question !== q.id) fail('invalid_argument', `${a.decision} is not a decision on ${q.id}`, { fix: `rec ls ${q.id} --kind decision lists its decisions` });
  if (L.withdrawn[d.id]) fail('conflict', `${d.id} is withdrawn`, { fix: 'record a new decision' });
  const problems = adoptProblems(L, d);
  if (problems.length) fail('invalid_argument', `decision ${d.id} cannot resolve ${q.id}: ${problems.join('; ')}`, { fix: ADOPT_FIX, problems });
  q.adopted = { decision: d.id, by: t.who.id, at: t.now };
  q.state = d.action === 'resolve' ? L.config.settled : L.config.reopened;
  t.put('q/' + q.id, q);
  return Object.assign(clone(q), { flags: flags(L, q.id) });
}

module.exports = {
  fail, near, unknown, clone, DEFAULT_CONFIG, KINDS, ROLES, ROLE, RANK, ID,
  empty, load, flags, node, find, records, links, brief, check, page, exportText, current, isCurrent, covers, dependence,
  events, contributors, atMs, waiting,
  reviewProblem, adoptProblems, independentReview, attention, INDEPENDENT, INDEPENDENT_RULE, forward, preflight, ASSISTANT, assisted,
  tx, setConfig, questionPut, recordAdd, recordCorrect, recordWithdraw, linkAdd, linkRm, directionAdd, adopt,
};
