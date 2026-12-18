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

## Step 2: The disk is full; Go builds move to /dev/shm

Right after the design commit, every shell command started failing: the root
volume (which holds `/tmp`, `/home` and the Go cache) had 0 MB free, then
hovered around 43–53 MB of 1.8 TB. Nothing of mine was large; `/tmp` held
other sessions' work (`ctk-perf12-*` at ~530 MB each, `gate-analysis.*`, …).
I deleted nothing outside my own files. Instead, Go's cache and temp
directory, the e2e binary and the server's data all live in RAM-backed
`/dev/shm/slop3-053` (32 GB free), so the build writes almost nothing to disk.
The lead agent confirmed the disk state in a message and asked that it be
recorded and reported.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Keep working without making the disk situation worse; do not delete others' files.
**Inferred user intent:** Progress on the ticket without risking the machine or other agents' work.

### What I did

- `df -h / /tmp /home` (written to a file in the worktree and read back, since Bash output itself goes through `/tmp`): `/dev/mapper/ubuntu--vg-ubuntu--lv 1.8T 1.8T 43M 100% /`.
- Sampled free space four times over a minute: 53M, 53M, 51M, 50M. Not recovering on its own.
- `df -h /dev/shm`: `tmpfs 32G 17M 32G 1%`; `free -g`: 45 GB available.
- From then on, every Go command ran with `GOCACHE=/dev/shm/slop3-053/gocache GOTMPDIR=/dev/shm/slop3-053/gotmp TMPDIR=/dev/shm/slop3-053/tmp` (and `GOLANGCI_LINT_CACHE` there too).

### What didn't work

- The first symptom: a Python heredoc edit of `pkg/appverbs/stdin.go` silently did not apply (bash writes heredocs to `$TMPDIR`); the harness reported `Disk full: this computer's volume holding /tmp/claude-1000 … has 0 MB free`. The file was intact (checked with Read); I redid the edits with the Edit tool.

### What I learned

- A cold Go cache for `./pkg/appverbs` took 64 s (`224.17s user`) in `/dev/shm`; later builds were incremental.

### What warrants a second pair of eyes

- The machine needs space freed by its owner; `~/.cache/go-build` alone is 5.5 GB.

### What should be done in the future

- Delete `/dev/shm/slop3-053` when the ticket is done (RAM).

## Step 3: Phase 1, a stdin field read whole

Phase 1 adds the `stdin` field type: the parser wrapper, the `Registry`
wrapper, resolution on the command line (flag, pipe, terminal, default),
the Values/MCP conversion, the schema, help text and the CLI wiring. 13 new
tests; all of `pkg/appverbs`, `cmd/slop/cmds`, `pkg/commands`, `pkg/host`
pass.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Commit (code):** `9caf8b53` — "SLOP3-053: app verbs read piped stdin through a declared stdin field"

### What I did

