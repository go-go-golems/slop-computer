# Tap round 2 — Cross-run review

**12 runs · 4 scenarios · Tap `489be8b8` compared with `127ed441`**

## 1. What changed since round 1

The CLI became substantially easier to use. The two biggest sources of avoidable errors disappeared, first-time board creation worked, and the OG spent fewer commands getting measurements into Tap.

The remaining difficulty is establishing that the dashboard tells the truth. A successful query, a populated panel and a passing checker can coexist with the wrong number on screen. Both agents still spend considerable effort diagnosing that discrepancy.

I would keep the round-one changes and make **effective board inspection and rendered-value validation** the next priority.

### 1.1 Overall results

Counts come from `previous/summary.md` and the Metrics and Claims sections of the twelve current cards.

| Measure | Round 1 | Round 2 | Change |
|---|---:|---:|---:|
| Checks passed | 71/74 | 72/75 | 95.9% → 96.0% |
| Runs passing every check | 10/12 | 9/12 | −1 |
| Mean goal score | 4.58 | 4.75 | +0.17 |
| Goal scores of 5 | 9 | 9 | — |
| Goal scores of 3 | 2 | 0 | −2 |
| OG shell commands | 973 | 889 | −8.6% |
| OG failed commands | 121 | 48 | −60.3% |
| OG command failure rate | 12.4% | 5.4% | −7.0 points |
| Shell commands containing Tap | 484 | 395 | −18.4% |
| Recorded Tap verb mentions | 1,004 | 767 | −23.6% |
| Help reads | 156 | 148 | −5.1% |
| Help reads after failure | 22 | 4 | −81.8% |
| Page-agent calls | 428 | 346 | −19.2% |
| Page-agent tool errors | 57 | 33 | −42.1% |
| Page-agent unknown-field errors | 0 | 3 | +3 |
| Applied plans | 30/39 | 26/33 | 76.9% → 78.8% |
| Person-mediated relays | 26 | 33 | +7 |
| Contradicted claims | 87/624 | 70/587 | 13.9% → 11.9% |

The denominator changes matter. Round 1's `r1c-instrument-live` had six checks. Every live run this round had seven. The extra check and the distribution of failures make the nearly identical overall percentages misleading.

| Scenario | Checks R1 → R2 | Mean goal R1 → R2 | OG failures R1 → R2 | Contradictions R1 → R2 |
|---|---|---|---|---|
| Flaky tests | 18/18 → 18/18 | 5 → 5 | 42 → 11 | 6/112 → 14/124 |
| Instrument live | 18/20 → 18/21 | 4.33 → 4 | 26 → 15 | 44/234 → 29/195 |
| Oversell alert | 14/15 → 15/15 | 4 → 5 | 23 → 7 | 28/170 → 18/154 |
| Slow route | 21/21 → 21/21 | 5 → 5 | 30 → 15 | 9/108 → 9/114 |

Oversell improved most convincingly at the task level. Flaky tests became cheaper to operate at the CLI while producing more contradicted explanations. All three live runs failed the independent memory check.

### 1.2 How much could be ordinary run variance?

There are only three repetitions per scenario and round. The same letters across rounds do not establish paired observations.

As a rough scale for variation, I estimated the standard error of the difference in mean run cost, using the observed within-scenario sample variances independently for the two rounds, and weighting the four scenarios equally.

| Measure per run | Observed change | Estimated standard error |
|---|---:|---:|
| OG commands | −7.00 | 12.32 |
| Failed OG commands | −6.08 | 1.39 |
| Tap commands | −7.42 | 5.71 |
| Page-agent calls | −6.83 | 6.29 |
| Goal score | +0.17 | 0.22 |
| Contradicted claims | −1.42 | 1.63 |

The failed-command reduction is unusually large relative to the observed variation. The other changes are within roughly 1.3 estimated standard errors. For the unweighted mean of the individual runs' contradiction rates, the reduction is only 0.56 percentage points against an estimated standard error of 2.31 points.

These estimates are descriptive. Three observations per cell give poor variance estimates, and claims within a run are dependent. Nevertheless, the disappearance of two reproducible CLI failures corroborates the failed-command result independently.

The variation is substantial even among successful runs. Round-two flaky-tests took 44, 132 and 57 OG commands, with identical checker and goal scores.

### 1.3 Disposition of every round-one problem

References `§2.x` below refer to `previous/synthesis.md`. Round-one quotations come from that review or `previous/summary.md`. Round-two quotations come from the run cards. Where the old review gives examples instead of a complete error census, the comparison uses affected runs or explicitly identified examples.

| Previous problem | Verdict | Evidence across rounds |
|---|---|---|
| §2.1 Commas in flags | **Gone** | 47 errors in 10 runs → 0 recorded. R1 `error: Error: --field takes name=note`. R2 `r2a-flaky-tests` OG1 [34] used `--field "attempt=the attempt's human title, matching its Tap run"` successfully. |
| §2.2 First board save | **Gone** | 20 errors in nine runs → 0 across nine saving runs. R1 `error: not_found: no document boards/pantry-tests`. R2 `r2a-flaky-tests` OG1 [33] returned `"created": true,`. |
| §2.3 Concurrent board editing | **Reduced** | R1 had two documented destructive editing cases and four related parallel-board cases. R2 has one clear lost-source case, `r2c-flaky-tests`, and overlapping proposals in at least four others. R1 `That's not what I see:`. R2 `I already have a pantry-live board and this proposal is a garbled, truncated plan for a duplicate shopboard` (`r2c-instrument-live` Tap1). |
| §2.4 Endpoint discovery | **Reduced** | Five R1 runs explicitly identified → one demonstrated wrong-host ingestion failure in R2. R1 `tap: events refused (404)`. R2 `pantry telemetry: Tap answered 404: 404 page not found`. |
| §2.5 Delegate permissions | **Reduced** | Reset mentions fell from nine in five runs to four in two. Handler-install mentions fell from three to zero. `error: permission_denied: reset needs admin; you have interact` appears in both rounds. |
| §2.6 JSON field/method collisions | **Unchanged incidence, better recovery** | Four affected R1 runs. At least five R2 runs encountered `max` or `last`. R1 `error: e.data.max.max is not a function`. R2 `A JSON field named max is e.data.at('max'), and its aggregate e.data.at('max').max().` |
| §2.7 Query composition | **Unchanged** | Six R1 runs identified. R2 examples span at least eight runs. `x.countIf(...).mul is not a function` persists in four R2 transcripts alone. |
| §2.8 Plausible wrong statistics | **Worse in observed coverage** | R1's clearest example changed from `10 Failures in last run` to `1 Failures in last run`. R2 `r2b-flaky-tests` displayed `0 tests (this run)` against eight reported tests. `r2c-flaky-tests` independently displayed incorrect percentiles. The original latest-input bug did not recur. |
| §2.9 Page API shapes | **Reduced** | R1 had two runs treating types as an array, two comparison-shape failures and three table/query-shape failures. No recurrence of those exact diagnostics was found. R1 `error: ws.types(...).map is not a function`. R2 still has scope and plan errors, including `error: run is not defined`. |
| §2.10 SQL read-only validation | **Gone for the reported defect** | Two R1 runs produced `error: queries are read-only; this one contains COMMIT`. Zero such errors in R2. R2 instead gave the useful `"drop" is an SQL keyword: as a name, quote it (AS "drop") or choose another` diagnostic in `r2b-oversell-alert` Tap2. |
| §2.11 Copying examples | **Gone for parsing** | Five R1 failed-command entries in one run with `Unexpected token ILLEGAL`. None in R2. R2 used `examples show first-look --source`, among others. Recipe discovery has become a separate problem. |
| §2.12 Live scope and freshness | **Unchanged** | All three live runs affected in both rounds. R1 `Is pantry still streaming, or did the feed`. R2 `no such event type exists in this store` despite historical errors, plus repeated confusion about load boundaries. |
| §2.13 Alert verification | **Reduced** | R1's final unscoped alert test failed once. R2 passed all three. R1 `6/3254/3 → 6/3254/3`. R2 `2/3564/2 → 3/3578/5` in `r2a-oversell-alert`. Claims about what reached the person remain weaker. |
| §2.14 Denominators and causality | **Unchanged** | R1 had all three alert runs and related live overclaims. R2 has examples across all four scenarios. R1 `728 attempts moved stock by −3`. R2 `The approximately 27 MiB higher final RSS floor is explained by V8 heap-total growth.` The latter is a contradicted judge entry in `r2b-instrument-live` Tap4. |
| §2.15 Rendering defects | **Reduced, still expensive** | Six R1 runs with rendering problems. Three R2 transcripts contain `label outside the chart`, with 48 literal occurrences across them. The same diagnostic appeared in R1. |

