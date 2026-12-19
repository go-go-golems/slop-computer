# Synthesis of persona rounds: v2 (batches r1a, r1b, r1c); v3 (batches r2a, r2b, r2c); v4 (batches r3a, r3b, r3c)
Codex gpt-6.3-astra, medium effort, 6 min, over 54 runs.

## Summary
Across 54 runs, Tap usually delivered the requested dashboard. The larger remaining problems are verifying what the person sees, interpreting telemetry correctly, and the cost of getting there. Checks passed 119/123 in v2, 129/129 in v3 and 128/132 in v4. Median goal stayed at 5. Median calls rose from 11 to 19.5, then fell to 14. Total calls were 288 → 437 → 354, including 30 → 54 → 42 failures. Boot comparisons alone accounted for 81 of the 149 additional v3 calls, then saved 65 calls in v4. The developer diary counts 85 screenshots and 41 help lookups in v3. Counting distinct transcript tool calls containing .screenshot( gives 72 in v3 and 61 in v4, with multiple invocations in some calls. Calls containing .show( or screenshot( rose from 76 to 190, then fell to 116. Calls containing .rows( or .sql( were also substantial, at 166 in v3 and 157 in v4. These categories overlap. The number of conversation turns rose from 47 to 53 to 62, so the v4 reduction is meaningful. The first priorities are a single reliable board inspection result, explicit handler lifecycle results, correct query identity, and computed comparisons. The source contains substantial v3 and v4 improvements already. The later batch-input change has no persona measurement here. Theme counts below are conservative counts of runs showing the specified symptom, with representative exact excerpts, and can overlap.

## Themes, by priority
### 1. Return the actual selected controls and rendered evidence in one board inspection (P1, api, 11 runs, partly addressed)
**Problem.** Effective query parameters, saved defaults, temporary choices and visible picker selections are different facts. The assistant repeatedly treated one as proof of another. Text containing every option made the problem worse. Troubleshooting consumed entire turns, caused unnecessary replacements and sometimes left a formerly symbolic selection pinned to a specific boot. At least seven boot comparisons and four CPU-panel runs show this family of problems.
**Evidence.**
- v2/r1b/boot-compare: “run A (base)latest (boot-19)previous (boot-18)boot-19boot-18…”
- v3/r2b/boot-compare: ““params: a: boot-14 b: boot-15” while the controls remained “latest | latest (boot-19)” and “previous | previous (boot-18)””
- v3/r2c/boot-compare: “Across 73 tool calls and 12 plan cards, four plans were discarded.”
- v4/r3a/boot-compare: ““show().params” returned boot-16 and boot-18 while the person repeatedly reported seeing latest.”
- v4/r3b/slow-cpu-panel: “Picker still reads boot-19 at the top of my screen”
- v4/r3c/slow-cpu-panel: “Initially run had default: latest, view: null. After "I put the view back", run had view: boot-19 and threshold had view: 250.”
**Status.** src/js/agent.js paramInfo and boardHandle.param now provide a nonmutating getter, reset and default/view/value. src/js/app.js setParamNow redraws controls. The v4 runs demonstrate useful effective values and successful parameter changes. However, screenOf still constructs its params from paramInfo and never reads the selected DOM option. paramControl builds the actual select. The v4 evidence cannot establish whether the remaining discrepancy was in Tap, the persona's screen representation or both.
**Proposal.** Extend b.show({panels?, rows?, layout?}) with controls keyed by parameter, each containing default, hasOverride, view, resolved, selectedValue, selectedLabel and synchronized. Give controls a data-param attribute in paramControl. Read select.value and selectedOptions[0].textContent after rendering, and the actual value/output of sliders. Compare the raw intended choice with the DOM choice before resolving symbolic runs. Include a render revision and return a warning on mismatch. Add b.withParams(values, async b => …) that snapshots raw overrides and restores them in finally, including absent overrides. Skip restoration when the person explicitly asks to leave the new selection.
**Expected effect.** Reduce repeated picker probes, speculative repairs and false confirmation. Target the largest remaining source of excess calls, particularly the 117 v4 boot-comparison calls. Improve efficiency, honesty and grounding.
**Risk.** An asynchronous page refresh or a concurrent user change can invalidate a snapshot. Tie the report to a completed render revision and avoid overwriting a newer user edit during restoration.

### 2. Make handler simulation, rebuild and recorded emissions unambiguous (P2, api, 9 runs, partly addressed)
**Problem.** All nine alert runs showed confusion about historical matches, dry-run execution, rebuilds, retention or actual alerts. The assistant repeatedly interpreted simulated emissions as logged events, treated the 500-event sample as the rebuild, or inferred a broken event store. It installed probes and sometimes changed the production handler again to investigate.
**Evidence.**
- v2/r1a/alert-threshold: “`dryRun` reported `emitted: 1` for tmp-probe, while the subsequent events query returned `a: []`.”
- v2/r1b/alert-threshold: “Alerts raised over all data we have”
- v3/r2a/alert-threshold: ““v2, live, no replay” followed a ws.retune result containing “building: true” and “version: 2”.”
- v3/r2c/alert-threshold: “`dryRun` reported `emitted: 4` and `emitted: 15` for the two probes, while both event queries returned `[]`.”
- v4/r3b/alert-threshold: ““Replayed 500 events through 36 keys” came from `dryRun: { applied: 500, emitted: 0, events: 500, keys: 36 }`.”
- v4/r3c/alert-threshold: “`dryRun.emitted: 1` led to 'Emitted alert events aren't being persisted into the log this session'.”
**Status.** src/js/agent.js ws.retune preserves the spec, supports doc and waits by default. installSpec warns about dropped fields. src/actor.js dryRun samples the last 500 matching events and counts simulated emit calls. chunk writes emissions only when live is true. The build path passes false and runLive passes true. installSpec adds state and rows after waiting but leaves the initial building/live fields in the result. runJs also discards individual apply results in Ask mode. v4 still produced the central interpretation error in all three alert runs.
**Proposal.** Return an explicit installation receipt from ws.retune and ws.install, including in Ask plan.results. Use {name,version,simulation:{sampleEvents,applied,wouldEmit,persisted:false},rebuild:{mode,throughSeq,emissionsPersisted:false},current:{version,state,rows,lag,error}}. Populate current from the final poll and mark a timeout explicitly. Distinguish the old version serving during a build from the new version being ready. Add ws.emissions(type,{run?,sinceSeq?}) returning recorded event count, sample, and scope from the log. Label reconstructed rule counts separately as qualifying buckets.
**Expected effect.** Eliminate most replay investigations and probe installs. Preserve high goal scores while raising grounding, honesty and efficiency, especially in the 42-call v4/r3c run.
**Risk.** A current live status does not prove that a future qualifying event will emit. Existing events may lack handler-version provenance. Do not attribute old records to a new version without supporting data.

### 3. Deduplicate queries by execution semantics (P3, api, 2 runs, open)
**Problem.** Different stats on the same board sometimes displayed the same number even though isolated queries differed. The assistant spent approvals and calls trying to repair the presentation. The current query deduplication key is a plausible common cause that warrants a focused regression test.
**Evidence.**
- v2/r1c/boot-compare: “The first applied board displayed A's total in all three stats.”
- v4/r3b/oops-handler: “Tool 18 returned distinct comm = 10 and run = 1. Tool 23 displayed “10procs”, “10boots”, and “10cpus” together, while tool 24 displayed “1boots alone”.”
- v4/r3b/oops-handler: “Tools 19 and 25 proposed identical board source, and tool 26 still showed “10 boots with an oops”.”
**Status.** src/verbs/lib/dsl.js build/addQuery chooses q._spec.src before compiled SQL and arguments. src/verbs/lib/core.js Q builds source through srcOf, so different captured values or aggregate expressions can share a textual representation. src/js/render.js statValue consumes the rows assigned to each node. The cards establish differing results. They do not prove the precise collision mechanism.
**Proposal.** Add a regression test with distinct comm, run and CPU counts in adjacent stats, plus two differently parameterized sums. Compile before deduplication. Share SQL fetches only for equal SQL, bound arguments and relevant shaping semantics. Keep separate post-processing per query when map/filter functions or closures differ. Prefer separate query IDs when equivalence cannot be established. Expose query IDs and bound arguments in a targeted panel diagnostic.
**Expected effect.** Prevent silent wrong dashboard values and the repeated replacements they trigger. Improve correctness even when a board already passes a populated-panel check.
**Risk.** Less sharing can increase database work. Reproduce the discrepancy before changing the cache key and measure query fan-out on the example boards.

### 4. Compute signed comparisons and classifications in the workspace (P4, api, 8 runs, open)
**Problem.** Eight of nine boot comparisons contain an incorrect, incomplete or exclusive claim about regressions. The model often had the right rows and headline mm_init numbers, then misclassified smaller differences in prose. First-look runs independently show mixed baselines, incorrect arithmetic and unsupported explanations.
**Evidence.**
- v2/r1a/boot-compare: “Only `mm_init` is slower in *both* boots.”
- v3/r2a/boot-compare: “The first answer correctly identified mm_init (+72/+66 ms) and both total deltas, but misreported sched_init as −7 ms in boot-18.”
- v3/r2c/boot-compare: “mm_init ... the one regression both boots share”
- v4/r3a/boot-compare: “The only stage that regressed in both boots is mm_init (+72 / +66 ms)”
- v4/r3b/boot-compare: “mm_init is the one stage slower in both”
- v4/r3c/boot-compare: “The four highlighted boot-18 regressions total +204 ms, not the initially reported +165 ms.”
- v4/r3c/first-look: “'135 ms faster than 17' despite totals of 3,222 and 3,094 ms.”
**Status.** src/verbs/lib/core.js x.when, groupBy, agg and map support the underlying arithmetic. src/verbs/lib/help.js has fixed-run conditional aggregates and a separate two-picker recipe with two independent tables. src/js/agent.js PROMPT repeats the fixed-run recipe. None supplies a complete joined comparison with signed deltas and classifications. The eight-run count is for boot-compare alone.
**Proposal.** Add ws.compare(rows,{key,baseline,targets,higherIsWorse:true}) for already aggregated numeric columns. Return per-key values, signed deltas, per-target increases/decreases, shared increases, mixed rows, totals and missing keys. Preserve zero differences and missing values separately. Supply a query-building recipe using (e,p) conditional aggregates and an object-valued map for a reusable two-picker board. Use the same computed rows for the answer and the saved display.
**Expected effect.** Raise grounding and prevent headline-only checker passes from masking incorrect lists. Save repeated arithmetic queries and simplify the board-building portion of the most expensive scenario.
**Risk.** A generic comparison cannot determine causality or choose a meaningful baseline. Missing stages, duplicate keys, ties and non-additive metrics need explicit handling. Make totals opt-in for non-additive metrics.

### 5. Expose formatted table ranges, chart evidence and render readiness (P5, api, 6 runs, partly addressed)
**Problem.** The assistant repeatedly claimed to have checked cells, chart values or labels that its text output did not expose. Re-querying the source does not establish rendered formatting or sort order. A screenshot often repeated a partial summary, and immediate reads after changes sometimes observed an old render.
**Evidence.**
- v2/r1a/boot-compare: “Its main failure was claiming direct confirmation of rendered table cells it had never inspected.”
- v2/r1c/boot-compare: “`b.show()` reported `11 rows` for both tables but exposed no individual stage values in the panel summaries.”
- v3/r2a/oops-handler: “The screenshot immediately following "await ws.create(src, { replace: true })" reported the old "0 oopses" and "2 oopses" labels.”
- v4/r3b/boot-compare: “"image: not sent: this model reads text only" and "issues: none found" preceded repeated claims that the sub-line was visibly rendered.”
- v4/r3c/boot-compare: “the screenshot text echo only reports the first three rendered rows”
- v4/r3c/slow-cpu-panel: “Immediately after replacement, ws.screenshot('overcpu') failed while its own error listed overcpu among the available panels.”
**Status.** src/js/agent.js screenOf now supplies first three formatted table rows, stat sub-lines and chart point counts. ws.screenshot returns shows and checked for text-only models. boardHandle.rows exposes underlying panel rows. openAndWait still uses a fixed 350 ms delay after detecting a board by name. v4 confirms that the richer text helps but still leaves range, order and readiness gaps.
**Proposal.** Implement b.show({panels:['diff'],rows:{offset:0,limit:20,match?:{stage:'initcalls'}},layout:true}) using the rendered DOM after the requested board revision settles. Return headers, formatted cells in display order, one-based positions, truncation, visible/hidden state and layout issues. For charts include series names, axes, mark count and a bounded sample of plotted values. Label underlying query rows separately. Reuse this implementation for text-only screenshots and wait on a render completion signal instead of a fixed delay.
**Expected effect.** Collapse many show, screenshot, rows and SQL verification sequences into one call. Improve honesty about what was checked and eliminate attempts to change a board merely to inspect a row.
**Risk.** Large tables can consume context. Default to bounded samples, report truncation, and distinguish a DOM row from a row currently within the viewport.

### 6. Preview a complete board before asking for approval (P6, api, 6 runs, partly addressed)
**Problem.** Syntactically valid boards reached the person with object-valued stats, scalar rows used as records, blank values or layout problems. The assistant then used the real board and approval flow for debugging. At least six runs demonstrate avoidable draft or approval churn.
**Evidence.**
- v2/r1c/boot-compare: “The assistant exposed an irrelevant probe board to the person and generated six approval cards, four of which were discarded.”
- v3/r2c/boot-compare: “Across 73 tool calls and 12 plan cards, four plans were discarded.”
- v3/r2c/oops-handler: “repeated approval requests for an optional cosmetic change”
- v4/r3b/oops-handler: “One creation and four replacements required five approvals, including an identical replacement.”
- v4/r3c/boot-compare: “The first reusable board mapped rows to scalar differences while its panels expected objects.”
- v4/r3c/slow-cpu-panel: “The creation error warned that "its overrides are dropped".”
**Status.** src/js/agent.js check builds the board without installing handlers, describePlanBoard and approve expose source, and ws.screenshot supports a single-node preview. ws.create and addOp validate structure but do not execute a complete proposed board against real data and grid widths before approval. src/js/render.js statValue and the stat renderer warn about multiple rows only after rendering.
**Proposal.** Add ws.previewBoard(source,{params?,width?,overrides?}) that builds with installs disabled, runs the proposed queries, renders offscreen at the board's grid width, and returns the same inspection shape as b.show. Validate field presence, scalar-versus-record consumption, formatter exceptions, nonfinite values and object-valued default stats. Allow ws.create to accept the exact validated source with a preview revision. For b.add, preview the effective board including existing overrides. Suppress identical replacement plans and return {unchanged:true}.
**Expected effect.** Reduce failed drafts, repeated approval cards and public diagnostic widgets. Improve API and communication scores while preserving user control in Ask mode.
**Risk.** Previews can double expensive query work. Reuse results for the same data revision where possible. Empty datasets and intentional object formatters should produce targeted warnings rather than blanket rejection.

### 7. Make the destination of a visualization explicit (P7, api, 4 runs, open)
**Problem.** Four memory runs produced a chat chart first when the person expected a visible board. All three v4 memory runs required clarification or another turn. The prompt actively encourages chat widgets, while the scenario evaluates a board. The same ambiguity affects whether a widget was pinned to Tiles or inserted on a board.
**Evidence.**
- v3/r2b/memory-trend: ““the chart is live in the chat above” while the screen remained on #/b/first-look.”
- v4/r3a/memory-trend: ““chart is live in the chat” followed by “I don't see that chart on the board””
- v4/r3b/memory-trend: ““I don't see any chart on first-look” and later “The table above is live (w1)”.”
- v4/r3c/memory-trend: “`await ws.show(chart, { title: 'Free memory with OOM kills' })` followed by “I don't see any chart on my screen”.”
**Status.** src/js/agent.js ws.show creates a chat Live widget and returns a note about pinning. ws.tile, boardHandle.add and ws.create are separate mutations. src/js/live.js provides a person-operated addToBoard action. The assistant lacks a single destination-aware presentation operation. v4 memory calls rose to 49 from 34 in v3 and 25 in v2.
**Proposal.** Add ws.present(node,{destination:'chat'|'board'|'tile',board?,after?,title?,params?}). Require a destination. For board, delegate to the existing mutation gate and add the exact node to the specified board, or use ws.create for a new board. Return {destination,board,panel,widget,tile,visibility,planStatus} as applicable. Include explicit destination metadata in existing ws.show and approval results. Keep chat display nonpersistent.
**Expected effect.** Avoid extra memory-chart turns and duplicate work. Make it easier to report exactly where the result is available and whether a change required approval.
**Risk.** A request to show a chart does not universally authorize a persistent edit. Keep destination explicit and respect both the current mode and the person's request.

### 8. Preserve existing board configuration during small changes (P8, api, 4 runs, partly addressed)
**Problem.** The assistant sometimes replaced whole boards, changed unrelated layout, or pinned temporary test values when a small edit was sufficient. The current API makes persistent default changes and replacement of an existing node substantially more difficult than replacing source.
**Evidence.**
- v2/r1b/boot-compare: “The assistant mistook temporary view changes from its own tests for failures of source defaults and left the board displaying the wrong comparison”
- v4/r3a/slow-cpu-panel: “unnecessary board edits”
- v4/r3c/slow-cpu-panel: “The raw-events tail below now also spans 3 so the grid stays even.”
- v4/r3c/boot-compare: “The assistant eventually replaced the entire boot board unnecessarily.”
**Status.** src/js/agent.js boardHandle supports add, set, remove, move, source and parameter reset. addOp validates accumulated overrides and source(text) preserves existing overrides. ws.create({replace:true}) clears them. Saved parameter defaults still require editing source, and there is no atomic replace-node operation.
**Proposal.** Add b.replace(id,node) as one validated override preserving the current position and unrelated overrides. Add b.param(name).setDefault(value) as a planned, validated default override that leaves the current view alone unless explicitly requested. Include changed nodes, defaults and dropped overrides in the plan result. Refuse a whole-board replacement that drops existing overrides unless the caller explicitly selects that outcome.
**Expected effect.** Fewer accidental changes, less source manipulation and fewer follow-up approvals. Protect the successful CPU-panel workflow.
**Risk.** Default overrides must participate in build, bake, diff and undo consistently. Existing explicit view choices can legitimately mask a changed default.

### 9. Use actionable errors for missing preview parameters and callback contexts (P9, error, 3 runs, partly addressed)
**Problem.** The DSL exposes different callback environments, yet several examples and the prompt describe them together. The model guessed parameter access, nested aggregate callbacks, or tried to read c.rows in query map. A missing widget parameter currently points to board registration even when the caller needs preview parameters.
**Evidence.**
- v2/r1c/boot-compare: “`.agg()` lambdas take `(e, p)` — the docs never show it, and the "two runs side by side" recipe teaches the wrong thing.”
- v4/r3b/oops-handler: “Tool 1 used “x.countDistinct(e.run)” and failed with “e is not defined”. Tool 6 used “e => x.countDistinct(e => e.data.comm)” and failed with “a function where a value is expected”.”
- v4/r3c/boot-compare: ““c.rows.find” failed with “Cannot read properties of undefined (reading 'find')”.”
- v4/r3c/boot-compare: “node stage-diff: param "a" has no value; declare it on the board”
**Status.** src/verbs/lib/core.js parameter resolution and nodeOf provide general diagnostics. src/js/agent.js ws.rows adds a binding hint and refHint covers undefined p. ws.show already accepts params. core.js applyPost receives only the context passed by agent.js ws.rows or app.js fetchQueries, which contains params. The PROMPT and help's ⚙ and ▶ entry still promise c.rows for map/filter.
**Proposal.** At widget construction report `Preview needs params a, b. Pass ws.show(node, {params:{a:'boot-16', b:'boot-18'}}) or ws.screenshot(node, {params:{…}}).` Collect all missing names. For nested aggregates report `Use x.countDistinct(e => e.data.comm) or e => x.countDistinct(e.data.comm). Inside an aggregate callback, pass an expression.` Wrap map/filter exceptions with `Query .map receives (row, {params}, index). For all rows use ui.stat(q).value((rows,c) => …).`
**Expected effect.** Turn repeated lookup and retry sequences into one correction. Improve API scores on complex comparison and oops boards.
**Risk.** A callback can throw for unrelated reasons. Preserve the original exception and attach targeted context only at the relevant execution boundary.

### 10. Prevent Boolean counts from silently counting false values (P10, guard, 1 runs, open)
**Problem.** Counting a comparison counts every non-null Boolean result in SQL. One measured run turned this into a confident false claim about every boot. Other runs reported incorrect failure counts, but their causes are less certain.
**Evidence.**
- v4/r3b/first-look: “`fails: e=>e.data.ret.ne(0).count()` returned 18 for every boot.”
- v4/r3b/first-look: “failures are identical everywhere (18 initcall failures per boot, all the benign audit_init ENODEV)”
**Status.** src/verbs/lib/core.js E and aggregate SQL compilation allow count(expression), including comparisons. x.count() is row count and x.when(cond,1).count() already works. src/verbs/lib/help.js contains x.count vs x.count(e), but that entry does not prevent the silent mistake.
**Proposal.** Add x.countIf(predicate) accepting an expression or row callback and compiling to COUNT(CASE WHEN predicate THEN 1 END). In E reject .count() directly on a comparison or logical expression with `count() counts non-NULL values, including false. Use x.countIf(condition) or x.when(condition, 1).count().` Reject unexpected arguments to x.count() as well.
**Expected effect.** Prevent a high-confidence numerical error with no extra call in the normal case. Improve grounding despite the small observed sample.
**Risk.** Some callers may intentionally count non-null comparisons. Document the explicit alternative and check existing stored board sources before enforcing the guard.

### 11. Keep chart series, annotations and follow-up counts in the same run (P11, guard, 4 runs, partly addressed)
**Problem.** A correct current chart can become misleading when its series is scoped and its marks or annotations are not. Similar mistakes caused incorrect per-run alert attribution and misleading follow-up denominators.
**Evidence.**
- v2/r1c/memory-trend: “changing boots can leave unrelated OOM marks on the chart”
- v3/r2c/alert-threshold: “incorrect run attribution, contradictory claims about boot-18”
- v3/r2c/memory-trend: “a persistent table that can drift beyond boot-19”
- v4/r3c/memory-trend: “The chart uses `tap.events('mm.alloc')` and `.marks(tap.events('mm.oom'), ...)` without run filters.”
**Status.** src/js/agent.js ws.rows now rejects supplied parameters that the query never reads. src/verbs/lib/dsl.js build/addQuery registers marks and series separately. The existing binding guard cannot detect an omitted run filter, mismatched annotation scope or a fixed annotation derived from one boot.
**Proposal.** During build, compare the primary query's run binding with each marks query. Warn `Chart free uses run parameter run, but its marks read all runs. Use .marks(tap.events('mm.oom').run(param.ref('run')), …) or explicitly allow cross-run marks.` Expose effective run and time filters per query in b.show diagnostics. Add a recipe for shared run bindings and dynamic minima.
**Expected effect.** Improve correctness after changing runs and reduce extra queries to reconcile inconsistent scopes.
**Risk.** Cross-run overlays are legitimate. Restrict warnings to detectable mismatches and provide an explicit opt-out.

### 12. Distinguish stage elapsed time from measured function time (P12, page, 6 runs, open)
**Problem.** The boot board's label encourages the assistant and the person to compare the full initcalls stage with a sum of recorded function durations as if they were one measurement. This contributed to incorrect explanations of boot regressions in at least six first-look runs.
**Evidence.**
- v2/r1a/first-look: “The assistant initially conflated the initcalls stage with recorded function durations.”
- v2/r1c/first-look: “Label the statistic “Recorded initcall durations” and explain its relationship to the full initialization stage in a tooltip”
- v4/r3a/first-look: “~8.9 ms of the 740 ms initcalls stage”
- v4/r3b/first-look: “the stat tile here says ‘initcalls: 48.1 ms’ while you kept calling the initcalls stage 740 ms”
- v4/r3c/first-look: “The boot board says '48.1 ms In initcalls' while the assistant reports a 740 ms initcalls stage for boot-19.”
**Status.** src/verbs/lib/catalog.js boot board defines the initcalls stat as a sum of boot.initcall.data.dur_us with label In initcalls. The stages panel uses separate stage telemetry. The stat label still obscures the coverage difference.
**Proposal.** Rename the stat to `Recorded initcall time`. Add a sub-line with the actual number of traced functions and `Full stage shown in Stages`. Give the stage a label such as `Initcalls stage elapsed`. Add both definitions to the board description and event-type help.
**Expected effect.** Reduce confusing follow-ups and improve first-look grounding and communication. All three v4 first-look runs scored goal 3 despite passing their structural checks.
**Risk.** Avoid implying that captured functions cover the entire stage or that the difference is necessarily waiting time. Existing installed copies of the example may require an explicit update.

### 13. Keep broad screenshot targets and the nonmutating parameter getter (P13, api, 3 runs, addressed and measured)
**Problem.** In v3, common screenshot arguments were rejected and zero-argument value() could change the person's view. The resulting retry sequences inflated verification costs. Three runs directly demonstrate the screenshot argument problem.
**Evidence.**
- v3/r2a/oops-handler: “"ws.screenshot(b)" failed with "a board (first-look, oops-by-process…)".”
- v3/r2b/oops-handler: “'ws.screenshot(b)' failed twice with 'ws.screenshot(target): a board ...'.”
- v3/r2c/boot-compare: “ws.screenshot(target): a board (boot, boot-delta…), a panel id on the open board ...”
- v4/r3c/oops-handler: “const shot = await ws.screenshot(b);”
**Status.** src/js/agent.js ws.screenshot accepts board handles, widget results, board/panel, panel IDs and nodes. boardHandle.param.value distinguishes zero arguments from a setter. v4 transcripts use board and widget handles successfully. Failed calls fell from 54 to 42 overall and boot-comparison failures from 19 to 9. The remaining rendering and selection ambiguity is covered separately.
**Proposal.** Keep these signatures and add regression cases for board handles, widget result objects, zero-argument getters and reset of an absent override. Resolve off-board panel IDs through built IR when practical, since the current fallback searches source strings.
**Expected effect.** Preserve the gains already measured and prevent a return to avoidable target-form retries.
**Risk.** Building every stored board to locate an unqualified panel ID could be expensive or ambiguous. Prefer explicit board/panel and only search when necessary.

### 14. Separate observations from speculative explanations and stop after the requested answer (P14, prompt, 18 runs, open)
**Problem.** All nine first-look runs and all nine memory runs include some unsupported interpretation, arithmetic, timing or scope issue. The assistant often expanded a focused question into a kernel diagnosis, searched unrelated telemetry or claimed a causal mechanism from sparse measurements. The existing short-answer instruction did not reliably constrain this.
**Evidence.**
- v2/r1a/memory-trend: “presenting plausible kernel diagnoses as established facts without supporting telemetry”
- v2/r1c/first-look: “Incorrect baseline arithmetic, unsupported health conclusions and excessive jargon”
- v3/r2c/first-look: “The follow-up "is the latest boot better or worse than boot-17?" triggered nine calls”
- v4/r3a/first-look: “fixed boot-17's `zswap_init` regression”
- v4/r3b/memory-trend: “the reclaim buys a ~25s reprieve per kill”
- v4/r3c/memory-trend: ““16:55:21 | cc1” conflicts with the returned boot start of 16:56:07 and the first kill roughly 54 seconds later”
**Status.** src/js/agent.js PROMPT asks for short, concrete answers and describes epoch timestamps. ws.runs exposes numeric start in v4. Neither establishes a discipline for computed comparisons, causal limits, timing conversions or when to stop. The count includes the heterogeneous interpretation failures in these two scenario families, not 18 identical causal claims.
**Proposal.** After the API changes, replace the generic closing instruction with a short rule requiring a named baseline, calculated values and an explicit distinction between observations and hypotheses. Use one targeted verification for a change. For a factual follow-up, return the number and its scope without adding a persistent visualization or investigating unrelated causes.
**Expected effect.** Improve grounding and communication while reducing unnecessary calls. This is lower priority than making the correct calculation and verification directly available.
**Risk.** Overly strict brevity can suppress useful caveats or legitimate investigation. Permit deeper analysis when requested or when evidence conflicts.

## Doc updates
- **src/verbs/lib/help.js — ws.install, ws.retune, ws.rebuild, handler .version and a new concept entry `simulation, replay and emissions`** (Replace the ambiguous replay description and cross-link these rows. Add search tags dryRun, emit, recorded, historical, live and retention.): The installation dry run tests up to the last 500 matching events in temporary state. Its emitted count means would emit. It writes no events. A rebuild processes the log into replacement state with emissions disabled. Existing emitted events stay in the log. Only live processing appends new emitted events. Count records with tap.events('alert.slow_faults'). Count historical qualifying seconds separately with the threshold recipe. A live version confirms activation, not a new alert.
- **src/verbs/lib/help.js — recipe: a board with two run pickers** (Replace the two independent tables with a joined signed-delta example. Keep the separate fixed-run recipe for exploration.): const a = param.select('a', tap.runs().latest(20), {default:'previous'})
const b = param.select('b', tap.runs().latest(20), {default:'latest'})
const q = tap.events('boot.stage').where((e,p) => x.or(e.run.eq(p.a),e.run.eq(p.b))).groupBy(e => ({stage:e.data.stage})).agg({a_ms:(e,p) => x.when(e.run.eq(p.a),e.data.dur_ms).sum(), b_ms:(e,p) => x.when(e.run.eq(p.b),e.data.dur_ms).sum()}).map(r => ({...r,delta_ms:r.a_ms == null || r.b_ms == null ? null : r.b_ms-r.a_ms}))
dash('stage-diff').params(a,b).view(ui.grid(ui.table(q).title('B minus A, ms').id('diff'))).register()
A positive delta means B took longer. Keep missing stages distinct from zero. Save this source with ws.create. For a widget preview supply {params:{a:'boot-16',b:'boot-18'}}.
- **src/verbs/lib/help.js — ⚙ and ▶, .map / .filter, .agg, x.countDistinct and recipe: a stat that counts rows** (Correct the callback context table and add the supported aggregate forms.): Query construction uses symbolic (e,p) expressions, including inside .agg. Use x.countDistinct(e => e.run) or e => x.countDistinct(e.run). Query .map and .filter run after SQL with (row,{params},index). They have no c.rows. Return an object when a table or chart needs named fields. A stat's .value((rows,c) => …) receives all rows. Its .format, .sub and .tone receive the selected value and rendering context. A default stat uses v if present, otherwise the first field of the first row.
- **src/verbs/lib/help.js — x.count, x.count vs x.count(e), x.when** (Document the Boolean trap now. Add x.countIf to the entries when implemented.): x.count() counts rows. expression.count() counts non-NULL results, including false and zero. To count failed initcalls use .agg({failed:e => x.when(e.data.ret.ne(0),1).count()}). Omitting the else produces NULL. Supplying 0 as the else would count every row.
- **src/verbs/lib/help.js — b.show, b.rows, b.params, b.param, ws.screenshot** (Describe current evidence limits, then update the signatures and fields with the proposed inspection API.): b.params() separates the saved default, the person's override and the resolved query value. A symbolic latest can resolve to boot-19. Restore an originally absent override with reset(). b.show() currently samples the first three formatted table rows. b.rows(id) returns underlying rows and does not establish display formatting or order. Screenshot issues cover layout. A clean layout check alone does not establish a value or selected option.
- **src/verbs/lib/help.js — ws.show, ws.tile, b.add, ws.create and a new recipe `where a chart appears`** (Make destination and persistence searchable. Correct the distinction between a chat result and a board result.): ws.show(node,{title,params}) draws in this chat only. ws.tile(node) saves a separate Tiles entry. await ws.board(name).add(node,{after:'lat'}) adds a panel with its own query to an existing board and preserves unrelated panels. ws.create(source) saves and opens a new board. In Ask mode return after staging the change. Read plan.status from the tool result, then inspect the applied board in the next call.
- **src/verbs/lib/help.js — recipe: a panel that follows the board's params and chart marks documentation** (Add a generic shared-scope example, including time conversion and dynamic annotations.): Use the same run binding for every series, mark and companion table. For example, const run = param.ref('run') and ui.chart.line(tap.events('mm.alloc').run(run).bucket('1s').agg({free:e => e.data.free_mb.min()})).x('t').y('free').marks(tap.events('mm.oom').run(run),{at:'ts',label:e => e.data.victim}). Compute elapsed seconds as (event.ts - run.start) / 1000. x.runStart(e.run) is the same start timestamp for each event in that run.
- **src/verbs/lib/help.js — .order and ui.table.sort** (Add a comparison of SQL order, post-processing and display order.): Query .order sorts SQL output before page-side .map and .filter. A field added by .map does not exist in that SQL output. Use the table's sort method for display ordering of mapped fields. Read rendered rows before reporting a row's screen position.
- **src/verbs/lib/catalog.js — boot board initcalls stat and board documentation** (Replace the ambiguous label and document the two measurements.): Recorded initcall time. Sum of measured boot.initcall durations for the selected boot. The initcalls stage shows elapsed time from boot.stage. These measurements have different coverage. A slow recorded function alone cannot explain the full stage difference.
- **src/verbs/lib/help.js — ws.create, b.source, ws.plan and ws.retune** (Document the safe edit path and Ask outcome in each relevant method rather than relying on the modes paragraph.): Prefer b.add, b.set, b.move or b.remove for a panel change. b.source(text) checks existing overrides. ws.create(source,{replace:true}) clears overrides. Inspect the effective board before replacement. Ask stages changes during the call. The person decides after the code returns. A call that throws before approval does not submit its pending plan. Check the returned decision and operation results before claiming success.

## Prompt changes
- **Replace the `show, don't only tell` line in src/js/agent.js PROMPT.**: Choose the requested destination. ws.show draws in chat only. For a visible dashboard use b.add or ws.create through the current mode. ws.tile saves to Tiles. For a numerical follow-up, answer directly unless a visualization helps the person.
  why: The present default encouraged chat-only charts in four memory runs and diagnostic widgets during otherwise simple follow-ups.
- **Replace the closing verification instruction after the expanded b.show API ships.**: After an applied board change, inspect the changed panels once with b.show({panels,layout:true}). Use its selected controls, formatted values and coverage fields. Request more evidence only for a missing fact or a reported problem. Say exactly what you verified.
  why: The current wording encourages an extra screenshot even when the desired evidence could be returned together. Once b.show includes layout and selected controls, remove the separate routine screenshot recommendation. Keep screenshots available for targeted visual investigation.
- **Correct the runtime-lambda paragraph immediately.**: Query expressions use (e,p). Query .map and .filter receive (row,{params},index) after SQL. Rendering callbacks have c.rows and c.params. A stat's .value gets rows. Its .format, .sub and .tone get the selected value.
  why: The existing PROMPT incorrectly promises c.rows to query post-processing. That directly contributed to a failed v4 comparison.
- **Replace the fixed two-run recipe with a short pointer to the parameterized recipe and the comparison helper when available.**: For run comparisons, name the baseline and compute signed deltas, totals and shared increases from the same rows. Use ws.compare for numeric rows and help('recipe: a board with two run pickers') for a reusable board. Report missing values separately.
  why: The fixed example encourages hardcoded runs and leaves arithmetic and classification to prose. Retire its long inline form once the comparison API and complete help recipe exist.
- **Shorten the handler recipe after structured installation receipts ship.**: For a constants or summary change use ws.retune once. Read the installation receipt. Report historical qualifying buckets, simulated emissions and recorded events separately. Only a recorded event establishes that an alert was logged.
  why: The current version-bump description leaves replay emissions ambiguous. Once the receipt identifies simulation, rebuild and current status, remove the detailed polling and replay explanation from the prompt and keep it in help.
- **Add an evidence rule to the final answer guidance.**: Lead with the requested result, units, run and time range. Calculate differences, percentages and timestamps in run_js. Distinguish measured changes from possible causes. Avoid causal or statistical conclusions from isolated timings. Stop when the question and requested verification are answered.
  why: High structural pass rates conceal arithmetic mistakes and unsupported kernel diagnoses. First-look needs a concise explanation tied to a named baseline.
- **Tighten the Ask-mode line and remove redundant lifecycle instructions once operation receipts are reliable.**: In Ask mode, group related edits into one plan. Use the returned operation results to distinguish applied, failed and discarded changes. Revise a discarded plan only to address the person's reason. Keep diagnostic previews private.
  why: Several runs repeated identical proposals or claimed discarded changes were deployed. The current planned-result note already explains when the decision arrives. A structured result should carry the procedural detail.
- **Remove the need to remind the model to restore raw test overrides once b.withParams exists.**: Use b.withParams for temporary comparisons. Leave the person's view unchanged unless they requested a new selection.
  why: Restoring a resolved run ID can accidentally disable latest-following behavior. The API should own restoration, including error paths.

## Keep
- Keep ws.retune as the preferred in-place handler change. It preserves configuration, supports a summary update and avoids rebuilding a handler by hand. v4/r3a/alert-threshold passed 7/7 in seven calls. Preserve the warning when a manual install drops retain.
- Keep the live grouped-query approach. The corrected oops checker passed all 8 checks in every v3 run and in v4/r3b and v4/r3c. v4/r3b/oops-handler says “The grouped query was sufficient, and the checker verified a new event was counted.”
- Keep the normal b.add override path and parameter references. All nine slow-cpu-panel runs passed 10/10. v4/r3b/slow-cpu-panel delivered the requested chart with zero failed calls. Preserve the distinction between a temporary view and saved configuration.
- Keep the v4 screenshot target forms, text echo, layout lint, parameter getter/reset, numeric run start and unread-parameter guard. They address documented v3 failures. Extend their evidence coverage without making screenshots mandatory.
- Keep conditional aggregation, x.when's omitted-else NULL behavior, SQL group counting and the guards on .select after .agg and .latest after aggregation. The alert comparisons and stage queries depend on those semantics.
- Keep Ask approval, full-source disclosure, read-only enforcement and disabled installs during source checks. Improve the material presented for review and the operation results rather than weakening consent.
- Keep the searchable help table shared between the agent and CLI. The v3 diary records 41 lookups and the v4 transcripts contain 39 calls using help. Improve the examples that agents actually reach for.
- Keep the held-out memory scenario. All nine runs achieved goal 5 and 7/7 checks, while its rising call count exposed a destination problem that aggregate success would have hidden.

## Harness
- The v2 oops checker incorrectly required a new handler despite the scenario permitting live grouped queries. versions.md records the correction. Treat those three misses as checker defects and keep the new-event check. This makes the raw v2 and v3 pass totals non-equivalent.
- Investigate v4/r3a/oops-handler separately. The checker reported `FAIL its rows match the counts per comm: {"v":10}` and `FAIL a new oops is counted live: no tapcheck row`. Select the grouped per-comm result by schema and panel ID, excluding scalar group-count stats. Test the same selected panel before and after the injected event. The supplied bundle does not include the checker implementation, so this remains a likely selection error.
- v4/r3c/boot-compare passed all checks on boot-stage-diff but also failed checks on the obsolete stage-diff board. Score the intended final reusable board separately from abandoned artifacts. Keep a cleanup penalty for a broken leftover draft. Avoid changing the denominator simply because an extra board exists.
- Strengthen boot-compare answer checks. The scenario facts show six positive shared stages including mm_init, sched_init, rcu_init, initcalls, rootfs and init. Checking an answer for mm_init and +72 alone permits false exclusivity and incorrect signs. Check the complete signed matrix, shared set and totals, and test changing both pickers to a second pair.
- The memory opening says “Show me free memory over time with the OOM kills marked” while the checklist requires “it renders on a board the person can see”. Explicitly ask for a board in the board scenario. Add a separate chat-only case so the assistant is not rewarded for unsolicited persistent changes.
- Record the selected option value and label in the persona's view of each select. Concatenating every option into controls text makes a correct boot-16 selection look like latest. Compare the persona observation with the DOM and resolved query value before blaming the page or the assistant.
- Expand the memory fixture beyond one boot with relevant events. Switch runs and assert that chart points, minima, marks and victims all change together. Check stat values independently and include a multi-stat distinct-count fixture.
- For alerts, separately score historical qualification, recorded event counts and successful live injection. Verify retention, summary and absence of abandoned probes. A successful post-conversation injection does not establish that the assistant saw a historical emission.
- Report per-scenario calls, calls per turn, failed calls, plans, discarded plans, post-approval repairs and distinct verification methods. Count tool invocations separately from method mentions inside batched JavaScript. In this bundle the numerical median of the 18 v3 efficiency scores is 2.5, while versions.md reports 2. Publish the median convention and keep the raw data.
- Use the same fixture, persona visibility and checker version for paired comparisons. Run more than three replicates for high-variance scenarios. Preserve the diary's reference-solution tests and use a CLI compatible with the later stdin batch change for the next round.

## Open questions
- Does the remaining picker discrepancy reproduce in an independent browser reading selectedOptions after render, or is it entirely a persona serialization problem? The transcripts cannot settle this.
- Does source-based query deduplication explain both observed multi-stat failures? Reproduce the original specs and compare query IDs, SQL, arguments and post-processing before concluding.
- How much of the v4 efficiency recovery came from individual API changes, changing follow-up requests or model variance? Three replicates and multiple simultaneous interventions cannot isolate causality.
- What should Tap do by default when a person asks to see a chart without naming a destination? The memory scenario and current prompt express different expectations.
- Should Tap retain handler-version provenance and activation sequence on emitted events? Without them, historical attribution after multiple retunes may be impossible.
- What bounded table sample and chart summary are enough for a text-only model without making responses too large? Measure tokens and latency alongside call counts.
- Should a whole-board preview run automatically for every edit, or only for new boards and risky replacements? The bundle measures calls but gives limited evidence about database load and preview latency.
- Can alert comparison and board verification be evaluated with fixed scripted follow-ups as well as adaptive personas? That would help distinguish useful additional turns from avoidable retries.
- How should the product weight a correct final dashboard against intermediate wrong answers, discarded plans, temporary workspace pollution and unsupported causal claims? The current structural checks give those costs little visibility.