// cli.js: what Grove's verbs share. Each verb makes the library over the
// board it runs on (require("slop").board()), calls one method, and returns
// rows for --format, or text.
'use strict';
const grove = require('./grove.js');

const app = () => grove.create(require('slop').board());
// run calls f with the library. An actor's refusal arrives with its code and
// e.extra (the fix and the values it allows); slop prints the fix under the
// message (client.Describe), so run passes the error on as it is.
function run(f) { return f(app()); }
const clean = o => { const r = {}; for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) r[k] = v; return r; };
// qrow: a question as q ls and q set answer it. state and flags are the
// values (a script compares them); state_note and flags_note say what a
// person reading the table needs (round g-4 G4-5: "done (imported)" in state
// broke a check for state == "done").
const qrow = q => ({ id: q.id, parent: q.parent || '', state: q.state, flags: (q.flags || []).join(','), title: q.title,
  state_note: !q.adopted && q.imported_decision ? `imported (${q.imported_decision.decision}), not adopted` : '',
  flags_note: (q.waiting || []).join(', ') });
const rrow = r => ({
  id: r.id, kind: r.kind, question: r.question,
  what: r.outcome || (r.verdict ? `${r.verdict} ${r.target}` : '') || r.action || r.phase || '',
  by: (r.by || []).map(b => b.label || b.id).join(', '), ai: r.ai_use,
  status: r.withdrawn ? 'withdrawn' : r.superseded_by ? 'superseded by ' + r.superseded_by : 'current', title: r.title,
});

// say prints what the lab said about a record it filed: warnings (it will
// not count as asked: an un-independent review, a decision adopting would
// refuse) and notes (what is usually filed with it). stderr, so --format
// output stays the record.
function say(r) {
  for (const w of (r && r.warnings) || []) console.warn('warning: ' + w);
  for (const n of (r && r.notes) || []) console.warn('note: ' + n);
}

// overview: the lab in one call (round g-5 G5-4: agents asked "what is
// decided and what is open" tried lab snapshot, actor calls and the source).
// One row per line, so the table reads and -o json is data. section is
// states (how many in each), settled (adopted or imported), waiting
// (adoptable or blocked, why), person (a question in the decision state),
// errors (how many invariant problems: lab check lists them), flagged, or
// recent (the last records). It reads the lab's data (find, config,
// attention, records), never lab check's sentences.
function overview(a, last) {
  const qs = a.find({}), cfg = a.config(), at = a.attention(), rows = [];
  const row = (section, id, question, state, note) => rows.push({ section, id, question: question || '', state: state || '', note: note || '' });
  const n = {}; for (const q of qs) n[q.state] = (n[q.state] || 0) + 1;
  for (const st of Object.keys(cfg.states)) if (n[st]) row('states', st, '', st, `${n[st]} question${n[st] === 1 ? '' : 's'}: ${cfg.states[st]}`);
  const settled = qs.filter(q => q.state === cfg.settled);
  const adopted = settled.filter(q => q.adopted).length, imported = settled.filter(q => !q.adopted && q.imported_decision).length;
  row('settled', cfg.settled, '', cfg.settled, `${adopted} adopted in the page, ${imported} imported from the backlog (not adopted here)${settled.length - adopted - imported ? `, ${settled.length - adopted - imported} otherwise` : ''}`);
  for (const w of at.waiting) row('waiting', w.decision, w.question, '', w.adoptable ? `adoptable (${w.action}): a person adopts it in the lab's page · ${w.title}` : `blocked (${w.action}): ${w.problems.join('; ')} · ${w.title}`);
  for (const k of at.decision_state) row('person', k, k, 'decision', 'in the decision state: the person decides');
  const errors = a.check().filter(c => c.level === 'error').length;
  if (errors) row('errors', String(errors), '', '', `${errors} invariant problem${errors === 1 ? '' : 's'}: lab check lists them`);
  for (const f of at.flagged) row('flagged', f.id, f.id, f.state, f.flags.join(', ') + ' · ' + f.title);
  for (const r of a.records({ last: last || 8 }).slice().reverse()) row('recent', r.id, r.question, '', `${r.kind}${r.outcome ? ' (' + r.outcome + ')' : r.verdict ? ' (' + r.verdict + ' ' + r.target + ')' : r.action ? ' (' + r.action + ')' : ''} by ${(r.by || []).map(b => (b.label || b.id) + ((b.roles || []).includes('assistant') ? ' (assistant)' : '')).join(', ')}: ${r.title}`);
  return rows;
}

module.exports = { app, run, say, clean, qrow, rrow, overview, kv: grove.kv };
