---
Title: Diary
Ticket: SLOP3-058
Status: active
Topics:
    - tap
    - slop
    - agents
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological diary of SLOP3-058: board contracts for Tap."
LastUpdated: 2026-12-19T13:40:00-05:00
WhatFor: "What was done, what failed, and why, in order"
WhenToUse: "Resuming or reviewing SLOP3-058"
---

# Diary

## Goal

Give every Tap board a contract: a hand-written explanation and declared event schemas in the board's JavaScript, published to the store, checked at build time and against the data, and served as one document to the CLI, HTTP, the page (with a Copy button) and the page agent. A coding agent pointed at a board should get everything it needs to instrument a service for it.

## Step 1: The ticket, reading the code, and the intern guide

The user asked whether a board could expose the schema it expects, and then whether hand-written schemas could be declared in a board's JavaScript, with a hand-written explanation of the board. I proposed a design in conversation. Then I created this ticket and read the parts of Tap the design touches. The guide (`design-doc/01-…`) records what exists, the design, and a seven-phase plan. Three things I found changed the design.

### Prompt Context
**User prompt (verbatim):** "can each board expose documentation on the schema it expects over HTTP? or jsverb? (and in the UI, with maybe a clipboard functionality), so that one can easily point a coding agent at the relevant board and they get all they need?" then "handwritten is good too though, as part of the schema. Maybe a board can register event schemas through JS? it's nice to have some higiher level handwritten explanation about the board itself too" then "Cerate a new docmgr ticket for tis, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable. Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) When done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the bsidian vault when done (go-go-parc vault). When done, run a review round and improve things if appropriate. Then update the report."
**Assistant interpretation:** A ticket and intern guide for board contracts (declared schemas and docs in board source, published to the store, checks, one contract on every surface). Then implement it on PR #72's branch with a diary, write the vault report, run a review round, improve, and update the report.
**Inferred user intent:** Point a coding agent at a board and have it instrument a service correctly, without a conversation about which events and fields the board needs.

### What I did
- Created SLOP3-058 with a design doc and this diary.
- Read, in `apps/tap/`:
  - `verbs/lib/dsl.js`: `tap` object, `dash`, node methods, `create`, `build`, the IR;
  - `verbs/lib/core.js`: expression nodes, `extend`, `row`, the query builder, `reads`, `inferFields`, `storeRows`;
  - `actor.js`: `types`, `typeDoc`, `describe`, `ingest`, `http`;
  - `verbs/board.js`: `scope`, `check`, `save`;
  - `verbs/index.js`: `types`, `fields`, `describe`, `endpoint`;
  - `js/app.js`: `boardHead`, `boardDocs`, `evalDocs`, `drawer`, `panes`;
  - `js/render.js` `md`;
  - `app.json` document rules.
- Read in slop:
  - `pkg/doc/topics/40-actors.md`: reactors, `setup`, HTTP routes;
  - `pkg/actor/manager.go`: a route's response fields `json | html | text | body | headers`; the request has `path, params, query, headers`;
  - `pkg/store/turn.go`: `Commit.changes[] = {kind, key, op}`.
- Checked slop.f's `tap` mount: `"routes":["POST /api/events","GET /api/head"]` with `apiToken` required.
- Wrote the guide:
  - the system's parts;
  - an inventory of what exists, with files;
  - the design: declarations, string docs, publishing by a reactor, field use, build checks, the contract object and markdown, the surfaces, ingest warnings;
  - phases with fixtures, tests, an API and file reference, risks.

### Why
- The design follows from what is already there. Boards are written from four places in two runtimes, while `types/` is writable only by the actor. So the actor publishes declarations from a document reactor, not from each writer.

### What worked
- Three findings shaped the design:
  - `tap.type(t).doc(d)` already exists (`dsl.js:309`), but writes to `env.typeDocs`, which nothing reads.
  - A string passed to `dash().doc()` or a panel's `.doc()` is silently dropped: `evalDocs` reads `x.summary`.
  - `board check` and `board save` never print the DSL's build warnings (`create().warnings`), so new build-time checks would be invisible from the CLI.

### What didn't work
- `mount ls -o json`, filtered by a field that does not exist at the top level, printed `[{}]`. The mount record is under `.mount`.

### What I learned
- Every field a query reads is a `path` node in its spec, and the node above it says how it is used. So a board's needs can be derived without running a query.

### What should be done in the future
- Phase 1.

## Step 2: Declarations, string docs, field use and build checks (phases 1 and 2)

Board source can now declare event types, and a board's IR carries its declarations. A string doc reaches the page instead of being dropped. Tap can read, from a query's spec alone, which fields a board reads and as what kind. `board check` and `board save` print build warnings, including two new ones: a field the type does not declare, and a use against the declared kind. Each phase began with fixtures that failed on the old code.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phases 1 and 2 of the guide.
**Inferred user intent:** The declarations must be usable and checked before anything is published or served.

