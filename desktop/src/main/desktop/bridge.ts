// The live bridge (SLOP-015): what a page's claude.use("desktop") reaches.
// The shell forwards {store, app, view, op} through the preload; this class
// checks the op, picks the owner (the page's view, or one of its leases),
// and applies it to the host. It remembers which views and leases exist so
// that closing a view (or the window it lived in) undoes what it changed.
// Pure: index.ts registers it on ipcMain after checking the sender.
import { randomBytes } from 'node:crypto';

import { parseDuration } from '../../../../web/desktop-api/src/index.ts';
import type { DesktopHost } from './host.ts';
import { LiveError } from './scene.ts';

export interface BridgeMsg {
  store: string;
  app?: string;
  view: string;
  op: Record<string, any>;
}

export type BridgeReply = { result: unknown } | { error: { code: string; message: string } };

const STORE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const VIEW_ID = /^[A-Za-z0-9_-]{1,64}$/;
const STATE_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const WINDOW_ACTIONS = new Set(['open', 'toggle', 'focus', 'close', 'hide', 'send']);
const MAX_LEASE_MS = 3_600_000;
const AGENT = /^[A-Za-z0-9_.:-]{1,64}$/;

interface ViewRec {
  store: string;
  sender: number;
  leases: Set<string>;
}

interface LeaseRec {
  view: string;
  store: string;
  label: string;
  timer: NodeJS.Timeout;
}

/** describe says what an agent asks to do, for the confirmation dialog. */
function describe(op: Record<string, any>): string {
  const who = op.agent ? `The agent (${op.agent})` : 'This app';
  switch (op.op) {
    case 'window':
      return `${who} wants to ${op.action} the window "${op.id}".`;
    case 'create':
      return `${who} wants to open a window "${op.id}" at ${op.props?.page ?? '/'}.`;
    case 'set':
      return `${who} wants to change ${op.node ?? op.menu}: ${JSON.stringify(op.props)}.`;
    case 'notify':
      return `${who} wants to show a notification: ${String(op.title ?? '')}`;
  }
  return `${who} wants to change the desktop (${String(op.op)}).`;
}

export class LiveBridge {
  private host: DesktopHost;
  private views = new Map<string, ViewRec>();
  private leases = new Map<string, LeaseRec>();

  constructor(host: DesktopHost) {
    this.host = host;
  }

  async handle(msg: BridgeMsg, sender: number): Promise<BridgeReply> {
    try {
      return { result: await this.apply(msg, sender) };
    } catch (e: any) {
      return { error: { code: String(e?.code ?? 'error'), message: String(e?.message ?? e) } };
    }
  }

  private async apply(msg: BridgeMsg, sender: number): Promise<unknown> {
    if (!msg || typeof msg !== 'object' || !STORE_ID.test(String(msg.store)) || !VIEW_ID.test(String(msg.view))) {
      throw new LiveError('invalid_argument', 'a desktop call names a store and a view');
    }
    const { store, view } = msg;
    const op = msg.op && typeof msg.op === 'object' ? msg.op : {};
    if (op.op === 'closed') {
      this.closeView(view);
      return null;
    }
    const inst = this.host.installations.get(store);
    if (op.op === 'hello') {
      if (!inst) return { installed: false, features: [] };
      const ids = (kind: string) =>
        this.host.scene.nodes(store).filter((n) => n.kind === kind && !n.id.startsWith('live:')).map((n) => n.id.slice(kind.length + 1));
      return { installed: true, features: inst.features, ids: { window: ids('window'), tray: ids('tray') } };
    }
    if (!inst) throw new LiveError('not_installed', `${store} is not installed on this desktop`);
    const rec = this.views.get(view);
    if (rec && rec.store !== store) throw new LiveError('permission_denied', `view ${view} belongs to another store`);
    if (!rec) this.views.set(view, { store, sender, leases: new Set() });
    const owner = this.owner(view, store, op.lease, op.agent);
    if (op.confirm === true && !(await this.host.confirm(store, describe(op)))) {
      throw new LiveError('declined', 'the person declined');
    }
    switch (op.op) {
      case 'set':
        return this.host.live(store, { op: 'set', node: this.target(store, op), props: this.props(op.props) }, owner);
      case 'flash':
        return this.host.live(store, { op: 'flash', node: this.target(store, op) }, owner);
      case 'batch': {
        if (!Array.isArray(op.ops) || op.ops.length === 0 || op.ops.length > 100) throw new LiveError('invalid_argument', 'a batch has 1 to 100 operations');
        const ops = op.ops.map((o: any) => ({ node: this.target(store, o ?? {}), props: this.props(o?.props) }));
        return this.host.live(store, { op: 'batch', ops }, owner);
      }
      case 'window': {
        const action = String(op.action);
        if (!WINDOW_ACTIONS.has(action)) throw new LiveError('invalid_argument', `window actions: ${[...WINDOW_ACTIONS].join(', ')}`);
        return (await this.host.window(store, String(op.id), action, op.args && typeof op.args === 'object' ? op.args : {})) ?? null;
      }
      case 'create': {
        // A created window opens unless the caller says otherwise: an agent
        // tool that creates a window means to show it (review of PR #68).
        const id = this.host.create(store, String(op.kind), String(op.id), this.props(op.props), owner);
        if (op.open !== false) await this.host.window(store, id, 'open', op.args && typeof op.args === 'object' ? op.args : {});
        return { id };
      }
      case 'notify':
        return this.host.live(store, { op: 'notify', title: String(op.title ?? ''), body: op.body, silent: op.silent === true }, owner);
      case 'lease':
        return { id: this.lease(view, store, String(op.ttl ?? '60s'), String(op.label ?? '')) };
      case 'release':
        if (!op.lease) throw new LiveError('invalid_argument', 'release names a lease');
        this.endLease(String(op.lease));
        return null;
      case 'state.get':
        return this.host.stateGet(store, this.stateName(op.name));
      case 'state.set':
        await this.host.stateSet(store, this.stateName(op.name), op.value);
        return null;
      case 'snapshot':
      case 'journal':
      case 'plan':
        return this.host.live(store, { op: op.op }, owner);
      case 'undo':
        if (typeof op.owner !== 'string' || !op.owner) throw new LiveError('invalid_argument', 'undo names an owner');
        return this.host.live(store, { op: 'undo', owner: op.owner }, owner);
    }
    throw new LiveError('invalid_argument', `unknown desktop operation ${JSON.stringify(op.op)}`);
  }

