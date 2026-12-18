---
Title: 'Verb stdin: a stdin field type for app verbs'
Ticket: SLOP3-053
Status: active
Topics:
    - cli
    - apps
    - goja
    - security
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/go/pkg/mod/github.com/go-go-golems/go-go-goja@v0.10.8-0.20261108231830-9d7ede7027c7/pkg/jsverbs/scan.go
      Note: parseFieldMap drops unknown field keys (format, max, stream), hence the parser wrapper
    - Path: repo://cmd/slop/cmds/appverbs.go
      Note: 'execute(): the CLI entry that passes stdin to appverbs.Execute'
    - Path: repo://pkg/appverbs/appverbs.go
      Note: 'Scan, Execute and the Invoker: where the stdin field is captured, resolved and handed to the verb'
    - Path: repo://pkg/appverbs/remote.go
      Note: checkTypes/plainTypes (why file fields are refused), Values and InputSchema (the MCP door)
    - Path: repo://pkg/appverbs/stdin.go
      Note: 'The stdin field: parser wrapper, formats, limits, resolve (flag, pipe, terminal, default), Values conversion, JS values built in Go'
    - Path: repo://pkg/appverbs/stdin_test.go
      Note: 'Phase 1 tests: formats, line-numbered errors, max, terminal, flag wins, help, scan refusals, Values, schema'
    - Path: repo://pkg/appverbs/stream.go
      Note: 'Phase 2: the stream object, reader goroutine, host loop (drive), batches, Ctrl-C'
    - Path: repo://pkg/doc/tutorials/04-app-verbs.md
      Note: The authoring tutorial to extend with the stdin field type
    - Path: repo://ttmp/2026/12/18/SLOP3-053--verb-stdin-an-app-s-command-line-verbs-read-piped-input-through-a-declared-field/scripts/03-e2e.sh
      Note: End-to-end check against a local server (transcript in 03-e2e.out)
ExternalSources: []
Summary: 'An app verb declares one field of type stdin (format text, lines, json or ndjson; a size cap; optionally a stream). The CLI reads piped input into that field only, never a terminal; MCP and app.verb pass it as an ordinary JSON value. Not a capability: the person consents by piping.'
LastUpdated: 2026-12-18T15:00:00-05:00
WhatFor: Deciding and building how app verbs take piped input (qemu-trace | slop tap <store> batch).
WhenToUse: Read before changing pkg/appverbs stdin handling, or writing a verb that reads stdin.
---

# Verb stdin: a stdin field type for app verbs

## Status

Phases 1 and 2 are built on `task/slop3-053-verb-stdin` (commits `9caf8b53`
phase 1, `3cf0ebbb` streams, `3e575ec9` help pages, `c2180f4b` Ctrl-C), with
unit tests and an end-to-end check (`scripts/03-e2e.sh`, transcript
`scripts/03-e2e.out`). The sections below are the design as built. Where
building changed the plan:

| Planned | Built, and why |
| --- | --- |
| JSON handed to the VM's `JSON.parse` | Values are built in Go (`jsonValue`: `NewObject`, `DefineDataProperty`, `NewArray`), with the same result (key order kept, `__proto__` an own property). A stream's `next()` runs inside goja's for-await step (`_asyncIterNext`), which captures `vm.stack` around the call; any nested call into the VM (`JSON.parse`, a promise's resolve function) can shrink the stack under it and panic with "index out of range". |
| `next()` always returns a promise | `next()` returns the plain `{value, done}` object when it can answer at once (`for await` awaits any value), throws when the answer is an error, and returns a pending promise only when it must wait. Only the host loop, with the VM idle, settles promises. |
| Ctrl-C: catch the first, let the second kill | Glazed runs every command under `signal.NotifyContext(os.Interrupt, SIGTERM)` and swallows `context.Canceled`, so the first Ctrl-C cancelled the verb and exited 0 with nothing pushed (found by the e2e check). A live stream now runs on a context that forwards every end of the command's context except the `"interrupt signal received"` cause; its own handler ends the input on the first Ctrl-C and stops the verb on the second. |
| Error text `stdin line 17: …` | `stdin, line 17, column 5: …` (`the value, line 2, …` for the flag and JSON values). |
| A batch closes at `max` records or `ms` | Also at 16 MiB of records, so `max: 10000` of 1 MiB records cannot hold 10 GB. |
| Empty pipe for a required stream refused | A stream cannot tell an empty pipe without reading, so it ends at once with no records; only a terminal is refused up front. |

## Executive summary

