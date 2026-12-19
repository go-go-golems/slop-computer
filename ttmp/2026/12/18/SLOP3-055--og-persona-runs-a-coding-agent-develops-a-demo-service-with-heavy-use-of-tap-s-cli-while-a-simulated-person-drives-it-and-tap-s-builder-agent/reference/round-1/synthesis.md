# Tap round 1 — Cross-run review

## Executive summary

The OG adopted Tap readily. It used Tap in **484 of 973 shell commands (49.7%)**, recorded 550,844 events across the stores, and consulted Tap before 19 of 20 measured turns containing numerical claims. The page agent made 428 tool calls and encountered zero unknown-field errors according to the harness.

The biggest problems were at three boundaries:

1. **Writing to Tap.** Quoted field descriptions containing commas failed, and every run that attempted to save a new board encountered a missing-document error.
2. **Building on shared data.** The agents could query the same events, but independently editing boards lost work. Query expressions also had several traps that produced plausible but incorrect results.
3. **Establishing that something actually works.** A valid board definition could display incorrect statistics. A successful handler installation could leave the final alert ineffective. A memory chart could support several incompatible explanations.

I would fix argument parsing and first-time board creation before investing in new examples or longer prompts. Then I would add effective-board validation, revision-aware editing, and better query diagnostics.

Across the round, **71 of 74 checks passed**. Nine runs received a goal score of 5, one received 4, and two received 3. Those results understate the cost of reaching a working solution and overstate how reliably the agents explained it.

---

## 1. What the OG actually did

### 1.1 Command budget

| Scenario | OG commands | Failed commands | Tap commands | Help reads | Page calls |
|---|---:|---:|---:|---:|---:|
| Flaky tests | 232 | 42 | 129 | 36 | 44 |
| Instrument live | 351 | 26 | 148 | 51 | 177 |
| Oversell alert | 205 | 23 | 98 | 30 | 143 |
| Slow route | 185 | 30 | 109 | 39 | 64 |
| **Total** | **973** | **121** | **484** | **156** | **428** |

There were 25 OG turns and 35 page-agent turns. The page agent recorded 57 tool errors, submitted 39 plans, and had 30 applied.

**Counting convention.** The cards distinguish shell commands from individual Tap verb mentions. A shell command can contain several invocations, loops, pipelines, and conditional chains. The cards report 1,004 verb mentions across the 484 Tap commands. The following counts use those recorded mentions, including help and unsuccessful attempts. They are not counts of successful RPCs.

### 1.2 Verb usage

| Verb or family | Mentions | Runs using it |
|---|---:|---:|
| `q` | 160 | 11 |
| `describe` | 137 | 12 |
| `push` | 88 | 11 |
| `run start` | 62 | 12 |
| `board ls` | 50 | 11 |
| `board save` | 48 | 9 |
| `board check` | 47 | 9 |
| `run end` | 47 | 12 |
| `sql` | 42 | 3 |
| `types` | 33 | 12 |
| `runs` | 31 | 12 |
| `examples show` | 31 | 9 |
| `api show` | 31 | 6 |
| `board show` | 30 | 10 |
| `batch` | 20 | 9 |
| `head` | 20 | 11 |
| `peek` | 19 | 7 |
| `api search` | 11 | 5 |
| `run ls` | 10 | 4 |
| `examples ls` | 10 | 9 |
| `reset` | 9 | 5 |
| `fields` | 8 | 4 |
| `examples install` | 7 | 4 |
| `board rm` | 5 | 4 |
| `handler rows` | 5 | 3 |
| `handler install` | 3 | 2 |
| `handler ls` | 3 | 2 |
| `board set` | 1 | 1 |

The remaining mentions include parent commands and attempted verbs such as `run list`, `docs`, `store`, `bind`, and `evaluate`.

### 1.3 Where the command budget went

**Board work was the largest identifiable family.** The six board subcommands account for 181 mentions. Adding the 11 bare `board` mentions gives 192. The distribution is especially revealing:

| Scenario | Board subcommand mentions |
|---|---:|
| Flaky tests | 67 |
| Instrument live | 57 |
| Slow route | 53 |
| Oversell alert | 4 |

The simulated person handed much of the alert work to the page agent. In the other scenarios the OG frequently took responsibility for building the dashboard itself.

**Reading and analyzing measurements was the other major expense.** `q` and `sql` together account for 202 mentions. SQL usage was highly concentrated. `r1b-instrument-live` alone contributed 31 of the 42 SQL mentions.

**Documenting telemetry was a substantial activity.** `describe` was the second-most-mentioned individual verb. Some of that expense is legitimate schema documentation, and some is repeated troubleshooting.

**Discovery was expensive.** The cards record 156 help reads, including 22 after failures. The OG also used both example discovery and the API reference. Its problems cannot generally be explained by an unwillingness to read help.

### 1.4 Ingestion and handoff

The OG used Tap for four distinct purposes:

- Recording repeated test and benchmark measurements, usually through collectors and `batch`.
- Streaming service telemetry through HTTP.
- Writing human-readable steps, decisions, fixes, and commit information with `push`.
- Querying recorded measurements to support answers and construct boards.

The store metrics show:

| Measure | Total |
|---|---:|
| Events | 550,844 |
| Recorded runs | 101 |
| Runs with titles | 100 |
| Event types, summed across stores | 89 |
| Described types | 72 |
| Recorded journal entries | 53 |
| Claim turns with a Tap read | 19 / 20 |
| Boards | 16 |
| Measured relays through the person | 26 |

