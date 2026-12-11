// Installations: stores whose app declares the desktop capability, enabled
// on this computer by the owner (SLOP-015). Each has a folder under
// <userData>/installations/<store>/ with its delegate's secret, its
// parameters, the code of the snapshot it runs, and its journal.
//
// Its delegate is a root delegate of the owner, minted and revoked with
// the launch secret (/auth/desktop/delegate, /revoke; SLOP-014 14.3), so it
// does not die with the CLI login. The owner's CLI login does the rest of
// what needs the owner: reading desktop files, mounting the store for its
// windows, the app's desktop policy cell. checkDelegate/ensureDelegate and
// ensurePlace are the pieces of the reconciler (SLOP-015 16.5.3); its URL
// is derived from the current port, never stored.
// Pure Node: tested against the real slop binary.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { slopRequest } from '../net.ts';
import { hosts, mainURL, writeAtomic } from '../settings.ts';
import { callVerb } from './api.ts';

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
/** An installation delegate lasts DELEGATE_DAYS and is replaced when it
 * has less than RENEW_WITHIN_DAYS left. */
export const DELEGATE_DAYS = 30;
export const RENEW_WITHIN_DAYS = 10;
const DAY = 86_400_000;

export class Installations {
  readonly root: string;
  readonly binary: string;
  port: number;
  /** the server's launch secret (desktop mode), for the delegate routes */
  private launchSecret: () => string;

  constructor(root: string, binary: string, port: number, launchSecret: () => string) {
    this.root = root;
    this.binary = binary;
    this.port = port;
    this.launchSecret = launchSecret;
  }

  /** url is the store's page on the live host, at the current port. */
  url(store: string): string {
    return `http://${hosts(this.port).live}/desktop/${store}`;
  }

  /** desktop calls a launch-secret route of the server (desktop mode). */
  private async desktop(path: string, body: Record<string, unknown>): Promise<any> {
    const r = await slopRequest(this.port, 'POST', path, {
      host: hosts(this.port).main,
      headers: { Authorization: `Desktop ${this.launchSecret()}` },
      body,
    });
    let out: any;
    try {
      out = JSON.parse(r.body);
    } catch {
      out = null;
    }
    if (r.status !== 200) throw new Error(`${path}: ${out?.error?.message ?? r.body.slice(0, 200)}`);
    return out;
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
    mkdirSync(this.dir(store), { recursive: true });
    const id = await this.mintDelegate(store, src.level);
    this.writeCode(src);
    const inst: Installation = {
      store, app: src.app, title: src.title || store, snapshot: src.snapshot, entry: src.entry,
      features: src.features, level: src.level, delegateId: id, installedAt: new Date().toISOString(),
    };
    this.put(inst);
    await this.ensurePlace(inst);
    return inst;
  }

  /** mintDelegate makes a root delegate for store at level and stores its
   * secret (mode 0600) in the installation's folder; it returns its id. */
  private async mintDelegate(store: string, level: string): Promise<string> {
    const d = await this.desktop('/auth/desktop/delegate', { name: `Slop Desktop: ${store}`, store, level, days: DELEGATE_DAYS });
    if (typeof d?.id !== 'string' || typeof d?.secret !== 'string') throw new Error('the server did not return a delegate');
    const dir = this.dir(store);
    const fresh = join(dir, 'delegate.secret.new');
    writeFileSync(fresh, d.secret + '\n', { mode: 0o600 });
    renameSync(fresh, join(dir, 'delegate.secret'));
    return d.id;
  }

  private revoke(id: string): Promise<void> {
    return this.desktop('/auth/desktop/revoke', { id }).then(() => undefined);
  }

  /** checkDelegate asks the delegate itself (whoami) whether it is still
   * what the installation needs: a root, at the installation's level, for
   * more than RENEW_WITHIN_DAYS. It returns why not, or null. */
  async checkDelegate(inst: Installation, now = Date.now()): Promise<string | null> {
    let who: any;
    try {
      who = await callVerb(this.port, this.secret(inst.store), 'whoami', {}, 15_000);
    } catch (e) {
      return `it does not answer (${(e as Error).message})`;
    }
    if ((who?.chain ?? []).length !== 1) return 'it was made by another delegate (the CLI login)';
    if (who?.limits?.maxLevel !== inst.level) return `its level is ${who?.limits?.maxLevel}, the app asks for ${inst.level}`;
    const exp = Number(who?.limits?.expiresAt ?? 0);
    if (!exp || exp < now + RENEW_WITHIN_DAYS * DAY) return 'it expires within 10 days';
    return null;
  }

  /** ensureDelegate replaces the delegate when checkDelegate finds a
   * reason: a new one first, then the old one is revoked. It returns the
   * reason, or null when the delegate was fine. */
  async ensureDelegate(inst: Installation, now = Date.now()): Promise<string | null> {
    const why = await this.checkDelegate(inst, now);
    if (!why) return null;
    const id = await this.mintDelegate(inst.store, inst.level);
    if (inst.delegateId && inst.delegateId !== id) await this.revoke(inst.delegateId).catch(() => {});
    this.put({ ...(this.get(inst.store) ?? inst), delegateId: id });
    return why;
  }

  /** ensurePlace makes sure the store is mounted for its windows on the
   * current live host, and the app's desktop policy cell is on. */
  async ensurePlace(inst: Installation): Promise<void> {
    const live = hosts(this.port).live;
    const path = `/desktop/${inst.store}`;
    // mount.ls rows are {mount: {host, path, store, …}, kind, url}
    const rows = ((await this.cli(['mount', 'ls', '--host', live]).catch(() => [])) ?? []) as { mount?: { path?: string; store?: string } }[];
    if (!rows.some((r) => r.mount?.path === path && r.mount?.store === inst.store)) await this.cli(['mount', 'set', live, path, inst.store]);
    await this.cli(['policy', 'set', inst.app, 'desktop', '@admin', 'on']);
  }

  /** moveMounts moves every mount of the old port's live and static hosts
   * to the current port's (a port change, SLOP-014 14.4). */
  async moveMounts(oldPort: number): Promise<{ moved: string[]; kept: string[] }> {
    const from = hosts(oldPort), to = hosts(this.port);
    const out = { moved: [] as string[], kept: [] as string[] };
    for (const k of ['live', 'static'] as const) {
      const r = await this.cli(['mount', 'rehost', '--from', from[k], '--to', to[k]]);
      out.moved.push(...(r?.moved ?? []).map((p: string) => to[k] + p));
      out.kept.push(...(r?.kept ?? []).map((p: string) => to[k] + p));
    }
    return out;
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
    if (inst.delegateId) await this.revoke(inst.delegateId).catch(() => {});
    await this.cli(['mount', 'rm', hosts(this.port).live, `/desktop/${store}`]).catch(() => {});
    rmSync(this.dir(store), { recursive: true, force: true });
    this.save(this.list().filter((i) => i.store !== store));
  }
}

function info(src: DesktopSource): InstallInfo {
  return { store: src.store, app: src.app, title: src.title || src.store, snapshot: src.snapshot, features: src.features, level: src.level };
}
