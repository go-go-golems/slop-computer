// The engine runs a plan: it holds the value of every signal, recomputes
// exactly what depends on a change, in dependency order, and hands the host
// one batch of prop patches; it calls event handlers (through their
// wrappers) with the runtime object, and drives runtime timers. It is plain
// JavaScript: the app process and the testing kit both use it.
import { type Ctx, type IRNode, type Plan, type Ref, refId, runDynamic, type SignalHost } from './builder.ts';
import { DesktopError } from './errors.ts';
import { KINDS, parseDuration } from './kinds.ts';

export interface PropPatch {
  node: string;
  prop: string;
  value: unknown;
}

export interface Timers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(h: unknown): void;
}

export interface EngineHost {
  /** receives the props that changed, one batch per propagation */
  patch(ops: PropPatch[]): void;
  /** the host's part of rt: actor, docs, open, window, notify, … */
  rt?: Record<string, unknown>;
  /** store state changed by the app's own code: persist it (desktop/state/<name>) */
  persistState?(name: string, value: unknown): unknown;
  /** a parameter changed by the app's own code: save it */
  saveParam?(id: string, value: unknown): void;
  log?(level: 'info' | 'warn' | 'error', text: string): void;
  timers?: Timers;
  /** flush patches at once instead of in a microtask (tests) */
  sync?: boolean;
}

export interface StartValues {
  params?: Record<string, unknown>;
  state?: Record<string, unknown>;
}