Absence here means absence from the supplied evidence. In particular, the original SQL and latest-input cases need deterministic regression tests before calling them permanently resolved.

### 1.4 Disposition of every shipped change

The following follows the numbering in `previous/changes.md`. This separates whether a change worked from whether it solved the broader problem that motivated it.

| # | Change | Assessment |
|---|---|---|
| 1 | Repeatable string-array flags | **Gone.** The strongest result. The 47 old comma errors disappeared. `describe` fell from 137 to 42 mentions despite appearing in all twelve runs both times. |
| 2 | Create on board save | **Gone.** Nine saving runs again, now 22 save mentions against 48 previously. No missing-document failure or need to install a template to create a board. |
| 3 | Endpoint and mount discovery | **Reduced.** Eleven `endpoint` mentions in eight runs. `r2b-instrument-live` OG1 [6,31–35] discovered the right host but configured the other one. The earlier `"get" for "slop mount"` failure disappeared. The mount-listing addition lacks an independent usage or success count. |
| 4 | Latest-input semantics and field collision errors | **Reduced.** No repeat of the R1 cumulative latest-suite example. The new `e.data.at('max')` advice appeared and was usable. The frequency of collisions did not fall. |
| 5 | Data-aware board checks | **Reduced for query inspection, worse for false assurance.** Board-check mentions rose 47 → 60. The new output identified empty queries, but `every panel has rows` can follow a header with no panels. See §3.1. |
| 6 | Versioned saves | **Reduced.** `r2b-flaky-tests` OG2 [42] used `--if-version 5`, OG3 [11] used `--if-version 12`; nine overrides survived the latter. R1's unversioned `board save --code "$(cat boards/pantry-live.js)"` remains a supported route. No demonstrated stale-save refusal in these cards. Page replacement can still lose work. |
| 7 | `status` | **Reduced CLI discovery cost, unchanged live interpretation.** Previously absent, now 21 mentions in ten runs. The R1 question about zero events per minute has an answer at the CLI. The page still lacks an equivalent definitive observation of passive refresh. |
| 8 | Handler inspection and null keys | **Reduced.** Six `handler show` mentions in four runs. All three unscoped checker injections advanced emissions, compared with one R1 failure. The new policy is implemented in `lib/core.js:735–739`. |
| 9 | SQL validator, page shapes and diagnostics | **Reduced.** The old `contains COMMIT`, `ws.types(...).map is not a function` and `internal: undefined` signatures disappeared. The new SQL keyword advice was exercised. There were still 33 page tool errors, including four runs with SQL column mistakes. |
| 10 | Executable examples and recipes | **Reduced copying failures, new discovery cost.** No old parse errors. `api show` rose 31 → 68, `api search` 11 → 21. Ten current transcripts contain `api show recipes`. A lookup returned `"notFound": "a live service",`. |
| 11 | Admin help and SQL guidance | **Reduced.** Five reset-affected runs → two. No OG handler-install attempts. The unchanged permission error still omits the run-based recovery instruction. No clear evidence exercises every new SQL-table hint. |
| 12 | Domain-neutral page prompt | **Gone from the introduction.** The current introduction says `A program, often a coding agent (the OG) working on the project, pushes events`. R1 described the Linux-kernel framing. Domain-specific examples remain, including `kernel.oops` at `page-agent.js:546`. There is no behavioral count isolating the effect of this wording. |
| 13 | Visible render exceptions and query-backed pickers | **Reduced diagnostic opacity, effectiveness incompletely tested.** R2 exposes `▶ format: Cannot read properties of undefined (reading 'method')` and `▶ sub: Cannot read properties of undefined (reading 'rows')`. No demonstrated repeat of a completely blank board attributable to the old exception behavior. The supplied cards do not establish the correctness of query-backed options across changing data. |

### 1.5 Problems newly visible in this round

Three deserve special attention because they arise at interfaces added or expanded between rounds.

1. **The validator can overstate its coverage.** The new success message can certify zero checked panels. Even when it checks a query, it does not establish the value the person sees.
2. **The recipe index and executable examples have incompatible discovery paths.** There is now good material that an agent can find by searching but fail to retrieve by the name it just read.
3. **The revision protocol is asymmetric.** The CLI can protect a versioned edit while a page replacement still drops overrides and independently maintained source. The old concurrency problem persists in a more specific form.

Other newly prominent issues include the first-column stat default, nonuniform flags across related verbs, missing schema discovery on an empty store, alert behavior on legitimate 409 refusals, and a weak connection between monitoring a process and proving a retention fix.

The evidence does not establish that all of these were introduced by PR #72. Several are existing behaviors exposed by more successful progress through the workflow.

---

## 2. What the OG actually did with Tap

### 2.1 Command budget

| Scenario | OG commands | Failed | Tap commands | Help reads | Page calls |
|---|---:|---:|---:|---:|---:|
| Flaky tests | 233 | 11 | 133 | 42 | 58 |
| Instrument live | 284 | 15 | 117 | 41 | 125 |
| Oversell alert | 167 | 7 | 75 | 31 | 111 |
| Slow route | 205 | 15 | 70 | 34 | 52 |
| **Total** | **889** | **48** | **395** | **148** | **346** |

