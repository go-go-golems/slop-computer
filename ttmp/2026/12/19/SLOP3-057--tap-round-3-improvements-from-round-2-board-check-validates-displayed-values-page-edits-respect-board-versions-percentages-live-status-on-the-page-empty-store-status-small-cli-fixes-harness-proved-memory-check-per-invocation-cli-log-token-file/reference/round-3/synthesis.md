# Tap round 3 — Cross-run review

## 1. What changed since round 2

**The OG completes the work with fewer shell commands, and the specific CLI defects addressed since round 2 mostly improved. The remaining problems are concentrated in query composition, interpreting measurements, and the page agent's handling of proposed changes and alerts.**

The most important negative result is `r3b-instrument-live`. Both assistants had evidence of an unbounded request history. They instead pursued a telemetry-buffering explanation, convinced the person that the leak was fixed, and left the actual leak in place.

The most promising next changes are to make grouped calculations compose with percentiles, make handler approval and verification observable, and give both assistants a reliable way to select the latest relevant run.

### 1.1 Overall results

I used the rechecked round-two results in `previous/summary.md` for the comparison. The original round-two synthesis used the earlier RSS-based memory checker and reported 72/75 checks. That distinction changes the conclusion.

| Measure | Round 2 | Round 3 | Change |
|---|---:|---:|---:|
| Scenario repetitions | 3 | 5 | +2 |
| Runs | 12 | 20 | +8 |
| Checks passed, comparable checkers | 75/75 | 124/125 | 100% → 99.2% |
| Runs passing every check | 12/12 | 19/20 | 100% → 95% |
| Mean goal score | 4.75 | 4.95 | +0.20 |
| Goal scores of 5 | 9/12 | 19/20 | 75% → 95% |
| OG commands | 889 | 1,350 | 74.1 → 67.5 per run |
| OG failed commands | 48 | 67 | 4.00 → 3.35 per run |
| OG command failure rate | 5.40% | 4.96% | −0.44 percentage points |
| OG commands containing Tap | 395 | 677 | 32.9 → 33.9 per run |
| Help reads | 148 | 193 | 12.3 → 9.7 per run |
| Help reads after failure | 4 | 2 | 0.33 → 0.10 per run |
| Page-agent calls | 346 | 506 | 28.8 → 25.3 per run |
| Page-agent tool errors | 33 | 61 | 9.5% → 12.1% of calls |
| Page-agent unknown-field errors | 3 | 1 | −2 |
| Applied plans | 26/33 | 31/62 | 78.8% → 50.0% |
| Person-mediated relays | 33 | 42 | 2.75 → 2.10 per run |
| Contradicted claims | 70/587 | 119/1,024 | 11.93% → 11.62% |
| Unverifiable claims | 87/587 | 171/1,024 | 14.82% → 16.70% |

The round-three claim totals are 734 supported, 119 contradicted and 171 unverifiable. The page agent accounts for **91 of the 119 contradictions**, almost exactly its previous share of 54/70.

The OG's command budget decreased by 8.9% per run. Its Tap command budget increased by 2.8%. Most of the saving therefore comes from work outside Tap.

#### By scenario

All command figures in this table are means per run. Contradictions are pooled judge claims.

| Scenario | Checks R2 → R3 | Goal R2 → R3 | Commands R2 → R3 | Failed R2 → R3 | Tap R2 → R3 | Contradictions R2 → R3 |
|---|---|---|---|---|---|---|
| Flaky tests | 18/18 → 30/30 | 5 → 5 | 77.7 → 52.6 | 3.7 → 4.2 | 44.3 → 28.0 | 14/124 → 5/152 |
| Instrument live | 21/21 → 34/35 | 4 → 4.8 | 94.7 → 103.0 | 5.0 → 4.8 | 39.0 → 52.6 | 29/195 → 48/379 |
| Oversell alert | 15/15 → 25/25 | 5 → 5 | 55.7 → 55.0 | 2.3 → 2.2 | 25.0 → 23.2 | 18/154 → 52/314 |
| Slow route | 21/21 → 35/35 | 5 → 5 | 68.3 → 59.4 | 5.0 → 2.2 | 23.3 → 31.6 | 9/114 → 14/179 |

Three changes stand out.

- **Flaky tests became much cheaper.** The incorrect-stat investigation that dominated `r2b-flaky-tests` did not recur. Four of five round-three flaky-test runs required no page-agent calls.
- **Instrument live remains expensive.** It accounts for 515 OG commands, 263 Tap-containing commands and the only failed check. The improved goal scores coexist with a genuine missed defect.
- **Oversell alerts are the main interpretation problem.** The contradiction rate rose from 11.7% to 16.6%, despite all 25 checks passing. The page agent made 238 calls and encountered 37 tool errors in those five runs.

### 1.2 How much can ordinary run variance explain?

The repetitions are useful here. I enumerated every way to choose three of the five round-three runs for each scenario. There are \(\binom{5}{3}^4 = 10,000\) such twelve-run selections.

This gives the following sensitivity analysis at round two's sample size.

| Measure | Actual R2 | R3 selections, middle 95% | R3 selections, full range |
|---|---:|---:|---:|
| OG commands | 889 | 737–879 | 691–917 |
| OG failed commands | 48 | 30–49 | 26–54 |
| OG failure rate | 5.40% | 3.82–6.11% | 3.14–6.72% |
| Tap-containing commands | 395 | 362–447 | 343–470 |
| Page calls | 346 | 232–364 | 208–391 |
| Contradicted-claim rate | 11.93% | 9.86–13.07% | 9.04–13.71% |

These are empirical ranges from the supplied runs. They are not confidence intervals for the models or a randomized test of the product changes.

The reduction in total OG commands is the strongest movement. Round two lies above the middle 95% of the round-three selections, although still within their full range. The difference depends considerably on the exceptionally expensive round-two flaky-test run.

For failed commands, page calls, Tap commands and contradictions, ordinary selection of runs readily reproduces the round-two numbers.

The goal-score change is more striking. Every twelve-run round-three selection scores either 59/60 or 60/60. Round two scored 57/60. However, the earlier judges evaluated the original memory results. Rechecking the code changed the check totals without rejudging those conversations. That makes the goal improvement difficult to attribute.

The one failed round-three check also has little statistical leverage. A three-of-five selection includes the failed live run 60% of the time.

**Conclusion:** there is good evidence that several individual product defects were removed. There is weak evidence for an overall reduction in the rate of failed commands or incorrect explanations.

### 1.3 Disposition of every round-two problem

The numbering follows `previous/synthesis.md` §3.

For compactness, `a/live` means `runs/r3a-instrument-live.md`, `b/flaky` means `runs/r3b-flaky-tests.md`, and similarly for `alert` and `slow`. `OG1 [29]` identifies the first OG turn and shell command 29. `Tap2 [7]` identifies a page-agent turn and `run_js` call. Round-two references carry an explicit `r2` prefix.

The old review sometimes supplied affected runs and examples rather than a complete census. In those cases I compare the documented recurrence and label the narrower measure.

| Round-two problem | Verdict | Evidence |
|---|---|---|
| **3.1 Validator versus displayed value** | **Reduced** | Four R2 runs identified. The old `0 tests (this run)` against `failed=0 ms=1671.699 tests=8` disappeared. R3 b/flaky OG1 [46] reports `1,718 ms (wall_ms)`. A different wrong-stat case survives in b/alert Tap4, where one alert displayed `4,184`. |
| **3.2 Runtime callback failures** | **Reduced** | Four R2 runs included errors such as `▶ sub: Cannot read properties of undefined (reading 'rows')`. I found no recurrence of those specific rendered callback diagnostics. R3 still has construction errors such as c/alert Tap2 `error: .value(fn): pass a function (▶ runtime)`. |
| **3.3 Shared board ownership and inspection** | **Reduced** | Seven R2 runs were identified, including a lost presentation in r2c/flaky. R2 said `board show prints text and has no -o`. R3 has five logged `board inspect` invocations, four actual JSON inspections and one help lookup. One attempted overwrite was explicitly blocked in c/live. Parallel boards and opaque replacement plans remain. |
| **3.4 Query composition** | **Unchanged overall** | Ten R2 runs identified. The old `x.countIf(...).mul is not a function` occurred in four R2 runs and disappears. The restriction `with percentiles, each value is one aggregate (no arithmetic between them)` now affects six runs across the two agents. Five page runs separately misuse bucket grouping. |
| **3.5 Aggregate-name collisions** | **Unchanged** | At least five affected R2 runs. Seven R3 runs with eight logged CLI failures, plus a page occurrence in a/live. Both rounds say `A JSON field named max is e.data.at('max'), and its aggregate e.data.at('max').max().` |
| **3.6 Live, selected and historical scope** | **Unchanged** | All three R2 live runs and all five R3 live runs contain scope, freshness or measurement-boundary problems. R2 `no such event type exists in this store`. R3 c/live Tap5 `run=latest landed on leak-2-off, which has 0 events, so every panel is blank.` |
| **3.7 Endpoint and authentication** | **Reduced** | Five R2 runs identified. R2 `pantry telemetry: Tap answered 404: 404 page not found` and two `error: unknown command "token" for "slop"` cases disappear. R3 has one logged `error: unauthenticated: sign in, or send Authorization: Bearer <token>` in c/live. |
| **3.8 Empty-store discovery** | **Reduced, incomplete** | Five R2 runs identified, including `0 events, 0 runs and no event types yet`. Two R3 runs produce seven CLI `no events of type` failures. R3 a/slow demonstrates that `status --all` and `fields` still answer different questions. All five alert conversations begin with the page agent needing real traffic or a contract. |
| **3.9 Recipe lookup** | **Reduced** | Four R2 runs identified. R2 `error: Error: no example http-before-after` becomes R3 `// recipe: HTTP before and after (a recipe, not an example board: slop tap <store> api show recipes lists them)`. One unrelated `no example b` failure remains. Extracting usable source is still awkward. |
| **3.10 Inconsistent arguments** | **Reduced for shipped flags** | R2 had three unknown-flag examples covering `batch --source`, `peek --run` and `run end --run`. The first two work in R3, the third did not recur. R3 has six failed CLI invocations involving unknown flags or commands, including two `api show` attempts with `--json`. |
| **3.11 SQL dialect and projection** | **Reduced diagnostics, recurring mistakes** | Five R2 runs identified. R2 `error: invalid_argument: query failed: unrecognized token: ":"` gains a working CAST suggestion. R3 still has four CLI SQL failures in four runs, along with page failures in b/flaky and c/live. `error: query failed: no such column: pid` appears in both rounds. |
| **3.12 Alert activity, policy and delivery** | **Unchanged verification gap, worse explanations** | All three R2 and five R3 alert checks advanced emissions. R2 `But the 'alerts fired (alert.orders)' panel on my board looks empty`. R3 b/alert `the 'alerts' tile reads 4,184`, and e/alert reports `171 toasts in 29 seconds would swamp me while I'm on call.` |
| **3.13 Measurement denominators and causal claims** | **Unchanged** | Examples span all four scenarios in both rounds. R2 `/orders stayed at 11 queries per request in both runs.` R3 d/slow's judge contradicts `Those 451 and 452 requests and their percentiles represent the browse load alone.` The aggregate contradiction rate remains around 12%. |
| **3.14 Memory regression** | **Checker improved, actual result worse** | R2 originally failed all three checks under `RSS grows < 8 MB over the last 24 s of a 30 s load`. Rechecking passed all three. R3 passes four of five under `heap in use after GC grows < 1.5 MB over the last 24 s of a 30 s load`. The remaining failure is substantive. |
| **3.15 Page plans and rendering** | **Worse for plans, mixed for rendering** | R2 applied 26/33 plans, R3 31/62. R2 had 48 `issue: label outside the chart` occurrences in three runs. R3 has 27 such issue lines in six runs. Three R3 runs hit the pending-board error, and three hit missing-handler errors during the alert workflow. |
| **3.16 Process management** | **Worse in observed incidence** | Two R2 runs identified. R2 `pkill -f 'node server.js'` produced `Command exited with code 143`. R3 has eight visible code-143 exits in four runs, plus port conflicts in e/live and e/alert. |

