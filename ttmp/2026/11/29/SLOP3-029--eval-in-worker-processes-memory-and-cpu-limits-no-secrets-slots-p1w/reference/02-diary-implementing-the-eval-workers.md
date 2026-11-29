---
Title: 'Diary: implementing the eval workers'
Ticket: SLOP3-029
Status: active
Topics:
    - slop
    - security
    - eval
    - sandbox
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/commands/eval.go
      Note: runEval over the pool, evalWho
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/host/eval_workers_test.go
      Note: the section-13 host tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/host/host.go
      Note: pool created in Open, warmed and closed in ListenAndServe
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/limits_linux.go
      Note: RLIMIT_DATA relative to the idle worker, oom_score_adj
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/pool.go
      Note: the pool and the server's loop (Run, exit mapping, start)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/pool_test.go
      Note: re-exec worker tests, fake workers
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/protocol.go
      Note: messages and the bounded reader
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/scope.go
      Note: the program's scope over a Caller
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/serve.go
      Note: the worker's loop (Serve, runJob)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/slots.go
      Note: slots per credential and person
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-029/pkg/jseval/worker.go
      Note: WorkerMain, WorkerSetup, per-job RLIMIT_CPU
    - Path: repo://ttmp/2026/11/29/SLOP3-029--eval-in-worker-processes-memory-and-cpu-limits-no-secrets-slots-p1w/scripts/03-measure/out.txt
      Note: phase-6 measurements
    - Path: repo://ttmp/2026/11/29/SLOP3-029--eval-in-worker-processes-memory-and-cpu-limits-no-secrets-slots-p1w/scripts/04-live/trace.txt
      Note: live check trace (redacted)
    - Path: repo://ttmp/2026/11/29/SLOP3-029--eval-in-worker-processes-memory-and-cpu-limits-no-secrets-slots-p1w/scripts/05-without-mechanism/out.txt
      Note: each safety test without its mechanism
ExternalSources: []
Summary: 'Implementation diary for P1w: eval programs run in slop eval-worker processes with hard limits and no credentials; the server keeps every check.'
LastUpdated: 2026-11-29T14:59:05.070520259-05:00
WhatFor: What was built for SLOP3-029, in which order, what failed and why
WhenToUse: Reviewing or continuing the eval worker pool (pkg/jseval)
---

# Diary: implementing the eval workers

## Goal

This diary records the implementation of P1w (ticket SLOP3-029) as specified by the design guide `design-doc/01-eval-in-worker-processes-…md`: moving the `eval` verb's JavaScript into `slop eval-worker` processes with memory, CPU and file limits and no credentials. Work happens in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-029`, branch `task/slop3-029-eval-workers`, from `task/slop3-028-one-principal` at `5230bc4`.

## Step 1: Phase 1, the scope moves to pkg/jseval

The first phase is a pure move. The code that builds what an eval program sees (the `slop` object of verb functions, `console`, `args`, the wrapper that keeps line numbers, `throw`, `evalError`, `toJS`, `exportJSON`) left `pkg/commands/eval.go` for a new package `pkg/jseval`. The verb functions now call a `Caller` function instead of `e.Verbs.Call`, which is the seam the worker needs: in the server the caller is the verb table, in the worker it is the pipe.

`runEval` became a thin function: it builds the scope with a table-backed caller (readOnly per effect, then `Table.Call(ctx, p.Through("eval"), …)`) and runs it in-process. The three eval tests the guide names, plus `TestTypeScriptEval`, passed unchanged, and the full suite was green.