### What I did
- Fixtures in `apps/tap/test/contract.test.js`, committed failing:
  - phase 1, commit `963f3fc0`: five tests failing with `.field is not a function`, a missing exception, and `events("[object Object]")`;
  - phase 2, commit `d963368c`: `C.fieldUse is not a function`, and `board check` output with no warning in it.
- `core.js`:
  - `KINDS`, `fieldSpec` and `typeSpec` validate declarations. Errors name the allowed properties and suggest the nearest one: `"units" is not a field property; did you mean "unit"?`.
  - `docOf` turns a string into `{summary, body}` at the first blank line, after dedenting template literals.
  - `events()` accepts a declaration object in place of a type name.
  - `fieldUse(spec)` walks where, groupBy, select, agg, bucket and order.
  - `kindsAgree`, and `nearField`.
- `dsl.js`:
  - `tap.type(name, spec)` returns a declaration API (`doc`, `field`, `fields`, `run`, `events`, `spec`) behind a Proxy that names its methods.
  - A per-scope registry records which board evaluation or lib declared each type, so a board's IR gets only its own declarations (`ir.types`).
  - `checkDeclared` runs in `build()`.
  - String docs go through `docOf` in `dash().doc` and in the node `docs+` op.
- `board.js`: `check` prints `⚠ …` lines before its output, and `save` answers `warnings`.
- Commits:
  - `953c3377`: phase 1;
  - `a574920c`: phase 2.

### Why
- A board evaluated in a scope that already evaluated other boards (the page, `status --all`) must not take their declarations. Each `evaluateBoard` therefore gets an id, and a cached lib re-marks its types for the evaluation that loads it again.
- A query that reads a type nobody declared, or a glob, gets no field checks: a field could belong to the undeclared type, and boards that declare nothing must not start warning.

### What worked
- The phase 2 fixture's board produced exactly:
  - `⚠ panel p95: e.data.lat_ms is not a declared field of pantry.request (declared: route, ms, status). Did you mean ms?`
  - `panel errors: status is declared string, but .gte(500) uses it as a number`.
- Full regression after each phase: node 57, then 60, then 61 tests passing; `TestTap*` and `./pkg/appverbs` ok.

### What didn't work
- `core.js` failed to load: `SyntaxError: Identifier 'OPNAME' has already been declared`. The inverse operator map already existed at line 486 for `exprSrc`; I removed my copy.
- `fieldUse` gave `k: { kinds: [] }` for `.in(['a','b'])`. The list holds literal nodes (`{k:'lit', v:'a'}`), not values. Fixed by reading `first.v`.
- `nearest('lat_ms', ['route','ms','status'])` returned null: the edit distance is 4, over the threshold of 2. Added `nearField`, which also matches across an underscore (`lat_ms` ends with `_ms`).

### What I learned
- The spec makes field use easy to read: `{k:'agg', fn:'p', a:{k:'path', path:['ms']}}`. The kind comes from the parent node, so a recursive walk passes down "the kind my parent implies".

### What warrants a second pair of eyes
- `fieldUse` gives `.min()`/`.max()` the number kind, but SQLite also compares strings. A board doing `max` over a declared string field will warn.

### What should be done in the future
- Phase 3.

### Code review instructions
- Start at `checkDeclared` in `apps/tap/verbs/lib/dsl.js`, then `fieldUse` in `core.js`.
- Validate with `node --test apps/tap/test/contract.test.js`.

## Step 3: The actor publishes declarations; the readers use them (phase 3)

Saving a board that declares a type now publishes the declaration to `types/TYPE.boards[board]`. `fields TYPE` answers before the type's first event. `status --all` says which board declares how many fields. A board that reads a type two boards declare differently is warned. Removing a declaration, or the board, removes exactly its entry. `setup` covers boards saved before the app version existed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase 3 of the guide.
**Inferred user intent:** A coding agent that never reads the board's source still sees the declarations.

### What I did
- Fixtures, commit `9d9fc09f`:
  - a node test for `C.typeDecl`;
  - Go subtests in `pkg/host/tap_contract_test.go`: publish on save, removal, conflict, and later the `setup` backfill.
  - Before the change, the node test failed with `C.typeDecl is not a function`, and the Go subtests failed with `timed out waiting for types/pantry.request.boards.pantry`.
- `actor.js`:
  - `require('./verbs/lib/dsl.js')`;
  - `boardScope()`, whose env comes from `db` docs, `boardDecls`, `publish` (no write when unchanged), and `publishBoard`, which catches a board that does not build;
  - a reactor `'doc:boards/*'`, and `setup`, which republishes every board;
  - `types()` adds declared kinds and units, and declared fields not yet seen.
- `core.js`: `typeDecl(record)`. `storeRows` reports declared field counts and conflicts.
- `index.js`:
  - `fields` falls back to the type's record;
  - `status --all` passes `typeDecl`s.
- `board.js`: `storeDecl(b)` feeds `env.typeDecl` for build checks.
- `dsl.js`: conflicts warn every board that reads the type.
- Commit `9609e8e6`.

