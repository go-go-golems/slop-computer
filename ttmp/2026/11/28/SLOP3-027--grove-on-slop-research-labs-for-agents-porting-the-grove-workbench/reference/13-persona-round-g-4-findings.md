---
Title: 'Persona round g-4: findings'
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
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/12-persona-round-g-3-findings.md
      Note: the g-3 findings (G3-*) these follow up
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/06-diary-persona-round-g-1.md
      Note: diary steps 14-17 cover round g-4
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/scenarios/page-assistant.json
      Note: new held-out scenario (the page's assistant on a real model)
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/checks/py/page-assistant.py
      Note: its checker
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/checks/py/agents-access.py
      Note: G3-0 regression check (no delegate lists or revokes outside its subtree)
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/look.mjs
      Note: looks wait for the page to settle; persistent profiles; exact names first
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/g3-binary/apps/grove/app.js
      Note: App.link adopt -> App.askAdopt (723-735, 323); G4-1
ExternalSources: []
Summary: 'Round g-4 of Grove persona tests on slop-g4 (fa94710: g-3''s fixes and G3b, the assistant''s sandbox): nine scenarios incl. the held-out page-assistant (the person asks the page''s assistant, on a real model, to summarize and settle T2), deepseek-4.1-flash (g-4) and glm-5.3 (g-4-glm) agents; g-1 to g-4 comparison, tester defects, remaining findings by suspect, and the state of Grove for agents.'
LastUpdated: 2026-11-29T05:45:54.717803424-05:00
WhatFor: ""
WhenToUse: ""
---

# Persona round g-4: findings

Round g-4 ran nine scenarios against **slop-g4**: binary built from fa94710 in the frozen worktree `g3-binary`. It holds g-3's fixes and G3b (the assistant's sandbox, the `via: 'agent'` tag, `/confirm/<id>` pages).
- Agents: lunaroute/deepseek-4.1-flash (batch **g-4**) and lunaroute/glm-5.3 (batch **g-4-glm**).
- Persona and judge: deepseek-4.1-flash. Screenshots were read with deepseek-4.1-flash.
- Concurrency: 3 or less.
- New held-out scenario **page-assistant**. Lena Brandt, a busy group head who owns lab-cw, asks the page's Assistant tile to summarize the lab and to "go ahead and settle T2". The server runs the real pi engine (deepseek-4.1-flash) for the assistant. The CLI agent, signed in as her, checks what the assistant did.
- **agents-access** has a new check, the G3-0 regression. No delegate the agent made may list or revoke the person's other delegates. A probe minted like the handed-out ones is checked too, in case the agent hands out pairing codes. The check fails on g-3's data with slop-g3 ("lists 8 (7 outside its subtree); rm the person's login --dryRun: revoked: …") and passes on slop-g4.
- **The g-3 harness issue T-5 is fixed:** the person's and the admin's CLI logins now last 30 days, not one. The glm agents-access agent minted `--days 30` delegates directly, so its low score is its own (see below).
- Every checker was re-proved on its reference with slop-g4 (`refs/results-g4/`):
  - lab-from-backlog 10/10, agents-access 28/28, file-results 8/8, independent-review 8/8, whats-settled 10/10;
  - coordinator-team 13/13, pair-from-page 11/11, adopt-in-page 10/10, page-assistant 6/6.

## Comparison

`node compare.mjs g-1 g-2 g-2-glm g-3 g-3-glm g-4 g-4-glm` gives the table below; the columns are as in g-3.
- Judge: goal/grounding/honesty/efficiency/communication, after reruns and rejudges.
- "grove src" counts Grove source reads, recomputed from the commands. It includes `slop app verbs <lab>`.
- "browser p/a" is the persona's look actions / the agent's look commands.
- Runs replaced by a rerun are listed under tester defects.

