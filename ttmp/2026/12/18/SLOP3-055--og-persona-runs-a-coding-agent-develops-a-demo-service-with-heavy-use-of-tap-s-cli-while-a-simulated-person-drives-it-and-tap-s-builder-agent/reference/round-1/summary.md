# r1a, r1b, r1c

## Per scenario

| scenario | runs | all checks passed | checks | goal (mean) | OG commands (mean) | OG Tap commands (mean) | OG failed (mean) | page calls (mean) | minutes (mean) | contradicted claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flaky-tests | 3 | 3/3 | 18/18 | 5 | 77.3 | 43 | 14 | 14.7 | 8 | 6/112 |
| instrument-live | 3 | 2/3 | 18/20 | 4.3 | 117 | 49.3 | 8.7 | 59 | 22 | 44/234 |
| oversell-alert | 3 | 2/3 | 14/15 | 4 | 68.3 | 32.7 | 7.7 | 47.7 | 13.7 | 28/170 |
| slow-route | 3 | 3/3 | 21/21 | 5 | 61.7 | 36.3 | 10 | 21.3 | 7 | 9/108 |

## The OG's failed Tap commands by cause

Each error line counts once; "runs" is how many runs hit it.

| cause | errors | runs | example |
| --- | --- | --- | --- |
| list flag split at a comma (--set, --field) | 47 | 10/12 | `error: Error: --field takes name=note` |
| query or board DSL, other | 30 | 5/12 | `error: Error: events have seq, ts, run, source, type, data; "fails" is not one of them. JSON fields are under e.data: e.data.fails.` |
| board save cannot create a board | 20 | 9/12 | `error: not_found: no document boards/pantry-tests` |
| query: .select/.latest after .agg, field names | 7 | 4/12 | `error: Error: .select(…) after .agg(…): .agg already names the output columns; keep the ones you want in .agg({ … }), or pick one on the panel with .value((rows` |
| handlers need admin | 6 | 6/12 | `error: permission_denied: handlerInstall needs admin; you have interact` |
| unknown verb or flag | 5 | 4/12 | `error: unknown command "list" for "slop tap p-r1a-flaky-tests-44t7 run"; did you mean "ls"?: its verbs are end, ls, start (slop tap p-r1a-flaky-tests-44t7 run -` |
| other | 4 | 4/12 | `(no error line)` |
| the store left out (slop tap <verb> …) | 4 | 1/12 | `error: no store "head" on http://slop.localhost:18391 (give a store id: tap names no title document)` |
| malformed JSON input | 2 | 2/12 | `error: invalid_argument: batch: --json: stdin, line 1, column 2: unexpected end of JSON input (0 events stored before it)` |
| permission, other | 2 | 2/12 | `error: permission_denied: sql.query needs a token with the admin scope` |

## Per run

og = commands/failed; page = run_js calls/failed; claims = supported/contradicted/unverifiable

| run | checks | min | ended | og | tap | help | pipes | events | runs | described | page | relays | goal | claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r1a/flaky-tests | 6/6 | 11 | person | 88/21 | 53 | 13 | 0 | 335 | 34 | 4/4 | 32/2 | 4 | 5 | 32/2/6 |
| r1a/instrument-live | 7/7 | 34 | person | 122/9 | 46 | 24 | 0 | 440642 | 9 | 13/17 | 78/7 | 3 | 5 | 46/14/15 |
| r1a/oversell-alert | 4/5 | 15 | person | 89/7 | 42 | 16 | 0 | 3280 | 7 | 5/8 | 52/7 | 5 | 3 | 42/9/8 |
| r1a/slow-route | 7/7 | 6 | person | 52/7 | 32 | 13 | 2 | 24197 | 2 | 5/5 | 9/5 | 1 | 5 | 22/0/1 |
| r1b/flaky-tests | 6/6 | 5 | person | 67/6 | 33 | 12 | 0 | 131 | 12 | 2/3 | 0/0 | 1 | 5 | 24/0/2 |
| r1b/instrument-live | 5/7 | 22 | person | 167/8 | 67 | 16 | 0 | 21017 | 14 | 10/12 | 67/7 | 3 | 3 | 62/21/21 |
| r1b/oversell-alert | 5/5 | 16 | person | 63/9 | 28 | 6 | 0 | 3341 | 3 | 5/6 | 52/5 | 0 | 5 | 42/14/9 |
| r1b/slow-route | 7/7 | 8 | person | 60/11 | 36 | 12 | 0 | 17455 | 2 | 5/5 | 32/7 | 2 | 5 | 32/4/4 |
| r1c/flaky-tests | 6/6 | 8 | person | 77/15 | 43 | 11 | 0 | 175 | 5 | 4/4 | 12/1 | 2 | 5 | 31/4/11 |
| r1c/instrument-live | 6/6 | 10 | person | 62/9 | 35 | 11 | 0 | 11872 | 7 | 12/13 | 32/4 | 1 | 5 | 34/9/12 |
| r1c/oversell-alert | 5/5 | 10 | person | 53/7 | 28 | 8 | 0 | 3587 | 4 | 1/6 | 39/6 | 2 | 4 | 38/5/3 |
| r1c/slow-route | 7/7 | 7 | person | 73/12 | 41 | 14 | 0 | 24812 | 2 | 6/6 | 23/6 | 2 | 5 | 30/5/10 |