### Why
- `types/` is `write: self`, and boards have four writers in two runtimes. Only the actor can publish declarations, and a reactor sees every writer's commits.

### What worked
- The actor loads `dsl.js` with `require`. My open question in the guide (whether its relative `require('./core.js')` resolves in goja) was answered by the first run.
- The `setup` test writes `boards/old` (declaring a type) and `boards/broken` (`ui.nothing()`) into a store before the app is pushed. After the push, `types/old.kind` has its `boards` map, and the version still activates.

### What didn't work
- The first conflict assertion failed. The conflict was in `types/`, but `board check pantry` printed only the `lat_ms` warning. `checkDeclared` prefers a board's own declarations and never looked at the store's record of a type the board also declares. Fixed with a separate pass that warns about the store's conflicts for every type a board reads.

### What I learned
- An admin can write `boards/*` into a store that has no app yet. That makes testing `setup` straightforward.

### What warrants a second pair of eyes
- `publish` reads the whole `types` collection on every board commit to find stale entries. That is fine at tens of types; at thousands it would need an index.
- `typeDecl` takes the run mode `required` if any board requires it.

### What should be done in the future
- Phase 4, the contract.

### Code review instructions
- `publish`/`publishBoard` and the `on`/`setup` additions in `apps/tap/actor.js`; `typeDecl` in `core.js`.
- Validate with `go test -tags sqlite_fts5 ./pkg/host -run TestTapContract`.

## Step 4: The contract on the CLI and over HTTP (phase 4), and a route that breaks mounts

`verbs/lib/contract.js` builds one object from a board's IR and the store's state, and renders it as markdown. The actor's `contract` action, the `board contract` verb and `GET /api/boards/:name/contract` all serve it. The phase also turned up a deployment hazard: slop refuses to run an actor that declares a route which no serving mount allows. So any mount whose API lists Tap's two older routes breaks once this version is pushed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase 4 of the guide.
**Inferred user intent:** One contract, the same on every surface.

### What I did
- Fixtures, commit `aa3f00cc`:
  - node: the contract of the pantry fixture board, with a describe note, observed events where `status` arrived as a string, and `proc.mem` never seen; its markdown; a board that declares nothing.
  - Go: `board contract` (markdown and `--json`); `GET` on a mount with an API policy (markdown, JSON, 401 without a token, 404 naming the boards).
- `contract.js`:
  - `contract(ir, state)`: per type, its fields with kind (declared, else implied by use, else seen), unit, doc, example, values, `used`, `seen`, and a status;
  - `alsoSeen`, per-type run mode, views, panels;
  - examples and push commands (`--set`, or `--data` when a value would not survive `--set`);
  - `markdown(c)`;
  - `endpointRows`, moved from the `endpoint` verb.
- `actor.js`: `boardContract` (it builds the saved board with its overrides; returns null for no board), `noBoard`, the `contract` action and the route. `board.js`: the `contract` verb (text; `--json`).
- Commit `86cbaf4d`.

### Why
- The actor computes the contract because it holds every input: the board, `types/`, the observed types and the handlers. Each surface adds only the endpoints it knows. The CLI uses the mounts from `b.show()`. The route has only `req.base`, because slop forwards just four headers by default, none of them `host`. The page has its own URL.

### What worked
- The node fixtures passed on the first run of `contract.js`.

### What didn't work
- `mount.set` refused my policy entry: `api: route "GET /api/boards/*/contract" is not METHOD /pattern`. Policy entries use the route pattern syntax, `:param`, with `*` only at the end. The entry is `GET /api/boards/:name/contract`.
- After the route was added, `TestTapRound1` broke: `the actor is broken: actor_error: route GET /api/boards/:name/contract is in no API allowlist of the mounts serving t1`. `pkg/actor/routes.go` `checkRoutePolicies` requires every declared route to be allowed by some serving mount; the SLOP3-056 guide records the same rule.
  - Fixes: round 1's test mount lists three routes; `slop help tap`'s mount command lists three and says to add the route with `slop mount set` before pushing an upgrade; the `endpoint` verb lists the route; its "not mounted" hint builds the route list from `ROUTES`. That hint had printed `\"` inside the JSON until I dropped a `.replace`.
  - The old note that allowing one Tap route but not the other leaves the actor broken now reads: slop runs an actor only when its mounts allow all its routes.
- I wrote the `--json` fixture as if the verb returned rows. It is a text verb, so `--json` prints JSON text; the fixture now parses it.
- My first version of `endpointRows` contained the "no POST mount" block twice, an artifact of splicing the code. I removed one.

### What I learned
- A new actor route is a breaking change for every mount with an API policy. On slop.f only the `tap` store runs Tap, behind a policy with the two old routes. Pushing this version there needs `slop mount set` first.

### What warrants a second pair of eyes
- The route's endpoint line says `allowed: yes` for `POST /api/events` without knowing the mount's policy. It names `slop tap <store> endpoint` for the truth.

### What should be done in the future
- Phase 5.