- `pkg/appverbs/stdin.go` (new): `StdinField`, `Stdin`, `stdinParser` (wraps `jsverbs.DefaultSourceParser()`; for each `__verb__` field with `type: "stdin"` it records format/max/required/default/stream and rewrites the literal map to `type: "string"`, dropping `required` and `default`, so Glazed sees an optional string flag), `parseSize`/`formatSize`, `cliName` (a copy of jsverbs' unexported kebab case, checked by `TestStdinCamelCaseFlag`), `stdinHelp`, `parse` per format with `oneJSON`/`jsonError` positions, `fromValue` (JSON values), `fromStdin` (`io.LimitReader(max+1)`), `resolve`, `toJS`, `setValue`, `schema`.
- `pkg/appverbs/appverbs.go`: `Registry{*jsverbs.Registry; stdin map[*VerbSpec]*StdinField}`; `Scan` sets `opts.Parser`, refuses two stdin fields on one verb, calls `stdinHelp`; `Execute(..., opts ...Option)` with `WithStdin`; `invoker` resolves the field before the VM exists and puts the JS value into the parsed values.
- `pkg/appverbs/remote.go`: `Values`, `InputSchema`, `Run`, `Cache` take `*Registry`; `Values` converts the stdin field and applies required/default.
- `cmd/slop/cmds/appverbs.go`: `appverbs.WithStdin(stdinOf(cmd.InOrStdin()))`, `term.IsTerminal` on an `*os.File`. `go.mod`: `golang.org/x/term` direct.
- `pkg/appverbs/stdin_test.go`: formats, errors with positions, max (pipe and flag), terminal/empty/no stdin, flag wins without reading (`reads` counts Read calls), other verbs never read, `--help` never reads, help text, scan refusals and sizes, camelCase flag, Values and schema, TypeScript.

### Why

- Keeping the field a Glazed string field means jsverbs binds the parameter, the inline flag exists for free, and `InputSchema`/`Values` find it; the real value replaces it in the parsed values right before the call (`buildArguments` passes a `goja.Value` through `vm.ToValue` unchanged).
- `Registry` instead of a global map keyed by `*VerbSpec`: the server's `Cache` evicts registries, and a global map would keep them.

### What worked

- `go test -tags sqlite_fts5 ./pkg/appverbs/... ./cmd/... ./pkg/commands/ ./pkg/host/` → all `ok` (cmd/slop/cmds 49.6 s, pkg/host 53.1 s).

### What didn't work

- First run, three failures:
  - `ndjson "{\"a\":1\n": … column 6: unexpected end of JSON input, want … column 7` — an input cut short should point one past its last byte; `at()` now clamps to `len(data)+1`.
  - `empty flag: <nil> "{\"events\":[],\"run\":null}\n"` and the same for Values: an optional flag that is not given is `null` in JavaScript (jsverbs passes the missing value through `vm.ToValue(nil)`), not `undefined`. The tests were wrong, not the code.

### What I learned

- Glazed takes only `Changed` flags (`fields/cobra.go:435`), so an absent `--events` leaves no value and an explicit `--events ''` is a real empty value.

### What was tricky to build

- Error text that reads well from three sources (stdin, the flag, a JSON value): `parse(data, where)` formats `"<where>, line L, column C: msg"`; `record()` returns errors that begin with the punctuation that follows `line N`.

### What warrants a second pair of eyes

- `cliName` duplicates jsverbs' `kebabCase`; a change upstream would break the flag lookup (the test would catch it).
- `setValue` writes `FieldValue.Value` directly, bypassing Glazed's `CheckValueValidity` on purpose (the value is a `goja.Value` or an `*input`).

### Code review instructions

- Start at `Scan` and `invoker` in `pkg/appverbs/appverbs.go`, then `stdinParser.verb` and `StdinField.resolve` in `stdin.go`.
- `go test -tags sqlite_fts5 ./pkg/appverbs/ -run Stdin -v`.

## Step 4: Phase 2, streams, and a goja re-entrancy panic

`stream: true` makes the parameter an async iterable with host-side
batching. The first test run panicked inside goja; the cause was calling
into the VM from inside `next()`. `next()` now makes no VM calls, and JSON
values are built in Go.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Commit (code):** `3cf0ebbb` — "SLOP3-053: stdin streams: stream: true makes the field an async iterable"; help pages `3e575ec9`.

### What I did

- `pkg/appverbs/stream.go` (new): `stream` (fixed records, or live stdin read by a goroutine into a 1024-record channel), `readLine` (per-record cap), `answer` (one record or a due batch: `max` records, 16 MiB, `ms` since the first record arrived, or the end), `next`, `iterator` (once only), `object` (`[Symbol.asyncIterator]`, `batches({max, ms})`, `format`), `drive` (the host loop), `settled`.
- `appverbs.go`: `thrown()` factored out of `unwrapException` so a rejected promise keeps its `.code`; the invoker drives a pending promise when the verb has a stream.
- `stream_test.go`: records, batches by size and by time (a slow `io.Pipe` writer), fixed streams (flag, value, default, nothing), required at a terminal, a bad line caught and uncaught, a record over max, `break` with the pipe still open, a verb stuck on another promise, iterating twice, context deadline, Ctrl-C via a `notify` hook, 5000 records through the channel.
- Help pages: `pkg/doc/tutorials/04-app-verbs.md` ("Reading stdin", "Streams", troubleshooting rows) and `pkg/doc/topics/41-using-app-verbs.md` ("Piping input into a verb", troubleshooting rows).

### What didn't work

- `each: --events: Symbol.asyncIterator is missing`: `vm.Get("Symbol")…Get("asyncIterator").Export()` is not a `*goja.Symbol`. Fixed with goja's exported `goja.SymAsyncIterator`.
- Then every stream test panicked:

  ```text
  panic: runtime error: index out of range [4] with length 4 [recovered, repanicked]
  github.com/dop251/goja._asyncIterNext.exec({}, 0x1cbd07a38000)
  	…/goja@v0.0.0-20261103151521-97b96e1e55f5/vm.go:5227 +0x230
  ```

  `_asyncIterNext` does `vm.stack.expand(vm.sp + 1)`, then `vm.stack[vm.sp] = iter.next(…)`, `vm.sp++`, `vm.stack[vm.sp] = await`. My `next()` called a promise's resolve function (a JS call) when it could answer at once; that nested call changed `len(vm.stack)` under the step. The Step 1 probe had passed only because it always resolved later, from the host. Fix: `next()` returns the plain `{value, done}` object when it can answer (`for await` awaits any value), throws for an error, and creates a pending promise (no JS call) only when it must wait; JSON values are built with `NewObject`/`DefineDataProperty`/`NewArray` (`jsonValue` in `stdin.go`) instead of calling `JSON.parse`.
- `required: need reads --events …, and there is no stdin` where a terminal was meant: the message checked "no reader" before "terminal". Reordered.
- golangci-lint (repo config) flagged six findings in the new code (named returns ×3, `max` shadowing ×2, a De Morgan suggestion); fixed. Pre-existing findings elsewhere in `cmd/slop/cmds` were left alone.

### What I learned

- goja's async iteration protocol tolerates a non-promise from `next()`; it is the re-entrancy, not the protocol, that matters.
- `vm.NewPromise()` makes no JS call; its resolve function does (it drains the job queue when the call stack is empty, which is exactly what the host loop wants and what `next()` must avoid).

### What was tricky to build

- Who owns what: only the invoker's goroutine touches the VM; the reader only sends on the channel; `pull()` drains it without blocking; `drive` blocks on it only when a `next()` waits. `answer` returns the result instead of settling, so `next()` (inside JS) and `drive` (VM idle) can each settle it their own way.

### What warrants a second pair of eyes

- `drive`'s loop: a waiter is re-armed when `answer` cannot answer (timer or more input needed); after settling, the verb may have registered the next waiter during the resolve call.
- The reader goroutine can stay blocked in `Read` on stdin after the verb returns (a pipe that never closes); in the CLI the process exits, in tests the pipes are closed.

### Code review instructions

- `pkg/appverbs/stream.go` top to bottom; `go test -tags sqlite_fts5 ./pkg/appverbs/ -run Stream -race -count=3`.

### Technical details

- Limits: 1024 buffered records; `batches` max 1..10000 (default 100), ms 0..60000 (default 1000); 16 MiB per batch; record default 1 MiB.

## Step 5: End-to-end on a local server, and Glazed's Ctrl-C

A local server on 18381 with a pushed test app (`scripts/stdin-app`) and
`scripts/03-e2e.sh` exercising every door. Everything passed except Ctrl-C
on a stream, which exited 0 with nothing pushed: Glazed cancels every
command's context on SIGINT. A live stream now ignores that cancellation
and handles Ctrl-C itself. After the fix, 24 checks pass.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Commit (code):** `c2180f4b` — "SLOP3-053: a stream's first Ctrl-C ends its input, the second stops it"

### What I did

- `go build -tags sqlite_fts5 -o /dev/shm/slop3-053/e2e/slop ./cmd/slop`; `scripts/01-serve.sh` (port 18381, data in `/dev/shm`), `scripts/02-setup.sh` (isolated `XDG_CONFIG_HOME`, `slop auth login --local admin@example.com --scopes read,write,admin`, push, `slop store new si1 --app stdintest`), `scripts/03-e2e.sh`.
- The test app: an actor that stores events in SQL (`ingest`, `stats`, `reset`) and verbs `echo` (text), `lines` (lines, default), `config` (json, required), `batch` (ndjson, 1MiB), `stream` (ndjson stream, `batches({max, ms})`), `stats`.
- Stopped the server by its pidfile (`kill 516167`).

### What didn't work

- The Ctrl-C check (`mkfifo`, a writer that sends 4 events and keeps the FIFO open, `kill -INT` the CLI after 2 s) printed `[]` and `exit 0`, no `batch 1: 4` line: nothing pushed. `glazed@v1.4.3/pkg/cli/cobra.go:175,194` wrap every command in `signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)` and ignore `errors.Is(err, context.Canceled)`. The context cancel interrupted the VM before the stream's own handler could end the input. Fix in the invoker: a live stream runs on `context.WithCancelCause(context.WithoutCancel(ctx))`, with an `AfterFunc` that forwards the parent's end unless its cause is `"interrupt signal received"` (the message of `NotifyContext`'s cause in Go 1.26); the stream's handler is installed when the stream is made; the second Ctrl-C cancels with `"stopped by a second Ctrl-C"`. New test `TestStreamSecondCtrlCStops` simulates Glazed's cancel and two signals.
- Script-side mistakes, fixed: text output is indented JSON (`"total": 2500`), row output needs `-o json`, `slop app verb` prints YAML (`pushed: 2`); and `$(sleep 30 | slop …)` waits for `sleep` whatever slop does, so the "stdin is not read" checks now time slop inside the pipe (`timed`).

### What worked

- `scripts/03-e2e.out`: `all checks passed`, 24 `ok` lines; the flag over an open stdin returned in 278 ms, `stats` (no stdin field) in 704 ms, with stdin open for 3 s; 7 slow events became 3 batches (`batch 1: 3`, `batch 2: 2`, `batch 3: 2`); Ctrl-C pushed the 4 events (`batch 1: 4`, exit 0).
- Final runs (`go test -v`, counting top-level `--- PASS`): `pkg/appverbs` 34 pass (17 of them stdin/stream), `cmd/slop/cmds` 24 pass, `pkg/commands` 7 pass, `pkg/host` 237 pass and 6 skipped, 0 failures; `golangci-lint run ./pkg/appverbs/...` → `0 issues`.

### What I learned

- Pre-existing, not changed: Ctrl-C on any other app verb exits 0 and prints nothing (Glazed treats the cancel as success). Recorded as open question 6 in the design doc.

### What warrants a second pair of eyes

- Matching the cause by its message (`"interrupt signal received"`) is brittle if Go changes the text; the failure mode is a first Ctrl-C that stops the stream (the old behaviour), not a hang.

### What should be done in the future

- Tap (SLOP3-052) can switch `batch` to `type: "stdin", format: "ndjson"` (or a stream) and drop the curl advice.
- Upstream `FieldSpec.Extra` in go-go-goja jsverbs; then drop `stdinParser`.

### Code review instructions

- PR: https://github.com/go-go-golems/slop-computer/pull/73
- Re-run e2e: `scripts/01-serve.sh &`, `scripts/02-setup.sh`, `scripts/03-e2e.sh`.

## Step 6: The review of PR #73: a bounded read-ahead, reads that end with the command, JSON null

The Codex review of PR #73 found three problems, one P1 and two P2. I confirmed each against the code before changing anything, then wrote a test for each that fails on the old code. All three are fixed in one commit, which was pushed to the PR before the user merged it.

### Prompt Context
**User prompt (verbatim):** "Address code review issues in https://github.com/go-go-golems/slop-computer/pull/73"
**Assistant interpretation:** Verify each review comment, fix the real ones with tests that fail before the fix, push to the PR's branch.
**Inferred user intent:** Merge #73 without known defects.
**Commit (code):** b42f62be "SLOP3-053: review of PR #73: a stream reads ahead only its channel, stdin reads end with the command, JSON null is a value"

### What I did
- **P1, `pkg/appverbs/stream.go:215`, "Bound the unread stream buffer before draining the channel."** Every `next()` moved everything in the channel into `s.buf`, even with unread records already there. `answer()` then took one record or one batch, the reader goroutine refilled the channel, and `s.buf` grew without limit for a verb slower than its input. The changes:
  - `pull(want int)` stops once `len(s.buf) >= want`.
  - `answer` asks for 1, or for `w.batch` records.
  - `interrupted` closes the stream first, then drains at most `cap(s.ch)+1` records.
  - `TestStreamBufferBounded` feeds a slow consumer. The old code left 1,132 records buffered; the bound is now the channel's 1,024 plus one batch.
- **P2, `pkg/appverbs/stdin.go`, "Make buffered stdin reads respect command cancellation."** A non-streaming read of a pipe that stays open waited forever, even after the command's context ended, because `invoker()` calls `resolve()` before it has a context of its own. `fromStdin(ctx, in)` now reads in a goroutine and selects on `ctx.Done()`, and `resolve` takes the context. `TestStdinReadEndsWithContext` hung until the 30 s test timeout on the old code.
- **P2, `pkg/appverbs/remote.go:104`, "Preserve explicit JSON null values for stdin fields."** An explicit `null` from MCP or `--values` was skipped before conversion. A required field then rejected a valid JSON value, and an optional one got its default. The skip now keeps nil for a `format: "json"` stdin field: `if v == nil && (sf == nil || k != sf.Flag || sf.Format != FormatJSON) { continue }`. A null case in `TestStdinValues` returned `{"a":1}` (the default) before.
- Lint: errcheck on `pw.Close` in a test, fixed with `defer func() { _ = pw.Close() }()`.

### What worked
- Writing each test first and running it on the old code turned every review comment into an observed failure, with numbers (1,132 records, a 30 s hang, a default where null was given).

### What didn't work
- `golangci-lint` flagged errcheck on `pw.Close` in the new cancellation test; the deferred close now discards its error explicitly.

### What I learned
- A read-ahead buffer needs a bound in both places: the channel, and the slice the channel drains into. Bounding the channel alone moves the growth into the slice.

### What warrants a second pair of eyes
- The goroutine in `fromStdin` keeps reading after the context ends until the pipe closes; it is abandoned, not stopped. That matches what `os.Stdin` allows.

### Code review instructions
- `pkg/appverbs/stream.go` (`pull`, `answer`, `interrupted`), `pkg/appverbs/stdin.go` (`fromStdin`), `pkg/appverbs/remote.go` (the nil skip); tests `TestStreamBufferBounded`, `TestStdinReadEndsWithContext`, `TestStdinValues`.
- `go test -tags sqlite_fts5 ./pkg/appverbs ./cmd/slop/... ./pkg/host/...`; `golangci-lint run ./pkg/appverbs/...`.
