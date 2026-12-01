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

Launched 2026-12-01 (UTC). Results, findings and doc changes go in a later section and in design doc 01's improvements table.
