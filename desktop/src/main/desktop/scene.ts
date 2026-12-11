// The scene (SLOP-015): what the desktop shows for every installation. It
// holds each installation's IR, the plan's current prop values (patched by
// the app process), and live overrides layered on top, each with an owner
// (a page view, a lease, an agent session, the desktop file itself), plus a
// journal of every live change. Adapters turn root nodes (a tray, the menu
// bar's menus, a window, a shortcut, the dock) into native objects; a
// change below a root (a menu item) goes to the root's adapter. Pure: the
// Electron adapters are injected, and tests use fakes.
import { type IRNode, KINDS } from '../../../../web/desktop-api/src/index.ts';

export interface AdapterEnv {
  inst: string;
  node(id: string): IRNode | undefined;
  nodes(): IRNode[];
  props(id: string): Record<string, unknown>;
  children(id: string): string[];
  dispatch(id: string, event: string, payload?: Record<string, unknown>): Promise<unknown>;
  /** evaluates a per-instance lambda in the app process */
  instance(lambda: string, args: Record<string, unknown>): Promise<unknown>;
  /** runs a dynamic submenu in the app process */
  dynamic(menuId: string): Promise<IRNode[]>;
}

/** What the scene needs from the host: the app processes. */
export interface SceneHooks {
  dispatch(inst: string, id: string, event: string, payload?: Record<string, unknown>): Promise<unknown>;
  instance?(inst: string, lambda: string, args: Record<string, unknown>): Promise<unknown>;
  dynamic?(inst: string, menuId: string): Promise<IRNode[]>;
}

export interface Adapter {
  create(env: AdapterEnv, id: string): unknown;
  update(env: AdapterEnv, id: string, handle: unknown, changed: string[]): void;
  /** a node below the root changed (props, or its subtree was rebuilt) */
  child?(env: AdapterEnv, rootId: string, handle: unknown, childId: string, changed: string[]): void;
  destroy(env: AdapterEnv, id: string, handle: unknown): void;
  /** a live action that is not a prop (flash) */
  act?(env: AdapterEnv, id: string, handle: unknown, action: string): void;
}

export interface Override {
  owner: string;
  value: unknown;
  at: number;
}

export interface JournalEntry {
  at: string;
  owner: string;
  op: 'set' | 'release' | 'create';
  node?: string;
  prop?: string;
  value?: unknown;
  prev?: unknown;
}

interface InstScene {
  nodes: Map<string, IRNode>;
  base: Map<string, Record<string, unknown>>;
  over: Map<string, Map<string, Override[]>>;
  handles: Map<string, unknown>;
  journal: JournalEntry[];
  env: AdapterEnv;
  /** nodes made at run time (live.create), by owner; never in the plan */
  created: Map<string, string>;
}

const LOCAL_ID = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

export class LiveError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export class Scene {
  private adapters: Record<string, Adapter>;
  private hooks: SceneHooks;
  private insts = new Map<string, InstScene>();
  onJournal?: (inst: string, e: JournalEntry) => void;
  maxJournal = 1000;

  constructor(adapters: Record<string, Adapter>, hooks: SceneHooks) {
    this.adapters = adapters;
    this.hooks = hooks;
  }

  // --- structure ------------------------------------------------------------------

  private rootOf(s: InstScene, id: string): string {
    let n = s.nodes.get(id);
    while (n?.parent) n = s.nodes.get(n.parent);
    return n?.id ?? id;
  }

