import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { backupNow, list, prune, restore } from './backup.ts';

test('backups copy the data directory, prune, and restore', async () => {
  const root = mkdtempSync(join(tmpdir(), 'slop-backup-'));
  const data = join(root, 'data');
  const backups = join(root, 'backups');
  mkdirSync(join(data, 'stores', 'st_1'), { recursive: true });
  writeFileSync(join(data, 'secret.key'), 'k'.repeat(64));
  writeFileSync(join(data, 'stores', 'st_1', 'store.db'), 'v1');

  const b = backupNow(data, backups, 'manual');
  assert.equal(readFileSync(join(b.path, 'secret.key'), 'utf8'), 'k'.repeat(64));
  writeFileSync(join(data, 'stores', 'st_1', 'store.db'), 'v2');

  const aside = restore(b.name, data, backups);
  assert.equal(readFileSync(join(data, 'stores', 'st_1', 'store.db'), 'utf8'), 'v1');
  assert.equal(readFileSync(join(aside, 'stores', 'st_1', 'store.db'), 'utf8'), 'v2');
  assert.throws(() => restore('../data', data, backups), /no backup/);

  for (let i = 0; i < 6; i++) {
    mkdirSync(join(backups, `2026-01-0${i + 1}T00-00-00-000Z`));
  }
  prune(backups, 5);
  assert.equal(list(backups).length, 5);
  assert.ok(existsSync(b.path), 'the newest backup is kept');
});