The event total includes checker traffic and handler-generated events. It is also dominated by `r1a-instrument-live`, which alone recorded 440,635 events with source `http`.

The project instructions in `src/pantry-AGENTS.md:19–23` appear to have established useful habits. Run naming, recording events, and checking measurements were remarkably consistent.

The page agent could usually build on the resulting schema. The harness recorded **zero unknown-field errors across all twelve stores**. That is a useful result, although the metric misses several other kinds of query failure.

### 1.5 What the OG never or barely used

There were no recorded uses of:

- `tail`, despite its support for incremental reads with `--after` (`index.js:100–111`).
- `handler rebuild`, `handler resume`, or `handler rm` (`handler.js:31–38`).
- Any `demo` subcommand.
- A sustained workflow based on editing individual board settings. `board set` appeared only once.

The OG frequently queried the entire measurement or selected runs again. It rarely used Tap as an incremental event reader.

Handler operations were largely a page-agent responsibility. The absence of OG handler management is partly explained by permissions and task delegation. Demo usage would also have been inappropriate for most of these tasks.

---

## 2. Recurring problems and their causes

Source references below are relative to `src/apps-tap-verbs/` unless otherwise indicated. `OG1` means OG turn 1, `Tap2` means page-agent turn 2, and bracketed numbers identify shell commands. Quoted excerpts preserve the recorded wording.

The failed-command sections contain 92 shell entries. Seventeen contain the missing-board message, seventeen contain `--field takes`, and four contain `--set takes`. These are counts of entries displaying those messages, with truncation and compound commands affecting attribution.

### 2.1 Quoted commas break ordinary field descriptions and notes

**Reach:** All twelve cards report the problem in some form. Eleven have direct failure or failed-command evidence. `r1a-instrument-live` reports it in the OG debrief.

| Runs | Evidence |
|---|---|
| r1a-flaky-tests | OG1 [22–29], including isolated delimiter experiments |
| r1a-instrument-live | OG debrief |
| r1a-oversell-alert | OG1, two failed baseline-burst notes before [54] |
| r1a-slow-route | OG1 [22–26, 50] |
| r1b-flaky-tests | OG1 [22–24] |
| r1b-instrument-live | OG1, failed description and commit-note batches |
| r1b-oversell-alert | OG1 [60–61] |
| r1b-slow-route | OG1 [24–30] |
| r1c-flaky-tests | OG1 [27–33] |
| r1c-instrument-live | OG1 [30–31] |
| r1c-oversell-alert | OG1 [31–34] |
| r1c-slow-route | OG1 [40] and subsequent retries |

The cleanest reproduction is `r1c-flaky-tests`, OG1 [30]:

```sh
cd ~/work && S=p-r1c-flaky-tests-lfie && slop tap $S describe test.result --summary "test" --field "file=the test file" 2>&1; echo "---"; slop tap $S describe test.result --summary "test" --field "attempt=which execution of the whole suite, 1..N within the Tap run" 2>&1 | head -5
```

The failure was:

```text
error: Error: --field takes name=note
```

`r1a-flaky-tests` reduced the problem to `"error=x,y"`. `r1b-slow-route` independently tested `"op=all, get or run"`.

The equivalent `push` failure in `r1b-instrument-live` was:

```text
error: Error: --set takes key=value (dots make nested keys: mm.zone=Normal):  pantry-tests.
```

**Cause.** `index.js:49,146,198` declares `set`, `field`, and `param` as `stringList`. The JavaScript implementations in `index.js:13–23,139–142` already split each supplied element at its first equals sign. The evidence points to earlier comma splitting by the flag-binding layer. The implementation of that layer is outside the supplied source.

The documented example in `index.js:137–138` itself contains:

```text
--field "lat_us=time in the fault handler, µs"
```

That is particularly damaging. Following the example can reproduce the failure.

**Owner:** slop's flag binding, Tap CLI declarations, Tap errors and help.

---

### 2.2 Saving a new board fails after successful validation

**Reach:** All nine runs that used `board save`. Every non-oversell scenario encountered this problem.

| Run | Turn | Missing board or boards |
|---|---|---|
| r1a-flaky-tests | OG1, before [61–64] | `pantry-tests`, `mini-pantry` |
| r1a-instrument-live | OG1 | `pantry` |
| r1a-slow-route | OG1 [40–48] | `items-before-after`, `items-perf` |
| r1b-flaky-tests | OG1 [34–47] | `pantry-tests` |
| r1b-instrument-live | OG1 | `pantry-live` |
| r1b-slow-route | OG1 [44–55] | `pantry-items`, `tmp-board` |
| r1c-flaky-tests | OG1, before [55] | `test-health`, `zz` |
| r1c-instrument-live | OG1 [35–38] | `pantry-live` |
| r1c-slow-route | OG1, before [59–64] | `pantry-browse`, `try-board` |

For example, `r1b-flaky-tests`, OG1 [34]:

```sh
cd ~/work && slop tap p-r1b-flaky-tests-q2hr board save --code "$(cat tools/pantry-tests-board.js)" --group pantry --title "Pantry test suite: slow and flaky" && slop tap p-r1b-flaky-tests-q2hr board ls
```

```text
error: not_found: no document boards/pantry-tests
```

