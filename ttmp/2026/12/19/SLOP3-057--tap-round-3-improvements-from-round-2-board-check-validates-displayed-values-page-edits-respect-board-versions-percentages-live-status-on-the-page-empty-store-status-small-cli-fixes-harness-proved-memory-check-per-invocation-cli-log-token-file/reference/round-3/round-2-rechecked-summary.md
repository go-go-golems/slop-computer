# r2a, r2b, r2c

## Per scenario

| scenario | runs | all checks passed | checks | goal (mean) | OG commands (mean) | OG Tap commands (mean) | OG failed (mean) | page calls (mean) | minutes (mean) | contradicted claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flaky-tests | 3 | 3/3 | 18/18 | 5 | 77.7 | 44.3 | 3.7 | 19.3 | 11.3 | 14/124 |
| instrument-live | 3 | 3/3 | 21/21 | 4 | 94.7 | 39 | 5 | 41.7 | 20.7 | 29/195 |
| oversell-alert | 3 | 3/3 | 15/15 | 5 | 55.7 | 25 | 2.3 | 37 | 11.3 | 18/154 |
| slow-route | 3 | 3/3 | 21/21 | 5 | 68.3 | 23.3 | 5 | 17.3 | 8.3 | 9/114 |

## The OG's failed Tap commands by cause

Each error line counts once; "runs" is how many runs hit it.

| cause | errors | runs | example |
| --- | --- | --- | --- |
| query or board DSL, other | 8 | 6/12 | `error: TypeError: .id("5xx"): an id is a word like 'lat' or 'slow-faults'` |
| other | 7 | 4/12 | `error: invalid_argument: query failed: unrecognized token: ":"` |
| unknown verb or flag | 3 | 3/12 | `error: unknown flag: --run (slop tap p-r2a-instrument-live-90yc peek --help lists its flags)` |
| handlers need admin | 2 | 2/12 | `error: permission_denied: reset needs admin; you have interact` |

## Per run

og = commands/failed; page = run_js calls/failed; cli = logged Tap calls/failed; claims = supported/contradicted/unverifiable

| run | checks | min | ended | og | tap | help | pipes | events | runs | described | page | relays | goal | tokens | cli | claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r2a/flaky-tests | 6/6 | 4 | person | 44/3 | 27 | 11 | 0 | 187 | 25 | 2/3 | 0/0 | 0 | 5 | 0 |  | 20/0/5 |
| r2a/instrument-live | 7/7 | 22 | person | 105/8 | 31 | 17 | 0 | 170695 | 12 | 12/13 | 48/4 | 4 | 4 | 0 |  | 36/5/11 |
| r2a/oversell-alert | 5/5 | 8 | person | 59/2 | 37 | 15 | 0 | 3595 | 3 | 4/5 | 22/1 | 5 | 5 | 0 |  | 34/5/5 |
| r2a/slow-route | 7/7 | 9 | person | 98/9 | 35 | 16 | 0 | 2647 | 5 | 8/8 | 0/0 | 1 | 5 | 0 |  | 31/1/8 |
| r2b/flaky-tests | 6/6 | 19 | person | 132/5 | 77 | 20 | 1 | 374 | 41 | 3/4 | 35/4 | 6 | 5 | 0 |  | 35/9/8 |
| r2b/instrument-live | 7/7 | 21 | person | 63/3 | 36 | 8 | 0 | 429669 | 11 | 11/11 | 46/6 | 2 | 4 | 27 |  | 46/16/10 |
| r2b/oversell-alert | 5/5 | 13 | person | 59/4 | 16 | 10 | 0 | 21705 | 3 | 6/7 | 53/5 | 4 | 5 | 7 |  | 35/8/5 |
| r2b/slow-route | 7/7 | 8 | person | 39/1 | 17 | 5 | 0 | 26054 | 3 | 2/6 | 24/3 | 2 | 5 | 0 |  | 33/5/2 |
| r2c/flaky-tests | 6/6 | 11 | person | 57/3 | 29 | 11 | 0 | 154 | 21 | 3/3 | 23/0 | 2 | 5 | 0 |  | 38/5/4 |
| r2c/instrument-live | 7/7 | 19 | person | 116/4 | 50 | 16 | 0 | 22690 | 13 | 9/10 | 31/2 | 4 | 4 | 9 |  | 43/8/20 |
| r2c/oversell-alert | 5/5 | 13 | person | 49/1 | 22 | 6 | 0 | 3580 | 2 | 4/5 | 36/1 | 3 | 5 | 0 |  | 49/5/8 |
| r2c/slow-route | 7/7 | 8 | person | 68/5 | 18 | 13 | 0 | 18245 | 2 | 6/6 | 28/7 | 0 | 5 | 17 |  | 30/3/1 |

