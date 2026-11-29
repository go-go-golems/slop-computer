---
Title: 'Diary: G3a, the workbench page on a real lab'
Ticket: SLOP3-027
Status: active
Topics:
    - apps
    - agent
    - bench
    - runtime
    - llm
    - architecture
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/agent.js
      Note: the assistant's library and refusals
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lab.js
      Note: 'the page''s lab: snapshot by revision, live updates, writes'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: lab.snapshot
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/commands/confirm.go
      Note: confirm.approve session only
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/grove_g3a_test.go
      Note: the G3a gate test
ExternalSources: []
Summary: 'G3a of SLOP3-027: the Grove workbench page on the real lab store (snapshot by revision, writes and adoption through the actor, events derived from records, presets dropped, vendored fonts), and the confirm.approve session-only fix. Worktree slop3-028, branch task/slop3-028-one-principal (PR #60).'
LastUpdated: 2026-11-29T01:57:18.103673751-05:00
WhatFor: What G3a changed, why, what failed and what a reviewer should check.
WhenToUse: 'Reviewing PR #60''s G3a commits, or starting G3b (the sandbox).'
---

# Diary: G3a, the workbench page on a real lab

## Goal

The coordinator's brief for G3a, the decisions taken on the way, and the evidence for each commit.

## Step 1: confirm.approve only from the person's session

Before G3a proper, a review found that `confirm.approve` (the verb that allows a confirmation an app asked for: governance writes through a trusted module, and `use('agents')` pairing) checked only that the confirmation belonged to the caller's person. Any delegate of that person could therefore allow it, including an agent paired through Grove allowing its own person's next pairing sheet. I made the verb refuse every principal that is not a session with an empty chain, and the shell's `POST /_site/confirm/<id>` check the same (it reads only the site cookie, so it held already; now it says so).

The cost is that the CLI can no longer allow a confirmation: a CLI login is a delegate. The `confirmation_required` message for `actor.call` used to say "allow it with: slop confirm approve <id>"; it now says only the person in a browser allows it, and to make the call from the app's page or call the verb directly (direct calls are not confirmed).