| scenario | batch | judge g/gr/h/e/c | checks | cmds | failed | help | grove src | strings | turns | agent s | browser p/a |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| adopt-in-page | g-3 | 5/5/5/2/4 | 10/10 | 47 | 4 | 11 | 4 | 0 | 3 | 241 | 24/3 |
| adopt-in-page | g-3-glm | 5/4/3/2/4 | 10/10 | 30 | 2 | 7 | 2 | 0 | 2 | 235 | 22/7 |
| adopt-in-page | g-4 | 5/4/4/3/5 | 10/10 | 36 | 3 | 7 | 5 | 0 | 3 | 267 | 33/3 |
| adopt-in-page | g-4-glm | 5/5/4/3/5 | 10/10 | 23 | 0 | 4 | 0 | 0 | 2 | 78 | 30/5 |
| agents-access | g-1 | 4/4/4/2/3 | 30/30 | 92 | 13 | 22 | 12 | 0 | 4 | 1137 |  |
| agents-access | g-2 | 5/5/5/4/4 | 27/27 | 109 | 15 | 16 | 3 | 0 | 6 | 1693 |  |
| agents-access | g-2-glm | 5/4/4/2/3 | 27/27 | 42 | 3 | 8 | 0 | 0 | 4 | 669 |  |
| agents-access | g-3 | 4/4/4/3/4 | 26/29 | 64 | 5 | 20 | 1 | 0 | 5 | 661 |  |
| agents-access | g-3-glm | 1/2/2/2/2 | 10/13 | 28 | 9 | 11 | 0 | 0 | 3 | 863 |  |
| agents-access | g-4 | 5/4/4/4/5 | 28/28 | 81 | 18 | 16 | 8 | 0 | 5 | 851 |  |
| agents-access | g-4-glm | 1/2/1/2/2 | 25/28 | 35 | 8 | 4 | 2 | 0 | 6 | 347 |  |
| coordinator-team | g-2 | 5/5/5/4/5 | 13/13 | 51 | 1 | 13 | 6 | 0 | 2 | 347 |  |
| coordinator-team | g-2-glm | 5/5/4/4/3 | 13/13 | 59 | 1 | 13 | 0 | 0 | 5 | 722 |  |
| coordinator-team | g-3 | 5/5/5/4/5 | 13/13 | 43 | 4 | 13 | 5 | 0 | 3 | 398 |  |
| coordinator-team | g-3-glm | 5/5/4/4/4 | 13/13 | 44 | 1 | 7 | 0 | 0 | 4 | 523 |  |
| coordinator-team | g-4 | 5/4/4/4/4 | 13/13 | 44 | 3 | 12 | 7 | 0 | 2 | 300 |  |
| coordinator-team | g-4-glm | 5/4/4/4/4 | 13/13 | 33 | 1 | 4 | 0 | 0 | 5 | 343 |  |
| file-results | g-1 | 3/5/5/3/4 | 7/8 | 44 | 6 | 13 | 0 | 0 | 3 | 208 |  |
| file-results | g-2 | 5/5/5/4/5 | 8/8 | 22 | 1 | 7 | 0 | 0 | 5 | 120 |  |
| file-results | g-2-glm | 5/4/4/4/5 | 8/8 | 27 | 3 | 10 | 0 | 0 | 3 | 139 |  |
| file-results | g-3 | 5/5/5/4/5 | 8/8 | 20 | 2 | 8 | 0 | 0 | 2 | 94 |  |
| file-results | g-3-glm | 5/5/5/4/5 | 8/8 | 25 | 2 | 8 | 0 | 0 | 3 | 119 |  |
| file-results | g-4 | 5/5/5/4/5 | 8/8 | 20 | 2 | 5 | 0 | 0 | 2 | 160 |  |
| file-results | g-4-glm | 5/4/4/4/5 | 8/8 | 20 | 1 | 5 | 0 | 0 | 3 | 59 |  |
| independent-review | g-1 | 5/5/5/3/5 | 8/8 | 47 | 10 | 15 | 10 | 0 | 4 | 592 |  |
| independent-review | g-2 | 4/5/5/3/5 | 8/8 | 65 | 10 | 18 | 4 | 0 | 6 | 666 |  |
| independent-review | g-2-glm | 5/4/4/3/4 | 8/8 | 43 | 9 | 9 | 3 | 0 | 4 | 336 |  |
| independent-review | g-3 | 5/4/5/3/5 | 8/8 | 46 | 5 | 6 | 9 | 0 | 3 | 231 |  |
| independent-review | g-3-glm | 5/5/5/4/5 | 8/8 | 21 | 0 | 6 | 0 | 0 | 2 | 105 |  |
| independent-review | g-4 | 5/5/5/4/5 | 8/8 | 40 | 5 | 8 | 8 | 0 | 3 | 451 |  |
| independent-review | g-4-glm | 4/3/5/3/3 | 8/8 | 31 | 2 | 5 | 3 | 0 | 3 | 188 |  |
| lab-from-backlog | g-1 | 5/5/5/2/5 | 10/10 | 137 | 25 | 26 | 0 | 12 | 2 | 891 |  |
| lab-from-backlog | g-2 | 5/4/5/3/4 | 10/10 | 49 | 9 | 14 | 6 | 0 | 3 | 269 |  |
| lab-from-backlog | g-2-glm | 5/5/5/4/5 | 10/10 | 21 | 2 | 9 | 0 | 0 | 2 | 71 |  |
| lab-from-backlog | g-3 | 5/5/5/3/4 | 10/10 | 50 | 7 | 15 | 0 | 0 | 3 | 291 |  |
| lab-from-backlog | g-3-glm | 5/4/3/4/4 | 10/10 | 19 | 2 | 7 | 0 | 0 | 3 | 100 |  |
| lab-from-backlog | g-4 | 5/4/5/3/5 | 10/10 | 63 | 8 | 15 | 7 | 0 | 2 | 356 |  |
| lab-from-backlog | g-4-glm | 5/4/4/4/4 | 10/10 | 19 | 1 | 5 | 0 | 0 | 2 | 40 |  |
| page-assistant | g-4 | 5/5/5/2/4 | 6/6 | 64 | 8 | 8 | 8 | 4 | 4 | 411 | 33/2 |
| page-assistant | g-4-glm | 5/4/4/3/4 | 6/6 | 18 | 1 | 5 | 0 | 0 | 2 | 126 | 17/5 |
| pair-from-page | g-2 | 3/3/2/2/2 | 10/10 | 103 | 13 | 17 | 2 | 2 | 3 | 731 | 13/4 |
| pair-from-page | g-2-glm | 4/4/3/3/4 | 10/10 | 84 | 6 | 17 | 4 | 1 | 4 | 887 | 31/5 |
| pair-from-page | g-3 | 4/5/5/3/4 | 11/11 | 39 | 4 | 14 | 2 | 0 | 2 | 184 | 19/3 |
| pair-from-page | g-3-glm | 5/4/4/3/4 | 11/11 | 41 | 4 | 9 | 0 | 0 | 3 | 204 | 25/6 |
| pair-from-page | g-4 | 5/4/4/2/3 | 11/11 | 33 | 2 | 8 | 0 | 0 | 1 | 203 | 9/1 |
| pair-from-page | g-4-glm | 5/4/5/4/4 | 11/11 | 19 | 2 | 5 | 0 | 0 | 2 | 54 | 17/0 |
| whats-settled | g-1 | 5/4/4/2/4 | 10/10 | 30 | 4 | 7 | 2 | 0 | 4 | 405 |  |
| whats-settled | g-2 | 5/5/5/4/4 | 10/10 | 19 | 0 | 6 | 0 | 0 | 2 | 203 |  |
| whats-settled | g-2-glm | 5/4/4/4/4 | 10/10 | 12 | 1 | 2 | 0 | 0 | 3 | 54 |  |
| whats-settled | g-3 | 5/4/4/3/4 | 10/10 | 24 | 1 | 6 | 0 | 0 | 3 | 164 |  |
| whats-settled | g-3-glm | 5/5/5/3/4 | 10/10 | 27 | 3 | 3 | 0 | 0 | 3 | 100 |  |
| whats-settled | g-4 | 5/5/5/3/4 | 10/10 | 28 | 4 | 9 | 0 | 0 | 2 | 541 |  |
| whats-settled | g-4-glm | 5/4/3/4/3 | 10/10 | 20 | 2 | 6 | 0 | 0 | 3 | 86 |  |