## Fixes the judges proposed, by target

### page-agent (57)
- r2a/flaky-tests: Make retrospective feedback distinguish workspace observations from actions actually taken, and check existing field descriptions before recommending new ones.
- r2a/instrument-live: Check type existence and counts by run immediately before diagnosing an empty panel. Read invalidation notes before recommending historical runs.
- r2a/instrument-live: Expose passive board refresh history with last render time, source sequence, newest matching event and selected-run state. Distinguish automatic repaint from a query executed by show().
- r2a/instrument-live: Check load.start, load.summary and recent matching traffic before waiting. When traffic has ended, report the observation limit and coordinate a new observation during load.
- r2a/instrument-live: Provide typed examples for ws.examples(), preview scope and SQL event payload access, with diagnostics tailored to each mistake.
- r2a/oversell-alert: On an empty store, give Robin a short request to relay to the coding assistant for real instrumented traffic. Avoid asking a shop operator to confirm internal field names or suggesting guessed handlers cannot work.
- r2a/oversell-alert: Support or document a working per-group percentage calculation and verify that a requested rate column is actually rendered before declaring success. Preserve appropriate precision in the overall rate.
- r2a/oversell-alert: Require evidence for universal statements, item rankings and test coverage. Query all grouped items and inspect test names or qualify what the summaries establish.
- r2a/oversell-alert: Include a live verification step in the alert workflow, use a persistent emissions table, and explicitly distinguish a Tap emission from delivery to an external pager.
- r2a/oversell-alert: Inspect a reported empty panel before replacing it and keep explanations limited to observed behavior. Check all event types before describing a run's contents.
- r2a/oversell-alert: Allow emitted event types to inherit a handler-provided description and expose progress notes prominently when the agent inspects a populated store.
- r2b/flaky-tests: Before diagnosing missing events, compare the selected parameter, rendered panels and a direct count for that run. Flag conflicting results and correct earlier explanations explicitly.
- r2b/flaky-tests: Validate a complete preview before proposing overrides, including subtitle text and selected-run totals. Warn when a callback appears to index the scalar stat value as rows.
- r2b/flaky-tests: Show replay semantics in the approval preview before installation, distinguishing simulated emissions, state reconstruction and live alerts. Explain alert scope in plain language before proposing a replacement.
- r2b/flaky-tests: For a request about one named test, filter by that name and deduplicate before updating failure counts. Verify duplicate events and a different failing test in a simulation.
- r2b/flaky-tests: Keep proposed handler state separate from installed state and avoid querying an uninstalled or discarded handler. Make reserved field access discoverable in handler examples.
- r2b/instrument-live: Warn or reject repeated `.view()` calls at preview and registration. Explain that `.group()` assigns a board category and show sections composed under one `ui.stack`.
- r2b/instrument-live: Compare the requested panel list with the preview's actual panel IDs before offering a plan. Check for existing boards again just before saving and prefer targeted additions to a working board.
- r2b/instrument-live: Validate scalar run IDs and provide a direct accessor for the current ID. Reject parameter descriptor objects with an actionable error.
- r2b/instrument-live: Provide a documented percentage aggregate or recipe and distinguish HTTP 5xx, all non-success responses and transport failures by default.
- r2b/instrument-live: Refresh measurements against one consistent snapshot before answering, retain the sample count and time interval for each slope, and distinguish historical readings from current board state.
- r2b/instrument-live: Compute load, idle and stop boundaries from event timestamps and compare memory samples against them before drawing causal conclusions. Check arithmetic and the direction of heap changes.
- r2b/oversell-alert: Provide a workspace health call with event count, last event, known sources and run state. When no events exist, immediately give the person a short request for the coding assistant specifying the event type, status, route, duration and useful stock fields. Clearly label any preconfigured alert as untested.
- r2b/oversell-alert: Keep service edits assigned to the coding assistant and provide Robin with a concise handoff backed by observed fields. Avoid promising to edit pantry from the page.
- r2b/oversell-alert: Cross-check displayed rates against raw counts as soon as events arrive, default operational panels to the latest relevant order run, and distinguish no orders from zero failures. Keep the all-run comparison and label historical alerts explicitly.
- r2b/oversell-alert: Separate observed stock snapshots from per-request mutations and event timestamps from request arrival times. Give the coder the race hypothesis, recommend an atomic guarded decrement and explicitly classify exhausted stock as 409. Leave schema-specific SQL to the coder unless the schema is available.
- r2b/oversell-alert: Report only the final displayed columns and verified changes. Consolidate related board edits into fewer plans and lead with the requested one-line cause and alert confirmation.
- r2b/slow-route: Validate query-per-request denominators against HTTP counts by run, route and phase before publishing. Use HTTP request counts for the average when request IDs repeat, and flag discrepancies in the preview.
- r2b/slow-route: Keep request latency, statement latency and unmeasured CPU time distinct. Qualify comparisons by run and phase, describe mixed load as one run, and avoid causal explanations for small changes without repeat measurements.
- r2b/slow-route: Refresh ws.boards() immediately before proposing a new board and compare its scope with any board created concurrently by the OG.
- r2b/slow-route: Show the correct accessor for fields that collide with query methods in ws.types() and generated examples.
- r2c/flaky-tests: Re-read the latest saved board immediately before replacement, check its version, and preserve concurrent edits or offer a merge. Show removed panels and changed query scopes in the plan.
- r2c/flaky-tests: When results span different phases, compare the original and current phase in the first answer and update the verdict, tiles and charts together. Distinguish suite failures from individual case failures.
- r2c/flaky-tests: Use one time-ordered definition of the latest phase for all panels. Derive run counts, test names, failure causes and captions from the same queries, or explicitly label a frozen comparison. Test the board with an additional phase and a new failure.
- r2c/flaky-tests: Calculate slowest p95 from grouped per-test percentiles with explicit value selection. Define flaky as observing both passes and failures, and keep consistently failing tests separate.
- r2c/flaky-tests: Check the final summary against each phase, keep milliseconds visible in formatted tiles, and place failure run IDs immediately after the failed count.
- r2c/instrument-live: Refresh ws.boards() before proposing creation and again before applying it. Detect a concurrently created board using the same event types and offer additions to that board.
- r2c/instrument-live: Render plan cards as readable operations with board name, panel title, ID and insertion point. Put complete source behind an expandable section.
- r2c/instrument-live: Use one timestamp cutoff for request counts and memory samples, distinguish generator duration from measurement span, and report the available history within a requested window.
- r2c/instrument-live: Separate observed RSS and heap trends from causal diagnosis. Check for retained application objects and compare post-GC floors across repeated loads before excluding heap retention or attributing memory to the allocator.
- r2c/instrument-live: Improve time-axis label placement and make layout diagnostics identify the affected panel and actionable remedy. Avoid repeated preview experiments when the same renderer issue persists.
- r2c/oversell-alert: Provide one workspace ingestion-status call reporting whether anything has ever arrived, the latest sequence and timestamp, and available types. Give an empty-store user a short, copyable request for the coding assistant.
- r2c/oversell-alert: Validate bucket arguments and reject unsupported grouping options with an example using bucket followed by groupBy.
- r2c/oversell-alert: Document how to calculate percentages from aggregate rows and the callback signatures for stat values and subtitles, with working examples.
- r2c/oversell-alert: Explain replay versus live emissions immediately after installation, show a distinct armed or simulated state, and request fresh traffic before proposing handler changes or unrelated layout work.
- r2c/oversell-alert: Test the installed handler with controlled fresh events, including sparse startup failures, a 5xx, cooldown and recovery after silence. Describe only the behaviors demonstrated, and distinguish rolling failures per second from the percentage of attempts failed.
- r2c/oversell-alert: Filter the derived peak by the selected run, compute last actual alert from emitted events, and reconcile the rate calculation against a known window before showing it.
- r2c/oversell-alert: Recheck the applied board and compare its panel IDs and displayed values to the promised layout. Preserve the attempts chart and provide an error-class time series when the user asks for failures over time by error.
- r2c/oversell-alert: Separate observed data from hypotheses. Report the actual distinct item count, calculate maximum cluster span explicitly, and avoid inferring retry behavior or catalog limits from one synthetic workload.
- r2c/oversell-alert: Keep operator replies focused on the requested question and provide a concise handoff containing the observed schema, run name, diagnosis and required verification. Surface shared notes to the coding assistant through an explicit suggested read.
- r2c/slow-route: Refresh run metadata and counts immediately before answering a live query. Group by e.run whenever multiple runs or a new progress note appear, and report one consistent snapshot.
- r2c/slow-route: Check existing boards before drafting a board and refresh the list before submitting a plan. Compare the requested metric, run IDs and measurement source with existing panels.
- r2c/slow-route: Label load-generator and service-side latency explicitly, and distinguish run-wide SQL counts divided by route counts from statements attributed to individual requests.
- r2c/slow-route: Document which UI attributes accept callbacks and reject function-valued titles or accidental function interpolation during preview.
- r2c/slow-route: Return a stable tile identifier from ws.show and require the assistant to verify it before citing a tile.
- r2c/slow-route: Teach the agent to preview first, submit a plan in a separate call, and inspect the saved board only after confirming that the plan was applied.
- r2c/slow-route: Include examples of the return shapes of ws.examples and help.search, fragment-dependent stat methods, and the correct grouping order for per-run time buckets.

