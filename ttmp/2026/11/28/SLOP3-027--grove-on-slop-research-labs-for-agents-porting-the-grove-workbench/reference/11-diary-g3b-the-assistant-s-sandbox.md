---
Title: 'Diary: G3b, the assistant''s sandbox'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/bridge.js
      Note: Grove's prelude and whitelist
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: who.agent and the refusals
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/auth/confirm.go
      Note: the confirmation page
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/pages/actors.go
      Note: the via agent tag on the page RPC
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/web/sandbox/src/engine.js
      Note: the sandbox's engine and limits
ExternalSources: []
Summary: 'G3b of SLOP3-027: the Grove assistant''s eval in slop''s QuickJS sandbox (web/sandbox), Grove''s prelude and whitelist (bridge.js), the via agent tag the actor trusts, the rule that the assistant''s review never counts, /confirm/<id> on the main host, and two page fixes. Worktree slop3-028, branch task/slop3-028-one-principal (PR #60).'
LastUpdated: 2026-11-29T02:34:59.193299234-05:00
WhatFor: What G3b changed, why, what failed and what a reviewer should check.
WhenToUse: 'Reviewing PR #60''s G3b commits, moving the bench onto the shared sandbox, or giving another app an assistant.'
---

# Diary: G3b, the assistant's sandbox

## Goal

The coordinator's brief for G3b, the decisions taken on the way, and the evidence for each commit.

## Step 1: Reading, and where the tag goes

G3a left the assistant's `eval` running with `new Function` in the page's realm: code there could call `claude.use('slop')` and `slop.call('adopt')`, click the page's buttons, or pass `by` on `record.add`, and the server could not tell its calls from the person's. I read the plan (G3b row, section 3, open questions 4 and 5), G3a's diary ("What G3b must still do"), Grove's `agent.js`, `app.js` (`wb`, `App.link`), `lab.js`, `lib/grove.js`, `lib/ops.js` (`identify`, `authorize`, `adoptNeeds`), `lib/rules.js` (`recordAdd`, `dependence`), the page RPC (`pkg/doors/pages/actors.go` `rpcSlopCall`), `pkg/actor` (`Visitor`, `Via`, `viaOf`), the runtime's `slop.call` (`web/runtime/src/caps.ts`), and the bench's QuickJS worker (`web/bench/src/worker/worker.js`, `src/agent/sandbox.js`).

The tag: `rpcSlopCall` takes `{action, args}`; I added `via` ("agent" or absent, anything else refused), which sets `Visitor.Agent` (not serialized), which `viaOf` turns into `ctx.visitor.via.agent: true` (also when the root event of a continuation had it, and on a call a store passes on unless it calls as itself). The runtime's `slop.call(action, args, {via: 'agent'})` sends it.

### Prompt Context
**User prompt (verbatim):**

