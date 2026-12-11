// Installations: stores whose app declares the desktop capability, enabled
// on this computer by the owner (SLOP-015). Each has a folder under
// <userData>/installations/<store>/ with its delegate's secret, its
// parameters, the code of the snapshot it runs, and its journal. The
// owner's CLI login (made by slop auth desktop) does what needs the owner:
// reading the desktop files, minting the installation's delegate, mounting
// the store for windows, and turning the app's desktop policy cell on.
// Pure Node: tested against the real slop binary.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { hosts, mainURL, writeAtomic } from '../settings.ts';

export interface DesktopFile {
  path: string;
  source: string;
  encoding?: 'base64';
}

export interface DesktopSource {
  store: string;
  app: string;
  snapshot: number;
  title?: string;
  entry: string;
  include: string[];
  features: string[];
  level: string;
  files: DesktopFile[];
  unchanged?: boolean;
  note?: string;
}

export interface Installation {
  store: string;
  app: string;
  title: string;
  snapshot: number;
  entry: string;
  features: string[]; // what the owner approved
  level: string;
  delegateId: string;
  /** when the delegate was made; it lasts DELEGATE_DAYS, renewed after RENEW_DAYS */
  delegateAt?: string;
  url: string; // the store's page on the live host, for windows
  installedAt: string;
  /** a newer snapshot that asks for more than was approved */
  pending?: { snapshot: number; features: string[]; level: string };
}

export interface InstallInfo {
  store: string;
  app: string;
  title: string;
  snapshot: number;
  features: string[];
  level: string;
}

const STORE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const DELEGATE_DAYS = 30;
export const RENEW_DAYS = 20;

export class Installations {
  readonly root: string;
  readonly binary: string;
  port: number;

  constructor(root: string, binary: string, port: number) {
    this.root = root;
    this.binary = binary;
    this.port = port;
  }

  private get file() {
    return join(this.root, 'installations.json');
  }

