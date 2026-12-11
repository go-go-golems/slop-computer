import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { appleScriptString, cliState, installCLI, shellQuote } from './cli.ts';

test('installCLI links once and never replaces a foreign slop', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'slop-cli-'));
  const binary = join(dir, 'Slop Desktop.app', 'slop');
  const target = join(dir, 'bin', 'slop');
  assert.equal(cliState(binary, target), 'missing');
  assert.match(await installCLI(binary, target), /Installed/);
  assert.equal(cliState(binary, target), 'installed');
  assert.match(await installCLI(binary, target), /already runs/);

  const other = join(dir, 'other-slop');
  writeFileSync(other, '');
  const target2 = join(dir, 'bin2', 'slop');
  await installCLI(other, target2);
  assert.equal(cliState(binary, target2), 'foreign');
  await assert.rejects(installCLI(binary, target2), /not Slop Desktop's/);

  const plain = join(dir, 'plain');
  writeFileSync(plain, '');
  assert.equal(cliState(binary, plain), 'foreign');
  symlinkSync(binary, join(dir, 'rel'));
  assert.equal(cliState(binary, join(dir, 'rel')), 'installed');
});

test('quoting for sh and AppleScript', () => {
  assert.equal(shellQuote(`/A b/it's`), `'/A b/it'\\''s'`);
  assert.equal(appleScriptString(`say "hi" \\ there`), `"say \\"hi\\" \\\\ there"`);
});
