---
Title: Diary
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
    - Path: repo://ttmp/2026/11/29/SLOP3-029--eval-in-worker-processes-memory-and-cpu-limits-no-secrets-slots-p1w/design-doc/01-eval-in-worker-processes-an-intern-s-guide-to-the-exposure-the-design-and-the-implementation.md
      Note: the guide
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-29T10:08:20.36402826-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

<!-- What is the purpose of this reference document? -->

## Context

<!-- Provide background context needed to use this reference -->

## Quick Reference

<!-- Provide copy/paste-ready content, API contracts, or quick-look tables -->

## Usage Examples

<!-- Show how to use this reference in practice -->

## Related

<!-- Link to related documents or resources -->

## Step 1: Research, two experiments, and the guide

The user asked for an intern-oriented design and implementation guide for P1w, the SLOP3-027 milestone that moves `eval` into worker processes. I read the current `eval` on the newest branch (PR #60, `5230bc4`), the SLOP3-027 plan and audit, and the Grove design's §3.4 and §7.2. Then I tested the guide's two load-bearing claims with small Go programs. The guide (design-doc 01, 641 lines) explains the exposure with that evidence and designs the worker, the protocol, the pool, the slots and the errors.

### Prompt Context
**User prompt (verbatim):** "Create a ticket and docmgr design doc (Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
)

for P1w."

**Assistant interpretation:** New ticket SLOP3-029 with a guide for P1w (`eval` in worker processes); upload it to reMarkable. No implementation.

**Inferred user intent:** A document an intern can implement P1w from, grounded in the current code.

**Commit (code):** N/A (docs only)

### What I did
- Read `pkg/commands/eval.go` (whole file), `pkg/config/config.go` (`eval.access`), `pkg/verbs` (`Table.Call`, `Req`, `Error.Status`), `pkg/jsrt`, `pkg/host/host.go` (Open, shutdown), `cmd/slop/cmds/extra.go` (eval CLI), the `Dockerfile`, and `TestEvalProgram`.
- Confirmed who may push app code: the permit's code right is `p.IsAdmin()` (`pkg/access/permit.go:131`), so actors and app verbs are platform-admin code and stay out of scope.
- Experiment 1, `scripts/01-goja-interrupt/` (`go run`, output in `out.txt`): goja's interrupt at 200 ms stops plain loops on time, but `'x'.repeat(2**28)` allocated 256 MiB before stopping (701 ms) and `/(a+)+$/.test('a'.repeat(27)+'b')` returned after 21.583 s.
- Experiment 2, `scripts/02-rlimit-child/` (output in `out.txt`): a Go child that sets `RLIMIT_DATA` to 256 MiB and allocates without bound dies with `fatal error: runtime: out of memory`, exit status 2, after reaching about 208-256 MiB; the parent keeps running.
- Wrote the guide: Part I (the parts of slop, the verb and its code, the exposure with both experiments, what must stay true), Part II (goals, architecture and sequence diagrams, the worker process and its limits, the protocol, the parent loop, pool and slots, errors, the security argument), Part III (six phases, tests, API and file reference, configuration, risks).

### Why
- The design rests on "the interrupt is not enough" and "a self-imposed rlimit contains the child"; both deserved evidence rather than assertion.

### What worked
- The regexp measurement makes the case for process isolation better than the memory bomb, which everyone expects.

### What didn't work
- `sed -i ... 01-*.md` failed with `sed: can't read 01-*.md: No such file or directory` because zsh expanded the glob in a different directory form; resolved by `f=$(ls 01-*.md)`.

### What I learned
- `RLIMIT_DATA` (Linux ≥ 4.7) fits a Go heap better than `RLIMIT_AS`, which the SLOP3-027 plan proposed; the guide changes that and says why.
- slop's secrets are files named in `slop.yaml` plus `<data>/secret.key` and Pi's agent directory, not environment variables; an empty environment and working directory keep the worker from knowing those paths, but not from guessing defaults (residual risk, guide §11.3).

### What was tricky to build
- Keeping the parent from becoming the new memory target: the worker can make the parent allocate through large messages, so the protocol bounds every line and the totals.

### What warrants a second pair of eyes
- The security argument in §11, especially what a goja escape could reach, and whether Landlock belongs in P1w.
- The defaults (4 workers × 512 MiB, slots 2/6/120) against the production container's memory limit.

### What should be done in the future
- Implement phases 1-6; measure cold-start latency and idle memory in phase 6.

### Code review instructions
- Read the guide's Part I against `pkg/commands/eval.go`; rerun the experiments with `GOWORK=off go run ./ttmp/2026/11/29/SLOP3-029--…/scripts/01-goja-interrupt` and the build-and-run in `scripts/02-rlimit-child`.