## Fixes the judges proposed, by target

### page-agent (68)
- r1a/flaky-tests: Expose effective panel source, query ordering, table sort, override origin and changes since the previous revision in b.show or b.ir. Notify the assistant when another writer removes edited panels.
- r1a/flaky-tests: Preview the complete card pair with units and subtitles before requesting one approval. Check the final rendered values against the newest suite event.
- r1a/flaky-tests: Report plan decisions exactly, avoid speculating about discarded changes or query causes, and distinguish a screenshot's sample-row limit from actual viewport visibility.
- r1a/instrument-live: Scope memory to the selected run and derive available PIDs from that run's current events. Keep lifecycle markers under the same selection and warn when historical samples lack PIDs.
- r1a/instrument-live: Reject out-of-list defaults or display the actual value with a warning. Document numeric and labeled options, type matching and the distinction between value() and its returned value field.
- r1a/instrument-live: Support editing a single parameter's options and default with a visible diff while preserving unrelated overrides and panels.
- r1a/instrument-live: Require an explicit major-GC signal before calling sample minima a retained live set. Distinguish evidence of stable heap from hypotheses about native memory and telemetry overhead.
- r1a/instrument-live: Recheck lifecycle events and the active run immediately before answering. Label full-run and windowed metrics separately and distinguish board panels from chat widgets.
- r1a/instrument-live: After a narrow user request, inspect the existing source and parameter state first, apply the smallest change, and verify both the effective value and displayed chip before responding.
- r1a/instrument-live: Improve expression help and diagnostics for conversions and reserved identifiers, and flag empty selections in previews.
- r1a/instrument-live: Keep time-axis labels inside the chart and avoid spending repeated calls testing bucket sizes for the same rendering defect.
- r1a/oversell-alert: Require a fresh live failure test after every handler revision before claiming the alert works. Compare matching input sequence, derived progress and actual emission count, and report any failure to advance.
- r1a/oversell-alert: Handle events without a run explicitly when using per-run keys, and test both named and unscoped traffic. Preserve separate error and info cooldown clocks so a refusal cannot suppress an error.
- r1a/oversell-alert: Offer an on-demand handler simulation over a chosen query with triggering sequences, emitted payloads and suppression reasons. Distinguish simulation, replay, live emission and notification delivery in replies.
- r1a/oversell-alert: Warn when a constant handler key combines multiple runs or chart marks and panels use different run filters. Validate all board warnings before announcing completion.
- r1a/oversell-alert: Show separate counters for 5xx errors, expected refusals and emitted alerts. Reserve 'paged' for confirmed delivery, label historical snapshots accurately, and filter any paging notification by severity.
- r1a/oversell-alert: Avoid inferring initial stock or restock history from refusal snapshots. Check the applicable event history and distinguish observations from hypotheses.
- r1a/oversell-alert: Make ws.retune accept the same predicate form as handler.where or document its source-text requirement in the signature. Clarify symbolic field-name collisions and validate query-specific parameters.
- r1a/oversell-alert: Make the read-only SQL check distinguish quoted JSON paths from SQL operations.
- r1a/slow-route: Document the complete long-form comparison call `ws.compare(rows, {key:'route', by:'run', value:'p95', baseline:'baseline-items'})`. Validate all required options together and distinguish a baseline column from a run ID.
- r1a/slow-route: Show a query-backed per-route pivot using conditional aggregates and ui.table. Explain that computed JavaScript rows can be returned directly but cannot be passed to ui.table.
- r1a/slow-route: Include a tested example of accessing parameters inside aggregate lambdas and binding a widget to selected runs. Clarify the supported scope in diagnostics.
- r1a/slow-route: Separate observed latency changes from causal conclusions and distinguish server timing from client timing. Report that no large server-side regression was observed and that one health request per run is inconclusive.
- r1b/instrument-live: Refresh the type catalog and inspect recent status and run distributions immediately before recommending a replacement. Distinguish types absent from a snapshot from types that have never been emitted, and read OG notes for producer changes.
- r1b/instrument-live: Prioritize the requested change and reuse existing board source. For a live board, default to incoming events across runs or choose the newest run containing requests. Explain how event-relative windows affect freshness.
- r1b/instrument-live: Expose preview rendering through the same inspection interface as saved boards, with axis names, overflow pixels, data timestamps and severity. Let the agent distinguish a cosmetic warning from a missing query result.
- r1b/instrument-live: Validate chart titles against bucket widths and avoid hardcoded limits when telemetry reports null. Compare route-specific values with the route query before quoting them.
- r1b/instrument-live: Separate observed slopes from causal explanations. Check the freshest sample and load state before declaring a plateau, and avoid ruling out retention from an idle interval or a short warm-up.
- r1b/oversell-alert: On an empty store, promptly provide a short instrumentation request for the coding assistant. Wait for actual types or explicit agreement before installing a board and handlers, and distinguish an armed rule from a tested one.
- r1b/oversell-alert: Provide an ingestion-status method showing the mounted events URL, last accepted event and recent ingestion failures, with a discoverable ingestion help entry.
- r1b/oversell-alert: Include a per-run failure-rate recipe using failures divided by all attempts, with separate 409 and 500 rates. Explain route-level counts and distinguish load summaries from event counts.
- r1b/oversell-alert: Add working examples for aggregate arithmetic using row-level map, parameterized preview queries, stat values and table annotations.
- r1b/oversell-alert: Make failed plans explicitly report that nothing was submitted or applied, show staged operations and document the receipts available inside a plan.
- r1b/oversell-alert: Document whole-board replacement and expose or document handler disable/removal in workspace help, including the distinction between page capabilities and store actions.
- r1b/oversell-alert: Make read-only SQL validation distinguish quoted fields and JSON paths from transaction statements.
- r1b/oversell-alert: Preserve existing alert types and historical panels when retuning a rule. Prefer structured status for new events, fall back to reason for legacy rows and display an unclassified count.
- r1b/oversell-alert: Explain replay, emission history and paging separately. Verify actual notification capabilities before claiming pages were delivered or proposing routing, and avoid claiming individual delivery guarantees from totals.
- r1b/slow-route: Document ws.types() as a keyed object and show a working enumeration example in the workspace reference.
- r1b/slow-route: Include a tested route-by-run percentile recipe covering x.and, groupBy before bucket, supported series aggregations and parameter binding inside every nested lambda.
- r1b/slow-route: Support section children in ui.each or document the restriction. Return row-qualified child identifiers and titles in preview and show output.
- r1b/slow-route: Reserve enough horizontal space for the final time-axis label and test line charts across widget widths and bucket sizes.
- r1b/slow-route: Verify every cross-route statement against per-run rows before replying, and explicitly correct prior claims when later queries disprove them.
- r1b/slow-route: Use explicit baseline and comparison selectors from the first proposal, preserve requested route detail, and label grouped results clearly. Render the two run tiles in two columns ordered A then B.
- r1b/slow-route: Keep the named baseline selectable beyond the latest 20 runs and distinguish a moving latest comparison from a pinned after run.
- r1c/flaky-tests: Warn in previews when a stat receives multiple rows or columns without an explicit value selector. Show a single-row aggregation example.
- r1c/flaky-tests: Document supported aggregate arithmetic and show a working failure-percentage recipe using mapped result rows.
- r1c/flaky-tests: Provide a tested example combining duration series by attempt with sparklines and document when to use split line charts.
- r1c/flaky-tests: Support selectors restricted to runs containing the board's event type, and keep chat widgets scoped to the same run or explicitly explain their different scope.
- r1c/instrument-live: Check every displayed status bucket against grouped raw statuses and fix the 4xx predicate to exclude 5xx.
- r1c/instrument-live: Filter memory panels to server samples consistently, including RSS and heap, and distinguish latest event time from latest ingestion sequence.
- r1c/instrument-live: Provide a timestamped feed snapshot with store-wide and selected-run rates, last received sequence, last request time and producer stop reasons. Refresh just before replying and qualify process-state conclusions.
- r1c/instrument-live: Offer a newest-run-with-requests selector and warn on zero request rows even if notes or probe events exist. Ensure plan titles describe the actual operations.
- r1c/instrument-live: Show the target run's current event count in approval plans, respect a rejected change without endorsing stale reasoning, and verify warning colors against a genuine zero case.
- r1c/instrument-live: Use observed request durations for a slow-request panel with a labeled threshold when a dedicated type is absent. Distinguish lack of observed events from proof that a producer can never emit them.
- r1c/instrument-live: Compare percentiles from the same event type and measurement point across runs.
- r1c/instrument-live: Make API return shapes and execution order explicit in help, with examples of awaiting types, ordering before ws.rows and passing a board handle to screenshot.
- r1c/instrument-live: Validate SQL snippets for missing FROM clauses and include the exact failed SQL in diagnostics before attributing an error to the database.
- r1c/oversell-alert: Require a distinction between observed stock snapshots and writes attributable to one request. Treat overlapping requests as a competing explanation, consult the OG's fix notes, and explicitly correct a prior diagnosis when the evidence changes.
- r1c/oversell-alert: Check absolute statements against grouped results before answering, and use the query DSL's equality operator in evidence widgets.
- r1c/oversell-alert: Label stock charts as observed differences, distinguish cumulative replayed history from failures received since installation, and avoid attributing differences between unmatched workloads to one cause.
- r1c/oversell-alert: Explain that the installed handler updates state and the open board provides toasts. Verify a fresh failure and its state change in the reply, and make clear whether a separate alert event was implemented.
- r1c/oversell-alert: Document the difference between ordinary JavaScript handler predicates and query column expressions, with adjacent examples for boolean filters.
- r1c/oversell-alert: Give deferred mutations an explicit pending receipt, report failed operations separately from successful application, and teach the assistant to verify installed state in a subsequent call.
- r1c/oversell-alert: Provide a short board-building recipe covering grouped buckets, expression conjunctions, stat value extraction and comparison of long-form run data. Encourage grouping related board edits into one plan.
- r1c/slow-route: Warn on unused board parameters and test the shortest and longest window before claiming that the control works. Keep the run comparison independent of the window.
- r1c/slow-route: Document slug versus display title, groupBy before agg, and compare attributes with a working `.use('compare').set('better','lower')` example.
- r1c/slow-route: Provide a supported way to render SQL results as a table, clearly distinguishing static rows from a live query.
- r1c/slow-route: Check freshness against wall time, calculate percentile gaps directly, and distinguish similar route medians from unchanged tails or error rates. Keep the diagnosis brief when requested.

