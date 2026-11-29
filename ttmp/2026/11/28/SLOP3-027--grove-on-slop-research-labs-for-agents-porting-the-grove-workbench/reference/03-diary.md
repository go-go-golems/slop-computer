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

## Step 8: G1, part 1: Grove's rules, operations, actor and backlog importer

G1 is Grove's first layer as a real app: the lab in documents, an actor with one operation table, the client library, and the backlog importer. This step builds and tests everything below the CLI verbs, in Node over an in-memory store. The compiler workbench's real `BACKLOG.md` imports through the real operation table with no check errors. The verbs and the end-to-end gate on a server are step 9.

### Prompt Context
**User prompt (verbatim):** see step 6. While this step ran:
- "why does the gate need that?"
- "t's in ~/code/wesen/2026-11-24--compiler-workbench but we are currently working on it."
- "you can open a worktree if you want"
- "continue"
- "save tepmorary scripts in the scripts/ folder of the ticket so we can track your steps, and don't forget to commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:**
- The backlog is a gate input, not a dependency. Read it without touching the user's checkout, freeze a copy, and keep the user's research out of the app's tree.
- Put every ad-hoc script in `scripts/`.

**Inferred user intent:** Progress on G1 that can be followed step by step, without disturbing the compiler workbench while it is being edited.

**Commit (code):** ff3ec83 — "apps/grove: layer 1 rules, operations, actor and backlog importer (SLOP3-027 G1)" (branch `task/slop3-027-grove-workbench`, not pushed).

### What I did
- Answered why the gate needs the backlog: the design doc's G1 gate (§17.1, L1666) is "the compiler workbench's backlog imports and exports to a TREE.md you accept". It is test data from a real backlog, so it does not need the live file.
- Read the committed backlog without a worktree or any change in the user's checkout:
  - `git show e53b255:BACKLOG.md` (HEAD, 2026-11-28 01:49; `git status` showed no local edits to it);
  - frozen as `sources/compiler-workbench/BACKLOG-e53b255.md` (541 lines, sha256 `ba50a03ec2637a15…`).
- Read design §8–§11 and §14 in full, and the prototype's layer 1 (`grove-core.js` L1–170, L344–523).
- Checked the platform for each design assumption:
  - actors `require` files of the tree;
  - verbs `require` only files their `include` matches;
  - verbs cannot read files (no file field types, no `fs`);
  - `db` has rules but no `indexes`;
  - `write: "self"` exists ("only through an action");
  - an unlimited query returns every document (`MaxQueryLimit` caps only `limit()`);
  - thrown errors keep `.code` and `.extra` (`pkg/actor/actor.go:989-995`);
  - a commit's revision is `max(rev) + 1` (`pkg/store/turn.go:86`).
- Wrote the app's library and actor:
  - `apps/grove/lib/rules.js`: model, rules, flags, views, export, check, transactions;
  - `lib/ops.js`: the operation table, `identify`, argument checks, plans, `lab.import`, dispatch;
  - `actor.js`: `call` and `adopt`, the model cache and the flags reactor;
  - `lib/grove.js`: the client library and plans;
  - `lib/backlog.js`: the parser.
- `app.json`: the actor; every Grove collection gets `write: "self"`; `type: grove`.
- Tests: `test/ops.test.cjs` (8 tests, `node --test`) over an in-memory store, with a made-up `test/testdata/BACKLOG.md` in the real format.
- Ticket scripts:
  - `scripts/05-backlog-to-tree.cjs`: the real backlog → in-memory lab → `various/g1-backlog-import/{TREE.md, pages-T6.md, import-summary.json}`;
  - `scripts/06-backlog-parse-probe.cjs`: the parser probe I had first run inline with `node -e`, saved after the user's reminder.

