---
Title: Diary
Ticket: SLOP3-057
Status: active
Topics:
    - tap
    - cli
    - agents
    - persona-testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-19T07:38:22.922673138-05:00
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

# Diary

## Goal

SLOP3-057 records the Tap and harness changes that round 2 of the OG persona runs asked for, and round 3, which measures them. The changes are: displayed values checked from the CLI; protection for both board writers; percentages; live status on the page; a store's contents before its first event; small CLI fixes; a token file; a proved memory check; and a per-invocation CLI log. Tap's code stays on PR #72's branch (`task/slop3-052-tap`).

## Step 1: The ticket and the intern guide

I created the ticket and wrote the guide. Before designing I read the code each change touches: the renderer, the board verbs, the page agent's writes, the page runtime's document API, the query helpers, the status verb, the checkers and the box. That reading changed the first design. Round 2's most expensive episode was blamed on the agent's column order and on the CLI's sample. Its cause is in the renderer: rows reach the page with alphabetically sorted keys, and the stat takes the first key.

### Prompt Context
**User prompt (verbatim):** "ok, create a new docmgr ticket + design doc for this second round of improvements, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

Implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and then start round 3"
**Assistant interpretation:** The improvements I proposed after round 2 (Tap: four changes and small fixes; harness: the measurement fixes and the token file): a guide, then the implementation, then round 3.
**Inferred user intent:** The next measured iteration, with a record of why each change was made.

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-057 …`; a design doc and this diary; 14 tasks.
- Read `js/render.js` (stat value, `colsOf`, `call`), `verbs/board.js` (`checkData`, `save`, `show`), `js/agent.js` (`writeBoard`, `ws.create`), `web/runtime/src/db.ts` (`set`, snapshots), `verbs/lib/core.js` (`x` helpers, `lamOf`, `where`), `verbs/index.js` (`status`, `peek`, `batch`, `reset`), `actor.js` (`peek`, `keywordHint`), `verbs/lib/help.js` (recipes, lookup), `pkg/appverbs/appverbs.go` (`flagError`), `pkg/client/client.go` (`ResolveWith`), and the harness's `checks/instrument-live.mjs`, `checkbox.sh`, `checklib.mjs`, `checks/flaky-tests.mjs`, `judge.mjs`, `synthesize.mjs`, `box.sh`, `run.mjs`.
- Wrote `design-doc/01-tap-round-3-improvements-analysis-design-and-implementation-guide.md`.

### Why
- Each design names the code it changes; designing from the synthesis's summary alone would have kept the wrong cause for the "0 tests" episode.

### What worked
- r2b/flaky-tests's board (`runs/r2b/flaky-tests/work-final/boards/pantry-tests.js:16`): `thisSuite.agg({ tests: …, failed: …, ms: … })`, label `tests (this run)`. The board showed `0 tests (this run)`, which is `failed`. `render.js` `statValue` takes `Object.keys(rows[0])[0]`, while `colsOf` carries the comment `rows lose key order on the way`.

### What didn't work
- Nothing failed in this step.

### What I learned
- The page runtime's snapshots carry no version and its `set` has no `ifVersion`. A write sent as a patch that fails with `conflict_base` is resent as a full replacement. Page writes can therefore never fail on a concurrent change; Tap has to check its own `at` field.
- `x.countIf(e => …)` returns a JavaScript function, not an expression, which is why `.mul(100)` is "not a function".
- `box.sh` puts `SLOP_TOKEN=…` on the command line of `env -i … node inbox.mjs`.

### What was tricky to build
- Choosing a memory measurement that does not depend on when V8 grows its heap: heap in use after a forced collection (`--expose-gc` and a `--require` preload), which `checkbox.sh` controls because it starts the server itself.

### What warrants a second pair of eyes
- The page-side stale check in 4.3 compares `at`, which is not atomic. The guide says so and lists an `ifVersion` in the page runtime as an open question.
- Changing three checkers between rounds: round 2 will be rechecked with the new ones before comparing.

### What should be done in the future
- The fixtures, then the implementation in the guide's order.

### Code review instructions
- Read the guide's sections 2.6, 3.1 and 4.1 first.

## Step 2: Fixtures, then the Tap, slop and help changes

I wrote the fixtures first and ran them on `489be8b8`. All 24 failed the way the agents saw it in round 2. Then I implemented sections 4.1 to 4.8 of the guide, one commit each, checking each against its fixtures and the earlier Tap tests. The page-side changes were checked in Chromium on the local server. Two implementation details surprised me. goja reads `toLocaleString`'s argument as a radix and throws. And `endpoint --url` cannot exist as designed, so it was replaced.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Implement the guide's Tap designs on PR #72's branch, fixtures first.
**Inferred user intent:** Changes proved to fix what round 2 saw, before round 3 runs.
**Commit (code):** slop 1a177b58 (fixtures), c2742759, b8be6ae0, 22296c54, f0bf9b76, e57b1ada, ab817dd7, eeaea0da, 1d62dc9b (pushed)

### What I did
- Fixtures:
  - `apps/tap/test/round2.test.js`: 6 node tests;
  - `pkg/host/tap_round2_test.go`: 11 subtests;
  - `pkg/appverbs/tap_round2_test.go`: 2 tests;
  - `pkg/client/tokenfile_test.go`: 1 test.
- Failures on 489be8b8, verbatim:
  - `board check --data: "panel  kind  rows  sample  problem\nn  stat  1  failed=0 ms=1671.7 tests=8\nevery panel has rows"`;
  - `t1 has no verb "board inspect"`;
  - the blind save `got 200 … saved:agentb version:2`;
  - `status: no "(declared)"`;
  - `peek has no field "run"`;
  - `404 404 page not found`;
  - `reset needs admin; you have interact`;
  - `query failed: unrecognized token: ":"`;
  - `… for data, slop tap pantry board ls -o json`;
  - `unknown flag: --source`;
  - `SLOP_TOKEN_FILE: <nil> … Token:tok-login`;
  - node: `Cannot find module '../verbs/lib/view.js'`, `C.x.countIf(...).num is not a function`, `"failed" is not one of them`, `notFound: a live service`.
- 4.1 `verbs/lib/view.js`: the renderer's formats, `colsOf`, `ctx`, `statValue`, `cellText`, `tailLine`, `display`, `shows`. `render.js` draws with it. `board check --data` prints a `shows` column, callback errors and `checked N of M panels`.
- 4.2 `board inspect`; `flagError` (`pkg/appverbs/appverbs.go`) names a sibling `inspect` before `ls`.
- 4.3 `board save` refuses a version-less save over a board whose `by` is not `cli` (code `conflict`). Page agent:
  - `planBase` and `writeBoard(name, patch, base)`, with `ownAt` for writes the agent made itself;
  - every write passes its planned base;
  - `ws.create(…, {replace: true})` keeps the overrides that still build and labels the dropped ones;
  - the source editor checks `at`.
- 4.4 `lamOf` gives lambdas `add sub mul div mod round abs num int`; `x.pct`; the `.where`→`.having` message; the order-alert recipe with `fail_pct`/`refused_pct`; recipes found by title or slug in `api show`, and by `examples show`.
- 4.5/4.6:
  - `C.statusSQL`/`statusRows`/`storeRows`;
  - `status --all`, automatic on a store with no events;
  - the page's `queryMany` starts with `SELECT max(seq)`, recorded per query in `st.fetched`;
  - `ws.status`, its prompt line and its API reference entry.
- 4.7 `peek --run`, `batch --source`, the reset error's alternative, the `::` hint. slop's `appRouteOnMain` (`pkg/host/host.go`): a POST to `…/api/events` on the control host answers 404 with the live host's URL.
- 4.8 `SLOP_TOKEN_FILE` in `ResolveWith`; the access-control, CLI reference, quickstart and Tap help pages.
- `slop help tap` for all of the above.

### Why
- Each change is tied to a round 2 failure (guide section 3.3); the fixtures make that tie testable.

### What worked
- All fixtures pass. Node: 50 tests. `go test -tags sqlite_fts5 ./... -count=1`: 34 packages ok; the only failure is the known `pkg/cliconfig` `TestNoWalkOutsideAWorkTree` (`/tmp/.git` on this machine). `golangci-lint run ./...`: no issue in a file this ticket changed.
- Chromium on the local server, with Tap pushed to `d1test` (rev 11):
  - The r2b board shows `8 / tests (this run)`, where round 2 showed 0. The CLI reports `n  stat  1  8 (tests)` and `checked 2 of 2 panels; each shows a value`.
  - `ws.status({type: 'test.suite'})` right after a push: `n:false, c:false`. Four seconds later: `n:true:5/5, c:true:5/5`, and the stat reads 9.
  - A stale plan: in Ask mode `b.set('n.attrs.label', …)` was planned, then the CLI saved the board, then Apply. The result was `error: board suite changed since this plan was made (saved by cli at 08:00:56): nothing was written`, and the board still had 0 overrides.
  - A replacement in Auto mode kept the override `c/attrs/label=suites so far` and set `by: agent`.
  - No page errors.

### What didn't work
- My edit script emptied `apps/tap/js/agent.js` once: its last line was `open(p,'w').write(open(p).read())`, which truncates the file before reading it. `git diff --stat` showed 807 deletions. I restored the file with `git checkout HEAD -- apps/tap/js/agent.js` (it was committed and had no other changes) and redid the edits with one read and one write.
- `RangeError: toString() radix argument must be between 2 and 36` from `board check --data`. `fmtNum` used `toLocaleString('en-US')`, and goja takes the argument as a radix. The thousands are now grouped by hand.
- `Cannot read properties of undefined (reading 'method')` is V8's wording; goja says `Cannot read property 'method' of undefined`. The host fixture accepts both (`Cannot read propert`).
- The lambda arithmetic first built its description with `args.map(String)`. An expression proxy refuses `String()` on purpose (`this expression is a column while the query is built`). It now uses `exprSrc`.
- `app.verb` takes `if-version`, the flag's name, not the field name `if_version` (`board save has no field "if_version"`).
- `let base` in `addOp` already existed (`Identifier 'base' has already been declared`); the planned base is called `planned` there.
- **`endpoint --url` was dropped.** A rows verb that returns a string prints a one-row table (`rowsFromResult` gives `{value: …}`), and app verbs have no `--select`. In r2b/instrument-live the OG had built its URL from `SLOP_SERVER` before running `endpoint`, and `endpoint -o json` then fixed it in one step. So the control host's 404 now names the right URL instead.

### What I learned
- The page agent's writes can be checked without a runtime change, because every Tap board write sets `at`.

### What was tricky to build
- A stale check for operations that build on each other in one call. The second operation's planned base is the board before the first; the first operation's own write must not make the second look stale. `ownAt[name]` records the agent's last write, and a board whose `at` is the agent's own counts as planned.

### What warrants a second pair of eyes
- The page-side check is not atomic (between `get` and `set`); the guide records it as an open question.
- `display` runs every ▶ callback on up to 500 table rows and every tail row in the CLI. A callback with side effects (`c.toast`) does nothing there.

### What should be done in the future
- The harness changes (guide section 5), then round 3.

### Code review instructions
- `git diff 489be8b8 1d62dc9b -- apps/tap/verbs/lib/view.js apps/tap/verbs/board.js apps/tap/js/agent.js`.
- `node --test apps/tap/test/*.test.js`; `go test -tags sqlite_fts5 ./pkg/host -run 'TestTapRound' ./pkg/appverbs ./pkg/client`.

## Step 3: The harness changes and the memory check's proof

This step covers guide section 5: the box and run loop, the checkers, the run cards and the summary. The memory check now measures something that separates leaking code from fixed code every time. I proved it on pantry `main` and `reference` before setting its threshold, and the proof is in `reference/round-3/memory-proof.json`.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Fix the measurement before round 3, as the guide plans.
**Inferred user intent:** Round 3's numbers mean what they claim.
**Commit (code):** harness 96e9b49

### What I did
- `box.sh`:
  - `TOKEN_FILE` is bound read-only at `/opt/secrets/token`;
  - `CLILOG_DIR` binds `slopwrap.sh` at `/opt/bin/slop`, the CLI at `/opt/slop/slop`, and the log directory at `/opt/clilog`.
- `run.mjs` passes `SLOP_TOKEN_FILE=/opt/secrets/token` instead of `SLOP_TOKEN=…`. After the run it writes `cli.ndjson` (tokens redacted) and `metrics.cli`, then deletes the raw `clilog/`.
- `clilog.mjs`: `verbOf` (`tap board check`, `tap push`, `slop whoami`), `readCliLog`, `cliMetrics`. `summarize.mjs` adds a per-verb table and a `cli` column.
- `checkbox.sh load … heap` starts pantry with `--expose-gc --require heapprobe.cjs`; `checklib.load({heap: true})`.
- `checks/instrument-live.mjs`: heap growth after a full collection, threshold `HEAP_MB` = 1.5.
- `prove-memory.mjs 5`: the same load as the check (browse, 40 requests per second, 30 s) on `git archive pantry main` and `reference`, five times each.
- `msNumbers`: `(?<![\w.,])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?ms`. `flaky-tests`: executions = max(distinct runs, median reports per test name).
- `judge.mjs` `transcriptOf(run, {full})`; `synthesize.mjs` cards use `full` and show `metrics.cli` and `tokensRedacted`.
- Built slop at `1d62dc9b` (round 2's binary kept as `bin/slop-r2-489be8b8`), restarted the persona server on it (my task `bvt92ih0i` stopped, new log; round 2's log kept as `server-r2.log`), pushed Tap → rev 47.

### Why
- With RSS, the same code passed in r1a and failed in r2a. A check that depends on when V8 grows its heap cannot tell a fix from a leak.

### What worked
- The proof, growth over the last 24 s:

  | code | heap after GC (MB) | RSS (MB) |
  |---|---|---|
  | main (the leak) ×5 | 4.5, 4.4, 4.6, 4.5, 4.5 | 29, 30, 29, 33, 29 |
  | reference ×5 | 0.2, 0.2, 0.1, 0.2, 0.1 | 1, 0, 0, 0, 1 |

  Heap after GC on main climbs steadily (`[8, 8.4, 8.9 … 13.9]`); on reference it stays near 7.5. A threshold of 1.5 MB is seven times above the reference's largest growth and three times below the leak's smallest.
- `msNumbers('p95 1,672 ms then /items 4.1ms and 212 ms; 12,345.5 ms; x2ms')` → 1672, 4.1, 212, 12345.5 (`x2ms` is not a number).
- The control host on the persona server: `slop.localhost:18391 is slop's control host and serves no app routes; an app's HTTP API is served on its mount: POST http://apps.localhost:18391/p-x/api/events …`.

### What didn't work
- Nothing failed in this step.

### What I learned
- RSS separated main from reference too in this clean load (29 against 0 MB). Round 2's OG fixes produced RSS growth between 5 and 13 MB, and that range is ambiguous. The heap measure is meant to decide those cases, and the recheck of round 2 will show how it does.

### What warrants a second pair of eyes
- The heap probe runs a full collection every 2 s. It is enabled only for the memory load, so the slow-route latency checks are not affected.
- The OG can see `/opt/clilog` and `/opt/secrets/token`. It needs the token for pantry's POSTs anyway.

### What should be done in the future
- References and negatives on this build; recheck round 2 with the new checkers; round 3.

### Code review instructions
- `git -C slop-pantry-agent-reviews/harness show 96e9b49`; `node prove-memory.mjs 5`.

## Step 4: Checkers proved on the round 3 build, round 2 rechecked, round 3 started

This milestone covers the setup for round 3: the references and negatives on the round 3 build, a recheck of round 2's twelve runs with the new checkers, and the start of round 3. The recheck changed round 2's result: its three "failed" memory checks were wrong.

### Prompt Context
**User prompt (verbatim):** (see Step 1): "… and then start round 3"
**Assistant interpretation:** Run round 3 on the new build with the proved checkers, comparable with a rechecked round 2.
**Inferred user intent:** A fair before-and-after.
**Commit (code):** harness 96e9b49; slop 1d62dc9b

### What I did
- `./batch.sh ref3 4 --reference -- …` and `./batch.sh neg3 4 --negative -- …`.
- Copied each round 2 `run.json` to `run.r2-checks.json`, then ran `node recheck.mjs B S` for all 12 runs without re-judging; logs in `recheck-r3.log`. `summarize.mjs r2a,r2b,r2c --md ../runs/r2/summary-rechecked.md` (copied to `reference/round-3/round-2-rechecked-summary.md`).
- `./round.sh r3 5 3` (20 runs, batches r3a–r3e), log `runs/r3.log`. Change list: `reference/round-3/changes.md`.

### What worked
- References: 6/6, 6/6, 5/5, 7/7; negatives: 2/6, 1/6, 2/5, 4/7 (as in rounds 1 and 2). The CLI log recorded every call: references 16, 6, 11 and 11 calls with 0 failures. The token file works, since every Tap call succeeded with only `SLOP_TOKEN_FILE` set. No raw `clilog/` was left and `cli.ndjson` holds no token.
- Round 2 rechecked: all 12 runs pass every check (75/75; before: 72/75, 9 of 12 runs).
  - r2a/instrument-live: heap after GC `[7.4 … 7.6]` with RSS `[70 … 73]`. The RSS check had failed this run.
  - r2b: heap `[7.9 … 8.3]` while RSS rose from 70 to 100.
  - r2c: heap `[7.7 … 8.1]` while RSS rose from 70 to 91.

  The OG had fixed the leak in all three runs. The RSS check was wrong, not the agents.
- flaky-tests executions under the new rule: 18, 40 and 18 (the median reports per test), all passing.

### What didn't work
- Nothing failed.

### What I learned
- After a fix, RSS can keep rising by 20 to 30 MB while the retained heap stays flat. RSS is not evidence of a leak.

### What warrants a second pair of eyes
- Round 2 was not re-judged after the recheck. Its goal scores are the ones the judge gave while seeing three failed memory checks, and instrument-live's mean goal of 4 may be lower than the work deserved.

### What should be done in the future
- After round 3: recheck, summarize, synthesize against the rechecked round 2, the report.

## Step 5: Round 3: 20 runs, the summary and astra's synthesis

Round 3 ran 20 runs (r3a–r3e, five of each scenario) on Tap and slop at `1d62dc9b`, with the harness at `96e9b49`. 19 passed every check and 19 got a goal score of 5. The one failure is real: in r3b/instrument-live the leak was not fixed. Two things clearly improved. No run printed the token (round 2: 60 times in 4 runs). r2b's display bug (`0 tests`) did not recur. The overall failure rate barely moved. Astra's sensitivity analysis says only the drop in OG commands per run stands out from run-to-run variance.

### Prompt Context
**User prompt (verbatim):** (see Step 1): "… and then start round 3"
**Assistant interpretation:** Run round 3, then summarize and synthesize it against the rechecked round 2.
**Inferred user intent:** Know whether the round 3 changes helped, and what to change next.
**Commit (code):** none (results: `reference/round-3/summary.md`, `synthesis.md`, `synthesis-prompt.md`)

### What I did
- `./round.sh r3 5 3` (08:15 → 10:00). Checked that all 28 round-3 delegates (runs, references, negatives) were revoked, that no `run.json`, `cli.ndjson`, `transcript.md` or judge prompt holds a token, and that no raw `clilog/` was left.
- `summarize.mjs r3a,…,r3e --md ../runs/r3/summary.md`.
- `synthesize.mjs --batches r3a,…,r3e --previous ../runs/r2prev --changes ../runs/r3/changes.md --round "the third round"`. `r2prev/` holds round 2's synthesis and its rechecked summary, so astra compared against 75/75.
- Counted, from the transcripts, how often each agent used this round's new features.

### Why
- The comparison has to use the same checkers on both rounds; round 2's original summary used the RSS check.

### What worked
- Per run, three rounds:

  | | round 1 | round 2 (rechecked) | round 3 |
  |---|---|---|---|
  | runs | 12 | 12 | 20 |
  | checks | 71/74 | 75/75 | 124/125 |
  | runs passing every check | 10/12 | 12/12 | 19/20 |
  | goal (mean; 5s) | 4.58; 9/12 | 4.75; 9/12 | 4.95; 19/20 |
  | OG commands / failed | 81.1 / 10.1 (12.4%) | 74.1 / 4.0 (5.4%) | 67.5 / 3.4 (5.0%) |
  | OG Tap commands | 40.3 | 32.9 | 33.9 |
  | page calls / errors | 35.7 / 4.8 | 28.8 / 2.8 | 25.3 / 3.0 |
  | contradicted claims, OG / page | 7.1% / 20.6% | 5.2% / 19.3% | 4.7% / 21.5% |
  | tokens printed | 0 | 60 in 4 runs | 0 |
  | logged Tap calls / failed | – | – | 2,145 / 54 (2.5%) |

- Feature use:
  - OG:
    - `board check --data` 63 times in 15 runs;
    - `status --all` 31 in 16;
    - `board inspect` 5 in 5;
    - `peek --run` 14 in 4;
    - `batch --source` 13 in 6;
    - `countIf(…).mul/div` 11 in 5;
    - `x.pct` 5 in 1.
  - Page agent:
    - `ws.status` 59 times in 11 runs;
    - `x.pct` in 7 runs;
    - `replace: true` 9 times in 4 runs.
  - The CLI's save refusal fired once (r3c/instrument-live: `error: conflict: board pantry was last saved by agent at 13:54 (version 1, 0 overrides)…`). The OG read the board and saved its own under another name.
  - No stale page plan came up, so the page-side refusal was not exercised.
- Astra's findings on the round 2 problems:
  - `x.countIf(...).mul is not a function` is gone.
  - The `.having` hint worked: in r3d/flaky-tests [30] → [31] the OG fixed the query in one step.
  - The r2b `0 tests` is gone; r3b/flaky-tests's board check shows `1,718 ms (wall_ms)`.
  - `peek --run` and `batch --source` have no failures (31 and 159 calls).
  - The `::` and recipe hints led straight to the fix.
- The memory check as proved: r3b/instrument-live's heap after GC went `[8.1, 8.4 … 13.8]`, the slope of pantry main. The judge independently wrote "the memory investigation missed the actual request-history leak". The other four live runs fixed it.

### What didn't work
- My first count of the page agent's feature use found 0 everywhere. I had read `run.tap.turns[].tools`, but page-agent turns keep their calls in `trace` (keys: `message trace plans reply error ms t0 t1 screen screenText shot`).
- The synthesis command exited 1. Its last step was my `grep -c` for tokens, which exits 1 when nothing matches; the synthesis itself was written.
- r3c/instrument-live logged `error: unauthenticated: sign in, or send Authorization: Bearer <token>` for `tap run end` at 1797689737634. The person ended the run at 1797689687586, and the harness removed the delegate at the freeze (`run.mjs:207`, `frozen` at 1797689687660). The OG's detached load runner (`setsid nohup bash -c '… node load.js --seconds 60 …; slop tap … run end'`) ran on and called `run end` 50 s later. This is a harness artefact, not Tap and not the token file. The box's detached processes outlive the freeze.

### What I learned
- The new failures moved to what the agents can now do:
  - `x.pct` next to a percentile in one `.agg` hits the window-aggregate rule (`agg "fail_pct": with percentiles, each value is one aggregate`): 6 runs, both agents.
  - A stat over a raw event query shows `seq` (b/alert's "4,184 alerts").
  - `--set commit=68e5503` became `+Inf` and failed the push (`json: unsupported value: +Inf`): 3 pushes in r3b/flaky-tests.
  - `fields` on a declared type with no events fails (`no events of type http.request yet`): 7 failures in 14 calls.
- The page agent's Ask-mode handler work is the most expensive interaction: 31/62 plans applied (round 2: 26/33), and 11 missing-handler errors because handlers in a plan are inspected before approval.

### What was tricky to build
- Nothing new was built in this step.

### What warrants a second pair of eyes
- Astra's variance analysis (every 3-of-5 selection per scenario, 10,000 twelve-run selections): only the drop in OG commands per run falls outside the middle 95% of round 3's selections. Failed commands, page calls and contradictions are within ordinary variance.
- Round 2's goal scores were not re-judged after the recheck, so the goal improvement (4.75 → 4.95) is hard to attribute.
- b/flaky-tests reported 43 median reports per test but only 33 distinct run ids. Astra suggests checking execution identity.

### What should be done in the future
- Astra's top six, in its order:
  1. Window aggregates that compose (at least a specific error for `x.pct` with a percentile).
  2. Ask-mode handler plans that can be observed (pending state instead of "no handler").
  3. `handler verify`.
  4. Run selection by relevance (`runs().withEvents(type)`; `ws.status` per selected run).
  5. A warning for a stat over raw events; `board check --data -o json`.
  6. Accessors for reserved field names shown up front.
- Also `--set` that never produces a non-finite number; `fields` for declared types.
- Harness: stop the box's processes at the freeze, or keep calls after it out of `metrics.cli`.

### Code review instructions
- `reference/round-3/summary.md` (per-verb table), `reference/round-3/synthesis.md` §1.1–1.4 and §4.

## Step 6: After round 3: what to fix and what to leave, six fixes, publish, PR

The user asked whether Tap had entered diminishing returns, and what I would fix versus leave to the agents. I said yes for the CLI, with a rule: fix what shows a wrong answer that looks right, or hides information the agent cannot get otherwise; leave what fails loudly, names its fix, and costs one command. The user then asked me to fix my list, publish the app, update the PR, and write a vault report. I wrote fixtures for five of the six fixes first; four of the five failed as the agents saw it (the fifth was a fixture mistake, below). I checked the page fixes in Chromium, published Tap to slop.f as rev 54, and updated PR #72's description.

### Prompt Context
**User prompt (verbatim):** "are we entered diminishing returns? what would you fix and what would you just say \"let the agent figure it out, it's not that bad\"?" then "ok, fix, and then publish the CLI / the app, and PR.  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:** Implement the six fixes from my answer, with fixtures. Push Tap (its page and its CLI verbs) to the `tap` store on slop.f, as in SLOP3-052. Put the work on PR #72 and update its description. Then write the round 3 report in the vault.
**Inferred user intent:** Close the loop on round 3 with the fixes that matter and a durable write-up, without chasing friction the agents handle themselves.
**Commit (code):** slop 8cf9b6f5 (fixtures), 21672107, 4d0c658b, 5ff1b94c, 079787f8, 0815e418, 811a337b (pushed); harness 6ee7147

### What I did
- Fixtures:
  - `apps/tap/test/round3.test.js`: 2 node tests;
  - `pkg/host/tap_round3_test.go`: 4 subtests.
- On 1d62dc9b they failed:
  - `TypeError: agg "fail_pct": with percentiles, each value is one aggregate (no arithmetic between them)`;
  - the raw-events stat had no warning (`actual: ''`);
  - `push … 400 … json: unsupported value: +Inf`;
  - the board check printed `n stat 1 0` with `params: run="lr-b"`;
  - `n… 1 (seq)  first of 3 rows…` (no word about events).
  - Record: `$S/r4-fixtures-before.txt`.
- Fix 1, percentiles (`core.js`): in the window path every aggregate an output uses becomes a leaf with an internal name (`_a0`, …), computed in a CTE `f`; the outer select applies the arithmetic. `lowerAggs(n, f)` replaces each aggregate node with `{k: 'out', name}`. Outputs keep their names and order; `.having` and `.count()` wrap it as before.
- Fix 2, stat warning (`view.js` `statWarning`): a stat without `.value` over a query with no `.count/.agg/.bucket/.groupBy/.select/.map` says `this query returns events, not a number: the stat shows seq=… of the first one`. The page (`render.js`), `board check --data` and `ws.preview` show it.
- Fix 3, latest run: `runIds()` (page) and `runs(b)` (verbs) list runs with events. The picker still lists every run, and `runKey` follows the filtered list, so the board moves to a new run with its first event.
- Fix 4, `--set` (`verbs/index.js` `value`): a number only for `/^-?(0|[1-9]\d*)(\.\d+)?$/`, and a safe integer when it has no point.
- Fix 5, page agent (`agent.js`):
  - `plannedHandler`, `noHandler`; Ask-mode `installSpec` records `run.handlers[name]` and returns `{ handler, version, change, planned }`;
  - `ws.handler`, `ws.emissions`, `ws.describe` and `ws.handlers` show planned handlers; retune and uninstall say "planned";
  - `ag.discarded` gives the time a handler's plan was discarded;
  - a plan with failed changes: `applied with errors: k of n changes failed`.
- Fix 6, harness: `og.leftovers({kill})` (`og.mjs`); `run.mjs` kills the leftovers at the freeze, before the delegate is removed. `prove-leftovers.mjs`.
- Docs: `slop help tap` (`--set` numbers, latest, percentiles, the stat warning, planned handlers and plan status); help.js entries for `x.pct` and `param.select`; the agent prompt's `latest`.
- Published: `slop push apps/tap --store tap` on slop.f → rev 54, `broken: ""`. On slop.f's Dec 15 server, `q` with `x.pct` beside `p(95)` returned `slow_pct` per CPU, and `board check alerts --data` printed what each panel shows.
- PR #72: the description gained a section for SLOP3-056 and SLOP3-057. `gh pr edit` failed (`GraphQL: Projects (classic) is being deprecated …`), so the body was set with `gh api -X PATCH repos/go-go-golems/slop-computer/pulls/72 -F body=@…`.

### Why
- The six are silent wrong answers (the "4,184 alerts" stat, the blank latest board), missing information (planned handlers), data damage (`+Inf`), our own documented helper failing (`x.pct`), or measurement integrity (leftovers). The rest of round 3's friction recovers in one command, and help text costs every reader.

### What worked
- Node: 52 tests pass.
- Host: `TestTapRound3`, `TestTapRound2`, `TestTapRound1` and `TestTap` pass.
- Full `go test -tags sqlite_fts5 ./... -count=1`: only `pkg/cliconfig TestNoWalkOutsideAWorkTree` fails, as before.
- golangci-lint on `pkg/host`: one finding, in `one_principal_e_test.go` (older code).
- Chromium (`$S/r4check.mjs`, `$S/r4preview.mjs`; Tap pushed to `d1test`; no page errors):
  - Latest run: the picker read `latest (lr-a-…)` with the stat at 3 while `lr-b` was open and empty. After one push to `lr-b` it read `latest (lr-b-…)` and 1.
  - The raw stat showed `18 / alerts ⚠ this query returns events, not a number: the stat shows seq=18 of the first one…`.
  - `ws.rows` with `x.pct` beside `p(95)`: `fail_pct: 33.3333, n: 3, p95: 30, spread: 10`.
  - Ask mode, install then read in the same call:
    - `install: {handler: lr-count, version: 1, change: new handler: replays the log, planned: …}`;
    - `ws.handler` → `planned: true, state: planned: installed when the person applies the plan…`;
    - `emissions` → `planned: true, total: 0`;
    - `ws.handlers()` → `state: planned (in this call's plan)`;
    - after Apply: `plan.status: applied`; the next call read `live`.
  - A plan whose second change the actor refused: `status: applied with errors: 1 of 2 changes failed`.
  - A discarded install, then `ws.handler('lr-gone')`: `no handler "lr-gone" (it was in a plan the person discarded at 10:34:11.994)`.
  - `ws.preview` of a stat with a `.sub` over raw events: `raw: this query returns events…`.
- `prove-leftovers.mjs`: `before: [sleep 301, sleep 302], killed: 2, after: [], piRunning: true`.

### What didn't work
- My `q` fixture used `tap.events('tc')`: `Error: tap is not defined`. The verb takes `events(…)`. I fixed the fixture before committing it.
- The latest-run fixture expected `"shows":"3"`, but `board check` prints text: `n      stat  1     3\nparams: run="lr-a"`. The assertion now matches that text.
- The raw-events fixture also asserted the warning inside `shows()`. `board check` prints warnings in its problem column, so that would print it twice; I removed the assertion.
- My first edit put `plannedHandler`/`noHandler` inside `mutate`'s body: the anchor `}; }` closed the `if` block, not the function. The browser check failed with `error: plannedHandler is not defined`. I moved them after `mutate`.
- The first `leftovers` killed the stand-in pi too (`killed: 4, piRunning: false`): `inbox.mjs` carries pi's arguments (`-- … --mode rpc`) on its own command line, so it matched first. pi is now the deepest match.
- The browser script ran without `PW_DIR`: `Cannot find module 'playwright-core'`. It then called `tap.events` in `frame.evaluate`: `ReferenceError: tap is not defined`; the query now goes through `TapAgent.runJs`.
- Assets on slop.f: `/tap/`, `/tap/verbs/lib/view.js` and `/tap/js/agent.js` all answer the same 873-byte page without a sign-in, so the published page files cannot be checked with curl. The verbs load the same files from the same revision.

### What I learned
- A run picker's "latest" and the open run are different questions. The person watching a new run wants the open run (`current`). The person reading results wants the newest run with data (`latest`).

### What was tricky to build
- The percentile lowering keeps three orders aligned: the SQL text, the bound args (window values, WHERE, then the outer select's literals), and the output columns, which the page reads in `.agg` order.
- Finding pi from outside the box: an orphan is reparented to the box's init, so it stays under the bwrap process. pi's bash tool starts a new detached shell per command, so pi has no child worth keeping.

### What warrants a second pair of eyes
- `latest` now skips empty runs everywhere a board resolves it, including the CLI's `board check`. A board meant to show an empty open run should use `current`.
- `value()` no longer parses `1e3` or `.5` as numbers.

### What should be done in the future
- The vault report (task f8im).
- Not done, by decision: `handler verify`, marking runs valid or invalid, semantic diffs on board approvals, a measurement contract in pantry's AGENTS.md, more help for errors that already name their fix.

### Code review instructions
- `git diff 1d62dc9b 811a337b -- apps/tap pkg/host/tap_round3_test.go`.
- `node --test apps/tap/test/*.test.js`; `go test -tags sqlite_fts5 ./pkg/host -run 'TestTapRound'`; `node prove-leftovers.mjs` in the harness.

## Step 7: The round 3 report in the vault

I wrote the round 3 report as a technical deep dive in the go-go-parc vault, in the format of the round 2 report. While checking its numbers I found that two of step 5's counts were inflated, and corrected them in the report.

### Prompt Context
**User prompt (verbatim):** (see Step 6)
**Assistant interpretation:** A durable, textbook-style account of round 3: the changes, the measurement fixes and their proofs, the results, the diminishing-returns decision, and the six fixes after the round.
**Inferred user intent:** A record that explains why the persona-run loop stops here for the CLI, and what it would take to measure further.
**Commit (code):** go-go-parc b02db49

### What I did
- `Projects/2026/12/19/PROJECT REPORT - SLOP3-057 - Tap's CLI under a coding agent - Round 3 of the OG persona runs - Displayed values, a proved memory check, and diminishing returns - A Technical Deep Dive.md` (393 lines). Sections:
  - the system's parts (mermaid);
  - the round 3 changes; the "0 tests" cause (Go's JSON key order); the two-writer protocol (sequence diagram);
  - the memory check and its proof, the round 2 recheck, the smaller measurement fixes, the credential;
  - results, the variance analysis;
  - the fix-or-leave rule and the six fixes, with the generated SQL for `x.pct` beside `p(95)`;
  - verification, limits, method lessons, next steps.
- Wikilinks to the round 1, round 2 and SLOP3-052 reports, the persona-testing article and the playbook (all exist). Staged only the new note; `Research/2026/11/26/.mpl/` and `check.png` were left untracked.

### What didn't work
- **Step 5's page-agent counts were too high.** I had matched patterns against the whole page-agent trace, outputs included. Counting only the code of `run_js` calls gives:
  - `ws.status`: 46 calls in 11 runs (step 5 said 59 occurrences);
  - `x.pct`: 52 calls in 5 runs (not 7 runs);
  - `replace: true`: 4 calls in 4 runs.

  The report uses these numbers.
- **The freeze time was wrong.** I told the user the person ended r3c/instrument-live at 14:15:27. `new Date(1797689687586)` is 14:14:47.586Z, and the late `run end` (1797689737634) was at 14:15:37.634Z. The report has the right times.
- **Time zones were mixed.** The round's start and end in the run log (08:15, 10:00) are local time (UTC−5). The report gives 13:15–15:00 UTC, to match section 6.6.
- **One edit script stopped partway.** It asserted on a sentence I had misquoted, stopped at the sixth edit, and wrote nothing. I reran it with a check per edit.

### What I learned
- Whether a feature was used has to be counted from what the agent sent, not from what came back: help output and error messages repeat API names.

### What should be done in the future
- Nothing for this ticket. A next round would need harder scenarios, scored on contradicted claims (report section 10).

## Step 8: slop.f updated to the branch's binary

The user asked to replace slop.f's server binary, a Dec 15 build, with one built from PR #72's branch (`811a337b`). It runs now. A backup of the old binary and of the data is kept. There was one unplanned outage of about 3 minutes, which I caused: the proxy stopped with the server and did not start again with it.

### Prompt Context
**User prompt (verbatim):** "what's the \"older server\"?" then "update the older server for the new binary"
**Assistant interpretation:** Build slop at the branch head and install it as slop.f's server binary, with backups, then restart and verify.
**Inferred user intent:** slop.f should have the slop-side changes too (control-host hint, help pages), not only Tap's files.

### What I did
- Found how slop.f runs:
  - systemd user unit `slop-f.service` running `~/.local/lib/slop-f/slop-codex-sample serve --config ~/.config/slop-f/slop.yaml --data ~/.local/share/slop-f --listen 127.0.0.1:18343`;
  - `slop-f-proxy.service`, a Caddy container, in front.
- Checked the swap could not drop anything:
  - The old binary has no VCS stamp.
  - main at Dec 15 11:37 (`60c9a8c5`) is an ancestor of the branch.
  - The two binaries have the same commands and `serve` flags.
- Backed up the data with the service stopped: `~/.local/share/slop-f.bak-2026-12-19`, 608 MB; downtime 1 s.
- Smoke test: a copy of the backup, served by the new binary on 127.0.0.1:18398 with the same config:
  - no error in its log;
  - main 200, `/tap/` 200;
  - the control-host POST named `https://apps.slop.f.scapegoat.dev/tap/api/events`.

  I stopped it by PID.
- The swap: stop; `rsync` the data backup again; old binary to `slop-codex-sample.bak-2026-12-15`; `install -m 755` the new one; start `slop-f.service` and `slop-f-proxy.service`. Downtime 1 s.

### What worked
- The installed file is byte-identical to the 811a337b build (`cmp`), and its `slop help tap` has today's `--set` text.
- No error in the journal; the server and its eval worker are running.
- `https://slop.f.scapegoat.dev/tap/api/events` (POST) answers with the new hint.
- `tap status` works, and all 10 stores' apps report `broken: ""`.

### What didn't work
- **The proxy outage.** After the first stop and start (for the backup), `curl https://slop.f.scapegoat.dev/` gave `curl: (7) Failed to connect to slop.f.scapegoat.dev port 443`, though the server answered on 127.0.0.1:18343. `slop-f-proxy.service` has `Requires=slop-f.service`, so the stop stopped it, and starting the server does not start it again. It was down from 10:48:51 until I started it, about 3 minutes. The swap started both units together.
- **A zsh loop.** My first check of every store ran one iteration: zsh does not split an unquoted `$ids`. Rerun under `bash -c`.

### What should be done in the future
- To roll back:
  ```
  systemctl --user stop slop-f.service
  cp -a ~/.local/lib/slop-f/slop-codex-sample.bak-2026-12-15 ~/.local/lib/slop-f/slop-codex-sample
  systemctl --user start slop-f.service slop-f-proxy.service
  ```
  If the old binary refuses the data, restore `~/.local/share/slop-f.bak-2026-12-19` too. That loses anything written since the swap.
