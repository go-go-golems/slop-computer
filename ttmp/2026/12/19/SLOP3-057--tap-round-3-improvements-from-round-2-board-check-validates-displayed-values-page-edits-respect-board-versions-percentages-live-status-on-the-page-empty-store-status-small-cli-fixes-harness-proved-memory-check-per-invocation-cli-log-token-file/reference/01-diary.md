---
Title: Diary
Ticket: SLOP3-057
Status: active
Topics:
    - tap
    - cli
    - agents
    - persona-testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-19T07:38:22.922673138-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

<!-- What is the purpose of this reference document? -->

## Context

<!-- Provide background context needed to use this reference -->

## Quick Reference

<!-- Provide copy/paste-ready content, API contracts, or quick-look tables -->

## Usage Examples

<!-- Show how to use this reference in practice -->

## Related

<!-- Link to related documents or resources -->

# Diary

## Goal

SLOP3-057 records the Tap and harness changes that round 2 of the OG persona runs asked for, and round 3, which measures them. The changes are: displayed values checked from the CLI; protection for both board writers; percentages; live status on the page; a store's contents before its first event; small CLI fixes; a token file; a proved memory check; and a per-invocation CLI log. Tap's code stays on PR #72's branch (`task/slop3-052-tap`).

## Step 1: The ticket and the intern guide

I created the ticket and wrote the guide. Before designing I read the code each change touches: the renderer, the board verbs, the page agent's writes, the page runtime's document API, the query helpers, the status verb, the checkers and the box. That reading changed the first design. Round 2's most expensive episode was blamed on the agent's column order and on the CLI's sample. Its cause is in the renderer: rows reach the page with alphabetically sorted keys, and the stat takes the first key.

### Prompt Context
**User prompt (verbatim):** "ok, create a new docmgr ticket + design doc for this second round of improvements, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

Implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and then start round 3"
**Assistant interpretation:** The improvements I proposed after round 2 (Tap: four changes and small fixes; harness: the measurement fixes and the token file): a guide, then the implementation, then round 3.
**Inferred user intent:** The next measured iteration, with a record of why each change was made.

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-057 …`; a design doc and this diary; 14 tasks.
- Read `js/render.js` (stat value, `colsOf`, `call`), `verbs/board.js` (`checkData`, `save`, `show`), `js/agent.js` (`writeBoard`, `ws.create`), `web/runtime/src/db.ts` (`set`, snapshots), `verbs/lib/core.js` (`x` helpers, `lamOf`, `where`), `verbs/index.js` (`status`, `peek`, `batch`, `reset`), `actor.js` (`peek`, `keywordHint`), `verbs/lib/help.js` (recipes, lookup), `pkg/appverbs/appverbs.go` (`flagError`), `pkg/client/client.go` (`ResolveWith`), and the harness's `checks/instrument-live.mjs`, `checkbox.sh`, `checklib.mjs`, `checks/flaky-tests.mjs`, `judge.mjs`, `synthesize.mjs`, `box.sh`, `run.mjs`.
- Wrote `design-doc/01-tap-round-3-improvements-analysis-design-and-implementation-guide.md`.

### Why
- Each design names the code it changes; designing from the synthesis's summary alone would have kept the wrong cause for the "0 tests" episode.

### What worked
- r2b/flaky-tests's board (`runs/r2b/flaky-tests/work-final/boards/pantry-tests.js:16`): `thisSuite.agg({ tests: …, failed: …, ms: … })`, label `tests (this run)`. The board showed `0 tests (this run)`, which is `failed`. `render.js` `statValue` takes `Object.keys(rows[0])[0]`, while `colsOf` carries the comment `rows lose key order on the way`.

### What didn't work
- Nothing failed in this step.

### What I learned
- The page runtime's snapshots carry no version and its `set` has no `ifVersion`. A write sent as a patch that fails with `conflict_base` is resent as a full replacement. Page writes can therefore never fail on a concurrent change; Tap has to check its own `at` field.
- `x.countIf(e => …)` returns a JavaScript function, not an expression, which is why `.mul(100)` is "not a function".
- `box.sh` puts `SLOP_TOKEN=…` on the command line of `env -i … node inbox.mjs`.

### What was tricky to build
- Choosing a memory measurement that does not depend on when V8 grows its heap: heap in use after a forced collection (`--expose-gc` and a `--require` preload), which `checkbox.sh` controls because it starts the server itself.

### What warrants a second pair of eyes
- The page-side stale check in 4.3 compares `at`, which is not atomic. The guide says so and lists an `ifVersion` in the page runtime as an open question.
- Changing three checkers between rounds: round 2 will be rechecked with the new ones before comparing.

### What should be done in the future
- The fixtures, then the implementation in the guide's order.

### Code review instructions
- Read the guide's sections 2.6, 3.1 and 4.1 first.