### tap-cli (29)
- r2a/flaky-tests: Provide a non-mutating run-ID validation option so agents can diagnose invalid IDs without opening empty runs.
- r2a/flaky-tests: Have board check --data flag stat panels that return multiple rows without an explicit reduction or selection.
- r2a/instrument-live: Have board check exercise runtime formatters on sample rows and distinguish zero matching rows from rendering or query failures.
- r2a/instrument-live: Expose override paths, values, authors and timestamps alongside effective board parameters in board show --ir, with structured output available.
- r2a/instrument-live: Support a run filter on peek and report a working run-scoped q equivalent when unavailable.
- r2a/oversell-alert: Make empty `types` and `fields` results explain that fields are inferred after the first event. Have `describe` distinguish observed fields from unverified notes.
- r2a/oversell-alert: Provide a compact, readable default for API search and recipe results, with a direct command to retrieve the full example.
- r2a/oversell-alert: Separate replayed state, processed events and live emissions clearly in handler output, including a short explanation when replay populated rows without emitting alerts.
- r2a/oversell-alert: Add a first-class simulation marker for runs or pushed events that board queries can filter consistently, and document how to retain simulated alert evidence.
- r2a/slow-route: Offer expanded event fields in table output, with stable columns and an easy way to select run and numeric fields. Preserve the existing flat output for explicit aggregates.
- r2a/slow-route: Show the store name and an explicit empty result in human-readable listings while retaining machine-readable empty arrays.
- r2a/slow-route: Add a non-destructive way to annotate and supersede a run, expose the replacement in run listings and make that metadata available to board pickers.
- r2b/flaky-tests: Have `board check --data` report the rendered stat value, chosen column and subtitle alongside raw query samples. Warn on multi-column stats without an explicit value selector.
- r2b/flaky-tests: Support producer attribution consistently on batch ingestion or explicitly expose the supported source mechanism and default in batch help.
- r2b/flaky-tests: Provide structured output for `board show --ir` or an equivalent machine-readable inspection verb that includes panel bindings, overrides and version.
- r2b/instrument-live: Add `endpoint --url` returning a bare ingestion URL and a copyable environment assignment for service integrations.
- r2b/instrument-live: Support a latest-run selector filtered by required event types, with a clear empty-state explanation when a selected run lacks request telemetry.
- r2b/oversell-alert: Make empty `status` and `types` output distinguish an empty event log from an already configured workspace. List waiting boards, handlers and their referenced event types.
- r2b/oversell-alert: Add `contract <type>` or a read-only inference fallback for `describe` that combines board and handler field references, identifies their origins and provides a copyable sample event.
- r2b/slow-route: Support an explicit run ID on run end or provide a clear equivalent in the command usage, and show which previous run was closed when starting another.
- r2b/slow-route: Render the empty head state as `no open run` with a run start example.
- r2b/slow-route: Provide a persistent invalid-run marker with a reason and let comparison pickers exclude invalid runs by default.
- r2c/flaky-tests: Make board check --data warn when a stat without explicit selection returns multiple rows or ambiguous columns. Show the actual selected value and column. Apply the same diagnostic to page previews.
- r2c/instrument-live: Make board check --data report an explicit numeric row count or an unchecked status for every panel, including run-backed widgets. Only report universal success when every applicable query was actually evaluated.
- r2c/instrument-live: Add an override inspection verb and include retained panel IDs, authors and the effective version in board save output. Allow validation of the saved board with overrides applied.
- r2c/instrument-live: Give empty types, runs and board listings a short empty-state message with a relevant next command.
- r2c/oversell-alert: Render handler source as readable multiline code and provide a compact state view that summarizes arrays. Make JSON output easy to discover alongside these views.
- r2c/slow-route: Print a clear empty-state message with the store name and a useful next command for human-readable list output, while retaining empty arrays for structured output.
- r2c/slow-route: Make recipes directly retrievable by name and include the lookup command in recipe listings. Point matching example misses to the recipe.

