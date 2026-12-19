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
