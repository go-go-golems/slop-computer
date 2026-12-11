// Backups of the data directory. slop's databases run in WAL mode, so a
// consistent copy is taken with the server stopped (the caller stops it).
// A backup includes secret.key: without it every sandbox origin and every
// stored app secret would change.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const KEEP = 5;

export interface Backup {
  name: string;
  path: string;
  createdMs: number;
}

const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, '-');

export function backupNow(dataDir: string, backupsDir: string, label = ''): Backup {
  if (!existsSync(dataDir)) throw new Error(`no data directory at ${dataDir}`);
  mkdirSync(backupsDir, { recursive: true });
  const name = label ? `${stamp()}-${label}` : stamp();
  const path = join(backupsDir, name);
  cpSync(dataDir, path, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  prune(backupsDir);
  return { name, path, createdMs: statSync(path).mtimeMs };
}

export function list(backupsDir: string): Backup[] {
  if (!existsSync(backupsDir)) return [];
  return readdirSync(backupsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ name: d.name, path: join(backupsDir, d.name), createdMs: statSync(join(backupsDir, d.name)).mtimeMs }))
    .sort((a, b) => b.name.localeCompare(a.name));
}

// prune keeps the newest KEEP backups. Names start with an ISO timestamp,
// so they sort by time.
export function prune(backupsDir: string, keep = KEEP): void {
  for (const b of list(backupsDir).slice(keep)) rmSync(b.path, { recursive: true, force: true });
}

// restore replaces the data directory with a backup (server stopped). The
// current data is moved aside, not deleted, as data.before-restore-<time>.
export function restore(name: string, dataDir: string, backupsDir: string): string {
  const src = join(backupsDir, name);
  if (name.includes('/') || name.includes('..') || !existsSync(src)) throw new Error(`no backup named ${name}`);
  const aside = `${dataDir}.before-restore-${stamp()}`;
  if (existsSync(dataDir)) renameSync(dataDir, aside);
  cpSync(src, dataDir, { recursive: true, preserveTimestamps: true });
  return aside;
}