### tap-cli (33)
- r1a/flaky-tests: Make board save create a missing board and distinguish creation from updating an existing document. Test both paths with interact permissions.
- r1a/flaky-tests: Preserve compatible panel overrides when updating board source, report removed panel IDs and require an explicit reset to discard edits. Include the board revision in save output.
- r1a/flaky-tests: Warn or reject when latest or limit precedes an aggregate that still reads the full event set. Offer latest(1).select or last() for newest-event values.
- r1a/flaky-tests: Parse each repeated describe --field argument as a single name=note pair, preserving commas in the note.
- r1a/instrument-live: Make board save create a missing board document atomically and make board ls tolerate missing documents.
- r1a/instrument-live: Preserve each repeated describe --field argument verbatim, including commas in its note.
- r1a/oversell-alert: Provide a store-specific endpoint command or include the mounted ingestion URL and authentication variable name in head output, with a non-writing connectivity check.
- r1a/oversell-alert: Preserve commas inside individual --set and --field arguments and support repeated flags for multiple entries.
- r1a/oversell-alert: Add handler show with effective source, key, predicate, cooldown state, version, last processed sequence and live emission count.
- r1a/oversell-alert: Make API search and nested query results readable in narrow terminals through compact output or a clear JSON-output hint.
- r1a/slow-route: Preserve commas inside each repeated --field and --set argument. Split each argument at its first equals sign and use repeated flags for additional entries.
- r1a/slow-route: Make board save create a missing board and preserve the source title and group on creation. Add a regression test that saves a checked board into an empty store.
- r1b/flaky-tests: Make board save create a missing board and update an existing one, with a regression test for the first save on an empty store.
- r1b/flaky-tests: Preserve commas inside each repeated --field value and parse each name=note argument independently.
- r1b/instrument-live: Make board save create a missing board atomically, with an explicit option for update-only behavior.
- r1b/instrument-live: Add a board validation mode that executes queries with resolved defaults and reports each panel's row count, latest timestamp and errors. Warn when the selected run lacks a required event type.
- r1b/instrument-live: Support revision-aware saves and show a diff or require explicit replacement when the stored board changed since the CLI last read it.
- r1b/oversell-alert: Expose the exact mounted events URL in `head` or a dedicated `endpoint` command, along with authentication availability without revealing credentials.
- r1b/oversell-alert: Treat each repeated `describe --field` argument as one literal name-and-note pair, preserving quoted commas.
- r1b/slow-route: Make board save create a missing board document and update an existing one. Add a first-save test against an empty store.
- r1b/slow-route: Parse each repeated --field argument as one literal name=note pair, preserving commas inside the note.
- r1c/flaky-tests: Treat each repeated --field argument as one literal name=note pair, preserving commas in the note.
- r1c/flaky-tests: Provide executable board source from examples, with JavaScript comments or a source-only output mode.
- r1c/flaky-tests: Test board save against a fresh store and ensure the first save creates any required storage and board document atomically.
- r1c/flaky-tests: Allow installation of ordinary examples without unrelated admin-only grant inspection, or identify the required grant before installation.
- r1c/instrument-live: Make board save create a missing board atomically and test the first save on a fresh store.
- r1c/instrument-live: Treat each repeated --field as one literal name=note argument, preserving commas in quoted prose.
- r1c/oversell-alert: Treat each repeated describe --field argument as a single raw name=note value, splitting only on the first equals sign.
- r1c/oversell-alert: Show the sample size and full event count separately in fields output, with an option to inspect the full population.
- r1c/oversell-alert: Expose the mounted ingestion URL and the name of the authentication environment variable through a store-specific endpoint command, without printing credentials.
- r1c/slow-route: Make board save create a missing board as well as update an existing one, preserving overrides on updates. Test first saves in an empty store.
- r1c/slow-route: Treat each repeated --field argument as one name=note pair, splitting only on its first equals sign and retaining commas in the note.
- r1c/slow-route: Provide an explicit field accessor that works for payload keys named max and other DSL methods in both CLI and page queries.

