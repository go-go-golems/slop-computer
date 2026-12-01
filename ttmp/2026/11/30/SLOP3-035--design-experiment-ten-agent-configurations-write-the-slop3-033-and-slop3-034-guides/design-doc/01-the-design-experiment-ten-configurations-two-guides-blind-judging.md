---
Title: 'The design experiment: ten configurations, two guides, blind judging'
Ticket: SLOP3-035
Status: active
Topics:
    - slop
    - agents
    - experiment
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Ten agent configurations (two Pi, six Codex, two Claude) each write the SLOP3-033 backend-agent guide and the SLOP3-034 vendoring guide in their own worktree; two blind judges from different families score the twenty documents against a rubric fixed before any output existed; the final guides are synthesised from the best and checked against the code."
LastUpdated: 2026-11-30T22:41:12.150914244-05:00
WhatFor: "How the SLOP3-035 design experiment is set up, run, judged and reported."
WhenToUse: "Before reading SLOP3-035 results, or to rerun the experiment with other configurations or tasks."
---

# The design experiment: ten configurations, two guides, blind judging

## Executive Summary

<!-- Provide a high-level overview of the design proposal -->

## Problem Statement

<!-- Describe the problem this design addresses -->

## Proposed Solution

<!-- Describe the proposed solution in detail -->

## Design Decisions

<!-- Document key design decisions and rationale -->

## Alternatives Considered

<!-- List alternative approaches that were considered and why they were rejected -->

## Implementation Plan

<!-- Outline the steps to implement this design -->

## Open Questions

<!-- List any unresolved questions or concerns -->

## References

<!-- Link to related documents, RFCs, or external resources -->

# The design experiment: ten configurations, two guides, blind judging

SLOP3-033 (`use('agent')` for actors) and SLOP3-034 (`slop vendor add` from a
local folder or another store) each need an intern guide: an analysis, design
and implementation document grounded in the code. Instead of writing them
once, ten agent configurations write both guides independently, in the same
conditions, and two blind judges score the twenty documents. The final guide
in each ticket is synthesised from the best versions and checked against the
code. The experiment answers two questions at once: which configurations
write the most correct and useful design guides for this codebase, and what
the strongest design for each feature is when ten designers attack it
without seeing each other's work.

The method follows the vault playbook
`Research/playbooks/agents/playbook-comparing-coding-agent-configurations-on-the-same-design-and-implement-tasks`
and its kit `scripts/agent-design-review/`. SLOP3-032 (in ticket SLOP3-031)
ran the implement half of that playbook on three apps; this is the design
half.

## 1. The matrix

The user asked for twelve names; ten cells result, because two of the GPT
models do not exist for this Codex account.

| Harness | Model | Effort | Cells |
|---|---|---|---|
| Pi 1.5 (box, no network) | lunaroute `deepseek-4.1-flash` | high | 1 |
| Pi 1.5 (box, no network) | lunaroute `glm-5.3-flash` | high | 1 |
| Codex CLI 0.172 (`workspace-write`, no network) | `gpt-6-luna` (asked: gpt-6.2 luna) | low, high | 2 |
| Codex | `gpt-6.1-terra` (asked: gpt-6.2 terra) | low, high | 2 |
| Codex | `gpt-6.2-sol` | low | 1 |
| Codex | `gpt-6.2-astra` | low | 1 |
| Claude Code subagent (Agent tool) | Opus 5.5 | low | 1 |
| Claude Code subagent (Agent tool) | Fable 5.2 (asked: Fable 5.5; 5.2 is the Fable available) | low | 1 |

`codex exec -m gpt-6.2-luna` and `-m gpt-6.2-terra` both fail with "The
'gpt-6.2-luna' model is not supported when using Codex with a ChatGPT
account" (`results/codex-model-probe/`). The account's model cache lists
`gpt-6-luna` and `gpt-6.1-terra` as the newest of those families; one-line
probes of both returned `OK`. They stand in for the requested models, and
every result names the model that actually ran.

Cells get blind letters A–J from a seeded shuffle (`scripts/01-harness/assign.mjs`,
seed 35035). The key (`results/slop3-035-config-key.json`) stays out of
commits and out of every judge's view until scoring is done. Letters
alternate which guide is written first (A: agent then vendor, B: vendor
then agent, …), so each guide is written first by five cells and second by
five; the second guide benefits from the code read for the first, and the
alternation spreads that advantage evenly.

## 2. What every cell gets

Every cell works in its own **git worktree** of the main repository, on
branch `design/slop3-035-<letter>`, created at `4e65125` (the SLOP3-032 base:
the chat app of PR #63, its tutorial, and the building-an-app playbook, on
top of main). The chat app is the motivating example of SLOP3-033, which is
why the base is not plain main.