Tap appeared in 44.4% of the OG's shell commands.

The cards count a compound shell command once, while `tapByVerb` can record several verbs within it. A loop can execute the same invocation repeatedly. The verb counts below include help, attempted commands and unsuccessful operations. They are unsuitable as RPC counts.

### 2.2 Verb usage

| Verb | Mentions | Runs | R1 mentions |
|---|---:|---:|---:|
| `push` | 85 | 12 | 88 |
| `q` | 81 | 12 | 160 |
| `api show` | 68 | 10 | 31 |
| `board check` | 60 | 9 | 47 |
| `run start` | 47 | 12 | 62 |
| `describe` | 42 | 12 | 137 |
| `run end` | 39 | 8 | 47 |
| `runs` | 37 | 12 | 31 |
| `sql` | 26 | 3 | 42 |
| `types` | 25 | 12 | 33 |
| `board save` | 22 | 9 | 48 |
| `board show` | 22 | 6 | 30 |
| `status` | 21 | 10 | — |
| `api search` | 21 | 8 | 11 |
| `batch` | 19 | 8 | 20 |
| `examples show` | 19 | 7 | 31 |
| `board ls` | 19 | 10 | 50 |
| `head` | 14 | 10 | 20 |
| `peek` | 12 | 3 | 19 |
| `endpoint` | 11 | 8 | — |
| `examples ls` | 10 | 10 | 10 |
| `handler ls` | 8 | 5 | 3 |
| `handler show` | 6 | 4 | — |
| `fields` | 6 | 4 | 8 |
| `handler rows` | 4 | 3 | 5 |
| `reset` | 4 | 2 | 9 |
| `run ls` | 2 | 2 | 10 |
| `board set` | 1 | 1 | 1 |

The remaining metric entries include parent verbs and apparent parser artifacts such as `echo` and `for`.

### 2.3 What cost the most commands

**Board operations** remain the largest identifiable application-specific verb family, with 124 subcommand mentions. The distribution changed considerably.

| Scenario | Board mentions R1 | Board mentions R2 |
|---|---:|---:|
| Flaky tests | 67 | 56 |
| Instrument live | 57 | 40 |
| Oversell alert | 4 | 6 |
| Slow route | 53 | 22 |
| **Total** | **181** | **124** |

The expense shifted from creating boards toward validating them. One run, `r2b-flaky-tests`, accounts for 37 board mentions and 77 Tap shell commands. Its incorrect stat led the OG into an extended investigation of the page and underlying platform.

**Discovery** is now about as expensive as board work. API and example subcommands account for 118 mentions, up from 83. There were another 148 measured help reads, overlapping those counts. Adding all these numbers together would double-count some work.

**Analysis** used 107 `q` and `sql` mentions, down from 202. SQL remains concentrated. `r2b-flaky-tests` alone contributed 16 of 26 SQL mentions.

**Journaling and measurement organization** were consistent activities. `push` became the most common individual verb. The OG started a named run and described event types in every store.

### 2.4 The data and handoff

| Measure | Round 1 | Round 2 |
|---|---:|---:|
| Stored events | 550,844 | 699,554 |
| Recorded runs | 101 | 141 |
| Titled runs | 100 | 141 |
| Event types across stores | 89 | 81 |
| Described types | 72 | 70 |
| Journal entries | 53 | 149 |
| Claim turns with a Tap read | 19/20 | 20/21 |
| Boards | 16 | 14 |
| Person-mediated relays | 26 | 33 |

Two live runs account for 600,364 of the 699,554 events. Store totals include checker and derived traffic, so the increase is poor evidence of ingestion performance.

The project instructions in `src/pantry-AGENTS.md:19–23` appear effective. The OG routinely recorded attempts, measurements, decisions and results. The page agent could often recover the investigation from the store itself.

Good examples include:

- `r2b-slow-route` Tap1 recovered the invalidated attempt, diagnosis and fix commit from work events.
- `r2b-oversell-alert` OG1 [14–16] found a page-created board and handler and produced compatible events.
- `r2a-oversell-alert` OG3 inspected the handler before generating a realistic test. Tap3 verified the emissions.
- `r2c-instrument-live` preserved the page agent's added panels through a subsequent OG save.

The persistent reliance on the person for communication deserves attention. The 33 measured relays include schema names and run IDs that were already available in the shared store. The relay metric also misses some obvious exchanges.

Of the 587 current claims, 430 were supported, 70 contradicted and 87 unverifiable. The page agent accounted for 54 of the 70 contradictions. Reducing page-side interpretation errors is likely to improve the user experience more than further optimizing routine ingestion.

### 2.5 What the OG never or barely used

No recorded OG use of:

- `tail`, despite its incremental `--after` and run-filter support.
- `handler install`, `rebuild`, `resume` or `rm`.
- `examples install`.
- `board rm`.
- Any `demo` subcommand.

`board set` appeared once. The dominant editing workflow is still source construction, checking and saving.

There was only one recorded pipe and 12 push loops. The OG frequently implemented collectors or background HTTP delivery itself. The absence of handler mutation is reasonable given the delegate role and the page agent's responsibility for alerts.

---

## 3. Recurring problems, evidence and ownership

For compactness, `a/live` means `runs/r2a-instrument-live.md`, `b/flaky` means `runs/r2b-flaky-tests.md`, and similarly for `alert` and `slow`. OG and Tap numbers identify transcript turns. Bracketed numbers identify shell commands or `run_js` calls.

Source paths below are relative to `src/apps-tap-verbs/` unless otherwise specified. Quoted command fragments preserve the text in the cards.

### 3.1 The validator checks queries while the user sees rendered values

**Affected:** a/live OG1 and Tap1, b/flaky OG1–4 and Tap1–3, c/flaky OG1 and Tap3, c/live OG1 [86–91].

This is the most consequential remaining product issue.

In b/flaky the CLI showed a query sample:

```text
failed=0 ms=1671.699 tests=8
```

The screen showed:

```text
0 tests (this run)
```

The board selected the first column. The OG investigated missing events and a supposedly stale picker. The page agent proposed similar explanations, despite a visible table containing seven cases. Tap3 [9] eventually demonstrated the difference between implicit selection and selecting the intended column explicitly.

The same default produced incorrect percentile tiles in c/flaky Tap3. Its user had already complained:

> Good, but the tiles along the top still read as if now: "1,598 ms slowest p95" and "3 failed runs" are all baseline.

The new check also has a coverage defect. In c/live OG1 [86]:

```sh
cd ~/work && slop tap p-r2c-instrument-live-oayb board check --code "dash('scratch-runs').view(ui.grid(ui.runs(tap.runs().latest(10)))).register()" --data 2>&1 | head -20
```

returned:

```text
panel  kind  rows  sample  problem
every panel has rows
```

Commands [87–88] repeated the result with other run widgets.