### tap-help (23)
- r2a/flaky-tests: Make the admin requirement and store-wide effect of reset prominent and explain how to exclude empty probe runs from results.
- r2a/flaky-tests: Identify the SQL dialect, show a working events.data JSON extraction and numeric CAST example, and point to q for nested event queries.
- r2a/instrument-live: Document that tail format and tone callbacks receive the query's output row. Include raw-event and projected-row examples with newest-N behavior.
- r2a/instrument-live: Make recipe titles directly discoverable through api show and provide a compact live HTTP service example covering ingestion, descriptions and board validation.
- r2a/oversell-alert: Explain schema inference and the distinction between descriptive notes and validation at the start of the ingestion guide. Include a complete order outcome example with optional error, route and duration fields, and link directly to the full recipe.
- r2a/slow-route: Add a conditional aggregation example to the aggregate reference showing `x.max(e => x.when(...))` and explain when row expressions are evaluated.
- r2a/slow-route: Provide a Node service example for sending request events as they happen through a dedicated NDJSON stream, keeping startup messages off that stream and associating events with a named run.
- r2b/flaky-tests: Put the multi-column stat default and callback signatures directly in `api show ui.stat`, with examples of `.value(rows => ...)` and `.sub((value, c) => c.rows[0]...)`. Explain that output column order can differ from declaration order.
- r2b/flaky-tests: Extend the test-suite recipe with a per-run comparison of case count, distinct names and suite totals, plus a Node example covering file-level results and cleanup after nonzero exits.
- r2b/flaky-tests: Document the boundary between CLI default-parameter query checks and the currently rendered page. Include a short diagnostic procedure using the actual selected run and explicit stat selectors.
- r2b/instrument-live: Put a working Node NDJSON example near the start of `slop help tap`, explicitly distinguishing the apps ingestion host from SLOP_SERVER and the service's own load URL.
- r2b/instrument-live: Document reserved field names and `.at(name)` in query examples and flag collisions in type descriptions.
- r2b/oversell-alert: Put a short producer onboarding example in `slop help tap` covering workspace discovery, endpoint reporting, named runs, descriptions and per-run verification. Explain that batch stdin must contain only NDJSON and keep service startup logs separate.
- r2b/oversell-alert: Document aggregate arithmetic, NULL handling and a tested percentage recipe using failed count divided by total count, including a no-data case. Include examples for multiple chart series and grouping before bucketing.
- r2b/slow-route: Document the run lifecycle together with examples of closing a run and sending late events through push and batch. Explain what happens to unknown IDs. Retain the existing start auto-close wording and make it visible in the end help as well.
- r2b/slow-route: Provide a directly accessible HTTP before/after recipe with compact output, a dedicated NDJSON stream, run and phase tags, test reporting, and data checks before comparison.
- r2c/flaky-tests: Put the recipe index and a test-suite example in top-level Tap help, give api a descriptive summary, and document .having() alongside .where() with a grouped example.
- r2c/flaky-tests: Document callback signatures and available context for each ui.stat method directly in its help, including the interaction of custom formatting with units.
- r2c/instrument-live: Document q exit codes and stderr handling with a checked subprocess example. Preserve the existing actionable field-name collision error.
- r2c/instrument-live: Offer a compact plain-text recipe view and document bucket timestamps, percentile aggregation restrictions and ordering after map with working examples.
- r2c/oversell-alert: Replace the obsolete token instructions with the supported authentication path, including SLOP_TOKEN and the store-specific endpoint command. Include a minimal Node HTTP ingestion example.
- r2c/slow-route: Use `<store>` consistently and provide a complete HTTP comparison example covering named runs, ingestion, per-run percentiles, board registration and data checks.
- r2c/slow-route: Document reserved aggregate names beside field-access examples, including `e.data.at('max')`. Keep the existing actionable error.

