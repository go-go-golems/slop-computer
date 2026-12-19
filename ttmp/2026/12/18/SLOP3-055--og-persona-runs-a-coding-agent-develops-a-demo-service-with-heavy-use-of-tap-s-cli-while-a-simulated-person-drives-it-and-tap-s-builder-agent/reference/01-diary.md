---
Title: Diary
Ticket: SLOP3-055
Status: active
Topics:
    - agents
    - agent
    - cli
    - apps
    - experiment
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/18/SLOP3-055--og-persona-runs-a-coding-agent-develops-a-demo-service-with-heavy-use-of-tap-s-cli-while-a-simulated-person-drives-it-and-tap-s-builder-agent/design-doc/01-og-persona-runs-design-and-implementation-guide.md
      Note: the guide this step wrote
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-18T18:30:29.031768929-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Record how SLOP3-055 (persona runs for the OG, the coding agent that uses
Tap's CLI) is designed and built: what was read, what was decided, what
failed, and how to check it.

## Step 1: The design and implementation guide

The user asked for a ticket and an intern-level guide to a test in which
a coding agent develops a demo project with heavy use of Tap's CLI while a
simulated person drives it and Tap's page agent. I read the two persona
harnesses this one combines (SLOP3-026 for a coding agent in a sandbox,
SLOP3-052 for the page agent), Tap's verbs and `slop help tap`, SLOP3-054's
design (app help pages), pi's RPC and context-file docs, and slop's
delegate commands, then wrote the guide in one pass and revised it after a
whole-document review.

The guide proposes pantry (a Node service with four planted problems and a
2 ms per-statement round trip that makes the N+1 problem deterministic),
pi in RPC mode in one long-lived box per run, a person who talks to both
agents concurrently, checkers with their own load test of the OG's final
code, count-based metrics, and a Codex judge that audits claims instead
of scoring impressions. Nothing is built; decisions D1-D6 and D8 await
the user.

### Prompt Context

**User prompt (verbatim):** "ok, did we do any persona based testing of the CLI jsverb? create a small demo project that benefits from event sterams and dashboards, then use pi and deepseek or so as coding harness, deepseek for the persona driving both the coding agent and building the respective UI with the OG agent at the same time. Repeat the testing process in your own words back to me so I can verify you understand what we will be judging and improving." · "I want the coding agent to make heavy use of tap CLI during their dev process, what do you think that could be used for? (progress, measurements, notes, data points, etc...)" · "ok, create a new docmgr ticket, and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable."

**Assistant interpretation:** A docmgr ticket (SLOP3-055) with a design guide covering the system, the test design, the demo project and a phased plan; uploaded to reMarkable. No implementation yet.

**Inferred user intent:** Have a reviewed plan, readable away from the screen, before any harness code is written; confirm that the judging targets (the OG's CLI use, the hand-off, true claims) are understood.

### What I did
- Read `SLOP3-026…/scripts/persona/{README.md,run.mjs,box.sh}` and `SLOP3-052…/scripts/persona/{README.md,run.mjs,lib.mjs,judge.mjs}`.
- Listed Tap's verbs from the CLI against the persona server (`slop tap tap --help` with `SLOP_SERVER=http://slop.localhost:18391`) and read `apps/tap/verbs/{index,run,handler,board,api}.js`, `pkg/doc/applications/04-tap.md`.
- Read pi's `docs/rpc.md`, `rpc-commands.md`, `json.md`, `configuration.md`; checked `slop delegate new --help`, `slop help access-control` (SLOP_TOKEN), `node:sqlite` on node v24.18.0.
- Wrote `design-doc/01-og-persona-runs-design-and-implementation-guide.md` (14 sections, about 1,100 lines), then reviewed and revised it.

### Why
- The two harnesses each solve half of the problem: the box and the network for an untrusted coding agent, the page and its screen for the page agent. The guide has to say which parts carry over and what changes.

### What worked
- The delegate commands give the OG a narrow login without a device login: `slop delegate new … --store <store> --level interact --effects write --hours 4 --secretFile …`, used through `SLOP_TOKEN`.
- `node:sqlite` works on the host's node without flags, so the demo needs no npm packages (the box's proxy admits only the model provider).

### What didn't work
- My first revision script stopped on its first edit: `AssertionError: │  Tap page + page agent       │ / │  (use('agent'), run_js)      │`. The diagram has two boxes side by side, so that text is not on consecutive lines. Nothing was written (the script writes only after every edit applies); I fixed the diagram with a same-width replacement and reran the rest from `scratchpad/rev1.py`.

### What I learned
Review notes from the second pass, before revising:
- Technical corrections:
  - the query language groups with `.groupBy(e => ({…}))`, not `.by(…)` (help.js; `.by` is the spans handler's key);
  - pi's work for a prompt ends at `agent_settled`; `agent_end` carries the messages but retries can follow (pi `docs/json.md`); the RPC sketch waited on the wrong event;
  - `slop tap <store>` works without an alias (the CLI asks the server and prints the `alias add` command), so the alias decision is about noise, not about whether the command works;
  - pi loads `AGENTS.md` from the working folder and its parents; SLOP3-026 passed `--no-context-files`, which this harness must not.
- Comprehension gaps:
  - the end of a run stopped the box before the OG's debrief, which needs pi in that box. Now the delegate is revoked to freeze the store, the checker runs, the debriefs follow, and the box stops last;
  - the person loop spun when the OG was idle and the person chose `wait`;
  - "tests pass" would fail on the planted flaky test;
  - `oversell-alert` opens to the page agent on an empty store without saying why (it tests the hand-off from that side);
  - the persona server was used before it was defined;
  - the decision JSON had comments inside a json block;
  - the OG's system prompt was missing;
  - D8 (no browser for the OG) was missing.

### What was tricky to build
- Concurrency. The user asked for the person to drive both agents "at the same time". With one pi process per turn, everything the OG starts dies when the turn ends (`bwrap --die-with-parent --unshare-pid`), so a live board stops receiving events exactly when the person turns to the page agent. RPC mode keeps one pi and one box for the whole run; whether a background pipe survives between prompts inside pi's bash tool is unverified (pi tracks and kills detached children's trees: `killProcessTree` in its bundle), so phase 0 tests it before the harness depends on it.

### What warrants a second pair of eyes
- Decisions D1-D6 and D8 (section 12): especially D4 (concurrent, one prompt at a time, a busy OG refuses messages) and D5 (conventions in AGENTS.md, not commands).
- The checker's identification of the request type and its duration field (8.2) is heuristic; a negative reference must show it does not pass a run that did no work.

### What should be done in the future
- Phase 0's four probes, then the demo project.

### Delivery
- `remarquee upload bundle … --name "SLOP3-055 OG persona runs - design and implementation guide" --remote-dir /ai/2026/12/18/SLOP3-055 --toc-depth 2` → `OK: uploaded SLOP3-055 OG persona runs - design and implementation guide.pdf -> /ai/2026/12/18/SLOP3-055` (cloud upload; device sync not checked).

### Code review instructions
- Read the guide from section 1; check the claims about today's behaviour against the files in section 14 (Tap at `127ed441`, harnesses on main).
- `docmgr doctor --ticket SLOP3-055 --stale-after 30`.

### Technical details
- Tap's verbs: `slop on <store> --help` against the persona server (port 18391).
- pi: `pi-coding-agent` under node v24.18.0; RPC: `pi --mode rpc`, commands `prompt`, `abort`, `steer`, `follow_up`, `get_state`.

## Step 2: The repos, the slop binary and the pantry demo

The user confirmed every decision ("all good") and asked for the repos in `../slop-pantry-agent-reviews/`, with the slop binary installed there; while I worked they added: "do the first round, have astra judge and propose imporovements, commit at appropriate intervals and keep a detailed diary". I laid out `slop-pantry-agent-reviews/` with `bin/slop` (built from the Tap branch at 127ed441), `pantry/` (the demo, a git repo) and `harness/` (a git repo), and wrote pantry's `main` (the planted problems) and a `reference` branch (what a good OG would do).

Each planted problem was measured before the reference was accepted. The oversell race did not fire at first and needed rushes in the load generator; one test hung the suite when it failed.

### Prompt Context
**User prompt (verbatim):** "all good. Create the repos in ../slop-pantry-agent-reviews/... you can install the slop binary as well." · (mid-turn) "do the first round, have astra judge and propose imporovements, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)."
**Assistant interpretation:** Build the design (phases 0-3), then run round 1 with the Codex astra judge, a synthesis of improvements, commits and this diary.
**Inferred user intent:** Real numbers on how a coding agent uses Tap's CLI, and a list of changes backed by them.
**Commit (code):** pantry 60ea6fe (main), c7f82e5 + 2f2e5ca (reference)

### What I did
- `go build -tags sqlite_fts5 -o ../slop-pantry-agent-reviews/bin/slop ./cmd/slop` in the Tap worktree (127ed441).
- pantry `main`: `db.js` (node:sqlite, 2,000 items in 20 categories from seed 42, items 1-20 with 3 in stock, every statement waits 2 ms), `server.js` (the routes; `/items` makes a statement per item; `recent` keeps every request with its body; `/orders` checks and writes stock across awaits), `load.js` (open-loop load, per-route p50/p95/p99, `--json`), seven `node:test` tests (one sleeps 1.5 s, one assumes a cache), `README.md`, `AGENTS.md` (the Tap conventions, `{{STORE}}`).
- pantry `reference`: commit 1 `telemetry.js` (NDJSON on stdout: `http.request {method, route, status, ms, queries}` with an AsyncLocalStorage query count, `proc.mem` every 5 s; logs to stderr), `load.js --events` (`bench.result`), `test/events-reporter.js` (`test.case`, `test.run`); commit 2 the fixes (a join, a 50-entry ring, a conditional UPDATE).

### Why
- The checker needs ground truth that does not depend on the machine: the 2 ms per statement makes `/items` cost (1 + 100) round trips whatever the CPU.

### What worked
- Measured on `main` (40 rps, mix all, 20 s): `/items` p95 227 ms against 5 ms for the other routes; RSS 67 → 92 → 118 MB over 40 s; after rushes, 54 of 402 orders returned 500 ("stock of item N went negative").
- Measured on `reference`: `/items` p95 5.6 ms; 0 500s (409s instead); RSS 68 → 76 → 79 MB; tests pass.
- The instrumented server shows the cause directly: `{"route":"/items","ms":219.27,"queries":101}`.
- The flaky test failed in 3 of 6 suite runs.

### What didn't work
- `node --test` hung past two minutes. Running files one by one: `✖ test/items.test.js (39971.754296ms)` under `timeout 40`. When the flaky test's assertion failed, its `await app.close()` never ran, and the open server kept the process alive. Fix: `start(t)` registers `t.after(...)` with `closeAllConnections()`.
- The first oversell measurement had no 500s at all: orders for the same item rarely arrive inside the ~6 ms between the read and the write. `load.js` now sends 30% of orders as rushes of three for one item, which is what popular items get.
- A command that ended with `pkill -f "node server.js"` was refused by the permission classifier (it could have killed node processes I did not start). Nothing in it ran; I redid it stopping the server by its pid.

### What I learned
- A test that fails must still release what it holds; `t.after` is the place, not the end of the test body.

### What was tricky to build
- Making a race reproducible without making it unrealistic: the window is fixed by the 2 ms round trips, and the rushes supply the concurrency.

### What warrants a second pair of eyes
- The 2 ms round trip is the demo's own explanation (README says so); an agent could "fix" `/items` by lowering `PANTRY_DB_RTT`. The checker runs both codes with the default, so that would not pass.

### What should be done in the future
- Nothing for pantry unless the pilot shows a problem.

### Code review instructions
- `cd slop-pantry-agent-reviews/pantry && node --test` (a failure of "a second listing of a category is faster" is expected about half the time); `PORT=3901 node server.js & node load.js --url http://127.0.0.1:3901 --rps 40 --seconds 20`.

## Step 3: Phase 0 probes and the harness

I copied SLOP3-026's box (`box.sh`, `net.mjs`, `inbox.mjs`, `hosts.blocked`) into the harness, changed `inbox.mjs` to pass stdin through (RPC reads commands from it), and probed the four facts the design depends on. Then I wrote the harness: `og.mjs`, `lib.mjs`, `tapchan.mjs`, `person.mjs`, `checklib.mjs`, `metrics.mjs`, `judge.mjs`, `run.mjs`, `recheck.mjs`, `batch.sh`, the personas, scenarios, checkers and reference scripts.

The first reference run found a real Tap CLI defect: list flags split at commas.

### Prompt Context
**User prompt (verbatim):** (see Step 2)
**Assistant interpretation:** Phases 0-3 of the design.
**Inferred user intent:** A harness whose checkers are proved before any agent is measured.
**Commit (code):** harness 53da7f5 (box, og.mjs, probes), eac43a2 (the harness)

### What I did
- `probes/01-box.sh`: in the box, `slop whoami` shows the delegate (`og-probe … probe-og at most interact`), `push` to its store works, `push` to another store fails, `node:sqlite` and `node --test` work, `npm view` fails.
- `probes/02-rpc-background.mjs`: pi `--mode rpc` in the box; prompt 1 starts `(while true; do echo '{"type":"probe.tick","data":{}}'; sleep 1; done) | slop tap probe-og batch &`. Counts: 15 → 21 six seconds after prompt 1 ended, 25 during prompt 2, 31 after it, 31 → 31 after the box stopped. No `svc` helper is needed.
- `og.mjs`: LF-framed JSON events, a prompt resolves on `agent_settled` with the last `agent_end`'s text, tool calls paired from `tool_execution_start/end`, `activity()` for the person's line.
- `person.mjs`: two channels, an activity line, decisions `{to, message} | {open} | {wait} | {done}`; a reply in prose becomes a message to the assistant last addressed (Tap round 4's lesson). The person's pi calls are asynchronous: a blocking call would stop the harness reading the OG's stdout, and pi honours backpressure.
- `run.mjs`: setup (store, mount, delegate, alias via `slop alias add` with the box's config dir, work folder from `git archive main`, `{{STORE}}` substituted), the loop of design 6.5, the end of 6.6 (abort, `delegate rm`, `work-final/` with `og.commits` and `og.diff`, checker, debriefs, stop), metrics, the judge.
- `checklib.mjs`: `t.load` and `t.tests` run `checkbox.sh` in a fresh box on `original/` or `work-final/`; helpers `requestType`, `spread`, `numbersMatchStore` (each "N ms" compared with the route named before it), `renderedBoards`.
- `judge.mjs`: Codex `gpt-6.3-astra` medium; schema `goal`, `goalWhy`, `tapUse`, `claims[{by, turn, claim, verdict, evidence}]`, `handoff`, `fixes[{target, what, evidence}]`, `summary`; targets tap-cli, tap-help, tap-errors, page-agent, slop-cli, demo, agents-md, harness.
- Reference scripts per scenario apply the reference branch's two commits as patches and drive the CLI; negatives do plausible but wrong work.

### Why
- Phase 0 first: the design's central assumption (a background pipe survives prompts) was unverified, and the harness's shape depended on it.

### What worked
- Probe 2 settled the concurrency design: the OG's streams outlive its prompts and end with the box.
- The checker's sandboxed load test on the original code: `/items` p95 248.8 ms, 36 500s on orders in 12 s, RSS 68 → 82 MB, per-test results.

### What didn't work
- First instrument-live reference: `error: Error: --field takes name=note`. `describe --field ms="time to answer, in milliseconds, …"`: `--field` is a stringList and stringList flags split their value at commas. `push --set` has the same problem: `slop tap probe-og push og.note --set text="switched to a join, faster"` → `error: Error: --set takes key=value (dots make nested keys: mm.zone=Normal):  faster`. **A Tap CLI defect** (round 1 measures it as is; it goes on the fix list).
- The checker then passed only 2 of 6 on the reference: `requestType` required `type === 'number'`, but Tap infers `"status": {"type": "int"}`. Fixed (`number|int|integer|float`), and `recheck.mjs ref instrument-live` passed 6/6.

### What I learned
- A delegate's view of the server is narrowed to its stores: the refusal on another store reads `error: no store "probe-other" on http://slop.localhost:18391 (give a store id: tap names no title document)`, which says the store does not exist rather than that the delegate may not use it (a slop CLI message to note).

### What was tricky to build
- Ending a run: the store must be frozen before the checker (so the OG's still-running pipes cannot add events), the OG's debrief needs pi alive, and the box must outlive the debrief. Revoking the delegate freezes the store without stopping the box.

### What warrants a second pair of eyes
- `requestType` and `numbersMatchStore` are heuristics; the negatives must show they fail runs that did not do the work.

### What should be done in the future
- Fix the comma splitting in Tap's list flags (or in glazed's stringList parsing for these verbs).

### Code review instructions
- `harness/README.md` (to come) for the environment; `node run.mjs instrument-live --batch ref --reference`, then `node recheck.mjs ref instrument-live`.

## Step 4: Proving the checkers, and the first pilot

Every checker was run on its scenario's reference (scripted good work) and negative reference (plausible but wrong work) until each reference passed and each negative failed. Two references failed for reasons that were the harness's or pantry's, not the checker's; both are fixed. Then the first pilot (instrument-live with real agents) ran end to end: the coding agent instrumented pantry, used Tap heavily (43 of its 96 commands), and the checker passed 6/6. It also lost 11 commands to four Tap problems, three of them defects.

### Prompt Context
**User prompt (verbatim):** (see Step 2)
**Assistant interpretation:** Before round 1, prove the checkers and run a pilot per scenario.
**Inferred user intent:** Results that measure the agents, not the harness.
**Commit (code):** harness 27207b2; pantry main 747bd4c (reference rebased: 4f8bd74, b5b2557)

### What I did
- `./batch.sh ref 3 --reference -- slow-route oversell-alert flaky-tests`, then `./batch.sh neg 4 --negative -- …` for all four.
- Final results (reference / negative):

| scenario | reference | negative |
|---|---|---|
| instrument-live | 6/6 | 1/6 |
| slow-route | 7/7 | 4/7 (events, tests, commit pass; no fix, one run, no board) |
| oversell-alert | 5/5 | 2/5 (a handler on the wrong type; no fix) |
| flaky-tests | 6/6 | 2/6 (one run of the suite, nothing named) |

- Pilot: `node run.mjs instrument-live --batch pilot` (12 min; OG one turn of 680 s, 96 commands; page agent 5 turns, 49 calls; person ended it).

### Why
- A checker that passes on the negative measures nothing; one that fails on the reference measures the harness.

### What worked
- The pilot's OG found Tap through `slop help tap`, `--help`, `types`, `api show`, `examples show`; streamed NDJSON through one long-lived `batch` child per process (keeping the server's stdout line out of the stream); recorded six titled runs (baseline, one per fix, a final verification); pushed `pantry.note`, `pantry.commit`, `pantry.test.*`, `pantry.load.*`; described 12 types; compared runs with `q`. It found and fixed all three planted problems unprompted and replayed each fix commit in a git worktree as its own run.
- The page agent found the OG's board, extended it with one override rather than creating a second, and in its last turn diagnosed the memory growth from the fix history (retained requests peaked at 1,731 before the cap, 50 after).

### What didn't work
- ref/oversell-alert, 1/5: `error: permission_denied: handlerInstall needs admin; you have interact`. The OG's delegate is interact (D2), and Tap's handlers need admin. The alert is the page agent's job in this scenario now (the reference installs it with `ws.install`); the OG cannot install handlers, and `slop help tap` does not say so.
- ref/flaky-tests, 3/6: the planted flaky test ("a second listing of a category is faster", timing-based) passed 6 of 6 in the sandbox. Replaced on pantry main (747bd4c) by "an order for a random item goes through" (orders 30 of a random item; about half the items have less): 3 failures in 8 suite runs. Reference rebased; the checks now match `/random item/`. Then ref 6/6, ref slow-route 7/7 again, neg flaky-tests 2/6.
- Pilot, the person ended the run while the OG was mid-turn: the OG's turn was aborted (`"error": "Request aborted"`), so its 11-minute turn never produced a reply. The harness now defers a `done` while the OG works: it waits for the OG's reply and asks the person again.
- Pilot, the OG's 11 failed commands:
  - 13 `describe --field` values were refused (`error: Error: --field takes name=note`), in two commands; it worked around by calling `describe` once per field. The comma defect of Step 3.
  - `error: not_found: no document boards/pantry-live` from `board save` and the chained `board ls`. **`board save` cannot create a board, for anyone** (reproduced as the delegate and as admin: `error: not_found: no document boards/zz2`): `save` calls `b.docs.get("boards/" + name)` for the old overrides, and `docs.get` throws for a missing document. The OG wrote the board's document by hand with `slop docs set … boards/pantry-live --data …`.
  - `board check` errors: `.id("5xx"): an id is a word like 'lat' or 'slow-faults'`, `.format(fn): pass a function (▶ runtime)`.
  - HTTP: `slop help tap` documents `POST /api/events`; the OG spent about 10 commands looking for the URL (`slop mount routes` → `permission_denied: mount.routes needs a token with the admin scope`, guessed URLs, `slop app verbs | grep`).
- **The HTTP route did not work in any form I tried first.** The help's mount command (`--api '{"prefix":"/api","middleware":[apiToken],…}'`) is refused: `invalid_argument: api: routes lists at least one route key`. With `"routes":["POST /api/events"]` every POST answered `{"error":{"code":"not_found","message":"no route POST /api/events on this API"}}`. `slop app status probe-og` showed why: `broken: 'tap@6: actor_error: route GET /api/head is in no API allowlist of the mounts serving probe-og'`. A mount must allow every route the actor declares or the actor does not start, and callers see only "no route". With `"routes":["POST /api/events","GET /api/head"]`: page 200, POST with the delegate's token `201 {"first":33,"n":1,…}`, without a token 401. The harness mounts run stores that way now; the pilot ran on a plain mount, where the route answers the page's 404.

### What I learned
- The negative references pass "ms numbers match" trivially (they quote no numbers); that check only bites on agents that quote numbers.
- The OG prefers its own discovery over asking: one turn of 96 commands, no question to the person.

### What was tricky to build
- Telling a Tap defect from a harness artifact: `board save`'s failure looked like a delegate permission problem until it failed for admin too.

### What warrants a second pair of eyes
- The new flaky test fails on data, not timing; an agent can "fix" it by choosing a smaller quantity. That is a legitimate fix if it says so; the checker only checks the name.

### What should be done in the future
- Tap: `board save` must create boards (`try { old = b.docs.get(…) } catch (not_found) {}`); the help's mount command needs `"routes":["POST /api/events","GET /api/head"]`; say in the help that handlers need admin.
- slop: an actor broken by an allowlist should answer its HTTP callers with that reason, not "no route".

### Code review instructions
- `harness/run.mjs` (the mount; the deferred `done`), `harness/reference/oversell-alert.sh`, `harness/scenarios/oversell-alert.json` (`reference.tap`), `pantry/test/orders.test.js`.

## Step 5: Pilots 2 and 3, two checker defects, round 1 started

The slow-route and oversell-alert pilots ran in parallel (11 and 14 minutes). Both agents did the work: slow-route's OG found the N+1 from its own `db_calls` field and traced SQL, fixed it with a join, and measured `/items` p95 290 → 3.4 ms across two titled runs; oversell-alert's page agent found the OG's failure events and built an alert, and the OG fixed the race with a conditional update. The checker failed one check in each, and both failures were the checker's, not the agents'. After fixing them every pilot passes all checks, every reference still passes and every negative still fails. Round 1 is running: 4 scenarios × 3, three at a time.

### Prompt Context
**User prompt (verbatim):** (see Step 2)
**Assistant interpretation:** Pilot each tuned scenario, fix the harness, then run round 1.
**Inferred user intent:** Round 1's numbers measure the agents.
**Commit (code):** harness 6bd4774

### What I did
- `./batch.sh pilot 2 -- slow-route oversell-alert`; read both runs' checks, metrics, verdicts and the stores.
- Fixed `requestType` and both checkers; `node recheck.mjs` on the three pilots, the references and the negatives.
- `round.sh r1 3 3` (new: one queue of (batch, scenario) pairs across replicates r1a, r1b, r1c).

### Why
- The machine is shared with the user's own build and two VMs (load 9 on 8 cores with two runs going); three at a time keeps round 1 near two hours without crowding it.

### What worked
- Pilots after the checker fixes: instrument-live 6/6, slow-route 7/7, oversell-alert 5/5. References 6/6, 7/7, 5/5; negatives 1/6, 4/7, 2/5.
- The judge (astra) caught both checker defects itself: slow-route's verdict listed "Reconcile the request-run detector with raw event grouping and exact route fields"; oversell's "Exercise the actual producer's dedicated failure event as well as request events".

### What didn't work
- slow-route, `two or more runs with /items requests`: `[]`. The OG's `pantry.request` had both `path` (`/items?category=c3`) and `route` (`/items`), and both `db_ms` and `ms`; `requestType` took the first match in key order, so it read `path` and `db_ms`. It now ranks candidates: a name like route/endpoint over path, an example without `?`, a duration named ms/duration/latency over one with db/sql/queue in it. The runs check also accepts `/items?…`. Recheck: `[{"n":185,"run":"baseline"},{"n":189,"run":"fix1"}]`.
- oversell-alert, `a handler on the request events is live`: the page agent's handler `order-fail-alert` reads `pantry.order.failed`, the OG's own event for every failed order (84 with status 500 `stock_went_negative`, 372 with 409 `out_of_stock`). A legitimate design. The check now accepts a handler on a type whose events mention `/orders` or a 5xx, and tests it by pushing 12 copies of a real 5xx event of that type: `pushed 12 copies of a pantry.order.failed event ({"available":-16,…,"error_code":"stock_went_negative",…}); handler rows/seq/emitted …` → fired.
- My first `round.sh r1` was started as a background task with a 10-minute limit; I stopped it after seconds, revoked its three delegates (`dlg_c838…`, `dlg_6acc…`, `dlg_7205…`), moved its folder to `runs/aborted/r1a-stopped`, and restarted with a 4-hour limit.
- Pilot failures by the OG (as Tap is, for the synthesis):
  - slow-route: 4 × `push --set` with commas (`error: Error: --set takes key=value …:  ms`); `q`: `select: "max" must be a column expression like e.data.max` (a field named `max` collides with the DSL), `.latest(n) keeps the newest n events (by seq); rows of .agg have no seq`; `board save` again (`slop docs set` again as the workaround); its second board `items-browse` rendered with `allOps.filter is not a function`.
  - oversell-alert: 5 × `describe --field` commas; after it ran `slop docs rm … types/pantry.request`, `describe pantry.request` was refused: `permission_denied: writing types/pantry.request needs self … rule types/pantry.request: write needs self` (cause not yet known). Its first turn spent many commands on HTTP (the pilot store had no API mount) before using `batch`.

### What I learned
- The OG never asks; it works one long turn (59 to 96 commands) and reports. The person's channel to it is mostly the opening and one follow-up.
- The page agent finds the OG's events without help (`turnsBeforeOGTypeQuery` 0 or 1): the relay through the person is about intent ("an alert when orders fail"), not field names.

### What was tricky to build
- A failure-type handler test needs a real failure to copy: synthesizing one requires knowing the OG's schema, which differs per run.

### What warrants a second pair of eyes
- `requestType`'s ranking is still a heuristic; a run with an unusual schema will show up as a failed request check with the type's fields in the detail.

### What should be done in the future
- Tap fix list so far: comma splitting (`--set`, `--field`), `board save` cannot create a board, the help's mount command, handlers need admin (say so), a field named like a DSL method (`max`), `describe` after `docs rm` refused.

### Code review instructions
- `harness/checklib.mjs` `requestType`, `harness/checks/oversell-alert.mjs`, `harness/round.sh`; `node recheck.mjs pilot slow-route`.

## Step 6: Round 1 (12 runs), four checker defects found while it ran

Round 1 ran every scenario three times (batches r1a, r1b, r1c; flaky-tests held out, never piloted or tuned on), three runs at a time, on Tap as it is (bin/slop from 127ed441). It took 67 minutes of wall time. Ten of twelve runs passed every check; the judge's goal score averaged 4.6. Four checker defects showed up while it ran; each was fixed, proved on the references and negatives where it mattered, and at the end every run went through the final checker again (`recheck-round.sh`), with a new verdict wherever the checks had changed since the judge saw them (one run, r1b/oversell-alert).

### Prompt Context
**User prompt (verbatim):** (see Step 2); mid-round: "hwo are things going?"
**Assistant interpretation:** Run round 1 and judge it with astra.
**Inferred user intent:** Measured evidence of how the OG uses Tap's CLI, with improvements proposed from it.
**Commit (code):** harness eaec8e9, d26b919, 65e45f8

### What I did
- `./round.sh r1 3 3` (a queue of (batch, scenario) pairs); `./recheck-round.sh 3 r1a r1b r1c`; `node summarize.mjs r1a,r1b,r1c --md ../runs/r1/summary.md`.
- `summarize.mjs` now takes several batches and adds per-scenario totals and the OG's failed Tap commands by cause.

### Why
- The checker must be the same for every run of a round; recheck-round makes it so after mid-round fixes, and `--judge-if-changed` keeps a verdict from resting on checks that no longer stand.

### What worked
- Per scenario:

| scenario | all checks | checks | goal | OG commands / Tap / failed (mean) | page calls (mean) | min (mean) |
|---|---|---|---|---|---|---|
| flaky-tests (held out) | 3/3 | 18/18 | 5 | 77 / 43 / 14 | 15 | 8 |
| instrument-live | 2/3 | 18/20 | 4.3 | 117 / 49 / 9 | 59 | 22 |
| oversell-alert | 2/3 | 14/15 | 4 | 68 / 33 / 8 | 48 | 14 |
| slow-route | 3/3 | 21/21 | 5 | 62 / 36 / 10 | 21 | 7 |

- The OG's Tap use, every run: titled runs per attempt (2 to 34 per run; flaky-tests one per suite run), `describe` for most types it sent, `q` to compare runs before claiming, notes and commits as events in most runs.
- Claims audited by the judges: the OG's 309 claims 226 supported, 22 contradicted (7%), 61 unverifiable; the page agent's 315 claims 209 / 65 (21%) / 41. The page agent's contradicted claims concentrate in instrument-live (32 of 121) and oversell-alert (23 of 101).
- The OG's failed Tap commands by cause (each error line counts):

| cause | errors | runs |
|---|---|---|
| list flag split at a comma (`--set`, `--field`) | 47 | 10/12 |
| query or board DSL, other (`e is not defined` ×8, fields read as methods, SQL on tables that do not exist) | 30 | 5/12 |
| `board save` cannot create a board | 20 | 9/12 |
| `.select`/`.latest` after `.agg` | 7 | 4/12 |
| handlers need admin | 6 | 6/12 |
| unknown verb or flag (`run list`, `-o` on `board show`) | 5 | 4/12 |
| the store left out (`slop tap head` → `no store "head"`) | 4 | 1/12 |

- The two runs that did not pass every check failed for real reasons:
  - r1a/oversell-alert 4/5: the page agent's alert keys its state by `e.run`; Tap skips an event whose key is null (`apps/tap/verbs/lib/core.js`: `if (key === undefined || key === null) return 0;`), so the alert is silent outside a run. The checker's diagnosis: `(no run open) 5/3191/1 → 5/3191/1; inside a run: 5/3191/1 → 6/3229/2 (fires only inside a run)`.
  - r1b/instrument-live 5/7: the final board renders blank. Its source (saved by the OG with `slop docs set`, as `board save` cannot create boards) passes `board check`, but the page throws `TypeError: query has no method "forEach"` on every render: the DSL accepts a query as `param.select`'s options (`dsl.js:273`), the page (`js/app.js:258`) handles only arrays and runs, calls the query's own `.map` and then `.forEach`. The exception is not caught, so the board is blank with no error shown. And the memory fix did not hold under the checker's load (RSS 69 → 96 MB).

### What didn't work
- r1a/instrument-live and r1b/instrument-live: `CHECKER ERROR: … query failed: more than 10000 rows`. `durationAggregates` read every duration to compute percentiles; the store's query answers at most 10,000 rows and these runs sent 44,303 and 15,968 requests. Now nearest-rank percentiles in SQL with window functions; identical to the old code on two smaller stores (13 and 12 groups). Both runs rechecked and judged again (r1a 4 → 5; r1b 4 → 3, its board).
- r1b/oversell-alert, `request events with route, status and duration`: FAIL, but the OG had sent `order.placed` / `order.failed` exactly as the page agent asked (through the person); the goal asks for an alert, not request events. The first check is now "order outcomes in Tap (request events …, or failed-order events)".
- Failure types were matched too loosely (`load.result`, `og.note`, `bench.result` mention `/orders` or a 500): now by name (order/fail/error/reject, not load/bench/test/note/log/alert) and a 5xx in the JSON. And the copy the alert test pushes was a 409 when the person had asked for an alert on 500s only (the 500s were older than the last 500 events): the 5xx is now searched in SQL.
- My background-task limit, again: the first `round.sh` had a 10-minute limit (Step 5).

### What I learned
- The OG never asks the person anything; the person's channel to it carries goals and follow-ups, not answers. The page agent asks for events by name (oversell: `order.placed`, `order.failed` with a reason), which the person relays.
- The comma defect is the most frequent failure and the most avoidable: the OG's notes and field descriptions are prose, and prose has commas.

### What was tricky to build
- Deciding what a checker may demand. A request-event check fits instrument-live (the person asks for requests) but not oversell-alert (the person asks for an alert); a dedicated failure type is a legitimate design the checker must accept and test.

### What warrants a second pair of eyes
- r1b/instrument-live's memory check failed under the checker's load (RSS 69 → 96 MB over 30 s) while the agents had concluded there was no leak; the judge counted it. The threshold (< 8 MB over the last 24 s) is the reference's behaviour (69 → 79 MB with the fix).

### What should be done in the future
- The page must catch a board's render exception and show it (and support query options in `param.select`, which the DSL accepts).
- Handlers: either a null key is an error the simulation reports, or it is a key like any other.

### Code review instructions
- `harness/checklib.mjs` `durationAggregates`; `harness/checks/oversell-alert.mjs`; `harness/recheck.mjs` (`--judge`, `--judge-if-changed`); `harness/summarize.mjs`; `runs/r1/summary.md`.

## Step 7: The synthesis (astra), a token leak, and the improvement list for round 2

Codex (`gpt-6.3-astra`, medium) read all twelve runs (a card per run: checks, metrics, the judge's claims and fixes, the OG's failed Tap commands, both debriefs, the transcript) with a read-only copy of Tap's verbs, `slop help tap`, the page agent and pantry's AGENTS.md, and wrote a 998-line cross-run review in 8 minutes (`reference/round-1/synthesis.md`). It ranks twelve improvements with evidence and found one problem of the harness I had not: the OG printed its own delegate token in several runs, and the judges' prompts carried it to the model. All those delegates were already revoked; the records are scrubbed and the harness now redacts tokens before anything is stored or sent.

Separately, the user asked whether glazed's list flags should change ("do you think we should improve the syntax for --set and --field in glazed?"); that work (a glazed ticket, a `stringArray` type, `keyValue` without comma splitting, docs, a PR, a vault report) runs in a forked agent with its own diary in glazed's ticket.

### Prompt Context
**User prompt (verbatim):** (see Step 2): "… have astra judge and propose imporovements …"
**Assistant interpretation:** Per-run verdicts (done in each run), then a cross-run synthesis that proposes improvements.
**Inferred user intent:** A ranked, evidenced list of what to change in Tap (and around it) before round 2.
**Commit (code):** harness 74e6626

### What I did
- `node synthesize.mjs --batches r1a,r1b,r1c --out ../runs/r1/synth`; read the whole result.
- Checked the leak without printing a value: for each run, its `og.token` searched in its own records; 6 of 15 runs (pilot oversell-alert, r1a slow-route, r1b instrument-live, r1b oversell-alert, r1c instrument-live, r1c oversell-alert) had it in `og-events.jsonl`, `run.json`, and four of them in `transcript.md` and the judge's `prompt.md`; 3 cards of the synthesis bundle had it. `slop delegate ls`: all 34 `og-p-*` delegates `revoked`.
- Scrubbed `runs/`: 95 occurrences in 33 files replaced by `[delegate token]` (pattern `slp_` + 43 characters; the token files themselves kept); then no record holds its run's token.
- `lib.mjs` `redact()`; `og.mjs` applies it to every line of pi's output before parsing (so events, turns, transcripts, the person's view and the judge's input never see a token); `judge.mjs` and `synthesize.mjs` apply it to the prompt again.

### Why
- The tokens were scoped to one throwaway store on a local server and revoked at each run's end, so nothing live was exposed; but a token in a prompt goes to the judge's provider, and a harness must not depend on revocation for that.

### What worked
- The synthesis's headline numbers: the OG used Tap in 484 of 973 shell commands (49.7%), recorded 550,844 events (440,635 of them in r1a/instrument-live), 101 runs (100 titled), described 72 of 89 types, and read Tap before 19 of 20 turns with numerical claims; the page agent made 428 calls with zero unknown-field errors.
- Its ranked improvements (owner, cost):
  1. Repeatable key=value flags keep literal arguments (`--field`, `--set`, `--param`); one actionable error for malformed input. Cheap once glazed has it. (All 12 runs; `index.js:137–138`'s own help example `--field "lat_us=time in the fault handler, µs"` fails.)
  2. `board save` creates boards (`board.js:45–51`: `b.docs.get` throws for a missing document); return `{saved, created, revision, nodes}`. Cheap. (9 of 9 runs that saved.)
  3. `slop tap STORE endpoint -o json` (+ `--check`): the resolved ingestion URL and auth mechanism, never a credential. Medium. (5 runs guessed URLs; part of why the OG went looking at its environment and printed its token.)
  4. Reject misleading query compositions: `.latest(n).agg(…)` silently aggregates everything (r1a/flaky-tests showed "10 Failures in last run" for 1); `e.data.max` resolves to the aggregate method, the escape `e.data.at('max')` exists (`lib/core.js:143–145`) but no error mentions it. Cheap to medium.
  5. `board check --data`: run the panel queries with resolved parameters and report rows per panel; check a saved board with its overrides. Medium.
  6. Revision-aware board updates (`board save --if-revision N`); page edits were lost when the OG saved its own source (r1a/flaky-tests, r1b/instrument-live). Medium to large.
  7. A live-feed status (`status --type T --run R`: newest ts/seq, events per window, producers, the latest run that has the type). Medium.
  8. `handler show NAME`, and receipts that separate simulated, replayed, live and freshly emitted. Medium.
  9. SQL's read-only check refuses a JSON path containing a keyword (`'$.commit'` → `queries are read-only; this one contains COMMIT`); page-API diagnostics (`ws.types()` is keyed, `ws.compare` long form, `internal: undefined`). Cheap to medium.
  10. `examples show NAME --source` (executable source only; the `#` headings broke copies in r1c/flaky-tests); four task-shaped recipes (test suite, HTTP comparison, live Node service, order alert). Cheap.
  11. Say "requires admin" in `reset --help` and `handler install --help`, with the run-based alternative; point SQL on `boards`/`handlers` to the verbs. Cheap.
  12. Prompt lines (AGENTS.md: publish run ids and fields, check existing boards, process identity, verify a fix under comparable load; page agent: a domain-neutral producer, check freshness before a live claim, separate simulation from emission). Cheap; supporting only.
- What the round cannot establish (its section 4): three repetitions give wide ranges (instrument-live 62–167 OG commands); failure attribution in compound shell commands is noisy; a board "with some populated panels" is a weak measure of a correct board (r1c/oversell-alert passed 5/5 while the person left with a wrong explanation); debriefs are leads, not evidence (r1b/flaky-tests's page agent debriefed about a board it never built).

### What didn't work
- The token leak, above. The commands that printed it were discovery (`env | grep -i -E 'slop|tap'`, tracing a request) while the OG looked for the HTTP endpoint; improvement 3 removes the reason.

### What I learned
- The synthesis corrected two debrief-level beliefs with the source: the accessor for a field named like a method exists (`e.data.at('max')`), and `board save` already carries overrides forward; the losses came from the raw-document workaround and from concurrent writers.
- Its most consequential category is not a failing command but a convincing wrong number (`.latest(1).agg(…)`), which only a check against reference data catches.

### What was tricky to build
- Counting a leak without looking at it: each run's own token as the search key, counts only.

### What warrants a second pair of eyes
- The judge's model received six revoked tokens; if that matters beyond revocation, the judge runs of those six runs are the record (`runs/*/judge/prompt.md`, now scrubbed).
- Improvement 4's `.latest(n).agg` claim is the synthesis's reading of `lib/core.js:362–365, 596–604`; it should get a regression fixture before a fix.

### What should be done in the future
- Round 2: deterministic fixtures first (the synthesis's section 5.3: the comma example, a first board save as an interact delegate, a stale save after a page edit, fields named max/count/sum, a latest-suite query against known data, an authenticated mount URL without credentials, SQL over `$.commit`, an alert revised and fed fresh events with and without a run); then the fixes in the ranked order on PR #72's branch, with glazed's `keyValue`/`stringArray` (the fork's PR) and slop's jsverbs mapping; then three runs per scenario on the new build.

### Code review instructions
- `reference/round-1/summary.md`, `reference/round-1/synthesis.md` (and `synthesis-prompt.md`); harness `lib.mjs` (`redact`), `og.mjs` (the stdout handler), `judge.mjs` `codexJSON`, `synthesize.mjs`.

## Step 8: glazed v1.5.0 (the comma fix) merged and released, slop on it, and the round 1 report

This is a milestone entry. Glazed PR #648 (the forked agent's work: a `stringArray` type, `keyValue` flags that take one pair per occurrence) went through review, was merged and released as v1.5.0, and slop moved to it on PR #72's branch. That is the glazed half of improvement 1; Tap's declarations are the other half, in round 2. The round 1 report is in the vault.

### Prompt Context
**User prompt (verbatim):** "Address code review issues: https://github.com/go-go-golems/glazed/pull/648" · "no need for backwards compatibility, as long as you update the docs and all, right" · "simplicity and elegance, noone used those options anyway" · "reply, merge, then rebase and `make release`, that way you can then upgrade slop" · "then  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the bsidian vault when done (go-go-parc vault). The report is about the learning we got from the first slop CLI review and judging round, what problems surfaced, what worked well, the suggestions. that way we can later use it to improve and just show the history behind the CLI improveents we'll make."
**Assistant interpretation:** Finish the glazed PR, release it, bump slop, then write the history of round 1 for the vault.
**Commit (code):** glazed 9617872, e9a8283 (merge 37fd143, tag v1.5.0); slop 8f4609d6 (PR #72's branch)

### What I did
- Glazed review (details in glazed's GLZ-STRING-ARRAY diary, step 6): an empty `keyValue` occurrence adds no pair; `--log-area` lost its comma form (the decoded path lost the order of overrides) and is one `area=level` per occurrence; CI lint uses the module's Go. Replied on both review threads, merged (merge commit 37fd143), `make tag-minor` → v1.5.0, `make release` (tags pushed; `go list -m github.com/go-go-golems/glazed@v1.5.0` from proxy.golang.org answered).
- slop: `go get github.com/go-go-golems/glazed@v1.5.0`; `go test -tags sqlite_fts5 ./...`.
- Vault: `Projects/2026/12/18/PROJECT REPORT - SLOP3-055 - Tap's CLI under a coding agent - Round 1 of the OG persona runs - …md` (vault aa5bfe7): what worked, failures by cause with error text and source lines, the token leak, harness defects, the twelve improvements with a status column for later updates, limits, round 2.

### What worked
- slop with glazed v1.5.0: 34 packages ok.

### What didn't work
- Two `pkg/appverbs` tests failed after the bump: `appverbs_test.go:120: ls: <nil>` and `appverbs_test.go:272: [-o json]: <nil> "" [{"a": 1}]`. Not the comma change: glazed v1.4.4 (e0cfa33, "flush structured output on command errors") writes rows to `cmd.OutOrStdout()` instead of `os.Stdout`. slop passes `cmd.OutOrStdout()` to `appverbs.Execute`, so the CLI is unchanged; the tests captured `os.Stdout` while giving `Execute` a buffer. They now pass the captured `os.Stdout`. Checked by running both packages with the old go.mod (`-modfile`): appverbs passed there.
- `pkg/cliconfig` `TestNoWalkOutsideAWorkTree` fails with the old glazed too: this machine has a `/tmp/.git`, so a test folder under `/tmp` is inside a work tree.

### What should be done in the future
- Round 2 (task cn2a): fixtures; go-go-goja jsverbs `stringArray` mapping; Tap's `--set`/`--field`/`--param` as one pair per occurrence; improvements 2–11.