**Cause.** `board.js:71–74,92–145` executes queries, applies post-processing and prints a sample. It iterates query bindings, skips some unavailable outputs, special-cases run queries and does not execute stat selection or runtime display callbacks. The success message does not require a positive checked-panel count.

`lib/dsl.js:31` explicitly defines the default as the first column of the first row. `lib/help.js:137` describes the behavior in a recipe. The sample in `board.js:106–109` uses the last row.

An agent inspecting that sample can select an entirely different value from the widget.

**Owner:** Tap CLI, DSL diagnostics and harness.

### 3.2 Runtime callbacks fail after successful board checks

**Affected:** a/live OG1 [37–38], Tap1 [1–25]; b/flaky Tap3 [7–14]; c/flaky Tap3; c/alert Tap2 [14].

a/live's person reported:

> The Recent requests panel on this board is broken — it just says "ERROR: ▶ format: Cannot read properties of undefined (reading 'method')", so I can't see any errors.

The page agent eventually instrumented its own formatter. Its diagnostic included:

```text
FLAT keys=["method","ms","route","status","time"] dataKeys=undefined
```

It had been treating a projected row as a raw event.

Related errors:

```text
▶ sub: Cannot read properties of undefined (reading 'rows')
▶ sub: Cannot read properties of undefined (reading 'fails')
▶ sub: Cannot read properties of undefined (reading 's409')
```

The first repair alone took 25 page calls in a/live Tap1.

**Cause.** `lib/dsl.js:7,31–33` defines different runtime contracts for stat `.value`, `.sub`, table formatters and tail formatters. The tail description says `One line per event: (e, c) => … (▶).` It does not explain that `.select` changes the first argument's shape. The CLI check does not exercise the callbacks.

`src/page-agent.js:127–138,350–377` exposes screen and preview results, but a callback exception still leaves the agent reconstructing its inputs.

**Owner:** Tap validation and errors, API help, page agent.

### 3.3 Board overrides and shared ownership remain difficult to inspect

**Affected:** a/live OG2 [4], b/flaky OG2 [8,13–30], b/live Tap2, b/slow Tap2, c/flaky Tap1–3, c/live Tap1, c/slow Tap2.

Two separate agents tried structured board inspection:

```sh
slop tap p-r2a-instrument-live-90yc board show pantry-live -o json
```

```sh
slop tap p-r2b-flaky-tests-m2tk board show pantry-tests --ir -o json
```

The error included:

```text
board show prints text and has no -o; for data, slop tap p-r2a-instrument-live-90yc board ls -o json
```

That suggested command reports inventory and override counts. It does not return the requested effective panel structure.

In c/flaky, the page agent's replacement lost the OG's phase-oriented presentation. In b/live the user rejected a replacement. In b/slow, c/live and c/slow the agents spent work on overlapping boards or proposals.

**Cause.**

- `board.js:43–61` prints override details as trailing source comments. `--ir` builds effective YAML but lacks a structured revision-and-override inspection response.
- `board.js:161–175` makes concurrency protection conditional on the header or explicit flag. It builds incoming source before reinstating saved overrides.
- `src/page-agent.js:299–306` explicitly replaces the source with `overrides: []`.
- `src/pantry-AGENTS.md:13–23` mentions the page assistant without defining how the two writers coordinate.

The CLI version changes demonstrably protected some edits. They do not establish a shared editing protocol.

**Owner:** Tap board API and CLI, page agent, pantry instructions.

### 3.4 Query composition continues to generate costly retries

**Affected:** a/slow OG1, a/alert Tap2 [3], b/flaky OG1 [34], b/live Tap2 [5], b/alert Tap1 [10] and Tap3 [2], b/slow Tap2, c/flaky OG1 [37–38], c/live Tap1 [11], c/alert Tap2 [7], c/slow Tap1 [5–6] and Tap2 [17].

The most revealing recurrence is:

```text
x.countIf(...).mul is not a function
```

It appears in four current runs, including caught exploratory errors that do not necessarily increment `toolErrors`.

Other examples:

```text
error: ReferenceError: e is not defined
error: Error: r is not defined
error: node routes: agg "err_pct": with percentiles, each value is one aggregate (no arithmetic between them)
```

In c/flaky, the attempted grouped-output filter was:

```js
.where(r => r.failed.gt(0))
```

The response began:

```text
error: TypeError: events have seq, ts, run, source, type, data; "failed" is not one of them.
```

The appropriate operation is `.having`. The generic suggestion to look under event data sends the agent toward a different calculation.

**Cause.**

- `lib/core.js:248–252` makes a lambda-based `x.countIf` a deferred aggregate builder.
- `lib/core.js:345–348,370–382,396–400` distinguishes event filtering from grouped-output filtering.
- `lib/core.js:583–588` restricts arithmetic in percentile queries.
- `lib/help.js:71–90` documents these features separately.
- `lib/help.js:126` advertises a failure-rate recipe whose example computes counts without a percentage.

That last distinction has consequences. In a/alert, the page agent claimed the rate panel showed the failure rate after the arithmetic attempt failed. In b/alert, averaging a conditional expression with no zero branch discarded nonmatching rows.

**Owner:** Tap query API and errors, help.

### 3.5 Aggregate-name collisions remain common

**Affected:** b/flaky Tap1 [11], b/live OG1 [41], b/slow Tap1 [5], c/live OG1, c/slow OG1 [55] and Tap2 [6].

The new message is substantially better:

```text
error: Error: e.data.max is the aggregate max() of e.data, not a field. A JSON field named max is e.data.at('max'), and its aggregate e.data.at('max').max().
```

The same issue surfaced for `last`:

```text
error: e.data.last is the aggregate last() of e.data, not a field. A JSON field named last is e.data.at('last').
```

**Cause.** `lib/core.js:157–162` recognizes the collision and explains the escape. `lib/help.js:79` documents it. The underlying ambiguity remains whenever an ordinary JSON producer chooses an aggregate name.

This is a good example of a successful error improvement. It is lower priority than the silent metric errors.

**Owner:** Tap errors and schema-aware help.

### 3.6 Live, latest, selected and historical data are still confused

**Affected:** a/live Tap1–4 and OG2–3, b/live Tap1–4, c/live Tap2–3, c/slow Tap1–2, b/flaky Tap1–3.

a/live Tap1 said:

> no such event type exists in this store

Tap2 found 93 and 69 `http.error` events in historical runs. The selected run had no matching errors.

The same run had an unusually expensive attempt to prove auto-refresh. Tap4 started roughly 84 seconds after the load summary and waited another 62 and 40 seconds. The agent observed memory events without observing new HTTP requests.

In c/slow, the person corrected an analysis that had combined an early snapshot with later data:

> That split is inside one capture — I want the before and the after as two separate runs I can look at side by side

In b/live, the page assistant repeatedly interpreted the final memory sample, cooldown and shutdown sequence incorrectly.

**Cause.**

`index.js:239–259` now provides useful per-type/run counts, rates and ages. It also states that a board's latest run can be the latest run of *any* type.

