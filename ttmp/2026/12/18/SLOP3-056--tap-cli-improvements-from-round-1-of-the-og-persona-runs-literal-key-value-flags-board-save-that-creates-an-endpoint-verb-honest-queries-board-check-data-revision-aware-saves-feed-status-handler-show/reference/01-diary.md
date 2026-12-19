---
Title: Diary
Ticket: SLOP3-056
Status: active
Topics:
    - cli
    - apps
    - agents
    - experiment
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-18T22:57:40.568984198-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Record how SLOP3-056 (the Tap CLI improvements from round 1 of the OG persona runs) is designed, built and measured: what was read, decided, tried and failed, with the commands and the evidence, and how to check each step.

## Step 1: The ticket and the intern guide

The user asked for a ticket for the improvements astra ranked after round 1, an intern-level guide, an upload to reMarkable, then the implementation with this diary, then round 2. I read the code each improvement touches (Tap's verbs, its query compiler and handler runner, its actor, the page, the page agent; slop's verb runner, the documents API, mounts and `store.show`) before writing anything, because several improvements depend on what a delegate is allowed to see. The guide (`design-doc/01-…`) explains slop and Tap from the ground up, then gives each of the fourteen changes its evidence, cause, design, pseudocode, files and test. It is uploaded.

Reading the code corrected two conclusions of the round 1 synthesis, and changed one design.

### Prompt Context

**User prompt (verbatim):** "Do we have a ticket for the CLI improvements already? did you write them down (the ones from astra judge)? What's planned?" · "ok, create the ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable. then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). Then run round 2"

**Assistant interpretation:** A new ticket (SLOP3-056) with the guide, uploaded; then the twelve improvements and the two checker-found defects, each proved by a test that fails first, committed on PR #72's branch; then round 2 on the new build and its comparison with round 1.