Agents retried with different titles, groups, board names and minimal definitions. They then explored document commands, created placeholder documents, wrote board documents directly, or used underlying actions.

**Cause.** `board.js:45–51` validates the source and then unconditionally executes:

```js
const old = b.docs.get("boards/" + board.name);
```

The subsequent write anticipates that `old` can be absent. The observed missing-document exception prevents execution from reaching it. `board check` succeeds because `board.js:36–41` does not perform this lookup.

The help at `board.js:53` describes saving a named board without specifying a separate creation step.

**Owner:** Tap CLI. The document API's missing-value semantics also deserve a slop regression test.

This is the clearest avoidable source of command expenditure in the round.

---

### 2.3 The two agents overwrite shared presentation work

**Runs:** `r1a-flaky-tests` OG2 and Tap2–3; `r1b-instrument-live` Tap4 and OG3 [19]. Related parallel-board work appeared in `r1a-instrument-live`, `r1b-slow-route`, `r1c-flaky-tests`, and `r1c-slow-route`.

In `r1a-flaky-tests`, after the page agent had corrected the ranking, the person returned with:

> That's not what I see: the panel on pantry-tests is still titled 'Slowest tests (average wall time over all runs)' and its first rows go 355 ms, then 45.2 ms, then 30.9 ms, then 52.5 ms — so it is not sorted by avg_ms highest first, and the report test

The card documents seven overrides before the OG's replacement and the renewed editing work in Tap3.

In `r1b-instrument-live`, the page agent had applied a board without a run filter. OG3 later saved its independently maintained source with:

```sh
board save --code "$(cat boards/pantry-live.js)"
```

**Cause.**

- `board.js:49–51` carries existing overrides forward, but it builds the incoming source without them and performs no revision check.
- `board.js:20–26` exposes source and override comments or built IR, without a revision-based editing protocol.
- `src/page-agent.js:299–306` permits replacement that drops overrides.
- `src/pantry-AGENTS.md:13–23` mentions the page assistant's ability to build boards without assigning ownership.

The distinction matters. The flaky-tests loss occurred through the raw document workaround. The supplied `board save` implementation already attempts to retain overrides. Simply adding that behavior again would leave the concurrency problem unresolved.

**Owner:** Tap CLI and board storage API, page agent, pantry instructions.

---

### 2.4 The ingestion endpoint is difficult to discover

**Runs:** `r1a-instrument-live` OG1 [7–14]; `r1a-oversell-alert` OG1 [14–23]; `r1b-instrument-live` OG1 [16–18, 29–35]; `r1b-oversell-alert` OG1 [16–35]; `r1c-oversell-alert` OG1 [6–14].

Recorded failures include:

```text
error: unknown command "get" for "slop mount"; did you mean "set"? (slop mount --help lists them)
```

```text
tap: events refused (404)
```

```text
404
```

`r1b-oversell-alert` is especially instructive. The OG successfully reached the mounted host during discovery, then configured the service to use a different endpoint and accumulated repeated 404s.

Part of this discovery involved inspecting credentials or configuration. Several cards identify credential values captured in transcripts.

**Cause.** `index.js:59–70` explains NDJSON and refers to the store's `/api/events` route. `src/slop-help-tap.md:47–55,75` demonstrates deployment and a generic mounted URL. `index.js:152–153` returns the current sequence and open run.

None of these resolves the correct mounted ingestion URL for an already authenticated store.

**Owner:** Tap CLI and help, slop mount discovery, harness redaction.

---

### 2.5 Recovery and discovery exceed the delegate's permissions

**Runs:** `r1a-oversell-alert` OG1; `r1b-oversell-alert` OG1 [10–21]; `r1b-slow-route` OG1 [34]; `r1c-instrument-live` OG1 [25]; `r1c-oversell-alert` OG1 [18]. Handler installation also affected `r1a-flaky-tests` OG1.

The recurring reset command was:

```sh
reset --confirm reset
```

The response was consistent:

```text
error: permission_denied: reset needs admin; you have interact
```

Other discovery attempts produced:

```text
error: permission_denied: handlerInstall needs admin; you have interact
```

```text
error: invalid_argument: query failed: no such table: boards
```

```text
error: invalid_argument: query failed: no such table: handlers
```

In `r1c-instrument-live`, the reset refusal interrupted an entire smoke-test chain.

**Cause.** `index.js:203–204` documents confirmation without identifying the admin requirement. `handler.js:15–29` similarly presents installation without the relevant role requirement. `index.js:158–167` lists the two exposed SQL tables, but command discovery does little to connect boards and handlers to their actual inspection verbs.

The refusal itself is functioning correctly. The OG needs a supported measurement-isolation workflow that works with its granted role.

**Owner:** Tap help, capability-aware CLI errors, pantry instructions.

---

### 2.6 JSON property names collide with DSL methods

**Runs:** `r1a-instrument-live` OG1; `r1b-instrument-live` Tap3; `r1c-instrument-live` OG1 [32–33]; `r1c-slow-route` OG1 [68–69] and Tap3.

Examples:

```text
error: TypeError: select: "max" must be a column expression like e.data.max
```

```text
error: TypeError: select: "worst" must be a column expression like e.data.worst
```

```text
error: e.data.max.max is not a function
```

```text
error: e.data.max.avg is not a function
```

Renaming the output alias from `max` to `worst` did not fix the input expression. One OG changed its emitted schema to `max_ms`.

