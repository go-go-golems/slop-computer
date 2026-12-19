import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, plan } from '../../../../web/desktop-api/src/index.ts';
import { Scene } from './scene.ts';
import { widgetCatalog, widgetKey } from './widgets.ts';

function fixture() {
  const writes: string[] = [];
  const logs: string[] = [];
  const catalog = widgetCatalog({ publish: data => { writes.push(data); } },
    store => store !== 'denied', s => logs.push(s));
  const scene = new Scene({ widget: catalog.adapter }, { dispatch: async () => {} });
  function install(store: string) {
    const p = plan((d: any) => d.widget('unread').title('Notes').content((w: any) => {
      w.metric(d.state('unread', 0));
      w.list(['a', 'b', 'c', 'd']);
      w.link('Open', '/inbox');
    }));
    const engine = new Engine(p, { sync: true, patch: ops => scene.patch(store, ops) });
    scene.apply(store, p.ir.nodes, engine.start());
    return engine;
  }
  return { catalog, scene, install, writes, logs, read: () => JSON.parse(writes.at(-1)!) };
}

test('one publication for a turn, distinct stores, no routes or arbitrary properties on disk', async () => {
  const { catalog, scene, install, writes, logs, read } = fixture();
  const a = install('notes');
  install('other');
  install('denied');
  await Promise.resolve();
  assert.equal(writes.length, 1);
  assert.match(logs[0], /unapproved/);
  const [first, second] = read();
  assert.equal(read().length, 2);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first, {
    id: first.id, store: 'notes', title: 'Notes', list: ['a', 'b', 'c'],
    label: 'Open', metric: '0', families: ['small', 'medium'],
  });
  const url = `slop-widget://open/${first.id}`;
  assert.equal(widgetKey(url), first.id);
  assert.deepEqual(catalog.destination(first.id), { store: 'notes', route: '/inbox' });
  for (const bad of [url + '?route=/private', url + '/extra', 'slop-widget://open/abc', 'file:///']) {
    assert.equal(widgetKey(bad), undefined);
  }
  assert.throws(() => scene.set('notes', 'widget:unread', { metric: 42 }, 'page'), /plan only/);
  a.setBase('state:unread', 1);
  a.setBase('state:unread', 2);
  await Promise.resolve();
  assert.equal(writes.length, 2);
  assert.deepEqual(read()[0], { ...first, metric: '2' });
  scene.remove('notes');
  assert.equal(catalog.destination(first.id), undefined);
  await Promise.resolve();
  assert.deepEqual(read(), [second]);
  install('notes');
  await Promise.resolve();
  assert.equal(read()[1].id, first.id);
  scene.remove('notes');
  catalog.close();
  await Promise.resolve();
  assert.deepEqual(read(), []);
});

test('a failed publication can be retried, including an empty startup', () => {
  let attempts = 0;
  const logs: string[] = [];
  const catalog = widgetCatalog({ publish(json) {
    assert.equal(json, '[]');
    if (++attempts === 1) throw new Error('offline');
  } }, () => true, s => logs.push(s));
  catalog.flush();
  catalog.flush();
  catalog.flush();
  assert.equal(attempts, 2);
  assert.match(logs[0], /offline/);
});
