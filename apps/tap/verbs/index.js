// Tap's top-level verbs: slop tap <store> <verb>. What the OG (or you) runs from a shell
// to push telemetry and read it back. Verbs cannot read stdin or files: pass JSON as a
// flag (--data '{…}', --json '[…]'), or POST NDJSON to the store's /api/events route.

function tap() { return require("slop").board(); }
function value(v) {
  if (v === "true" || v === "false") return v === "true";
  if (v === "null") return null;
  if (v !== "" && !isNaN(Number(v))) return Number(v);
  if (/^[\[{]/.test(v)) { try { return JSON.parse(v); } catch (e) { /* a string */ } }
  return v;
}
function kv(list, into) {
  const o = into || {};
  for (const s of list || []) {
    const i = s.indexOf("=");
    if (i < 1) throw new Error("--set takes key=value (dots make nested keys: mm.zone=Normal): " + s);
    const path = s.slice(0, i).trim().split(".");
    let t = o;
    path.slice(0, -1).forEach((k) => { t = t[k] && typeof t[k] === "object" ? t[k] : (t[k] = {}); });
    t[path[path.length - 1]] = value(s.slice(i + 1));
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
  slop tap <store> push og.note --data '{"text":"bisecting mm_init"}'

Without --run the event joins the open run (slop tap <store> run start boot-17).`;
function push(type, data, set, run, ts, source) {
  const d = kv(set, data ? json(data, "--data") : {});
  return tap().call("push", { type, data: d, run, ts: ts || undefined, source: source || "cli" });
}
__verb__("push", {
  short: "Push one event: a type and a JSON object",
  fields: {
    type: { argument: true, help: "What happened: mm.fault, boot.stage, og.note" },
    data: { help: "The event's JSON object" },
    set: { type: "stringList", help: "key=value, repeated (numbers, true/false and JSON are parsed)" },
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
async function batch(json_, run) {
  const b = tap();
  let n = 0, chunks = 0, first = null, seq = null;
  try {
    for await (const chunk of json_.batches({ max: 1000, ms: 250 })) {
      const items = [];
      chunk.forEach((e) => { (Array.isArray(e) ? e : [e]).forEach((x) => items.push(x)); });
      if (run) items.forEach((e) => { if (e && typeof e === "object" && !e.run) e.run = run; });
      if (!items.length) continue;
      for (let i = 0; i < items.length; i += 5000) {
        const r = b.call("batch", { events: items.slice(i, i + 5000), source: "cli" });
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

function peek(type, limit) { return tap().call("peek", { type, n: limit }).map(flat); }
__verb__("peek", {
  short: "The newest events, newest first",
  fields: { type: { argument: true, help: "Only this type", default: "" }, limit: { type: "int", default: 10, help: "How many" } },
});

function types() {
  const t = tap().call("types", {});
  return Object.keys(t).map((k) => ({ type: k, n: t[k].n, per_s: t[k].rate, fields: Object.keys(t[k].fields).sort().map((f) => f + ":" + t[k].fields[f].type).join(" "), summary: t[k].summary }));
}
__verb__("types", { short: "Event types seen, with counts, rates and inferred fields" });

function fields(type) {
  const t = tap().call("types", {})[type];
  if (!t) throw new Error("no events of type " + type + " yet");
  return Object.keys(t.fields).sort().map((f) => Object.assign({ field: f }, t.fields[f]));
}
__verb__("fields", { short: "The fields of one type: type, range, an example, your notes", fields: { type: { argument: true, help: "The event type" } } });

doc`---
verb: describe
---
Notes on a type and its fields, for the dashboard agent and the page's autocomplete:

  slop tap <store> describe mm.fault --summary "a page fault in the guest" \
    --field "lat_us=time in the fault handler, µs" --field "kind=minor|major|cow"`;
function describe(type, summary, field) {
  const f = {};
  (field || []).forEach((s) => { const i = s.indexOf("="); if (i < 1) throw new Error("--field takes name=note"); f[s.slice(0, i)] = s.slice(i + 1); });
  return tap().call("describe", { type, summary, fields: f });
}
__verb__("describe", {
  short: "Write notes on an event type and its fields",
  fields: { type: { argument: true, help: "The event type" }, summary: { help: "What one event means" }, field: { type: "stringList", help: "name=note, repeated" } },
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
function sql(query, arg) { return tap().call("query", { sql: query, args: (arg || []).map(value) }).rows; }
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
  const C = require("./lib/core.js");
  let query;
  try { query = (new Function("events", "derived", "x", "dur", '"use strict"; return (' + code + ");"))(C.events, C.derived, C.x, C.dur); }
  catch (e) { throw new Error(e.message); }
  if (!query || !query._isQuery) throw new Error("the code must evaluate to a query: events(…)… or derived(…)…");
  if (run) query = query.run(run);
  const params = kv(param);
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
    param: { type: "stringList", help: "name=value for params" },
    explain: { type: "bool", help: "Print the SQL and its arguments instead" },
  },
});

function reset(confirm) { return tap().call("reset", { confirm }); }
__verb__("reset", { short: "Delete every event and derived row (handlers start over)", fields: { confirm: { help: "Type reset to confirm" } } });