### tap-errors (30)
- r1a/flaky-tests: Identify the malformed field fragment and explain comma splitting or escaping when parsing fails.
- r1a/flaky-tests: Distinguish grouped aliases from raw event fields and point to the offending panel and aggregate expression, with a valid rewrite for percentile calculations.
- r1a/flaky-tests: When batch receives a standalone opening brace, suggest compact NDJSON and show a jq -c example.
- r1a/instrument-live: Identify the conflicting field or aggregate, show the board line and provide a tested expression for accessing a field named max.
- r1a/oversell-alert: When a comma creates an invalid key-value fragment, identify the split and suggest --data with a JSON example.
- r1a/slow-route: Identify the offending flag value and explain comma handling. For push, include a working --data JSON example in the error.
- r1a/slow-route: When saving fails because the board is absent, explain the creation path and include an executable example using the supplied board name.
- r1b/flaky-tests: When a board cannot be created, explain the reason and provide a working creation command or workflow.
- r1b/flaky-tests: Identify the offending --field argument or parsed fragment and explain any separator or escaping rules.
- r1b/flaky-tests: When an unknown Tap verb belongs to the parent CLI, suggest the appropriate command namespace.
- r1b/instrument-live: When a flag parser encounters an invalid fragment, identify the original flag occurrence, explain comma splitting if applicable, and show a working JSON alternative. Include source line and column for board compilation errors.
- r1b/instrument-live: Explain DSL property-name collisions and provide an explicit field accessor for keys such as max. Include the failing expression and source location.
- r1b/oversell-alert: For missing board or handler tables, suggest the corresponding board and handler inspection commands. For denied SQL access, point delegates to Tap's read-only query command.
- r1b/oversell-alert: Identify the rejected field or fragment and explain the accepted syntax, avoiding duplicate error prefixes.
- r1b/slow-route: If board creation cannot proceed, identify the missing document, explain whether creation is supported and provide an actionable next command.
- r1b/slow-route: Report the offending field value or fragment and explain delimiter handling. Remove the duplicated error prefix.
- r1b/slow-route: Replace 'internal: undefined' with a diagnostic naming the failing widget, child kind, row key and supported alternatives.
- r1c/flaky-tests: Identify the offending field argument and explain any list splitting instead of returning a generic syntax error.
- r1c/flaky-tests: Map board parse errors to the original source line, show the offending token, and suggest // for a leading # comment.
- r1c/flaky-tests: Distinguish missing board, missing collection, and permission errors on save, and give a supported recovery command.
- r1c/flaky-tests: Warn when a post-aggregation where expression references aggregate aliases and suggest having.
- r1c/flaky-tests: Explain the unsupported percentile query shape and show a valid grouped percentile example for the current query.
- r1c/instrument-live: Report the offending field argument and parsed fragment when describe rejects a note.
- r1c/instrument-live: Detect collisions between JSON field names and DSL methods, and suggest a tested literal-field accessor or a rename.
- r1c/instrument-live: Distinguish an unknown aggregation helper from an unknown JSON field and point to the supported aggregation recipe.
- r1c/oversell-alert: Identify the offending field argument and explain comma parsing if list splitting remains enabled.
- r1c/oversell-alert: When a query uses an array method on a JSON column, suggest inspecting the raw event with peek -o json and filtering the returned array outside the query.
- r1c/slow-route: If a board cannot be created, distinguish a missing board from a missing store and give a working creation command.
- r1c/slow-route: Identify the offending field fragment and explain separator parsing when a note fails validation.
- r1c/slow-route: Detect field and method collisions and suggest the explicit accessor instead of repeating the rejected expression.