  private owner(view: string, store: string, lease: unknown, agent: unknown): string {
    if (agent !== undefined && agent !== null) {
      if (typeof agent !== 'string' || !AGENT.test(agent)) throw new LiveError('invalid_argument', 'an agent owner is 1-64 letters, digits, _ . : -');
      return `agent:${agent}`;
    }
    if (lease === undefined || lease === null) return `view:${view}`;
    const l = this.leases.get(String(lease));
    if (!l || l.view !== view || l.store !== store) throw new LiveError('not_found', `no lease ${String(lease)} of this page (it ended?)`);
    return `lease:${String(lease)}`;
  }

  /** target is a node id, or a menu selector: '#ref' is the item or menu
   * whose .id(ref) is ref; anything else is a node id. */
  private target(store: string, o: Record<string, any>): string {
    if (typeof o.node === 'string') return o.node;
    if (typeof o.menu === 'string') {
      if (!o.menu.startsWith('#')) return o.menu;
      const ref = o.menu.slice(1);
      const n = this.host.scene.nodes(store).find((x) => (x.kind === 'item' || x.kind === 'menu') && x.props.ref === ref);
      if (!n) throw new LiveError('not_found', `no menu item with .id('${ref}') in ${store}'s plan`);
      return n.id;
    }
    throw new LiveError('invalid_argument', 'an operation names a node or a menu');
  }

  private props(p: unknown): Record<string, unknown> {
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new LiveError('invalid_argument', 'props is an object');
    return p as Record<string, unknown>;
  }

  private stateName(n: unknown): string {
    if (typeof n !== 'string' || !STATE_NAME.test(n)) throw new LiveError('invalid_argument', `${JSON.stringify(n)} is not a state name`);
    return n;
  }

  private lease(view: string, store: string, ttl: string, label: string): string {
    let ms: number;
    try {
      ms = parseDuration(ttl);
    } catch (e) {
      throw new LiveError('invalid_argument', (e as Error).message);
    }
    if (ms < 1000 || ms > MAX_LEASE_MS) throw new LiveError('invalid_argument', 'a lease lasts from 1s to 1h');
    const id = randomBytes(9).toString('base64url');
    const timer = setTimeout(() => this.endLease(id), ms);
    timer.unref?.();
    this.leases.set(id, { view, store, label: label.slice(0, 80), timer });
    this.views.get(view)!.leases.add(id);
    return id;
  }

  private endLease(id: string) {
    const l = this.leases.get(id);
    if (!l) return;
    clearTimeout(l.timer);
    this.leases.delete(id);
    this.views.get(l.view)?.leases.delete(id);
    this.host.scene.release(`lease:${id}`, l.store);
  }

  /** closeView undoes what a view and its leases changed. */
  closeView(view: string): void {
    const rec = this.views.get(view);
    if (!rec) return;
    for (const id of [...rec.leases]) this.endLease(id);
    this.views.delete(view);
    this.host.scene.release(`view:${view}`, rec.store);
  }

  /** closeSender closes every view that called from a window (it closed,
   * crashed or navigated away). */
  closeSender(sender: number): void {
    for (const [view, rec] of [...this.views]) if (rec.sender === sender) this.closeView(view);
  }

  /** what is open now, for the settings window and tests */
  status() {
    return {
      views: [...this.views].map(([id, r]) => ({ id, store: r.store, leases: [...r.leases] })),
      leases: [...this.leases].map(([id, l]) => ({ id, view: l.view, store: l.store, label: l.label })),
    };
  }

  stop(): void {
    for (const l of this.leases.values()) clearTimeout(l.timer);
    this.leases.clear();
    this.views.clear();
  }
}
