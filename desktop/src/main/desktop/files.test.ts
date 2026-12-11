import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type IRNode, plan } from '../../../../web/desktop-api/src/index.ts';
import { accepts, targetsFor } from './files.ts';

const view = (store: string, entry: (d: any) => void, features: string[]) => {
  const { ir } = plan(entry, { features, platform: 'darwin' });
  const byId = new Map(ir.nodes.map((n: IRNode) => [n.id, n]));
  return { store, title: store, nodes: ir.nodes, props: (id: string) => byId.get(id)!.props };
};

const notes = view('notes', (d) => d.files.associate({ ext: ['md', 'txt'] }).on('open', () => {}), ['files']);
const inbox = view('inbox', (d) => d.drop('in').targets('dock').accept({ types: ['text/*'] }).on('drop', () => {}), ['drop']);
const pics = view('pics', (d) => d.drop('in').targets('dock').accept({ types: ['image/*'] }).on('drop', () => {}), ['drop']);

test('files nodes by extension, dock drops by type, one target per app', () => {
  assert.deepEqual(targetsFor('/x/a.md', [notes, pics]), [{ store: 'notes', title: 'notes', node: 'files:md,txt', via: 'files' }]);
  assert.deepEqual(targetsFor('/x/A.TXT', [notes, inbox]).map((t) => [t.store, t.via]), [['notes', 'files'], ['inbox', 'drop']]);
  assert.deepEqual(targetsFor('/x/p.png', [notes, inbox, pics]).map((t) => t.store), ['pics']);
  assert.deepEqual(targetsFor('/x/a.csv', [notes, pics]), []);
});

test('accept patterns', () => {
  assert.ok(accepts(undefined, 'application/pdf'));
  assert.ok(accepts({ types: ['text/*'] }, 'text/markdown'));
  assert.ok(!accepts({ types: ['text/*'] }, 'image/png'));
  assert.ok(accepts({ types: ['image/png'] }, 'image/png'));
});

test('a type the bundle does not declare is a diagnostic', () => {
  const { ir } = plan((d: any) => d.files.associate({ ext: ['md', 'docx'] }).on('open', () => {}), { features: ['files'] });
  assert.match(ir.diagnostics.join('\n'), /does not open \.docx files; it opens md, txt/);
});
