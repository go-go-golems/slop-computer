// The builder: desktop.js's default export receives d (the root) and p (the
// parameters) and describes components by chaining calls. Every builder
// object is a Proxy over a plain record; the proxy knows which methods the
// record's kind has (core plus fragments) and explains misuse. plan() runs
// the export once and turns the records into the IR: nodes, derived
// signals, edges and a table of lambdas (the functions stay in memory).
import { DesktopError, describe, unknownName, where } from './errors.ts';
import { FEATURES, FILE_TYPES, KINDS, normalizeAccel, parseDuration, type PropType, RENDERED, reserved } from './kinds.ts';

// --- records and context ------------------------------------------------------

export interface Rec {
  id: string;
  kind: string;
  props: Record<string, unknown>;
  on: Record<string, string[]>;
  wraps: Record<string, string[]>;
  children: Rec[];
  parent?: Rec;
  src?: string;
  attrs: Record<string, unknown>;
  fragments: string[];
  local: Fragment[]; // fragments applied to this node only
  dynamic?: boolean; // created by a dynamic submenu at runtime
  proxy?: unknown;
}

export interface LambdaInfo {
  phase: 'runtime';
  use: 'handler' | 'map' | 'derive' | 'runtime' | 'instance' | 'effect' | 'dynamic' | 'wrap';
  src?: string;
}

export interface SignalDef {
  $map?: { of: Ref; fn: string };
  $derive?: { of: Ref[]; fn: string };
  $runtime?: { fn: string; every?: string };
}

export type Ref =
  | { $state: string }
  | { $local: string }
  | { $param: string }
  | { $sig: string }
  | { $instance: string }
  | { $dynamic: string };

export interface BuildContext {
  app: string;
  snapshot: number;
  store: string;
  platform: string;
  files(glob: string): { path: string; stem: string; text(): string }[];
  json(path: string): unknown;
}

export interface Fragment {
  name: string;
  appliesTo: string[];
  attrs: Record<string, { default?: unknown }>;
  methods: Record<string, (node: any, ...args: any[]) => unknown>;
}

export interface Ctx {
  phase: 'build' | 'done' | 'dynamic' | 'runtime';
  build: BuildContext;
  features: string[] | null;
  nodes: Rec[];
  byId: Map<string, Rec>;
  lambdas: Map<string, LambdaInfo>;
  fns: Map<string, Function>;
  signals: Map<string, SignalDef>;
  sigSrc: Map<string, string | undefined>;
  effects: { of: Ref[]; fn: string }[];
  fragments: Map<string, Fragment>;
  active: Fragment[]; // fragments in use for every node of their kinds
  diagnostics: string[];
  counters: Record<string, number>;
  dynamicOut?: Rec[]; // children created by a running dynamic submenu (its scope)
  dynamicPrefix?: string;
  /** the last run of each dynamic menu: runs of one menu wait for each other */
  dynamicRuns?: Map<string, Promise<unknown>>;
  current?: string; // the fragment whose method is running
  engine?: SignalHost;
}

/** What signals need from the runtime engine once the plan runs. */
export interface SignalHost {
  get(ref: Ref): unknown;
  set(ref: Ref, v: unknown): void;
}

function newCtx(build: BuildContext, features: string[] | null): Ctx {
  return {
    phase: 'build', build, features, nodes: [], byId: new Map(), lambdas: new Map(), fns: new Map(),
    signals: new Map(), sigSrc: new Map(), effects: [], fragments: new Map(), active: [], diagnostics: [],
    counters: {},
  };
}

function next(ctx: Ctx, what: string): number {
  ctx.counters[what] = (ctx.counters[what] ?? 0) + 1;
  return ctx.counters[what];
}

/** lambda registers fn and returns its id. */
function lambda(ctx: Ctx, fn: unknown, use: LambdaInfo['use'], at?: string, what = 'this'): string {
  if (typeof fn !== 'function') {
    throw new DesktopError('invalid_argument', `${what} needs a function, not ${describe(fn)}`, { at });
  }
  const id = ctx.dynamicPrefix ? `λ${ctx.dynamicPrefix}${next(ctx, 'dλ')}` : `λ${next(ctx, 'λ')}`;
  ctx.lambdas.set(id, { phase: 'runtime', use, src: at });
  ctx.fns.set(id, fn as Function);
  return id;
}

function assertBuilding(ctx: Ctx, what: string, at?: string) {
  if (ctx.phase === 'build' || ctx.phase === 'dynamic') return;
  throw new DesktopError('plan_built', `${what}: the plan is already built`, {
    at,
    hint: 'builder methods work inside desktop.js\'s default export; in a dynamic submenu, use the menu it is given: dynamic(async (rt, menu) => menu.item(…))',
  });
}

// --- signals ------------------------------------------------------------------

const SIGNAL = Symbol('slop.signal');

interface SigCore {
  ref: Ref;
  name: string; // for messages: "state 'unread'"
  settable: boolean;
  ctx: Ctx;
}

export function isSignal(v: unknown): v is { [SIGNAL]: SigCore } {
  return typeof v === 'object' && v !== null && (v as any)[SIGNAL] !== undefined;
}

function sigCore(v: unknown): SigCore {
  return (v as any)[SIGNAL];
}

export function refId(r: Ref): string {
  if ('$state' in r) return `state:${r.$state}`;
  if ('$local' in r) return `local:${r.$local}`;
  if ('$param' in r) return `param:${r.$param}`;
  if ('$sig' in r) return r.$sig;
  return '';
}

