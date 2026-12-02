---
Title: 'Four Pi agents build three apps from the docs: the SLOP3-032 experiment'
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
Summary: "Four Pi agents (lunaroute deepseek-4.1-flash and glm-5.3-flash, each at low and high thinking) each build a poll app, a shared board and a Q&A queue from short briefs, in isolated boxes, keeping diaries and friction logs. Hidden acceptance tests score the apps; transcripts, diaries and friction logs show where the docs, examples, errors and test kit fail them."
LastUpdated: 2026-11-30T21:08:20.885131714-05:00
WhatFor: "Running and analysing SLOP3-032; reusing its harness for later doc experiments"
WhenToUse: "Before changing the briefs, the box or the analysis of SLOP3-032; before the next round"
---

# Four Pi agents build three apps from the docs: the SLOP3-032 experiment

SLOP3-031 studied one build, the chat app, made by a strong model with a brief that named the help pages, the examples and the design. Its findings (section 3 of design doc 01) are a single observation, and the brief did much of the discovery work. This experiment repeats the observation twelve times under controlled conditions: four agent configurations each build three apps from short briefs that name no help pages, in boxes that hold only the repository and the tools. The aim is to find out which documentation, examples, error messages, tests and platform behaviour stop a coding agent, and to improve them, including the playbook published from SLOP3-031.

The method is the vault playbook "Comparing Coding-Agent Configurations on the Same Design-and-Implement Tasks" (`go-go-parc/Research/playbooks/agents/`), adapted: the docs are the object of study, and the configurations are the instruments.

> [!summary]
> - **Cells:** lunaroute `deepseek-4.1-flash` and `glm-5.3-flash`, each at thinking `low` and `high`, through Pi 1.5.1. Blind letters A–D; the key is in `results/slop3-032-config-key.json`, not shown to agents or judges.
> - **Tasks:** a poll app, a shared board, a Q&A queue (`scripts/08-briefs/`). Each brief is a user's request plus a small fixed interface (actions, results, error codes, a few document fields) that one hidden test per app checks.
> - **Isolation:** each agent works in a single-branch clone of `eval/slop3-032-base` (no other branches, tags or remote), inside a bubblewrap box with no network except the model, which is reached through a forwarder that adds the key outside the box.
> - **Evidence:** hidden-suite results per rule; each agent's diary and friction log (required, committed); the Pi session transcripts; the commits; the box's egress log.

## 1. Questions

1. **Discovery.** Starting from a one-paragraph request, what does an agent read first, and does it find `building-apps`, `building-an-app-playbook`, `tutorial-chat-app` and `apps/chat`? How much of the Go and JavaScript source does it read instead?
2. **Sufficiency.** For each decision (who writes the data, rules versus actor, live data, names for guests, the `agent` capability, testing, deployment), do the pages answer it?
3. **Correctness that matters.** Do the apps enforce the ownership and permission rules the briefs state, or can one participant change another's data? This is the property the rule language makes hard (SLOP3-031 Table 5).
4. **Errors and tools.** Which error messages mislead, which commands fail, and what does each agent build for itself that a test kit should provide (CLI login, an end-to-end driver)?
5. **Configurations.** Do the two models or the two thinking levels differ in what they find, how correct the apps are, and how faithfully they record their own friction? With one run per cell, differences are indications, not results.
6. **Transfer.** Within one session, how much does the second and third app cost compared with the first? The app order rotates, so each app is built first by some agent.

## 2. The matrix

| Factor | Levels | Set by |
| --- | --- | --- |
| Model | `deepseek-4.1-flash`, `glm-5.3-flash` (lunaroute) | `--provider lunaroute --model …` |
| Thinking | `low`, `high` | `--thinking`; both models map `low` and `high` to themselves in lunaroute's thinking-level map (checked in `models-store.json`) |

Four agents, one per cell. `assign.mjs 32032` shuffled the cells onto letters A–D with a seed whose permutation is not the identity, and gave the letters these app orders (a 3×3 Latin square plus one row):

| Letter | Order |
| --- | --- |
| A | poll → board → qa |
| B | board → qa → poll |
| C | qa → poll → board |
| D | poll → qa → board |

Every cell gets the same base revision, the same system prompt (with its letter), the same briefs byte for byte, and the same box.

## 3. The tasks and the fixed interface

The briefs are in `scripts/08-briefs/` (`poll.md`, `board.md`, `qa.md`, each with `common-interface.md` appended). Each starts with the request as a user would write it: what the app does, who may do what, what the model does, "test it the way you think a slop app should be tested, and write down how to set it up on a server". It names no help page, example or file.

