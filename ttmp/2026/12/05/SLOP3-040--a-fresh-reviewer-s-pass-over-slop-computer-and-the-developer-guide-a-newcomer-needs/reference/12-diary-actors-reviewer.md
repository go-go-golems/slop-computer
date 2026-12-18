---
Title: 'Diary: actors reviewer'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:23.775429695-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: actors reviewer

The actors reviewer's diary for SLOP3-040: a fresh review of `pkg/actor`,
`pkg/doors/actors`, `pkg/jseval`, `pkg/jsrt`, `pkg/tscompile` and
`pkg/npmvendor`, and of the help pages `actors` and `alarms`. The review
itself is `reference/04-review-actors-and-the-javascript-runtimes.md`.

## Step 1: Read the brief, the help pages and the code of the area

I read the shared brief, loaded the diary skill, then read the two help
pages (`pkg/doc/topics/40-actors.md`, `42-alarms.md`) as claims, and every
non-test Go file of `pkg/actor` and `pkg/jseval`, the files of
`pkg/doors/actors` that matter for the lifecycle (door, modules, sample,
platform, room, system, the start of workshop and agents), `pkg/jsrt`,
`pkg/tscompile` and the main file of `pkg/npmvendor`. The outcome is a list
of candidate findings, most of which need a check by running something
before they go into the review.

### Prompt Context

**User prompt (verbatim):** "You are the **actors reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area: `pkg/actor`, `pkg/doors/actors` (the modules an actor can `use()`), `pkg/jseval`, `pkg/jsrt`, `pkg/tscompile`, `pkg/npmvendor` (about 10,800 lines of non-test Go). The help pages `pkg/doc/topics/40-actors.md` and `42-alarms.md` describe the intended behavior; verify them. Questions to keep in mind (not a checklist; follow the evidence): [the actor lifecycle; which runtimes are live; reactors, alarms, every, HTTP routes, use('stores'), system: reactors, the module registry and catalog, argschema, express.go, memfs, pathmod; the seams of manager.go and actor.go; compatibility code]. Your files (they exist, with frontmatter; keep it): Review: `$T/reference/04-review-actors-and-the-javascript-runtimes.md`; Diary: `$T/reference/12-diary-actors-reviewer.md` where `$T` is the ticket directory above. Reply when done in at most 15 lines, as the brief says." (The bracketed part abbreviates the list of questions in the prompt.)

**Assistant interpretation:** Review the actor runtime and the JavaScript tooling around it as a newcomer: explain how it works (Part A), report verified findings with categories, severity and effort (Part B), and say what a newcomer needs (Part C); keep a detailed diary; touch no other file.

**Inferred user intent:** The results feed an intern-facing design document and a developer guide, and a cleanup of the code; findings must be concrete enough to act on and honest about what was verified.

**Commit (code):** none (review only; the ticket owner commits these files).

### What I did
- Read `sources/reviewer-brief.md`, `sources/revision.txt` (d16fc496), and filtered `sources/deadcode.txt`, `deadcode-with-tests.txt`, `golangci-lint.txt` and `staticcheck.txt` for my packages (`grep -E 'pkg/(actor|doors/actors|jseval|jsrt|tscompile|npmvendor)'`). Only `pkg/jseval/serve.go:22: unreachable func: Serve` is dead code without tests; lint has only nonamedreturns/predeclared/errcheck nits.
- Read in full: `pkg/actor/{types,host,registry,inbox,util,manager,actor,enginehost,modules,catalog,builtins,database,storage,bridge,routes,express,sysreact,argschema}.go`, the start of `memfs.go` and `pathmod.go`; `pkg/jsrt/jsrt.go`; `pkg/jseval/{serve,worker,protocol,pool,scope,slots,watchdog,limits_*,fds,warnings,sysproc_*}.go`; `pkg/tscompile/{tscompile,lru}.go`; `pkg/npmvendor/vendor.go` and the start of `build.go`; `pkg/doors/actors/{door,room,platform,modules,sample,modsystem}.go` and the starts of `modworkshop.go`, `modtypes.go`, `agents.go`.
- Read the callers that close the loop: `pkg/kernel/apps.go` (Running, activate), `pkg/store/turn.go:73-135` (Store.Do), `pkg/doors/pages/actors.go:150-300` (HTTP routes), `pkg/config/config.go:63-172` (actors.runtime), `pkg/host/actor_runtime_test.go`, `pkg/host/harness_test.go`.
- Counted which modules the apps in `apps/` use (a small grep script in my scratch directory): fs 0 (the 9 hits are `apps/upstream/pinup` Node build scripts), path 0, express 1 (`apps/catalog-data`), database 0, storage 0, yaml/crypto/events/buffer 0, `ctx.storage` 0.

