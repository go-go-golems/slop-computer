// expected-backlog.cjs GROVE_DIR BACKLOG.md: what importing BACKLOG.md must
// give, computed by Grove's own parser (lib/backlog.js) on the host: every
// question's parent and final state (settled ones: done), and the counts.
const [dir, file] = process.argv.slice(2);
const { parse } = require(require('path').resolve(dir, 'lib/backlog.js'));
const p = parse(require('fs').readFileSync(file, 'utf8'), {});
const q = {};
const settled = new Set(p.steps.filter(s => s.op === 'record.add' && s.args.imported).map(s => s.args.question));
for (const s of p.steps) if (s.op === 'question.put') q[s.args.id] = { parent: s.args.set.parent || null, state: settled.has(s.args.id) ? 'done' : s.args.set.state, title: s.args.set.title };
console.log(JSON.stringify({ root: p.root, title: p.title, counts: p.counts, questions: q }, null, 1));
