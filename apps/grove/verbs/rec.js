// Records, append-only: slop grove <lab> rec <verb>.
const cli = require('../lib/cli.js');

function add(kind, question, title, outcome, verdict, target, revision, action, basis, phase, source, body, claims, metrics) {
  return cli.rrow(cli.run(a => a.record(kind, question, cli.clean({ title, outcome, verdict, target, revision, action, basis, phase, source, body, claims: cli.kv(claims), metrics: cli.kv(metrics) }))));
}
__verb__('add', { parents: ['rec'], short: 'File an attempt, result, review, decision or question record', fields: {
  kind: { argument: true, type: 'choice', choices: ['attempt', 'result', 'review', 'decision', 'question'], help: 'The kind of record' },
  question: { argument: true, help: 'The question (for a question record: its parent)' },
  title: { required: true, help: 'One line: what was found or done' },
  outcome: { help: 'A result: proof, counterexample, computation, implementation, design, partial or dead_end' },
  verdict: { help: 'A review: supports, reproduced or challenged' },
  target: { help: 'A review: the record it judges' },
  revision: { help: 'A review of the question itself: the revision it judged' },
  action: { help: 'A decision: resolve or reopen' },
  basis: { type: 'stringList', help: 'A decision: the records it rests on' },
  phase: { help: 'An attempt: started, reported or abandoned' },
  source: { help: 'path#anchor, or repo@commit:path' },
  body: { help: 'Markdown; keep it short and link the report' },
  claims: { type: 'stringList', help: 'name=value, e.g. exact=true' },
  metrics: { type: 'stringList', help: 'name=value, e.g. geomean=1.86 (evaluators)' },
} });

function correct(id, title, body, source, outcome, verdict, claims) {
  return cli.rrow(cli.run(a => a.correct(id, cli.clean({ title, body, source, outcome, verdict, claims: cli.kv(claims) }))));
}
__verb__('correct', { parents: ['rec'], short: 'File a correction that supersedes a record', fields: {
  id: { argument: true, help: 'The record' }, title: { help: 'New title' }, body: { help: 'New body' }, source: { help: 'New source' },
  outcome: { help: 'New outcome' }, verdict: { help: 'New verdict' }, claims: { type: 'stringList', help: 'name=value' },
} });

function withdraw(id, why) { return cli.rrow(cli.run(a => a.withdraw(id, why))); }
__verb__('withdraw', { parents: ['rec'], short: 'Withdraw a record, saying why', fields: { id: { argument: true, help: 'The record' }, why: { argument: true, help: 'Why' } } });

function ls(question, kind, by, all, last) { return cli.run(a => a.records(cli.clean({ question, kind, by, all, last })).map(cli.rrow)); }
__verb__('ls', { parents: ['rec'], short: 'List current records (--all: superseded and withdrawn too)', fields: {
  question: { help: 'Only on this question' }, kind: { help: 'Only this kind' }, by: { help: 'Only by this contributor id' },
  all: { type: 'bool', help: 'Include superseded and withdrawn records' }, last: { type: 'int', help: 'Only the last n' },
} });

function show(id) { return cli.run(a => a.get(id)); }
__verb__('show', { parents: ['rec'], short: 'One record, with its contributors, tools and status', fields: { id: { argument: true, help: 'The record' } } });