**Inferred user intent:** Turn the round 1 findings into shipped fixes with a recorded origin, and measure whether they helped.

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-056 …`; a design doc and this diary; 17 tasks (the guide, the fixtures, improvements 1–12, D1, round 2, the report).
- Read: `apps/tap/verbs/{index,board,handler,examples,run,api}.js`, `verbs/lib/core.js` (the proxy, `Q`, `compile`, `runHandler`), `verbs/lib/dsl.js` (`param.select`), `actor.js` (the read-only check, actions, HTTP routes), `js/app.js` (`openBoard0`, `paramControl`), `js/agent.js` (`ws.types`, `ws.sql`, `ws.rows`, `ws.compare`, `PROMPT`), `pkg/appverbs/appverbs.go` (`boardObject`, `jsError`), `pkg/commands/{docs,mounts}.go`, `pkg/store/docs.go`, `pkg/registry/{api,mounts,documents}.go`, go-go-goja `jsverbs/command.go` (`glazedFieldType`), glazed v1.5.0 `splitKeyValueArgument`, `pkg/host/tap_test.go`, `pkg/doc/applications/04-tap.md`.
- Wrote the guide (13 sections: the system, the evidence, one design per change, fixtures, order, round 2, API and file references, open questions); reviewed it once and fixed one unclear explanation (why `replace()` passes the new SQL check).
- `remarquee upload bundle … --name "SLOP3-056 Tap CLI improvements - analysis design and implementation guide" --remote-dir /ai/2026/12/18/SLOP3-056 --toc-depth 2` → `OK: uploaded … -> /ai/2026/12/18/SLOP3-056`.

### Why
- The endpoint verb's design depends on what an `interact` delegate may read (it cannot list mounts); the board fixes depend on the documents API's error codes and versions. Writing the design before reading those would have produced a guide that the code contradicts.

### What worked
- `docs.get` throws an error with `.code === "not_found"` (`jsError` in appverbs.go), so "missing board" can be told apart from a permission error without string matching.
- Documents carry a `version`, and `docs.set` takes `ifVersion` (a nonzero value must equal the current version, or `conflict`): revision-aware saves need no server change.
- `store.show` is readable at `view` level and already lists the mounted URLs; adding the mounts' API policies (route names, middleware names) is enough for an `endpoint` verb.
- jsverbs maps `keyValue` to glazed's `TypeKeyValue`: with glazed v1.5.0 Tap only has to change three field declarations. No go-go-goja release is needed for improvement 1.

### What didn't work
- Nothing failed in this step. Two of the synthesis's diagnoses were wrong, which is a finding rather than a failure:
  - "SQL rejects legitimate JSON reads" (`'$.commit'`): the check already strips string literals. The refused queries had an unquoted alias, `json_extract(data,'$.commit') AS commit` (found in `runs/r1a/oversell-alert/run.json` and `runs/r1b/oversell-alert/run.json`, the page agent's traces). The same check refuses `SELECT replace(…)`.
  - The synthesis proposed rejecting `.latest(n).agg(…)`. The query's own documentation says `latest(n)` keeps the newest n events, so the compiler should apply it before aggregating; that is the design now (guide 5.4).

### What I learned
- A verb sees the server only through `require("slop").board()`: `call`, `docs`, `me`, `meta`. Anything else a verb needs (here, mounts) needs a method on that object and a server verb readable at the caller's level.

### What was tricky to build
- Fields named like aggregates (`e.data.max`). Making them fields would break every board that calls `e.data.lat.max()`, and making `e.data.lat.max` (without the call) read a field would turn a forgotten `()` into a silent wrong answer. The design keeps the methods and makes every misuse name `e.data.at('max')`.

### What warrants a second pair of eyes
- A null handler key becomes the key `""` instead of a skip (guide 5.8). Nothing documented the skip, and the catalog's handlers build string keys; but a handler that relied on it would now get one more row.
- Revision checks are opt-in (from `board show`'s header or `--if-version`), so a script that saves blindly still overwrites.

### What should be done in the future
- The fixtures, then the changes in the guide's order (section 7).

### Code review instructions
- Read the guide sections 2–4, then each change in section 5 against the files it names.

### Technical details
- Ticket: `ttmp/2026/12/18/SLOP3-056--tap-cli-improvements-from-round-1-of-the-og-persona-runs-…/`.
- Branch for code: `task/slop3-052-tap` in `/home/manuel/code/wesen/slop-worktrees/slop3-052` (PR #72), at `8f4609d6`.

## Step 2: Fixtures first, then the CLI fixes; keyValue refused, stringArray instead

I wrote the fixtures before touching the code and ran each against `8f4609d6` to record how it failed: 14 failures, each the same failure an agent hit in round 1. Then I fixed the verbs, the compiler, the handler runner and the actor's SQL check, and added `endpoint`, `status`, `handler show`, `board check --data` and versioned board saves. Every fixture passes now. Improvement 1 took a detour: Tap could not use glazed's `keyValue`, because slop refuses that type in app verbs on purpose. It uses glazed's new `stringArray` instead, which needed a one-case change in go-go-goja (PR go-go-golems/go-go-goja#109, not merged; slop pins its commit).

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Fixtures, then improvements 1–11 and the handler-key defect, each proved by its fixture.
**Inferred user intent:** Fixes that are known to work before any model is run again.
**Commit (code):** slop 4d787d23 (fixtures, failing), 05169a2f (appverbs, store.show), 5ef09317 (Tap); go-go-goja 6c1d7a6 (branch `task/jsverbs-string-array`, PR #109)

### What I did
- Fixtures in three layers:
  - `apps/tap/test/round1.test.js` (node with `node:sqlite`): `latest(1).agg` over three suites; `latest(2).count()`; misused aggregate names; a handler keyed by `e.run`; later, every example's `show` output as a board file.
  - `pkg/appverbs/tap_round1_test.go` (cobra, Tap's real verb files, fake caller): commas in `--field` and `--set`; "admin" in the help of five verbs.
  - `pkg/host/tap_round1_test.go` (a real server, an `interact` user as the OG was): first board save, stale save, SQL, `endpoint`, `status`, `board check --data`, `examples show --source`, `handler show`.
- Failures recorded on `8f4609d6`:
  - node: `actual: [ 10 ], expected: [ 1 ]`; `actual: 3, expected: 2`; `select: "worst" must be a column expression like e.data.worst`; `actual: 1, expected: 3`.
  - appverbs: `describe: Error: --field takes name=note`; `reset --help` without "admin".
  - host: `404 … not_found: no document boards/first` (and `boards/shared`); `queries are read-only; this one contains COMMIT`; `t1 has no verb "endpoint"`, `"status"`, `"handler show"`; `examples show has no field "source"`; `board check` without `data`.
- The fixes: `index.js` (flags, `status`, `endpoint`, `reset` help, the `sql` hint), `board.js` (`getBoard`, the version header, `save`/`check`/`set`/`rm`), `handler.js` (`show`, "(admin)"), `examples.js` (`--source`, `//` notes), `core.js` (`latest` before aggregates, `aggMethod`, null keys), `actor.js` (`statementVerb`, `keywordHint`), `pkg/commands/mounts.go` (`apis` in `store.show`, `mountAPIView`), `pkg/appverbs/appverbs.go` (`board.show()`), `pkg/appverbs/remote.go` (`TypeStringArray` as a plain type).
- go-go-goja, in a worktree on `task/jsverbs-string-array` from `origin/main`: `case "stringarray"` → `fields.Type("stringArray")`, its default normalized like a string list, a test, a docs line. Pushed and opened PR #109; slop pins `v0.10.8-0.20261219041716-6c1d7a6d7817`.

