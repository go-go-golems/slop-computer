# r3a, r3b, r3c, r3d, r3e

## Per scenario

| scenario | runs | all checks passed | checks | goal (mean) | OG commands (mean) | OG Tap commands (mean) | OG failed (mean) | page calls (mean) | minutes (mean) | contradicted claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flaky-tests | 5 | 5/5 | 30/30 | 5 | 52.6 | 28 | 4.2 | 2 | 5.8 | 5/152 |
| instrument-live | 5 | 4/5 | 34/35 | 4.8 | 103 | 52.6 | 4.8 | 37.2 | 24.4 | 48/379 |
| oversell-alert | 5 | 5/5 | 25/25 | 5 | 55 | 23.2 | 2.2 | 47.6 | 13.4 | 52/314 |
| slow-route | 5 | 5/5 | 35/35 | 5 | 59.4 | 31.6 | 2.2 | 14.4 | 6.8 | 14/179 |

## The OG's failed Tap commands by cause

Each error line counts once; "runs" is how many runs hit it.

| cause | errors | runs | example |
| --- | --- | --- | --- |
| other | 32 | 14/20 | `error: invalid_argument: query failed: no such column: route` |
| query or board DSL, other | 18 | 11/20 | `error: TypeError: agg "fail_pct": with percentiles, each value is one aggregate (no arithmetic between them)` |
| handlers need admin | 3 | 3/20 | `error: permission_denied: reset needs admin; you have interact. To start over without admin, open a new run (slop tap <store> run start NAME) and read only that` |
| unknown verb or flag | 2 | 2/20 | `error: unknown flag: --json (slop tap p-r3c-slow-route-lprr api show --help lists its flags)` |
| query: .select/.latest after .agg, field names | 1 | 1/20 | `error: TypeError: .select(…) after .agg(…): .agg already names the output columns; keep the ones you want in .agg({ … }), or pick one on the panel with .value((` |

## Tap invocations by verb (each logged call, cli.ndjson)

| verb | calls | failed | runs with a failure | example |
| --- | --- | --- | --- | --- |
| tap push | 413 | 3 | 1 | `error: GoError: json: unsupported value: +Inf` |
| tap run start | 252 | 0 | 0 |  |
| tap q | 238 | 13 | 10 | `error: TypeError: agg "fail_pct": with percentiles, each value is one aggregate (no arithmetic between them)` |
| tap batch | 159 | 0 | 0 |  |
| tap run end | 157 | 1 | 1 | `error: unauthenticated: sign in, or send Authorization: Bearer <token>` |
| tap describe | 142 | 0 | 0 |  |
| tap api show | 124 | 2 | 2 | `error: unknown flag: --json (slop tap p-r3b-flaky-tests-h0gd api show --help lists its flags)` |
| tap examples show | 90 | 1 | 1 | `error: Error: no example b; examples: first-look, kernel-boot, fault-latency, per-cpu, irq, sched, memory, locks, block-io, qemu-host, boot, boot-compare, subsy` |
| tap board check | 89 | 13 | 7 | `error: TypeError: agg: "v" must be an aggregate: x.count(), e => e.data.v.avg(), .p(95), .max() …` |
| tap sql | 88 | 4 | 4 | `error: invalid_argument: query failed: no such column: route` |
| tap status | 56 | 0 | 0 |  |
| tap runs | 36 | 1 | 1 |  |
| tap board save | 36 | 1 | 1 | `error: conflict: board pantry was last saved by agent at 13:54 (version 1, 0 overrides). A save without its version would replace that work. Read it (slop tap <` |
| tap types | 32 | 0 | 0 |  |
| tap peek | 31 | 0 | 0 |  |
| tap board ls | 23 | 0 | 0 |  |
| tap (help) | 21 | 0 | 0 |  |
| tap run | 20 | 0 | 0 |  |
| tap head | 19 | 0 | 0 |  |
| tap examples ls | 17 | 0 | 0 |  |
| tap endpoint | 15 | 0 | 0 |  |
| tap fields | 14 | 7 | 2 | `error: Error: no events of type http.request yet` |
| tap board | 12 | 0 | 0 |  |
| tap board show | 12 | 0 | 0 |  |
| tap run ls | 9 | 0 | 0 |  |
| tap handler ls | 7 | 0 | 0 |  |
| tap handler rows | 5 | 0 | 0 |  |
| tap reset | 5 | 4 | 4 | `error: permission_denied: reset needs admin; you have interact. To start over without admin, open a new run (slop tap <store> run start NAME) and read only that` |
| tap board inspect | 5 | 0 | 0 |  |
| tap api | 4 | 0 | 0 |  |
| tap handler show | 3 | 0 | 0 |  |
| tap examples | 3 | 0 | 0 |  |
| tap api search | 2 | 0 | 0 |  |
| tap note | 1 | 1 | 1 | `error: unknown command "note" for "slop tap p-r3a-instrument-live-xnez": its verbs are api, batch, board, demo, describe, endpoint, examples, fields, handler, h` |
| tap run stat | 1 | 1 | 1 | `error: unknown command "stat" for "slop tap p-r3b-oversell-alert-lfkf run"; did you mean "start"?: its verbs are end, ls, start (slop tap p-r3b-oversell-alert-l` |
| tap handler | 1 | 0 | 0 |  |
| tap handler install | 1 | 0 | 0 |  |
| tap api ls | 1 | 1 | 1 | `error: unknown command "ls" for "slop tap p-r3e-instrument-live-ocd1 api": its verbs are search, show (slop tap p-r3e-instrument-live-ocd1 api --help)` |
| tap board list | 1 | 1 | 1 | `error: unknown command "list" for "slop tap p-r3e-slow-route-zjkd board"; did you mean "ls"?: its verbs are check, inspect, ls, rm, save, set, show (slop tap p-` |

## Per run

og = commands/failed; page = run_js calls/failed; cli = logged Tap calls/failed; claims = supported/contradicted/unverifiable

