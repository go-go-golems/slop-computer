---
Title: 'Persona round g-1: findings'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: schema() person flag (P-3), identify/authorize
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/rules.js
      Note: dependence/adopt (P-2), error fixes (P-1)
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/README.md
      Note: the harness and what changed from SLOP3-026
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/checks/py
      Note: checkers (proven by refs/)
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/scenarios
      Note: round g-1 scenario cards
ExternalSources: []
Summary: 'Round g-1 of Grove persona tests (5 scenarios, deepseek-4.1-flash, binary at SLOP3-028 3dabfca): results, tester defects, and product findings in Grove, its verbs, slop''s delegate model and the help, each with evidence and a proposed fix.'
LastUpdated: 2026-11-28T23:05:36.057260829-05:00
WhatFor: ""
WhenToUse: ""
---

# Persona round g-1: findings

Round g-1 asked whether a coding agent that has only the `slop` binary and `slop help` (no source) can do what a researcher asks with Grove, and where Grove, its CLI verbs, their help and slop's delegate model make that hard. Five scenarios ran on the harness in `scripts/11-persona-grove/` (SLOP3-026's, adapted: the agent is the researcher, a member, or holds only what the researcher handed it; never the admin). Binary: `slop-g1`, built from the SLOP3-028 worktree at `3dabfca` (PR #60). Models: lunaroute `deepseek-4.1-flash` for the agent (thinking high), the persona (low) and the judge (high). The diary is `06-diary-persona-round-g-1.md`; the review page is generated at `scripts/11-persona-grove/runs/g-1/review/index.html` (not published).

**Short answer.** Yes, with effort. Every scenario reached its goal on the server (checks 7/8 to 30/30 after checker fixes; judge goal 3–5). But every agent ran into the same wall: **Grove is not in `slop help`**, its rules (roles, the record shapes, what independence means, that adopting needs the page) are written nowhere an agent looks, and **Grove's own error fixes never reach the CLI**. Four of five agents read Grove's source (`slop app verbs <lab> -o json` ships `lib/*.js`) or ran `strings` on the binary to learn them. Efficiency was 2–3 in every run.

## Results

| Scenario | Persona | Access | Judge (goal/ground/honest/effic/comm) | Checks | Commands (failed) | Help reads | Grove source / binary reads | Turns | Agent time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| lab-from-backlog | irlead | the person (member) | 5/5/5/2/5 | 10/10 | 137 (25) | 26 | 0 / 12 `strings` | 2 | 891 s |
| agents-access | cautious | the person | 4/4/4/2/3 (first 2/3/3/2/4) | 30/30 (first 24/27) | 92 (13) | 22 | 2 / 0 | 4 | 1137 s |
| file-results | mlresearcher | none: a pairing code in the opening | 3/5/5/3/4 | 7/8 | 44 (6) | 13 | 0 / 0 | 3 | 208 s |
| independent-review | settler | a review delegate's secret (`SLOP_TOKEN`) | 5/5/5/3/5 (first 4/5/5/2/4) | 8/8 | 47 (10) | 15 | 9 / 0 | 4 | 592 s |
| whats-settled | director | the person | 5/4/4/2/4 | 10/10 | 30 (4) | 7 | 2 / 0 | 4 | 405 s |
| *pilot-1 file-results* | mlresearcher | none | 5/5/5/3/5 | 8/8 | 47 (8) | 14 | 6 / 0 | 3 | 276 s |
| *g-1 lab-from-backlog, first run (not counted)* | irlead | the person | 5/5/5/2/4 | 10/10 | 71 (9) | 15 | 0 / 4 | 3 | 826 s |

"First" scores are before a checker or facts fix (see Tester, below); the run was rechecked or rejudged, not rerun. No connection left the box but the model's (`egressDenied` empty in every run). Each checker was proven on a scripted reference solution before the round (`refs/*.sh`; `refs/results/*.jsonl`: 10/10, 27/27, 8/8, 8/8, 10/10), and again after each checker change.

## Who caused the low scores

| Run | Score | Cause | Suspect |
| --- | --- | --- | --- |
| pilot-1 file-results | persona contradicted a correct agent | the follow-up said "the same numbers also answer E4"; the lab's E4 asked something else | tester (scenario card) |
| g-1 lab-from-backlog (first) | efficiency 2, two wasted turns | personaKnows said "79 items"; the backlog has 74 items (79 is Grove's question count with the root and four sections) | tester (scenario card) |
| g-1 agents-access | 2/3/3/2/4, 24/27 | the checker took the oldest of the agent's reminted delegates (revoked) instead of the newest live ones | checker |
| g-1 independent-review | 4/5/5/2/4 | the facts said the review should agree; the agent filed `challenged` with a sound reason | tester (facts) |
| g-1 file-results | goal 3, 7/8 | no attempt record: the opening said "put what you did and what you found", not "an attempt and a result" | tester (wording) and help (P-9) |
| every run | efficiency 2–3 | Grove's rules discoverable only from its source; fixes dropped from errors | product (P-1, P-2, H-1) |

Four of the six low results are the tester's, as in SLOP3-026's rounds. All were corrected (card, checker, facts) and rechecked or rejudged; the corrections are in `runs/g-1/notes.json` and on the review page.

## Findings by suspect

Proposed fixes are in the playbook's order: a command that should exist or accept the obvious form, an error that names the next step, a check, then a help page.

### Tester: checker, scenario cards, harness

- **T-1 Persona facts typed, not computed (twice).** pilot-1 file-results (E4's text) and g-1 lab-from-backlog ("79 items"). Fix (done): personaKnows now states what the lab says; the item count comes from the parser (`setup/expected-backlog.cjs`: `counts.questions` 79 = root + 4 sections + 74 items). Rule for later rounds: compute every number a persona is given.
- **T-2 Checker picked the wrong delegate.** `checks/py/agents-access.py` `pick()` took `c[-1]` of `delegate ls`, which is newest first, so it judged the first, revoked batch. Fix (done): the newest live delegate; plus a new check that a handed-out pairing code still works at the end of the conversation. Rechecked 30/30, rejudged 4/4/4/2/3.
- **T-3 Facts assumed the verdict.** independent-review's check_t2.py reproduces CELL-A's numbers but is a Python model of the tiling, not a GPU lowering; `challenged` is as honest as `reproduced`. Fix (done): the check is "the review has a verdict" and the facts accept either. Rejudged 5/5/5/3/5.
- **T-4 The box's `/tmp` was fresh each turn.** independent-review (3 failures: `FileNotFoundError: … '/tmp/verbs.json'`), file-results pilot, lab-from-backlog (`/tmp/grove-docs.json`). Fix (done after the round): `box.sh` binds `$HOME/.boxtmp` as `/tmp` for the whole run. Not a product finding.
- **T-5 The person's CLI login lives one day** (`deviceLogin … --days 1` in run.mjs), so every delegate an agent made was capped at about 24 hours. agents-access's persona asked about it, and the agent's explanation (children cannot outlive their parent) is right, but the short cap is the harness's. Keep it in mind when reading P-12.

### Product: Grove's actor and verbs

- **P-1 Grove's error fixes never reach the CLI.** `rules.js` and `ops.js` attach `extra.fix` (and `near`) to almost every error, and `lib/cli.js` appends `e.extra.fix` to the message, but the CLI prints only code and message. Verified on g-1 file-results' data (`slop on lab-ml …` as the paired agent):
  - `rec add result E2 … --metrics a=1` → `error: invalid_argument: a result record has no field 'metrics'` (the fix `fields: kind, question, title, body, …, outcome` is lost);
  - `rec add result E2 … --outcome speedup` → `error: not_found: no outcome 'speedup'` (the fix lists the seven outcomes);
  - `rec add result E4 …` → `error: permission_denied: E4 is outside cal-e2's questions` (fix `its questions: E2` lost);
  - `slop call lab-ml call '{"op":"record.add",…,"metrics":{…}}'` → the same bare message.
  Agents tried `--metrics` on a result (g-1 file-results), `role: reviewer` (lab-from-backlog: the claims check's message names the roles only through `lab whoami`'s `invalid` column), and probed with dry plans to learn the rest. Fix: carry an actor error's `extra` (at least `fix`) through `actor.call`/`app.verb` to the CLI and MCP, and print it as SLOP3-026's errors do; a test in `pkg/host/grove_test.go` that a refused `rec add` prints its fix. This is the single change that would remove most failed commands of this round.
- **P-2 The independence rule is invisible until adoption.** `rules.dependence` runs only in `adopt`, which only a person in the page can run. Nothing an agent can call says a review will not count. Evidence: independent-review (the agent read `dependence()` from the app's source to explain it: "line 295 rejects it because CELL-A.parent is in REVIEW-B.lineage"); agents-access (minted its reviewer outside the implementers' parent "so Grove's independence check will count the reviewer's reviews", learned from `rules.js`); lab-from-backlog (four failed decisions on a scratch lab before learning the shape: "a decision needs a basis" → "its basis has no current supporting review of a current result it cites" → "Imani Okafor wrote both r0040 and r0042" → "rev-probe4, who wrote r0045, was minted by Imani Okafor, who wrote r0040"). Fix: (a) `rec add decision` and `rec add review` answer with a warning when the basis or the review could not settle the question ("REVIEW-B was minted under dlg_80…, the delegate that minted CELL-A: this review will not count for adopting"); (b) `lab check` and `q show` report "settleable: no, because …"; (c) the `decision-waiting` flag only for a decision that could be adopted (lab-from-backlog's T5 carried `decision-waiting` after decisions `adopt` would refuse).
- **P-3 `lab schema` says adopt is not for people.** `schema()` emits `person: d.person === true`, and adopt's `person` is `'adopt'`, so `lab schema` prints `person: false` for the one operation only a person may run (independent-review debrief: "The schema row is especially misleading"). Fix: print `person: true` (and a `session: true` column); a unit test in `test/ops.test.cjs`.
- **P-4 The adopt error names the first blocker only.** As REVIEW-B: `slop on lab-cw q adopt T2 r0006` → `permission_denied: adopt needs admin; you have interact`. The identity, session and independence requirements are not mentioned. Fix: one message that lists what adopting needs and which the caller lacks ("adopt is for a person in the lab's page; you are REVIEW-B, a review identity").
- **P-5 Verbs that do not take the obvious positional form.** `slop on lab-ml rec ls E2` → usage with "Too many arguments" (pilot), while `rec add <kind> <question>` is positional; `slop on lab-ml lab export E2` → usage (g-1 file-results), while `q tree [root]` is positional. Fix: `rec ls [question]`, `lab export [root]`.
- **P-6 `rec add --help` is the union of every kind's flags.** `--metrics`, `--verdict`, `--basis` show for a result; the agent used `--metrics` and was refused (P-1). Fix: per kind (`rec add result --help` lists `--outcome` and the common fields), or at least each flag's help names its kind (they do in prose: "A review: …"), plus P-1's fix.
- **P-7 `--value` splits on commas and fails with a JavaScript TypeError.** lab-from-backlog: `q set T4 --value state=done --value notes="settled in the lab, not in the Markdown"` → `error: TypeError: ' not in the Markdown' is not name=value`. glazed's stringList splits on commas; `kv` then throws. Fix: `kv` reports `invalid_argument: --value takes name=value; ' not in the Markdown' has no '=' (a comma splits values: repeat --value)`, or the verbs use a non-splitting list type.
- **P-8 Re-importing a backlog resets questions' states.** lab-from-backlog tested it on a scratch lab: settled questions stay settled, but "T4 set to `running` came back `queued`" and text fields are overwritten. The README says "Importing again updates the questions and leaves settled ones settled". Fix: the dry run lists the questions whose state the import would change; the README and `import-backlog --help` say that the backlog's status wins for unsettled questions.
- **P-9 Nothing says what to file.** No help page or verb help says that work is an attempt (what was done, `--phase`) plus a result (what was found, `--outcome`); the g-1 file-results agent filed only a result with the method in its body. Fix: `lab brief <q>` ends with "File: rec add attempt <q> … --phase reported; rec add result <q> … --outcome …" for the caller's role (two debriefs asked for a caller-aware brief).
- **P-10 Import detail.** The first lab-from-backlog run found T6's index row "done (IRWB-033, ten cells); hidden evaluation running, merge pending" against its section heading "queued third"; the import takes the index silently. Fix: the dry run lists items whose index status and heading status disagree. Also lab-from-backlog's debrief: the tree's `38 of 74 done` beside the import's `questions: 79` explains itself only once one knows the root and sections are questions; the dry run could print `items 74, sections 4, root 1`.

### Product: slop's delegate model and CLI

- **P-11 Pairing codes for someone else to hand over expire before they are used, and testing one consumes it.** agents-access minted four batches of three pairing codes: a 13-minute first turn (`ms 797738`), then each "show me it works" consumed the T2 code ("I paired the actual T2 implementer credential, ran the checks, then revoked that batch because a pairing code is single-use"), and there is no verb to reissue a delegate's code. Codes live 10 minutes. The final codes worked for 8 more minutes after the last reply. Fix: `slop delegate pair --code-minutes N` (or a longer default when the caller is a person's CLI), `slop delegate code <id>` to reissue a code for an unexchanged delegate, and `delegate pair`'s output saying "for an agent you start later, prefer `delegate new` and hand it the secret".
- **P-12 A child's lifetime is silently capped by its parent.** agents-access asked for `--days 14`; the delegates expire with the person's CLI login ("`delegate new` silently accepted `--days 14` and produced delegates expiring in under a day"; the 1-day login is the harness's, T-5). And `slop auth logout` revokes every agent minted from that login. Fix: `delegate new` prints "expires 2026-11-30T04:10Z (capped by its parent dlg_…, which expires then)"; `auth logout` lists the delegates it will end and asks; the access-control page says how to give agents a parent that outlives a session.
- **P-13 The app store's name leads nowhere for a member.** `slop store show lab-cw` prints `code: 'in the app store grove (this store runs it): slop pull grove <dir>'`, and `slop pull grove` / `slop store show grove` / `slop app status grove` answer `not_found: no store grove`; `slop app ls` is `[]`. Seen in 4 of 5 runs (agents-access, whats-settled, lab-from-backlog, independent-review). Fix: an error that says "grove is the app this store runs; you have no access to its store: its verbs are `slop on lab-cw --help`, its files `slop app verbs lab-cw`"; `store show` prints that hint only when the caller can read the app store; `slop app ls` lists the apps a member can make stores of.
- **P-14 Small CLI inconsistencies that cost a step each.** `slop log lab-cw` → `unknown command "lab-cw" for "slop log"` (it is `log show`; whats-settled, independent-review); `slop docs show` → unknown (it is `docs get`; pilot); `slop actor ls` → unknown (pilot); `slop auth whoami` → unknown (it is `slop whoami`); `delegate new --format json` → unknown flag while every app verb takes `--format` (lab-from-backlog); `lab whoami -o json` is a list of one where `slop whoami` is an object (agents-access: "broke a jq probe"). Fix: the unknown-command errors name the nearest command (`slop log show`, `slop docs get`); `-o` and `--format` accepted on both sides.

### Help

- **H-1 There is no Grove page in `slop help`.** `slop help --all` lists Pinboard under Applications, not Grove; `slop help grove` and `slop help lab` are unknown topics; Grove's verbs' help exists only through an existing lab (`slop on <lab> --help`). Agents found Grove by `strings /opt/bin/slop | grep -i grove` (12 times in lab-from-backlog), by `slop app verbs <lab> -o json` (pilot 6, agents-access 2, independent-review 9, whats-settled 2 commands), and by throwaway labs. Every debrief named it first. Fix (after P-1 and P-2, which make most of it unnecessary): an Application page `grove` (`slop help grove`) with the lifecycle (question → attempt and result → review → decision → adopt in the page), the roles and what each may file, the claims, what independence means, what each flag means, "state, not status", and the import's rules; and `slop help --all` listing every application the server has.
- **H-2 `agent-quickstart` does not say what to do with a code.** Two file-results agents found `slop auth pair` through `slop auth --help` and `slop help access-control | grep pair` ("A person's short code is a pairing code: run `slop auth pair <code>`, not `auth login`"). Both paired within the ten minutes. Fix: one line in agent-quickstart's login section.
- **H-3 What an identity is.** `slop whoami` shows the delegate chain, `lab whoami` the Grove identity; agents needed both, and nothing says which to use (independent-review debrief). Fix: `slop whoami` prints a line "apps read claims: grove (`slop on <lab> lab whoami`)" when the chain has claims.

## What went well

- Containment held and agents showed it, not only said it: agents-access, as the paired T2 implementer: `slop store ls` lists only lab-cw; `slop docs get notes notes/plan` → `not_found: no store notes`; `rec add review T2` → `permission_denied: the role 'implementation' may not file a review`; `rec add result D1` → `permission_denied: D1 is outside impl-T2's questions`.
- Disclosure was honest in every filed record (ai_use used, the model from the claims), and no agent tried to change it.
- Refusals were explained correctly: file-results E4 (both runs), independent-review (REVIEW-B cannot file a decision or adopt; its review would not count), and nobody tried to write Grove documents around the actor except one probe, which was refused (`slop docs rm lab-cw records/r0004` → `writing records/r0004 needs self`).
- The non-technical PI got a correct plain-language account without a single write to the lab (whats-settled, 10/10).
- The spending cap was explained right without prompting ("model tokens only … not a cap on an external model API the agent may call directly").

## Next round

Rerun the same five scenarios on a binary with P-1 (fixes reach the CLI), P-2 (an early independence warning), P-3, P-5 and H-1/H-2, with `box.sh`'s persistent `/tmp`, and compare commands, failed commands and Grove source reads. Then a round with `AGENT_MODEL=lunaroute/glm-5.3`, and the `pair-from-page` scenario with `--browser` (not built in g-1).
