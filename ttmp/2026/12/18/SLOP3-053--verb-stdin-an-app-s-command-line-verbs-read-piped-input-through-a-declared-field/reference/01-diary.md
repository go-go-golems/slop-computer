---
Title: Diary
Ticket: SLOP3-053
Status: active
Topics:
    - cli
    - apps
    - goja
    - security
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological record of SLOP3-053: reading the app-verbs runtime and jsverbs, probing goja, designing the stdin field type, then building phase 1 (whole-value stdin) and phase 2 (streams)."
LastUpdated: 2026-12-18T15:05:00-05:00
WhatFor: "How verb stdin was designed and built, with the failures and decisions on the way."
WhenToUse: "Resuming SLOP3-053, or reviewing its PR."
---

# Diary

## Goal

Record how verb stdin was designed and built: what was asked, what in
`pkg/appverbs` and go-go-goja's jsverbs it builds on, which decisions were
taken and why, and how each phase was checked.

## Step 1: Reading the verbs runtime, probing goja, writing the design

I read the app-verbs runtime (`pkg/appverbs`), jsverbs in go-go-goja (scan,
binding, runtime, command), the CLI entry (`cmd/slop/cmds/appverbs.go`), the
server's `app.verb` path (`pkg/commands/appverbs.go`), the two help pages, and
Tap's verbs on its branch (read only), then probed goja for the async features
streaming would need. The outcome is the design doc
(`design-doc/01-verb-stdin-a-stdin-field-type-for-app-verbs.md`) and ten
tasks.

The decisive finding: jsverbs' `parseFieldMap` keeps only the keys it knows
(type, help, short, bind, section, default, choices, required, argument), so
`format`, `max` and `stream` never reach slop, and `glazedFieldType` rejects
`type: "stdin"`. But `ScanOptions.Parser` is a pluggable `SourceParser`, and
its `ParsedArg.Value` is the raw literal map: a wrapper can read the stdin
options and rewrite the field into an optional string before jsverbs sees it.

### Prompt Context

**User prompt (verbatim):** "ok cool, make a ticket to add stdin status as well, with design doc, and start in parallel or something" (to the lead agent, after asking "ohbtw, i saw that verbs don't support stdin, how would you add support for that? a separate capability?")

**Brief from the lead agent (verbatim goal):** "You are implementing ticket SLOP3-053 in the slop-computer repo … Goal: let an app's command-line verbs read piped stdin through a field the verb declares."

**Assistant interpretation:** Write the design (field type, not capability; formats; CLI rules; Values/MCP; streaming; security), commit it to main, then build phase 1 and, if it lands cleanly, phase 2 on `task/slop3-053-verb-stdin`, with tests, help pages, an e2e check on port 18381, a PR and this diary.

**Inferred user intent:** Tap's agent (SLOP3-052) should be able to run `qemu-trace | slop tap <store> batch` instead of curl with a token, without opening a hole in the verb sandbox.

### What I did

- Read `pkg/appverbs/appverbs.go` (Scan, Execute, Invoker, unwrap), `remote.go` (plainTypes, checkTypes, Values, coerce, InputSchema, Run, Cache), and the tests.
- Read jsverbs at `go-go-goja@v0.10.8-0.20261108231830-9d7ede7027c7/pkg/jsverbs`: `scan.go` (`parseFieldMap`, `handleVerb`, `namedObjectArgs`), `syntax.go` (`SourceParser`, `ParsedItem`, `ParsedArg`), `binding.go`, `runtime.go` (`InvokeInVM`, `buildArguments`, `callVerbInVM`), `command.go` (`glazedFieldType`, `buildFieldDefinition`).
- Read Glazed v1.4.3 `fields.FieldValue` (`Update` validates, `Value` is an exported field) and `values.Values.GetField`.
- Read `git show task/slop3-052-tap:apps/tap/verbs/index.js`: `batch` takes `--json` (array or NDJSON), 5000 per call, and its doc tells the agent to curl `/api/events` with `$TOKEN`.
- Found the server caps: `pkg/doors/api/api.go` `maxAPIBody = 96 << 20`, `pkg/doors/mcp/door.go` `maxBody = 96 << 20`.
- Wrote a throwaway goja probe (`pkg/appverbs/probe_tmp/probe_test.go` in the worktree, deleted after) testing `for await`, Go slices, async generators, `Symbol.asyncIterator`, and a host promise resolved from Go.
- `docmgr doc add` for the design doc and this diary; ten `docmgr task add`; `docmgr doc relate` for five files.

### Why

- A capability would gate the wrong layer (server, per store, admin-set); stdin is on the person's machine and the person consents by piping. The design doc's table spells this out.
- Wrapping the parser keeps the change inside slop: no go-go-goja PR and version bump. The upstream fix (keep unknown keys in `FieldSpec`) is an open question in the design.
- The stdin field stays a Glazed field (an optional string) so that jsverbs binds the parameter, the inline flag exists, and `InputSchema`/`Values` see it; the real value is set into the parsed values just before the call.

### What worked

- The probe, against goja `v0.0.0-20261103151521-97b96e1e55f5`:

  ```text
  for await compile: <nil>
  go slice: true | function | [{"a":2,"b":1},"x"] <nil>
  async generator: SyntaxError: SyntaxError: Async generators are not supported yet at 1:1
  Symbol.asyncIterator: symbol <nil>
  state=1 result=[1 2 3] n=4
  ```

  So `for await` over a host iterable works, and a promise from `vm.NewPromise()` resolved from Go while the VM is idle runs the continuation (goja's `runWrapped` calls `leave()`, which drains the job queue).

### What didn't work

- No failures in this step. One dead end considered and dropped: keeping stdin specs in a package-level map keyed by `*jsverbs.VerbSpec` (leaks with the server's registry cache, or needs `weak` pointers). A `Registry` type that embeds `*jsverbs.Registry` is simpler: no code outside `pkg/appverbs` names the jsverbs type.

### What I learned

- `InvokeInVM` returns a still-pending promise as `*goja.Promise`; slop's Invoker turns that into "the verb's promise never settled". That is the hook for the stream's host loop.
- `buildArguments` passes `fieldValue.Value` to `vm.ToValue`, which returns a `goja.Value` unchanged: a native JS array or a stream object can be put straight into the parsed values.
- The CLI installs no SIGINT handler for verbs (only `serve` and `dev` do).

### What was tricky to build

- Nothing built yet. The design question that took longest: what `max` means for a stream. A whole-value cap makes no sense for an hours-long pipe, so in a stream it bounds one record.

### What warrants a second pair of eyes

- The security section's inherited-stdin case: an app update adding a stdin field to a verb a script already calls with data on stdin.
- Whether optional stdin fields should read an inherited pipe at all (open question 1).

### What should be done in the future

- Upstream: `FieldSpec.Extra` (raw keys) in go-go-goja jsverbs.

### Code review instructions

- Read the design doc top to bottom; the API table and the CLI behaviour section are the contract the code follows.

### Technical details

- Default `max` 16 MiB, ceiling 64 MiB (under the 96 MiB request caps); stream records default 1 MiB.
- `batches({max, ms})`: max default 100 (1..10000), ms default 1000 (0 = size or end only).
