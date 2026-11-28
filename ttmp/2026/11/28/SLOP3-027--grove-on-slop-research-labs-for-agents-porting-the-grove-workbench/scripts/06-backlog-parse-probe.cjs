// SLOP3-027 G1: what the backlog parser makes of a BACKLOG.md (the probe run while writing
// apps/grove/lib/backlog.js): counts, every question with its parent and state, T6's and
// F35's fields, the links and the directions.
//   node 06-backlog-parse-probe.cjs <apps/grove dir> <BACKLOG.md>
'use strict';
const fs = require('node:fs'), path = require('node:path');
const b = require(path.resolve(process.argv[2], 'lib/backlog.js'));
const p = b.parse(fs.readFileSync(process.argv[3], 'utf8'), { root: 'CW' });
console.log(JSON.stringify(p.counts), p.steps.length, 'steps');
const qs = p.steps.filter(s => s.op === 'question.put');
console.log(qs.map(s => s.args.id + ':' + (s.args.set.parent || '') + ':' + (s.args.set.state || '')).join(' '));
for (const id of ['T6', 'F35']) { const q = qs.find(s => s.args.id === id); if (q) console.log(id, JSON.stringify(q.args.set, null, 1)); }
console.log(p.steps.filter(s => s.op === 'link.add').map(s => s.args.origin + '>' + s.args.target).join(' '));
console.log(JSON.stringify(p.steps.filter(s => s.op === 'direction.add').map(s => ({ id: s.args.id, person: s.args.person, questions: s.args.questions }))));