**Cause.** The expression proxy in `lib/core.js:113–146` resolves known aggregate names before extending the JSON property path. Consequently `e.data.max` resolves to a method. The generic `select` diagnostic at `lib/core.js:332` suggests the very expression that failed.

There is already an escape hatch:

```js
e.data.at('max')
```

`lib/core.js:143–145` supports both `at` and `$`. It is inadequately exposed in the API reference and in the error path.

**Owner:** Tap DSL errors and API help. No new accessor is required.

---

### 2.7 Aggregates, row expressions, and post-processing are easy to confuse

**Runs:** `r1a-flaky-tests` OG1 [35–40] and Tap1; `r1b-oversell-alert` Tap2; `r1b-slow-route` Tap1–2; `r1c-flaky-tests` OG1 [64] and Tap1; `r1c-instrument-live` OG1 [41]; `r1c-slow-route` Tap2–3.

Observed messages include:

```text
error: Error: e is not defined
```

```text
error: x.countIf(...).mul is not a function
```

```text
error: TypeError: aggregate p needs a window (p, first, last)
```

```text
error: series(bucket, how): how is avg, count, sum, min or max; got "p95"
```

The expensive part is the interaction among individually reasonable operations. The OG wants to group tests, count failures, compute a rate, include p95, and filter or sort the result. Each step introduces a different expression context.

**Cause.**

- `lib/core.js:227–231` makes lambda-based `x.countIf` a deferred aggregate builder.
- `lib/core.js:332–377` differentiates selection, grouping, aggregation and `having`.
- `lib/core.js:552–557` restricts percentile queries to one aggregate per output value.
- `lib/help.js:75–85,113–117` explains much of this, but distributes the necessary information across several entries.
- `src/slop-help-tap.md:105–118` provides a compact query reference.

The primitives exist. The recurring operations need cohesive working examples and errors that explain which evaluation context is active.

**Owner:** Tap query API, errors and help.

---

### 2.8 A query can compile and display the wrong statistic

**Highest-cost example:** `r1a-flaky-tests`, OG1 and Tap1–3.

The initial board displayed:

```text
10 Failures in last run
```

After correction it displayed:

```text
1 Failures in last run
```

The page agent's experiment included:

```js
suites.latest(1).agg({v:e=>e.data.fail.sum()})
```

The aggregation read across the suites despite the apparent `latest(1)` restriction.

Related problems appeared in `r1c-instrument-live` Tap1–2, where the status categories and selected run needed verification, and `r1c-slow-route` Tap2–3, where the window control's actual effect was questioned.

**Cause.** `lib/core.js:362–365` rejects `.latest()` after grouping or aggregation. The reverse order can still construct a query whose aggregate compilation does not apply the latest-event restriction. The nonaggregate branch applies `s.latest` at `lib/core.js:596–604`.

`board.js:36–41` validates and prints IR. It does not execute the panel queries against resolved defaults. The existing page APIs provide a useful foundation for that validation through `src/page-agent.js:331–377,533–534`.

**Owner:** Tap query semantics, board validation, page agent.

This category is more consequential than a syntax failure because the person can receive a convincing incorrect answer.

---

### 2.9 Page workspace API shapes and examples cause repeated retries

| Problem | Runs and turns | Exact diagnostic |
|---|---|---|
| Treating types as an array | r1b-slow-route Tap1; r1c-instrument-live Tap1 | `error: ws.types(...).map is not a function` |
| Filtering the same object | r1c-instrument-live Tap1 | `error: ws.types(...).filter is not a function` |
| Long-form comparisons | r1a-slow-route Tap1; r1c-oversell-alert Tap3 | `error: ws.compare: baseline is one of db_calls, n, p95 (the numeric columns); for one row per run, give by and value` |
| Passing computed rows into a query widget | r1a-slow-route Tap1; r1a-oversell-alert Tap3; r1c-slow-route Tap3 | `error: ui.table(query): pass a query, tap.events(…)… or tap.derived(…); got object` |
| Binding a parameter without using it | r1a-instrument-live Tap1; r1a-oversell-alert Tap3–4 | `error: ws.rows(query, params): the query reads no param run` |
| Symbolic parameters outside their scope | r1a-slow-route Tap1; r1b-slow-route Tap2 | `error: p is not defined` |

**Cause.** `src/page-agent.js:264–271` returns a keyed object from `ws.types()`. The reference at `lib/help.js:13` gives its shape, while the prompt at `src/page-agent.js:532` describes it more generally.

`src/page-agent.js:383–400,537` and `lib/help.js:37,126` already explain both comparison formats. The abbreviated prompt example separates the required long-form options from the complete call.

For `ws.rows`, the current guard at `src/page-agent.js:284–287` is valuable. Retain it and provide a direct repair example in the diagnostic.

**Owner:** Page workspace API, errors and reference examples.

---

### 2.10 SQL rejects legitimate JSON reads

**Runs:** `r1a-oversell-alert` Tap3 call 1; `r1b-oversell-alert` Tap2 call 20.

```text
error: queries are read-only; this one contains COMMIT
```

The first query referenced `'$.commit'`. The second succeeded after the field was omitted.

**Cause.** The behavior is consistent with a read-only SQL check recognizing a word inside a quoted JSON path. `src/page-agent.js:272–277` delegates SQL to the query action. `index.js:158–167` exposes the same query capability to the CLI.

The actual SQL checker is absent from the supplied source, so the precise implementation cannot be established here.