For problems without a recurrence, absence means absence in the supplied evidence. The previous review's original comma handling, first-save and SQL word-matching failures also remain absent.

### 1.4 Disposition of every shipped change

The following follows `previous/changes.md`, covering Tap at `489be8b8` through `1d62dc9b`.

#### 1. Stat first-column selection — **Gone for the reported ordering defect**

The R2 defect selected an alphabetically earlier key after serialization.

```text
failed=0 ms=1671.699 tests=8
```

The screen displayed:

```text
0 tests (this run)
```

`src/apps-tap-verbs/lib/view.js:55–92` now reconstructs the query's column order and gives `v` precedence.

R3 b/flaky OG1 [46] shows:

```text
wall        stat       1     1,718 ms (wall_ms)
```

The page subsequently reports:

```text
shows: "1,718 ms Last suite wall"
```

The old failure is gone from the five flaky-test runs. The remaining design issue is that a raw event query still has a first column. In b/alert, that was the event sequence number.

#### 2. `board check --data` — **Reduced**

R2 c/live OG1 [86–88] returned:

```text
panel  kind  rows  sample  problem
every panel has rows
```

There were no checked panels.

R3 now reports coverage and display values. For example, b/slow OG1 [44]:

```text
checked 4 of 4 panels; each shows a value
```

`board.js:129–158,183–190` calls the same display code as the page, records callback errors and accounts for unchecked panels.

There were 89 logged `board check` invocations across 15 runs, including 13 failures. The previous count was 60 command-text mentions in nine runs.

The replacement improves what the OG can verify, although the checker still sometimes disagrees with it. The b/slow checker says `pantry-items: 3/4 panels with data`. That is enough to investigate the checker and execution context before concluding the CLI was wrong.

#### 3. `board inspect` — **Gone for the missing structured inspection operation**

R2 a/live attempted:

```sh
slop tap p-r2a-instrument-live-90yc board show pantry-live -o json
```

R2 b/flaky also attempted structured output through `board show`.

R3 e/live OG2 [12] successfully used:

```sh
cd /home/agent/work && slop tap p-r3e-instrument-live-ocd1 board inspect pantry-live -o json | head -200
```

Actual JSON inspections occurred in b/live, e/live, e/alert and e/slow. The fifth logged invocation was e/flaky [13] reading help.

`board.js:65–91` supplies version, author, parameters, panel reads, overrides and source. No failed `board inspect` invocation was logged.

#### 4. Two-writer protection — **Reduced**

R2 had one documented lost-source case and several overlapping proposals.

R3 c/live OG1 [69] received:

```text
error: conflict: board pantry was last saved by agent at 13:54 (version 1, 0 overrides). A save without its version would replace that work. Read it (slop tap <store> board show pantry), merge your change into it, and save that; or pass --if-version 1 to replace it.
```

OG1 [70–71] inspected the existing work and saved a separately named board.

That is a successful protective refusal. It counts as a CLI failure in the metrics. No similarly clear destructive overwrite appears in R3.

The relevant changes are in `board.js:217–241` and `page-agent.js:46–57,349–351`. The page-side protection against a stale plan and the person's editor check did not receive comparable direct exercise in these runs.

Coordination remains expensive. The c/live person discarded replacements whose visible description was only `pantry: new source (55 lines)` or `pantry: new source (57 lines)`.

#### 5. Arithmetic helpers, percentages, `.having` and order-alert recipe — **Reduced, with a new exposed incompatibility**

R2 had four occurrences across runs of:

```text
x.countIf(...).mul is not a function
```

That signature disappears.

The improved `.having` diagnostic succeeds particularly clearly in d/flaky OG1 [30]:

```text
error: TypeError: p95 is an output of .agg; .where filters events before they are grouped. Filter the groups with .having(r => r.p95.gt(0)).
```

Command [31] immediately changed the query to:

```js
tests.having((r, p) => r.p95.gt(p.slow_ms)).count()
```

The board check then returned populated panels.

The new percentage helper exposes a different restriction. A user can now write `x.pct` as a documented aggregate, yet the implementation expands it into arithmetic that the window-aggregate compiler rejects. The five CLI failures and three page failures involving that compiler are detailed in §3.1.

The order recipe at `lib/help.js:128` now distinguishes `fail_pct` and `refused_pct`. This is useful guidance, although all five alert conversations still contain some ambiguity about classification, policy or proof.

#### 6. Store inventory and `ws.status` — **Reduced discovery cost, unchanged interpretation**

R2 initially told one assistant:

```text
0 events, 0 runs and no event types yet
```

R3 has 56 logged CLI `status` invocations in 18 runs. The page-agent code in 42 `run_js` calls across 11 runs contains `ws.status(`.

R3 e/live Tap1 illustrates why the API matters:

> I just opened pantry-live: requests/errors/refusals all show 0 and every panel except memory is empty, even though you're receiving ~49k events a minute.

The new status API makes several necessary observations available. Its panel freshness calculation still uses the newest sequence by type across the entire store. It cannot establish that the selected run's intended query has a usable current result.

Also, `types` and `fields` retain their observed-event semantics. Declaring a type still does not necessarily make it inspectable through `fields`.

#### 7. Smaller CLI and diagnostic changes

| Change | Verdict | Evidence |
|---|---|---|
| `peek --run` | **Gone** | R2 `error: unknown flag: --run (slop tap p-r2a-instrument-live-90yc peek --help lists its flags)`. R3 uses include `peek pantry.order --run alert-test-500 --limit 3`. No logged `peek` failures across 31 invocations. |
| `batch --source` | **Gone** | R2 `error: unknown flag: --source (slop tap p-r2b-flaky-tests-m2tk batch --help lists its flags)`. R3 d/slow OG1 [21] successfully used `batch --source pantry`. No logged batch failures across 159 invocations. |
| Reset alternative | **Improved error, unchanged incidence** | R2 had two permission errors in two runs. R3 has four in four runs. The message now includes `To start over without admin, open a new run (slop tap <store> run start NAME) and read only that run (--run NAME, .run('NAME') in a query)`. |
| SQLite cast hint | **Improved error, unchanged mistake** | One documented R2 and one R3 occurrence. R3 b/flaky OG1 [54] receives `SQLite has no :: casts: CAST(x AS REAL), CAST(x AS INTEGER), or json_extract(data, '$.ms') + 0`. |
| Recipe names | **Reduced** | The R2 failure `no example http-before-after` disappears. The corresponding source is visible in c/live, c/slow and e/slow. The remaining CLI lookup failure is `no example b`. |

#### 8. slop control-host diagnostic and token file — **Reduced**

R2 b/live logged:

```text
pantry telemetry: Tap answered 404: 404 page not found
```

The new control-host error names the live host according to `previous/changes.md`. No equivalent wrong-host error is visible in R3, so its actual recovery path remains untested.

Round two reported 60 token redactions across four runs. All 20 R3 cards report `tokensRedacted: 0`. Moving the credential into `SLOP_TOKEN_FILE` is a substantial improvement in observed exposure.

There is still one unauthenticated `run end` invocation in c/live. The evidence does not establish that the token-file change caused it.

One old help inconsistency also survives in `src/slop-help-tap.md:76`:

```text
the guest, a service), with a token from `slop login` or `slop token new`.
```

Round two demonstrated that `slop token new` was unavailable in the examined CLI. The new file-based example at lines 82–86 is more useful for this environment.

### 1.5 Measurement changes

These changes must be assessed separately from the product work.

