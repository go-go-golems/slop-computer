import assert from 'node:assert/strict';
import { test } from 'node:test';

import { plan, Engine } from '../../../../web/desktop-api/src/index.ts';
import { type Adapter, Scene } from './scene.ts';

function fakes() {
  const calls: string[] = [];
  const adapter = (kind: string): Adapter => ({
    create: (env, id) => (calls.push(`create ${id} ${JSON.stringify(env.props(id))}`), { id }),
    update: (env, id, _h, changed) => void calls.push(`update ${id} ${changed.map((p) => `${p}=${JSON.stringify(env.props(id)[p])}`).join(' ')}`),
    child: (env, root, _h, child, changed) => void calls.push(`child ${root} ${child} ${changed.map((p) => `${p}=${JSON.stringify(env.props(child)[p])}`).join(' ')}`),
    destroy: (_env, id) => void calls.push(`destroy ${id}`),
    act: (_env, id, _h, action) => void calls.push(`act ${id} ${action}`),
  });
  return { calls, adapters: { tray: adapter('tray'), window: adapter('window') } };
}

const entry = (withWindow: boolean) => (d: any) => {
  const n = d.state('n', 2);
  d.tray('t').icon('i.png').badge(n.map((v: number) => v || null)).menu((m: any) => m.item('Read').enabled(n.map((v: number) => v > 0)));
  if (withWindow) d.window('w').page('/w');
};

function setup(withWindow = true) {
  const { calls, adapters } = fakes();
  const dispatched: string[] = [];
  const scene = new Scene(adapters, { dispatch: async (inst, id, event) => void dispatched.push(`${inst} ${id} ${event}`) });
  const p = plan(entry(withWindow));
  const e = new Engine(p, { sync: true, patch: (ops) => scene.patch('s1', ops) });
  const props = e.start();
  scene.apply('s1', p.ir.nodes, props);
  return { scene, calls, engine: e, dispatched, p };
}

test('apply creates roots; plan patches reach the root or the child', () => {
  const { scene, calls, engine } = setup();
  assert.deepEqual(calls, ['create tray:t {"icon":"i.png","badge":2}', 'create window:w {"page":"/w"}']);
  calls.length = 0;
  engine.setBase('state:n', 0);
  assert.deepEqual(calls, ['update tray:t badge=null', 'child tray:t tray:t/menu/0 enabled=false']);
  assert.equal(scene.effective('s1', 'tray:t').badge, null);
});

test('live overrides win, belong to an owner, and go away with it', () => {
  const { scene, calls, engine } = setup();
  calls.length = 0;
  scene.set('s1', 'tray:t', { status: 'busy', badge: 9 }, 'view:v1');
  assert.deepEqual(calls, ['update tray:t status="busy" badge=9']);
  engine.setBase('state:n', 5); // the plan changes underneath: the override still shows
  assert.equal(scene.effective('s1', 'tray:t').badge, 9);
  scene.set('s1', 'tray:t', { badge: 1 }, 'agent:a');
  calls.length = 0;
  scene.release('agent:a');
  assert.deepEqual(calls, ['update tray:t badge=9'], 'back to the view\'s override');
  calls.length = 0;
  scene.release('view:v1');
  assert.deepEqual(calls, ['update tray:t status=undefined badge=5'], 'back to the plan');
  const j = scene.journal('s1');
  assert.deepEqual(j.filter((e) => e.op === 'set').map((e) => [e.owner, e.prop, e.value, e.prev]), [
    ['view:v1', 'status', 'busy', undefined], ['view:v1', 'badge', 9, 2], ['agent:a', 'badge', 1, 9],
  ]);
});

test('a batch is checked whole: one bad op applies nothing', () => {
  const { scene, calls } = setup();
  calls.length = 0;
  assert.throws(() => scene.batch('s1', [
    { node: 'tray:t', props: { status: 'busy' } },
    { node: 'window:w', props: { opacity: 7 } },
  ], 'view:v'), /window\.opacity: 7 is not a number from 0\.1 to 1/);
  assert.throws(() => scene.set('s1', 'tray:x', { badge: 1 }, 'v'), /no tray:x in s1's plan; ids: .*tray:t/);
  assert.throws(() => scene.set('s1', 'window:w', { page: '/x' }, 'v'), /set by the plan only/);
  assert.throws(() => scene.set('s1', 'tray:t', { colour: 'red' }, 'v'), /tray has no prop 'colour'/);
  assert.deepEqual(calls, []);
});

test('re-applying keeps unchanged roots, rebuilds changed ones, drops removed ones and their overrides', () => {
  const { scene, calls, p } = setup();
  scene.set('s1', 'window:w', { opacity: 0.5 }, 'view:v');
  calls.length = 0;
  const p2 = plan(entry(false));
  const e2 = new Engine(p2, { sync: true, patch: () => {} });
  scene.apply('s1', p2.ir.nodes, e2.start());
  assert.deepEqual(calls.filter((c) => !c.startsWith('child')), ['destroy window:w', 'update tray:t icon="i.png" badge=2']);
  assert.ok(scene.journal('s1').some((e) => e.op === 'release' && e.node === 'window:w'));
  assert.equal(p.ir.nodes.length > p2.ir.nodes.length, true);
});

// Every value the page runtime and the agent tools send must pass the
// scene: one rule for unset values (the review of PR #68, finding 3).
test('the scene accepts what the runtime and agent tools send', () => {
  const { scene } = setup();
  const sent: [string, Record<string, unknown>][] = [
    ['tray:t', { status: 'idle' }], ['tray:t', { status: 'busy' }], ['tray:t', { status: 'error' }], ['tray:t', { status: 'attention' }],
    ['tray:t', { status: null }], ['tray:t', { badge: 3 }], ['tray:t', { badge: '!' }], ['tray:t', { badge: null }],
    ['tray:t', { label: 'x' }], ['tray:t', { label: null }], ['tray:t', { tooltip: null }],
    ['tray:t/menu/0', { enabled: true }], ['tray:t/menu/0', { enabled: false }], ['window:w', { opacity: 0.5 }],
  ];
  for (const [node, props] of sent) assert.doesNotThrow(() => scene.set('s1', node, props, 'view:v'), `${node} ${JSON.stringify(props)}`);
  scene.set('s1', 'tray:t', { status: 'busy' }, 'view:v');
  scene.set('s1', 'tray:t', { status: 'idle' }, 'view:v');
  assert.equal(scene.effective('s1', 'tray:t').status, 'idle');
  assert.throws(() => scene.set('s1', 'tray:t', { status: 'sleepy' }, 'v'), /tray\.status: "sleepy" is not one of idle, busy, error, attention/);
  assert.throws(() => scene.set('s1', 'window:w', { opacity: null }, 'v'), /window\.opacity: null is not a number/);
});