### Technical details
- Branch read: `task/slop3-028-one-principal` at `5230bc4`; Go 1.26.11 toolchain, linux/amd64.

## Step 2: Validation and upload

docmgr doctor flagged three topics missing from the vocabulary (`slop`, `eval`, `sandbox`); I added them. The guide is uploaded as one PDF.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Deliver the guide to reMarkable.

**Inferred user intent:** Read it on the device.

**Commit (code):** N/A

### What I did
- `docmgr vocab add --category topics` for slop, eval, sandbox; doctor rerun.
- `remarquee upload bundle design-doc/01-… --name "SLOP3-029 eval in worker processes intern guide" --remote-dir /ai/2026/11/29/SLOP3-029 --toc-depth 2` → `OK: uploaded SLOP3-029 eval in worker processes intern guide.pdf -> /ai/2026/11/29/SLOP3-029`.

### Why
- Requested delivery.

### What worked
- Upload on the first try.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Implementation (task 2).

### Code review instructions
- N/A

### Technical details
- Remote: /ai/2026/11/29/SLOP3-029/SLOP3-029 eval in worker processes intern guide.pdf

## Step 3: Implementation started on its own branch

The user asked to implement P1w. I created `task/slop3-029-eval-workers` in a separate worktree (`/home/manuel/code/wesen/slop-worktrees/slop3-029`), stacked on PR #60's branch at `5230bc4`, because the current `eval` (effect `program`, the opaque principal) lives there and not on `main`. One implementing agent builds phases 1-6 from the guide and keeps its own diary (`reference/02-diary-implementing-the-eval-workers.md`); I review each result and rerun the suite before pushing.

### Prompt Context
**User prompt (verbatim):** "implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Build phases 1-6 of the guide, with tests, measurements and a live check; commit per phase; detailed diaries.

**Inferred user intent:** Close the live `eval` memory/CPU exposure for real, not only on paper.

**Commit (code):** N/A yet

### What I did
- `git worktree add -b task/slop3-029-eval-workers /home/manuel/code/wesen/slop-worktrees/slop3-029 task/slop3-028-one-principal`.
- Briefed the implementing agent with the guide as the specification, the safety rules for memory on this machine, and the requirement to show each safety test fails without its mechanism.

### Why
- A separate worktree keeps the user's checkout on `main` untouched; stacking on PR #60 avoids re-applying SLOP3-028's changes to `eval`.

### What worked
- N/A yet

### What didn't work
- N/A yet

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether P1w should become its own PR against PR #60's branch or pile onto #60; decided when the work is done.

### What should be done in the future
- Review, verify, push, PR.

### Code review instructions
- N/A yet

### Technical details
- Base: `5230bc4` (task/slop3-028-one-principal).

## Step 4: Review, verification, PR #61

The implementing agent finished phases 1-6 in six commits (`5fbff70` … `1a8041e`) with its own nine-step diary (`reference/02`). I reran the full suite and Grove's node tests, checked the cross-OS build of the new package and that no worker processes or temp directories were left, scanned the ticket's traces for secrets, pushed the branch and opened PR #61 against PR #60's branch.

### Prompt Context
**User prompt (verbatim):** (see Step 3)

**Assistant interpretation:** Verify and land the implementation.

**Inferred user intent:** A reviewable, working P1w.

**Commit (code):** 5fbff70, 4b91ac7, 0843c7e, b5637ea, 02c1303, 1a8041e — branch task/slop3-029-eval-workers, PR #61