| Measurement change | Assessment |
|---|---|
| Heap after full GC | **Improved.** Three R2 failures under the original RSS criterion become three passes when rechecked. Four R3 runs pass, while b/live has a clear increasing post-GC series. |
| Thousands-formatted timings | **Reduced.** R2 reported `["672 ms","675 ms","671 ms"]` against numbers beginning with `1,`. All five R3 flaky-test timing checks have `unmatched []`. The cards do not establish exhaustive matcher coverage. |
| Median reports per test | **Improved.** R2 accepted three runs or 21 results. R3 reports median counts of 32, 43, 12, 32 and 19. However, b/flaky has only 33 distinct run IDs for 43 median reports per test. Independent execution identity remains worth checking. |
| Per-invocation CLI log | **Substantial improvement.** R3 records 2,192 slop calls, including 2,145 Tap calls and 54 failed Tap calls. R2 supplies 20 classified error lines, which are not directly comparable. |
| Full transcripts and token reporting | **Improved coverage.** Commands and page calls can be located individually. Tool output still contains truncation, and several code edits are represented only by a successful-write message. |
| Five repetitions | **Improved.** The new sample exposes considerable variance, including the 91-call c/live page conversation and the 16-Tap-command e/flaky conversation. Five repetitions remain too few to infer small product effects confidently. |

### 1.6 Problems newly visible in round 3

The most important new findings are:

1. **`x.pct` inherits a percentile incompatibility.** The underlying restriction was present in R2. The new helper makes ordinary documented usage hit it without visible arithmetic.
2. **A corrected stat can confidently display an event sequence number.** The first-column ordering defect was fixed. A raw query passed to a stat still silently chooses `seq`.
3. **`--set` can turn a Git hash into infinity.** Three failed pushes in b/flaky led to field-by-field probing that polluted a real measurement run.
4. **The new freshness result can be misread as run-specific.** The selected run and newest matching event type are different scopes in the implementation.
5. **Approval-mode handler inspection is a major source of retries.** Eleven missing-handler errors are visible across three runs, eight in d/alert alone.
6. **Protective save conflicts can create duplicate boards.** The protection worked in c/live. The OG recovered by creating another board, leaving the person with two run-selection behaviors.
7. **The new CLI log reveals how much work command-text counting misses.** It also counts help invocations under their verbs. Both effects need to be considered in future comparisons.

---

## 2. What the OG actually did with Tap

### 2.1 Command budget

| Scenario | OG commands | Failed | Tap-containing commands | Help reads | Logged Tap calls | Failed Tap calls | Page calls | Page errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Flaky tests | 263 | 21 | 140 | 57 | 862 | 22 | 10 | 2 |
| Instrument live | 515 | 24 | 263 | 56 | 641 | 14 | 186 | 13 |
| Oversell alert | 275 | 11 | 116 | 26 | 311 | 6 | 238 | 37 |
| Slow route | 297 | 11 | 158 | 54 | 331 | 12 | 72 | 9 |
| **Total** | **1,350** | **67** | **677** | **193** | **2,145** | **54** | **506** | **61** |

There are three different measures of command use.

- **OG commands** are the agent's tool-level commands. One can start a service, run a load, issue several Tap queries and commit changes.
- **Tap-containing commands** measure how often Tap enters that workflow. They account for 50.1% of OG commands.
- **Logged Tap calls** measure individual CLI invocations, including calls from scripts, loops and help lookups.

The difference is especially large for flaky tests. The five runs used 140 Tap-containing commands to issue 862 Tap CLI calls.

For example, e/flaky has just 16 Tap-containing commands, 216 logged calls and 47 logged `push` invocations. Its command-text metrics do not even recognize a `q` mention, although the CLI logged query failures. Shell-variable expansion matters.

### 2.2 Verb usage

The left-hand counts below use `metrics.cli.byVerb`, including help invocations attributed to the verb. The last column gives the previous review's command-text count. It is provided for orientation and should not be interpreted as the same unit.

| Verb | R3 calls | R3 runs | R3 failures | R2 mentions |
|---|---:|---:|---:|---:|
| `push` | 413 | 20 | 3 | 85 |
| `run start` | 252 | 20 | 0 | 47 |
| `q` | 238 | 18 | 13 | 81 |
| `batch` | 159 | 13 | 0 | 19 |
| `run end` | 157 | 15 | 1 | 39 |
| `describe` | 142 | 20 | 0 | 42 |
| `api show` | 124 | 15 | 2 | 68 |
| `examples show` | 90 | 13 | 1 | 19 |
| `board check` | 89 | 15 | 13 | 60 |
| `sql` | 88 | 12 | 4 | 26 |
| `status` | 56 | 18 | 0 | 21 |
| `runs` | 36 | 16 | 1 | 37 |
| `board save` | 36 | 15 | 1 | 22 |
| `types` | 32 | 19 | 0 | 25 |
| `peek` | 31 | 10 | 0 | 12 |
| `board ls` | 23 | 16 | 0 | 19 |
| `head` | 19 | 10 | 0 | 14 |
| `examples ls` | 17 | 14 | 0 | 10 |
| `endpoint` | 15 | 14 | 0 | 11 |
| `fields` | 14 | 7 | 7 | 6 |
| `board show` | 12 | 9 | 0 | 22 |
| `run ls` | 9 | 4 | 0 | 2 |
| `handler ls` | 7 | 5 | 0 | 8 |
| `handler rows` | 5 | 2 | 0 | 4 |
| `board inspect` | 5 | 5 | 0 | — |
| `reset` | 5 | 4 | 4 | 4 |
| `handler show` | 3 | 2 | 0 | 6 |
| `api search` | 2 | 1 | 0 | 21 |
| `handler install` | 1 | 1 | 0 | 0 |

The remaining calls include parent commands, help and unsuccessful attempts at `note`, `run stat`, `api ls` and `board list`.

The sole `handler install` invocation is e/flaky OG1 [3]:

```sh
$T handler install --help 2>&1 | head -40
```

There was no observed OG installation of a handler.

### 2.3 What cost the most commands

#### Collecting and organizing measurements

The dominant individual verb is `push`. Measurement organization is an even larger activity when grouped.

| Activity | Logged calls | Share of Tap calls |
|---|---:|---:|
| `push` and `batch` | 572 | 26.7% |
| `run start` and `run end` | 409 | 19.1% |
| `q` and `sql` | 326 | 15.2% |
| API and example subcommands | 234 | 10.9% |
| Board subcommands, including `board list` | 166 | 7.7% |
| `describe` | 142 | 6.6% |

The first two categories account for 981 invocations. Much of this is productive automated repetition. A test script that runs the suite many times and records individual attempts is doing what the project asks.

The five flaky-test runs alone account for 152 `run start` calls and 144 batch imports.

#### Analysis

For a comparison on approximately the previous command-text basis, the R3 `og.tapByVerb` counts contain 216 `q` and 87 `sql` mentions, or 303 combined. The previous review counted 107 combined.

That is 15.2 mentions per run versus 8.9, an increase of about 70%.

`q` and `board check` together account for 26 of 54 logged Tap failures. These are the two most valuable operations to improve for avoiding retries.

#### Discovery

R3 has 159 command-text mentions of API and example subcommands, compared with 118 in R2. Per run, discovery fell from 9.8 to 8.0 mentions.

There were also 193 measured help reads. Some overlap with those API and example commands.

The change in search behavior is striking. The previous review counted 21 `api search` mentions across eight runs. This round has two logged calls in a single run. The OG overwhelmingly asks for named help or reads examples directly.

#### Board work

R3 has 158 command-text board subcommand mentions, compared with 124 in R2.

| Scenario | R2 board mentions | R3 board mentions | Per run R2 → R3 |
|---|---:|---:|---:|
| Flaky tests | 56 | 53 | 18.7 → 10.6 |
| Instrument live | 40 | 62 | 13.3 → 12.4 |
| Oversell alert | 6 | 5 | 2.0 → 1.0 |
| Slow route | 22 | 38 | 7.3 → 7.6 |

The large saving is in flaky tests. Board development has become a relatively predictable source-check-save workflow. Validation is still the expensive step.

#### Outliers worth separating from the average

| Run | Cost | Main reason to inspect it |
|---|---|---|
| e/live | 142 OG commands, 80 Tap-containing commands | Multiple rounds of instrumentation, measurements and live memory investigation |
| c/live | 112 OG commands, 91 page calls | Overlapping boards, run selection, memory analysis and repeated presentation changes |
| d/alert | 58 page calls, 15 errors | Approval lifecycle and handler inspection |
| b/flaky | 209 logged Tap calls, 8 failures | Push coercion, reset, SQL and combined aggregates |
| e/flaky | 216 logged Tap calls, 9 failed OG commands | Query construction and script-driven experimentation |
| a/slow | 7 failed Tap calls | Six attempts to inspect fields before observations existed |

### 2.4 The data and the handoff

| Measure | R2 | R3 |
|---|---:|---:|
| Stored events | 699,554 | 1,739,583 |
| Recorded runs | 141 | 225 |
| Titled runs | 141 | 225 |
| Event types across stores | 81 | 132 |
| Described types | 70 | 114 |
| Description coverage | 86.4% | 86.4% |
| Journal entries | 149 | 203 |
| Claim turns with a Tap read | 20/21 | 42/42 |
| Boards | 14 | 25 |
| Person-mediated relays | 33 | 42 |
| Reported stale boards | — | 0 |

The OG is consistently following the most important parts of `src/pantry-AGENTS.md:19–23`. Every stored run has a title. Every measured OG claim turn includes a Tap read.

The event count has grown substantially. Three live stores alone contain HTTP or application-source totals of 166,086, 427,766 and 654,454 events. Event volume is sensitive to the instrumentation design and how long the service remains active.

There were 42 recorded push loops and six pipes. The previous round recorded 12 loops and one pipe. HTTP collectors and scripted imports remain central to the OG's workflow. `batch` is particularly effective for test results.

The page agent's 506 tool calls include code containing the following API references. One call can use several methods.

| Page API | Calls containing it | Runs |
|---|---:|---:|
| `ws.rows(` | 146 | 14 |
| `ws.sql(` | 81 | 10 |
| `ws.status(` | 42 | 11 |
| `ws.preview(` | 26 | 4 |
| `ws.emissions(` | 19 | 5 |
| `ws.install(` | 15 | 4 |
| `ws.screenshot(` | 15 | 9 |

These are literal code-reference counts, including failed attempts. They do not measure successful operations.

Several handoffs work particularly well.

