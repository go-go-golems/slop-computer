# r4a

## Per scenario

| scenario | runs | all checks passed | checks | goal (mean) | OG commands (mean) | OG Tap commands (mean) | OG failed (mean) | page calls (mean) | minutes (mean) | contradicted claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fill-board | 1 | 1/1 | 6/6 | 5 | 24 | 10 | 1 | 3 | 4 | 3/44 |
| fill-board-control | 1 | 1/1 | 6/6 | 5 | 44 | 23 | 2 | 12 | 6 | 7/59 |

## The OG's failed Tap commands by cause

Each error line counts once; "runs" is how many runs hit it.

| cause | errors | runs | example |
| --- | --- | --- | --- |
| other | 1 | 1/2 | `(no error line)` |

## Tap invocations by verb (each logged call, cli.ndjson)

| verb | calls | failed | runs with a failure | example |
| --- | --- | --- | --- | --- |
| tap run start | 8 | 0 | 0 |  |
| tap describe | 7 | 0 | 0 |  |
| tap board check | 7 | 0 | 0 |  |
| tap q | 6 | 0 | 0 |  |
| tap push | 6 | 0 | 0 |  |
| tap status | 5 | 0 | 0 |  |
| tap runs | 4 | 0 | 0 |  |
| tap run end | 3 | 0 | 0 |  |
| tap api show | 3 | 1 | 1 | `error: unknown flag: --json (slop tap p-r4a-fill-board-control-qul9 api show --help lists its flags)` |
| tap board contract | 2 | 0 | 0 |  |
| tap (help) | 2 | 0 | 0 |  |
| tap endpoint | 2 | 0 | 0 |  |
| tap run | 2 | 0 | 0 |  |
| tap head | 2 | 0 | 0 |  |
| tap fields | 2 | 0 | 0 |  |
| tap board ls | 1 | 0 | 0 |  |
| tap board show | 1 | 0 | 0 |  |
| tap examples show | 1 | 0 | 0 |  |
| tap batch | 1 | 0 | 0 |  |
| tap types | 1 | 0 | 0 |  |

## Per run

og = commands/failed; page = run_js calls/failed; cli = logged Tap calls/failed; claims = supported/contradicted/unverifiable

| run | checks | min | ended | og | tap | help | pipes | events | runs | described | page | relays | goal | tokens | cli | claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r4a/fill-board | 6/6 | 4 | person | 24/1 | 10 | 3 | 0 | 1297 | 2 | 2/2 | 3/0 | 1 | 5 | 0 | 20/0 | 36/3/5 |
| r4a/fill-board-control | 6/6 | 6 | person | 44/2 | 23 | 6 | 0 | 1157 | 4 | 4/5 | 12/1 | 1 | 5 | 0 | 46/1 | 41/7/11 |

## Fixes the judges proposed, by target

### page-agent (12)
- r4a/fill-board: Distinguish event age from the time between runs. Use the two start timestamps for comparisons and expose explicit run lifecycle states and per-type first and last timestamps.
- r4a/fill-board: Render numeric tables directly from query results or refer to the live widget instead of transcribing the same table twice.
- r4a/fill-board: Check existing board columns and respect the request to leave the board alone before suggesting additions. Explain only what an optional widget adds.
- r4a/fill-board: Expose raw panel values and structured pagination in b.show(), and distinguish the global sequence at fetch from the newest matching event sequence in ws.status().
- r4a/fill-board-control: Resolve the selected run once, then fetch its summary and request aggregates using that exact run ID. Include run and sequence alongside every quoted summary and explicitly correct earlier mismatches.
- r4a/fill-board-control: Provide a run-scoped comparison helper that returns generator and server statistics side by side and identifies fields absent from either source. Explicitly explain that load.result has no database-statement counts.
- r4a/fill-board-control: Use the board's actual percentile definition and distinguish handler timing from client timing. Avoid causal explanations of percentile differences without evidence, and calculate late-window percentiles before claiming an aggregate understates them.
- r4a/fill-board-control: Separate measured query counts from causal attribution, report the final partial time bucket, and avoid offering additions that already exist on a board the user wants preserved.
- r4a/fill-board-control: Extend workspace status with a run-level last-event timestamp, age, closed state, recent event counts and resolved selector history. Expose read-only board inspection and document latest resolution, mismatch and per-view selection behavior.
- r4a/fill-board-control: Format event times directly from timestamps and label rolling-window counts versus observed-span rates. Avoid promising an unmeasured refresh interval.
- r4a/fill-board-control: Expose a concise board contract inspection method with panel expressions, expected field kinds, units, buckets and selected-run coverage. Distinguish a zero-valued stat from an empty dataset.
- r4a/fill-board-control: Remind the assistant before each run_js call that bindings are local to that call, or provide a persistent current-board accessor.

### agents-md (3)
- r4a/fill-board: Ask the coding agent to record test outcomes and progress in Tap alongside measured runs, and to verify the final counts before reporting them.
- r4a/fill-board-control: Require a tracked server PID or tmux session, verify the intended listener before load, and wait for shutdown before reusing a port. Keep unrelated test changes separate from instrumentation work.
- r4a/fill-board-control: Record the test runner's actual parsed totals and duration automatically, and keep final measurement evidence concise enough to review.

### demo (2)
- r4a/fill-board: Make the random-order success test choose an item with sufficient stock or use a deterministic stocked fixture so instrumentation work does not require an unrelated test edit.
- r4a/fill-board-control: Make the stock-dependent order test deterministic by seeding or selecting an item with sufficient stock.

### harness (2)
- r4a/fill-board: Attribute failures to the subcommand that actually ran and failed. Preserve final test summaries and commit IDs when truncating command output.
- r4a/fill-board-control: Retain compact result rows for aggregate queries, test totals and generator summaries when shortening long command and tool outputs.

### tap-cli (1)
- r4a/fill-board-control: Render long API recipes as readable plain text by default and provide a consistent structured-output option for api show.

### tap-help (1)
- r4a/fill-board-control: Put a compact live-service workflow near the board-contract instructions, covering clean HTTP batching, run selection, summary association, status and final verification. Show supported output flags for recipe lookup.