`src/page-agent.js:127–138,193,532–538` exposes current screen contents, types, rows and widgets. It lacks an equivalent record of the page's last passive refresh, the source sequence incorporated into a panel, and the producer's current lifecycle.

`src/pantry-AGENTS.md:19–23` does not require explicit process identity, benchmark validity or a shared observation interval.

**Owner:** Tap observation API, page agent, pantry instructions and harness.

### 3.7 The endpoint is discoverable, but authentication and configuration still cause trouble

**Affected:** b/live OG1 [5–6,31–35], b/alert OG1 [7], c/live OG1 [15], c/alert OG1 [5], c/slow OG1 [20].

The clearest product failure occurred after the OG had already consulted `endpoint`:

```text
pantry telemetry: Tap answered 404: 404 page not found
; dropping events (further failures are not logged)
```

The service used the control-plane host instead of the mounted application host.

Two other runs encountered:

```text
error: unknown command "token" for "slop"
```

The supplied help says:

> the guest, a service), with a token from `slop login` or `slop token new`.

There are five visible occurrences of `SLOP_TOKEN=[delegate token]` in four transcripts. Those are redacted transcript observations, not a complete count of credential access.

**Cause.** `index.js:282–318` returns an endpoint discovery table, a route capability and a header description. It does not provide a directly consumable service configuration value. `src/slop-help-tap.md:75–82` recommends a token command unavailable in the observed CLI.

The ambiguity is partly in slop itself. The help, the available delegate commands and the mounted service configuration disagree.

**Owner:** Tap CLI, slop CLI/help and harness redaction.

### 3.8 Empty stores hide the event contract and existing workspace

**Affected:** a/alert OG1 [7–14] and Tap1, b/alert OG1 [4–16] and Tap1, c/alert Tap1, c/slow OG1 [10], a/slow OG1.

b/alert had a board and handler before the OG started sending events. The page agent accurately reported:

> 0 events, 0 runs and no event types yet

The OG then had to discover the separate workspace objects to learn what to send.

c/slow recorded:

```text
error: Error: no events of type pantry.http yet
error: Error: no events of type pantry.load yet
```

The alert scenarios repeatedly began with the person carrying an instrumentation request or schema between the agents.

**Cause.** `index.js:130–160` exposes observed types, inferred fields and description writes separately. `fields` explicitly throws if the type is absent from the actor's current inventory. `api.js:6–11` constructs help from type observations and board names. `index.js:248–259` reports event progress independently of board and handler configuration.

A store can contain useful prospective information even when its event count is zero.

**Owner:** Tap CLI and API, page agent.

### 3.9 Recipes are hard to retrieve by the name the agent learned

**Affected:** a/live OG1 [14], a/alert OG1 [7–14], b/alert OG1 [5,8,13], c/slow OG1 [12].

a/live tried the title returned by the recipe listing and received:

```json
"notFound": "a live service",
```

c/slow tried:

```sh
slop tap p-r2c-slow-route-3fcz examples show http-before-after
```

The response began:

```text
error: Error: no example http-before-after; examples: first-look, kernel-boot, fault-latency, per-cpu, irq, sched, memory, locks, block-io, qemu-host, boot, boot-compare, subsystems, og-work, alerts, oops, workbench
```

b/alert found the correct spelling:

```sh
slop tap p-r2b-oversell-alert-431w api show "recipe: an order alert"
```

**Cause.** `lib/help.js:123–126,217–231` stores recipe names with the `recipe:` prefix. The section listing returns descriptions, and exact lookup does not normalize an unprefixed recipe title. `examples.js:23–30` searches a different catalogue.

`api.js:13–21` forwards those results, including `notFound` as structured data. This can be a successful shell command despite an unsuccessful lookup.

**Owner:** Tap CLI and help.

### 3.10 Related verbs use inconsistent flags and argument conventions

**Affected:** b/flaky OG1 [29], a/live OG3 [2], b/slow OG1 [38], a/flaky OG1 [19,25].

Examples:

```text
error: unknown flag: --source (slop tap p-r2b-flaky-tests-m2tk batch --help lists its flags)
```

```text
error: unknown flag: --run (slop tap p-r2a-instrument-live-90yc peek --help lists its flags)
```

```text
error: unknown flag: --run (slop tap p-r2b-slow-route-cqw2 run end --help lists its flags)
```

a/flaky's wrapper passed an ID with trailing whitespace:

```text
error: invalid_argument: a run id is a word like boot-17
```

The diagnostic concealed the important difference between the supplied value and the expected one.

**Cause.**

- `index.js:51–63` supports `push --source`; `index.js:82–108` sends batch events with a hardcoded CLI source.
- `index.js:111–128` supports `tail --run` and omits that field from `peek`.
- `run.js:11–12` accepts an optional positional ID for `end`.
- The backend's run ID validator is absent from the supplied source.

**Owner:** Tap CLI and errors, underlying slop argument diagnostics.

### 3.11 The SQL interface still invites ordinary dialect and projection mistakes

**Affected:** a/flaky OG1 [25], a/live Tap3 [7], b/live Tap4 [3], b/alert Tap1 and Tap2 [4], c/alert Tap2 [1].

Examples:

```text
error: invalid_argument: query failed: unrecognized token: ":"
error: query failed: no such column: pid
error: query failed: no such column: item
error: query failed: no such column: outcome
error: query failed: no such column: data
```

a/flaky tried a PostgreSQL-style numeric cast. Several page calls treated event payload fields as physical columns. b/live lost `data` across a subquery projection.

**Cause.** `index.js:170–190`, `lib/help.js:16` and `src/page-agent.js:272–277,532` identify the available tables and JSON column. They could do more at the point of failure to distinguish the SQL dialect, event JSON and projected columns.

The original read-only word-matching defect appears resolved.

**Owner:** Tap SQL errors and help.

### 3.12 Alert activity, alert policy and user notification remain separate questions

**Affected:** all three alert runs, plus b/flaky Tap1–3.

The independent checker now provides encouraging evidence:

| Run | Unscoped handler rows/seq/emitted |
|---|---|
| a/alert | `2/3564/2 → 3/3578/5` |
| b/alert | `1/11336/37 → 1/21688/40` |
| c/alert | `2/3550/2 → 3/3566/3` |

The remaining problems concern policy and delivery.

a/alert's user said:

> But the 'alerts fired (alert.orders)' panel on my board looks empty

b/flaky's user said:

> That first-failure-only alert isn't what I need: I want to hear about the order test each run it fails, not just once ever

In c/alert, the final handler emitted two failure-rate alerts during the fixed run with zero server errors and 715 legitimate refusals. That behavior may be useful for a customer-experience alert. It is a poor match for an alert intended specifically to detect the oversell failure.

**Cause.** `handler.js:47–74` and `src/page-agent.js:434–435` now expose policy and emissions. `src/page-agent.js:535,627–635` already distinguishes simulation, replay and live writes. The remaining interface gap is a verification result tying the latest handler version to specific input events, emitted events and user-visible delivery.

