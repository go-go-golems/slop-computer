# The eval sandbox

Model-written JavaScript, run where it cannot act as the person whose page
holds it (SLOP3-027 G3b). The code runs in QuickJS, compiled to WebAssembly,
inside a Web Worker, one fresh runtime per run: the language, and nothing of
the page (no `window`, `document`, `fetch`, `claude` or `slop`, no timers, no
worker globals). What it can do is what the page's prelude builds over one
function, `sandbox.call(name, args)`, whose every call comes back to the page
as a message. The page answers or refuses it; that function is the boundary.

Grove's workbench assistant is the first user (`apps/grove/bridge.js`). The
bench (`web/bench/src/worker/`) has its own QuickJS worker with sessions and
its eval library compiled in; moving it onto this one needs sessions (a
runtime kept between runs) here, which this one does not have yet.

## The interface

The build writes two files into each app that uses it (`APPS` in
`build.mjs`): `sandbox/worker.js` (the worker, QuickJS inlined: no network)
and `sandbox/host.js` (the page's side). The page loads `host.js` as a script:

```js
const sb = QuickSandbox.create({
  worker: 'sandbox/worker.js',          // the worker's URL
  prelude: async () => source,          // JavaScript run before each code (or a string)
  call: async (name, args, ctx) => …,   // a call from the code: return JSON, throw to refuse
  limits: { cpuMs: 4000, wallMs: 25000, memoryBytes: 48 << 20 },
});
const r = await sb.run(code, ctx);
// r: {ok, value, error: {name, message, line, code?, fix?}, logs: [{level, text}], ms, calls}
```

- `code` is the body of an async function; its return value comes back as
  JSON (`value`).
- Before the prelude runs, the sandbox has `sandbox.call(name, args)` (a
  promise of the page's answer) and `sandbox.log(level, …)`, and `console`.
  A refusal (the page's `call` throws) rejects with an `Error` carrying the
  thrown error's `name`, `message`, `code` and `fix` (or `extra.fix`). A
  prelude usually wraps `sandbox.call` in an API and deletes `sandbox`.
- `ctx` is passed to `call` with every call of that run: what the page needs
  to answer it (Grove passes its handler for the run's mode).

## Limits

Per run (`src/engine.js` `DEFAULTS`): `cpuMs` of JavaScript (waits on the page
do not count), `wallMs` in all, `memoryBytes` of heap, `stackBytes` of stack,
`calls` in all and `inflight` at once, `argBytes` per call, `valueBytes` for
the value returned, `logLines`. Over the CPU budget QuickJS is interrupted
(the interrupt cannot be caught: a loop that catches it still stops). This
build of QuickJS counts allocations, not their size, so the worker also caps
its WebAssembly memory (256 MB, `capMemory`): a run that grows it fails with
`MemoryLimit` instead of growing the worker, and a worker whose memory grew
past half the cap is replaced after the run. If a worker does not answer
within `wallMs` plus three seconds, the page terminates it and the next run
starts a new one. The page's own thread never runs the code, so it stays
responsive throughout.

## Build and test

```
make sandbox        # npm ci + node build.mjs
make sandbox-test   # the engine and Grove's assistant under Node
```

Each output's first line is a stamp: the hash of the sources
(`../build-stamp.mjs`); `go test ./pkg/host` (`TestBuildOutputsFresh`) fails
when an output is stale.