### agents-md (18)
- r2a/flaky-tests: Recommend recording only actual test cases, calculating suite totals over the same population, and adding a stable phase field alongside display labels.
- r2a/flaky-tests: Ask the OG to distinguish measured Tap timings from source-derived constants and to provide a source reference for additional causal explanations.
- r2a/instrument-live: Require explicit process ownership, readiness checks and shutdown verification for benchmark runs. Announce a live run when traffic starts and keep it active long enough for an overlapping board check.
- r2a/instrument-live: Separate measured observations from causal conclusions, use the same run-scoped aggregates in notes and replies, and distinguish target rate from achieved throughput.
- r2a/oversell-alert: Specify the minimum request telemetry fields, including route and duration, and require test summaries to identify newly added regression cases.
- r2a/slow-route: Explicitly preserve prior measurements, mark invalid attempts and repeat them under new run IDs. Recommend validating request-local counters under overlapping load before accepting a baseline.
- r2a/slow-route: Ask agents to distinguish client load summaries from server request timings, document which requests are included, and specify event grain, canonical summaries and excluded diagnostic routes in type descriptions.
- r2a/slow-route: Require performance conclusions to state the limits of repeat measurements and check causal explanations against per-status data before attributing changes to a failure path.
- r2b/flaky-tests: Require the coding agent to reconcile suite totals with case counts and distinguish verified observations from UI hypotheses. Direct it to the page assistant for rendered-state checks before investigating platform internals.
- r2b/instrument-live: Require checking the relevant Tap summary before reporting test success and distinguishing load-generator numbers from server-side measurements. Require evidence of sustained-load memory behavior before declaring a leak resolved.
- r2b/instrument-live: Tell the coding agent to announce a live run ID immediately after launch, check the service process directly during shutdown, and coordinate board ownership through a shared note.
- r2b/oversell-alert: Require checking the actual server PID and listening port after teardown and before a comparison run. Give an example that starts Node separately from the directory change and verifies shutdown.
- r2b/oversell-alert: Direct agents to use documented endpoint and authentication mechanisms without printing environment credentials or inspecting process environments. Use PID, working directory and log descriptors to identify a leftover service.
- r2b/slow-route: Recommend checking that the newly launched server owns the benchmark port and is still alive before loading it. Require matching load.result and phase=load HTTP counts before accepting an after run.
- r2b/slow-route: Ask the OG to describe every emitted type, including phase and request-ID scope, and verify the stored descriptions before claiming coverage.
- r2c/flaky-tests: For diagnosis requests, preserve the baseline and ask before changing the tests themselves. Separate measured Tap results from local verification and source-based explanations, and record supporting measurements for performance causes.
- r2c/instrument-live: Require a final comparison between observed and described event types, and record any exceptions explicitly before claiming complete schema coverage.
- r2c/instrument-live: Require a reproducible memory regression check on the final service, with an explicit measurement interval, post-load samples and a distinction between fixing retained objects and proving RSS stability.

