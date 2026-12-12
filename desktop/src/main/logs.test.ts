import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { LogFile } from './logs.ts';

test('LogFile keeps a tail and rotates at the size limit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slop-logs-'));
  const log = new LogFile(join(dir, 'logs', 'slop.log'), 100, 2);
  log.write('one\ntwo\nthr');
  log.write('ee\n');
  assert.deepEqual(log.tail(2), ['two', 'three']);
  for (let i = 0; i < 20; i++) log.write(`line ${i} of the log\n`);
  assert.ok(existsSync(join(dir, 'logs', 'slop.log.1')));
  assert.ok(existsSync(join(dir, 'logs', 'slop.log.2')));
  assert.ok(!existsSync(join(dir, 'logs', 'slop.log.3')));
  assert.ok(readFileSync(join(dir, 'logs', 'slop.log'), 'utf8').length <= 100);
  assert.equal(log.tail(1)[0], 'line 19 of the log');
});
