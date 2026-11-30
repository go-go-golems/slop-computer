// Directions: who pointed the work where. slop grove <lab> direction <verb>.
const cli = require('../lib/cli.js');

function add(id, person, date, role, quote, title, questions) { return cli.run(a => a.direction(id, cli.clean({ person, date, role, quote, title, questions }))); }
__verb__('add', { parents: ['direction'], short: 'Record a direction (people only)', fields: {
  id: { argument: true, help: 'Its id' }, person: { required: true, help: 'Who gave it' }, date: { help: 'YYYY-MM-DD' }, role: { help: 'Their role' },
  quote: { help: 'What they said' }, title: { help: 'A title' }, questions: { type: 'stringList', help: 'The questions it is about' },
} });

function ls() { return cli.run(a => a.directions().map(d => ({ id: d.id, person: d.person, date: d.date || '', questions: (d.questions || []).join(','), title: d.title || d.quote || '' }))); }
__verb__('ls', { parents: ['direction'], short: 'List directions' });

// show: one direction with its quote (round g-4 G4-10: the quote was found
// only by guessing slop docs ls <lab> directions)
function show(id) {
  return cli.run(a => {
    const ds = a.directions();
    const d = ds.find(x => x.id === id);
    if (!d) throw Object.assign(new Error(`no direction ${id}`), { code: 'not_found', extra: { fix: `direction ls lists them${ds.length ? ' (' + ds.slice(0, 8).map(x => x.id).join(', ') + (ds.length > 8 ? ', …' : '') + ')' : ': there are none yet'}` } });
    return d;
  });
}
__verb__('show', { parents: ['direction'], short: 'One direction: who gave it, when, their role, what they said (quote) and the questions it is about', fields: { id: { argument: true, help: 'The direction' } } });
