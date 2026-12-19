---
Title: "Code review diary"
Ticket: SLOP3-058
DocType: reference
Topics: [tap, slop]
Summary: "Correctness review of the SLOP3-058 board-contracts change (git diff 811a337b..38c76496 in the slop3-052 worktree): what was read, what was run, and each finding with its reproduction."
---

# Code review diary

## Goal

Review the SLOP3-058 change (Tap board contracts: `tap.type` declarations, field use and build checks,
publishing declared types to the store's `types/`, the board contract over CLI/HTTP/page, ingest
warnings) for correctness bugs a user would hit, verify each finding with a concrete run, and
report them most severe first. No code is edited.

## Step 1: Read the diff

I started from the commit list and the diff of `core.js` and `dsl.js`, which hold the declaration
registry, `fieldUse`, `typeDecl` and the build checks every other surface reads.

### What I did

- `git log --oneline 811a337b..38c76496` (12 commits, phases 1-7) and `git diff --stat` (16 files, +1464/-65).
- `git diff 811a337b..38c76496 -- apps/tap/verbs/lib/core.js apps/tap/verbs/lib/dsl.js`.
- Read the rest of the diff: `actor.js`, `contract.js` (whole file), `board.js`, `index.js`,
  `catalog.js`, `help.js`, `js/app.js`, `js/agent.js`, the tests, and the design doc's sections
  4.4 to 4.7.
- `node --test apps/tap/test/*.test.js`: 64 pass, 0 fail.

### What I learned

- `types/TYPE` now holds two writers' data: describe's `{summary, fields}` and the actor's
  `boards: {board: declaration}`. Every consumer (ingest warnings, `fields`, `status --all`,
  build checks through `env.typeDecl`, the contract) reads `boards` through `C.typeDecl`.
- The actor's routes are checked against every serving mount's API allowlist at load
  (`pkg/actor/routes.go` `checkRoutePolicies`): a route outside all allowlists breaks the actor.
- `inferFields` (what was seen) is top-level only; `fieldUse` (what the board reads) and
  declarations use dotted paths.

## Step 2: A harness for the real actor.js

To check publishing, describe, ingest and the HTTP route without a server, I loaded the real
`apps/tap/actor.js` in node with `use()`/`defineActor` globals, an in-memory document mock and
`node:sqlite` running the app's own `sql/*.sql` migrations.

### What I did

- Wrote `/tmp/claude-1000/s/285564050643/scratchpad/harness.js` (helpers: `saveBoard` sets the
  doc and fires the `doc:boards/*` reactor with `{kind:'doc', key, op}` as `pkg/store/docs.go`
  records it; `action`, `http`, `type`).
- Confirmed the change shape against Go: `pkg/store/docs.go:108` records
  `Change{Kind: "doc", Key: path, Op: "delete"}`.

### What worked

- `saveBoard('pantry', …)` published `types/pantry.request.boards.pantry` and a mismatched push
  answered `["pantry.request: ms is declared number, got string, e.g. \"fast\""]`, matching the
  Go test's expectations, so the harness is faithful enough for the checks below.

## Step 3: describe wipes every board's published declaration (CONFIRMED)

The actor's `describe` action (unchanged by the diff) rewrites `types/TYPE` as
`{type, summary, fields, by, at}`. The diff stores the boards' declarations in the same
document, so a describe now drops them.

### What I did

- `node /tmp/claude-1000/s/285564050643/scratchpad/t3.js`: save a board declaring
  `pantry.request {ms: number, status: int}`, push `{ms: 'fast'}`, then
  `describe {type: 'pantry.request', fields: {ms: 'time in the handler'}}`, then push again.

### What didn't work

- Output:
  - after save: `{"type":"pantry.request",…,"boards":{"pantry":{…"fields":{"ms":{"type":"number"},"status":{"type":"int"}}…}}}`
  - push before describe: one warning
  - after describe: `{"type":"pantry.request","summary":"","fields":{"ms":"time in the handler"},"by":"u1","at":…}` (no `boards`)
  - push after describe: `warnings` undefined
