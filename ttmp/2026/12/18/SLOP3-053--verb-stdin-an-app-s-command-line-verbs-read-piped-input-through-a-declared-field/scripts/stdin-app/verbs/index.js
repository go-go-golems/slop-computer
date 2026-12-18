// SLOP3-053 e2e: one verb per stdin format, a whole-value push and a streaming one.
// slop si <store> <verb> …

function board() { return require("slop").board(); }

function echo(input) { return JSON.stringify(input) + "\n"; }
__verb__("echo", { short: "Echo stdin as a JSON string", output: "text",
  fields: { input: { type: "stdin", help: "Any text" } } });

function lines(names) { return names === null ? [] : names.map((name, i) => ({ i: i + 1, name })); }
__verb__("lines", { short: "One row per line of stdin",
  fields: { names: { type: "stdin", format: "lines", default: ["(nothing piped)"], help: "Names, one per line" } } });

function config(cfg) { return JSON.stringify(cfg) + "\n"; }
__verb__("config", { short: "Echo one JSON value from stdin", output: "text",
  fields: { cfg: { type: "stdin", format: "json", required: true, help: "A JSON document" } } });

doc`---
verb: batch
---
Push events, read whole from stdin (one JSON object per line), 1000 per action call.`;
function batch(events, kind) {
  let n = 0;
  for (let i = 0; i < events.length; i += 1000) {
    const chunk = events.slice(i, i + 1000).map((e) => (kind && !e.type ? Object.assign({ type: kind }, e) : e));
    n += board().call("ingest", { events: chunk }).n;
  }
  return { pushed: n };
}
__verb__("batch", { short: "Push events: NDJSON on stdin",
  fields: {
    events: { type: "stdin", format: "ndjson", max: "1MiB", required: true, help: "Events, one JSON object per line: {type, data}" },
    kind: { help: "The type of events that give none" },
  } });

async function stream(events, max, ms) {
  let pushed = 0, batches = 0;
  for await (const chunk of events.batches({ max, ms })) {
    batches++;
    pushed += board().call("ingest", { events: chunk, batch: batches }).n;
    console.log("batch " + batches + ": " + chunk.length);
  }
  return { pushed, batches };
}
__verb__("stream", { short: "Push events as they come: NDJSON streamed from stdin",
  fields: {
    events: { type: "stdin", format: "ndjson", stream: true, help: "Events, one per line" },
    max: { type: "int", default: 3, help: "Events per batch" },
    ms: { type: "int", default: 300, help: "Hand a batch over this long after its first event" },
  } });

function stats() { return board().call("stats", {}); }
__verb__("stats", { short: "What the store holds", output: "text" });
function reset() { return board().call("reset", {}); }
__verb__("reset", { short: "Delete every event" });
