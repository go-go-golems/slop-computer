// The focus timer example (apps/examples/desktop-focus) in the simulator:
// the tray label counts down from store state, the seconds toggle and the
// length radio are parameters, and the shortcut starts with the chosen
// length.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { simulate } from '../src/index.ts';

const app = resolve(import.meta.dirname, '../../../apps/examples/desktop-focus');
const entry = (await import(pathToFileURL(join(app, 'desktop.js')).href)).default;
const features = ['tray', 'shortcuts', 'notifications', 'timers', 'dock'];

test('the tray counts down a running session', async () => {
  const sim = simulate(entry, { features, state: { endsAt: Date.now() + 90_500, label: 'Write' } });
  await sim.tick(1000);
  assert.match(String(sim.props('tray:focus').label), /^01:3[01]$/);
  assert.match(String(sim.props('tray:focus').tooltip), /^Write: 01:3[01] left$/);
  assert.equal(sim.props('tray:focus/menu/0').label, 'Stop');
  sim.setParam('seconds', false);
  assert.equal(sim.props('tray:focus').label, '2m');
  sim.stop();
});

test('idle: no label; the radio picks the length the shortcut starts', async () => {
  const sim = simulate(entry, { features, state: { endsAt: 0 } });
  assert.equal(sim.props('tray:focus').label, null);
  assert.equal(sim.props('tray:focus/menu/0').label, 'Start focus');
  assert.equal(sim.props('tray:focus/menu/4').checked, true); // 25 minutes, the default
  await sim.click('tray:focus/menu/5'); // 50 minutes
  assert.equal(sim.props('tray:focus/menu/5').checked, true);
  await sim.press('shortcut:param-toggleKey');
  assert.deepEqual(sim.called('actor.call').map((c) => c.args), [['start', { minutes: 50 }]]);
  sim.stop();
});