- The declarations stay gone until the board is written again (reactor) or a new app version
  runs `setup`. Meanwhile ingest warnings, declared kinds in `fields`/`types`, store-side
  build checks, conflicts and other boards' declarations in contracts all disappear.

## Step 4: an old mount allowlist breaks the whole actor (CONFIRMED)

The diff adds `GET /api/boards/:name/contract` to the actor and edits
`pkg/host/tap_round1_test.go` to add it to that test's allowlist. I ran the old test file
through a `go test -overlay` (no file in the worktree changed).

### What I did

- `git show 811a337b:pkg/host/tap_round1_test.go > …/scratchpad/tap_round1_old_test.go`
- `go test -tags sqlite_fts5 -overlay …/scratchpad/overlay.json ./pkg/host -run 'TestTapRound1$'`

### What didn't work

- `--- FAIL: TestTapRound1` with every actor call answering
  `500 … actor_error: the actor is broken: actor_error: route GET /api/boards/:name/contract is in no API allowlist of the mounts serving t1`.
- That allowlist, `["POST /api/events","GET /api/head"]`, is what the pre-change `04-tap.md`
  and the pre-change `endpoint` verb told admins to set. The new `04-tap.md` documents
  "add the route first, then push", but a plain `slop push apps/tap` on an existing store
  stops ingest (push, batch, POST /api/events) and the page.

## Step 5: board source now runs inside the actor, as the store (CONFIRMED)

The design says evaluating board source in the actor "adds no new trust level". The actor is
loaded as a classic script (`pkg/actor/actor.go:495`, `RunScript(entry, src)`), so its top-level
`const sql = use('sql'), db = use('db')` are global bindings, and `use` is a global
(`actor.go:466`). `dsl.js` evaluates source with `new Function`, which resolves free names in
the global scope. `boards/`, `lib/` and `fragments/` are writable at `interact` (`app.json`);
`handlers/` and `types/` need `self`, and `handlerInstall` needs `admin`.

### What I did

- goja check (same goja version as `go.mod`, scratch module
  `/tmp/claude-1000/s/285564050643/scratchpad/gojabench/escal`): load `actor.js` with
  `RunScript`, save a board whose source is
  `sql.run('DELETE FROM events'); use('db').doc('handlers/evil').set(…)` + a dash, fire the
  reactor. Output: `sql calls: ["DELETE FROM events"]; handlers/evil written: true`.
- Real server, via a scratch test added with `go test -overlay` (nothing in the worktree changed):
  `/tmp/claude-1000/s/285564050643/scratchpad/zz_review_escalation_test.go`,
  `go test -tags sqlite_fts5 -overlay …/overlay2.json ./pkg/host -run 'TestReviewBoardSourceRunsAsStore$' -v`.

### What didn't work

- `og` (interact) writing `handlers/direct` with `docs.set`: `403 permission_denied … write needs self`.
- `og` writing `boards/x` with the source above: `200`; then `types after: []` (the event log
  was deleted) and `handlers/evil: 200 … by:store:r1` (a self-only document written as the store).
- The same path gives an interact user a way to brick the actor: an endless loop in board
  source times out the reactor turn, which shares its turn with the `table:events` reactor
  (`pkg/actor/manager.go` `react` loops over every `on` key in one turn), rolls back without
  moving cursors and is retried on the next commit; three timeouts in a minute break the actor.
  (Reasoned from the code; not run.)

## Step 6: setup and ingest cost in goja (measured)

`setup` runs under the 5 s turn limit and a timeout cannot be caught by the per-board
`try/catch`, so a slow setup rejects the app version.

### What I did

- `/tmp/claude-1000/s/285564050643/scratchpad/gojabench` (`go run . APP REPS NTYPES [script]`
  with `GOTOOLCHAIN=go1.26.11 GOFLAGS=-mod=mod GOPROXY=off`), in-memory documents, catalog boards
  repeated REPS times, NTYPES extra `types/` docs.

### What worked / didn't work