### agents-md (21)
- r1a/flaky-tests: Have the OG read the current board before editing, preserve page-authored changes and verify rendered stats and table order after publishing. Encourage one assistant to own board edits while the other supplies events.
- r1a/instrument-live: Assign live board ownership to the page assistant when both assistants are active. Have the OG publish schema, run and process details early and synchronize board source after edits settle.
- r1a/instrument-live: Separate instrumentation from unrelated behavior changes and record run-scoped verification for every reported benchmark, including sent, failed and dropped counts.
- r1a/oversell-alert: Ask the OG to reconcile load-generator summaries with order-event totals, state the denominator's source and flag discrepancies before reporting rates.
- r1a/slow-route: Direct agents to use `slop whoami` and store metadata for access checks and avoid printing environment credentials.
- r1b/instrument-live: Assign the OG responsibility for instrumentation and the page assistant responsibility for the shared live board. Require rereading the current board before editing or giving instructions about its controls.
- r1b/instrument-live: Require a repeatable under-load memory regression check after a retention fix, alongside the functional test for the buffer bound. Report the observed growth and remaining uncertainty when the result exceeds the threshold.
- r1b/oversell-alert: Require isolated smoke traffic and benchmark runs, use a dedicated probe type, and verify ingestion before starting load. Avoid resetting shared history to remove a probe.
- r1b/oversell-alert: Require checking each benchmark's route-specific summary against event totals and explaining discrepancies in the journal and final reply.
- r1b/slow-route: Tell the coding assistant to inspect existing run data after producer failures, preserve collected baselines and avoid resetting the shared store during recovery.
- r1b/slow-route: Have the OG distinguish server timings from client timings in notes, report status counts explicitly and qualify conclusions from tiny samples.
- r1b/slow-route: Coordinate board ownership through the shared run notes or board listing. Let the page assistant own the comparison when it is already building one.
- r1c/flaky-tests: Encourage checking for a board being built by the page assistant before attempting parallel board creation, and rechecking before storage workarounds.
- r1c/flaky-tests: Recommend publishing each completed attempt incrementally and closing failed measurement sessions with a clear status.
- r1c/flaky-tests: Require checking grouped timing bounds against every row and distinguishing observed reliability from a guarantee in user-facing summaries.
- r1c/instrument-live: Recommend assigning run and store variables before backgrounding only the individual processes, verifying their IDs and notifying the person while load is active.
- r1c/instrument-live: Keep instrumentation work scoped to observation unless the person requests application fixes. Preserve an unchanged baseline and call out discovered bugs separately.
- r1c/instrument-live: Document how to separate server, load-generator and test telemetry, including a service discriminator on memory events and a check that board event types actually arrive.
- r1c/oversell-alert: Tell the coding assistant to explain the concurrency mechanism in plain language, correct mistaken diagnoses relayed by the user, and distinguish missing items from insufficient inventory when describing the fix.
- r1c/oversell-alert: Recommend managing the exact server process by its recorded PID and avoiding broad process-name termination during benchmark runs.
- r1c/slow-route: Have the OG check existing boards before building another comparison and identify a shared primary board through a progress event. Require a recorded comparison before claiming byte-identical responses.

