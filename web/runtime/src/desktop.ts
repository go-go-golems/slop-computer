// claude.use("desktop") (SLOP-015): a page of an app installed on Slop
// Desktop changes what the desktop shows, live. Every call goes to the
// shell (ask("desktop", {op})), which hands it to Slop Desktop through its
// preload; outside Slop Desktop the shell answers {installed: false} and
// use("desktop") is null. Changes a page makes belong to its view: when
// the view closes, Slop Desktop undoes them. A lease is a group of changes
// with its own end (release, ttl, or the view closing).
import { ask, on } from "./transport.ts";
import { fail, freeze } from "./util.ts";

type Op = Record<string, unknown>;
type Props = Record<string, unknown>;

async function call(op: Op): Promise<any> {
  const r = await ask("desktop", { op });
  if (r?.error) throw fail(String(r.error.code || "error"), String(r.error.message || "Slop Desktop refused"));
  return r?.result;
}

const STATUSES = new Set(["idle", "busy", "error", "attention"]);

/** node builds the operations on one node; scope adds a lease to each. */
function node(target: Op, scope: Op) {
  const set = (props: Props) => call({ op: "set", ...target, props, ...scope }).then(() => undefined);
  return freeze({
    set,
    status(s: string) {
      if (!STATUSES.has(s)) return Promise.reject(fail("invalid_argument", `status is one of idle, busy, error, attention; got ${JSON.stringify(s)}`));
      return set({ status: s === "idle" ? null : s });
    },
    enable: () => set({ enabled: true }),
    disable: () => set({ enabled: false }),
    flash: () => call({ op: "flash", ...target, ...scope }).then(() => undefined),
  });
}

function windowOf(id: string, scope: Op) {
  const act = (action: string) => (args?: Record<string, unknown>) => call({ op: "window", id, action, args: args ?? {}, ...scope }).then(() => undefined);
  return freeze({
    open: act("open"), toggle: act("toggle"), focus: act("focus"), close: act("close"), hide: act("hide"),
    send: (data: unknown) => call({ op: "window", id, action: "send", args: { data }, ...scope }).then(() => undefined),
    set: (props: Props) => call({ op: "set", node: id.includes(":") ? id : `window:${id}`, props, ...scope }).then(() => undefined),
  });
}

/** tx collects the operations of a batch; nothing is sent until it ends. */
function tx(ops: Op[]) {
  const n = (target: Op) => {
    const set = (props: Props) => (ops.push({ ...target, props }), api);
    const api = freeze({
      set,
      status: (s: string) => {
        if (!STATUSES.has(s)) throw fail("invalid_argument", `status is one of idle, busy, error, attention; got ${JSON.stringify(s)}`);
        return set({ status: s === "idle" ? null : s });
      },
      enable: () => set({ enabled: true }),
      disable: () => set({ enabled: false }),
    });
    return api;
  };
  return freeze({
    tray: (id: string) => n({ node: `tray:${id}` }),
    window: (id: string) => n({ node: `window:${id}` }),
    menu: (selector: string) => n({ menu: selector }),
    dock: () => n({ node: "dock" }),
  });
}

const WINDOW_PROPS: Record<string, (b: Props, ...a: any[]) => void> = {
  page: (b, route: string) => (b.page = route),
  title: (b, t: string) => (b.title = t),
  size: (b, w: number, h: number) => (b.size = [w, h]),
  position: (b, p: unknown) => (b.position = p),
  opacity: (b, o: number) => (b.opacity = o),
  alwaysOnTop: (b, on = true) => (b.onTop = on),
  frameless: (b) => (b.frame = false),
  resizable: (b, on = true) => (b.resizable = on),
  hideOn: (b, ...events: string[]) => (b.hideOn = events),
};

/** createWindow builds a window that exists only while its owner does. */
function createWindow(id: string, scope: Op) {
  const props: Props = {};
  const b: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(WINDOW_PROPS)) {
    b[name] = (...a: unknown[]) => (f(props, ...a), b);
  }
  b.open = async (args?: Record<string, unknown>) => {
    const r = await call({ op: "create", kind: "window", id, props, ...scope });
    const w = windowOf(String(r.id), scope);
    await w.open(args);
    return w;
  };
  return freeze(b);
}

function live(scope: Op) {
  return {
    tray: (id: string) => node({ node: `tray:${id}` }, scope),
    window: (id: string) => windowOf(id, scope),
    menu: (selector: string) => node({ menu: selector }, scope),
    dock: () => node({ node: "dock" }, scope),
    async batch(fn: (t: ReturnType<typeof tx>) => void) {
      const ops: Op[] = [];
      fn(tx(ops));
      if (ops.length) await call({ op: "batch", ops, ...scope });
    },
    notify: (title: string, opts: { body?: string; silent?: boolean } = {}) =>
      call({ op: "notify", title: String(title), body: opts.body, silent: opts.silent === true, ...scope }).then(() => undefined),
    create: freeze({ window: (id: string) => createWindow(id, scope) }),
  };
}

/** Slop Desktop's live API for this page's store (claude.use("desktop")). */
export type Desktop = ReturnType<typeof makeDesktop>;

export async function desktop(): Promise<Desktop | null> {
  let hello: any;
  try {
    hello = await call({ op: "hello" });
  } catch {
    return null;
  }
  return hello?.installed ? makeDesktop(hello) : null;
}

