// The lab: slop grove <lab> lab <verb>.
const cli = require('../lib/cli.js');

function check() { return cli.run(a => a.check()); }
__verb__('check', { parents: ['lab'], short: 'What breaks the invariants (empty when none)' });

function exportLab(format, root) { return cli.run(a => a.export(cli.clean({ format, root }))); }
__verb__('exportLab', { name: 'export', parents: ['lab'], short: 'The lab as Markdown: tree (TREE.md), page or pages', output: 'text', fields: {
  format: { type: 'choice', choices: ['tree', 'page', 'pages'], default: 'tree', help: 'What to write' },
  root: { help: 'Only this question and what is under it (page: the question)' },
} });

function config() { return cli.run(a => a.config()); }
__verb__('config', { parents: ['lab'], short: "The lab's vocabulary: states, outcomes, verdicts, fields" });

function set(value) { return cli.run(a => a.configure(cli.kv(value) || {})); }
__verb__('set', { parents: ['lab'], short: 'Change a setting: title, adopters (sessions or people), settleBy, initial, settled, reopened', fields: {
  value: { type: 'stringList', required: true, help: 'name=value, e.g. adopters=people' },
} });

function schema() { return cli.run(a => a.schema().ops.map(o => ({ op: o.name, level: o.level, read: o.read, person: o.person, doc: o.doc }))); }
__verb__('schema', { parents: ['lab'], short: 'The operations agents can call, with who may' });

function whoami() { return cli.run(a => a.whoami()); }
__verb__('whoami', { parents: ['lab'], short: "How this lab sees you: a person, an identity (your delegate's Grove claims: role, questions, model), or a guest" });

function brief(question) { return cli.run(a => a.brief(question)); }
__verb__('brief', { parents: ['lab'], short: 'The Markdown brief an agent is given for a question', output: 'text', fields: { question: { argument: true, help: 'The question' } } });

function importBacklog(text, root, apply) {
  const p = require('../lib/backlog.js').parse(text, cli.clean({ root }));
  return cli.run(a => {
    const res = a.import(p, { dry: !apply });
    return Object.assign({ parsed: p.counts }, res);
  });
}
__verb__('importBacklog', { name: 'import-backlog', parents: ['lab'], short: "Import a BACKLOG.md (dry unless --apply): --text \"$(cat BACKLOG.md)\"", fields: {
  text: { required: true, help: "The backlog's Markdown (verbs read no files: pass \"$(cat BACKLOG.md)\")" },
  root: { default: 'BACKLOG', help: 'The id of the root question' },
  apply: { type: 'bool', help: 'Write it (without: report what would be written)' },
} });