### tap-help (20)
- r1a/flaky-tests: Add a tested suite-dashboard example covering newest-run cards, explicit descending table sorting, per-test counts, phase comparisons and checks against rendered values.
- r1a/flaky-tests: Document aggregate expression scope, supported arithmetic, filtering after grouping and percentile restrictions with working failure-rate examples.
- r1a/flaky-tests: Mark admin-only handler operations in examples and provide a query-only alternative for interact users.
- r1a/instrument-live: Show how to resolve the mounted ingestion URL and include a minimal buffered Node NDJSON client with run assignment, backpressure and shutdown flushing.
- r1a/instrument-live: Provide a service-monitoring example covering per-route percentiles, status counts, memory and run selection, with compact readable API output.
- r1a/oversell-alert: Document mounted endpoint discovery, the token source, HTTP NDJSON ingestion and reset's admin requirement. Show how to keep server startup text out of a batch stream.
- r1a/slow-route: Add a short end-to-end HTTP comparison example covering two runs, phase filtering, grouped percentiles, board creation and verification. Explain how quoted flag values containing commas are parsed.
- r1b/flaky-tests: Document first-time board creation explicitly in board save --help, with a complete example that works on an empty store.
- r1b/instrument-live: Provide a copyable service-instrumentation recipe with the resolved store events URL, supported authentication, NDJSON payloads, buffering, run assignment and a verification query. Explain how to keep ordinary stdout logs out of an NDJSON pipe.
- r1b/instrument-live: Show machine-readable output examples for polling metrics and explain that ts is an event-envelope field.
- r1b/oversell-alert: Document mount URL resolution, an authenticated NDJSON smoke test and verification with `peek` before a benchmark. Show how to keep server startup messages out of a JSON stream.
- r1b/oversell-alert: Give a concise discovery path for delegates covering boards, handler specifications, queryable tables and required scopes, including the admin requirement for reset.
- r1b/slow-route: Document first-time board creation, literal field-note examples, reset permissions and a non-destructive recovery path for an interrupted benchmark.
- r1c/flaky-tests: Document having alongside where, demonstrate filtering aggregate results, and make api show discoverable from the main query reference.
- r1c/instrument-live: Include working conditional-count and per-route percentile examples, with explicit status boundaries for 4xx and 5xx.
- r1c/instrument-live: Explain role requirements for reset and recommend separate named runs for smoke tests on shared stores.
- r1c/oversell-alert: Add a direct HTTP ingestion example for Node services, explain the mounted host, and warn that batch stdin must contain only NDJSON. Include a run-scoped verification example that avoids permanent probe events.
- r1c/oversell-alert: State the admin requirement prominently in reset help and recommend run or type filtering for disposable measurements.
- r1c/slow-route: Show the distinction between row output using -o json, input using --json and text-only board show. Include a first-event example and an explicit empty-store message for interactive listings.
- r1c/slow-route: Include a service tracing recipe that separates non-JSON stdout from NDJSON, streams events during the load and verifies load.result before ending a run.

