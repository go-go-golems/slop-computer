---
Title: '8. doc(): hover cards, autocomplete, highlights'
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
Summary: 'doc({}) and doc(c => …) on event types, queries, params, panels and methods; the doc object (summary, body, facts, fields, complete, highlights, examples, see) feeds hover cards, the editor''s autocomplete, row highlights and the agent''s context.'
LastUpdated: 2026-12-18T14:00:00-05:00
WhatFor: 'Example 8 of Tap''s JS API: one doc protocol for people, the editor and the agent.'
WhenToUse: 'Reading the Tap API examples in order; adding docs to types, queries or fragments.'
---

# 8. doc(): hover cards, autocomplete, highlights

**Level:** boards · **Shows:** docs on event types, inferred fields, `complete`, `highlights`, method docs, the three readers

Docs are data with one shape, and they have three readers. A **person** sees them as
hover cards (the ⓘ on a panel title, a parameter's label) and as highlighted rows. The
**editor** turns them into autocomplete and inline hints while a board's source is being
written. The **agent** reads them as YAML whenever it describes a board or a type
(example 16), so a well-documented type is one the agent uses correctly.

Event types have no declaration, so their docs come in layers. Tap infers fields from
the last 1,000 events (name, JSON type, range, example). The OG can describe its types
from the CLI. The person, or the agent, can add more in a board or in `types.js`. The
layers merge in that order, so a later layer wins, field by field.

![wireframe](08-docs.svg)

```js
// the OG, once, from its harness:
//   slop tap k1 describe mm.fault --summary "guest page fault, from the QEMU hook" \
//     --field cpu="vCPU index" --field lat_us="handler time, µs" --field addr="faulting address"

// types.js (a document like a board; evaluated before every board)
tap.type('mm.fault').doc(t => ({                             // ▶ when someone looks
  fields: {
    ...t.inferred(),                                         // cpu: int 0–7, addr: hex string, …
    lat_us: { unit: 'µs', note: `handler time · p95 ${t.p('lat_us', 95)}` },
  },
  complete: [                                                // extra entries for autocomplete
    { label: 'slow faults', insert: "tap.events('mm.fault').where(e => e.data.lat_us.gt(250))",
      detail: 'a query to start from' },
  ],
  see: ['boards/kernel-boot'],
}))

// on a panel: a card that explains the numbers now, and rows worth a look
ui.table(slow).id('slow')
  .doc({ summary: 'Faults over the threshold, slowest first.' })
  .doc(c => {
    const p95 = c.board.value('p95'), page = r => r.addr.slice(0, -3)   // 4 KiB pages
    return {
      facts: [`p95 now ${p95} µs; ${c.rows.length} rows`],
      highlights: c.rows.flatMap(r => [
        r.lat > 4 * p95 && { row: r, note: 'over 4× p95' },
        c.rows.some(o => o !== r && page(o) === page(r)) && { row: r, note: 'same page as another slow fault' },
      ].filter(Boolean)),
    }
  })

// on a method, inside a fragment (example 13): what autocomplete shows after "b.warn"
fragment('thresholds').method('warn', (b, v) => b.set('warn', v),
  { doc: { summary: 'Turn amber at or above this value.', examples: ['.warn(250)'] } })
```

## The doc object

| Key | Shown as | Read by |
|---|---|---|
| `summary` | the card's first line; the agent's one-line description | person, agent |
| `body` | Markdown under it | person, agent |
| `facts` | short live lines (usually from `doc(c => …)`) | person, agent |
| `fields` | the field list of a type or a query's columns; field autocomplete | editor, agent |
| `complete` | extra autocomplete entries `{label, insert, detail}` | editor |
| `highlights` | tinted rows or points with a note `{row \| point \| code, note, tone}` | person |
| `examples` | snippets in the card and in autocomplete details | person, editor, agent |
| `see` | links to boards, nodes (`kernel-boot/lat`), types | person, agent |

## Notes

- Built-in methods have docs too, so `ui.docs('chart.line')` lists `.x .y .split .rule
  .marks .yLabel .log .stack …` with a line each, and the Proxy's "Did you mean" errors
  quote the doc of the method they suggest.
- Completion inside a query lambda knows the type: after `tap.events('mm.fault').where(e => e.data.`
  the list comes from `mm.fault`'s fields, with units and live percentiles.
- A doc lambda that throws shows `doc failed: <message>` in the card; it never breaks
  the panel.
- `c.board.value('p95')` reads another node's current value by id: docs can relate panels.