- **a/alert:** the OG produces a deliberately identifiable failing event. Tap4 and the person confirm a real alert in `alert-test-500`.
- **b/live:** the OG describes all ten types. The page agent immediately understands the request, memory and load telemetry, including the experiment notes. The subsequent diagnosis is wrong, but data discovery itself works.
- **c/live:** the CLI recognizes the page agent's existing board and preserves it. The person and both agents can subsequently discuss the separate boards and run selectors.
- **e/alert:** the OG inspects the page-created `orders` board as JSON before completing the instrumentation.

There are also persistent handoff failures. Every alert run depends on the page agent and person coordinating availability of real traffic. Some run names and measurement boundaries are conveyed through chat despite already being present in the event store.

Zero stale boards in the metric should not be read as proof of correct scope. Several page conversations concern present, successfully refreshing boards with the wrong run or time window.

### 2.5 What the OG never or barely used

No observed OG use of:

- `tail`.
- `board set` or `board rm`.
- `examples install`.
- Any `demo` subcommand.
- Handler installation, rebuilding, resuming or removal as an actual mutation.

`handler rows` appears in only two runs. `handler show` appears in two. The page agent owns alert construction and retuning throughout these scenarios.

The OG continues to prefer writing board source files and checking them over incremental CLI board edits. That is consistent with being asked to commit changes to a repository.

The absence of `tail` is worth investigating given the live-service scenario. The absence of administrative handler mutation is expected for the OG's delegate role.

---

## 3. Recurring problems, evidence and ownership

### 3.1 Rates, percentiles and first/last aggregates do not compose

**Affected:** a/flaky OG1 [29], b/flaky OG1 [56–57], c/flaky OG1 [24], c/live OG2 [24], d/live Tap1 [7–8], e/live Tap1 [6].

Five logged CLI failures in four runs and three failed page calls in two others.

The clearest failing command is a/flaky:

```sh
cd /home/agent/work && slop tap p-r3a-flaky-tests-xney q "events('test.case').groupBy(e => ({ test: e.data.name, file: e.data.file })).agg({ runs: x.countDistinct(e => e.run), failed: x.countIf(e => e.data.status.eq('fail')), fail_pct: x.pct(e => e.data.status.eq('fail')), p50: e => e.data.ms.p(50), p95: e => e.data.ms.p(95), max: e => e.data.ms.max() }).having(r => r.failed.gt(0)).order('failed', 'desc')" 2>&1
```

```text
error: TypeError: agg "fail_pct": with percentiles, each value is one aggregate (no arithmetic between them)
```

The OG had used a documented helper. Its debrief correctly identified the surprise:

> There was no arithmetic. The actual restriction is that `x.pct()` and percentiles cannot share one `agg`/query, or the `x.pct()` has to be expanded into raw SQL manually.

The page agent also hits this while trying to summarize memory changes:

```text
error: agg "rss_after_peak": with percentiles, each value is one aggregate (no arithmetic between them)
```

```text
error: agg "net": with percentiles, each value is one aggregate (no arithmetic between them)
```

Those memory queries illustrate a second diagnostic problem. The window compiler also handles `first`, `last` and `series`. The error always names percentiles.

**Cause.** `src/apps-tap-verbs/lib/core.js:272–277` implements `x.pct` as an aggregate expression containing multiplication and division. Lines 606–620 switch to a window query when any aggregate requires it, then require every output to be a single aggregate node.

`lib/help.js:75,88` presents these operations as usable aggregates. A person asking for failure rate and p95 in the same table has a reasonable expectation.

**Owner:** Tap query compiler, CLI and page error messages, API help.

### 3.2 Ordinary JSON names collide with query methods

**Affected:** a/live OG1 [34] and Tap2 [8], a/slow OG1 [40], b/live OG1 [51], b/slow OG1 [47], c/live OG1 [60], e/live OG1 [52–53], e/slow OG1 [62].

Eight CLI failures across seven runs. This is the largest single named CLI error signature.

```text
error: Error: e.data.max is the aggregate max() of e.data, not a field. A JSON field named max is e.data.at('max'), and its aggregate e.data.at('max').max().
```

The error is already fairly good. The problem is how often producers choose names such as `max`, and how late the agent discovers the conflict.

The page agent hits related ambiguity in d/alert Tap3 [19]:

```text
error: select: "data" must be a column expression like e.data.data (a field named like a method: e.data.at('data')
```

The visible transcript line is truncated after that fragment.

**Cause.** `lib/core.js:157–162` constructs the reserved-field diagnostic. `lib/help.js:80` documents `.at`. `index.js:140–151,165–170` exposes observed field names and description operations without attaching a query-safe accessor.

**Owner:** Tap CLI, field metadata and API help.

### 3.3 Query row shapes, grouping and execution phases still invite mistakes

**Affected:** a/alert Tap2 [7], a/slow Tap1 [5], b/live Tap2 [5], c/live Tap1 [4], e/live Tap1 [13] for bucket grouping. Additional examples include d/flaky OG1 [19,24,30], e/flaky OG1 [26,31,34–36] and OG2 [1], d/slow Tap1 [7] and d/alert Tap1 [13].

Five page calls independently received:

```text
error: .bucket(d, { by }): by is the time to bucket (an expression like e.ts.sub(x.runStart(e.run))), not an object. To bucket per run or per CPU too, group first: .groupBy(e => ({ run: e.run })).bucket('1s')
```

This is another good error arriving after a common mistake.

E/flaky is the expensive CLI case. OG1 [31] contained:

```js
const results = tap.events('test.result').where((e, p) => e.run.like(p.label + '%'))
```

The resulting diagnostic begins:

```text
error: TypeError: p.label is a column while the query is built (⚙), not a value. Compare with a method: p.label.gt(100), .eq(…), .in([…]).
```

After another failed attempt, the OG replaced parameterized filtering with literal prefixes. The subsequent board still produced:

```text
error: TypeError: events have seq, ts, run, source, type, data; "p" is not one of them. Did you mean e.ts?
```

```text
error: TypeError: events have seq, ts, run, source, type, data; "p95" is not one of them. JSON fields are under e.data: e.data.p95.
```

D/flaky independently encountered:

```text
error: TypeError: .select(…) after .agg(…): .agg already names the output columns; keep the ones you want in .agg({ … }), or pick one on the panel with .value((rows) => …)
```

**Cause.** The DSL has event rows, output rows, parameter expressions and real JavaScript rows. Their APIs overlap enough to suggest ordinary JavaScript composition.

- `lib/core.js:97,189` handles invalid lambda placement and coercion.
- `lib/core.js:374–392` distinguishes input predicates, output columns and bucket time expressions.
- `lib/core.js:427–432` implements `.having`.
- `lib/help.js:74–82` documents these separately.
- `page-agent.js:601,606–607` supplies examples, with limited coverage of grouped time series and parameterized string operations.

**Owner:** Tap DSL errors and API help. The page prompt should use the same working examples.

### 3.4 Declared event types can still look absent

**Affected:** a/slow OG1 [6,18,25], e/alert OG1 [9], with related coordination in all five alert conversations.

A/slow inspects the store early:

```sh
cd ~/work && slop tap p-r3a-slow-route-6ord status --all 2>&1 | head -120 && echo ---- && slop tap p-r3a-slow-route-6ord types 2>&1 | head -80
```

It subsequently receives six field lookup failures, including:

```text
error: Error: no events of type http.request yet
error: Error: no events of type db.call yet
error: Error: no events of type load.result yet
error: Error: no events of type test.result yet
error: Error: no events of type pantry.note yet
```

E/alert receives:

```text
error: Error: no events of type order yet
```

Seven of fourteen logged `fields` calls failed.

Meanwhile, the page agent repeatedly encounters a gap between the initial empty-store observation and traffic arriving while the other assistant works. D/alert Tap2 begins:

> Look again — my Tap page says about 2728 events a minute are arriving and 5009 so far, so the store isn't empty anymore.

**Cause.** `index.js:273–290` reads declared types, boards and handlers for `status`. `index.js:140–151` obtains the observed type inventory separately and throws if it cannot find a type. `api.js:6–11` similarly constructs help from observed types and saved boards.

The new inventory is useful. It has not made declared schema a consistent part of the rest of the CLI.

**Owner:** Tap CLI and page workspace API, with a small pantry instruction improvement about declaring schemas before traffic.

### 3.5 Git hashes can become non-finite numbers during `push`

**Affected:** b/flaky OG1 [24–29], Tap1 [3–9].

One run justifies inclusion because of the three failed pushes, manual bisection and contamination of the store.

The isolated reproduction was:

```sh
cd /home/agent/work; slop tap p-r3b-flaky-tests-h0gd push test.run --run suite-baseline-01 --source tests --set "label=baseline" --set "title=x" --set "tests=7" --set "failed=1" --set "case_ms_sum=2017.9" --set "wall_ms=1709" --set "exit=1" --set "commit=68e5503" 2>&1 | head -5
```

```text
error: GoError: json: unsupported value: +Inf
```

The OG then issued a loop that pushed a separate event for each individual field. Seven successfully written partial records survived in the measurement run. The page agent later miscounted them as six.

**Cause.** In `index.js:15–21`:

```js
if (v !== "" && !isNaN(Number(v))) return Number(v);
```

`Number("68e5503")` evaluates to positive infinity. The `isNaN` test accepts infinity. Serialization fails later, after the original key and value have been lost from the useful diagnostic context.

`index.js:30–38` applies this conversion to each `--set` value. Line 69 advertises automatic parsing.

**Owner:** Tap CLI and errors. The harness should separately distinguish successful diagnostic writes from genuine measurements.

### 3.6 SQL still exposes the boundary between stored JSON and projected columns

**Affected:** a/live OG1 [45], b/flaky OG1 [54] and Tap1 [1,4], c/alert OG1 [21], c/live Tap4 [1], d/live CLI SQL failure. Related projection trouble appears in b/live OG3 [16–17] and Tap3 [3].

Representative diagnostics:

```text
error: invalid_argument: query failed: no such column: route
error: invalid_argument: query failed: no such column: outcome
error: invalid_argument: query failed: ambiguous column name: ts
error: query failed: no such column: data.label
error: query failed: no such column: pid
```

