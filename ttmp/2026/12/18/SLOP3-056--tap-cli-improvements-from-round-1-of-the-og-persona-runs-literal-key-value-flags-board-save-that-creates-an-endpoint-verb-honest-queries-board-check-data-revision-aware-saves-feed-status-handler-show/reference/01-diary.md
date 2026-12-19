---
Title: Diary
Ticket: SLOP3-056
Status: active
Topics:
    - cli
    - apps
    - agents
    - experiment
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-18T22:57:40.568984198-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Record how SLOP3-056 (the Tap CLI improvements from round 1 of the OG persona runs) is designed, built and measured: what was read, decided, tried and failed, with the commands and the evidence, and how to check each step.

## Step 1: The ticket and the intern guide

The user asked for a ticket for the improvements astra ranked after round 1, an intern-level guide, an upload to reMarkable, then the implementation with this diary, then round 2. I read the code each improvement touches (Tap's verbs, its query compiler and handler runner, its actor, the page, the page agent; slop's verb runner, the documents API, mounts and `store.show`) before writing anything, because several improvements depend on what a delegate is allowed to see. The guide (`design-doc/01-…`) explains slop and Tap from the ground up, then gives each of the fourteen changes its evidence, cause, design, pseudocode, files and test. It is uploaded.

Reading the code corrected two conclusions of the round 1 synthesis, and changed one design.

### Prompt Context

**User prompt (verbatim):** "Do we have a ticket for the CLI improvements already? did you write them down (the ones from astra judge)? What's planned?" · "ok, create the ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable. then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). Then run round 2"

**Assistant interpretation:** A new ticket (SLOP3-056) with the guide, uploaded; then the twelve improvements and the two checker-found defects, each proved by a test that fails first, committed on PR #72's branch; then round 2 on the new build and its comparison with round 1.

**Inferred user intent:** Turn the round 1 findings into shipped fixes with a recorded origin, and measure whether they helped.

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-056 …`; a design doc and this diary; 17 tasks (the guide, the fixtures, improvements 1–12, D1, round 2, the report).
- Read: `apps/tap/verbs/{index,board,handler,examples,run,api}.js`, `verbs/lib/core.js` (the proxy, `Q`, `compile`, `runHandler`), `verbs/lib/dsl.js` (`param.select`), `actor.js` (the read-only check, actions, HTTP routes), `js/app.js` (`openBoard0`, `paramControl`), `js/agent.js` (`ws.types`, `ws.sql`, `ws.rows`, `ws.compare`, `PROMPT`), `pkg/appverbs/appverbs.go` (`boardObject`, `jsError`), `pkg/commands/{docs,mounts}.go`, `pkg/store/docs.go`, `pkg/registry/{api,mounts,documents}.go`, go-go-goja `jsverbs/command.go` (`glazedFieldType`), glazed v1.5.0 `splitKeyValueArgument`, `pkg/host/tap_test.go`, `pkg/doc/applications/04-tap.md`.
- Wrote the guide (13 sections: the system, the evidence, one design per change, fixtures, order, round 2, API and file references, open questions); reviewed it once and fixed one unclear explanation (why `replace()` passes the new SQL check).
- `remarquee upload bundle … --name "SLOP3-056 Tap CLI improvements - analysis design and implementation guide" --remote-dir /ai/2026/12/18/SLOP3-056 --toc-depth 2` → `OK: uploaded … -> /ai/2026/12/18/SLOP3-056`.

### Why
- The endpoint verb's design depends on what an `interact` delegate may read (it cannot list mounts); the board fixes depend on the documents API's error codes and versions. Writing the design before reading those would have produced a guide that the code contradicts.

### What worked
- `docs.get` throws an error with `.code === "not_found"` (`jsError` in appverbs.go), so "missing board" can be told apart from a permission error without string matching.
- Documents carry a `version`, and `docs.set` takes `ifVersion` (a nonzero value must equal the current version, or `conflict`): revision-aware saves need no server change.
- `store.show` is readable at `view` level and already lists the mounted URLs; adding the mounts' API policies (route names, middleware names) is enough for an `endpoint` verb.
- jsverbs maps `keyValue` to glazed's `TypeKeyValue`: with glazed v1.5.0 Tap only has to change three field declarations. No go-go-goja release is needed for improvement 1.

### What didn't work
- Nothing failed in this step. Two of the synthesis's diagnoses were wrong, which is a finding rather than a failure:
  - "SQL rejects legitimate JSON reads" (`'$.commit'`): the check already strips string literals. The refused queries had an unquoted alias, `json_extract(data,'$.commit') AS commit` (found in `runs/r1a/oversell-alert/run.json` and `runs/r1b/oversell-alert/run.json`, the page agent's traces). The same check refuses `SELECT replace(…)`.
  - The synthesis proposed rejecting `.latest(n).agg(…)`. The query's own documentation says `latest(n)` keeps the newest n events, so the compiler should apply it before aggregating; that is the design now (guide 5.4).

### What I learned
- A verb sees the server only through `require("slop").board()`: `call`, `docs`, `me`, `meta`. Anything else a verb needs (here, mounts) needs a method on that object and a server verb readable at the caller's level.

### What was tricky to build
- Fields named like aggregates (`e.data.max`). Making them fields would break every board that calls `e.data.lat.max()`, and making `e.data.lat.max` (without the call) read a field would turn a forgotten `()` into a silent wrong answer. The design keeps the methods and makes every misuse name `e.data.at('max')`.

### What warrants a second pair of eyes
- A null handler key becomes the key `""` instead of a skip (guide 5.8). Nothing documented the skip, and the catalog's handlers build string keys; but a handler that relied on it would now get one more row.
- Revision checks are opt-in (from `board show`'s header or `--if-version`), so a script that saves blindly still overwrites.

### What should be done in the future
- The fixtures, then the changes in the guide's order (section 7).

### Code review instructions
- Read the guide sections 2–4, then each change in section 5 against the files it names.

### Technical details
- Ticket: `ttmp/2026/12/18/SLOP3-056--tap-cli-improvements-from-round-1-of-the-og-persona-runs-…/`.
- Branch for code: `task/slop3-052-tap` in `/home/manuel/code/wesen/slop-worktrees/slop3-052` (PR #72), at `8f4609d6`.
