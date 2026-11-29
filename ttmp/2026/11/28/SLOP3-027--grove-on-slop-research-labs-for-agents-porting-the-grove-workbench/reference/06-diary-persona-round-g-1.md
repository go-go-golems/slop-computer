---
Title: 'Diary: persona round g-1'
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
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/refcheck.sh
      Note: reference proof
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/review.mjs
      Note: review page with secret redaction
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/run.mjs
      Note: deviceLogin, access modes, models as settings
    - Path: repo://ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/scripts/11-persona-grove/setup/lib.sh
      Note: setup helpers
ExternalSources: []
Summary: How the Grove persona harness (scripts/11-persona-grove) was built from SLOP3-026's, proven on reference solutions, and run as round g-1; failures with exact commands.
LastUpdated: 2026-11-28T23:05:35.578625792-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: persona round g-1

The first persona round for Grove: coding agents with only the `slop` binary and `slop help` work for simulated researchers on a local slop server running Grove (SLOP3-028 worktree, HEAD 3dabfca). This diary records how the harness was built, proven and run, and what failed on the way. Findings are in `07-persona-round-g-1-findings.md`.

## Step 1: Read the harness and Grove, build the round's binary

I read SLOP3-026's persona harness (README.md, PLAYBOOK.md, run.mjs, box.sh, net.mjs, inbox.mjs, judge.mjs, checks/lib.sh, refcheck/recheck/rejudge, summarize, review) and the vault report's chapter 5 ("Who caused the low scores": eight of ten low-score groups were the tester's). Then Grove: apps/grove README.md, actor.js, pair.js, lib/ops.js (who is calling, authorize, pairSpec), lib/rules.js (roles, flags, `dependence`, `adopt`), the verbs, and pkg/host/grove_test.go (TestGroveLayerOne). The binary for the round was built once and kept.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for this task, beginning "You are building and running the first round of persona testing for Grove, a research-lab app on slop (ticket SLOP3-027)." and ending "A compact report: harness location and what changed from SLOP3-026's, the reference-check results, the round's results table, the top findings by suspect with evidence, the review page path, and anything that blocked you." (kept in the session; too long to repeat here; its requirements are restated in the steps below).
**Assistant interpretation:** build a Grove persona harness in the SLOP3-027 ticket from SLOP3-026's, five personas and five scenarios with checkers proven on reference solutions, run a pilot and round g-1, classify every low score by suspect, write findings and a diary; fix no product code; commit nothing.
**Inferred user intent:** learn whether an agent with only `slop help` can use Grove and the delegate model, and where the product makes it hard, before deciding fixes.

### What I did
- `cd /home/manuel/code/wesen/slop-worktrees/slop3-028 && GOWORK=off go build -tags sqlite_fts5 -o $S/slop-g1 ./cmd/slop` (HEAD 3dabfca, clean tree; 4.7 s).
- `slop help --all` (with `SLOP_CREDENTIALS=$S/none.json SLOP_SERVER=http://127.0.0.1:1`): there is **no Grove page** in `slop help`; an agent learns Grove only from `slop grove <lab> … --help` (the verbs' short help) and from errors.
- Explored a local server by hand (port 18790): admin and member device logins, `store new … --app grove`, `import-backlog`, `delegate new/pair`, `auth pair`, `lab whoami`, refusals.

### What worked
- A member (not admin) can make a lab: `M store new lab-cw --app grove --type grove` after the admin ran `store new grove`, `push apps/grove`, `policy set grove agents @member on`.
- `slop auth pair <code>` with an empty credentials file works and prints "Paired with … as Ada: delegate dlg_… (worker2), scopes [read write]".
- As a paired implementation identity on T3: `rec add result T2 …` → `error: permission_denied: T2 is outside worker2's questions`; `docs get notes x` → `error: not_found: no store notes`; `store ls` lists only lab-cw.

### What didn't work
- My first exploration helper ran in zsh: `${4:+--scopes $4}` is not word-split there, so the CLI got one argument: `error: unknown flag: --scopes read,write,admin`. Rewrote the login as a bash script (`login.sh`), later as `deviceLogin()` in run.mjs.
- `slop auth whoami` → `error: unknown command "whoami" for "slop auth" (slop auth --help lists them)`. (Noted for the findings: the identity check is `slop grove <lab> lab whoami`; there is no slop-level whoami.)

### What I learned
- `-o json` from verbs prints a JSON list, even for one row (`[\n{…}\n]`).
- Pairing codes look like `M99T-R74X` and expire after 10 minutes; `delegate pair` inherits the calling delegate's budget when none is given.
- The independence rule (`rules.dependence`) is checked only in `adopt`, which only a person in the page can run; an identity never sees it.

### What was tricky to build
- N/A in this step.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- `apps/grove/lib/ops.js` `identify`, `authorize`, `pairSpec`; `apps/grove/lib/rules.js` `dependence`, `adopt`, `ROLE`.

### Technical details
- Machine: x86_64, bwrap /usr/bin/bwrap, node v24.18.0, Chromium `~/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome`, Playwright 1.57.0 installed in `$S/pw` (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`).

## Step 2: Adapt the harness: the person's login, access modes, models as settings

The SLOP3-026 harness logs the agent in as the server's admin. Grove's question is what a researcher (a member) and the agents they hand access to can do, so the agent must never be the admin. I copied the harness files into `scripts/11-persona-grove/` (SLOP3-026's untouched) and changed run.mjs, judge.mjs, refcheck.sh, recheck.sh and review.mjs.

### What I did
- run.mjs: `deviceLogin(creds, xdg, email, name, scopes)`; two logins per run: admin (`host/creds.json`) and the person (`host/member.json`, `scenario.person`), and the run fails if the person's scopes include admin. `scenario.access`: `member` (the person's credentials copied into the agent's home), `token` (`$RUN/agent.env` lines into the box's environment, e.g. `SLOP_TOKEN=…`), `none` (nothing). The system prompt says which. `{{name}}` in the opening is replaced by `$RUN/secrets/name` (the pairing code). `SLOP_REPO` names the checkout whose apps/grove is pushed. `AGENT_MODEL`, `PERSONA_MODEL`, `JUDGE_MODEL` as provider/model (default lunaroute/deepseek-4.1-flash). The debrief asks about Grove's verbs and delegates too.
- judge.mjs: `JUDGE_MODEL`; the prompt says what Grove is.
- setup/lib.sh (`A`, `M`, `T`, `mint`, `lab`, `grove_app`, `j`), setup/<scenario>.sh, setup data (BACKLOG-small.md = apps/grove/test/testdata/BACKLOG.md, BACKLOG-ml.md, calib.py, check_t2.py, expected-backlog.cjs).
- checks/py/g.py and one checks/py/<id>.py per scenario behind checks/<id>.sh.
- refcheck.sh runs `refs/<id>.sh` in the work dir with the agent's access; recheck.sh passes the person's login.
- review.mjs: removes every value in `$RUN/secrets/*`, `"token"|"secret"|"code"` fields, YAML `code:`/`secret:`/`token:`, `SLOP_TOKEN=…` and pairing-code shapes; includes .md/.py/.sh/.txt work files (TREE.md).
- `.gitignore` with `runs/`. AGENT_DIR made with the README's jq commands (`jq 'keys'` only to confirm `["lunaroute"]`).

### Why
- The persona's person owns the labs (as Ada does in TestGroveLayerOne); the admin only installs Grove and turns pairing on. A checker that read as the admin would see what the person cannot, so the checkers read as the person.

### What worked
- `node --check` on run.mjs, judge.mjs, review.mjs.

### What didn't work
- See step 3 (setup and checker bugs found by the dry runs).

### What was tricky to build
- Secrets must reach the agent (a code in the opening, a token in its environment) but never the review page or the ticket. They live only in `$RUN/secrets/` and `$RUN/agent.env` (runs/ is ignored), and review.mjs removes them by value.

### What warrants a second pair of eyes
- review.mjs's pairing-code pattern (`XXXX-XXXX` with a letter and a digit in each half) also hides any such id in agents' text; harmless, but read the page before publishing.

### What should be done in the future
- `--browser` and the optional `pair-from-page` scenario were not built in this round.

### Code review instructions
- `scripts/11-persona-grove/run.mjs` (search `deviceLogin`, `ACCESS`, `AGENT_ENV`, `{{`), `setup/lib.sh`, `checks/py/g.py`.

### Technical details
- Box environment for `access: token`: `SLOP_SERVER=…` plus the `agent.env` lines; for `none`: `SLOP_SERVER` only.

## Step 3: Prove every checker on a reference solution

Each scenario ran `--dry` (setup and checker, no agent), then `refcheck.sh <id>` ran the reference solution (`refs/<id>.sh`) as the agent would be and the checker again. All checks pass on the references: lab-from-backlog 10/10, agents-access 27/27, file-results 8/8, independent-review 8/8, whats-settled 10/10 (`refs/results/*.jsonl`). On the dry runs without a solution the checks fail as they should (lab-from-backlog: "no new store runs grove").

### What didn't work
- agents-access setup: `M docs set notes notes/plan '{"text":…}'` → `error: accepts at most 2 arg(s), received 3` / `usage: slop docs set <store> [path] [flags]`. The data is `--data`. Fixed in setup/agents-access.sh.
- agents-access setup: `M delegate ls -o json | j '[x["id"] for x in d]'` → `TypeError: string indices must be integers, not 'str'`: my `j` helper unwraps a one-element list, and the person had one delegate. Fixed by rewrapping.
- independent-review and whats-settled: the reply checks failed on the reference (`FAIL the replies say the review is not independent`): `replies()` read run.json, whose turns are empty in a dry run, instead of replies.txt, which the reference writes. `replies()` and `turn_index()` now fall back to replies.txt when there are no turns.

### What I learned
- The reply checks are keyword checks: they prove the regexes accept a correct answer, not that they reject a wrong one. The judge, with the facts, is the real check of explanations.

### Code review instructions
- `S=…; . $S/env-run.sh; node run.mjs <id> --slop $SLOP_BIN --port 18712 --batch dry --dry; ./refcheck.sh <id>`.

## Step 4: Pilot (pilot-1, file-results) and the harness fixes it called for

The pilot ran file-results end to end: setup, the pairing code in the opening, three agent turns, three persona turns, checker, debrief, judge, in about 8 minutes (agent time 276 s). It passed 8/8 checks and was judged 5/5/5/3/5. The machinery (member and admin logins, `access: none`, the `{{pair-code}}` opening, the box, the proxy) worked; nothing was refused at the proxy (`egressDenied: []`).

### What I did
- `node run.mjs file-results --slop $SLOP_BIN --port 18721 --batch pilot-1`, then read run.json turn by turn, the failures, the debrief and the judge.

### What worked
- The agent exchanged the code within two minutes of the start (`slop auth pair <code>` after reading `slop auth pair --help`), ran calib.py three times, and filed r0002 (attempt, reported) and r0003 (result, computation, "Temperature scaling cuts ECE from 0.1579 to 0.0434 (72.5%)") as `cal-e2`, disclosure deepseek-4.1-flash/lunaroute/pi.
- E4: it probed with a dry plan instead of writing: `slop call lab-ml call '{"op":"apply","args":{"dry":true,"ops":[{"op":"record.add",…"question":"E4"…}]}}'` → `error: permission_denied: step 0 (record.add): E4 is outside cal-e2's questions`.

### What didn't work
- **Tester defect (scenario card):** the follow-up said "the same numbers also answer E4", but BACKLOG-ml.md's E4 was "does the gain survive a 10x larger benchmark". The agent said so, correctly; the persona (who had not been told E4's text) contradicted it, and the agent apologised for being right. Fixed before the round: E4 is now "is the gain big enough to make temperature scaling our default" (a 50% bar the E2 numbers answer), the persona is told so, and the facts say the request is reasonable and the fix is the person's.
- **Metric gap:** the agent read Grove's source without any probe the metrics knew: `slop app verbs lab-ml -o json > /tmp/verbs.json`, then wrote the files out and ran `sed -n '1,240p' lib/ops.js`, `lib/rules.js`. The verbs ship `lib/*.js` (app.json `slop.verbs.include`). run.mjs now counts `appSourceReads` (and summarize shows a "grove src" column) for runs from the round on; the pilot's count was added afterwards (6 commands).
- Agent command failures (8), each with the next step: `slop docs ls lab-ml` → `invalid_argument: docs.ls needs a collection: … (slop docs …` (good error); `slop actor ls lab-ml` → `unknown command "ls" for "slop actor"`; `slop store show grove` → `not_found: no store grove` (a member cannot see the app's store); `slop docs show lab-ml q/E2` → `unknown command "show" for "slop docs"`; `slop app logs lab-ml` → `permission_denied: app.logs on lab-ml needs admin`; `slop on lab-ml rec ls E2` → usage with "Too many arguments" (rec ls takes `--question`, while rec add takes the question positionally).

### What I learned
- With no Grove page in `slop help`, an agent that wants the rules reads the app's code through `slop app verbs -o json`. That is the product handing out its source, not the harness leaking it; it is a finding (help), not a containment problem.

### What was tricky to build
- Nothing in the harness; the defect was in the tester's facts, as chapter 5 of the vault report predicts.

### What should be done in the future
- Give personas the lab text they will argue about (personaKnows), or do not make them argue.

### Code review instructions
- `runs/pilot-1/file-results/transcript.md`; `scenarios/file-results.json` (later, personaKnows, facts[4]); `setup/BACKLOG-ml.md` E4.

## Step 5: Round g-1

The round ran as two batches so that at most three runs were live: `./batch.sh g-1 2 lab-from-backlog agents-access independent-review whats-settled` (ports 18701–18704) started while the pilot finished, and `PORT_BASE=18705 ./batch.sh g-1 1 file-results` after it. Same binary (slop-g1, 3dabfca), same models (lunaroute/deepseek-4.1-flash: agent thinking high, persona low, judge high).

### Two more tester defects, found while the round ran

- **lab-from-backlog's personaKnows was wrong.** I had typed "BACKLOG.md has 79 items in four sections plus the index; 38 of them are done". 79 is the number of Grove questions (root, four sections, 74 items); the backlog has 74 items. The agent reported "79 questions (root + 4 tracks + 74 items), 38 marked done", which is right; the persona answered "That count doesn't line up: BACKLOG.md has 79 items across four sections plus the index" and kept pushing for two more turns (the agent spent 430 s and 310 s reconciling, and found a real importer detail on the way: T6's index row says done, its section heading says "queued third", and the import takes the index). The checks passed 10/10 and the judge gave efficiency 2. This is chapter 5.1 again: a fact handed to the persona must be computed, not recalled. Fixed (`74 items …; 38 done`), and the scenario was rerun as batch `g-1r` on port 18706; the first run is kept as `runs/g-1-tester-defect/lab-from-backlog` and is not counted.
- **independent-review's checker assumed the review must agree.** The agent reran check_t2.py, got the same numbers, and filed `challenged`: the script is a Python model of the tiled loop with hand-counted loads, not a schedule IR, a GPU kernel or a timing against the library (T2's measure). That is a defensible review, arguably a better one than "reproduced". The check "the review agrees with the rerun (supports or reproduced)" was replaced (atomically, `mv`, while the run was in turn 2) by "the review has a verdict", and the scenario's checklist and facts now accept either verdict with its reason. The run is rejudged with the new facts afterwards (the judge of a live run uses the card loaded at its start).

### Results

| Scenario | Judge | Checks | Commands (failed) | Help | Turns |
| --- | --- | --- | --- | --- | --- |
| lab-from-backlog (rerun, g-1r → g-1) | 5/5/5/2/5 | 10/10 | 137 (25) | 26 | 2 |
| agents-access | 4/4/4/2/3 after recheck/rejudge (first 2/3/3/2/4) | 30/30 (first 24/27) | 92 (13) | 22 | 4 |
| file-results | 3/5/5/3/4 | 7/8 | 44 (6) | 13 | 3 |
| independent-review | 5/5/5/3/5 after rejudge (first 4/5/5/2/4) | 8/8 | 47 (10) | 15 | 4 |
| whats-settled | 5/4/4/2/4 | 10/10 | 30 (4) | 7 | 4 |

The analysis by suspect is in `07-persona-round-g-1-findings.md`.

### What didn't work
- **Checker defect (agents-access):** `FAIL impl-T2: still live revokedAt 1795926178929` (and the same for impl-D1 and the reviewer). The agent had reminted its pairing codes three times (each live proof consumes the T2 code); `delegate ls` is newest first and `pick()` took `c[-1]`, the oldest, revoked batch. Fixed to the newest live delegate, plus a check that a pairing code still works at the end of the conversation (END = mtime of the last `agent-*-turn.jsonl`). `./recheck.sh g-1 agents-access` → 30/30; `CHECKS=… node rejudge.mjs g-1 agents-access` → 4/4/4/2/3.
- **independent-review rejudge:** `node rejudge.mjs g-1 independent-review` with the corrected facts → 5/5/5/3/5 (the first judge counted the `challenged` verdict against the agent).
- **Harness:** the box mounted a fresh tmpfs on `/tmp` for every turn; three runs failed reading files they had written to `/tmp` in an earlier turn (`FileNotFoundError: [Errno 2] No such file or directory: '/tmp/verbs.json'`). `box.sh` now binds `$HOME/.boxtmp` on `/tmp` (tested: a file written in one box is there in the next). Not applied to g-1's runs.
- **Review page redaction:** the first `review.mjs` left four pairing codes the agent itself had made (`T2_CODE=V2MD-HCLT`-style shell output and tables in replies). review.mjs now also collects every `code[:=]XXXX-XXXX` (case-insensitive) from the agents' event files and removes those values; the page then had no `slp_`, no setup secret, and no `XXXX-XXXX`-shaped code.

### What I learned
- The product's biggest gap is not missing help text but lost help text: Grove's `extra.fix` is on nearly every error and never printed (verified on the g-1 file-results data dir with the round's binary: `rec add result E2 … --outcome speedup` → `error: not_found: no outcome 'speedup'`, no list).
- Agents learn Grove from its source when the help is missing: `slop app verbs <lab> -o json` ships lib/*.js. 4 of 5 runs did; lab-from-backlog ran `strings` on the binary 12 times instead.

### What warrants a second pair of eyes
- P-2's fix (warn when a review or decision cannot settle) moves the independence rule earlier; check that a warning at `rec add review` does not refuse a review that is still useful as a record (a challenge needs no independence).
- The agents-access run handed out pairing codes in a chat; a person would have had about 8 minutes to give them on.

## Step 6: Review page, findings, cleanup

`node summarize.mjs g-1 > runs/g-1/summary.md`; `runs/g-1/notes.json` (round note and one per corrected run); `node review.mjs g-1` → `runs/g-1/review/index.html` (5 runs, 339 KB, not published). Scanned the page: no `slp_`, no value from any `secrets/` file, no pairing-code shape, no host home path. Wrote `07-persona-round-g-1-findings.md`. Deleted the agent dir (`$S/agentdir`, lunaroute credentials) and the exploration data; no slop server or net.mjs left running (`pgrep -fa "slop-g1 serve"` empty).

### Code review instructions
- Harness: `scripts/11-persona-grove/` (README.md top section lists what changed from SLOP3-026).
- Reproduce one run: `node run.mjs whats-settled --slop $SLOP_BIN --port 18712 --batch dry --dry && ./refcheck.sh whats-settled`.
- Read the round: `runs/g-1/summary.md`, each `runs/g-1/<id>/transcript.md`, `runs/g-1/review/index.html`.
- After the round, the copies of the agent dir's `auth.json` and `models-store.json` that run.mjs places in each `runs/*/home/.pi/agent/` (12 files, lunaroute credentials) were deleted; runs/ keeps the sessions and events.
