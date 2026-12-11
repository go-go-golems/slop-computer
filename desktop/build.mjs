// Builds Slop Desktop with esbuild: the main process and the preload
// script as CommonJS (what Electron loads), the renderer pages as browser
// scripts, and copies the HTML and icons next to them in dist/.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });

const common = { bundle: true, sourcemap: true, logLevel: 'info' };
await build({
  ...common,
  entryPoints: ['src/main/index.ts'],
  outfile: 'dist/main.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'electron-updater'],
});
// The app process of a desktop app (SLOP-015): Electron forks it as a
// utility process. It imports the app's desktop file at run time.
await build({
  ...common,
  entryPoints: ['src/appproc/main.ts'],
  outfile: 'dist/appproc.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});
await build({
  ...common,
  entryPoints: ['src/preload/shell.ts'],
  outfile: 'dist/shell-preload.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});
await build({
  ...common,
  entryPoints: ['src/preload/settings.ts'],
  outfile: 'dist/preload.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});
await build({
  ...common,
  entryPoints: ['src/renderer/settings.ts', 'src/renderer/logs.ts'],
  outdir: 'dist/renderer',
  platform: 'browser',
  format: 'iife',
  target: 'chrome130',
});
for (const f of ['settings.html', 'logs.html', 'style.css', 'logs.css']) {
  cpSync(`src/renderer/${f}`, `dist/renderer/${f}`);
}
cpSync('resources/icons', 'dist/icons', { recursive: true });