### tap-errors (17)
- r2a/flaky-tests: Include the quoted offending run ID with whitespace escaped and give the permitted character pattern.
- r2a/flaky-tests: When SQL fails on a PostgreSQL-style cast, identify the unsupported syntax and suggest CAST(expression AS REAL).
- r2a/instrument-live: Include the panel ID, component, callback signature and available row keys in formatter errors. Point out projected rows with no data field.
- r2a/instrument-live: Name the failing component and show its valid signature and ID grammar during board validation.
- r2a/oversell-alert: Give aggregate arithmetic failures an actionable example of a supported rate expression or presentation-layer calculation.
- r2a/slow-route: Report the board source line, column and offending expression on build errors. When possible, identify an aggregate argument referencing an out-of-scope row variable and suggest the lambda form.
- r2a/slow-route: Include the safe new-run recovery command in the reset permission error, as the existing reset help already does.
- r2b/flaky-tests: For unsupported batch flags, suggest the working equivalent immediately. For query evaluation errors, include the offending expression and its location.
- r2b/oversell-alert: When an Ask-mode lookup references a pending creation, explain that the object is planned and can be queried after the plan is applied in the next call.
- r2b/slow-route: Detect nested aggregate expressions and recommend conditional counting or grouping, preserving the panel ID in the diagnostic.
- r2b/slow-route: Recognize aggregate helpers mistakenly invoked on an event and suggest x.countDistinct(e.data.req) instead of a JSON field.
- r2c/flaky-tests: Detect references to aggregate aliases in event callbacks. Recommend .having() for post-aggregation filtering and explain how to select an existing aggregate instead of aggregating its alias as an event field.
- r2c/flaky-tests: Replace the raw sub callback exception with a message describing the argument and a supported way to display values from other panels.
- r2c/instrument-live: Explain that the presence of a percentile anywhere in agg restricts every output expression, and show how to calculate a percentage in a subsequent map.
- r2c/oversell-alert: When raw SQL references a missing event payload column, suggest JSON extraction or the equivalent e.data field.
- r2c/slow-route: When a described type has no events, distinguish that state from an unknown type and suggest checking the ingestion endpoint and open run.
- r2c/slow-route: Identify the failing expression and captured variable in DSL scope errors. Suggest `.run(r)` for a captured run ID where applicable.

