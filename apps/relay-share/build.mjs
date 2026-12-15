#!/usr/bin/env node
// Assemble relay-share's pushed tree (SLOP3-049): its own files, and Relay's
// renderers and the viewer's side of sharing. `slop push` sends only regular
// files, so the tree is built rather than linked.
//
//   node apps/relay-share/build.mjs [out]          (default: apps/relay-share/dist)
//   slop push apps/relay-share/dist --store relay-share
//
// BUILD.json in the tree records each file's SHA-256, so the pushed tree says
// which Relay sources it runs.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const relay = join(here, '..', 'relay');
export const OWN = { 'app.json': 'app.json', 'actor.js': 'actor.js', 'index.html': 'index.html', 'js/boot.js': 'boot.js' };
// What the HTML export embeds (export.js VIEWER_FILES), plus docs.js and
// export.js (Export ▾ in the shared view), shareview.js and the vendored jsPDF.
export const FROM_RELAY = ['style.css', 'js/core.js', 'js/ui.js', 'js/chat.js', 'js/views.js', 'js/images.js', 'js/docs.js', 'js/export.js',
  'js/standins.js', 'js/viewer.js', 'js/shareview.js', 'vendor/jspdf.umd.min.js', 'vendor/jspdf.LICENSE'];

export function build(out = join(here, 'dist')) {
  out = resolve(out);
  if (existsSync(out)) {
    if (readdirSync(out).length && !existsSync(join(out, 'BUILD.json'))) throw new Error(out + ' exists and was not built here (no BUILD.json): not deleting it');
    rmSync(out, { recursive: true, force: true });
  }
  const files = {};
  const put = (from, to) => {
    if (!existsSync(from)) throw new Error('missing ' + from);
    mkdirSync(dirname(join(out, to)), { recursive: true });
    copyFileSync(from, join(out, to));
    files[to] = createHash('sha256').update(readFileSync(from)).digest('hex');
  };
  for (const [to, from] of Object.entries(OWN)) put(join(here, from), to);
  for (const f of FROM_RELAY) put(join(relay, f), f);
  // every script the page loads is in the tree
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) if (!files[src]) throw new Error('index.html loads ' + src + ', which is not in the tree');
  writeFileSync(join(out, 'BUILD.json'), JSON.stringify({ app: 'relay-share', built: new Date().toISOString(), files }, null, 2) + '\n');
  return { out, files };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { out, files } = build(process.argv[2]);
  console.log('built ' + out + ': ' + Object.keys(files).length + ' files');
}
