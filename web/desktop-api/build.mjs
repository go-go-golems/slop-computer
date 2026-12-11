// Builds the desktop API for goja: one script that defines
// globalThis.SlopDesktop, written to pkg/desktopapi/assets/desktop-api.js
// with the source stamp TestBuildOutputsFresh checks. Slop Desktop bundles
// the TypeScript sources itself (desktop/build.mjs).
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { stamp } from '../build-stamp.mjs';

const out = '../../pkg/desktopapi/assets/desktop-api.js';
const r = await build({
  entryPoints: ['src/goja.ts'],
  bundle: true,
  format: 'iife',
  // goja: ES2017 is safe (async functions, Proxy, Symbol); esbuild lowers
  // object spread, optional chaining and ??.
  target: 'es2017',
  write: false,
  legalComments: 'none',
  logLevel: 'warning',
});
mkdirSync('../../pkg/desktopapi/assets', { recursive: true });
writeFileSync(out, `${stamp('built from web/desktop-api by make desktop-api')}\n${r.outputFiles[0].text}`);
console.log(`wrote ${out}`);
