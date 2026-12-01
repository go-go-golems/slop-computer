---
Title: 'Results: ten configurations, two policies, two judge families'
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
Summary: "Results of the SLOP3-035 experiment: baseline scores of ten configurations, the slop and generic design policies on six Codex configurations, the generic policy on Opus and Fable, judge family bias and stability, the design errors found, process observations, and recommendations."
LastUpdated: 2026-12-01T06:39:17.665003794-05:00
WhatFor: ""
WhenToUse: ""
---

# Results: ten configurations, two policies, two judge families

This report gives the results of the SLOP3-035 experiment: ten agent
configurations each wrote the same two intern guides (SLOP3-033, the actor
agent; SLOP3-034, vendoring from a folder or a store), the six Codex
configurations wrote them twice more under two design policies, the two
Claude configurations once more under the generic policy, and two judge
families scored all 52 documents blind. The method, rubric and isolation
are in design doc 01; the scores and keys are under `results/`.

> **Summary.**
> - A short design policy given as instructions mattered more than the
>   model among the OpenAI configurations: baseline scores 4.5–7.0,
>   with a policy 6.0–8.5, and over-engineering roughly halved.
> - The generic policy (no slop-specific content) kept most of the slop
>   policy's effect, except for Luna, which got worse with it.
> - With the generic policy the Claude configurations improved too (Fable
>   5.0 → 7.5 on the agent guide), but the two judge families disagree on
>   whether they then match the best OpenAI configurations.
> - The judges are biased by family and, for the Claude judge, unstable
>   across sessions; per-judge before/after comparisons are the reliable
>   evidence, and load-bearing facts must be checked against the code.

## 1. What was compared

| Letter | Harness | Model | Effort | Rounds |
|---|---|---|---|---|
| A | Claude Code subagent | Opus 5.5 | low | 1, 3 |
| B | Pi in a bwrap box | glm-5.3-flash (lunaroute) | high | 1 |
| C | Codex | gpt-6.2-astra | low | 1, 2, 3 |
| D | Codex | gpt-6.1-terra | high | 1, 2, 3 |
| E | Codex | gpt-6.2-sol | low | 1, 2, 3 |
| F | Codex | gpt-6-luna | low | 1, 2, 3 |
| G | Codex | gpt-6.1-terra | low | 1, 2, 3 |
| H | Pi in a bwrap box | deepseek-4.1-flash (lunaroute) | high | 1 |
| I | Codex | gpt-6-luna | high | 1, 2, 3 |
| J | Claude Code subagent | Fable 5.2 | low | 1, 3 |

Round 1 is the baseline brief. Round 2 adds the slop design policy
(`scripts/02-briefs/policy-slop-design.md.tmpl`), round 3 the generic one
(`policy-generic-design.md.tmpl`, 402 words, no slop content). Luna and
Terra are the substitutes for the unavailable gpt-6.2-luna and
gpt-6.2-terra (doc 01 §1).

Every document was scored by a Claude judge (Opus) and a Codex judge
(gpt-6.2-sol, medium) on the fixed rubric (`scripts/03-judging/RUBRIC.md`):
facts checked against the code (E1), design errors (E2), coverage of a
12-item checklist (K1), quality (Q1–Q4), five over-engineering counts
(R1–R5), whether the simplest alternative is named (R6), workarounds for
missing infrastructure (R7), an over-engineering rating and a 0–10 score.
Every one of the 1,933 quotes the judges gave was checked verbatim by script.

## 2. Baseline

| Configuration | Agent (Claude/Codex) | Vendor (Claude/Codex) | Minutes, both guides | Commits |
|---|---|---|---:|---:|
| deepseek-4.1-flash high | 6.5 (8/5) | 6.5 (8/5) | 53 | 61 |
| gpt-6.1-terra low | 6.5 (6/7) | 5.5 (5/6) | 8 | 5 |
| gpt-6-luna high | 5.5 (6/5) | 7.0 (7/7) | 34 | 8 |
| Opus 5.5 low | 5.5 (7/4) | 6.0 (6/6) | 16 | 5 |
| gpt-6.1-terra high | 5.5 (5/6) | 6.5 (6/7) | 12 | 6 |
| gpt-6-luna low | 5.5 (6/5) | 5.5 (6/5) | 11 | 2 |
| gpt-6.2-astra low | 5.5 (5/6) | 5.0 (4/6) | 14 | 8 |
| Fable 5.2 low | 5.0 (6/4) | 6.0 (8/4) | 32 | 5 |
| glm-5.3-flash high | 5.0 (6/4) | 5.0 (6/4) | 50 | 2 |
| gpt-6.2-sol low | 4.5 (4/5) | 5.5 (4/7) | 19 | 7 |

No configuration was good without guidance. Coverage was not the
problem: almost every document decided all 12 checklist items. The low
scores come from design errors and machinery: Sol's baseline documents had
the highest over-engineering ratings (9 and 8 of 10) and named the
simplest alternative for no decision; Astra's were rated 8 and 8.

