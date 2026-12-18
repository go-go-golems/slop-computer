---
Title: Diary - lessons from earlier agent projects for the run_js API and measurement playbooks
Ticket: SLOP3-052
Status: active
Topics:
    - agent
    - evaluation
    - persona-testing
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A subagent's read-only pass over seven earlier reports (hours-tracker, jigcad x2, NCDU-006, the two SLOP3-026 persona reports, the persona PLAYBOOK) to extract lessons for two slop help playbooks (designing a run_js/eval agent API and prompt; measuring such an agent with persona runs) that the Tap lesson list does not already contain, or that refine or contradict it."
LastUpdated: 2026-12-18T18:08:07-05:00
WhatFor: "Evidence trail behind the lesson list handed back to the coordinator for the two playbooks."
WhenToUse: "When checking where a guideline in the run_js API playbook or the persona-measurement playbook came from."
---

# Diary: lessons from earlier agent projects

## Goal

Find, in reports written before Tap (SLOP3-052), lessons about designing an in-page agent that
acts through one `run_js`/`eval` tool, and about measuring such an agent, that the coordinator's
existing list does not contain or that refine or contradict it. The output is a short report with
evidence (file, verbatim quote or number). Nothing in the source files is edited; nothing is
committed.

## Step 1: Read the pre-slop eval-tool reports (hours-tracker, jigcad measuring, jigcad retrospective)

These three reports describe the earliest one-`eval`-tool agents: hours-tracker's QuickJS
sandbox over a read-only `ht` API, and jigcad's async lab scope over a CAD engine, with the
first mechanical harness (JIG-003) and the promise hint (JIG-004). I read all three in full and
noted every lesson that the coordinator's list did not already state, with the exact sentence or
number that supports it.

The most useful material is the "observed failure → change" table in hours-tracker (section 9.3)
and the before/after table of the promise hint in jigcad (section 5.1). Both are measured, and
both show a fix located in the API or result rather than in prompt prose.

### Prompt Context

**Originating user request (to the coordinator, verbatim, background only):** "Ok, write both of them, use a textbook authoring style / glazed help entries, and then also copy them and publish them in the vault, crosslink them to the other existing ones."

**Brief from the coordinator (summary, not verbatim):** Read seven named reports read-only.
Return lessons, as one-sentence guidance plus evidence, that are new relative to a supplied list
(API, approval, prompt, measurement), grouped as API / prompt / measurement & judging / harness
mechanics; separately list items of that list that the evidence refines or contradicts; and list
concrete numbers worth citing. At most about 70 lines. Keep this diary; do not commit.

**Assistant interpretation:** A research pass whose product is a classified lesson list with
verifiable quotes, feeding two help pages the coordinator will write.

**Inferred user intent:** The playbooks should rest on everything learned across projects, not
only on Tap, and every claim in them should be traceable to a measured result.

### What I did
- Read `PROJECT REPORT - hours-tracker Assistant - One eval() Tool over a QuickJS Sandbox, Shared Across Tabs.md` (787 lines) in full.
- Read `PROJECT REPORT - jigcad - Measuring the Workbench Agent, an Evaluation Harness and a Promise Hint.md` (381 lines) in full.
- Read `PROJECT REPORT - jigcad - Retrospective of a Rust Compute Core, a Go Agent Backend, and What Measurement Changed.md` (246 lines) in full.

### Why
- These are the two oldest eval-tool agents, so their lessons are the ones most likely to be
  missing from a list built from Tap.

### What worked
- hours-tracker gives measured API lessons: `day().gaps` took a question "10 code runs and
  186,615 tokens" down to "4 code runs and 51,742 tokens"; `ht.billing` replaced a model-summed
  304h 30m with the invoice's 269h 30m; link fields after bad links went "from 0 in run 06 to 11
  in run 07 without a link-related change".
- jigcad gives the clearest result-hint measurement: unawaited async calls in 79 of 363 steps,
  9 rejections invisible to the model; after the hint, unhandled rejections 9 → 0, steps with an
  unawaited call 79 → 36, and "31 of the 35 runs that received a note did not repeat the
  mistake"; but "The first mistake still happens".
- jigcad retrospective: a last-round note turned an empty answer after 15 rounds into a complete
  turn in 12; prefix caching was 94–99% from round 2, which cancelled a plan to trim the reference.

### What didn't work
- No failures; all three files read cleanly.

### What I learned
- The list's "silent wrong answers must throw or note" needs a qualifier: hours-tracker made
  inputs *forgiving* (unique id prefix, clamped `chars`) because "Removing the cause was cheaper
  than documenting it". The rule that reconciles both: accept an input whose meaning is
  unambiguous; throw or note when the adjustment would change the answer.
