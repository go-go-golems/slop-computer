---
Title: '1. Push one event, watch it arrive'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
    - agent
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'The OG pushes an event with slop tap push/batch or the NDJSON route; it lands in the events table and a room tick refreshes ui.tail().'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 1 of Tap''s JS API: ingest and the live tail.'
WhenToUse: 'Reading the Tap API examples in order.'
---

# 1. Push one event, watch it arrive

**Level:** basics · **Shows:** the OG's CLI, the `events` table, the room tick, `ui.tail`

The OG (the coding agent that runs QEMU and instruments the kernel) has a single
command for sending data: `slop tap <store> push <type> <json>`. The event goes into one
SQL table, `events`, as a row with a sequence number, a timestamp, the run it belongs
to, and the JSON exactly as sent. Nothing about `mm.fault` needs to be declared first:
any type name and any JSON is accepted.

In the page, the smallest useful board is a live tail. `ui.tail()` with no query shows
every event, newest first. It updates without polling: once the actor has committed
the row, it emits a room `tick` that names the new `seq` and the event types it
contains, and the open pages re-run whatever reads those types.

![wireframe](01-push-and-tail.svg)

## The OG's side

```sh
# one event; --run groups events of one QEMU boot (default: the store's open run)
slop tap k1 push mm.fault '{"cpu":3,"addr":"0x7f3a","lat_us":41}' --run boot-17
# seq: 1042
# type: mm.fault

# tens per second: buffer in the harness and send a JSON array once a second
slop tap k1 batch "$(cat buf.json)"          # [{"type":"mm.fault","data":{…}}, …]

# a stream: the actor's HTTP route takes NDJSON (verbs cannot read stdin),
# with the same login the slop CLI uses, read from its credentials file
TOKEN=$(jq -r '.servers[.default].token' ~/.config/slop/credentials.json)
curl -sS -H "Authorization: Bearer $TOKEN" --data-binary @events.ndjson \
  http://apps.localhost:8080/tap/k1/api/events
```

## The page's side

```js
// boards/first.js: a board's source; the page evaluates it
dash('first')
  .title('Everything, as it arrives')
  .view(ui.tail().max(200))      // every type, newest first
  .register()
```

## Under the hood (the app's own files, for orientation)

```js
// sql/001_events.sql
//   CREATE TABLE events(seq INTEGER PRIMARY KEY, ts INTEGER NOT NULL, run TEXT,
//                       source TEXT, type TEXT NOT NULL, data TEXT NOT NULL);
//   CREATE INDEX events_type ON events(type, seq);
//   CREATE INDEX events_run  ON events(run, seq);

// actor.js: the push action (verbs and the HTTP route call the same code)
push: { requires: 'interact', run(ctx, { type, data, run }) {
  const seq = ingest(ctx, [{ type, data, run }]);        // INSERT; handlers follow in a reactor (ex. 9)
  room.emit('tick', { seq, types: { [type]: 1 } });       // sent after the commit
  return { seq, type };
} },

// verbs/index.js: what `slop tap k1 push` runs on the OG's machine
function push(type, json, run) {
  return require('slop').board().call('push', { type, data: JSON.parse(json), run });
}
__verb__('push', { short: 'Append one event', fields: {
  type: { argument: true }, json: { argument: true, default: '{}' }, run: { help: 'run id' } } });
```

## Notes

- The OG uses your own slop login on this machine: `slop auth login` once (`slop auth status`
  shows it), and every `slop tap …` call carries it, so the events are pushed as you. The
  NDJSON route takes the same token as a bearer; the mount's API policy turns that on
  (`"middleware": {"apiToken": {"required": true}}`, routes `["POST /api/events"]`).
  `$SLOP_TOKEN` overrides the stored login for one process. A separate, paired login
  for the OG (`use('agents').pair(...)`) is a later step, not needed locally.
- A tick is at most 4 KB and reaches only pages that are open. Pages that open later read
  the table, so nothing is lost: the log is the bus, and the room only signals new data.
- `slop tap k1 tail --type mm.fault -n 20` and `slop tap k1 types` give the OG the same
  view from the terminal.