### Code review instructions
- `apps/tap/verbs/lib/contract.js` from the top; `boardContract` and the route in `apps/tap/actor.js`.
- `go test -tags sqlite_fts5 ./pkg/host -run TestTap`.

## Step 5: For agents in the page, with Copy (phase 5)

The board header has a **⧉ For agents** button. Its pane shows the contract as tables with status pills, and copies the markdown, the CLI command or the URL. The page agent has `ws.contract`. A Chromium check on a local server found two bugs: the URL pointed at the sandbox frame, and the clipboard could not be read back from the frame.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase 5 of the guide.
**Inferred user intent:** A person can hand a board to a coding agent with one click.

### What I did
- `app.js`:
  - the button and drawer tab;
  - `panes.contract`, with a table per type, examples, views, warnings and the markdown in a `details`;
  - `copyText`: `navigator.clipboard`, else `execCommand`;
  - `contractOf`; `mountBase` from `slop.pageUrl()`.
- `agent.js`: `ws.contract`; `ws.types` shows declared kinds and units and "not seen"; a prompt line. `index.html` loads `contract.js`, and `style.css` gains a few rules.
- Ticket scripts:
  - `01-seed.sh` pushes the worktree's Tap to the local `tap` store, makes `ctrc` (`--app tap`), saves `pantry-board.js`, adds a describe note, and pushes six events with `status=ok`;
  - `02-browser.mjs` opens the board and the pane, takes screenshots, copies, reads the clipboard, compares with the CLI, and calls `ws.contract` through `run_js`.
- Screenshots: `screenshots/01-board.png`, `02-for-agents.png`, `03-for-agents-bottom.png`.
- Commit `867497a2`.

### Why
- The page runs framed on a sandbox origin, so it cannot know its mount URL from `location`. `slop.pageUrl()` (`slop help capability-slop`) is the address the visitor opened.

### What worked
- Final run: `status pills: ["ok","ok","kind differs","not seen","not seen"]`, `copied the contract (62 lines)`, and `same as the CLI, but for the HTTP line and ages: true`.
  - The command copied was `slop tap ctrc board contract pantry`; the URL was `http://apps.localhost:18371/ctrc/api/boards/pantry/contract`.
  - `ws.contract` returned the same statuses. There were no page errors.
- The board shows the problem the contract describes: ERRORS reads 6 of 6 because `status` arrived as `"ok"`, and SQLite orders every text above every number, so `"ok" >= 500` holds.

### What didn't work
- Seeding:
  - `slop tap ctr …` answered `invalid_argument: ctr runs ctr, not tap (alias tap)`. `slop tap` runs on stores that run the `tap` store's app; a store needs `store new NAME --app tap`.
  - `policy set ctrc …` answered `ctrc runs the app tap; policy belongs to the app`.
  - The stores `ctr` and `ctrb` from those attempts remain on the local test server.
- Reading the clipboard from the app frame: `NotAllowedError: … The Clipboard API has been blocked because of a permissions policy`. slop's frame allows `clipboard-write`, not `clipboard-read`. The copy itself worked; the script now reads the clipboard from the top page.
- Copy URL first gave `http://sa7848…sbx.localhost:18371/v/26/api/boards/pantry/contract`, the sandbox frame's address. Fixed with `slop.pageUrl()`. When that is empty (an older server), the button is hidden and no endpoint is claimed.
- The example JSON came back as `{"data":…,"run":…,"type":…}` because the actor's answer passes through Go with sorted keys. `exampleLine` rebuilds the order: type, run, data in the table's order.

### What I learned
- An app on slop can write to the clipboard but not read it. Tests of Copy must read from the shell's page.

### What should be done in the future
- Phases 6 and 7.

### Code review instructions
- `panes.contract`, `copyText` and `mountBase` in `apps/tap/js/app.js`.
- Run `scripts/01-seed.sh` and then `scripts/02-browser.mjs` (needs `PW_DIR`, `SLOP_BIN`, `TAP_TEST`).

## Step 6: Warnings at ingest, docs, the og-work example (phases 6 and 7)

Events that do not match their type's declaration are stored, and the answer says what did not match. The docs, the in-app API reference, the page agent's prompt and the `og-work` example now cover declarations and contracts. The branch is pushed and PR #72's description has a SLOP3-058 section.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phases 6 and 7 of the guide.
**Inferred user intent:** The agent finds out it sends the wrong thing when it sends it, and can learn the feature from the docs.

### What I did
- Fixture, commit `24af2dbd` (failing before the change): a board declares `job.done` with `run: 'required'`, values, and a required `id`. A wrong push, a matching push, and a batch of two mismatches.
- `actor.js`: `eventKind`, `atPath`, `mismatches`; `ingest` reads each type's declaration once per call. `index.js`: `batch` sums the warnings over its calls.
- Commit `88345173`.
- Docs:
  - a "Board contracts" section in `pkg/doc/applications/04-tap.md`;
  - `tap.type` and `ws.contract` in `help.js`, and markdown in `dash`'s `.doc`;
  - a prompt line asking the page agent to document and declare boards that others will feed;
  - `og-work` declares `og.build`, `og.test`, `og.patch` and `og.note`, matching the demo data, and gets a string doc.
