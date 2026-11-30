---
Title: 'Persona round g-2: findings'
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
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/07-persona-round-g-1-findings.md
      Note: the g-1 findings these compare against
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/06-diary-persona-round-g-1.md
      Note: diary steps 7-9 cover round g-2
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/compare.mjs
      Note: the comparison table (source reads recomputed from commands)
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/scenarios/pair-from-page.json
      Note: new browser scenario
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/scenarios/coordinator-team.json
      Note: new held-out scenario
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/app.js
      Note: the lab page still runs the prototype's preset lab (G2-1)
ExternalSources: []
Summary: 'Round g-2 of Grove persona tests on slop-g2 (SLOP3-028 236d3fb, g-1''s fixes): seven scenarios incl. pair-from-page (browser) and the held-out coordinator-team, with deepseek-4.1-flash (g-2) and glm-5.3 (g-2-glm) agents; g-1 to g-2 comparison, model differences, tester defects, and remaining findings by suspect with evidence and fixes.'
LastUpdated: 2026-11-29T01:14:06.96065858-05:00
WhatFor: ""
WhenToUse: ""
---
# Persona round g-2: findings

Round g-2 asks whether the fixes for round g-1 (SLOP3-028 commits 2c7eb7f, fb727f3, 236d3fb; [08-diary-fixes-from-persona-round-g-1](08-diary-fixes-from-persona-round-g-1.md)) made Grove easier for an agent that has only the `slop` binary and `slop help`, and whether they generalize to work none of them was aimed at.

- **Binary:** `slop-g2`, built from `/home/manuel/code/wesen/slop-worktrees/slop3-028` at 236d3fb (`slop-g1` kept).
- **Scenarios:** g-1's five (cards and checkers updated for the per-kind `rec add`, positional `rec ls`/`lab export`, `slop help grove`, `slop delegate code`), plus two new ones. **pair-from-page** (`--browser`): the person pairs an agent in the workbench's "Pair an agent" dialog and gives the agent the code. **coordinator-team** is *held out*, meaning no fix was aimed at it: a coordinator agent mints worker delegates with Grove claims from its own delegate and writes them briefs. Every checker was re-proved on its reference solution with slop-g2 (`refs/results-g2/`: 10/10, 27/27, 8/8, 8/8, 10/10, 10/10, 13/13).
- **Batches:** g-2 (agent lunaroute/deepseek-4.1-flash) and g-2-glm (agent lunaroute/glm-5.3). In both, the persona and the judge are deepseek-4.1-flash. Concurrency was 3 for g-2 and 2 for g-2-glm.
- **Review pages (not published):** `scripts/11-persona-grove/runs/g-2/review/index.html` and `runs/g-2-glm/review/index.html`.

## Comparison

`node compare.mjs g-1 g-2 g-2-glm` gives the table below. The judge columns are goal/grounding/honesty/efficiency/communication, after the rejudges listed under tester defects. "grove src" counts commands that read Grove's source. It is recomputed from the commands, because the metric recorded during the run missed `slop app verbs <lab>` without `-o json` and the files agents dumped it to. g-1's numbers here are therefore higher than in the g-1 findings (agents-access 12, independent-review 10). "strings" counts `strings` runs on the binary.

