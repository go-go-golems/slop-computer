import assert from 'node:assert/strict';
import { test } from 'node:test';

import { simulate } from '../src/index.ts';
import { notes } from './fixtures.ts';

test('a state change updates every prop that depends on it, once', async () => {
  const sim = simulate(notes, { state: { unread: 3 } });
  assert.equal(sim.props('tray:notes').badge, 3);
  assert.equal(sim.props('tray:notes/menu/1').enabled, true);
  assert.equal(sim.props('window:quick').opacity, 0.9);

  sim.setState('unread', 0);
  assert.equal(sim.props('tray:notes').badge, null);
  assert.equal(sim.props('tray:notes/menu/1').enabled, false);
  assert.deepEqual(sim.patches, [
    { node: 'tray:notes', prop: 'badge', value: null },
    { node: 'tray:notes/menu/1', prop: 'enabled', value: false },
  ]);
  sim.setState('unread', 0); // no change, no patch
  assert.equal(sim.patches.length, 2);
});

test('handlers get ev and rt; the click calls the actor; the press toggles a window', async () => {
  const sim = simulate(notes, { actions: { markAllRead: () => 'ok' } });
  assert.equal(await sim.click('tray:notes/menu/1'), 'ok');
  assert.deepEqual(sim.called('actor.call')[0].args, ['markAllRead', {}]);
  await sim.press('shortcut:CmdOrCtrl+Shift+N');
  assert.equal(sim.called('window(quick).toggle').length, 1);
  await sim.click('tray:notes/menu/0');
  assert.deepEqual(sim.called('open')[0].args, ['/']);
});

test('derive is glitch-free: a value from two dependents of one signal is computed once', () => {
  let runs = 0;
  const sim = simulate((d: any) => {
    const n = d.local('n', 1);
    const a = n.map((v: number) => v + 1);
    const b = n.map((v: number) => v * 10);
    const sum = d.derive([a, b], (x: number, y: number) => {
      runs++;
      return `${x}+${y}`;
    });
    d.tray('t').icon('i.png').label(sum);
  });
  assert.equal(sim.props('tray:t').label, '2+10');
  runs = 0;
  sim.engine.setBase('local:n', 2);
  assert.equal(sim.props('tray:t').label, '3+20');
  assert.equal(runs, 1, 'computed once, after both inputs');
});

test('d.runtime tracks the signals it reads, runs async, and polls with every', async () => {
  let count = 4;
  const sim = simulate((d: any) => {
    const filter = d.local('filter', 'all');
    const n = d.runtime(async (rt: any) => {
      const f = filter.get();
      const rows = await rt.docs.query('notes');
      return f === 'all' ? rows.length + count : count;
    }, { every: '10s' });
    d.tray('t').icon('i.png').badge(n);
  }, { docs: { notes: [{}, {}] } });
  await sim.tick(0);
  assert.equal(sim.props('tray:t').badge, 6);
  count = 7;
  await sim.tick(10_000);
  assert.equal(sim.props('tray:t').badge, 9, 'polled');
  sim.engine.setBase('local:filter', 'unread');
  await sim.tick(0);
  assert.equal(sim.props('tray:t').badge, 7, 'reran when a signal it read changed');
});

test('wrappers run around handlers: a confirm that says no stops the click', async () => {
  const entry = (d: any) => {
    d.extend('item', {
      methods: {
        confirm(node: any, message: string) {
          return node.wrap('click', (next: any) => async (ev: any, rt: any) => ((await rt.confirm(message)) ? next(ev, rt) : 'declined'));
        },
      },
    });
    d.menuBar((b: any) => b.menu('Notes', (m: any) => m.item('Delete all').confirm('Sure?').on('click', (ev: any, rt: any) => rt.actor.call('deleteAll'))));
  };
  const no = simulate(entry, { confirm: false });
  assert.equal(await no.click('menubar/0/0'), 'declined');
  assert.equal(no.called('actor.call').length, 0);
  const yes = simulate(entry, { confirm: true, actions: { deleteAll: () => 'gone' } });
  assert.equal(await yes.click('menubar/0/0'), 'gone');
  assert.deepEqual(yes.called('confirm')[0].args, ['Sure?']);
});

test('parameters: set from handlers is clamped and saved; radio items follow a choice', async () => {
  const sim = simulate((d: any, p: any) => {
    const o = p.slider('o', { min: 0.3, max: 1, default: 0.5 });
    const density = p.choice('density', { options: ['comfortable', 'compact'], default: 'compact' });
    d.window('w').page('/w').opacity(o);
    d.menuBar((b: any) => b.menu('View', (m: any) => m
      .radio(density, ['comfortable', 'compact'])
      .item('Max opacity').on('click', (ev: any, rt: any) => rt.params.set('o', 5))));
  }, { params: { o: 0.4 } });
  assert.equal(sim.props('window:w').opacity, 0.4);
  await sim.click('menubar/0/2');
  assert.equal(sim.props('window:w').opacity, 1, 'clamped to max');
  assert.deepEqual(sim.called('param.save')[0].args, ['o', 1]);
  assert.deepEqual([sim.props('menubar/0/0').checked, sim.props('menubar/0/1').checked], [false, true]);
  await sim.click('menubar/0/0');
  assert.deepEqual([sim.props('menubar/0/0').checked, sim.props('menubar/0/1').checked], [true, false]);
});