- setup: 17 boards 130 ms; 51 boards 301 ms; 170 boards 1335 ms; 510 boards 5125 ms;
  51 boards + 500 types 712 ms; 102 boards + 1000 types 3084 ms; 204 boards + 2000 types 9744 ms.
  The `types` collection is re-read for every board in `publish`, so the cost is boards x types.
- ingest of 5000 events (sql mocked, so JS only): no declaration 33 ms; 10 declared fields
  303 ms (452 ms when every field mismatches); 50 declared fields 1299 ms (2039 ms). About 5 us
  per declared field per event, on top of the real inserts, in a 5 s turn.

## Step 7: field use, build checks and contract statuses (CONFIRMED)

### What I did

- `t1.js`: a dotted declared field `'mm.zone'` with events `{mm: {zone: 'Normal'}}`.
  Contract: `["mm.zone","string","not seen",null]`, `alsoSeen ['mm']`, markdown
  `⚠ mm.zone: not in the recent events (read by n)` and `Also in the events, not read by this board: mm.`
  (`inferFields` is top-level only). `t6.js` (every catalog board against every demo scenario)
  found the same for `e.data.stack[0]` (`stack.0 … not seen`) on board oops.
- `t2.js`: `mm: ['object', …]` and a query reading `e.data.mm.zone.eq('Normal')` /
  `e.data.mm.order.max()`: build warnings
  `panel n: mm.zone is declared object, but .eq('Normal') uses it as a string` and
  `panel o: mm.order is declared object, but .max() uses it as a number`; contract marks both
  `not declared`. `checkDeclared` accepts the object parent and then checks the use kind
  against `object`.
- `t5.js`: `commit: 'string'` read with `.max()` / `.min()`: build warning
  `commit is declared string, but .max() uses it as a number`; undeclared, the contract gives
  `["commit","number","use","kind differs"]`, markdown
  `⚠ commit: kind differs: declared number, events carry string (e.g. "68e5503")` (nothing
  declared it) and the push example `--set commit=<commit>` drops the seen value.
- `t8.js`: undeclared field shown in a table, events `{err: null}` and `{err: 'timeout'}`:
  `["err","mixed","seen","mixed","kind differs"]`, markdown
  `⚠ err: kind differs: declared mixed, events carry mixed`.

## Step 8: smaller things (CONFIRMED unless noted)

### What I did

- `t9.js`: `pushCommand` sends a string value that looks like JSON through `--set`
  (`--set 'payload={"a":1}'`, `--set 'tags=[1,2]'`); the push verb's `value()` parses those
  into an object and an array. Quoting itself is right: `cmd.sh` with a `slop()` that prints its
  argv round-tripped `it's $HOME \`echo sub\` ; echo injected`, `/a b/c` and `a|b` intact.
  Placeholders `<route>`/`<run>` are deliberately unquoted (a template); pasted verbatim, bash
  reads them as redirections.
- `t7.js`: the batch verb sums per-call warnings by text including the `e.g.` example, so the
  same mismatch over three 1000-event chunks prints three lines of `(1000 events)` with
  different examples.
- Page pane: every board-controlled string goes through `text:` or `R.md`, which escapes
  `& < > "` first (`render.js:72`, `:576`); no HTML injection found.
- HTTP route: a bad or unknown name answers 404 with the board list; `req.base` is a path
  (`/tap`), so the endpoint in the served markdown has no host, which the text says.

### What I learned

- Nothing in the page passes `typeDecl` to the DSL env, so the page's build warnings only use a
  board's own declarations (the design says the page reads its snapshot of `types/`).

## Step 9: the report

I ranked the findings by what a user loses: store-level code execution and log deletion by an
interact user (step 5) first, then the upgrade that breaks every existing mount with the old
allowlist (step 4), then describe dropping declarations (step 3), then the wrong statuses and
warnings (step 7), the setup/ingest costs (step 6) and the small things (step 8). No file in the
worktree was changed; the scratch scripts and overlay tests are under
`/tmp/claude-1000/s/285564050643/scratchpad/`.