- `gofmt` on the test file. Commit `38c76496`; branch pushed; PR #72's description updated through `gh api -X PATCH`.

### Why
- Warnings at ingest give feedback at the moment an agent instruments a program. Without them the agent finds out only when someone opens the board.

### What worked
- Full checks:
  - `node --test apps/tap/test/*.test.js`: 64 pass;
  - `go test -tags sqlite_fts5 ./pkg/host` passes (all host tests, 87 s), as do `./pkg/appverbs` and `./pkg/doc/...`;
  - `og-work` builds with no warnings.

### What didn't work
- The first ingest messages contained the value (`got string "1"`), so a batch of two gave two messages instead of one with `(2 events)`. Now there is one message per mismatch, with the first value as its example.
- The fixture expected plain quotes; `asJSON` escapes them as `\"`. I switched to raw strings.
- `og-work`'s source is a template literal inside `catalog.js`:
  - its new `.doc` template had to be escaped (`` \` ``);
  - a `\'` in a declaration became a bare `'` and broke the board source (`SyntaxError: Unexpected identifier 's'`). I reworded to avoid apostrophes.
- `golangci-lint run ./pkg/host/...` reports one `nonamedreturns` issue in `one_principal_e_test.go:214`, a file this ticket did not touch.

### What I learned
- Messages keyed by the mismatch, not the value, aggregate well across a batch.

### What warrants a second pair of eyes
- Ingest warnings check only fields a board declared. `describe`'s notes carry no kind and are not checked.

### What should be done in the future
- The vault report, then the review round. Pushing to slop.f needs the mount's route list updated first (Step 4). This ticket did not ask for publishing.

### Code review instructions
- `mismatches` and `ingest` in `apps/tap/actor.js`; the Board contracts section of `slop help tap`.

## Step 7: The review round's setup: a scenario that fills a board, with and without its contract

The review round asks whether a contract helps a coding agent fill a board. I added two persona-run scenarios to the harness. In both, the person has already made a board, `pantry-load`, and asks the OG (pi + deepseek in a box) to make pantry fill it without changing it. In `fill-board`, the board declares its types and has docs, and the person names `board contract`. In `fill-board-control`, the board runs the same queries with no declarations or docs, and the person names nothing. The checker passed pantry's reference instrumentation 6/6 and failed a plausible wrong one 4/6. Then round `r4` started: each scenario twice, four runs at once, each judged by astra.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("When done, run a review round and improve things if appropriate. Then update the report.")
**Assistant interpretation:** A bounded persona round on the new feature, with a control, judged as in rounds 1–3, plus an independent code review by a subagent.
**Inferred user intent:** Evidence that the feature works for the agent it was built for, and fixes for what the round shows.

### What I did
- Persona server (local, port 18391):
  - 64 mounts had API policies, all `["POST /api/events","GET /api/head"]`. I added `GET /api/boards/:name/contract` to each with `mount set`, keeping their other policy fields, before pushing the new Tap; the list from before is saved in the scratchpad.
  - Pushed `apps/tap` to the `tap` store (rev 49, `broken: ""`); an old run store (`probe-og`) also reports `broken: ""`.
- `../bin/slop` rebuilt from the worktree, so the box's `slop help tap` has the new section; the round 3 binary is kept as `slop.r3-bak`.
- Harness, commit `139452a` (local repository):
  - `run.mjs`: each run's mount allows the contract route. A card's `board` is saved before the run through the `boardSave` action, and the run waits until `types/` shows the board's declarations.
  - `boards/pantry-load.js` declares `http.request` (method, route, status, ms, queries) and `proc.mem` (rss_mb, heap_mb), the types pantry's reference instrumentation sends, with `run: 'required'` and docs. `boards/pantry-load-bare.js` has the same queries, without declarations or docs.
  - `scenarios/fill-board.json` and `fill-board-control.json` differ in the board and the opening; only the treatment names `board contract`.
  - `checks/fill-board.mjs` checks that the board is unchanged; every panel is drawn with data; every field the board reads has the contract status `ok`; the events streamed; they belong to a run; and numbers come from Tap.
  - Reference and negative scripts for both scenarios.
- Proof runs `ref4` and `neg4` (no judge), then `node recheck.mjs` after the checker fix. Round: `./round.sh r4 2 4 -- fill-board fill-board-control`.
- A subagent reviews the code diff `811a337b..38c76496` in parallel, with its own diary in `reference/02-code-review-diary.md`.

### Why
- The control keeps the queries and changes only what the feature adds: declarations, docs, and the pointer to the contract. Two variables move together (the board's declarations, and the person naming the command), so the round can show whether the whole feature helps, not which half does.
- The checker uses the contract's field statuses because a board can look filled and be wrong (see below).

### What worked
- Reference, after the checker fix: 6/6, with `4/4 panels with data (routes:data, errors:data, p95:data, memory:data)`. In its table, /items p95 is 262 ms with 101 queries per request.
- Negative: 4/6, failing on `http.request.route: not seen; http.request.status: kind differs (seen string); http.request.ms: not seen` and `1387 events, 1387 without a run`.

### What didn't work
- On the first proof run the reference scored 5/6: `every panel of pantry-load shows data | 2/4 panels with data`. The screenshot showed all four panels drawn. The shared `renderedBoards` counts a panel with a stat value or table rows, and a chart has neither. `fill-board.mjs` now counts a drawn chart (no empty marker, no error) itself. I left `renderedBoards` unchanged, because the other scenarios' checks use it.
- I wrote a wait loop for the pre-saved board as `… || true`, which always breaks at once. It now waits for `types/` docs to name the board.

### What I learned
- The negative drew data in all four panels with no route and no `ms` in any event. Its table shows a row for a missing route, and its stat shows a count. "Every panel has data" is a weak check, and the contract's statuses are the strong one.
- Every new actor route also means updating the API policy of every mount that serves the app. Here that was 64 mounts on the persona server.

### What should be done in the future
- Read round r4's results and the code review; fix what they show; update the vault report.

## Step 8: Round 4's results, the code review, and the fixes (a security hole among them)

Round 4 passed in all four runs, and its control did not measure what I meant it to. The code review found a security hole that my guide had argued away: the actor evaluated board source as the store, and board source is written at interact. The fix moves all board evaluation to the writers. Each writer saves the board's **facts**, plain JSON, and the actor only validates and processes them. The review's correctness findings and three suggestions from round 4 are fixed in the same commit. Before that, the user merged other PRs into main, and I merged main into PR #72.

### Prompt Context
**User prompt (verbatim):** see Step 1. Also, mid-turn: "btw i merged main PRs except yours"
**Assistant interpretation:** Improve what the review round shows. Keep PR #72 mergeable with the new main.
**Inferred user intent:** A feature that is safe and correct, and a PR that can be merged.

### What I did
- **Round 4** (`./round.sh r4 2 4 -- fill-board fill-board-control`): all four runs passed every check (6/6) and the judge scored the goal 5. Summaries are in `reference/round-4/`.
  - Treatment: 22 and 46 Tap calls, no failures.
  - Control: 46 and 36+ calls, more exploration (`board show`, `inspect`, recipes, examples), and one known failure (`api show --json`).
  - Both control OGs found `board contract` by themselves (calls 4 and 8), through `slop help tap` and `board --help`. They got the derived contract, without declarations. The control therefore compared "declared plus pointed at" with "derived and found", not with "no contract".
  - In treatment r4b, `fields http.request` before any event answered; in round 3 that call failed 7 of 14 times.
- **Code review** by a subagent, with its own diary in `reference/02-code-review-diary.md`. Its findings, most severe first:
  - the actor runs board source as the store;
  - the new route breaks mounts with old allowlists;
  - `describe` drops `boards`;
  - nested fields "not seen"; false warnings under an object field; min/max typed as numbers; a contradiction for kinds only seen;
  - setup cost growing as boards × types, and ingest cost per field;
  - JSON-looking strings sent through `--set`, and batch grouping.
- **Verified the hole myself.** `handlerInstall` requires admin; `boards/`, `lib/` and `fragments/` are `write: interact`. A new host subtest, "board source written at interact does not run in the actor", saves a board whose source is `sql.run('DELETE FROM events'); use('db').doc('handlers/evil').set(…)`.
  - On `38c76496`, run in a throwaway detached worktree, it fails: `events after the evil board: [{"events":1,…`.
  - On the fix it passes.
- **Merged** `origin/main` into the branch: 54 commits, including PRs #71 and #74, with no conflicts (`7764a163`). The build and the Tap tests passed; pushed.
- **Fix, commit `9dac796c`:**
  - `contract.js`: `facts(ir, warnings)`, `cleanFacts(f)`, `declsOf(f)`; `contract(facts | ir, state)`.
  - Writers save facts: `board save`/`set`, `examples install`, the page (editor, overrides, new board, examples) and the page agent (`writeBoard`). `boardSave` takes facts from its caller.
  - `actor.js` no longer requires `dsl.js`. `publish` works from facts, and `setup` reads `types/` once. `boardContract` takes given facts, else the stored ones, else answers 409. `pathsSeen` samples dotted paths. `describe` keeps the record. One checker is built per type per call, and a run nobody started gets a warning.
  - `core.js`: min/max imply no kind. `dsl.js`: no kind check under a declared object or any.
  - `contract.js` also lists the store's other types, puts the board's own words first, and words a mismatch from use as "uses it as".
- Docs, commit `7c2ad58c`: `slop help tap` explains facts, and that board source runs in the page or verbs of whoever opens or checks a board.
- The guide's section 4.4 and its risks section are corrected, with a pointer to this step.
- The browser check passes again on the local server, and adds a page write: `override: ok`, `facts after a page write: yes, pantry.request (declared), proc.mem (declared)`.
- Harness, commit `26d6a49`: the card's board is saved with `slop on STORE board save`, so facts are computed, and without its leading comments.
  - Proved again: `ref5` 6/6, `neg5` 4/6, `board pantry-load saved, its types published`.
  - Then round `r5`, one run of each scenario.

### Why
- No sandbox inside the actor's runtime can hold code that reaches globals: `Function('return sql')()` escapes any shadowing. The writers already evaluate the board with their own rights, so they are the right place to compute what the actor needs.
- Facts written by a malicious user can only make a contract say false things. That user could already do so by editing the board's docs.

### What worked
- `node --test apps/tap/test/*.test.js`: 67 pass. New tests cover a facts round trip through JSON and `cleanFacts`, garbage facts, and every review finding.
- `go test -tags sqlite_fts5 ./pkg/host -run TestTap`, `./pkg/appverbs` and `./pkg/doc` pass.

### What didn't work
- My first browser rerun hung. The page agent was in Ask mode, so `b.set` waited for a person's approval. I stopped the script by its PID, and the script now sets `ag.mode = 'auto'` and runs under `timeout 240`.
- The new unknown-run warning fired on an existing fixture's "matching" push (`run r1` was never started). The fixture now starts `r1`.

### What I learned
- The trust boundary of a slop app is per runtime, not per file. The same DSL is safe in the page (the viewer's rights) and in a verb (the caller's rights), and unsafe in the actor (the store's rights).
- A control arm must not have access to the treatment. In round 4 the documentation led both arms to the same command.

### What warrants a second pair of eyes
- The new route still breaks mounts whose policy lists only the two older routes. That is slop's rule, and I kept the route because the user asked for HTTP. Dropping it, or making slop skip unlisted routes instead of breaking the actor, is the user's decision.
- Boards saved before this version have no facts until they are saved again. On slop.f no board declares types, so nothing is lost there.

### What should be done in the future
- Read round r5; update the vault report.

### Code review instructions
- Start at `facts`/`cleanFacts` in `apps/tap/verbs/lib/contract.js`, then `publishBoard` and `boardContract` in `apps/tap/actor.js`. Check that `grep -n "evaluateBoard\|dsl.js" apps/tap/actor.js` finds nothing.
- `go test -tags sqlite_fts5 ./pkg/host -run 'TestTapContract/board_source'`.

## Step 9: Round 5 after the fixes, the report updated

One run per arm on the fixed design confirmed it end to end. The declared arm read the contract first, made 24 slop calls with none failing, and passed 6/6. The control passed 5/6; its load ran 20 seconds, too short for the streaming check. The vault report now has a review-round section, and its sections on publishing and the contract are corrected.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("Then update the report.")
**Assistant interpretation:** Close the review round and update the vault report with it.
**Inferred user intent:** The report should describe what shipped and how the review changed it.

### What I did
- Round `r5` (`./round.sh r5 1 2 -- fill-board fill-board-control`):
  - r5a/fill-board: 6/6, goal 5, 24 slop calls, 0 failed, `board contract` at call 1.
  - r5a/fill-board-control: 5/6, goal 4, 35 calls, 0 failed, `board contract` at call 6. Failed check: `{"windows":5,"seconds":20,"n":1189}`.
  - Summary in `reference/round-5/`.
- From the r5 judge: a short "filling a board someone else made" workflow in `slop help tap`, commit `9df230b0`.
- The vault report gets section 11 (the review round: the persona round with its table, the code review's findings, the security hole explained, round 5). Section 5 now describes facts, and sections 7 and 10 are corrected. Vault commit `5cef002`.

### What didn't work
- **Correction to Step 8.** I wrote "Control: 46 and 36+ calls"; the second number came from a listing I cut at 160 lines. From `cli.ndjson`, the exact slop call counts are:
  - treatment: 22, 46 and (r5) 24;
  - control: 47, 63 and (r5) 35;
  - failed calls: treatment 0, 0, 0; control 1, 1, 0.
  The report uses these.

### What I learned
- Three runs per arm show a direction (fewer calls, no failures with declarations), not a measurement. This board's field names were guessable from its queries.

### What should be done in the future
- Decide on the HTTP route and old allowlists (drop it, or have slop skip unlisted routes).
- Publish to slop.f after adding the route to its `tap` mount, if wanted.
- A verb that refreshes every board's facts.

## Step 10: The HTTP route removed, and Tap published to slop.f

The user asked for the simplest way to deal with the contract route breaking older mounts, with no backward compatibility needed. My recommendation was to drop the route: no agent in six runs used it, the CLI, the page's Copy and `ws.contract` cover the use, and with no new route slop.f takes a plain push. The user said to do it. The route is gone from Tap, its docs and tests, the harness, and the persona server's mounts, and Tap rev 56 runs on slop.f.

### Prompt Context
**User prompt (verbatim):** "what's the best way to address the last if we care about simplicity, don't need backwards compatibility, etc..." then "ok do it"
**Assistant interpretation:** Remove `GET /api/boards/:name/contract` everywhere, then push Tap to slop.f.
**Inferred user intent:** Less code and no upgrade step, rather than a feature nobody used.

### What I did
- Tap, commit `6667966b`. Removed:
  - the route with its 404/409 branches, and its `ROUTES` entry with the endpoint note;
  - the Copy URL button, and the route's mentions in `board contract`'s doc;
  - the upgrade paragraphs in `slop help tap`, whose mount command lists two routes again;
  - the HTTP subtest; round 1's test mount lists two routes again.
  - The contract action still falls back to the stored facts when a caller passes none (the harness checker does that).
- Harness, commit `156b778`: two routes per run mount.
- Persona server:
  - Tap pushed (rev 53).
  - 74 mounts reverted to `["POST /api/events","GET /api/head"]`: the original 64 plus 10 that rounds 4–5 created. The list before the revert is saved in the scratchpad.
  - A reference run (`ref6`) passed 6/6, using the stored facts.
- slop.f: `slop push apps/tap --store tap` gave rev 56, `broken: ""`.
  - `board ls` lists 17 boards.
  - `board contract og-work` answers. That copy of `og-work` was installed before declarations, so it shows "described, not declared" and derived kinds; the endpoint line is `POST https://apps.slop.f.scapegoat.dev/tap/api/events`.
- Browser script: the Copy URL step is removed.
- The guide notes the removal in 4.8; its summary, phase table and risks are updated.
- The vault report's section 8 is rewritten as the decision, and its summary, surfaces table, open questions and review table are updated. Vault commit `8d95361`.

### What didn't work
- My first edit of the host test cut from the HTTP subtest to the next comment. That also deleted the ingest-warnings subtest between them, so "describe keeps the boards' declarations" failed with a record that had never been published. I found it by logging `typeDoc("job.done")` at the start of each later subtest (`map[]` from the first one on), and restored the subtest from `HEAD`.
- The installed CLI (`~/.local/bin/slop`) cannot load Tap's verbs: `unsupported field type "stdin"`. The worktree's build works against slop.f with the same credentials.

### What I learned
- A route an app does not need costs every mount an allowlist edit. The simplest API is the one with no new route.

### What should be done in the future
- On slop.f, `examples install og-work` would give its og-work board the declared version (it replaces that board). Not done: not asked.
- `~/.local/bin/slop` is older than the server's app-verb features; updating it is a separate step.

## Step 11: slop.f on the branch's binary, from ~/.local/bin/slop; og-work declared

The user asked to update `~/.local/bin/slop`, to run the slop.f service from that binary, and to update og-work. Both are done. The CLI and the server are now one binary, built from the PR branch at `6667966b`, and slop.f's og-work declares its four event types.

### Prompt Context
**User prompt (verbatim):** "update ~/.local/bin/slop, and use that binary for the systemd service too. also update og-work"
**Assistant interpretation:** Build the branch's slop, install it as the CLI, point `slop-f.service` at it, restart safely, and reinstall the og-work example on slop.f.
**Inferred user intent:** One current slop everywhere on this machine, and slop.f showing the feature.

### What I did
- Built `go build -tags sqlite_fts5 ./cmd/slop` at `6667966b`, which includes main's merged PRs.
- Smoke test: the new binary served a copy of `~/.local/share/slop-f` (613M) with the real config on `127.0.0.1:18397`. It ran with no error lines, and the control and apps hosts answered 200. I stopped it by its PID and removed the copy.
- CLI: `~/.local/bin/slop` backed up as `slop.bak-2026-12-08` and replaced (`cmp` equal).
- Unit: `~/.config/systemd/user/slop-f.service` backed up as `.bak-2026-12-19`; `ExecStart` now `%h/.local/bin/slop serve …`.
- Swap:
  - stopped at 15:42:08 (graceful, 11 s);
  - data backed up to `~/.local/share/slop-f.bak-2026-12-19-pm` (611M);
  - `daemon-reload`; both units started at 15:42:20; both active.
- Verified:
  - the journal since the start has 0 error lines;
  - `https://slop.f.scapegoat.dev/` and `https://apps.slop.f.scapegoat.dev/tap/` answer 200;
  - all 11 stores report `broken: ""`;
  - the new CLI loads Tap's verbs: 17 boards.
- og-work: it had 0 overrides, so `slop on tap examples install og-work` loses nothing. Result: handler `test-suites` unchanged, board saved with facts.
  - Its contract shows og.build, og.patch, og.note and og.test as declared, with 0 warnings against slop.f's existing events.
  - `fields og.patch` shows declared kinds.
- Memory note updated: the server now runs the CLI binary, so replacing the CLI changes the server at its next restart.

### What didn't work
- Nothing failed. The stop marked `slop-f-proxy` as failed until it was started again together with the server, as the memory note expects.