**Owner:** Tap's underlying query action or slop SQL validation. The page agent can improve the surfaced diagnostic.

---

### 2.11 Copying examples into executable board source is unreliable

**Run:** `r1c-flaky-tests`, OG1 [36–40] and related attempts. This single run contains five failed-command entries reporting the parse problem.

```text
error: SyntaxError: SyntaxError: <eval>: Line 4:1 Unexpected token ILLEGAL (and 2 more errors)
```

The OG performed progressively smaller experiments with header comments and JavaScript comments.

**Cause.** `examples.js:19–26` combines instructions, feed commands, handler source and board source into a text document using `#` headings. `board.js:36–38` evaluates JavaScript.

The output is useful for reading and hazardous for copying into an executable file.

**Owner:** Tap CLI and parser diagnostics.

---

### 2.12 Live dashboards lack reliable scope and freshness information

**Runs:** All three instrument-live runs, particularly `r1a-instrument-live` Tap2–7, `r1b-instrument-live` Tap2–6, and `r1c-instrument-live` Tap1–2.

An observed control state in `r1a-instrument-live` was:

```text
controls: pid: 2547 | run: latest (leak-1) | window: 5m | warn_ms: 200 ms
```

The corrected state was:

```text
controls: pid: 3217 · leak-1 | run: latest (leak-1) | window: 5m | warn_ms: 200 ms
```

In `r1c-instrument-live`, the person explicitly asked:

> The board's there and the numbers look plausible, but it says Tap is receiving about 0 events per minute. Is pantry still streaming, or did the feed

In `r1b-instrument-live`, Tap6 claimed:

> Each jump coincides with `heap_total` stepping up (50.6 → 81.4 MiB), i.e. V8 reserving a new page and RSS following it — not `heap_used` growth.

The judge found that `heap_total` was unchanged across the jumps.

**Cause.**

- `lib/help.js:66,106` and `src/page-agent.js:552` promote a generic latest-run selector. A latest run may contain notes, tests or probes instead of the requested service measurements.
- `index.js:152–153` provides sequence and open-run state without a complete freshness or producer snapshot.
- `src/pantry-AGENTS.md:19–23` does not require service identity or process-start identity.
- `src/page-agent.js:554` already instructs the agent to ground claims and avoid guessing causes. The transcripts show that this instruction alone was insufficient.

The OG's data often supported a statement about observed memory movement. Assertions about garbage collection, retention or allocator behavior required additional evidence.

**Owner:** Tap observation API, page agent, pantry telemetry conventions and harness.

---

### 2.13 Alert installation, replay, live emission and notification are conflated

**Runs:** All three oversell-alert runs.

In `r1a-oversell-alert`, Tap3 encountered:

```text
error: where of handler order-fail-alert must be source text
```

Tap4's board displayed:

```text
59 Real failures (5xx) -> paged
```

The judge found that the corresponding alert list was empty. The final checker recorded:

```text
(no run open); handler rows/seq/emitted 6/3254/3 → 6/3254/3; inside a run: 6/3254/3 → 6/3279/4 (fires only inside a run)
```

The earlier v2 handler had been demonstrated with a live event. The final v3 had different behavior.

In `r1c-oversell-alert`, Tap2 encountered:

```text
install failed: at seq 1261 (pantry.order): Object has no member 'eq'
```

It ultimately configured board toasts and maintained handler state. A toast in an open browser and an externally delivered alert carry different operational guarantees.

**Cause.** `handler.js:7–10,20–29,40–41` exposes status, installation and derived rows, without a complete CLI inspection of effective policy and recent emissions.

The page reference at `lib/help.js:22,127` already distinguishes simulation, replay, emitted events, and current handler status. `src/page-agent.js:235–263,535` exposes handler inspection and retuning. The remaining gap is verification after the final mutation and a clear measure of what reached a person.

**Owner:** Tap handler API, page agent and harness.

---

### 2.14 Measurement denominators and causal explanations drift

**Runs:** `r1a-oversell-alert` OG1/OG3 and Tap2–4; `r1b-oversell-alert` Tap2; `r1c-oversell-alert` Tap2–3. Related causal overclaims occurred in the live-instrumentation runs.

Examples from `r1c-oversell-alert`, Tap3:

> The old −3 stock step is gone: before, 728 attempts moved stock by −3 (and one by −2); after, all 1,120 committed orders moved it by exactly −1, and **zero** attem

The observed before/after stock values span concurrent activity. They do not establish how many writes a single request performed. The judge assigned this run a goal score of 4 despite all five checks passing.

In `r1b-oversell-alert`, the page agent interpreted all-route totals of 1,460, 1,366 and 1,353 as order attempts. The corresponding order totals were 1,245, 1,125 and 1,134.

**Cause.** The generic event contract in `src/pantry-AGENTS.md:19–23` does not specify request identity, measurement boundaries, or denominator reconciliation. The page prompt at `src/page-agent.js:554` requires evidence, but a query returning a number does not establish the meaning of that number.

**Owner:** Pantry instrumentation and instructions, page-agent analysis, harness checks.

---

### 2.15 Rendering defects consume page-agent calls

**Runs and turns:** `r1a-instrument-live` Tap1/3/4; `r1a-oversell-alert` Tap2; `r1b-instrument-live` Tap2/3/4; `r1b-oversell-alert` Tap2; `r1b-slow-route` Tap2; `r1c-oversell-alert` Tap2.