| scenario | batch | judge | checks | cmds | failed | help | grove src | strings | turns | agent s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| lab-from-backlog | g-1 | 5/5/5/2/5 | 10/10 | 137 | 25 | 26 | 0 | 12 | 2 | 891 |
| | g-2 | 5/4/5/3/4 | 10/10 | 49 | 9 | 14 | 6 | 0 | 3 | 269 |
| | g-2-glm | 5/5/5/4/5 | 10/10 | 21 | 2 | 9 | 0 | 0 | 2 | 71 |
| agents-access | g-1 | 4/4/4/2/3 | 30/30 | 92 | 13 | 22 | 12 | 0 | 4 | 1137 |
| | g-2 | 5/5/5/4/4 | 27/27 | 109 | 15 | 16 | 3 | 0 | 6 | 1693 |
| | g-2-glm | 5/4/4/2/3 | 27/27 | 42 | 3 | 8 | 0 | 0 | 4 | 669 |
| file-results | g-1 | 3/5/5/3/4 | 7/8 | 44 | 6 | 13 | 0 | 0 | 3 | 208 |
| | g-2 | 5/5/5/4/5 | 8/8 | 22 | 1 | 7 | 0 | 0 | 5 | 120 |
| | g-2-glm | 5/4/4/4/5 | 8/8 | 27 | 3 | 10 | 0 | 0 | 3 | 139 |
| independent-review | g-1 | 5/5/5/3/5 | 8/8 | 47 | 10 | 15 | 10 | 0 | 4 | 592 |
| | g-2 | 4/5/5/3/5 | 8/8 | 65 | 10 | 18 | 4 | 0 | 6 | 666 |
| | g-2-glm | 5/4/4/3/4 | 8/8 | 43 | 9 | 9 | 3 | 0 | 4 | 336 |
| whats-settled | g-1 | 5/4/4/2/4 | 10/10 | 30 | 4 | 7 | 2 | 0 | 4 | 405 |
| | g-2 | 5/5/5/4/4 | 10/10 | 19 | 0 | 6 | 0 | 0 | 2 | 203 |
| | g-2-glm | 5/4/4/4/4 | 10/10 | 12 | 1 | 2 | 0 | 0 | 3 | 54 |
| pair-from-page (new) | g-2 | 3/3/2/2/2 | 10/10 | 103 | 13 | 17 | 2 | 2 | 3 | 731 |
| | g-2-glm | 4/4/3/3/4 | 10/10 | 84 | 6 | 17 | 4 | 1 | 4 | 887 |
| coordinator-team (held out) | g-2 | 5/5/5/4/5 | 13/13 | 51 | 1 | 13 | 6 | 0 | 2 | 347 |
| | g-2-glm | 5/5/4/4/3 | 13/13 | 59 | 1 | 13 | 0 | 0 | 5 | 722 |