App verbs (`slop <alias> <store> <verb> …`) are JavaScript functions an app
ships; the CLI downloads them and runs them in a sandboxed goja runtime. Today
they take flags and positional arguments only: no files, no network, no
stdin. A coding agent that wants to push telemetry into Tap
(`slop tap <store> batch`) has to paste the events into `--json '[…]'`, or
fall back to `curl` with the CLI token against an HTTP route.

This ticket adds **one new field type, `stdin`**, that a verb declares like
any other field:

```js
function batch(events, run) { … }   // events: what the CLI read from stdin, parsed
__verb__("batch", { fields: {
  events: { type: "stdin", format: "ndjson", max: "64MiB", help: "Events, one JSON object per line" },
  run: { help: "The run, for events that name none" } } })
```

The CLI reads standard input **only** for a verb that declares such a field,
**only** into that field, and **never** from a terminal. The data is parsed in
one of four formats (`text`, `lines`, `json`, `ndjson`) with errors that name
the line, and is capped in size. Through MCP and `slop app verb --values`, the
field is an ordinary JSON value. Phase 2 adds `stream: true`: the argument
becomes an async iterable with host-side batching
(`for await (const b of events.batches({ max: 500, ms: 250 }))`), for pipes
that run for hours.

It is **not** an `app.json` capability. Capabilities gate what a store's page
and actor do on the server, with policy cells an admin sets. Verbs run on the
person's machine, and the person consents to the data by piping it in.

## Problem statement

1. **Agents and scripts produce data on stdout.** `qemu-trace`, `jq`, `grep`,
   a test runner: all write lines. The natural way to hand that to an app is a
   pipe: `qemu-trace | slop tap <store> batch`, or a file:
   `slop tap <store> batch < events.ndjson`. Neither works today.
2. **Flags do not scale.** `--json '[…]'` hits the shell's argument limit
   (ARG_MAX, about 2 MiB on Linux and less per argument), needs quoting, and
   puts the payload in `ps` output and shell history.
3. **The workaround leaks the token.** Tap's verbs tell the agent to
   `curl -H "Authorization: Bearer $TOKEN" --data-binary @events.ndjson
   $STORE_URL/api/events`. The agent has to find and print the CLI token, and
   the app has to build and maintain an HTTP route that duplicates its verb.
4. **File fields are refused, for good reason.** Glazed has file-reading
   field types (`file`, `stringFromFile`, `objectFromFile`, …).
   `checkTypes` in `pkg/appverbs/remote.go` refuses them: verb code is
   downloaded from a server and written by app authors, and a file field
   would let that code choose a path on the person's machine (a default of
   `~/.ssh/id_ed25519`, say) and send what it reads to the store.

What is needed is a way for the **person** to hand bytes to a verb, without
the verb gaining any way to choose what to read.

## Decision: a field type, not a capability

| | Capability in `app.json` | Field type on the verb |
| --- | --- | --- |
| Where it is enforced | Server, per store, with policy cells (`slop help capabilities`) | CLI, per invocation |
| Who consents | An admin, once, for every user of the store | The person running the command, each time, by piping |
| What it would gate | Something the page or actor does on the server | Something the CLI does on the person's machine |
| Granularity | Whole app | One field of one verb |
| Discoverability | `slop app status` | `--help` of the verb |

A capability would be the wrong layer. The server never sees stdin; the
CLI does. An admin granting "stdin" to an app would mean nothing to the
person at the terminal, and a person piping data into a command has already
made the only decision that matters. The pattern follows Unix: `jq`, `sort`
and `psql` need no permission to read their stdin, because the shell, not
the program, decides what stdin is.

A field type also gives the other doors a natural meaning: an MCP client or
`slop app verb --values` sends the field's value as JSON, exactly like any
other field. No second code path in the verb.

## The API by example

### Declaring a stdin field

```js
// verbs/index.js of an app with alias "tap"
function batch(events, run) {
  const b = require("slop").board();
  let n = 0;
  for (let i = 0; i < events.length; i += 5000) {          // the actor takes 5000 per call
    const chunk = events.slice(i, i + 5000).map(e => (e.run || !run) ? e : Object.assign({ run }, e));
    n += b.call("batch", { events: chunk, source: "cli" }).n;
  }
  return { pushed: n };
}
__verb__("batch", {
  short: "Push events: NDJSON on stdin",
  fields: {
    events: { type: "stdin", format: "ndjson", max: "64MiB", required: true,
              help: "Events, one JSON object per line: {type, data, run?, ts?}" },
    run: { help: "The run, for events that name none" },
  },
});
```