  list(): Installation[] {
    if (!existsSync(this.file)) return [];
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Installation[];
    } catch {
      return [];
    }
  }

  get(store: string): Installation | undefined {
    return this.list().find((i) => i.store === store);
  }

  private save(list: Installation[]) {
    writeAtomic(this.file, JSON.stringify(list, null, 2) + '\n');
  }

  put(inst: Installation) {
    this.save([...this.list().filter((i) => i.store !== inst.store), inst]);
  }

  dir(store: string): string {
    if (!STORE_ID.test(store)) throw new Error(`not a store id: ${store}`);
    return join(this.root, 'installations', store);
  }

  codeDir(inst: Pick<Installation, 'store' | 'app' | 'snapshot'>): string {
    return join(this.dir(inst.store), 'code', `${inst.app}@${inst.snapshot}`);
  }

  secret(store: string): string {
    return readFileSync(join(this.dir(store), 'delegate.secret'), 'utf8').trim();
  }

  params(store: string): Record<string, unknown> {
    try {
      return JSON.parse(readFileSync(join(this.dir(store), 'params.json'), 'utf8'));
    } catch {
      return {};
    }
  }

  saveParam(store: string, id: string, value: unknown) {
    const p = this.params(store);
    p[id] = value;
    writeAtomic(join(this.dir(store), 'params.json'), JSON.stringify(p, null, 2) + '\n');
  }

  /** cli runs the slop CLI as the owner (its stored login), JSON out. */
  cli(args: string[]): Promise<any> {
    return new Promise((resolve, reject) => {
      execFile(this.binary, ['--server', mainURL(this.port), ...args, '-o', 'json'], { env: process.env, timeout: 60_000 },
        (err, stdout, stderr) => {
          if (err) return reject(new Error(`slop ${args.join(' ')}: ${stderr.trim() || err.message}`));
          try {
            resolve(stdout.trim() ? JSON.parse(stdout) : null);
          } catch {
            resolve(stdout);
          }
        });
    });
  }

  /** source fetches a store's desktop code as the owner. */
  async source(store: string, have = ''): Promise<DesktopSource> {
    if (!STORE_ID.test(store)) throw new Error(`not a store id: ${store}`);
    const args = ['app', 'desktop', store];
    if (have) args.push('--have', have);
    return (await this.cli(args)) as DesktopSource;
  }

  /** candidates lists the owner's stores whose app declares the capability. */
  async candidates(): Promise<InstallInfo[]> {
    const stores = ((await this.cli(['store', 'ls'])) ?? []) as { id: string; app?: string; title?: string }[];
    const installed = new Set(this.list().map((i) => i.store));
    const out: InstallInfo[] = [];
    for (const s of stores) {
      if (!s.app || installed.has(s.id)) continue;
      try {
        const src = await this.source(s.id);
        if (src.entry) out.push(info(src));
      } catch {
        /* not readable or not an app: skip */
      }
    }
    return out;
  }

  /** writeCode puts a snapshot's desktop files under the code folder. */
  writeCode(src: DesktopSource): string {
    const dir = this.codeDir(src);
    rmSync(dir, { recursive: true, force: true });
    for (const f of src.files) {
      if (f.path.startsWith('/') || f.path.split('/').includes('..')) continue;
      const p = join(dir, f.path);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, f.encoding === 'base64' ? Buffer.from(f.source, 'base64') : f.source);
    }
    // The desktop file is an ES module; say so unless the app does.
    if (!existsSync(join(dir, 'package.json'))) writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n');
    return dir;
  }

  /** install enables a store on this desktop: approve() sees what it asks
   * for and may refuse. Idempotent for a store already installed. */
  async install(store: string, approve: (i: InstallInfo) => Promise<boolean>): Promise<Installation> {
    const src = await this.source(store);
    if (!src.entry) throw new Error(src.note || `${store} declares no desktop capability`);
    if (!(await approve(info(src)))) throw new Error('not approved');
    const dir = this.dir(store);
    mkdirSync(dir, { recursive: true });
    const del = await this.mintDelegate(store, src.level, join(dir, 'delegate.secret'));
    const live = hosts(this.port).live;
    const path = `/desktop/${store}`;
    try {
      await this.cli(['mount', 'set', live, path, store]);
    } catch (e) {
      if (!/conflict|already/i.test((e as Error).message)) throw e;
    }
    await this.cli(['policy', 'set', src.app, 'desktop', '@admin', 'on']);
    this.writeCode(src);
    const inst: Installation = {
      store, app: src.app, title: src.title || store, snapshot: src.snapshot, entry: src.entry,
      features: src.features, level: src.level, delegateId: delegateIdOf(del), delegateAt: new Date().toISOString(),
      url: `http://${live}${path}`, installedAt: new Date().toISOString(),
    };
    this.put(inst);
    return inst;
  }

  private mintDelegate(store: string, level: string, secretFile: string): Promise<any> {
    return this.cli(['delegate', 'new', `Slop Desktop: ${store}`, '--store', store, '--level', level,
      '--days', String(DELEGATE_DAYS), '--secretFile', secretFile]);
  }

  /** renew replaces an installation's delegate once it is RENEW_DAYS old
   * (or `force`): a new one first, then the old one is revoked. */
  async renew(inst: Installation, now = Date.now(), force = false): Promise<Installation> {
    const at = Date.parse(inst.delegateAt ?? inst.installedAt);
    if (!force && now - at < RENEW_DAYS * 86_400_000) return inst;
    const dir = this.dir(inst.store);
    const fresh = join(dir, 'delegate.secret.new');
    const del = await this.mintDelegate(inst.store, inst.level, fresh);
    renameSync(fresh, join(dir, 'delegate.secret'));
    if (inst.delegateId) await this.cli(['delegate', 'rm', inst.delegateId]).catch(() => {});
    const next = { ...inst, delegateId: delegateIdOf(del), delegateAt: new Date(now).toISOString() };
    this.put(next);
    return next;
  }

  /** update fetches the store's current snapshot. Code with no more
   * features and the same level applies; more needs approval (pending). */
  async update(inst: Installation): Promise<{ inst: Installation; changed: boolean }> {
    const src = await this.source(inst.store, `${inst.app}@${inst.snapshot}`);
    if (src.unchanged || !src.entry) return { inst, changed: false };
    const more = src.features.filter((f) => !inst.features.includes(f));
    if (more.length > 0 || src.level !== inst.level) {
      const next = { ...inst, pending: { snapshot: src.snapshot, features: src.features, level: src.level } };
      this.put(next);
      return { inst: next, changed: false };
    }
    this.writeCode(src);
    const next = { ...inst, snapshot: src.snapshot, entry: src.entry, title: src.title || inst.title, pending: undefined };
    this.put(next);
    return { inst: next, changed: true };
  }

  async uninstall(store: string): Promise<void> {
    const inst = this.get(store);
    if (!inst) return;
    if (inst.delegateId) await this.cli(['delegate', 'rm', inst.delegateId]).catch(() => {});
    await this.cli(['mount', 'rm', hosts(this.port).live, `/desktop/${store}`]).catch(() => {});
    rmSync(this.dir(store), { recursive: true, force: true });
    this.save(this.list().filter((i) => i.store !== store));
  }
}

/** delegateIdOf reads the id from `slop delegate new -o json` ({info: {id}}). */
function delegateIdOf(out: any): string {
  const id = out?.info?.id ?? out?.id;
  if (typeof id !== 'string' || !id) throw new Error('slop delegate new did not say the delegate\'s id');
  return id;
}

function info(src: DesktopSource): InstallInfo {
  return { store: src.store, app: src.app, title: src.title || src.store, snapshot: src.snapshot, features: src.features, level: src.level };
}
