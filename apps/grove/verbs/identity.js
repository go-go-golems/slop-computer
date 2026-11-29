// Identities: an agent's token with a role, its questions and the model it
// discloses. slop grove <lab> identity <verb>.
const cli = require('../lib/cli.js');

function register(token, name, role, questions, subtree, targets, provider, model, client, effort) {
  const disclose = model ? cli.clean({ provider, name: model, client, effort }) : undefined;
  return cli.run(a => a.register(token, cli.clean({ name, role, questions, subtree, targets, disclose })));
}
__verb__('register', { parents: ['identity'], short: "Give an agent's token a role in this lab", fields: {
  token: { argument: true, help: 'The delegate id (dlg_… or tok_…, from slop delegate ls), never its secret' },
  name: { required: true, help: 'The ticket or cell, e.g. IRWB-033-B' },
  role: { type: 'choice', choices: ['coordinator', 'research', 'implementation', 'review', 'evaluator'], required: true, help: 'What it may do' },
  questions: { type: 'stringList', help: 'Where it may write' }, subtree: { type: 'bool', help: 'And everything under those questions' },
  targets: { type: 'stringList', help: 'A reviewer: only these records' },
  provider: { help: 'Disclosed: the model provider' }, model: { help: 'Disclosed: the model (required except for evaluators)' },
  client: { help: 'Disclosed: the harness, e.g. Codex CLI' }, effort: { help: 'Disclosed: the effort' },
} });

function ls() { return cli.run(a => a.identities().map(i => ({ token: i.token, name: i.name, role: i.role, questions: (i.questions || []).join(',') + (i.subtree ? ' (and under)' : ''), model: i.disclose ? i.disclose.name : '', by: i.by }))); }
__verb__('ls', { parents: ['identity'], short: 'Registered identities' });

function rm(token) { return cli.run(a => a.unregister(token)); }
__verb__('rm', { parents: ['identity'], short: 'Forget an identity (the token becomes its person again)', fields: { token: { argument: true, help: 'The token id' } } });