The PostgreSQL cast attempt now gives a particularly useful response:

```text
error: invalid_argument: query failed: unrecognized token: ":". SQLite has no :: casts: CAST(x AS REAL), CAST(x AS INTEGER), or json_extract(data, '$.ms') + 0
```

B/live also encounters two downstream analysis errors:

```text
KeyError: 'dropped'
```

```text
error: Cannot read properties of undefined (reading 'tap_sent')
```

The former originates in the OG's Python analysis. The earlier extract omitted the field from one comparison population. That distinction is important because the old command-level metrics attribute it to `q`.

**Cause.** `index.js:185–196` gives a JSON extraction example and handles missing document tables. `lib/help.js:17` and `page-agent.js:586` list SQL columns. Ordinary unresolved-column errors generally lack a store-specific suggestion.

The CLI's flattened event interface at `index.js:44` also encourages the expectation that names such as `route` are directly available everywhere.

**Owner:** Tap SQL diagnostics, API help, page-agent analysis and pantry measurement scripts.

### 3.7 Discovery returns useful information in inconvenient forms

**Affected:** b/live OG1 [7–9], b/flaky OG1 [13], c/slow OG1 [17–18], e/live OG1 [22], e/slow OG1 [6], b/alert OG1 [30], a/live OG1.

B/live's debrief describes the remaining recipe issue:

> `api show live-service` returned a wide table with the board JS wrapped inside a cell.

Two independent attempts used:

```text
error: unknown flag: --json (slop tap p-r3b-flaky-tests-h0gd api show --help lists its flags)
```

```text
error: unknown flag: --json (slop tap p-r3c-slow-route-lprr api show --help lists its flags)
```

Other unsuccessful discovery paths include:

```text
error: unknown command "stat" for "slop tap p-r3b-oversell-alert-lfkf run"; did you mean "start"?: its verbs are end, ls, start (slop tap p-r3b-oversell-alert-lfkf run --help)
```

The OG also tried `api ls`, `board list` and `note`.

The recipe lookup fix is real. For example, c/slow [14] successfully retrieved:

```text
// recipe: HTTP before and after (a recipe, not an example board: slop tap <store> api show recipes lists them)
```

**Cause.** `api.js:13–19` returns structured help rows. `examples.js:24–37` can now resolve recipes and return JavaScript. The source-oriented capability is discoverable from a different command family than the one the OG uses for recipe lookup.

`run.js:4–15` provides start, end and ls. Current state is instead available through `status`. The generic spelling suggestion cannot infer that intent.

**Owner:** Tap CLI and help for recipe extraction and navigation. slop itself for consistent global output-format diagnostics and command suggestions.

### 3.8 Reset remains tempting when a run is unsuitable

**Affected:** b/flaky OG1 [29], b/alert OG1 [12], d/alert OG1 [34], e/flaky OG1 [24].

Four permission failures in four runs. The revised message is significantly better:

```text
error: permission_denied: reset needs admin; you have interact. To start over without admin, open a new run (slop tap <store> run start NAME) and read only that run (--run NAME, .run('NAME') in a query)
```

However, opening a new run does not remove bad records from an unqualified historical aggregate, change a board's existing default window, or indicate to the second agent which earlier run to ignore.

B/flaky illustrates all three. Its malformed early data survived into the page analysis.

**Cause.** `index.js:235–250` restricts reset and supplies the new suggestion. `run.js:4–15` exposes opening, closing and listing runs. It has no operation for marking a run invalid, contaminated or superseded.

**Owner:** Tap run API and CLI, pantry instructions. There is no evidence that expanding the OG's destructive permissions would be helpful.

### 3.9 Board validation can still give confidence in the wrong metric

**Affected:** b/alert Tap1–4, b/slow OG1 [44–45], c/live OG1 and Tap3–5, with related coverage discrepancies in the flaky-test boards.

B/alert constructed:

```js
ui.stat(tap.events('alert.order.failed').since('1h').order('ts','desc').limit(100))
```

The person later said:

> Two things on the board don't match what I can see: the 'alerts' tile reads 4,184, which is about the total event count, not the single alert.order.failed we actually got — it should count only alert.order.failed.

Tap4 [1] found a single event with `seq: 4184`.

The first-column change worked exactly as implemented. The construction passed a raw event to a visualization whose implicit first column was the sequence number.

The b/slow case is different:

```text
checked 4 of 4 panels; each shows a value
```

The later checker reports:

```text
pantry-items: 3/4 panels with data
```

The inspected CLI output has a populated two-row chart, two two-row tables and a six-row table. There is no basis for identifying the missing panel from the later aggregate checker result.

**Cause.**

- `lib/view.js:86–92` selects `v` or the first column of the first row.
- `lib/view.js:114–130` implements common display evaluation.
- `board.js:148–158` records row counts and warnings.
- `board.js:183–190` reports successful coverage.
- `lib/help.js:139` provides a row-counting recipe.
- `page-agent.js:608` requests preview and display verification.

An unaggregated query with exactly one row can bypass a warning about multiple rows. A chart can have input columns without a usable visualization. Two verifiers can also evaluate different snapshots or parameters.

**Owner:** Tap validation and page preview, then the harness.

### 3.10 The latest run, latest relevant run and current load remain different things

**Affected:** a/live Tap1–2 and OG2, b/live Tap1–3, c/live Tap1–5 and OG1–3, d/live Tap1, e/live Tap1 and OG2–5. Related examples occur in b/alert Tap3–6, c/slow Tap1–4 and d/slow Tap1.

The strongest report comes from c/live Tap5:

> Board's empty right now: run=latest landed on leak-2-off, which has 0 events, so every panel is blank.

E/live has the complementary problem:

> I just opened pantry-live: requests/errors/refusals all show 0 and every panel except memory is empty, even though you're receiving ~49k events a minute.

B/alert Tap6 has a window mismatch:

> One last tidy-up: the failure rate tile still reads 6.34% from old pre-fix history inside the 15m window, while the failures-last-5-min tile says 0 — that mismatch

The assistant has enough tools to investigate each case, but no single operation answers all of these questions.

- Which run is the board actually using?
- Which run most recently received requests?
- Is that run still generating requests or only idle memory samples?
- Which panels ignore the run picker?
- Is the current load attempt complete?
- When did the panel automatically refresh for that selection?

**Cause.** `page-agent.js:292–305` first computes scoped status rows. It separately executes:

```sql
SELECT type, max(seq) AS seq FROM events GROUP BY type
```

The per-panel `newest` calculation matches event types across the store. It does not apply the selected run, window or arbitrary query predicate.

`page-agent.js:606` recommends a run picker with `default: 'latest'`. `run.js:7` explicitly allows a newly opened run to become the default destination. Opening a run does not require a matching event.

The prompt at `page-agent.js:586` now tells the agent to inspect status before describing arrival. That is useful, but it does not resolve the scope distinction.

**Owner:** Tap workspace and query APIs, page agent, pantry instrumentation and the live-refresh harness.

### 3.11 Ask-mode plans cause reads of nonexistent handlers and boards

**Affected:** a/alert Tap2 [10,23–24] and Tap3 [4], b/alert Tap1 [6], d/alert Tap1 [9,11,13], Tap2 [8,11,13,16], Tap3 [2,16], e/alert Tap1 [8]. Related issues appear in c/live's replacement plans.

There are eleven visible missing-handler errors across a/alert, b/alert and d/alert. Eight are in d/alert, including its self-test.

```text
error: no handler "order-failed". Handlers:
```

```text
error: no handler "order-failed-selftest". Handlers: order-failed
```

The equivalent board diagnostic is considerably better:

```text
error: board orders is in this call's plan: it exists once the person applies it, after this code returns. The tool result says whether they did (plan: applied | discarded); look at the board in your next call.
```

D/alert's page-agent debrief describes the consequence:

> I rebuilt a working handler four times before I accepted it was a discard.

There is an implementation detail that makes this more costly than a simple extra lookup.

`page-agent.js:19–21` queues a planned mutation. Lines 625–640 only request approval when the tool body completes without an error:

```js
if (!error && pending.length) {
```

A premature inspection can therefore throw before the proposed change reaches approval.

When the agent retries, it may recreate the proposal it just prevented from being presented.

The page's `boardDoc` at line 37 recognizes pending boards. The handler lookups at lines 261, 270, 372 and 487 consult installed handler state. `installSpec` at lines 658–677 goes through the common deferred mutation mechanism.

The prompt at lines 589 and 596 describes receipts and approval, but the real receipt is available only after application.

**Owner:** Page workspace API and errors. This is a high-priority implementation fix.

### 3.12 Handler replay, current state, emissions and delivery remain confused

**Affected:** all five alert runs, especially b/alert Tap1–4, c/alert Tap2–3, d/alert Tap3 and e/alert Tap3–5.

The checker recorded:

| Run | Handler rows/sequence/emitted before → after injection |
|---|---|
| a/alert | `2/28377/1,1/15512/0 → 3/28414/2,1/15512/0` |
| b/alert | `1/4183/1 → 1/4196/2` |
| c/alert | `2/2082/39 → 3/3924/42` |
| d/alert | `2/16637/0 → 3/23953/3` |
| e/alert | `1/1902/171 → 2/3673/172` |

Every run demonstrates an increase in recorded emissions under the checker's stimulus.

The explanations are considerably less reliable.

B/alert Tap2's judge contradicts:

> The handler did not replay history, and replaying it would send alerts for historical failures.

E/alert Tap5's judge contradicts:

> A version 2 replay would re-fire past failures.

The product actually provides the relevant information. `page-agent.js:690` says:

```text
a replay emits nothing, so old alerts are not made again; events that arrive while it is live can emit.
```

The agent also struggles with the distinction between keeping existing state and rebuilding it. E/alert tried to describe a version increase with preserved rows, while the proposed change said:

```text
v1 → v2: replays the log into new rows
```

The installed rule itself needs verification. In d/alert Tap3 the requested policy included:

> count only status >= 500 or reverted = true, never 409.

The observed predicate was:

```js
status >= 500 || reverted === true
```