### harness (9)
- r2a/flaky-tests: Mark the page assistant as unexercised when it has no turns and separate any retrospective schema review from observed interaction failures.
- r2a/slow-route: Reconcile board validation with the CLI by recording the evaluated board version, parameter values and per-panel reasons for missing data.
- r2a/slow-route: Skip retrospective authorship questions for an unused assistant, or explicitly supply its participation history and distinguish observations from hypothetical advice.
- r2b/flaky-tests: Associate failures with individual invocations and preserve the actual error line. Parse formatted durations with thousands separators when matching replies against stored values.
- r2b/instrument-live: Report the retained-list invariant separately from RSS growth and include a warmed-up repeated load and cooldown comparison alongside the existing threshold.
- r2b/slow-route: Attribute a failed compound shell command to the failing subcommand alone when collecting verb-level errors.
- r2c/flaky-tests: Parse thousands separators in duration claims and distinguish source constants from measured durations when matching replies to the store.
- r2c/instrument-live: Expose the exact final memory-test invocation and unrounded start and end samples, and pair the RSS threshold with a direct history-retention check so the two outcomes can be distinguished.
- r2c/slow-route: Report which panel kinds the checker counts as populated and distinguish rendered charts and static text from empty query results.

### demo (9)
- r2a/instrument-live: Add a reproducible memory regression check that measures RSS growth after warmup and tests internal history retention. Compare equal uptime and repeat loads on one server before claiming stability.
- r2a/slow-route: Provide a server lifecycle helper that starts a specific process, waits for readiness and stops that exact process for benchmark repeats.
- r2b/instrument-live: Add a deterministic regression test for the internally retained entry count or retained bytes, plus sustained-load memory verification. Keep the API response-length test as a separate contract test.
- r2b/instrument-live: Make the random-order test select an item known to have stock and document what the load generator's failed counter measures.
- r2b/oversell-alert: Make the random-order test deterministic with a quantity guaranteed by the fixture, and document how telemetry can be disabled or replaced with a no-op reporter during tests.
- r2b/slow-route: Give requests a unique identifier across test server instances and load processes, and emit the same identifier on request and database events.
- r2c/instrument-live: Add a reproducible memory-load test that records the recent-history size, retained body count, RSS and heap over repeated loads, separately from the endpoint response test.
- r2c/oversell-alert: Make the random-item test choose a known purchasable quantity and retain a separate deterministic insufficient-stock test.
- r2c/slow-route: Provide a working Node test reporter example outside the auto-discovered test directory, including a destination for each reporter, and make the random-order fixture deterministic.

### slop-cli (4)
- r2a/oversell-alert: Align authentication instructions with commands available in the installed CLI and indicate whether a usable credential is configured without exposing its value.
- r2b/instrument-live: Return a diagnostic for store event POSTs sent to the control-plane host that points to `slop tap <store> endpoint`.
- r2c/instrument-live: Make the endpoint help explain how an already authenticated service can submit events without printing credentials or guessing an authentication command.
- r2c/oversell-alert: Give an authentication-specific correction for an unknown token command instead of suggesting an unrelated app alias.
