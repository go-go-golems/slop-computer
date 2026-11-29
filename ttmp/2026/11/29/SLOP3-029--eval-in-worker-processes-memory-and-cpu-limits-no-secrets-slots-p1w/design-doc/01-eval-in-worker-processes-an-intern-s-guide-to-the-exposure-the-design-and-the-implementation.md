---
Title: 'eval in worker processes: an intern''s guide to the exposure, the design and the implementation'
Ticket: SLOP3-029
Status: active
Topics:
    - slop
    - security
    - eval
    - sandbox
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/commands/eval.go
      Note: today's eval verb (runEval, the scope, errors)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/config/config.go
      Note: eval.access, the stopgap
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/host.go
      Note: where the pool is created and closed
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/verbs/verb.go
      Note: Table.Call and Error.Status
    - Path: repo://ttmp/2026/11/29/SLOP3-029--eval-in-worker-processes-memory-and-cpu-limits-no-secrets-slots-p1w/scripts/01-goja-interrupt/main.go
      Note: 'experiment: the interrupt vs builtins'
    - Path: repo://ttmp/2026/11/29/SLOP3-029--eval-in-worker-processes-memory-and-cpu-limits-no-secrets-slots-p1w/scripts/02-rlimit-child/main.go
      Note: 'experiment: RLIMIT_DATA contains a Go child'
ExternalSources: []
Summary: 'slop''s eval verb runs any signed-in caller''s JavaScript inside the server process, where nothing bounds its memory and a native builtin can ignore the timeout. This guide explains the parts involved, shows the exposure with two experiments, and designs P1w: a pool of worker processes that run the JavaScript with hard limits and no credentials, while every permission check stays in the server.'
LastUpdated: 2026-11-29T10:08:18.141829121-05:00
WhatFor: Understanding and implementing P1w (eval in worker processes)
WhenToUse: Before changing pkg/commands/eval.go, adding the eval worker pool, or reviewing its security
---

# eval in worker processes: an intern's guide

slop has a verb called `eval`. It takes a short JavaScript program, runs it on the server, and lets the program call every other slop verb as the person who sent it. It is how an agent does twenty things in one request instead of twenty requests. Any signed-in caller may use it by default.

The program runs inside the slop server process, in the same Go heap as everything else. Nothing limits how much memory it may use. A one-line program can therefore make the operating system kill the whole server, for every user at once. The 60-second timeout does not fully help either: this guide shows a regular expression that ignored the timeout for 21 seconds.

P1w is the milestone that fixes this. The JavaScript moves into separate **worker processes** that have hard memory and CPU limits and hold no credentials. The server keeps every permission check. A worker that misbehaves can only lose its own job.

The guide has three parts:
- **Part I (sections 1–4)** explains how `eval` works today and why its exposure is real, with the code and two experiments.
- **Part II (sections 5–11)** designs the worker processes: the process, its limits, the protocol, the pool, the slots, the errors and the security argument.
- **Part III (sections 12–15)** is the implementation plan: phases, files, tests, an API reference, and open questions.

> [!summary]
> - `eval` runs untrusted JavaScript in the server's goja runtime (`pkg/commands/eval.go`). goja has no memory limit, and its interrupt does not reach code that is stuck inside a native builtin.
> - P1w runs each program in a `slop eval-worker` process with `RLIMIT_DATA`, a CPU limit, a heap watchdog, an empty environment and no files. Verb calls go back to the server over a pipe and are checked there as the caller.
> - A pool keeps a few warm workers. Slots per credential and per person stop one caller from holding every worker. A timeout or a dead worker kills only that job.

