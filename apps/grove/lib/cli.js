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
const qrow = q => ({ id: q.id, parent: q.parent || '', state: q.state + (q.adopted && q.adopted.imported ? ' (imported)' : ''), flags: (q.flags || []).join(',') + (q.waiting ? ` (${q.waiting.join(', ')})` : ''), title: q.title });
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

module.exports = { app, run, say, clean, qrow, rrow, kv: grove.kv };