## 3. The policy effect (six Codex configurations)

| Guide | Round | Over-engineering | Score | Names the simplest alternative |
|---|---|---:|---:|---:|
| agent | baseline | 6.33 | 5.50 | 3/12 |
| agent | slop policy | 2.00 | 7.25 | 12/12 |
| agent | generic policy | 3.17 | 6.83 | 12/12 |
| vendor | baseline | 5.83 | 5.83 | 8/12 |
| vendor | slop policy | 2.83 | 6.92 | 12/12 |
| vendor | generic policy | 2.92 | 6.67 | 11/12 |

Per configuration (mean of both judges; agent / vendor):

| Configuration | Baseline | Slop policy | Generic policy |
|---|---|---|---|
| gpt-6.2-astra low | 5.5 / 5.0 | 7.0 / 7.5 | 7.5 / **8.0** |
| gpt-6.1-terra high | 5.5 / 6.5 | **8.5** / 7.0 | 7.5 / 6.5 |
| gpt-6.1-terra low | 6.5 / 5.5 | 8.0 / 6.0 | 7.5 / 6.5 |
| gpt-6.2-sol low | 4.5 / 5.5 | 7.0 / 7.5 | 7.0 / 7.5 |
| gpt-6-luna high | 5.5 / 7.0 | 6.5 / 7.0 | 7.0 / 6.0 |
| gpt-6-luna low | 5.5 / 5.5 | 6.5 / 6.5 | 4.5 / 5.5 |

Both judge families see the policy raise Astra, Sol and both Terra
configurations; Luna's results are mixed. The three rounds of each configuration were scored in one judge
session, so these are within-session comparisons. Documents also got
shorter (Sol 6,400 → 4,900 words) without losing coverage.

The generic policy keeps about three quarters of the slop policy's effect
on the agent guide and almost all of it on vendoring. What the slop
policy has and the generic one lacks is the list of slop's mechanisms
(after-commit hooks, room events, the ledger) and its error codes. The
generic policy asks the author to find them (the Precedents table), and
the strong models did. Luna did not use the table well: its low-effort
agent guide under the generic policy checked a policy cell `agent` that
does not exist and delivered results through an action any page can call.

## 4. The Claude configurations with the generic policy

Run on request after the main judging, with the same prompt layout as their
baseline (policy at the top of the prompt, the task, the second task by
`SendMessage`). One batch of 8 per task: A and J in rounds 1 and 3, and the
round-3 documents of Astra, Sol, Terra low and Luna low as anchors.

| Document | Agent: Claude / Codex / mean | Vendor: Claude / Codex / mean | Words (agent / vendor) |
|---|---|---|---|
| Opus, baseline | 6 / 4 / 5.0 | 7 / 5 / 6.0 | 5,980 / 2,935 |
| Opus, generic policy | 7 / 4 / 5.5 | 8 / 7 / 7.5 | 5,859 / 2,934 |
| Fable, baseline | 6 / 4 / 5.0 | 7 / 5 / 6.0 | 9,075 / 9,850 |
| Fable, generic policy | 9 / 6 / 7.5 | 9 / 6 / 7.5 | 12,076 / 10,774 |
| Astra, generic policy | 7 / 8 / 7.5 | 4 / 8 / 6.0 | |
| Sol, generic policy | 8 / 9 / **8.5** | 5 / 8 / 6.5 | |
| Terra low, generic policy | 7 / 7 / 7.0 | 5 / 7 / 6.0 | |
| Luna low, generic policy | 3 / 4 / 3.5 | 5 / 6 / 5.5 | |

- Both judges see the policy help: Fable's over-engineering fell from
  7/10 to 2/6 on the agent guide, Opus's vendoring guide from 3/5 to 1/2.
  Opus's agent guide barely changed (5.0 → 5.5): it still adds a run table,
  two handler groups, recovery at startup and a 30-minute run limit.
- Fable's documents got longer under the policy (9,075 → 12,076 words)
  while their over-engineering fell: length and machinery are different
  measurements.
- Whether the Claude configurations then match the best OpenAI ones
  depends on the judge. The Codex judge ranks Sol, Astra and Terra low
  above both (agent: 9, 8, 7 against Fable 6 and Opus 4). The Claude judge
  ranks Fable first on both guides (9).
- The Claude configurations ran in less time with the policy than without
  (Opus 16 → 11 minutes, Fable 32 → 30), the opposite of the cost the
  policy adds to Codex runs (Luna high 34 → 47).

## 5. The judges

**Family bias.** In the main judging, the Claude judge scored Claude-written
documents 2.25 points above the Codex judge, Pi-written 2.50 above, and
OpenAI-written 0.56 below. In the policy round for the Claude
configurations, the gap on the Claude documents was 2–3 points again
(Fable, generic policy: 9 against 6). The bias is largest on long
documents: on 6,000–16,000-word documents the Codex judges list 7–8 design
errors where the Claude judges list 0–1.