function signal(core: SigCore): unknown {
  const ctx = core.ctx;
  const methods: Record<string, Function> = {
    get: () => {
      if (ctx.phase === 'build' || ctx.phase === 'done' || !ctx.engine) {
        throw new DesktopError('signal_read_at_build', `${core.name} is read at build time`, {
          at: where(),
          hint: 'a signal has a value only at runtime: use .map(fn), d.derive or d.runtime',
        });
      }
      return ctx.engine.get(core.ref);
    },
    set: (v: unknown) => {
      if (!core.settable) {
        throw new DesktopError('not_settable', `${core.name} is computed and cannot be set`, { at: where() });
      }
      if (ctx.phase === 'build' || ctx.phase === 'done' || !ctx.engine) {
        throw new DesktopError('signal_set_at_build', `${core.name} is set at build time`, {
          at: where(),
          hint: 'set signals in handlers (.on) or effects; at build time give d.state/d.local an initial value',
        });
      }
      ctx.engine.set(core.ref, v);
    },
    map: (fn: unknown) => derived(ctx, { $map: { of: core.ref, fn: lambda(ctx, fn, 'map', where(), `${core.name}.map`) } }, `${core.name}.map(…)`),
    when: (pred: unknown) => {
      if (typeof pred !== 'function') throw new DesktopError('invalid_argument', 'when() needs a function', { at: where() });
      const fn = (v: unknown) => Boolean((pred as Function)(v));
      return derived(ctx, { $map: { of: core.ref, fn: lambda(ctx, fn, 'map', where()) } }, `${core.name}.when(…)`);
    },
  };
  return new Proxy(core, {
    get(c, k) {
      if (k === SIGNAL) return c;
      if (k === Symbol.toPrimitive || k === 'valueOf' || k === 'toString') {
        return () => {
          throw new DesktopError('signal_as_value', `${c.name} is a signal, not a value`, {
            at: where(),
            hint: 'use .map((v) => …) to compute with it, or .get() inside a runtime lambda',
          });
        };
      }
      if (k === '$ref') return c.ref;
      if (k === 'then' || typeof k === 'symbol') return undefined;
      if (typeof k === 'string' && k in methods) return methods[k];
      throw unknownName(c.name.split(' ')[0] === 'param' ? 'a param signal' : 'a signal', String(k), Object.keys(methods), where());
    },
    set() {
      throw new DesktopError('signal_assign', `${core.name} cannot be assigned; use .set(v) at runtime`, { at: where() });
    },
  });
}

function derived(ctx: Ctx, def: SignalDef, name: string): unknown {
  const id = `sig:${next(ctx, 'sig')}`;
  ctx.signals.set(id, def);
  ctx.sigSrc.set(id, where());
  return signal({ ref: { $sig: id }, name: `signal ${name}`, settable: false, ctx });
}

// --- values -------------------------------------------------------------------

/** value normalizes what an app passed for a prop: a literal (checked), a
 * signal (its reference), an instance lambda, or a build lambda (run now). */
function value(ctx: Ctx, rec: Rec, prop: string, v: unknown, at?: string): unknown {
  const spec = KINDS[rec.kind];
  const type: PropType | undefined = spec.props[prop];
  if (!type) throw new DesktopError('unknown_prop', `${rec.kind} has no prop '${prop}'`, { at });
  if (isSignal(v)) return sigCore(v).ref;
  if (typeof v === 'function') {
    if (spec.instanceProps?.includes(prop)) {
      return { $instance: lambda(ctx, v, 'instance', at) };
    }
    // a build lambda: it shapes the plan, so it runs now
    const out = (v as Function)(ctx.build);
    if (out && typeof (out as any).then === 'function') {
      throw new DesktopError('async_build_lambda', `${prop}(λ) ran at build time and returned a Promise`, {
        at,
        hint: 'build-time lambdas are synchronous; for a value computed at runtime use d.runtime(async (rt) => …)',
      });
    }
    return value(ctx, rec, prop, out, at);
  }
  const why = type.check(v);
  if (why) {
    throw new DesktopError('invalid_value', `${rec.kind}.${prop}: ${describe(v)} is ${why}`, {
      at,
      hint: `${prop} takes ${type.name}, a signal, or a function`,
    });
  }
  return v;
}

// --- the proxy ----------------------------------------------------------------

type Method = (rec: Rec, ctx: Ctx, at: string | undefined, ...args: any[]) => unknown;

/** Methods that create children of a menu: forwarded from a child to its menu,
 * so m.item('A').on('click', f).item('B') reads as one chain. */
const FORWARD = new Set(['item', 'separator', 'submenu', 'radio', 'dynamic']);

function methodsFor(ctx: Ctx, rec: Rec): Record<string, Method> {
  const out: Record<string, Method> = rec.kind === 'root' ? { ...CORE.root } : { ...COMMON, ...CORE[rec.kind] };
  for (const f of [...ctx.active, ...rec.local]) {
    if (!f.appliesTo.includes(rec.kind)) continue;
    for (const [name, fn] of Object.entries(f.methods)) {
      out[name] = (r, c, at, ...args) => {
        const prev = c.current;
        c.current = f.name;
        if (!r.fragments.includes(f.name)) r.fragments.push(f.name);
        try {
          const res = fn(wrap(r, c), ...args);
          return res === undefined ? wrap(r, c) : res;
        } finally {
          c.current = prev;
        }
      };
    }
    for (const name of Object.keys(f.attrs)) {
      out[name] = (r, c, _at, v) => {
        r.attrs[name] = v;
        return wrap(r, c);
      };
    }
  }
  return out;
}

