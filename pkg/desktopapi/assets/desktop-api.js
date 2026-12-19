/* built from web/desktop-api by make desktop-api: do not edit. source sha256:4f0f43f4f8378f49b789ce0b6bb27471c0d53ededcb4f32ee9b59bce31a97444 */
"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value2) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value: value2 }) : obj[key] = value2;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  var __publicField = (obj, key, value2) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value2);

  // src/errors.ts
  var DesktopError = class extends Error {
    constructor(code, message, extra = {}) {
      const lines = [message];
      if (extra.hint) lines.push(`  ${extra.hint}`);
      if (extra.at) lines.push(`  at ${extra.at}`);
      super(lines.join("\n"));
      __publicField(this, "code");
      __publicField(this, "at");
      __publicField(this, "hint");
      __publicField(this, "choices");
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
    var _a;
    const E = Error;
    const limit = E.stackTraceLimit;
    E.stackTraceLimit = 50;
    const stack = (_a = new Error().stack) != null ? _a : "";
    E.stackTraceLimit = limit;
    for (const line of stack.split("\n").slice(1)) {
      if (INTERNAL.some((r) => r.test(line))) continue;
      const m = /((?:file:\/\/)?[^\s()]+?):(\d+):(\d+)/.exec(line);
      if (!m) continue;
      let file = m[1].replace(/^file:\/\//, "");
      if (srcRoot && file.startsWith(srcRoot)) file = file.slice(srcRoot.length);
      return `${file}:${m[2]}:${m[3]}`;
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
  var nullable = (p) => __spreadProps(__spreadValues({}, p), {
    name: `${p.name} or null`,
    nullable: true,
    check: (v) => v === null ? null : p.check(v)
  });
  var fixed = (p) => __spreadProps(__spreadValues({}, p), { fixed: true });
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
    var _a;
    const parts = a.split("+");
    if (a.endsWith("++")) parts.splice(parts.length - 2, 2, "+");
    const key = (_a = parts.pop()) != null ? _a : "";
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
    } catch (e) {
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
    var _a;
    ctx.counters[what] = ((_a = ctx.counters[what]) != null ? _a : 0) + 1;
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
    var _a;
    const spec = KINDS[rec.kind];
    const type = spec.props[prop];
    if (!type) throw new DesktopError("unknown_prop", `${rec.kind} has no prop '${prop}'`, { at });
    if (isSignal(v)) return sigCore(v).ref;
    if (typeof v === "function") {
      if ((_a = spec.instanceProps) == null ? void 0 : _a.includes(prop)) {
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
    const out = rec.kind === "root" ? __spreadValues({}, CORE.root) : __spreadValues(__spreadValues({}, COMMON), CORE[rec.kind]);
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
    var _a, _b;
    const existing = ctx.byId.get(id);
    if (existing && !existing.dynamic) {
      throw new DesktopError("duplicate_id", `two ${kind}s named '${id.split(":").slice(1).join(":") || id}'`, {
        at,
        hint: `the first is at ${(_a = existing.src) != null ? _a : "an unknown place"}`
      });
    }
    const rec = { id, kind, props: {}, on: {}, wraps: {}, children: [], parent, src: at, attrs: {}, fragments: [], local: [] };
    if (ctx.current) rec.fragments.push(ctx.current);
    if (ctx.phase === "dynamic") {
      rec.dynamic = true;
      (_b = ctx.dynamicOut) == null ? void 0 : _b.push(rec);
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
      var _a, _b, _c, _d;
      const events = (_b = (_a = KINDS[r.kind]) == null ? void 0 : _a.events) != null ? _b : [];
      if (typeof event !== "string" || !events.includes(event)) {
        throw unknownName(r.kind, String(event), events, at, "event");
      }
      ((_d = (_c = r.on)[event]) != null ? _d : _c[event] = []).push(lambda(c, fn, "handler", at, `.on('${event}')`));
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
      var _a, _b, _c, _d;
      const events = (_b = (_a = KINDS[r.kind]) == null ? void 0 : _a.events) != null ? _b : [];
      if (typeof event !== "string" || !events.includes(event)) throw unknownName(r.kind, String(event), events, at, "event");
      ((_d = (_c = r.wraps)[event]) != null ? _d : _c[event] = []).push(lambda(c, mw, "wrap", at, `.wrap('${event}')`));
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
      var _a, _b;
      if (!isSignal(sig) || !sigCore(sig).settable) {
        throw new DesktopError("invalid_argument", "radio(signal, options) needs a parameter, d.state or d.local signal", { at });
      }
      const opts = Array.isArray(options) ? options.map((o) => [String(o), String(o)]) : options && typeof options === "object" ? Object.entries(options).map(([k, v]) => [k, String(v)]) : [];
      if (opts.length === 0) throw new DesktopError("invalid_argument", "radio needs options: a list, or {value: label}", { at });
      for (const [key, label] of opts) {
        const it = create(c, "item", `${r.id}/${menuChildIndex(r)}`, at, r);
        it.props.label = label;
        it.props.checked = sigCore(sig.map((v) => v === key)).ref;
        ((_b = (_a = it.on).click) != null ? _b : _a.click = []).push(lambda(c, () => sig.set(key), "handler", at));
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
        if (opts == null ? void 0 : opts.id) id = ident(opts.id, "shortcut", at);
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
        if ((opts == null ? void 0 : opts.every) !== void 0) {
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
        const f = defineFragment(c, `extend:${String(kind)}:${next(c, "extend")}`, __spreadProps(__spreadValues({}, spec), { appliesTo: [kind] }), at);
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
        var _a, _b, _c;
        if (!spec || typeof spec !== "object") throw new DesktopError("invalid_argument", "accept({types, maxFiles, maxBytes}) takes an object", { at });
        const s = spec;
        if (s.types !== void 0 && (!Array.isArray(s.types) || !s.types.every((x) => typeof x === "string"))) {
          throw new DesktopError("invalid_argument", 'accept.types is a list of MIME types such as "text/*"', { at });
        }
        r.props.accept = value(c, r, "accept", { types: (_a = s.types) != null ? _a : ["*/*"], maxFiles: (_b = s.maxFiles) != null ? _b : 20, maxBytes: (_c = s.maxBytes) != null ? _c : 5e7 }, at);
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
            var _a;
            const at = where();
            assertBuilding(ctx, "d.files.associate()", at);
            const s = spec;
            const ext = Array.isArray(s == null ? void 0 : s.ext) ? s.ext : typeof (s == null ? void 0 : s.ext) === "string" ? [s.ext] : null;
            if (!ext || ext.length === 0 || !ext.every((e) => typeof e === "string" && /^[a-z0-9]{1,10}$/.test(e))) {
              throw new DesktopError("invalid_argument", 'files.associate({ext}) needs extensions such as ["md"] (lower case, no dot)', { at });
            }
            const unknown = ext.filter((e) => !FILE_TYPES.includes(e));
            if (unknown.length) {
              ctx.diagnostics.push(`files.associate: Slop Desktop does not open ${unknown.map((e) => "." + e).join(", ")} files; it opens ${FILE_TYPES.join(", ")} (at ${at})`);
            }
            const rec = create(ctx, "files", `files:${ext.join(",")}`, at);
            rec.props.ext = ext;
            rec.props.role = value(ctx, rec, "role", (_a = s.role) != null ? _a : "editor", at);
            return wrap(rec, ctx);
          };
        }
      }
    );
  }
  function defineFragment(c, name, spec, at) {
    var _a, _b, _c;
    if (typeof name !== "string" || name === "") throw new DesktopError("invalid_argument", "fragment(name, spec) needs a name", { at });
    const s = spec != null ? spec : {};
    const kinds = Array.isArray(s.appliesTo) ? s.appliesTo : [];
    for (const k of kinds) {
      if (typeof k !== "string" || !KINDS[k] || !RENDERED.includes(k)) {
        throw unknownName("a fragment's appliesTo", String(k), RENDERED, at, "kind");
      }
    }
    if (kinds.length === 0) throw new DesktopError("invalid_argument", `fragment '${name}' needs appliesTo: [kinds]`, { at });
    const methods = (_a = s.methods) != null ? _a : {};
    const attrs = (_b = s.attrs) != null ? _b : {};
    for (const [m, fn] of Object.entries(methods)) {
      if (typeof fn !== "function") throw new DesktopError("invalid_argument", `fragment '${name}': ${m} is not a function`, { at });
      for (const k of kinds) {
        if (m in ((_c = CORE[k]) != null ? _c : {}) || m in COMMON) {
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
      const props = check(opts != null ? opts : {}, at);
      const rec = create(c, `param.${kind}`, `param:${n}`, at);
      rec.props = __spreadValues({ label: typeof (opts == null ? void 0 : opts.label) === "string" ? opts.label : n }, props);
      return signal({ ref: { $param: n }, name: `param '${n}'`, settable: true, ctx: c });
    };
    const methods = {
      slider: make("slider", (o, at) => {
        var _a, _b, _c, _d;
        const min = (_a = o.min) != null ? _a : 0, max = (_b = o.max) != null ? _b : 1, step = (_c = o.step) != null ? _c : (max - min) / 100, def = (_d = o.default) != null ? _d : min;
        if (![min, max, step, def].every((x) => typeof x === "number" && Number.isFinite(x)) || !(min < max) || !(step > 0) || def < min || def > max) {
          throw new DesktopError("invalid_param", "p.slider needs min < max, step > 0 and min \u2264 default \u2264 max", { at });
        }
        return { min, max, step, default: def };
      }),
      toggle: make("toggle", (o) => ({ default: Boolean(o.default) })),
      choice: make("choice", (o, at) => {
        var _a;
        const options = Array.isArray(o.options) ? o.options.map((x) => {
          var _a2;
          return typeof x === "string" ? { value: x, label: x } : { value: String(x == null ? void 0 : x.value), label: String((_a2 = x == null ? void 0 : x.label) != null ? _a2 : x == null ? void 0 : x.value) };
        }) : [];
        if (options.length === 0) throw new DesktopError("invalid_param", 'p.choice needs options: ["a", "b"] or [{value, label}]', { at });
        const def = (_a = o.default) != null ? _a : options[0].value;
        if (!options.some((x) => x.value === def)) throw new DesktopError("invalid_param", `p.choice default ${describe(def)} is not one of the options`, { at });
        return { options, default: def };
      }),
      text: make("text", (o, at) => {
        var _a;
        if (o.pattern !== void 0) {
          try {
            new RegExp(o.pattern);
          } catch (e) {
            throw new DesktopError("invalid_param", "p.text pattern is not a regular expression", { at });
          }
        }
        return __spreadValues({ default: String((_a = o.default) != null ? _a : "") }, o.pattern ? { pattern: o.pattern } : {});
      }),
      color: make("color", (o, at) => {
        var _a;
        const def = (_a = o.default) != null ? _a : "#000000";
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
    var _a, _b, _c, _d, _e;
    const files = (_a = o.files) != null ? _a : {};
    return Object.freeze({
      app: (_b = o.app) != null ? _b : "app",
      snapshot: (_c = o.snapshot) != null ? _c : 0,
      store: (_d = o.store) != null ? _d : "store",
      platform: (_e = o.platform) != null ? _e : "darwin",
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
    var _a, _b, _c, _d, _e, _f;
    const used = /* @__PURE__ */ new Set();
    for (const r of ctx.nodes) {
      const spec = KINDS[r.kind];
      if (spec.feature) used.add(spec.feature);
      if (r.kind === "shortcut" && r.props.global === true) used.add("shortcuts");
      for (const p of (_a = spec.required) != null ? _a : []) {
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
          throw new DesktopError("missing_prop", `${r.kind} '${r.id}' has no ${p}; add ${(_b = how[p]) != null ? _b : p}`, { at: r.src });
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
        for (const t2 of (_c = r.props.targets) != null ? _c : []) {
          const ok = t2 === "tray" || t2 === "dock" || t2.startsWith("tray:") && ((_d = ctx.byId.get(t2)) == null ? void 0 : _d.kind) === "tray";
          if (!ok) {
            throw new DesktopError("invalid_target", `drop '${r.id}': target '${t2}' is not 'tray', 'tray:<id>' of a tray here, or 'dock'`, {
              at: r.src,
              hint: "drops on the app's own windows reach the page as DOM drag and drop events"
            });
          }
          if ((t2 === "tray" || t2.startsWith("tray:")) && ((_e = opts.platform) != null ? _e : "darwin") !== "darwin") {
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
          throw new DesktopError("undeclared_feature", `${(_f = node == null ? void 0 : node.kind) != null ? _f : f} needs the feature "${f}" in capabilities.desktop.features`, {
            at: node == null ? void 0 : node.src,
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
    var _a;
    const out = /* @__PURE__ */ new Map();
    for (const [a, b] of edges) ((_a = out.get(a)) != null ? _a : out.set(a, []).get(a)).push(b);
    const color = /* @__PURE__ */ new Map();
    const visit = (n, path) => {
      var _a2;
      color.set(n, 1);
      for (const m of (_a2 = out.get(n)) != null ? _a2 : []) {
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
    var _a;
    if (typeof entry !== "function") {
      throw new DesktopError("invalid_entry", "desktop.js must export a function as default: export default (d, p) => { \u2026 }");
    }
    if (opts.features) {
      for (const f of opts.features) {
        if (!FEATURES.includes(f)) throw new DesktopError("unknown_feature", `capabilities.desktop.features: unknown "${f}"`, { hint: `features: ${FEATURES.join(", ")}` });
      }
    }
    const ctx = newCtx(buildContext(opts), (_a = opts.features) != null ? _a : null);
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
    for (const [id, def] of ctx.signals) signals[id] = __spreadValues(__spreadValues({}, def), ctx.sigSrc.get(id) ? { src: ctx.sigSrc.get(id) } : {});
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

  // src/goja.ts
  globalThis.SlopDesktop = Object.freeze({
    version: "1",
    plan(entry, optsJSON) {
      const opts = JSON.parse(optsJSON || "{}");
      if (opts.sourceRoot) setSourceRoot(opts.sourceRoot);
      return JSON.stringify(plan(entry, opts).ir);
    }
  });
})();