```sh
qemu-trace --json | slop tap lab batch --run boot-17
slop tap lab batch < events.ndjson
slop tap lab batch --events '{"type":"og.note","data":{"text":"hi"}}'   # inline, same format
```

### Field options

| Option | Values | Default | Meaning |
| --- | --- | --- | --- |
| `type` | `"stdin"` | | Marks the field. At most one per verb. |
| `format` | `text`, `lines`, `json`, `ndjson` | `text` | How the bytes are parsed (below). |
| `max` | a number of bytes, or `"512KiB"`, `"16MiB"`, `"1GB"`… | `16MiB` (stream: `1MiB` per record) | The most the CLI reads. Above the ceiling (64 MiB) the scan fails. |
| `required` | `true`/`false` | `false` | Nothing piped (a terminal, or an empty pipe) is an error. |
| `default` | a value of the format's shape | none (`null`) | The value when nothing is piped and no flag is given. |
| `stream` | `true`/`false` | `false` | Phase 2: an async iterable instead of a value (`lines` and `ndjson` only). |
| `help` | string | | The flag's help; the CLI adds where the value comes from. |
| `short` | one letter | | Shorthand of the inline flag. |

Refused on a stdin field, with a scan error naming the verb and field:
`argument` (stdin is not a positional word), `bind`, `section`, `choices`, a
`max` above the ceiling or not a size, an unknown `format`, `stream` with
`text` or `json`, a `default` of the wrong shape, a second stdin field on one
verb, and a stdin field in a shared `__section__` (sections are shared between
verbs; stdin belongs to one).

### Formats

| Format | JavaScript value | Parsing | Error example |
| --- | --- | --- | --- |
| `text` | one string, exactly the bytes (trailing newline kept) | must be UTF-8 | `note: --text: stdin is not UTF-8 text (byte 1031)` |
| `lines` | array of strings | split on `\n`, a trailing `\r` dropped from each, the final empty line after a trailing newline dropped; blank lines in the middle kept | `hits: --names: stdin, line 2: not UTF-8 text (byte 5)`; in a stream `stdin, line 3 is over 1MiB, the verb's max for one record` |
| `json` | one JSON value | the whole input is one value; whitespace around it allowed | `config: --cfg: stdin, line 3, column 7: invalid character '2' after object key` |
| `ndjson` | array of JSON values | one value per line; blank lines skipped | `batch: --events: stdin, line 2, column 10: invalid character 'o' looking for beginning of value` |

JSON is checked in Go (`encoding/json`, which reports the byte offset, turned
into line and column), then built into native JavaScript values in Go, as
`JSON.parse` would make them: objects keep their key order (wrapped Go maps
would not), and `__proto__` is an own property. (Not `JSON.parse` itself: see
Status.)

## CLI behaviour

### Where the value comes from

In order:

1. **The inline flag.** The field still has its flag (`--events`), and its
   text is parsed exactly as stdin would be. When the flag is given, **stdin
   is not read at all**.
2. **Standard input,** when it is not a terminal: read to EOF, at most `max`
   bytes.
3. **Nothing:** stdin is a terminal, or the pipe was empty (zero bytes, as
   with `< /dev/null` or a closed stdin in CI). Then a required field is an
   error, an optional one gets its `default`, or `null` without one.

Why accept the inline flag:

- **Parity with the other doors.** MCP and `--values` send the field as a
  value; the flag is the command-line spelling of the same thing, so a verb
  is testable without a pipe and an agent's one-liner stays one line.
- **It already exists.** jsverbs makes a flag for every field; hiding it
  would be extra code to remove a useful door.
- **An escape hatch for inherited stdin.** A script whose stdin is not meant
  for the verb can pass the flag (`--events ''` for an empty list) and the CLI
  will not touch stdin.
- Large payloads still belong on stdin: the help says so, and ARG_MAX makes
  it so.

Both a pipe and the flag: the flag wins, stdin is left unread. The CLI cannot
tell whether a pipe holds data without reading it, and reading could block on
an inherited pipe that never closes.

### Terminal

Stdin that is a terminal is never read for a stdin field (`golang.org/x/term`
`IsTerminal` on the file descriptor). A verb can therefore never prompt for or
capture what the person types. For a required field the error says how to
give the input:

```text
error: batch reads --events from stdin (NDJSON, one JSON value per line), and stdin is a terminal: pipe it in (… | slop tap lab batch), redirect a file (slop tap lab batch < file), or pass --events '<ndjson>'
```