export function wrap(rec: Rec, ctx: Ctx, cache = true): any {
  if (cache && rec.proxy) return rec.proxy;
  const what = rec.kind === 'root' ? 'd' : rec.kind === 'params' ? 'p' : `${rec.kind} '${rec.id}'`;
  const proxy = new Proxy(rec, {
    get(r, name) {
      if (name === Symbol.toPrimitive) {
        return () => {
          throw new DesktopError('builder_as_value', `${what} is a builder, not a value`, { at: where() });
        };
      }
      if (typeof name === 'symbol' || name === 'then') return undefined;
      if (name === '$id') return r.id;
      if (name === '$kind') return r.kind;
      if (name === 'toJSON') return () => ({ id: r.id, kind: r.kind });
      if (name === 'build' && r.kind === 'root') return ctx.build;
      if (name === 'files' && r.kind === 'root') return filesBuilder(ctx);
      const ms = methodsFor(ctx, r);
      const m = ms[name];
      if (m) {
        return (...args: unknown[]) => {
          const at = where();
          if (name !== 'attr') assertBuilding(ctx, `${what}.${name}()`, at);
          return m(r, ctx, at, ...args);
        };
      }
      if (FORWARD.has(name)) {
        for (let p = r.parent; p; p = p.parent) {
          const pm = methodsFor(ctx, p)[name];
          if (pm) {
            return (...args: unknown[]) => {
              const at = where();
              assertBuilding(ctx, `${what}.${name}()`, at);
              return pm(p, ctx, at, ...args);
            };
          }
        }
      }
      throw unknownName(r.kind === 'root' ? 'd' : r.kind === 'params' ? 'p' : r.kind, name, Object.keys(ms), where());
    },
    set(r, name) {
      throw new DesktopError('builder_assign', `${what} cannot be assigned (.${String(name)} = …); call a method instead`, {
        at: where(),
      });
    },
  });
  if (cache) rec.proxy = proxy;
  return proxy;
}

function create(ctx: Ctx, kind: string, id: string, at: string | undefined, parent?: Rec): Rec {
  const existing = ctx.byId.get(id);
  if (existing && !existing.dynamic) {
    throw new DesktopError('duplicate_id', `two ${kind}s named '${id.split(':').slice(1).join(':') || id}'`, {
      at,
      hint: `the first is at ${existing.src ?? 'an unknown place'}`,
    });
  }
  const rec: Rec = { id, kind, props: {}, on: {}, wraps: {}, children: [], parent, src: at, attrs: {}, fragments: [], local: [] };
  if (ctx.current) rec.fragments.push(ctx.current);
  if (ctx.phase === 'dynamic') {
    rec.dynamic = true;
    ctx.dynamicOut?.push(rec);
  } else {
    ctx.nodes.push(rec);
  }
  ctx.byId.set(id, rec);
  if (parent) parent.children.push(rec);
  return rec;
}

function setter(prop: string): Method {
  return (r, c, at, v) => {
    r.props[prop] = value(c, r, prop, v, at);
    if (c.current && !r.fragments.includes(c.current)) r.fragments.push(c.current);
    return wrap(r, c);
  };
}

function buildChild(ctx: Ctx, fn: unknown, child: Rec, at: string | undefined, what: string) {
  if (typeof fn !== 'function') {
    throw new DesktopError('invalid_argument', `${what} needs a function that builds it, not ${describe(fn)}`, { at });
  }
  const out = fn(wrap(child, ctx));
  if (out && typeof (out as any).then === 'function') {
    throw new DesktopError('async_build_lambda', `${what}(λ) ran at build time and returned a Promise`, {
      at,
      hint: 'build the structure synchronously; for items that change at runtime use submenu.dynamic(async (rt) => …)',
    });
  }
}

// --- core methods per kind ------------------------------------------------------

const COMMON: Record<string, Method> = {
  on(r, c, at, event: unknown, fn: unknown) {
    const events = KINDS[r.kind]?.events ?? [];
    if (typeof event !== 'string' || !events.includes(event)) {
      throw unknownName(r.kind, String(event), events, at, 'event');
    }
    (r.on[event] ??= []).push(lambda(c, fn, 'handler', at, `.on('${event}')`));
    return wrap(r, c);
  },
  use(r, c, at, f: unknown) {
    r.local.push(fragmentOf(c, f, at));
    return wrap(r, c);
  },
  attr(r, c, at, name: unknown) {
    for (const f of [...c.active, ...r.local]) {
      if (f.appliesTo.includes(r.kind) && typeof name === 'string' && name in f.attrs) {
        return name in r.attrs ? r.attrs[name] : f.attrs[name].default;
      }
    }
    throw new DesktopError('unknown_attr', `${r.kind} has no attribute '${String(name)}'`, { at });
  },
  wrap(r, c, at, event: unknown, mw: unknown) {
    const events = KINDS[r.kind]?.events ?? [];
    if (typeof event !== 'string' || !events.includes(event)) throw unknownName(r.kind, String(event), events, at, 'event');
    (r.wraps[event] ??= []).push(lambda(c, mw, 'wrap', at, `.wrap('${event}')`));
    return wrap(r, c);
  },
};

function menuChildIndex(r: Rec): number {
  return r.children.length;
}