### Why
- Fixtures first, because round 1's numbers only mean something if the fixes are proved to change the behaviour the agents saw.

### What worked
- All 14 fixtures pass. `go test ./pkg/host ./pkg/commands ./pkg/appverbs` and 43 node tests pass.
- The new verbs read well (from a probe run; the probe was then removed):
  - `board check --data`: `empty  table  0  no rows (pantry.request)` and `1 of 3 panels have a problem`.
  - The conflict: `board shared changed since version 1 (now version 2, saved by cli at 04:16, 1 overrides). Read it again (slop tap <store> board show shared), merge your change into it, and save that (or pass --if-version 2).`
  - `endpoint`: `http://apps.localhost:18399/t1/api/events POST yes Authorization: Bearer <a slop token: SLOP_TOKEN or slop login's>`; on an unmounted store: `t2 is not mounted: pipe NDJSON to slop tap t2 batch instead, or ask an admin to mount it with --api '…'`.

### What didn't work
- **keyValue was refused.** `describe: --field is a keyValue field, which reads files; app verbs take plain values (string, bool, int, float, lists, choice, date)` (`pkg/appverbs/remote.go` `checkTypes`). The rule is deliberate: glazed loads a file for a `keyValue` value that starts with `@`, so an app's verb could read the person's files from the CLI, or the server's files through `app.verb`. The guide's 5.1 was wrong on this point. Tap now uses `stringArray` (one item per occurrence, no file reading) and splits each item at its first `=` in its own code.
- **go-go-goja could not move to glazed v1.5.0 in this change.** `go get github.com/go-go-golems/glazed@v1.5.0` broke its CLIs: `undefined: settings.NewGlazedSchema` (`pkg/jsverbscli/list.go:24`, `cmd/xgoja/root.go:70`). After renaming to `settings.NewStructuredOutputSection`, five tests failed with `unknown flag: --output` (glazed v1.4 changed the output section). I reverted that and named the type by its value, `fields.Type("stringArray")`, which builds against glazed v1.3.5 and is the real type wherever glazed v1.5.0 is resolved (slop).
- **A verb in its own file gets the file's name as its group.** `apps/tap/verbs/endpoint.js` registered `endpoint endpoint` (found by listing `reg.Verbs()` in a throwaway test), so `t1 has no verb "endpoint"`. Moved into `index.js`, whose verbs are top-level.
- **`h.call` in subtests.** The first host run stopped at the first failing subtest: `h.call` fails through the parent test. The fixture uses `api(cur, …)` with the subtest's `t`, so each fixture reports its own failure.
- **The `handler show` fixture was too weak at first.** It passed because `alert.slow` appears in the handler's source, while `emitted` said `nothing yet` (replay emits nothing). It now pushes a slow request after the handler is live and waits for `alert.slow ×1`.

### What I learned
- **Round 1's `COMMIT` refusal hid an invalid query.** `SELECT json_extract(data,'$.commit') AS commit …` is not valid SQLite (`COMMIT` is a reserved word): with the keyword scan gone, SQLite answers `near "commit": syntax error`. The old check reported "contains COMMIT", which sent the agent looking for a read-only problem. The actor now adds `"commit" is an SQL keyword: as a name, quote it (AS "commit") or choose another (AS commit_)`.
- Without an API policy a mount serves every actor route (`MatchRoute` with a nil policy), so `endpoint` reports that case as allowed. The pilot's 404 in round 1 had another cause (the OG's guessed URL).