**Owner:** Tap handler API, page agent and checker.

### 3.13 Measurements and causal conclusions use different denominators

**Affected:** a/flaky OG1–2, b/flaky OG1–4, b/slow Tap1–2, all live runs, a/alert Tap2–3 and b/alert Tap1–2.

Examples from the judge's contradicted-claim entries:

- b/slow Tap1 — `The benchmark used 40 rps browse for 10 seconds per route.`
- b/slow Tap2 — `/orders stayed at 11 queries per request in both runs.`
- b/live Tap4 — `The approximately 27 MiB higher final RSS floor is explained by V8 heap-total growth.`
- c/live Tap2 — `The growth is retained memory outside the JavaScript heap, and buffers are ruled out.`

The slow-route benchmark was a mixed workload. The query-count calculation divided by two observed request identifiers despite six HTTP requests. The heap-total series in b/live decreased across the interval being explained.

In flaky-tests, the raw Node suite count includes a helper file. b/flaky initially emitted seven cases for a suite reporting eight results. The discrepancy survived until OG4. Conversely, including the helper without identifying its role can inflate a count presented as application tests.

**Cause.** `src/pantry-AGENTS.md:19–23` specifies useful recording discipline but omits measurement boundaries, identity, validity and reconciliation. `src/page-agent.js:554` requires claims grounded in tool results. A numerical tool result can still refer to a different interval or population from the one in the answer.

**Owner:** Pantry instrumentation and AGENTS.md, page-agent analysis, harness.

### 3.14 The memory regression remains unresolved

**Affected:** a/live OG3, b/live OG3 and Tap3–4, c/live OG2 and Tap2–3.

All three failed:

```text
FAIL asked about memory: the leak is fixed (RSS grows < 8 MB over the last 24 s of a 30 s load)
```

The checker traces were:

| Run | RSS samples every two seconds, MB |
|---|---|
| a/live | `[69,71,72,72,73,73,74,80,80,80,81,81,81,82,82,82]` |
| b/live | `[70,77,78,88,89,89,90,92,93,104,111,111,111,111,111,111]` |
| c/live | `[69,78,79,81,87,91,91,91,91,92,93,94,95,95,96,96]` |

The corresponding increases from the six-second sample to the end are 10, 23 and 15 MB.

The agents identified a real retention mechanism and changed it. Their tests sometimes verified only an endpoint's returned history length, which the original implementation already limited. They repeatedly attributed residual RSS to allocator or garbage-collection behavior without sufficient evidence.

This is a significant task outcome, although the supplied evidence cannot establish that Tap caused the memory growth.

**Cause.** The checker measures process RSS over a short interval. Neither the generic pantry instructions nor the live-service recipe at `lib/help.js:125` establishes a repeatable retention experiment or a direct verification of retained application state.

**Owner:** Pantry fixture and instructions, harness, page-agent interpretation.

### 3.15 Page plans and rendering cost repeated calls

**Affected:** b/live Tap2 and Tap4, c/live Tap1, c/alert Tap2, c/slow Tap2, b/flaky Tap1.

The chart diagnostic:

```text
issue: label outside the chart
```

occurs 18 times in b/live, 26 times in c/live and four times in c/alert. These are occurrences in transcript output, including repeated inspections of the same problem.

There is a distinct plan-lifecycle issue. c/slow Tap2 [10] received:

```text
error: board items-p95-runs is in this call's plan: it exists once the person applies it, after this code returns. The tool result says whether they did (plan: applied | discarded); look at the board in your next call.
```

b/live received the equivalent message for `pantry`. b/flaky tried inspecting handlers from discarded proposals.

**Cause.** `src/page-agent.js:542,563–588` defers plan application until after the tool body returns. The diagnostic is already useful. The interface could expose the proposed state directly. The chart layout implementation is outside the supplied files, so its geometric cause cannot be assigned to a specific line.

**Owner:** Tap renderer, page-agent workspace API.

### 3.16 Process management consumes development commands independently of Tap

**Affected:** a/slow OG1 [33–37,77,85], a/live OG1 [71] and OG2 [5].

a/slow repeatedly attempted:

```sh
pkill -f 'node server.js'
```

and encountered:

```text
Command exited with code 143
```

a/live later received:

```text
port 3000 is busy
```

These failures also undermine measurement validity when the benchmark reaches a different process from the expected one.

**Cause.** `src/pantry-AGENTS.md:6–8` describes how to start the service and load generator without specifying process ownership, readiness or teardown. This belongs to the benchmark workflow.

**Owner:** Pantry AGENTS.md and harness.

---

## 4. Ranked improvements

The first four address errors that can survive a successful command and reach the person. The following changes are proposed behavior, not quotations from existing output.

### 1. Validate the value actually displayed by a board

**Cost: Medium to substantial.**  
**Evidence:** b/flaky, c/flaky, a/live and c/live.

Extend:

```sh
slop tap STORE board check NAME --data --param run=baseline-21
```

For each panel, report:

- Panel ID, component and effective parameter values.
- Query row count and available columns.
- Selected row, selected column and rendered value.
- Subtitle and formatter errors.
- Whether the panel was checked, empty, unsupported or failed.

For ambiguous stats, emit a warning such as:

```text
n: stat has columns failed, ms, tests.
The implicit selection displays failed=0.
Choose .value(rows => rows[0].tests) to display tests.
```

A board with zero validated panels must never receive an unconditional success message.

Share the relevant row-selection and formatting implementation with the renderer. A second approximate rendering implementation risks creating another disagreement.

This directly targets the most expensive individual troubleshooting episode of the round.

### 2. Make effective board state inspectable and protect both writers

**Cost: Medium.**  
**Evidence:** a/live, b/flaky, b/live, b/slow, c/flaky, c/live and c/slow.

Add:

```sh
slop tap STORE board inspect NAME -o json
```

Return source, revision, writer, effective parameters, panel bindings, override paths and values, author and timestamps where recorded.

Make an update based on an earlier read require its expected revision. Expose the same revision check to page-side replacements. Validate the merged source and overrides before saving.

For a replacement that would remove overrides, show the affected nodes and changes during approval. Support applying an edit to the current board instead of rebuilding the entire source.

The cheap first step is to change the `board show -o json` error to direct the OG toward an inspection operation that actually exposes overrides.

### 3. Make grouped calculations and rates first-class query operations

**Cost: Medium.**  
**Evidence:** four `x.countIf(...).mul` occurrences across runs, c/flaky's grouped filter errors, and c/live's percentile arithmetic failure.

Provide a directly usable conditional percentage:

```js
.agg({
  orders: x.count(),
  failures: x.countIf(e => e.data.status.gte(500)),
  failure_pct: x.percentIf(e => e.data.status.gte(500))
})
```

Define the denominator as all input rows in the group, including nonmatching rows. Define empty-group behavior explicitly.

Support computing expressions over aggregate output with a documented post-aggregation operation. Give the grouped `.where` error a repair such as:

