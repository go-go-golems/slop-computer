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
    set: { type: "stringArray", help: "key=value, one per occurrence; repeat for more (numbers, true/false and JSON are parsed; dots nest: mm.zone=Normal)" },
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
  const C = require("./lib/core.js");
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
function reset(confirm) { return tap().call("reset", { confirm }); }
__verb__("reset", { short: "(admin) Delete every event and derived row (handlers start over)", fields: { confirm: { help: "Type reset to confirm" } } });

doc`---
verb: status
---
Is data arriving? Per event type and run: how many events, the newest seq, how long ago
the newest arrived, events in the last minute and five minutes, and who sent them:

  slop tap <store> status                          every type, newest first
  slop tap <store> status --type pantry.request    one type (globs work: pantry.*)
  slop tap <store> status --run bench-2

The last line names the open run and, for --type, the latest run that has that type
(a board whose run param is "latest" shows the latest run of any type).`;
function status(type, run, limit) {
  const b = tap(), now = Date.now();
  const w = [], args = [now - 60000, now - 300000];
  if (type) { w.push("type GLOB ?"); args.push(type); }
  if (run) { w.push("run = ?"); args.push(run); }
  args.push(Math.max(1, Math.min(200, limit || 50)));
  const rows = b.call("query", { sql: "SELECT type, run, count(*) AS n, max(seq) AS last_seq, max(ts) AS last_ts, sum(ts >= ?) AS m1, sum(ts >= ?) AS m5, group_concat(DISTINCT source) AS sources FROM events" + (w.length ? " WHERE " + w.join(" AND ") : "") + " GROUP BY type, run ORDER BY last_seq DESC LIMIT ?", args }).rows;
  const ago = (ts) => { const s = Math.max(0, Math.round((now - ts) / 1000)); return s < 120 ? s + "s ago" : s < 7200 ? Math.round(s / 60) + "m ago" : Math.round(s / 3600) + "h ago"; };
  const out = rows.map((r) => ({ type: r.type, run: r.run, events: r.n, last_seq: r.last_seq, last_event: ago(r.last_ts), per_min_1m: r.m1, per_min_5m: Math.round(r.m5 / 5), sources: r.sources }));
  const h = b.call("head", {});
  out.push({ type: "(store)", run: h.run || "(no open run)", events: null, last_seq: h.seq, last_event: rows.length ? ago(Math.max.apply(null, rows.map((r) => r.last_ts))) : "no events", per_min_1m: null, per_min_5m: null, sources: type ? "latest run with " + type + ": " + (rows[0] ? rows[0].run : "none") : "" });
  return out;
}
__verb__("status", {
  short: "Is data arriving? Per type and run: events, newest seq, age, rate per minute, sources",
  fields: {
    type: { help: "Only this type (globs like pantry.* work)" },
    run: { help: "Only this run" },
    limit: { type: "int", default: 50, help: "At most this many type/run rows" },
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
        auth: (m.middleware || []).indexOf("apiToken") >= 0 ? "Authorization: Bearer <a slop token: SLOP_TOKEN or slop login's>" : m.policy ? "per the mount's floors" : "a slop token as Authorization: Bearer, or a browser session",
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
