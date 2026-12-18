---
Title: '16. The agent looks around and saves what it finds'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - agent
    - frontend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'The in-page builder agent (agent capability) has one main tool, run_js, with ws in scope: ws.types/peek/rows/sql/describe to look, ws.save.query/note and ws.pin to keep results; results come back as YAML built from docs; writes ask first in Ask mode.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 16 of Tap''s JS API: the agent''s workspace object, reading data and docs, saving queries and snapshots.'
WhenToUse: 'Reading the Tap API examples in order; wiring or prompting the builder agent.'
---

# 16. The agent looks around and saves what it finds

**Level:** agent · **Shows:** the builder agent's `run_js` tool, `ws` for reading, YAML results built from docs, `ws.save.*`, `ws.pin`

The builder agent lives in a panel beside the board. It is an `agent` capability
session, and like Relay's agent, it works mostly through one tool, `run_js`, which runs
JavaScript in the page with the whole grammar in scope, plus `ws`, the **workspace**:
an object for looking at Tap and changing it. The agent writes the same `tap.events(...)`
queries a person writes, so whatever it learns by doing can be saved and reused by both.

Every `run_js` result goes back to the model as YAML (Grove's printer). Queries print
their rows, boards print their IR with docs, types print their inferred fields. The docs
of example 8 are what makes this cheap, because the agent reads a summary and fields
rather than raw rows. Saving is a write. In Ask mode (Relay's setting), every write
waits for the person's OK on the tool's card.

![wireframe](16-agent-explore.svg)

```js
// how Tap's page wires the agent (app code, shown once)
const session = await (await claude.use('agent')).open('tap:builder:' + board.name, {
  system: TAP_PROMPT + '\n\n' + ws.describe({ grammar: true, types: true, boards: true }),
  tools: [{ name: 'run_js', description: 'Run JavaScript with ws, tap, ui, param, handler, fragment, x in scope. Returns YAML.',
            inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
            execute: ({ code }) => ws.run(code, { mode: settings.mode }) }],     // Auto | Ask | Read-only
})
await session.send(text, { context: ws.describe({ board: board.name, params: true }) })   // live state per message
```

```js
// what the agent sends in run_js, for "what do the faults carry? save a query for the slow ones"
ws.types()
// mm.fault:     { n: 12408, rate: 38/s, source: og, fields: { cpu: int 0–7, addr: hex, lat_us: int µs p50 41 p95 212, ip: hex },
//                 summary: guest page fault, from the QEMU hook }
// sched.switch: { n: 98113, rate: 310/s, fields: { prev: int, next: int, cpu: int } }
// irq.enter:    { n: 6021, … }   irq.exit: { n: 6019, … }   boot.phase: { n: 14, … }

ws.peek('mm.fault', 2)
// - { seq: 1042, ts: 14:02:11.204, run: boot-17, data: { cpu: 3, addr: 0x7f3a, lat_us: 41, ip: 0xffffffff8102 } }
// - { seq: 1040, … }

await tap.events('mm.fault').where(e => e.data.lat_us.gt(250))
  .groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count() }).rows()
// - { cpu: 3, n: 211 }  - { cpu: 0, n: 40 }  - { cpu: 2, n: 38 }  - { cpu: 1, n: 12 }

ws.save.query('slow-faults',
  tap.events('mm.fault').where(e => e.data.lat_us.gt(250)).latest(50)
    .doc({ summary: 'Faults over 250 µs, newest first.', see: ['kernel-boot/slow'] }))
// saved queries/slow-faults (Ask mode: approved by you)

ws.pin(tap.query('slow-faults'), 'boot-17, cpu 3 hot spot')      // a frozen copy of the rows, with the IR
ws.save.note('cpu 3', 'cpu 3 has 5× the slow faults of the others in boot-17; same page range 0x7f3a…')
```

## Notes

- Reading: `ws.types()`, `ws.peek(type, n)`, `ws.sql(text, args)` (read-only, like `slop sql query`),
  `await q.rows()`, `ws.boards()`, `ws.describe(name)`, `ws.handlers()`, `ws.notes()`.
- Keeping: `ws.save.query(name, q)` makes `tap.query(name)` exist for every board and puts it
  in autocomplete with its doc; `ws.pin(q, title)` stores the rows now (they do not
  change); `ws.save.note(title, md)` is free text the agent and the person both see.
- The tool's result is cut at 16,000 characters (the agent capability's limit). `ws`
  prints at most 60 rows and says how many it left out, so the model asks for an
  aggregate instead of paging through raw events.
- Read-only mode (Relay's third setting) refuses `ws.save.*`, `ws.install`, and every
  mutation in the next example, with the reason, so the model can say what it would have done.