### Prompt Context
**User prompt (verbatim):** "implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
**Assistant interpretation:** Implement P1w per the SLOP3-029 guide in phases, committing per phase, with this diary in the investigation format. (The coordinating agent's brief added the phase list, test list, measurement and live-check requirements.)
**Inferred user intent:** eval should stop being able to take the server down, without changing what eval means for callers, and the work should be reviewable step by step.
**Commit (code):** 5fbff70 — "eval: the program's scope moves to pkg/jseval, over a Caller (SLOP3-029 phase 1)"

### What I did
- New `pkg/jseval/scope.go`: `Caller`, `VerbInfo{Name, Group, Short}`, `Log` interface and `Lines` (line and byte caps), `Scope(vm, verbs, call, log)`, `Program`, `Run(ctx, vm, program, timeout) ([]byte, *verbs.Error)`, `New()` (goja + `jsrt.ForAppCode`), `Throw`, `evalError`, `toJS`, `exportJSON`, `DecodeJSON`.
- `pkg/commands/eval.go`: `runEval` uses `jseval`; `evalScope(table)` lists every verb but `eval`.
- `GOWORK=off go test -tags sqlite_fts5 ./... -count=1`: all ok (71 s wall). `go build ./...` (untagged) ok; `node --test apps/grove/test/ops.test.cjs` ok.

### Why
- `Run` returns the result as JSON text rather than a decoded value, so the worker can send `JSON.stringify`'s output as-is and check its size without marshalling again; the in-process path decodes it with `json.Number`, as `exportJSON` + `decodeJSON` did.
- `Run` returns errors without `extra`; the caller adds `{"logs": …}` (the in-process caller here, the pool later), because in the worker the logs live on the server side.

### What worked
- The move was mechanical; `TestEvalProgram`, `TestEvalReadOnlyRefusesAppVerb`, `TestEvalAccessAdmins`, `TestTypeScriptEval` passed on the first run.

### What didn't work
- No failures in this step.

### What I learned
- `logs` must start as `[]string{}`, not nil: the response has `"logs": []`, and a nil slice would marshal as `null`. `Lines` is created with `Lines: []string{}`.

### What was tricky to build
- Keeping the argument check (`%s takes one object of arguments`) in the scope and the readOnly check in the caller preserves today's order: shape first, then effect, then the table.

### What warrants a second pair of eyes
- A pre-existing quirk, kept as is: `Throw` sets `.trace` from a `[]string`, which goja exports as `[]string`, and `evalError` reads `.trace` only as `[]any`, so an uncaught verb error loses its trace in the response (a caught one has it). Not changed, because section 4 says errors keep today's shape; a phase-2 test documents it.

### What should be done in the future
- Possibly fix the trace quirk above as its own change.

### Code review instructions
- Start at `pkg/jseval/scope.go` (`Scope`, `Run`) and the new `runEval` in `pkg/commands/eval.go`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run Eval -count=1`

### Technical details
- `Caller func(verb string, args map[string]any) (any, *verbs.Error)`: the guide's signature, kept.

## Step 2: Phase 2, the worker process

Phase 2 added everything that runs inside a worker: the protocol, `Serve`, the self-limits and the heap watchdog, and the hidden `slop eval-worker` command. Unit tests run `Serve` in the test process over `io.Pipe` pairs, with the test acting as the server. No limits are set in those tests, because `Serve` sets none; `WorkerMain` sets them and then calls the same loop.

The first real start of the worker under a 128 MiB `RLIMIT_DATA` failed immediately, and that changed the design of the memory limit: the limit is now the worker's data size at start plus `--memory-mb`.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build phase 2 of the guide (protocol, `jseval.Serve`, limits, watchdog, TS in the worker, `slop eval-worker`), with unit tests over a pipe.
**Inferred user intent:** a worker that can be tested alone before the pool exists.
**Commit (code):** 4b91ac7 — "eval: the worker process, slop eval-worker (SLOP3-029 phase 2)"

### What I did
- `pkg/jseval/protocol.go`: `Msg` (one struct, `t` selects fields), `Limits{TimeoutMs, Calls, Logs, LogBytes, ValueBytes}`, `Reader` (bounded line reader on a 64 KiB bufio buffer, `ErrTooLong` before holding more than the limit), `Writer` (mutex, one line per message).
- `pkg/jseval/serve.go`: `Serve(in, out)` and the internal `serve(in, out, hooks)`; per job a fresh runtime, calls as `call` messages answered by `ret`/`err`, logs sent as they happen (`sentLines`), call cap (`quota_exceeded`), value cap (`invalid_argument: eval produced a value larger than 16 MiB`), the job's own timeout timer.
- `pkg/jseval/worker.go` (unix): `WorkerConfig{MemoryMB, CPUSeconds, Jobs}`, `WorkerMain(args)` (flag parsing, `setLimits`, SIGXCPU → exit 4, watchdog, `serve`), `jobCPU` (per-job soft `RLIMIT_CPU`), `commonLimits`.
- `pkg/jseval/limits_linux.go`: `oom_score_adj` 1000, `RLIMIT_DATA` = VmData at start + MemoryMB; `limits_other.go` (unix, not Linux): warning + common limits.
- `pkg/jseval/watchdog.go`: samples `/memory/classes/heap/objects:bytes` every 50 ms, exits 3 past 90% of the limit, tracks the peak reported in `done.heap`.
- `cmd/slop/cmds/evalworker.go`: hidden `eval-worker`, `DisableFlagParsing`, runs `jseval.WorkerMain(args)`; registered in `Root()`.
- `internal/archtest/deps_test.go`: a rule that `pkg/jseval` imports no domain, runtime, command, door, host, nor `pkg/access`.
- Tests (`pkg/jseval/serve_test.go`): `TestServeRunsAJob`, `TestServeVerbErrors`, `TestFreshRuntimePerJob`, `TestServeLimits`, `TestServeTypeScript`, `TestServeRefusesAWrongReply`, `TestServeEndsWithItsInput`, `TestReaderRefusesALongLine`.
- A probe (`scratchpad/probe.py`, later `scripts/03-measure/`) that starts the built binary's worker with an empty environment and reads `/proc/<pid>/{status,limits,fd,oom_score_adj}`.

### Why
- **Per-job soft CPU limit.** The guide sets `RLIMIT_CPU` to timeout + 10 s once, but `RLIMIT_CPU` counts the whole process's CPU time, and a worker is reused for up to 100 jobs: the hundredth job would inherit the first 99's usage. So the hard limit is `CPUSeconds × (Jobs+1)` for the worker's life, and before each job the worker raises the soft limit to its current usage + `CPUSeconds`. Go ignores SIGXCPU by default (its signal table marks it notify-only), so the worker subscribes to it and exits with status 4.
- **Limits in `WorkerMain`, not `Serve`.** The guide puts `setLimits()` at the top of `Serve`; that would set `RLIMIT_DATA` on the test process in the pipe tests. `Serve` is the loop only.

### What worked
- `GOWORK=off go test ./pkg/jseval -count=1`: ok (0.3 s).
- The probe at `--memory-mb 128`, `--cpu-seconds 5`, env `GOMAXPROCS=2`, `GOMEMLIMIT=115MiB`:
  - idle: VmData 143 656 kB, VmRSS 58 252 kB, Threads 7; limits as set (`Max data size` = VmData+128 MiB, cpu 5/505 s, files 16, fsize 0, core 0); `oom_score_adj` 1000.
  - `return 1+1`: `{"t":"done","job":1,"value":2,"heap":8876312}`.
  - `const a = []; for (;;) a.push(new Array(1e6));`: no reply, exit 3 (watchdog) after 0.27 s.
  - `return 'x'.repeat(2**28).length`: exit 3 after 15 ms.
  - `/(a+)+$/.test('a'.repeat(30)+'b')`: exit 4 (SIGXCPU) after 5.86 s.

### What didn't work
- **Deadlock in my own test.** The first `go test ./pkg/jseval` hung (moved to background after 120 s, stopped). `TestServeTypeScript` sent two jobs before reading the first result; with `io.Pipe` (unbuffered) the worker blocked writing `done` for job 1 while the test blocked writing job 2. Fixed by reading each result before sending the next job.
- **Uncaught verb error trace.** `TestServeVerbErrors` failed: `serve_test.go:118: uncaught = permission_denied: no` — I had asserted the trace survives uncaught. It does not, and did not before (Step 1, second pair of eyes). The test now asserts code and message only.
- **The worker died at start under a flat 128 MiB `RLIMIT_DATA`:**
  ```
  runtime/cgo: pthread_create failed: Resource temporarily unavailable
  SIGABRT: abort
  ```
  exit status 2. With the limit at 4096 MiB the idle worker showed `VmData: 143728 kB`, `Threads: 7`. slop is built with cgo (SQLite), so every runtime thread is a pthread with an 8 MiB stack (`ulimit -s` 8192), a private writable mapping that `RLIMIT_DATA` counts. The init of the whole slop binary adds the rest. Fix: `RLIMIT_DATA` = VmData read from `/proc/self/status` just before the limit is set, plus `--memory-mb`. So `memory_mb` means "what a program may add to an idle worker", which is also the number the container-fit check needs (plus the idle RSS).
- **(Note, not a failure) a fifo-based shell probe** exited 2 with an empty stderr before reading anything; I replaced it with a Python `subprocess` probe rather than debugging zsh fifo handling.

### What I learned
- The guide's risk 2 (cgo threads) is real but inverted: the concern was that thread stacks escape `RLIMIT_DATA`; in fact they are counted by it (`MAP_STACK` does not set `VM_GROWSDOWN`, so Linux's `is_data_mapping` counts them), which is what broke a flat limit.
- An idle worker has fds 3 (`/sys/fs/cgroup/…/cpu.max`, opened by the Go 1.26 runtime for GOMAXPROCS), 5 (`anon_inode:[eventpoll]`) and 6 (`anon_inode:[eventfd]`), the netpoller's. These are opened by the worker itself, not inherited; `GODEBUG=updatemaxprocs=0` did not close fd 3. The environment test must allow exactly these, not "only 0, 1, 2" as the guide says.

### What was tricky to build
- The worker's `call` function runs inside JavaScript; a protocol error there cannot return from `Serve`. It records `fatal`, interrupts the VM and throws; after `Run` returns, `runJob` returns `fatal` and the worker exits 5 (`ExitBroken`).

### What warrants a second pair of eyes
- `limits_other.go` is `unix && !linux` and `worker.go`/`watchdog.go` are `unix`: the package no longer builds for Windows, which slop does not target (no release config; the Dockerfile is Linux).
- `done.heap` is reported by the worker and therefore untrusted; it is used only to retire a worker early, so a lying worker can only avoid an early retirement (the 100-job rule still applies).

### What should be done in the future
- Phase 6 measures cold start; if starting the whole slop CLI tree (`Root()`) is a large part of it, `main` could dispatch `eval-worker` before building the tree.

### Code review instructions
- `pkg/jseval/serve.go` `runJob`, `pkg/jseval/worker.go` `WorkerMain`/`jobCPU`, `pkg/jseval/limits_linux.go`.
- `GOWORK=off go test ./pkg/jseval -count=1 -v`

### Technical details
- Exit statuses: 0 stdin closed; 2 Go runtime fatal (out of memory, pthread_create); 3 watchdog; 4 SIGXCPU; 5 protocol.
- `MaxMessage` = 16 MiB; the worker's own reader accepts `MaxMessage + 1 MiB` for a job (source + args + verb list).

## Step 3: Phase 3, the pool and the server's loop; eval runs in workers

Phase 3 made eval run in workers. `jseval.Pool` starts and reuses worker processes, and `Pool.Run` is the server's side of one program: it sends the job, answers each `call` through a `ServerCall` the eval verb supplies, keeps the logs, and kills the worker on a timeout, on the caller leaving, or on a protocol violation. `host.Open` creates the pool; `ListenAndServe` warms it and closes it after the HTTP server's shutdown.

The config block (section 14.3) moved forward from phase 5 into this phase, because `host.Open` needs `memory_mb` and `timeout_s` to build the pool and the tests need a 1-second timeout. The full suite was green at the commit (115 s wall, up from 71 s; the new worker tests account for about 15 s).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build phase 3 (pool, parent loop, worker start, bounded reads, kills, exit mapping, recycling, shutdown; `evalEnv.Pool`; host wiring; re-exec tests).
**Inferred user intent:** from this commit on, no eval program runs in the server process.
**Commit (code):** 0843c7e — "eval runs in worker processes: the pool and the server's loop (SLOP3-029 phase 3)"

### What I did
- `pkg/jseval/pool.go` (unix): `Command`, `SelfCommand`, `Config` (+defaults), `Pool` (`NewPool`, `Warm`, `Close`, `Run`, `Stats`, `WorkerEnv`, `WorkerConfig`), `worker` (start, read, kill, alive), `exitError`, `head` (first 8 KiB of stderr).
- `pkg/jseval/sysproc_linux.go` (`Setpgid`, `Pdeathsig: SIGKILL`) and `sysproc_other.go` (`Setpgid`).
- `pkg/jseval/worker.go`: `WorkerSetup(args)` split from `WorkerMain` so the tests' fake workers are limited exactly like real ones.
- `pkg/commands`: `Env.Eval *jseval.Pool`, `evalEnv.Pool`; `runEval` calls `Pool.Run` with a `ServerCall` that looks the verb up, checks readOnly by effect and calls `Table.Call(ctx, p.Through("eval"), …)`. The in-process runtime and `commands.EvalTimeout` are gone.
- `pkg/config`: `Eval{Access, Workers, Idle *int, MemoryMB, TimeoutS, MaxCalls, Slots{PerCredential, PerPerson, PerMinute}}`, defaults in `Defaults()`, `Eval.check()` in `Load`.
- `pkg/host/host.go`: `Open` makes the pool (`evalPool`, `var evalWorker = jseval.SelfCommand`); `ListenAndServe` calls `Warm` and, in the shutdown goroutine after `srv.Shutdown`, `Close`. `cmd/slop/cmds/serve.go` defers `env.Eval.Close()` too (idempotent).
- `pkg/host/main_test.go`: `TestMain` with `SLOP_EVAL_WORKER_TEST=1`; the harness uses 128 MiB workers and closes the pool in cleanup.
- Tests: `pkg/host/eval_workers_test.go` (memory bomb, regexp, infinite loop, large result, call cap, source cap) and `pkg/jseval/pool_test.go` (`TestPoolRunsAJob`, `TestWorkerEnvironment`, `TestWorkerLimits`, `TestProtocolViolation` with seven fake workers, `TestPoolMemoryBomb`, `TestPoolTimeouts`, `TestPoolBusy`, `TestPoolRetiresAfterJobs`, `TestPoolClose`).

### Why
- **The kill unblocks everything.** `context.AfterFunc(jctx, w.kill)` for the duration of a job: a hostile worker that sends a `call` and then never reads its 16 MiB reply would block the server's write on a full pipe; SIGKILL closes the pipe and the write fails with EPIPE. So no write deadlines are needed, and the loop's `select` only has to watch `jctx.Done()` and the message channel.
- **Own pipes (`os.Pipe`) rather than `StdinPipe/StdoutPipe`.** `exec`'s rule that `Wait` must follow the last read is easy to break with a reader goroutine; with own pipes the waiter goroutine waits for the reader (`readDone`), then `cmd.Wait()`, then closes `exited` and calls `Pool.exited`.
- **Lazy start, `Warm` from `ListenAndServe`.** The guide says the pool keeps `idle` workers; starting them in `Open` would start a worker process for each of the hundreds of `pkg/host` tests that build a harness. `Open` starts none; `ListenAndServe` warms; the first `Run` starts one cold and refills.
- **`commands.EvalTimeout` removed** rather than kept as a test hook next to `eval.timeout_s`: two sources of one setting is the kind of layer AGENT.md forbids. Consequence: `TestEvalProgram`'s last check (`while (true) {}` with the variable at 200 ms) moved to `TestEvalInfiniteLoop` (1 s via config). The guide says these tests pass "unchanged"; this one lost three lines, nothing else.
- **Retire after a clean timeout too.** A `done` with `unavailable` (the worker's own timer) retires the worker, as the guide asks, even though the worker is healthy.

### What worked
- `GOWORK=off go test ./pkg/jseval -count=1`: ok (6 s); with `-race`: ok (12 s), no race reports.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run 'Eval|TypeScript' -count=1 -v`: all pass; the memory bomb answers `resource_exhausted: eval exceeded its memory limit (128 MiB)` with `extra.logs = ["start"]`, and the following `whoami` and `eval` succeed; the regexp answers `unavailable: eval timed out` in 1.33 s with `Killed: 1`.
- Full suite: `GOWORK=off go test -tags sqlite_fts5 ./... -count=1` green, 1:55 wall. `go build ./...` untagged ok; `node --test apps/grove/test/ops.test.cjs`: pass 30, fail 0. No `--memory-mb` processes and no `slop-eval-*` directories left afterwards.

### What didn't work
- `TestWorkerEnvironment` first failed: `pool_test.go:202: the worker holds fd 4:  (all: map[0:pipe:[…] 1:pipe:[…] 2:pipe:[…] 3:/sys/fs/cgroup/…/cpu.max 4: 5:anon_inode:[eventpoll] 6:anon_inode:[eventfd]])`. fd 4 was the probe's own `os.ReadDir` handle, already closed when `Readlink` ran. The probe now opens the directory, skips its own fd, and closes it after.
- `TestPoolMemoryBomb` first failed: `memory bomb = internal: the eval worker exited (exit status 2)`, with the logged stderr `:`. The stderr buffer kept the *last* 8 KiB, but Go's `fatal error: runtime: out of memory` is the *first* line, before the goroutine dump. Changed to keep the first 8 KiB (`head`).
- Under `-race` the same test failed: `exit status 66; stderr: ==…==ERROR: ThreadSanitizer failed to allocate 0x8000000 (134217728) bytes … (errno: 12)`. The race runtime's own out-of-memory message; `exitError` now also maps `failed to allocate` to `resource_exhausted`.
- `TestEvalMemoryBombKillsOnlyItsWorker` failed once on my own assertion (`whoami` has `person.email`, not `email`).

### What I learned
- In a 128 MiB test worker, the unbounded `push(new Array(1e6))` bomb is ended by `RLIMIT_DATA` (exit 2, Go's out of memory) in the test binary and by the watchdog (exit 3) in the slop binary; both map to `resource_exhausted`, which is why the mapping checks both.
- A `'x'.repeat(64<<20)` result needs a worker of more than 128 MiB to be *refused as too large* rather than *killed for memory* (the string and its JSON both live in the worker), so `TestEvalLargeResultIsRefused` runs 512 MiB workers. The allocation is in the worker, bounded by its limit.

### What was tricky to build
- Telling the worker's exits apart. `exitError` checks, in order: killed by the server (→ `unavailable: the eval worker was stopped`, only reachable on shutdown, since timeouts and cancels are answered before), exit 3, exit 4 or SIGXCPU, an out-of-memory text in stderr (Go: `out of memory`, `cannot allocate memory`, `pthread_create failed`; TSan: `failed to allocate`), a SIGKILL that was not ours (CPU time ≥ the timeout → timed out, else the kernel's OOM killer → memory), and only then `internal`.
- The pool's count `n` includes workers being started, so two concurrent `get`s cannot both start the last allowed worker; `exited` decrements it and broadcasts (a closed-and-replaced channel) to waiting `get`s.

### What warrants a second pair of eyes
- `Pdeathsig` is per *thread*: the kernel signals the child when the OS thread that forked it exits, not the process. Go threads exit only when a goroutine locked with `LockOSThread` ends without unlocking; slop has none that I know of, but a future one could kill workers spuriously (a job would fail with `internal`, not a security problem).
- `ServerCall` runs the verb with `jctx` (the job's deadline), so a slow verb is cancelled at the timeout. Before, verb calls ran under the request context only. That is intended (the program's time is bounded), but a verb that ignores its context still holds the loop until it returns, as it held the in-process program before.
- The `Retry-After` for a full pool is `ceil(wait)` = 2 s by default.

### What should be done in the future
- Phase 4 (slots), phase 5 (`resource_exhausted` → 429; warnings; help).

### Code review instructions
- `pkg/jseval/pool.go`: `Run`, `ended`, `exitError`, `get`, `put`, `start`; `pkg/commands/eval.go` `runEval`; `pkg/host/host.go` `Open`, `evalPool`, `ListenAndServe`.
- `GOWORK=off go test ./pkg/jseval -count=1 -v -run 'Pool|Worker|Protocol'` and `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run Eval -count=1 -v`.

### Technical details
- Job deadline = `timeout + 250 ms` (`killGrace`); the worker's own timer is `timeout`.
- `Stats{Started, Retired, Killed, Live, Idle}` is exported for tests and measurement.
- Worker env: `GOMAXPROCS=2`, `GOMEMLIMIT=<memory_mb×0.9>MiB`, `TZ=UTC` (+ `SLOP_EVAL_WORKER_TEST=1` in tests only).

## Step 4: Phase 4, slots per credential and person, and Retry-After

Phase 4 bounds one caller's share. `jseval.Slots` counts evals at once per credential and per person and evals started per credential per minute; `Pool.Run` takes a slot before it asks for a worker and refuses at once, never queued, with `rate_limited` and `extra.retry_after`. The `/api/v1` door now sets `Retry-After` from `extra.retry_after` for any verb error that carries one.

The keys come from the principal in `pkg/commands` (`evalWho`), so `pkg/jseval` still does not import `pkg/access` (the archtest rule from step 2 holds).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build section 9.3: slots keyed by the principal's accessors, `rate_limited` with `retry_after`, and the HTTP `Retry-After`.
**Inferred user intent:** one runaway agent cannot occupy every worker.
**Commit (code):** b5637ea — "eval: slots per credential and per person, and Retry-After (SLOP3-029 phase 4)"

### What I did
- `pkg/jseval/slots.go`: `Who{Credential, Person, Admin}`, `SlotLimits{PerCredential, PerPerson, PerMinute, Admin}`, `Slots.Acquire(who) (release, *verbs.Error)` with a sliding one-minute window per credential and a sweep past 4096 credentials.
- `pkg/jseval/pool.go`: `Config.Slots`, `Job.Who`, the slot taken first in `Run`; `Stats.Running`.
- `pkg/commands/eval.go`: `evalWho(p)`: `dlg:<id>` from `p.Token()`, else `ses:<id>` from `p.Cred().SessionID`, else `sub:<subject>`; person `p.ID()`; admin `p.IsAdmin()`.
- `pkg/host/host.go`: slots from `eval.slots`.
- `pkg/doors/api/api.go`: `writeError` (sets `Retry-After`), used by `/api/v1` and the stream path's early error.
- Tests: `TestSlots` (fake clock) and `TestEvalSlots` (host).

### Why
- The guide names `p.Token()` for a delegate and "the session" for a browser; `access.Cred` exposes `SessionID`, so no new accessor was needed.
- An admin's per-person limit is `max(per_person, workers)`: the guide says "their per-person limit is the pool size".
- A per-minute refusal's `retry_after` is the time until the oldest start leaves the window, rounded up; a busy refusal says 2 s (about one short program).

### What worked
- `GOWORK=off go test ./pkg/jseval -count=1`: ok. `TestEvalSlots` passed first time (1.7 s): third concurrent eval from bob's delegate → 429, `Retry-After: 2`, `extra.retry_after: 2`; ann's eval runs meanwhile.
- Full suite green (1:05 wall).

### What didn't work
- `TestSlots` first failed: `slots_test.go:48: {Credential:dlg:a1 Person:usr_a Admin:false}: <nil>` — my test miscounted the starts in the window (three, not four); it needed two more starts before the refusal. The code was right.
- `go build` failed once: `pkg/doors/api/api.go:82:34: undefined: fmt` (import added).

### What I learned
- No other verb set `extra.retry_after` before, so the door change affects only eval's refusals.

### What was tricky to build
- A refused attempt must not count toward the per-minute window; `Acquire` appends the start only after all three checks pass.

### What warrants a second pair of eyes
- Principals without a person and without a credential (an anonymous visitor, if a door ever lets one reach `eval`) share the key `sub:`; today `eval`'s gate requires sign-in, so this does not arise.

### What should be done in the future
- N/A.

### Code review instructions
- `pkg/jseval/slots.go`, `pkg/commands/eval.go` `evalWho`, `pkg/doors/api/api.go` `writeError`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestEvalSlots -count=1 -v`.

### Technical details
- Refusals: `eval is busy for this credential (2 at once); retry in 2 s`, `eval is busy for this person (6 at once); retry in 2 s`, `this credential started 120 evals in the last minute, the most it may; retry in N s`; the pool's own: `every eval worker is busy; retry in 2 s`.

## Step 5: Phase 5, status code, start-up warnings, help

Phase 5 finished the server-facing parts: `resource_exhausted` maps to HTTP 429, the server warns at start when workers do not fit the container or when the system has no memory limit for them, and the help pages describe where an eval runs and every limit with its error. The config block itself was already done in phase 3 (step 3); this phase added its tests.

`resource_exhausted` turned out not to be a new code: the page runtime (64 `db` subscriptions) and `app.verb` (verb files over their limit) already used it, and it mapped to 500. It is 429 now for all of them.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build phase 5: config (defaults, validation), `resource_exhausted` in `Error.Status`, warnings (macOS, cgroup fit), help pages, the `eval.access` comment.
**Inferred user intent:** operators can size and diagnose the workers; callers know what each refusal means.
**Commit (code):** 02c1303 — "eval: resource_exhausted is 429, start-up warnings, the help on eval's limits (SLOP3-029 phase 5)"

### What I did
- `pkg/verbs/verb.go`: `resource_exhausted` → 429.
- `pkg/jseval/warnings.go`: `Warnings(workers, memoryMB)` (pure `warnings(goos, …)` for the test), `cgroupMemoryMax` (the process's own cgroup v2 path from `/proc/self/cgroup`, then `/sys/fs/cgroup/memory.max`; `max` means none). Fit rule: `workers × (memory_mb + 64 MiB)` ≤ 3/4 of `memory.max`. `host.ListenAndServe` logs each warning before warming the pool.
- `pkg/config/config_test.go`: `TestEvalConfig` (defaults without the block, `idle: 0` kept, six refusals). `TestEvalAccess` unchanged and passing.
- Help: `pkg/doc/topics/02-cli-reference-guide.md` (where a program runs, a limits table with each error, `resource_exhausted` and `Retry-After` in the error section), `60-server-configuration.md` (the `eval.*` keys, `eval.access` no longer advised for safety, an "eval workers" section on container sizing, two troubleshooting rows), `90-troubleshooting.md` (one row).
- The `eval.access` comment in `pkg/config/config.go` was rewritten in step 3 with the struct.

### Why
- 3/4 of the container leaves a quarter for the server itself; with the defaults (4 × 576 MiB ≈ 2.3 GiB) a 4 GiB pod fits and a 2 GiB pod warns. The help says what to lower.
- `idle` is `*int` in YAML so that `idle: 0` (no warm worker) is distinguishable from absent (1).

### What worked
- `GOWORK=off go test ./pkg/config ./pkg/jseval -run 'Warnings|EvalConfig|EvalAccess' -count=1`: ok. `go test ./pkg/doc/... ./cmd/...`: ok. Full suite green (2:05 wall).

### What didn't work
- No failures in this step.

### What I learned
- On this machine `/proc/self/cgroup` is `0::/user.slice/user-1000.slice/user@1000.service/kitty-….scope` and that scope has no `memory.max` limit, so no warning is logged here; in a pod the cgroup root inside the namespace is `/`, which is why `/sys/fs/cgroup/memory.max` is the fallback.

### What was tricky to build
- Nothing beyond the pointer for `idle`.

### What warrants a second pair of eyes
- The status change for the existing users of `resource_exhausted` (page runtime, `app.verb`): 500 → 429. Clients that retried on 5xx and not on 429 would behave differently; the help already describes the code as "close what you no longer need".

### What should be done in the future
- The `IdleWorkerMB` constant (64) comes from the phase-6 measurement; re-check it if the binary grows.

### Code review instructions
- `pkg/jseval/warnings.go`, the diff of `pkg/doc/topics/02-cli-reference-guide.md` (slop eval section) and `60-server-configuration.md`.

### Technical details
- Warning text: `eval workers may use N MiB (W × (M + 64 MiB)), more than 3/4 of this container's memory (L MiB, <path>): the kernel could kill the server for them; lower eval.workers or eval.memory_mb, or raise the container's limit`.

## Step 6: The section-13 tests, and each safety test without its mechanism

Every row of the guide's section 13 has a test, and each new safety test was run with its mechanism patched out to show it then fails. The script `scripts/05-without-mechanism/run.py` applies exact string replacements to the worktree's source (each asserted to apply once), runs one test, records the outcome and restores the files in a `finally`, so nothing of it is committed; `git status` was clean after every run.

The memory case needed care, because removing the memory limits from a worker and then running an unbounded bomb would exhaust this machine. It uses a bounded bomb instead: 40 distinct strings of 16 MiB, about 640 MiB, which is enough to pass a 128 MiB worker's limit and small enough to be harmless when the limit is gone.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Cover every test row of section 13 and show each new safety test fails without its mechanism, safely.
**Inferred user intent:** tests that would catch a regression, not tests that pass whatever the code does.
**Commit (code):** none (the tests were committed with phases 2–5; the script lives in the ticket).

### What I did
- Section 13 rows and where they are: `TestEvalProgram`, `TestEvalReadOnlyRefusesAppVerb`, `TestEvalAccessAdmins` (`pkg/host`, now through workers); `TestEvalMemoryBombKillsOnlyItsWorker`, `TestEvalRegexpIsKilledAtTheTimeout`, `TestEvalInfiniteLoop`, `TestEvalLargeResultIsRefused`, `TestEvalCallCap`, `TestEvalSlots` (`pkg/host/eval_workers_test.go`); `TestWorkerEnvironment`, `TestWorkerLimits`, `TestProtocolViolation` (`pkg/jseval/pool_test.go`); `TestFreshRuntimePerJob` (`pkg/jseval/serve_test.go`, the worker's own loop). Extra: `TestEvalSourceCap`, `TestPoolMemoryBomb` (also a one-allocation `'x'.repeat(2**29)`), `TestPoolTimeouts` (incl. cancel), `TestPoolBusy`, `TestPoolRetiresAfterJobs`, `TestPoolClose`, `TestSlots`, `TestWarnings`, `TestEvalConfig`, the `Serve` tests.
- `python3 scripts/05-without-mechanism/run.py /home/manuel/code/wesen/slop-worktrees/slop3-029 > scripts/05-without-mechanism/out.txt`.

### Why
- Two layers guard most limits (worker and server), so for those the patch removes both: removing one alone would leave the other to pass the test, which proves nothing about either.

### What worked
Outcomes (`scripts/05-without-mechanism/out.txt`):

| Mechanism removed | Test | Result without it |
| --- | --- | --- |
| none (control, bounded bomb) | `TestZZBoundedBomb` | PASS: `resource_exhausted` |
| `RLIMIT_DATA` only | same | PASS (the watchdog alone suffices) |
| watchdog only | same | PASS (`RLIMIT_DATA` alone suffices) |
| both | same | FAIL: `got 200 … result:40` (the 640 MiB program completed) |
| the server's kill on timeout | `TestEvalRegexpIsKilledAtTheTimeout` | FAIL: `after 11.97s` (ended by the worker's own `RLIMIT_CPU`, 1 + 10 s: the backstop works) |
| retire after a timeout | `TestEvalInfiniteLoop` | FAIL: `the worker was not retired: {Started:2 Retired:0 …}` |
| worker value cap and server line cap | `TestEvalLargeResultIsRefused` | FAIL: `got 200 map[result:map[… result:xxxx…` |
| worker and server call caps | `TestEvalCallCap` | FAIL: after 60 s, `unavailable: eval timed out` |
| the 256 KiB source cap | `TestEvalSourceCap` | FAIL: the program ran |
| slots | `TestEvalSlots` | FAIL: `third eval: 200 ""` |
| the explicit environment (inherit instead) | `TestWorkerEnvironment` | FAIL: the inherited environment (elided in the record) |
| `setLimits` | `TestWorkerLimits` | FAIL: `RLIMIT_DATA = [18446744073709551615 …]` |
| the known-verb check | `TestProtocolViolation/unknown-verb` | FAIL: `called = true` |
| the job-id check | `TestProtocolViolation/other-job` | FAIL: `called = true` |

### What didn't work
- First run (`out.txt` was then rewritten by the clean second run): the **control** failed: `zz_mechanism_test.go:9: … want resource_exhausted, got 200 map[result:map[logs:[] result:40]]` with the bomb `a.push(new Array(1e6))` × 40 *and the limits on*. goja's `new Array(1e6)` does not allocate a million slots, so 40 of them fit in 128 MiB; the unbounded bomb dies only from its endless pushes. The bounded bomb now uses `'x'.repeat(16 << 20) + i` (distinct 16 MiB strings), and the control passes.
- Two patches did not compile at first (`FAIL … [build failed]`): removing the `RLIMIT_DATA` line left `base` unused, and commenting out the retire rule left `retire` an `int`. Fixed as `mem := base*0 + uint64(1)<<40` and `retire := false && timedOut || …`.
- The environment case printed the test process's environment into the record; I replaced it with a placeholder in `out.txt` and made the script elide it, since an inherited environment may hold secrets.

### What I learned
- Each of the two memory mechanisms is sufficient alone for this bomb; the watchdog gives the clean exit 3 in the slop binary, and `RLIMIT_DATA` is the one that holds for a single huge allocation.

### What was tricky to build
- Patching safely: every replacement is asserted to occur exactly once, and files are restored in a `finally`, including the temporary `pkg/host/zz_mechanism_test.go`.

### What warrants a second pair of eyes
- `TestEvalLargeResultIsRefused` uses 512 MiB workers (one worker, bounded), so the string is refused for its size rather than killed for memory; with the harness's 128 MiB it answers `resource_exhausted`, which is also safe but not what the row asserts.

### What should be done in the future
- N/A.

### Code review instructions
- `scripts/05-without-mechanism/run.py` (the patches are readable as a list), `out.txt`.

### Technical details
- Running the script takes about 2.5 minutes, most of it the call-cap case (it waits for the 60 s timeout).

## Step 7: Phase 6, measurements on this machine

The measurements ran the real slop binary's `eval-worker` through `jseval.Pool` (`scripts/03-measure/measure.go`, run from the worktree as a temporary `internal/zzmeasure` package that was deleted afterwards). The numbers do not call for changing the defaults: a warm program costs about 0.1 ms, a cold start about 0.13 s, an idle worker about 59 MiB resident.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Measure warm and cold latency, idle RSS, threads (risk 2), kill-and-replace; adjust defaults if needed.
**Inferred user intent:** know what the isolation costs before it ships.
**Commit (code):** none (measurement only; no default changed).

### What I did
- `GOWORK=off go build -tags sqlite_fts5 -o $S/slop ./cmd/slop` (100.8 MB, dynamically linked to libc: cgo).
- `go run ./internal/zzmeasure -slop $S/slop -n 20` → `scripts/03-measure/out.txt`.
- Side checks: `/usr/bin/time` of `slop eval-worker < /dev/null` and `slop --version`; `GODEBUG=inittrace=1`; a Python driver (`scratchpad/calls.py`) for the call round trip.

### Why
- Through the pool, not only the worker: the numbers include the pool's own work (reader goroutine, channel, JSON both ways).

### What worked
Linux 6.8.0-151-generic x86_64, go1.26.11, the machine otherwise idle (`scripts/03-measure/out.txt`):

| Measurement | Result |
| --- | --- |
| cold: start a worker, then `return 1 + 1` (n=20) | min 117 ms, median 137 ms, p95 167 ms (an earlier run: median 107 ms) |
| warm: a started worker (n=100) | min 80 µs, median 140 µs, p95 640 µs |
| one verb call's round trip (jobs of 100 calls, n=20) | median 50 µs, p95 80 µs |
| idle worker | VmRSS 58 944 kB, VmHWM same, VmData 143 656 kB, Threads 7 (all named `slop`) |
| after a TypeScript job (esbuild in the worker) | VmRSS 73 388 kB, VmData 160 172 kB, Threads 8 |
| regexp with timeout 1 s | answered after 1.250 s (timeout + 250 ms grace), every time |
| the next job right after the kill (reap + start + job, one worker allowed) | median 123 ms |

- Process start dominates cold start: `slop --version` takes 0.09–0.11 s as well; `inittrace` shows package inits are small (chroma lexers 7.4 ms, styles 6.1 ms, jsonschema 4.0 ms, the rest ≤ 1 ms each), so dispatching `eval-worker` before the CLI tree is built would save little.

### What didn't work
- **First run, the 100-call job: 137 ms, "1.372 ms per call".** Suspicious against the Python driver's 26 µs per call. Cause: the warm pool used the default `Jobs: 100`, and the 100 warm jobs before it retired the worker, so the 100-call job included a cold start. With `Jobs: 10000` the round trip is 30–50 µs.
- **First run hung in the kill-and-replace part** (moved to background, `kill -QUIT` showed `main.go:169`, the wait for `Started >= before+2`). My expectation was wrong, not the pool: the trivial job after the kill returned its worker to the idle list before the killed worker's exit triggered a refill, so the pool rightly kept one idle worker and started no third. Rewrote the measurement with `Workers: 1`, so the next job has to wait for the replacement.
- **Second run: `panic: rate_limited: this credential started 120 evals in the last minute`.** The slots (phase 4) applied to the measurement's single anonymous caller; the measurement pools now lift them.

### What I learned
- **Risk 2 (cgo threads).** No thread other than the Go runtime's starts in a worker (7 idle, 8 after esbuild ran; all named after the binary; the worker never calls into SQLite). But because the binary is cgo-linked, *every* runtime thread is a pthread with an 8 MiB stack mapping counted by `RLIMIT_DATA`: about 56–64 MiB of the 143–160 MiB VmData. This is the measured basis for the relative limit (step 2).
- RSS is far below VmData: the stacks are mostly untouched.

### What was tricky to build
- Finding the worker's pid for `/proc` without exposing it from the pool: the measurement scans `/proc/*/stat` for children of its own pid.

### What warrants a second pair of eyes
- The warm p95 (640 µs) and max (3.2 ms) are GC or scheduling noise on a desktop; staging numbers should be taken too (the guide asks for both).

### What should be done in the future
- Measure on staging (slop.yolo.scapegoat.dev) after deploy: cold start inside the container, and the warning check with the pod's real `memory.max`.
- Defaults kept: `idle: 1` (a cold start is ~0.13 s and happens only when two programs arrive within that time; another idle worker costs ~60 MiB resident), the 250 ms grace, the 10 s CPU margin, `IdleWorkerMB = 64` (59 MiB measured idle, 73 MiB after TypeScript).

### Code review instructions
- `scripts/03-measure/measure.go`, `out.txt`.

### Technical details
- Reproduce: from the worktree, `mkdir internal/zzmeasure && sed 's|^//go:build ignore$||' <ticket>/scripts/03-measure/measure.go > internal/zzmeasure/main.go && GOWORK=off go run ./internal/zzmeasure -slop /path/to/slop -n 20; rm -rf internal/zzmeasure`.

## Step 8: Live check through the CLI

A built `slop serve --local` on 127.0.0.1:18529 with a throwaway data directory, the CLI logged in as a member through the device flow, and then, through `slop eval`: a normal program, the memory bomb, the backtracking regexp and an infinite loop, each followed by `/healthz`, `slop whoami` and the server's RSS. The server answered after each, its RSS stayed at 69–70 MB, and the last normal program read what the first wrote. The trace is `scripts/04-live/trace.txt` (secrets redacted by the script; it contains none: `grep -c "slp_[A-Za-z0-9]\{6,\}"` is 0).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Run the real binary as a server, drive eval from the CLI, show the server survives, save a redacted trace, clean up.
**Inferred user intent:** evidence beyond unit tests that the shipped binary behaves.
**Commit (code):** none.

### What I did
- `scripts/04-live/live.sh <slop binary> <scratch dir> 18529`: writes `slop.yaml` (`listen`, `eval.timeout_s: 5`; memory default 512 MiB), starts the server, logs the CLI in (`slop auth login --scopes read,write`), approves the code over HTTP as bob (sign in through `/auth/local`, `POST /device` with read and write), runs the steps, stops the server and deletes data, credentials and config on exit. All output goes through a `sed` that redacts `slp_…` and `Bearer …`.

### Why
- A member (bob), not an admin, to show the default `eval.access: everyone` is what is exercised.
- `timeout_s: 5` so the two timeout cases take seconds; everything else is default.

### What worked
From `trace.txt`:
- normal eval: `wrote`, `"n": 1`, 0.17 s.
- memory bomb: `start`, `error: resource_exhausted: eval exceeded its memory limit (512 MiB)`, 1.8 s; then healthz 200, whoami bob, server RSS 70 056 kB.
- regexp: `error: unavailable: eval timed out`, 5.35 s; a new worker pid afterwards.
- infinite loop: `error: unavailable: eval timed out`, 5.11 s.
- normal eval after: `2`, 0.10 s.
- No eval line in the server log (no protocol violation, no unexpected exit).

### What didn't work
- **First attempt:** `slop auth login` failed with `Error: http_421: unknown host slop.localhost:18529`. With `--config`, `serve` takes the hosts from the file, and the file's defaults are derived from the default port 18300 (the server printed `main http://slop.localhost:18300`). This is documented behaviour (server-configuration troubleshooting). The script now writes `listen:` into the file instead of passing `--listen`.
- **Second attempt hung** (timeout 170 s, exit 124) with the login `Waiting…`: SLOP3-027's `approve-device.sh` approves with `scope=admin` too, which a member is not given, so the approval did not complete. The script now approves with read and write only.
- **Third attempt:** `error: invalid_argument: invalid document path "a"` — a document path needs a collection (`notes/a`). Fixed in the script.
- **A cleanup mistake of mine:** the first attempt used `$scratchpad/live` as its directory, which already held files from a run on 2026-11-28 (`bot.json`, `trace.sh`, `data`, …, not this ticket's); the script's `rm -rf "$S/data"` removed that old `data` directory. Later runs used a fresh `live-029` directory, deleted afterwards.

### What I learned
- The CLI prints a verb's logs before the error (`start` before `resource_exhausted`), so `extra.logs` from the worker reaches the person.

### What was tricky to build
- Nothing beyond the login flow.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- The same check on staging after deploy.

### Code review instructions
- `scripts/04-live/live.sh`, `scripts/04-live/trace.txt`.

### Technical details
- The worker command line as the server starts it: `slop eval-worker --memory-mb 512 --cpu-seconds 15 --jobs 100` (15 = timeout 5 + margin 10).

## Step 9: The eval tests under -race, and the closing state

Running the eval packages with `-race` found no data race, but two `pkg/host` tests failed under it, because the race-built test binary is also the worker. Both were made robust without weakening what they check, and the full suite was run once more at the final commit.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Final validation before handing back.
**Inferred user intent:** a branch the coordinator can push as is.
**Commit (code):** 1a8041e — "eval tests hold under -race (SLOP3-029)"

### What I did
- `GOWORK=off go test -race -tags sqlite_fts5 ./pkg/jseval ./pkg/host -run 'Eval|Pool|Worker|Protocol|Slots|Serve|Fresh|Reader|Warnings|TypeScript' -count=1`.
- `pkg/host/race_on_test.go` / `race_off_test.go`: `const raceDetector`.
- `TestEvalInfiniteLoop`: waits for `Retired + Killed == 1` (not reused, either way). `TestEvalLargeResultIsRefused`: skipped under `-race`.
- Re-ran the without-mechanism case for the retire rule: still fails without it (`{Started:2 Retired:0 Killed:0 …}`).

### Why
- Under `-race` the worker is slower (its own timer's `done` can lose to the server's kill 250 ms later) and bigger (the race runtime's shadow memory), so the infinite loop is sometimes killed rather than retired, and the 64 MiB result is `resource_exhausted` rather than `invalid_argument`. Both outcomes are safe; the tests now assert the property, not the race-free timing.

### What worked
- `-race`: `pkg/jseval` ok (14.7 s), `pkg/host` eval tests ok (20.9 s) after the change; no `DATA RACE` report anywhere.
- Final: `GOWORK=off go test -tags sqlite_fts5 ./... -count=1` green (1:36 wall); `go build ./...` untagged ok; `go vet -tags sqlite_fts5 ./...` clean; `gofmt -l` empty; archtest ok; `node --test apps/grove/test/ops.test.cjs` pass 30, fail 0. No worker process left.

### What didn't work
- Before the change, under `-race`: `--- FAIL: TestEvalInfiniteLoop (5.49s)` (flaky: passed on the next run) and `eval_workers_test.go:81: eval map[source:return 'x'.repeat(64 << 20)]: want invalid_argument, got 429 map[error:map[code:resource_exhausted … message:eval exceeded its memory limit (512 MiB)]]`.

### What I learned
- CI (`Makefile`, `.github/workflows/publish-image.yaml`) does not run `-race`, so this was not breaking the gate, but the tests should hold for whoever runs it.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- See "Open" below.

### What should be done in the future
- See "Open" below.

### Code review instructions
- `git log --oneline 5230bc4..1a8041e` on `task/slop3-029-eval-workers`; start with `pkg/jseval/pool.go`, then `serve.go`, `worker.go`, `limits_linux.go`, `slots.go`, then `pkg/commands/eval.go` and `pkg/host/host.go`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/jseval ./pkg/host ./pkg/config -run 'Eval|Pool|Worker|Protocol|Slots|Serve|Fresh|Reader|Warnings' -count=1 -v`

### Technical details

**Commits** (branch `task/slop3-029-eval-workers`, from `5230bc4`):

| Commit | Subject |
| --- | --- |
| 5fbff70 | eval: the program's scope moves to pkg/jseval, over a Caller (phase 1) |
| 4b91ac7 | eval: the worker process, slop eval-worker (phase 2) |
| 0843c7e | eval runs in worker processes: the pool and the server's loop (phase 3) |
| b5637ea | eval: slots per credential and per person, and Retry-After (phase 4) |
| 02c1303 | eval: resource_exhausted is 429, start-up warnings, the help on eval's limits (phase 5) |
| 1a8041e | eval tests hold under -race |

**Differences from the guide** (each also an "Implementation note" in the guide where it matters):
1. `RLIMIT_DATA` is the idle worker's VmData + `memory_mb`, not `memory_mb` (cgo thread stacks; step 2).
2. `RLIMIT_CPU`: a per-job soft limit under a lifetime hard limit, and the worker subscribes to SIGXCPU (step 2).
3. `Serve` sets no limits; `WorkerMain`/`WorkerSetup` do (step 2).
4. Protocol: errors nest under `"error"`; `done` carries `"heap"`; the server also caps verb answers sent to the worker (step 2/3).
5. `host.Open` starts no worker; `ListenAndServe` warms and closes (step 3).
6. The config block landed in phase 3, not 5 (step 3).
7. `commands.EvalTimeout` removed; `TestEvalProgram` lost its last three lines to `TestEvalInfiniteLoop` (step 3).
8. `/proc/self/fd` in a worker has three runtime descriptors besides 0–2 (step 2).
9. `resource_exhausted` already existed (page runtime, `app.verb`); it is 429 for all (step 5).
10. Risk 2 is inverted: thread stacks are counted (step 7).
11. Only the HTTP door sets `Retry-After`; MCP returns the error in its tool result as before.

**Open:**
- Measure on staging (slop.yolo.scapegoat.dev): cold start in the container and the cgroup warning with the pod's `memory.max`. The production deployment's memory limit should be checked against 4 × (512 + 64) MiB before eval is opened to everyone there; lower `eval.workers` or `eval.memory_mb` if it does not fit.
- `Pdeathsig` is per forking thread (step 3).
- A pool that is never closed (a process killed with SIGKILL or SIGQUIT) leaves its empty `$TMPDIR/slop-eval-*` directory: two were left by the measurement runs I killed (15:41, 15:45; no files in them) and I removed them. A server restart does not clean old ones up.
- The pre-existing loss of `.trace` on an uncaught verb error (step 1).
- Section 11.3's further hardening (Landlock, seccomp, a separate user) is not part of P1w.
- `eval.access: admins` on staging/production can now be reconsidered; that is an operator decision, not made here.

## Step 10: Review P1, a killed worker's reader could block forever

Codex's review of PR #61 found that a worker the server stopped reading could never be reaped. `worker.read` delivered each message with a plain `w.msgs <- m` on a channel of 16; when `Run` gave up on a job (timeout, cancel, protocol violation: kill and return) while the worker's stdout still held more than 16 further messages, the send blocked for good. Killing the process does not unblock a channel send, so `readDone` never closed, the goroutine waiting on it never called `cmd.Wait()` / `p.exited(w)`, the dead worker kept its place in the pool, and `Pool.Close()` hung on `w.exited`. I reproduced it with three subtests (each fails without the fix, nine runs out of nine), fixed it with a cancellation path for delivery, and committed it as `d79ee9b`.

The fix is a `dead` channel per worker, closed once by `discard()`. `kill` calls it, and `Run` calls it on every way out that does not put the worker back in the pool; `read` selects between the send and `dead`, and on `dead` copies the rest of the worker's stdout to `io.Discard` until it ends, so the pipe drains and `Wait` proceeds. A worker put back after a normal `done` is untouched.

### Prompt Context
**User prompt (verbatim):** "look at acodex code review comments"
**Assistant interpretation:** The coordinator verified two Codex findings on PR #61 and asked for each to be fixed in the SLOP3-029 worktree, with a test that fails without the fix, one commit per finding, not pushed, and the diary continued here.
**Inferred user intent:** Close the review's real defects before the PR merges, with evidence that each test catches its defect.
**Commit (code):** d79ee9b — "eval: a killed worker's reader no longer blocks, so it is reaped (SLOP3-029, review P1)"

### What I did
- Read `pkg/jseval/pool.go` (`Run`, `start`, `worker.read`, `kill`, `put`, `Close`) and `serve.go`.
- Wrote the test first (`pkg/jseval/pool_test.go`):
  - `floodWorker`, a fake worker mode `flood` that answers each job by its source: `violate` writes `{"t":"principal",…}` and 10000 `log` lines in **one** `os.Stdout.WriteString`; `flood` sends logs until it is killed; anything else is `done` with `1`. It loops over jobs, so the same pool can run the following eval.
  - `TestKilledWorkerIsReaped` with subtests `violation`, `cancel` (fake flood, context cancelled at 50 ms) and `real worker` (`for (;;) console.log('flood')` in a real worker with `Logs`/`LogBytes` at 1<<30, cancelled at 200 ms). Each, with `Workers: 1`, then requires `Live == 0` within 3 s (`waitLive`), a next program `return 1` to run, `Close()` to return within 5 s, and `runtime.NumGoroutine()` to come back to its count before the pool was made.
- Ran it with the old `pool.go` (`git show HEAD:pkg/jseval/pool.go > pkg/jseval/pool.go`, then the fixed copy back from the scratchpad).
- The fix in `pool.go`: `worker.dead`, `worker.deadOnce`, `(*worker).discard()`; `read` selects on `w.msgs <- m` and `<-w.dead`; `kill` calls `discard` first; `Run` defers `if !kept { w.discard() }`; `put` returns whether the worker is idle again (`kept = p.put(...)`).

### Why
- The finding suggested this shape (a channel closed by `kill` and by `Run`'s exit paths). Draining rather than just returning matters for the case where the worker is not killed but retired (stdin closed after `done`): a worker that keeps writing would block on a full pipe and never see its stdin end; draining lets it run to its exit.
- The deferred `discard` in `Run` makes the invariant local: a worker `Run` does not put back is never read again. Every non-`done` path already kills or has seen the reader finish, so it is belt and braces, but it does not depend on each future exit path remembering to kill.
- Closing `msgs` after the drain keeps the reader's contract (msgs closed when stdout ends). `readErr` is left nil there, which `ended` treats as an ordinary end: it then reports the context's error, or `killedByUs` as "the eval worker was stopped" (the `Close`-while-running case), as before.

### What worked
- With the fix: `go test -run TestKilledWorkerIsReaped -count=20` ok (6.6 s); with `-race -count=20` ok (70 s).
- Gates at `d79ee9b`: `gofmt -l pkg cmd internal` empty; `go vet -tags sqlite_fts5 ./...` clean; `go build ./...` untagged ok; `internal/archtest` ok; `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` green (1:54 wall); `-race` on `pkg/jseval` ok (16.7 s) and on `pkg/host -run Eval` ok (25.5 s).

### What didn't work
- Without the fix, every subtest fails the same way (three runs each, `-timeout 8s`/`15s`), e.g. for `violation`:
  ```
  === RUN   TestKilledWorkerIsReaped/violation
      pool_test.go:465: live workers: {Started:1 Retired:0 Killed:1 Live:1 Idle:0 Running:0}, want 0
  panic: test timed out after 15s
  goroutine 36 [chan send]:
  github.com/go-go-golems/slop-computer/pkg/jseval.(*worker).read(...)
  	.../pkg/jseval/pool.go:596 +0x18c
  goroutine 12 [chan receive]:
  github.com/go-go-golems/slop-computer/pkg/jseval.(*Pool).start.func2()
  	.../pkg/jseval/pool.go:559 +0x4a
  goroutine 9 [chan receive]:
  github.com/go-go-golems/slop-computer/pkg/jseval.(*Pool).Close(...)
  ```
  `cancel` fails at `pool_test.go:478` and `real worker` at `pool_test.go:497` with the same `Live:1`. The panic is the test's own timeout: `waitLive`'s `t.Fatalf` runs the cleanup `p.Close`, which hangs on `w.exited`, which is the finding's last symptom. The dump shows the whole chain: the reader on `chan send` at `pool.go:596`, the waiter on `<-w.readDone` at `:559`, `Close` on `<-w.exited`.
- The first version of `violation` sent the 10000 logs one `Send` at a time and passed once without the fix: the server's kill can land before the worker has written 17 messages. Writing the violation and all the logs in one write puts ~400 KB behind the violation at once (64 KiB in the pipe, the rest blocking the writer), so the reader always has more than 16 to deliver however soon the kill lands. After that change it failed 3/3 without the fix.
- My first `real worker` variant used a 300 ms timeout instead of a cancel. It passed without the fix: the worker's own timer ends the loop with a clean `done`, so `Run` reads every log up to `done` and never stops early. Cancelling from the caller is what leaves a writer behind.
- My first run of the test without the fix had no `-timeout`; it hung past the 2-minute tool limit. I then ran `pkill -f 'jseval.test'`, which matched the shell running the command itself and killed it (exit 144). No test process was left (checked with `ps`). Later runs used `go test -timeout`.
- The hung runs without the fix ended in a test-timeout panic, so `Close` never removed the pool's directory: 15 empty `/tmp/slop-eval-*` directories (17:36 to 17:45). I removed them by that time window; none contained files.

### What I learned
- A kill is not a cancellation for in-process goroutines: anything that relays a process's output through a bounded channel needs its own way out, or the process's death is never observed.
- Reproducing "more than the buffer behind the stop" needs the bytes to be in flight before the stop; a fast server can otherwise stop the writer before the backlog forms.

### What was tricky to build
- The lifetime chain is reader → `readDone` → `cmd.Wait` → `close(exited)` → `p.exited` (frees `n`). The fix must not break the case it lives beside: a kill from `context.AfterFunc` while `Run` is still selecting on `msgs`. There the reader may close `msgs` (after the drain) before `Run` sees `jctx.Done()`; `Run` then gets `!ok` and `ended` checks `ctx.Err()`/`jctx.Err()` first, which `AfterFunc` guarantees are set, so the answer is still "eval cancelled"/"eval timed out".
- `discard` can be called by `kill` (from `AfterFunc`, `violation`, `ended`, `Close`) and by `Run`'s defer, possibly concurrently: hence `sync.Once`. `kill` calls it before its early return on an exited worker, which is harmless.

### What warrants a second pair of eyes
- Messages are dropped once `dead` is closed. That only happens after the server gave up on the job, with one exception: `Close` killing a worker still running a job after its 1 s grace now drops the logs that worker sent after the kill. The job fails as "the eval worker was stopped" either way.
- The drain waits for EOF, i.e. for every holder of the stdout pipe's write end to close it. The worker is a Go process with no children and is killed by process group, so this holds; a future worker that could spawn a child outside its group would keep the reader (and `Wait`) alive.

### What should be done in the future
- N/A for this finding.

### Code review instructions
- `git show d79ee9b`; in `pkg/jseval/pool.go` read `(*worker).read`, `discard`, `kill`, the deferred `discard` near the top of `Run`, and `put`'s new return value.
- `GOWORK=off go test -tags sqlite_fts5 -count=20 -run TestKilledWorkerIsReaped ./pkg/jseval/` and the same with `-race`.
- To see the failure: `git show 1a8041e:pkg/jseval/pool.go > pkg/jseval/pool.go`, run the test with `-timeout 15s -v`, then `git checkout pkg/jseval/pool.go`.

### Technical details
- `read`'s loop now ends with:
  ```go
  select {
  case w.msgs <- m:
  case <-w.dead:
      _, _ = io.Copy(io.Discard, out)
      close(w.msgs)
      return
  }
  ```
- Test workers use the pool's `testPool` defaults (128 MiB, `Workers: 1` here). No worker process and no `slop-eval-*` directory was left after the fixed runs.

## Step 11: Review P2, a call refused in the worker skipped a call number

The second finding: in `runJob`'s `call` (`pkg/jseval/serve.go`), `n++` ran before the arguments were serialized and their size checked, and both refusals throw a catchable `invalid_argument` without sending anything. A program that caught one and then made a valid call sent it with a skipped number; the server's `m.N != calls` check took that for a protocol violation, killed the worker and failed the eval with `internal`. The test reproduced exactly that message without the fix; the fix advances `n` only after the local checks, just before the send, and is committed as `8aee817`.

The quota now counts what the server counts: calls sent. A call refused in the worker (the quota itself, arguments that are not JSON, arguments over the message limit) takes no number and does not count toward `max_calls`. That is user-visible, so the CLI reference's limits table says so.

### Prompt Context
**User prompt (verbatim):** see Step 10
**Assistant interpretation:** Fix P2 with its own test and commit; decide and document whether a locally refused call counts toward `max_calls`.
**Inferred user intent:** A program that handles a bad argument and goes on must keep working, and the worker's and server's counts must agree.
**Commit (code):** 8aee817 — "eval: a call refused in the worker takes no call number (SLOP3-029, review P2)"

### What I did
- Wrote `TestRefusedCallKeepsTheSequence` (`pkg/jseval/pool_test.go`), a real worker with `MaxCalls: 3`, `MaxMessage: 1 MiB`: `slop.whoami({n: NaN})` (not JSON: `json: unsupported value: NaN`) and `slop.whoami({big: 'x'.repeat(2 << 20)})` (too large) are caught, then three valid calls, then a fourth. Expected `[["invalid_argument","invalid_argument","quota_exceeded"],["usr_1","usr_1","usr_1"]]`, no kill, the worker idle again.
- `serve.go`: the quota check is `n >= lim.Calls` before the checks, `n++` moved to just before `w.Send(&Msg{T: MsgCall, … N: n …})`, with a comment that `n` is the calls sent, the sequence the server checks and the count `lim.Calls` bounds.
- `pkg/doc/topics/02-cli-reference-guide.md`, the "Verb calls" row: "a call refused for its arguments (not JSON, or over 16 MiB) is not sent and does not count".

### Why
- Counting refused calls would need the server to know about calls it never received; keeping one number on both sides is simpler and is what the server already does (`calls++` per received call, `calls > MaxCalls` as its own backstop). A refused call costs the server nothing, and a loop of refused calls is still bounded by the program's timeout.
- My first draft of the test used `MaxCalls: 2`, which under the old code hit `quota_exceeded` on the first valid call (the two refusals had used the quota) and so never sent the skipped number. With 3 the old code sends call 3 as the first message, which is the reported failure.

### What worked
- With the fix: the test passes, `-count=20` ok (2.2 s); `TestServe*` and `TestPoolRunsAJob` unchanged; `TestEvalCallCap` in `pkg/host` (1000 calls then `quota_exceeded`) still passes in the full suite.
- Gates at `8aee817`: `gofmt -l` empty; `go vet -tags sqlite_fts5 ./...` clean; untagged `go build ./...` ok; archtest ok; `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` green (1:09 wall); `-race` on `pkg/host -run Eval` ok (25.5 s); `-race` on `pkg/jseval`: see below.

### What didn't work
- Without the fix (`MaxCalls: 3`):
  ```
  === RUN   TestRefusedCallKeepsTheSequence
  2026/11/29 17:51:34 eval worker 2494569: protocol violation: call 3 after 0
      pool_test.go:518: err = internal: the eval worker broke the protocol: call 3 after 0
  --- FAIL: TestRefusedCallKeepsTheSequence (0.10s)
  ```
- The first `-race` run of the whole `pkg/jseval` package after this change ended `FAIL github.com/go-go-golems/slop-computer/pkg/jseval 17.715s`; I had kept only the last two lines, so which test failed is not recorded. An immediate rerun printing any `--- FAIL`/`DATA RACE` lines printed nothing; the next 30 runs (5, then 25 with `-v`, stopping on the first failure) all passed. It was most likely one of the timing-sensitive pool tests under `-race` (step 9 describes the same class in `pkg/host`), but that is a guess.

### What I learned
- A sequence number and a quota counter are different things only if some attempts are not transmitted; once they are the same number, it must advance only on transmission.

### What was tricky to build
- Choosing the test's numbers so the old code fails on the sequence rather than the quota (see Why).

### What warrants a second pair of eyes
- The one unexplained `-race` failure of `pkg/jseval` (1 of 31 runs).
- The quota check now comes before the argument checks, so at the quota a call with bad arguments reports `quota_exceeded` rather than `invalid_argument`; either is a refusal, and neither is sent.

### What should be done in the future
- If the `pkg/jseval` `-race` flake shows again, keep the full `-v` output to see which test it is.

### Code review instructions
- `git show 8aee817`; `pkg/jseval/serve.go` `runJob`'s `call`; the server side is `Run`'s `case MsgCall` in `pool.go` (unchanged).
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestRefusedCallKeepsTheSequence|TestServe' -v ./pkg/jseval/`

### Technical details

**Review commits** (branch `task/slop3-029-eval-workers`, after `1a8041e`, not pushed):

| Commit | Subject |
| --- | --- |
| d79ee9b | eval: a killed worker's reader no longer blocks, so it is reaped (review P1) |
| 8aee817 | eval: a call refused in the worker takes no call number (review P2) |
