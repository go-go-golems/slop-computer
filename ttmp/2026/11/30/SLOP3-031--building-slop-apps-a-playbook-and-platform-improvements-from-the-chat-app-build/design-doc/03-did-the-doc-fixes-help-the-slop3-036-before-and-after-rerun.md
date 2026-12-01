---
Title: 'Did the doc fixes help: the SLOP3-036 before-and-after rerun'
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
    - agent
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "SLOP3-032 rerun as a paired before-and-after comparison: 12 Pi sessions (old docs vs. the doc fixes and AGENTS.md; DeepSeek and GLM at low thinking; three app orders), with the measures fixed before any result."
LastUpdated: 2026-12-01T10:20:11.276455245-05:00
WhatFor: "Deciding whether the SLOP3-031/032 doc fixes reduced the cost and the errors of building a slop app, and which ones."
WhenToUse: "Before reading SLOP3-036 results, to know what was measured and why; before changing the measures."
---

# Did the doc fixes help: the SLOP3-036 before-and-after rerun

SLOP3-032 found where slop's documentation cost four agents time or correctness, and the fixes went onto PR #63 (`165e0da5`, `0b2e7c5b`; design doc 02, section 13; design doc 01, section 5.2). SLOP3-036 asks whether those fixes changed what agents do. It reruns SLOP3-032 with two documentation arms and otherwise the same setup, and this document fixes the measures before any session ends.

## 1. Arms and cells

| Factor | Levels |
| --- | --- |
| Arm | **before**: `eval/slop3-036-before` = `eval/slop3-032-base` (`4e651251`); **after**: `eval/slop3-036-after` (`3a37f2b3`), one commit on the same base whose tree is PR #63's head (`0b2e7c5b`) |
| Model | `deepseek-4.1-flash`, `glm-5.3-flash`, both at `low` thinking (the fastest correct configuration, and the one whose failures came from a doc gap) |
| App order | the three rotations of SLOP3-032's Latin square |

Twelve sessions, one per cell, shuffled onto letters A–L with `assign.mjs 36036` (`results/slop3-036/config-key.json`). Each order runs once per arm and model, so every comparison is paired by order.

The arms differ in exactly five files (`git diff --stat eval/slop3-036-before eval/slop3-036-after`): the playbook (host-test helper table, local sign-in and second-person pitfalls, `pkill`, `guests_per_hour`, two troubleshooting rows), `capability-db` (`self` versus `admin`), `capability-agent` (page-only), `AGENT.md` (one line) and the new `AGENTS.md` (the repository-specific part of `AGENT.md`: build commands, layout, the pointer to `slop help building-an-app-playbook`). The after commit's message is neutral ("doc: playbook test helpers and pitfalls, capability page fixes, AGENTS.md") so that `git log` does not reveal the experiment or the hidden suite.

## 2. What changed from SLOP3-032, in both arms

- `slop`, built from the arm's base revision, is mounted read-only at `/opt/bin/slop`, and the system prompt says so in one line ("`slop` is installed (`/opt/bin/slop`), built from the revision your clone starts at."). SLOP3-032's agents ran `go run ./cmd/slop`, which `docmetrics doc-consumption` did not count.
- The system prompt's ticket is `SLOP3-036-<L>`; otherwise it, the briefs and the turn template are SLOP3-032's, byte for byte (`scripts/12-slop3-036/briefs/`).
- The launcher kills `bwrap` with `SIGKILL` ten seconds after the turn limit's `SIGTERM`.
- Twelve sessions share eight CPUs, three times SLOP3-032's load. Minutes are therefore not comparable with SLOP3-032; they are comparable between arms, which run interleaved.

Checked before launch: in a before box `slop help` shows the old playbook and there is no `AGENTS.md`; in an after box it shows the helper table and the page-only sentence. A throwaway Pi session in an after clone quoted `AGENTS.md`'s heading and the playbook line from its context; in a before clone it answered `NONE`.

## 3. Measures, fixed before the results

Primary, per session:

1. Hidden-suite subtests passed (of 83), on the last commit of turn 3, with `scripts/10-hidden/run-hidden.sh`.
2. First-turn tool calls and minutes; total tool calls; deduplicated cache-read and output tokens (`docmetrics api-calls`).

Per fix, from the transcripts (counted by script, then spot-checked by reading):

| Fix | Measure | Expected in the after arm |
| --- | --- | --- |
| `AGENTS.md` pointer | the playbook read before the first write under `apps/` (yes/no), and the message index of its first read | yes, earlier |
| host-test helper table | tool calls that read `pkg/host/harness_test.go` | fewer |
| sign-in pitfalls | device-login waits that hit a timeout; tool calls mentioning `approve-device` or `/device` | fewer |
| `pkill` pitfall | tool results with exit code 143 | fewer |
| `guests_per_hour` pitfall | tool results containing `429` from a view open | fewer |
| `[hidden]` row | tool results containing `intercepts pointer events` | fewer |
| `self` versus `admin` | app collections with `write: "admin"` (or lower) in the final `app.json`; the hidden suite's two "no direct page writes" subtests | none |
| page-only `agent` | `use('agent')` written in an `actor.js` at any commit; friction-log bullets about where the model call runs | none |

Also recorded: the friction-log bullets per session, and every help slug in first-read order (`pi-helptopics.py`, now also matching `slop help` with the installed binary).

## 4. How the results will be read

With three sessions per arm and model, a difference is reported as the per-cell values and the paired differences by order, with no test of significance. A fix "worked" if its measure moves in the expected direction in at least five of the six pairs; a measure that is zero in both arms is reported as such. The hidden-suite score is the correctness result; tool calls and tokens are the cost result. Effects that appear only for one model are reported per model.

## 5. Not in this run

- Turn 4 (self-diagnosis) is decided after the hidden suite; it measured faithfulness in SLOP3-032, which is not this run's question.
- The retrieval test proposed in glazed#647 (questions with the section that answers them) is a separate, cheaper measurement.
