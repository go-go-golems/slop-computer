// Questions: slop grove <lab> q <verb>.
const cli = require('../lib/cli.js');

function ls(state, flag, under, parent) { return cli.run(a => a.find(cli.clean({ state, flag, under, parent })).map(cli.qrow)); }
__verb__('ls', { parents: ['q'], short: 'List questions (filters combine)', fields: {
  state: { help: 'Only this state (slop grove <lab> lab config lists them)' },
  flag: { help: 'Only questions with this flag: disputed, decision-waiting, fresh-review-needed' },
  under: { help: 'Only questions under this one' },
  parent: { help: 'Only direct children of this one' },
} });

function show(id) { return cli.run(a => a.node(id)); }
__verb__('show', { parents: ['q'], short: 'A question: fields, flags, path, children, links, record counts', fields: { id: { argument: true, help: 'The question' } } });

function add(id, parent, title, summary, next, source) { return cli.qrow(cli.run(a => a.question(id, cli.clean({ parent, title, summary, next, source })))); }
__verb__('add', { parents: ['q'], short: 'Add a question', fields: {
  id: { argument: true, help: 'Its id: a letter or digit, then letters, digits, _ . -' },
  parent: { help: 'The question it is under (leave it out for a top-level question)' },
  title: { required: true, help: 'One line' },
  summary: { help: 'What would settle it' }, next: { help: 'The next step' }, source: { help: 'Where it comes from' },
} });

function set(id, value) { return cli.qrow(cli.run(a => a.question(id, cli.kv(value, 'value') || {}))); }
__verb__('set', { parents: ['q'], short: "Change fields of a question: parent (no loops), title, state (any of lab config's states but the settled one: only adopting settles), summary, next, source, issue and the lab's own fields (lab config). Not adopted, flags or records. Interact on the lab; an identity only on its questions", fields: {
  id: { argument: true, help: 'The question' },
  value: { type: 'stringList', required: true, help: 'field=value, repeated: --value state=ready --value "notes=a, b" (a comma inside a value is kept). Fields: lab config' },
} });

function tree(root) { return cli.run(a => a.export(cli.clean({ format: 'tree', root }))); }
__verb__('tree', { parents: ['q'], short: 'The question tree as Markdown', output: 'text', fields: { root: { argument: true, default: '', help: 'Only under this question' } } });

function adopt(question, decision) { return cli.qrow(cli.run(a => a.adopt(question, decision))); }
__verb__('adopt', { parents: ['q'], short: 'Adopt a decision (a person; from the page unless the lab allows your token)', fields: {
  question: { argument: true, help: 'The question' }, decision: { argument: true, help: 'The decision record (r…)' },
} });