const menuMethods: Record<string, Method> = {
  label: setter('label'),
  visible: setter('visible'),
  item(r, c, at, label: unknown) {
    const it = create(c, 'item', `${r.id}/${menuChildIndex(r)}`, at, r);
    it.props.label = value(c, it, 'label', label, at);
    return wrap(it, c);
  },
  separator(r, c, at) {
    return wrap(create(c, 'separator', `${r.id}/${menuChildIndex(r)}`, at, r), c);
  },
  submenu(r, c, at, label: unknown, fn: unknown) {
    const sm = create(c, 'menu', `${r.id}/${menuChildIndex(r)}`, at, r);
    sm.props.label = value(c, sm, 'label', label, at);
    buildChild(c, fn, sm, at, 'submenu');
    return wrap(r, c);
  },
  radio(r, c, at, sig: unknown, options: unknown) {
    if (!isSignal(sig) || !sigCore(sig).settable) {
      throw new DesktopError('invalid_argument', 'radio(signal, options) needs a parameter, d.state or d.local signal', { at });
    }
    const opts: [string, string][] = Array.isArray(options)
      ? options.map((o) => [String(o), String(o)])
      : options && typeof options === 'object'
        ? Object.entries(options as Record<string, unknown>).map(([k, v]) => [k, String(v)])
        : [];
    if (opts.length === 0) throw new DesktopError('invalid_argument', 'radio needs options: a list, or {value: label}', { at });
    for (const [key, label] of opts) {
      const it = create(c, 'item', `${r.id}/${menuChildIndex(r)}`, at, r);
      it.props.label = label;
      it.props.checked = sigCore((sig as any).map((v: unknown) => v === key)).ref;
      (it.on.click ??= []).push(lambda(c, () => (sig as any).set(key), 'handler', at));
    }
    return wrap(r, c);
  },
  dynamic(r, c, at, fn: unknown) {
    r.props.dynamic = { $dynamic: lambda(c, fn, 'dynamic', at, 'dynamic') };
    return wrap(r, c);
  },
};