### Why
- **`write: "self"` instead of the design's `write: "owner"`.** In G1 an agent holds one of its person's tokens, which has the owner's level. With `owner` rules it could `docs.set` a record and bypass the actor. `self` leaves the actor as the only writer.
- **Identities registered in the lab.** The registry (`identities/<token id>`, written by a person or a coordinator) stands in for P2b's delegate claims. It gives roles, scopes and disclosure now, and later becomes the claims' fallback. It is attribution and discipline, not containment: the token can still do anything its person can elsewhere on slop. That limit is stated in the commit and must be in the docs.
- **The importer parses on the caller's side and sends a plan.** Verbs cannot read files, so the CLI verb (step 9) will take the text, and the parser is a library both the verb and the tests load.
- **The user's backlog stays out of `apps/`.** The app's test uses a backlog I wrote in the same format. The real snapshot stays in the ticket, for the gate.
- **The model cache follows the revision.** Our own commit is `ctx.rev + 1`; any other write (an import, an owner's direct edit) moves the head past that, and the next turn reloads. The Node test "the model reloads after a write from outside the actor" checks it.

### What worked
- `node --test apps/grove/test/ops.test.cjs`: 8/8 pass:
  - import dry then real, then export;
  - who is calling;
  - identity disclosure, scope and role;
  - adoption by session, with the lineage refusal;
  - flags;
  - records, correction and the field whitelist;
  - plans: references, dry runs, all or nothing;
  - reloading after an outside write.
- Real backlog (`scripts/05`):
  - parsed: `{"questions":79,"links":26,"directions":2,"settled":38}`;
  - applied: `{"config.set":1,"question.put":79,"record.add":38,"link.add":26,"direction.add":2}`;
  - states: `idea 19, done 38, queued 6, prep 3, decision 3, ready 8, running 2`;
  - `checkErrors: 0, warnings: 0`.
- `TREE.md` (excerpt): `├─ T6  exact tiled contractions with a schedule IR, against cuBLAS  · done`, `├─ F1  one cross-engine check  · ready`.

### What didn't work
- `node --test test/` → `Error: Cannot find module '…/apps/grove/test'`. This Node needs the file path (`node --test test/ops.test.cjs`).
- First run: `AssertionError … actual: 6, expected: 3` in the import test. A second import duplicated every imported decision, and its `question.put` (state `idea` for done items, before the decision) would have unsettled them. Fixed in `rules.js`:
  - an imported decision on a question already settled by import returns the existing one;
  - an import's `question.put` does not change a settled question's state.
- The first `fields()` in the parser treated `  - **The gap:** …` (a bold label one level down, inside "What we know") as a new field. Only italic labels one level down (`  - _Needed:_`) start fields now, which is how the F and M items write them.

### What I learned
- The backlog has four shapes of item:
  - index rows, where ranges like `F1–F41` stand for items defined below;
  - `### ID: title _(status)_` headings;
  - bullets `- **F23: title** _(status)_. prose`;
  - section-only items like R3, which are not in the index.
- Its directions are `### Title (person, YYYY-MM-DD)` headings.
- The index's status can be newer than the heading's: T6's heading says "queued third", the index says "done (IRWB-033 …)". The importer prefers the index.

### What was tricky to build
- **Lineage independence.** A contributor entry stores its ancestors at filing time (`lineage` without its own id), so a later change in the registry does not rewrite history. `dependence(result, review)` refuses the same id, or a reviewer whose ancestors include the result's author. An ancestor's review counts (design 12.4); the test covers both directions.
- **Plans.** A plan runs against one transaction copy of the model. A step that fails leaves no writes (nothing is applied until the end), and `$ref` resolves against earlier steps' results. `adopt` and nested plans are refused as steps.

### What warrants a second pair of eyes
- `write: "self"` also stops the owner from fixing a document by hand; repairs go through operations (or a new `lab.repair`). `lab.check` reports what is broken.
- The root and section questions import in the `idea` state. A `track` or `background` state for containers may read better in `TREE.md`; that is the user's call when they review it.
- A person's own unregistered token counts as the person for everything except adoption. An agent run with such a token files as the person, with `ai_use: none`. The docs (step 9) must say: register the agent's token, or give it its own account.

### What should be done in the future
- Step 9: verbs, Go host test with the gate on a server, and docs.
- G3a: the page on the real lab (the prototype still runs its in-memory lab).

### Code review instructions
- `git show ff3ec83 -- apps/grove/lib/ops.js apps/grove/lib/rules.js apps/grove/actor.js`.
- `node --test apps/grove/test/ops.test.cjs`; `node <ticket>/scripts/05-backlog-to-tree.cjs apps/grove <ticket>/sources/compiler-workbench/BACKLOG-e53b255.md /tmp/out`.

### Technical details
- Documents:
  - `lab/config` and `lab/seq`;
  - `q/<id>`, `records/r0001…`, `withdrawals/<record>`;
  - `links/<origin>~<verb>~<target>` (readable keys; the design's SHA-256 is not available in goja without a module);
  - `directions/<id>`, `identities/<tok_…>`, `flags/<question>`.

## Step 9: G1, part 2: the verbs, the gate on a server and through the CLI, the README

This step finishes G1. Grove has CLI verbs (also MCP tools), a Go host test runs the whole layer-1 story through `app.verb`, and the gate passes through the real CLI: the compiler workbench's real backlog imports with `slop on lab-cw lab import-backlog` and exports to `TREE.md`. That `TREE.md` is the one the design asks the user to accept (`various/g1-cli-gate/TREE.md`).

### Prompt Context
**User prompt (verbatim):** see steps 6 and 8.

**Assistant interpretation:** Finish G1 to its gate: verbs, server-side tests, the CLI run, docs. Ad-hoc scripts go in `scripts/`.

**Inferred user intent:** A working Grove layer 1 the user can try on their own backlog.

**Commit (code):**
- 414f310 — "apps/grove: CLI verbs and the layer 1 gate on a server (SLOP3-027 G1)";
- 7bc3e20 — "apps/grove: README for layer 1 …".

Both are on `task/slop3-027-grove-workbench`, not pushed.

### What I did
- `apps/grove/verbs/`: `q.js`, `rec.js`, `link.js`, `identity.js`, `direction.js`, `lab.js`, plus `lib/cli.js` (the library over the board, an error's fix in the message, flat rows). The manifest gains `slop.verbs` (alias `grove`, include `verbs/*.js` and `lib/*.js`, title `lab/config`).
- `pkg/host/grove_test.go` `TestGroveLayerOne`, through `app.verb`:
  - the test backlog imports dry, then applied, and exports;
  - an agent token registered as `IRWB-033-B` (implementation, on T2, disclosing gpt-6.2-astra in Codex CLI) files a result;
  - that token is refused a review, a result on T3, and a direct `docs.set` of a record; the owner is refused a direct `docs.set` that settles `q/T2`;
  - a reviewer identity reproduces the result, and the person decides;
  - `flags/T2` becomes `["decision-waiting"]`;
  - adopt is refused from the cell and from the person's own token ("sessions only"), and works through page RPC `slop.call adopt` in the person's session;
  - `flags/T2` becomes `[]`, and the tree shows `T2 … · done`;
  - `app.tools` lists `grove_rec_add`, `grove_q_ls`, `grove_lab_export`.
- `scripts/07-cli-gate.sh` (and `07-approve-device-login.mjs`, copied from SLOP3-025):
  - a local server on :18497, the CLI logged in by device code;
  - `apps/grove` pushed, `lab-cw` created;
  - the real backlog imported dry then `--apply`;
  - `lab export`, `lab check`, `q ls --state ready`, `lab brief T6`, `lab whoami`, `slop grove lab-cw q show T6` and a refused `q adopt`.
  - Outputs are in `various/g1-cli-gate/`.
- `apps/grove/README.md`: making a lab, the verbs, who may do what, independence, what registration is not, the operations from code, the files.
- Corrected the P1 docs (`40-actors.md`, `actor.d.ts`, the `Via` comment). An app verb's calls keep the door the verb was reached by, as in `pkg/commands/appverbs.go:225` (`if inner.Via == "" { inner.Via = "verb" }`).

### Why
- The host test drives `app.verb`, the path MCP clients and the CLI's server-side verbs take, so it exercises the verbs' JavaScript in slop's own runtime. The CLI script adds what only the real CLI does: downloading the verbs, running them locally, and argument parsing, including 59 KB of `--text`.
- Adoption in the test goes through the page RPC because that is the person's session. It is the only caller that passes adoption by default.

### What worked
- `go test -tags sqlite_fts5 ./...`: exit 0. `TestGroveLayerOne`: `ok … 0.759s`. `node --test apps/grove/test/ops.test.cjs`: 8/8.
- CLI gate:
  - dry: `{"dry":true,"steps":146,"counts":{"config.set":1,"direction.add":2,"link.add":26,"question.put":79,"record.add":38},"writes":147,"errors":0}`;
  - applied: the same counts;
  - `lab check`: `[]`.
- `TREE.md` from the server is identical, below its header, to the offline import (`diff` of `various/g1-cli-gate/TREE.md` and `various/g1-backlog-import/TREE.md`, from line 5).
- The refusal as the CLI prints it: `error: permission_denied: adopt is for a person in the page: this lab adopts from sessions only`.
- `lab whoami` from the CLI: `{"kind":"person","label":"Admin","role":"person","session":false,"via":"cli:tok_6a13…"}`.
- The `slop grove` alias worked on first use (`q-show-T6-via-alias.json` holds T6).

### What didn't work
- `TestGroveLayerOne` failed three times on my expectations, not on Grove:
  - I expected 17 questions where the test backlog has 15;
  - I expected `via` to start with `verb:`; `app.verb` keeps the caller's door, `http:` here;
  - I called `mount.set` with Ada's token: `403 … mount.set is for admins`. The test now mounts as admin.
- `07-cli-gate.sh` first failed in the device login: the Playwright found on `NODE_PATH` (hypercard-react, 1.58.2) has no matching browser download. `CHROME=/usr/bin/google-chrome` fixed it; the script now says so.
- `jq '{dry, …}' import-dry.json` → `Cannot index array with string "dry"`: glaze wraps a verb's result in a list of rows. `.[0]` reads it.
- The README's first draft said `slop actor call lab-cw call '{…}'`; that verb takes no JSON. It is `slop call lab-cw call '{…}'` (`slop call <store> <action> [json]`).

### What I learned
- `app.verb` keeps the outer principal's `Via` (`appverbs.go:225`), so a verb reached over MCP files records with `via: mcp:tok_…`. That is the better attribution, and the P1 docs now say it.
- `slop on <store>` and the alias both work in a fresh credentials directory; the alias needed no learning step here.

### What was tricky to build
- Finding an agent token's id from the test: `actor.call {op: whoami}` returns `via: http:tok_…`, the token id the actor saw. That is also the id to register.

### What warrants a second pair of eyes
- `write: self` on `identities/` means only the actor writes registrations. That is right, but an owner who wants to see the raw documents still can, since reads are `view`.
- `TREE.md` puts containers (the root, `T`, `TY`, `F`, `M`) in state `idea`. Whether the user accepts that form is the gate's last step.

### What should be done in the future
- The user reviews `various/g1-cli-gate/TREE.md` (the gate's "a TREE.md you accept").
- Next milestone: P2a (narrow tokens), then G3a (the page on the real lab).

### Code review instructions
- `git show 414f310 -- apps/grove/verbs apps/grove/lib/cli.js pkg/host/grove_test.go`.
- `go test -tags sqlite_fts5 -run TestGroveLayerOne ./pkg/host/`.
- `CHROME=/usr/bin/google-chrome NODE_PATH=<dir with playwright> scripts/07-cli-gate.sh <checkout> sources/compiler-workbench/BACKLOG-e53b255.md /tmp/out /tmp/scratch`.

### Technical details
- `docmgr doctor --ticket SLOP3-027` reports the exports (`TREE.md`, `brief-T6.md`, `pages-T6.md`) as documents without frontmatter. They must stay as Grove wrote them; `--ignore-dir` and path globs did not exclude them, but name globs do: `docmgr doctor --ticket SLOP3-027 --ignore-glob TREE.md --ignore-glob brief-T6.md --ignore-glob pages-T6.md` → all checks pass. I left the shared `ttmp/.docmgrignore` alone.
- Gate outputs in `various/g1-cli-gate/`:
  - `import-dry.json`, `import.json`, `TREE.md`, `check.json`;
  - `q-ls-ready.txt` (8 ready: F1, F9, F15, F22, F28, F40, F41, M5);
  - `brief-T6.md`, `whoami.json`, `adopt-from-cli.txt`, `push.txt` (24 files).

## Step 10: Groups in the tree; a local workbench to look at

The user agreed to show groups differently ("ok yeah whatever") and asked to see the workbench running. I added a group state and started a local server with the app, the imported backlog and real models. The page still runs the prototype's in-memory example labs (wiring it to `lab-cw` is G3a), and its assistant answers on an agent session.

### Prompt Context
**User prompt (verbatim):** "what's this: Decision for you: - Do you accept various/g1-cli-gate/TREE.md? …" then "ok yeah whatever. Can i see a local grove workbench running ?"

**Assistant interpretation:** Explain the gate's acceptance step, apply the proposed group display, and run the workbench locally for the user to open.

**Inferred user intent:** See the thing, not read about it.

**Commit (code):** 29fd2e9 — "apps/grove: a group state for tracks; the tree shows 'N of M done' for groups".

### What I did
- `config.group` (default `null`, checked against the states by `config.set`); `treeLines` prints `N of M <settled>` for a question in that state, counting the non-group questions under it. The backlog importer adds the state `track` and gives it to the root and the sections. Tests updated (Node: `· 2 of 5 done`; Go: the same line).
- `scripts/08-serve-workbench.sh`: a server on :18498 with `llm: pi`, every tier `lunaroute/deepseek-4.1-flash`, data in the scratchpad.
- `scripts/08-setup-workbench.sh`: logs the CLI in, pushes the app, imports the backlog into `lab-cw` (applied), mounts `/lab-cw`, sets `policy grove sample @admin on` and `llm @admin on --budget 500000`.
- `scripts/09-workbench-shot.mjs`: signs in and takes a screenshot → `various/2026-11-28-grove-workbench-local.png`.

### What worked
- `node --test`: 8/8; `TestGroveLayerOne`: ok.
- The import on the new server: `{"config.set":1,"direction.add":2,"link.add":26,"question.put":79,"record.add":38}`.
- `slop grove lab-cw q tree`: `CW … · 38 of 74 done`, `├─ T  Tensor track (IRWB-019)  · 8 of 19 done`.
- The screenshot: preset G-01 with a recorded thread; frames `["Grove Workbench","Grove Workbench"]`, `errors: []`.

### What didn't work
- Nothing new.

### What I learned
- The prototype ships five compiler-workbench presets (C-01 "The backlog as a tree" to C-05). C-01 is the closest to the imported `lab-cw` until G3a.

### What was tricky to build
- Nothing; the scripts reuse 07's login.

### What warrants a second pair of eyes
- The server keeps running in the background of this session (task `bcoiezlrh`) until it is stopped.

### What should be done in the future
- G3a: the page reads `lab-cw` instead of a preset.

### Code review instructions
- `git show 29fd2e9`.

### Technical details
- Open `http://apps.localhost:18498/lab-cw` and sign in as `admin@example.com`.
- CLI against that server: `SLOP_CREDENTIALS=<scratch>/workbench/creds.json SLOP_SERVER=http://slop.localhost:18498 XDG_CONFIG_HOME=<scratch>/workbench/config slop grove lab-cw …`.

## Step 11: A research agent on a new lab, end to end

The user asked how a research agent works on a Grove board, and whether new boards can be made with an id for agents to post to. Yes. I fixed the one gap that blocked a brand-new lab (`q add` required `--parent`) and ran the whole flow on the local server: a new lab, a token minted and registered for the agent, the agent posting through the CLI and MCP, and its refusals.

### Prompt Context
**User prompt (verbatim):** "how can a research agent work on a grove board? can we create new grove boards and give them an id and then agents can post to it?"

**Assistant interpretation:** Show, on the running server, the steps from an empty lab to an agent's attributed records, and say what is still missing.

**Inferred user intent:** Start using Grove with their own agents.

**Commit (code):** 5f1253a — "apps/grove: q add without --parent makes a top-level question".

### What I did
- Checked:
  - an agent can run the CLI with its own token (`SLOP_TOKEN`, `pkg/client/client.go:109`; documented in `cli-reference-guide`);
  - `q add` required `--parent`, so a new lab could not get its first question. Made it optional; README updated.
- Pushed the fix to the running server (`slop push apps/grove --store grove`: version 2).
- `scripts/10-agent-posts-demo.sh` (secrets only in variables; the transcript masks `slp_…`), transcript in `various/g1-agent-demo/transcript.txt`:
  1. You make the lab and two questions:
     - `store new lab-demo --app grove --type grove`;
     - `lab set --value title=…`;
     - `q add R`;
     - `q add R1 --parent R`.
  2. You mint and register the agent's token:
     - `token new research-agent-lab-demo --days 1 -o json` (id and secret);
     - `identity register tok_… --name CELL-A --role research --questions R --subtree --provider Anthropic --model "Claude Opus 5.5" --client "Claude Code"`.
  3. The agent, with `SLOP_TOKEN=<secret>`:
     - `lab whoami` shows identity CELL-A, research, on R and under it;
     - `lab brief R1`;
     - `rec add attempt R1 … --phase started` → r0001;
     - `rec add result R1 … --claims fpr=0.0082 --source notes/bloom.md#fpr` → r0002;
     - the same agent over MCP, `tools/call grove_rec_add` with `Authorization: Bearer` → r0003.
  4. The agent is refused:
     - a review: `the role 'research' may not file a review`;
     - a question of its own: `the role 'research' may not run question.put`;
     - adopting: `adopt is for a person; CELL-A is a registered research`.
  5. You: `rec ls`; `rec show r0002`, which has CELL-A, the disclosed Claude Opus 5.5 / Claude Code, and `via: cli:tok_…`; then `token rm`.

### Why
- One script, run against the live server, answers the question with real output rather than a description, and stays rerunnable.

### What worked
- Everything above; transcript checked: `grep -c "slp_[A-Za-z0-9]\{10\}"` → 0.

### What didn't work
- Before the script, I printed `slop token new probe-shape -o json` to learn its shape. My `jq` masked `.secret`, but the secret is in `.token`, so it went to the terminal. The token was on the local test server only; I revoked it at once (`slop token rm tok_ff8b5021ba3dd7378f208af6` → `revoked`). The demo script keeps secrets in variables and masks them in the transcript.

### What I learned
- `slop token new -o json` → `{"info": {"id", "name", "person", "scopes", "expiresAt", …}, "token": "slp_…"}`.
- The MCP door needs no `initialize` for a `tools/call`; the result's `structuredContent` is the verb's `{output, result}`.

### What was tricky to build
- Nothing beyond the secret handling.

### What warrants a second pair of eyes
- The error message "is a registered research" reads oddly ("a registered research identity" would be better).

### What should be done in the future
- Adoption from the page needs G3a. Until then the person adopts from the CLI after `lab set --value adopters=people`.
- A "brief for an agent" text that includes these setup commands (`lab onboard <q>`?) would save every orchestrator from writing it.

### Code review instructions
- `git show 5f1253a`; read `various/g1-agent-demo/transcript.txt`.

### Technical details
- MCP for an agent: `claude mcp add --transport http slop http://slop.localhost:18498/mcp --header "Authorization: Bearer $GROVE_TOKEN"`; tools `grove_rec_add`, `grove_q_ls`, `grove_lab_brief`, …, each taking `store`.

## Step 12: The plan, after SLOP3-028

SLOP3-028 designed one `Principal` built from grants and delegates; it takes over this plan's P2a (narrow tokens) and P2b (delegate trees, claims) and replaces Grove's lab-local identity registry with delegate claims. The plan (design-doc 01, "After SLOP3-028") now maps each milestone to its SLOP3-028 phase and sets the order: SLOP3-028 phases 0-7 first, on a branch stacked on this one, then a project report, then persona testing of Grove.

### Prompt Context
**User prompt (verbatim):** "yes, update. Then build the whole thing. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Point P2a/P2b at SLOP3-028, then implement SLOP3-028.

**Inferred user intent:** One plan across both tickets, then the build.

**Commit (code):** N/A (ticket docs)

### What I did
- Added "After SLOP3-028" to design-doc 01 section 7; marked P2a and P2b as moved; added a persona-testing task.

### Why
- Two tickets would otherwise each claim narrow tokens and delegate trees.

### What worked
- The mapping is one-to-one except Grove's identity registry, which SLOP3-028 phase 7 replaces.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether G3a should wait for SLOP3-028 at all; it does not depend on it.

### What should be done in the future
- After SLOP3-028: persona testing (task added).

### Code review instructions
- design-doc 01, section 7, "After SLOP3-028".

### Technical details
- SLOP3-028 branch will be stacked on `task/slop3-027-grove-workbench` (`5f1253a`); origin/main is still `c5c6658`.

## Step 13: Persona testing g-1..g-5, G3a and G3b, and five fix passes

Grove was tested by coding agents playing for simulated researchers in five rounds (g-1 to g-5, deepseek-4.1-flash and from g-2 also glm-5.3), each followed by a fix pass on PR #60; G3a (the page on the real lab) and G3b (the assistant's sandbox) were built in between. Every scenario now meets its goal with both models; the rounds found and closed two containment bugs and a consent bypass.

### Prompt Context
**User prompt (verbatim):** (see SLOP3-028 diary step 9: "Then 027, exercise using cosplay persona testing …") and "then continue with 027"

**Assistant interpretation:** Build a Grove persona harness from SLOP3-026's, run rounds, fix what they find, repeat.

**Inferred user intent:** Grove usable by real researchers' agents without reading source, and safe.

**Commit (code):** 2c7eb7f … 5230bc4 on task/slop3-028-one-principal (25 commits after 3dabfca), PR #60

### What I did
- Subagents: one tester (harness, rounds, findings: reference/06, 07, 09, 12, 13, 14), one fixer (five passes: reference/08), one each for G3a (reference/10) and G3b (reference/11). I reviewed each report, reran the suite before every push, scanned every commit for secrets, and froze each round's binary in a detached worktree (/home/manuel/code/wesen/slop-worktrees/g3-binary) so fixes could proceed in parallel.
- Redirected or tightened: G3-0 follow-ups (explicit login mark instead of recognising logins by shape; no account probing through explain), confirm.approve made session-only before G3a, lab overview reading data instead of check's wording, the harness's model key moved out of the box after two exposures.

### Why
- Persona rounds test the help and the product from the outside; the source is withheld so every source read is a measured gap.

### What worked
- Deepseek, five scenarios shared since g-1: commands 350 → 264 → 204 (g-3); source reads 24 → 13 → 10; strings on the binary 12 → 0.
- Held-out scenarios passed with both models each round they were introduced (coordinator-team, adopt-in-page, page-assistant, page-assistant-adopt).

### What didn't work
- The model key inside the box: agents printed it twice (g-3, g-5). Fixed by a forwarder outside the box (adad8d5); the key should be rotated.
- Many low scores were the tester's (TD-1 … TD-21), as SLOP3-026 warned.

### What I learned
- The worst bugs came from an agent doing what a person asked, not from an attacker: G3-0 (any delegate could revoke the person's others) was found by an agent asked for containment.

### What was tricky to build
- Rules that slop cannot judge (claims, independence) must be checked by the app and surfaced before filing (dry runs), or agents learn them by trial in the person's lab.

### What warrants a second pair of eyes
- PR #60 as a whole; the via:'agent' tag's trust argument; lab overview's attention read.

### What should be done in the future
- See tasks.md's open item; G2 (runs, matrices) and P1w remain.

### Code review instructions
- gh pr view 60; reference/14 (closing summary of g-1..g-5).

### Technical details
- Binaries: slop-g1 … slop-g5 in the session scratchpad; harness scripts/11-persona-grove (runs/ not committed).
