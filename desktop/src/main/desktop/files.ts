// Files the operating system hands to Slop Desktop (SLOP-015): opened with
// it (Open With, a double click on a type it is the default for) or dropped
// on its dock icon. File types are fixed in the bundle (FILE_TYPES, also in
// electron-builder.yml); an app's d.files.associate({ext}) only routes them.
// Pure, for tests.
import { statSync } from 'node:fs';
import { basename, extname } from 'node:path';

import type { IRNode } from '../../../../web/desktop-api/src/index.ts';

/** The types the bundle declares (electron-builder.yml fileAssociations). */
export { FILE_TYPES } from '../../../../web/desktop-api/src/index.ts';

const MIME: Record<string, string> = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.html': 'text/html',
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.eml': 'message/rfc822', '.ics': 'text/calendar', '.zip': 'application/zip',
};

export const mimeOf = (p: string) => MIME[extname(p).toLowerCase()] ?? 'application/octet-stream';

export interface FileItem {
  kind: 'file';
  name: string;
  path: string;
  size: number;
  type: string;
}

export function fileItem(p: string): FileItem {
  return { kind: 'file', name: basename(p), path: p, size: statSync(p).size, type: mimeOf(p) };
}

export function accepts(accept: any, type: string): boolean {
  const types: string[] = accept?.types ?? ['*/*'];
  return types.some((t) => t === '*/*' || t === type || (t.endsWith('/*') && type.startsWith(t.slice(0, -1))));
}

export interface FileTarget {
  store: string;
  title: string;
  node: string;
  /** files: an 'open' event; drop: a 'drop' event with target 'dock' */
  via: 'files' | 'drop';
}

export interface InstView {
  store: string;
  title: string;
  nodes: IRNode[];
  props(id: string): Record<string, unknown>;
}

/** targetsFor lists, per installation, where a file goes: its files node
 * for the extension, or else a drop node on the dock that accepts the
 * type. At most one target per installation. */
export function targetsFor(path: string, insts: InstView[]): FileTarget[] {
  const ext = extname(path).slice(1).toLowerCase();
  const type = mimeOf(path);
  const out: FileTarget[] = [];
  for (const i of insts) {
    const f = i.nodes.find((n) => n.kind === 'files' && ((i.props(n.id).ext as string[]) ?? []).includes(ext));
    if (f) {
      out.push({ store: i.store, title: i.title, node: f.id, via: 'files' });
      continue;
    }
    const d = i.nodes.find((n) => {
      if (n.kind !== 'drop') return false;
      const p = i.props(n.id) as any;
      return ((p.targets as string[]) ?? []).includes('dock') && accepts(p.accept, type);
    });
    if (d) out.push({ store: i.store, title: i.title, node: d.id, via: 'drop' });
  }
  return out;
}