const CORE: Record<string, Record<string, Method>> = {
  root: {
    widget(_r, c, at, id: unknown) {
      return wrap(create(c, 'widget', `widget:${ident(id, 'widget', at)}`, at), c);
    },
    tray(_r, c, at, id: unknown) {
      return wrap(create(c, 'tray', `tray:${ident(id, 'tray', at)}`, at), c);
    },
    menuBar(_r, c, at, fn: unknown) {
      const mb = create(c, 'menubar', 'menubar', at);
      buildChild(c, fn, mb, at, 'menuBar');
      return wrap(mb, c);
    },
    window(_r, c, at, id: unknown) {
      return wrap(create(c, 'window', `window:${ident(id, 'window', at)}`, at), c);
    },
    shortcut(_r, c, at, a: unknown, opts?: { id?: string }) {
      let id: string;
      if (opts?.id) id = ident(opts.id, 'shortcut', at);
      else if (isSignal(a)) id = refId(sigCore(a).ref).replace(':', '-');
      else if (typeof a === 'string') id = a;
      else throw new DesktopError('invalid_argument', `shortcut(accel) needs an accelerator or a p.shortcut signal, not ${describe(a)}`, { at });
      const s = create(c, 'shortcut', `shortcut:${id}`, at);
      s.props.accel = value(c, s, 'accel', a, at);
      s.props.global = false;
      return wrap(s, c);
    },
    drop(_r, c, at, id: unknown) {
      return wrap(create(c, 'drop', `drop:${ident(id, 'drop', at)}`, at), c);
    },
    dock(_r, c, at) {
      return wrap(create(c, 'dock', 'dock', at), c);
    },
    every(_r, c, at, interval: unknown) {
      const tm = create(c, 'timer', `timer:${next(c, 'timer')}`, at);
      tm.props.interval = value(c, tm, 'interval', interval, at);
      return wrap(tm, c);
    },
    state(_r, c, at, name: unknown, initial: unknown) {
      const n = ident(name, 'state', at);
      const s = create(c, 'state', `state:${n}`, at);
      s.props.initial = initial === undefined ? null : initial;
      return signal({ ref: { $state: n }, name: `state '${n}'`, settable: true, ctx: c });
    },
    local(_r, c, at, name: unknown, initial: unknown) {
      const n = ident(name, 'local', at);
      const s = create(c, 'local', `local:${n}`, at);
      s.props.initial = initial === undefined ? null : initial;
      return signal({ ref: { $local: n }, name: `local '${n}'`, settable: true, ctx: c });
    },
    derive(_r, c, at, of: unknown, fn: unknown) {
      if (!Array.isArray(of) || of.length === 0 || !of.every(isSignal)) {
        throw new DesktopError('invalid_argument', 'derive([signals…], fn) needs a list of signals', { at });
      }
      return derived(c, { $derive: { of: of.map((s) => sigCore(s).ref), fn: lambda(c, fn, 'derive', at) } }, 'derive(…)');
    },
    runtime(_r, c, at, fn: unknown, opts?: { every?: string }) {
      const def: SignalDef = { $runtime: { fn: lambda(c, fn, 'runtime', at, 'd.runtime') } };
      if (opts?.every !== undefined) {
        const every = isSignal(opts.every) ? undefined : opts.every;
        if (typeof every !== 'string') throw new DesktopError('invalid_argument', 'd.runtime(fn, {every}) takes a duration such as "30s"', { at });
        try {
          parseDuration(every);
        } catch (e) {
          throw new DesktopError('invalid_argument', `d.runtime every: ${(e as Error).message}`, { at });
        }
        def.$runtime!.every = every;
      }
      return derived(c, def, 'runtime(…)');
    },
    effect(_r, c, at, of: unknown, fn: unknown) {
      if (!Array.isArray(of) || of.length === 0 || !of.every(isSignal)) {
        throw new DesktopError('invalid_argument', 'effect([signals…], fn) needs a list of signals', { at });
      }
      c.effects.push({ of: of.map((s) => sigCore(s).ref), fn: lambda(c, fn, 'effect', at) });
      return undefined;
    },
    fragment(_r, c, at, name: unknown, spec: unknown) {
      return defineFragment(c, name, spec, at);
    },
    use(r, c, at, f: unknown) {
      const frag = fragmentOf(c, f, at);
      for (const other of c.active) {
        for (const k of frag.appliesTo) {
          if (!other.appliesTo.includes(k)) continue;
          for (const m of Object.keys(frag.methods)) {
            if (m in other.methods) {
              throw new DesktopError('fragment_conflict', `fragments '${other.name}' and '${frag.name}' both define ${k}.${m}()`, { at });
            }
          }
        }
      }
      if (!c.active.includes(frag)) c.active.push(frag);
      return wrap(r, c);
    },
    extend(r, c, at, kind: unknown, spec: unknown) {
      const f = defineFragment(c, `extend:${String(kind)}:${next(c, 'extend')}`, { ...(spec as object), appliesTo: [kind] }, at);
      c.active.push(f);
      return wrap(r, c);
    },
  },
  params: {},
  widget: {
    title: setter('title'), heading: setter('heading'), metric: setter('metric'), list: setter('list'),
    families(r, c, at, ...names: unknown[]) {
      if (!names.length) throw new DesktopError('invalid_argument', 'widget.families needs a size', { at });
      return setter('families')(r, c, at, names);
    },
    content(r, c, at, fn: unknown) {
      // One flat card. Reuse the node so signal edges point straight to its properties.
      buildChild(c, fn, r, at, 'widget.content');
      return wrap(r, c);
    },
    link(r, c, at, label: unknown, route: unknown) {
      r.props.label = value(c, r, 'label', label, at);
      return setter('route')(r, c, at, route);
    },
  },
  tray: {
    icon: setter('icon'), tooltip: setter('tooltip'), label: setter('label'), badge: setter('badge'),
    status: setter('status'), visible: setter('visible'),
    menu(r, c, at, fn: unknown) {
      if (r.children.some((ch) => ch.kind === 'menu')) throw new DesktopError('duplicate_menu', `${r.id} already has a menu`, { at });
      const m = create(c, 'menu', `${r.id}/menu`, at, r);
      buildChild(c, fn, m, at, 'menu');
      return wrap(r, c);
    },
  },
  menu: menuMethods,
  item: {
    label: setter('label'), accel: setter('accel'), enabled: setter('enabled'), checked: setter('checked'),
    visible: setter('visible'),
    id(r, c, at, ref: unknown) {
      r.props.ref = value(c, r, 'ref', ref, at);
      return wrap(r, c);
    },
  },
  separator: {},
  menubar: {
    menu(r, c, at, label: unknown, fn: unknown) {
      const m = create(c, 'menu', `menubar/${r.children.length}`, at, r);
      m.props.label = value(c, m, 'label', label, at);
      buildChild(c, fn, m, at, 'menuBar.menu');
      return wrap(r, c);
    },
  },
  window: {
    page: setter('page'), title: setter('title'), position: setter('position'), opacity: setter('opacity'),
    remember(r, c, at, ...what: unknown[]) {
      r.props.remember = value(c, r, 'remember', what, at);
      return wrap(r, c);
    },
    hideOn(r, c, at, ...events: unknown[]) {
      r.props.hideOn = value(c, r, 'hideOn', events, at);
      return wrap(r, c);
    },
    size(r, c, at, w: unknown, h: unknown) {
      r.props.size = isSignal(w) ? sigCore(w).ref : value(c, r, 'size', [w, h], at);
      return wrap(r, c);
    },
    alwaysOnTop(r, c, at, v: unknown = true) {
      r.props.onTop = value(c, r, 'onTop', v, at);
      return wrap(r, c);
    },
    frameless(r, c) {
      r.props.frame = false;
      return wrap(r, c);
    },
    resizable(r, c, at, v: unknown = true) {
      r.props.resizable = value(c, r, 'resizable', v, at);
      return wrap(r, c);
    },
    singleInstance(r, c) {
      return wrap(r, c); // a window id is one window already
    },
  },
  shortcut: {
    global(r, c, at, v: unknown = true) {
      r.props.global = value(c, r, 'global', v, at);
      return wrap(r, c);
    },
    fallback: setter('fallback'),
    onConflict(r, c, at, fn: unknown) {
      return COMMON.on(r, c, at, 'conflict', fn);
    },
  },
  drop: {
    targets(r, c, at, ...ts: unknown[]) {
      r.props.targets = value(c, r, 'targets', ts, at);
      return wrap(r, c);
    },
    accept(r, c, at, spec: unknown) {
      if (!spec || typeof spec !== 'object') throw new DesktopError('invalid_argument', 'accept({types, maxFiles, maxBytes}) takes an object', { at });
      const s = spec as { types?: unknown; maxFiles?: unknown; maxBytes?: unknown };
      if (s.types !== undefined && (!Array.isArray(s.types) || !s.types.every((x) => typeof x === 'string'))) {
        throw new DesktopError('invalid_argument', 'accept.types is a list of MIME types such as "text/*"', { at });
      }
      r.props.accept = value(c, r, 'accept', { types: s.types ?? ['*/*'], maxFiles: s.maxFiles ?? 20, maxBytes: s.maxBytes ?? 50e6 }, at);
      return wrap(r, c);
    },
    highlight: setter('highlight'),
  },
  files: {},
  dock: { badge: setter('badge') },
  timer: {},
};

function ident(v: unknown, what: string, at?: string): string {
  if (typeof v !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(v)) {
    throw new DesktopError('invalid_id', `${what}(id): ${describe(v)} is not an id (a letter, then letters, digits, _ . -; at most 64)`, { at });
  }
  return v;
}