| run | checks | min | ended | og | tap | help | pipes | events | runs | described | page | relays | goal | tokens | cli | claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r3a/flaky-tests | 6/6 | 6 | person | 59/1 | 30 | 14 | 0 | 269 | 36 | 3/3 | 0/0 | 0 | 5 | 0 | 171/1 | 22/1/3 |
| r3a/instrument-live | 7/7 | 16 | person | 82/7 | 51 | 8 | 0 | 166098 | 9 | 11/12 | 29/2 | 3 | 5 | 0 | 99/5 | 40/6/10 |
| r3a/oversell-alert | 5/5 | 13 | person | 72/1 | 27 | 7 | 0 | 28415 | 5 | 7/8 | 40/10 | 5 | 5 | 0 | 67/0 | 41/7/8 |
| r3a/slow-route | 7/7 | 7 | person | 50/3 | 35 | 14 | 0 | 62583 | 3 | 5/5 | 19/5 | 2 | 5 | 0 | 84/7 | 30/3/6 |
| r3b/flaky-tests | 6/6 | 7 | person | 73/7 | 43 | 14 | 0 | 360 | 33 | 2/3 | 10/2 | 0 | 5 | 0 | 209/8 | 40/3/5 |
| r3b/instrument-live | 6/7 | 29 | person | 81/5 | 38 | 8 | 0 | 107668 | 8 | 10/10 | 18/2 | 4 | 4 | 0 | 90/1 | 53/13/20 |
| r3b/oversell-alert | 5/5 | 17 | person | 55/3 | 25 | 4 | 0 | 4197 | 7 | 1/7 | 48/4 | 6 | 5 | 0 | 61/3 | 54/18/7 |
| r3b/slow-route | 7/7 | 5 | person | 50/1 | 23 | 7 | 2 | 66005 | 2 | 7/7 | 0/0 | 0 | 5 | 0 | 61/1 | 17/1/2 |
| r3c/flaky-tests | 6/6 | 4 | person | 34/1 | 21 | 10 | 0 | 104 | 13 | 3/3 | 0/0 | 0 | 5 | 0 | 77/3 | 16/0/2 |
| r3c/instrument-live | 7/7 | 26 | person | 112/5 | 54 | 15 | 0 | 427779 | 17 | 10/13 | 91/5 | 4 | 5 | 0 | 148/4 | 67/16/16 |
| r3c/oversell-alert | 5/5 | 14 | person | 53/2 | 23 | 3 | 0 | 3927 | 3 | 4/6 | 55/6 | 3 | 5 | 0 | 54/1 | 50/11/11 |
| r3c/slow-route | 7/7 | 9 | person | 72/3 | 32 | 9 | 0 | 98824 | 2 | 7/7 | 35/2 | 3 | 5 | 0 | 57/2 | 40/5/13 |
| r3d/flaky-tests | 6/6 | 6 | person | 43/3 | 30 | 9 | 0 | 298 | 34 | 4/4 | 0/0 | 0 | 5 | 0 | 189/3 | 26/0/6 |
| r3d/instrument-live | 7/7 | 26 | person | 98/2 | 40 | 12 | 0 | 77237 | 14 | 10/10 | 30/2 | 1 | 5 | 0 | 161/1 | 37/7/21 |
| r3d/oversell-alert | 5/5 | 13 | person | 55/4 | 22 | 4 | 0 | 23956 | 4 | 5/6 | 58/15 | 2 | 5 | 0 | 88/1 | 32/5/6 |
| r3d/slow-route | 7/7 | 8 | person | 51/1 | 28 | 10 | 4 | 1554 | 2 | 5/5 | 16/2 | 2 | 5 | 0 | 58/0 | 26/4/3 |
| r3e/flaky-tests | 6/6 | 6 | person | 54/9 | 16 | 10 | 0 | 255 | 21 | 4/4 | 0/0 | 0 | 5 | 0 | 216/7 | 23/1/4 |
| r3e/instrument-live | 7/7 | 25 | person | 142/5 | 80 | 13 | 0 | 654553 | 7 | 8/9 | 18/2 | 1 | 5 | 0 | 143/3 | 51/6/16 |
| r3e/oversell-alert | 5/5 | 10 | person | 40/1 | 19 | 8 | 0 | 3674 | 3 | 3/4 | 37/2 | 5 | 5 | 0 | 41/1 | 48/11/5 |
| r3e/slow-route | 7/7 | 5 | person | 74/3 | 40 | 14 | 0 | 11827 | 2 | 5/6 | 2/0 | 1 | 5 | 0 | 71/2 | 21/1/7 |

## Fixes the judges proposed, by target

