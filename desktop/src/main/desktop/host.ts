// The desktop host (SLOP-015): installations, one app process each, and
// the scene that shows their plans. It routes the app processes' messages
// (plans, patches, live changes, requests) and the native side's events
// (clicks, presses, drops) between them. Native work goes through HostUI
// and the adapters, which the Electron main process provides; tests inject
// fakes. Pure Node.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IRNode } from '../../../../web/desktop-api/src/index.ts';
import { callVerb } from './api.ts';
import { AppProcess, type Spawn } from './appprocess.ts';
import { fileItem, type FileTarget, targetsFor } from './files.ts';
import { type InstallInfo, type Installation, Installations } from './installations.ts';
import { type Adapter, LiveError, Scene } from './scene.ts';

export interface PickedFile {
  name: string;
  path: string;
  size: number;
  type: string;
}

export interface HostUI {
  approve(info: InstallInfo, more?: boolean): Promise<boolean>;
  open(inst: Installation, route: string): Promise<void>;
  window(inst: Installation, id: string, action: string, args: Record<string, unknown>): Promise<unknown>;
  confirm(inst: Installation, message: string): Promise<boolean>;
  dialogOpen(inst: Installation, opts: Record<string, unknown>): Promise<PickedFile[]>;
  dialogSave(inst: Installation, opts: Record<string, unknown>): Promise<{ path: string } | null>;
  write(path: string, data: unknown): Promise<void>;
  upload(inst: Installation, file: { name: string; path?: string }): Promise<string>;
  notify(inst: Installation, title: string, opts: Record<string, unknown>): void;
  openSettings(): void;
  changed(): void;
  /** several apps open this file: which one (null: none) */
  choose(fileName: string, targets: FileTarget[]): Promise<FileTarget | null>;
  /** no app opens this file: open it the way the system would */
  openDefault(path: string): Promise<void>;
}

export interface ParamView {
  id: string;
  kind: string;
  props: Record<string, unknown>;
  value: unknown;
}

export interface InstStatus {
  store: string;
  app: string;
  title: string;
  snapshot: number;
  features: string[];
  level: string;
  state: 'starting' | 'running' | 'failed' | 'stopped';
  error?: string;
  pending?: Installation['pending'];
  params: ParamView[];
  log: string[];
  /** who has live changes on this app's desktop objects now */
  owners?: string[];
}

export interface HostOptions {
  installations: Installations;
  spawn: Spawn;
  adapters: Record<string, Adapter>;
  ui: HostUI;
  platform: string;
  port: number;
  log?(level: string, text: string): void;
}

export class DesktopHost {
  readonly scene: Scene;
  readonly installations: Installations;
  private o: HostOptions;
  private procs = new Map<string, AppProcess>();
  private stat = new Map<string, InstStatus>();
  private restarts = new Map<string, number[]>();

  constructor(o: HostOptions) {
    this.o = o;
    this.installations = o.installations;
    this.scene = new Scene(o.adapters, {
      dispatch: (inst, id, event, payload) => this.dispatch(inst, id, event, payload),
      instance: (inst, lambda, args) => this.proc(inst).instance(lambda, args),
      dynamic: (inst, menu) => this.proc(inst).dynamic(menu),
    });
    this.scene.onJournal = (inst, e) => this.persistJournal(inst, e);
  }

  /** persistJournal appends to installations/<store>/journal.jsonl and
   * keeps its last 1,000 entries. */
  private journalLines = new Map<string, number>();
  private persistJournal(store: string, e: unknown) {
    try {
      const file = join(this.installations.dir(store), 'journal.jsonl');
      appendFileSync(file, JSON.stringify(e) + '\n');
      const n = (this.journalLines.get(store) ?? 0) + 1;
      this.journalLines.set(store, n);
      if (n % 500 === 0) {
        const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
        if (lines.length > 1000) writeFileSync(file, lines.slice(-1000).join('\n') + '\n');
      }
    } catch {
      /* the installation was removed meanwhile */
    }
  }

