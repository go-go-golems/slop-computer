// SLOP3-027 G1 gate, offline: parse a BACKLOG.md with apps/grove/lib/backlog.js, import it
// into an in-memory lab through the real operation table (lib/ops.js, lib/rules.js), and
// write the lab's TREE.md and the plan's counts.
//   node 05-backlog-to-tree.cjs <apps/grove dir> <BACKLOG.md> <out dir>
'use strict';
const fs = require('node:fs'), path = require('node:path');
const [app, file, out] = process.argv.slice(2);
const R = require(path.resolve(app, 'lib/rules.js'));
const ops = require(path.resolve(app, 'lib/ops.js'));
const backlog = require(path.resolve(app, 'lib/backlog.js'));
const grove = require(path.resolve(app, 'lib/grove.js'));
const docs = new Map(); let rev = 0, now = Date.UTC(2026, 10, 28), model = null;
const list = c => [...docs.entries()].filter(([p]) => p.startsWith(c + '/') && p.split('/').length === 2).map(([, d]) => d);
const env = {
  lab: ctx => (model && model.rev === ctx.rev) ? model : (model = R.load(list, p => docs.get(p) || null, ctx.rev)),
  meta: () => ({ store: 'lab-cw', rev, app: 'grove', version: 'local' }),
  commit(ctx, t) { const ws = t.list(); if (!ws.length) return; for (const w of ws) w.rm ? docs.delete(w.path) : docs.set(w.path, w.data); rev++; model = t.L; model.rev = rev; },
};
const me = { id: 'usr_me', name: 'me', level: 'owner', via: { door: 'cli', kind: 'token', token: 'tok_me' } };
const app_ = grove.create({ call: (a, x) => ops.dispatch(env, { visitor: me, now: ++now, rev }, x.op, x.args) });
const p = backlog.parse(fs.readFileSync(file, 'utf8'), { root: 'CW' });
const dry = app_.import(p);
const res = app_.import(p, { dry: false });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'TREE.md'), app_.export({ format: 'tree' }));
fs.writeFileSync(path.join(out, 'pages-T6.md'), app_.export({ format: 'page', root: 'T6' }));
const summary = { parsed: p.counts, dry: { counts: dry.counts, writes: dry.writes, errors: dry.check }, applied: res, check: app_.check(), states: {} };
for (const q of app_.find()) summary.states[q.state] = (summary.states[q.state] || 0) + 1;
fs.writeFileSync(path.join(out, 'import-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ parsed: p.counts, applied: res.counts, states: summary.states, checkErrors: summary.check.filter(x => x.level === 'error').length, warnings: summary.check.filter(x => x.level !== 'error').length }));