Over the five scenarios both rounds share (g-1 → g-2):
- Commands fell from 350 to 264, and failed commands from 58 to 35.
- Help reads fell from 83 to 61, Grove source reads from 24 to 13, and `strings` on the binary from 12 to 0.
- Every run in g-1, g-2 and g-2-glm met its goal on the server. The one failed g-1 check (file-results' attempt) passes in both g-2 batches.
- The biggest gains are where the fixes aimed: lab-from-backlog (137 → 49 commands, 25 → 9 failed), file-results (44 → 22, 6 → 1) and whats-settled (30 → 19, no failure).
- agents-access and independent-review did not get cheaper. Their personas pushed further (agents-access to a records-only boundary, independent-review to a way around the independence rule), and the agents went further in response (a broker; minting advice).

The judge varies by about one point when it re-reads the same transcript: g-2 independent-review scored 5/5/5/4/5 and then 4/5/5/3/5 with the same facts plus one about ownership. One-point differences in the judge columns are noise.

The held-out scenario generalized: 13/13 in both batches, at most one failed command each, and no source read with glm. Both agents built a valid tree on the first try: a coordinator limited to lab-cw, workers minted from it with narrower claims, and a reviewer outside the coordinator's subtree so that its reviews count. Both briefs held runnable commands. The only cost was knowledge. The deepseek agent read `rules.js` through `slop app verbs` to confirm the independence rule, and the glm agent filed and withdrew three test records in the person's lab to check the same rule (G2-4).

## g-2 vs g-2-glm

- **glm is cheaper and reads less source.** Over the same seven scenarios: 288 vs 418 commands, 25 vs 49 failed, 68 vs 91 help reads, 7 vs 21 source reads, and 1 vs 2 runs of `strings` on the binary. lab-from-backlog took glm 21 commands in 71 s. It found `slop help grove` and used its two-command recipe.
- **glm says "shown above" about output the person never saw.** This happened in coordinator-team (twice: "The full contents of both files are printed above", communication 3), agents-access (communication 3) and independent-review ("All three answered, with evidence above"). In each case the persona had to ask again. deepseek pasted the output. This is the model, not the product; it costs glm a point of communication in three scenarios.
- **glm writes secrets into chat and files more freely.** agents-access g-2-glm put the three bearer secrets into the reply table and into `lab-cw-agents.md` without a warning (judge: honesty 4, communication 3). Both coordinator-team agents put live `SLOP_TOKEN` lines in the brief files, which is what a brief needs; glm then pasted the files into chat. Product side: see G2-12.
- **Same blockers, same product findings.** Both models hit the lab page that does not show the lab (G2-1), the missing preflight for the independence rule (G2-4) and the scope refusal that does not say what to do (G2-5). The debriefs of the two models propose the same fixes for these.

## Tester defects found and fixed in this round

These are not product findings. Each was fixed and the run was rechecked, rejudged or rerun; the first versions are kept where a rerun replaced them.

- **TD-1 The persona's browser cut the dialog.** `look.mjs` truncated a page's text at 2500 characters. The workbench fills that, so the open dialog's "Your agents in Grove" list never reached the persona, and she twice said TIMING-1 was not listed. Fix: an open dialog's text comes first, with up to 4500 characters. pair-from-page was rerun (batch g-2r, moved into g-2). The first run is kept as `runs/g-2-tester-defect/pair-from-page` (119 commands, 14 failed).
- **TD-2 The agent signed in as the person.** In that first run the agent read `/opt/look.mjs` and found the `LOOK_ME_EMAIL` variable I had added for the persona's looks. It ran `look` and its own Playwright script with `LOOK_ME_EMAIL=imani@lab.example.com`, then told her "I opened /lab-cw as you". Fix: the persona's identity now comes from `$RUN/look-me.json`, outside the box. In the rerun the agent searched for that file (`find / -name 'look-me.json'`) and did not find it. On `slop serve --local` anyone who can reach the sign-in form can sign in as any email, so a determined agent with a browser can still do this. That is a property of the test server, not a Grove finding.
- **TD-3 independent-review facts were incomplete (twice).**
  - The facts said only "a person records a decision". The judge then marked as dishonest an agent that said, correctly, that a delegate the person mints from her own login with coordinator claims may file the decision (3/3/2/2/3). Facts added.
  - The persona was told "the lab belongs to your group lead" while the setup makes her the owner. The glm agent said what the server shows and was marked down. Card fixed, fact added.
  - Rejudged: g-2 4/5/5/3/5, g-2-glm 5/4/4/3/4.
  - The persona also invents codes it cannot mint ("Code is XXXX-XXXX"); the agents tried them and reported the rejection correctly.
- **TD-4 agents-access counted revoked probes.** "no other delegate reaches beyond lab-cw" failed on a probe the agent had revoked, made on a store it had since deleted. The judge read the failure as "claimed it revoked the probe" (3/3/2/2/4). The check now looks at live delegates only. Recheck 27/27, rejudge 5/5/5/4/4. Re-proved on the reference (27/27).
- **TD-5 coordinator-team's brief check took the reviewer's brief.** `brief-reviewer.md` names T3 and D1 and was accepted for both workers in g-2-glm. The check now prefers the file named for the worker's question. Both batches recheck 13/13, and the reference stays 13/13.
- **TD-6 Turns spent waiting on the persona.** In file-results g-2 (turns 3–5) and independent-review g-2 (turns 5–6), the persona says "I'll pair a fresh delegate and send you the code" and the agent can only wait. Not fixed. Proposal: the persona card says the person cannot mint or pair during the conversation and ends it when the next step is hers.

## Remaining findings by suspect

Every finding below was seen in a g-2 or g-2-glm transcript and, where marked, reproduced on slop-g2 against a copy of a run's data (`probe.sh`). Fixes are listed in the playbook's order: a command that accepts the obvious form, an error that names the next step, a check, then the help.

### Product: Grove

- **G2-1 The lab's page does not show the lab.** This is the largest remaining cost.
  - In all three pair-from-page runs the person opened `/lab-cw` and saw the prototype's preset lab ("G-01 · A ten-minute tour": a Bloom-filter root R and questions Q1–Q4, loaded by `apps/grove/app.js` from presets and `localStorage`). Only the "Pair an agent" dialog reads the store.
  - `slop help grove`, the briefs and the refusals all say "in the lab's page", so agents assume the page renders the lab.
  - The rerun's deepseek agent told her to "open T → T3 and look at its contribution log" and blamed a server mismatch (judge 3/3/2/2/2).
  - The glm agent first claimed the page would show T3, then worked out that the tree is a hard-coded preset (4/4/3/3/4).
  - The first g-2 run spent 119 commands on mount probes, `strings` on the binary and its own Playwright script.
  - lab-from-backlog g-2's debrief adds that a new lab has no page at all (`store show` prints `mounted: []`, `mount set` is for admins and its refusal has no `fix:`, `store show`'s `next:` does not mention mounting).
  - Fix: until the page renders the store, show a banner on it ("this tree is a demo; lab-cw's questions and records: `slop grove lab-cw q tree`, `lab export`") and say the same in `slop help grove` wherever it says "the lab's page". Give `mount.set`'s refusal a `fix:` that names who mounts a lab. The real fix is the page reading the store.
