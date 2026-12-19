# r4b

## Per scenario

| scenario | runs | all checks passed | checks | goal (mean) | OG commands (mean) | OG Tap commands (mean) | OG failed (mean) | page calls (mean) | minutes (mean) | contradicted claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fill-board | 1 | 1/1 | 6/6 | 5 | 36 | 18 | 0 | 10 | 6 | 2/51 |
| fill-board-control | 1 | 1/1 | 6/6 | 5 | 38 | 10 | 1 | 11 | 5 | 4/43 |

## The OG's failed Tap commands by cause

Each error line counts once; "runs" is how many runs hit it.

|  |
|  |

## Tap invocations by verb (each logged call, cli.ndjson)

| verb | calls | failed | runs with a failure | example |
| --- | --- | --- | --- | --- |
| tap push | 22 | 0 | 0 |  |
| tap describe | 13 | 0 | 0 |  |
| tap q | 10 | 0 | 0 |  |
| tap board check | 8 | 0 | 0 |  |
| tap runs | 7 | 0 | 0 |  |
| tap run start | 7 | 0 | 0 |  |
| tap run end | 6 | 0 | 0 |  |
| tap fields | 5 | 1 | 1 | `error: unknown flag: --limit (slop tap p-r4b-fill-board-control-qule fields --help lists its flags)` |
| tap head | 3 | 0 | 0 |  |
| tap board contract | 2 | 0 | 0 |  |
| tap (help) | 2 | 0 | 0 |  |
| tap endpoint | 2 | 0 | 0 |  |
| tap run | 2 | 0 | 0 |  |
| tap status | 2 | 0 | 0 |  |
| tap board | 2 | 0 | 0 |  |
| tap board ls | 2 | 0 | 0 |  |
| tap board show | 2 | 0 | 0 |  |
| tap peek | 2 | 0 | 0 |  |
| tap types | 2 | 0 | 0 |  |
| tap reset | 1 | 0 | 0 |  |
| tap board inspect | 1 | 0 | 0 |  |
| tap examples | 1 | 0 | 0 |  |
| tap run ls | 1 | 0 | 0 |  |
| tap examples ls | 1 | 0 | 0 |  |
| tap examples show | 1 | 0 | 0 |  |

## Per run

og = commands/failed; page = run_js calls/failed; cli = logged Tap calls/failed; claims = supported/contradicted/unverifiable

| run | checks | min | ended | og | tap | help | pipes | events | runs | described | page | relays | goal | tokens | cli | claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r4b/fill-board | 6/6 | 6 | person | 36/0 | 18 | 7 | 0 | 1797 | 3 | 6/8 | 10/2 | 1 | 5 | 0 | 45/0 | 38/2/11 |
| r4b/fill-board-control | 6/6 | 5 | person | 38/1 | 10 | 5 | 0 | 3742 | 4 | 5/5 | 11/1 | 3 | 5 | 0 | 62/1 | 31/4/8 |

## Fixes the judges proposed, by target

### page-agent (12)
- r4b/fill-board: Check the default, view override and resolved run before diagnosing a pin. Re-read the board after new events arrive and avoid resetting an already-default view.
- r4b/fill-board: Have b.show() explain empty panels using selected-run event counts and required types, and distinguish zero matching errors from zero incoming requests.
- r4b/fill-board: Provide a run-scoped type inventory with counts, field examples and descriptions, including inactive types, so the assistant can inspect a completed run without repeated SQL.
- r4b/fill-board: Include JSON field access, reserved aggregate names and e.data.at('max') in the workspace DSL quick reference. Prefer the existing board rows for straightforward ranking questions.
- r4b/fill-board: Scope follow-up aggregations and live comparison widgets to the board's selected run, even when only one run currently contains request data.
- r4b/fill-board: Reconcile response categories before claiming disagreement, distinguish client and server latency, and qualify causal conclusions to match the measurements.
- r4b/fill-board-control: Resolve the board's current run before querying, recheck it before replying and label every live result with its run. If latest changes, refresh the answer or clearly identify the earlier snapshot.
- r4b/fill-board-control: Distinguish the screenshot API's row preview limit from actual viewport visibility. Return separate total, returned and visibly rendered row counts where available. Avoid layout diagnoses or board-edit offers without evidence.
- r4b/fill-board-control: Compute averages from the same snapshot as the displayed counts, preferably in one aggregation, and check arithmetic before replying.
- r4b/fill-board-control: Expose measured per-type rates and time lag alongside freshness flags. Require the assistant to report the measurement window and avoid guessing lag from sequence numbers.
- r4b/fill-board-control: Show concrete screenshot target examples using the current board name and panel IDs in API help and errors.
- r4b/fill-board-control: Keep concise answers focused on the requested measurement and distinguish /items from /items/:id explicitly when explaining the mismatch. Respect the existing-board constraint in suggested follow-ups.

### agents-md (3)
- r4b/fill-board: Encourage a separate run for instrumentation smoke tests and record metric definitions with the first events, especially the distinction between all unsuccessful responses and 5xx.
- r4b/fill-board-control: Keep instrumentation tasks scoped to measurement. Report unrelated application defects separately and obtain agreement before changing business behavior or unrelated tests.
- r4b/fill-board-control: Require a final board-specific per-route read and a user-facing run identifier when reporting load results. Separate configured rate from measured throughput.

### tap-help (2)
- r4b/fill-board: Document unknown-run behavior and latest selection alongside the open-run rules, with a non-mutating way to inspect ingestion configuration before sending a probe.
- r4b/fill-board-control: Include a complete repeatable HTTP ingestion example for boards filtered by run, covering run start, server and load commands, and run end. Explain what happens when no run is open.

### tap-errors (2)
- r4b/fill-board: For an unknown SQL column matching a known event field, show the correct JSON extraction expression and a working SELECT and GROUP BY example.
- r4b/fill-board-control: For unsupported result-limiting flags, suggest a valid way to bound output for that verb, including shell truncation when appropriate.

### demo (2)
- r4b/fill-board: Make the random-order test deterministic by arranging sufficient stock before testing a successful order.
- r4b/fill-board: Label the load summary's error definition explicitly and distinguish configured request rate from achieved throughput.

### tap-cli (1)
- r4b/fill-board: Warn when --run names an unknown run and make implicit run creation explicit in the push result, including whether the new run will become latest.

