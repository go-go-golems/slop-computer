// help(): lookups, sections, search over entries, recipes, example code and the store's fields
const test = require('node:test');
const assert = require('node:assert');
const H = require('../verbs/lib/help.js');

const help = H.create({ types: () => ({ 'mm.fault': { n: 3610, summary: 'A page fault', fields: { lat_us: { type: 'int', min: 3, max: 3193, note: 'µs in the handler' }, cpu: { type: 'int' } } } }), boards: () => [{ name: 'kernel-boot', title: 'Kernel boot' }] });

test('help() lists the sections with counts', () => {
  const s = help();
  assert.match(s, /help\.search/);
  assert.match(s, /ws \(\d+\)/);
  assert.match(s, /types \(1 in this store\)/);
});
test('help(name) finds a method by its full or bare name', () => {
  assert.equal(help('ws.install').name, 'ws.install');
  assert.equal(help('install').name, 'ws.install');
  assert.equal(help('having').name, '.having');
  assert.equal(help('ui.stat').name, 'ui.stat');
  assert.match(help('ui.stat').methods, /\.value/);
  assert.match(help('mm.fault').fields, /lat_us:int/);
});
test('a near miss suggests and searches', () => {
  const r = help('instal');
  assert.equal(r.notFound, 'instal');
  assert.ok(r.search.some((e) => e.name === 'ws.install'));
});
test('search ranks recipes, finds fields and example code', () => {
  const r = help.search('count oopses per process');
  assert.equal(r[0].name, 'recipe: per-group counts');
  assert.ok(help.search('lat_us').some((e) => e.name === 'mm.fault lat_us'));
  assert.ok(help.search('screenshot check layout').some((e) => e.name === 'ws.screenshot'));
  assert.ok(help.search('marks oom').some((e) => /^example /.test(e.name)), 'example board lines are searched');
});
test('sections list their entries', () => {
  assert.ok(help('recipes').length >= 9);
  assert.ok(help('examples').length >= 17);
  assert.deepEqual(help('boards'), ['kernel-boot: Kernel boot']);
});
