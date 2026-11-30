// Builds slop's eval sandbox (web/sandbox) into each app that uses it:
//
//   <app>/sandbox/worker.js  src/worker.js and src/engine.js bundled with
//                            QuickJS (its WebAssembly inlined: no network)
//   <app>/sandbox/host.js    src/host.js, the page's side (QuickSandbox)
//
// `make sandbox` runs it. Each output's first line is its source stamp
// (../build-stamp.mjs), which pkg/host's TestBuildOutputsFresh checks.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { stamp } from '../build-stamp.mjs';

// the apps whose pages run an assistant in the sandbox
const APPS = ['../../apps/grove'];

const banner = stamp('slop eval sandbox, built from web/sandbox');
// QuickJS's emscripten build asks for node modules it never uses in a browser
const stubNode = {
  name: 'stub-node',
  setup(b) {
    b.onResolve({ filter: /^(fs|path|crypto)$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' }));
  },
};
const worker = await build({
  entryPoints: ['src/worker.js'], bundle: true, format: 'iife', platform: 'browser', target: 'es2020', minify: true,
  write: false, legalComments: 'none', logLevel: 'warning', banner: { js: banner }, plugins: [stubNode],
  define: { 'process.env.NODE_ENV': '"production"' },
});
const host = banner + '\n' + readFileSync('src/host.js', 'utf8');
for (const app of APPS) {
  mkdirSync(`${app}/sandbox`, { recursive: true });
  writeFileSync(`${app}/sandbox/worker.js`, worker.outputFiles[0].text);
  writeFileSync(`${app}/sandbox/host.js`, host);
  console.log('built', `${app}/sandbox`, '(worker.js', worker.outputFiles[0].text.length, 'bytes)');
}