### Why
- The lifecycle (Call → inbox → loop → turn → reply/park) is spread over `manager.go`, `actor.go`, `inbox.go`, `host.go`, `enginehost.go` and `modules.go`; nothing short of reading them in order explains it.
- Usage counts decide whether a module is a `remove` candidate.

### What worked
- The code is consistently commented with ticket references (SLOP3-0xx), which made it quick to see why each piece exists.

### What didn't work
- My first usage-count loop failed in zsh: `(eval):1: bad math expression: operand expected at '\"'` (zsh parses `$m['\"']` in a double-quoted regex as an array subscript). I moved the loop into a bash script file and ran it with `bash`.

### What I learned
- There is one actor runtime (go-go-goja `engine.Runtime` with its own event loop, `enginehost.go`); the old `direct` host was removed in SLOP3-021 but the config key `actors.runtime` (one accepted value) and the `vmHost` interface (one implementation) remain.
- `pkg/jseval` is not an actor runtime: it runs `slop eval` programs in separate worker processes (`slop eval-worker`) with rlimits; it shares only `jsrt.ForAppCode` and `tscompile` with actors.
- An actor is built twice per new version: once inside activation to run setup/smoke (thrown away), once on first use.
- `_alarms.running` is never set to anything but 0; `_cursors.epoch` is written but never read, and `Store.Epoch()` is always 1.

### What was tricky to build
- Following which actor runs a queued event: the inbox belongs to the store, not to the actor, so an event checked against one version's actor can be run by the next version's actor (inbox.go:213-222 says so on purpose). This is the source of one candidate authorization finding.

### What warrants a second pair of eyes
- Whether the requires/args check done in `Manager.Call` before `send` should be redone by the actor that finally runs the event (manager.go:656-685, inbox.go:237-276).

### What should be done in the future
- Verify by running: the requires check across a version change, `require('db')`, the extra alarm turn, the leaked runtime in `Routes`, `onCommit` building idle actors, and wrapped Go maps from `fetch().json()`/`sample.json()`.

### Code review instructions
- Start at `Manager.Call` (pkg/actor/manager.go:656), then `Actor.send` (actor.go:1233), `Manager.push`/`take` (inbox.go), `Actor.loop`/`handle`/`turnFor` (actor.go:687-900).

