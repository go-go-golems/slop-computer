---
Title: Diary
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
RelatedFiles: []
ExternalSources: []
Summary: "The coordinating diary for SLOP3-027: importing the Grove design doc and prototype, and the porting analysis. The two helper investigations keep their own diaries (01, and the prototype map's)."
LastUpdated: 2026-11-28T00:38:54.118638659-05:00
WhatFor: "What was done in SLOP3-027, in order, with the evidence and decisions behind the analysis."
WhenToUse: "Resuming SLOP3-027, or checking where a claim in the analysis came from."
---

# Diary

The coordinating diary for SLOP3-027. Two helper investigations ran in parallel and each keeps its own diary in this folder: the audit of the design doc's platform proposals against `origin/main` (`01-diary-slop-proposals-audit.md`) and the map of the prototype's code (its diary sits beside its map).

## Step 1: Create the ticket and import the design doc and the prototype

The user asked for a new ticket holding two downloads, a design doc for Grove (a research-lab app on slop, plus four platform features) and the Grove Workbench prototype (a Claude artifact), and for an account of how to port them to slop, what the doc suggests, and how I would do it. Mid-turn they added a second question: whether a playbook exists for rewriting `sample()` programs onto the agent capability.

I created SLOP3-027, imported both files with `docmgr import file`, renamed them to shell-safe names, and extracted the zip into its own directory. Reading showed the prototype is exactly a `sample()` program with a hand-written tool loop, so the second question is part of the port.

### Prompt Context
**User prompt (verbatim):** "Ok, create a new docmgr ticket, import @~/Downloads/Grove on slop research labs for agents, and the slop features they need.md and @~/Downloads/Grove Workbench.zip and tell me how we would port these to work on slop., and what the suggestions are and you would do them"

**Follow-up (verbatim, sent mid-turn):** "also  tell me if you have a playbook on how to rewrite claude sample() programs to use the better featured agent API and have a proper agent with tool calls and such"

**Assistant interpretation:** Make SLOP3-027, put both sources in it, and write an analysis: how the prototype and the design become a slop app, which of the doc's proposals (platform and app) to take, change or defer, and the order I would build them in. Say whether a sample-to-agent playbook exists.

**Inferred user intent:** Decide how to build Grove on slop, with the doc's proposals checked against today's code rather than taken on trust.

**Commit (code):** none (ticket docs only).

### What I did
- Checked for ID collisions: the highest ticket in `ttmp/` and on `origin/main` is SLOP3-026; no branch or PR mentions 027 or Grove.
- `docmgr ticket create-ticket --ticket SLOP3-027 --title "Grove on slop: research labs for agents, porting the Grove Workbench" --topics apps,agent,bench,runtime,llm,architecture`.
- `docmgr import file` for both downloads, into `sources/local/`.
- Renamed the imports to `grove-on-slop-research-labs.md` and `grove-workbench.zip` and updated `index.md`'s `ExternalSources` to match. docmgr had kept the original names, one with a `:` (breaks Windows checkouts) and spaces and parentheses (awkward in a shell).
- Unzipped the prototype into a new, empty `sources/grove-workbench/` (9 flat files, 430 KB; listed with `unzip -l` before extracting).

### Why
- The zip is downloaded content, so it was listed first and extracted into its own directory, and nothing in it is executed.

### What worked
- Ticket and imports as above; `.meta/sources.yaml` still records the original download paths, which is the provenance.

### What didn't work
- No failures. `~/Downloads/Grove-Breadboard.zip` (Dec 2025) also exists; it was not asked for and was not imported.

