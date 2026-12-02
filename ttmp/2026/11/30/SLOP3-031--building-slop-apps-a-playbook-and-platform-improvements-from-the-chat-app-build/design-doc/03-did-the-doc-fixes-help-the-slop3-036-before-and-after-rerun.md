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

## 6. Results (2026-12-01)

The twelve sessions ran from 15:21 to 17:53 UTC; every turn ended on its own (no timeouts), every session committed everything, and every credential scan was clean. The hidden suite's five frozen files passed `sha256sum -c` before the run. Per-session values are in `results/slop3-036/measures.{md,json}` (`scripts/12-slop3-036/measures.py`), the suite's output in `results/slop3-036/hidden/<L>/`.

### 6.1 Per arm and model

| Model | Arm | Hidden suite (of 249) | First-turn tool calls | All tool calls | Cache-read tokens | Minutes | Playbook read before the first app file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| deepseek, low | before | 249 | 93, 81, 92 | 428 | 45.5 M | 143 | 1 of 3 |
| deepseek, low | after | 249 | 74, 126, 86 | 509 | 59.7 M | 187 | 3 of 3 |
| glm, low | before | 242 | 82, 91, 120 | 583 | 43.0 M | 194 | 1 of 3 |
| glm, low | after | 248 | 186, 119, 133 | 1,144 | 128.4 M | 392 | 3 of 3 |

### 6.2 Each fix against its measure

| Fix | Measure | Before (6 sessions) | After (6 sessions) | Pairs that moved as expected |
| --- | --- | --- | --- | --- |
| `AGENTS.md` pointer | playbook read before the first app file | 2 (C, G) | 6, at assistant message 1 to 3 | 4 of 6; the other 2 pairs were already "yes" before |
| `self` versus `admin` | the named collections with `write: "admin"`; the suite's owner direct-write subtests | D and G, all three apps (6 subtests failed) | none | 2 of 6; the other 4 pairs were already correct |
| page-only `agent` | `use('agent')` in an `actor.js` at any commit | 0 | 0 | none measurable |
| host-test helper table | reads of `pkg/host/harness_test.go` | 16 | 18 | 2 of 6 |
| `pkill` pitfall | tool results with exit 143 | 7 (all G) | 12 (A 6, B 4, F 1, I 1) | 1 of 6 |
| second-person sign-in | `auth login` runs that ended in a timeout | 0 | 3 (all J: an approval page with no Approve button; **corrected (SLOP3-037):** J's script cut the user code at its first digit, `grep -o 'code=[A-Z-]*'`, so the page had no code to approve, not a pending person) | 0 of 6 |
| `[hidden]` row | `intercepts pointer events` | 2 | 5 | 1 of 6 |
| `guests_per_hour` | `429` in a tool result | 1 | 1 | none measurable |

By the criterion fixed in section 4 (the expected direction in at least five of six pairs), no fix "worked": the two that changed behaviour were at a ceiling or a floor in four pairs. Read without the criterion, the two content changes with large effects are the pointer (6 of 6 against 2 of 6) and the `self`/`admin` contrast (no owner direct-write failure against two sessions with three each). The four pitfall-level changes did not change the behaviour they describe.

### 6.3 What the numbers mean

**The pointer changed the process, and the process raised the cost.** Every after-arm agent read the playbook first, and then did what it says: five of six wrote the apps' help pages (playbook step 9) against two of six before. The test layers did not differ by arm: one session in each skipped one (D, before, wrote no node tests; J, after, no Go host test). GLM's after arm used three times the cache-read tokens and twice the minutes of its before arm; DeepSeek's used a third more. The extra cost is the playbook's scope, not confusion: first-turn tool calls rose for GLM in every pair, and the hidden score rose with them.

**The correctness gain is where the before arm failed.** DeepSeek was correct in both arms (249 of 249). GLM rose from 242 to 248: D (80) and G (79) protected their collections with `write: "admin"`, exactly SLOP3-032's agent B's error, and no after-arm agent did. One after-arm session lost a subtest that the docs do not touch: J's poll answers `conflict` for duplicate options where the brief says `invalid_argument`. Outside the suite, C (before) left a document at `poll`/`board`/`qa` and I (after) one at `room` admin-writable from a page; the suite checks only the named collections.

**Warnings in a page do not change habits.** A read the playbook at its first message, wrote a `server.pid` as the pitfall recommends, and still ran `pkill -f "exe/slop"` six times, each killing its own shell (exit 143). J read the playbook, which has the second-person recipe, at its first message and still scripted the approval itself, scraping the user code with a pattern that drops digits, until three 15–30 s Playwright timeouts (first recorded here as the pending case; corrected in SLOP3-037's diary, step 3). The host-test helper table did not reduce reads of the harness. These are the costs a tool removes and a page does not: a login command (design doc 01, improvement 5), a server lifecycle the agent does not script (`slop serve --pidfile`, or the e2e kit of improvement 6), and an exported test harness (improvement 10).

### 6.4 Caveats

- Three sessions per arm and model; GLM's per-session spread (6.4 M to 58.0 M cache reads) is larger than most arm differences.
- Twelve sessions shared eight CPUs; minutes compare between arms only.
- The after arm changes five files at once; the pointer and the playbook's scope cannot be separated from the page fixes in this design.
- The diaries rarely name the fixed content (`h.fail`, the `self` sentence), so whether an agent used a specific fix is inferred from behaviour, not from its account.
- Turn 4 was not run: faithfulness was not this run's question, and the sessions are kept (`slop3-036-runs/<L>/home`) if it is wanted later.
