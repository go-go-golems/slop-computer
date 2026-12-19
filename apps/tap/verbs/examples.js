// Example boards and handlers: slop tap <store> examples ls|show|install. The same
// catalog the page's Examples view installs (lib/catalog.js).

const CAT = require("./lib/catalog.js");
const D = require("./lib/dsl.js");
const K = require("./lib/contract.js");
const H = require("./lib/help.js");
function tap() { return require("slop").board(); }
function scope(b) { return D.create({ install: (spec, opts) => b.call("handlerInstall", Object.assign({ spec }, opts || {})) }); }

function ls() {
  return CAT.boards.map((b) => ({ name: b.name, group: b.group, title: b.title, handlers: (b.handlers || []).join(" "), summary: b.summary }));
}
__verb__("ls", { parents: ["examples"], short: "The example boards, their groups and the handlers they need" });

doc`---
verb: show
---
An example's source, the commands that feed it and the handlers it reads, as JavaScript
(the notes are // comments, so the whole output is a valid board file):

  slop tap <store> examples show kernel-boot
  slop tap <store> examples show kernel-boot --source > board.js     only the board
  slop tap <store> board save --code "$(cat board.js)"`;
// a recipe asked for by name (r2c/slow-route: examples show http-before-after): its code, and
// where it runs (recipes live in slop tap <store> api show recipes)
function recipe(name) {
  const help = H.create({ types: () => ({}), boards: () => [] });
  let e = help(String(name).replace(/-/g, " "));
  if (e && e.notFound && e.search && e.search[0] && /^recipe: /.test(e.search[0].name)) e = help(e.search[0].name);
  if (!e || e.notFound || !/^recipe: /.test(e.name || "")) return null;
  const code = e.example || "";
  const where = /\bws\.|await /.test(code) ? "the page agent's run_js code (ws.…)" : /dash\(/.test(code) ? "a board: slop tap <store> board save --code \"$(cat board.js)\"" : "a query: slop tap <store> q \"…\"";
  return "// " + e.name + " (a recipe, not an example board: slop tap <store> api show recipes lists them)\n// " + (e.doc || "") + "\n// it is " + where + "\n\n" + code + "\n";
}
function show(name, source) {
  const b = CAT.find(name);
  if (!b) { const r = recipe(name); if (r) return r; }
  if (!b) throw new Error("no example " + name + "; examples: " + CAT.boards.map((x) => x.name).join(", ") + "; recipes: slop tap <store> api show recipes");
  if (source) return b.source.replace(/\s*$/, "") + "\n";
  return "// " + b.title + " (" + b.name + ")\n// " + b.summary + "\n\n// feed it:\n" + b.feed.map((f) => "//   " + f).join("\n") +
    ((b.handlers || []).length ? "\n\n// handlers it reads (they need admin: examples install " + b.name + " installs them with the board):\n" + b.handlers.map((h) => CAT.handlers[h].source).join("\n\n") : "") + "\n\n// the board (only this part: --source):\n" + b.source + "\n";
}
__verb__("show", { parents: ["examples"], short: "An example board as JavaScript: its source, handlers and feed commands (--source: only the board)", output: "text", fields: { name: { argument: true, help: "The example" }, source: { type: "bool", help: "Print only the board's source, ready for board save --code" } } });

doc`---
verb: install
---
Install example boards and the handlers they read (handlers first; a handler that is
installed with the same code is left as it is):

  slop tap <store> examples install --all
  slop tap <store> examples install kernel-boot per-cpu`;
function install(names, all) {
  const b = tap();
  const list = all || !names || !names.length ? CAT.boards : names.map((n) => { const x = CAT.find(n); if (!x) throw new Error("no example " + n); return x; });
  const s = scope(b);
  const out = [];
  const hs = all || !names || !names.length ? Object.keys(CAT.handlers) : CAT.handlersFor(names);
  hs.forEach((h) => {
    const r = s.evaluate("return (" + CAT.handlers[h].source + ");");
    out.push({ kind: "handler", name: h, result: r.unchanged ? "unchanged" : r.building ? "building from seq 0" : JSON.stringify(r) });
  });
  list.forEach((x) => {
    // the board's facts (its declarations, what it reads), for the actor (SLOP3-058)
    const w0 = s.warnings.length;
    const ir = s.evaluateBoard(x.source).build({ runs: [] });
    b.docs.set("boards/" + x.name, { name: x.name, title: x.title, group: x.group, source: x.source, overrides: [], example: true, facts: K.facts(ir, s.warnings.slice(w0)), at: Date.now(), by: "cli" });
    out.push({ kind: "board", name: x.name, result: "saved" });
  });
  return out;
}
__verb__("install", {
  parents: ["examples"],
  short: "Install example boards (and their handlers)",
  fields: { names: { argument: true, type: "stringList", default: [], help: "Examples to install (default: all)" }, all: { type: "bool", help: "All of them" } },
});