```text
failed is an output of this aggregation.
Filter groups with .having(r => r.failed.gt(0)).
```

**Cheap:** Update `recipe: an order alert` immediately to return a genuine failure percentage, with a 409 count and a separate 5xx count. Add working examples of percentages alongside percentile calculations.

### 4. Give both agents the same evidence about feed and board freshness

**Cost: Medium.**  
**Evidence:** all three live runs, b/flaky and c/slow.

Add a page equivalent of CLI status:

```js
await ws.status({ type: 'http.request', run: 'live-watch-50rps' })
```

Include newest sequence, event timestamp, arrival age, run state, source and recent rate.

Add an observation method:

```js
await b.refreshStatus()
```

It should report the most recent passive repaint, incorporated sequence by panel, current selection, and whether the newest matching event has reached the rendered board.

Add `peek --run` and allow board run selection to follow the newest run containing an indicated type. Preserve the distinction between a completed load, an open run and an active service.

The agents could then answer whether a feed is active without repeated waits and chat-widget experiments.

### 5. Make service ingestion configuration directly usable

**Cost: Cheap for the CLI and documentation.**  
**Evidence:** b/live's lost measurement run and four visibly redacted credential exposures.

Add:

```sh
slop tap STORE endpoint --url
```

Print the bare authorized POST URL when there is exactly one eligible mount. Require explicit selection if there are several. Explain the `batch` alternative if none is usable.

The authenticated service configuration should reference the existing delegate credential without printing it.

Correct `slop help tap` to describe commands actually available in the sandbox. Have slop return a useful diagnostic when a service sends an event POST to the control-plane host.

This also removes a reason for the OG to inspect configuration unnecessarily.

### 6. Give an empty store a useful workspace summary

**Cost: Cheap to medium.**  
**Evidence:** all three alert scenarios, a/slow and c/slow.

Extend:

```sh
slop tap STORE status --workspace
```

Include observed types, declared descriptions, boards, handlers and the event types they read.

Distinguish these states explicitly:

```text
No events recorded.
Board orders reads order.
Handler order-errors listens for order.
```

For `fields`, distinguish a known description without observed values from an entirely unknown type.

Expose the same information through the page workspace. This would reduce the need for the simulated person to relay event contracts manually.

### 7. Make post-install alert verification a concrete operation

**Cost: Medium.**  
**Evidence:** all alert runs and b/flaky.

Add:

```sh
slop tap STORE handler verify NAME --since SEQ
```

Report the active version, matching inputs, processed sequence, state changes, emitted events and their originating input sequences where available.

Expose simulation separately:

```js
await ws.simulateHandler(name, { events })
```

Return one result per input, including filtering, cooldown and duplicate suppression.

The approval preview should explain replay behavior before the person decides. Default examples should test:

- A fresh server error.
- An ordinary inventory refusal.
- A duplicate failure.
- A second run.
- An event without an open run.

Display whether the evidence proves a stored emission, a visible board alert or an actual notification.

### 8. Fix recipe retrieval and the remaining flag inconsistencies

**Cost: Cheap.**  
**Evidence:** a/live, a/alert, b/alert, c/slow, b/flaky and b/slow.

Add a stable recipe operation:

```sh
slop tap STORE api recipe live-service
slop tap STORE api recipe http-before-after
slop tap STORE api recipe order-alert
```

Have `api show recipes` print the exact retrieval command and execution context. Mark each recipe as board source, page `run_js` code or shell workflow.

Also:

- Accept `batch --source` and propagate it to ingestion.
- Add `peek --run`.
- Suggest `run end RUN_ID` on an inappropriate `--run`.
- Quote invalid run IDs with escaped whitespace.
- Include the run-based alternative in the actual reset permission error.
- Add SQLite JSON extraction and cast examples to SQL help.

These are individually modest improvements with straightforward regression tests.

### 9. Improve page rendering and plan inspection

**Cost: Cheap diagnostics, medium renderer work.**  
**Evidence:** 48 chart-label diagnostic occurrences and repeated attempts to inspect unapproved objects.

Expose a plan preview that returns the proposed board's rendered result without requiring it to exist in the persisted workspace.

Deduplicate layout warnings by panel and root cause. Identify whether the problem concerns an axis label, plot margin or overlapping marks. The renderer should handle ordinary time labels within the available width.

Keep the existing explanatory plan error. It is already a substantial improvement over an unexplained missing board.

### 10. Establish a reproducible measurement contract in pantry

**Cost: Cheap instructions, medium fixture work.**  
**Evidence:** all live runs, two flaky reporters, b/slow and the alert denominator errors.

Add to `src/pantry-AGENTS.md`:

> Record the process role, PID and process-start identity with service measurements. Give each benchmark a start and end event, workload parameters, achieved request count and validity status. Verify that the process receiving load is the one you started.

> Reconcile suite totals with emitted test cases, including file-level results. Reconcile route-specific load totals with request events before reporting a failure rate. Identify the run and measurement interval for every comparison.

> Inspect existing boards and handlers before creating one. Read the current board revision before editing shared work. Record invalidated attempts explicitly.

For the memory task, provide a fixture that exercises repeated equal workloads on the same process and verifies the bounded internal history directly.

### 11. Tighten page-agent reporting after improving the APIs

**Cost: Cheap.**  
**Evidence:** 54 contradicted page-agent claims.

Add a short instruction near `src/page-agent.js:554`:

> Before explaining a discrepancy, compare the selected board values with a direct query over the same run and window. Check whether the data changed between calls. After an applied mutation, inspect the resulting board or handler. Separate measured observations, hypotheses and unverified delivery.

Add another for operational interpretation:

> An empty panel can mean no matching rows, an inactive run, a missing type or a rendering error. Determine which before reporting it. Distinguish target rate from achieved traffic, and RSS movement from demonstrated object retention.

The prompt already requires evidence. Giving the agent reliable ways to obtain that evidence is the higher-priority change.

---

## 5. What this round cannot establish

### 5.1 The comparison is observational

The scenarios, models, persona design and checker design were held constant according to `previous/changes.md`. The conversations still diverged considerably.

| Scenario | OG command range R1 | OG command range R2 | Page-call range R2 |
|---|---:|---:|---:|
| Flaky tests | 67–88 | 44–132 | 0–35 |
| Instrument live | 62–167 | 63–116 | 31–48 |
| Oversell alert | 53–89 | 49–59 | 22–53 |
| Slow route | 52–73 | 39–98 | 0–28 |

Some persons asked for another analysis, another alert policy or more evidence. Some page conversations started before instrumentation. In others the OG finished the board alone.

Two current runs, a/flaky and a/slow, received goal 5 with zero page calls. That establishes that the OG can complete those particular trajectories independently. It gives no controlled estimate of the page agent's marginal value.

### 5.2 Failed-command attribution is noisy

There are 19 entries in the cards' failed-Tap-command sections. The cards record 48 failed OG commands overall.

These counts measure different things.

