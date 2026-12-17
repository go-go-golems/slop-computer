import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DesktopError, plan } from '../src/index.ts';
import { notes } from './fixtures.ts';

/** throwsDesktop runs f and returns the DesktopError it throws. */
function err(f: () => unknown): DesktopError {
  try {
    f();
  } catch (e) {
    assert.ok(e instanceof DesktopError, `not a DesktopError: ${e}`);
    return e as DesktopError;
  }
  assert.fail('no error');
}

const all = ['tray', 'menu', 'windows', 'shortcuts', 'notifications', 'files', 'drop', 'dock', 'timers'];

test('the example plans into nodes, signals, edges and lambdas', () => {
  const { ir, fns } = plan(notes, { app: 'notes', store: 'notes-7', snapshot: 14, features: ['tray', 'windows', 'shortcuts'] });
  assert.deepEqual(ir.nodes.map((n) => n.id), [
    'state:unread', 'param:quickOpacity', 'tray:notes', 'tray:notes/menu', 'tray:notes/menu/0',
    'tray:notes/menu/1', 'window:quick', 'shortcut:CmdOrCtrl+Shift+N',
  ]);
  const tray = ir.nodes.find((n) => n.id === 'tray:notes')!;
  assert.deepEqual(tray.props, { icon: 'icons/tray.png', badge: { $sig: 'sig:1' } });
  assert.deepEqual(tray.children, ['tray:notes/menu']);
  assert.match(tray.src!, /fixtures\.ts:\d+:\d+$/);
  assert.deepEqual(ir.signals['sig:1'].$map!.of, { $state: 'unread' });
  assert.deepEqual(ir.nodes.find((n) => n.id === 'window:quick')!.props, {
    page: '/quick', size: [420, 160], opacity: { $param: 'quickOpacity' },
  });
  assert.deepEqual(ir.nodes.find((n) => n.id === 'shortcut:CmdOrCtrl+Shift+N')!.props, {
    accel: 'CmdOrCtrl+Shift+N', global: true,
  });
  assert.deepEqual(ir.edges, [
    ['state:unread', 'sig:1'], ['state:unread', 'sig:2'],
    ['sig:1', 'tray:notes'], ['sig:2', 'tray:notes/menu/1'], ['param:quickOpacity', 'window:quick'],
  ]);
  assert.deepEqual(ir.features, ['shortcuts', 'tray', 'windows']);
  assert.equal(Object.keys(ir.lambdas).length, fns.size);
  assert.ok([...fns.values()].every((f) => typeof f === 'function'));
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(ir)));
});

test('m.item(…).on(…).item(…) forwards to the menu; submenu returns the menu', () => {
  const { ir } = plan((d: any) =>
    d.tray('t').icon('i.png').menu((m: any) => m
      .item('A').on('click', () => {})
      .separator()
      .submenu('More', (sm: any) => sm.item('B'))
      .item('C')));
  const menu = ir.nodes.find((n) => n.id === 'tray:t/menu')!;
  assert.deepEqual(menu.children, ['tray:t/menu/0', 'tray:t/menu/1', 'tray:t/menu/2', 'tray:t/menu/3']);
  assert.deepEqual(ir.nodes.find((n) => n.id === 'tray:t/menu/2/0')!.props, { label: 'B' });
  assert.equal(ir.nodes.find((n) => n.id === 'tray:t/menu/3')!.props.label, 'C');
});

test('radio is sugar: items with a checked signal and a click that sets it', () => {
  const { ir } = plan((d: any, p: any) => {
    const density = p.choice('density', { options: ['comfortable', 'compact'], default: 'compact' });
    d.menuBar((b: any) => b.menu('View', (m: any) => m.radio(density, { comfortable: 'Comfortable', compact: 'Compact' })));
  });
  const items = ir.nodes.filter((n) => n.kind === 'item');
  assert.deepEqual(items.map((i) => i.props.label), ['Comfortable', 'Compact']);
  assert.ok(items.every((i) => (i.props.checked as any).$sig && i.on!.click.length === 1));
});

test('build lambdas run at plan time and may read the app files', () => {
  const { ir } = plan(
    (d: any) =>
      d.menuBar((b: any) => b.menu('New', (m: any) => {
        for (const t of d.build.files('templates/*.md')) m.item(`From ${t.stem}`);
      })),
    { files: { 'templates/a.md': 'A', 'templates/b.md': 'B', 'other/c.md': 'C' } },
  );
  assert.deepEqual(ir.nodes.filter((n) => n.kind === 'item').map((n) => n.props.label), ['From a', 'From b']);
  const t = plan((d: any) => d.tray('t').icon(() => 'icons/' + 'x.png'));
  assert.equal(t.ir.nodes[0].props.icon, 'icons/x.png');
});