function filesBuilder(ctx: Ctx) {
  return new Proxy(
    {},
    {
      get(_t, name) {
        if (typeof name === 'symbol' || name === 'then') return undefined;
        if (name !== 'associate') throw unknownName('d.files', String(name), ['associate'], where());
        return (spec: unknown) => {
          const at = where();
          assertBuilding(ctx, 'd.files.associate()', at);
          const s = spec as { ext?: unknown; role?: unknown };
          const ext = Array.isArray(s?.ext) ? s.ext : typeof s?.ext === 'string' ? [s.ext] : null;
          if (!ext || ext.length === 0 || !ext.every((e) => typeof e === 'string' && /^[a-z0-9]{1,10}$/.test(e))) {
            throw new DesktopError('invalid_argument', 'files.associate({ext}) needs extensions such as ["md"] (lower case, no dot)', { at });
          }
          const unknown = ext.filter((e) => !FILE_TYPES.includes(e));
          if (unknown.length) {
            ctx.diagnostics.push(`files.associate: Slop Desktop does not open ${unknown.map((e) => '.' + e).join(', ')} files; it opens ${FILE_TYPES.join(', ')} (at ${at})`);
          }
          const rec = create(ctx, 'files', `files:${ext.join(',')}`, at);
          rec.props.ext = ext;
          rec.props.role = value(ctx, rec, 'role', s.role ?? 'editor', at);
          return wrap(rec, ctx);
        };
      },
    },
  );
}

// --- fragments ------------------------------------------------------------------

function defineFragment(c: Ctx, name: unknown, spec: unknown, at?: string): Fragment {
  if (typeof name !== 'string' || name === '') throw new DesktopError('invalid_argument', 'fragment(name, spec) needs a name', { at });
  const s = (spec ?? {}) as { appliesTo?: unknown; attrs?: unknown; methods?: unknown };
  const kinds = Array.isArray(s.appliesTo) ? s.appliesTo : [];
  for (const k of kinds) {
    if (typeof k !== 'string' || !KINDS[k] || !RENDERED.includes(k)) {
      throw unknownName('a fragment\'s appliesTo', String(k), RENDERED, at, 'kind');
    }
  }
  if (kinds.length === 0) throw new DesktopError('invalid_argument', `fragment '${name}' needs appliesTo: [kinds]`, { at });
  const methods = (s.methods ?? {}) as Record<string, any>;
  const attrs = (s.attrs ?? {}) as Record<string, { default?: unknown }>;
  for (const [m, fn] of Object.entries(methods)) {
    if (typeof fn !== 'function') throw new DesktopError('invalid_argument', `fragment '${name}': ${m} is not a function`, { at });
    for (const k of kinds) {
      if (m in (CORE[k] ?? {}) || m in COMMON) {
        throw new DesktopError('fragment_conflict', `fragment '${name}' redefines ${k}.${m}(), a core method`, { at });
      }
    }
  }
  const f: Fragment = { name, appliesTo: kinds as string[], attrs, methods };
  c.fragments.set(name, f);
  return f;
}

function fragmentOf(c: Ctx, f: unknown, at?: string): Fragment {
  if (typeof f === 'function') return fragmentOf(c, (f as Function)(wrap(rootRec(c), c)), at);
  if (f && typeof f === 'object' && 'methods' in f && 'appliesTo' in f && 'name' in f) return f as Fragment;
  throw new DesktopError('invalid_argument', `use() takes a fragment (d.fragment(…)) or a function returning one, not ${describe(f)}`, { at });
}

let rootRecs = new WeakMap<Ctx, Rec>();
function rootRec(c: Ctx): Rec {
  let r = rootRecs.get(c);
  if (!r) {
    r = { id: 'd', kind: 'root', props: {}, on: {}, wraps: {}, children: [], attrs: {}, fragments: [], local: [] };
    rootRecs.set(c, r);
  }
  return r;
}

// --- parameters -------------------------------------------------------------------

