// Records, append-only: slop grove <lab> rec <verb>. Filing is one verb per
// kind (rec add result <question> …), so each kind's --help shows only its
// fields (round g-1 P-6: the union of every kind's flags misled agents).
const cli = require('../lib/cli.js');

// Each kind's verb lists the common fields (question, title, source, body,
// claims) itself: __verb__ metadata is a literal.
// the row carries the lab's warnings too (round g-4 G4-11: a review that
// will not count was said only on stderr)
const file = (kind, question, fields) => { const r = cli.run(a => a.record(kind, question, cli.clean(fields))); cli.say(r); return Object.assign(cli.rrow(r), (r.warnings || []).length ? { warning: r.warnings.join('; ') } : {}); };
// check: --dry-run, what the lab would file and, for a review or a decision,
// whether it would count; nothing is written (round g-3 G3-9: every kind
// has it, and the answer says nothing was filed: would_be read as an id)
const check = (kind, question, fields) => {
  const r = cli.run(a => a.record(kind, question, cli.clean(Object.assign(fields, { dry: true }))));
  cli.say(r);
  return cli.clean({ dry: 'nothing filed', kind: r.kind, question: r.question, id_if_filed: r.would_be, counts: r.counts, rule: r.rule });
};
const fileOr = dryRun => dryRun ? check : file;
// disclosure: a person's own AI use and tools on what she files or corrects
// (round g-5 follow-up: rec correct defaulted to none with no way to say
// otherwise). --tools takes one model as name=value pieces; an identity's
// disclosure comes from its claims, and the lab refuses these for it.
const disclosure = (aiUse, tools) => cli.clean({ ai_use: aiUse, tools: tools && tools.length ? [Object.assign({ kind: 'model' }, cli.kv(tools, 'tools'))] : undefined });

function attempt(question, title, phase, source, body, claims, dryRun, aiUse, tools) { return fileOr(dryRun)('attempt', question, Object.assign({ title, phase, source, body, claims: cli.kv(claims, 'claims') }, disclosure(aiUse, tools))); }
__verb__('attempt', { parents: ['rec', 'add'], short: 'File an attempt: what was done (then a result: what was found)', fields: {
  question: { argument: true, help: 'The question it is on' },
  title: { required: true, help: 'One line: what was found or done' },
  source: { help: 'Where it is shown: path#anchor, or repo@commit:path' },
  body: { help: 'Markdown; keep it short and link the report' },
  claims: { type: 'stringList', help: 'name=value, repeated: --claims exact=true --claims gpu=GB10' },
  phase: { type: 'choice', choices: ['started', 'reported', 'abandoned'], help: 'started (doing it), reported (done; its result follows) or abandoned (an abandoned attempt shows in the brief as tried)' },
  dryRun: { type: 'bool', help: 'File nothing: check it as the lab would (its fields, your scope) and say what it would be filed as' },
  aiUse: { type: 'choice', choices: ['used', 'none', 'unknown'], help: "A person's own AI use on it (default none; used needs --tools). An agent's comes from its delegate's claims" },
  tools: { type: 'stringList', help: 'The model a person used, as name=value pieces: --tools provider=<provider> --tools name=<model> --tools client=<client>' },
} });

function result(question, title, outcome, source, body, claims, dryRun, aiUse, tools) { return fileOr(dryRun)('result', question, Object.assign({ title, outcome, source, body, claims: cli.kv(claims, 'claims') }, disclosure(aiUse, tools))); }
__verb__('result', { parents: ['rec', 'add'], short: 'File a result: what was found (file the attempt that did it too)', fields: {
  question: { argument: true, help: 'The question it is on' },
  title: { required: true, help: 'One line: what was found or done' },
  source: { help: 'Where it is shown: path#anchor, or repo@commit:path' },
  body: { help: 'Markdown; keep it short and link the report' },
  claims: { type: 'stringList', help: 'name=value, repeated: --claims exact=true --claims gpu=GB10' },
  outcome: { required: true, help: "What kind of result: proof, counterexample, computation, implementation, design, partial or dead_end (the lab's outcomes: lab config)" },
  dryRun: { type: 'bool', help: 'File nothing: check it as the lab would (its fields, your scope) and say what it would be filed as' },
  aiUse: { type: 'choice', choices: ['used', 'none', 'unknown'], help: "A person's own AI use on it (default none; used needs --tools). An agent's comes from its delegate's claims" },
  tools: { type: 'stringList', help: 'The model a person used, as name=value pieces: --tools provider=<provider> --tools name=<model> --tools client=<client>' },
} });

function review(question, title, target, verdict, revision, metrics, source, body, claims, dryRun, aiUse, tools) { return fileOr(dryRun)('review', question, Object.assign({ title, target, verdict, revision, metrics: cli.kv(metrics, 'metrics'), source, body, claims: cli.kv(claims, 'claims') }, disclosure(aiUse, tools))); }
__verb__('review', { parents: ['rec', 'add'], short: 'File a review of a record (it counts for adopting only if its author is independent of the result\'s)', fields: {
  question: { argument: true, help: 'The question it is on' },
  title: { required: true, help: 'One line: what was found or done' },
  source: { help: 'Where it is shown: path#anchor, or repo@commit:path' },
  body: { help: 'Markdown; keep it short and link the report' },
  claims: { type: 'stringList', help: 'name=value, repeated: --claims exact=true --claims gpu=GB10' },
  target: { required: true, help: 'The record it judges (a result, for adoption), or the question itself with --revision' },
  verdict: { required: true, help: 'supports, reproduced or challenged' },
  revision: { help: 'A review of the question itself: the revision it judged' },
  metrics: { type: 'stringList', help: 'name=value, repeated (geomean=1.86); evaluators' },
  dryRun: { type: 'bool', help: 'File nothing: say whether this review would count for adopting its target, and why (the independence rule applied)' },
  aiUse: { type: 'choice', choices: ['used', 'none', 'unknown'], help: "A person's own AI use on it (default none; used needs --tools). An agent's comes from its delegate's claims" },
  tools: { type: 'stringList', help: 'The model a person used, as name=value pieces: --tools provider=<provider> --tools name=<model> --tools client=<client>' },
} });