test('diagnostics: unknown methods and events, with a suggestion and the location', () => {
  const e = err(() => plan((d: any) => d.tray('notes').tooltp('Notes')));
  assert.equal(e.code, 'unknown_method');
  assert.match(e.message, /^tray has no method 'tooltp'\. Did you mean 'tooltip'\?/);
  assert.match(e.message, /tray methods: .*badge.*icon.*tooltip/);
  assert.match(e.at!, /builder\.test\.ts:\d+:\d+$/);

  const ev = err(() => plan((d: any) => d.tray('t').icon('i.png').menu((m: any) => m.item('Open').on('clik', () => {}))));
  assert.match(ev.message, /^item has no event 'clik'\. Did you mean 'click'\?/);

  assert.match(err(() => plan((d: any) => d.trya('x'))).message, /^d has no method 'trya'\. Did you mean 'tray'\?/);
  assert.match(err(() => plan((_d: any, p: any) => p.sldier('x'))).message, /^p has no method 'sldier'\. Did you mean 'slider'\?/);
  assert.match(err(() => plan((d: any) => d.files.asociate({ ext: ['md'] }))).message, /Did you mean 'associate'/);
});

test('diagnostics: values of the wrong type, signals as values, async build lambdas', () => {
  const size = err(() => plan((d: any) => d.window('w').page('/').size('420px', 100)));
  assert.equal(size.code, 'invalid_value');
  assert.match(size.message, /window\.size: an array is not two numbers from 100 to 10000/);

  const sig = err(() => plan((d: any, p: any) => {
    const o = p.slider('o', { min: 0.3, max: 1 });
    d.window('w').page('/').opacity(o + 0.1);
  }));
  assert.equal(sig.code, 'signal_as_value');
  assert.match(sig.message, /param 'o' is a signal, not a value/);
  assert.match(sig.message, /use \.map/);

  const read = err(() => plan((d: any) => {
    const u = d.state('unread', 0);
    d.tray('t').icon('i.png').label(String(u.get()));
  }));
  assert.equal(read.code, 'signal_read_at_build');

  const asyncIcon = err(() => plan((d: any) => d.tray('t').icon(async () => 'i.png')));
  assert.equal(asyncIcon.code, 'async_build_lambda');
  assert.match(asyncIcon.message, /icon\(λ\) ran at build time and returned a Promise/);

  assert.equal(err(() => plan(async () => {})).code, 'async_entry');
  assert.equal(err(() => plan({} as any)).code, 'invalid_entry');
});

test('diagnostics: plan checks (features, duplicates, required props, reserved keys, targets)', () => {
  const feat = err(() => plan((d: any) => d.shortcut('CmdOrCtrl+K').global(), { features: ['tray'] }));
  assert.equal(feat.code, 'undeclared_feature');
  assert.match(feat.message, /shortcut needs the feature "shortcuts"/);
  assert.match(feat.message, /app\.json declares: tray/);

  const dup = err(() => plan((d: any) => {
    d.window('quick').page('/a');
    d.window('quick').page('/b');
  }));
  assert.equal(dup.code, 'duplicate_id');
  assert.match(dup.message, /two windows named 'quick'/);
  assert.match(dup.message, /the first is at .*builder\.test\.ts/);

  const page = err(() => plan((d: any) => d.window('editor').size(900, 700)));
  assert.match(page.message, /window 'window:editor' has no page; add \.page\('\/route'\)/);

  assert.match(err(() => plan((d: any) => d.shortcut('Cmd+Q').global())).message, /shortcut Cmd\+Q is reserved by the system/);
  assert.match(err(() => plan((d: any) => d.shortcut('Cmd+Bogus'))).message, /'Bogus' is not a key/);
  assert.match(
    err(() => plan((d: any) => d.drop('x').targets('window:editor'))).message,
    /target 'window:editor' is not 'tray'/,
  );
  const unknownFeature = err(() => plan(() => {}, { features: ['trays'] }));
  assert.match(unknownFeature.message, /unknown "trays"/);
});

test('diagnostics: the builder refuses calls after the plan is built, and assignments', () => {
  let tray: any;
  plan((d: any) => {
    tray = d.tray('t').icon('i.png');
  });
  assert.equal(err(() => tray.tooltip('late')).code, 'plan_built');
  assert.equal(err(() => plan((d: any) => {
    d.tray('t').icon = 'x';
  })).code, 'builder_assign');
  assert.equal(err(() => plan((d: any) => `${d.tray('t')}`)).code, 'builder_as_value');
});