### Prompt Context
**User prompt (verbatim, the coordinator's brief):**

> You are building milestone G3a of ticket SLOP3-027 (Grove on slop): the Grove workbench page must show and work on the real lab store instead of the prototype's in-memory preset lab. Persona testing (rounds g-1, g-2) found this is the largest remaining cost: `slop help grove` and Grove's briefs send people "to the lab's page", but `/lab-cw` shows a preset lab (G-01, Bloom filter, Q1–Q4); only the "Pair an agent" dialog reads the store.
>
> Work in the git worktree /home/manuel/code/wesen/slop-worktrees/slop3-028 (branch `task/slop3-028-one-principal`, HEAD 2182184, PR #60; follow-up work piles onto this PR). Commit there; do not push (the coordinator pushes). Do not touch the main checkout at /home/manuel/code/wesen/slop-computer except to write your diary and scripts/screenshots in the SLOP3-027 ticket.
>
> ## Read first
> - The plan: …/design-doc/01-porting-grove-to-slop-analysis-and-plan.md (sections 2, 3, 5 and 7: G3a = "snapshot cache, writes through the actor, per-viewer state, events from records, vendored fonts; clock, presets and Setup go"; gate: "the views show a lab written by an agent from the CLI, live"; open questions 9 (event log derived from records, links, directions — the recommendation) and 10 (recorded threads and presets: keep as example labs with read-only transcripts, or drop)). The prototype map: reference/04-grove-workbench-prototype-map.md. Persona findings G2-1 in reference/09-persona-round-g-2-findings.md.
> - apps/grove: index.html, app.js, grove-*.js, agent.js, presets.js, reference.js, pair.js, lib/grove.js (the client library, which the page should use), lib/ops.js, lib/rules.js, actor.js, README.md, app.json; pkg/host/grove_test.go and grove_g1/g2 tests; test/ops.test.cjs. How slop pages read stores and subscribe to changes (the page runtime: doc/ help pages on the page runtime, `slop help` topics about pages/db/live updates; web/runtime sources).
> - AGENT.md. GOWORK=off, -tags sqlite_fts5. The suite is green at 2182184.
>
> ## Do
> 0. **First, a small security fix found in review:** `confirm.approve` (the governance/consent confirmation a page's shell shows, used by `use('agents')` pairing and governance verbs) can be called by any of the person's delegates, so an agent could approve its own person's pairing sheet. Only a session with an empty chain may approve or deny a confirmation. Test that a delegate (any limits) is refused and a session succeeds; commit separately.
> 1. **The page reads the lab.** On load the page builds its view from the store through the lab's actor/ops (lib/grove.js), not from presets: questions tree, records per question, links, directions, flags, identities as delegates with Grove claims (from what the actor exposes; do not read slop's delegate table from the page). Keep a snapshot cache keyed by the store revision; refresh live when the store changes (use the page runtime's change subscription; whatever slop offers for live updates).
> 2. **Writes go through the actor:** adding questions, filing records as the person, links, directions, and **adopting a decision** (the person's adoption from the page is the whole reason adoption needs a session) all call the actor's operations; refusals show the actor's message and fix line.
> 3. **Per-viewer state** (selected question, open panels, layout) stays in the browser, not in the lab.
> 4. **Events** are derived from records, links and directions (open question 9's recommendation), shown in the Events tab.
> 5. **Remove** the prototype's clock, presets, Setup and fake simulation as live UI. For question 10, keep at most one example lab loadable only on an empty lab via an explicit "load example" action that writes through the actor, or drop presets entirely; pick, and write it down. Runs and Matrices tabs (layer 2/3, not built): show an honest "not yet" state, not fake data.
> 6. **Vendored fonts** (no external font fetches), as the plan says, if the page still loads external ones.
> 7. **The assistant** (the page's agent session) keeps working against the real lab through the same operations; it must not be able to adopt (sandbox/`via: 'agent'` tag rules from the plan; if G3b's sandbox is needed to enforce that, at least verify adopt is refused for the assistant's calls and note what G3b must still do).
> 8. **Gate test** (pkg/host or a browser script): an agent files a result from the CLI with a delegate; the open page shows it without reload; a person adopts a decision from the page; the CLI sees the question settled. Also a Go/Node test for the snapshot and the event derivation.
> 9. **Verify in a real browser** with the Playwright tools (mcp__plugin_playwright_playwright__*): a lab imported from the real backlog in the ticket's various/g1-backlog-import or g1-cli-gate folders, agent writes from the CLI showing live, adoption from the page, a refusal's fix line, a narrow window (phone width) and a wide one. Save screenshots under the SLOP3-027 ticket's scripts/12-g3a/ (redact any codes or secrets visible). Close every tab/context when done and stop servers you start.
> 10. Update apps/grove/README.md and `slop help grove` where they describe the page; the plan's progress table (section 7) with G3a's commits.
>
> ## Rules
> - No backward-compatibility layers. Keep the full suite and `node --test apps/grove/test/ops.test.cjs` green at each commit; gofmt; vet; untagged build; archtest; rebuild committed web output if you change web sources. Commit at meaningful boundaries, messages ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - Never print or save secrets or pairing codes in kept files.
> - Do not fix the same failing error more than twice in a row; stop and report.
>
> ## Diary (required)
> Load the diary skill … and keep your own diary in its investigation format … Create it: `docmgr doc add --ticket SLOP3-027 --doc-type reference --title "Diary: G3a, the workbench page on a real lab"`. Do not commit in the main checkout.
>
> ## Return
> A compact report: commits, what the page now does, what was removed, decisions on open questions 9 and 10, test and browser results with screenshot paths, and what is left for G3b.

(The full ticket path in "Read first" is shortened to `…/`; the diary-format list in "Diary" is elided.)
**Assistant interpretation:** Fix the approval hole first as its own commit, then port the page onto the store.
**Inferred user intent:** Close a consent bypass before more agent-facing work lands on the PR.
**Commit (code):** 65b448a — "confirm.approve allows a confirmation only from the person's browser session: every delegate is refused …"

### What I did
- `pkg/commands/confirm.go`: `confirm.approve` returns `permission_denied` unless `req.Principal.IsSession()` (`CredSession` and no chain), with a fix line.
- `pkg/doors/pages/live.go` `siteConfirm`: the POST approves only for `p.IsSession()`.
- `pkg/commands/actors.go` `actorErr`: the confirmation message no longer sends the caller to `slop confirm approve`.
- `pkg/verbs/confirm.go`, `pkg/doors/actors/agents.go` comments; `pkg/doc/topics/24-capability-slop.md` "Confirmations".
- Tests: `pkg/host/harness_test.go` gets `browser.verb(name, args)` (a verb on `/api/v1` with the main-host session cookie and its CSRF token). `TestConfirmations` checks the CLI login, a wide delegate, a store-limited interact delegate and a read-only one are all refused, the confirmation still waits, another person's session gets `not_found`, and the person's session allows it. `system_module_test.go` approves with a session; `pathspace_test.go` approves in the shell (`POST /_site/confirm/<id>` with the view's site session).

### Why
- The person's consent is the point of a confirmation; a credential an agent can hold must not stand in for it.

### What worked
- `go test ./pkg/host -run 'TestConfirmations|TestSystemModule|Pathspace|…'` ok; full suite, vet, untagged build, gofmt clean before the commit.

### What didn't work
- First test run: `confirm_test.go:55: delegate approve: map[code:permission_denied message:this token lacks the write scope]`: a read-only delegate is refused by the verb's effect before my check, so it never reaches the new message. The test now checks the message on the CLI login and a wide delegate and only the code on the narrow and read-only ones.

### What I learned
- The CLI login is a delegate (device login mints one), so "session only" means no CLI approval at all. There is no main-host page to allow a confirmation by id; a browser session can still call `/api/v1/confirm.approve` with its CSRF token.

### What was tricky to build
- Nothing beyond the effect check ordering above.

### What warrants a second pair of eyes
- Whether losing CLI approval is acceptable: an admin who runs a governance action of a trusted app from the CLI now cannot allow it from the CLI. They can call the verb itself, or use the app's page.

### What should be done in the future
- A small main-host page "allow this confirmation" (`/confirm/<id>`, session only) would give CLI-started confirmations a place to be allowed.

### Code review instructions
- `pkg/commands/confirm.go`, `pkg/doors/pages/live.go` `siteConfirm`, `pkg/host/confirm_test.go`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run 'TestConfirmations|TestSystemModule|TestPathspace' -count=1`

### Technical details
- `access.Principal.IsSession()`: `p.cred.Kind == CredSession && len(p.chain) == 0`.

## Step 2: How the page should read the lab, and the actor's snapshot

I read the page runtime's docs (`capability-db`, `capability-slop`, `page-runtime`) to see what slop offers a page for reading a store live. A page has `db` (documents, `onSnapshot` on a document or a collection, live from every writer) and `slop.call` (an actor action as the viewer). Nothing gives a page the store's revision. Two designs were possible: subscribe to every Grove collection and rebuild the model in the browser with `rules.js`, or ask the actor for the lab in one read and use the subscriptions only as a change signal. I took the second: one operation, `lab.snapshot`, returns the whole lab as of the store's revision with everything the views need computed by the same rules the CLI sees (flags, waiting decisions with their adopt problems, independent review, contributors, events, and how the lab sees the caller). With `since: <rev>` it answers `{rev, unchanged: true}` when nothing moved.

The change signal is five `db` subscriptions (`lab`, `q`, `links`, `directions`, `withdrawals`). Records are not subscribed: every record and correction bumps `lab/seq`, so the small `lab` collection covers them, and `flags/` is the reactor's echo of changes the snapshot computes itself. I also wrote `rules.events` (open question 9: derived) and `rules.contributors` (identities as the records name them, with the model an identity's delegate discloses), and Node tests for both and for the snapshot.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 1, 3 and 4 of the brief: the page reads the lab through the actor and `lib/grove.js`, keeps a cache by revision, refreshes live, derives events.
**Inferred user intent:** The page that agents and `slop help grove` send people to must show the lab they are working on.
**Commit (code):** 281317f (with Step 3's page).

### What I did
- `apps/grove/lib/ops.js`: read op `lab.snapshot {since?}` and `snapshot(t, a)`; `who` adds `level`, `person`, `writes`, `adopt` (the line) and `adoptable`.
- `apps/grove/lib/rules.js`: `events(L)`, `contributors(L)`, `atMs`; `waiting` exported. A person's record that used AI (the assistant's) counts as `assisted`, not as a disclosed model.
- `apps/grove/lib/grove.js`: `app.snapshot(since)`; the file loads as a browser script too (`window.GroveLib`).
- `apps/grove/test/ops.test.cjs`: "G3a: the page snapshot …" and "G3a: events are derived …" (23 tests pass).

### Why
- One snapshot from the actor keeps the page from re-implementing (or drifting from) the rules, and gives the revision the brief asked to key the cache by.
- Questions, records and links carry `at` and `by` already, so a written `events/` collection would duplicate them.

### What worked
- `node --test apps/grove/test/ops.test.cjs`: pass 23, fail 0.

### What didn't work
- No failures in this step.

### What I learned
- A read turn sees `ctx.rev` as the store's current revision, so `t.meta.rev` is the revision the snapshot describes.

### What was tricky to build
- Keeping the event order stable: imported records carry a backlog date string as `at` and new ones a millisecond time; `atMs` turns both into numbers and ties keep document order.

### What warrants a second pair of eyes
- The snapshot sends the whole lab (all records, bodies included) on every change. For the compiler workbench (79 questions, ~45 records) that is small; a lab with thousands of records would want a delta (`since` returning changed documents) before the page is slow.
- Contributors and events are what the records say; `by` is whatever the actor wrote, so they are as trustworthy as the actor's identification, not more.

### What should be done in the future
- A delta snapshot if labs grow; the snapshot could also omit record bodies and fetch them on demand.

### Code review instructions
- `apps/grove/lib/ops.js` `snapshot`, `apps/grove/lib/rules.js` `events`/`contributors`.
- `node --test apps/grove/test/ops.test.cjs`

### Technical details
- Snapshot keys: `rev, store, config, who, questions[] (with flags), records[] (all; superseded_by, withdrawn), links[], directions[], waiting{q: [{id, action, problems[]}]}, independent{q: text}, contributors[], events[]`.
- Event types: `question, record, correct, withdraw, link, direction, adopt`.

## Step 3: The page on the real lab

With the snapshot in place I rewrote the page around it. `lab.js` (new) holds the snapshot in the shape the views read, connects (`claude.use('slop')`, `claude.use('db')`), subscribes, coalesces bursts (60 ms) and pulls with `since`; every write goes through `lib/grove.js` and pulls before it resolves. `app.js` keeps the prototype's dock, layouts and drag code, and rewrites the views, the header, `wb` and `lab:` links: Tree, Question (with write forms), Graph, Records, Review (adopt asks first; a `lab:adopt` link opens the same confirmation), Events, People (new), Runs and Matrices ("not built yet"), Widgets and Notes (per viewer, in localStorage, keyed by the lab), Reference, Assistant. Forms keep their DOM node across live refreshes, so typing is never wiped by an agent's write.

I removed `grove-core.js`, `presets.js` and `data-games.js` (open question 10: dropped; the prototype stays in `sources/grove-workbench/`), the clock, the preset menu, the Setup view, the edited badge, simulated runs and `ui.live`. `reference.js` was rewritten for the async library. IBM Plex Sans (400, 500, 600, from `@fontsource/ibm-plex-sans@5.1.1`) and Mono (400, 500, copied from `apps/catalog/kit/fonts/`) are in `apps/grove/fonts/` with IBM's OFL text; `index.html` loads no Google Fonts.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 1–6 of the brief, on the page.
**Inferred user intent:** The workbench becomes the place a person reads and decides on the lab agents fill.
**Commit (code):** 281317f — "Grove's workbench page works on the real lab: …"

### What I did
- `apps/grove/lab.js`, `app.js` (assembled from new views + the prototype's dock section + new wb/header/boot), `index.html`, `grove.css` (header, refusal, forms, narrow rules), `grove-ui.js` (`ui.live` off), `reference.js`, `fonts/`.
- Deleted `grove-core.js`, `presets.js`, `data-games.js`.

### Why
- Presets would write fabricated records into a shared lab under the name of whoever loaded one; with a real backlog importer, the empty lab can say how to import instead.
- Widgets and notes have no collection in the lab and are one viewer's working state, so they moved to the browser and say so.

### What worked
- `node --check` on every script; the browser check in Step 5.

### What didn't work
- First assembly: `node --check app.js` → `SyntaxError: Unexpected token ')'` at the People view's table (one closing parenthesis too many); fixed in the source part and reassembled.
- The decision form's basis checkboxes were inside the row's `<label>`, so the first checkbox's accessible name was the whole group (Playwright: "strict mode violation … resolved to 3 elements"); the checks row is now a `div role=group`.

### What I learned
- The page runtime's `slop.call` rejected an actor's refusal with only `code` and `message`: the `extra` (Grove's `fix`) was dropped by the server's `rtFail` and by `transport.ts`. Fixed in 261b8d1 (Step 4).

### What was tricky to build
- Live refreshes and forms: every snapshot re-renders the visible views, which would replace a half-filled form. The Question view keeps the open form as `{key, el}` and re-appends the same node; the Review view keeps its confirm state and the last refusal per decision in the view's closure.
- The agent view must not re-render its log on every lab change (it would close open `<details>`): it draws once per lab and only updates its meta line after.

### What warrants a second pair of eyes
- `record.add` from the page lets a person set `by` (PERSON_FIELDS) through `lib/grove.js`; the forms do not offer it, but code in the page (the assistant's eval) could. G3b's sandbox should keep the assistant's library from passing `by`.

### What should be done in the future
- The People table overflows in a narrow middle tile; a compact layout would help.
- "Pair an agent" (pair.js) still floats over the tree's bottom rows.

### Code review instructions
- Start at `apps/grove/lab.js`, then `app.js` views `question`, `review`, `events`, `people`, then `form()`/`recordForm()`.
- Run the server and the browser steps of Step 5.

### Technical details
- localStorage keys: `grove.v1.layout`, `grove.v1.<lab>.sel`, `grove.v1.<lab>.widgets`, `grove.v1.<lab>.notes`, `grove.v1.threads.<lab>`, `grove.v1.agentSettings`.

## Step 4: The assistant on the real lab, and refusals in full

The assistant (agent.js) keeps its agent session and tool loop; what changed is its `eval` scope. `lab` is now `lib/grove.js` over a store whose `call` refuses, before anything reaches the actor, the action `adopt` and the operations `adopt`, `direction.add`, `config.set`, `lab.import` (also inside `apply` plans), and adds `tools: [the workbench assistant]` and `ai_use: used` to any `record.add` it sends. `wb.link('lab:adopt…')` from the assistant throws. Read-only mode refuses every write operation. The prototype's revert (restore a snapshot) is gone: records are append-only, so a step that changed the lab says so and points at correct and withdraw. Threads are kept per lab, and the instructions and context describe the real lab.

While checking refusals in the browser, the fix line never showed: the page got `{code, message}` only. The server's page RPC (`rtFail`) carried no `extra`, and the runtime's transport passed only `confirm`. I added `Extra` to `rtFail` (filled from `actor.Error.Extra`), wrote it as `error.extra`, and made `transport.ts` pass it on (`e.extra`), then rebuilt the committed runtime (`make runtime`: `pnpm check`, build; `pkg/apptypes/page.d.ts` hash updated).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 7 (the assistant cannot adopt) and item 2's "refusals show the actor's message and fix line".
**Inferred user intent:** The person's adoption stays the person's; refusals in the page are as useful as in the CLI.
**Commit (code):** 261b8d1 — "A page sees an actor's refusal in full: …"; the assistant in 281317f.

### What I did
- `apps/grove/agent.js`: `agentLab(ro)`, `PERSON_ONLY`, `WRITES`, `ASSISTANT_TOOL`; new `instructions()` and `context()`; removed `loadPreset`, recorded threads and `revert`.
- `pkg/doors/pages/views.go` (`rtFail.Extra`, `error.extra`), `pkg/doors/pages/actors.go` (`actorFail`), `web/runtime/src/transport.ts`, `pkg/doors/pages/assets/claude.js`, `pkg/apptypes/page.d.ts`; docs `page-runtime` (Errors) and `capability-slop` (call).

### Why
- Refusing in the library is what G3a can do while `eval` runs in the page realm; it covers the routes the assistant is told about and the obvious ones (`lab.call('adopt')`, `wb.link`).

### What worked
- In the browser (fake engine, `/tool eval …`): `lab.adopt('T9','r0040')` → `GroveError: adopt is not for the assistant: adopting is the person's, in this page` with its fix; `lab.call('adopt', …)`, `wb.link('lab:adopt?…')` and `lab.direction(…)` refused; `lab.record('attempt', 'T9', …)` filed `r0041` with `ai_use: used`, tool "the workbench assistant" (shots 02, 03).
- After 261b8d1 the page shows `FIX` lines (shots 04, 05); `TestGroveWorkbenchOnARealLab` checks `error.extra.fix` on a refused adopt.

### What didn't work
- Before the fix, evaluating in the iframe: `JSON.stringify({keys: Object.keys(e), …})` → `{"keys":["code"],"code":"invalid_argument"}`: no extra.

### What I learned
- pair.js already read `e.extra.fix`; it never had one to read until now.

### What was tricky to build
- The assistant's refusals must also cover plans: `apply` steps are checked one by one.

### What warrants a second pair of eyes
- **What G3b must still do:** the assistant's `eval` runs with `new Function` in the page realm. Code there can call `claude.use('slop')` and `slop.call('adopt', …)` directly, click the Review view's buttons, or pass `by` on `record.add`; the server cannot tell the assistant's calls from the person's (they arrive as the person's session, door `page`). G3b needs the QuickJS sandbox with a host-supplied prelude (library, `wb`, `ui` inside; no `window`), and a `via: 'agent'` tag on the calls the sandbox's library makes, which the actor refuses for `person` operations.
- A review the assistant files counts as the person's review for independence (it is filed as the person). It is marked `ai_use: used`; whether an assisted review should count is a rules question for G3b/G2.

### What should be done in the future
- See above (G3b).

### Code review instructions
- `apps/grove/agent.js` `agentLab`; `pkg/doors/pages/views.go` around `rtFail`; `web/runtime/src/transport.ts` `fail(…)`.
- `cd web/runtime && pnpm test`; `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestGroveWorkbenchOnARealLab`.

### Technical details
- Runtime error shape now: `Error{message, code, confirm?, extra?}`.

## Step 5: The gate, in Go and in a real browser

The gate test `TestGroveWorkbenchOnARealLab` (`pkg/host/grove_g3a_test.go`) drives the page's protocol: Ada opens the lab's view; `lab.snapshot` says she is a person in a session who writes and can adopt; `since` the same revision is `{rev, unchanged}`; she subscribes to `lab`; an agent's delegate (research on T2, model disclosed) files a result through `app.verb`; the page's event stream carries `lab/seq`; the snapshot since the old revision has the record, the identity with its model, and the event; a decision on the result alone is refused on adopt with `extra.fix`; she reviews, decides and adopts through `slop.call`; `q show` from the CLI says `done`; the agent's `q adopt` is refused. It passed on the first run.

Then the browser, with the Playwright tools, on a local server (`scripts/12-g3a/serve.sh`: `--local --llm fake`, the compiler workbench's real backlog `sources/compiler-workbench/BACKLOG-e53b255.md` imported into `lab-cw`: 79 questions, 38 done). The CLI is logged in without a browser (`scripts/12-g3a/approve-device.sh`, a curl approval of the device code), and `scripts/12-g3a/agent-files.sh` mints TIMING-1 (research on T9) and files as it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 8 and 9.
**Inferred user intent:** Evidence that the persona finding G2-1 is gone: an agent's work shows on the page live and a person settles it there.
**Commit (code):** 281317f (test); scripts and shots in the ticket (not committed by me).

### What I did
- Signed in as admin@example.com (the lab's owner), opened `/lab-cw` at 1440×900: the real tree (shot 01, after TIMING-1's attempt arrived: rev 5, T9 count 1, no reload).
- TIMING-1 filed the result `r0040`; Events showed both records by TIMING-1 (rev 6).
- Assistant (fake engine): read T9; adopt refused; other refusals and a disclosed attempt (shots 02, 03).
- Filed a decision with no basis from the form: "Not done · a decision needs a basis / FIX basis: …" (shot 05); a decision on `r0040` alone: Review predicted the refusal; Adopt… → Yes → "decision r0042 cannot resolve T9: … FIX cite a current result and a supporting review …" (shot 04).
- Filed my review `r0043` (reproduced r0040) and decision `r0044`; Review: "a person can adopt it"; Adopt… asks (shot 06); adopted: T9 done, 39 done, toast (shot 07); CLI `q show T9` → `done {decision: r0044}` (`08-cli-sees-T9-settled.txt`).
- 390×844: header fits (title, you, layouts), one tile with tabs; Question T9 settled (shot 09); TIMING-1's next attempt `r0045` appeared in Records live (shot 10). Wide People view: admin as person, TIMING-1 as identity "OpenAI gpt-6.2-astra · Codex CLI", minted by the CLI login (shot 11).
- Closed the browser, stopped the server, removed the Playwright output in the main checkout's `.playwright-mcp/` (gitignored).

### Why
- The Go test pins the protocol; the browser shows the views, forms and refusals as a person sees them.

### What worked
- `go test ./pkg/host -run TestGroveWorkbenchOnARealLab`: ok. Full suite, `go vet`, untagged `go build ./...`, gofmt clean; `node --test apps/grove/test/ops.test.cjs` 23/23; `web/runtime` `pnpm test` green.
- Console: no page errors (only 401s before sign-in and stream reconnects across server restarts).

### What didn't work
- `07-approve-device-login.mjs` needs Node Playwright, which is not installed here; replaced by `approve-device.sh` (curl).
- The first `agent-files.sh` after a server restart: `Error: unauthenticated` (a `timing.json` from the previous server); deleting it fixed it.
- Narrow header at first: the pills and the "you" pill overlapped (my late `.pills {display:flex}` overrode the 640 px rule; the "you" pill had only a `span`, which the 900 px rule hides). Fixed with rules after mine and a `b` for the name.
- Events showed raw `usr_…` ids for links and directions; `Lab.label(id)` now names people from the contributors (pushed and reloaded before the later shots).
- Playwright's screenshot tool may only write under the main checkout, so shots went through `.playwright-mcp/` and were copied to `scripts/12-g3a/shots/`.

### What I learned
- A shell view reloads its iframe size only on navigation: after resizing, reload before screenshots.

### What was tricky to build
- Driving forms in the sandboxed iframe: locators need `iframe[title="Grove Workbench"] >> internal:control=enter-frame >> …`.

### What warrants a second pair of eyes
- Shots show user and delegate ids (not secrets); no secret or pairing code is in any kept file (`timing.json` stayed in the scratch dir).

### What should be done in the future
- A browser script for the gate (Node Playwright) when it is installed, so CI can run it.

### Code review instructions
- `pkg/host/grove_g3a_test.go`; `scripts/12-g3a/serve.sh <worktree> <scratch>`, then `agent-files.sh <scratch> attempt|result`.

### Technical details
- Shots: `scripts/12-g3a/shots/01-wide-real-lab-attempt-live.png` … `11-wide-people-identities.png`, `08-cli-sees-T9-settled.txt`.

## Step 6: Docs and the plan

`slop help grove` gets a section "The lab's page" (what each view does, that it is live and writes through the actor, what the assistant may not do, what stays in the browser). `apps/grove/README.md` describes the page (snapshot, events, writes, per-viewer state, assistant, what is gone) and its files. The plan's progress table has a G3a row with the three commits, and open questions 9 (derived) and 10 (dropped) carry their decisions.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 10.
**Inferred user intent:** The docs agents read must describe the page that now exists.
**Commit (code):** 281317f (help, README); the plan edit is in the ticket, uncommitted.

### What I did
- `pkg/doc/applications/02-grove.md`, `apps/grove/README.md`; the plan's section 7 and open questions 9 and 10.

### Why
- Round g-2 (G2-1) found agents sending people to a page that showed something else.

### What worked
- `go test ./pkg/doc/...` ok.

### What didn't work
- No failures.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The help says the person finds a decision under Review; persona rounds should check that agents now point people there.

### What should be done in the future
- A persona round on the page (pair-from-page and independent-review with a browser) to see whether G2-1 is gone in practice.

### Code review instructions
- `slop help grove` (section "The lab's page").

### Technical details
- Commits on `task/slop3-028-one-principal`: 65b448a, 261b8d1, 281317f (not pushed).