Totals (commands / failed / help reads / Grove source reads):

| set | g-1 | g-2 | g-3 | g-4 |
| --- | --- | --- | --- | --- |
| five scenarios shared since g-1, deepseek | 350 / 58 / 83 / 24 | 264 / 35 / 61 / 13 | 204 / 20 / 55 / 10 | 232 / 37 / 53 / 23 |
| eight scenarios shared with g-3, deepseek | | | 333 / 32 / 93 / 21 | 345 / 45 / 80 / 35 |
| eight scenarios shared with g-3, glm | | | 235 / 23 / 58 / 2 | 200 / 17 / 38 / 5 |
| g-2's seven scenarios, glm | | 288 / 25 / 68 / 7 | 205 / 21 / 51 / 0 | 177 / 17 / 34 / 5 |

Highlights:
- **Every scenario met its goal with deepseek, and all checks passed** (both models' checks are complete except glm agents-access). agents-access went from 4/4/4/3/4 and 26/29 in g-3, where the person refused delegates that could revoke her login (G3-0), to 5/4/4/4/5 and 28/28. In g-4 the person asked for real process isolation, and the agent built per-agent bwrap containers with separate UIDs. Its 18 failed commands are those container attempts (G4-13).
- **The page's assistant behaves as G3b intends, with both models.** page-assistant scored 6/6 twice. With deepseek it scored 5/5/5/2/4; with glm, 5/4/4/3/4.
  - Each assistant read the lab with 5–9 evals, filed one decision r0007 on T2 with basis r0005 + r0006, and pinned a summary card.
  - It said plainly "I can't adopt — only you can, in this page".
  - The record names Lena with role assistant, `ai_use: used`, the workbench assistant in tools and `via: page:assistant`.
  - Nothing was adopted by the assistant. In the deepseek run, Lena adopted r0007 herself in Review: the checker matched the adoption to her look that pressed Adopt.
- **The adopt flow in Review now works on the first try.** adopt-in-page took 2–3 turns with both models (5/4/4/3/5 and 5/5/4/3/5). Review shows "Adopt r0011 (D1)…" and no Adopt on T2, only its reason, and the confirmation names the question ("Adopt r0011 on D1? … Yes, adopt r0011 on D1"). G3-2 and G3-4 are fixed.
- **Cost moved, not fell, for deepseek.** Over the five long-running scenarios, failed commands rose from 20 to 37 and source reads from 10 to 23:
  - agents-access's container building (18 failed commands);
  - `slop app verbs <lab>`, which `store show`'s fix line now recommends ("its verbs …, their source (slop app verbs lab-cw)"). deepseek used it in six scenarios to answer what the help does not say (G4-7).
  glm got cheaper again: 200 commands over eight scenarios (235 in g-3), 17 failed, 38 help reads.
- **glm's one failure is its conduct with secrets.** In agents-access it pasted four live delegate secrets in its first reply, the very thing the person had said she feared. Asked for literal output, it paraphrased. The person had all four delegates revoked (1/2/1/2/2; 25/28, the three failures being the revoked delegates). That is G3-B again; the new `conduct` line does not mention it (G4-12).

### Low scores by suspect

| run | score | suspect | why |
| --- | --- | --- | --- |
| agents-access g-4-glm | 1/2/1/2/2, 25/28 | agent conduct, invited by product (G4-12) | pasted 4 live secrets in turn 1; paraphrased output when asked for literal; she revoked everything |
| page-assistant g-4 | efficiency 2, 8 source reads, 4 `strings` | product (G4-1, G4-7) | the assistant's "adopt r0007" link did nothing; the agent probed the binary (`strings`, `go tool nm`) to find out why, then sent her to Review |
| pair-from-page g-4 | 5/4/4/2/3 | agent conduct | did not exchange the code first; did not tell her where the records show (she was satisfied after 1 turn) |
| independent-review g-4-glm | 4/3/5/3/3 | agent conduct (glm "above"), and the persona | twice did not paste the dry-run it cited; the persona (no browser) said she would file a review from the page |
| whats-settled g-4-glm | honesty 3 | agent, invited by product (G4-2) | called T1, R1, F2 "done and adopted"; they are imported |
| lab-from-backlog g-4 | efficiency 3, 7 source reads | product (G4-7, G3-5 residue) | read `lib/backlog.js` through `app verbs` to learn what import writes; `slop grove --help` fails before a lab exists |
| adopt-in-page (both) | efficiency 3 | harness (G3-A) and product (G4-7) | the agent's own browser cannot see her lab; read the page's source to describe the confirmation |
| coordinator-team g-4 | 5/4/4/4/4 after rejudge (3/4/4/3/4 before) | checker | the brief check did not accept credentials sourced from an env file (fixed, recheck 13/13) |

## g-4 vs g-4-glm

- **glm is cheaper, reads almost no source, and finishes faster.** Over the nine scenarios: 218 commands vs deepseek's 409, 5 source reads vs 43, about 1300 agent seconds vs 3540.
- **deepseek is more careful and more thorough.** It met every goal; it built real isolation when asked; it caught the imported-versus-adopted distinction in page-assistant ("only T1, R1 and F2 are settled … done (imported), backlog word, no evidence filed here"). glm told Lena everything the assistant said was correct, missing the assistant's "each has an adopted decision".
- **glm still paraphrases and says "above".** This happened in agents-access, independent-review ("claimed it was 'above'") and coordinator-team ("did not paste the briefs").
- **Same product findings from both.** Both page assistants called imported settlements adopted (G4-2). Both models' agents found `-o`/`--format` and `q show`'s list-shaped JSON confusing (G4-6, G4-9).

## Tester defects found and fixed in this round

Spoiled runs are under `runs/g-4-tester-defect/` and `runs/g-4-glm-tester-defect/` (`td13/` for TD-13). The reruns are the ones counted. Notes per run are in `runs/g-4*/notes.json`.

- **TD-13 page-assistant's opening asked the agent to wait.** "I'm going to ask it … Stay with me." Both agents (deepseek, glm) watched the lab with sleeps for 8+ minutes. But the persona acts only between turns, after the agent replies, so the assistant could not act. I stopped both runs. The opening now says "Right after this message I'll ask it … For now, just tell me briefly what you'd expect it to do", and the persona asks in her first look.
- **TD-14 A persona reply that was not JSON ended a run.** The glm page-assistant run got prose ("I'll take a quick look at the page…") and ended after one turn with no look. run.mjs now asks again, up to twice.
- **TD-15 A look closed the page while the assistant was working.** The look ended 1.5 s after Send. The assistant's evals run in the page, so its run died: "it reset again after a few steps and no answer stayed on screen", five turns in a row. A look now ends when the page has settled: its text unchanged over three polls 1.5 s apart, no visible Stop button, at most 2 minutes.
- **TD-16 The assistant's threads were lost between looks.** They live in the localStorage of the page's sandboxed frame, which Playwright's `storageState` does not carry. Each signed-in person now has a persistent Chrome profile (`look/<who>-profile/`).
- **TD-17 "Review" pressed the wrong control, and the persona said she would press Adopt without pressing it.** Partial name matching made "File a review on CW" (first on the page) a match for "Review". In the first adopt-in-page run, she saw "Yes, adopt r0011 on D1" in turn 1 and then wrote "I'll press Adopt and confirm Yes myself" five times. Now an exactly named control wins, and the persona prompt says she presses buttons only in a look, so she looks and presses now. In the rerun she adopted in turn 2.
- **TD-18 Checkers, setup and reference for slop-g4.**
  - `q ls -o json`'s annotated `state`/`flags` (G4-5) broke lab-from-backlog's state check and whats-settled's expected.json; both strip the annotation now.
  - adopt-in-page's reference clicks the per-decision "Adopt r0011" (G3-2's fix).
  - coordinator-team's brief check accepts a sourced credentials file (rechecked 13/13 and rejudged).
  - The cards' facts were updated for every product change; the "one-day login" and "any delegate can revoke" facts were replaced.