**Code references** are to branch `task/slop3-028-one-principal` at `5230bc4` (PR #60), which contains the current `eval`. `main` is behind it.

---

## Part I — How eval works today

## 1. The parts of slop you need

This section names the pieces of slop that `eval` touches. Each gets a sentence or two; later sections refer back to them.

- **Store.** A unit of data with an owner, in its own SQLite file: documents, files, tables and a log of changes. Most verbs act on one store.
- **Verb.** One named platform operation, such as `docs.set` or `store.new`. slop has one Go table of verbs (`verbs.Table`, `pkg/verbs/verb.go`). Each verb declares its arguments, its **effect** (`read`, `write`, `govern` or `program`) and a `Run` function.
- **Door.** A way into slop. The CLI and scripts use `/api/v1/<verb>`, AI agents use MCP at `/mcp`, and browsers use pages. Every door ends in the same call, `Table.Call(ctx, principal, name, args)` (`pkg/verbs/verb.go:256`).
- **Principal.** The value that says who is acting: a person, the credential they presented (a browser session or a delegate), and a chain of limits. It is opaque: only `pkg/access` and `pkg/identity` can create one (ticket SLOP3-028). Every permission decision takes a principal.
- **Delegate.** A credential that acts as a person within limits: some stores, a maximum level, an effect such as read-only, an expiry, a model budget. The CLI's login is a delegate, and so is each coding agent's credential.
- **goja.** A JavaScript interpreter written in Go (`github.com/dop251/goja`). slop runs app code (actors, app verbs) and `eval` programs in goja. A goja `Runtime` is not safe for concurrent use; one goroutine runs it at a time.

Three apps also run JavaScript that is not `eval`. They matter here only to show what P1w leaves alone:

| JavaScript | Who writes it | Where it runs | In P1w? |
| --- | --- | --- | --- |
| `eval` programs | any caller allowed to use `eval` | the server process, goja | **yes** |
| actors (an app's server code) | platform admins (only they may push app code) | the server process, goja | no |
| app verbs (`app.verb`) | platform admins (part of the app) | the server process, goja | no |
| the Grove page assistant | a model, in the person's browser | a QuickJS sandbox in a Web Worker (SLOP3-027 G3b) | no |

The line between the rows is who wrote the code. Code that only platform admins can install is trusted to the same degree as the server. Code that any signed-in caller can send is not. Only `eval` is in the second group.

## 2. The eval verb

### 2.1 What a caller sees

`eval` takes four fields (`EvalIn`, `pkg/commands/eval.go:235-240`):

| Field | Meaning |
| --- | --- |
| `source` | the program body; a top-level `return` gives the result |
| `args` | any JSON, visible to the program as `args` |
| `readOnly` | when true, calling any verb whose effect is not `read` throws `permission_denied` |
| `ts` | the source is TypeScript; its types are removed before it runs |

It answers `{result, logs}`. Inside the program, every verb is a synchronous function: `slop.store.new({id: 'inbox'})`, `slop.docs.set({...})`. From the CLI (`cmd/slop/cmds/extra.go:168-228`):

```sh
slop eval -e 'return slop.store.ls({}).map(s => s.id)'
slop eval -f import.js --args '{"csv": "..."}' --read-only
```

The same verb is `POST /api/v1/eval` and the MCP tool `eval`.

A real program from the test suite (`TestEvalProgram`, `pkg/host/stores_test.go:21`) imports a CSV into a new store and builds a site:

```js
slop.store.new({ id: 'inbox' });
slop.files.put({ store: 'inbox', path: 'books.csv', text: args.csv });
const rows = slop.files.cat({ store: 'inbox', path: 'books.csv', as: 'csv' });
slop.store.new({ id: 'library' });
slop.docs.set({ store: 'library', batch: rows.map(r => (
  { path: 'books/' + r.isbn, data: { title: r.title, year: Number(r.year) } })) });
console.log('imported', rows.length, { ok: true });
return { books: rows.length };
```

Each line is one verb call, and each call is checked separately as the caller. The store log records every write as made by the person, through `eval`, with the delegate's id (`via: eval:dlg_…`).

### 2.2 The code

The verb is defined in `evalVerbs` (`pkg/commands/eval.go:25-37`), and `runEval` (`:43-130`) does the work:

```go
func runEval(ctx, e evalEnv, p access.Principal, source string, args any, readOnly, ts bool) (any, error) {
	vm := goja.New()                 // a fresh runtime per program
	jsrt.ForAppCode(vm)              // source maps may not open files
	inner := p.Through("eval")       // the caller, with a step for the log
	// console.log/info/warn/error/debug append to logs (at most 1000 lines)
	// slop.<group>.<verb>(args): for every verb but eval itself:
	fn := func(call goja.FunctionCall) goja.Value {
		args := call.Argument(0) as a map
		if readOnly && v.Effect != access.EffectRead { throw permission_denied }
		res, err := e.Verbs.Call(ctx, inner, v.Name, args)   // the normal check, as the caller
		if err != nil { throw(vm, err) }                     // a JS Error with .code, .extra
		return toJS(vm, res)                                 // through JSON
	}
	timer := time.AfterFunc(EvalTimeout, func() { vm.Interrupt("eval timed out") })   // 60 s
	stop  := context.AfterFunc(ctx, func() { vm.Interrupt("eval cancelled") })
	program := "(function(){" + source + "\n})()"   // same first line, so error lines match
	if ts { program = tscompile.Compile(...) }      // esbuild, in this process
	val, err := vm.RunScript(name, program)
	return {result: exportJSON(vm, val), logs}
}
```

Notice four things about this code:

- **The principal never enters JavaScript.** The program sees functions, not the principal. Each function closes over `inner` and calls the verb table with it. This is the property P1w keeps: the permission check happens in Go, as the caller, for every step.
- **Values cross the boundary as JSON.** `toJS` and `exportJSON` marshal through JSON, so a program cannot hand a Go object to a verb or get one back. That makes the boundary easy to move into another process: it is already a serialization boundary.
- **The timeout is an interrupt.** `vm.Interrupt` asks the VM to stop at its next instruction. Section 3.2 shows where that falls short.
- **TypeScript is compiled in the server.** `tscompile.Compile` runs esbuild's transform on the caller's source, inside the server process.

### 2.3 Who may call it

`eval` declares `Effect: access.EffectProgram` and `Action: authz.Program`. `program` means "this verb runs other verbs, and each of those is checked as it runs", so even a read-only delegate may start an `eval`. Its program can then only call read verbs, because the read-only limit applies to each call the program makes.

One server setting restricts it. `eval.access` in `slop.yaml` is `everyone` (the default) or `admins` (`pkg/config/config.go:71-79`):

```yaml
eval:
  access: admins   # until eval runs in worker processes (SLOP3-027 P1w)
```

With `admins`, the verb refuses everyone else with `permission_denied: eval is for admins on this server (eval.access: admins)` (`eval.go:33-35`). This setting was added in SLOP3-027 P0 as the stopgap for exactly the exposure this guide fixes. The default was left at `everyone` so existing users were not broken.

## 3. The exposure

### 3.1 Memory

goja allocates JavaScript values on the Go heap. The server's Go heap holds every request, every open store and every actor. There is no per-runtime memory limit in goja and no way to add one: the Go runtime has no notion of "this goroutine's memory". So this program:

```js
const a = []; for (;;) a.push(new Array(1e6));
```

grows the server's heap until the kernel's out-of-memory killer kills the server process. Every user's requests fail, every actor stops, and the server restarts (if something restarts it).

The timeout does not prevent this. Memory grows faster than 60 seconds allows; at a few gigabytes per second, a container with a 2 GiB limit is gone in under a second.

### 3.2 CPU, and where the interrupt does not reach

`vm.Interrupt` sets a flag that the VM checks between JavaScript instructions. A loop written in JavaScript executes instructions, so it stops promptly. Code that spends its time inside one native function (a builtin implemented in Go) executes no JavaScript instructions until that function returns, so the flag is not checked.

This is easy to state and easy to underestimate, so it was measured. The experiment is in `scripts/01-goja-interrupt/` (run with `go run`). Each program gets an interrupt after 200 ms:

```text
plain loop                   returned after    200ms (interrupt at 200ms); heap grew      0 MiB; error: timeout
array growth (bounded)       returned after    201ms (interrupt at 200ms); heap grew     23 MiB; error: timeout
one big repeat               returned after    701ms (interrupt at 200ms); heap grew    256 MiB; error: timeout
regexp backtracking          returned after  21.583s (interrupt at 200ms); heap grew      0 MiB; error: timeout
```

What the four rows show:

- **Plain JavaScript loops stop on time,** with or without allocation.
- **One builtin can allocate a lot before the interrupt lands.** `'x'.repeat(2**28)` allocated 256 MiB in one call. Ten such calls in a row reach gigabytes, and each call returns before the next instruction check.
- **A regular expression can ignore the interrupt for as long as it likes.** `/(a+)+$/.test('a'.repeat(27) + 'b')` backtracks exponentially inside the regexp engine (goja uses `dlclark/regexp2`). It returned after 21.6 s, 108 times the interrupt delay. Add three more `a`s and it runs for minutes. While it runs, it holds a server goroutine and a CPU core, and the `eval` request is still open.

The conclusion is that no setting inside the server process can bound an `eval` program. The only reliable stop is to kill the process the program runs in, and that requires the program to be in a process of its own.

### 3.3 Other things that run in the server for eval

- **The TypeScript compiler** runs esbuild on the caller's source in the server (inside `runEval`). esbuild is robust, but it is a large parser running on untrusted input, and its memory use grows with the input.
- **Output size.** `logs` keeps at most 1000 lines, but each line and the result have no size limit. A program can return a 500 MiB string, which the server then marshals into a response.

### 3.4 Who can do this today

Any principal that passes `eval`'s gate: every signed-in member on a server with the default `eval.access: everyone`, including through a read-only delegate, because `eval`'s effect is `program`. On staging and production the recommended mitigation until P1w ships is `eval.access: admins`.

## 4. What must stay true

P1w changes where JavaScript runs. It must not change what `eval` means. These are the properties that existing tests and users depend on, and the ones the new design must keep:

1. **Every verb call is checked as the caller,** with the same principal the door authenticated, narrowed by `Through("eval")`. The store log shows `via: eval:<credential>`.
2. **`readOnly` is checked per call, by effect,** so a read-only program cannot write through `app.verb` (SLOP3-027 P0; `TestEvalReadOnlyRefusesAppVerb`).
3. **`eval.access: admins` still works.**
4. **Errors keep their codes.** A verb error inside the program is a JavaScript `Error` with `.code`, `.trace` and `.extra`. An uncaught one becomes the response's error with the verb's code (`evalError`, `eval.go:150-177`). Timeouts answer `unavailable`.
5. **Line numbers match the source,** because the wrapper keeps the program on its first line.
6. **The result and logs have the same shape:** `{result, logs}`.

---

## Part II — The design

## 5. Goals and non-goals

**Goals.**
- A program can exhaust only its own worker: memory, CPU, time. The server and other callers keep running.
- The worker holds no credential, no secret, no open file and no path into the data directory. It runs JavaScript and nothing else.
- One caller cannot occupy every worker.
- The behaviour in section 4 is unchanged.

**Non-goals.**
- Isolating actors and app verbs. Platform admins install that code. Moving it into workers is possible later with the same pool, but it is a separate decision with different latency costs.
- Defending against a bug in goja that lets JavaScript execute arbitrary Go code. P1w reduces what such a bug could reach (section 11.3); it does not claim to stop it.
- `slop eval --local`, the `store` object in scope, `calls`/`writes` in the result, and async programs. These are later SLOP3-027 items (P3). The design leaves room for them.

## 6. Architecture

```mermaid
flowchart LR
  subgraph server["slop serve (parent process)"]
    door["doors: /api/v1, /mcp, CLI"] --> table["verbs.Table.Call(p, 'eval')"]
    table --> ev["eval Run: slots, pool.Run(job)"]
    ev <-->|"call(verb,args) / ret / err"| loop["parent loop: checks each call as p"]
    loop --> table2["verbs.Table.Call(p.Through('eval'), verb)"]
    table2 --> stores[("stores")]
  end
  subgraph worker["slop eval-worker (child process)"]
    vm["goja runtime: the program"] 
  end
  loop <-->|"stdin/stdout: NDJSON"| vm
  style worker fill:#fbeae8,stroke:#b42318
  style stores fill:#e8ecfb,stroke:#2c46c9
```

The principal stays in the parent, in the parent loop's closure, exactly where it is today in `runEval`'s closure. The worker receives the program and the list of verb names, runs the program, and for each `slop.x.y(args)` writes a `call` message and waits for the answer. The parent checks the call as the principal, runs it, and writes back `ret` or `err`. The worker has nothing it could present to anyone: if a program took over the worker entirely, the only thing it could do is send `call` messages, which the parent checks as the caller anyway.

One `eval` from start to finish:

```mermaid
sequenceDiagram
  participant C as caller (CLI, MCP)
  participant P as parent (eval Run)
  participant W as worker (goja)
  C->>P: eval {source, args, readOnly}
  P->>P: gate (eval.access), acquire slot, take worker from pool
  P->>W: job {id, source, args, verbs, limits}
  W->>W: build scope, run program
  W->>P: call {n:1, verb: "store.ls", args}
  P->>P: readOnly? then Table.Call(p.Through("eval"), "store.ls", args)
  P->>W: ret {n:1, value}
  W->>P: log {line}
  W->>P: done {value} (or done {error})
  P->>P: return worker to pool, release slot
  P->>C: {result, logs}
  Note over P,W: on timeout: SIGKILL W, answer unavailable; on W exit: answer resource_exhausted
```

## 7. The worker process

### 7.1 Starting it

The worker is the slop binary itself, run as a hidden subcommand: `slop eval-worker`. Using the same binary means the worker always has the same goja version, the same `jsrt.ForAppCode` setup and the same TypeScript compiler as the server, with nothing extra to deploy.

The parent finds its own binary with `os.Executable()` and starts the worker with `os/exec`:

```go
cmd := exec.Command(self, "eval-worker", "--memory-mb", "512", "--cpu-seconds", "70")
cmd.Env = []string{"GOMAXPROCS=2", "GOMEMLIMIT=448MiB", "TZ=UTC"} // nothing inherited
cmd.Dir = emptyDir                       // a fresh empty temp directory
cmd.Stdin, cmd.Stdout = jobsPipe, msgsPipe
cmd.Stderr = boundedLog                  // the worker's own crash output, capped
cmd.SysProcAttr = &syscall.SysProcAttr{
	Setpgid:   true,                     // its own process group: killable as a unit
	Pdeathsig: syscall.SIGKILL,          // dies if the parent dies (Linux)
}
```

What each line prevents:

- **`cmd.Env`** is set explicitly, so nothing from the server's environment is inherited. slop reads its secrets from files named in `slop.yaml` (OIDC client secret, Stripe keys, the HMAC key in `<data>/secret.key`) and the model provider's credentials from Pi's agent directory. None of those paths or values reach the worker, and neither do `HOME`, proxy settings or any `SLOP_*` variable.
- **`cmd.Dir`** is an empty directory, so a relative path leads nowhere. The worker never receives `--data` or `--config`.
- **No extra file descriptors.** Go's `os/exec` passes only stdin, stdout, stderr and `ExtraFiles`, and opens everything else with close-on-exec. The SQLite files and listening sockets of the server are not inherited. A test checks this (section 13).
- **`Setpgid` and `Pdeathsig`** make the worker die with the parent and let the parent kill it, and anything it started, with one signal.

### 7.2 Limits it sets on itself

The first thing `eval-worker` does, before reading any job, is set resource limits on its own process with `setrlimit`. JavaScript cannot undo them: goja has no way to make system calls, and the limits are set before any JavaScript runs.

| Limit | Value | Effect |
| --- | --- | --- |
| `RLIMIT_DATA` | `--memory-mb` (default 512 MiB) | the kernel refuses heap growth past it; the Go runtime then exits with "out of memory" |
| `RLIMIT_CPU` | the eval timeout plus a margin (default 70 s) | the kernel sends SIGXCPU, then SIGKILL; a backstop if the parent's kill fails |
| `RLIMIT_NOFILE` | 16 | the worker needs three descriptors; no room to open files even if something tried |
| `RLIMIT_FSIZE` | 0 | the worker can write no file |
| `RLIMIT_CORE` | 0 | no core dump with the program's data in it |

`RLIMIT_DATA` is the right memory limit on Linux, not `RLIMIT_AS`. Since Linux 4.7, `RLIMIT_DATA` counts private, writable anonymous mappings, which is what the Go heap is. `RLIMIT_AS` counts all address space, including the large reservations the Go runtime and thread stacks make without using them, so it fails unpredictably for Go programs and needs a much larger value to be safe. (The SLOP3-027 plan proposed `RLIMIT_AS`; this guide changes that, with the experiment below as the evidence.)

The experiment in `scripts/02-rlimit-child/` starts a Go child that sets `RLIMIT_DATA` to 256 MiB and then allocates without bound:

```text
child: 16 MiB
child: 80 MiB
child: 144 MiB
child: 208 MiB
fatal error: runtime: out of memory
child exit: exit status 2
parent still running 0s later: yes
```

The child dies at the limit. The parent sees exit status 2 and keeps running.

> [!note] Implementation note (SLOP3-029 diary, step 2)
> The real worker is the slop binary, which is linked with cgo (SQLite). Its runtime threads are pthreads with 8 MiB stacks, which are private writable mappings that `RLIMIT_DATA` counts, and an idle worker already has about 140 MiB of data (58 MiB resident, 7 threads). A flat 128 MiB limit killed it at start (`runtime/cgo: pthread_create failed`). The worker therefore sets `RLIMIT_DATA` to its own VmData at start plus `--memory-mb`: `memory_mb` is what a program may add to an idle worker.
>
> `RLIMIT_CPU` counts the whole process's CPU time, and a worker runs up to 100 jobs. The hard limit is `(timeout + 10 s) × (jobs + 1)` for the worker's life, and before each job the worker moves the soft limit to its usage + timeout + 10 s. Go ignores SIGXCPU unless a program subscribes, so the worker subscribes and exits with status 4.

Two softer controls run inside the worker as well, because a hard kill is the last resort, not the first:

- **`GOMEMLIMIT`** (set in the environment) makes the Go garbage collector work harder as the heap approaches the limit, so ordinary programs that allocate and free do not die needlessly.
- **A heap watchdog,** a goroutine that reads `runtime/metrics` every 50 ms and, if the live heap passes 90% of the limit, interrupts the VM with "eval exceeded its memory limit" and exits with a dedicated status (3). This gives a clear error message in the common case. `RLIMIT_DATA` catches the case the watchdog is too slow for, such as one `repeat` that allocates 256 MiB at once.

**macOS** has no working `RLIMIT_DATA` or `RLIMIT_AS` for this purpose. On macOS the worker logs a warning at start and relies on the watchdog and the parent's timeout. That is acceptable because macOS is a development platform for slop; production runs the Linux image (`Dockerfile`).

**Containers.** The server runs in a container with a memory limit (a cgroup). All workers live in the same cgroup as the server. If the workers' limits add up to more than the container's limit, the kernel's OOM killer could still pick the server. Two measures prevent that:
- The pool size times the per-worker limit must fit inside the container limit with room for the server: for example 4 × 512 MiB in a 4 GiB container. The server logs a warning at start if it can read the cgroup limit (`/sys/fs/cgroup/memory.max`) and the workers do not fit.
- Each worker writes `1000` to `/proc/self/oom_score_adj`, the highest value, so that if the OOM killer must choose, it chooses a worker.

### 7.3 What the worker does with a job

The worker's main loop is short. Per job it creates a fresh goja runtime, so nothing a program defines survives into the next job:

```go
// cmd/slop/cmds/evalworker.go → jseval.Serve(os.Stdin, os.Stdout)
func Serve(in io.Reader, out io.Writer) error {
	setLimits()                               // section 7.2, before anything else
	go watchHeap()
	for {
		job, err := readJob(in)               // blocks until the parent sends one
		if err == io.EOF { return nil }       // the parent closed the pipe: exit
		vm := goja.New()
		jsrt.ForAppCode(vm)
		scope := jseval.Scope(vm, job.Verbs, func(verb string, args any) (any, *verbs.Error) {
			send(out, Msg{T: "call", Job: job.ID, N: next(), Verb: verb, Args: args})
			return waitReply(in)              // ret or err for this call
		})
		// console → send(log), args → job.Args, slop → scope
		val, runErr := runProgram(vm, job)    // TypeScript compiled here, not in the parent
		send(out, done(job.ID, val, runErr))
	}
}
```

The scope-building code (`slop.<group>.<verb>` functions, `console`, `toJS`, `exportJSON`, the `throw` of verb errors, the wrapper) is today's `runEval` with one change: instead of calling `e.Verbs.Call` directly, the verb functions call a `Caller` function. On the server side of today's code that caller is the verb table; in the worker it is the pipe. Both share one implementation in a new package, `pkg/jseval`, so the two modes cannot drift. SLOP3-027's audit had already identified this `Caller` seam (`pkg/appverbs/appverbs.go:40-42` uses the same idea for app verbs).

The worker also keeps its own interrupt timer (the job's timeout) so that an ordinary JavaScript loop ends with a clean "eval timed out" error. The parent's kill is the backstop for the cases section 3.2 showed.

> [!note] Implementation note
> `Serve(in, out)` is the loop only; it sets no limits, so tests can run it in the test process over pipes. `WorkerMain` (the `eval-worker` command) sets the limits, starts the watchdog and then runs the same loop. Exit statuses: 0 stdin closed, 2 Go runtime fatal (out of memory), 3 watchdog, 4 SIGXCPU, 5 protocol.

## 8. The protocol

Messages are JSON objects, one per line (NDJSON), on the worker's stdin (parent to worker) and stdout (worker to parent). The format is the one SLOP3-027's design (§3.4) proposed, adjusted to the current verb's fields:

```text
parent → worker  {"t":"job","job":7,"source":"…","args":{…},"ts":false,
                  "verbs":[{"name":"store.ls","group":"store","short":"ls"},…],
                  "limits":{"timeoutMs":60000,"calls":1000,"logs":1000}}
worker → parent  {"t":"call","job":7,"n":1,"verb":"store.ls","args":{}}
parent → worker  {"t":"ret","job":7,"n":1,"value":[…]}
                 {"t":"err","job":7,"n":1,"code":"permission_denied","message":"…","trace":[…],"extra":{…}}
worker → parent  {"t":"log","job":7,"line":"imported 3 {\"ok\":true}"}
worker → parent  {"t":"done","job":7,"value":…}
                 {"t":"done","job":7,"error":{"code":"eval_error","message":"…","trace":[…]}}
```

Rules the parent enforces, because it treats everything the worker says as untrusted input:

- **Every line is bounded.** The parent reads with a size cap (default 16 MiB per message). A longer line is a protocol violation: the parent kills the worker and answers `invalid_argument: eval produced a value larger than 16 MiB`. Without this cap, a program could make the parent allocate gigabytes simply by returning a huge string, and the memory problem would come back through the pipe.
- **Totals are bounded too.** Logs stop counting at 1000 lines and 1 MiB in total, and the result value at 16 MiB.
- **Only the current job's messages are accepted.** A message with another job id, an `n` out of sequence, an unknown verb name or an unknown `t` is a protocol violation. The parent kills the worker and answers `internal`.
- **The worker never names a principal.** No message has a field for one. The parent uses the principal it already holds.

> [!note] Implementation note
> In the code, `err` and `done` carry the error as a nested `"error": {"code", "message", "trace", "extra"}` object (a `verbs.Error`), and `done` also carries `"heap"`, the most heap the worker saw during the job, used only to retire a worker early. The parent also caps what it sends: a verb answer over 16 MiB is replied as an `invalid_argument` error to the program.

The parent writes `ret` values with the same JSON conversion `toJS` uses today, so a program sees exactly the values it sees now.

## 9. The parent: the loop, the pool and the slots

### 9.1 The loop

The parent side replaces `runEval`. In pseudocode, using today's types:

```go
func (pool *Pool) Run(ctx, p access.Principal, in EvalIn, tbl *verbs.Table) (any, error) {
	if len(in.Source) > 256<<10 { return nil, Errf("invalid_argument", "a program is at most 256 KiB") }
	release, err := pool.slots.Acquire(p)                    // section 9.3
	if err != nil { return nil, err }                        // rate_limited, Retry-After
	defer release()
	w, err := pool.get(ctx)                                  // a warm worker, or a new one
	if err != nil { return nil, Errf("unavailable", "no eval worker: %v", err) }
	ctx, cancel := context.WithTimeout(ctx, EvalTimeout)
	defer cancel()
	inner := p.Through("eval")
	w.send(job{ID, in.Source, in.Args, in.TS, visibleVerbs(tbl), limits})
	logs, calls := []string{}, 0
	for {
		select {
		case <-ctx.Done():
			w.kill()                                          // SIGKILL the process group
			return nil, &verbs.Error{Code: "unavailable", Message: "eval timed out", Extra: {"logs": logs}}
		case m, ok := <-w.msgs:
			if !ok {                                          // the worker exited mid-job
				return nil, workerDied(w.exitStatus(), logs)  // section 10
			}
			switch m.T {
			case "call":
				if calls++; calls > limits.Calls { w.reply(m.N, errCalls); continue }
				v, ok := tbl.Get(m.Verb)
				if !ok || v.Name == "eval" { w.kill(); return nil, protocolError }
				if in.ReadOnly && v.Effect != access.EffectRead {
					w.reply(m.N, Errf("permission_denied", "%s may write, and this program is read-only", v.Name)); continue
				}
				res, err := tbl.Call(ctx, inner, m.Verb, m.Args)    // the normal check, as the caller
				w.reply(m.N, res, err)
			case "log":
				logs = appendBounded(logs, m.Line)
			case "done":
				pool.put(w)                                    // back to the pool, or retire it (9.2)
				if m.Error != nil { return nil, evalErr(m.Error, logs) }
				return map[string]any{"result": m.Value, "logs": logs}, nil
			}
		}
	}
}
```

Three details matter for correctness:

- **The call cap is new.** Today a program can call verbs in a loop until the timeout. 1000 calls per program is generous for real use and stops a program that hammers the database from inside one request.
- **A timeout or a dead worker does not roll anything back.** Verbs that already ran have committed, as they do today when a program throws halfway. The error says the program did not finish. (SLOP3-027's later `calls`/`writes` report will list what was committed.)
- **The context is the caller's.** If the caller disconnects, the context ends and the worker is killed, as `context.AfterFunc` interrupts the VM today.

### 9.2 The pool

Starting a process costs time: the slop binary is large and the Go runtime must initialise. The pool hides that cost by keeping some workers started and idle.

- **Size.** At most `eval.workers` workers at once (default 4). When all are busy, a new `eval` waits up to 2 seconds for one to come back, then answers `rate_limited` with `Retry-After: 2`.
- **Warm workers.** The pool keeps `eval.idle` started workers waiting (default 1), starting a replacement when one is taken.
- **Reuse.** A worker that finished a job normally goes back to the pool. Each job gets a fresh goja runtime, so programs cannot see each other's values. A worker is retired, never reused, after 100 jobs, after any timeout or protocol violation, and after any job in which its heap passed half its limit. Retiring workers regularly bounds what any leak in the worker's own Go code could accumulate.
- **Shutdown.** When the server stops, the pool closes every worker's stdin (the worker exits on EOF) and kills any that has not exited within a second.

The pool belongs to the server. `host.Open` (`pkg/host/host.go:120`) creates it from the config and hands it to `evalEnv`; the server's shutdown (`host.go:298`) closes it.

> [!note] Implementation note
> `host.Open` creates the pool but starts no worker, so the hundreds of tests that build a server do not each start a process; `ListenAndServe` warms it (and logs the start-up warnings), and closes it after the HTTP server's shutdown. The first program on a cold pool starts its worker. The pool's kill is `context.AfterFunc(jobCtx, kill)`: the SIGKILL also unblocks a write to a worker that stopped reading.

### 9.3 Slots and rates

The pool bounds the server's total. Slots bound one caller's share, so that one runaway agent cannot hold every worker while everyone else waits. The defaults come from SLOP3-027's design (§7.2):

| Limit | Default | Key |
| --- | --- | --- |
| Concurrent evals per credential | 2 | the delegate id, or the session id for a browser |
| Concurrent evals per person | 6 | the subject: all of a person's delegates together |
| Evals per credential per minute | 120 | the same key as the first row |
| Workers per server | 4 | the pool |

With the SLOP3-028 principal, the keys are available through accessors: the credential is `p.Token()` for a delegate and the session for a browser, and the subject is `p.ID()`. A refused `eval` answers `rate_limited` (HTTP 429, already mapped in `verbs.Error.Status`, `pkg/verbs/verb.go:230`) with `extra.retry_after` in seconds; the HTTP door sets `Retry-After` from it. It never queues silently beyond the 2-second wait in 9.2.

Platform admins are not exempt from slots, but their per-person limit is the pool size, so an admin can still run an `eval` when members hold their slots.

## 10. Errors

Every outcome has a code a client can act on. Existing codes are kept where the meaning is unchanged.

| Situation | Code | Message | Today |
| --- | --- | --- | --- |
| A verb error inside the program, uncaught | the verb's code | the verb's message, with `trace`, `extra.logs` | same |
| A JavaScript error | `eval_error` | the exception, with line | same |
| The program ran past the timeout | `unavailable` | `eval timed out` | same |
| The caller disconnected | `unavailable` | `eval cancelled` | same |
| The worker passed its memory limit (watchdog, exit 3, or Go's out-of-memory exit 2) | `resource_exhausted` | `eval exceeded its memory limit (512 MiB)` | the server died |
| The worker passed its CPU limit (SIGXCPU/SIGKILL) | `unavailable` | `eval timed out` | the server stalled |
| The worker exited for any other reason | `internal` | `the eval worker exited (status …)` | n/a |
| A result or a message larger than the cap | `invalid_argument` | `eval produced a value larger than 16 MiB` | the server marshalled it |
| More than 1000 verb calls | `quota_exceeded` (thrown inside the program) | `an eval makes at most 1000 verb calls` | unlimited |
| No slot or no worker | `rate_limited` | `eval is busy for this credential; retry in 2 s` | n/a |
| `eval.access: admins` | `permission_denied` | unchanged | same |

`resource_exhausted` is a new code. It needs a line in `verbs.Error.Status` (HTTP 413 or 429; 429 is closer to "try something smaller later", and clients already back off on it) and an entry in the help's error table.

> [!note] Implementation note
> `resource_exhausted` already existed (the page runtime's 65th `db` subscription, and `app.verb`'s verb-file limits) and mapped to 500. It is 429 now for all of them.

## 11. Security argument

### 11.1 The boundary

The trust boundary is the pipe. On the parent's side are the principal, the verb table, the stores, the secrets and every permission check. On the worker's side is a goja runtime running untrusted code. The parent treats every message from the worker as untrusted input (section 8), and the worker holds nothing that would be useful to steal.

### 11.2 What a hostile program can do

- **Use its own memory and CPU,** up to the limits, then lose its own job.
- **Call verbs as the caller,** which it can already do: that is what `eval` is. Each call is checked by the same code as every other door.
- **Send large or malformed messages,** which the parent bounds and treats as a protocol violation.
- **Run slowly in a builtin** (the regexp case), which now costs one worker for at most the timeout, then a SIGKILL.

### 11.3 What a goja escape could reach

If a bug in goja let JavaScript run arbitrary Go code in the worker, the attacker would control a process that:
- runs as the same OS user as the server (in the image: `slop`, uid 10001);
- has an empty environment, an empty working directory, no inherited files, `RLIMIT_NOFILE` 16 and `RLIMIT_FSIZE` 0;
- knows no secret and no data path, but could guess the default ones (`/var/lib/slop`) and read files the `slop` user can read.

That last point is the residual risk. P1w narrows it but does not close it. Three further steps would, each with a cost, and are listed as follow-ups (section 15):
- **Landlock** (Linux 5.13+): the worker restricts itself to no filesystem access at all. Unprivileged and in-process, so it fits this design well; the cost is a dependency and a kernel version check.
- **seccomp:** a system-call filter that forbids `open`, `connect` and friends after start-up.
- **A separate OS user** for workers: needs the server to start as root or a setuid helper, which the current image avoids.

### 11.4 What P1w does not change

The permission model. `eval` calls the same `Table.Call` with the same principal; SLOP3-028's guarantees (opaque principal, permits for every store write) apply unchanged. P1w is about resources and isolation, not authority.

---

## Part III — Implementation

## 12. Phases

Each phase leaves the full suite green, and `TestEvalProgram`, `TestEvalReadOnlyRefusesAppVerb` and `TestEvalAccessAdmins` pass unchanged in every phase.

**Phase 1 — extract the scope (no behaviour change).** Create `pkg/jseval` with the code that builds a program's scope: the `slop` object of verb functions, `console`, `args`, the wrapper, `toJS`, `exportJSON`, `throw`, `evalError`. Its verb functions call a `Caller` interface instead of `*verbs.Table`. `runEval` in `pkg/commands/eval.go` becomes a thin function that builds the scope with a table-backed caller and runs it in-process, exactly as today.

```go
package jseval
type Caller func(verb string, args map[string]any) (any, *verbs.Error)
type VerbInfo struct{ Name, Group, Short string; Effect access.Effect }
func Scope(vm *goja.Runtime, verbs []VerbInfo, call Caller, log func(string)) // sets slop, console
func Run(vm *goja.Runtime, source string, args any, ts bool) (any, error)    // wrapper, TS, result
```

**Phase 2 — the worker.** Add the protocol types (`pkg/jseval/protocol.go`), `jseval.Serve` (section 7.3), the self-limits (`limits_linux.go`, `limits_other.go`) and the watchdog. Add the hidden command `slop eval-worker` (`cmd/slop/cmds/evalworker.go`), registered on the root with `Hidden: true`. Test it on its own: feed it jobs on a pipe from a test and check the messages it writes.

**Phase 3 — the pool and the parent loop.** `pkg/jseval/pool.go`: starting workers (section 7.1), the pool (9.2), the loop (9.1), bounded reading, kill and exit-status handling (10). `evalEnv` gains `Pool *jseval.Pool`; `eval`'s `Run` calls `Pool.Run`. `host.Open` creates the pool from config; shutdown closes it. From this phase on, `eval` runs in workers.

**Phase 4 — slots and rates.** `pkg/jseval/slots.go` (9.3), keyed by the principal's accessors, with `rate_limited` and `retry_after`. The HTTP door sets `Retry-After` from `extra.retry_after`.

**Phase 5 — configuration, errors and documentation.** The `eval` config block (section 14.3), `resource_exhausted` in `verbs.Error.Status`, the start-up warnings (macOS, cgroup fit), and the help pages: the eval section of the CLI reference (`pkg/doc/topics/02-cli-reference-guide.md`) and the configuration page. Update `eval.access`'s comment in `pkg/config/config.go`, which says the worker processes do not exist yet.

**Phase 6 — measure.** Record in the diary, on a development machine and on staging: the latency of a trivial `eval` with a warm worker and with a cold start; the worker's resident memory when idle; and the time to kill and replace a worker. Set `eval.idle` and the timeout margin from these numbers, as SLOP3-027's design (§16.4) asked.

> [!note] Implementation note (linux/amd64 development machine; staging still to do)
> Warm trivial eval: median 0.14 ms. Cold start: median 0.11–0.14 s (process start of the 100 MB binary dominates; `slop --version` takes as long). One verb call's round trip: 30–50 µs. Idle worker: 59 MiB resident, 143 MiB VmData, 7 threads. Kill and replace (one worker allowed): median 0.12 s. Defaults kept (`idle: 1`, 250 ms kill grace, 10 s CPU margin). See the diary, step 7, and `scripts/03-measure/out.txt`.

## 13. Tests

| Test | Where | Asserts |
| --- | --- | --- |
| `TestEvalProgram`, `TestEvalReadOnlyRefusesAppVerb`, `TestEvalAccessAdmins` | `pkg/host` | unchanged behaviour, now through workers |
| `TestEvalMemoryBombKillsOnlyItsWorker` | `pkg/host` | `for(;;) a.push(new Array(1e6))` answers `resource_exhausted`; the server answers a following `whoami` and a following `eval` |
| `TestEvalRegexpIsKilledAtTheTimeout` | `pkg/host` (timeout set to 1 s in the test) | the backtracking regexp from section 3.2 answers `unavailable` within 1 s + margin |
| `TestEvalInfiniteLoop` | `pkg/host` | `for(;;){}` answers `eval timed out`; the worker is retired |
| `TestEvalLargeResultIsRefused` | `pkg/host` | `return 'x'.repeat(64<<20)` answers `invalid_argument`; the parent's heap does not grow by 64 MiB |
| `TestEvalCallCap` | `pkg/host` | the 1001st verb call throws `quota_exceeded` inside the program |
| `TestEvalSlots` | `pkg/host` | a third concurrent eval from one delegate answers `rate_limited` with `retry_after`; another person's eval runs |
| `TestWorkerEnvironment` | `pkg/jseval` | inside the worker, `os.Environ()` has only the allowed variables, the working directory is empty, and `/proc/self/fd` lists only 0, 1, 2 (Linux) |
| `TestWorkerLimits` | `pkg/jseval` (Linux) | `RLIMIT_DATA`, `RLIMIT_NOFILE`, `RLIMIT_FSIZE` are set as configured |
| `TestProtocolViolation` | `pkg/jseval` | a fake worker that sends a call for another job, an unknown verb or an over-long line is killed and the eval answers `internal` or `invalid_argument` |
| `TestFreshRuntimePerJob` | `pkg/jseval` | a global set by one job is undefined in the next job on the same worker |


> [!note] Implementation note
> `/proc/self/fd` in a worker lists 0, 1, 2 and three descriptors the Go runtime opens in the worker itself: the cgroup's `cpu.max` (Go 1.25+ reads it for GOMAXPROCS) and the netpoller's `eventpoll` and `eventfd`. `TestWorkerEnvironment` allows exactly those and fails on any other (a file the test process holds open is checked not to appear). `commands.EvalTimeout` is gone (the timeout is `eval.timeout_s`), so `TestEvalProgram`'s last check, the 200 ms interrupt of `while (true) {}`, moved to `TestEvalInfiniteLoop`.

**How tests start a worker.** In tests the running binary is the test binary, not `slop`, so `os.Executable()` cannot run `slop eval-worker`. Use the re-exec pattern: `TestMain` in `pkg/jseval` and `pkg/host` checks for an environment variable (`SLOP_EVAL_WORKER_TEST=1`) and, if set, calls `jseval.Serve(os.Stdin, os.Stdout)` and exits. The pool takes the command to start as configuration, so tests point it at `os.Args[0]` with that variable. The variable is the one exception to "no inherited environment", and only in tests.

## 14. API and file reference

### 14.1 New and changed files

| File | Status | What |
| --- | --- | --- |
| `pkg/jseval/scope.go` | new | the program's scope over a `Caller` (moved from `pkg/commands/eval.go`) |
| `pkg/jseval/protocol.go` | new | message types, bounded NDJSON reader and writer |
| `pkg/jseval/serve.go` | new | the worker's main loop (`Serve`) |
| `pkg/jseval/limits_linux.go`, `limits_other.go` | new | `setrlimit`, `oom_score_adj`, the macOS warning |
| `pkg/jseval/watchdog.go` | new | heap watchdog |
| `pkg/jseval/pool.go` | new | workers, pool, the parent loop |
| `pkg/jseval/slots.go` | new | per-credential and per-person slots and rates |
| `cmd/slop/cmds/evalworker.go` | new | the hidden `slop eval-worker` command |
| `pkg/commands/eval.go` | changed | `Run` calls `Pool.Run`; the in-process runtime is removed |
| `pkg/commands/env.go` | changed | `evalEnv` gains `Pool` |
| `pkg/host/host.go` | changed | creates and closes the pool |
| `pkg/config/config.go` | changed | the `eval` block (14.3) |
| `pkg/verbs/verb.go` | changed | `resource_exhausted` in `Status` |
| `pkg/doc/topics/02-cli-reference-guide.md` | changed | limits and errors of `eval` |

### 14.2 Existing code this builds on

| Code | Location | Role |
| --- | --- | --- |
| `evalVerbs`, `runEval`, `EvalIn` | `pkg/commands/eval.go:25-130`, `:235-240` | today's verb; the scope code moves to `pkg/jseval` |
| `throw`, `evalError`, `toJS`, `exportJSON` | `pkg/commands/eval.go:133-218` | error and value conversion, moved unchanged |
| `jsrt.ForAppCode` | `pkg/jsrt/jsrt.go` | every goja runtime for untrusted code uses it; the worker does too |
| `tscompile.Compile` | `pkg/tscompile/tscompile.go` | esbuild transform; called in the worker |
| `Table.Call`, `Table.Get`, `Verb.Effect` | `pkg/verbs/verb.go:256` | the parent's per-call check |
| `verbs.Req` | `pkg/verbs/def.go:36` | the request a verb's `Run` receives |
| `Error.Status` | `pkg/verbs/verb.go:218` | HTTP status per code |
| `Config.EvalAdminsOnly` | `pkg/config/config.go:79` | `eval.access` |
| `host.Open`, shutdown | `pkg/host/host.go:120`, `:298` | where the pool lives |
| the eval CLI | `cmd/slop/cmds/extra.go:168-228` | unchanged |
| `appverbs` `Caller` seam | `pkg/appverbs/appverbs.go:40-42` | the same pattern for app verbs |

### 14.3 Configuration

```yaml
eval:
  access: everyone        # or admins (unchanged)
  workers: 4              # most worker processes at once
  idle: 1                 # started workers kept waiting
  memory_mb: 512          # RLIMIT_DATA and GOMEMLIMIT (90%) per worker
  timeout_s: 60           # per program; the CPU limit is this plus 10 s
  max_calls: 1000         # verb calls per program
  slots:
    per_credential: 2
    per_person: 6
    per_minute: 120
```

All fields have the defaults shown, so existing `slop.yaml` files keep working. `slop serve --local` uses the same defaults.

## 15. Risks and open questions

1. **Cold-start latency.** If a cold worker takes hundreds of milliseconds to start, agents that call `eval` once per turn pay it whenever the idle worker is taken. Measure in phase 6; raise `idle` if needed.
2. **cgo threads.** slop links SQLite through cgo (`Dockerfile`). The worker never opens SQLite, so no cgo threads should start in it, but if one does, its thread stack is a mapping that `RLIMIT_DATA` does not count and `RLIMIT_AS` would. Verify with `/proc/<pid>/status` during phase 6.

   *Implementation note:* the opposite holds. In a cgo binary every runtime thread is a pthread, and its stack *is* counted by `RLIMIT_DATA` (Linux counts private writable mappings without `VM_GROWSDOWN`; `MAP_STACK` does not set it). This is why the limit is relative to the idle worker (section 7.2's note). See the diary's phase-6 step for the thread counts.
3. **The goja escape** (section 11.3): decide whether Landlock is worth adding in P1w or after it.
4. **Sharing the pool.** App verbs (`app.verb`, 4-minute timeout) run in-process too. They are admin-installed, so P1w leaves them; if they later move, they can use the same pool and protocol, with the app's files sent in the job.
5. **`eval.access` after P1w.** With workers in place, the stopgap is no longer needed for safety. Keep the setting (some servers may want `eval` for admins only for other reasons) and update its comment.
6. **Accounting.** SLOP3-027 proposed a `js.usage` verb (evals, milliseconds and kills per person). P1w makes it easy to count; it is deferred, not designed here.

## Glossary

| Term | Meaning |
| --- | --- |
| cgroup | The Linux mechanism that limits a group of processes, such as a container, together |
| effect | A verb's classification: read, write, govern, or program (runs other verbs) |
| goja | The JavaScript interpreter written in Go that slop uses |
| interrupt | goja's way to stop a running program: a flag checked between instructions |
| NDJSON | One JSON object per line |
| OOM killer | The kernel's last resort when memory runs out: it kills a process |
| `oom_score_adj` | A per-process value (−1000 to 1000) that makes the OOM killer prefer or avoid a process |
| `Pdeathsig` | A Linux setting: the signal a child receives when its parent dies |
| principal | Who is acting in a request; opaque, made only by `access` and `identity` |
| `RLIMIT_DATA` | A per-process limit on private writable memory, which includes the Go heap |
| slot | A permission to run one eval at once, counted per credential and per person |
| worker | A `slop eval-worker` process that runs one program at a time |