A person who wants to type input can do `cat | slop …` and end with Ctrl-D.

### Limits

- `max` defaults to **16 MiB**; a verb may declare up to the **64 MiB**
  ceiling (one `actor.call` body is at most 96 MiB on the server, so a verb
  can still forward a full input in one call if the actor accepts it).
- Input above `max` is an error, never a silent truncation:
  `error: batch: --events: stdin is over 16MiB, the verb's max (split the input)`.
- The inline flag's text is held to the same `max`.
- In a stream (phase 2) `max` bounds **one record** (default 1 MiB): a stream
  has no total, since it may run for hours.

### Help

`--help` says the verb reads stdin, in which format and up to what size, and
the flag's own help says the same in short:

```text
Push events: NDJSON on stdin

Stdin: --events is read from standard input: NDJSON, one JSON value per line, at most 64MiB.
Pipe it in or redirect a file (… | slop … batch, or batch < file); --events '<ndjson>' gives it inline, and stdin is then not read. A terminal is never read. Required.

Flags:
      --events string   Events, one JSON object per line (stdin, ndjson) - <string>
      --run string      The run, for events that name none - <string>
```

### Errors

All errors carry the verb's path and the flag name, so a person or an agent
can find the field: `batch: --events: stdin, line 17, column 5: …`. Format errors name
the line (and column for `json`). Exit status is 1, as for every verb error.

## The Values / MCP path

`app.verb` (MCP tools, `slop app verb <store> <verb> --values '{…}'`) runs a
verb on the server with JSON values; there is no stdin there. A stdin field is
an ordinary value:

| Format | JSON value taken | Also taken |
| --- | --- | --- |
| `text` | a string | |
| `lines` | an array of strings | a string, split into lines as stdin would be |
| `json` | any JSON value (a string is the JSON string) | |
| `ndjson` | an array of JSON values | a string, parsed as NDJSON |

`required` and `default` apply as on the command line. The tool's JSON schema
(`InputSchema`) types the property accordingly (string, array of strings,
array, or any), and its description says "on the command line, read from
stdin". The server's request cap (96 MiB per JSON-RPC message or API body)
bounds the value; `max` applies to string forms.

A `stream: true` field given as an array is a stream over that array: the
same verb code (`for await … of events.batches(…)`) works through MCP.

## Phase 2: streaming

### API

```js
async function batch(events, run) {
  const b = require("slop").board();
  let n = 0;
  for await (const chunk of events.batches({ max: 500, ms: 250 })) {
    n += b.call("batch", { events: chunk, run, source: "cli" }).n;
  }
  return { pushed: n };
}
__verb__("batch", { fields: {
  events: { type: "stdin", format: "ndjson", stream: true, help: "Events, one per line" },
  run: { help: "…" } } })
```

| Member | What it does |
| --- | --- |
| `events[Symbol.asyncIterator]()` | `for await (const e of events)`: one record at a time. |
| `events.batches({ max, ms })` | An async iterable of arrays: a batch is handed over when it holds `max` records (default 100, at most 10000), when `ms` milliseconds (default 1000, 0 = never) have passed since its first record arrived, or at the end of input. |

Only one iteration may consume the stream: starting a second one throws.
Breaking out of `for await` (or `return()`) stops it; the rest of stdin is not
read.

### Why the host batches

Verbs have no timers (`setTimeout` is undefined; goja has no event loop of its
own here), and goja does not support async generators, so a verb cannot
write "flush every 250 ms" itself. The host does it: the time-based flush
lives in Go, where timers are cheap and the verb's sandbox is unchanged.

### How it runs in goja

Today `Invoker` creates a bare `goja.Runtime` and calls
`jsverbs.Registry.InvokeInVM`. A promise is inspected after the call
returns, when goja has already run the jobs the call queued: an `async` verb
that only awaits synchronous work (`b.call` blocks) has settled by then.
A promise still pending is an error: "the verb's promise never settled".
That is what the tutorial means by "its promise must settle before it
returns".

A stream needs a promise to wait on something outside the VM: the next line
of stdin. The design keeps one goroutine owning the VM and adds a small
host loop:

```text
reader goroutine                       VM goroutine (the invoker)
----------------                       --------------------------
read line ── parse/validate (Go) ──▶   chan records (bounded: backpressure on the pipe)
EOF / error ─────────────────────▶     closed, with the error

                                       InvokeInVM(verb) ─▶ pending promise P
                                       loop while P pending:
                                         if no next() is waiting: error "never settled"
                                         wait: record | batch deadline | EOF | ctx done
                                         resolve the waiting next() (vm.NewPromise's resolve)
                                           └─ goja runs the queued jobs: the verb runs on
                                              until it awaits the stream again or returns
                                       P fulfilled → its value; rejected → its error
```

