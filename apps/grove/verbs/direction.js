// Directions: who pointed the work where. slop grove <lab> direction <verb>.
const cli = require('../lib/cli.js');

function add(id, person, date, role, quote, title, questions) { return cli.run(a => a.direction(id, cli.clean({ person, date, role, quote, title, questions }))); }
__verb__('add', { parents: ['direction'], short: 'Record a direction (people only)', fields: {
  id: { argument: true, help: 'Its id' }, person: { required: true, help: 'Who gave it' }, date: { help: 'YYYY-MM-DD' }, role: { help: 'Their role' },
  quote: { help: 'What they said' }, title: { help: 'A title' }, questions: { type: 'stringList', help: 'The questions it is about' },
} });

function ls() { return cli.run(a => a.directions().map(d => ({ id: d.id, person: d.person, date: d.date || '', questions: (d.questions || []).join(','), title: d.title || d.quote || '' }))); }
__verb__('ls', { parents: ['direction'], short: 'List directions' });