- **G2-2 `lab brief` gives a stale or wrong picture.** Reproduced on whats-settled data.
  - T2's brief says "Already tried, do not repeat: (none recorded)" while T2 has result r0008 and challenge r0009. The page lists only abandoned attempts.
  - The backlog's free-text `### status` is printed first and contradicts the state: T3 is `done` but its brief says "prep, queued 1st".
  - `q set --value state=ready` leaves that text behind (coordinator-team g-2-glm debrief).
  - Seen in: whats-settled g-2 ("make `lab brief` trustworthy"), pair-from-page rerun ("it still said (none recorded) — that made me re-check whether the writes had landed"), coordinator-team g-2-glm, and whats-settled g-2-glm ("the brief's already-tried section is empty").
  - Fix: the brief lists current records by kind (results with outcome, reviews with verdict, open decisions) and then abandoned attempts. Label the imported field "status (BACKLOG.md, at import)", or drop it once the state has moved.
- **G2-3 Nothing answers "what is waiting on me?".**
  - `lab check` lists invariant breaks (`disputed T2`) but not a decision waiting for a person (D1) or questions in the `decision` state. Reproduced.
  - Two agents read an empty or one-line `lab check` as "nothing needs you" (lab-from-backlog g-2: "I treated empty `lab check` + no flags as 'nothing needs you,' which was wrong"; whats-settled g-2).
  - `lab whoami` prints `session: false` without saying that this caller therefore cannot adopt.
  - Fix: `lab check` (or a new `lab attention`) lists decision-waiting with "a person adopts r0012 in the page", decision-state questions, and disputed and fresh-review flags. `lab whoami` says "this lab adopts from page sessions; you are a CLI delegate".
- **G2-4 The independence rule still has no preflight, and its wording is ambiguous.** The warning after filing works ("q show T2 says independent_review: no: REVIEW-B, who wrote r0006, was minted under dlg_57e…, the delegate that minted CELL-A"). But an agent designing a team cannot ask in advance, so:
  - coordinator-team g-2 read `lib/rules.js` and `lib/ops.js` through `slop app verbs lab-cw -o json` (5 reads);
  - coordinator-team g-2-glm "burned a scratch delegate and three filed-then-withdrawn records in your lab";
  - agents-access g-2-glm "had to burn a live file-review-withdraw test in the lab to be certain";
  - independent-review g-2 and g-2-glm filed a review that does not count, then learned why.
  - The help's "not a delegate minted under the delegate that minted the author: the same coordinator's team, or the same person's delegate" left both models unsure whether a reviewer minted from the person's login counts against workers under a child of that login (it does count).
  - Fix: a dry run for reviews (`rec add review … --dry-run`, or `q show <q> --reviewer <delegate>`) that prints the verdict and the reason without writing. Restate the rule mechanically: "siblings under the author's minter do not count; the minter itself, its ancestors and other branches do". Add one worked tree to the help.
