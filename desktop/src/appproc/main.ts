// The app process (SLOP-015): one per installation, an Electron
// utilityProcess (or a Node child process in tests). It imports the
// installation's desktop file from disk, plans it, runs the engine, and
// talks to the main process over its parent port: it sends the plan and
// prop patches, and receives events (clicks, presses, drops), parameter
// changes and requests. Its rt reaches the server with the installation's
// delegate, and follows the store's state values (desktop/state/values/*)
// with log.wait.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { DesktopError, Engine, plan, setSourceRoot } from '../../../web/desktop-api/src/index.ts';
import { callVerb } from '../main/desktop/api.ts';

export interface StartMsg {
  t: 'start';
  store: string;
  app: string;
  snapshot: number;
  entry: string;
  codeDir: string;
  features: string[];
  port: number;
  token: string;
  params: Record<string, unknown>;
  platform: string;
}

const parent = (process as any).parentPort;
function post(m: unknown) {
  if (parent) parent.postMessage(m);
  else process.send?.(m);
}
function onMessage(f: (m: any) => void) {
  if (parent) parent.on('message', (e: { data: unknown }) => f(e.data));
  else process.on('message', f);
}

let engine: Engine | null = null;
let start: StartMsg;
let stopped = false;
let seq = 0;
const replies = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function request(op: string, args: Record<string, unknown> = {}): Promise<any> {
  const id = ++seq;
  post({ t: 'request', seq: id, op, args });
  return new Promise((resolve, reject) => replies.set(id, { resolve, reject }));
}

function verb(name: string, args: Record<string, unknown>) {
  return callVerb(start.port, start.token, name, args);
}

function log(level: string, text: string) {
  post({ t: 'log', level, text });
}

function errJSON(e: unknown) {
  if (e instanceof DesktopError) return e.toJSON();
  return { code: (e as any)?.code ?? 'error', message: String((e as Error)?.message ?? e) };
}

/** pickedFile is a file the person picked, opened or dropped: readable once
 * asked, at the path the main process handed over. */
function pickedFile(f: { name: string; path: string; size: number; type: string }) {
  return Object.freeze({
    kind: 'file', name: f.name, size: f.size, type: f.type,
    read: (enc?: 'utf8') => (enc ? readFile(f.path, enc) : readFile(f.path).then((b) => new Uint8Array(b))),
  });
}

function windowHandle(id: string) {
  const act = (action: string) => (args?: Record<string, unknown>) => request('window', { id, action, args });
  return Object.freeze({
    open: act('open'), toggle: act('toggle'), focus: act('focus'), close: act('close'), hide: act('hide'),
    send: (data: unknown) => request('window', { id, action: 'send', args: { data } }),
  });
}

function liveNode(node: string) {
  const self: any = {
    set: (props: Record<string, unknown>) => (post({ t: 'live', op: { op: 'set', node, props } }), self),
    status: (s: string) => self.set({ status: s }),
    enable: () => self.set({ enabled: true }),
    disable: () => self.set({ enabled: false }),
    flash: () => (post({ t: 'live', op: { op: 'flash', node } }), self),
  };
  return Object.freeze(self);
}

function makeRt() {
  const store = start.store;
  const doc = (d: any) => d && { ...d, id: String(d.path ?? '').split('/').pop(), data: d.body };
  return {
    store,
    app: start.app,
    actor: Object.freeze({ call: (action: string, args: Record<string, unknown> = {}) => verb('actor.call', { store, action, args }) }),
    docs: Object.freeze({
      get: async (path: string) => doc(await verb('docs.get', { store, path }).catch((e) => (e.code === 'not_found' ? null : Promise.reject(e)))),
      query: async (coll: string, q: Record<string, unknown> = {}) => ((await verb('docs.query', { store, coll, ...q })) ?? []).map(doc),
    }),
    assets: Object.freeze({ upload: (f: { path?: string; name: string }) => request('assets.upload', { name: f.name, path: (f as any).path }) }),
    open: (route = '/') => request('open', { route }),
    window: windowHandle,
    focused: () => null,
    notify: (title: string, opts: Record<string, unknown> = {}) => post({ t: 'live', op: { op: 'notify', title: String(title), ...opts } }),
    confirm: (message: string) => request('confirm', { message: String(message) }),
    dialog: Object.freeze({
      open: async (o: Record<string, unknown> = {}) => ((await request('dialog.open', o)) as any[]).map(pickedFile),
      save: async (o: Record<string, unknown> = {}) => {
        const target = (await request('dialog.save', o)) as { path: string } | null;
        return target && Object.freeze({ name: basename(target.path), write: (data: unknown) => request('dialog.write', { path: target.path, data }) });
      },
    }),
    live: Object.freeze({
      tray: (id: string) => liveNode(`tray:${id}`),
      window: windowHandle,
      menu: (sel: string) => liveNode(sel),
    }),
    openSettings: () => post({ t: 'live', op: { op: 'openSettings' } }),
  };
}

