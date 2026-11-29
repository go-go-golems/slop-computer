#!/usr/bin/env python3
"""Each new safety test of SLOP3-029 fails without its mechanism.

For every case: patch the mechanism out of the worktree's source (exact
string replacements, each asserted to apply), run the test, record its
outcome, and restore the files, whatever happened. Nothing is committed.
The memory case uses a bounded bomb (40 strings of 16 MiB, ~640 MiB), never an
unbounded one, so that removing the limits cannot exhaust the machine.

usage: run.py <worktree> [case-name-prefix]
"""
import os, subprocess, sys, time

WT = sys.argv[1]
ENV = dict(os.environ, GOWORK="off")

BOUNDED = '''package host

import "testing"

// Temporary (scripts/05-without-mechanism): a bounded bomb, 40 distinct
// strings of 16 MiB (~640 MiB). (new Array(1e6) is not dense in goja: 40 of
// them fit in 128 MiB.)
func TestZZBoundedBomb(t *testing.T) {
	h := newHarness(t)
	tok := h.tokenFor("bob@example.com")
	h.fail(tok, "eval", map[string]any{"source": "const a = []; for (let i = 0; i < 40; i++) a.push('x'.repeat(16 << 20) + i); return a.length"}, "resource_exhausted")
}
'''

NO_RLIMIT = ("pkg/jseval/limits_linux.go", "mem := base + uint64(c.MemoryMB)<<20", "mem := base*0 + uint64(1)<<40 // MECHANISM REMOVED")
NO_WATCHDOG = ("pkg/jseval/watchdog.go", "if h > max {", "if false && h > max { // MECHANISM REMOVED")

CASES = [
    # name, patches, package, test, extra file
    ("memory: limits on (control)", [], "./pkg/host", "TestZZBoundedBomb", BOUNDED),
    ("memory: no RLIMIT_DATA (watchdog only)", [NO_RLIMIT], "./pkg/host", "TestZZBoundedBomb", BOUNDED),
    ("memory: no watchdog (RLIMIT_DATA only)", [NO_WATCHDOG], "./pkg/host", "TestZZBoundedBomb", BOUNDED),
    ("memory: neither", [NO_RLIMIT, NO_WATCHDOG], "./pkg/host", "TestZZBoundedBomb", BOUNDED),
    ("regexp: no kill by the server", [
        ("pkg/jseval/pool.go", "stop := context.AfterFunc(jctx, w.kill) // unblocks any write or read below", "stop := func() bool { return false } // MECHANISM REMOVED"),
        ("pkg/jseval/pool.go", "\t\tcase <-jctx.Done():\n\t\t\tw.kill()", "\t\tcase <-make(chan struct{}): // MECHANISM REMOVED\n\t\t\tw.kill()"),
    ], "./pkg/host", "TestEvalRegexpIsKilledAtTheTimeout", None),
    ("infinite loop: not retired after a timeout", [
        ("pkg/jseval/pool.go", "retire := timedOut || w.jobs", "retire := false && timedOut || w.jobs"),
    ], "./pkg/host", "TestEvalInfiniteLoop", None),
    ("large result: neither the worker's value cap nor the server's line cap", [
        ("pkg/jseval/serve.go", "if verr == nil && len(out) > lim.ValueBytes {", "if false && verr == nil && len(out) > lim.ValueBytes { // MECHANISM REMOVED"),
        ("pkg/jseval/pool.go", "r := NewReader(out, max)", "r := NewReader(out, 1<<30) // MECHANISM REMOVED"),
    ], "./pkg/host", "TestEvalLargeResultIsRefused", None),
    ("call cap: neither the worker's nor the server's", [
        ("pkg/jseval/serve.go", "if lim.Calls > 0 && n > lim.Calls {", "if false { // MECHANISM REMOVED"),
        ("pkg/jseval/pool.go", "if calls > p.cfg.MaxCalls {", "if false { // MECHANISM REMOVED"),
    ], "./pkg/host", "TestEvalCallCap", None),
    ("source cap", [
        ("pkg/jseval/pool.go", "if len(job.Source) > MaxSource {", "if false { // MECHANISM REMOVED"),
    ], "./pkg/host", "TestEvalSourceCap", None),
    ("slots", [
        ("pkg/jseval/pool.go", "release, serr := p.slots.Acquire(job.Who)", "release, serr := func() {}, (*verbs.Error)(nil) // MECHANISM REMOVED"),
    ], "./pkg/host", "TestEvalSlots", None),
    ("environment: inherited", [
        ("pkg/jseval/pool.go", "cmd.Env = p.WorkerEnv()", "cmd.Env = append(os.Environ(), p.WorkerEnv()...) // MECHANISM REMOVED"),
    ], "./pkg/jseval", "TestWorkerEnvironment", None),
    ("limits: not set", [
        ("pkg/jseval/worker.go", "if err := setLimits(c); err != nil {", "if err := error(nil); err != nil { // MECHANISM REMOVED"),
    ], "./pkg/jseval", "TestWorkerLimits", None),
    ("protocol: an unknown verb is called", [
        ("pkg/jseval/pool.go", "if !known[m.Verb] {", "if false { // MECHANISM REMOVED"),
    ], "./pkg/jseval", "TestProtocolViolation/unknown-verb", None),
    ("protocol: a message for another job is followed", [
        ("pkg/jseval/pool.go", "if m.Job != id {", "if false { // MECHANISM REMOVED"),
    ], "./pkg/jseval", "TestProtocolViolation/other-job", None),
]


def run_case(name, patches, pkg, test, extra):
    saved = {}
    extra_path = os.path.join(WT, "pkg/host/zz_mechanism_test.go")
    try:
        for f, old, new in patches:
            p = os.path.join(WT, f)
            if p not in saved:
                saved[p] = open(p).read()
            s = open(p).read()
            assert s.count(old) == 1, f"{name}: {old!r} is not once in {f}"
            open(p, "w").write(s.replace(old, new))
        if extra:
            open(extra_path, "w").write(extra)
        start = time.time()
        r = subprocess.run(["go", "test", "-tags", "sqlite_fts5", pkg, "-run", "^" + test.replace("/", "$/^") + "$", "-count=1", "-timeout", "120s"],
                           cwd=WT, env=ENV, capture_output=True, text=True)
        took = time.time() - start
        out = (r.stdout + r.stderr).strip().splitlines()
        lines = [l for l in out if "_test.go" in l or l.startswith(("--- FAIL", "ok", "FAIL", "panic"))][:6]
        # never record an inherited environment (the "environment" case prints it)
        lines = [l.split(" env = ")[0] + " env = [inherited environment, elided]" if " env = " in l else l for l in lines]
        status = "PASS" if r.returncode == 0 else "FAIL"
        return status, took, lines
    finally:
        for p, s in saved.items():
            open(p, "w").write(s)
        if os.path.exists(extra_path):
            os.remove(extra_path)


only = sys.argv[2] if len(sys.argv) > 2 else ""
for name, patches, pkg, test, extra in CASES:
    if only and not name.startswith(only):
        continue
    status, took, lines = run_case(name, patches, pkg, test, extra)
    print(f"## {name}: {test} {status} ({took:.1f}s)")
    for l in lines:
        print("   ", l[:400])
    sys.stdout.flush()