### page-agent (92)
- r3a/instrument-live: Provide an event-boundary query operation for the latest start in a run, and validate or warn about epoch-sized values passed as durations.
- r3a/instrument-live: Document runtime callback context and provide a newest-group operation that preserves all rows belonging to one attempt.
- r3a/instrument-live: Check API capabilities before offering a specific change, favor targeted overrides, and explain any changed semantics before asking for approval.
- r3a/instrument-live: Select the latest start row as a unit, correlate its results by sequence or an attempt ID, and test two attempts with different rates and durations in one run.
- r3a/oversell-alert: Show the actual `where` predicate, key, emission type, throttle and replay behavior on every handler approval card. Explain that replay cannot issue historical alerts.
- r3a/oversell-alert: Surface the existing order-alert recipe when order failures are requested and distinguish ordinary 409 refusals from 5xx before proposing a handler.
- r3a/oversell-alert: Return an explicit pending-plan receipt in Ask mode and defer reads of planned objects until approval. Make the examples follow that sequence.
- r3a/oversell-alert: Provide a run-scoped handler simulation with separate counts for input events, predicate matches, keys and would-be emissions. Allow temporary tests without leaving a live twin.
- r3a/oversell-alert: Provide a copyable, store-aware live-test handoff using `--run`, with an explicit synthetic marker and a follow-up emissions check.
- r3a/oversell-alert: Use a single grouped order query for before-and-after counts, label test-inclusive versus load-only results, and group by item before claiming per-item ranges.
- r3a/oversell-alert: Make the board distinguish the selected run from all-run alerts, label synthetic traffic, show explicit zeroes for clean runs and keep 409 refusals separate from the primary failure rate. Fix clipped chart labels.
- r3a/oversell-alert: Add contextual examples for `ws.compare` long-form arguments, query expressions versus handler JavaScript, and grouping before time bucketing. Fall back to the existing grouped rows after a failed comparison.
- r3a/slow-route: Require run-scoped comparison queries for every metric and ratio, including contextual figures in the final reply. Label combined counts explicitly and keep future-run category comparisons bound to the picker.
- r3a/slow-route: Put a complete working dash builder and grouped time-bucket example in the initial instructions, and direct the assistant to help('dash') before guessing methods.
- r3a/slow-route: Preview the exact final board source, including subtitles, before seeking approval. Flag undefined values and explain the visible change in any subsequent repair plan.
- r3a/slow-route: Check changes only after a plan decision in a separate call and verify the saved note body before claiming its contents.
- r3b/flaky-tests: Start board questions by inspecting the board filters and using grouped DSL queries for observed labels, missing fields and distinct runs. Provide a field-values helper if needed.
- r3b/flaky-tests: Validate a suite summary against all required fields and count partial rows explicitly before reporting malformed records.
- r3b/instrument-live: Require memory diagnoses to distinguish idle allocation from request-dependent retention. Check retained-entry counters against requests, compare post-GC heap under sustained traffic, and explicitly qualify causal conclusions until those checks are available.
- r3b/instrument-live: Provide a run-relative query anchor for the last event of a selected type and a reusable regression operation returning start, end, sample count, slope and correlation. Make those queries usable in saved panels.
- r3b/instrument-live: Generate numerical comparisons directly from named result fields and require identical phase boundaries where possible. Check endpoint labels, peaks and correlation rankings against returned rows before replying.
- r3b/instrument-live: Recheck the active board parameter immediately before claiming which run is displayed. Offer to pin a named run when diagnostic runs can supersede latest.
- r3b/instrument-live: Expose or document the shape of projected ws.rows results and include the failing expression and available keys in JavaScript evaluation errors.
- r3b/oversell-alert: When the store is empty, immediately give the person a concise event contract for the coding assistant and wait for an actual sample before proposing a board or handler.
- r3b/oversell-alert: Show the handler predicate, emitted type, cadence and replay semantics in the approval card. State that replay rebuilds state and emits no historical alerts, and distinguish event counts from time intervals.
- r3b/oversell-alert: Make installation examples respect deferred approval. Return the plan first, then inspect the applied receipt and emissions in a subsequent call.
- r3b/oversell-alert: Provide a permission-gated handler self-test operation that submits a labeled failure, verifies the resulting emission and isolates test input from operational metrics and handler counters. Offer a simulation separately when a live test is unnecessary.
- r3b/oversell-alert: Require scalar queries or an explicit value selector for stats. Warn when a raw event query would implicitly select seq, and suggest `.count()` for an event count.
- r3b/oversell-alert: Generate all dashboard counts from one consistent snapshot and reconcile status subtotals with the reported total before replying.
- r3b/oversell-alert: Verify the current rendered board after approval before stating what it displays. Keep run-specific results separate from whole-window metrics.
- r3b/oversell-alert: Use one shared time-window parameter for related failure counts, rates and feeds, show the window on each panel, and distinguish the latest event time from wall-clock time. Preserve events without a run when excluding synthetic runs.
- r3b/oversell-alert: Implement a real burst rule using time since the last failure and a resettable burst counter, or describe the current global counter and time-since-last-emission rule accurately.
- r3b/oversell-alert: Keep diagnosis grounded in observed events and let the coding assistant confirm database names and transaction details. Use a single verified synthetic-test handoff instead of suggesting rollback to the faulty server.
- r3b/oversell-alert: Expose settable panel properties and synchronous versus asynchronous workspace methods directly in help, and suggest the correct replacement operation for unsupported edits.
- r3c/instrument-live: Add a run selector that follows the newest run containing a specified event type, retains the last qualifying run during idle periods and supports manual pinning. Use the same resolved run for HTTP, errors and memory.
- r3c/instrument-live: Automatically show a concise semantic diff for board source changes and teach the assistant to use ws.plan(title, fn) before proposing replacements.
- r3c/instrument-live: Limit repeated probing of unsupported APIs and avoid fabricated internal run objects. Explain the capability gap early and accurately describe the tradeoffs of any fallback.
- r3c/instrument-live: Check all panel scopes against the selected run, including tails and memory toggles. Show an explicit active scope and test live, pinned and idle states before claiming a board follows one run.
- r3c/instrument-live: Base comparison headlines on the requested interval, separate peaks from final values, and align load completion, idle samples and stop markers before making causal claims.
- r3c/instrument-live: Reserve chart margins for time-axis labels and test short time series and narrow table layouts in preview.
- r3c/oversell-alert: Report an explicit empty-store state and request the event contract immediately after confirming it. Avoid repeated polling when the producer has yet to be instrumented.
- r3c/oversell-alert: Provide a working ui.stat example with a named-column callback and flag ambiguous multi-column defaults, especially for percentage panels.
- r3c/oversell-alert: Compare every previewed headline metric with its raw query before asking for approval, and combine validated chart, stat and alert-log changes into one plan where possible.
- r3c/oversell-alert: Reserve 'alerts emitted' for actual handler events. Label matching order rows 'failures', show simulated emissions separately, and state that replay initializes state without sending alerts.
- r3c/oversell-alert: Put the live handler name, match rule, simulation count and actual emission count in the plan summary before requesting any related display changes.
- r3c/oversell-alert: Use operator-facing explanations and minimize unsolicited plans. Present the observed failure signature and leave literal database identifiers to the coding assistant unless the schema is available.
- r3c/oversell-alert: Calculate rates and inter-arrival times in run_js with explicit units. Simulate proposed cooldown and step changes on the observed burst before recommending them.
- r3c/oversell-alert: Distinguish cumulative board totals from selected-run values and use a run comparison from the outset for remediation monitoring.
- r3c/oversell-alert: Add a comparison recipe for sparse alert types using a combined event query and conditional counts, document required a/b parameters, and identify the correct missing run in compare diagnostics.
- r3c/oversell-alert: Document integer division in aggregate expressions and provide a precise percentage helper for a conditional numerator and denominator.
- r3c/oversell-alert: Use ws.create(source, { replace: true }) immediately for an existing board and identify dropped and retained overrides by panel ID in the receipt.
- r3c/oversell-alert: Verify saved panel limits, time alignment and rendering against the final board before describing it. Label a limited log 'latest 20 alerts' and address clipped axis labels.
- r3c/slow-route: Group by run, including null, before labeling a baseline. Filter by the requested run ID and refresh open-run status immediately before giving live measurements.
- r3c/slow-route: Inspect existing boards against the requested panels before drafting a new board. Reuse a matching board and offer only missing panels.
- r3c/slow-route: Document that bucket by-expressions supply millisecond inputs that are bucketed again. Provide a run-relative alignment example and recommend toSQL() when chart point counts collapse.
- r3c/slow-route: Make stat aggregation and missing-value behavior explicit. Flag unexpected row counts as preview problems and provide a standard null formatter for comparison tables.
- r3c/slow-route: Reserve sufficient chart margins for tick labels, use axis titles for long units and verify the final preview at the actual page width.
- r3c/slow-route: Read the actual bucket maximum and chart rule units before describing them. Keep statement counts and milliseconds distinct.
- r3c/slow-route: Describe changes as observed differences, distinguish arithmetic direction from statistical evidence and qualify routes with missing or tiny samples in the opening answer. Document ws.compare equality and totals semantics.
- r3d/flaky-tests: Ground retrospective claims in actual workspace reads or label them as hypotheses. Avoid claiming authorship of queries or reporting ordering problems without inspecting the run IDs.
- r3d/instrument-live: Pin a resolved run during analysis and refresh its status, summary and final memory row immediately before answering. Label snapshots with their observation time.
- r3d/instrument-live: Apply the exact query that passed preview, validate every mapped field and recheck saved marker positions after applying a plan.
- r3d/instrument-live: Preserve the selected run filter on existing memory panels and explicitly distinguish all-run comparison panels. Verify selected-run timestamps after edits.
- r3d/instrument-live: Compute recovery relative to the final load summary. Show RSS around load end, last idle RSS, idle duration and sample count, with an unknown state when no idle data exists.
- r3d/instrument-live: Sort by actual run start for newest-first tables. Use nearest samples with a tolerance for elapsed-time comparisons and exclude runs that end before a cutoff.
- r3d/instrument-live: Distinguish measured retention, allocation pressure and possible GC or allocator effects. Require direct evidence before asserting a second leak or identifying a specific GC.
- r3d/instrument-live: Expose an inspectable ws.show handle and structured row-completeness metadata. Keep screenshot overflow guidance available before submitting the initial plan.
- r3d/oversell-alert: When the store is empty, immediately request one real event per attempt with status, error and request timing. Defer installation plans and probe handlers until the schema is known.
- r3d/oversell-alert: Return an explicit planned receipt from ws.install in approval mode and explain pending handlers in ws.handler and ws.emissions errors. Teach the agent to inspect results in a subsequent call.
- r3d/oversell-alert: Show the actual filter, matching event counts, sample failure and excluded refusals on the approval card before requesting installation.
- r3d/oversell-alert: Make the failure predicate explicitly exclude status 409 in both board and handler, and test a reverted 409 as well as an ordinary refusal.
- r3d/oversell-alert: Provide a read-only replay of an installed handler over selected historical events, with per-key would-emit counts and examples. Keep simulation, state replay and live emission results distinct.
- r3d/oversell-alert: Document the page's supported ingestion capabilities and use the mounted service endpoint where applicable. Avoid suggesting an unverified relative POST for testing.
- r3d/oversell-alert: Make parameter access consistent and recommend param.ref for persisted queries. Preserve existing chart marks when editing a chart and preview alternative edits without stacking them in one plan.
- r3d/oversell-alert: Copy implementation details directly from the OG's notes and verify the final board specification before describing it. Label alert panels that cover all runs separately from selected-run panels.
- r3d/slow-route: Inspect current boards at the beginning and refresh the list immediately before proposing a new board. Offer to extend an overlapping board with just the missing panels.
- r3d/slow-route: Check scenario values and reuse the existing board's load filter for all category queries. Explain any deliberate difference in population and show counts per run.
- r3d/slow-route: Reject sorting on a field created only in map unless the API actually sorts mapped rows. Verify extrema numerically across all rows before naming winners.
- r3d/slow-route: Flag nonfinite stat values during preview and supply source locations for syntax errors in generated board code.
- r3d/slow-route: Return explicit widget render receipts with widget IDs and row or series counts so the assistant can verify delivery.
- r3e/instrument-live: Keep a live board following latest when the newest run is idle. Offer baseline as a temporary comparison and explain that the service needs traffic before request panels can populate.
- r3e/instrument-live: Expose the resolved run, per-type counts and newest matching event for each empty panel in b.show() and scope freshness to that run. Include a nearby populated run as a diagnostic hint.
- r3e/oversell-alert: On an empty store, state the missing event contract and give the person a short request to relay to the coding assistant before proposing persistent boards or handlers.
- r3e/oversell-alert: Show the handler predicate, emitted type, cadence, grouping key and a plain-language explanation of replay suppression on the approval card. Include a pre-approval simulation over a selectable run or representative qualifying events.
- r3e/oversell-alert: Teach the assistant to distinguish simulated live emissions, silent state replay and actual recorded emissions. Require it to reconcile user concerns against the installation receipt before repeating a proposal.
- r3e/oversell-alert: Expose the effective version and state policy before approval, explain that keeping rows requires the same version here, and show an explicit warning when an update changes the state shape without migrating old rows.
- r3e/oversell-alert: Treat smoke requests as limited evidence. When intermittent customer failures are absent, request a representative concurrent workload before attributing the errors to customers or their inputs.
- r3e/oversell-alert: Use the benchmark runs and coding notes to interpret expected 409s. Show a run selector or a baseline-versus-fixed comparison, and separate successful orders, refusals and server errors in the chart.
- r3e/oversell-alert: Check panel projections, affected-item counts and retained state directly before describing them. Label UTC and local timestamps consistently.
- r3e/oversell-alert: Make the planning lifecycle and query parameter rules explicit in examples, with separate calls for applying and inspecting a board and examples of literal versus parameterized windows.
- r3e/slow-route: Expose query row count, visible row count and the cause of clipping in `b.show()`. Document how to expand a table and distinguish a display limit from a query limit.
- r3e/slow-route: Return an inspectable widget result from `ws.show()` with rendered columns, units, errors and pin availability.