  private signature(s: InstScene, root: string): string {
    const walk = (id: string): unknown => {
      const n = s.nodes.get(id);
      if (!n) return null;
      const refs = Object.fromEntries(Object.entries(n.props).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v)));
      return [n.kind, n.on ? Object.keys(n.on).sort() : [], refs, (n.children ?? []).map(walk)];
    };
    return JSON.stringify(walk(root));
  }

  private env(inst: string): AdapterEnv {
    return {
      inst,
      node: (id) => this.insts.get(inst)?.nodes.get(id),
      nodes: () => [...(this.insts.get(inst)?.nodes.values() ?? [])],
      props: (id) => this.effective(inst, id),
      children: (id) => this.insts.get(inst)?.nodes.get(id)?.children ?? [],
      dispatch: (id, event, payload) => this.hooks.dispatch(inst, id, event, payload),
      instance: (lambda, args) => (this.hooks.instance ? this.hooks.instance(inst, lambda, args) : Promise.resolve(undefined)),
      dynamic: (menuId) => (this.hooks.dynamic ? this.hooks.dynamic(inst, menuId) : Promise.resolve([])),
    };
  }

  /** apply installs or replaces an installation's plan, with the values the
   * engine computed (props: node → resolved props). */
  apply(inst: string, nodes: IRNode[], props: Record<string, Record<string, unknown>>): void {
    const prev = this.insts.get(inst);
    const s: InstScene = {
      nodes: new Map(nodes.map((n) => [n.id, n])),
      base: new Map(Object.entries(props).map(([k, v]) => [k, { ...v }])),
      over: prev?.over ?? new Map(),
      handles: new Map(),
      journal: prev?.journal ?? [],
      env: this.env(inst),
      created: new Map(),
    };
    const roots = nodes.filter((n) => !n.parent && this.adapters[n.kind]).map((n) => n.id);
    if (prev) {
      for (const [id, h] of prev.handles) {
        const keep = roots.includes(id) && prev.nodes.get(id)?.kind === s.nodes.get(id)?.kind &&
          this.signature(prev, id) === this.signature(s, id);
        if (keep) s.handles.set(id, h);
        else this.adapters[prev.nodes.get(id)!.kind].destroy(prev.env, id, h);
      }
      // overrides of nodes the new plan no longer has are dropped
      for (const id of [...s.over.keys()]) {
        if (!s.nodes.has(id)) {
          s.over.delete(id);
          this.log(s, inst, { at: new Date().toISOString(), owner: 'plan', op: 'release', node: id });
        }
      }
    }
    this.insts.set(inst, s);
    for (const id of roots) {
      const a = this.adapters[s.nodes.get(id)!.kind];
      if (s.handles.has(id)) {
        // same structure: send every prop and every descendant again
        a.update(s.env, id, s.handles.get(id), Object.keys(this.effective(inst, id)));
        for (const d of this.descendants(s, id)) a.child?.(s.env, id, s.handles.get(id), d, Object.keys(this.effective(inst, d)));
      } else {
        const h = a.create(s.env, id);
        if (h !== undefined && h !== null) s.handles.set(id, h);
      }
    }
  }

  private descendants(s: InstScene, id: string): string[] {
    const out: string[] = [];
    const walk = (x: string) => {
      for (const c of s.nodes.get(x)?.children ?? []) {
        out.push(c);
        walk(c);
      }
    };
    walk(id);
    return out;
  }

  /** remove destroys every native object of an installation. */
  remove(inst: string): void {
    const s = this.insts.get(inst);
    if (!s) return;
    for (const [id, h] of s.handles) this.adapters[s.nodes.get(id)!.kind].destroy(s.env, id, h);
    this.insts.delete(inst);
  }

  installed(): string[] {
    return [...this.insts.keys()];
  }

  nodes(inst: string): IRNode[] {
    return [...(this.insts.get(inst)?.nodes.values() ?? [])];
  }

  handle(inst: string, id: string): unknown {
    return this.insts.get(inst)?.handles.get(id);
  }

  // --- values ----------------------------------------------------------------------

  effective(inst: string, id: string): Record<string, unknown> {
    const s = this.insts.get(inst);
    if (!s) return {};
    const out = { ...(s.base.get(id) ?? {}) };
    for (const [prop, stack] of s.over.get(id) ?? []) if (stack.length) out[prop] = stack[stack.length - 1].value;
    return out;
  }

  snapshot(inst: string): Record<string, Record<string, unknown>> {
    const s = this.insts.get(inst);
    const out: Record<string, Record<string, unknown>> = {};
    for (const id of s?.nodes.keys() ?? []) out[id] = this.effective(inst, id);
    return out;
  }

  /** patch takes the app process's new plan values. A prop with a live
   * override keeps showing the override. */
  patch(inst: string, ops: { node: string; prop: string; value: unknown }[]): void {
    const s = this.insts.get(inst);
    if (!s) return;
    const changed = new Map<string, string[]>();
    for (const op of ops) {
      const before = this.effective(inst, op.node)[op.prop];
      const b = s.base.get(op.node) ?? s.base.set(op.node, {}).get(op.node)!;
      b[op.prop] = op.value;
      if (!same(before, this.effective(inst, op.node)[op.prop])) {
        (changed.get(op.node) ?? changed.set(op.node, []).get(op.node)!).push(op.prop);
      }
    }
    for (const [id, props] of changed) this.notify(s, id, props);
  }

  private notify(s: InstScene, id: string, props: string[]) {
    const root = this.rootOf(s, id);
    const h = s.handles.get(root);
    const a = this.adapters[s.nodes.get(root)?.kind ?? ''];
    if (!a || h === undefined) return;
    if (root === id) a.update(s.env, id, h, props);
    else a.child?.(s.env, root, h, id, props);
  }

  // --- live changes ------------------------------------------------------------------

  /** set overrides props of a node for an owner, after checking every prop
   * and value; nothing is applied when any is wrong. */
  set(inst: string, id: string, props: Record<string, unknown>, owner: string): void {
    this.batch(inst, [{ node: id, props }], owner);
  }

  batch(inst: string, ops: { node: string; props: Record<string, unknown> }[], owner: string): void {
    const s = this.insts.get(inst);
    if (!s) throw new LiveError('not_installed', `${inst} is not installed on this desktop`);
    for (const op of ops) {
      const n = s.nodes.get(op.node);
      if (!n) {
        const ids = [...s.nodes.values()].filter((x) => KINDS[x.kind] && !x.kind.startsWith('param') && x.kind !== 'state' && x.kind !== 'local').map((x) => x.id);
        throw new LiveError('not_found', `no ${op.node} in ${inst}'s plan; ids: ${ids.join(', ')}`);
      }
      for (const [prop, v] of Object.entries(op.props)) {
        const type = KINDS[n.kind]?.props[prop];
        if (!type) throw new LiveError('invalid_argument', `${n.kind} has no prop '${prop}'`);
        if (prop === 'page' || prop === 'accel' || prop === 'targets' || prop === 'ext') {
          throw new LiveError('invalid_argument', `${n.kind}.${prop} is set by the plan only`);
        }
        const why = v === null && ['badge', 'label', 'tooltip'].includes(prop) ? null : type.check(v);
        if (why) throw new LiveError('invalid_argument', `${n.kind}.${prop}: ${JSON.stringify(v)} is ${why}`);
      }
    }
    const at = Date.now();
    for (const op of ops) {
      const props: string[] = [];
      for (const [prop, value] of Object.entries(op.props)) {
        const prev = this.effective(inst, op.node)[prop];
        const m = s.over.get(op.node) ?? s.over.set(op.node, new Map()).get(op.node)!;
        const stack = (m.get(prop) ?? []).filter((o) => o.owner !== owner);
        stack.push({ owner, value, at });
        m.set(prop, stack);
        this.log(s, inst, { at: new Date(at).toISOString(), owner, op: 'set', node: op.node, prop, value, prev });
        if (!same(prev, value)) props.push(prop);
      }
      if (props.length) this.notify(s, op.node, props);
    }
  }

  /** act runs a live action that is not a prop, such as flash. */
  act(inst: string, id: string, action: string): void {
    const s = this.insts.get(inst);
    const root = s && this.rootOf(s, id);
    const h = root && s!.handles.get(root);
    if (!s || !root || h === undefined) throw new LiveError('not_found', `no ${id} in ${inst}`);
    this.adapters[s.nodes.get(root)!.kind].act?.(s.env, id, h, action);
  }

  /** create makes a window that exists only while its owner does
   * (live.create.window); it returns the node's id. */
  create(inst: string, kind: string, localId: string, props: Record<string, unknown>, owner: string): string {
    const s = this.insts.get(inst);
    if (!s) throw new LiveError('not_installed', `${inst} is not installed on this desktop`);
    if (kind !== 'window') throw new LiveError('invalid_argument', `live.create makes windows, not ${kind}`);
    if (!LOCAL_ID.test(localId)) throw new LiveError('invalid_argument', `${JSON.stringify(localId)} is not an id (a letter, then letters, digits, _ . -)`);
    if (typeof props.page !== 'string') throw new LiveError('invalid_argument', 'a window needs page(route)');
    for (const [prop, v] of Object.entries(props)) {
      const type = KINDS.window.props[prop];
      if (!type) throw new LiveError('invalid_argument', `window has no prop '${prop}'`);
      const why = type.check(v);
      if (why) throw new LiveError('invalid_argument', `window.${prop}: ${JSON.stringify(v)} is ${why}`);
    }
    const id = `live:${owner}/${localId}`;
    if (s.handles.has(id)) this.destroyCreated(s, id);
    s.nodes.set(id, { id, kind, props: { ...props } });
    s.base.set(id, { ...props });
    s.created.set(id, owner);
    const h = this.adapters[kind]?.create(s.env, id);
    if (h !== undefined && h !== null) s.handles.set(id, h);
    this.log(s, inst, { at: new Date().toISOString(), owner, op: 'create', node: id });
    return id;
  }

  private destroyCreated(s: InstScene, id: string) {
    const h = s.handles.get(id);
    const n = s.nodes.get(id);
    if (h !== undefined && n) this.adapters[n.kind]?.destroy(s.env, id, h);
    s.handles.delete(id);
    s.nodes.delete(id);
    s.base.delete(id);
    s.over.delete(id);
    s.created.delete(id);
  }

  /** release removes every override an owner made, and the windows it
   * created, in one installation or in every one. */
  release(owner: string, only?: string): void {
    for (const [inst, s] of this.insts) {
      if (only !== undefined && inst !== only) continue;
      let any = false;
      for (const [id, o] of [...s.created]) {
        if (o !== owner) continue;
        this.destroyCreated(s, id);
        any = true;
      }
      for (const [id, m] of s.over) {
        const props: string[] = [];
        for (const [prop, stack] of m) {
          if (!stack.some((o) => o.owner === owner)) continue;
          const before = this.effective(inst, id)[prop];
          m.set(prop, stack.filter((o) => o.owner !== owner));
          if (!same(before, this.effective(inst, id)[prop])) props.push(prop);
          any = true;
        }
        if (props.length) this.notify(s, id, props);
      }
      if (any) this.log(s, inst, { at: new Date().toISOString(), owner, op: 'release' });
    }
  }

  owners(inst: string): string[] {
    const s = this.insts.get(inst);
    const set = new Set<string>();
    for (const m of s?.over.values() ?? []) for (const stack of m.values()) for (const o of stack) set.add(o.owner);
    return [...set];
  }

  journal(inst: string): JournalEntry[] {
    return [...(this.insts.get(inst)?.journal ?? [])];
  }

  private log(s: InstScene, inst: string, e: JournalEntry) {
    s.journal.push(e);
    if (s.journal.length > this.maxJournal) s.journal.splice(0, s.journal.length - this.maxJournal);
    this.onJournal?.(inst, e);
  }
}