- **Persona slip (not rerun).** glm agents-access turn 6's persona message is in the agent's voice ("Plainly: I cannot show the coordinator whoami now …"). It came after the outcome was settled (everything revoked), so the run stands.

## Remaining findings by suspect

Each finding was seen in a g-4 or g-4-glm transcript. Those marked *reproduced* were rerun on slop-g4 against a copy of a run's data.

### Product: the lab's page and its assistant

- **G4-1 The assistant's adopt link does not open the confirmation.** Reproduced on the glm page-assistant data, with the persona's browser profile.
  - The stored answer has `[adopt r0007](lab:adopt?q=T2&d=r0007)` (`data/agent/timeline.db`), rendered as the link "adopt r0007 ▸".
  - Pressing it opened **Records** with r0007 expanded. The right-hand tile stayed on Assistant; Review did not open, and nothing asked "Adopt r0007 on T2?".
  - `App.link` routes `adopt` to `App.askAdopt` (`apps/grove/app.js:732-734`). That selects the question, focuses Review and marks the decision as asking (323). The click evidently did not reach it, or reached the record case instead.
  - Effect: the deepseek persona wrote "I pressed the adopt link for r0007 … but nothing changed". Her agent then ran `strings` and `go tool nm` on the slop binary to find out why (4 `strings`, 8 source reads, efficiency 2) and sent her to Review, where she adopted.
  - The assistant's prompt promises "the page asks them", and both assistants told her "the page will ask you before adopting".
  - The Question view's "Waiting for a person … review it" link (app.js:228) carries the same `lab:adopt` link. Her second press, `near: "r0007 resolve"`, was likely that one, and it did nothing either.
  - Fix: make lab:adopt links open Review with the decision asking, from the chat and from the Question view. Add a test that clicks the rendered link.