### What I did
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` → exit 0; `node --test apps/grove/test/ops.test.cjs` → pass 30, fail 0.
- `GOOS=darwin go build ./pkg/jseval` and `GOOS=windows go build ./pkg/jseval` → both build. A whole-tree `CGO_ENABLED=0 GOOS=darwin|windows go build ./...` fails in `pkg/store/sqlpolicy.go` (`undefined: sqlite3.SQLITE_CREATE_TABLE`), which predates this branch: slop needs cgo for SQLite and has no release config for other platforms.
- `pgrep -af eval-worker` → none; no `$TMPDIR/slop-eval-*` left.
- Secret scan of the ticket: none. Committed the ticket docs on main (`80f1a21`), pushed the branch, opened PR #61 (base task/slop3-028-one-principal).

### Why
- A subagent's report is a claim; the suite, the leftover check and the secret scan are mine to run.

### What worked
- Measurements: warm eval 0.14 ms, cold start ~0.12 s, verb round trip 30-50 µs, idle worker 59 MiB RSS with 7 threads, kill-and-replace 0.12 s. The live server kept answering after a memory bomb, a regexp and an infinite loop, with RSS ~70 MB throughout.

### What didn't work
- The guide's flat `RLIMIT_DATA` killed the worker at start (`pthread_create failed`): slop links cgo, so runtime threads get 8 MiB pthread stacks that RLIMIT_DATA counts. The limit is now the idle VmData plus `memory_mb`; the guide has an implementation note. The guide's risk 2 was the wrong way round.

### What I learned
- With cgo in the binary, RLIMIT_DATA must be measured relative to the process's own baseline, not set absolutely.

### What was tricky to build
- Per-job CPU limits in a reused worker: a soft RLIMIT_CPU reset before each job under a lifetime hard limit, with SIGXCPU handled because Go ignores it by default.

### What warrants a second pair of eyes
- `Pdeathsig` is per forking thread in Linux; a future `LockOSThread` misuse could kill workers spuriously.
- The implementing agent's first live run deleted an old scratchpad `live/data` directory from 2026-11-28 (a throwaway local server's data, already summarised and redacted into SLOP3-028 `scripts/08-slice-b-live`); nothing in the repository was affected.

### What should be done in the future
- Staging: measure cold start in the container and check the cgroup warning; check production's pod memory against 4 × (512 + 64) MiB within 3/4 of the limit before keeping `eval.access: everyone` there.
- Optional hardening beyond P1w: Landlock, seccomp, a separate OS user.

### Code review instructions
- `gh pr view 61`; start at `pkg/jseval/pool.go` (the server's loop) and `pkg/jseval/limits_linux.go`; then `pkg/host/eval_workers_test.go`; the without-mechanism script `scripts/05-without-mechanism/run.py`.

### Technical details
- Stack: main ← #59 (SLOP3-027) ← #60 (SLOP3-028 + Grove) ← #61 (SLOP3-029).

## Step 5: Codex review on PR #61, and a race the stress runs found

Codex left two findings on #61, both real: a killed worker's reader could block forever on a full channel (P1), and a call refused inside the worker skipped a call number, which the server then treated as a protocol violation (P2). The implementing agent fixed both (`d79ee9b`, `8aee817`, diary `reference/02` steps 10-11). It reported one unexplained `-race` failure of the package without the output. I reran the package under `-race` 15 times keeping every output, found the failing test, and fixed a separate ordering bug in the pool (`ba963dc`).

### Prompt Context
**User prompt (verbatim):** "look at acodex code review comments"

**Assistant interpretation:** Verify each Codex finding against the code, fix the real ones, reply on the threads.

**Inferred user intent:** Close real review findings before merging the stack.

**Commit (code):** d79ee9b, 8aee817, 9a529c5 (merge of #60's review fixes), ba963dc — branch task/slop3-029-eval-workers

### What I did
- Merged `task/slop3-028-one-principal` (Codex fixes `cedeb1c`, `c09090a`) into #61's branch instead of rebasing, so the pushed branch is not rewritten.
- Full suite → exit 0; Grove node tests 33/33.
- `go test -race -count=1 ./pkg/jseval` 15 times: 1 failure, `--- FAIL: TestPoolClose (1.05s) pool_test.go:414: after Close: {Started:2 Retired:0 Killed:1 Live:1 Idle:0 Running:0}`.
- Cause: the waiter goroutine ran `close(w.exited)` before `p.exited(w)`, so `Close` (waiting on `w.exited`) could return before the pool removed the worker. Under `-race` a worker can miss Close's one-second grace and be killed, which widens the window.
- Fix: `p.exited` updates the books and reports whether the pool is closed; the waiter calls it, then closes `w.exited`, then refills (refill starts a process synchronously, so it must not delay the close).
- After: `TestPoolClose` `-race -count=40` pass; package `-race` 10/10; full suite exit 0; untagged build ok. Pushed; replied on both Codex threads.

### Why
- The subagent's "one failure, output lost" was not something to merge on.

### What worked
- Keeping each run's full output made the failure identifiable on the first hit.

### What didn't work
- The failing run is intermittent (about 1 in 15); there is no deterministic without-fix reproduction, only the rate before and after.

### What I learned
- Anything announced by closing a channel must be fully done before the close; side work (refill) belongs after it.

### What was tricky to build
- Not making `close(w.exited)` wait on a process start, since `ended` also waits on it with a one-second timeout.

### What warrants a second pair of eyes
- `pkg/jseval/pool.go` waiter goroutine and `exited`.

### What should be done in the future
- Merge the stack (#59 ← #60 ← #61).

### Code review instructions
- `git show ba963dc`; `GOWORK=off go test -tags sqlite_fts5 -race -count=40 -run 'TestPoolClose$' ./pkg/jseval`.

### Technical details
- Before: 1/15 package `-race` runs failed. After: 0/10 package runs, 0/40 `TestPoolClose` runs.