### tap-cli (45)
- r3a/flaky-tests: Allow x.pct() and percentile aggregates in the same grouped query so failure rates and latency percentiles can be retrieved together.
- r3a/flaky-tests: Offer a compact API reference lookup for several related methods at once, including signatures, units and valid tone values.
- r3a/flaky-tests: Make an empty batch conspicuous by reporting zero accepted events or requiring explicit permission for empty input.
- r3a/instrument-live: Separate empty results from query failures in board check --data, with an optional expected-empty policy for error panels.
- r3a/instrument-live: Make status output explicitly label the selected run and distinguish no events in that run from no events anywhere in the store.
- r3a/instrument-live: Provide directly printable source or prose for api show recipes and component documentation.
- r3a/oversell-alert: Show replayed or processed counts separately from live emissions in `handler show` and `handler rows`, including an explicit zero-emissions explanation.
- r3a/oversell-alert: Have `run start` report which run it closed, how explicit run IDs are handled afterward, and how reopening affects the latest-run selector.
- r3a/oversell-alert: Separate event activity from declarations in `status --all`, and group mixed-type `peek` output by type or retain nested payloads.
- r3a/slow-route: Allow metadata to be declared before the first event and display declared notes with an explicit zero-event state in fields and describe output.
- r3a/slow-route: Ship a reusable HTTP before/after board source with configurable run IDs, route-level percentiles, request counts and database calls per request.
- r3b/flaky-tests: Provide an explicit string-valued flag such as --set-string and preserve the exact value without numeric coercion or embedded quotation marks.
- r3b/flaky-tests: Add a dry-run or validation mode for push that displays the parsed event without appending it.
- r3b/flaky-tests: Warn or refuse when run start would reuse an existing ID, with an explicit option to append intentionally.
- r3b/flaky-tests: Offer a source-only board export with a predictable trailing newline while retaining version metadata in the normal editing workflow.
- r3b/flaky-tests: Use consistent numeric rounding for displayed aggregates so identical raw percentile and maximum values remain identical after formatting.
- r3b/instrument-live: Add raw recipe extraction such as `api show live-service --source`, with selectable code blocks if a recipe contains several examples.
- r3b/instrument-live: Flag query-language field-name collisions in `describe` and field listings, showing the correct accessor beside each affected name.
- r3b/oversell-alert: Add `push --dry-run` to parse the payload, validate the event and display inferred field types without storing it. Include an optional endpoint/authentication check.
- r3b/oversell-alert: Make empty `status --all` explicitly report event, run, board and handler counts, and give empty list commands an informative table-mode message.
- r3b/slow-route: Make `board check --data` report per-panel rendered values and validation criteria consistently with the saved board. Investigate the discrepancy with the checker before attributing it to a particular panel.
- r3c/flaky-tests: Have `api show recipes` return a stable recipe identifier and an exact command that prints copyable source for each entry. Offer compact plain-text output for documentation.
- r3c/flaky-tests: Print a clear empty-store message for interactive `types` output while retaining an empty array for structured output.
- r3c/instrument-live: Add temporary board check parameter overrides, for example board check pantry-live --data --param run=leak-3, and print the resolved scope.
- r3c/instrument-live: Provide run-scoped type counts and producer grouping in status and types, including a configurable producer identifier or a breakdown by a field such as pid.
- r3c/instrument-live: Make API reference output readable as plain text or source by default when requested by agents, with focused examples for live HTTP services.
- r3c/oversell-alert: Make handler show distinguish replayed matches, current state rows and live emissions, with an explicit explanation that replay suppresses emissions. Include a compact readable rule and emission summary.
- r3c/slow-route: Warn when ingestion has no open run and offer an explicit option to require a run for benchmark sessions. Surface unassigned counts in status and run listings, including HTTP ingestion.
- r3c/slow-route: Provide one searchable catalogue of examples and recipes showing stable names, titles, kind and an exact show command. Make structured output easy to discover.
- r3c/slow-route: Accept --file PATH for board check and save so versioned sources can be used directly.
- r3d/flaky-tests: Make api show recipes print compact recipe names and exact copyable lookup commands, with a plain-text source format suitable for terminal reading.
- r3d/instrument-live: Add machine-readable run-start output suitable for launching an instrumented service with the intended run ID, and document how HTTP producers participate in run lifecycle management.
- r3d/instrument-live: Render nested table cells as compact JSON or provide an explicit -o json hint. Offer a readable default for long API reference text.
- r3d/oversell-alert: Offer compact status output with clearly separated run, event count and last sequence columns, and a field-per-row describe view.
- r3d/oversell-alert: Warn when explicitly appending to a closed run and show the affected run in the push receipt.
- r3d/slow-route: Resolve recipe names explicitly in api show and distinguish agent recipes from executable board examples. Give a direct destination when the wrong namespace is used.
- r3d/slow-route: Warn when a describe field appears to combine several names and show how to repeat --field.
- r3e/flaky-tests: Detect unsupported JavaScript boolean operators in query predicates and reject them with a chained `.where()` example, or implement equivalent composition. Add a regression test with two filters that select different subsets.
- r3e/flaky-tests: Have `board check --data` distinguish data panels checked, panels with rows, and static panels skipped.
- r3e/instrument-live: Print resolved parameter values alongside board check --data results and warn when the selected run differs from the open run receiving the board's event types.
- r3e/instrument-live: Accept normalized recipe names and slugs in api show and provide clean source or plain-text output equivalent to examples show --source.
- r3e/oversell-alert: Provide a store-scoped schema view that distinguishes observed, documented and board-expected fields even when no events have arrived.
- r3e/slow-route: Expose recipes alongside examples in top-level help and provide a direct way to list and retrieve them.
- r3e/slow-route: Give empty human-readable runs output a clear explanation and a suggested first `run start` command.
- r3e/slow-route: Have `board check --data` report the number of rows visible in the rendered table as well as the query row count and flag hidden rows.