### What I learned
- The design doc is dated Nov 27, 2026 and says its statements about today's slop were checked at that day's HEAD. Main has moved since (#56, #57, #58 merged), so its claims still need checking, which the audit helper does.
- `index.html` loads seven plain scripts; `agent.js:111` is the only use of `window.claude` (`use('sample')`), and `app.js:7-8` are the only `localStorage` uses.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- `ls ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/*`

### Technical details
- Prototype files: `index.html`, `grove-core.js` (40 KB), `grove-ui.js` (21 KB), `app.js` (68 KB), `agent.js` (20 KB), `reference.js` (11 KB), `grove.css` (30 KB), `presets.js` (77 KB), `data-games.js` (161 KB).

## Step 2: A sample-to-agent playbook, checked against a fake-engine server

The user asked for a playbook for moving `sample()` programs onto the agent capability, "since we will do that often". I wrote it as a `slop help` tutorial (`sample-to-agent`) on its own branch, because SLOP3-026 made `slop help` the documentation home. I also checked every behavior it states with a before (sample) and after (agent) version of the same page on the local `--llm fake` server.

Two of the page's claims were not in `capability-agent` and came out of this step. A message's `context` stays in the conversation, which pinocchio states explicitly. A stopped message also stays, unanswered. The second showed up as a false alarm first: the fake engine replays a stopped script, and the probe below is how I told that apart from a runtime bug.

### Prompt Context
**User prompt (verbatim):** "Ok, write a sample to agent migration playbook, since ew will do that often."

**Assistant interpretation:** Write a durable, step-by-step guide for porting a page's chat from `sample()` to `claude.use('agent')`.

**Inferred user intent:** Ports like Pinboard's and the bench's will recur (Grove's workbench next); agents doing them should find one procedure instead of rediscovering the rules.

**Commit (code):** 40a8bc1 — "slop help sample-to-agent: moving a page's assistant from sample() to agent" (branch `docs/sample-to-agent-playbook`, worktree from `origin/main` at 033edba; not pushed).

### What I did
- Read `pkg/doc/topics/30-capability-sample.md` and `31-capability-agent.md`, Pinboard's port (`git show 8ab3ae1 -- apps/pinboard/js/agent.js`) and the bench's (`ee6de7d`), and the Grove prototype's call (`agent.js:96-151`).
- Wrote `pkg/doc/tutorials/05-sample-to-agent.md` (Tutorial, slug `sample-to-agent`): ten steps, a "what moves where" table, a checklist, troubleshooting.
- Corrected `capability-agent`'s `context` row: "for this message only" → it stays in the conversation. Linked the page from `capability-sample`, `capability-agent`, `recipes` and `building-apps`.
- Made `scripts/01-sample-to-agent-check/` in this ticket: `before/` and `after/` counter chats, `deploy.sh`, `check.mjs` (Playwright). Ran it against the merge-worktree server on :18492 (`--local --llm fake`).
- Wrote `scripts/02-stop-then-send-probe.mjs` to isolate the Stop behavior.

### Why
- A `slop help` page ships in the binary, so an agent porting an app finds it with `slop help sample-to-agent` without the repo; a ticket playbook would not be found.
- Checking the example on a server, not just in prose, because the reference page had already been wrong once (`context`).

### What worked
- `go test -tags sqlite_fts5 ./pkg/doc/ ./cmd/...` passes; `slop help sample-to-agent` renders.
- Final `check.mjs` output, clean session:
  - before (sample): `hello → The browser tool completed successfully.`
  - after (agent): `/tool add {"n":5} → add returned: 5`, `/tool get {} → get returned: 5`, `hello → echo: hello`, counter 5
  - after a reload the chat comes back from `history()` with only the person's messages and the answers (no contexts)
  - second tab while the first runs: `run_active: chatapp: a run is already active in this session`
  - Stop: `cancelled: the answer was stopped`; no page errors

### What didn't work
- First version of the check: after a Stop, the first tab's next message (`/sleep 4000 first`) answered `echo: slow`. The probe reproduced it alone: `stopped: [cancelled…]`, then `next message "hello": agent: echo: slow`, then `"again": echo: again`; history showed `user: /sleep 3000 slow`, `user: hello`, `assistant: echo: slow`.
- A later run printed `first tab → agent: echo: ` because the check read a partially streamed answer; fixed by waiting until the text stops changing.
- `slop store rm cca` (output suppressed) did not remove the stores; they still date from the first deploy (00:51), so old sessions reappeared. Not a lifecycle bug: they were never deleted. The check now calls `session.delete()` first instead.

### What I learned
- pinocchio `pkg/chatapp/httpapi/server.go:66`: blocks from `BlocksFunc` "stay in the conversation; they are never removed later". slop's `context` is such a block (`ContextField`, `pkg/doors/pages/agent/agent.go:128`), so contexts accumulate.
- pinocchio `toolkit/scripted/scripted.go:182`: the fake engine scripts from "the first user block of the turn's last run of user blocks". A stopped run adds no answer, so the next message joins its run of user blocks and the stopped script replays. A real model sees both messages, so a stopped request can be picked up again: the playbook tells pages to say so in the next context.
- `Session.history()` returns only `ChatMessage` entities (`web/runtime/src/agent.ts:241`): no tool calls, no contexts.
- On a current server `agent` and `sample` share the `sample` cell (`pkg/doors/pages/agent.go:47-52` checks declared and granted), so a sample fallback for "agent is null" only matters on older servers.

### What was tricky to build
- Telling the fake engine's replay apart from a runtime bug: the symptom (the next message gets the previous answer) looks like answer correlation in the runtime. Reading the scripted engine's message selection settled it.

### What warrants a second pair of eyes
- Whether the runtime should mark a stopped message in the conversation itself (an assistant "stopped" block), instead of leaving it to each page's context. That is a pinocchio/slop change, not made here.

### What should be done in the future
- Push `docs/sample-to-agent-playbook` and open a PR (asked the user).
- Use the playbook for Grove's workbench assistant and correct it where that port disagrees.

### Code review instructions
- `git -C <worktree> show 40a8bc1`; `slop help sample-to-agent`.
- Rerun: `SLOP=… SLOP_SERVER=… SLOP_CREDENTIALS=… scripts/01-sample-to-agent-check/deploy.sh apps.localhost:<port>`, then `NODE_PATH=<playwright> node scripts/01-sample-to-agent-check/check.mjs http://apps.localhost:<port>` against `slop serve --local --llm fake`.

### Technical details
- Limits stated, from the reference pages: sample 16 tools, 10 rounds, 150 s per tool, results ≤ 32 KB; agent `maxRounds` 30 (≤ 60), `toolTimeout` 600,000 ms (≤ 1,800,000), results cut at 16,000 characters, `system` ≤ 262,144 bytes, `context` ≤ 65,536 bytes.

## Step 3: Images in the playbook: a look tool

The user asked whether the agent capability takes images. It does not: `session.send` has no images option (`web/runtime/src/agent.ts`) and slop's agent service wires no attachments. pinocchio's chatapp does support image attachments by reference (`pkg/chatapp/attachments.go`, `AttachmentKindImage`; the host stores the bytes), so this is missing plumbing in slop, filed only as a one-line request (`ad2d739`, SLOP3-024 persona findings). I added the workaround the bench already uses (`frames.look`, PR #55) to the playbook and checked it.

### Prompt Context
**User prompt (verbatim):** "does agent not support images? so we can't add images to a conversation when using the agent framework?"

**Assistant interpretation:** Say what is supported, where the limit is, and what to do today.

**Inferred user intent:** Know whether image-heavy apps can move to `agent`.

**Commit (code):** a03f7d6 (after the rebase in step 4) — "slop help sample-to-agent: images through a look tool" (branch `docs/sample-to-agent-playbook`, not pushed).

### Evidence and commits
- `scripts/03-look-tool-probe.mjs` with fixture `scripts/01-sample-to-agent-check/after-look` on the `--llm fake` server: `/tool look {"image":1,…}` → `look returned: "slop is connected."`; a missing image → `look returned: error: there is no attached image 2`; no page errors.

### Noteworthy decisions or failures
- Step 8 of the playbook now leads with the look tool, then "send that message through `sample`", then Pinboard's "name the images as not sent".
- After #55 merged, the line about models without image input was amended to mention `pi.models.vision`, which only exists on main since then.

### Remaining requirements and next action
- Image attachments in agent sessions (upload route, `send(text, {images})`, limits, budget estimate, vision model per run) are not designed; no ticket yet.

## Step 4: #55 merged; local cleanup

The user merged #55 (`c5c6658`, the merge pushed from this session as `b7b1b7c`), asked me to bring the checkout up to date, and to clean up branches and worktrees without pushing. The list of deleted branch tips is in this ticket, so it is recorded here.

### Prompt Context
**User prompt (verbatim):** "ok, i merged main, so you can rebase and check it out locally. any outstanding branches?" then "clean up. no need to push yet"

**Assistant interpretation:** Fast-forward `main`, rebase my branches, list what is outstanding, then remove what is merged, locally only.

**Inferred user intent:** A tidy repository with nothing in flight hidden.

### Evidence and commits
- `git merge --ff-only origin/main` in the main checkout: `main` at `c5c6658`.
- `docs/sample-to-agent-playbook` rebased onto it (`0651d8e`, `a03f7d6`); `go test ./pkg/doc/` passes.
- Test server stopped. Nine merged, clean, idle worktrees removed (under `~/.claude/jobs/…` and this session's scratchpad); eight stale entries pruned. Kept: the main checkout and `~/workspaces/2026-11-02/rag-workbench/slop-computer` (a workspace of the user's).
- 72 local branches deleted: 69 merged into `origin/main` (`task/agent-capability` needed `-D` because it was ahead of its own remote branch, but it is in main), and 3 whose every commit is on main by patch (`git cherry`). Tips saved first to `various/2026-11-28-deleted-branches.txt` (72 lines).

### Noteworthy decisions or failures
- Not deleted: `backup/autostash-2026-11-03` (an autostash with changes not on main), the playbook branch, `task/rag-workbench`.
- Remote branches `origin/task/fast-sites-and-sign-in`, `origin/task/slop3-020-reports` and `origin/task/slop-011-apps-host` are patch-equivalent to main but were left: deleting them is a push.

### Remaining requirements and next action
- Push the playbook branch when the user asks.

## Step 5: The porting analysis, and phase 0: the Grove assistant on an agent session

The user asked for the porting analysis and for the prototype's assistant to become a proper agent. I verified the helpers' load-bearing claims in the code, wrote `design-doc/01-porting-grove-to-slop-analysis-and-plan.md`, and did phase 0: the prototype as `apps/grove` on a branch, with its assistant moved from `sample()` to an agent session. It works with the fake engine and with a real model.

### Prompt Context
**User prompt (verbatim):** "ok, the porting analysis. and porting sampe to agent to have a proper agent."

**Follow-up (verbatim, mid-turn):** "commit the ticket and design doc, but don't push."

**Assistant interpretation:** Write the analysis with verdicts and an order of work; port the prototype's assistant to the agent capability; commit locally, push nothing.

**Inferred user intent:** A decision-ready plan for Grove, and evidence that the agent capability gives the workbench a real agent.

**Commit (code):** 302a9e9 — "apps/grove: the Grove Workbench prototype, as imported (SLOP3-027)"; 6b3ad60 — "apps/grove: the assistant runs on an agent session (SLOP3-027 phase 0)" (branch `task/slop3-027-grove-workbench`, from `c5c6658`; not pushed).

### What I did
- Verified, in the code, the claims the analysis rests on:
  - `eval` exists (`pkg/commands/eval.go:25`, `authz.Program`, in-process `goja.New()`);
  - read-only checks scope (`eval.go:80`) while `app.verb` is read scope, write effect (`pkg/commands/appverbs.go:116`);
  - `eval` sets no effect, so it defaults to read (`pkg/verbs/def.go:94`);
  - `authz.Program` has no level or admin requirement (`pkg/authz/actions.go:67`);
  - `actAs` rebuilds the caller with `PersonAs` (`pkg/doors/actors/modules.go:187-210`), `platform` likewise (`platform.go:33-48`);
  - jsverbs `finalizeVerbs` iterates only `VerbMeta`;
  - `verbFiles` selects by include globs only.
- Checked the design's Part B sketches against the actor runtime: reactors get `store.Commit` with `changes[{kind, key, op}]` (`pkg/store/turn.go:26-50`), so `c.path` is wrong; no `ActionError` in `pkg/actor`; `room`, `db`, `express` and reactors exist as the sketch uses them (`pkg/doc/topics/40-actors.md`).
- Imported the prototype unchanged into `apps/grove` with an `app.json` declaring `agent`; then rewrote `agent.js`'s model path (`getModel`, `evalTool`/`runStep`, `session`, `sendAgent`, `sendSample`, error tables).
- Wrote `scripts/04-grove-agent-check.mjs`, which drives the page through `window.GroveAgent`; ran it on `--llm fake` and on Pi.

### Why
- Phase 0 keeps the in-memory lab, so the agent port is testable now and carries over unchanged to the real lab (G3), where only `eval`'s host changes.
- The `sample` path stays as the fallback so the same files still run as a Claude artifact on claude.ai.
- The session key includes a hash of the system prompt, so a new reference text starts a new session instead of silently keeping the old one.

### What worked
- Fake engine, final run:
  - `1 eval → "questions: 5\nfirst: R"`, session `grove:G-01:amx0152kt71a:default:auto:1hmvo79`;
  - read-only → `GroveError: read-only mode: lab.question() is off`;
  - Ask, approved → `42`;
  - Stop → note `Stopped.`, `stopped: true`;
  - after a reload the thread is found in localStorage (`true`), the session resumes with `fresh: false`, and `history()` lists every message; no page errors.
- Real model (`lunaroute/deepseek-4.1-flash`): two questions answered through `eval` (one step, 29 s; two steps with `wb.select` and `wb.highlight`, 17 s), with `lab:` links. Screenshot: `various/2026-11-28-grove-agent-on-slop-real-model.png`.

### What didn't work
- The first resume test sent to a new thread: after a reload the workbench activates the preset's first (recorded) thread, and sending from a recorded thread opens a new one. The check now reactivates the live thread by id.
- The first real-model run failed: `slop sample run` → `error: upstream_error: The model provider request failed.` Asking the gateway directly: `deepseek-v4-flash 404 {"error":{"code":"INFERENCE_MODEL_NOT_FOUND",…}}`. The local `~/.pi/agent/models.json` lists models the gateway no longer serves. `/v1/models` lists `deepseek-4.1-flash`, `glm-5.3`, `glm-5.3-flash`, `glm-5.3-vision`, …. Switching the tiers to `lunaroute/deepseek-4.1-flash` (which Pi resolves) fixed it.
- After the stopped `/sleep`, the next message answered `echo: slow`: the fake engine's replay (step 2), expected.

### What I learned
- The prototype has no hand-written tool loop: it passes `eval` with an `execute` to `sample`, which loops on the server. What it does by hand is rebuild the thread every message.
- IBM Plex from Google Fonts loads inside slop's page sandbox (only `frame-ancestors` is set).

### What was tricky to build
- Routing: the tool must be registered once per session, but Ask mode and step cards belong to the message in flight. `S.cur = {turn, ctl}` is set by `send` and read by `runStep`; Ask also listens to the call's own `signal`, so a timed-out or stopped run declines the pending step.

### What warrants a second pair of eyes
- `eval` still runs in the page realm in phase 0, so the bypasses in the prototype map (4.6) apply. Fine for an in-memory demo lab; not for a real lab.
- The session key's hash is djb2 over the instructions, including the reference: any edit to `reference.js` starts new sessions (by design).

### What should be done in the future
- The plan in the design doc, section 7, starting with P0 (the two `eval` fixes).
- Update `~/.pi/agent/models.json` for lunaroute's current models (the user's machine; not changed here).

### Code review instructions
- `git show 6b3ad60 -- apps/grove/agent.js` (the port; `302a9e9` is the untouched import).
- Rerun: push `apps/grove` as store `grove`, `slop policy set grove sample @admin on`, mount at `/grove`, then `NODE_PATH=<playwright> node scripts/04-grove-agent-check.mjs http://apps.localhost:<port>/grove` (add `--real` on a server with a model).

### Technical details
- Real-model server config: `llm: pi`, `pi.models.{quick,default,complex}: lunaroute/deepseek-4.1-flash`.

## Step 6: P0: eval's read-only check, its effect, and who may run it

The user approved the plan ("go") and asked for commits at sensible points and a detailed diary. The first milestone is P0, the `eval` fixes, because agents will reach `eval` through MCP. A read-only program could write through `app.verb`, MCP advertised `eval` as read-only, and programs run in the server's own goja runtime with no memory limit. The first two are bugs and are fixed. The third needs worker processes (P1w); meanwhile a setting lets a server keep `eval` to its admins without changing the default.

### Prompt Context
**User prompt (verbatim):** "ok, go. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Follow-up (verbatim, mid-step):** "oen the design doc with md-view view ..." (done: `md-view view …/design-doc/01-porting-grove-to-slop-analysis-and-plan.md`, process 1906292).

**Assistant interpretation:** Carry out the plan in design-doc 01, section 7, in order (P0, P1 with G1, …), committing per milestone on the ticket's branch and writing an investigation-format diary step for each.

**Inferred user intent:** Steady, reviewable progress on Grove with a record a reviewer can follow.

**Commit (code):** 0f7a5ea — "eval: read-only by effect, declared as writing, eval.access (SLOP3-027 P0)" (branch `task/slop3-027-grove-workbench`, not pushed).

### What I did
- `pkg/commands/eval.go`:
  - `Effect: verbs.EffectWrite` on the `eval` definition;
  - the read-only test is now `v.Effect != verbs.EffectRead` (was `v.Scope != verbs.Read`), with the message "%s may write, and this program is read-only";
  - an `eval.access: admins` refusal at the top of `Run`.
- `pkg/config/config.go`:
  - `Config.Eval{Access}`, defaulting to `everyone`;
  - `Load` refuses any other value than `everyone` or `admins`;
  - `(*Config).EvalAdminsOnly()`, which is nil-safe.
- `pkg/commands/env.go`, `commands.go`: `evalEnv` carries `Cfg`.
- Tests:
  - `TestEvalReadOnlyRefusesAppVerb` (Pinboard's `kitchen` board): a read-only program's `slop.app.verb({… 'clip add' …})` is refused and adds no clip; reads still run read-only; the same write without read-only goes through.
  - `TestEvalAccessAdmins`: default and `admins`, as an admin and as a member.
  - The `eval` annotation in `mcp_test.go`.
  - `pkg/config/config_test.go` `TestEvalAccess`.
- Docs:
  - `cli-reference-guide`: read-only covers `app.verb`; `eval.access`.
  - `server-configuration`: the table row and the YAML example.
  - `troubleshooting`: a row for both refusals.

### Why
- Checking the effect is what the design's pseudocode already said (its L263). The scope answers "may this token call it", the effect answers "may it change something".
- A setting rather than a new default: changing who may run `eval` on every server is the user's decision (open question 8 in design-doc 01). The setting makes the safe choice one line on staging and production.
- Keeping `eval`'s scope at read means a read token can still run a program of reads. Each call inside is still checked on its own.

### What worked
- Targeted host tests: `ok github.com/go-go-golems/slop-computer/pkg/host 1.561s` (TestEvalReadOnlyRefusesAppVerb, TestEvalAccessAdmins, TestEvalProgram, TestMCP…, TestPinboardVerbs).
- The new test against the old check fails as it should: `want permission_denied, got 200 map[result:map[logs:[] result:<nil>]]`. With the fix it passes.
- `go test -tags sqlite_fts5 ./...`: exit 0.
- `golangci-lint` on the changed packages: one issue, `pkg/commands/actors.go:640:2: QF1002`, which main already has.

### What didn't work
- My first proof that the test fails without the fix was empty: `git stash` also stashed the new test, so the run printed `[no tests to run]`. I redid it by reverting only the read-only line in `eval.go`.
- The test's first read used `slop.docs.get(…).data.title` and failed with `TypeError: Cannot read property 'title' of undefined`: `docs.get` has no `.data`. The test now returns the document.

### What I learned
- An unauthenticated request never reaches a verb: `apiPrincipal` answers 401 when `Sessions.Principal` finds no session or token (`pkg/doors/api/api.go:30-35`, `pkg/doors/web/web.go:59-62`). So `callable`'s rule that lets guests call read-scoped verbs does not open `eval` to anonymous callers; the exposure is anyone signed in.
- `verbs.Def` derives the MCP `readOnlyHint` from the effect alone (`pkg/verbs/def.go:387`).

### What was tricky to build
- Nothing structural. The subtle point is that `app.verb` cannot say whether a particular app verb writes (app verbs declare no effect), so a read-only program now refuses every app verb, read-only ones included. That is the safe direction, and the docs say so.

### What warrants a second pair of eyes
- `eval.access: admins` checks `p.IsAdmin()`. For a token that means an admin-scoped token. An admin's ordinary read/write token is refused, which is the same rule other admin verbs follow.
- Read-only refusing all app verbs could surprise someone using `eval --read-only` to run an app's report verb.

### What should be done in the future
- P1w: worker processes, then `eval.access` can stay at `everyone` everywhere.
- Set `eval.access: admins` on staging and production if members there are not all trusted (the user's call).

### Code review instructions
- `git show 0f7a5ea`, starting with `pkg/commands/eval.go` and `pkg/config/config.go`.
- `go test -tags sqlite_fts5 -run 'TestEvalReadOnlyRefusesAppVerb|TestEvalAccessAdmins|TestMCP' ./pkg/host/` and `go test ./pkg/config/`.

### Technical details
- `slop.yaml`: `eval: {access: admins}`. Refusal: `permission_denied: eval is for admins on this server (eval.access: admins)`.

## Step 7: P1: ctx.visitor.via

The second milestone is the one platform feature Grove's first layer needs: an actor must see which door and which credential its caller used. With that it can attribute a result to the agent's token and keep `adopt` to a person in the page. `ctx.visitor.via` is now `{door, kind, token, tokenName}`. Building it turned up an impersonation hole in `actor.call --as`, which is now closed.

### Prompt Context
**User prompt (verbatim):** see step 6 ("ok, go. commit at appropriate intervals and keep a detailed diary as you work …").

**Assistant interpretation:** Next milestone of design-doc 01 §7: P1.

**Inferred user intent:** As in step 6.

**Commit (code):** 9e707bf — "actors: ctx.visitor.via, the door and the credential (SLOP3-027 P1)" (branch `task/slop3-027-grove-workbench`, not pushed).

### What I did
- Traced every place an actor event is made, and the `via` label each gets:
  - `actor.call` passes `p.ViaLabel()`, e.g. `cli:tok_…`, `mcp:tok_…`, `eval:tok_…`, `verb:tok_…`, `office`, or `cli (as …, by …)` for `--as`;
  - page RPC passes `page`;
  - routes pass kind `http`, via `http`;
  - another store's actor passes `store:<id>`;
  - alarms pass `alarm` or `alarm fire`, setup `activate`, reactors `reactor`;
  - continuations copy the parent's.
- `pkg/actor`:
  - `Visitor` gains `Cred`, `TokenID`, `TokenName` (all `json:"-"`), plus `Via *Via`, which is set only on the copy `ctxObject` gives the handler.
  - `viaOf(ev, seen)` reads the door from the root event (`door()`) and the kind from `Cred`.
  - `(*Visitor).CameWith(p)` fills the credential; `VisitorOf` uses it, and `storeVisitor` and the store-to-store visitor set `Cred: "store"`.
  - `Seen` also clears `TokenName` without the `profile` scope.
- `access.Principal.TokenName`, set where bearer tokens are resolved: `doors/web/web.go:56` and `doors/pages/apitoken.go:41`.
- `commands/actors.go`: `--as` calls `vis.CameWith(p)`, so the visitor keeps the admin's credential.
- `actor.d.ts`: `Visitor.via: VisitorVia`. The drift test's shape actor lists `VisitorVia`.
- Docs: `40-actors.md` gains a `ctx.visitor.via` subsection, with the kinds and doors table and the person-only pattern.
- Tests:
  - `pkg/actor/via_test.go` `TestViaOf`: door names, a continuation of a route, `--as`, another store's actor.
  - `pkg/host/visitor_via_test.go` `TestVisitorVia`: `/api/v1` with a token; the same with `X-Slop-Via: cli`; MCP `actor_call`; `eval`; `--as anonymous`; `--as ada@…`; a signed-in page; a page as a guest; a reactor; an app without `profile`.

### Why
- The door comes from the event's label and not from the principal, because routes, reactors, alarms and setup have no principal door, and continuations must report their root's door.
- `via` is added only in `ctxObject`. The `Visitor` that `views.go:957` sends to pages stays as it was, so pages learn nothing new.
- Hiding `tokenName` without `profile` follows `name`: people name tokens after machines and projects.

### What worked
- `go test -tags sqlite_fts5 ./...`: exit 0. `TestVisitorVia` and `TestActorTypesDrift`: `ok … 0.268s`.
- `golangci-lint` on the touched packages: only issues main already has (`manager.go nonamedreturns`, `actors.go QF1002`; confirmed on main at lines 612 and 640).

### What didn't work
- First run of `TestVisitorVia`:
  - `page, anonymous: via = map[door:page kind:session …]; want … kind anonymous`. A visitor who is not signed in gets a guest account with a browser session, so `session` is right; `ctx.visitor.guest` tells them apart. The test and docs now say so. `anonymous` is only for a visitor with no id.
  - `reactor: via = map[at:… body:map[door:reactor kind:store …] by:store:via …]`: my test read the document wrong; `docs.get` returns `body`.
- The first `40-actors.md` draft said `slop token new --name`; the CLI takes the name as a positional argument (`slop token new <name>`).

### What I learned
- `actor.call --as <person>` builds `access.PersonPrincipal(p, "")` (`commands/access.go:22-41`), a user principal. With `kind` taken from it, an agent holding an admin token could pass any `kind === 'session'` check by calling `--as` the person. `CameWith(p)` after `VisitorOf(ctx, caller, …)` keeps the admin's token as the credential while the level, audience and LLM access stay the person's.
- `--as anonymous` now reports `kind: token` with the admin's token. "Anonymous" describes the visitor (`id` empty), not the credential.

### What was tricky to build
- Continuations: a handler that awaits resumes in a `cont` event whose `via` is copied but whose kind is `cont`. Taking the door from `kind == "http"` on the event itself would have turned a route into `http` after its first await. `viaOf` walks `parent` to the root.

### What warrants a second pair of eyes
- `door` passes unknown labels through as they are (after cutting at `:` or a space). A new door with a new label shows up as itself, not as `http`.
- `TokenName` now rides on every token principal, including into `eval` and `app.verb`'s inner principals (`inner := *p`). It is not logged anywhere new.

### What should be done in the future
- P2b: `kind: 'delegate'` and `ctx.visitor.delegate`.
- G1 uses `via.kind === 'session'` for `adopt` and `via.token` as the key for registered identities.

### Code review instructions
- `git show 9e707bf -- pkg/actor/actor.go pkg/actor/manager.go pkg/commands/actors.go` first.
- `go test -tags sqlite_fts5 -run 'TestVisitorVia|TestActorTypesDrift' ./pkg/host/ && go test -run TestViaOf ./pkg/actor/`.

### Technical details
- `ctx.visitor.via` for a CLI call: `{door: "cli", kind: "token", token: "tok_…", tokenName: "laptop"}`; for a page: `{door: "page", kind: "session", token: null, tokenName: null}`; for a reactor: `{door: "reactor", kind: "store", …}`.
