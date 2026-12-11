// The example app's plan in Node must equal the golden IR that the Go test
// (goja, pkg/desktopapi/plan_test.go) also checks: one IR, two evaluators.
// UPDATE_GOLDEN=1 rewrites the golden file.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { plan } from '../src/index.ts';

const app = resolve(import.meta.dirname, '../../../apps/examples/desktop-notes');
const golden = resolve(import.meta.dirname, '../../../pkg/desktopapi/testdata/desktop-notes.ir.json');

/** strip removes source locations, which differ between V8 and goja. */
export function strip(v: any): any {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'src').map(([k, x]) => [k, strip(x)]));
  }
  return v;
}

function textFiles(dir: string, out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) textFiles(p, out);
    else if (/\.(js|md|json)$/.test(name)) out[relative(app, p)] = readFileSync(p, 'utf8');
  }
  return out;
}

test('the example app plans to the golden IR', async () => {
  const manifest = JSON.parse(readFileSync(join(app, 'app.json'), 'utf8'));
  const mod = await import(pathToFileURL(join(app, 'desktop.js')).href);
  const { ir } = plan(mod.default, {
    app: 'desktop-notes', store: 'desktop-notes', snapshot: 0, platform: 'darwin',
    features: [...manifest.capabilities.desktop.features].sort(), files: textFiles(app),
  });
  const got = JSON.stringify(strip(ir), null, 2) + '\n';
  if (process.env.UPDATE_GOLDEN) writeFileSync(golden, got);
  assert.equal(got, readFileSync(golden, 'utf8'));
});
