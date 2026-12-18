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
Install a handler from its source (the DSL's handler(…)…, without .install()):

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
__verb__("install", { parents: ["handler"], short: "Install (or update) a handler from source", fields: { code: { help: "handler(name).on(type).key(…).reduce(…)" }, keep: { type: "bool", help: "Same version, new code: continue the old rows" } } });

function rebuild(name) { return tap().call("handlerRebuild", { name }); }
__verb__("rebuild", { parents: ["handler"], short: "Replay the log into a handler (same version)", fields: { name: { argument: true, help: "The handler" } } });

function rm(name) { return tap().call("handlerRemove", { name }); }
__verb__("rm", { parents: ["handler"], short: "Remove a handler and its rows", fields: { name: { argument: true, help: "The handler" } } });

function resume(name) { return tap().call("handlerResume", { name }); }
__verb__("resume", { parents: ["handler"], short: "Clear a handler's error and run it again", fields: { name: { argument: true, help: "The handler" } } });

function rows(name, limit) { return tap().call("query", { sql: "SELECT key, data, seq, run FROM derived WHERE view = ? ORDER BY seq DESC LIMIT ?", args: [name, limit] }).rows.map((r) => Object.assign({ key: r.key, run: r.run }, JSON.parse(r.data))); }
__verb__("rows", { parents: ["handler"], short: "A handler's rows (derived view)", fields: { name: { argument: true, help: "The handler (or view)" }, limit: { type: "int", default: 20, help: "At most this many" } } });