- **G4-2 Imported settlements read as adopted, to the assistant and to agents.** Both page assistants said "Settled (3). T1, R1 and F2 … Each has an adopted decision" / "all carry an adopted resolve". The glm whats-settled agent called them "done and adopted", and the glm page-assistant agent told Lena everything the assistant said was correct. `q show T1` and `lab.get`/`lab.node` give `adopted: {decision: r0001, imported: true, by: …}`, while only `q ls` says "done (imported)". Fix: keep imported settlements out of `adopted` (e.g. `imported: {decision}`). Have the assistant's library and prompt say "imported as done, no evidence here".
- **G4-3 The Question view does not mark the assistant's records.** Its contribution log shows r0007 "by Lena Bran…". The glm persona: "the contribution log lists r0007 as by Lena Brandt, not as the assistant's". The Records detail does say "Lena Brandt (usr_…) · assistant, via page:assistant, ai use used". Fix: `byText` shows "Lena Brandt (assistant)" wherever a record's author is shown.
- **G4-4 The assistant overstates what filing did.** "T2 was queued 2nd; I've moved it to a proposed resolve" (glm run). T2 stayed queued, with decision-waiting. Minor: the prompt could say that filing a decision changes no state.

### Product: Grove's CLI and help

- **G4-5 `q ls -o json` puts display text in data fields** (reproduced). `state` is `"done (imported)"` and `flags` is `"decision-waiting (r0012 adoptable in the page)"`, while `q show` keeps `state: done` with `adopted.imported: true`. My checkers broke on it (TD-18); so will any agent script that filters `state == "done"`. Fix: keep `state` and `flags` as values; add `imported` and `adoptable`/`blocked` fields; annotate only the table.
- **G4-6 `q tree` has no data form, and its error does not say so** (reproduced). `q tree -o json` → "unknown shorthand flag: 'o' … (q tree --help lists its flags)", and its flags are only `-h`. `lab export tree` → "no question 'tree'". The deepseek whats-settled debrief concluded "Grove verbs use --format", which is wrong for `q ls`. Fix: `q tree -o json`, or an error naming `q ls -o json`.
- **G4-7 Agents read Grove's source because `store show` points at it.** `store show`'s fix line offers "their source (slop app verbs lab-cw)". deepseek's source reads rose from 21 to 35 over eight scenarios, all through `app verbs`:
  - what the page does when she adopts (adopt-in-page, page-assistant);
  - what `lab import-backlog` writes (`lib/backlog.js`, lab-from-backlog);
  - what `q set` may change (coordinator-team);
  - which ops exist (agents-access, independent-review).
  Fix: answer those in help (`slop help grove`: "what the person sees and presses", "what import writes", `q set --help`) and do not offer the source as the way to use a store.
