// The testing kit as an app author uses it: the built ES module
// (pkg/desktopapi/assets/desktop-testing.mjs, what `slop desktop kit`
// writes) and the example app's desktop.js, simulated without a desktop.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const kitPath = resolve(import.meta.dirname, '../../../pkg/desktopapi/assets/desktop-testing.mjs');
const { file, simulate, text } = await import(pathToFileURL(kitPath).href);
const app = resolve(import.meta.dirname, '../../../apps/examples/desktop-notes');
const entry = (await import(pathToFileURL(join(app, 'desktop.js')).href)).default;
const features = JSON.parse(readFileSync(join(app, 'app.json'), 'utf8')).capabilities.desktop.features;

function texts(dir: string, out: Record<string, string> = {}) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) texts(p, out);
    else if (/\.(md|js)$/.test(n)) out[relative(app, p)] = readFileSync(p, 'utf8');
  }
  return out;
}

const start = (o: Record<string, unknown> = {}) =>
  simulate(entry, { features, files: texts(app), state: { unread: 2 }, ...o });

test('the tray follows the unread state', () => {
  const sim = start();
  assert.equal(sim.props('tray:notes').badge, 2);
  assert.equal(sim.props('tray:notes').tooltip, 'Notes: 2 unread');
  sim.setState('unread', 0);
  assert.equal(sim.props('tray:notes').badge, null);
  assert.equal(sim.props('tray:notes/menu/5').enabled, false);
});

test('menu items call the actor; the confirm fragment can stop a click', async () => {
  const sim = start({ confirm: false });
  await sim.click('tray:notes/menu/5');
  await sim.click('tray:notes/menu/6');
  assert.deepEqual(sim.called('actor.call').map((c: any) => c.args[0]), ['markAllRead']);
  assert.deepEqual(sim.called('confirm').map((c: any) => c.args[0]), ['Delete every note?']);
});

test('templates come from the files the build lambda read', async () => {
  const sim = start();
  await sim.click('tray:notes/menu/2/1'); // New from template → meeting
  assert.match(String((sim.called('actor.call')[0].args[1] as any).text), /^Meeting notes/);
});

test('drops, opened files, import and export', async () => {
  const sim = start({ picked: [file('a.md', '# A')], save: 'notes.md', docs: { notes: [{ id: 'n1', body: { text: 'one' } }] } });
  await sim.drop('drop:capture', [text('dropped')], 'tray:notes');
  await sim.open('files:md,txt', [file('x.md', '# X')]);
  await sim.click('tray:notes/menu/8'); // Import…
  await sim.click('tray:notes/menu/9'); // Export…
  assert.deepEqual(sim.called('actor.call').map((c: any) => (c.args[1] as any).text), ['dropped', '# X', '# A']);
  assert.deepEqual(sim.called('notify').map((c: any) => c.args[0]), ['Added 1 note', 'Imported 1 note']);
  assert.deepEqual(sim.called('dialog.write').map((c: any) => c.args[0]), ['- one\n']);
});

test('the shortcut toggles the quick window; the slider sets its opacity', async () => {
  const sim = start();
  await sim.press('shortcut:param-quickKey');
  assert.equal(sim.called('window(quick).toggle').length, 1);
  sim.setParam('quickOpacity', 0.5);
  assert.equal(sim.props('window:quick').opacity, 0.5);
});