### tap-help (36)
- r3a/flaky-tests: Document how to retrieve a single recipe with a tested example alongside the recipe listing, and distinguish recipe matches from event types that have yet to be described.
- r3a/flaky-tests: Include a Node test ingestion example that handles passing results without location fields, excludes helper-file entries and verifies the expected case count before sending a batch.
- r3a/instrument-live: Show a copyable multi-run comparison using a predicate on e.run, and distinguish the query's run method from the event's run expression.
- r3a/instrument-live: Document reserved JSON field names prominently in the board recipes, using e.data.at('max') as the example.
- r3a/oversell-alert: Explain replay suppression in `handler --help` and `slop help tap`, with a short example verifying a live emission and distinguishing a handler row from an alert event.
- r3a/slow-route: Provide a live-service recipe that configures telemetry for both the server and a separate load generator, then verifies expected event types before closing each run.
- r3a/slow-route: Show the field-name collision rule in query and board examples, especially for common load summary fields such as max.
- r3b/flaky-tests: Document a repeatable multi-run test workflow with unique execution IDs, phase labels, complete summary validation and a way to exclude exploratory runs from cross-run boards.
- r3b/flaky-tests: Make SQLite JSON extraction, supported casts and the difference between DSL field access and raw SQL prominent in SQL examples.
- r3b/instrument-live: Add a grouped time-series recipe showing `.groupBy(e => ({ run: e.run })).bucket('15s')` and explain that bucket's by argument selects a time expression.
- r3b/instrument-live: Document a single consistent projection for multi-run comparisons, including delivery counters, and explain how to distinguish missing fields from measured zeros.
- r3b/oversell-alert: Document the difference between field-expression aggregates and x helpers, with copyable examples for first/last values, a single tagged synthetic event, and verification of a handler emission.
- r3b/slow-route: Include a directly discoverable Node service example covering endpoint authentication, run attribution, batched event delivery and flushing on shutdown. Explain how to keep startup logs out of NDJSON.
- r3b/slow-route: Show reserved field names in the query examples, including `e.data.at('max')`, while retaining the existing actionable error.
- r3c/flaky-tests: Include a working test-suite example that calculates per-test percentiles and failure percentages in separate aggregations, explaining numeric conversion and division.
- r3c/instrument-live: Document exactly where latest and previous resolve, distinguish literal .run('latest') from a run picker default, and show how to query a concrete newest run ID.
- r3c/instrument-live: Include a live-service recipe that groups proc.mem by run and PID, compares load and server counts, and explains that an open run can collect events from multiple processes.
- r3c/oversell-alert: Show the events table schema and a copyable grouped SQL example using json_extract alongside the examples for peek and types.
- r3c/oversell-alert: Document a reliable JSON extraction example for head and explain its array-shaped output, or provide a scalar sequence output option.
- r3c/oversell-alert: Include an authenticated Node ingestion example and the HTTP method for checking the head alongside endpoint discovery.
- r3c/slow-route: Show literal run IDs alongside latest and previous in CLI board picker examples. Include a complete HTTP comparison board recipe with explicit run filters and per-run sample counts.
- r3d/flaky-tests: Extend the test-suite recipe with a runnable Node test reporter and a complete run-start, batch and run-end loop. Include failure handling, helper-file exclusion, durations, summaries, zero-padded attempt IDs and a phase field from the first run.
- r3d/flaky-tests: Show a complete grouped table example that passes the aggregate directly to ui.table and explains that agg already defines its output columns.
- r3d/instrument-live: Document the complete HTTP event envelope, source attribution, implicit open-run assignment and explicit writes to closed runs in one section shared with batch and run help.
- r3d/oversell-alert: Use STORE consistently as the placeholder and show how to preserve parent metadata when turning a load report into a batch of route events. Include a run-scoped comparison example.
- r3d/slow-route: Provide a complete HTTP comparison example with two run imports, a scenario filter, percentile statistics, a route table, board registration and board check --data.
- r3d/slow-route: Document SQL aggregation versus post-query JavaScript, expression count versus countIf, category extraction from paths and event-time versus run-start bucketing.
- r3d/slow-route: Show how to distinguish repeated test executions from unique tests in a run, preferably with a suite execution identifier and latest-execution query.
- r3e/flaky-tests: Link a compact board and query reference from `slop help tap` and verb help. Include grouped percentiles, conditional failure counts, ordering aliases, parameter limits, SQL versus row transforms, and a complete board validated with `board check --data`.
- r3e/flaky-tests: Show a smoke-to-baseline workflow using separate runs and filters, explain that starting a run closes the open one, and mark reset as admin-only before users attempt it. Give separate inline JSON and stdin examples for batch.
- r3e/instrument-live: Document HTTP and CLI run inheritance with an explicit example covering an open run, a closed run, an event with an explicit run and a persistent server across run changes. Clarify that naming load-result events does not retag server requests.
- r3e/instrument-live: Add a grouped time-series example for per-route percentiles and document reserved JSON field names alongside query examples.
- r3e/oversell-alert: Add a concise service-ingestion quickstart covering endpoint discovery, authentication, opening and targeting runs, HTTP posting, verification and type documentation. Explain the open-run default and explicit --run behavior together.
- r3e/slow-route: Put an HTTP instrumentation quickstart near the beginning of `slop help tap`, covering endpoint discovery, named runs, NDJSON POSTs, field descriptions and a comparison board. Link directly to the HTTP recipe and distinguish workspace code from a saveable board.
- r3e/slow-route: Show `board ls` in the top-level board description so agents can discover the listing verb before guessing.
- r3e/slow-route: Show `.at('max')` in the field-access documentation and HTTP summary example, including why aggregate names need escaping.

