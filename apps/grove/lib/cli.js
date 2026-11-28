// cli.js: what Grove's verbs share. Each verb makes the library over the
// board it runs on (require("slop").board()), calls one method, and returns
// rows for --format, or text.
'use strict';
const grove = require('./grove.js');

const app = () => grove.create(require('slop').board());
// run calls f with the library; an error's fix goes into the message the CLI prints.
function run(f) {
  try { return f(app()); } catch (e) {
    if (e && e.extra && e.extra.fix && !String(e.message).includes(e.extra.fix)) e.message += ` (fix: ${e.extra.fix})`;
    throw e;
  }
}
const clean = o => { const r = {}; for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) r[k] = v; return r; };
const qrow = q => ({ id: q.id, parent: q.parent || '', state: q.state, flags: (q.flags || []).join(','), title: q.title });
const rrow = r => ({
  id: r.id, kind: r.kind, question: r.question,
  what: r.outcome || (r.verdict ? `${r.verdict} ${r.target}` : '') || r.action || r.phase || '',
  by: (r.by || []).map(b => b.label || b.id).join(', '), ai: r.ai_use,
  status: r.withdrawn ? 'withdrawn' : r.superseded_by ? 'superseded by ' + r.superseded_by : 'current', title: r.title,
});

module.exports = { app, run, clean, qrow, rrow, kv: grove.kv };
