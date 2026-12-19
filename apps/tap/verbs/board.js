// Boards: slop tap <store> board ls|show|save|check|rm|set. A board is a document
// boards/<name> = {source, overrides}; the source is the DSL (see slop tap <store> examples show).

const D = require("./lib/dsl.js");
const C = require("./lib/core.js");
const V = require("./lib/view.js");
const K = require("./lib/contract.js");
function tap() { return require("slop").board(); }
// the runs a board's latest and previous resolve to: newest first, with events. A run just opened
// has none yet (round 3, c/instrument-live: "run=latest landed on leak-2-off, which has 0 events,
// so every panel is blank"); the board moves to it with its first event (SLOP3-057)
function runs(b) { return b.call("runs", {}).filter((r) => r.n > 0).map((r) => r.id); }
// the board's document, or null when there is none (docs.get throws not_found: round 1's
// "board save cannot create a board" in every run that saved one)
function getBoard(b, name) {
  try { return b.docs.get("boards/" + name); }
  catch (e) { if (e && e.code === "not_found") return null; throw e; }
}
function noBoard(b, name) {
  let names = [];
  try { names = b.docs.query("boards", {}).map((d) => d.body.name); } catch (e) { /* none */ }
  return new Error("no board " + name + (names.length ? "; boards: " + names.join(", ") : "; no boards yet (board save creates one)"));
}
// board show's first line: the version a later save checks (revision-aware saves, SLOP3-056)
const HEADER = /^\/\/ tap board ([a-z][a-z0-9_-]*) · version (\d+)\b[^\n]*\n?/;
function header(name, d) {
  const o = (d.body.overrides || []).length;
  return "// tap board " + name + " · version " + d.version + " · saved by " + (d.body.by || d.by || "?") + " at " + new Date(d.body.at || d.at || 0).toISOString().slice(0, 16).replace("T", " ") +
    " · " + o + " override" + (o === 1 ? "" : "s") + " — board save checks this version\n";
}
// the source without board show's header and its trailing overrides comment
function bare(code) {
  return String(code || "").replace(HEADER, "").replace(/\n\/\/ overrides:\n(\/\/ [^\n]*\n?)*$/, "\n");
}
// the store's declaration of a type (types/TYPE: describe's notes and each board's fields), for
// build checks; null when nothing declared it (SLOP3-058)
function storeDecl(b) {
  const memo = {};
  return (t) => {
    if (!(t in memo)) { let d = null; try { d = b.docs.get("types/" + t); } catch (e) { /* none */ } memo[t] = C.typeDecl(d && d.body); }
    return memo[t];
  };
}
function scope(b) {
  const libs = {}, frs = [];
  try { b.docs.query("lib", {}).forEach((d) => { libs[d.path.split("/")[1]] = d.body.source; }); } catch (e) { /* none */ }
  try { b.docs.query("fragments", {}).forEach((d) => frs.push({ name: d.path.split("/")[1], source: d.body.source })); } catch (e) { /* none */ }
  return D.create({ typeDecl: storeDecl(b), libSource: (n) => libs[n], fragmentSources: () => frs, boardSource: (n) => { const d = b.docs.get("boards/" + n); return d && d.body && d.body.source; }, install: (spec, o) => b.call("handlerInstall", Object.assign({ spec }, o || {})) });
}

function ls() {
  return tap().docs.query("boards", {}).map((d) => ({ name: d.body.name, title: d.body.title, group: d.body.group, version: d.version, overrides: (d.body.overrides || []).length, by: d.body.by, lines: String(d.body.source || "").split("\n").length }));
}
__verb__("ls", { parents: ["board"], short: "Boards with their overrides" });

doc`---
verb: show
---
A board's source, starting with a comment that names its version:

  // tap board pantry-live · version 7 · saved by page at 2026-12-18 21:04 · 3 overrides — board save checks this version

Edit the source and save it as it is: board save reads that line and refuses the save if
the board changed since (someone else saved it, or the page added overrides), instead of
overwriting their work. Overrides (edits made in the page) are listed at the end and kept
by the save.`;
function show(name, ir) {
  const b = tap();
  const d = getBoard(b, name);
  if (!d || !d.body) throw noBoard(b, name);
  if (!ir) return header(name, d) + bare(d.body.source) + ((d.body.overrides || []).length ? "\n// overrides:\n" + d.body.overrides.map((o) => "//   " + JSON.stringify(o)).join("\n") + "\n" : "");
  const built = scope(b).evaluateBoard(d.body.source).build({ overrides: d.body.overrides || [], runs: runs(b) });
  return built.toYAML() + "\n";
}
__verb__("show", { parents: ["board"], short: "A board's source with its version (or --ir: its nodes and queries)", output: "text", fields: { name: { argument: true, help: "The board" }, ir: { type: "bool", help: "Print the built IR instead" } } });