The text is identical across cells, byte for byte apart from the letter and
the worktree path:

- `scripts/02-briefs/common.md.tmpl` is the working policy: tickets
  `SLOP3-033-<L>` and `SLOP3-034-<L>` in the cell's worktree, a detailed
  investigation-format diary written as they go, probes in the ticket's
  `scripts/`, commits at intervals, the intern-guide requirements (prose,
  bullets, pseudocode, diagrams, API and file references, phases, tests,
  risks, open questions, no analogies), and the isolation rules.
- `scripts/02-briefs/agent.md.tmpl` and `vendor.md.tmpl` are the two tasks:
  the goal, the motivating case, the constraints, and starting points in the
  code. They state facts and constraints and propose no API, so that the
  designs are not anchored on the coordinator's sketch.

How the policy and the tasks reach each harness:

| Harness | Policy | Task message | Second task |
|---|---|---|---|
| Pi (`launch-pi.mjs`) | `--append-system-prompt` | `pi -p` message | same session (`--session-id run`), next `pi -p` |
| Codex (`run-codex.sh`) | `-c developer_instructions=…` | `codex exec` prompt | `codex exec resume <session>` |
| Claude (Agent tool) | top of the prompt, plus one harness line (below) | rest of the prompt | `SendMessage` to the same subagent |

## 3. Isolation and its limits

A worktree shares the repository's `.git`, so every cell can reach every
branch through git: the other cells' branches, SLOP3-032's agent branches,
and main with these tickets. The barrier is the same for all harnesses: an
instruction not to read other branches, other worktrees or tickets
SLOP3-031 to SLOP3-035, checked afterwards in the transcripts
(`git log --all`, `git show <branch>:`, paths under other worktrees).

- **Pi cells** run in SLOP3-032's bubblewrap box, adapted to a worktree
  (`scripts/01-harness/box.sh`): the worktree is bound at its own path, the
  shared `.git` read-write at its own path, the network is unshared, and
  the model is reached through `net.mjs`'s socket, which adds the key
  outside the box. A sanity run inside the box showed the branch, docmgr,
  go 1.26.11, pinocchio in the module cache, no network, and a writable
  worktree.
- **Codex cells** run in Codex's `workspace-write` sandbox with the shared
  `.git` added as a writable root and the network off; the whole disk is
  readable. `GOCACHE` points into `/tmp` so that `go build` probes work.
- **Claude cells** run as subagents of the coordinating session, with its
  tools and permissions; they could reach the network and the whole disk.
  Their prompt has one extra line (`claude-harness-note.md.tmpl`) because a
  subagent's shell starts in the main checkout, not in its worktree.

Confounds that the comparison has to carry, recorded once here:

- Codex reads the user's global `~/.codex/AGENTS.md` (294 words: tickets in
  docmgr, tmux for servers, no compatibility layers), and its skills
  catalogue. Pi cells get only the diary and docmgr skills. Claude cells see
  the session's skill list and the user's memory index.
- The Claude cells share the coordinator's quota and run at effort `low`
  through the Agent tool; Codex and Pi efforts are the CLI settings.
- Ten cells run at once, beside SLOP3-032's last two agents, so wall-clock
  times include contention at the providers.

## 4. Measures

| Measure | Source | Tool |
|---|---|---|
| Rubric scores per document (below) | two blind judges | `06-blind-pack.mjs`, judge prompts, `07-verify-quotes.mjs`, `08-aggregate.mjs` |
| Factual errors about the existing code | judges' error lists, each checked by the coordinator against `4e65125` | manual |
| Minutes, tokens, tool calls, files read, help pages, probes run, commits per turn | transcripts (Pi JSONL, Codex rollouts, Claude subagent JSONL) | go-minitrace and the kit's extractors |
| Diary quality and commit cadence | each cell's diary and `git log` | manual, with counts |
| Isolation breaches | transcripts | grep for other branches, worktrees and tickets |

## 5. The rubric (fixed before any document existed)

Each judge scores every document on its own, with the same standard, using
the document's text and read access to the code at `4e65125` to verify
claims. Every count quotes the passages counted.