### Technical details
- Revision reviewed: d16fc496 (main after PR #65).
- Non-test Go lines: pkg/actor 6,036; pkg/doors/actors 1,435; pkg/jseval 1,789; pkg/jsrt 22; pkg/tscompile 271; pkg/npmvendor 1,315; plus `pkg/actor/express.js` (155) and `storage.js` (296).

## Step 2: Verify the candidate findings with overlay tests

I turned the candidates from step 1 into small tests and ran them with
`go test -overlay`, so the test files live in my temporary directory and
the repository is not touched. Seven of seven candidates were confirmed:
a requires check that a version change bypasses, a help-page claim about
`require()` that is false, an extra alarm turn per scheduled alarm, a leaked
runtime per `mount.routes` call, actors built by commits for nothing, a
parked handler that keeps running (and committing) after its caller got an
error, and one failing reactor stalling every other reactor of the store.
A second overlay test in `pkg/jseval` confirmed that eval programs (and the
actor's `fetch().json()`, `sample.json()`, alarm data) get wrapped Go maps
on which `push` is silently lost.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Verify by running, not only by reading, before reporting `wrong` findings.
**Inferred user intent:** Findings that the owner can trust and reproduce.
**Commit (code):** none.

### What I did
- Made `/tmp/claude-1000/actors-review-MgIX/` (mktemp) and wrote `zz_review_actors_test.go` (package `host`, using the harness of `pkg/host/harness_test.go`) and `jseval/zz_review_test.go` (package `jseval`).
- Overlay files: `overlay.json` maps `pkg/host/zz_review_actors_test.go` to my file; `overlay2.json` maps `pkg/jseval/zz_review_test.go`.
- Ran `GOWORK=off go test -tags sqlite_fts5 -overlay /tmp/claude-1000/actors-review-MgIX/overlay.json ./pkg/host/ -run 'TestReview' -v -count=1` (6 tests, then `TestReviewReactorStall` added and run alone) and `GOWORK=off go test -tags sqlite_fts5 -overlay .../overlay2.json ./pkg/jseval/ -run TestReview -v -count=1`.

### Why
- The `wrong` findings involve concurrency, versions and timing; reading alone could not settle them.
- The overlay keeps the rule "change nothing in the repository": no file is added under `pkg/`.

### What worked
- `TestReviewRequiresAcrossVersions`: with the actor's first `turn action` held in `Manager.Around`, mia (view) called `x` (requires view in v1), then v2 (requires admin) was pushed and activated: `mia's x queued under v1, run after v2 activated: 200 map[result:map[level:view version:2]]`; called again: `403 ... x needs admin; you have view`.
- `TestReviewRequireDB`: `use('db')` → `object`; `require('db')` → `500 actor_error: GoError: require: no db.js in the app`.
- `TestReviewAlarmTurns`: one due one-shot alarm fired by `Manager.Fire(ctx, id, "")` (the scheduler's call) → `alarm turns for one due alarm: 2`, one `fired/` document.
- `TestReviewRoutesLeak`: store broken by a narrow mount API policy; 20 `mount.routes` calls → `goroutines before 20 mount.routes: 20, after: 40 (+20)`.
- `TestReviewOnCommitBuilds`: actor without reactors, stopped with `Restart` before each of 5 `docs.set` → `actor.js loads = 5`.
- `TestReviewParkAfterFailure` (TurnLimit 200 ms, IdleTimeout 500 ms): handler `time.sleep(10).then(() => { while (true) {} }); await time.sleep(600); db.doc('after/1').set(...)` → caller got `500 actor_error: turn took longer than 200ms` after 212 ms; 2 s later `after/1` exists (written after the error), the actor is still in memory while the control actor retired.
- `TestReviewReactorStall`: reactors `doc:a/*` (throws on a poison doc) and `doc:b/*` (writes `stats/b`): after the poison, three more `b/` writes leave `stats/b` at rev 4; `app.logs` shows one `reactor failed: Error: poison` per commit.
- `TestReviewWrappedResult` (jseval): `d.items.push(2)` on a verb result → `"items":[1]`, `len: 1`; the same on `JSON.parse` data → `[1,2]`; `vm.ToValue(map)` (as `fetch().json()`, `sample.json()`) → `{"items":[1]}`.

### What didn't work
- No failures. A note appeared that my test file "changed on disk": that was my own `cat >>` appending `TestReviewReactorStall`.

### What I learned
- The harness does not start the alarm scheduler (`Server.Serve` calls `A.Start`; tests call `Build` only), so the scheduler's path is reached by calling `Manager.Fire(ctx, id, "")` directly.
- `goja`'s resolve functions run the promise job queue when called from Go outside JavaScript, so a `then` callback runs (and can be interrupted) inside a continuation turn.

### What was tricky to build
- Holding the first action turn without holding the store's lock: `Manager.Around` wraps `turnFor` from outside, so blocking in `Around` before `run()` keeps the store free for activation, which is what lets version 2 activate while the viewer's event waits in the inbox.

### What warrants a second pair of eyes
- The requires bypass is a narrow race (a push and activation while a call is queued), but it is an authorization check done against one version and enforced by another.

### What should be done in the future
- Turn these experiments into regression tests when the bugs are fixed (they are written against the harness and need little change).

### Code review instructions
- Re-run: `cd /home/manuel/code/wesen/slop-computer && GOWORK=off go test -tags sqlite_fts5 -overlay /tmp/claude-1000/actors-review-MgIX/overlay.json ./pkg/host/ -run TestReview -v -count=1`.

### Technical details
- The extra alarm turn comes from `manager.go:1275-1283`: a goroutine started inside the alarm's turn counts due alarms on a read connection before that turn commits, so it still sees the alarm it is running and queues another `Fire`.
- The leak is `routes.go:88`: `build(..., false)` with no `a.release()`; each go-go-goja runtime starts an event-loop goroutine (`go-go-goja/pkg/engine/factory.go:216 loop.Start()`).
- The stall is `manager.go:943-998`: every reactor of the store runs in one turn; a throw in any rolls back every cursor.

## Step 3: Second round of checks: transactions, async reactors, the scheduler, the design doc

With the first experiments confirmed I looked for the places where the
design doc (`doc/design/slop-v3.md` §6.3, §6.5, §15.3, §15.4) promises
something the code does not do, and turned three of them into tests:
`sql.transaction` around a document write, an async reactor, and the
scheduler with a broken actor. All three showed real defects: a commit that
records a document change that was rolled back, an async reactor whose
failure after an `await` is committed and logged nowhere, and a scheduler
that logs one line per second per broken store forever. I also confirmed
that firing an interval alarm by hand restarts its period, which the alarms
page says it does not.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Keep following the evidence; verify the help pages against the code.
**Inferred user intent:** Find what is wrong, not only what is untidy.
**Commit (code):** none.

### What I did
- Read `doc/design/slop-v3.md` §6.3 (turns are transactions), §6.4 (lifecycle), §6.5 (dialect), §15.3 (actors on goja), §15.4 (sandboxing).
- `grep -rn "IsLoopback\|IsPrivate\|IsLinkLocal" pkg` (no hits outside tests) and `grep -rn "exclusive\|async_reactor\|lease_epoch" pkg` (only a comment in host.go).
- Added to my overlay file and ran: `TestReviewSQLTransactionDocs`, `TestReviewAlarmFireMoves`, `TestReviewSchedulerBroken` (twice: first with a 1 s interval alarm, which proves nothing because it is due every second anyway; then with a one-shot alarm set in the past before breaking the actor), `TestReviewAsyncReactor`.
- Read `pkg/commands/actors.go:56-99` (actor.call), `pkg/commands/eval.go`, `cmd/slop/cmds/evalworker.go`, `pkg/host/host.go:138,185-205,290-301` (wiring), `pkg/doors/pages/actors.go:280-323` (route responses), `pkg/apptypes/actor.d.ts:1-10,282-312`.

### Why
- The design doc is what an intern will read first; where it and the code disagree, one of them must change.

### What worked
- `TestReviewSQLTransactionDocs`: `viaSql` (doc write inside `sql.transaction`, then a throw caught by the handler) → `false`; `docs.get t/1` → 404; the log's rev 4 says `changes:[map[key:t/1 kind:doc op:set version:1]] summary:set doc t/1`. `viaDatabase` (same with `database.begin()`) → `refused: documents cannot change while a database transaction is open`.
- `TestReviewAsyncReactor`: an `async 'doc:a/*'` reactor that awaits `time.sleep(10)` and throws after the await for a/2: `before/4`, `before/6`, `after/4`, `after/6` all exist (after/6 written before the throw and committed), `app.logs` → `lines:[]`, and the next commit (a/3) is delivered normally: the failure was swallowed.
- `TestReviewSchedulerBroken` (one-shot alarm due, actor broken by a route policy, `Manager.Start` run for ~4.2 s): `scheduler log lines for sb in ~4s: 4; first: ... schedule sb: actor_error: the actor is broken: ...`.
- `TestReviewAlarmFireMoves`: `tick` (`every: '1h'`) had `at` …287362 before and …288469 after `alarm.fire` 1.1 s later (moved); `daily` (cron) unchanged. `running: 0` in every row.

### What didn't work
- The first version of the scheduler test used `every: '1s'`, which is due every second whether or not the actor is broken, so 4 lines in 4 s did not show anything. Rewritten with a one-shot alarm set 1 s in the past before the break: still 4 lines, which is the evidence.

### What I learned
- `_alarms.running` and `_cursors.epoch` are leftovers of the design doc's §6.3 item 8 (an alarm marked running until its last turn) and §15.3 (lease epochs), neither of which was implemented.
- `react()` and `reactSystem()` ignore the value a reactor returns, so an async reactor is neither refused (as §6.3 item 7 promises) nor parked.
- Without an API policy, a route's response has no size limit (pages door), while the actors page lists 4 MiB.

### What was tricky to build
- Telling apart "fails every second because the alarm is due every second" from "fails every second because nothing moves the schedule": the alarm's period must be longer than the observation window.

### What warrants a second pair of eyes
- `fetch` has no private/loopback address check (design doc §15.4 says it does); whether the origin allowlist plus the admin's policy cell is considered enough is a product decision.

### What should be done in the future
- Write the review (step 4).

### Code review instructions
- `pkg/actor/modules.go:272-287` (sql.transaction) against `pkg/actor/database.go:167-175` (noOpenTransaction); `pkg/actor/manager.go:982` and `pkg/actor/sysreact.go:138` (reactor return values ignored); `pkg/actor/manager.go:1125-1173` (Start, FireAt).

### Technical details
- Overlay test file: `/tmp/claude-1000/actors-review-MgIX/zz_review_actors_test.go` (11 tests, all `TestReview*`).

## Step 4: Write the review and check its references

I wrote `reference/04-review-actors-and-the-javascript-runtimes.md` in the
brief's format: scope and method, Part A (purpose, types, one action call
traced with a sequence diagram, awaits and parks, activation, reactors,
alarms, routes and store calls, module resolution, the runtimes table),
22 findings with a summary table, Part C and open questions. Then I checked
every `path:line` I had copied from concatenated `cat -n` output, because
those numbers are cumulative across files, and fixed seven of them.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Produce the review file; keep the frontmatter; replace the body.
**Inferred user intent:** A document the ticket owner can fold into the intern design doc and developer guide without re-checking every reference.
**Commit (code):** none.

### What I did
- Replaced the review's body (frontmatter kept).
- Re-derived line numbers with `grep -n` for `express.go`, `argschema.go`, `jseval/worker.go`, `pkg/doors/actors/modules.go`, `pkg/doors/pages/actors.go`, and fixed them in the review with a small Python replace script that asserts each old string exists.
- Ran one more overlay test, `TestReviewGlobals`, because I had cited `TestActorRuntimeGuarantees` for `TextEncoder`/`structuredClone` being absent and that test does not check them: `map[Intl:undefined TextDecoder:undefined TextEncoder:undefined URL:undefined atob:undefined structuredClone:undefined]`.
- Corrected two counts: the go-go-goja compatibility modules' host tests are 123+138+207+92 = 560 lines (I had written 760), and the removable total is about 1,400 lines of code plus 560 of tests (I had written 1,900).

### Why
- Several of my reads printed several files through one `cat -n`, so their line numbers ran on across files; a reviewer following `argschema.go:283` would have landed in the wrong place.

### What worked
- `grep -n` on the function names gave the true lines (e.g. `checkArgs` is `argschema.go:119`, `expressModule` `express.go:31`, `WorkerMain` `worker.go:38`, `Install` `pkg/doors/actors/modules.go:48`).

### What didn't work
- My first replace script stopped at `AssertionError: if no, about 1,900 lines can go.` because that sentence is wrapped across two lines in the file; I fixed both strings with `sed` on the exact line text instead.

### What I learned
- When reading several files at once with `cat -n`, record which file starts where, or re-grep before citing.

### What was tricky to build
- Keeping the findings table and the subsections in the same order and wording after edits; I edited both together.

### What warrants a second pair of eyes
- Severity calls: findings 1-5 are `medium`; finding 3 (one failing reactor stalls the rest, `claim` included) could be argued `high`.

### What should be done in the future
- The ticket owner may want the overlay tests turned into regression tests in `pkg/host` when the bugs are fixed.

### Code review instructions
- Read the summary table of the review, then findings 1-5 and their "verified" lines; re-run the overlay command in the review's Scope section.

### Technical details
- Review: 22 findings (wrong 9, docs 3, remove 2, legacy 1, complexity 3, refactor 3, confusing 1).
- Experiments: 12 tests in `/tmp/claude-1000/actors-review-MgIX/zz_review_actors_test.go` (package `host`) and 1 in `/tmp/claude-1000/actors-review-MgIX/jseval/zz_review_test.go` (package `jseval`).