function textFiles(dir: string, out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) textFiles(p, out);
    else {
      const b = readFileSync(p);
      const text = b.toString('utf8');
      if (!text.includes('�')) out[relative(start.codeDir, p)] = text;
    }
  }
  return out;
}

/** STATE is the collection of state values: one document per name,
 * {value}; setting a value replaces its document (SLOP-015 16.5.4). */
const STATE = 'desktop/state/values';

/** follow long-polls the store's commits and hands state value changes to
 * the engine. */
async function follow(rev: number) {
  while (!stopped) {
    try {
      const commits = ((await callVerb(start.port, start.token, 'log.wait', { store: start.store, after: rev, timeout: 55 }, 70_000)) ?? []) as any[];
      let touched = false;
      for (const c of commits) {
        rev = Math.max(rev, c.rev);
        if ((c.changes ?? []).some((ch: any) => ch.kind === 'doc' && String(ch.key).startsWith(`${STATE}/`))) touched = true;
      }
      if (touched) await loadState();
    } catch (e) {
      if (stopped) return;
      log('warn', `following ${start.store}: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

/** loadState reads every state value and hands them to the engine. */
async function loadState(): Promise<Record<string, unknown>> {
  const docs = ((await verb('docs.query', { store: start.store, coll: STATE }).catch(() => [])) ?? []) as any[];
  const values: Record<string, unknown> = {};
  for (const d of docs) values[String(d.path).split('/').pop()!] = d.body?.value ?? null;
  if (engine) for (const [k, v] of Object.entries(values)) engine.setBase(`state:${k}`, v);
  return values;
}

/** headRev is the store's newest commit: following starts there. */
async function headRev(): Promise<number> {
  const commits = ((await verb('log.show', { store: start.store, limit: 1 }).catch(() => [])) ?? []) as any[];
  return commits.reduce((n, c) => Math.max(n, Number(c.rev) || 0), 0);
}

async function begin(m: StartMsg) {
  start = m;
  // Stack traces carry real paths (/private/var/… on macOS for /var/…).
  setSourceRoot(realpathSync(m.codeDir));
  const mod = await import(pathToFileURL(join(m.codeDir, m.entry)).href);
  const p = plan(mod.default, {
    app: m.app, store: m.store, snapshot: m.snapshot, platform: m.platform, features: m.features, files: textFiles(m.codeDir),
  });
  engine = new Engine(p, {
    rt: makeRt(),
    patch: (ops) => post({ t: 'patch', ops }),
    persistState: (name, value) => verb('docs.set', { store: m.store, path: `${STATE}/${name}`, data: { value } }),
    saveParam: (id, value) => post({ t: 'param', id, value }),
    log: (level, text) => log(level, text),
  });
  // The head is read before the values: a commit between the two is seen
  // again by the follower, never missed.
  const rev = await headRev();
  const state = await loadState();
  const props = engine.start({ params: m.params, state });
  post({ t: 'plan', ir: p.ir, props });
  void follow(rev);
}

async function handle(m: any) {
  try {
    switch (m.t) {
      case 'start':
        await begin(m);
        return;
      case 'event':
        post({ t: 'done', seq: m.seq, result: await engine!.dispatch(m.node, m.event, eventPayload(m.payload)) });
        return;
      case 'instance':
        post({ t: 'done', seq: m.seq, result: engine!.instance(m.lambda, m.args) });
        return;
      case 'dynamic':
        post({ t: 'done', seq: m.seq, result: await engine!.dynamic(m.menu) });
        return;
      case 'param':
        engine!.set({ $param: m.id }, m.value);
        return;
      case 'reply': {
        const r = replies.get(m.seq);
        replies.delete(m.seq);
        if (!r) return;
        if (m.error) r.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
        else r.resolve(m.result);
        return;
      }
      case 'stop':
        stopped = true;
        engine?.stop();
        process.exit(0);
    }
  } catch (e) {
    if (m.t === 'start') post({ t: 'failed', error: errJSON(e) });
    else if (m.seq) post({ t: 'done', seq: m.seq, error: errJSON(e) });
    else log('error', String((e as Error).message));
  }
}

/** eventPayload turns dropped or opened files into readable handles. */
function eventPayload(p: any) {
  if (!p) return {};
  const out = { ...p };
  if (Array.isArray(p.items)) out.items = p.items.map((it: any) => (it.kind === 'file' ? pickedFile(it) : Object.freeze({ ...it })));
  if (Array.isArray(p.files)) out.files = p.files.map(pickedFile);
  return out;
}

onMessage((m) => void handle(m));
process.on('unhandledRejection', (e) => log('error', `unhandled: ${(e as Error)?.message ?? e}`));
post({ t: 'ready' });