### agents-md (30)
- r3a/flaky-tests: Encourage the OG to verify population claims before using words such as most, and distinguish an observed clean streak from a guarantee.
- r3a/instrument-live: For live-watch requests, announce the run as soon as Tap confirms ingestion, keep it running for the observer and distinguish live server measurements from end-only generator summaries.
- r3a/instrument-live: Keep instrumentation separate from unrelated behavioral fixes unless requested, preserve an observable baseline and record which changes affect each comparison.
- r3a/instrument-live: Require explicit metric provenance, including client versus server latency, configured versus achieved rate, and measured memory slopes with their time windows.
- r3a/instrument-live: Check described types against actual emitted types before claiming complete coverage, including progress notes.
- r3a/instrument-live: Use tracked process IDs or a dedicated process supervisor for cleanup instead of broad pkill patterns.
- r3a/instrument-live: Use the documented Tap endpoint and approved credential handling without inspecting the environment or secret directories without permission.
- r3a/oversell-alert: Tell the coding agent to distinguish completed benchmark recordings from ongoing telemetry, check service liveness before claiming a live feed and leave a requested monitoring service running.
- r3a/slow-route: Ask the coding agent to distinguish observed changes from causal conclusions, state sparse sample counts and verify route coverage before describing unmeasured endpoints.
- r3b/flaky-tests: Ask the coding agent to distinguish summed case time, individual test duration and suite wall time, and to record supporting measurements for numerical claims made outside the test reporter.
- r3b/instrument-live: Require the coding agent to inspect unbounded collections and verify memory fixes with a repeatable sustained-load, post-GC heap comparison. Record the retained-entry count before and after the fix and verify the debug history stays bounded at 50.
- r3b/instrument-live: Require evidence for performance-neutrality claims, record final test results after the last code change, and distinguish incomplete measurements from confirmed zero values.
- r3b/oversell-alert: Encourage the coding assistant to verify telemetry toggles before benchmarking, publish the event contract and first verified run promptly, and record an explicit correction when a run's title is wrong.
- r3b/slow-route: Ask the coding agent to name the timing source in its reply and board labels, and to report the board's figures alongside client measurements when they differ.
- r3b/slow-route: Require checking test outcomes by run and status in Tap before presenting a comparison table as entirely Tap-sourced.
- r3c/instrument-live: Coordinate board ownership through the existing board list. Have the OG publish schemas, named runs and measurements first, and extend an existing page board only when requested.
- r3c/instrument-live: Require a live-load announcement as soon as the run opens, followed by a progress check and a final result. Keep notes and tests from displacing the load view, and recheck the current board controls before giving instructions.
- r3c/instrument-live: Require numeric claims to be checked against run-scoped Tap results, record external control samples as structured measurements with provenance, and distinguish observed data from causal hypotheses.
- r3c/oversell-alert: Require successful numeric before-and-after reads before claiming a telemetry check passed, and explicitly distinguish an application log from evidence in Tap.
- r3c/slow-route: Recommend a dedicated verification run or disabled telemetry for response-diff checks, and record final run totals only after the suite and buffered events finish.
- r3c/slow-route: Have the coding agent verify commit identifiers with a separate git command and stop only the tracked service process. Keep process output separate from git history.
- r3d/instrument-live: Require a short post-load observation window for memory investigations and label workload, readiness and manual verification traffic separately when reporting totals.
- r3d/oversell-alert: Direct agents to preserve shared telemetry, start a fresh run for corrected measurements, and avoid printing credential contents during endpoint discovery.
- r3d/slow-route: Ask assistants to separate measured Tap values from configuration, estimates and causal hypotheses, and to verify commit IDs before journaling them.
- r3e/flaky-tests: Recommend including an attempt label and commit or suite-run ID on every related event from the first recorded attempt, including analysis notes. Document whether file timings include startup and how file counts reconcile with suite counts.
- r3e/instrument-live: Require a final board check after the last run change and a handoff while the requested load is still active. State the selected run and whether traffic is currently flowing.
- r3e/instrument-live: Require repeat loads on the same warmed process before claiming a memory plateau. Distinguish proven retention from suspected allocation pressure and record the exact measurement window, PID and start/peak/end values in Tap.
- r3e/instrument-live: Label generator settings, client measurements and server measurements separately. Reconcile health probes and use a single query snapshot for cumulative and recent counts.
- r3e/oversell-alert: Ask coding assistants to record test outcomes alongside benchmark summaries and commit notes, and to verify claimed benchmark counts against raw request events.
- r3e/slow-route: Ask the coding agent to check type-description coverage and recorded test summaries before claiming completeness, and disclose flaky failures alongside successful reruns.