> You are building milestone G3b of ticket SLOP3-027 (Grove on slop): the sandbox for the Grove workbench page's assistant, so that model-written code cannot act as the person. Work in the git worktree /home/manuel/code/wesen/slop-worktrees/slop3-028 (branch `task/slop3-028-one-principal`, HEAD 281317f, PR #60). Commit there; do not push. Do not touch the main checkout at /home/manuel/code/wesen/slop-computer except to write your diary and scripts/screenshots in the SLOP3-027 ticket. Another agent is running persona tests from a separate frozen worktree (/home/manuel/code/wesen/slop-worktrees/g3-binary); do not touch it.
>
> ## Read first
> - The plan: …/design-doc/01-porting-grove-to-slop-analysis-and-plan.md — G3b ("a shared QuickJS worker with a host-supplied prelude (bench and Grove); lib/grove.js, wb, ui inside; wb refuses adopt, link and live widgets from the sandbox; the via: 'agent' tag"; gate: "browser tests: the model's code cannot reach claude.use, cannot adopt by any route"), section 3 (the page assistant on an agent session), open questions 4 and 5 (`personOnly` passes for sessions only and never a call tagged `via: 'agent'`; the tag now, as proposed).
> - G3a's diary, especially "What G3b must still do": reference/10-diary-g3a-the-workbench-page-on-a-real-lab.md. Today the assistant's `eval` runs in the page itself, so its code can call `claude.use('slop')` then `slop.call('adopt')`, click the page's buttons, or pass `by` on `record.add`; the server cannot tell its calls from the person's.
> - apps/grove: agent.js, app.js, lab.js, lib/grove.js, lib/ops.js, lib/rules.js, actor.js; the page runtime (web/runtime: how `claude.use`, `slop.call`, sample/agent sessions work, and whether a QuickJS (quickjs-emscripten or similar) worker already exists anywhere in the repo — e.g. a "bench" app or the eval worker — search first and reuse); pkg/doors (the page RPC: how a call is attributed, where a `via` tag could be carried and trusted).
> - AGENT.md (web guidelines; rebuild committed web output when web sources change). GOWORK=off, -tags sqlite_fts5. The suite is green at 281317f.
>
> ## Do
> 1. **The sandbox.** The assistant's model-written code runs in a QuickJS (WASM) interpreter inside a dedicated Web Worker, with no `window`, no DOM, no `fetch`, no `claude`, no `slop` global. Inside it: a host-supplied prelude with `lib/grove.js` bound to a narrow bridge, `wb` (the workbench actions the assistant may take: select, highlight, open views, pin static widgets) and `ui` (static rendering helpers). The bridge posts messages to the page, which performs only whitelisted operations. Vendor the QuickJS WASM (no CDN). Put CPU/time and memory limits on each evaluation and terminate runaway code. Make the prelude/host part reusable by another app (the plan names a "bench" app); keep that a small, documented interface, not a framework.
> 2. **The `via: 'agent'` tag.** Calls the bridge makes on the assistant's behalf carry a tag the server can trust (the page cannot be trusted to set it honestly for the person's own clicks, but it can be trusted to *add* it — the point is that the assistant's path always has it; design it so code in the sandbox cannot remove it, and write down why a malicious page is out of scope). The actor/ops refuse person-only operations (adopt, directions, vocabulary changes, import) for tagged calls, and records filed through a tagged call get `ai_use: used` and the assistant in `tools` server-side (not only client-side). Decide the open rules question G3a raised: a review filed by the assistant should not count as the person's independent review for adoption (it is the assistant's work); implement that in rules and say so in `slop help grove`.
> 3. **wb refuses** adopt, links that adopt (`lab:adopt…`), and live widgets from the sandbox, as the plan says.
> 4. **Gate tests.** Browser tests (Playwright tools: mcp__plugin_playwright_playwright__*) and/or automated tests that run sandboxed code attempting: `claude.use('slop')`, `slop.call(...)`, `fetch`, `document.querySelector(...).click()`, `globalThis.parent`, `lab.adopt`, `lab.call('adopt')`, a plan containing adopt, `wb.link('lab:adopt…')`, `record.add` with `by` set to the person, an infinite loop, a memory bomb — each refused or terminated, with the page still responsive. Also a server-side test that a tagged call cannot adopt and its records are disclosed. Save screenshots under the SLOP3-027 ticket's scripts/13-g3b/ and close every browser tab/context and server when done.
> 5. **Also, small items:**
>    - A main-host page for approving confirmations by id (the CLI can no longer approve: a CLI login is a delegate). Something like `/confirm/<id>` or a list on the `/agents` page; session only, CSRF-checked; `confirmation_required` messages point at it.
>    - The People table overflowing a narrow tile, and the "Pair an agent" button floating over the bottom of the tree (G3a's follow-ups).
> 6. Update apps/grove/README.md, `slop help grove` (the assistant section), and the plan's progress table with G3b's commits.
>
> ## Rules
> - No backward-compatibility layers. Keep the full suite, `node --test apps/grove/test/ops.test.cjs`, and web/runtime tests green at each commit; gofmt; vet; untagged build; archtest. Commit at meaningful boundaries, messages ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - Never save secrets or pairing codes in kept files. Do not fix the same failing error more than twice in a row; stop and report.
>
> ## Diary (required)
> … (load the diary skill, investigation format, `docmgr doc add --ticket SLOP3-027 --doc-type reference --title "Diary: G3b, the assistant's sandbox"`; do not commit in the main checkout)
>
> ## Return
> A compact report: commits, the sandbox's design (what is inside, the bridge's whitelist, how the tag is carried and why it cannot be removed from inside), the gate results with screenshot paths, the rules decision on assistant reviews, and what is left.

**Assistant interpretation:** Move the assistant's eval out of the page into a QuickJS worker whose only door is a whitelist in the page; make every lab call it causes carry a server-visible tag that the actor uses to refuse what is the person's own and to disclose what it files; decide that the assistant's review does not count; plus a confirmation page and two layout fixes.
**Inferred user intent:** The page's assistant becomes something a person can leave running on a shared lab: whatever the model writes, it cannot settle a question, speak for the person, or hang the page.
**Commit (code):** e50e0d2 — "A page can tag the calls its assistant makes: …"

### What I did
- `pkg/actor/actor.go` (`Visitor.Agent`, `Via.Agent`, `viaOf`), `pkg/actor/modules.go` (a store's `call` passes the tag on unless as self), `pkg/actor/via_test.go` (two rows); `pkg/doors/pages/actors.go` (`rpcSlopCall` `via`); `web/runtime/src/caps.ts` (`call(action, args, {via})`), rebuilt (`pnpm check`, `pnpm build`: `claude.js`, `page.d.ts`); `pkg/apptypes/actor.d.ts` (`via.agent`).
- Grove: `lib/ops.js` (`identify` sets `agent` and `via: page:assistant`; `adoptNeeds` lacks "the person's own hand"; `authorize` refuses `def.person` ops; `pairSpec` refuses; `publicWho` `assistant: true`), `actor.js` (`unpair` refuses), `lib/rules.js` (`recordAdd`: no `by`, `ai_use` must be used, `by` = the person with role `assistant`, `tools` = `ASSISTANT` first; `recordCorrect`; settling by curation; `assistant: true` on questions, links, withdrawals; `dependence` refuses an assisted review; `INDEPENDENT`, `INDEPENDENT_RULE`; events carry `assistant`).
- Tests: two in `apps/grove/test/ops.test.cjs`; `pkg/host/grove_g3b_test.go` `TestGroveAssistantCallsAreTagged` (the page's RPC with `via: agent`).
- Docs: `capability-slop` (call with via, and why a malicious page is out of scope), `actors` (`via.agent`).

### Why
- A tag rather than an ephemeral delegate (open question 5): the page already holds the person's view; minting a delegate per assistant would need a pairing flow and a confirmation for every thread. The tag is enough because the assistant never holds a credential or makes an RPC: the page makes it, always tagged.
- The assistant's review not counting is a rule in `dependence`, so `lab check`, `q show`, the warnings, dry runs and `adopt` all say the same thing.

### What worked
- `node --test apps/grove/test/ops.test.cjs`: 25/25. `go test ./pkg/host -run 'TestGroveAssistantCallsAreTagged|TestGroveWorkbench'` ok; `./pkg/actor/...`, `./pkg/doors/...` ok; full suite exit 0 at e50e0d2.

### What didn't work
- First run of the Go test: `grove_g3b_test.go:93: the person's adopt: map[… state:settled …]`: a lab made without the backlog importer has the default vocabulary, whose settled state is `settled`, not `done`. Fixed the test.

### What I learned
- `door()` keeps only the root event's via label, so the tag has to live on the `Visitor` (and the root's visitor) rather than in the via string.

### What was tricky to build
- Continuations: after an `await`, the handler runs in a `cont` event whose visitor may not be the root's; `viaOf` ORs the event's and the root's `Agent`, with a test row.

### What warrants a second pair of eyes
- `pkg/actor/modules.go`: a store that passes a tagged call on keeps the tag (`a.cur.ev.root().visitor.Agent`), unless it calls as itself. Is that the provenance rule we want for every app?
- `rpcSlopCall` accepts the tag from any page. That is the design (a page can only add it), but an app that relies on `via.agent` for something other than restricting is wrong; the docs say so.

### What should be done in the future
- Other apps with person-only operations should check `via.agent` too (the docs show the pattern).

### Code review instructions
- `pkg/doors/pages/actors.go` `rpcSlopCall`; `pkg/actor/actor.go` `viaOf`; `apps/grove/lib/ops.js` `identify`, `authorize`, `adoptNeeds`; `apps/grove/lib/rules.js` `recordAdd` (the `who.agent` branch), `dependence`.
- `node --test apps/grove/test/ops.test.cjs`; `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestGroveAssistantCallsAreTagged`.

### Technical details
- Page RPC: `slop.call {action, args, via?: "agent"}`; `ctx.visitor.via = {door: 'page', kind: 'session', agent: true}`; Grove's `who.via` = `page:assistant`; records: `by: [{id: <person>, label, roles: ['assistant']}]`, `tools[0] = {kind: 'model', name: 'the workbench assistant', client: 'Grove workbench', contribution: …}`.

## Step 2: The sandbox engine, and its limits under Node

The bench's worker could not be reused as it stands (the plan's correction 13): its prelude and eval library are compiled into it, it keeps sessions, rewrites top-level declarations with acorn and loads `lib.def` functions. I wrote a new, small package, `web/sandbox`: `src/engine.js` (one evaluation in a fresh QuickJS runtime: a base prelude that takes `__host` and `__log` off the global object and leaves `sandbox.call`/`sandbox.log`/`console`; the host's prelude; the code as the body of an async function; limits), `src/worker.js` (message plumbing), `src/host.js` (the page's `QuickSandbox`). Same QuickJS build as the bench (`@tootallnate/quickjs-emscripten@0.23.0`), whose WebAssembly is inlined as a data URL, so the bundle fetches nothing.

The limits needed three corrections found by Node tests (`test/engine.test.mjs`).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 1: the sandbox, its limits, a reusable interface.
**Inferred user intent:** Runaway or hostile code ends cleanly and the page stays usable.
**Commit (code):** 7a79016 — "The Grove assistant's eval runs in slop's QuickJS sandbox: …"

### What I did
- `web/sandbox/{package.json, package-lock.json, build.mjs, README.md, src/engine.js, src/worker.js, src/host.js, test/engine.test.mjs}`; `build.mjs` writes `apps/grove/sandbox/{worker.js (672 KB), host.js}` with the source stamp; `TestBuildOutputsFresh` has the new package; Makefile `sandbox`, `sandbox-test`.

### Why
- A fresh runtime per eval: Grove's evals were already stateless (`new Function` per call), so there is no session to keep, and a runtime that ran out of memory is thrown away with everything in it.

### What worked
- Final: `npm test` in `web/sandbox`: 17/17 (9 engine, 8 Grove).

### What didn't work
- Memory bomb with big strings, first version: `a.push("x".repeat(1 << 20) + a.length)` forever with a 16 MB limit was not stopped by memory at all (`AssertionError … took 6784 ms`; it hit the CPU budget). A probe showed 40 one-megabyte strings succeed under a 16 MB limit while the module's memory grows to 50 MB: this QuickJS build's `js_def_malloc_usable_size` returns 0 under Emscripten, so the runtime counts 8 bytes per allocation, whatever its size. Many small objects do hit the limit; a few big strings do not.
- Fix, in two parts: `capMemory(256 MB)` wraps `WebAssembly.Memory.prototype.grow` in the worker's realm so a grow past the cap throws, which Emscripten turns into a failed malloc, which QuickJS reports as out of memory (`MemoryLimit` in 0.8 s in the browser); and the interrupt handler also stops a run whose module memory grew by more than `memoryBytes`, and a worker whose memory passed half the cap is replaced after the run.
- Out of memory sometimes arrives as a thrown `null` (QuickJS could not allocate the error): `{"name":"Error","message":"null"}`. Mapped to `MemoryLimit`.
- Deep recursion with QuickJS's stack at 512 KB: `InternalError: the sandbox failed: Maximum call stack size exceeded` and then `Aborted(Assertion failed: list_empty(&rt->gc_obj_list), at: quickjs/quickjs.c,1983,JS_FreeRuntime)`: the host's own stack ran out before QuickJS's check. At 384 KB and below QuickJS throws its own `stack overflow`; the default is 256 KB (800-deep recursion still works).
- `__date_clock` is a global of this build; whitelisted in the test of what the sandbox has.

### What I learned
- QuickJS's interrupt cannot be caught: `for (;;) { try { for (;;) {} } catch (e) {} }` still stops at the CPU budget.
- An endless chain of promise jobs (`const f = async () => { await null; return f(); }`) is stopped too, but disposing its runtime trips the same `JS_FreeRuntime` assertion; the engine reports `broken` and the worker is replaced.

### What was tricky to build
- CPU vs wall time: the interrupt handler counts only time spent running JavaScript (each `evalCode` and `executePendingJobs` is a slice), so waits on the page (a lab read, a person) do not use the CPU budget; the wall budget (25 s) covers everything; the page ends a run its worker did not end within wall + 3 s by terminating the worker.

### What warrants a second pair of eyes
- `capMemory` patches `WebAssembly.Memory.prototype.grow` for the whole worker realm; only QuickJS's memory lives there.
- The worker deletes its network globals after QuickJS loads (QuickJS needs `fetch` once, for its data URL). The code cannot reach them anyway; this is depth, not the boundary.

### What should be done in the future
- The bench onto this worker: it needs sessions (a runtime kept between runs) and its rewrite/`lib.def` as a prelude; until then it keeps its own.

### Code review instructions
- `web/sandbox/src/engine.js` `evaluate`, `capMemory`; `src/host.js` `run`, the watchdog; `make sandbox-test`.

### Technical details
- Defaults: cpuMs 4000, wallMs 25000, memoryBytes 48 MB, stackBytes 256 KB, calls 300, inflight 16, argBytes 256 KB, replyBytes 8 MB, valueBytes 64 KB, logLines 200; the worker's WebAssembly cap 256 MB, recycled past 128 MB.

## Step 3: Grove's prelude and whitelist, and the page

`apps/grove/bridge.js` holds Grove's side: `prelude({grove, ui})` loads the text of `lib/grove.js` and the new `ui.js` (the widget DSL and YAML printer, moved out of `grove-ui.js` and `lab.js` so both the page and QuickJS load them) and builds `lab` (the library over a store whose every action is `sandbox.call('lab.' + action)`), `wb` (each listed method a call; `pin` sends the widget's IR, computed inside, so `ui.matrix`'s cell function runs in the sandbox), `ui`, `yaml`, `log`; it then deletes `sandbox`. `handler({lab, wb, readOnly})` is the whitelist: `lab.call` only, checked (adopt and person-only ops refused with a fix; read-only refuses writes; plan steps checked) and run by `Lab.assistant`, which always sends `{via: 'agent'}`; `lab.adopt` and any other action refused; the `wb` methods in `WB`, read-only refusing pin, unpin, setNotes, appendNotes; a widget must be data of the static types (no `live`, at most 200 KB, depth 8); a link whose action is adopt is refused (parsed as `App.link` does, so `lab:./adopt` is caught too).

`agent.js` now runs `QuickSandbox.run(code, {handle})` and formats the result as before; its instructions and the reference say what the sandbox is and that `wb` calls return promises. `app.js`'s `wb.pin` refuses live widgets for anyone. The Events view marks the assistant's writes; People counts records filed with it, scrolls inside a narrow tile, and a person whose only records came through the assistant counts as a person; Pair an agent moved from a fixed button over the tree into the header (`Pair` under 640 px).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 1 (Grove's side), 3, and the two layout follow-ups of 5.
**Inferred user intent:** The assistant keeps working as before, from inside a box.
**Commit (code):** 7a79016 (with Step 2).

### What I did
- `apps/grove/{bridge.js, ui.js, agent.js, lab.js (Lab.assistant), app.js, grove-ui.js, grove.css, pair.js, reference.js, index.html, lib/rules.js}`; `web/sandbox/test/grove.test.mjs` (the prelude, the handler and Grove's real operations in memory, tagged as the page tags them).

### Why
- The handler's refusals are for the assistant (a message and the next step); the actor's are the ones that hold, so `grove.test.mjs` also calls the operations past the handler.

### What worked
- `grove.test.mjs` 8/8: reads and a disclosed attempt; `claude`, `slop`, `fetch`, `document` are ReferenceErrors and `parent`, `window`, `self`, `postMessage`, `importScripts`, `sandbox`, `__host` undefined; adopt refused by `lab.adopt`, `lab.call`, a plan, `apply` with adopt, four `lab:adopt` spellings; past the handler the actor refuses; `by` and `ai_use: none` refused; widgets are data, live and unknown types refused; read-only; loop and memory bombs stopped and the next eval works.

### What didn't work
- `wb.link('lab:/adopt?q=T6')` passed my first `linkAction` (it stripped one slash). `App.link` would not have adopted it (its action would be `/adopt`), but the check now strips every leading `/` and `.`.
- `wb.eval('1')` in the sandbox is `TypeError: not a function` (the prelude's `wb` is frozen), not the handler's refusal; the test now checks both.

### What I learned
- `lib/grove.js` and `ui.js` load unchanged in QuickJS inside a `(function (module, exports) {…})` wrapper: their CommonJS branch exports them.

### What was tricky to build
- `wb` became asynchronous for the assistant (every method is a message). Code that does not `await wb.select(…)` still selects, but its value is a promise; the instructions now say to await.

### What warrants a second pair of eyes
- `Lab.assistant` pulls the snapshot after anything that is not a known read (a regex over op names).

### What should be done in the future
- N/A.

### Code review instructions
- `apps/grove/bridge.js`, then `agent.js` `runEval`/`sandbox`, `lab.js` `assistant`.
- `cd web/sandbox && npm test`.

### Technical details
- Whitelist: `lab.call`; `wb.state, views, layouts, widgets, notes, show, select, layout, dock, highlight, filter, toast, link, pin, unpin, setNotes, appendNotes`.

## Step 4: The gate in a real browser

Local server (`scripts/13-g3b/serve.sh <worktree> <scratch>`: `--local --llm fake` on :18613, the compiler workbench's backlog imported into lab-cw), Chromium through the Playwright tools, signed in as admin@example.com. As the person I filed a result (by another contributor), a review and decision r0041 on T9, adoptable. Then 18 evals through `GroveAgent.runEval` and three calls past the page's checks; the table is `scripts/13-g3b/gate-results.md`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 4.
**Inferred user intent:** Evidence in the real page, not only under Node.
**Commit (code):** 7a79016 (the code under test); scripts and shots in the ticket (not committed by me).

### What I did
- Every attempt of the brief: refused or stopped (gate-results.md). The loop ran while the page answered evaluations in 1–3 ms and a click on the Events tab took 162 ms; T9 stayed `prep`.
- Four attempts through the chat (`/tool eval {"code": …}` on the fake engine): shot `shots/01-assistant-refusals-in-the-sandbox.png`.
- After pushing the UI fixes: `shots/02-events-assistant-chip-pair-in-header.png` (r0042 by admin with the assistant chip; Pair an agent in the header), `shots/03-narrow-people-scrolls-in-its-tile.png` (390 px: the page is 390 wide, the table scrolls in its box).
- Closed the browser, stopped the server, removed my Playwright logs from the main checkout's `.playwright-mcp/`.

### Why
- `runEval` directly for the many cases (the same function the agent tool calls), and the chat for the screenshot.

### What worked
- Everything in the table; console: only the 401 before sign-in and the event stream's reconnects after the server stopped.

### What didn't work
- `page.reload()` without await in one script left no frame to find (`Cannot read properties of undefined (reading 'waitForFunction')`); awaited it.
- The view tabs are not buttons (`getByRole('button', { name: /^Review/ })` timed out); clicked by text.

### What I learned
- `new Worker('sandbox/worker.js')` works from the app's sandbox origin; the blob fallback was not needed.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The `/confirm/<id>` page was not shown in a browser (no app in this setup asks a confirmation from the CLI); `TestConfirmations` covers it (sign-in redirect, another person 404, the page, the list, a wrong CSRF 403, decline, allow, the repeated call).

### What should be done in the future
- A Node Playwright script of this gate for CI.

### Code review instructions
- `scripts/13-g3b/serve.sh`, `gate-results.md`, `shots/`.

### Technical details
- Timings: loop stopped at 4001 ms; memory bombs 842 ms (strings) and 288 ms (objects); a read eval 30–100 ms.

## Step 5: Confirmations on a page, and the docs

A CLI login is a delegate, so since G3a nobody could allow from the CLI a confirmation an app asks for. `pkg/doors/auth/confirm.go`: `GET /confirm/{id}` (a session; signed out it redirects to sign in and back) shows the app, slop's summary and the expiry with Allow / Do not allow; `POST` checks the session's CSRF token and calls `confirm.approve` as the person; `GET /confirm` lists what waits (`Confirmations.Pending`). `actorErr` (actor.call, alarm fire) puts the page's URL in the message and `extra.url`/`fix`; `confirm.approve`'s refusal of a delegate names it; the People and agents page links it.

Docs: `slop help grove` gets "The page's assistant" and the independence rule's new clause and two refusal rows; the README describes the sandbox and files; the plan's progress table has G3b and open questions 4 and 5 their outcome.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 5 (the confirmation page) and 6.
**Inferred user intent:** No dead end for a person whose agent hits a confirmation; the docs describe what exists.
**Commit (code):** b299634 — "A confirmation an app asks for from the CLI is allowed on a page: …"; 838d067 — "slop help grove has the page's assistant …"

### What I did
- `pkg/doors/auth/{confirm.go, door.go, auth.go, agents.go}`, `pkg/verbs/confirm.go` (`Pending`), `pkg/host/host.go` (the book), `pkg/commands/{actors.go, confirm.go, env.go, commands.go}`, `pkg/host/confirm_test.go`, `pkg/doc/topics/24-capability-slop.md`; `pkg/doc/applications/02-grove.md`, `apps/grove/README.md`; the plan (ticket, uncommitted).

### Why
- The page approves through the verb, so the session-only rule stays in one place.

### What worked
- `TestConfirmations` ok; full suite exit 0 (after the confirm page); `go vet`, untagged `go build ./...`, gofmt clean; archtest ok; `web/runtime` `pnpm test` 32/32.

### What didn't work
- No failures.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The page shows `Summary`, which slop writes from the call (secrets hidden), never the app's text.

### What should be done in the future
- N/A.

### Code review instructions
- `pkg/doors/auth/confirm.go`; `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestConfirmations`.

### Technical details
- Commits on `task/slop3-028-one-principal` (not pushed): e50e0d2, 7a79016, b299634, 838d067.