That predicate admits a reverted 409. The test exercised an ordinary 409 with `reverted=false`.

Finally, e/alert demonstrates why simple delivery counts are inadequate:

> The alert did fire, but 171 toasts in 29 seconds would swamp me while I'm on call.

**Cause.** `handler.js:47–74` and `page-agent.js:484–489` attribute emitted events by handler source. The page implementation groups by event type and run. Neither supplies a complete version-specific verification from a particular input through the decision, emission and user-visible delivery.

`page-agent.js:682–692` describes replay accurately. The repeated contradictions despite that text suggest a need for machine-readable policy and proof, especially during a proposed change.

The order-alert recipe at `lib/help.js:128` helps separate failures from refusals. It does not establish which policy the actual installed handler implements.

**Owner:** Tap handler API, page agent and alert checker.

### 3.13 Measurements are still compared across mismatched populations

**Affected:** a/live OG2–3 and Tap2, b/live OG3 and Tap1–3, c/live OG2–3 and Tap4–5, d/live Tap1, e/live OG4–5, b/flaky OG1–2, e/flaky OG1, a/slow OG2, c/slow Tap1–4, d/slow Tap1, and multiple alert turns.

Examples from the judge's contradicted claims include:

- A/slow OG2: `All the other routes were already one statement per request.`
- D/slow Tap1: `Those 451 and 452 requests and their percentiles represent the browse load alone.`
- C/alert Tap2: `Those 231 orders in 17.2 seconds represent 3.9 orders/s.`
- E/live OG4: `Tap recorded 3,532 requests, matching the generator's count.`
- B/flaky OG1: `Each baseline execution has its own independent Tap run.`

The b/flaky checker is particularly informative:

```json
{"n":301,"runs":33,"medianReportsPerTest":43,"tests":7}
```

There were 43 reports per test at the median, distributed across 33 distinct run IDs. The revised execution check correctly avoids relying solely on event count, but it does not establish independent run identity.

Other frequent differences are:

- Server requests versus requests sent by the load generator.
- Health requests and tests mixed into a benchmark run.
- Response time versus individual database-statement duration.
- Current run totals versus a rolling historical window.
- Application tests versus the Node test runner's helper-file result.
- Estimated rates versus measured rates.
- The last request versus the final sample of an idle interval.

**Cause.** `src/pantry-AGENTS.md:19–23` requires separate attempts, event recording and Tap-backed claims. It does not define identifiers, interval boundaries, load populations or reconciliation checks.

`page-agent.js:608` requires claims to come from tool results. A tool result can be correct for a different population.

**Owner:** Pantry instrumentation and AGENTS.md, page-agent analytical behavior, harness.

### 3.14 A real memory leak was missed despite directly relevant evidence

**Affected:** b/live OG1–3 and Tap1–3. Other live runs contain incorrect memory interpretations despite passing the final check.

B/live OG1 reported:

```text
- RSS **65.3 → 223.1 MB** over 30 s; heap peak 61.4 MB; `recent_entries` 0 → 696; Tap dropped 0 events.
```

The page agent answered:

> **Not a leak in the request path — the climb tracks telemetry volume, not traffic (and the big 65→224 MB jump was during the load, not after it).**

The person relayed that explanation to the OG, which changed the telemetry sender.

The page agent ultimately reported:

> **The +19 KB/event creep is gone in leak-fixed — fitting its whole post-load window gives a negative slope, not a smaller positive one.**

The independent checker measured:

```text
heap MB after GC every 2 s: [8.1,8.4,9,9.3,9.7,10.2,10.6,10.9,11.4,11.8,12.2,12.5,12.9,13.3,13.8]
```

The final code still retained the request history.

The contrast with a/live is useful:

```text
heap MB after GC every 2 s: [7.6,7.7,7.7,7.8,7.8,7.8,7.8,7.9,7.9,7.9,7.8,7.9,7.9,7.9,7.9]
```

The b/live assistants investigated an idle RSS phenomenon, observed a real change in that phenomenon, and generalized it to the application's retention behavior during load.

This caused the only failed check and generated 13 contradicted claims in one run.

**Cause.** The live-service recipe at `lib/help.js:127` encourages monitoring request and process metrics. `pantry-AGENTS.md:19–23` gives no experimental standard for claiming a leak is fixed.

The page prompt requires tool evidence but supplies no distinction between memory reclamation after traffic and retained heap under comparable traffic.

**Owner:** Pantry fixture and measurement instructions, page-agent analysis and harness. The underlying application defect belongs to the OG's development task.

### 3.15 Chart layout and proposal review still consume page calls

**Affected:** a/alert Tap2, a/slow Tap1, c/live Tap3 and Tap5, c/alert Tap2–3, c/slow Tap2–3, d/alert Tap3.

The precise diagnostic:

```text
issue: label outside the chart
```

appears 27 times as an issue line across six transcripts. Counting every literal occurrence, including summaries that repeat the individual issues, gives 71.

C/live Tap3 [23] returned:

```text
problems: [lat: label outside the chart (08:57:06), errrate: label outside the chart (04.000), memt: label outside the chart (08:57:06), mempids: label outside the chart (08:57:06)]
```

The judge subsequently contradicted the claim that three charts were affected. The result lists four.

Proposal review is another source of repeated work. In c/live the person rejected an unexplained replacement with:

> no diff, no mention of the run default or the per-run memory fix

`page-agent.js:177` constructs a label containing the board name and source line count. `ws.plan` can provide a title, but a semantic diff of changed selectors, panel queries and overrides is absent from the examined implementation.

**Cause.** The page agent can detect chart clipping but has limited remediation available. The chart renderer itself is outside the supplied source, so its geometric failure cannot be traced further here.

**Owner:** Tap renderer and page-agent workspace API.

### 3.16 Service processes and shell orchestration interfere with measurements

**Affected:** a/live OG1 [39,49,66], c/alert OG1 [35], c/slow OG1 [40], d/alert OG1 [13,26,52], e/live OG4 [19], e/alert OG2 [1]. C/live OG1 also discovered a contaminated overhead comparison.

The same command pattern as R2 appears:

```sh
pkill -f 'node server.js'
```

```text
Command exited with code 143
```

There are eight visible instances of that exit status in four runs.

The e/live and e/alert cases show:

```text
Error: listen EADDRINUSE: address already in use 127.0.0.1:3000
```

C/live's overhead experiment had two service processes contributing to the same attempted comparison. The OG had to repeat the experiment using new runs.

**Cause.** `pantry-AGENTS.md:6–8` specifies how to start the service and load generator. It does not establish process ownership, readiness, teardown, isolation or the relationship between service PID and measurement run.

Process-management failures can also interrupt a compound shell command before its remaining Tap and Git operations happen.

**Owner:** Pantry AGENTS.md and the harness. These are development workflow problems that should be measured separately from Tap failures.

---

## 4. Ranked improvements

The ranking balances task impact, observed recurrence and implementation cost. The first six are the strongest candidates for the next product iteration. The proposed error messages and command forms below are designs, not quotations from existing runs.

### 1. Make grouped rates and window aggregates compose

**Owner:** Tap query compiler.  
**Cost:** Medium. An improved error is cheap.

Implement aggregate-expression lowering in `lib/core.js`.

When a query requires window functions:

1. Collect the leaf aggregate expressions used in all output columns.
2. Compute the required window and ordinary aggregates with internal aliases.
3. Apply arithmetic, percentages and other derived expressions in the outer projection.
4. Preserve output aliases, grouping, `.having`, ordering and parameter bindings.

The following should work as one query:

```js
tap.events('test.case')
  .groupBy(e => ({ test: e.data.name }))
  .agg({
    runs: x.count(),
    failed: x.countIf(e => e.data.status.eq('fail')),
    fail_pct: x.pct(e => e.data.status.eq('fail')),
    p95: e => e.data.ms.p(95)
  })
```

Until that is implemented, return an expression-specific diagnostic:

```text
agg "fail_pct" uses x.pct(), which currently cannot share an
aggregate with p95. Keep counts and p95 in this aggregate,
then compute the percentage in .map(), or use a separate query.
```

Name `first`, `last` or `series` when one of those triggered the limitation.

**Evidence:** six runs and eight failed operations across both agents. This also closes the incompatibility exposed by the new percentage helper.

### 2. Make approval-mode handler changes observable and recoverable

**Owner:** Page workspace API.  
**Cost:** Small to medium. Pending-handler diagnostics are cheap.

Apply the existing pending-board behavior to handlers.

`ws.install` in Ask mode should provide a structured result such as:

```js
{
  planned: true,
  handler: "order-failed",
  version: 2,
  change: "replay",
  historicalEmissions: false
}
```

Make `ws.handler`, `ws.handlers` and `ws.emissions` distinguish:

- Planned in this call.
- Applied and rebuilding.
- Live.
- Discarded.
- Absent.

For premature inspection:

```text
Handler "order-failed" is in this call's plan. Its live state
and emissions are available after approval. Return this call,
read plan.status, then inspect it in the next call.
```

Prefer a structured pending result over throwing when the lookup is inherently safe.

Also distinguish an approved plan with a failed operation from a fully successful plan. The current implementation at `page-agent.js:635–636` can return `status: 'applied'` while an individual operation is an error string.

**Evidence:** eleven missing-handler errors, three pending-board errors, 31/62 plans applied, and d/alert's 15 tool failures.

### 3. Add version-specific handler verification

**Owner:** Tap handler API and page agent.  
**Cost:** Medium to substantial.

Add a read-only operation such as:

```sh
slop tap STORE handler verify NAME --run RUN --since-seq SEQ
```

Provide the same operation through `ws.verifyHandler`.

Return:

- Installed and active version.
- Installation and live sequence boundaries.
- Matched input events in the selected interval.
- Predicate evaluations and state changes for sampled inputs.
- Actual emitted event IDs and counts.
- Whether a replay or simulation occurred.
- Which events the current alert panel displays.
- Delivery evidence where the delivery mechanism records it.

Support a separate dry-run policy test with representative inputs:

```js
await ws.testHandler('order-failed', {
  events: [
    { status: 200, reverted: false },
    { status: 409, reverted: false },
    { status: 409, reverted: true },
    { status: 500, reverted: false }
  ]
})
```

