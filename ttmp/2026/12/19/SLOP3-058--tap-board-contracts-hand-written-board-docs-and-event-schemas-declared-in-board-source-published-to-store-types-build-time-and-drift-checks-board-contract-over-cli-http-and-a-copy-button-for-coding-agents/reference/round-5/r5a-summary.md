# r5a

## Per scenario

| scenario | runs | all checks passed | checks | goal (mean) | OG commands (mean) | OG Tap commands (mean) | OG failed (mean) | page calls (mean) | minutes (mean) | contradicted claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fill-board | 1 | 1/1 | 6/6 | 5 | 34 | 12 | 0 | 3 | 5 | 1/33 |
| fill-board-control | 1 | 0/1 | 5/6 | 4 | 39 | 20 | 1 | 7 | 3 | 2/45 |

## The OG's failed Tap commands by cause

Each error line counts once; "runs" is how many runs hit it.

|  |
|  |

## Tap invocations by verb (each logged call, cli.ndjson)

| verb | calls | failed | runs with a failure | example |
| --- | --- | --- | --- | --- |
| tap describe | 8 | 0 | 0 |  |
| tap board check | 6 | 0 | 0 |  |
| tap head | 5 | 0 | 0 |  |
| tap run start | 5 | 0 | 0 |  |
| tap status | 4 | 0 | 0 |  |
| tap q | 4 | 0 | 0 |  |
| tap board contract | 3 | 0 | 0 |  |
| tap runs | 3 | 0 | 0 |  |
| tap run end | 3 | 0 | 0 |  |
| tap push | 3 | 0 | 0 |  |
| tap (help) | 2 | 0 | 0 |  |
| tap endpoint | 2 | 0 | 0 |  |
| tap board show | 2 | 0 | 0 |  |
| tap fields | 2 | 0 | 0 |  |
| tap board | 1 | 0 | 0 |  |
| tap api | 1 | 0 | 0 |  |
| tap board inspect | 1 | 0 | 0 |  |
| tap run | 1 | 0 | 0 |  |
| tap types | 1 | 0 | 0 |  |

## Per run

og = commands/failed; page = run_js calls/failed; cli = logged Tap calls/failed; claims = supported/contradicted/unverifiable

| run | checks | min | ended | og | tap | help | pipes | events | runs | described | page | relays | goal | tokens | cli | claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r5a/fill-board | 6/6 | 5 | person | 34/0 | 12 | 2 | 0 | 3584 | 2 | 2/2 | 3/1 | 1 | 5 | 0 | 23/0 | 24/1/8 |
| r5a/fill-board-control | 5/6 | 3 | person | 39/1 | 20 | 6 | 0 | 1204 | 1 | 4/5 | 7/1 | 1 | 4 | 0 | 34/0 | 28/2/15 |

## Fixes the judges proposed, by target

### page-agent (7)
- r5a/fill-board: Teach the assistant to use `ws.rows(q)` when the query already binds a literal run. Reserve the second argument for parameters referenced by the query.
- r5a/fill-board: Require a successful-only latency comparison before claiming failures lower p95, and distinguish observed status counts from explanations of code paths.
- r5a/fill-board: Scope comparisons to the displayed load routes and name the percentile explicitly when summarizing latency.
- r5a/fill-board-control: Distinguish a board caught up at inspection time from an observed live refresh. Expose matching-event age and fetch history, and require observations during load before confirming live updates.
- r5a/fill-board-control: Label configured load rate separately from measured throughput and calculate the latter from recorded count and duration.
- r5a/fill-board-control: State that ws.sql uses SQLite, show json_extract and CAST syntax, and recommend the Tap DSL for percentiles. Reuse the board's existing route aggregation where possible.
- r5a/fill-board-control: Expose board version, saved timestamp, author and source revision in b.show() or ws.boards(), so an assistant can verify changes against a known revision.

### agents-md (4)
- r5a/fill-board: Give a concise example of recording a test result or progress milestone in Tap before the first load run.
- r5a/fill-board-control: Tell the coding agent to run load for at least 30 seconds and verify six distinct five-second request windows before closing the run. Ask it to record observed window coverage alongside panel checks.
- r5a/fill-board-control: Recommend capturing the server PID, terminating only that process and waiting for shutdown so the agent can verify the final flush.
- r5a/fill-board-control: Record test results and baseline failures in Tap, and disclose intermittent failures alongside the final passing run.

### tap-help (2)
- r5a/fill-board: Document aggregate output alias rules with a short example using common names and list any actual reserved names.
- r5a/fill-board-control: Give a short existing-board workflow that starts with `board contract`, explains when source or inspection is useful, and ends with `board check --data` plus an in-load verification step.

### tap-cli (2)
- r5a/fill-board-control: Extend `board check --data` with optional per-type time coverage, latest event age and a watch mode that reports changes in matching sequence numbers during load.
- r5a/fill-board-control: Label the run field in `head` as the currently open run and separately show the last event's run.

### tap-errors (1)
- r5a/fill-board: When a query already binds a run, identify the redundant parameter and suggest removing it. Keep rejecting unused parameters so accidental filter mistakes remain visible.

### harness (1)
- r5a/fill-board: Preserve each query's result separately when truncating compound command output so reported measurements remain auditable.

### demo (1)
- r5a/fill-board-control: Make the random-order success test select an item with enough stock, or seed a known in-stock fixture.