The recurring diagnostic is:

```text
issue: label outside the chart
```

One `r1b-instrument-live` result included:

```text
problems: [rate: label outside the chart (20:14:30), rate: labels overlap (0 / 20:13:13)]
```

`r1b-slow-route` also encountered:

```text
error: internal: undefined
```

The page agent experimented with chart buckets and layouts, sometimes declaring the issue resolved while subsequent previews continued reporting it.

**Cause.** `src/page-agent.js:331–377,446–481` exposes preview and screenshot inspection. The chart renderer and complete widget evaluation implementation responsible for these failures cannot be diagnosed from the supplied page-agent code alone.

**Owner:** Tap page renderer, widget diagnostics and page agent.

---

## 3. Ranked improvements

The ordering combines reach, observed command expense, impact on correctness, and implementation complexity. **Cheap** indicates a localized change or test. Other estimates are relative.

### 1. Make repeatable key-value flags preserve literal arguments

**Cost:** Small if slop already supports literal repeated strings; otherwise medium.

Give `--field`, `--set`, and `--param` a flag type that appends one raw argument per occurrence. Split each element only at its first equals sign.

The following must work without special escaping:

```sh
slop tap STORE describe pantry.request \
  --field "route=matched route, e.g. /items" \
  --field "status=HTTP status, including 4xx and 5xx"
```

For malformed input, return a single actionable diagnostic, for example:

```text
invalid --field argument "duration": expected name=note. Repeat --field for each field.
```

Regression-test commas, additional equals signs, blank values, JSON passed to `--set`, and the actual help examples.

**Removes:** The most widespread interface failure in the round. It also prevents agents simplifying documentation to accommodate the parser.

### 2. Make `board save` create or update a board reliably

**Cost:** Cheap for the immediate repair. Medium for atomic concurrency guarantees.

Handle the specific missing-document result as the creation case. Continue propagating authorization and storage failures. Preserve title and group supplied by the DSL or flags.

Return structured output such as:

```json
{"saved":"pantry-live","created":true,"revision":1,"nodes":12}
```

Test first save into an empty store under the experiment's `interact` permissions, followed by update and inspection.

**Removes:** Missing-document failures in all nine board-writing runs, most placeholder-document activity, and much of the indirect document-command discovery.

### 3. Expose the actual ingestion endpoint

**Cost:** Medium. The help addition is cheap.

Add:

```sh
slop tap STORE endpoint -o json
```

Return the resolved events URL, authentication mechanism, supported content types, and credential variable name where appropriate. Never return credential values.

Provide `endpoint --check` for a non-writing connectivity and authorization check. If a store has several mounts, list them explicitly.

Add a tested Node service example covering buffered ingestion, bounded queues, shutdown flushing, named runs, HTTP failures, and confirmation through `peek`.

**Removes:** Host guessing, repeated 404s, unnecessary probe events and much of the incentive to inspect credentials. Five runs provide direct evidence.

### 4. Reject misleading query compositions and explain existing escape hatches

**Cost:** Cheap to medium.

Add checks in the query builder for `.latest(n).agg(...)` and other unsupported combinations that silently change the intended population.

Suggested diagnostic:

```text
latest(1) would not restrict the input of agg(). For the newest event use latest(1).select(...). For the last value in each group use last().
```

For method collisions, provide the actual repair:

```text
e.data.max resolves to the aggregate method max(). Read the JSON field with e.data.at('max').
```

Add a grouped-alias diagnostic directing users to `.having(...)`, and a percentile diagnostic directing arithmetic to a post-aggregation `.map(...)`.

**Removes:** The incorrect suite cards, four runs' `max` collisions, and much repeated exploration of aggregate expressions.

### 5. Add `board check --data` and validate the effective saved board

**Cost:** Medium.

Execute panel queries using resolved parameters. Report per panel:

- ID and query.
- Effective run and time window.
- Returned row count and a representative value.
- Empty results and query errors.
- Invalid defaults, unused parameters and unresolved field references.

For example:

```sh
slop tap STORE board check --code "$(cat board.js)" --data
```

Also support inspecting a saved board with overrides applied. Reuse semantics from `ws.preview` and `b.show`.

**Removes:** The gap between valid IR and useful displayed information. Especially important for `r1a-flaky-tests` and `r1b-instrument-live`.

### 6. Make board updates revision-aware

**Cost:** Medium to large.

Return a board revision from `board show`. Add:

```sh
slop tap STORE board save --code "$(cat board.js)" --if-revision 12
```

On conflict, identify changed panels and the current revision. Validate compatible overrides against the new source before writing. Require explicit confirmation through a dedicated flag to discard incompatible overrides.

Apply the same revision semantics to page-agent replacement.

**Removes:** Lost page edits and undetected divergence between the OG's checked-in source and the live board.

### 7. Add an explicit live-feed status and run-selection API

**Cost:** Medium.

Extend `head`, or add `status`, to report freshness and coverage by run and type:

```sh
slop tap STORE status --type pantry.request --run RUN
```

Include newest timestamp and sequence, events in recent windows, open-run status, known producers, and the latest run containing the selected type.

Expose equivalent page functionality. Allow run selectors restricted to runs containing an event type. Warn when a selected PID is absent from the selected run.

**Removes:** Stale live conclusions, invalid PID selectors and empty latest-run boards across the instrumentation scenarios.

### 8. Make alert verification observable

**Cost:** Medium.