/** The operations an agent may get as tools (a closed list). */
const TOOL_OPS = ["window.open", "window.focus", "window.close", "window.toggle", "window.create", "tray.set", "tray.status", "notify"] as const;
type ToolOp = (typeof TOOL_OPS)[number];

interface AgentTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
}

/** tools builds agent tools for the allowed operations; ids are the plan's
 * windows and trays when the page asked (hello). Each call is owned by
 * agent:<as>, so the journal attributes it and journal.undo removes it. */
function tools(ids: { window: string[]; tray: string[] }, o: { allow?: string[]; confirm?: string[]; as?: string }): AgentTool[] {
  const allow = (o.allow ?? ["window.open", "window.focus", "tray.status", "notify"]) as string[];
  for (const a of [...allow, ...(o.confirm ?? [])]) {
    if (!(TOOL_OPS as readonly string[]).includes(a)) throw fail("invalid_argument", `asTools: ${a} is not offered to agents; these are: ${TOOL_OPS.join(", ")}`);
  }
  const confirm = new Set(o.confirm ?? []);
  const agent = o.as ?? "agent";
  const scope = (name: ToolOp) => ({ agent, confirm: confirm.has(name) });
  const idOf = (kind: "window" | "tray", list: string[]) => ({ type: "string", enum: list, description: `the ${kind}'s id` });
  const out: AgentTool[] = [];
  const add = (name: ToolOp, description: string, properties: Record<string, unknown>, required: string[], run: (i: any) => Op) => {
    if (!allow.includes(name)) return;
    out.push({
      name: "desktop_" + name.replace(".", "_"),
      description,
      inputSchema: { type: "object", properties, required, additionalProperties: false },
      execute: async (input) => (await call({ ...run(input ?? {}), ...scope(name) })) ?? { ok: true },
    });
  };
  for (const action of ["open", "focus", "close", "toggle"] as const) {
    if (ids.window.length === 0) break;
    add(`window.${action}`, `${action[0].toUpperCase()}${action.slice(1)} a window of this app: ${ids.window.join(", ")}.`,
      { id: idOf("window", ids.window), ...(action === "open" ? { args: { type: "object" } } : {}) }, ["id"],
      (i) => ({ op: "window", id: String(i.id), action, args: i.args ?? {} }));
  }
  add("window.create", "Open a new window of this app at a route of its page; it closes when you are done or undone.",
    { id: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_.-]{0,63}$" }, page: { type: "string", description: "a route, such as /note/42" }, title: { type: "string" } },
    ["id", "page"], (i) => ({ op: "create", kind: "window", id: String(i.id), props: { page: String(i.page), ...(i.title ? { title: String(i.title) } : {}) } }));
  if (ids.tray.length) {
    add("tray.set", `Change the label, tooltip or badge of this app's tray icon: ${ids.tray.join(", ")}.`,
      { id: idOf("tray", ids.tray), label: { type: ["string", "null"] }, tooltip: { type: ["string", "null"] }, badge: { type: ["number", "string", "null"] } }, ["id"],
      (i) => ({ op: "set", node: `tray:${String(i.id)}`, props: Object.fromEntries(["label", "tooltip", "badge"].filter((k) => k in i).map((k) => [k, i[k]])) }));
    add("tray.status", "Show a status on this app's tray icon.",
      { id: idOf("tray", ids.tray), status: { type: "string", enum: ["idle", "busy", "error", "attention"] } }, ["id", "status"],
      (i) => ({ op: "set", node: `tray:${String(i.id)}`, props: { status: i.status === "idle" ? null : String(i.status) } }));
  }
  add("notify", "Show a desktop notification.", { title: { type: "string" }, body: { type: "string" } }, ["title"],
    (i) => ({ op: "notify", title: String(i.title), body: i.body === undefined ? undefined : String(i.body) }));
  return out;
}

function makeDesktop(hello: { features?: string[]; ids?: { window: string[]; tray: string[] } }) {
  const listeners = new Set<(data: unknown) => void>();
  on("shell:desktop.message", (m: any) => listeners.forEach((f) => f(m.data)));
  return freeze({
    features: freeze([...(hello.features ?? [])]),
    installed: async () => !!(await call({ op: "hello" }).catch(() => null))?.installed,
    plan: () => call({ op: "plan" }),
    live: freeze({
      ...live({}),
      state: (name: string) =>
        freeze({
          get: () => call({ op: "state.get", name }),
          set: (value: unknown) => call({ op: "state.set", name, value }).then(() => undefined),
        }),
      async lease(o: { ttl?: string; label?: string } = {}) {
        const r = await call({ op: "lease", ttl: o.ttl ?? "60s", label: o.label ?? "" });
        const scope = { lease: String(r.id) };
        return freeze({ id: scope.lease, ...live(scope), release: () => call({ op: "release", ...scope }).then(() => undefined) });
      },
      snapshot: () => call({ op: "snapshot" }),
      journal: freeze({
        list: () => call({ op: "journal" }),
        undo: (o: { owner: string }) => call({ op: "undo", owner: String(o?.owner ?? "") }).then(() => undefined),
      }),
    }),
    /** asTools gives an agent (claude.use("agent")) tools over this app's
     * desktop objects: allow picks operations, confirm asks the person first,
     * as names the agent in the journal (agent:<as>). */
    asTools: (o: { allow?: string[]; confirm?: string[]; as?: string } = {}) => tools(hello.ids ?? { window: [], tray: [] }, o),
    /** onMessage receives what desktop.js sends with rt.window(id).send(data). */
    onMessage(f: (data: unknown) => void) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  });
}