  private proc(store: string): AppProcess {
    const p = this.procs.get(store);
    if (!p || p.exited) throw new Error(`${store} is not running on the desktop`);
    return p;
  }

  private log(level: string, text: string) {
    this.o.log?.(level, text);
  }

  private inst(store: string): Installation {
    const i = this.installations.get(store);
    if (!i) throw new LiveError('not_installed', `${store} is not installed on this desktop`);
    return i;
  }

  private status(store: string, patch: Partial<InstStatus>) {
    const i = this.installations.get(store);
    const prev = this.stat.get(store);
    const next: InstStatus = {
      store, app: i?.app ?? '', title: i?.title ?? store, snapshot: i?.snapshot ?? 0, features: i?.features ?? [],
      level: i?.level ?? '', state: 'stopped', params: [], log: [], ...prev, ...patch, pending: i?.pending,
    };
    this.stat.set(store, next);
    this.o.ui.changed();
  }

  private note(store: string, line: string) {
    const s = this.stat.get(store);
    if (!s) return;
    s.log = [...s.log, `${new Date().toTimeString().slice(0, 8)} ${line}`].slice(-50);
  }

  statuses(): InstStatus[] {
    return this.installations.list().map((i) => ({
      ...(this.stat.get(i.store) ?? {
        store: i.store, app: i.app, title: i.title, snapshot: i.snapshot, features: i.features, level: i.level,
        state: 'stopped' as const, params: [], log: [],
      }),
      // from the installation, not the cached status: an update check
      // marks an installation pending without changing its process state
      pending: i.pending,
      owners: this.scene.owners(i.store),
    }));
  }

  // --- lifecycle --------------------------------------------------------------------

  async startAll(): Promise<void> {
    await Promise.all(this.installations.list().map(async (i) => {
      await this.reconcile(i.store, true);
      await this.start(i.store).catch(() => {});
    }));
  }

  /** reconcile makes what an installation owns outside its record match
   * it (SLOP-015 16.5.3): a delegate that is a root, at its level, not
   * about to expire (asked of the delegate itself); with place, also its
   * mount on the current live host and the app's policy cell. It returns
   * true when it replaced the delegate (a running app process needs a
   * restart to use the new secret). Failures are logged, not thrown. */
  async reconcile(store: string, place = false, now = Date.now()): Promise<boolean> {
    const i = this.installations.get(store);
    if (!i) return false;
    let replaced = false;
    try {
      const why = await this.installations.ensureDelegate(i, now);
      if (why) {
        replaced = true;
        this.note(store, `new delegate: ${why}`);
        this.log('info', `${store}: new delegate: ${why}`);
      }
    } catch (e) {
      this.log('warn', `${store}: its delegate: ${(e as Error).message}`);
    }
    if (place) {
      try {
        await this.installations.ensurePlace(this.installations.get(store) ?? i);
      } catch (e) {
        this.log('warn', `${store}: its mount and policy: ${(e as Error).message}`);
      }
    }
    return replaced;
  }