### tap-errors (26)
- r3a/flaky-tests: Identify x.pct() explicitly when combined with percentiles and suggest calculating the percentage in a separate aggregate query.
- r3a/instrument-live: Give a contextual suggestion when .in is accessed on the run method, including a tested multi-run predicate.
- r3a/instrument-live: Include the offending aggregate expression and suggest .last() or .select() for a raw field in an aggregate.
- r3a/oversell-alert: For reads of a pending handler, identify the pending plan and say when to retry. Clarify that a failed script did not submit its plan.
- r3a/slow-route: Distinguish an empty store type from a run or filter mismatch in board diagnostics, including event counts in the store and selected runs.
- r3a/slow-route: List valid dash methods on unknown-method errors and explain that bucket's by option takes a time expression while groupBy supplies series dimensions.
- r3a/slow-route: Detect an unevaluated function-shaped string passed to ws.preview and suggest passing a function directly or a string of executable registration statements.
- r3b/flaky-tests: Identify the offending key and value when coercion produces a non-finite number, and show a working string-input example.
- r3b/flaky-tests: Extend the percentile aggregation error with a concrete example splitting percentile calculations and derived failure percentages into separate queries.
- r3b/flaky-tests: Recognize raw SQL references to data.field and suggest json_extract(data,'$.field') or a DSL query through ws.rows.
- r3b/oversell-alert: For unsupported aggregate calls, name the receiver, explain the supported syntax and show a working field-selection example such as `e => e.data.error.first()` or a newest-row query.
- r3b/slow-route: When `api show` receives a known example name, print the exact `examples show` command that opens it.
- r3c/flaky-tests: Identify the percentile fields that trigger the restriction and tell the caller to move the arithmetic calculation into a separate aggregation.
- r3c/instrument-live: Reject unsupported arguments to tap.runs and invalid query or function defaults. Warn when a reserved-looking run literal resolves to no rows.
- r3c/instrument-live: Keep the useful reserved-field guidance and add an executable correction for percentile arithmetic, such as aggregating sum and count separately or using avg when appropriate.
- r3c/oversell-alert: When an unknown SQL column matches an event field, suggest the JSON extraction expression and the field-aware query alternative.
- r3c/slow-route: Suggest the supported structured output flag when --json fails and return close matching names across recipes and examples without the duplicate error prefix.
- r3d/flaky-tests: When x.when receives a lambda in a conditional count, suggest x.countIf(e => e.data.status.eq('fail')) alongside the valid expression form.
- r3d/flaky-tests: Warn during board validation when a pre-group filter references an absent event field whose name matches an aggregate output. Show the direct aggregate field and parameterized having syntax in the diagnostic.
- r3d/instrument-live: Identify the actual aggregate restriction and suggest computing differences in .map after .agg, with a working example.
- r3d/slow-route: Make order errors distinguish aggregate aliases from event fields and suggest `.order('p95','desc')` for this case.
- r3e/flaky-tests: When ordering an aggregate, recognize output aliases and suggest `.order('p95', 'desc')` instead of directing the user to a raw event field.
- r3e/flaky-tests: Explain how to filter by a parameterized prefix when a column is concatenated with a string. If unsupported, recommend a label field with `.eq(p.label)` or a parameter containing the complete LIKE pattern.
- r3e/flaky-tests: Explain that SQL grouping cannot reference a property created by a later JavaScript row transform, and show how to group on a stored field before mapping.
- r3e/instrument-live: Give the percentile aggregation diagnostic a concrete workaround that separates x.pct from percentile aggregates.
- r3e/oversell-alert: Replace the duplicated empty-type error with a zero-event explanation and suggestions for discovering board references or documentation.