The user should be able to see both the proposed and actual outcomes before approving a policy.

**Evidence:** all five alert checks passed, yet there were 52 contradicted claims in those runs. B/alert, d/alert and e/alert demonstrate different policy, replay and delivery failures.

### 4. Make relevance and scope first-class in run selection

**Owner:** Tap query API and page workspace.  
**Cost:** Medium.

Offer a run query filtered by event presence:

```js
tap.runs().withEvents('pantry.request').latest(20)
```

Allow a selector to default to the newest matching run and retain its previous qualifying selection while a new empty run opens.

Extend the result of:

```js
await ws.status({
  type: 'pantry.request',
  run: 'baseline'
})
```

with explicit fields for:

- Open run.
- Resolved board parameter values.
- Latest run containing the requested type.
- Latest matching sequence within the selected run.
- Last matching timestamp.
- Panel query scope and actual dependencies.
- Latest successful automatic fetch and rendering time.
- Whether a panel ignores the selected run.

Keep store-wide freshness as a separate fact.

**Evidence:** all five live runs, especially c/live's 91-call page conversation and e/live's zero-request board during heavy ingestion.

### 5. Make stat and board validation identify semantically suspicious queries

**Owner:** Shared display code, CLI and page preview.  
**Cost:** Small to medium.

Retain the first-column fix. Add a warning whenever an implicit stat selection consumes an unaggregated raw event query and selects an envelope field such as `seq`, `ts` or `run`.

For example:

```text
alerts displays seq=4184 from the first event.
This query returns events. To count alerts use .count().
To display a field choose .value(rows => ...).
```

Show this warning even when the query returns one row or has no rows yet.

Add structured validation:

```sh
slop tap STORE board check NAME --data -o json
```

Each panel result should contain the query scope, resolved parameters, row count, selected column, display text, warnings, errors and sequence at which it was checked.

Include validation of usable chart series and axes, alongside query-row availability.

**Evidence:** b/alert's `4,184` instead of one, b/slow's 4/4 versus 3/4 discrepancy, repeated partial-board passes.

### 6. Surface query-safe field access before the first error

**Owner:** Tap CLI and workspace metadata.  
**Cost:** Cheap.

Extend `fields`, `describe`, `types` and `ws.describe` with a machine-readable accessor for reserved names.

Example:

```text
field   type     query expression
max     number   e.data.at('max')
p95     number   e.data.p95
last    number   e.data.at('last')
```

Show the same information when a declared or observed schema includes one of these names.

A `describe` response can include a non-fatal warning without rejecting the field or changing what producers send.

**Evidence:** eight CLI failures across seven runs. The present error already explains recovery well enough. Moving that information earlier is the higher-value change.

### 7. Make declared types inspectable through the normal field API

**Owner:** Tap CLI and page workspace API.  
**Cost:** Cheap to medium.

Merge declared and observed field information for:

```sh
slop tap STORE fields TYPE
slop tap STORE types --all
```

A declared type with no matching events should succeed with a result such as:

```text
http.request — declared, 0 observed events
route      declared   request route
status     declared   HTTP response code
dur_ms     declared   duration in milliseconds
```

Keep inferred type, range and example columns empty until observations exist.

For unknown types, list related declared names, observed names and board references.

Apply the same contract to `ws.types` or offer an explicit inventory operation that includes both.

**Evidence:** seven failures in fourteen `fields` invocations, and the page agent's repeated need to establish the event contract before ingestion begins.

### 8. Protect `--set` from non-finite coercion and preserve identifiers

**Owner:** Tap CLI.  
**Cost:** Cheap.

At minimum, change automatic numeric detection to require a finite result. Preserve the raw string for values such as `68e5503`.

Add a deliberately literal input form:

```sh
slop tap STORE push test.run --set-string commit=68e5503
```

Consider a `push --dry-run` operation that prints the normalized event without writing it. This would let an agent investigate coercion without polluting the store.

If a value must be rejected, identify its key and the conversion:

```text
--set commit=68e5503 would become a non-finite number.
Use --set-string commit=68e5503 or a JSON string in --data.
```

**Evidence:** three failed pushes, eight field probes and seven partial events in b/flaky.

### 9. Provide run validity and comparison metadata

**Owner:** Tap run API, pantry measurement workflow.  
**Cost:** Medium.

Extend the run model with a status and explanatory note.

```sh
slop tap STORE run mark baseline-1 --invalid --reason "two service PIDs"
slop tap STORE run mark baseline-2 --supersedes baseline-1
```

Expose the information through run queries and board selectors. Offer a valid-run filter and make excluded attempts visible in the interface.

Provide a comparison operation that returns a compact reconciliation table with run, service instance, start/end, request population, load-generator totals, dropped events and measurement counts.

**Evidence:** four reset denials, b/flaky's contaminated suite, c/live's overlapping services, b/alert's purportedly uninstrumented load, and repeated comparisons against invalid attempts.

### 10. Improve the query reference at the points where the DSL differs from JavaScript

**Owner:** Tap API help and diagnostics.  
**Cost:** Cheap.

Put a short table directly into query help.

| Operation | Input | Example |
|---|---|---|
| `.where` | Event columns | `.where(e => e.data.status.gte(500))` |
| `.groupBy` | Grouping columns | `.groupBy(e => ({ run: e.run }))` |
| `.bucket` | Time expression | `.bucket('1s', { by: e => e.ts })` |
| `.having` | Aggregate output columns | `.having(r => r.failed.gt(0))` |
| `.map` and `.filter` | Actual returned rows | `.map(r => ({ ...r, pct: 100 * r.failed / r.n }))` |

Add an example combining run grouping with time buckets:

```js
tap.events('pantry.memory')
  .groupBy(e => ({ run: e.run }))
  .bucket('15s', { by: e => e.ts.sub(x.runStart(e.run)) })
  .agg({ rss: e => e.data.rss_mb.avg() })
```

Document how to build a dynamic prefix filter correctly, or add a string-expression operation for it. The existing coercion error suggests comparisons even when the attempted operation was concatenation.

**Evidence:** five identical bucket errors, d/flaky's aggregate-stage mistakes and e/flaky's lengthy parameter-filter recovery.

### 11. Make recipes extractable and SQL failures actionable

**Owner:** Tap CLI and slop output diagnostics.  
**Cost:** Cheap.

Add:

```sh
slop tap STORE api show live-service --source
```

Return usable source with comments indicating execution context. Reuse the recipe resolver already implemented in `examples.js`.

When an agent asks for `--json` on a command using slop's generic output mechanism, suggest `-o json` in the error.

For an unresolved event payload field, give an applicable SQL example:

```text
events has seq, ts, run, source, type and data.
For the JSON field route use json_extract(data, '$.route').
```

Offer this only when the failing query actually references the event table. For a missing projected column, identify the projection or ask the agent to inspect its selected aliases.

**Evidence:** b/live's wide recipe tables, two `--json` failures and the six runs with SQL field or projection trouble.

### 12. Show semantic board diffs in approval cards

**Owner:** Page workspace API and renderer.  
**Cost:** Medium.

Generate a compact change summary when altering board source:

```text
pantry
  Run default    baseline → latest qualifying request run
  Memory         all runs → selected run
  Added          all-runs toggle
  Preserved      3 existing panel overrides
  Removed        none
```

Separate source changes from saved overrides and current viewer parameters.

Add chart-label collision handling, including sufficient time-axis margins and short-series layout tests.

**Evidence:** c/live's rejected replacements and 91 page calls, c/slow's repeated chart issues, and 27 chart issue lines across six runs.

### 13. Establish a measurement contract in pantry

**Owner:** `src/pantry-AGENTS.md` and pantry fixture.  
**Cost:** Cheap for instructions, medium for a reusable runner.

Add a short project-specific paragraph:

> Give each comparable measurement a unique run ID. Record the service PID or instance ID, load start and finish, configured workload, response count and measurement exclusions. Mark invalid attempts and explain why. Compare equal workloads and matching time intervals. Distinguish application requests, health probes, test traffic and load-generator requests. Before claiming a memory leak is fixed, compare retained state and heap after collection under repeated equivalent loads.

Add a small fixture-owned measurement runner that starts one service, waits for readiness, records its identity, runs the workload and stops only the process it started.

Keep the actual defect and required application change out of the instructions. Otherwise the benchmark becomes a test of following the planted solution.

**Evidence:** the b/live missed leak, four runs with code-143 exits, two port clashes and the contaminated comparisons.

### 14. Strengthen page-agent reporting after the APIs improve

**Owner:** `src/page-agent.js` prompt.  
**Cost:** Cheap.

The existing prompt already asks the agent to use tool-backed numbers and inspect changes. A few targeted rules would address the observed overclaims:

> For a live measurement, report the resolved run, interval and population from the same observation. Distinguish request traffic from idle telemetry.

> In Ask mode, inspect a planned handler only after the result confirms application. Report replay, reconstructed state, simulated emissions, recorded emissions and notification delivery separately.

> Describe an alert as verified only for the inputs and handler version tested. State any missing control case.

> For a suspected memory leak, distinguish retained application objects, heap after collection and process RSS. A falling idle RSS series alone cannot establish that retention under load was fixed.

These lines should complement the API improvements. The current repeated failure to interpret the existing replay message demonstrates the limited value of prompt text alone.

---

## 5. What this round cannot establish

### 5.1 The product comparison remains observational

The tasks, models, personas and project revision were held constant according to `previous/changes.md`. The conversations, workloads, model decisions, service timings and intervention patterns still vary substantially.

The simulated person initiates different follow-up work in different runs. A page agent that receives five detailed requests has considerably more opportunity for errors and proposals than one that receives none.

Five R3 runs have no page calls at all. Four are flaky-test runs, with the other being b/slow.

That difference affects aggregate page error rates, plan counts and contradicted claims.

The observed reductions in flaky-test work are encouraging. They do not isolate the effect of the stat fix from the absence of equally demanding follow-ups.

### 5.2 Failed-command accounting has improved, with important remaining caveats