const PROP = 1e9;
const EFFECT = 2e9;

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export class Engine implements SignalHost {
  readonly plan: Plan;
  readonly ctx: Ctx;
  readonly host: EngineHost;
  readonly rt: Record<string, unknown>;
  private values = new Map<string, unknown>();
  private props = new Map<string, Record<string, unknown>>();
  private deps = new Map<string, Set<string>>();
  private rdeps = new Map<string, Set<string>>();
  private rank = new Map<string, number>();
  private pending: PropPatch[] = [];
  private flushQueued = false;
  private running = new Map<string, { stale: boolean }>();
  private tracker: Set<string> | null = null;
  private handles: unknown[] = [];
  private stopped = false;
  private timers: Timers;

  constructor(plan: Plan, host: EngineHost) {
    this.plan = plan;
    this.ctx = plan.ctx;
    this.host = host;
    this.timers = host.timers ?? {
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (h) => clearInterval(h as any),
    };
    this.rt = this.makeRt();
  }

  // --- SignalHost: what signals call at runtime -----------------------------

  get(ref: Ref): unknown {
    const id = refId(ref);
    if (this.tracker) this.tracker.add(id);
    return this.values.get(id);
  }

  set(ref: Ref, v: unknown): void {
    const id = refId(ref);
    if ('$param' in ref) {
      v = this.checkParam(ref.$param, v);
      this.host.saveParam?.(ref.$param, v);
    }
    if ('$state' in ref) {
      try {
        JSON.stringify(v);
      } catch {
        throw new DesktopError('invalid_value', `state '${ref.$state}' takes JSON values`);
      }
      const p = this.host.persistState?.(ref.$state, v);
      if (p && typeof (p as Promise<unknown>).catch === 'function') {
        (p as Promise<unknown>).catch((e) => this.log('error', `saving state '${ref.$state}': ${(e as Error).message}`));
      }
    }
    this.setBase(id, v);
  }

  // --- starting and stopping ----------------------------------------------------

  /** start computes every value and returns the resolved props of every node. */
  start(init: StartValues = {}): Record<string, Record<string, unknown>> {
    const ctx = this.ctx;
    ctx.engine = this;
    ctx.phase = 'runtime';
    for (const r of ctx.nodes) {
      if (r.kind === 'state') {
        const name = r.id.slice('state:'.length);
        this.values.set(r.id, init.state && name in init.state ? init.state[name] : r.props.initial);
      } else if (r.kind === 'local') {
        this.values.set(r.id, r.props.initial);
      } else if (r.kind.startsWith('param.')) {
        const id = r.id.slice('param:'.length);
        let v = init.params && id in init.params ? init.params[id] : r.props.default;
        try {
          v = this.checkParam(id, v);
        } catch {
          v = r.props.default;
        }
        this.values.set(r.id, v);
      }
      if (r.kind === 'state' || r.kind === 'local' || r.kind.startsWith('param.')) this.rank.set(r.id, 0);
    }
    let n = 1;
    for (const [id, def] of ctx.signals) {
      this.rank.set(id, n++);
      const inputs: string[] = [];
      if (def.$map) inputs.push(refId(def.$map.of));
      if (def.$derive) inputs.push(...def.$derive.of.map(refId));
      this.setDeps(id, new Set(inputs));
      this.values.set(id, this.compute(id));
      const every = def.$runtime?.every;
      if (every) this.handles.push(this.timers.setInterval(() => this.reeval(id), parseDuration(every)));
    }
    for (const r of ctx.nodes) {
      const resolved: Record<string, unknown> = {};
      for (const [prop, v] of Object.entries(r.props)) {
        const key = `${r.id}#${prop}`;
        const id = v && typeof v === 'object' ? refId(v as Ref) : '';
        if (id) {
          this.rank.set(key, PROP);
          this.setDeps(key, new Set([id]));
          resolved[prop] = this.values.get(id);
        } else {
          resolved[prop] = v;
        }
      }
      this.props.set(r.id, resolved);
      if (r.kind === 'timer' && (r.on.tick?.length ?? 0) > 0) {
        this.handles.push(
          this.timers.setInterval(() => {
            this.dispatch(r.id, 'tick', {}).catch((e) => this.log('error', `${r.id} tick: ${(e as Error).message}`));
          }, parseDuration(r.props.interval as string)),
        );
      }
    }
    this.ctx.effects.forEach((e, i) => {
      const key = `effect:${i}`;
      this.rank.set(key, EFFECT + i);
      this.setDeps(key, new Set(e.of.map(refId)));
    });
    return this.snapshot();
  }

  stop(): void {
    this.stopped = true;
    for (const h of this.handles) this.timers.clearInterval(h);
    this.handles = [];
  }

  /** snapshot is the resolved props of every node now. */
  snapshot(): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const [id, p] of this.props) out[id] = { ...p };
    return out;
  }

  value(id: string): unknown {
    return this.values.get(id);
  }

  // --- changes ------------------------------------------------------------------------

  /** setBase changes a base signal (state, local, param) from outside. */
  setBase(id: string, v: unknown): void {
    if (same(this.values.get(id), v)) return;
    this.values.set(id, v);
    this.propagate([id]);
  }

  private setDeps(key: string, inputs: Set<string>) {
    for (const old of this.deps.get(key) ?? []) this.rdeps.get(old)?.delete(key);
    this.deps.set(key, inputs);
    for (const i of inputs) (this.rdeps.get(i) ?? this.rdeps.set(i, new Set()).get(i)!).add(key);
  }

  private propagate(changed: string[]) {
    const queue = new Set<string>();
    for (const c of changed) for (const d of this.rdeps.get(c) ?? []) queue.add(d);
    let steps = 0;
    while (queue.size > 0) {
      if (++steps > 10000) {
        this.log('error', 'signals did not settle after 10000 steps; a d.runtime reads a value it changes');
        break;
      }
      let key = '';
      let best = Infinity;
      for (const k of queue) {
        const r = this.rank.get(k) ?? PROP;
        if (r < best) {
          best = r;
          key = k;
        }
      }
      queue.delete(key);
      if (key.startsWith('effect:')) {
        this.runEffect(Number(key.slice('effect:'.length)));
        continue;
      }
      if (key.includes('#')) {
        this.updateProp(key);
        continue;
      }
      const old = this.values.get(key);
      const nv = this.compute(key);
      if (same(old, nv)) continue;
      this.values.set(key, nv);
      for (const d of this.rdeps.get(key) ?? []) queue.add(d);
    }
    this.scheduleFlush();
  }

  private updateProp(key: string) {
    const i = key.indexOf('#');
    const node = key.slice(0, i);
    const prop = key.slice(i + 1);
    const rec = this.ctx.byId.get(node);
    const ref = rec?.props[prop] as Ref | undefined;
    if (!rec || !ref) return;
    const v = this.values.get(refId(ref));
    const cur = this.props.get(node)!;
    if (same(cur[prop], v)) return;
    const type = KINDS[rec.kind]?.props[prop];
    if (v !== undefined && type) {
      const why = type.check(v);
      if (why && !(v === null && ['badge', 'label', 'tooltip'].includes(prop))) {
        this.log('error', `${node}.${prop}: computed ${JSON.stringify(v)} is ${why} (kept ${JSON.stringify(cur[prop])})`);
        return;
      }
    }
    cur[prop] = v;
    this.pending.push({ node, prop, value: v });
  }

  private compute(id: string): unknown {
    const def = this.ctx.signals.get(id);
    if (!def) return this.values.get(id);
    try {
      if (def.$map) return (this.plan.fns.get(def.$map.fn) as Function)(this.values.get(refId(def.$map.of)));
      if (def.$derive) return (this.plan.fns.get(def.$derive.fn) as Function)(...def.$derive.of.map((r) => this.values.get(refId(r))));
      if (def.$runtime) return this.evalRuntime(id);
    } catch (e) {
      this.log('error', `${id} (${this.ctx.sigSrc.get(id) ?? '?'}): ${(e as Error).message}`);
      return this.values.get(id);
    }
    return undefined;
  }

  /** evalRuntime runs a d.runtime lambda, recording the signals it reads. An
   * async one keeps its old value until it settles; a change while it runs
   * makes it run once more afterwards. */
  private evalRuntime(id: string): unknown {
    const def = this.ctx.signals.get(id)!.$runtime!;
    const run = this.running.get(id);
    if (run) {
      run.stale = true;
      return this.values.get(id);
    }
    const prev = this.tracker;
    this.tracker = new Set();
    let out: unknown;
    try {
      out = (this.plan.fns.get(def.fn) as Function)(this.rt);
    } finally {
      this.setDeps(id, this.tracker);
      this.tracker = prev;
    }
    if (out && typeof (out as Promise<unknown>).then === 'function') {
      const st = { stale: false };
      this.running.set(id, st);
      (out as Promise<unknown>).then(
        (v) => {
          this.running.delete(id);
          if (this.stopped) return;
          if (st.stale) this.reeval(id);
          else if (!same(this.values.get(id), v)) {
            this.values.set(id, v);
            this.propagate([id]);
          }
        },
        (e) => {
          this.running.delete(id);
          this.log('error', `${id} (${this.ctx.sigSrc.get(id) ?? '?'}): ${(e as Error).message}`);
          if (st.stale && !this.stopped) this.reeval(id);
        },
      );
      return this.values.get(id);
    }
    return out;
  }

  private reeval(id: string) {
    if (this.stopped) return;
    const old = this.values.get(id);
    let nv: unknown;
    try {
      nv = this.evalRuntime(id);
    } catch (e) {
      this.log('error', `${id}: ${(e as Error).message}`);
      return;
    }
    if (same(old, nv)) return;
    this.values.set(id, nv);
    this.propagate([id]);
  }

  private runEffect(i: number) {
    const e = this.ctx.effects[i];
    const vals = e.of.map((r) => this.values.get(refId(r)));
    try {
      const out = (this.plan.fns.get(e.fn) as Function)(vals, this.rt);
      if (out && typeof (out as Promise<unknown>).catch === 'function') {
        (out as Promise<unknown>).catch((err) => this.log('error', `effect ${e.fn}: ${(err as Error).message}`));
      }
    } catch (err) {
      this.log('error', `effect ${e.fn}: ${(err as Error).message}`);
    }
  }

  private scheduleFlush() {
    if (this.host.sync) return this.flush();
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }

  /** flush hands the pending patches to the host, the last value per prop. */
  flush(): void {
    if (this.pending.length === 0) return;
    const last = new Map<string, PropPatch>();
    for (const p of this.pending) last.set(`${p.node}#${p.prop}`, p);
    this.pending = [];
    this.host.patch([...last.values()]);
  }

  // --- events, instances, dynamic menus -----------------------------------------

  /** dispatch runs a node's handlers for an event, through its wrappers. */
  async dispatch(node: string, event: string, payload: Record<string, unknown> = {}): Promise<unknown> {
    const rec = this.ctx.byId.get(node);
    if (!rec) throw new DesktopError('not_found', `no node ${node}`);
    const handlers = rec.on[event] ?? [];
    if (handlers.length === 0) return undefined;
    const fns = this.plan.fns;
    const base = async (ev: unknown, rt: unknown) => {
      let out: unknown;
      for (const h of handlers) out = await (fns.get(h) as Function)(ev, rt);
      return out;
    };
    const wrapped = (rec.wraps[event] ?? []).reduceRight<(ev: unknown, rt: unknown) => unknown>(
      (next, w) => (fns.get(w) as Function)(next),
      base,
    );
    return wrapped({ ...payload, node, event }, this.rt);
  }

  /** instance evaluates a per-instance prop lambda (window page and title). */
  instance(lambdaId: string, args: Record<string, unknown> = {}): unknown {
    const fn = this.plan.fns.get(lambdaId);
    if (!fn) throw new DesktopError('not_found', `no lambda ${lambdaId}`);
    return fn({ args, phase: 'runtime' });
  }

  /** dynamic runs a dynamic submenu and returns its items, props resolved. */
  async dynamic(menuId: string): Promise<IRNode[]> {
    const nodes = await runDynamic(this.ctx, menuId, this.rt);
    return nodes.map((n) => ({
      ...n,
      props: Object.fromEntries(
        Object.entries(n.props).map(([k, v]) => {
          const id = v && typeof v === 'object' ? refId(v as Ref) : '';
          return [k, id ? this.values.get(id) : v];
        }),
      ),
    }));
  }

  // --- the runtime object ------------------------------------------------------------

  private makeRt(): Record<string, unknown> {
    const engine = this;
    const base = this.host.rt ?? {};
    return Object.freeze({
      ...base,
      params: Object.freeze({
        get: (id: string) => engine.values.get(`param:${id}`),
        set: (id: string, v: unknown) => engine.set({ $param: id }, v),
      }),
      state: (name: string) =>
        Object.freeze({
          get: () => engine.values.get(`state:${name}`),
          set: (v: unknown) => engine.set({ $state: name }, v),
        }),
      timer: Object.freeze({
        every: (interval: string, fn: () => unknown) => {
          const h = engine.timers.setInterval(() => {
            let out: unknown;
            try {
              out = fn();
            } catch (e) {
              engine.log('error', `timer: ${(e as Error).message}`);
            }
            if (out === false) stop();
          }, parseDuration(interval));
          engine.handles.push(h);
          const stop = () => engine.timers.clearInterval(h);
          return stop;
        },
      }),
    });
  }

  private checkParam(id: string, v: unknown): unknown {
    const rec = this.ctx.byId.get(`param:${id}`);
    if (!rec) throw new DesktopError('not_found', `no parameter '${id}'`);
    const p = rec.props as Record<string, any>;
    switch (rec.kind) {
      case 'param.slider': {
        if (typeof v !== 'number' || !Number.isFinite(v)) throw new DesktopError('invalid_value', `param '${id}' takes a number`);
        return Math.min(p.max, Math.max(p.min, v));
      }
      case 'param.toggle':
        if (typeof v !== 'boolean') throw new DesktopError('invalid_value', `param '${id}' takes true or false`);
        return v;
      case 'param.choice':
        if (!p.options.some((o: { value: string }) => o.value === v)) throw new DesktopError('invalid_value', `param '${id}' takes one of its options`);
        return v;
      case 'param.color':
        if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new DesktopError('invalid_value', `param '${id}' takes #rrggbb`);
        return v;
      case 'param.shortcut':
      case 'param.text':
        if (typeof v !== 'string') throw new DesktopError('invalid_value', `param '${id}' takes a string`);
        if (p.pattern && !new RegExp(p.pattern).test(v)) throw new DesktopError('invalid_value', `param '${id}' does not match ${p.pattern}`);
        return v;
    }
    return v;
  }

  private log(level: 'info' | 'warn' | 'error', text: string) {
    if (this.host.log) this.host.log(level, text);
    else if (level === 'error') console.error(text);
  }
}