function paramsProxy(c: Ctx): unknown {
  const make = (kind: string, check: (o: any, at?: string) => Record<string, unknown>) =>
    (id: unknown, opts: unknown = {}) => {
      const at = where();
      assertBuilding(c, `p.${kind}()`, at);
      const n = ident(id, `p.${kind}`, at);
      const props = check(opts ?? {}, at);
      const rec = create(c, `param.${kind}`, `param:${n}`, at);
      rec.props = { label: typeof (opts as any)?.label === 'string' ? (opts as any).label : n, ...props };
      return signal({ ref: { $param: n }, name: `param '${n}'`, settable: true, ctx: c });
    };
  const methods: Record<string, Function> = {
    slider: make('slider', (o, at) => {
      const min = o.min ?? 0, max = o.max ?? 1, step = o.step ?? (max - min) / 100, def = o.default ?? min;
      if (![min, max, step, def].every((x) => typeof x === 'number' && Number.isFinite(x)) || !(min < max) || !(step > 0) || def < min || def > max) {
        throw new DesktopError('invalid_param', 'p.slider needs min < max, step > 0 and min ≤ default ≤ max', { at });
      }
      return { min, max, step, default: def };
    }),
    toggle: make('toggle', (o) => ({ default: Boolean(o.default) })),
    choice: make('choice', (o, at) => {
      const options = Array.isArray(o.options)
        ? o.options.map((x: any) => (typeof x === 'string' ? { value: x, label: x } : { value: String(x?.value), label: String(x?.label ?? x?.value) }))
        : [];
      if (options.length === 0) throw new DesktopError('invalid_param', 'p.choice needs options: ["a", "b"] or [{value, label}]', { at });
      const def = o.default ?? options[0].value;
      if (!options.some((x: any) => x.value === def)) throw new DesktopError('invalid_param', `p.choice default ${describe(def)} is not one of the options`, { at });
      return { options, default: def };
    }),
    text: make('text', (o, at) => {
      if (o.pattern !== undefined) {
        try {
          new RegExp(o.pattern);
        } catch {
          throw new DesktopError('invalid_param', 'p.text pattern is not a regular expression', { at });
        }
      }
      return { default: String(o.default ?? ''), ...(o.pattern ? { pattern: o.pattern } : {}) };
    }),
    color: make('color', (o, at) => {
      const def = o.default ?? '#000000';
      if (!/^#[0-9a-fA-F]{6}$/.test(def)) throw new DesktopError('invalid_param', 'p.color default is #rrggbb', { at });
      return { default: def };
    }),
    shortcut: make('shortcut', (o, at) => {
      const def = o.default;
      if (typeof def !== 'string') throw new DesktopError('invalid_param', 'p.shortcut needs a default accelerator', { at });
      try {
        normalizeAccel(def);
      } catch (e) {
        throw new DesktopError('invalid_param', `p.shortcut default: ${(e as Error).message}`, { at });
      }
      return { default: def };
    }),
  };
  return new Proxy(
    {},
    {
      get(_t, name) {
        if (typeof name === 'symbol' || name === 'then') return undefined;
        const m = methods[name];
        if (!m) throw unknownName('p', name, Object.keys(methods), where());
        return m;
      },
    },
  );
}

// --- plan ---------------------------------------------------------------------------

export interface IRNode {
  id: string;
  kind: string;
  props: Record<string, unknown>;
  on?: Record<string, string[]>;
  wraps?: Record<string, string[]>;
  children?: string[];
  parent?: string;
  src?: string;
  attrs?: Record<string, unknown>;
  fragments?: string[];
}

export interface IR {
  version: 1;
  app: string;
  snapshot: number;
  store: string;
  platform: string;
  features: string[];
  nodes: IRNode[];
  signals: Record<string, SignalDef & { src?: string }>;
  effects: { of: Ref[]; fn: string }[];
  edges: [string, string][];
  lambdas: Record<string, LambdaInfo>;
  diagnostics: string[];
}

export interface PlanOptions {
  app?: string;
  snapshot?: number;
  store?: string;
  platform?: string;
  /** the features the manifest declares; null skips the check */
  features?: string[] | null;
  /** the app's files that build lambdas may read (path → text) */
  files?: Record<string, string>;
}

export interface Plan {
  ir: IR;
  fns: Map<string, Function>;
  ctx: Ctx;
}

function globToRe(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
      if (glob[i + 1] === '/') i++;
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function buildContext(o: PlanOptions): BuildContext {
  const files = o.files ?? {};
  return Object.freeze({
    app: o.app ?? 'app',
    snapshot: o.snapshot ?? 0,
    store: o.store ?? 'store',
    platform: o.platform ?? 'darwin',
    files(glob: string) {
      const re = globToRe(glob);
      return Object.keys(files)
        .filter((p) => re.test(p))
        .sort()
        .map((p) => ({ path: p, stem: p.split('/').pop()!.replace(/\.[^.]*$/, ''), text: () => files[p] }));
    },
    json(path: string) {
      if (!(path in files)) throw new DesktopError('not_found', `build.json: no file ${path} (is it in capabilities.desktop.include?)`, { at: where() });
      return JSON.parse(files[path]);
    },
  });
}

function nodeJSON(r: Rec): IRNode {
  const n: IRNode = { id: r.id, kind: r.kind, props: r.props };
  if (Object.keys(r.on).length) n.on = r.on;
  if (Object.keys(r.wraps).length) n.wraps = r.wraps;
  if (r.children.length) n.children = r.children.map((c) => c.id);
  if (r.parent) n.parent = r.parent.id;
  if (r.src) n.src = r.src;
  if (Object.keys(r.attrs).length) n.attrs = r.attrs;
  if (r.fragments.length) n.fragments = r.fragments;
  return n;
}

function refsIn(v: unknown, out: string[]) {
  if (!v || typeof v !== 'object') return;
  const id = refId(v as Ref);
  if (id) out.push(id);
}

function validate(ctx: Ctx, opts: PlanOptions) {
  const used = new Set<string>();
  for (const r of ctx.nodes) {
    const spec = KINDS[r.kind];
    if (spec.feature) used.add(spec.feature);
    if (r.kind === 'shortcut' && r.props.global === true) used.add('shortcuts');
    for (const p of spec.required ?? []) {
      if (r.props[p] === undefined) {
        const how: Record<string, string> = {
          page: ".page('/route')", icon: ".icon('icons/tray.png')", label: ".label('…')", accel: 'an accelerator',
          targets: ".targets('tray', 'dock')", ext: 'ext', interval: 'an interval',
        };
        throw new DesktopError('missing_prop', `${r.kind} '${r.id}' has no ${p}; add ${how[p] ?? p}`, { at: r.src });
      }
    }
    if (r.kind === 'shortcut' || r.kind === 'item') {
      for (const p of ['accel', 'fallback']) {
        const a = r.props[p];
        if (typeof a === 'string' && reserved(a)) {
          throw new DesktopError('reserved_shortcut', `shortcut ${a} is reserved by the system`, { at: r.src });
        }
      }
    }
    if (r.kind === 'drop') {
      for (const t of (r.props.targets as string[]) ?? []) {
        const ok = t === 'tray' || t === 'dock' || (t.startsWith('tray:') && ctx.byId.get(t)?.kind === 'tray');
        if (!ok) {
          throw new DesktopError('invalid_target', `drop '${r.id}': target '${t}' is not 'tray', 'tray:<id>' of a tray here, or 'dock'`, {
            at: r.src,
            hint: 'drops on the app\'s own windows reach the page as DOM drag and drop events',
          });
        }
        if ((t === 'tray' || t.startsWith('tray:')) && (opts.platform ?? 'darwin') !== 'darwin') {
          ctx.diagnostics.push(`drop '${r.id}': tray drops exist on macOS only; the target ${t} is skipped on ${opts.platform}`);
        }
      }
    }
  }
  const features = [...used].sort();
  if (ctx.features) {
    for (const f of features) {
      if (!ctx.features.includes(f)) {
        const node = ctx.nodes.find((n) => KINDS[n.kind].feature === f);
        throw new DesktopError('undeclared_feature', `${node?.kind ?? f} needs the feature "${f}" in capabilities.desktop.features`, {
          at: node?.src,
          hint: `app.json declares: ${ctx.features.length ? ctx.features.join(', ') : 'none'}`,
        });
      }
    }
  }
  return features;
}

function edgesOf(ctx: Ctx): [string, string][] {
  const edges: [string, string][] = [];
  for (const [id, def] of ctx.signals) {
    const deps: string[] = [];
    if (def.$map) refsIn(def.$map.of, deps);
    if (def.$derive) def.$derive.of.forEach((r) => refsIn(r, deps));
    for (const d of deps) edges.push([d, id]);
  }
  for (const r of ctx.nodes) {
    const deps: string[] = [];
    for (const v of Object.values(r.props)) refsIn(v, deps);
    for (const d of [...new Set(deps)]) edges.push([d, r.id]);
  }
  return edges;
}

function checkCycles(ctx: Ctx, edges: [string, string][]) {
  const out = new Map<string, string[]>();
  for (const [a, b] of edges) (out.get(a) ?? out.set(a, []).get(a)!).push(b);
  const color = new Map<string, number>();
  const visit = (n: string, path: string[]) => {
    color.set(n, 1);
    for (const m of out.get(n) ?? []) {
      if (color.get(m) === 1) {
        throw new DesktopError('cycle', `derive cycle: ${[...path, n, m].join(' → ')}`, { at: ctx.sigSrc.get(m) });
      }
      if (!color.get(m)) visit(m, [...path, n]);
    }
    color.set(n, 2);
  };
  for (const n of out.keys()) if (!color.get(n)) visit(n, []);
}

/** plan runs desktop.js's default export and returns its IR. */
export function plan(entry: unknown, opts: PlanOptions = {}): Plan {
  if (typeof entry !== 'function') {
    throw new DesktopError('invalid_entry', 'desktop.js must export a function as default: export default (d, p) => { … }');
  }
  if (opts.features) {
    for (const f of opts.features) {
      if (!FEATURES.includes(f)) throw new DesktopError('unknown_feature', `capabilities.desktop.features: unknown "${f}"`, { hint: `features: ${FEATURES.join(', ')}` });
    }
  }
  const ctx = newCtx(buildContext(opts), opts.features ?? null);
  const d = wrap(rootRec(ctx), ctx);
  const p = paramsProxy(ctx);
  const out = (entry as Function)(d, p);
  if (out && typeof (out as any).then === 'function') {
    throw new DesktopError('async_entry', 'desktop.js\'s default export returned a Promise', {
      hint: 'the export runs at build time and must be synchronous; use d.runtime(async (rt) => …) for runtime work',
    });
  }
  ctx.phase = 'done';
  const features = validate(ctx, opts);
  const edges = edgesOf(ctx);
  checkCycles(ctx, edges);
  const signals: IR['signals'] = {};
  for (const [id, def] of ctx.signals) signals[id] = { ...def, ...(ctx.sigSrc.get(id) ? { src: ctx.sigSrc.get(id) } : {}) };
  const lambdas: IR['lambdas'] = {};
  for (const [id, info] of ctx.lambdas) lambdas[id] = info;
  const ir: IR = {
    version: 1,
    app: ctx.build.app,
    snapshot: ctx.build.snapshot,
    store: ctx.build.store,
    platform: ctx.build.platform,
    features,
    nodes: ctx.nodes.map(nodeJSON),
    signals,
    effects: ctx.effects,
    edges,
    lambdas,
    diagnostics: ctx.diagnostics,
  };
  return { ir, fns: ctx.fns, ctx };
}

/** runDynamic runs a dynamic submenu's lambda and returns the items it
 * made. Each run has its own scope (SLOP-015 16.5.5): a context that shares
 * the plan's tables but has its own phase, output and id prefix, and a
 * builder for the menu bound to it, passed as the lambda's second
 * argument. Runs of different menus can interleave across awaits without
 * touching each other; runs of one menu wait for the one before. */
export async function runDynamic(ctx: Ctx, menuId: string, rt: unknown): Promise<IRNode[]> {
  const menu = ctx.byId.get(menuId);
  const ref = menu?.props.dynamic as { $dynamic: string } | undefined;
  if (!menu || !ref) throw new DesktopError('not_found', `${menuId} has no dynamic items`);
  const runs = (ctx.dynamicRuns ??= new Map());
  const run = (runs.get(menuId) ?? Promise.resolve()).then(() => runOnce(ctx, menu, ref, rt));
  runs.set(menuId, run.catch(() => undefined));
  return run;
}

async function runOnce(ctx: Ctx, menu: Rec, ref: { $dynamic: string }, rt: unknown): Promise<IRNode[]> {
  // forget the items the previous run made
  for (const ch of menu.children.filter((c) => c.dynamic)) {
    ctx.byId.delete(ch.id);
    for (const ids of Object.values(ch.on)) ids.forEach((l) => (ctx.fns.delete(l), ctx.lambdas.delete(l)));
  }
  menu.children = menu.children.filter((c) => !c.dynamic);
  const made: Rec[] = [];
  const scope = Object.create(ctx) as Ctx;
  scope.phase = 'dynamic';
  scope.dynamicOut = made;
  scope.dynamicPrefix = `${menu.id}/`;
  scope.current = undefined;
  try {
    await (ctx.fns.get(ref.$dynamic) as Function)(rt, wrap(menu, scope, false));
  } finally {
    // the run's builders stop working when it ends
    scope.phase = 'runtime';
  }
  return made.filter((r) => r.parent === menu || (r.parent && made.includes(r.parent))).map(nodeJSON);
}