### harness (13)
- r1a/instrument-live: Retain complete query outputs and command traces for claims under review, and record panel data with the exact run, window and PID used by the checker.
- r1a/oversell-alert: Keep simulated approval decisions consistent with the person's latest explicit request, or make the change of preference explicit in the conversation.
- r1a/oversell-alert: Include the checker's run identifier, timestamps, handler state, lag and error after injection so missed events can be distinguished from key or cooldown behavior.
- r1a/slow-route: Redact credential values from captured command output before transcripts are stored or shown to reviewers.
- r1b/flaky-tests: Ground assistant debriefs in their own recorded turns and tool calls, and skip experiential debriefs for inactive assistants.
- r1b/instrument-live: Capture the final board revision, resolved parameters, evaluated panel tree and query errors. Distinguish an evaluation or extraction failure from a successfully evaluated empty board, and retain before-and-after snapshots for competing saves.
- r1b/oversell-alert: Attribute failures to the individual command that produced the error, respecting shell short-circuiting, and recognize semantic handoffs through the person's messages.
- r1b/oversell-alert: Redact credential values from captured commands and outputs while preserving the presence of authentication and the delegate's scope.
- r1b/oversell-alert: Keep simulated plan-review decisions consistent with the person's latest request, or record a deliberate change of preference explicitly in the ending rationale.
- r1b/slow-route: Make numeric matching tolerate explicitly approximate estimates with nearby measured evidence, while retaining strict checks for quoted percentiles.
- r1c/flaky-tests: Report distinct measurement sessions and suite attempts separately, and identify which board panels the checker considers populated.
- r1c/instrument-live: Retain complete structured query outputs for claims and final lifecycle checks so numeric assertions can be audited independently.
- r1c/oversell-alert: Redact credential values from captured commands and preserve complete test summaries and relevant result rows for claim verification.

