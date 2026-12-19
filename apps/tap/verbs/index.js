// Tap's top-level verbs: slop tap <store> <verb>. What the OG (or you) runs from a shell
// to push telemetry and read it back. Verbs cannot read stdin or files: pass JSON as a
// flag (--data '{…}', --json '[…]'), or POST NDJSON to the store's /api/events route.

function tap() { return require("slop").board(); }
const C = require("./lib/core.js");
const D = require("./lib/dsl.js");
// a DSL scope that reads boards and never installs the handlers a board's source declares
function readScope(b) {
  const libs = {}, frs = [];
  try { b.docs.query("lib", {}).forEach((d) => { libs[d.path.split("/")[1]] = d.body.source; }); } catch (e) { /* none */ }
  try { b.docs.query("fragments", {}).forEach((d) => frs.push({ name: d.path.split("/")[1], source: d.body.source })); } catch (e) { /* none */ }
  return () => D.create({ libSource: (n) => libs[n], fragmentSources: () => frs, install: (spec) => ({ name: spec.name, notInstalled: "only read here" }) });
}
function value(v) {
  if (v === "true" || v === "false") return v === "true";
  if (v === "null") return null;
  // a plain decimal number only (12, -3, 4.5): round 3's --set commit=68e5503 became +Inf and
  // failed three pushes (SLOP3-057). 01234 keeps its zero; 1e3 and integers past 2^53 stay text
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v)) { const n = Number(v); if (v.indexOf(".") >= 0 || Number.isSafeInteger(n)) return n; }
  if (/^[\[{]/.test(v)) { try { return JSON.parse(v); } catch (e) { /* a string */ } }
  return v;
}
// --set, --field and --param are stringArray flags (SLOP3-056): one key=value per
// occurrence, never split at commas; each is split here at its first =, so a value keeps
// its commas. (Not keyValue: glazed reads a file for a keyValue value that starts with @,
// and app verbs take plain values only.) An object {key: value} is read the same way.
function pairs(v, flag) {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((s) => { const i = String(s).indexOf("="); if (i < 1) throw new Error(flag + " takes key=value, one per occurrence (repeat " + flag + " for more): " + s); return [s.slice(0, i), s.slice(i + 1)]; });
  return Object.keys(v).map((k) => [k, v[k]]);
}
function kv(v, into, flag) {
  const o = into || {};
  for (const [k, raw] of pairs(v, flag || "--set")) {
    const path = String(k).trim().split(".");
    let t = o;
    path.slice(0, -1).forEach((x) => { t = t[x] && typeof t[x] === "object" ? t[x] : (t[x] = {}); });
    t[path[path.length - 1]] = value(String(raw));
  }
  return o;
}
function json(s, what) {
  try { return JSON.parse(s); } catch (e) { throw new Error(what + " is not JSON: " + e.message); }
}
function flat(r) { return Object.assign({ seq: r.seq, ts: r.ts, run: r.run, type: r.type }, r.data && typeof r.data === "object" && !Array.isArray(r.data) ? r.data : { data: r.data }); }

doc`---
verb: push
---
Push one event. The type names what happened (mm.fault, boot.stage); the data is
any JSON object, given whole with --data or key by key with --set:

  slop tap <store> push mm.fault --set cpu=2 --set lat_us=140 --set kind=minor
  slop tap <store> push og.note --set "text=switched to a join, 40x faster"
  slop tap <store> push og.note --data '{"text":"bisecting mm_init"}'

Each --set is one key=value (split at the first =; the value keeps its commas); repeat
it for more fields.

Without --run the event joins the open run (slop tap <store> run start boot-17).`;
function push(type, data, set, run, ts, source) {
  const d = kv(set, data ? json(data, "--data") : {}, "--set");
  return tap().call("push", { type, data: d, run, ts: ts || undefined, source: source || "cli" });
}
__verb__("push", {
  short: "Push one event: a type and a JSON object",
  fields: {
    type: { argument: true, help: "What happened: mm.fault, boot.stage, og.note" },
    data: { help: "The event's JSON object" },
    set: { type: "stringArray", help: "key=value, one per occurrence; repeat for more (plain numbers like 12, -3, 4.5, true/false/null and JSON are parsed; other text stays text: 68e5503, 01234; dots nest: mm.zone=Normal)" },
    run: { help: "The run (default: the open run)" },
    ts: { type: "int", help: "Milliseconds since the epoch (default: now)" },
    source: { help: "Who sent it (default: cli)" },
  },
});

doc`---
verb: batch
---
Push events as NDJSON on stdin, one {type, data, run?, ts?} per line. A pipe is read
as it comes and stored in chunks (1,000 events or every 250 ms), so a producer that keeps
writing can be piped straight in:

  tail -f trace.ndjson | slop tap <store> batch
  slop tap <store> batch < events.ndjson
  slop tap <store> batch --json '[{"type":"irq.enter","data":{"cpu":0,"irq":11}}]'

A line may also be a JSON array of events. Ctrl-C ends the input, and what arrived is
stored. A bad line stops the command; the chunks before it are stored, and the error says
how many events that was. Over HTTP, POST the same NDJSON to the store's /api/events
(see slop help tap).`;
async function batch(json_, run, source) {
  const b = tap();
  let n = 0, chunks = 0, first = null, seq = null;
  try {
    for await (const chunk of json_.batches({ max: 1000, ms: 250 })) {
      const items = [];
      chunk.forEach((e) => { (Array.isArray(e) ? e : [e]).forEach((x) => items.push(x)); });
      if (run) items.forEach((e) => { if (e && typeof e === "object" && !e.run) e.run = run; });
      if (!items.length) continue;
      for (let i = 0; i < items.length; i += 5000) {
        const r = b.call("batch", { events: items.slice(i, i + 5000), source: source || "cli" });
        n += r.n; chunks++; seq = r.seq;
        if (first === null) first = r.first;
      }
    }
  } catch (e) {
    e.message += " (" + n + " events stored before it)";
    throw e;
  }
  return { n, first, seq, chunks };
}
__verb__("batch", {
  short: "Push events: NDJSON on stdin, read as it comes (or --json)",
  fields: {
    json: { type: "stdin", format: "ndjson", stream: true, required: true, help: "Events, one {type, data, run?, ts?} per line (a line may be a JSON array of them)" },
    run: { help: "The run, for events that name none" },
    source: { help: "Who sent them (each event's source; default cli), like pantry or tests" },
  },
});

function tail(type, run, limit, after) {
  return tap().call("tail", { type: type && type.length ? type : undefined, run, n: limit, after }).map(flat);
}
__verb__("tail", {
  short: "Events after a seq, oldest first (repeat with --after the last seq to follow)",
  fields: {
    type: { type: "stringList", help: "Only these types (globs like mm.* work)" },
    run: { help: "Only this run" },
    limit: { type: "int", default: 50, help: "At most this many" },
    after: { type: "int", default: 0, help: "After this seq" },
  },
});

function peek(type, run, limit) { return tap().call("peek", { type, run, n: limit }).map(flat); }
__verb__("peek", {
  short: "The newest events, newest first",
  fields: { type: { argument: true, help: "Only this type", default: "" }, run: { help: "Only this run" }, limit: { type: "int", default: 10, help: "How many" } },
});

function types() {
  const t = tap().call("types", {});
  return Object.keys(t).map((k) => ({ type: k, n: t[k].n, per_s: t[k].rate, fields: Object.keys(t[k].fields).sort().map((f) => f + ":" + t[k].fields[f].type).join(" "), summary: t[k].summary }));
}
__verb__("types", { short: "Event types seen, with counts, rates and inferred fields" });

function fields(type) {
  const b = tap();
  const t = b.call("types", {})[type];
  if (t) return Object.keys(t.fields).sort().map((f) => Object.assign({ field: f }, t.fields[f]));
  // no events yet: what boards declared and describe noted (SLOP3-058; round 3 asked fields
  // of declared types 14 times, and 7 failed here)
  let d = null;
  try { d = b.docs.get("types/" + type); } catch (e) { /* none */ }
  const decl = C.typeDecl(d && d.body);
  if (!decl || !Object.keys(decl.fields).length) throw new Error("no events of type " + type + " yet" + (decl ? ", and no fields declared (" + decl.declaredBy.join(", ") + ")" : ", and nothing declares it"));
  return Object.keys(decl.fields).sort().map((k) => {
    const f = decl.fields[k];
    const r = { field: k, type: null, n: 0, seen: false };
    if (decl.schema && f.type !== "any") r.declared = f.type;
    ["unit", "example", "values", "required"].forEach((p) => { if (f[p] !== undefined) r[p] = f[p]; });
    if (f.doc) r.note = f.doc;
    r.by = f.by.join(", ");
    return r;
  });
}
__verb__("fields", { short: "The fields of one type: seen kind, declared kind, unit, range, an example, notes (declared types answer before their first event)", fields: { type: { argument: true, help: "The event type" } } });

doc`---
verb: describe
---
Notes on a type and its fields, for the dashboard agent and the page's autocomplete:

  slop tap <store> describe mm.fault --summary "a page fault in the guest" \
    --field "lat_us=time in the fault handler, µs" --field "kind=minor|major|cow"

Each --field is one name=note (split at the first =; the note keeps its commas); repeat
it for each field.`;
function describe(type, summary, field) {
  const f = {};
  pairs(field, "--field").forEach(([k, note]) => { f[String(k).trim()] = String(note); });
  return tap().call("describe", { type, summary, fields: f });
}
__verb__("describe", {
  short: "Write notes on an event type and its fields",
  fields: { type: { argument: true, help: "The event type" }, summary: { help: "What one event means" }, field: { type: "stringArray", help: "name=note, one per occurrence; repeat for each field" } },
});

function runs() { return tap().call("runs", {}); }
__verb__("runs", { short: "Runs (boots, sessions) with their event counts" });

function head() { return tap().call("head", {}); }
__verb__("head", { short: "The newest seq and the open run" });

doc`---
verb: sql
---
A read-only SQL query over the events and derived tables:

  slop tap <store> sql "SELECT type, count(*) n FROM events GROUP BY type"
  slop tap <store> sql "SELECT json_extract(data,'$.cpu') cpu, avg(json_extract(data,'$.lat_us')) FROM events WHERE type='mm.fault' GROUP BY 1"

events(seq, ts, run, source, type, data) and derived(view, key, data, seq, ts, run).`;
function sql(query, arg) {
  try { return tap().call("query", { sql: query, args: (arg || []).map(value) }).rows; }
  catch (e) {
    // boards, handlers and type notes are documents, not tables (round 1: "no such table: boards")
    if (/no such table: (boards|handlers|types)\b/.test(String(e.message)))
      e.message += ". The tables are events, derived and runs; boards, handlers and type notes are documents: slop tap <store> board ls|show, handler ls|show, types, fields";
    throw e;
  }
}
__verb__("sql", {
  short: "A read-only SQL query (SELECT or WITH)",
  fields: { query: { argument: true, help: "The query" }, arg: { type: "stringList", help: "Values for ? placeholders" } },
});

doc`---
verb: q
---
A query in Tap's JavaScript (the same one boards use), compiled here to SQL:

  slop tap <store> q "events('mm.fault').bucket('1s').agg({ n: x.count(), p95: e => e.data.lat_us.p(95) })"
  slop tap <store> q "events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count() })" --run boot-17
  slop tap <store> q "derived('faults-by-cpu')"

--explain prints the SQL instead of running it. --param name=value gives params.`;
function q(code, run, param, explain) {
  let query;
  try { query = (new Function("events", "derived", "x", "dur", '"use strict"; return (' + code + ");"))(C.events, C.derived, C.x, C.dur); }
  catch (e) { throw new Error(e.message); }
  if (!query || !query._isQuery) throw new Error("the code must evaluate to a query: events(…)… or derived(…)…");
  if (run) query = query.run(run);
  const params = kv(param, {}, "--param");
  const c = query.toSQL(params);
  if (explain) return [{ sql: c.sql, args: JSON.stringify(c.args), reads: JSON.stringify(c.reads), percentiles: c.window ? "nearest rank, window functions" : "" }];
  const rows = C.shapeRows(query.spec(), tap().call("query", { sql: c.sql, args: c.args }).rows);
  return C.applyPost(query.spec(), rows, { params });
}
__verb__("q", {
  short: "A query in Tap's JS DSL: events('mm.fault').bucket('1s').agg({…})",
  fields: {
    code: { argument: true, help: "The query expression" },
    run: { help: "Only this run" },
    param: { type: "stringArray", help: "name=value for a param, one per occurrence" },
    explain: { type: "bool", help: "Print the SQL and its arguments instead" },
  },
});

doc`---
verb: reset
---
(admin) Delete every event, run and derived row; handlers start over from seq 0.

Needs admin on the store. To set a measurement apart without deleting anything, start a
new run and read that run: slop tap <store> run start bench-2 --title "after the fix", then
q … --run bench-2 (old events stay, and runs compare side by side).`;
function reset(confirm) {
  try { return tap().call("reset", { confirm }); }
  catch (e) {
    // r2a: two interact delegates tried reset; the help said admin, the error did not say what instead
    if (e && e.code === "permission_denied") e.message += ". To start over without admin, open a new run (slop tap <store> run start NAME) and read only that run (--run NAME, .run('NAME') in a query)";
    throw e;
  }
}
__verb__("reset", { short: "(admin) Delete every event and derived row (handlers start over)", fields: { confirm: { help: "Type reset to confirm" } } });

doc`---
verb: status
---
Is data arriving? Per event type and run: how many events, the newest seq, how long ago
the newest arrived, events in the last minute and five minutes, and who sent them:

  slop tap <store> status                          every type, newest first
  slop tap <store> status --type pantry.request    one type (globs work: pantry.*)
  slop tap <store> status --run bench-2

The (store) line names the open run and, for --type, the latest run that has that type
(a board whose run param is "latest" shows the newest run that has events, of any type). On a store with
no events yet, and with --all, it also lists what the store already holds: declared
types (describe), boards and the event types they read, handlers and the types they
listen to.`;
function status(type, run, limit, all) {
  const b = tap(), q = C.statusSQL({ type, run, limit });
  const rows = b.call("query", { sql: q.sql, args: q.args }).rows;
  const out = C.statusRows(rows, q.now);
  const h = b.call("head", {});
  out.push({ type: "(store)", run: h.run || "(no open run)", events: null, last_seq: h.seq, last_event: rows.length ? C.statusRows([{ last_ts: Math.max.apply(null, rows.map((r) => r.last_ts)) }], q.now)[0].last_event : "no events", per_min_1m: null, per_min_5m: null, sources: type ? "latest run with " + type + ": " + (rows[0] ? rows[0].run : "none") : "", note: "" });
  // a store with no events yet (or --all): what it already holds, so nobody has to relay it
  if (all || !h.seq) {
    const seen = {}; rows.forEach((r) => { seen[r.type] = 1; });
    let types = [], boards = [], handlers = [];
    try { types = b.docs.query("types", {}).map((d) => { const x = C.typeDecl(d.body); return { type: d.body.type || String(d.path).replace(/^types\//, ""), summary: x.summary, decl: x }; }); } catch (e) { /* none */ }
    const scope = readScope(b);
    try {
      boards = b.docs.query("boards", {}).map((d) => {
        try {
          const ir = scope().evaluateBoard(d.body.source).build({ overrides: d.body.overrides || [], runs: [] });
          const reads = {}; Object.keys(ir.queries).forEach((k) => ((ir.queries[k].reads || {}).types || []).forEach((t) => { reads[t] = 1; }));
          return { name: d.body.name, reads: Object.keys(reads) };
        } catch (e) { return { name: d.body.name, reads: [], error: e.message }; }
      });
    } catch (e) { /* none */ }
    try { handlers = b.call("handlers", {}); } catch (e) { /* none */ }
    C.storeRows({ types, boards, handlers, seen }).forEach((r) => out.push(Object.assign({ run: "", events: null, last_seq: null, last_event: "", per_min_1m: null, per_min_5m: null, sources: "" }, r)));
  }
  return out;
}
__verb__("status", {
  short: "Is data arriving? Per type and run: events, newest seq, age, rate per minute, sources",
  fields: {
    type: { help: "Only this type (globs like pantry.* work)" },
    run: { help: "Only this run" },
    limit: { type: "int", default: 50, help: "At most this many type/run rows" },
    all: { type: "bool", help: "Also list declared types, boards (what they read) and handlers (what they listen to); on a store with no events they are always listed" },
  },
});

// endpoint: where a program sends events over HTTP (SLOP3-056). Round 1's coding agent
// spent up to 20 commands per run looking for this URL (mount routes needs admin, URLs
// guessed, env and strace read for it) and printed its own token on the way. This verb
// answers from the store's mounts and never prints a credential.

// Tap's actor routes (actor.js http): a mount's API allowlist must take both, or the actor
// does not start and every call answers "no route"
const ROUTES = ["POST /api/events", "GET /api/head"];
function routeRe(g) { return new RegExp("^" + String(g).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"); }
function allows(routes, key) { return routes === null || routes === undefined || routes.some((r) => routeRe(r).test(key)); }

doc`---
verb: endpoint
---
Where a program sends events over HTTP: the URL of POST /api/events on each mount of
this store, whether the mount's API allows it, and how to authenticate (never the
credential itself):

  slop tap <store> endpoint
  slop tap <store> endpoint -o json

The body is NDJSON, one {"type", "data", "run"?, "ts"?} per line (or a JSON array), at
most 5,000 events per request. A program that can run the CLI does not need HTTP: pipe
its NDJSON to slop tap <store> batch, which reads it as it comes.`;
function endpoint() {
  const b = tap();
  const s = b.show() || {};
  const rows = [];
  (s.apis || []).forEach((m) => {
    const prefix = m.prefix || "";
    ROUTES.forEach((key) => {
      const [method, path] = key.split(" ");
      const under = !prefix || path === prefix || path.indexOf(prefix.replace(/\/$/, "") + "/") === 0;
      const ok = under && allows(m.policy ? m.routes : null, key);
      rows.push({
        url: String(m.url).replace(/\/$/, "") + path,
        method,
        allowed: ok ? "yes" : "no",
        auth: (m.middleware || []).indexOf("apiToken") >= 0 ? "Authorization: Bearer <a slop token: SLOP_TOKEN, the file SLOP_TOKEN_FILE names, or slop login's>" : m.policy ? "per the mount's floors" : "a slop token as Authorization: Bearer, or a browser session",
        note: !m.policy ? "no API policy on this mount: every actor route is served" : ok ? (method === "POST" ? "NDJSON or a JSON array; at most " + Math.round((m.maxBodyBytes || 1048576) / 1048576) + " MiB per request" : "the newest seq and the open run") : "the mount's API does not allow " + key + (ROUTES.every((k) => !allows(m.routes, k)) ? "" : "; an API that allows one Tap route but not the other leaves the actor broken (slop app status " + b.id + ")"),
      });
    });
  });
  if (!rows.some((r) => r.method === "POST" && r.allowed === "yes")) {
    rows.push({ url: "", method: "", allowed: "no", auth: "", note: (rows.length ? "no mount of " + b.id + " takes POST /api/events" : b.id + " is not mounted") + ": pipe NDJSON to slop tap " + b.id + " batch instead, or ask an admin to mount it with --api '{\"prefix\":\"/api\",\"routes\":[\"POST /api/events\",\"GET /api/head\"],\"middleware\":[{\"name\":\"apiToken\",\"config\":{\"required\":true}}]}'" });
  }
  return rows;
}
__verb__("endpoint", { short: "Where to POST events over HTTP: the URL per mount, whether it is allowed, how to authenticate (never a credential)" });
