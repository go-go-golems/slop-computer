// The testing kit: plan a desktop file and simulate it without a desktop.
// simulate() runs the plan's engine with a runtime object that records what
// handlers do (actor calls, notifications, windows) and virtual timers that
// tick() advances.
import { type Plan, plan as makePlan, type PlanOptions } from './builder.ts';
import { Engine, type PropPatch, type StartValues } from './engine.ts';

export { makePlan as plan };

export interface Call {
  fn: string;
  args: unknown[];
}

export interface SimOptions extends StartValues {
  /** actor actions: name → (args) => result */
  actions?: Record<string, (args: any) => unknown>;
  /** documents for rt.docs.get/query: path → body, collection → list */
  docs?: Record<string, unknown>;
  /** rt.confirm's answer (default true) */
  confirm?: boolean;
  /** what rt.dialog.open returns (see file()) */
  picked?: unknown[];
  /** the file name rt.dialog.save pretends the person chose; its write()
   * is recorded as dialog.write. Without it, the person cancels. */
  save?: string;
}

/** file makes a picked, opened or dropped file for simulate(). */
export function file(name: string, text: string, type = 'text/plain') {
  const bytes = new TextEncoder().encode(text);
  return Object.freeze({
    kind: 'file' as const, name, size: bytes.length, type,
    read: async (enc?: 'utf8') => (enc ? text : bytes),
  });
}

/** text makes dropped text for simulate(). */
export function text(t: string) {
  return Object.freeze({ kind: 'text' as const, text: t, type: 'text/plain' });
}

export interface Sim {
  engine: Engine;
  calls: Call[];
  patches: PropPatch[];
  logs: string[];
  props(id: string): Record<string, unknown>;
  click(id: string, payload?: Record<string, unknown>): Promise<unknown>;
  press(id: string): Promise<unknown>;
  drop(id: string, items: unknown[], target?: string): Promise<unknown>;
  open(id: string, files: unknown[]): Promise<unknown>;
  fire(id: string, event: string, payload?: Record<string, unknown>): Promise<unknown>;
  setState(name: string, v: unknown): void;
  setParam(id: string, v: unknown): void;
  tick(ms: number): Promise<void>;
  called(fn: string): Call[];
  stop(): void;
}

export function simulate(p: Plan | ((d: any, p: any) => void), opts: SimOptions & PlanOptions = {}): Sim {
  const pl = typeof p === 'function' ? makePlan(p, opts) : p;
  const calls: Call[] = [];
  const patches: PropPatch[] = [];
  const logs: string[] = [];
  const record = (fn: string) => (...args: unknown[]) => {
    calls.push({ fn, args });
    return undefined;
  };
  let now = 0;
  const intervals: { fn: () => void; ms: number; next: number; on: boolean }[] = [];
  const win = (id: string) => ({
    open: record(`window(${id}).open`), toggle: record(`window(${id}).toggle`), focus: record(`window(${id}).focus`),
    close: record(`window(${id}).close`), hide: record(`window(${id}).hide`), send: record(`window(${id}).send`),
  });
  const rt = {
    actor: {
      call: async (action: string, args: unknown = {}) => {
        calls.push({ fn: 'actor.call', args: [action, args] });
        const a = opts.actions?.[action];
        return a ? a(args) : null;
      },
    },
    docs: {
      get: async (path: string) => {
        calls.push({ fn: 'docs.get', args: [path] });
        return opts.docs?.[path] ?? null;
      },
      query: async (path: string, q?: unknown) => {
        calls.push({ fn: 'docs.query', args: [path, q] });
        return (opts.docs?.[path] as unknown[]) ?? [];
      },
    },
    assets: {
      upload: async (f: unknown) => {
        calls.push({ fn: 'assets.upload', args: [f] });
        return `asset-${calls.length}`;
      },
    },
    open: async (route: string) => void calls.push({ fn: 'open', args: [route] }),
    window: (id: string) => win(id),
    focused: () => null,
    notify: record('notify'),
    confirm: async (m: string) => {
      calls.push({ fn: 'confirm', args: [m] });
      return opts.confirm ?? true;
    },
    dialog: {
      open: async (o: unknown) => {
        calls.push({ fn: 'dialog.open', args: [o] });
        return opts.picked ?? [];
      },
      save: async (o: unknown) => {
        calls.push({ fn: 'dialog.save', args: [o] });
        return opts.save ? { name: opts.save, write: async (data: unknown) => void calls.push({ fn: 'dialog.write', args: [data] }) } : null;
      },
    },
    openSettings: record('openSettings'),
    live: {},
  };
  const engine = new Engine(pl, {
    sync: true,
    rt,
    patch: (ops) => patches.push(...ops),
    persistState: (name, v) => void calls.push({ fn: 'state.persist', args: [name, v] }),
    saveParam: (id, v) => void calls.push({ fn: 'param.save', args: [id, v] }),
    log: (level, text) => void logs.push(`${level}: ${text}`),
    timers: {
      setInterval: (fn, ms) => {
        const h = { fn, ms, next: now + ms, on: true };
        intervals.push(h);
        return h;
      },
      clearInterval: (h) => {
        (h as { on: boolean }).on = false;
      },
    },
  });
  engine.start(opts);
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  const fire = async (id: string, event: string, payload: Record<string, unknown> = {}) => {
    const out = await engine.dispatch(id, event, payload);
    await settle();
    return out;
  };
  return {
    engine,
    calls,
    patches,
    logs,
    props: (id) => engine.snapshot()[id] ?? {},
    click: (id, payload) => fire(id, 'click', payload),
    press: (id) => fire(id, 'press'),
    drop: (id, items, target = 'tray') => fire(id, 'drop', { items, target }),
    open: (id, files) => fire(id, 'open', { files }),
    fire,
    setState: (name, v) => engine.setBase(`state:${name}`, v),
    setParam: (id, v) => engine.set({ $param: id }, v),
    async tick(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = intervals.filter((h) => h.on && h.next <= end).sort((a, b) => a.next - b.next)[0];
        if (!due) break;
        now = due.next;
        due.next += due.ms;
        due.fn();
        await settle();
      }
      now = end;
      await settle();
    },
    called: (fn) => calls.filter((c) => c.fn === fn),
    stop: () => engine.stop(),
  };
}