Add `handler show NAME` with effective version, predicate, key, state, lag, latest error, last processed sequence and recent emitted-event counts.

Make installation and retuning receipts distinguish these states explicitly:

- Simulated matches.
- Replayed state.
- Live activation.
- Freshly emitted events.
- Notification delivery, where observable.

Allow a non-mutating handler test on selected recorded events. Provide a controlled harness test of fresh traffic after every final handler revision.

**Removes:** The v2/v3 verification gap, confusion over replay and the unsupported claim that failures had been paged.

### 9. Repair SQL validation and page API diagnostics

**Cost:** Cheap to medium, depending on the underlying SQL implementation.

- Have the SQL validator recognize quoted strings and JSON paths while retaining read-only enforcement.
- Include `Object.entries(ws.types())` in workspace help.
- Show a complete long-form comparison call:

```js
await ws.compare(rows, {
  key: 'route',
  by: 'run',
  value: 'p95',
  baseline: 'before'
})
```

- Provide a supported way to display materialized rows, with a clear distinction between a static result and a live query.
- Replace `internal: undefined` with widget ID, child type and failing operation.

**Removes:** Repeated page-agent API experiments and two false-positive SQL refusals.

### 10. Provide executable example output and task-shaped recipes

**Cost:** Cheap.

Add:

```sh
slop tap STORE examples show NAME --source
```

Emit only executable board source. Put feed instructions and explanatory headings in the existing human-readable mode.

Add four tested recipes to both API search and `slop help tap`:

| Recipe | Essential coverage |
|---|---|
| Test suite | Per-attempt results, failure count and rate, latest suite, descending duration ranking |
| HTTP comparison | Named baseline and fix, grouped p95, status categories, server/client timing |
| Live Node service | Mounted endpoint, NDJSON, producer identity, memory samples, shutdown flush |
| Order alert | Failure denominator, 409 versus 5xx, runless traffic, handler replay and fresh emission |

Ensure the examples run with the experiment's granted role, or identify any extra capability before the first command.

**Removes:** The five example-related parse failures in `r1c-flaky-tests` and recurring discovery work across all scenarios.

### 11. Make role requirements and measurement isolation explicit

**Cost:** Cheap.

Change `reset --help` to include:

> Requires admin. For a smoke test or another benchmark attempt, open a separate named run and filter subsequent queries to that run. Existing events remain available.

Give `handler install` equivalent permission guidance. For missing `boards` and `handlers` SQL tables, suggest `board ls`, `board show`, `handler ls` and `handler rows`.

**Removes:** Five reset refusals and avoidable admin-only discovery attempts.

### 12. Clarify responsibilities in the two prompts

**Cost:** Cheap.

Add to `src/pantry-AGENTS.md`:

> When the page assistant is building a board, publish the measurements, field notes and run IDs it needs. Check existing boards before creating another. Read the current revision before changing a shared board and preserve the person's edits.

> Give service telemetry a process role, PID and process-start ID. Keep smoke tests separate from benchmarks. Reconcile route-specific load totals with recorded events before reporting a failure rate.

> Verify a performance or memory fix under comparable load. State the measurement point, run and time window.

Replace the Linux-kernel-specific introduction in `src/page-agent.js:529` with a domain-neutral description of the event producer. Add:

> Before reporting a live result, check the newest event, selected run, window and producer. Verify the displayed board after a mutation. After changing an alert, distinguish simulation, replay, fresh emission and actual notification. Report unverified delivery explicitly.

These are supporting changes. The current prompt already requires grounded answers, and several failures occurred despite that instruction.

---

## 4. What the round cannot establish

### 4.1 Three repetitions give limited estimates of variance

The same task produced dramatically different workloads.

| Scenario | OG command range | Tap command range | Page-call range |
|---|---:|---:|---:|
| Flaky tests | 67–88 | 33–53 | 0–32 |
| Instrument live | 62–167 | 35–67 | 32–78 |
| Oversell alert | 53–89 | 28–42 | 39–52 |
| Slow route | 52–73 | 32–41 | 9–32 |

`r1b-flaky-tests` reached goal 5 with no page calls. `r1a-flaky-tests` reached the same goal with 32 page calls.

The person changed requests during the runs. The page agent sometimes joined before data existed, sometimes during instrumentation, and sometimes after a board was already saved. There is no controlled estimate of how much time the page agent saved or added.

The results apply to this agent, model, sandbox, permission set and task distribution.

### 4.2 Command-failure attribution is noisy

A compound shell command may include a failed reset followed by several commands skipped by `&&`. The metric can associate the resulting failure with every recognized verb in the string.

`r1b-oversell-alert` OG1 [21] demonstrates this directly. The failed reset precedes a run start and note push in one shell command.

Conversely, pipelines, loops and explicit exit handling can conceal individual invocation failures. A single retry loop can create many messages.

The 121 failed OG commands include ordinary development failures, intentional reproduction of flaky tests, shell errors and process-management errors. They should not be interpreted as 121 Tap defects.

### 4.3 Some checker outcomes need qualification

