// Links between questions, each with a reason: slop grove <lab> link <verb>.
const cli = require('../lib/cli.js');

function add(origin, verb, target, reason, source) { return cli.run(a => a.link(origin, verb, target, cli.clean({ reason, source }))); }
__verb__('add', { parents: ['link'], short: 'Link two questions (adding it again updates the reason)', fields: {
  origin: { argument: true, help: 'From' }, verb: { argument: true, help: 'A lowercase word: uses, extends, refutes…' }, target: { argument: true, help: 'To' },
  reason: { required: true, help: 'Why it holds, one sentence' }, source: { help: 'Where it is shown' },
} });

function rm(origin, verb, target) { return cli.run(a => a.unlink(origin, verb, target)); }
__verb__('rm', { parents: ['link'], short: 'Remove a link', fields: { origin: { argument: true }, verb: { argument: true }, target: { argument: true } } });

function ls(origin, verb, target) { return cli.run(a => a.links(cli.clean({ origin, verb, target }))); }
__verb__('ls', { parents: ['link'], short: 'List links', fields: { origin: { help: 'From this question' }, verb: { help: 'Only this verb' }, target: { help: 'To this question' } } });