doc`---
verb: inspect
---
A board as data, for programs and for -o json (board show prints the source as text):

  slop tap <store> board inspect pantry-live -o json

One row per board (every board without a name): name, version, who saved it last and
when, params with their values, panels (id, kind, title, the event types its query
reads), overrides (edits made in the page) and the source. A board whose source no
longer builds has its error in "error".`;
function inspect(name) {
  const b = tap();
  const docs = name ? [getBoard(b, name)] : b.docs.query("boards", {});
  if (name && (!docs[0] || !docs[0].body)) throw noBoard(b, name);
  return docs.filter((d) => d && d.body).map((d) => {
    let ir = null, error = null;
    try { ir = scope(b).evaluateBoard(bare(d.body.source)).build({ overrides: d.body.overrides || [], runs: runs(b) }); } catch (e) { error = e.message; }
    const panels = ir ? (ir.order || Object.keys(ir.nodes)).map((id) => ir.nodes[id]).filter((n) => n && (n.query || ["runs", "handlers", "types", "md"].indexOf(n.kind) >= 0))
      .map((n) => ({ id: n.id, kind: n.kind, title: n.title || (n.attrs && typeof n.attrs.label === "string" ? n.attrs.label : "") || "", reads: n.query && ir.queries[n.query] && ir.queries[n.query].reads ? ir.queries[n.query].reads.types : [] })) : [];
    return {
      name: d.body.name || String(d.path || "").replace(/^boards\//, ""), version: d.version, by: d.body.by || "", at: d.body.at ? new Date(d.body.at).toISOString().slice(0, 16).replace("T", " ") : "",
      params: ir ? (ir.params || []).map((p) => ({ name: p.name, kind: p.kind, value: ir.values[p.name] })) : [],
      panels, overrides: d.body.overrides || [], error, source: bare(d.body.source),
    };
  });
}
__verb__("inspect", { parents: ["board"], short: "A board as data: version, who saved it, params, panels and what they read, overrides, source (use -o json)", fields: { name: { argument: true, default: "", help: "The board (default: every board)" } } });

doc`---
verb: check
---
Evaluate and build a board without saving it; prints the IR or the diagnostic:

  slop tap <store> board check --code "dash('x').view(ui.stat(tap.events('mm.fault').count())).register()"
  slop tap <store> board check pantry-live            a saved board, with its overrides

--data also runs every panel's query the way the page does (params at their defaults)
and prints one line per panel: its rows, what it shows (a stat's text and the column it
comes from, a table's first row, a tail's first line: computed by the page's own code),
and what looks wrong (a failed query, no rows, a .value/.format/.sub callback that
throws, a stat over several rows, a param no query reads, a default outside its
options). The last line says how many panels it checked; run, handler and type lists
are not checked. A board that builds can still show nothing: check it with --data
before you tell anyone it works.

  slop tap <store> board check --code "$(cat board.js)" --data`;
function check(name, code, data, explain) {
  const b = tap();
  let src = code, ovs = [];
  if (name) {
    const d = getBoard(b, name);
    if (!d || !d.body) throw noBoard(b, name);
    src = d.body.source; ovs = d.body.overrides || [];
  }
  if (!src) throw new Error("board check: give a saved board's name or --code \"…\"");
  const sc = scope(b);
  const built = sc.evaluateBoard(bare(src)).build({ overrides: ovs, runs: runs(b) });
  // the DSL's build warnings (undeclared fields, a field used against its declared kind, marks
  // that read every run, …): the page showed them, the CLI dropped them (SLOP3-058)
  const warned = warningLines(sc.warnings);
  if (!data) {
    let out = warned + built.toYAML() + "\n";
    if (explain) out += "\nexplain " + explain + ":\n" + C.yaml(built.explain(/^[a-z]\w*$/.test(explain) && built.params.some((p) => p.name === explain) ? { param: explain } : { type: explain })) + "\n";
    return out;
  }
  return warned + checkData(b, built);
}
function warningLines(ws) {
  const u = ws.filter((w, i) => ws.indexOf(w) === i);
  return u.length ? u.map((w) => "⚠ " + w).join("\n") + "\n" : "";
}
// run each SQL query of the built board, as the page would, and report per panel
function checkData(b, ir) {
  const ids = Object.keys(ir.queries).filter((q) => ir.queries[q].sql);
  const res = ids.length ? b.call("queryMany", { queries: ids.map((q) => ({ sql: ir.queries[q].sql, args: ir.queries[q].args })) }) : [];
  const byQ = {}, data = {};
  ids.forEach((q, i) => {
    const r = res[i] || {};
    if (r.error) { byQ[q] = { error: r.error }; return; }
    let rows = C.shapeRows(ir.queries[q].spec, r.rows || []);
    try { rows = C.applyPost(ir.queries[q].spec, rows, { params: ir.values }); } catch (e) { byQ[q] = { error: "▶ " + e.message }; return; }
    byQ[q] = { rows }; data[q] = rows;
  });
  // what each panel shows, computed by the page's own code (lib/view.js): SLOP3-057, round 2's
  // CLI sample said tests=8 while the page showed "0 tests"
  const shown = V.display(ir, data);
  const cut = (t) => { t = String(t || ""); return t.length > 48 ? t.slice(0, 47) + "…" : t; };
  const lines = [["panel", "kind", "rows", "shows", "problem"]];
  let checked = 0, unchecked = 0;
  (ir.order || Object.keys(ir.nodes)).forEach((id) => {
    const node = ir.nodes[id] || {}, x = node.query ? ir.queries[node.query] : null;
    if (node.kind === "runs" || node.kind === "handlers" || node.kind === "types" || (x && x.runs)) { lines.push([id, node.kind, "—", "(not checked: a " + (node.kind === "runs" || (x && x.runs) ? "run" : node.kind === "handlers" ? "handler" : "type") + " list)", ""]); unchecked++; return; }
    if (!V.QUERY_KINDS[node.kind] || !x) return;
    const out = byQ[node.query];
    if (!out) { lines.push([id, node.kind, "—", "(not checked)", ""]); unchecked++; return; }
    checked++;
    if (out.error) { lines.push([id, node.kind, "—", "", "query failed: " + out.error]); return; }
    const o = shown[id] || { errors: [] };
    const problems = o.errors.map((e) => "▶ " + e);
    if (!out.rows.length) problems.push("no rows (" + (x.reads.types.join(",") || "?") + (x.params && x.params.length ? "; " + x.params.map((p) => p + "=" + JSON.stringify(ir.values[p])).join(" ") : "") + ")");
    if (o.warning) problems.push(o.warning);
    lines.push([id, node.kind, String(out.rows.length), cut(out.rows.length ? V.shows(o) : ""), problems.join("; ")]);
  });
  const used = {};
  Object.keys(ir.queries).forEach((q) => (ir.queries[q].params || []).forEach((p) => { used[p] = 1; }));
  Object.keys(ir.nodes).forEach((n) => (ir.nodes[n].runtimeParams || []).forEach((p) => { used[p] = 1; }));
  const notes = (ir.params || []).map((p) => {
    let t = p.name + "=" + JSON.stringify(ir.values[p.name]);
    if (!used[p.name]) t += " (unused: no query reads it)";
    if (p.kind === "select" && Array.isArray(p.options) && p.options.length && !p.options.some((o) => String(o && typeof o === "object" ? o.value : o) === String(p.default))) t += " (default not among its options)";
    if (p.kind === "select" && p.options && p.options._isQuery) {
      // options from a query: its first column's values (the page lists them and starts on the first)
      try {
        const c = p.options.toSQL(ir.values || {});
        const rows = C.shapeRows(p.options.spec(), b.call("query", { sql: c.sql, args: c.args }).rows);
        const col = rows.length ? Object.keys(rows[0])[0] : null;
        const vals = []; rows.forEach((r) => { const v = r[col]; if (v !== null && v !== undefined && vals.indexOf(String(v)) < 0) vals.push(String(v)); });
        if (!vals.length) t += " (its options query has no rows)";
        else if (vals.indexOf(String(ir.values[p.name])) < 0) t += " (not one of the options query's values " + vals.slice(0, 5).join(", ") + (vals.length > 5 ? ", …" : "") + "; the page starts on " + vals[0] + ", these rows used " + JSON.stringify(ir.values[p.name]) + ")";
      } catch (e) { t += " (options query failed: " + e.message + ")"; }
    }
    return t;
  });
  const w = lines[0].map((_, i) => Math.min(48, Math.max.apply(null, lines.map((l) => String(l[i]).length))));
  const fmt = (l) => l.map((c, i) => String(c).padEnd(w[i])).join("  ").trimEnd();
  const bad = lines.slice(1).filter((l) => l[4]).length;
  // never a success line for a board nothing was checked on (r2c/instrument-live: a board
  // of run lists printed "every panel has rows")
  const total = checked + unchecked;
  const last = !checked ? "no panel was checked: " + (unchecked ? "this board shows run, handler or type lists only" : "the board has no panel that reads a query") :
    "checked " + checked + " of " + total + " panels" + (unchecked ? " (" + unchecked + " not checked)" : "") + (bad ? "; " + bad + (bad === 1 ? " has a problem" : " have a problem") : "; each shows a value");
  return lines.map(fmt).join("\n") + "\n" + (notes.length ? "params: " + notes.join(" · ") + "\n" : "") + last + "\n";
}
__verb__("check", { parents: ["board"], short: "Build a board (source or a saved one) and print its IR, or with --data each panel's rows", output: "text", fields: { name: { argument: true, default: "", help: "A saved board (instead of --code)" }, code: { help: "The board source" }, data: { type: "bool", help: "Run each panel's query and report its rows, what it shows and problems" }, explain: { help: "Also explain a param or an event type" } } });

doc`---
verb: contract
---
A board's contract: what the board answers, the event types and fields it reads and how
(compared with a number, a percentile, grouped by), what each field means (declared in the
board's source with tap.type, or noted with describe), whether the events that arrived
match, and how to send them. Give it to whoever instruments a program for the board:

  slop tap <store> board contract pantry            # markdown
  slop tap <store> board contract pantry --json     # the same as JSON

The page's For agents button copies the same text; GET /api/boards/<name>/contract serves
it over HTTP on a mount that allows that route (slop tap <store> endpoint says).`;
// a board's facts (what it declares and reads), built here with the caller's rights and saved
// with the board: the actor publishes and serves contracts from them, and never runs board source
// (SLOP3-058 review). null when the board does not build.
function factsOf(b, source, overrides) {
  try {
    const sc = scope(b);
    const ir = sc.evaluateBoard(bare(source)).build({ overrides: overrides || [], runs: runs(b) });
    return K.facts(ir, sc.warnings);
  } catch (e) { return null; }
}
function contract(name, json) {
  const b = tap();
  const d = getBoard(b, name);
  if (!d || !d.body) throw noBoard(b, name);
  // fresh facts from the source (a board saved before contracts has none stored)
  const facts = factsOf(b, d.body.source, d.body.overrides);
  if (!facts) throw new Error("board " + name + " does not build: slop tap " + b.id + " board check " + name + " says why");
  let c;
  try { c = b.call("contract", { board: name, endpoints: K.endpointRows(b.show() || {}, b.id), facts }); }
  catch (e) { if (/no board/.test(String(e && e.message))) throw noBoard(b, name); throw e; }
  c.store = b.id;
  return json ? JSON.stringify(c, null, 2) + "\n" : K.markdown(c) + "\n";
}
__verb__("contract", { parents: ["board"], short: "A board's contract: what it reads, what each field means, how to send it, whether the data matches (for whoever instruments a program)", output: "text", fields: { name: { argument: true, help: "The board" }, json: { type: "bool", help: "The contract as JSON" } } });

doc`---
verb: save
---
Save a board from its source; its dash(name) names it. A new board is created, an
existing one is replaced and keeps its overrides (edits made in the page):

  slop tap <store> board save --code "$(cat boards/pantry-live.js)"

It answers {saved, created, version, nodes, overrides}. When the code starts with the
line board show prints (… version N …), or with --if-version N, the save is refused if
the board changed since version N, so you do not overwrite what someone else (the page's
agent, the person) changed in the meantime: read it again, merge, save. Without a
version, a save replaces only a board the command line saved last: a board the page's
agent or the person saved needs its version (board show prints it).`;
function save(code, title, group, if_version) {
  const b = tap();
  const src = bare(code);
  const hm = HEADER.exec(String(code || ""));
  const sc = scope(b);
  const board = sc.evaluateBoard(src);
  const built = board.build({ runs: runs(b) });
  const want = if_version || (hm && hm[1] === board.name ? Number(hm[2]) : 0);
  const old = getBoard(b, board.name);
  if (want && !old) throw new Error("board " + board.name + " no longer exists (you read version " + want + "); save without --if-version to create it again");
  if (want && old && old.version !== want) throw conflict(board.name, want, old);
  // SLOP3-057 (r2c/flaky-tests): a save without a version replaced the page agent's board.
  // Without a version the save only replaces what the command line saved last.
  if (!want && old && old.body && old.body.by && old.body.by !== "cli") throw blind(board.name, old);
  const kept = (old && old.body && old.body.overrides) || [];
  let r;
  try {
    r = b.docs.set("boards/" + board.name, { name: board.name, title: title || board.title, group: group || board.group || "", source: src, overrides: kept, facts: kept.length ? factsOf(b, src, kept) : K.facts(built, sc.warnings), at: Date.now(), by: "cli" }, want ? { ifVersion: want } : undefined);
  } catch (e) {
    if (e && e.code === "conflict") throw conflict(board.name, want, getBoard(b, board.name));
    throw e;
  }
  const out = { saved: board.name, created: !old, version: (r && r.versions && r.versions["boards/" + board.name]) || null, nodes: Object.keys(built.nodes).length, overrides: kept.length };
  const ws = sc.warnings.filter((w, i) => sc.warnings.indexOf(w) === i);
  if (ws.length) out.warnings = ws;
  return out;
}
function blind(name, now) {
  const e = new Error("board " + name + " was last saved by " + now.body.by + " at " + new Date(now.body.at || 0).toISOString().slice(11, 16) + " (version " + now.version + ", " + (now.body.overrides || []).length + " overrides). " +
    "A save without its version would replace that work. Read it (slop tap <store> board show " + name + "), merge your change into it, and save that; or pass --if-version " + now.version + " to replace it.");
  e.code = "conflict";
  return e;
}
function conflict(name, want, now) {
  const e = new Error("board " + name + " changed since version " + want + (now ? " (now version " + now.version + ", saved by " + (now.body.by || now.by || "?") + " at " + new Date(now.body.at || now.at || 0).toISOString().slice(11, 16) + ", " + (now.body.overrides || []).length + " overrides)" : "") +
    ". Read it again (slop tap <store> board show " + name + "), merge your change into it, and save that" + (now ? " (or pass --if-version " + now.version + ")" : "") + ".");
  e.code = "conflict";
  return e;
}
__verb__("save", { parents: ["board"], short: "Save a board from source: creates it or replaces it (keeps its overrides); checks the version board show printed", fields: { code: { help: "The board source: … dash(name)….register()" }, title: { help: "Override the title" }, group: { help: "Sidebar group" }, if_version: { type: "int", help: "Refuse if the board is no longer at this version (board show prints it)" } } });

doc`---
verb: set
---
An override, kept beside the source (what the agent does in Auto mode):

  slop tap <store> board set kernel-boot lat.query.since 15m
  slop tap <store> board set kernel-boot p95.attrs.warn 300`;
function set(name, path, value) {
  const b = tap();
  const d = getBoard(b, name);
  if (!d || !d.body) throw noBoard(b, name);
  let v = value;
  if (v !== "" && !isNaN(Number(v))) v = Number(v); else if (v === "true" || v === "false") v = v === "true";
  const ops = (d.body.overrides || []).concat([{ op: "set", at: path.replace(/\./g, "/"), value: v, by: "cli", at_ms: Date.now() }]);
  const sc = scope(b);
  const ir = sc.evaluateBoard(d.body.source).build({ overrides: ops, runs: runs(b) });
  const r = b.docs.set("boards/" + name, Object.assign({}, d.body, { overrides: ops, facts: K.facts(ir, sc.warnings), at: Date.now(), by: "cli" }), { ifVersion: d.version });
  return { board: name, overrides: ops.length, version: (r && r.versions && r.versions["boards/" + name]) || null };
}
__verb__("set", { parents: ["board"], short: "Override a node's setting (title, query.since, attrs.warn …)", fields: { name: { argument: true, help: "The board" }, path: { argument: true, help: "node.setting, like lat.query.since" }, value: { argument: true, help: "The value" } } });

function rm(name) { const b = tap(); if (!getBoard(b, name)) throw noBoard(b, name); b.docs.rm("boards/" + name); return { removed: name }; }
__verb__("rm", { parents: ["board"], short: "Delete a board", fields: { name: { argument: true, help: "The board" } } });