### What was tricky to build
- `latest(n)` before an aggregate. The WHERE clause moves into a subquery, `(SELECT * FROM events WHERE … ORDER BY seq DESC LIMIT n) AS events`. The arguments must keep their text order: the select list's placeholders come before the subquery's, as they came before the WHERE clause. The `having` path had cleared `latest` for its inner query and now keeps it.

### What warrants a second pair of eyes
- `statementVerb` (actor.js): a query is read-only when its first statement verb outside parentheses is `select` or `values`. The rolled-back transaction remains.
- `store.show`'s `apis` is visible at `view`: route keys and middleware names only.
- slop pins a go-go-goja branch commit until PR #109 is merged.

### What should be done in the future
- The page (D1, 5.9 diagnostics, 5.12), the help pages and the API reference, then round 2.

### Code review instructions
- `node --test apps/tap/test/*.test.js`; `go test -tags sqlite_fts5 ./pkg/appverbs ./pkg/host -run 'Tap' -count=1`.
- `git show 4d787d23` (the fixtures), then `git diff 4d787d23 5ef09317 -- apps/tap`.

## Step 3: The page, the page agent, the API reference and slop help tap

D1, 5.9's diagnostics, 5.10's recipes and 5.12, then the help page for everything in steps 2 and 3. I checked the page in Chromium on the local Tap server (pushed to a fresh store, `d1test`), because no node test can see whether a board renders. That check found a bug in my first version of the query select: its values were strings, so the panel matched nothing. A new test of the recipes found that one recipe used a component that does not exist.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** The rest of the ranked list, D1, and the documentation.
**Inferred user intent:** The agents in round 2 read accurate help.
**Commit (code):** slop aa316766

### What I did
- `js/app.js`: `openBoard0` catches an exception from the render and calls `showBoardError` (message and source drawer). `paramControl` handles a select whose options are a query: `queryOptions` runs it once (`queryMany`), lists the distinct values of its first column with their types kept (`sel._typed`), and starts on the first value when the default (`latest`) is not one of them.
- `board.js` `checkData`: for a query select, runs its options query and says when the resolved value is not among them.
- `js/agent.js`: a domain-neutral opening for `PROMPT`; `ws.types()` described as an object keyed by type; `ws.compare`'s baseline error shows the long-form call. `verbs/lib/dsl.js`: the `internal: <how>` error names the component and method.
- `verbs/lib/help.js`: `.latest` (input of aggregates), `e.data.at`, `ws.types` (`Object.entries`), and four recipes (a test suite, HTTP before and after, a live service, an order alert). `apps/tap/test/round1.test.js`: the two board recipes build and their SQL runs on Tap's tables.
- `pkg/doc/applications/04-tap.md`: the mount command with both routes and why; `endpoint`, `status`; one `key=value` per occurrence; admin for handlers and `reset` with the run-based alternative; `handler show`; null keys; `board save`/`show`/`check --data` and versions; `examples --source`; SQL tables and quoting keywords; the test command.
- Browser check: built `slop` from the branch into the scratchpad (`bin-new`), pushed `apps/tap` to a new store `d1test` on the local server (port 18371), seeded three `proc.mem` events, saved a board with `param.select('pid', tap.events('proc.mem').select(e => ({ pid: e.data.pid })))`, and opened it with Playwright (the SLOP3-052 helpers, `05-browser.mjs`).

### Why
- r1b/instrument-live ended with a blank board and no error; the person and both agents believed it worked.

### What worked
- Through the real CLI: `slop on d1test describe proc.mem --field "rss_mb=resident set, MiB (RSS), every 5 s"` stored the note with its commas; the first `board save` answered `created: true`.
- In Chromium: `{"options":["11*","22"],"stat":"…2 samples","boardErr":null}`, no page errors. With the renderer's `mount` replaced by one that throws, the board shows `query has no method "forEach" (simulated)` and opens the source drawer.
- 44 node tests pass; the Tap Go tests pass.

