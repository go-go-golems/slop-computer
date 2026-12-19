// Handlers: slop tap <store> handler ls|install|rebuild|rm|resume. A handler runs in the
// actor on every new event of its types and keeps rows in derived (see slop help tap).

const D = require("./lib/dsl.js");
function tap() { return require("slop").board(); }

function ls() {
  return tap().call("handlers", {}).map((x) => ({ name: x.name, version: x.version, state: x.state, on: (x.on || []).join(" "), lag: x.lag, processed: x.processed, rows: x.rows, error: x.error ? "seq " + x.error.seq + ": " + x.error.message : x.build && x.build.error ? "build: " + x.build.error.message : "" }));
}
__verb__("ls", { parents: ["handler"], short: "Handlers with their state, lag and rows" });

doc`---
verb: install
---
(admin) Install a handler from its source (the DSL's handler(…)…, without .install()).
Installing, rebuilding, removing and resuming handlers need admin on the store; with
interact, read their rows (handler rows, q "derived('name')") and ask an admin, or the
page's agent with the person's approval, to install one.


  slop tap <store> handler install --code "handler('faults-by-cpu').on('mm.fault').key(e => e.data.cpu).reduce((s, e) => ({ n: s.n + 1 }), { n: 0 })"

A new version rebuilds beside the old one and swaps in when it catches up.`;
function install(code, keep) {
  const b = tap(), done = [];
  const s = D.create({ install: (spec, o) => { const r = b.call("handlerInstall", Object.assign({ spec }, o || {}, keep ? { keep: true } : {})); done.push(r); return r; } });
  // a program that calls .install() itself (consts first, several handlers)
  if (/\.install\(/.test(code) && /^\s*(const|let|var|\/\/)|;\s*\n|\n\s*\n/.test(code)) { s.evaluate(code); if (done.length) return done; throw new Error("the code ran but installed nothing: end it with handler(name)….install()"); }
  const h = s.evaluate("return (" + code.trim().replace(/;\s*$/, "").replace(/\.install\(\s*\)\s*$/, "") + ");");
  if (!h || !h._isHandler) throw new Error("the code must be handler(name)… or handler.spans(name)…");
  return h.install(keep ? { keep: true } : {});
}
__verb__("install", { parents: ["handler"], short: "(admin) Install (or update) a handler from source", fields: { code: { help: "handler(name).on(type).key(…).reduce(…)" }, keep: { type: "bool", help: "Same version, new code: continue the old rows" } } });

function rebuild(name) { return tap().call("handlerRebuild", { name }); }
__verb__("rebuild", { parents: ["handler"], short: "(admin) Replay the log into a handler (same version)", fields: { name: { argument: true, help: "The handler" } } });

function rm(name) { return tap().call("handlerRemove", { name }); }
__verb__("rm", { parents: ["handler"], short: "(admin) Remove a handler and its rows", fields: { name: { argument: true, help: "The handler" } } });

function resume(name) { return tap().call("handlerResume", { name }); }
__verb__("resume", { parents: ["handler"], short: "(admin) Clear a handler's error and run it again", fields: { name: { argument: true, help: "The handler" } } });

function rows(name, limit) { return tap().call("query", { sql: "SELECT key, data, seq, run FROM derived WHERE view = ? ORDER BY seq DESC LIMIT ?", args: [name, limit] }).rows.map((r) => Object.assign({ key: r.key, run: r.run }, JSON.parse(r.data))); }
__verb__("rows", { parents: ["handler"], short: "A handler's rows (derived view)", fields: { name: { argument: true, help: "The handler (or view)" }, limit: { type: "int", default: 20, help: "At most this many" } } });

doc`---
verb: show
---
One handler as it runs now: its version, state, lag and rows, the source of its
where, key and reduce, its const, and what it emitted (events whose source is
handler:<name>, by type, with the newest):

  slop tap <store> handler show order-alert

An alert works when emitted shows events after the failures you expect it to catch;
a handler that is live but emitted nothing has not fired. Events whose key is null or
undefined count under the key "".`;
function show(name) {
  const b = tap();
  const x = b.call("handlers", {}).find((h) => h.name === name);
  if (!x) throw new Error("no handler " + name + "; handlers: " + (b.call("handlers", {}).map((h) => h.name).join(", ") || "none"));
  const sp = x.spec || {};
  const emitted = b.call("query", { sql: "SELECT type, count(*) AS n, max(seq) AS last_seq, max(ts) AS last_ts FROM events WHERE source = ? GROUP BY type ORDER BY last_seq DESC", args: ["handler:" + name] }).rows;
  const now = Date.now();
  return [{
    name: x.name, version: x.version, state: x.state, lag: x.lag, processed: x.processed, rows: x.rows,
    error: x.error ? "seq " + x.error.seq + ": " + x.error.message : x.build && x.build.error ? "build: " + x.build.error.message : "",
    on: (sp.on || []).join(" "), where: sp.where || "", key: sp.key || "", reduce: sp.reduce || (sp.spans ? "spans " + JSON.stringify(sp.spans) : ""),
    const: JSON.stringify(sp.const || {}),
    emitted: emitted.length ? emitted.map((e) => e.type + " ×" + e.n + " (newest seq " + e.last_seq + ", " + Math.round((now - e.last_ts) / 1000) + "s ago)").join("; ") : "nothing yet",
  }];
}
__verb__("show", { parents: ["handler"], short: "One handler: version, state, lag, its where/key/reduce source, and what it emitted", fields: { name: { argument: true, help: "The handler" } } });