  /** start runs an installation's app process and resolves when its plan is
   * shown, or rejects with the reason it failed. */
  start(store: string): Promise<void> {
    let inst: Installation;
    try {
      inst = this.inst(store);
    } catch (e) {
      return Promise.reject(e);
    }
    this.stop(store);
    this.status(store, { state: 'starting', error: undefined });
    return new Promise((resolve, reject) => {
      let settled = false;
      const settle = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve();
      };
      // A process that was stopped or replaced may still send messages (and
      // its exit): only the store's current process acts.
      const live = () => this.procs.get(store) === proc;
      const proc: AppProcess = new AppProcess(this.o.spawn, {
        plan: (ir, props) => {
          if (!live()) return;
          this.scene.apply(store, ir.nodes, props);
          this.status(store, { state: 'running', params: this.paramViews(store, ir.nodes, props) });
          this.note(store, `running ${inst.app}@${inst.snapshot}: ${ir.nodes.length} nodes`);
          for (const d of ir.diagnostics) this.note(store, `warning: ${d}`);
          settle();
        },
        patch: (ops) => {
          if (!live()) return;
          this.scene.patch(store, ops);
          if (ops.some((o) => o.node.startsWith('param:'))) this.o.ui.changed();
        },
        live: (op) => live() && this.fromApp(store, op),
        param: (id, value) => {
          if (!live()) return;
          this.installations.saveParam(store, id, value);
          this.refreshParam(store, id, value);
        },
        request: (op, args) => (live() ? this.request(store, op, args) : Promise.reject(new Error('the app process was stopped'))),
        log: (level, text) => {
          this.note(store, `${level}: ${text}`);
          this.log(level, `${store}: ${text}`);
        },
        failed: (e) => {
          const msg = [e.message, e.hint, e.at ? `at ${e.at}` : ''].filter(Boolean).join('\n');
          this.status(store, { state: 'failed', error: msg });
          this.note(store, `failed: ${msg}`);
          settle(new Error(msg));
          proc.stop();
        },
        exit: (code) => {
          if (!live()) {
            settle(new Error('stopped')); // stop() already cleaned up
            return;
          }
          this.procs.delete(store);
          this.scene.remove(store);
          const failedAlready = this.stat.get(store)?.state === 'failed';
          if (!failedAlready) this.status(store, { state: 'failed', error: `the app process exited (code ${code})` });
          settle(new Error(`the app process exited (code ${code})`));
          if (!failedAlready) this.maybeRestart(store);
        },
      });
      this.procs.set(store, proc);
      void proc.start({
        store, app: inst.app, snapshot: inst.snapshot, entry: inst.entry, codeDir: this.installations.codeDir(inst),
        features: inst.features, port: this.o.port, token: this.installations.secret(store),
        params: this.installations.params(store), platform: this.o.platform,
      });
      setTimeout(() => settle(new Error(`${store} did not show its plan within 30 s`)), 30_000).unref?.();
    });
  }

  private maybeRestart(store: string) {
    const now = Date.now();
    const recent = (this.restarts.get(store) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 3) {
      this.note(store, 'crashed 3 times in a minute; not restarting');
      return;
    }
    this.restarts.set(store, [...recent, now]);
    setTimeout(() => {
      if (this.installations.get(store) && !this.procs.has(store)) void this.start(store).catch(() => {});
    }, 1000).unref?.();
  }

  stop(store: string): void {
    const p = this.procs.get(store);
    if (!p) return;
    this.procs.delete(store);
    p.stop();
    this.scene.remove(store);
    if (this.stat.has(store)) this.status(store, { state: 'stopped' });
  }

  stopAll(): void {
    for (const s of [...this.procs.keys()]) this.stop(s);
  }

  async install(store: string): Promise<Installation> {
    const inst = await this.installations.install(store, (info) => this.o.ui.approve(info));
    await this.start(store);
    return inst;
  }

  async uninstall(store: string): Promise<void> {
    this.stop(store);
    this.scene.release(`host:${store}`);
    await this.installations.uninstall(store);
    this.stat.delete(store);
    this.o.ui.changed();
  }

  /** checkUpdates applies new snapshots that ask for nothing more, and
   * marks the others pending until the owner approves. */
  async checkUpdates(): Promise<void> {
    for (const i of this.installations.list()) {
      if ((await this.reconcile(i.store)) && this.procs.has(i.store)) await this.start(i.store).catch(() => {});
      try {
        const { changed } = await this.installations.update(this.installations.get(i.store) ?? i);
        if (changed) await this.start(i.store).catch(() => {});
        else this.o.ui.changed();
      } catch (e) {
        this.log('warn', `${i.store}: checking for a new version: ${(e as Error).message}`);
      }
    }
  }

  /** approvePending installs a pending snapshot after the owner agrees. */
  async approvePending(store: string): Promise<void> {
    const inst = this.inst(store);
    if (!inst.pending) return;
    const src = await this.installations.source(store);
    if (!(await this.o.ui.approve({ store, app: src.app, title: src.title || store, snapshot: src.snapshot, features: src.features, level: src.level }, true))) return;
    this.installations.writeCode(src);
    this.installations.put({ ...inst, snapshot: src.snapshot, entry: src.entry, features: src.features, level: src.level, pending: undefined });
    // a new level needs a delegate at that level before the code runs
    await this.reconcile(store, true);
    await this.start(store);
  }

  // --- parameters -----------------------------------------------------------------------

  private paramViews(store: string, nodes: IRNode[], props: Record<string, Record<string, unknown>>): ParamView[] {
    const saved = this.installations.params(store);
    return nodes
      .filter((n) => n.kind.startsWith('param.'))
      .map((n) => {
        const id = n.id.slice('param:'.length);
        return { id, kind: n.kind.slice('param.'.length), props: props[n.id] ?? n.props, value: id in saved ? saved[id] : (n.props as any).default };
      });
  }

  private refreshParam(store: string, id: string, value: unknown) {
    const s = this.stat.get(store);
    const p = s?.params.find((x) => x.id === id);
    if (p) p.value = value;
    this.o.ui.changed();
  }

  setParam(store: string, id: string, value: unknown): void {
    this.inst(store);
    this.proc(store).param(id, value);
    this.installations.saveParam(store, id, value);
    this.refreshParam(store, id, value);
  }

  // --- events, live changes, requests ---------------------------------------------------

  async dispatch(store: string, id: string, event: string, payload: Record<string, unknown> = {}): Promise<unknown> {
    // Windows a page or an agent created (live.create.window) are not in
    // the plan: the desktop file has no handlers for their events.
    if (id.startsWith('live:')) return null;
    try {
      return await this.proc(store).event(id, event, payload);
    } catch (e) {
      const msg = `${id} ${event}: ${(e as Error).message}`;
      this.note(store, `error: ${msg}`);
      this.log('error', `${store}: ${msg}`);
      const inst = this.installations.get(store);
      if (inst) this.o.ui.notify(inst, `${event} failed`, { body: (e as Error).message });
      throw e;
    }
  }

  /** live applies a live operation for an owner (a page view, a lease, an
   * agent session); pages and agents reach it through the shell bridge. */
  live(store: string, op: Record<string, any>, owner: string): unknown {
    this.inst(store);
    switch (op.op) {
      case 'set':
        this.scene.set(store, String(op.node), op.props ?? {}, owner);
        this.o.ui.changed();
        return null;
      case 'batch':
        this.scene.batch(store, op.ops ?? [], owner);
        this.o.ui.changed();
        return null;
      case 'flash':
        this.scene.act(store, String(op.node), 'flash');
        return null;
      case 'release':
        this.scene.release(owner);
        this.o.ui.changed();
        return null;
      case 'snapshot':
        return this.scene.snapshot(store);
      case 'journal':
        return this.scene.journal(store);
      case 'undo':
        this.scene.release(String(op.owner ?? owner), store);
        this.o.ui.changed();
        return null;
      case 'plan':
        return this.scene.nodes(store);
      case 'notify':
        this.o.ui.notify(this.inst(store), String(op.title ?? ''), op);
        return null;
    }
    throw new LiveError('invalid_argument', `unknown live operation ${String(op.op)}`);
  }

  /** window acts on a window of an installation (a page or an agent). */
  window(store: string, id: string, action: string, args: Record<string, unknown> = {}): Promise<unknown> {
    return this.o.ui.window(this.inst(store), id, action, args);
  }

  /** confirm asks the person (an agent's operation the page marked). */
  confirm(store: string, message: string): Promise<boolean> {
    return this.o.ui.confirm(this.inst(store), message);
  }

  /** create makes a window owned by owner (live.create.window). */
  create(store: string, kind: string, id: string, props: Record<string, unknown>, owner: string): string {
    const inst = this.inst(store);
    if (!inst.features.includes('windows')) throw new LiveError('permission_denied', `${inst.app} does not declare the feature "windows"`);
    return this.scene.create(store, kind, id, props, owner);
  }

  /** stateGet and stateSet read and write a state value (its document
   * desktop/state/values/<name>) with the installation's delegate. */
  async stateGet(store: string, name: string): Promise<unknown> {
    this.inst(store);
    const d = await callVerb(this.o.port, this.installations.secret(store), 'docs.get', { store, path: `desktop/state/values/${name}` }).catch((e) => {
      if (e.code === 'not_found') return null;
      throw e;
    });
    return d?.body?.value ?? null;
  }

  async stateSet(store: string, name: string, value: unknown): Promise<void> {
    this.inst(store);
    await callVerb(this.o.port, this.installations.secret(store), 'docs.set', { store, path: `desktop/state/values/${name}`, data: { value } });
  }


  /** openFiles routes files the system opened with Slop Desktop (or that
   * were dropped on its dock icon) to the installations that take them. */
  async openFiles(paths: string[]): Promise<{ path: string; store: string | null }[]> {
    const running = new Set(this.scene.installed());
    const insts = this.installations.list().filter((i) => running.has(i.store)).map((i) => ({
      store: i.store, title: i.title, nodes: this.scene.nodes(i.store), props: (id: string) => this.scene.effective(i.store, id),
    }));
    const out: { path: string; store: string | null }[] = [];
    for (const p of paths) {
      let item;
      try {
        item = fileItem(p);
      } catch {
        this.log('warn', `open-file: cannot read ${p}`);
        continue;
      }
      const targets = targetsFor(p, insts);
      const t = targets.length === 1 ? targets[0] : targets.length > 1 ? await this.o.ui.choose(item.name, targets) : null;
      if (!t) {
        if (targets.length === 0) await this.o.ui.openDefault(p);
        out.push({ path: p, store: null });
        continue;
      }
      this.note(t.store, `opened ${item.name}`);
      if (t.via === 'files') await this.dispatch(t.store, t.node, 'open', { files: [item] }).catch(() => {});
      else await this.dispatch(t.store, t.node, 'drop', { target: 'dock', items: [item] }).catch(() => {});
      out.push({ path: p, store: t.store });
    }
    return out;
  }

  private fromApp(store: string, op: Record<string, any>) {
    try {
      if (op.op === 'openSettings') return this.o.ui.openSettings();
      this.live(store, op, `host:${store}`);
    } catch (e) {
      this.note(store, `error: ${(e as Error).message}`);
    }
  }

  private async request(store: string, op: string, args: Record<string, any>): Promise<unknown> {
    const inst = this.inst(store);
    switch (op) {
      case 'open':
        return this.o.ui.open(inst, String(args.route ?? '/'));
      case 'window':
        return this.o.ui.window(inst, String(args.id), String(args.action), args.args ?? {});
      case 'confirm':
        return this.o.ui.confirm(inst, String(args.message ?? ''));
      case 'dialog.open':
        this.needFeature(inst, 'files');
        return this.o.ui.dialogOpen(inst, args);
      case 'dialog.save':
        this.needFeature(inst, 'files');
        return this.o.ui.dialogSave(inst, args);
      case 'dialog.write':
        return this.o.ui.write(String(args.path), args.data);
      case 'assets.upload':
        return this.o.ui.upload(inst, args as { name: string; path?: string });
    }
    throw new LiveError('invalid_argument', `unknown request ${op}`);
  }

  private needFeature(inst: Installation, f: string) {
    if (!inst.features.includes(f)) throw new LiveError('permission_denied', `${inst.app} does not declare the feature "${f}"`);
  }
}
