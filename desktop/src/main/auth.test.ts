import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { needsCLILogin, RENEW_BEFORE_MS } from './auth.ts';

test('needsCLILogin renews a missing, moved or expiring login', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'slop-cli-')), 'cli-login.json');
  const now = 1_800_000_000_000;
  assert.equal(needsCLILogin(f, 18300, now), true);
  const write = (server: string, expiresAt: number | null) =>
    writeFileSync(f, JSON.stringify({ server, remote: 'desktop', tokenId: 'dlg_1', expiresAt, scopes: [] }));
  write('http://slop.localhost:18300', now + RENEW_BEFORE_MS + 1000);
  assert.equal(needsCLILogin(f, 18300, now), false);
  assert.equal(needsCLILogin(f, 18301, now), true, 'another port');
  write('http://slop.localhost:18300', now + RENEW_BEFORE_MS - 1000);
  assert.equal(needsCLILogin(f, 18300, now), true, 'expires soon');
  writeFileSync(f, 'not json');
  assert.equal(needsCLILogin(f, 18300, now), true);
});