function decision(question, title, action, basis, source, body, claims, dryRun, aiUse, tools) { return fileOr(dryRun)('decision', question, Object.assign({ title, action, basis, source, body, claims: cli.kv(claims, 'claims') }, disclosure(aiUse, tools))); }
__verb__('decision', { parents: ['rec', 'add'], short: 'File a decision (a proposal: a person adopts it in the lab\'s page)', fields: {
  question: { argument: true, help: 'The question it is on' },
  title: { required: true, help: 'One line: what was found or done' },
  source: { help: 'Where it is shown: path#anchor, or repo@commit:path' },
  body: { help: 'Markdown; keep it short and link the report' },
  claims: { type: 'stringList', help: 'name=value, repeated: --claims exact=true --claims gpu=GB10' },
  action: { type: 'choice', choices: ['resolve', 'reopen'], required: true, help: 'resolve (settles the question once adopted) or reopen' },
  basis: { type: 'stringList', help: 'The records it rests on: a resolve cites a current result and an independent supporting review of it' },
  dryRun: { type: 'bool', help: 'File nothing: say whether a person could adopt this decision, and why not' },
  aiUse: { type: 'choice', choices: ['used', 'none', 'unknown'], help: "A person's own AI use on it (default none; used needs --tools). An agent's comes from its delegate's claims" },
  tools: { type: 'stringList', help: 'The model a person used, as name=value pieces: --tools provider=<provider> --tools name=<model> --tools client=<client>' },
} });

function question(question, title, id, summary, source, body, claims, dryRun, aiUse, tools) { return fileOr(dryRun)('question', question, Object.assign({ title, id, summary, source, body, claims: cli.kv(claims, 'claims') }, disclosure(aiUse, tools))); }
__verb__('question', { parents: ['rec', 'add'], short: 'File a question record: a new question under this one', fields: {
  title: { required: true, help: 'One line: what was found or done' },
  source: { help: 'Where it is shown: path#anchor, or repo@commit:path' },
  body: { help: 'Markdown; keep it short and link the report' },
  claims: { type: 'stringList', help: 'name=value, repeated: --claims exact=true --claims gpu=GB10' },
  question: { argument: true, help: 'Its parent question' },
  id: { help: 'The new question\'s id (default Q0001, …)' },
  summary: { help: 'What would settle it' },
  dryRun: { type: 'bool', help: 'File nothing: check it as the lab would (its fields, your scope) and say what it would be filed as' },
  aiUse: { type: 'choice', choices: ['used', 'none', 'unknown'], help: "A person's own AI use on it (default none; used needs --tools). An agent's comes from its delegate's claims" },
  tools: { type: 'stringList', help: 'The model a person used, as name=value pieces: --tools provider=<provider> --tools name=<model> --tools client=<client>' },
} });

function correct(id, title, body, source, outcome, verdict, claims, dryRun, aiUse, tools) {
  const r = cli.run(a => a.correct(id, Object.assign(cli.clean({ title, body, source, outcome, verdict, claims: cli.kv(claims, 'claims') }), disclosure(aiUse, tools)), { dry: !!dryRun }));
  cli.say(r);
  if (dryRun) return cli.clean({ dry: 'nothing filed', kind: r.kind, question: r.question, id_if_filed: r.would_be, supersedes: id, counts: r.counts, rule: r.rule });
  return Object.assign(cli.rrow(r), (r.warnings || []).length ? { warning: r.warnings.join('; ') } : {});
}
__verb__('correct', { parents: ['rec'], short: 'File a correction that supersedes a record', fields: {
  id: { argument: true, help: 'The record' }, title: { help: 'New title' }, body: { help: 'New body' }, source: { help: 'New source' },
  outcome: { help: 'New outcome (a result)' }, verdict: { help: 'New verdict (a review)' }, claims: { type: 'stringList', help: 'name=value' },
  dryRun: { type: 'bool', help: 'File nothing: say what the correction would be filed as' },
  aiUse: { type: 'choice', choices: ['used', 'none', 'unknown'], help: "A person's own AI use on it (default none; used needs --tools). An agent's comes from its delegate's claims" },
  tools: { type: 'stringList', help: 'The model a person used, as name=value pieces: --tools provider=<provider> --tools name=<model> --tools client=<client>' },
} });

function withdraw(id, why) { return cli.rrow(cli.run(a => a.withdraw(id, why))); }
__verb__('withdraw', { parents: ['rec'], short: 'Withdraw a record, saying why', fields: { id: { argument: true, help: 'The record' }, why: { argument: true, help: 'Why' } } });

function ls(question, kind, by, all, last) { return cli.run(a => a.records(cli.clean({ question, kind, by, all, last })).map(cli.rrow)); }
__verb__('ls', { parents: ['rec'], short: 'List current records (--all: superseded and withdrawn too)', fields: {
  question: { argument: true, default: '', help: 'Only on this question' }, kind: { help: 'Only this kind: attempt, result, review, decision or question' }, by: { help: 'Only by this contributor id' },
  all: { type: 'bool', help: 'Include superseded and withdrawn records' }, last: { type: 'int', help: 'Only the last n' },
} });

function show(id) { return cli.run(a => a.get(id)); }
__verb__('show', { parents: ['rec'], short: 'One record, with its contributors, tools and status', fields: { id: { argument: true, help: 'The record' } } });
