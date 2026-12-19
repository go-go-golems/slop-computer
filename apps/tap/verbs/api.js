// The API help the dashboard agent reads, for the command line and the OG:
//   slop tap <store> api show [name]     sections, or one method/term (ws.install, having, ui.stat, mm.fault)
//   slop tap <store> api search <words>  methods, recipes, example code, and this store's types and fields
const H = require("./lib/help.js");
function tap() { return require("slop").board(); }
function help() {
  const b = tap();
  let types = {};
  try { types = b.call("types", {}) || {}; } catch (e) { /* no actor yet */ }
  const boards = b.docs.query("boards", {}).map((d) => ({ name: d.body.name, title: d.body.title }));
  return H.create({ types: () => types, boards: () => boards });
}
function show(name) {
  const r = help()(name || undefined);
  if (typeof r === "string") return r.split("\n").map((line) => ({ line }));
  if (Array.isArray(r)) return r.map((line) => ({ line }));
  return [r];
}
__verb__("show", { parents: ["api"], short: "The agent's API reference: sections, or one method or term", fields: { name: { argument: true, default: "", help: "A method or term: ws.install, having, ui.stat, recipes, an event type" } } });
function search(words, n) { return help().search(words.join(" "), n); }
__verb__("search", { parents: ["api"], short: "Search methods, recipes, example code, and this store's types and fields", fields: { words: { argument: true, type: "stringList", help: "What you are looking for: per cpu count, compare runs, screenshot" }, n: { type: "int", default: 8, help: "At most this many entries (plus example code)" } } });