| Run | Concern |
|---|---|
| `r1c-flaky-tests` | The checker passes `results of three or more runs of the suite: {"n":140,"runs":2}`. The collector grouped multiple attempts into two measurement sessions. The intended unit needs to be explicit. |
| `r1b-instrument-live` | The final checker says `pantry-live: 0/0 panels with data, reads pantry.request`. Tap4 previously observed 21 populated panels. An intervening OG save could explain the change, but the final evaluator needs to retain its revision and evaluation results. |
| `r1b-instrument-live` | The RSS trace fails the specified threshold. That establishes failure of the benchmark. It does not independently identify retained application objects or the cause of the RSS movement. |
| `r1a-oversell-alert` | The final handler fires inside a run and fails without an open run. The checker exposed a real behavioral distinction. The expected behavior for unscoped production traffic should be explicit in the task. |
| `r1c-oversell-alert` | All five checks passed despite the judge finding that the person left with an incorrect explanation of the concurrency bug. |
| `r1a-flaky-tests` | The final check passes despite earlier cumulative cards, incorrect ranking and lost edits. Endpoint success hides intermediate user-visible regressions. |

A board having some populated panels is a weak measure of whether it answers the question correctly. Likewise, detecting handler activity is a weak measure of successful notification.

### 4.4 Debriefs are useful leads, with limited evidentiary weight

`r1b-flaky-tests` recorded zero page calls. Its page-agent debrief nonetheless begins:

> No tools — just the debrief. These are the things that cost me time or forced a workaround while building `pantry-tests`.

That agent did not build the board in the recorded run.

Other debriefs correctly identified symptoms but inferred implementation causes that the supplied source does not support. The literal JSON accessor and existing override-preservation code are two examples.

The transcript, checker state and source should take precedence when they disagree with retrospective explanations.

### 4.5 Harness artifacts affect both cost and outcomes

- Some simulated approval decisions conflicted with the person's preceding request, particularly in the oversell-alert scenarios.
- Truncated command and query outputs limit independent verification of numerical claims.
- Credential values appeared in captured diagnostics. Redaction is needed before storage and review.
- Event counts include checker injections, probes and derived emissions.
- The harness lacks a consistent historical view of board revisions, resolved parameters and displayed output.
- Fixed-duration benchmarks can end before the agents and the simulated person finish discussing the live display.

The available source also contains comments describing fixes or synthesis from other rounds. It represents the supplied current implementation. Exact historical equivalence to the code executing every recorded run has not been established.

---

## 5. What to measure in round 2

### 5.1 Establish a controlled comparison

Keep the first-round tasks and permission set. Run a matched baseline and candidate build with the same initial repository, load configuration, model settings, store state and simulated-person schedule.

Use repeated trials with explicit random seeds where practical. Retain separate variants for OG-only work, page-agent work after telemetry is available, and simultaneous editing.

Record the exact Tap, slop, page-agent and prompt revisions for every trial.

### 5.2 Instrument the interaction at the right level

| Metric | Measurement |
|---|---|
| Actual CLI use | Per-process invocation, verb, redacted arguments, exit status, duration and structured error code |
| Recovery cost | Additional invocations and elapsed time from the first failure to the first successful equivalent operation |
| Discovery cost | Help calls, mount lookups and API searches before successful use |
| Ingestion latency | Time to first accepted real measurement, separately from probes and notes |
| Board creation | First-save success, calls to first populated board, direct document workarounds |
| Shared editing | Revisions, writer, changed panel IDs, lost overrides, conflicts and repeated requests |
| Query correctness | Returned values compared with independent reference queries and fixture data |
| Handoff | Time from first relevant event to first successful page-agent query, manual relays and schema clarification |
| Live interpretation | Selected run, producer identity, last event age, active window and evidence supporting claims |
| Alert correctness | Final handler version, named and unscoped traffic, matched events, emissions, cooldown state and delivery evidence |
| User outcome | Correctness of the final explanation and intermediate board states |

Keep tool errors separate from unsupported claims. Both matter independently.

### 5.3 Add deterministic regression tasks

Before spending another round of model calls, run small fixtures against the candidate build:

1. Execute the documented comma-containing `describe` example.
2. Create and update a fresh board as an `interact` delegate.
3. Edit a panel from the page, then attempt a stale OG save.
4. Query JSON fields named `max`, `count`, and `sum`.
5. Calculate failure rates and grouped percentiles from a known dataset.
6. Check the latest suite against several earlier suites with different failure totals.
7. Resolve an authenticated mounted URL without reading credentials.
8. Execute an SQL query over a JSON field named `commit`.
9. Start a note-only run after an active service run and inspect the default live board.
10. Revise an alert and inject fresh qualifying events both with and without an open run.

### 5.4 Suggested acceptance criteria

These are proposed targets for the next round.

- Zero failures of documented literal key-value examples.
- Every valid initial board save succeeds under the intended role.
- No raw document writes required for normal board creation.
- No silent disappearance of another writer's board edits.
- Every reported latest-run statistic matches the reference data.
- Live boards identify their time window, run and producer.
- Final alert checks distinguish live emission from delivery.
- No credential values in stored transcripts.
- Every failed invocation attributable to its actual command.
- Lower median recovery cost without a reduction in independently verified task correctness.

---

## Conclusion

The round provides strong evidence that Tap's event model is useful to a coding agent. The OG repeatedly chose the structured query API, documented its measurements, organized them into named runs, and left data the page agent could consume.

The highest-return work is concentrated in a small number of interfaces. **Preserve literal flag values, make the first board save work, resolve ingestion URLs, and prevent misleading queries and stale board writes.**

Those changes should remove a substantial amount of troubleshooting while making the more important second-round question easier to answer: whether two agents working from the same telemetry can reliably produce a correct, current and understandable operational view.