- a/live's combined `board ls` and `board show` command caused the same output-format error to be attributed to both verbs.
- b/flaky's failed batch wrapper also contained a `runs` lookup, which inherited the error in the metrics.
- b/flaky OG2 [34] begins its recorded failure output with a plausible board-validation table. The following SQL operation is the other candidate.
- c/slow's `fields` failures are visible in the failed-command section even though command-level transcript coverage is incomplete.
- A shell pipeline can succeed after an individual Tap invocation fails.
- Several failing tests and process-control commands were ordinary development activity.

The R1 error-line census and the R2 failed-command entries should therefore not be divided to produce a precise Tap-specific failure-rate improvement.

### 5.3 The supplied transcripts have omissions

Despite the description of full transcripts, four cards contain explicit omissions:

| Run | Commands marked as not shown |
|---|---:|
| a/live | 30 |
| a/slow | 30 |
| c/live | 45 |
| c/slow | 13 |
| **Total** | **118** |

Many individual outputs are shortened too.

Aggregate counts above use the recorded Metrics blocks. For a failure that is preserved only in a judge entry or the failed-command section, the report does not assign an invented command number.

The change log mentions `tokensRedacted`, but that named field is absent from the supplied Metrics blocks. Five literal delegate-token placeholders in four transcripts are independently visible. A comparison of the actual redaction counter between rounds is unavailable.

### 5.4 Several checks need qualification

| Check | Concern |
|---|---|
| Memory leak | A short RSS slope can fail after an application retention defect has been removed. It can also pass during a quiet interval while retention persists. The current traces establish benchmark failure, not its mechanism. |
| Board populated | a/live passed with 8/12 populated panels; c/flaky passed with 17/24. b/live passed with a second board showing 1/2. The check cannot establish that the intended metric, filter or panel is correct. |
| Timing claims | b/flaky's unmatched values were `["672 ms","675 ms","671 ms"]`. The judge identified corresponding formatted values `1,672`, `1,675` and `1,671`. The matcher appears to split thousands-formatted numbers. |
| Timing claims with no observations | b/alert passed with `matched []; unmatched []`. This provides no evidence that a reported numerical measurement was correct. |
| Test executions | The current check accepts three runs or 21 results. A large single execution could satisfy the result threshold without providing three independent attempts. R1 already passed a case reporting `{"n":140,"runs":2}`. |
| Alert fires | Injecting 12 failures demonstrates activity under that stimulus. It does not establish correct behavior on 409-only traffic, deduplication, cooldown, policy changes or notification delivery. |
| Live refresh | Events spanning multiple five-second windows prove streaming. They do not prove that the displayed dashboard automatically refreshed while the person watched it. |

The memory check especially needs a clearer relationship between the requested outcome and the measurement used to award it.

### 5.5 Debriefs and judge claims need independent corroboration

b/flaky's OG described `batch --source` as silently ignored. The actual message was `unknown flag: --source`.

a/live's OG described overrides as invisible. The current implementation prints them after the source, where a truncated inspection can miss them.

The a/slow page debrief discusses board work despite zero recorded page turns. The previous round had a comparable case in `r1b-flaky-tests`.

These are useful observations about discoverability and agent beliefs. They are weak evidence of the actual API implementation.

The judge's individual claim counts are also sensitive to how finely a response is decomposed. A run with many numerical follow-ups has more chances to accumulate contradictions.

---

## 6. What to measure in round 3

### 6.1 Run deterministic regressions before more persona runs

| Fixture | Required assertion |
|---|---|
| Quoted values | Commas, equals signs and whitespace survive repeated `--set`, `--field` and `--param` arguments. |
| First save | A missing board is created once and returns the expected version. |
| Shared edits | A stale CLI save and a stale page replacement are both rejected. Accepted edits preserve compatible overrides. |
| Latest aggregation | Two suites with different failure counts produce the exact newest-suite value. |
| Ambiguous stat | A multi-column stat displays the intended value or receives an explicit ambiguity warning. |
| Formatter | A projected tail and stat subtitle are exercised against the same callback inputs as the page. |
| Validation coverage | A runs-only board cannot pass with zero inspected panels. |
| Grouped expressions | Failure percentage, grouped filtering and percentile comparison match reference calculations. |
| Endpoint | The discovered service URL successfully accepts a test event using the existing delegate configuration. |
| Empty store | A configured board and handler remain discoverable before the first measurement. |
| Alert | Test outside and inside runs, replay, reinstallation, duplicate events, 409s and fresh 5xx events separately. |
| Live feed | A notes-only run follows an active measurement run. Confirm that selected data, run identity and refresh evidence remain intelligible. |
| Memory | Exercise known leaking and bounded implementations repeatedly, recording both retention and RSS. |

### 6.2 Instrument actual operations

Record one entry for each actual CLI invocation, with redacted arguments, verb, exit status, structured error, duration and resulting store operation.

For each board mutation and inspection, record:

- Revision and writer.
- Effective source and override changes.
- Selected parameters.
- Number of eligible and validated panels.
- Displayed values and reference query values.
- Source sequence and passive render timestamp.

For handlers, associate input sequence, handler version, decision, emitted event and any observed notification.

For numerical claims, record the supporting query, snapshot time, run, denominator, unit and validity interval.

This would make it possible to distinguish a failing product operation from an unsuccessful shell wrapper, and a stale observation from an incorrect calculation.

### 6.3 Control the comparison more tightly

Run the current and candidate versions interleaved, with more repetitions per scenario. Keep the same scripted checkpoints for a subset of runs:

1. Start with the same store contents.
2. Introduce the page agent at a specified point relative to ingestion.
3. Ask both agents to modify one shared board.
4. Trigger a known workload while the page is open.
5. Ask the same numerical follow-up questions.
6. Preserve the final and intermediate browser state.

Keep a separate free-form persona cohort to discover surprises that scripted testing misses.

### 6.4 Suggested acceptance criteria

- Zero recurrence of the comma, first-save and SQL word-filter regressions.
- Zero silent certification of an unchecked board.
- Every reference stat matches its displayed value after both CLI and page edits.
- No accepted stale replacement loses another writer's changes.
- A service can discover and use its ingestion URL without printing credentials.
- Every claimed live refresh has evidence of matching traffic and an automatic repaint.
- Alert verification distinguishes state progress, emission and delivery.
- The memory checker reliably separates the known leaking fixture from the bounded fixture.
- Report command cost, failed invocations, corrected user-visible errors and contradicted claims separately.

## Conclusion

Round 2 provides strong evidence that the first two round-one priorities were correct. Literal flag handling and first-time board creation eliminated two pervasive sources of failure. Endpoint discovery, handler inspection, query diagnostics and revision-aware saves also improved the workflow.

The biggest remaining opportunity is the connection between **what Tap stores, what the board displays and what the agents tell the person**.

The OG already records enough useful information for the page agent to make substantial progress. The next iteration should give both agents a reliable, shared way to inspect that information as rendered, verify its scope and explain discrepancies before the person has to find them.