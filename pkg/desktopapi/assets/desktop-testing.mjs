/* built from web/desktop-api by make desktop-api: do not edit. source sha256:4f0f43f4f8378f49b789ce0b6bb27471c0d53ededcb4f32ee9b59bce31a97444 */
// src/errors.ts
var DesktopError = class extends Error {
  code;
  at;
  hint;
  choices;
  constructor(code, message, extra = {}) {
    const lines = [message];
    if (extra.hint) lines.push(`  ${extra.hint}`);
    if (extra.at) lines.push(`  at ${extra.at}`);
    super(lines.join("\n"));
    this.name = "DesktopError";
    this.code = code;
    this.at = extra.at;
    this.hint = extra.hint;
    this.choices = extra.choices;
  }
  toJSON() {
    return { code: this.code, message: this.message.split("\n")[0], at: this.at, hint: this.hint };
  }
};
var INTERNAL = [/desktop-api\/src\//, /desktop-api\.js/, /appproc\.cjs/, /\(?node:/, /^\s*at (new )?Proxy/, /<native>/];
var srcRoot = "";
function setSourceRoot(root) {
  srcRoot = root.endsWith("/") ? root : root + "/";
}
function where() {
  const E = Error;
  const limit = E.stackTraceLimit;
  E.stackTraceLimit = 50;
  const stack = new Error().stack ?? "";
  E.stackTraceLimit = limit;
  for (const line of stack.split("\n").slice(1)) {
    if (INTERNAL.some((r) => r.test(line))) continue;
    const m = /((?:file:\/\/)?[^\s()]+?):(\d+):(\d+)/.exec(line);
    if (!m) continue;
    let file2 = m[1].replace(/^file:\/\//, "");
    if (srcRoot && file2.startsWith(srcRoot)) file2 = file2.slice(srcRoot.length);
    return `${file2}:${m[2]}:${m[3]}`;
  }
  return void 0;
}
function distance(a, b) {
  const d = [];
  for (let i = 0; i <= a.length; i++) d.push([i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}
function suggest(name, choices) {
  let best;
  let bestD = 3;
  for (const c of choices) {
    const dd = distance(name.toLowerCase(), c.toLowerCase());
    if (dd < bestD) {
      best = c;
      bestD = dd;
    }
  }
  return best;
}
function unknownName(what, name, choices, at, noun = "method") {
  const s = suggest(name, choices);
  const sorted = [...choices].sort();
  return new DesktopError(
    `unknown_${noun}`,
    `${what} has no ${noun} '${name}'.${s ? ` Did you mean '${s}'?` : ""}`,
    { at, hint: `${what} ${noun}s: ${sorted.join(", ")}`, choices: sorted }
  );
}
function describe(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "an array";
  if (typeof v === "string") return JSON.stringify(v.length > 40 ? v.slice(0, 40) + "\u2026" : v);
  if (typeof v === "function") return "a function";
  if (typeof v === "object") return "an object";
  return String(v);
}

// src/kinds.ts
var t = (name, check) => ({ name, check });
var str = t("a string", (v) => typeof v === "string" ? null : "not a string");
var num = t("a number", (v) => typeof v === "number" && Number.isFinite(v) ? null : "not a number");
var bool = t("true or false", (v) => typeof v === "boolean" ? null : "not true or false");
var any = t("any JSON value", () => null);
var nullable = (p) => ({
  ...p,
  name: `${p.name} or null`,
  nullable: true,
  check: (v) => v === null ? null : p.check(v)
});
var fixed = (p) => ({ ...p, fixed: true });
var badge = nullable(t(
  "a number or a short string",
  (v) => typeof v === "number" && Number.isFinite(v) || typeof v === "string" && v.length <= 8 ? null : "not a number, a string of at most 8 characters, or null"
));
var asset = t(
  "a path in the app's tree",
  (v) => typeof v === "string" && v !== "" && !v.startsWith("/") && !v.split("/").includes("..") ? null : "not a relative path in the app's tree"
);
var route = t(
  "a route starting with /",
  (v) => typeof v === "string" && v.startsWith("/") && v.length <= 1e3 && !/\s/.test(v) ? null : "not a route starting with /"
);
var opacity = t(
  "a number from 0.1 to 1",
  (v) => typeof v === "number" && v >= 0.1 && v <= 1 ? null : "not a number from 0.1 to 1"
);
var size = t(
  "[width, height] in pixels",
  (v) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n >= 100 && n <= 1e4) ? null : "not two numbers from 100 to 10000"
);
var POSITIONS = ["center", "center-top", "top-left", "top-right", "bottom-left", "bottom-right", "cursor"];
var position = t(
  `one of ${POSITIONS.join(", ")}, or [x, y]`,
  (v) => typeof v === "string" && POSITIONS.includes(v) || Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? null : `not one of ${POSITIONS.join(", ")}, or [x, y]`
);
var strings = t(
  "a list of strings",
  (v) => Array.isArray(v) && v.every((s) => typeof s === "string") ? null : "not a list of strings"
);
function oneOf(...values) {
  return t(
    `one of ${values.join(", ")}`,
    (v) => typeof v === "string" && values.includes(v) ? null : `not one of ${values.join(", ")}`
  );
}
function listOf(...values) {
  return t(
    `a list of ${values.join(", ")}`,
    (v) => Array.isArray(v) && v.every((s) => values.includes(s)) ? null : `not a list of ${values.join(", ")}`
  );
}
var MODIFIERS = {
  command: "Command",
  cmd: "Command",
  control: "Control",
  ctrl: "Control",
  commandorcontrol: "CommandOrControl",
  cmdorctrl: "CommandOrControl",
  alt: "Alt",
  option: "Alt",
  altgr: "AltGr",
  shift: "Shift",
  super: "Super",
  meta: "Super"
};
var NAMED_KEYS = [
  "Plus",
  "Space",
  "Tab",
  "Capslock",
  "Numlock",
  "Scrolllock",
  "Backspace",
  "Delete",
  "Insert",
  "Return",
  "Enter",
  "Up",
  "Down",
  "Left",
  "Right",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Escape",
  "Esc",
  "VolumeUp",
  "VolumeDown",
  "VolumeMute",
  "MediaNextTrack",
  "MediaPreviousTrack",
  "MediaStop",
  "MediaPlayPause",
  "PrintScreen"
];
function normalizeAccel(a) {
  const parts = a.split("+");
  if (a.endsWith("++")) parts.splice(parts.length - 2, 2, "+");
  const key = parts.pop() ?? "";
  const mods = parts.map((p) => {
    const m = MODIFIERS[p.toLowerCase()];
    if (!m) throw new Error(`'${p}' is not a modifier (Command, Control, CommandOrControl, Alt, Shift, Super)`);
    return m;
  });
  let k;
  if (/^[A-Za-z0-9]$/.test(key)) k = key.toUpperCase();
  else if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(key)) k = key.toUpperCase();
  else if (/^[)!@#$%^&*(:;+=<,_\-.>?/~`{\][|\\}"']$/.test(key)) k = key;
  else {
    const named = NAMED_KEYS.find((n) => n.toLowerCase() === key.toLowerCase());
    if (!named) throw new Error(`'${key}' is not a key`);
    k = named === "Esc" ? "Escape" : named === "Enter" ? "Return" : named;
  }
  const order = ["CommandOrControl", "Command", "Control", "Alt", "AltGr", "Shift", "Super"];
  const uniq = [...new Set(mods)].sort((x, y) => order.indexOf(x) - order.indexOf(y));
  return [...uniq, k].join("+");
}
var accel = t("an accelerator such as CmdOrCtrl+Shift+N", (v) => {
  if (typeof v !== "string" || v === "") return "not an accelerator";
  try {
    normalizeAccel(v);
    return null;
  } catch (e) {
    return e.message;
  }
});
var RESERVED = [
  "Command+Q",
  "CommandOrControl+Q",
  "Command+Tab",
  "Command+Space",
  "Alt+Tab",
  "Control+Alt+Delete",
  "Command+Alt+Escape",
  "Command+Shift+3",
  "Command+Shift+4"
].map((a) => normalizeAccel(a));
function reserved(a) {
  try {
    return RESERVED.includes(normalizeAccel(a));
  } catch {
    return false;
  }
}
function parseDuration(d) {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(d);
  if (!m) throw new Error(`'${d}' is not a duration (500ms, 15s, 10m, 1h, 1d)`);
  const n = Number(m[1]) * { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2]];
  if (n < 1e3) throw new Error(`'${d}' is shorter than one second`);
  return n;
}
var duration = t("a duration such as 15s, 10m or 1h", (v) => {
  if (typeof v !== "string") return "not a duration";
  try {
    parseDuration(v);
    return null;
  } catch (e) {
    return e.message;
  }
});
var FILE_TYPES = ["md", "txt", "json", "csv", "pdf", "png", "jpg", "eml", "ics"];
var FEATURES = ["tray", "menu", "windows", "shortcuts", "notifications", "files", "drop", "dock", "timers", "widgets"];
var KINDS = {
  widget: {
    feature: "widgets",
    props: {
      title: fixed(str),
      heading: fixed(str),
      list: fixed(strings),
      label: fixed(str),
      route: fixed(route),
      metric: fixed(t("a number or string", (v) => typeof v === "string" ? null : num.check(v))),
      families: fixed(listOf("small", "medium"))
    },
    events: [],
    required: ["title"]
  },
  tray: {
    feature: "tray",
    props: { icon: asset, tooltip: nullable(str), label: nullable(str), badge, status: nullable(oneOf("idle", "busy", "error", "attention")), visible: bool },
    events: ["click"],
    required: ["icon"]
  },
  menu: { props: { label: str, visible: bool }, events: ["open"] },
  item: {
    props: { label: str, accel, enabled: bool, checked: bool, visible: bool, ref: str },
    events: ["click"],
    required: ["label"]
  },
  separator: { props: {}, events: [] },
  menubar: { feature: "menu", props: {}, events: [] },
  window: {
    feature: "windows",
    props: {
      page: fixed(route),
      title: str,
      size,
      position,
      opacity,
      onTop: bool,
      frame: bool,
      resizable: bool,
      hideOn: listOf("blur", "escape"),
      remember: listOf("bounds")
    },
    events: ["open", "closed", "focus", "blur", "message"],
    instanceProps: ["page", "title"],
    required: ["page"]
  },
  shortcut: {
    feature: "shortcuts",
    props: { accel: fixed(accel), global: bool, fallback: accel },
    events: ["press", "conflict"],
    required: ["accel"]
  },
  drop: {
    feature: "drop",
    props: { targets: fixed(strings), accept: any, highlight: str },
    events: ["drop", "reject"],
    required: ["targets"]
  },
  files: { feature: "files", props: { ext: fixed(strings), role: oneOf("editor", "viewer") }, events: ["open"], required: ["ext"] },
  dock: { feature: "dock", props: { badge }, events: [] },
  timer: { feature: "timers", props: { interval: duration }, events: ["tick"], required: ["interval"] },
  state: { props: { initial: any }, events: [] },
  local: { props: { initial: any }, events: [] },
  "param.slider": { props: { label: str, min: num, max: num, step: num, default: num }, events: [] },
  "param.toggle": { props: { label: str, default: bool }, events: [] },
  "param.choice": { props: { label: str, options: any, default: str }, events: [] },
  "param.text": { props: { label: str, default: str, pattern: str }, events: [] },
  "param.color": { props: { label: str, default: str }, events: [] },
  "param.shortcut": { props: { label: str, default: accel }, events: [] }
};
var RENDERED = ["tray", "menu", "item", "separator", "menubar", "window", "shortcut", "drop", "files", "dock", "widget"];
function propWhy(kind, prop, v) {
  const type = KINDS[kind]?.props[prop];
  if (!type) return `not a prop of ${kind}`;
  return type.check(v);
}
function checkProp(kind, prop, v, live = false) {
  const type = KINDS[kind]?.props[prop];
  if (!type) return `${kind} has no prop '${prop}'`;
  if (live && type.fixed) return `${kind}.${prop} is set by the plan only`;
  const why = type.check(v);
  return why ? `${kind}.${prop}: ${JSON.stringify(v)} is ${why}` : null;
}

// src/builder.ts
function newCtx(build, features) {
  return {
    phase: "build",
    build,
    features,
    nodes: [],
    byId: /* @__PURE__ */ new Map(),
    lambdas: /* @__PURE__ */ new Map(),
    fns: /* @__PURE__ */ new Map(),
    signals: /* @__PURE__ */ new Map(),
    sigSrc: /* @__PURE__ */ new Map(),
    effects: [],
    fragments: /* @__PURE__ */ new Map(),
    active: [],
    diagnostics: [],
    counters: {}
  };
}
function next(ctx, what) {
  ctx.counters[what] = (ctx.counters[what] ?? 0) + 1;
  return ctx.counters[what];
}
function lambda(ctx, fn, use, at, what = "this") {
  if (typeof fn !== "function") {
    throw new DesktopError("invalid_argument", `${what} needs a function, not ${describe(fn)}`, { at });
  }
  const id = ctx.dynamicPrefix ? `\u03BB${ctx.dynamicPrefix}${next(ctx, "d\u03BB")}` : `\u03BB${next(ctx, "\u03BB")}`;
  ctx.lambdas.set(id, { phase: "runtime", use, src: at });
  ctx.fns.set(id, fn);
  return id;
}
function assertBuilding(ctx, what, at) {
  if (ctx.phase === "build" || ctx.phase === "dynamic") return;
  throw new DesktopError("plan_built", `${what}: the plan is already built`, {
    at,
    hint: "builder methods work inside desktop.js's default export; in a dynamic submenu, use the menu it is given: dynamic(async (rt, menu) => menu.item(\u2026))"
  });
}
var SIGNAL = /* @__PURE__ */ Symbol("slop.signal");
function isSignal(v) {
  return typeof v === "object" && v !== null && v[SIGNAL] !== void 0;
}
function sigCore(v) {
  return v[SIGNAL];
}
function refId(r) {
  if ("$state" in r) return `state:${r.$state}`;
  if ("$local" in r) return `local:${r.$local}`;
  if ("$param" in r) return `param:${r.$param}`;
  if ("$sig" in r) return r.$sig;
  return "";
}
function signal(core) {
  const ctx = core.ctx;
  const methods = {
    get: () => {
      if (ctx.phase === "build" || ctx.phase === "done" || !ctx.engine) {
        throw new DesktopError("signal_read_at_build", `${core.name} is read at build time`, {
          at: where(),
          hint: "a signal has a value only at runtime: use .map(fn), d.derive or d.runtime"
        });
      }
      return ctx.engine.get(core.ref);
    },
    set: (v) => {
      if (!core.settable) {
        throw new DesktopError("not_settable", `${core.name} is computed and cannot be set`, { at: where() });
      }
      if (ctx.phase === "build" || ctx.phase === "done" || !ctx.engine) {
        throw new DesktopError("signal_set_at_build", `${core.name} is set at build time`, {
          at: where(),
          hint: "set signals in handlers (.on) or effects; at build time give d.state/d.local an initial value"
        });
      }
      ctx.engine.set(core.ref, v);
    },
    map: (fn) => derived(ctx, { $map: { of: core.ref, fn: lambda(ctx, fn, "map", where(), `${core.name}.map`) } }, `${core.name}.map(\u2026)`),
    when: (pred) => {
      if (typeof pred !== "function") throw new DesktopError("invalid_argument", "when() needs a function", { at: where() });
      const fn = (v) => Boolean(pred(v));
      return derived(ctx, { $map: { of: core.ref, fn: lambda(ctx, fn, "map", where()) } }, `${core.name}.when(\u2026)`);
    }
  };
  return new Proxy(core, {
    get(c, k) {
      if (k === SIGNAL) return c;
      if (k === Symbol.toPrimitive || k === "valueOf" || k === "toString") {
        return () => {
          throw new DesktopError("signal_as_value", `${c.name} is a signal, not a value`, {
            at: where(),
            hint: "use .map((v) => \u2026) to compute with it, or .get() inside a runtime lambda"
          });
        };
      }
      if (k === "$ref") return c.ref;
      if (k === "then" || typeof k === "symbol") return void 0;
      if (typeof k === "string" && k in methods) return methods[k];
      throw unknownName(c.name.split(" ")[0] === "param" ? "a param signal" : "a signal", String(k), Object.keys(methods), where());
    },
    set() {
      throw new DesktopError("signal_assign", `${core.name} cannot be assigned; use .set(v) at runtime`, { at: where() });
    }
  });
}
function derived(ctx, def, name) {
  const id = `sig:${next(ctx, "sig")}`;
  ctx.signals.set(id, def);
  ctx.sigSrc.set(id, where());
  return signal({ ref: { $sig: id }, name: `signal ${name}`, settable: false, ctx });
}
function value(ctx, rec, prop, v, at) {
  const spec = KINDS[rec.kind];
  const type = spec.props[prop];
  if (!type) throw new DesktopError("unknown_prop", `${rec.kind} has no prop '${prop}'`, { at });
  if (isSignal(v)) return sigCore(v).ref;
  if (typeof v === "function") {
    if (spec.instanceProps?.includes(prop)) {
      return { $instance: lambda(ctx, v, "instance", at) };
    }
    const out = v(ctx.build);
    if (out && typeof out.then === "function") {
      throw new DesktopError("async_build_lambda", `${prop}(\u03BB) ran at build time and returned a Promise`, {
        at,
        hint: "build-time lambdas are synchronous; for a value computed at runtime use d.runtime(async (rt) => \u2026)"
      });
    }
    return value(ctx, rec, prop, out, at);
  }
  const why = type.check(v);
  if (why) {
    throw new DesktopError("invalid_value", `${rec.kind}.${prop}: ${describe(v)} is ${why}`, {
      at,
      hint: `${prop} takes ${type.name}, a signal, or a function`
    });
  }
  return v;
}
var FORWARD = /* @__PURE__ */ new Set(["item", "separator", "submenu", "radio", "dynamic"]);
function methodsFor(ctx, rec) {
  const out = rec.kind === "root" ? { ...CORE.root } : { ...COMMON, ...CORE[rec.kind] };
  for (const f of [...ctx.active, ...rec.local]) {
    if (!f.appliesTo.includes(rec.kind)) continue;
    for (const [name, fn] of Object.entries(f.methods)) {
      out[name] = (r, c, at, ...args) => {
        const prev = c.current;
        c.current = f.name;
        if (!r.fragments.includes(f.name)) r.fragments.push(f.name);
        try {
          const res = fn(wrap(r, c), ...args);
          return res === void 0 ? wrap(r, c) : res;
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
function wrap(rec, ctx, cache = true) {
  if (cache && rec.proxy) return rec.proxy;
  const what = rec.kind === "root" ? "d" : rec.kind === "params" ? "p" : `${rec.kind} '${rec.id}'`;
  const proxy = new Proxy(rec, {
    get(r, name) {
      if (name === Symbol.toPrimitive) {
        return () => {
          throw new DesktopError("builder_as_value", `${what} is a builder, not a value`, { at: where() });
        };
      }
      if (typeof name === "symbol" || name === "then") return void 0;
      if (name === "$id") return r.id;
      if (name === "$kind") return r.kind;
      if (name === "toJSON") return () => ({ id: r.id, kind: r.kind });
      if (name === "build" && r.kind === "root") return ctx.build;
      if (name === "files" && r.kind === "root") return filesBuilder(ctx);
      const ms = methodsFor(ctx, r);
      const m = ms[name];
      if (m) {
        return (...args) => {
          const at = where();
          if (name !== "attr") assertBuilding(ctx, `${what}.${name}()`, at);
          return m(r, ctx, at, ...args);
        };
      }
      if (FORWARD.has(name)) {
        for (let p = r.parent; p; p = p.parent) {
          const pm = methodsFor(ctx, p)[name];
          if (pm) {
            return (...args) => {
              const at = where();
              assertBuilding(ctx, `${what}.${name}()`, at);
              return pm(p, ctx, at, ...args);
            };
          }
        }
      }
      throw unknownName(r.kind === "root" ? "d" : r.kind === "params" ? "p" : r.kind, name, Object.keys(ms), where());
    },
    set(r, name) {
      throw new DesktopError("builder_assign", `${what} cannot be assigned (.${String(name)} = \u2026); call a method instead`, {
        at: where()
      });
    }
  });
  if (cache) rec.proxy = proxy;
  return proxy;
}
function create(ctx, kind, id, at, parent) {
  const existing = ctx.byId.get(id);
  if (existing && !existing.dynamic) {
    throw new DesktopError("duplicate_id", `two ${kind}s named '${id.split(":").slice(1).join(":") || id}'`, {
      at,
      hint: `the first is at ${existing.src ?? "an unknown place"}`
    });
  }
  const rec = { id, kind, props: {}, on: {}, wraps: {}, children: [], parent, src: at, attrs: {}, fragments: [], local: [] };
  if (ctx.current) rec.fragments.push(ctx.current);
  if (ctx.phase === "dynamic") {
    rec.dynamic = true;
    ctx.dynamicOut?.push(rec);
  } else {
    ctx.nodes.push(rec);
  }
  ctx.byId.set(id, rec);
  if (parent) parent.children.push(rec);
  return rec;
}
function setter(prop) {
  return (r, c, at, v) => {
    r.props[prop] = value(c, r, prop, v, at);
    if (c.current && !r.fragments.includes(c.current)) r.fragments.push(c.current);
    return wrap(r, c);
  };
}
function buildChild(ctx, fn, child, at, what) {
  if (typeof fn !== "function") {
    throw new DesktopError("invalid_argument", `${what} needs a function that builds it, not ${describe(fn)}`, { at });
  }
  const out = fn(wrap(child, ctx));
  if (out && typeof out.then === "function") {
    throw new DesktopError("async_build_lambda", `${what}(\u03BB) ran at build time and returned a Promise`, {
      at,
      hint: "build the structure synchronously; for items that change at runtime use submenu.dynamic(async (rt) => \u2026)"
    });
  }
}
var COMMON = {
  on(r, c, at, event, fn) {
    const events = KINDS[r.kind]?.events ?? [];
    if (typeof event !== "string" || !events.includes(event)) {
      throw unknownName(r.kind, String(event), events, at, "event");
    }
    (r.on[event] ??= []).push(lambda(c, fn, "handler", at, `.on('${event}')`));
    return wrap(r, c);
  },
  use(r, c, at, f) {
    r.local.push(fragmentOf(c, f, at));
    return wrap(r, c);
  },
  attr(r, c, at, name) {
    for (const f of [...c.active, ...r.local]) {
      if (f.appliesTo.includes(r.kind) && typeof name === "string" && name in f.attrs) {
        return name in r.attrs ? r.attrs[name] : f.attrs[name].default;
      }
    }
    throw new DesktopError("unknown_attr", `${r.kind} has no attribute '${String(name)}'`, { at });
  },
  wrap(r, c, at, event, mw) {
    const events = KINDS[r.kind]?.events ?? [];
    if (typeof event !== "string" || !events.includes(event)) throw unknownName(r.kind, String(event), events, at, "event");
    (r.wraps[event] ??= []).push(lambda(c, mw, "wrap", at, `.wrap('${event}')`));
    return wrap(r, c);
  }
};
function menuChildIndex(r) {
  return r.children.length;
}
var menuMethods = {
  label: setter("label"),
  visible: setter("visible"),
  item(r, c, at, label) {
    const it = create(c, "item", `${r.id}/${menuChildIndex(r)}`, at, r);
    it.props.label = value(c, it, "label", label, at);
    return wrap(it, c);
  },
  separator(r, c, at) {
    return wrap(create(c, "separator", `${r.id}/${menuChildIndex(r)}`, at, r), c);
  },
  submenu(r, c, at, label, fn) {
    const sm = create(c, "menu", `${r.id}/${menuChildIndex(r)}`, at, r);
    sm.props.label = value(c, sm, "label", label, at);
    buildChild(c, fn, sm, at, "submenu");
    return wrap(r, c);
  },
  radio(r, c, at, sig, options) {
    if (!isSignal(sig) || !sigCore(sig).settable) {
      throw new DesktopError("invalid_argument", "radio(signal, options) needs a parameter, d.state or d.local signal", { at });
    }
    const opts = Array.isArray(options) ? options.map((o) => [String(o), String(o)]) : options && typeof options === "object" ? Object.entries(options).map(([k, v]) => [k, String(v)]) : [];
    if (opts.length === 0) throw new DesktopError("invalid_argument", "radio needs options: a list, or {value: label}", { at });
    for (const [key, label] of opts) {
      const it = create(c, "item", `${r.id}/${menuChildIndex(r)}`, at, r);
      it.props.label = label;
      it.props.checked = sigCore(sig.map((v) => v === key)).ref;
      (it.on.click ??= []).push(lambda(c, () => sig.set(key), "handler", at));
    }
    return wrap(r, c);
  },
  dynamic(r, c, at, fn) {
    r.props.dynamic = { $dynamic: lambda(c, fn, "dynamic", at, "dynamic") };
    return wrap(r, c);
  }
};
var CORE = {
  root: {
    widget(_r, c, at, id) {
      return wrap(create(c, "widget", `widget:${ident(id, "widget", at)}`, at), c);
    },
    tray(_r, c, at, id) {
      return wrap(create(c, "tray", `tray:${ident(id, "tray", at)}`, at), c);
    },
    menuBar(_r, c, at, fn) {
      const mb = create(c, "menubar", "menubar", at);
      buildChild(c, fn, mb, at, "menuBar");
      return wrap(mb, c);
    },
    window(_r, c, at, id) {
      return wrap(create(c, "window", `window:${ident(id, "window", at)}`, at), c);
    },
    shortcut(_r, c, at, a, opts) {
      let id;
      if (opts?.id) id = ident(opts.id, "shortcut", at);
      else if (isSignal(a)) id = refId(sigCore(a).ref).replace(":", "-");
      else if (typeof a === "string") id = a;
      else throw new DesktopError("invalid_argument", `shortcut(accel) needs an accelerator or a p.shortcut signal, not ${describe(a)}`, { at });
      const s = create(c, "shortcut", `shortcut:${id}`, at);
      s.props.accel = value(c, s, "accel", a, at);
      s.props.global = false;
      return wrap(s, c);
    },
    drop(_r, c, at, id) {
      return wrap(create(c, "drop", `drop:${ident(id, "drop", at)}`, at), c);
    },
    dock(_r, c, at) {
      return wrap(create(c, "dock", "dock", at), c);
    },
    every(_r, c, at, interval) {
      const tm = create(c, "timer", `timer:${next(c, "timer")}`, at);
      tm.props.interval = value(c, tm, "interval", interval, at);
      return wrap(tm, c);
    },
    state(_r, c, at, name, initial) {
      const n = ident(name, "state", at);
      const s = create(c, "state", `state:${n}`, at);
      s.props.initial = initial === void 0 ? null : initial;
      return signal({ ref: { $state: n }, name: `state '${n}'`, settable: true, ctx: c });
    },
    local(_r, c, at, name, initial) {
      const n = ident(name, "local", at);
      const s = create(c, "local", `local:${n}`, at);
      s.props.initial = initial === void 0 ? null : initial;
      return signal({ ref: { $local: n }, name: `local '${n}'`, settable: true, ctx: c });
    },
    derive(_r, c, at, of, fn) {
      if (!Array.isArray(of) || of.length === 0 || !of.every(isSignal)) {
        throw new DesktopError("invalid_argument", "derive([signals\u2026], fn) needs a list of signals", { at });
      }
      return derived(c, { $derive: { of: of.map((s) => sigCore(s).ref), fn: lambda(c, fn, "derive", at) } }, "derive(\u2026)");
    },
    runtime(_r, c, at, fn, opts) {
      const def = { $runtime: { fn: lambda(c, fn, "runtime", at, "d.runtime") } };
      if (opts?.every !== void 0) {
        const every = isSignal(opts.every) ? void 0 : opts.every;
        if (typeof every !== "string") throw new DesktopError("invalid_argument", 'd.runtime(fn, {every}) takes a duration such as "30s"', { at });
        try {
          parseDuration(every);
        } catch (e) {
          throw new DesktopError("invalid_argument", `d.runtime every: ${e.message}`, { at });
        }
        def.$runtime.every = every;
      }
      return derived(c, def, "runtime(\u2026)");
    },
    effect(_r, c, at, of, fn) {
      if (!Array.isArray(of) || of.length === 0 || !of.every(isSignal)) {
        throw new DesktopError("invalid_argument", "effect([signals\u2026], fn) needs a list of signals", { at });
      }
      c.effects.push({ of: of.map((s) => sigCore(s).ref), fn: lambda(c, fn, "effect", at) });
      return void 0;
    },
    fragment(_r, c, at, name, spec) {
      return defineFragment(c, name, spec, at);
    },
    use(r, c, at, f) {
      const frag = fragmentOf(c, f, at);
      for (const other of c.active) {
        for (const k of frag.appliesTo) {
          if (!other.appliesTo.includes(k)) continue;
          for (const m of Object.keys(frag.methods)) {
            if (m in other.methods) {
              throw new DesktopError("fragment_conflict", `fragments '${other.name}' and '${frag.name}' both define ${k}.${m}()`, { at });
            }
          }
        }
      }
      if (!c.active.includes(frag)) c.active.push(frag);
      return wrap(r, c);
    },
    extend(r, c, at, kind, spec) {
      const f = defineFragment(c, `extend:${String(kind)}:${next(c, "extend")}`, { ...spec, appliesTo: [kind] }, at);
      c.active.push(f);
      return wrap(r, c);
    }
  },
  params: {},
  widget: {
    title: setter("title"),
    heading: setter("heading"),
    metric: setter("metric"),
    list: setter("list"),
    families(r, c, at, ...names) {
      if (!names.length) throw new DesktopError("invalid_argument", "widget.families needs a size", { at });
      return setter("families")(r, c, at, names);
    },
    content(r, c, at, fn) {
      buildChild(c, fn, r, at, "widget.content");
      return wrap(r, c);
    },
    link(r, c, at, label, route2) {
      r.props.label = value(c, r, "label", label, at);
      return setter("route")(r, c, at, route2);
    }
  },
  tray: {
    icon: setter("icon"),
    tooltip: setter("tooltip"),
    label: setter("label"),
    badge: setter("badge"),
    status: setter("status"),
    visible: setter("visible"),
    menu(r, c, at, fn) {
      if (r.children.some((ch) => ch.kind === "menu")) throw new DesktopError("duplicate_menu", `${r.id} already has a menu`, { at });
      const m = create(c, "menu", `${r.id}/menu`, at, r);
      buildChild(c, fn, m, at, "menu");
      return wrap(r, c);
    }
  },
  menu: menuMethods,
  item: {
    label: setter("label"),
    accel: setter("accel"),
    enabled: setter("enabled"),
    checked: setter("checked"),
    visible: setter("visible"),
    id(r, c, at, ref) {
      r.props.ref = value(c, r, "ref", ref, at);
      return wrap(r, c);
    }
  },
  separator: {},
  menubar: {
    menu(r, c, at, label, fn) {
      const m = create(c, "menu", `menubar/${r.children.length}`, at, r);
      m.props.label = value(c, m, "label", label, at);
      buildChild(c, fn, m, at, "menuBar.menu");
      return wrap(r, c);
    }
  },
  window: {
    page: setter("page"),
    title: setter("title"),
    position: setter("position"),
    opacity: setter("opacity"),
    remember(r, c, at, ...what) {
      r.props.remember = value(c, r, "remember", what, at);
      return wrap(r, c);
    },
    hideOn(r, c, at, ...events) {
      r.props.hideOn = value(c, r, "hideOn", events, at);
      return wrap(r, c);
    },
    size(r, c, at, w, h) {
      r.props.size = isSignal(w) ? sigCore(w).ref : value(c, r, "size", [w, h], at);
      return wrap(r, c);
    },
    alwaysOnTop(r, c, at, v = true) {
      r.props.onTop = value(c, r, "onTop", v, at);
      return wrap(r, c);
    },
    frameless(r, c) {
      r.props.frame = false;
      return wrap(r, c);
    },
    resizable(r, c, at, v = true) {
      r.props.resizable = value(c, r, "resizable", v, at);
      return wrap(r, c);
    },
    singleInstance(r, c) {
      return wrap(r, c);
    }
  },
  shortcut: {
    global(r, c, at, v = true) {
      r.props.global = value(c, r, "global", v, at);
      return wrap(r, c);
    },
    fallback: setter("fallback"),
    onConflict(r, c, at, fn) {
      return COMMON.on(r, c, at, "conflict", fn);
    }
  },
  drop: {
    targets(r, c, at, ...ts) {
      r.props.targets = value(c, r, "targets", ts, at);
      return wrap(r, c);
    },
    accept(r, c, at, spec) {
      if (!spec || typeof spec !== "object") throw new DesktopError("invalid_argument", "accept({types, maxFiles, maxBytes}) takes an object", { at });
      const s = spec;
      if (s.types !== void 0 && (!Array.isArray(s.types) || !s.types.every((x) => typeof x === "string"))) {
        throw new DesktopError("invalid_argument", 'accept.types is a list of MIME types such as "text/*"', { at });
      }
      r.props.accept = value(c, r, "accept", { types: s.types ?? ["*/*"], maxFiles: s.maxFiles ?? 20, maxBytes: s.maxBytes ?? 5e7 }, at);
      return wrap(r, c);
    },
    highlight: setter("highlight")
  },
  files: {},
  dock: { badge: setter("badge") },
  timer: {}
};
function ident(v, what, at) {
  if (typeof v !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(v)) {
    throw new DesktopError("invalid_id", `${what}(id): ${describe(v)} is not an id (a letter, then letters, digits, _ . -; at most 64)`, { at });
  }
  return v;
}
function filesBuilder(ctx) {
  return new Proxy(
    {},
    {
      get(_t, name) {
        if (typeof name === "symbol" || name === "then") return void 0;
        if (name !== "associate") throw unknownName("d.files", String(name), ["associate"], where());
        return (spec) => {
          const at = where();
          assertBuilding(ctx, "d.files.associate()", at);
          const s = spec;
          const ext = Array.isArray(s?.ext) ? s.ext : typeof s?.ext === "string" ? [s.ext] : null;
          if (!ext || ext.length === 0 || !ext.every((e) => typeof e === "string" && /^[a-z0-9]{1,10}$/.test(e))) {
            throw new DesktopError("invalid_argument", 'files.associate({ext}) needs extensions such as ["md"] (lower case, no dot)', { at });
          }
          const unknown = ext.filter((e) => !FILE_TYPES.includes(e));
          if (unknown.length) {
            ctx.diagnostics.push(`files.associate: Slop Desktop does not open ${unknown.map((e) => "." + e).join(", ")} files; it opens ${FILE_TYPES.join(", ")} (at ${at})`);
          }
          const rec = create(ctx, "files", `files:${ext.join(",")}`, at);
          rec.props.ext = ext;
          rec.props.role = value(ctx, rec, "role", s.role ?? "editor", at);
          return wrap(rec, ctx);
        };
      }
    }
  );
}
function defineFragment(c, name, spec, at) {
  if (typeof name !== "string" || name === "") throw new DesktopError("invalid_argument", "fragment(name, spec) needs a name", { at });
  const s = spec ?? {};
  const kinds = Array.isArray(s.appliesTo) ? s.appliesTo : [];
  for (const k of kinds) {
    if (typeof k !== "string" || !KINDS[k] || !RENDERED.includes(k)) {
      throw unknownName("a fragment's appliesTo", String(k), RENDERED, at, "kind");
    }
  }
  if (kinds.length === 0) throw new DesktopError("invalid_argument", `fragment '${name}' needs appliesTo: [kinds]`, { at });
  const methods = s.methods ?? {};
  const attrs = s.attrs ?? {};
  for (const [m, fn] of Object.entries(methods)) {
    if (typeof fn !== "function") throw new DesktopError("invalid_argument", `fragment '${name}': ${m} is not a function`, { at });
    for (const k of kinds) {
      if (m in (CORE[k] ?? {}) || m in COMMON) {
        throw new DesktopError("fragment_conflict", `fragment '${name}' redefines ${k}.${m}(), a core method`, { at });
      }
    }
  }
  const f = { name, appliesTo: kinds, attrs, methods };
  c.fragments.set(name, f);
  return f;
}
function fragmentOf(c, f, at) {
  if (typeof f === "function") return fragmentOf(c, f(wrap(rootRec(c), c)), at);
  if (f && typeof f === "object" && "methods" in f && "appliesTo" in f && "name" in f) return f;
  throw new DesktopError("invalid_argument", `use() takes a fragment (d.fragment(\u2026)) or a function returning one, not ${describe(f)}`, { at });
}
var rootRecs = /* @__PURE__ */ new WeakMap();
function rootRec(c) {
  let r = rootRecs.get(c);
  if (!r) {
    r = { id: "d", kind: "root", props: {}, on: {}, wraps: {}, children: [], attrs: {}, fragments: [], local: [] };
    rootRecs.set(c, r);
  }
  return r;
}
function paramsProxy(c) {
  const make = (kind, check) => (id, opts = {}) => {
    const at = where();
    assertBuilding(c, `p.${kind}()`, at);
    const n = ident(id, `p.${kind}`, at);
    const props = check(opts ?? {}, at);
    const rec = create(c, `param.${kind}`, `param:${n}`, at);
    rec.props = { label: typeof opts?.label === "string" ? opts.label : n, ...props };
    return signal({ ref: { $param: n }, name: `param '${n}'`, settable: true, ctx: c });
  };
  const methods = {
    slider: make("slider", (o, at) => {
      const min = o.min ?? 0, max = o.max ?? 1, step = o.step ?? (max - min) / 100, def = o.default ?? min;
      if (![min, max, step, def].every((x) => typeof x === "number" && Number.isFinite(x)) || !(min < max) || !(step > 0) || def < min || def > max) {
        throw new DesktopError("invalid_param", "p.slider needs min < max, step > 0 and min \u2264 default \u2264 max", { at });
      }
      return { min, max, step, default: def };
    }),
    toggle: make("toggle", (o) => ({ default: Boolean(o.default) })),
    choice: make("choice", (o, at) => {
      const options = Array.isArray(o.options) ? o.options.map((x) => typeof x === "string" ? { value: x, label: x } : { value: String(x?.value), label: String(x?.label ?? x?.value) }) : [];
      if (options.length === 0) throw new DesktopError("invalid_param", 'p.choice needs options: ["a", "b"] or [{value, label}]', { at });
      const def = o.default ?? options[0].value;
      if (!options.some((x) => x.value === def)) throw new DesktopError("invalid_param", `p.choice default ${describe(def)} is not one of the options`, { at });
      return { options, default: def };
    }),
    text: make("text", (o, at) => {
      if (o.pattern !== void 0) {
        try {
          new RegExp(o.pattern);
        } catch {
          throw new DesktopError("invalid_param", "p.text pattern is not a regular expression", { at });
        }
      }
      return { default: String(o.default ?? ""), ...o.pattern ? { pattern: o.pattern } : {} };
    }),
    color: make("color", (o, at) => {
      const def = o.default ?? "#000000";
      if (!/^#[0-9a-fA-F]{6}$/.test(def)) throw new DesktopError("invalid_param", "p.color default is #rrggbb", { at });
      return { default: def };
    }),
    shortcut: make("shortcut", (o, at) => {
      const def = o.default;
      if (typeof def !== "string") throw new DesktopError("invalid_param", "p.shortcut needs a default accelerator", { at });
      try {
        normalizeAccel(def);
      } catch (e) {
        throw new DesktopError("invalid_param", `p.shortcut default: ${e.message}`, { at });
      }
      return { default: def };
    })
  };
  return new Proxy(
    {},
    {
      get(_t, name) {
        if (typeof name === "symbol" || name === "then") return void 0;
        const m = methods[name];
        if (!m) throw unknownName("p", name, Object.keys(methods), where());
        return m;
      }
    }
  );
}
function globToRe(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
function buildContext(o) {
  const files = o.files ?? {};
  return Object.freeze({
    app: o.app ?? "app",
    snapshot: o.snapshot ?? 0,
    store: o.store ?? "store",
    platform: o.platform ?? "darwin",
    files(glob) {
      const re = globToRe(glob);
      return Object.keys(files).filter((p) => re.test(p)).sort().map((p) => ({ path: p, stem: p.split("/").pop().replace(/\.[^.]*$/, ""), text: () => files[p] }));
    },
    json(path) {
      if (!(path in files)) throw new DesktopError("not_found", `build.json: no file ${path} (is it in capabilities.desktop.include?)`, { at: where() });
      return JSON.parse(files[path]);
    }
  });
}
function nodeJSON(r) {
  const n = { id: r.id, kind: r.kind, props: r.props };
  if (Object.keys(r.on).length) n.on = r.on;
  if (Object.keys(r.wraps).length) n.wraps = r.wraps;
  if (r.children.length) n.children = r.children.map((c) => c.id);
  if (r.parent) n.parent = r.parent.id;
  if (r.src) n.src = r.src;
  if (Object.keys(r.attrs).length) n.attrs = r.attrs;
  if (r.fragments.length) n.fragments = r.fragments;
  return n;
}
function refsIn(v, out) {
  if (!v || typeof v !== "object") return;
  const id = refId(v);
  if (id) out.push(id);
}
function validate(ctx, opts) {
  const used = /* @__PURE__ */ new Set();
  for (const r of ctx.nodes) {
    const spec = KINDS[r.kind];
    if (spec.feature) used.add(spec.feature);
    if (r.kind === "shortcut" && r.props.global === true) used.add("shortcuts");
    for (const p of spec.required ?? []) {
      if (r.props[p] === void 0) {
        const how = {
          page: ".page('/route')",
          icon: ".icon('icons/tray.png')",
          label: ".label('\u2026')",
          accel: "an accelerator",
          targets: ".targets('tray', 'dock')",
          ext: "ext",
          interval: "an interval"
        };
        throw new DesktopError("missing_prop", `${r.kind} '${r.id}' has no ${p}; add ${how[p] ?? p}`, { at: r.src });
      }
    }
    if (r.kind === "shortcut" || r.kind === "item") {
      for (const p of ["accel", "fallback"]) {
        const a = r.props[p];
        if (typeof a === "string" && reserved(a)) {
          throw new DesktopError("reserved_shortcut", `shortcut ${a} is reserved by the system`, { at: r.src });
        }
      }
    }
    if (r.kind === "drop") {
      for (const t2 of r.props.targets ?? []) {
        const ok = t2 === "tray" || t2 === "dock" || t2.startsWith("tray:") && ctx.byId.get(t2)?.kind === "tray";
        if (!ok) {
          throw new DesktopError("invalid_target", `drop '${r.id}': target '${t2}' is not 'tray', 'tray:<id>' of a tray here, or 'dock'`, {
            at: r.src,
            hint: "drops on the app's own windows reach the page as DOM drag and drop events"
          });
        }
        if ((t2 === "tray" || t2.startsWith("tray:")) && (opts.platform ?? "darwin") !== "darwin") {
          ctx.diagnostics.push(`drop '${r.id}': tray drops exist on macOS only; the target ${t2} is skipped on ${opts.platform}`);
        }
      }
    }
  }
  const features = [...used].sort();
  if (ctx.features) {
    for (const f of features) {
      if (!ctx.features.includes(f)) {
        const node = ctx.nodes.find((n) => KINDS[n.kind].feature === f);
        throw new DesktopError("undeclared_feature", `${node?.kind ?? f} needs the feature "${f}" in capabilities.desktop.features`, {
          at: node?.src,
          hint: `app.json declares: ${ctx.features.length ? ctx.features.join(", ") : "none"}`
        });
      }
    }
  }
  return features;
}
function edgesOf(ctx) {
  const edges = [];
  for (const [id, def] of ctx.signals) {
    const deps = [];
    if (def.$map) refsIn(def.$map.of, deps);
    if (def.$derive) def.$derive.of.forEach((r) => refsIn(r, deps));
    for (const d of deps) edges.push([d, id]);
  }
  for (const r of ctx.nodes) {
    const deps = [];
    for (const v of Object.values(r.props)) refsIn(v, deps);
    for (const d of [...new Set(deps)]) edges.push([d, r.id]);
  }
  return edges;
}
function checkCycles(ctx, edges) {
  const out = /* @__PURE__ */ new Map();
  for (const [a, b] of edges) (out.get(a) ?? out.set(a, []).get(a)).push(b);
  const color = /* @__PURE__ */ new Map();
  const visit = (n, path) => {
    color.set(n, 1);
    for (const m of out.get(n) ?? []) {
      if (color.get(m) === 1) {
        throw new DesktopError("cycle", `derive cycle: ${[...path, n, m].join(" \u2192 ")}`, { at: ctx.sigSrc.get(m) });
      }
      if (!color.get(m)) visit(m, [...path, n]);
    }
    color.set(n, 2);
  };
  for (const n of out.keys()) if (!color.get(n)) visit(n, []);
}
function plan(entry, opts = {}) {
  if (typeof entry !== "function") {
    throw new DesktopError("invalid_entry", "desktop.js must export a function as default: export default (d, p) => { \u2026 }");
  }
  if (opts.features) {
    for (const f of opts.features) {
      if (!FEATURES.includes(f)) throw new DesktopError("unknown_feature", `capabilities.desktop.features: unknown "${f}"`, { hint: `features: ${FEATURES.join(", ")}` });
    }
  }
  const ctx = newCtx(buildContext(opts), opts.features ?? null);
  const d = wrap(rootRec(ctx), ctx);
  const p = paramsProxy(ctx);
  const out = entry(d, p);
  if (out && typeof out.then === "function") {
    throw new DesktopError("async_entry", "desktop.js's default export returned a Promise", {
      hint: "the export runs at build time and must be synchronous; use d.runtime(async (rt) => \u2026) for runtime work"
    });
  }
  ctx.phase = "done";
  const features = validate(ctx, opts);
  const edges = edgesOf(ctx);
  checkCycles(ctx, edges);
  const signals = {};
  for (const [id, def] of ctx.signals) signals[id] = { ...def, ...ctx.sigSrc.get(id) ? { src: ctx.sigSrc.get(id) } : {} };
  const lambdas = {};
  for (const [id, info] of ctx.lambdas) lambdas[id] = info;
  const ir = {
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
    diagnostics: ctx.diagnostics
  };
  return { ir, fns: ctx.fns, ctx };
}
async function runDynamic(ctx, menuId, rt) {
  const menu = ctx.byId.get(menuId);
  const ref = menu?.props.dynamic;
  if (!menu || !ref) throw new DesktopError("not_found", `${menuId} has no dynamic items`);
  const runs = ctx.dynamicRuns ??= /* @__PURE__ */ new Map();
  const run = (runs.get(menuId) ?? Promise.resolve()).then(() => runOnce(ctx, menu, ref, rt));
  runs.set(menuId, run.catch(() => void 0));
  return run;
}
async function runOnce(ctx, menu, ref, rt) {
  for (const ch of menu.children.filter((c) => c.dynamic)) {
    ctx.byId.delete(ch.id);
    for (const ids of Object.values(ch.on)) ids.forEach((l) => (ctx.fns.delete(l), ctx.lambdas.delete(l)));
  }
  menu.children = menu.children.filter((c) => !c.dynamic);
  const made = [];
  const scope = Object.create(ctx);
  scope.phase = "dynamic";
  scope.dynamicOut = made;
  scope.dynamicPrefix = `${menu.id}/`;
  scope.current = void 0;
  try {
    await ctx.fns.get(ref.$dynamic)(rt, wrap(menu, scope, false));
  } finally {
    scope.phase = "runtime";
  }
  return made.filter((r) => r.parent === menu || r.parent && made.includes(r.parent)).map(nodeJSON);
}

// src/engine.ts
var PROP = 1e9;
var EFFECT = 2e9;
function same(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
var Engine = class {
  plan;
  ctx;
  host;
  rt;
  values = /* @__PURE__ */ new Map();
  props = /* @__PURE__ */ new Map();
  deps = /* @__PURE__ */ new Map();
  rdeps = /* @__PURE__ */ new Map();
  rank = /* @__PURE__ */ new Map();
  pending = [];
  flushQueued = false;
  running = /* @__PURE__ */ new Map();
  tracker = null;
  handles = [];
  stopped = false;
  timers;
  constructor(plan2, host) {
    this.plan = plan2;
    this.ctx = plan2.ctx;
    this.host = host;
    this.timers = host.timers ?? {
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (h) => clearInterval(h)
    };
    this.rt = this.makeRt();
  }
  // --- SignalHost: what signals call at runtime -----------------------------
  get(ref) {
    const id = refId(ref);
    if (this.tracker) this.tracker.add(id);
    return this.values.get(id);
  }
  set(ref, v) {
    const id = refId(ref);
    if ("$param" in ref) {
      v = this.checkParam(ref.$param, v);
      this.host.saveParam?.(ref.$param, v);
    }
    if ("$state" in ref) {
      try {
        JSON.stringify(v);
      } catch {
        throw new DesktopError("invalid_value", `state '${ref.$state}' takes JSON values`);
      }
      const p = this.host.persistState?.(ref.$state, v);
      if (p && typeof p.catch === "function") {
        p.catch((e) => this.log("error", `saving state '${ref.$state}': ${e.message}`));
      }
    }
    this.setBase(id, v);
  }
  // --- starting and stopping ----------------------------------------------------
  /** start computes every value and returns the resolved props of every node. */
  start(init = {}) {
    const ctx = this.ctx;
    ctx.engine = this;
    ctx.phase = "runtime";
    for (const r of ctx.nodes) {
      if (r.kind === "state") {
        const name = r.id.slice("state:".length);
        this.values.set(r.id, init.state && name in init.state ? init.state[name] : r.props.initial);
      } else if (r.kind === "local") {
        this.values.set(r.id, r.props.initial);
      } else if (r.kind.startsWith("param.")) {
        const id = r.id.slice("param:".length);
        let v = init.params && id in init.params ? init.params[id] : r.props.default;
        try {
          v = this.checkParam(id, v);
        } catch {
          v = r.props.default;
        }
        this.values.set(r.id, v);
      }
      if (r.kind === "state" || r.kind === "local" || r.kind.startsWith("param.")) this.rank.set(r.id, 0);
    }
    let n = 1;
    for (const [id, def] of ctx.signals) {
      this.rank.set(id, n++);
      const inputs = [];
      if (def.$map) inputs.push(refId(def.$map.of));
      if (def.$derive) inputs.push(...def.$derive.of.map(refId));
      this.setDeps(id, new Set(inputs));
      this.values.set(id, this.compute(id));
      const every = def.$runtime?.every;
      if (every) this.handles.push(this.timers.setInterval(() => this.reeval(id), parseDuration(every)));
    }
    for (const r of ctx.nodes) {
      const resolved = {};
      for (const [prop, v] of Object.entries(r.props)) {
        const key = `${r.id}#${prop}`;
        const id = v && typeof v === "object" ? refId(v) : "";
        if (id) {
          this.rank.set(key, PROP);
          this.setDeps(key, /* @__PURE__ */ new Set([id]));
          resolved[prop] = this.values.get(id);
        } else {
          resolved[prop] = v;
        }
      }
      this.props.set(r.id, resolved);
      if (r.kind === "timer" && (r.on.tick?.length ?? 0) > 0) {
        this.handles.push(
          this.timers.setInterval(() => {
            this.dispatch(r.id, "tick", {}).catch((e) => this.log("error", `${r.id} tick: ${e.message}`));
          }, parseDuration(r.props.interval))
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
  stop() {
    this.stopped = true;
    for (const h of this.handles) this.timers.clearInterval(h);
    this.handles = [];
  }
  /** snapshot is the resolved props of every node now. */
  snapshot() {
    const out = {};
    for (const [id, p] of this.props) out[id] = { ...p };
    return out;
  }
  value(id) {
    return this.values.get(id);
  }
  // --- changes ------------------------------------------------------------------------
  /** setBase changes a base signal (state, local, param) from outside. */
  setBase(id, v) {
    if (same(this.values.get(id), v)) return;
    this.values.set(id, v);
    this.propagate([id]);
  }
  setDeps(key, inputs) {
    for (const old of this.deps.get(key) ?? []) this.rdeps.get(old)?.delete(key);
    this.deps.set(key, inputs);
    for (const i of inputs) (this.rdeps.get(i) ?? this.rdeps.set(i, /* @__PURE__ */ new Set()).get(i)).add(key);
  }
  propagate(changed) {
    const queue = /* @__PURE__ */ new Set();
    for (const c of changed) for (const d of this.rdeps.get(c) ?? []) queue.add(d);
    let steps = 0;
    while (queue.size > 0) {
      if (++steps > 1e4) {
        this.log("error", "signals did not settle after 10000 steps; a d.runtime reads a value it changes");
        break;
      }
      let key = "";
      let best = Infinity;
      for (const k of queue) {
        const r = this.rank.get(k) ?? PROP;
        if (r < best) {
          best = r;
          key = k;
        }
      }
      queue.delete(key);
      if (key.startsWith("effect:")) {
        this.runEffect(Number(key.slice("effect:".length)));
        continue;
      }
      if (key.includes("#")) {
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
  updateProp(key) {
    const i = key.indexOf("#");
    const node = key.slice(0, i);
    const prop = key.slice(i + 1);
    const rec = this.ctx.byId.get(node);
    const ref = rec?.props[prop];
    if (!rec || !ref) return;
    const v = this.values.get(refId(ref));
    const cur = this.props.get(node);
    if (same(cur[prop], v)) return;
    if (v !== void 0 && KINDS[rec.kind]?.props[prop]) {
      const why = propWhy(rec.kind, prop, v);
      if (why) {
        this.log("error", `${node}.${prop}: computed ${JSON.stringify(v)} is ${why} (kept ${JSON.stringify(cur[prop])})`);
        return;
      }
    }
    cur[prop] = v;
    this.pending.push({ node, prop, value: v });
  }
  compute(id) {
    const def = this.ctx.signals.get(id);
    if (!def) return this.values.get(id);
    try {
      if (def.$map) return this.plan.fns.get(def.$map.fn)(this.values.get(refId(def.$map.of)));
      if (def.$derive) return this.plan.fns.get(def.$derive.fn)(...def.$derive.of.map((r) => this.values.get(refId(r))));
      if (def.$runtime) return this.evalRuntime(id);
    } catch (e) {
      this.log("error", `${id} (${this.ctx.sigSrc.get(id) ?? "?"}): ${e.message}`);
      return this.values.get(id);
    }
    return void 0;
  }
  /** evalRuntime runs a d.runtime lambda, recording the signals it reads. An
   * async one keeps its old value until it settles; a change while it runs
   * makes it run once more afterwards. */
  evalRuntime(id) {
    const def = this.ctx.signals.get(id).$runtime;
    const run = this.running.get(id);
    if (run) {
      run.stale = true;
      return this.values.get(id);
    }
    const prev = this.tracker;
    this.tracker = /* @__PURE__ */ new Set();
    let out;
    try {
      out = this.plan.fns.get(def.fn)(this.rt);
    } finally {
      this.setDeps(id, this.tracker);
      this.tracker = prev;
    }
    if (out && typeof out.then === "function") {
      const st = { stale: false };
      this.running.set(id, st);
      out.then(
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
          this.log("error", `${id} (${this.ctx.sigSrc.get(id) ?? "?"}): ${e.message}`);
          if (st.stale && !this.stopped) this.reeval(id);
        }
      );
      return this.values.get(id);
    }
    return out;
  }
  reeval(id) {
    if (this.stopped) return;
    const old = this.values.get(id);
    let nv;
    try {
      nv = this.evalRuntime(id);
    } catch (e) {
      this.log("error", `${id}: ${e.message}`);
      return;
    }
    if (same(old, nv)) return;
    this.values.set(id, nv);
    this.propagate([id]);
  }
  runEffect(i) {
    const e = this.ctx.effects[i];
    const vals = e.of.map((r) => this.values.get(refId(r)));
    try {
      const out = this.plan.fns.get(e.fn)(vals, this.rt);
      if (out && typeof out.catch === "function") {
        out.catch((err) => this.log("error", `effect ${e.fn}: ${err.message}`));
      }
    } catch (err) {
      this.log("error", `effect ${e.fn}: ${err.message}`);
    }
  }
  scheduleFlush() {
    if (this.host.sync) return this.flush();
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }
  /** flush hands the pending patches to the host, the last value per prop. */
  flush() {
    if (this.pending.length === 0) return;
    const last = /* @__PURE__ */ new Map();
    for (const p of this.pending) last.set(`${p.node}#${p.prop}`, p);
    this.pending = [];
    this.host.patch([...last.values()]);
  }
  // --- events, instances, dynamic menus -----------------------------------------
  /** dispatch runs a node's handlers for an event, through its wrappers. */
  async dispatch(node, event, payload = {}) {
    const rec = this.ctx.byId.get(node);
    if (!rec) throw new DesktopError("not_found", `no node ${node}`);
    const handlers = rec.on[event] ?? [];
    if (handlers.length === 0) return void 0;
    const fns = this.plan.fns;
    const base = async (ev, rt) => {
      let out;
      for (const h of handlers) out = await fns.get(h)(ev, rt);
      return out;
    };
    const wrapped = (rec.wraps[event] ?? []).reduceRight(
      (next2, w) => fns.get(w)(next2),
      base
    );
    return wrapped({ ...payload, node, event }, this.rt);
  }
  /** instance evaluates a per-instance prop lambda (window page and title). */
  instance(lambdaId, args = {}) {
    const fn = this.plan.fns.get(lambdaId);
    if (!fn) throw new DesktopError("not_found", `no lambda ${lambdaId}`);
    return fn({ args, phase: "runtime" });
  }
  /** dynamic runs a dynamic submenu and returns its items, props resolved. */
  async dynamic(menuId) {
    const nodes = await runDynamic(this.ctx, menuId, this.rt);
    return nodes.map((n) => ({
      ...n,
      props: Object.fromEntries(
        Object.entries(n.props).map(([k, v]) => {
          const id = v && typeof v === "object" ? refId(v) : "";
          return [k, id ? this.values.get(id) : v];
        })
      )
    }));
  }
  // --- the runtime object ------------------------------------------------------------
  makeRt() {
    const engine = this;
    const base = this.host.rt ?? {};
    return Object.freeze({
      ...base,
      params: Object.freeze({
        get: (id) => engine.values.get(`param:${id}`),
        set: (id, v) => engine.set({ $param: id }, v)
      }),
      state: (name) => Object.freeze({
        get: () => engine.values.get(`state:${name}`),
        set: (v) => engine.set({ $state: name }, v)
      }),
      timer: Object.freeze({
        every: (interval, fn) => {
          const h = engine.timers.setInterval(() => {
            let out;
            try {
              out = fn();
            } catch (e) {
              engine.log("error", `timer: ${e.message}`);
            }
            if (out === false) stop();
          }, parseDuration(interval));
          engine.handles.push(h);
          const stop = () => engine.timers.clearInterval(h);
          return stop;
        }
      })
    });
  }
  checkParam(id, v) {
    const rec = this.ctx.byId.get(`param:${id}`);
    if (!rec) throw new DesktopError("not_found", `no parameter '${id}'`);
    const p = rec.props;
    switch (rec.kind) {
      case "param.slider": {
        if (typeof v !== "number" || !Number.isFinite(v)) throw new DesktopError("invalid_value", `param '${id}' takes a number`);
        return Math.min(p.max, Math.max(p.min, v));
      }
      case "param.toggle":
        if (typeof v !== "boolean") throw new DesktopError("invalid_value", `param '${id}' takes true or false`);
        return v;
      case "param.choice":
        if (!p.options.some((o) => o.value === v)) throw new DesktopError("invalid_value", `param '${id}' takes one of its options`);
        return v;
      case "param.color":
        if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new DesktopError("invalid_value", `param '${id}' takes #rrggbb`);
        return v;
      case "param.shortcut":
      case "param.text":
        if (typeof v !== "string") throw new DesktopError("invalid_value", `param '${id}' takes a string`);
        if (p.pattern && !new RegExp(p.pattern).test(v)) throw new DesktopError("invalid_value", `param '${id}' does not match ${p.pattern}`);
        return v;
    }
    return v;
  }
  log(level, text2) {
    if (this.host.log) this.host.log(level, text2);
    else if (level === "error") console.error(text2);
  }
};

// src/testing.ts
function file(name, text2, type = "text/plain") {
  const bytes = new TextEncoder().encode(text2);
  return Object.freeze({
    kind: "file",
    name,
    size: bytes.length,
    type,
    read: async (enc) => enc ? text2 : bytes
  });
}
function text(t2) {
  return Object.freeze({ kind: "text", text: t2, type: "text/plain" });
}
function simulate(p, opts = {}) {
  const pl = typeof p === "function" ? plan(p, opts) : p;
  const calls = [];
  const patches = [];
  const logs = [];
  const record = (fn) => (...args) => {
    calls.push({ fn, args });
    return void 0;
  };
  let now = 0;
  const intervals = [];
  const win = (id) => ({
    open: record(`window(${id}).open`),
    toggle: record(`window(${id}).toggle`),
    focus: record(`window(${id}).focus`),
    close: record(`window(${id}).close`),
    hide: record(`window(${id}).hide`),
    send: record(`window(${id}).send`)
  });
  const rt = {
    actor: {
      call: async (action, args = {}) => {
        calls.push({ fn: "actor.call", args: [action, args] });
        const a = opts.actions?.[action];
        return a ? a(args) : null;
      }
    },
    docs: {
      get: async (path) => {
        calls.push({ fn: "docs.get", args: [path] });
        return opts.docs?.[path] ?? null;
      },
      query: async (path, q) => {
        calls.push({ fn: "docs.query", args: [path, q] });
        return opts.docs?.[path] ?? [];
      }
    },
    assets: {
      upload: async (f) => {
        calls.push({ fn: "assets.upload", args: [f] });
        return `asset-${calls.length}`;
      }
    },
    open: async (route2) => void calls.push({ fn: "open", args: [route2] }),
    window: (id) => win(id),
    focused: () => null,
    notify: record("notify"),
    confirm: async (m) => {
      calls.push({ fn: "confirm", args: [m] });
      return opts.confirm ?? true;
    },
    dialog: {
      open: async (o) => {
        calls.push({ fn: "dialog.open", args: [o] });
        return opts.picked ?? [];
      },
      save: async (o) => {
        calls.push({ fn: "dialog.save", args: [o] });
        return opts.save ? { name: opts.save, write: async (data) => void calls.push({ fn: "dialog.write", args: [data] }) } : null;
      }
    },
    openSettings: record("openSettings"),
    live: {}
  };
  const engine = new Engine(pl, {
    sync: true,
    rt,
    patch: (ops) => patches.push(...ops),
    persistState: (name, v) => void calls.push({ fn: "state.persist", args: [name, v] }),
    saveParam: (id, v) => void calls.push({ fn: "param.save", args: [id, v] }),
    log: (level, text2) => void logs.push(`${level}: ${text2}`),
    timers: {
      setInterval: (fn, ms) => {
        const h = { fn, ms, next: now + ms, on: true };
        intervals.push(h);
        return h;
      },
      clearInterval: (h) => {
        h.on = false;
      }
    }
  });
  engine.start(opts);
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  const fire = async (id, event, payload = {}) => {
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
    click: (id, payload) => fire(id, "click", payload),
    press: (id) => fire(id, "press"),
    drop: (id, items, target = "tray") => fire(id, "drop", { items, target }),
    open: (id, files) => fire(id, "open", { files }),
    fire,
    setState: (name, v) => engine.setBase(`state:${name}`, v),
    setParam: (id, v) => engine.set({ $param: id }, v),
    async tick(ms) {
      const end = now + ms;
      for (; ; ) {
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
    stop: () => engine.stop()
  };
}

// src/index.ts
var VERSION = "1";
export {
  DesktopError,
  Engine,
  FEATURES,
  FILE_TYPES,
  KINDS,
  RENDERED,
  VERSION,
  checkProp,
  file,
  isSignal,
  normalizeAccel,
  parseDuration,
  plan,
  propWhy,
  refId,
  reserved,
  runDynamic,
  setSourceRoot,
  simulate,
  suggest,
  text
};