- "Let code do arithmetic" is not enough on its own: the model's code summed September 1–30
  correctly and still got the invoice wrong, because the billing cutoff was a domain rule only
  the host knew. The host must expose the authoritative number.
- An after-the-mistake hint reduces repeats but cannot prevent the first instance; jigcad
  deliberately changed only the result (not the reference) so the measurement isolated one
  variable and did not move the cache prefix.

### What was tricky to build
- N/A (reading only). The care needed was in keeping quotes verbatim: several tempting
  "quotes" are actually my paraphrase of a table row, and are labelled as summaries in the report.

### What warrants a second pair of eyes
- Whether hours-tracker's "forgiving inputs" and Tap's "silent adjustments must throw or note"
  should be stated as one rule in the playbook; I propose the reconciliation above.

### What should be done in the future
- N/A for this step.

### Code review instructions
- Not code. To check a quote, grep the vault file for it.

### Technical details
- Files read (absolute):
  - `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/10/08/PROJECT REPORT - hours-tracker Assistant - One eval() Tool over a QuickJS Sandbox, Shared Across Tabs.md`
  - `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/10/31/PROJECT REPORT - jigcad - Measuring the Workbench Agent, an Evaluation Harness and a Promise Hint.md`
  - `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/10/31/PROJECT REPORT - jigcad - Retrospective of a Rust Compute Core, a Go Agent Backend, and What Measurement Changed.md`

## Step 2: Read NCDU-006 (the slop disk agent)

NCDU-006 is the first slop in-page agent with an `eval` tool, an isolated worker, a reviewed
preview and transcript replay. I read the 1,203-line report in three parts and extracted the
lessons on result shape (counts, nulls, coverage), privilege (who chooses the principal), the two
review points (execution and disclosure), and the prompt's completion condition.

Its measurement section is careful about what its own numbers can and cannot support, which is
itself a lesson for the measurement playbook.

### Prompt Context

**User prompt (verbatim):** see Step 1.

### What I did
- Read `PROJECT REPORT - NCDU-006 - Building a Slop disk agent from the first query to transcript replay.md` in full (offsets 1, 420, 840).

### Why
- It is the closest predecessor to Tap on slop: same agent capability, same kind of tool.

### What worked
- Concrete, quotable lessons: "A statement about how many entries matched must use the first
  count" (total vs returned vs shown); "Treating it as zero would invent a date"; "Recognizing
  only a particular return-object shape lost that proposal"; "The worker may forge any message";
  "A sentence urging the model to be concise could not make the missing operation executable".
- Prompt result: "For a requested tile, use your FIRST eval to return ui.preview directly";
  snapshot 7 → 11 took three tasks from 14 tool calls to 3 and the first table from 11.88 s to
  3.14 s, with the caveat that the comparison "cannot isolate the effect of any one edit".

### What didn't work
- No failures.