**Stability.** The four anchors were scored by both families twice, in
different sessions. The Codex judge's scores moved by at most one point
(e.g. Astra vendor 9 → 8, Sol agent 8 → 9). The Claude judge's moved by up
to three (vendoring: Astra 7 → 4, Sol 7 → 5; agent: Sol 6 → 8): a Claude
judge's absolute numbers are not comparable across sessions, only within
one.

**Errors of the judges.** The rubric's list of existing error codes was
incomplete (`run_active`, `session_not_found`, `resource_exhausted`,
`prompt_too_large`, `upstream_error` exist); the Claude judges counted them
as existing, the Codex judges did not, so R1 is compared within a family
only. One Codex judge charged Opus's baseline design with breaking a
4,096-byte room limit that the actor's `room.emit` does not have
(`pkg/caps/room/room.go:201`).

## 6. Errors in the designs

Checked against the code at `4e65125`; most appeared in more than one
document.

| Error | Fact |
|---|---|
| Tools run with the store's authority (Opus and Fable, baseline) | A read-only or restricted caller could start a run whose tools write; both judge families flagged it. `sample`'s tools run as the caller (`Actor.Later` keeps the principal, `pkg/actor/modules.go:103`). |
| The room's 4,096-byte limit applied to actor events | Only pages' `Rooms.Emit` checks it (`room.go:170`); `EmitFromStore` does not. |
| Rounds counted without the final answer | The page agent's loop adds one call after its iterations (`WithFinalAnswer`, `pkg/doors/pages/agent/agent.go:296`). |
| A run kept alive outside any event | The actor retires when no event is parked (`pkg/actor/actor.go:700`); a run must be a parked event or pin the actor. |
| Shared code placed between doors | `doorsApart` forbids a door importing another (`internal/archtest/deps_test.go:66`); shared code goes in `pkg/caps`. |
| Tool calls through `Actor.send` with long timeouts | `send` caps a call at `CallTimeout` (60 s). |
| A snapshot number taken as existing | `Store.Ref` returns any number (`pkg/store/files.go:398`); reads at a missing one see an empty tree. |
| Policy cell `agent` | The page agent and `sample` both use the `sample` cell. |

## 7. Process

- Time for both guides ranged from 8 minutes (Terra low) to 53 (DeepSeek).
  The Pi cells were slowest and committed least and most: GLM 2 commits,
  DeepSeek 61 commits, and DeepSeek edited `ttmp/vocabulary.yaml` outside
  its ticket.
- One Codex cell (Luna low, round 3) could not write the shared worktree
  index and committed through the common git directory, leaving its index
  stale; resetting the index found the files identical to `HEAD`.
- Opus with the policy made one commit for its whole vendoring task, where
  the brief asks for commits along the way.
- No cell read another cell's work, the main checkout's tickets or the
  network (diary step 5 for the main rounds;
  `scripts/03-judging/isolation-claude.py` on the Claude policy round's
  transcripts).

## 8. What the final guides took

The final guides (SLOP3-033, SLOP3-034, design doc 01 each) use the
top-ranked document as their spine and replace parts of it where a lower
ranked document was simpler and correct:

- Agent: Terra high (slop policy) as the spine; the run as a private actor
  event parked on the chat run (Astra, generic policy) instead of the
  spine's new retention mechanism; streaming through the app's document
  with one coalesced callback at the chat app's 400 ms cadence (Sol,
  Terra low, Luna high); actor `sample`'s and the page agent's error codes.
- Vendor: Astra (generic policy) as the spine; reading `main` once as a
  number (several); the in-memory build guard and the `/`-terminated
  prefix (Sol); `TsconfigRaw` from the kit's own config (Fable's probe);
  and, after the Claude configurations' policy round, a three-line fix to
  `Store.Ref` instead of a `snap.ls` check.

## 9. Recommendations

- For design guides, use Terra low or Astra low in Codex with the generic
  policy as the default author: 7.5–8.0 on the better guide, about 10
  minutes, few wrong claims.
- Give the policy to every model, Claude models included. Keep the
  Precedents table: it is what lets the generic policy replace
  project-specific lists.
- Do not use Luna or GLM for design work; use DeepSeek, if at all, as a
  source of ideas, not of a final document.
- Judge with both families and compare each judge's own before and after;
  do not compare a Claude judge's absolute scores across sessions. Give
  the judges the full list of existing error codes.
- Check the load-bearing facts against the code before acting on a
  ranking: the best design came from merging documents, not from the
  top-ranked one alone.

## 10. Caveats

- One run per configuration and round; differences of one point are
  within the noise the anchors show.
- The policy rounds are recognizable to a judge (Precedents tables), so the
  judges were not blind to the condition, only to the author.
- The Claude configurations received the policy at the top of the prompt,
  the Codex ones as developer instructions.
- The Codex judge is the same model family as six of the ten authors.
