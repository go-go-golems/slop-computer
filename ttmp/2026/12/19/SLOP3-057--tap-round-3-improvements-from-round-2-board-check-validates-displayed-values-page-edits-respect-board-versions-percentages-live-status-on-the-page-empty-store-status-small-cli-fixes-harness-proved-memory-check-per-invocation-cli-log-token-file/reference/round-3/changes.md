# Changes between round 2 (Tap at 489be8b8) and round 3 (Tap at 1d62dc9b)

Ticket SLOP3-057, slop-computer PR #72. Unchanged: scenarios, personas, pantry main 747bd4c and its AGENTS.md, the models (OG, person, judge), the judge's input. Changed for the agents: Tap and the slop CLI (below), and the token: the OG's box has SLOP_TOKEN_FILE=/opt/secrets/token (a read-only file) instead of SLOP_TOKEN=<secret>. Changed in the measurement: see the end.

1. A stat shows its query's first column (or v). Round 2's r2b/flaky-tests board showed "0 tests (this run)" for agg({tests, failed, ms}): rows arrive with sorted keys and the stat took the first key, failed.
2. board check --data reports what each panel shows, computed by the page's own code (verbs/lib/view.js): a stat's text and column, a table's first row, a tail's first line; callback errors (.value/.format/.sub that throw); a stat over several rows; "checked N of M panels". A board with no checked panel no longer prints "every panel has rows".
3. board inspect NAME -o json: version, by, params, panels and the event types they read, overrides, source. board show -o json's error names it.
4. Two writers: a CLI board save without a version is refused over a board last saved by the page agent or the person; the page agent's planned changes are refused if the board changed after they were planned; ws.create(…, {replace: true}) keeps the page edits that still build; the person's editor checks too.
5. Queries: x.countIf(…).mul(100) and the other x helpers' lambdas take arithmetic; x.pct(cond); .where on an .agg output names .having. The order-alert recipe reports fail_pct and refused_pct.
6. status: on a store with no events (or --all), declared types, boards and what they read, handlers and what they listen to. Page: ws.status({type, run}) with each panel's fetchedSeq/newest/upToDate; a prompt line says to call it before saying whether data is arriving.
7. Small: peek --run; batch --source; the reset permission error names the run-based alternative; SQL with a :: cast names CAST; examples show and api show find recipes by name.
8. slop: a POST to …/api/events on the control host answers 404 with the live host's URL (round 2: pantry derived its URL from SLOP_SERVER and logged "404 page not found"). SLOP_TOKEN_FILE.

Measurement changes (round 2 was rechecked with the new checkers for the comparison):
- The memory check measures the heap in use after a full GC instead of RSS (proved on pantry main and reference).
- The timing matcher reads "1,672 ms" as 1672.
- "Three executions of the suite" counts the median reports per test name, not 21 results.
- Every slop call of the OG is logged (cli.ndjson): exit status and error per invocation; metrics.cli and the summary's per-verb table come from it.
- Run cards show full transcripts and tokensRedacted. The judge's input is unchanged.
- Five repetitions per scenario (round 2: three).