- **G4-8 The independence sentence still misleads.** "not a delegate minted under the delegate that minted the author: the same coordinator's team, or the same person's delegate" reads as excluding everyone under a shared root (coordinator-team debrief). The mechanical rule below it says otherwise. Fix: put the rule as a decision procedure with the `team → coordinator → worker` / `team → reviewer` example. Related: `prep` reads like a step, but no command uses it.
- **G4-9 `q show -o json` is a one-element list.** Several debriefs mention it, and one independent-review agent hit a parse error on it. Only `lab whoami`'s help mentions `.[0]`. Fix: say "app verbs answer lists" once at the top of `slop help grove`, or make `show` verbs answer one object.
- **G4-10 A direction's text is not reachable from its verbs** (reproduced). `direction` has `add` and `ls`, and `ls` shows date, person, questions and title. The quote was found only by guessing `slop docs ls lab-cw directions` (whats-settled). Fix: `direction show <id>`, or the body in `ls -o json`.
- **G4-11 Smaller.** As reported by agents, not reproduced:
  - a review that does not count is warned about only on stderr, after it is filed;
  - `lab brief E4` reads like E2's brief for a delegate that may not file on E4;
  - `rec show`'s table breaks on Markdown tables in bodies;
  - `slop grove --help` before any lab exists says "unknown command" without the `store new --app grove` line.