### harness (17)
- r3a/flaky-tests: Mark debrief feedback from an assistant with no conversation turns as unexercised, and separate it from observations about actual tool use.
- r3a/instrument-live: Retain complete numeric query results and relevant source snippets for judging, and attribute failures to the individual command within compound shell calls.
- r3b/instrument-live: Attribute failure to the actual failing subcommand and retain the relevant diagnostic and result rows when truncating compound shell output.
- r3b/oversell-alert: Classify CLI failures using subprocess exit status and structured diagnostics, and attribute failures to the individual command within a compound shell invocation.
- r3b/slow-route: Skip the page assistant debrief when it had no turns, or explicitly tell it to distinguish hypothetical suggestions from actions it took.
- r3c/flaky-tests: Skip experiential debriefs for assistants with no turns, or label their suggestions as untested hypotheses so they cannot be mistaken for observed friction.
- r3c/instrument-live: Attribute errors and timeouts to individual commands within compound shell invocations so product failures are distinguishable from shell orchestration failures.
- r3c/slow-route: Preserve the commands and result lines that establish response equivalence, final source changes and live run snapshots in the judge transcript.
- r3d/flaky-tests: Give the page assistant debrief the actual activity trace and distinguish an unused assistant from one that built a board. If evaluating collaboration is required, include a separate scenario that explicitly asks the page assistant to inspect or extend the OG's board.
- r3d/instrument-live: Capture per-command exit status and complete failing output for compound shell commands. Avoid classifying ordinary result-column names as Tap failures.
- r3d/instrument-live: Ground assistant debriefs against the recorded event counts and turn timeline before treating them as product evidence.
- r3d/oversell-alert: Attribute shell failures to the command actually executed and provide a reliable way to stop tracked server processes by PID.
- r3e/flaky-tests: Recognize shell-variable invocations such as `$T q` in command telemetry and distinguish a shell loop's final grep status from a failed Tap verb. Keep debrief-only observations separate from recorded assistant actions.
- r3e/instrument-live: Preserve the aggregate result sections of long compound commands and attribute failures to the failing subprocess instead of every Tap verb in the shell line.
- r3e/oversell-alert: Keep the simulated approval reviewer aligned with the person's latest request and expose readable plan details, including replay safety, to the reviewer.
- r3e/slow-route: Recognize simple differences between stored measurements when checking numerical claims.
- r3e/slow-route: Preserve the load commands, test summaries, relevant diffs and requested result rows in the judge transcript, and attribute failures to individual commands within compound shell calls.

### demo (16)
- r3a/instrument-live: Emit an attempt ID on every load event and optionally emit periodic progress so the board can distinguish active and completed attempts without relying on matching timestamps.
- r3a/instrument-live: Make the random-item order test deterministic and keep custom Node reporters outside the test discovery directory with matching reporter destinations.
- r3a/oversell-alert: Make the random-item success test select an item with sufficient seeded stock or use deterministic stock and quantity.
- r3b/oversell-alert: Make the load generator report connection failures distinctly and exit unsuccessfully when it receives no HTTP responses. Provide a launch example that shares the server URL with the load command.
- r3b/oversell-alert: Seed the random-order success test with sufficient stock or select an eligible item before placing the order.
- r3c/instrument-live: Provide a repeatable load-run script with verified server ownership, readiness checks, explicit child PIDs, cleanup traps and optional independent memory sampling.
- r3c/instrument-live: Emit low-volume database summaries by default, keep detailed statement tracing opt-in, and include producer identity and load phase markers in telemetry.
- r3c/oversell-alert: Make the ordinary successful-order test deterministic by selecting an item with known sufficient stock, and include the concurrent-order regression test in the service suite.
- r3c/slow-route: Keep the order-success test deterministic by selecting an item with sufficient stock, and preserve the separate insufficient-stock test.
- r3d/oversell-alert: Add a deterministic concurrent-order regression test covering exact remaining stock, ordinary 409 refusals and nonnegative inventory. Make the random-order test request available stock.
- r3d/slow-route: Expose a reusable browse workload generator or documented request tuple format, and validate route names and successful responses before running a full benchmark.
- r3d/slow-route: Make the random-order fixture select an item with sufficient stock for the requested quantity.
- r3e/instrument-live: Provide a tested Node telemetry example with bounded buffering, prompt backlog draining, queue and drop counters, and a shutdown timeout. Keep service logs separate from any NDJSON stream.
- r3e/instrument-live: Make the random-order fixture deterministic or select an item with sufficient stock so valid refusals cannot fail the suite.
- r3e/oversell-alert: Provide a reliable documented way to restart the service for isolated benchmark runs and verify the new listener before starting load.
- r3e/slow-route: Make the successful-order test choose an item with sufficient stock or use a deterministic fixture for the requested quantity.

### slop-cli (2)
- r3c/oversell-alert: Surface store aliases or a scoped store default in Tap's top-level help so repeated commands can use a shorter target.
- r3e/oversell-alert: Make `slop help token` resolve to the relevant authentication guidance and show how a service can use the configured credential source without enumerating its environment.
