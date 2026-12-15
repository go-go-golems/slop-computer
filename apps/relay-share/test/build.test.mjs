// SLOP3-049: relay-share's tree. Run: node --test apps/relay-share/test/
import test from 'node:test';
import assert from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, OWN, FROM_RELAY } from '../build.mjs';

test('build: own files and Relay\'s, every loaded script present, BUILD.json', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'relay-share-')), 'dist');
  const { files } = build(out);
  for (const f of [...Object.keys(OWN), ...FROM_RELAY]) assert.ok(existsSync(join(out, f)), f);
  const manifest = JSON.parse(readFileSync(join(out, 'BUILD.json'), 'utf8'));
  assert.deepEqual(manifest.files, files);
  assert.equal(JSON.parse(readFileSync(join(out, 'app.json'), 'utf8')).actor, 'actor.js');
  build(out);   // rebuilding its own tree is fine
});

test('build: never deletes a folder it did not build', () => {
  const out = mkdtempSync(join(tmpdir(), 'relay-share-'));
  writeFileSync(join(out, 'precious.txt'), 'x');
  assert.throws(() => build(out), /not built here/);
  assert.ok(existsSync(join(out, 'precious.txt')));
});

test('the page has no agent, store, tools or Relay boot', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const f of ['store', 'agent', 'tools', 'share']) assert.ok(!html.includes(`src="js/${f}.js"`), f);
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(app.capabilities).sort(), ['db', 'downloads', 'user']);
});