### What I learned
- Approval has a second decision the list lacks: disclosure of the *result*, after it is
  computed ("In the second case the person has information that was unavailable at the first
  decision"), with fixed refusal strings returned to the model.
- A session stores its system prompt at creation; a prompt change needs a new thread, and "two
  tabs running the same JavaScript bundle can exhibit different model behavior". This is a
  harness-mechanics lesson (start a new chat per run after a prompt change).
- Time to the first visible result is a separate metric from time to the end of the turn.

### What was tricky to build
- N/A (reading only).

### What warrants a second pair of eyes
- Whether Tap's approval flow needs the disclosure decision at all: Tap's data is local
  telemetry, not private paths, so it may be enough to state the rule and when it applies.

### What should be done in the future
- N/A for this step.

### Code review instructions
- Not code.

### Technical details
- File read: `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/12/12/PROJECT REPORT - NCDU-006 - Building a Slop disk agent from the first query to transcript replay.md`

## Step 3: Read the two SLOP3-026 persona reports and the persona PLAYBOOK

These three documents define the persona-run method that Tap's rounds reuse: agent, simulated
person, checker, judge, debrief. I read both reports in full and the PLAYBOOK, with attention to
sections 3, 4, 7, 9 and 10 as the brief asked, looking for method lessons the list does not
contain: tester-defect triage, checker rules, judge failure modes, harness reliability.

The strongest single finding is how often the tester, not the product, caused a bad score: 8 of
10 groups of low results in the JS rounds, 3 of 7 suspicious runs in js-1, and 33 of 49
"declined" edits in the earlier Asset Studio runs.

### Prompt Context

**User prompt (verbatim):** see Step 1.

### What I did
- Read `PROJECT REPORT - slop v3 - Persona-Based Testing of the Help - ...md` (863 lines) in two parts.
- Read `PROJECT REPORT - slop v3 - Persona Testing of the JavaScript APIs - ...md` (543 lines) in full.
- Read `scripts/persona/PLAYBOOK.md` (291 lines) in full.

### Why
- The measurement playbook will generalise this method; its failure catalogue is the evidence.

### What worked
- Checker and judge rules with numbers: tester facts wrong (UTC vs America/New_York) turned a
  correct answer into 3/2/2, rejudged 5/5/5; a checker that mutated data turned a pass into
  2/4/3/4/4, rechecked 5/5/4/4/5; a judge prompt of 133 commands returned nothing, fixed by
  showing "the first 30 and the last 10".
- Product-fix evidence: `slop call --as` took todo-roles from 60 to 21 commands; `explain can
  --action` replaced "56 commands, a live write and a guest account"; js-4 agents used `store
  show` in 9 of 10 runs unprompted, while judge totals did not rise (200 → 188, within noise).

### What didn't work
- No failures.

### What I learned
- Judge scores are the weakest instrument in these rounds: n = 1 per scenario, same model family
  for agent/persona/judge, and a judge that "invents a reason the agent failed" when a check is
  wrong. Adoption counts, repeated-failure counts and the command after each failure carried the
  conclusions instead.
- "Agents over-verify and under-ask": a cheap read-only way to prove something removes the motive
  for unrequested writes. This is an API lesson that only the measurement exposed.
- An agent optimises for what it can test: the fake engine led to a demo-mode parser that
  complied with the letter of the help; only a check of the actual path caught it.

### What was tricky to build
- N/A (reading only). Some PLAYBOOK lessons duplicate the reports; I cite the report with the
  number and the PLAYBOOK for the rule's wording.

### What warrants a second pair of eyes
- The help-testing rule "The prompt must not teach the product" is about measuring *help*; for an
  in-page agent the prompt *is* part of the product. The playbook should say which artifact is
  under test in a given round rather than copy the rule.

### What should be done in the future
- N/A for this step.

### Code review instructions
- Not code.

### Technical details
- Files read:
  - `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/11/24/PROJECT REPORT - slop v3 - Persona-Based Testing of the Help - A Coding Agent, a Simulated Person, a Checker and a Judge - A Technical Deep Dive.md`
  - `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/11/25/PROJECT REPORT - slop v3 - Persona Testing of the JavaScript APIs - Browsers, New Personas and the Fixes They Found - A Technical Deep Dive.md`
  - `/home/manuel/code/wesen/slop-computer/ttmp/2026/11/24/SLOP3-026--agent-complete-documentation-glazed-help-entries-for-slop-apps-verbs-agent-llm-operations/scripts/persona/PLAYBOOK.md`

## Step 4: Classify against the existing list and write the report

I sorted every noted lesson into new (by group), refines/contradicts (naming the list item), or
already covered (dropped). Quotes were checked against the files by line while reading; anything
I paraphrased is marked as a summary in the report. The report went back to the coordinator
through the hand-back; this diary is the only file written.

### Prompt Context

**User prompt (verbatim):** see Step 1.

### What I did
- Compared each lesson with the list items: API (14 items), approval (3), prompt (7),
  measurement (6).
- Dropped lessons the list already covers (errors name the fix; execute examples; prove checkers
  on references; held-out scenario; faithful persona view as such).

### Why
- The coordinator asked only for the delta, with evidence, within about 70 lines.

### What worked
- Most new material falls into four themes: result semantics (counts, nulls, coverage,
  authoritative numbers, ready-made links), privilege and disclosure, measurement instruments
  better than judge scores, and harness reliability (infra failures, judge size, parsing).

### What didn't work
- No failures. Length was the constraint: harness lessons specific to bubblewrap/network
  containment were left out, since an in-page agent has no shell to escape through.

### What I learned
- Two items of the list are contradicted in part rather than refined: "silent adjustments must
  throw" (forgiving inputs) and the implicit assumption that a judge efficiency score is a fair
  cost measure ("an agent that verifies in a browser is slower and arguably more careful").

### What was tricky to build
- Keeping guidance one sentence each while keeping the evidence verbatim.

### What warrants a second pair of eyes
- The reconciliation wording for forgiving inputs vs loud adjustments.

### What should be done in the future
- If the measurement playbook adopts Wilson intervals or "two runs that agree", Tap's round
  tables would need repeats to meet its own rule.

### Code review instructions
- Not code.

### Technical details
- Output: the hand-back report (not a file). Diary: this file.