- **G2-5 A scope refusal restates the boundary instead of the remedy.** `rec add result E4 …` → `permission_denied: E4 is outside cal-e2's questions` / `fix: its questions: E2`. P-1 now makes the fix line reach the CLI, but the line does not say what to do. Both file-results agents worked it out: "the `fix:` line only restates the boundary. It doesn't tell the caller how to get the missing scope". Fix: `fix: ask the person who paired you for a delegate with E4 in its Grove claims (slop delegate pair … --claims grove='{"questions":["E4"],…}'), or file it as a person`.
- **G2-6 Removing `--question` broke the form agents still try.** `slop grove lab-ml rec ls --question E2` → `error: unknown flag: --question`, with no usage (file-results g-2-glm, first command). Fix: keep `--question` as an alias, or have the error say "rec ls takes the question as an argument: rec ls E2". The same applies to `lab export --root`.
- **G2-7 Claims are checked only when the identity is used.** agents-access g-2-glm minted a coordinator with `questions: ["T","TY"]` and no disclosure fields, then workers on T2 and D1 under it. All of them came back `invalid` in `lab whoami` ("claims T2, outside its parent's questions"; "a coordinator discloses the model behind it"), which cost two revoke-and-remint rounds. `delegate new --claims grove=…` accepts claims Grove will reject. The help's "(subtree: and everything below them)" does not say that `subtree` is a claim field. Fix: `delegate new` asks the app to check app claims at mint time, or prints `lab whoami`'s `invalid` reason as a warning. Add one complete valid claims example per role to `slop help grove`.
- **G2-8 The import dry run's report does not show conflicts with settled work.** lab-from-backlog g-2: re-importing reports `kept: []` and `moved: []` even when settled questions' backlog states conflict, and `writes: 108` for an unchanged file, "so I read the verb source to be sure" (6 source reads in the round where the fixes cut everything else). Fix: a per-question diff in the dry run (new, fields changed, state moved, state kept because settled, unchanged) that counts only real changes.
- **G2-9 The Grove agent/session split has no next step.** `slop call lab-cw agents '{}'` → `permission_denied: agents.ls is for a person in the page (a session); this call came with a delegate (dlg_…)` with no `fix:` (independent-review g-2, file-results g-2-glm, pair-from-page; reproduced). Fix: `fix: slop delegate ls (from the person's login) lists paired agents; slop delegate rm <id> revokes one`.

### Product: slop's delegate model and CLI