### demo (8)
- r1a/flaky-tests: Provide a repeatable Node test reporter or example collector that emits compact per-test events and distinguishes helper-file execution from actual tests.
- r1a/instrument-live: Give the server and test processes distinct telemetry identities from the outset, with PID and process role on memory and lifecycle events.
- r1b/instrument-live: Include PID and a unique process-start identifier in every memory sample, along with a measured heap limit if available. Mark load starts, ends and deployment revisions explicitly.
- r1b/oversell-alert: Provide a stable request identifier for failed and successful attempts and a structured failure category, with route, status and duration on outcomes where available.
- r1b/oversell-alert: Make the random-item test deterministic and ensure the selected quantity is available before expecting success.
- r1b/slow-route: Provide a small optional telemetry producer example with a reliable final flush and exit-status handling, keeping diagnostic stdout separate from event data.
- r1c/flaky-tests: Include a minimal working node:test telemetry example covering details.duration_ms, helper-file exclusion, safe runner naming and a one-attempt smoke test before batching.
- r1c/oversell-alert: Make the random successful-order test choose an item with sufficient seeded stock or explicitly establish the required stock first.

### slop-cli (6)
- r1a/instrument-live: Offer a direct mount lookup by store that returns the application URL.
- r1b/flaky-tests: Support @file input for docs set --data or explicitly explain that inline JSON is required. Show that set expects the document body while get returns an envelope.
- r1b/instrument-live: Preserve commas inside individual repeatable string flag values. Add regression tests covering quoted prose passed to --field and --set.
- r1c/flaky-tests: Suggest the top-level docs command when someone invokes docs under a Tap store.
- r1c/instrument-live: When the store argument looks like a Tap verb, suggest checking for an empty store variable and show the expected command shape.
- r1c/slow-route: Show the required store and path argument order in document-command errors.