- `vm.NewPromise()`'s resolve function, called from Go while the VM is idle,
  runs goja's job queue before it returns (`runWrapped` → `leave`), so the
  verb's continuation runs synchronously on the VM goroutine. No goja call is
  ever made from the reader goroutine.
- `next()` answers at once when a record or a due batch is buffered, by
  returning the plain `{value, done}` object (`for await` awaits any value),
  and throws when the answer is an error; it returns a pending promise only
  when it must wait. It makes no call into the VM: goja's for-await step
  captures `vm.stack` around `next()`, and a nested call (a resolve function,
  `JSON.parse`) can shrink the stack under it (a panic, "index out of
  range", seen in the first test run).
- While the verb is inside a synchronous `b.call`, the reader keeps filling
  the bounded channel (1024 records); when it is full the reader blocks, and
  so does the producer on the other end of the pipe.
- A batch deadline runs from its first record's arrival, so a verb busy in a
  long `b.call` gets an already-due batch at once on its next `next()`.
- Cancellation: the invoker's context interrupts the VM (as today) and ends
  the host loop. The remote path keeps its 4-minute `AppVerbTimeout`.
- A bad line (invalid JSON, a record over `max`, a read error) rejects the
  waiting `next()` with an `Error` whose `code` is `invalid_argument`; records
  before it were delivered. The verb may catch it; uncaught, the CLI prints
  it with the line number.
- Ctrl-C: SIGINT reaches the whole foreground process group, so the producer
  dies too. The first SIGINT during a live stream ends the input as at EOF:
  the records that arrived and the last partial batch reach the verb, which
  returns normally. A second SIGINT stops the verb ("stopped by a second
  Ctrl-C", exit 1). Glazed cancels every command's context on SIGINT (and
  exits 0 on `context.Canceled`), so a live stream runs on a context that
  forwards every other end of the command's context (SIGTERM, deadlines) but
  not that one; the stream's handler is installed when the stream is made, so
  no Ctrl-C is lost before the first `next()`.

Probe (`go test` against goja `v0.0.0-20261103151521-97b96e1e55f5`, see the
diary): `for await` over a host iterable compiles and runs; async generators
are refused ("Async generators are not supported yet"); a host promise
resolved from Go drives the loop to completion.

## Security

### Why stdin is acceptable where files are not

A file field lets **the verb** choose what is read: the path is in the
verb's code (a default) or in a flag whose meaning the person may not check.
Stdin lets **the person** choose: the shell opens `< events.ndjson`, or the
producer on the left of the pipe writes the bytes. The verb cannot name a
path, cannot read stdin unless it declared the field (and `--help` says so),
cannot read a terminal, and reads at most `max` bytes, once, into one field.
Handing data to a verb through stdin is the same act of trust as handing it
as a flag value: the person passes it explicitly.

### What a malicious verb could do with stdin

- **Only what is piped.** It sees the bytes the person piped and can send them
  to the store's actor (whose author is the same app author). Piping a secret
  into a verb gives the secret to the app, as passing it in a flag would.
- **Not the terminal.** A terminal is never read, so a verb cannot prompt for
  a password or capture keystrokes.
- **Inherited stdin in scripts.** In
  `while read x; do slop tl s add "$x"; done < names.txt`, a verb with a stdin
  field would consume the loop's input (the `ssh -n` problem). Verbs without
  a stdin field never read stdin, so today's scripts are unaffected. The
  residual risk: an app update adds a stdin field to a verb a script already
  calls with sensitive data on its inherited stdin; a "follow" alias picks the
  update up silently. Mitigations: the field shows in `--help`; pinned aliases
  (`slop alias add x store:<s>`) do not change under a script; `< /dev/null`
  or the inline flag keep stdin out. Accepted and documented.
- **Hanging.** An optional stdin field reads an inherited pipe that never
  closes until it closes. Same mitigations; see open questions.

### Size and DoS

- Whole-value formats read at most `max` (≤ 64 MiB) and fail above it;
  parsing into JavaScript values costs a small multiple of that.
- A stream holds at most 1024 records of at most `max` (≤ 64 MiB, default
  1 MiB) each, plus the batch the verb holds.
- JSON nesting is bounded by `encoding/json` (depth 10000) before goja parses
  it.
- The verb can still loop forever or call actions in a loop, as today; the
  person stops it with Ctrl-C, and the server's rate limits apply to the
  calls.
- On the server (`app.verb`), the value is part of the request, already capped
  (96 MiB), and the verb is bounded by `AppVerbTimeout`.

## Implementation plan

| Step | Files | What |
| --- | --- | --- |
| 1 | `pkg/appverbs/stdin.go` (new) | `stdinField` (format, max, required, default, stream); a `jsverbs.SourceParser` wrapper that reads each `__verb__`'s field literals, records `type: "stdin"` fields and rewrites them to plain optional string fields for jsverbs and Glazed (jsverbs' `FieldSpec` drops unknown keys such as `format`); validation; size parsing; format parsing with line numbers; help text; Values conversion; JS conversion. |
| 2 | `pkg/appverbs/appverbs.go` | `Registry` wraps `*jsverbs.Registry` with each verb's stdin field; `Scan` installs the parser and validates; `Execute` takes options (`WithStdin`); the invoker resolves the field (flag, stdin, default) before the call. |
| 3 | `pkg/appverbs/remote.go` | `Values` converts a stdin field's JSON value; `InputSchema` types it; `Cache` holds `*Registry`. |
| 4 | `cmd/slop/cmds/appverbs.go`, `go.mod` | Pass `cmd.InOrStdin()` and whether it is a terminal (`golang.org/x/term`, already an indirect dependency). |
| 5 | `pkg/appverbs/stdin_test.go` | Formats, line-numbered errors, terminal, empty pipe, flag over stdin, max, help, scan refusals, Values, schema. |
| 6 | `pkg/appverbs/stream.go`, `stream_test.go` | Phase 2: the stream object, reader goroutine, host loop, batches, SIGINT. |
| 7 | `pkg/doc/tutorials/04-app-verbs.md`, `pkg/doc/topics/41-using-app-verbs.md` | The field type, formats, limits, streaming; troubleshooting rows. |
| 8 | e2e | A local server on port 18381, a tiny app with a stdin verb, piped input. Scripts in the ticket's `scripts/`. |

