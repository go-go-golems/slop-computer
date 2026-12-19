# Tasks

## TODO
- [x] Guide: analysis, design and implementation guide for an intern; uploaded to reMarkable <!-- t:by9y -->
- [x] F: fixtures that fail on 127ed441 (synthesis 5.3): comma notes through the CLI's flags, first board save as interact, stale save after a page edit, fields named max/count/sum, latest(1).agg against several suites, SQL with an alias named commit, endpoint without credentials, a note-only run after a service run, an alert keyed by run fed events without a run <!-- t:wgl5 -->
- [x] 1: --set, --field, --param take one key=value per occurrence (glazed v1.5.0 keyValue); errors name the flag and say to repeat it <!-- t:if9d -->
- [x] 2: board save creates a missing board; returns saved, created, version, nodes <!-- t:17p1 -->
- [x] 3: slop tap STORE endpoint: the events URL of each mount, the API routes it allows, the auth header (never a credential); help's mount command fixed <!-- t:qprc -->
- [x] 4: latest(n) before agg/bucket/groupBy/count restricts the input; e.data.max and friends name e.data.at('max') in their errors; having and percentile hints <!-- t:72cu -->
- [x] 5: board check --data (and board check NAME): run each panel's query with resolved params; rows, a sample, empty and failed panels, unused params, defaults outside their options <!-- t:ufdd -->
- [x] 6: revision-aware saves: board show prints the version, board save --if-version N refuses a changed board and says who changed it <!-- t:j1o8 -->
- [x] 7: slop tap STORE status: per type and run, newest seq and age, events in the last minute and five, sources, the latest run that has the type <!-- t:kmpu -->
- [x] 8: handler show NAME: spec, state, lag, rows, error, emitted events; a null key is the key '' (not a silent skip) <!-- t:k0ob -->
- [x] 9: SQL read-only check reads the statement, not words (alias commit, replace()); page API diagnostics (ws.types entries, ws.compare long form, internal: undefined) <!-- t:np84 -->
- [x] 10: examples show NAME --source prints only the board's source; four task-shaped recipes in api search and slop help tap <!-- t:zlj5 -->
- [x] 11: requires admin in reset, handler install/rebuild/rm/resume help, with the run-based alternative; SQL on boards/handlers points to the verbs <!-- t:dzey -->
- [x] 12: the page agent's introduction is domain-neutral (pantry's AGENTS.md unchanged, so round 2 measures Tap) <!-- t:aqt1 -->
- [x] D1: the page shows a board's render exception instead of a blank board; param.select with a query runs it for options <!-- t:q6fr -->
- [x] Round 2: build bin/slop from the branch, rerun references and negatives, 3 runs per scenario, judge, synthesis, comparison with round 1 <!-- t:kkza -->
- [ ] Report: round 2 report in the vault; round 1 report's status column updated <!-- t:nm1q -->
- [ ] board check --data: never report success with zero checked panels; show the value a stat displays (first column of the first row), not the last row (round 2 synthesis 3.1) <!-- t:38mo -->
- [ ] Round 3 candidates from astra's round 2 ranking: board inspect -o json and revision checks for page replacements; percentages and expressions over aggregates; ws.status and refresh evidence; endpoint --url; empty-store workspace summary; handler verify; api recipe NAME, peek --run, reset error naming the run alternative, SQLite cast examples <!-- t:pskf -->
- [ ] Harness: tokensRedacted in the run cards; decide the delegate-token protection (SLOP_TOKEN_FILE, ps exposure through box.sh's bwrap command line) <!-- t:urko -->