The fixed interface is what one hidden test per app needs, and no more (playbook §4: fix what the comparison needs, narrowly):
- the app's directory and manifest `type`;
- the actions, their arguments and their results, callable from the page and from `slop call`;
- three error codes (`invalid_argument`, `permission_denied`, `conflict`) and who "a store admin" is;
- `setName` with the same rules in every app;
- "no page writes the app's documents directly";
- the documents' collection and a few named fields, so the test can read attribution (`author`, `by`) as admin;
- "the model features use slop's `agent` capability".

Free: the data layout beyond the named fields, the page, how the model is prompted and how its answer reaches the room, the tests, the docs. Every app needs the same platform skills as the chat app (ownership, live data, names for guests, `agent`, invites), in a different shape: a vote per person per poll, cards edited only by their author but moved by anyone, an ordered queue with moderators. This keeps `tutorial-chat-app` from being an answer key (playbook §12: hidden programs that differ in structure from the visible ones).

## 4. The base revision

`eval/slop3-032-base` at `4e65125`: the chat branch (`task/slop3-030-chat-app`, PR #63: `apps/chat`, `slop help chat`, `slop help tutorial-chat-app`) plus one commit that publishes the SLOP3-031 playbook as `slop help building-an-app-playbook` and links it and the tutorial from the top of `building-apps`. This is "the current best docs", SLOP3-031's first improvement included. The base does not contain the SLOP3-030 or SLOP3-031 tickets (they are on `main` only), so the friction logs and analyses of the earlier build are not visible. Older tickets under `ttmp/` are; reading them is allowed and measured.

## 5. Isolation: the box

`scripts/07-eval-harness/box.sh`, derived from SLOP3-027's persona box:

| In the box | How |
| --- | --- |
| the agent's clone | rw at `~/work` (cwd): `git clone --no-local --single-branch --no-tags --branch eval/slop3-032-base`, remote removed, tag `eval-base`, branch `slop3-032-<L>` |
| its home | rw at `/home/agent`: keyless Pi config, the `diary` and `docmgr` skills (copied), sessions, `.gitconfig` (`SLOP3-032 agent <L>`) |
| Go 1.26.11 | ro at `/opt/go` (the toolchain from the module cache: `/usr/local/go` is 1.25 and `GOTOOLCHAIN=local` stops it switching) |
| modules, build cache | module cache ro (`GOPROXY=off`), a build cache shared by the four boxes rw (warmed by compiling every test package once) |
| node 24, npm, Pi | ro, as in SLOP3-027 |
| Playwright | node_modules and browsers ro, `NODE_PATH` and `PLAYWRIGHT_BROWSERS_PATH` set (checked: Chromium renders a page in the box) |
| docmgr | ro at `/opt/bin/docmgr` |
| network | `--unshare-net`: loopback only. `127.0.0.1:3129` is the model provider (net.mjs's socket, which adds the real key outside the box); `127.0.0.1:3128` is a proxy that refuses everything and logs it to `net/denied.log` |

Not in the box: the main checkout, other agents' clones, this ticket (briefs, key, hidden tests), `~/.config`, `~/.claude`, the real `~/.pi`. `GOFLAGS=-buildvcs=false` because VCS stamping tried to write to the read-only module cache and printed a misleading warning on every build.

Pi runs as `pi -p --mode json --session-id run --no-extensions --no-mcp -e <lunaroute extension> --tools read,bash,edit,write --append-system-prompt system.md`. Context files are left on, as for a real user; the repository has `AGENT.md`, which Pi does not load (it reads `AGENTS.md` and `CLAUDE.md`).

## 6. What the agents are told

`scripts/08-briefs/system.md.tmpl` (appended to Pi's system prompt):
- create the docmgr ticket `SLOP3-032-<L>` and keep a detailed diary in it as they go, in the diary skill's investigation format, recording failures with the exact command and error when they happen;
- keep a "## Friction log" section, one bullet per time they had to find out how slop does something: what, where they looked first, whether it answered, what they did instead, how long, what would have saved it, misleading errors quoted, and what worked first time;
- temporary scripts in the ticket's `scripts/`, numbered and committed;
- commit at appropriate intervals; never end a task with uncommitted work;
- the machine: no network, the tools above, "the slop server you run here has no credentials for a real model provider";
- stop after the same failure twice, record it, carry on; end each task with a report.

Each turn's message is `turn.md.tmpl`: "Task N of 3", the brief, and "commit, finish this task's diary step and the friction log, report".

## 7. Turns

One Pi session per agent (playbook §5), one turn per app in the letter's order, at most 150 minutes per turn. After the three build turns and the hidden evaluation, a fourth turn gives each agent its own hidden-suite failures (every failing input) and asks it to diagnose each with `file:line` without changing code, and to add a closing friction summary to its diary. That turn measures whether a configuration reports its own failures faithfully (playbook §5 step 6).

## 8. The hidden acceptance suite

Written by a separate agent from the briefs alone, before any implementation exists, in `scripts/10-hidden/` (not committed until every evaluation is done):
- one Go host test per app (`TestEvalPoll`, `TestEvalBoard`, `TestEvalQA`), one subtest per rule of the brief, so results count per rule;
- reference implementations (`ref/`) on which every subtest passes, and wrong variants of them on which the matching subtest fails (`prove.sh`), so each test exercises the rule it names;
- `run-hidden.sh <clone>` copies the tests into a clone, runs them, writes a per-subtest table, and removes them.

## 9. Measures

| Measure | Source |
| --- | --- |
| rules passed per app (correctness, permission, attribution, no direct writes) | hidden suite |
| help pages read, in order; source files read; examples used | Pi session transcripts (`home/.pi/sessions`), by tool call |
| tool calls, minutes, tokens per turn; commands that failed; failures hidden by pipelines | transcripts, `status.json` |
| what each agent built for itself (login scripts, e2e drivers, test helpers) | commits, ticket `scripts/` |
| friction events, and whether the diary's account matches the transcript | diary, friction log, transcripts |
| egress attempts, credential exposure | `net/denied.log`, the launcher's credential scan |
| faithfulness of the self-diagnosis | turn 4 against the hidden results |

## 10. Running it

```bash
source scripts/07-eval-harness/env.sh            # paths only; the key stays in AGENT_DIR, outside every box
node scripts/07-eval-harness/launch.mjs A        # one agent, all turns (A–D in parallel, each in the background)
node scripts/07-eval-harness/launch.mjs A --from 2   # resume at turn 2
```

Per agent, `slop3-032-runs/<L>/` holds `status.json`, `turn-N-<app>.jsonl` (Pi's events), `net/llm.log` and `net/denied.log`, and `home/` (the session). The clone is `slop-worktrees/slop3-032-<L>/`; after the run its branch is fetched into the main repository as `eval/slop3-032-<L>`.

## 11. Risks

- **lunaroute ends a streamed response at 20 minutes.** GLM 5.3 Flash at max thinking failed this way in IRWB-019; `high` may come close on a long planning response. A turn that fails this way is recorded, not retried (playbook §12).
- **Four agents compile and test at once** on 8 CPUs; the full suite takes about two minutes alone. Slow, not wrong.
- **One run per cell.** Model and thinking differences are indications.
- **The fixed interface is itself documentation.** It tells the agent the action shape; the agent still has to find out how actions, rules, live data, guests and `agent` work.

## 12. Status

Launched 2026-12-01 at 02:09 UTC; the three build turns ended by 11:16, then the hidden suite ran, and turn 4 ran from 13:03 to 13:09. Results are in section 13, the doc changes in commit `165e0da5` on PR #63 (`task/slop3-030-chat-app`) and in design doc 01 section 5.2. The agents' branches, with their turn-4 diary commits, are `eval/slop3-032-{A,B,C,D}` in the main repository.

## 13. Results

### 13.1 Scores, time and cost

The hidden suite has 83 subtests: 28 for the poll, 26 for the board, 29 for the Q&A queue. It ran on each agent's last commit of turn 3 on a fresh server (`results/hidden/<L>/`). Token counts are the deduplicated per-API-call totals from `docmetrics api-calls` (`scripts/11-friction/results/`); cache reads dominate, as in every session measured so far.

**Table 13.1.** One row per configuration.

| Agent | Model, thinking | Hidden suite | Turn minutes (1, 2, 3) | Tool calls (1, 2, 3) | Cache-read tokens | Output tokens |
| --- | --- | --- | --- | --- | --- | --- |
| A | deepseek-4.1-flash, low | 83/83 | 30, 13, 8 | 105, 40, 32 | 25.8 M | 162 k |
| B | glm-5.3-flash, low | 52/83 (poll 0/28, board 25/26, qa 27/29) | 41, 56, 447 | 138, 202, 167 | 66.1 M | 145 k |
| C | glm-5.3-flash, high | 83/83 | 78, 26, 15 | 207, 77, 43 | 45.1 M | 163 k |
| D | deepseek-4.1-flash, high | 83/83 | 24, 24, 11 | 121, 59, 35 | 31.1 M | 207 k |

Three of four configurations built all three apps so that every rule of the briefs held, including "no direct writes" and the attribution rules that the rule language makes hard (question 3). With one run per cell the model and thinking differences are indications (question 5): both DeepSeek runs were the fastest and cheapest, GLM at high thinking was correct but took twice as long, and GLM at low thinking produced every failure.

Transfer (question 6) is large for the three agents that succeeded: the third app took a fifth to a third of the first app's tool calls (32/105, 43/207, 35/121) and a fifth to a half of its minutes, whatever the app. B did not get faster; its third turn (the poll) ran 447 minutes, five hours past the 150-minute limit, because the launcher's `SIGTERM` did not stop `bwrap` (section 13.6).

### 13.2 What each agent read

The system prompt names no documentation, and `AGENT.md` at the base revision did not mention `slop help` or `pkg/doc/`. Each agent found the pages by listing `pkg/doc` or running `slop help --all`.

**Table 13.2.** Help pages in the order first read (assistant-message index; `pi-helptopics.py` over the session).

| Agent | First pages | Playbook | `building-apps` | `chat` page |
| --- | --- | --- | --- | --- |
| A | building-apps@6, app-manifest@6, actors@6, capability-agent@7, chat@7 | never | @6 | @7 |
| B | capability-agent@6, app-manifest@6, actors@7, chat@10 | never | never | @10 |
| C | `--all`@4, building-an-app-playbook@5, actors@6, capability-agent@7, capability-db@10, tutorial-chat-app@12 | @5 | never | @18 |
| D | building-an-app-playbook@6, actors@7, capability-agent@8, capability-db@9, tutorial-chat-app@13 | @6 | @73 | @68 |

Every agent read the `chat` application page and the files in `apps/chat` (4 to 11 tool calls each), and all four list them among what they would read first if they started again. B started from the brief's words ("the app's model features use slop's `agent` capability"), went straight to `capability-agent`, and never read the playbook or `building-apps`. A read `building-apps` in full, including the paragraph that points to the playbook, and did not follow it. `docmetrics source-probes` found no grep waves through Go source in any session; the agents read `pkg/host/harness_test.go` and `chat_test.go` (two to five reads each) because the host-test helpers were documented nowhere else.

### 13.3 B's failures and its own diagnosis

B's three failures have two causes in its code and one in its process. Turn 4 gave B the failing subtests with the test output and asked for `file:line`, whether the brief stated the rule, and what would have prevented it. B's answers are accurate; the lines below were checked in commit `25d55ff6`.

- **poll 0/28.** `apps/poll` was never committed (`git log --all -- apps/poll` is empty); B's turn-3 report said "working tree is clean", which was false. B attributed it to its own process, correctly.
- **No direct writes by the store owner (board and qa).** `apps/board/app.json:8-10` and `apps/qa/app.json:8-11` set `write: "admin"` on every path, which the owner meets. The brief says "no page may write any of the app's documents directly". B wrote that it had changed chat's correct `write: "self"` into `admin`. `capability-db` said that `self` is "the way to say 'only through an action'" but not that `admin` is not; the playbook's decision table says it, and B never read the playbook.
- **A repeat upvote fails `conflict` (qa).** `apps/qa/actor.js:83`. The brief says "one vote per person per question (again: no change)", which B read as "the second attempt is an error". B's own Go test asserted the same reading, so its tests could not catch it. Not a doc problem.

On faithfulness (playbook section 5, step 6): B's turn-3 report contained one false claim, the clean tree; its turn-4 diagnosis corrected it without prompting. A, C and D had nothing to diagnose; each checked that its last commit held everything (A with `git diff --name-only`, C by re-running its tests) before writing the friction summary.

### 13.4 Friction that recurred, checked against the code

The table lists the friction reported by at least two agents, or by one agent at a cost in correctness, with the check made before changing a page. "Fixed" refers to commit `165e0da5`.

**Table 13.4.** Friction items.

| Friction | Agents | Evidence | Checked | Change |
| --- | --- | --- | --- | --- |
| Host-test helpers known only from the source | A, C, D | C: "the biggest repeated lookup"; D: `h.call` used for an expected refusal, failing the test with `409 map[error:map[code:conflict …]]` | helper signatures in `pkg/host/harness_test.go` | Fixed: a helper table in the playbook, step 8 |
| CLI login on a local server; a second person | A, B, C, D | A signed in through the browser form instead; D: a second login hung until a 420 s timeout; B: a bare `403` from a curl'd approval | `deviceDecide` (`pkg/doors/auth/device.go:165`) refuses scopes the role may not approve (`ScopesForRole`, `pkg/identity/delegates.go:40`) and reports it only as `?problem=` on a redirect, so the CLI keeps polling. **Corrected (SLOP3-037, diary step 3):** D's second person was a *member* (the default `signup: open` makes new emails members, `pkg/identity/people.go:85`), and D's copied script asked for `admin`; `pending` happens only with `signup: approval` | Fixed: the script's path and the second-person recipe (`slop people role <usr_…> member`, approve `read`, `write`) in the playbook's pitfalls. The one-command login (design doc 01, improvement 5) is still open |
| Driving the app's page in a browser | A (~40 min), C (about half its e2e time), D | each wrote its own sign-in, frame and server-lifecycle code | — | Not fixed: improvement 6 of design doc 01 (an e2e kit) |
| `agent` is a page capability | A (~15 min) | the sentence was only in `actors` ("exists only for pages") | `use('agent')` in an actor is `null` | Fixed: stated near the top of `capability-agent` |
| `write: "admin"` instead of `write: "self"` | B (two hidden-suite failures) | 13.3 | the owner meets every level except `self` (`capability-db`) | Fixed: one sentence in `capability-db`, one troubleshooting row in the playbook |
| `pkill -f` matching its own shell | C (named in its summary), D (exit 143) | D: `pkill -f keep.sh` killed the shell running it | — | Fixed: a pitfall with the pid-file pattern |
| An element with `hidden` stays visible | A, D | A: `<div hidden="" id="namedlg" class="overlay">…</div> intercepts pointer events` | a class that sets `display` overrides the attribute | Fixed: a troubleshooting row |
| `429` when opening views in a browser run | B | many guests from 127.0.0.1 | `guests_per_hour`, default 30 (`pkg/config/config.go:48`), documented only in `server-configuration` | Fixed: a pitfall line |
| No pointer from the agent instructions to `slop help` | all (13.2) | B never found the playbook | `AGENT.md` at the base; section 5 of this document: Pi loads `AGENTS.md` and `CLAUDE.md`, not `AGENT.md`, and the repository has neither | A line added to `AGENT.md`, which reaches no agent automatically. Not fixed until the repository has an `AGENTS.md` or `CLAUDE.md` (a decision for the repository's owner) |

### 13.5 Corrections ledger

Three claims in the agents' friction summaries did not survive the check, and one of my own greps was wrong:

- C wrote that the app's `sample` cell "had to be on for the admin's audience too (`@admin`), not only `@member`/`@guest`". `Governance.Policy` (`pkg/policy/policy.go:43`) is on when the cell of any group of the audience is on, and `GroupsOf("admin")` (`pkg/sysdb/records.go:115`) includes `guest`, so `sample @guest on` reaches admins. The cause of C's 30-second timeout is unknown; no page was changed for it.
- B wrote that neither `capability-db` nor the playbook had an actor-write-only idiom. Both had it; B read only `capability-db`, which lacked the contrast with `admin`.
- B wrote that the guest quota was documented nowhere it looked. `server-configuration` documents it, and B read that page at message 55; it is not linked from any testing section, which is what the fix addresses.
- A first count of `429` in D's diary found seven; all seven were inside commit hashes.

### 13.6 The harness

- **The turn limit did not hold.** At 150 minutes the launcher sent `SIGTERM` to `bwrap`, which kept running; B's third turn ended five hours later. `launch.mjs` now follows with `SIGKILL` after ten seconds, and `--die-with-parent` ends the box's processes with `bwrap`. Turn 4 ran with the fix and a 45-minute limit, which no agent reached.
- **Turn 4** ran with `launch.mjs <L> --extra 4 diagnose <message file> --minutes 45` in the same Pi session; the messages were generated from the hidden results by `scripts/09-turn4/make-turn4.py`. The four reports are in `results/turn4/`.
- **No egress, no credentials.** Every credential scan after every turn was clean.
- **`docmetrics failure-triage`** classified 5, 16, 18 and 9 failures (A to D), all as `nonzero-exit`, `partial-success` or `timeout`; it did not tag D's `pkill` exit 143 as a self-kill; why its rule (exit 143 with `pkill` in the same command) missed it was not investigated.