## Test plan

- Unit (in `pkg/appverbs`): each format from a pipe, from the flag, and from
  `Values`; line and column in errors; `max` exceeded (pipe and flag); a
  terminal with a required and with an optional field; an empty pipe; the
  flag wins over a pipe (the pipe is not read); a verb without a stdin field
  never reads stdin; `--help` text; scan refusals (two stdin fields,
  `argument`, bad format, `max` over the ceiling, `stream` with `json`, a
  stdin field in a section); `InputSchema` types; TypeScript verb files.
- Stream: records one by one; batches by size; batches by time with a slow
  reader; EOF flushes the last partial batch; a bad line rejects with the
  line number and earlier records arrive; `break` stops reading; a verb that
  never awaits the stream; cancellation; a stream field through `Values`.
- e2e: `slop serve --local` on 18381, a test app pushed with a stdin verb,
  `printf … | slop on <store> …`, `< file`, terminal refusal (`script`), the
  MCP-style `slop app verb … --values`.

## Open questions

1. **Optional field on an inherited pipe.** Reading a non-terminal stdin for an
   optional field can hang under harnesses that leave stdin open. Keep the
   implicit read (Unix-like, what `jq` does), or read for an optional field
   only when asked (`--events -`)? This design keeps the implicit read and
   documents `< /dev/null` and the flag.
2. **`text` and the trailing newline.** Kept exactly (`echo hi |` gives
   `"hi\n"`). Strip one trailing newline instead, as shells do for `$(…)`?
3. **Upstream.** jsverbs' `FieldSpec` drops unknown keys, so slop wraps the
   parser to read `format`, `max`, `stream`. A `FieldSpec.Extra map[string]any`
   in go-go-goja would remove the wrapper.
4. **A notice on stderr** ("reading --events from stdin…") when the CLI
   starts reading a pipe? Useful for a person wondering why a command waits;
   noise for agents. Not done.
5. **Ceiling.** 64 MiB for whole values; is a larger one needed before people
   switch to `stream`?
6. **Ctrl-C on every other verb exits 0** (found while building, not
   changed). Glazed's `signal.NotifyContext` cancels the command's context on
   SIGINT and treats `context.Canceled` as success, so an interrupted app verb
   prints nothing and exits 0. Should app verbs report "interrupted" and exit
   130? Out of scope here; streams handle it themselves.