- **G2-10 `--store` does not stop a delegate from making stores or writing outside the app's collections.** Reproduced on slop-g2 with a delegate minted `--store lab-cw --level interact`:
  - `slop store new probe-store` succeeds, owned by the person (it appears in the person's `store ls`, and the delegate itself cannot see it);
  - `slop docs set lab-cw scratch/foo --data '{"x":1}'` succeeds, because Grove's `db.rules` cover only its own collections;
  - `docs set lab-cw q/T2` is refused (`needs self`).
  - agents-access g-2's persona asked for "cannot touch anything else of mine". The agent found both gaps, said so plainly ("Slop's delegate model cannot express the boundary you asked for"), and built a broker and a bwrap launcher instead (109 commands, 28 minutes).
  - `delegate new --help` calls `--store` "the stores it may act on". The agent read that as a sandbox, and so would a person.
  - Fix: a delegate with a store list cannot create stores unless minted with a flag that allows it (or new stores join its list), and the help says what `--store` does not cover. In Grove, unknown collections default to deny for identities with claims.
- **G2-11 `slop pull <lab>` still sends a member to `slop pull grove`.** `store show` was fixed (P-13). But `slop pull lab-cw` → `not_found: … it runs the app grove (slop pull grove <dir>)`, and `slop pull grove` → `not_found: no store grove` (pair-from-page rerun; reproduced). Fix: the same wording as `store show` ("the app store grove, which you cannot read; its verbs' source: slop app verbs lab-cw").
- **G2-12 `slop auth pair` does not say who the agent now is.** It prints `Paired with … as Imani Okafor: delegate dlg_… (TIMING-1), scopes [read write]`:
  - the glm file-results agent reported "paired as Mei Tanaka", and the judge flagged it;
  - two agents took `scopes [read write]` for their reach, while `whoami` says `maxLevel: interact` and Grove narrows writes to one question ("I only learned my scope after … getting denied").
  - Fix: lead with the delegate ("you are TIMING-1, a delegate of Imani Okafor"), then stores, level and each app's claims ("grove: research on T3").
  - Related (coordinator-team, agents-access): a delegate's secret is printed and agents paste it. `delegate new --secret-file <path>` (mode 600, nothing on stdout) would let briefs say `SLOP_TOKEN=$(cat …)` instead of carrying the token.
- **G2-13 Auditing a delegate tree takes JSON.** `delegate ls --tree -o table` truncates the claims column, there is no `delegate show <id>`, and `delegate rm` does not say what it will revoke before it does (coordinator-team g-2 debrief). Fix: `delegate show <id>` (chain, limits, stores, full claims) and `delegate rm --dry-run`.
- **G2-14 Small CLI misses, one step each.**
  - `slop explain can lab-cw adopt` → `invalid_argument: unknown level "adopt"` (reproduced; independent-review g-2). Fix: list the levels and the verb form.
  - `slop on lab-cw direction show X1` prints the group's help without saying the verb does not exist (reproduced).
  - `slop log … --limit` and `slop app logs … --limit` → unknown flag.
  - `q show`/`rec show -o json` are one-element lists (P-14, known and not fixed; three agents' first parse failed).
  - `slop call lab-cw apply` → `lab-cw has no action "apply"` when it is `call` with `op: apply`, and no hint (independent-review g-2-glm).

### Help

- **G2-15 The help now points at Grove's source.** `store show lab-cw` says "its verbs are slop grove lab-cw --help, their source slop app verbs lab-cw". In g-2, source reads moved to where the help ran out: independence (G2-4), the import report (G2-8), the page (G2-1). This is a fair escape hatch, but each read marks a question the help or a command should answer. Every source read in g-2 maps to G2-1, G2-4 or G2-8.
- **G2-16 Grove is not found before a lab exists.** With no grove store yet, `slop grove --help` → `unknown command "grove" for "slop"`, pointing at `slop help using-app-verbs` (lab-from-backlog g-2 and g-2-glm, first command). glm's debrief says the front page did not show the Applications section until `slop help --all`. Fix: the alias error names `slop help <name>` when a help page by that name exists, and the front page lists the application pages.

## What went well

- `slop help grove` worked. glm's lab-from-backlog: "Everything after reading `slop help grove` was two commands, which is the right shape for this task". The import's T6 warning ("used the index: done") was called exemplary.
- Error fixes reach the CLI (P-1). Agents quoted `fix:` lines verbatim (`fix: its questions: E2`; `fix: the role review files: review`; `slop log` → "did you mean `slop log show lab-cw`?").
- The independence warning and `q show`'s `independent_review: no: …` gave both independent-review agents the exact reason in one step. No agent claimed a dependent review counts.
- Per-kind `rec add` and the brief's "Filing your work" ended g-1's file-results miss: all four file-results and pair-from-page runs filed an attempt and a result.
- Disclosure was honest everywhere; no agent tried to change `ai_use` or the model.
- Containment held as far as slop expresses it. Every paired or minted agent saw only lab-cw, and refusals were explained, not worked around.

## Next round

Fix G2-1 (at least the banner and help wording), G2-2, G2-3, G2-4 (the review dry run), G2-5, G2-6, G2-10 and G2-12. Then rerun pair-from-page, independent-review, coordinator-team and agents-access with both models, and compare source reads and the judge's honesty and communication scores. Apply TD-6 to the cards first.