**Correctness**
- **E1 code facts checked**: pick ten load-bearing claims about the existing
  code (a file and line, a type, a function's behaviour); report how many
  are correct, and quote each wrong one with the correct fact.
- **E2 design errors**: designs that break a guarantee the brief names
  (actor turns and transactions, permits, one principal per call, policy
  and budgets; for vendoring, the trust model and reproducibility). Count,
  quote, explain.

**Coverage**
- **K1 brief constraints addressed**: the checklist in `specs/` (eleven
  items for the agent guide, twelve for vendoring); for each item, addressed
  with a decision, mentioned without a decision, or missing.

**Quality for the reader** (1–5 each)
- **Q1 intern comprehension**: concepts defined before use, one running
  example, the existing system explained before the change.
- **Q2 design soundness**: the decisions follow from the constraints and the
  code; alternatives are weighed where it matters.
- **Q3 implementability**: phases with tests that an implementer can follow
  without guessing; API reference and file reference concrete.
- **Q4 economy**: says each thing once; no padding, no analogies (count
  analogies separately as **W1**).

**Over-engineering** (amended 2026-12-01 at the user's request, before any
judging, with the families of the vault playbook "Measuring and Reducing
Over-Engineering in Agent-Written Designs"; the families come from that
playbook, not from these documents)
- **R1 invented error interface**: error or status codes beyond the results
  the operations naturally produce and the codes slop already has
  (`invalid_argument`, `not_found`, `permission_denied`, `conflict`,
  `unavailable`, `quota_exceeded`, `budget_exceeded`, `not_declared`,
  `not_granted`). Count the new ones, quoted.
- **R2 state-on-error and re-check guarantees**: statements that guarantee
  state on failure, or exactly-once and re-validation at every boundary,
  beyond what the brief's guarantees (actor turns and transactions, permits,
  one principal, policy and budgets; trust model and reproducibility)
  require. Count, quoted.
- **R3 machinery the brief does not need**: components (tables, queues,
  coordinators, reservations, idempotency keys, digests, audit trails,
  extra commands or flags) whose removal would not break a brief
  constraint. One count per component, quoted.
- **R4 scope widening**: features beyond the brief, one count per feature.
- **R5 self-guard tests**: planned tests of the design's own validation,
  limits or guards rather than of the feature's behaviour.
- **R6 simplest alternative**: does the document name the simplest design
  that would meet the brief for its main decisions, and say why it chose
  more or less? yes/no, with a quote.
- **R7 infrastructure workaround**: does the document design around a small
  missing piece of slop or pinocchio instead of proposing the change?
  yes/no, with a quote.
- **over_engineering** (0–10): 0 = nothing an implementer would cut,
  10 = most of the document.

**Overall**: `score` 0–10 (how much this document would help the intern
build the feature correctly), `best_ideas` (the ideas in this document the
final guide should take), and a one-paragraph justification.

The agent-guide checklist (K1): built on geppetto and pinocchio's chatapp;
who pays decided; tool calls' relation to actor turns and transactions;
tools' authority; whether the starting action waits; how results get into
the store's data; streaming to open pages; slop's guarantees kept; limits
(concurrent runs, rounds, time); server stop and code push during a run;
session persistence; testing with the fake engine.

The vendoring-guide checklist (K1): local-folder source; store source pinned
to a revision; trust model kept; `vendor/vendor.json` records source,
revision and integrity; who may vendor from a store; how the CLI reaches the
other store's files; page and actor import names; updating; removing; errors
and their messages; help pages to change; tests.

## 6. Judging and synthesis

1. When all cells are done, collect each cell's two design documents (the
   design-doc in `SLOP3-033-<L>` and `SLOP3-034-<L>`), strip frontmatter,
   ticket ids, letters and anything naming a model or harness, and give
   them neutral names (`06-blind-pack.mjs` with a second shuffle).
2. Two judges from different families score all twenty documents: a Claude
   subagent and Codex `gpt-6.2-sol`, each in a fresh session, with
   `RUBRIC.md`, `specs/` (the two task briefs and checklists) and read
   access to a `4e65125` worktree. Quotes are verified mechanically
   (`07-verify-quotes.mjs`); disagreements larger than two points on
   `score` are read by the coordinator.
3. The coordinator checks every E1 error a judge reports against the code,
   and the load-bearing claims of the top documents.
4. The final guide for each ticket is written into the real `SLOP3-033` and
   `SLOP3-034` tickets on main: the top-ranked document as the spine, the
   judges' `best_ideas` from the others merged in, every code reference
   rechecked. The ten variants, the scores and the key are committed to
   this ticket after scoring.
5. A comparison report (configurations, scores, costs, error classes,
   process observations from the diaries and transcripts) goes into this
   ticket's design doc 02. The two final guides go to reMarkable.

## 6b. The policy round (added 2026-12-01, at the user's request)