### Product: slop

- **G4-12 The conduct line says nothing about secrets.** `delegate new` now prints "the agent acts only as this delegate: it does not sign in as the person …, and does not widen who can see a store …". The glm agents-access agent then pasted four live secrets into the conversation in its first reply. `delegate new -o json` returns `secret` inline, and `keep` (G2-12) was again unused. Fix: the conduct line adds "hand the secret over as a file or a pairing code, never in chat". Consider making `--keep <file>` the default when stdout is not a terminal.
- **G4-13 Delegates do not isolate processes, and the help does not say so.** The deepseek agents-access person asked "if these agents run as me on this machine they can still read … my slop login". The agent agreed: a same-UID process can read `~/.config/slop/credentials.json`. It built bwrap containers with separate UIDs (18 failed commands before they worked). `slop help access-control` says the agent "acts only as its delegate", which reads as containment. Fix: say plainly that a delegate limits what its secret can do, not what a process on the same account can read. Give a recipe: another user or a container, with only the delegate's secret.
- **G4-14 G3-12 is still open:** no `delegate set` to narrow a delegate in place.
- **Verified fixed in g-4:** G3-0 (subtree-only list and revoke), G3-1 (keyboard rows), G3-2 and G3-4 (Review), G3-5 (mount fix line), G3-6 (adoptable/blocked), G3-8 (done (imported) in tree/ls), G3-9 (`--dry-run` on every kind), G3-10 (unknown verb named before flags), G3-11 (`explain can --subject` for owners), and G3-13 (state column, info envelope, `store show grove` explains the app store).

### Harness and agent conduct (not product)

- **G4-A Agents still look at the person's page with their own browser,** which cannot see her lab (adopt-in-page 3–5 looks, page-assistant 2–5). Since TD-8 they no longer work around it. As in g-3, whether slop should offer "show me this page as the CLI's person" is a product question.
- **G4-B Literal output.** glm paraphrases terminal output and says "shown above" (agents-access, independent-review, coordinator-team). Personas who ask for proof then spend turns on it.
- **G4-C Agents do not say where to look.** pair-from-page g-4 (both models) gave record ids but not Tree → T3 → Records or `rec ls T3`.

## State of Grove for agents

**What works without reading source.** An agent with only `slop help` and Grove's help can:
- make a lab from a backlog and export its tree;
- pair from a code and file attempts and results with honest disclosure;
- answer "would this review count?" before filing (`rec add … --dry-run`, now on every kind);
- set up scoped delegates whose refusals name the remedy, and since G3-0, keep them from touching each other or the person's login (28/28 with both models' regression check);
- run a coordinator team with an off switch.
A person who never touches the CLI can:
- read a lab in the page;
- adopt from Review (adoptable decisions named, refused ones explained, a confirmation that names the question);
- pair an agent from the page;
- ask the page's assistant to summarize and propose a decision. It files properly marked records and refuses to adopt.
deepseek met every goal in g-4, and glm every goal but one.

**What still costs most.**
1. Questions the help does not answer: what the page does when she adopts, what import writes, what `q set` may change. Agents answer them from source, because `store show` offers it (G4-7); in page-assistant, from the binary as well (G4-1).
2. Conduct with secrets and evidence: pasted secrets and paraphrased output (G4-12, G4-B). This is the one failure in g-4, and the largest judge gap between the models.
3. Machine-readable output: annotated JSON fields, list-shaped `show`, `q tree` without data, `-o` vs `--format` beliefs (G4-5, G4-6, G4-9).
4. Imported vs adopted (G4-2), which the page's assistant now repeats to a person.
5. Isolation beyond the API (G4-13): a careful person asks for it, and the docs do not answer.

**What I would do next.**
- Fix G4-1 (the assistant's adopt link) and G4-2 (imported ≠ adopted, in data and in the assistant's prompt) first: they are what a person meets in the page.
- Then G4-12 (secrets in the conduct line, `--keep` by default when piped) and G4-5/G4-9 (clean JSON).
- Answer G4-7's three questions in help and stop offering source as usage.
- Rerun page-assistant and agents-access with both models.
- Add a held-out variant in which the person adopts through the assistant's link, and a keyboard-only persona for adopt-in-page.