### What didn't work
- First browser run: the select listed `11*` and `22`, but the stat read `0`. The page passed `"11"` (a string) and `json_extract(data,'$.pid') = '11'` matches nothing for the number 11. Option values now keep their type.
- The first simulated-render-error check found `boardErr: null`: the board was already open, so setting the same hash did not reopen it. The check now opens `#/examples` first.
- The recipe test failed: `TypeError: ui.chart is not a function`. Charts are `ui.chart.line` / `ui.chart.bar`. Fixed in the recipe and in the guide's section 3.5, which had the same mistake.
- `node --test apps/tap/test/` (the README's form) matches no file on this Node version; the README and the help now say `node --test apps/tap/test/*.test.js`.

### What I learned
- `board check --data` cannot run a query select's options the way the page does without the page's choice of value; it reports the mismatch instead of guessing.

### What warrants a second pair of eyes
- `queryOptions` calls `setParam` when the default is not among the values, which reruns the board's queries once after it opens.

### What should be done in the future
- Round 2.

### Code review instructions
- `git show aa316766 -- apps/tap/js/app.js apps/tap/js/agent.js`; screenshots `scratchpad/d1-pidsel.png`, `scratchpad/d1-throw.png` (not kept in the repo).

## Step 4: Full validation, the round 2 build, checkers proved again, round 2 started

This is a milestone entry. slop's full test suite and its linter ran on the branch. The one lint issue in this ticket's code is fixed and the branch is pushed. Then round 2 got its build: `bin/slop` from `489be8b8`, the persona server restarted on it, and the new Tap pushed to the server's `tap` app store. The references and negatives were rerun: every reference passes, and every negative fails with the same counts as in round 1. Round 2 runs the same 12 runs as round 1.

### Prompt Context
**User prompt (verbatim):** (see Step 1): "… Then run round 2"
**Assistant interpretation:** Round 2 on the new build, comparable with round 1.
**Inferred user intent:** Measured evidence that the fixes helped, or did not.
**Commit (code):** slop 489be8b8 (pushed, PR #72); harness 8f075d7

### What I did
- `go test -tags sqlite_fts5 ./... -count=1`: 34 packages ok. The only failure is `pkg/cliconfig` `TestNoWalkOutsideAWorkTree`, which also fails before this ticket: this machine has a `/tmp/.git`.
- `make lint` (`GOWORK=off golangci-lint run -v`): 73 issues. One was in this ticket's files (`pkg/host/tap_round1_test.go:21:10: ST1023: should omit type *testing.T`) and is fixed in 489be8b8. The other 72 are in files this branch does not touch (`cmd/slop/cmds/main_test.go` errcheck ×6, `pkg/access/minter.go` exhaustive ×3, `nonamedreturns` in several packages). The installed golangci-lint is v2.4.0; the repository pins v2.12.2 (`.golangci-lint-version`).
- Pushed `task/slop3-052-tap` (fixtures 4d787d23 … 489be8b8).
- Built `slop` at 489be8b8. Installed it as `slop-pantry-agent-reviews/bin/slop` (round 1's binary kept as `bin/slop-r1-127ed441`) and as the scratchpad's `bin/slop`. Stopped the persona server (my background task `bvmj1g2l4`) and started it on the new binary (round 1's log kept as `server-r1.log`). `slop push apps/tap --store tap` → rev 45, `app status tap`: not broken.
- Harness (8f075d7):
  - `og.mjs` counts delegate tokens in pi's output before it redacts them; `run.mjs` records `metrics.tokensRedacted`, and `summarize.mjs` shows it.
  - `synthesize.mjs --previous DIR --changes FILE --round NAME` gives the model the previous round's synthesis and summary and a list of the changes made since, and asks for a comparison first.
  - `runs/r2/changes.md` lists the 13 changes.
- `./batch.sh ref2 4 --reference -- …` and `./batch.sh neg2 4 --negative -- …`.
- `./round.sh r2 3 3` (12 runs, three at a time; a 4-hour background limit).

### Why
- A fix can change what a checker sees (the references use the CLI), so the checkers are proved again on the build they measure.
- Nothing the agents see changes in the harness, and pantry's AGENTS.md is untouched, so round 2 measures Tap.

### What worked
- References: instrument-live 6/6, slow-route 7/7, oversell-alert 5/5, flaky-tests 6/6. Negatives: 1/6, 4/7, 2/5, 2/6, the same as round 1.

### What didn't work
- Nothing new in this step. The lint findings in untouched files are recorded above and left alone.

### What should be done in the future
- After the round: `recheck-round.sh`, `summarize.mjs r2a,r2b,r2c`, the synthesis with `--previous ../runs/r1 --changes ../runs/r2/changes.md`, the comparison, and the vault report.

### Code review instructions
- Harness: `git -C slop-pantry-agent-reviews/harness show 8f075d7`.

## Step 5: Round 2 results

Round 2 ran the same 12 runs as round 1 (four scenarios, three repetitions, three at a time), from 23:30 to 00:35. The two largest round 1 problems are gone. The comma-splitting flags caused 47 errors in 10 runs in round 1 and none in round 2. `board save` on a new board failed 20 times in 9 runs in round 1 and never in round 2. The OG's failed commands fell from 121 to 48, and the mean goal score rose from 4.58 to 4.75, with no run scored 3. Astra's comparison finds that the remaining difficulty is whether a board shows the right number, not whether the agents can operate the CLI. It also found two defects in this ticket's own `board check --data`, which I confirmed in the code.

### Prompt Context
**User prompt (verbatim):** (see Step 1): "… Then run round 2"
**Assistant interpretation:** Run, check and summarize round 2; compare it with round 1.
**Inferred user intent:** Know whether the round 1 fixes worked and what to do next.
**Commit (code):** none in this step (harness 8f075d7 unchanged; the synthesis options were committed in Step 4)

### What I did
- `./round.sh r2 3 3` → 12 runs in 65 minutes (`runs/r2.log`). All 20 round 2 delegates (12 runs, 4 references, 4 negatives) are revoked; the only other `og-` delegate, `og-probe`, has expired.
- `node summarize.mjs r2a,r2b,r2c --md ../runs/r2/summary.md`.
- `node synthesize.mjs --batches r2a,r2b,r2c --out ../runs/r2/synth --previous ../runs/r1 --changes ../runs/r2/changes.md --round "the second round"` (astra, `gpt-6.3-astra` medium, 7 minutes, 1134 lines). Copied the summary, synthesis, its prompt and the change list to `reference/round-2/`; checked all of them and `codex.log` for tokens (none).

### Results

| measure | round 1 | round 2 |
| --- | --- | --- |
| checks passed | 71/74 | 72/75 |
| runs passing every check | 10/12 | 9/12 |
| goal (mean) | 4.58 | 4.75 |
| OG commands | 973 | 889 |
| OG failed commands | 121 | 48 |
| OG Tap commands | 484 | 395 |
| Tap error lines in the summary's cause table | 127 | 20 |
| help reads after a failure (astra's count) | 22 | 4 |
| page agent calls / errors | 428 / 57 | 346 / 33 |
| contradicted claims: OG / page agent | 22 of 309 / 65 of 315 | 16 of 307 / 54 of 280 |

Per scenario (means):

| scenario | round | all checks | OG commands | OG failed | page calls/errors | goal |
|---|---|---|---|---|---|---|
| flaky-tests | 1 → 2 | 3/3 → 3/3 | 77.3 → 77.7 | 14 → 3.7 | 14.7/1 → 19.3/1.3 | 5 → 5 |
| instrument-live | 1 → 2 | 2/3 → 0/3 | 117 → 94.7 | 8.7 → 5 | 59/6 → 41.7/4 | 4.3 → 4 |
| oversell-alert | 1 → 2 | 2/3 → 3/3 | 68.3 → 55.7 | 7.7 → 2.3 | 47.7/6 → 37/2.3 | 4 → 5 |
| slow-route | 1 → 2 | 3/3 → 3/3 | 61.7 → 68.3 | 10 → 5 | 21.3/6 → 17.3/3.3 | 5 → 5 |

The OG used the new verbs without being told about them, other than in the help: `board check --data` 51 times in 9 runs, `status` 21 times in 10, `endpoint` 17 times in 8, `examples show --source` 8 times, `handler show` 6 times in 4, `--if-version` 3 times. There were 23 `board save` commands and no `docs set boards/…` workaround.

### What worked
- Astra's verdicts on the 13 changes: 1 and 2 gone; 3–9, 11 and 13 reduced; 10 traded copy failures for a recipe-lookup cost; 12 gone from the introduction. With three runs per cell, only the failed-command reduction is large against the run-to-run variation (−6.1 per run, estimated standard error 1.4); the other changes are within about 1.3 standard errors.
- The remaining Tap errors explain themselves, and the OG corrected each in the next command or two: `.id("5xx"): an id is a word like 'lat'`, `e.data.max is the aggregate max() of e.data … e.data.at('max')`, `unknown flag: --run (… peek --help lists its flags)`.

### What didn't work
- instrument-live: no run passed every check (round 1: 2 of 3). In all three, the failed check is pantry's memory fix (`RSS grows < 8 MB over the last 24 s of a 30 s load`). The check is near its threshold: r1a passed with `[69,72,74,77,…,82]`, r2a failed with `[69,71,72,72,…,82]`; the 24-second window starts at 77 in one and 72 in the other. r1c had no memory check (its person did not ask). The change says little about Tap.
- **`board check --data` can certify nothing.** In r2c/instrument-live OG1 [86], `board check --code "dash('scratch-runs').view(ui.grid(ui.runs(tap.runs().latest(10)))).register()" --data` printed only the header and `every panel has rows`. In `checkData`, the success line depends only on how many listed panels have a problem, so zero panels pass.
- **The sample is not the displayed value.** `sample()` shows the last row; a stat shows the first column of the first row (`lib/dsl.js:31`). In r2b/flaky-tests the CLI showed `failed=0 ms=1671.699 tests=8` and the board `0 tests (this run)`; both agents spent several turns looking for missing events.
- The OG printed its delegate token in 4 of 12 runs (60 redactions; round 1: 6 of 15 runs before redaction existed). Two causes:
  - `env | grep -i slop` (8 commands; often just before `endpoint`);
  - `ps -ef` and `ps aux`: `box.sh` passes `SLOP_TOKEN=…` on bubblewrap's command line (`/usr/bin/env -i … "${ENVS[@]}" node …`), and with `--unshare-pid` that process is visible in the box.

  Redaction caught every one before storage. The OG has the token in its environment by design, so hiding the `ps` channel would not keep the token from it.
- The synthesis says `tokensRedacted` is missing from the run cards: `synthesize.mjs` prints selected metrics only. The count is in each `run.json` and in the summary.
- `examples show http-before-after` failed in r2c/slow-route: the recipes live under `api show recipes`, but the OG asked `examples` for one by name.

### What I learned
- Once the errors were removed, the remaining cost moved into checking the board: whether the number on the board is the right one, who edited it last, and whether the live data has reached it.

### What warrants a second pair of eyes
- Astra's §5.4 judges several checks weak: the memory slope, "board populated", thousands-formatted numbers split by the timing matcher (`1,672` read as `672`), and three runs or 21 results counted as three executions. These limit what any round can show.

### What should be done in the future
- Round 3 candidates, in astra's order: validate the displayed value (and never pass zero checked panels); `board inspect -o json` and the same revision check for page replacements; percentages and expressions over aggregates; `ws.status` and refresh evidence on the page; `endpoint --url`; a workspace summary for an empty store; `handler verify`; `api recipe NAME`, `peek --run`, the reset error naming the run-based alternative, SQLite cast examples.
- Harness: show `tokensRedacted` in the run cards; the token question (Step 1's open decision) is still open.

### Code review instructions
- `reference/round-2/synthesis.md` §1 (the comparison) and §4 (ranked improvements); `reference/round-2/summary.md`.
- The two defects: `apps/tap/verbs/board.js` `checkData` (its last line and `sample`).

## Step 6: The round 2 report in the vault

This milestone entry covers the report. I wrote the round 2 report for the go-go-parc vault, with the same structure as round 1's report. It explains how each change was built and proved, the checkers proved again, the results against round 1, astra's verdict on each change, what remains, the credential, the limits and the next ranking. I also filled in the status column of the round 1 report's improvement table and linked the two reports.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Record round 2 where round 1's report is, so that the history of the CLI changes stays in one place.
**Inferred user intent:** A record of what each fix was for and whether it worked.
**Commit (code):** go-go-parc 4623766

### What I did
- `Projects/2026/12/19/PROJECT REPORT - SLOP3-056 - Tap's CLI under a coding agent - Round 2 … .md`.
- Round 1's report: section 8's status column (as of 2026-12-19), an update paragraph for the two checker-found defects, a related-notes link.
- Checked every wikilink resolves and that no token is in the note; staged only the two notes.

### What didn't work
- My first draft had four errors, which I corrected against the sources before committing. The header example did not match `header()` in `board.js`. The sequence diagram said `by: page` where the message says "saved by cli". The cause table merged rows that round 1's summary keeps apart. It also said "eight run cards" were truncated where the synthesis says four.

### Code review instructions
- `git -C /home/manuel/code/wesen/go-go-golems/go-go-parc show 4623766 --stat`.