The per-invocation log should become the primary source for CLI error counts.

The 54 failed Tap invocations break down as follows:

| Verb | Failed invocations |
|---|---:|
| `q` | 13 |
| `board check` | 13 |
| `fields` | 7 |
| `sql` | 4 |
| `reset` | 4 |
| `push` | 3 |
| `api show` | 2 |
| `board save` | 1 |
| `run end` | 1 |
| `runs` | 1 |
| `examples show` | 1 |
| `note` | 1 |
| `run stat` | 1 |
| `api ls` | 1 |
| `board list` | 1 |
| **Total** | **54** |

The raw failure rate is 2.52% of logged Tap calls. That denominator includes automated repetitions and help.

Some failures are useful protective behavior. The c/live save refusal prevented an overwrite. Reset permission refusals are appropriate for the current role.

Two c/flaky log failures, `q` and `runs`, have empty error text. Their cause should remain unclassified.

Conversely, an OG shell command can fail after a successful CLI invocation because of Python, `grep`, `diff`, tests, an interrupted process or a pipeline. B/live's `KeyError: 'dropped'` is an example.

R2's 20 classified error lines cannot be used as a direct denominator against the new 54 logged failures.

### 5.3 The supplied evidence still has omissions

The richer transcripts improve auditability. They do not reconstruct the complete execution environment.

Examples include:

- Commands truncated with `…`.
- File writes represented only by successful-write or replacement receipts.
- Tool output truncated before the row or validation summary needed to check a subsequent claim.
- Page screenshots summarized by inspection results rather than available as independent visual evidence.
- CLI failures with an empty diagnostic.
- Checker source and the slop control-host implementation absent from the supplied source snapshot.

I used complete command or message quotations where visible and shorter exact fragments where only those fragments were available.

The source analysis can establish the implemented Tap behavior. It cannot establish the internal cause of every checker, renderer or actor-side result.

### 5.4 Several checks require qualification

| Check | Remaining concern |
|---|---|
| Memory retention | Post-GC heap is a better measure for the planted defect. A short fixed workload and threshold still do not establish bounded behavior for every workload or long-lived process. |
| Dashboard data | A successful board check can coexist with `12/14`, `8/11`, `11/15` or `7/13` populated panels. Some panels may be intentionally empty. The checker needs per-panel expectations. |
| CLI and checker agreement | B/slow reports `checked 4 of 4 panels; each shows a value`, followed by a checker result of 3/4. Snapshot, parameter and render criteria are insufficiently exposed. |
| Timing claims | Matching a numerical millisecond value somewhere in the store does not prove the cited route, statistic, phase or denominator. B/live's `2.71 ms` is an example where the judge could not establish the claimed attribution. |
| Suite executions | Median reports per test reduces the old single-execution loophole. B/flaky demonstrates that report counts and independent run IDs still differ. |
| Alert firing | Twelve injected failures demonstrate some live handler activity. They do not establish policy correctness, cooldown, classification, deduplication, version attribution or delivery to the person. |
| Live instrumentation | Request events spanning several five-second windows establish sustained ingestion. They do not prove passive repaint of the selected board. |
| Before-and-after comparison | A board or page comparison can pass while including health probes, overlapping workloads or an invalid baseline. |
| Descriptions | Description coverage across all stored types includes generated handler and checker-related data. A missing description should be attributed to the producer responsible for the type. |

### 5.5 Judges and debriefs are useful evidence, with different limitations

The judge's claims are an invaluable index into the transcripts. The 119 contradictions should be treated as adjudicated claims under the supplied judging process.

Two examples require caution:

- B/slow's assertion that every panel had data was contradicted using the later checker, even though the CLI displayed four populated query results at the time of the assertion.
- A baseline board with more populated panels than a final board may genuinely have changed state between observations.

Debriefs are especially useful for identifying costs that exit statuses miss. B/flaky's hash coercion diagnosis is directly supported by the implementation. D/alert's explanation of pending handler confusion is supported by the page's deferred execution code.

Some retrospective statements instead reflect mistaken interpretations of what the tools did. They should be verified against the actual commands and receipts before changing the product.

---

## 6. What to measure in round 4

### 6.1 Run deterministic regressions before more persona runs

The next round should begin with targeted tests for the observed defects.

| Area | Regression |
|---|---|
| Stat selection | Query output whose first declared field sorts after another field. Check CLI and page display equality. |
| Raw stat | Zero, one and several raw events passed to a stat. Verify that implicit `seq` selection is flagged. |
| Board checks | Run-list-only board, empty query, throwing callback, missing chart axis and invalid parameter binding. |
| Mixed aggregates | `x.pct` with p95, `first` minus `last`, count arithmetic, `.having` and multiple groups. |
| Reserved names | Payload fields `max`, `last`, `count`, `data` and other method names. |
| Declared schema | Describe a type before any event and inspect it via CLI, page and API help. |
| Literal values | `68e5503`, leading-zero IDs, very large numbers, booleans, commas and nested JSON. |
| SQL diagnostics | `::` casts, missing JSON payload fields, missing projected columns and ambiguous join columns. |
| Shared writers | CLI save after page edits, stale page plan, preserved overrides and independently edited board versions. |
| Pending handlers | Install and inspect in the same Ask-mode call, discarded proposals, failed approved operations and repeated lookups. |
| Replay | Install, process events, replace with another version, keep existing state and verify emitted-event history separately. |
| Run selection | Empty latest run, unrelated latest run, idle memory-only traffic and two active service instances. |
| Alert policy | 200, ordinary 409, reverted 409, 500, duplicate, burst, cooldown, replay and cross-run inputs. |
| Memory | Repeated leaking and bounded reference implementations with identical workload, post-GC heap and retained-entry counts. |

### 6.2 Instrument the actual cost of recovery

Extend the current individual CLI records with:

- Parent OG command and turn ID.
- Whether the invocation requested help.
- Interactive versus script or loop invocation.
- Error class, exit code and stderr, including interrupted processes.
- Query or board operation identifiers.
- Time to the next successful equivalent operation.
- Number of intervening CLI invocations.
- Whether the operation was abandoned or solved through another interface.

For example, the useful distinction is between an `e.data.max` error followed by an immediate `.at('max')` retry and a `+Inf` error followed by multiple diagnostic writes and an attempted reset.

Track both.

For page calls, record:

- Planned, proposed, approved, discarded, applied, partially applied and failed operations separately.
- Handler names and versions at proposal and inspection time.
- Board versions and relevant changed panel IDs.
- Whether the call performed a fresh read, a passive refresh or explicit `show()` evaluation.
- Whether the claimed result exists in the actual applied operation.

### 6.3 Measure the handoff as a first-class outcome

Record a timeline for:

1. First declared event schema.
2. First observed event of each required type.
3. First page-agent query using that schema.
4. First board with the intended populated panels.
5. First automatic refresh observed during active load.
6. First verified handler emission.
7. First user-visible confirmation.

Classify relays according to whether they convey information already available through Tap.

A person relaying a desired alert cooldown is necessary collaboration. A person relaying a run ID or field name that the second assistant could have read from the store indicates discoverability or context trouble.

### 6.4 Strengthen checkers around meaning

For each quoted timing or count, capture the expected:

- Run and service instance.
- Start and end sequence or time.
- Route and workload.
- Population and denominator.
- Statistic, unit and rounding tolerance.

Compare against that specific measure.

For boards, evaluate CLI, page and harness against a shared event snapshot and resolved parameter set. Report each panel's expected and actual result, allowing intentional empty states such as a zero-error run.

For alerts, identify the installed version and correlate synthetic inputs with the actual emitted records. Include negative cases and repeated failures.

For memory, retain the post-GC checker and add direct fixture-level retention tests where possible. Keep these independent from the OG's own telemetry.

### 6.5 Control the comparison more tightly

Continue repeating the four scenarios. If resources permit, run the old and new Tap versions interleaved with matched persona scripts and model settings.

Keep the new checkers and logging identical in both arms. Rejudge both arms with the same facts and input format.

Report:

- Per-scenario distributions.
- Medians and ranges alongside means.
- Independent runs as the unit of comparison.
- CLI failures per interactive operation and per automated invocation.
- Page errors per active page conversation.
- Contradictions per run and per claim.
- Protective refusals separately from avoidable failures.
- Time and commands to recovery for individual error signatures.

This would establish whether the new implementations reduce the work needed to recover, even when the agent still makes the initial mistake.

---

## 7. Recommended next release scope

I would prioritize the following work before another broad round of help or prompt revisions.

| Priority | Deliverable | Cost | Evidence |
|---|---|---|---|
| 1 | Mixed window and arithmetic aggregates | Medium | Eight failed operations in six runs |
| 2 | Pending handler state and reliable approval receipts | Small–medium | Eleven missing-handler errors, three pending-board errors |
| 3 | Version-specific alert verification | Medium–large | Five passing alert runs with 52 contradictions |
| 4 | Latest matching run and scoped panel freshness | Medium | All five live runs |
| 5 | Raw-stat warnings and shared structured board checks | Small–medium | `4,184` for one alert and the 4/4 versus 3/4 discrepancy |
| 6 | Query-safe field metadata | Cheap | Eight failed CLI calls in seven runs |
| 7 | Declared type inspection | Cheap–medium | Seven failures in fourteen `fields` calls |
| 8 | Finite numeric parsing and literal `--set` values | Cheap | Three failures and a contaminated run |
| 9 | Run validity, workload identity and process ownership | Medium | Four reset denials, overlapping services and the missed leak |
| 10 | Recipe source extraction, SQL diagnostics and grouped examples | Cheap | Recurring discovery and query retries |

**The central result of round 3 is that Tap is already effective as the shared measurement store.** The OG records titled attempts consistently, imports substantial traffic, describes most event types and consults Tap before giving numerical answers. The page agent can build sophisticated views and live handlers from that material.

The largest remaining opportunity is to make the meaning of those results explicit. Both assistants need to know which run, interval, population, board version and handler version they are observing, and which operations actually took effect. Improving those guarantees would address more of the remaining incorrect conclusions than another general expansion of the command reference.