test('fragments add methods and attributes, and compile to core props', () => {
  const badgeFromCount = (d: any) => d.fragment('badgeFromCount', {
    appliesTo: ['tray', 'dock'],
    attrs: { refreshEvery: { default: '30s' } },
    methods: {
      badgeFromCount(node: any, path: string) {
        const n = d.runtime(async (rt: any) => (await rt.docs.query(path)).length, { every: node.attr('refreshEvery') });
        return node.badge(n.map((v: number) => (v > 0 ? v : null)));
      },
    },
  });
  const { ir } = plan((d: any) => {
    d.use(badgeFromCount);
    d.tray('notes').icon('i.png').refreshEvery('10s').badgeFromCount('notes');
  });
  const tray = ir.nodes.find((n) => n.id === 'tray:notes')!;
  assert.deepEqual(tray.fragments, ['badgeFromCount']);
  assert.deepEqual(tray.attrs, { refreshEvery: '10s' });
  assert.deepEqual(tray.props.badge, { $sig: 'sig:2' });
  assert.equal(ir.signals['sig:1'].$runtime!.every, '10s');
  assert.ok(ir.nodes.every((n) => !['badgeFromCount'].includes(n.kind)), 'no new kinds');

  const conflict = err(() => plan((d: any) => {
    d.use(badgeFromCount);
    d.use(d.fragment('other', { appliesTo: ['tray'], methods: { badgeFromCount() {} } }));
  }));
  assert.equal(conflict.code, 'fragment_conflict');
  assert.match(err(() => plan((d: any) => d.fragment('x', { appliesTo: ['tray'], methods: { icon() {} } }))).message,
    /redefines tray\.icon\(\), a core method/);
  assert.match(err(() => plan((d: any) => d.fragment('x', { appliesTo: ['trey'], methods: {} }))).message,
    /no kind 'trey'\. Did you mean 'tray'/);
});

test('d.extend applies to every node of a kind; wrap records middleware', () => {
  const { ir } = plan((d: any) => {
    d.extend('item', {
      methods: {
        confirm(node: any, message: string) {
          return node.wrap('click', (next: any) => async (ev: any, rt: any) => (await rt.confirm(message)) && next(ev, rt));
        },
      },
    });
    d.menuBar((b: any) => b.menu('Notes', (m: any) => m.item('Delete all').confirm('Sure?').on('click', () => 'deleted')));
  });
  const item = ir.nodes.find((n) => n.kind === 'item')!;
  assert.equal(item.wraps!.click.length, 1);
  assert.equal(item.on!.click.length, 1);
});

test('parameters validate their options', () => {
  assert.match(err(() => plan((_d: any, p: any) => p.slider('s', { min: 1, max: 0 }))).message, /min < max/);
  assert.match(err(() => plan((_d: any, p: any) => p.choice('c', { options: ['a'], default: 'b' }))).message, /is not one of the options/);
  assert.match(err(() => plan((_d: any, p: any) => p.shortcut('k', { default: 'Hyper+K' }))).message, /'Hyper' is not a modifier/);
  const { ir } = plan((_d: any, p: any) => {
    p.toggle('focus', { label: 'Focus mode' });
    p.color('accent', { default: '#ff8800' });
  });
  assert.deepEqual(ir.nodes.map((n) => [n.kind, n.props]), [
    ['param.toggle', { label: 'Focus mode', default: false }],
    ['param.color', { label: 'accent', default: '#ff8800' }],
  ]);
});

test('every feature-carrying kind plans with all features declared', () => {
  const { ir } = plan((d: any) => {
    d.tray('t').icon('i.png');
    d.menuBar((b: any) => b.menu('M', (m: any) => m.item('x')));
    d.window('w').page('/w').title((ctx: any) => `W ${ctx.args.n}`).alwaysOnTop().frameless().position('center-top').hideOn('blur').remember('bounds');
    d.shortcut('Alt+K');
    d.drop('in').targets('tray:t', 'dock').accept({ types: ['text/*'] }).highlight('Drop here');
    d.files.associate({ ext: ['md'], role: 'editor' });
    d.dock().badge(3);
    d.every('1h').on('tick', () => {});
  }, { features: all });
  assert.deepEqual(ir.features, ['dock', 'drop', 'files', 'menu', 'shortcuts', 'timers', 'tray', 'windows']);
  const w = ir.nodes.find((n) => n.id === 'window:w')!;
  assert.match((w.props.title as any).$instance, /^λ\d+$/);
  assert.deepEqual(w.props.hideOn, ['blur']);
});

test('widgets are feature gated and validate card fields at build time', () => {
  const card = (d: any) => d.widget('count').title('Tasks').content((w: any) => w.metric(0));
  assert.match(err(() => plan(card, { features: [] })).message, /needs the feature "widgets"/);
  assert.match(err(() => plan((d: any) => d.widget('a'))).message, /no title/);
  assert.match(err(() => plan((d: any) => d.widget('a').families('large'))).message, /small, medium/);
  assert.match(err(() => plan((d: any) => d.widget('a').metric({}))).message, /metric/);
  assert.match(err(() => plan((d: any) => d.widget('a').link('go', 'https:\/\/example.org'))).message, /route/);
  assert.match(err(() => plan((d: any) => d.widget('a').content(async () => {}))).message, /Promise/);
});