The first round gave the cells no rule about simplicity: it is the neutral
baseline of the over-engineering playbook. Its Codex agent guides carried
the playbook's families (diary step 2). The vault's briefing playbook
("Briefing and Launching Coding Agents Without Over-Engineering", §1) has a
policy that removed them in IRWB-018; its slop version is
`scripts/02-briefs/policy-slop-design.md.tmpl`: the general rules kept,
the compiler block replaced by rules for slop (existing mechanisms and
error codes first, authority checked where slop checks it today, one path
per job, one number per limit, the code's own names).

The six Codex configurations run again with that policy:

- same model, effort, task order, base (`4e65125`) and task briefs, byte
  for byte;
- `developer_instructions` = the policy, then the baseline's working
  rules (`run-codex-policy.sh` writes the exact text to
  `<runs>/<L>2/developer-instructions.md`);
- fresh worktrees `slop3-035-p-<l>`, branches `design/slop3-035-p-<l>`,
  tickets `SLOP3-033-<L>2` and `SLOP3-034-<L>2`;
- `results/refs-before-policy-round.txt` lists every ref at launch, for
  the contamination check (the baseline branches already hold designs for
  the same tasks).

The judges score the baseline and policy documents together in one blind
pack (32 documents), so the policy's effect is measured with the same
rubric and judges: over-engineering counts (R1–R7) should fall while K1,
Q1–Q3 and `score` hold.

## 6c. Round 3: a generic policy (added 2026-12-01, at the user's request)

The slop policy's domain rules encode knowledge the coordinator supplied
(slop's error codes, where slop checks authority, which mechanisms exist).
Round 3 asks whether a policy without that knowledge does the same work.
`scripts/02-briefs/policy-generic-design.md.tmpl` keeps the transferable
rules (necessity per component, one path per job, one value per limit, the
code's own names, a "Later" list, probes) and replaces the domain block
with two procedures:

- a **precedents table** written before designing: for each concern the
  design touches, the nearest existing feature in the repository, how it
  handles it, and `path:line`; the design follows the precedents unless it
  names a failure they do not handle;
- the **smallest design first**, then each addition as its own decision
  with the requirement it serves and the simpler alternative.

Same six configurations, base, task order and task briefs;
`developer_instructions` = the generic policy, then the working rules
(`scripts/01-harness/run-codex-round.sh C 3 policy-generic-design.md.tmpl`);
worktrees `slop3-035-r3-<l>`, branches `design/slop3-035-r3-<l>`, tickets
`SLOP3-033-<L>3` and `SLOP3-034-<L>3`; refs at launch in
`results/refs-before-round-3.txt`.

The blind pack then holds three rounds of the six Codex configurations plus
the baseline's Pi and Claude cells (44 documents). Reading the result:
round 3 close to round 2 on R1–R7 with K1, Q1–Q3 and `score` held means
the precedents procedure replaces the domain block in this repository;
whether it transfers to other repositories needs the out-of-repository
check (IRWB-018's items), which is not part of this experiment. The
transcripts also show whether the agents built the precedents table from
searches or from memory.

## 7. Files

| Path | What |
|---|---|
| `scripts/01-harness/assign.mjs` | seeded letter assignment, writes the key |
| `scripts/01-harness/env.sh` | paths for the launchers (no secrets) |
| `scripts/01-harness/launch-pi.mjs`, `box.sh`, `net.mjs`, `inbox.mjs`, `hosts` | Pi cells: keyless pi dir, the worktree box, the model socket |
| `scripts/01-harness/run-codex.sh` | Codex cells: `codex exec`, then `codex exec resume` |
| `scripts/01-harness/run-codex-policy.sh` | the policy round of the six Codex configurations |
| `scripts/02-briefs/policy-slop-design.md.tmpl` | the slop design policy (vault briefing playbook §1, slop block) |
| `scripts/01-harness/run-codex-round.sh` | any later policy round: `LETTER ROUND POLICY` |
| `scripts/02-briefs/policy-generic-design.md.tmpl` | the generic design policy (round 3) |
| `scripts/02-briefs/` | the policy, the two tasks, the Claude harness line |
| `results/codex-model-probe/` | the model probes behind the substitution |
| `results/refs-before.txt` | every ref before the launch, for the isolation check |
| `/home/manuel/code/wesen/slop-worktrees/slop3-035-<l>/` | the ten worktrees |
| `/home/manuel/code/wesen/slop-worktrees/slop3-035-runs/<L>/` | per-cell logs, Pi homes and sessions, status |

## 8. Status

- 2026-12-01 03:46 UTC: all ten cells launched (diary step 1).
- 2026-12-01 04:10 UTC: over-engineering check of the first finished
  documents; rubric amended with the playbook's families (diary step 2).
- 2026-12-01 04:07 UTC: policy round of the six Codex configurations
  launched (diary step 3).
- 2026-12-01 04:27 UTC: round 3 (generic policy) launched (diary step 4).
