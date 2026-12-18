// Boards: slop tap <store> board ls|show|save|check|rm|set. A board is a document
// boards/<name> = {source, overrides}; the source is the DSL (see slop tap <store> examples show).

const D = require("./lib/dsl.js");
const C = require("./lib/core.js");
function tap() { return require("slop").board(); }
function runs(b) { return b.call("runs", {}).map((r) => r.id); }
function scope(b) {
  const libs = {}, frs = [];
  try { b.docs.query("lib", {}).forEach((d) => { libs[d.path.split("/")[1]] = d.body.source; }); } catch (e) { /* none */ }
  try { b.docs.query("fragments", {}).forEach((d) => frs.push({ name: d.path.split("/")[1], source: d.body.source })); } catch (e) { /* none */ }
  return D.create({ libSource: (n) => libs[n], fragmentSources: () => frs, boardSource: (n) => { const d = b.docs.get("boards/" + n); return d && d.body && d.body.source; }, install: (spec, o) => b.call("handlerInstall", Object.assign({ spec }, o || {})) });
}

function ls() {
  return tap().docs.query("boards", {}).map((d) => ({ name: d.body.name, title: d.body.title, group: d.body.group, overrides: (d.body.overrides || []).length, by: d.body.by, lines: String(d.body.source || "").split("\n").length }));
}
__verb__("ls", { parents: ["board"], short: "Boards with their overrides" });

function show(name, ir) {
  const b = tap();
  const d = b.docs.get("boards/" + name);
  if (!d || !d.body) throw new Error("no board " + name);
  if (!ir) return d.body.source + ((d.body.overrides || []).length ? "\n// overrides:\n" + d.body.overrides.map((o) => "//   " + JSON.stringify(o)).join("\n") + "\n" : "");
  const built = scope(b).evaluateBoard(d.body.source).build({ overrides: d.body.overrides || [], runs: runs(b) });
  return built.toYAML() + "\n";
}
__verb__("show", { parents: ["board"], short: "A board's source (or --ir: its nodes and queries)", output: "text", fields: { name: { argument: true, help: "The board" }, ir: { type: "bool", help: "Print the built IR instead" } } });

doc`---
verb: check
---
Evaluate and build a board's source without saving it; prints the IR or the diagnostic:

  slop tap <store> board check --code "dash('x').view(ui.stat(tap.events('mm.fault').count())).register()"`;
function check(code, explain) {
  const b = tap();
  const built = scope(b).evaluateBoard(code).build({ runs: runs(b) });
  let out = built.toYAML() + "\n";
  if (explain) out += "\nexplain " + explain + ":\n" + C.yaml(built.explain(/^[a-z]\w*$/.test(explain) && built.params.some((p) => p.name === explain) ? { param: explain } : { type: explain })) + "\n";
  return out;
}
__verb__("check", { parents: ["board"], short: "Build a board's source and print its IR (nothing is saved)", output: "text", fields: { code: { help: "The board source" }, explain: { help: "Also explain a param or an event type" } } });

function save(code, title, group) {
  const b = tap();
  const board = scope(b).evaluateBoard(code);
  board.build({ runs: runs(b) });
  const old = b.docs.get("boards/" + board.name);
  b.docs.set("boards/" + board.name, { name: board.name, title: title || board.title, group: group || board.group || "", source: code, overrides: (old && old.body && old.body.overrides) || [], at: Date.now(), by: "cli" });
  return { saved: board.name, nodes: Object.keys(board.build({ runs: runs(b) }).nodes).length };
}
__verb__("save", { parents: ["board"], short: "Save a board from source (its dash(name) names it)", fields: { code: { help: "The board source: … dash(name)….register()" }, title: { help: "Override the title" }, group: { help: "Sidebar group" } } });

doc`---
verb: set
---
An override, kept beside the source (what the agent does in Auto mode):

  slop tap <store> board set kernel-boot lat.query.since 15m
  slop tap <store> board set kernel-boot p95.attrs.warn 300`;
function set(name, path, value) {
  const b = tap();
  const d = b.docs.get("boards/" + name);
  if (!d || !d.body) throw new Error("no board " + name);
  let v = value;
  if (v !== "" && !isNaN(Number(v))) v = Number(v); else if (v === "true" || v === "false") v = v === "true";
  const ops = (d.body.overrides || []).concat([{ op: "set", at: path.replace(/\./g, "/"), value: v, by: "cli", at_ms: Date.now() }]);
  scope(b).evaluateBoard(d.body.source).build({ overrides: ops, runs: runs(b) });
  b.docs.set("boards/" + name, Object.assign({}, d.body, { overrides: ops, at: Date.now() }));
  return { board: name, overrides: ops.length };
}
__verb__("set", { parents: ["board"], short: "Override a node's setting (title, query.since, attrs.warn …)", fields: { name: { argument: true, help: "The board" }, path: { argument: true, help: "node.setting, like lat.query.since" }, value: { argument: true, help: "The value" } } });

function rm(name) { tap().docs.rm("boards/" + name); return { removed: name }; }
__verb__("rm", { parents: ["board"], short: "Delete a board", fields: { name: { argument: true, help: "The board" } } });