test('timers tick, effects react, store state set by the app is persisted', async () => {
  const sim = simulate((d: any) => {
    const ticks = d.state('ticks', 0);
    d.every('1m').on('tick', () => ticks.set(ticks.get() + 1));
    d.effect([ticks], ([n]: number[], rt: any) => {
      if (n === 2) rt.notify('two ticks');
    });
    d.tray('t').icon('i.png').label(ticks.map((n: number) => `${n}`));
  });
  await sim.tick(2 * 60_000);
  assert.equal(sim.props('tray:t').label, '2');
  assert.deepEqual(sim.called('state.persist').map((c) => c.args), [['ticks', 1], ['ticks', 2]]);
  assert.deepEqual(sim.called('notify')[0].args, ['two ticks']);
});

test('instance lambdas and dynamic submenus run at runtime', async () => {
  const sim = simulate((d: any) => {
    d.window('editor').page((ctx: any) => `/edit/${ctx.args.id}`);
    d.tray('t').icon('i.png').menu((m: any) => m.submenu('Recent', (sm: any) => sm.dynamic(async (rt: any, menu: any) => {
      const rows = await rt.docs.query('recent');
      for (const r of rows) menu.item(r.title).on('click', (ev: any, rt2: any) => rt2.open(`/n/${r.id}`));
    })));
  }, { docs: { recent: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }] } });
  const page = sim.engine.plan.ir.nodes.find((n) => n.id === 'window:editor')!.props.page as { $instance: string };
  assert.equal(sim.engine.instance(page.$instance, { id: 'n42' }), '/edit/n42');
  const items = await sim.engine.dynamic('tray:t/menu/0');
  assert.deepEqual(items.map((i) => [i.id, i.props.label]), [['tray:t/menu/0/0', 'Alpha'], ['tray:t/menu/0/1', 'Beta']]);
  await sim.fire(items[1].id, 'click');
  assert.deepEqual(sim.called('open')[0].args, ['/n/b']);
  const again = await sim.engine.dynamic('tray:t/menu/0');
  assert.equal(again.length, 2, 'a second run replaces the items');
});

// The review of PR #68, finding 4: two dynamic menus whose runs interleave
// across awaits each get their own items.
test('two dynamic menus filling at once keep their own items', async () => {
  const gates: Record<string, () => void> = {};
  const wait = (k: string) => new Promise<void>((r) => (gates[k] = r));
  const sim = simulate((d: any) => {
    d.tray('t').icon('i.png').menu((m: any) => {
      m.submenu('A', (sm: any) => sm.dynamic(async (_rt: any, menu: any) => {
        menu.item('a1');
        await wait('a');
        menu.item('a2');
      }));
      m.submenu('B', (sm: any) => sm.dynamic(async (_rt: any, menu: any) => {
        await wait('b');
        menu.item('b1');
      }));
    });
  });
  const a = sim.engine.dynamic('tray:t/menu/0');
  const b = sim.engine.dynamic('tray:t/menu/1');
  await new Promise((r) => setTimeout(r, 0));
  gates.b();
  await new Promise((r) => setTimeout(r, 0));
  gates.a();
  const [ia, ib] = await Promise.all([a, b]);
  assert.deepEqual(ia.map((i) => [i.id, i.props.label]), [['tray:t/menu/0/0', 'a1'], ['tray:t/menu/0/1', 'a2']]);
  assert.deepEqual(ib.map((i) => [i.id, i.props.label]), [['tray:t/menu/1/0', 'b1']]);
});

test('the submenu builder used inside a dynamic run fails with a hint', async () => {
  const sim = simulate((d: any) => {
    d.tray('t').icon('i.png').menu((m: any) => m.submenu('R', (sm: any) => sm.dynamic(async () => {
      sm.item('x');
    })));
  });
  await assert.rejects(sim.engine.dynamic('tray:t/menu/0'), (e: any) => e.code === 'plan_built' && /dynamic\(async \(rt, menu\)/.test(e.hint));
});

test('a computed value of the wrong type is refused and logged', () => {
  const sim = simulate((d: any) => {
    const n = d.local('n', 1);
    d.window('w').page('/w').opacity(n.map((v: number) => v));
  });
  sim.engine.setBase('local:n', 7);
  assert.equal(sim.props('window:w').opacity, 1);
  assert.match(sim.logs[0], /window:w\.opacity: computed 7 is not a number from 0\.1 to 1 \(kept 1\)/);
});
