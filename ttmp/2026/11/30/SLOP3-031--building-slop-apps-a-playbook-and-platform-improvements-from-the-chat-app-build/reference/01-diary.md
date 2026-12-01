---
Title: Diary
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
    - agent
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/01-extract-tool-calls.py
      Note: tool-call extraction from the subagent JSONL
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/02-phases.py
      Note: phase labels and time/token attribution
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/03-masked-failures.md
      Note: failures hidden by pipelines (failure-triage found 0)
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/04-go-minitrace-docmetrics/run.sh
      Note: go-minitrace conversion and docmetrics profile
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-30T20:14:54.500453828-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

<!-- What is the purpose of this reference document? -->

## Context

<!-- Provide background context needed to use this reference -->

## Quick Reference

<!-- Provide copy/paste-ready content, API contracts, or quick-look tables -->

## Usage Examples

<!-- Show how to use this reference in practice -->

## Related

<!-- Link to related documents or resources -->

## Step 1: Ticket set up while the chat app is being built

The user asked for a ticket that studies the SLOP3-030 chat-app build so its experience can become a playbook for building slop apps or show what to improve. The build was already running in a subagent. I created SLOP3-031 with a design doc that states the questions and the method before any findings exist, and asked the builder to keep a running friction log so the evidence is recorded as it happens rather than reconstructed afterwards.

### Prompt Context
**User prompt (verbatim):** "Create a new docmgr ticket, design doc, and keep a detailed fdiary. We'll want to use their experience to write a playbook or figure out if things can be improved"

**Assistant interpretation:** "Their experience" is the chat-app builder's (SLOP3-030). Set up a ticket to analyse that build and turn it into a playbook and an improvement list; keep a detailed diary of this analysis.

**Inferred user intent:** Make the next app cheaper to build, by documenting the path that works and fixing what got in the way.

**Commit (code):** N/A (ticket docs only)

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-031 …`; topic `documentation` added to the vocabulary; design doc 01 and this diary.
- Sent the builder (SLOP3-030) an addition to its task: a "Friction log" section at the end of its diary, one bullet per event (goal, where it looked, whether the docs answered, what it did instead, cost, what would have saved it), including misleading errors quoted exactly and things that worked first time.
- Wrote the design doc's questions (discovery, sufficiency, errors, platform shape, testing, cost) and method (diary and friction log, go-minitrace transcript analysis, commits, the end-to-end run), with findings, playbook and improvements left for when the build reports.
- Confirmed `go-minitrace` is installed (`/home/manuel/go/bin/go-minitrace`).

### Why
- A friction log written during the build is more reliable than a summary written after it; the transcript is the check on both.

### What worked
- N/A yet

### What didn't work
- N/A yet

### What I learned
- One platform constraint is already known from the design: `agent` sessions are per person per store, so the bot runs in the asker's page and writes into shared data.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether the builder's friction log is influenced by being asked for it mid-task (it was told not to change how it builds).

### What should be done in the future
- When SLOP3-030 reports: analyse its transcript with go-minitrace, compare with the friction log, write findings, playbook and ranked improvements.

### Code review instructions
- N/A

### Technical details
- Builder branch: task/slop3-030-chat-app (worktree /home/manuel/code/wesen/slop-worktrees/slop3-030).

## Step 1b: The build reported; analysis handed to a second agent

The SLOP3-030 builder finished: commits `4184da2` (app, node tests, `TestChatApp`) and `4e47048` (`slop help chat`, README), PR #63. I verified it before starting the analysis, so the study rests on a working app rather than a claimed one. The analysis of its transcript and friction log is delegated to a separate agent, which writes sections 3-6, the playbook draft and Step 2 onward of this diary.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Check the build, then start the study.

**Inferred user intent:** Findings grounded in a build that works.

**Commit (code):** N/A (the app's commits are on task/slop3-030-chat-app)

### What I did
- `node --test apps/chat/test/chat.test.js` → pass 15, fail 0. (`node --test apps/chat/test/` fails with `Cannot find module …/apps/chat/test`: this node version wants files, not a directory — itself a small item for the playbook: say how app tests are run.)
- Full suite → exit 0; `TestChatApp` → PASS.
- Looked at the e2e screenshots: both views show the same conversation, the bot reply "asked by Bea", the rename Cy → Cyrus reflected in Bea's view, and the phone layout.
- Secret scan of the SLOP3-030 ticket: none. Pushed the branch, opened PR #63, committed the SLOP3-030 ticket on main (`07a7b6f`).
- Briefed the analysis agent: evidence (the builder's diary and friction log, its transcript via go-minitrace, the code, the help pages), outputs (findings, playbook as design-doc section and as a Glazed help-page draft in `playbooks/`, ranked improvements), and that the transcript is the record where it and the friction log disagree.

### Why
- The builder's own report already names several frictions (no documented way to run app tests, no Playwright, the device-login snippet copied per ticket, the rule language's `{self}` limit forcing actor-only writes, `RedeemInvite` refusing reopeners once used up); the transcript analysis checks and quantifies them.

### What worked
- The build passed end to end the first time (per its report and the screenshots).

### What didn't work
- My own first test command (directory argument to `node --test`), above.

### What I learned
- The builder changed one agreed design decision for a platform reason (writes through the actor, because rules cannot express "own documents" except as the last path segment). That is the kind of evidence this ticket is for.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The builder was asked for the friction log midway; entries before that point are reconstructed. The transcript analysis should mark which.

### What should be done in the future
- Review the analysis agent's sections and playbook; decide which improvements to make.

### Code review instructions
- PR #63; this ticket's design doc sections 3-6 once written.

### Technical details
- Builder transcript: the subagent JSONL for the SLOP3-030 build (path given to the analysis agent).

## Step 2: Converting the builder's transcript and extracting every tool call

The SLOP3-030 builder had finished (its `meta.json` says `"finished": true`; the last record is the `SubagentHandback` at 01:28:50Z). I converted its subagent transcript with go-minitrace, ran the five docmetrics verbs from the transcript-doc-friction-analysis skill, and then wrote my own extraction of all 85 tool calls into a CSV, because two of the verbs came back empty for reasons that are about this session's shape rather than about the builder's behaviour.

go-minitrace ingested the subagent file without trouble (85 tool calls, 133 turns, quality A). The empty results were `source-probes` (0 probes: the verb looks for greps into dependency repositories, and the builder only read its own repository's source) and `failure-triage` (0 failures: every failing command was piped through `| tail` or `| head`, so the exit status was 0 and `is_error` was false). A text scan of the results found 17 masked failure signals.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator's brief for this analysis (summary): analyse how the SLOP3-030 agent built the chat app from slop's documentation; produce findings, a playbook and a ranked improvement list in this ticket; use go-minitrace and the docmetrics queries; keep this diary.
**Assistant interpretation:** Get a trustworthy, complete record of what the builder read, ran and hit, independent of its own diary.
**Inferred user intent:** Base the playbook and the improvement list on what actually happened.
**Commit (code):** N/A (ticket docs only, not committed)

### What I did
- Loaded the skills transcript-doc-friction-analysis, then (later) textbook-authoring, glazed-help-page-authoring and diary.
- Located the transcript: `tasks/a025e136a89057aa9.output` is a symlink to `~/.claude/projects/-home-manuel-code-wesen-slop-computer/9fc42770-…/subagents/agent-a025e136a89057aa9.jsonl` (338 lines, 2.1 MB; record types: 130 assistant, 88 user, 80 `api-request`, 13 `api-request-blob`, 2 `api-request-shape`, 24 attachment, 1 `data-flow-records`).
- `go-minitrace convert claude-code --source-list sources.txt --output-dir ./archives` → `status created`, `session_kind subagent`, `turn_count 133`, `tool_call_count 85`, `quality A`.
- `go-minitrace query commands --query-repository ~/.claude/skills/transcript-doc-friction-analysis/query-commands docmetrics <verb> --archive-glob … --output json` for `doc-consumption source-probes api-calls failure-triage episodes`. Reproducible as `scripts/04-go-minitrace-docmetrics/run.sh <workdir>`; outputs in `scripts/04-go-minitrace-docmetrics/results/`.
- `scripts/01-extract-tool-calls.py` → `01-tool-calls.csv` (full command text, result size, first 400 bytes of each result, redacted) and `01-tool-calls.md` (one line per call).
- `scripts/02-phases.py` → `02-phases.md`: each call hand-labelled with a category; wall time, output tokens and bytes read per category.
- `scripts/03-masked-failures.py` → `03-masked-failures.md`: error signals found in result text.

### Why
- The skill's verbs are the tested first pass; my own extraction is the cross-check where they do not fit (a 17-minute subagent session in one repository, with pipelines that hide exit codes).

### What worked
- go-minitrace handles subagent transcripts directly (`jsonl-v2+subagent`, linked to parent `9fc42770-…`). No ingestion error to record.
- `api-calls`: 80 API calls, deduplicated output 71,818 tokens, cache reads 10.2 M, cache creation 189 k, inflation factor 1.96; context grew from 53 k (turn 10) to 187 k (turn 128); no compaction.
- `doc-consumption`: 21 embedded doc reads (all `cat`/`sed`/`grep` on `pkg/doc/topics/*.md` through Bash), 0 `slop help` invocations for reading, 1 Skill load (`diary`) and 1 skill sideload (`cat …/diary/references/investigation-entry.md`).
- My extraction agrees with go-minitrace: 85 calls (Bash 70, Write 8, Read 2, Edit 1, Skill 1, ToolSearch 1, TaskStop 1, SubagentHandback 1).

### What didn't work
- The first version of `01-extract-tool-calls.py` counted 93 calls with 8 duplicates without timestamps. Cause: Claude Code subagent files contain `api-request` records that echo earlier `tool_use` blocks. Fix: read only `assistant`/`user` records and deduplicate by `tool_use` id.
- `episodes` reports a single episode. The coordinator's mid-task message (the friction-log request) reached the builder at 01:14:51Z as an `attachment` of type `queued_command`, not as a user message, so go-minitrace does not see it as an instruction boundary. `01-tool-calls.md` lists it at the end.
- `failure-triage` reports 0 failures; `03-masked-failures.md` finds 17 signals in 11 calls (6 zsh `no matches found` from unquoted `--include=*.go` and globs, 5 `unknown command "store new"` lines from one call, one `Cannot find module …/apps/chat/test`, one `--- FAIL: TestChatApp`, one 120 s command moved to the background, one 30.4 KB output persisted to a file).
- The builder's thinking blocks are empty in the transcript (only `[thinking]` markers), so reasons have to come from the tool calls, its diary and the code.

### What I learned
- The builder's session was short: 16.6 minutes wall time, 85 tool calls. The brief it got named the help pages to read, the example apps, the earlier tickets' e2e scripts, the admin commands and the design; discovery was largely done for it.
- `source-probes` = 0 does not mean "no source reading": the builder read Go source in its own repository (`pkg/actor/actor.go`, `pkg/registry/invites.go`, `pkg/doors/pages/live.go`, `siteinvites.go`, `shell.js`, and the host tests).

### What was tricky to build
- Attributing wall time: the first version charged the model's thinking to the call before it (bookkeeping got the 41 s spent planning `chat.js`). The final version measures from the previous call's result to this call's result, so thinking counts toward the call it produces.

### What warrants a second pair of eyes
- The category labels in `02-phases.py` are mine (listed in the script). Calls 40-45 ("how apps are tested") include the search for a guest's visitor id, which could also be counted as building.

### What should be done in the future
- go-minitrace: treat `queued_command` attachments as user instructions in `episodes`; flag `| tail`/`| head` pipelines whose result text contains `FAIL`, `Error:` or `no matches found` in `failure-triage`.

### Code review instructions
- `python3 -I scripts/01-extract-tool-calls.py <transcript> scripts/01-tool-calls`, then `python3 -I scripts/02-phases.py <transcript> scripts/01-tool-calls.csv`, `python3 -I scripts/03-masked-failures.py scripts/01-tool-calls.csv <transcript>`; `scripts/04-go-minitrace-docmetrics/run.sh <workdir>`.

### Technical details
- Session: 2026-12-01T01:12:17Z → 01:28:50Z, model claude-opus-5-5, agentType general-purpose, background, spawn depth 1.
- Secrets check of the saved outputs: the only `slp_`/`k_` matches are the redaction regexes themselves and the builder's `sed` redaction command.

## Step 3: Checking the builder's account against the transcript, the help pages and the code

With the tool calls in a table, I compared three things: what the builder said it read and did (its diary and friction log), what the transcript shows it read and did, and what the help pages actually say. The builder's account is accurate about events and costs to within a call or two, but it is wrong about documentation in one consequential place: it reports that nothing documents app testing or browser tests and proposes adding a "Testing" section to `building-apps`. That section exists. The builder never opened `building-apps`, although its brief listed it first; it ran `wc -l` on it and nine other pages and then printed only `capability-agent`.

I also verified each platform constraint against the code and docs (rule language, agent sessions, the actor's `use()` list, guest ceiling, cookies, `RedeemInvite`, the 25,000-document limit) and looked for slop's error "fix" convention, which turned out to exist for CLI verbs (`extra.fix`, printed by `client.Describe`) but not for the live host's page endpoints (`httpx.Fail` has no field for it).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Answer the design doc's six questions with evidence; where the friction log and the transcript disagree, trust the transcript.
**Inferred user intent:** Improvements should target real gaps, not gaps that come from a page being skipped.
**Commit (code):** N/A

### What I did
- `scripts/05-doc-reads.md`: every help page, example and source file read, in order, with lines seen (re-ran each builder `grep … | head -N` against the same files to count hits: access-control `invite` 10, `guest` 34; actors 73 + 5; llm-access 30; server-configuration 18).
- `scripts/06-claims-check.md`: 14 claims, each agree / disagree / narrower, plus what the friction log omitted.
- Read `pkg/doc/topics/10-building-apps.md` lines 99-314, `03-access-control.md` 370-385, `21-capability-db.md` rules and limits, `31-capability-agent.md` 40-75 and the fake-engine section, `40-actors.md` `ctx` table and "sample from an actor".
- Read `pkg/registry/invites.go` `RedeemInvite` (lines 115-152), `pkg/doors/pages/live.go:301`, `cmd/slop/cmds/appverbs.go` `Explain`, `pkg/commands/mounts.go:80`, `pkg/client/client.go` `Describe`/`FixOf`, `pkg/httpx/httpx.go` `Fail`, `pkg/actor/actor.go` `fail`.
- Counted the copied device-login snippet: `grep -rl 'decision=approve' ttmp | grep -v SLOP3-031 | wc -l` → 11 files (SLOP3-027: 5, -028: 3, -029: 1, -030: 1, SLOP-013 design doc: 1).
- Checked CI and Makefile: `.github/workflows/publish-image.yaml` runs `make test-ci` = `go test ./...`; no node test target; `apps/grove/test`, `apps/pinboard/test`, and now `apps/chat/test` are never run automatically.
- Built `slop` from main (`GOWORK=off go build -tags sqlite_fts5`, 8 s) to see `slop help` and `slop dev --help`.
- Looked at the screenshot `01-bea-desktop.png` (bot reply tinted, "asked by Bea (you)", names coloured).

### Why
- The friction log was written by the builder about itself; claims about the docs had to be checked against the docs, not repeated.

### What worked
- `RedeemInvite` confirms the builder's reading: the SELECT has `AND (max_uses IS NULL OR used < max_uses)` before `if sysdb.LevelRank[have] >= sysdb.LevelRank[level] { return nil }`.
- `access-control` lines 377-384 contain both sentences ("Opening it again by someone it already let in uses nothing"; "A revoked, expired or used-up one answers `invite_invalid`") without saying which wins.
- `building-apps` "Testing" (lines 240-268) covers local server, device login, `slop dev`, `slop app status`, `slop call`, `slop explain can`, Playwright with frames, `--llm fake`.

### What didn't work
- `grep -rn … --include=*.go pkg` failed in my own shell once with `(eval):1: no matches found: --include=*.go` — the same zsh glob trap that cost the builder 7 calls. Re-ran with explicit paths.

### What I learned
- The builder's own diary is damaged: its `python3` step ran `s.replace('## Friction log', step2 + '## Friction log')`, which also matched the words inside Step 1's Prompt Context, so Step 2 appears twice and Step 1's Prompt Context is split. Its check `grep -c "^## Step"` printed 2 and did not catch it. (Reported, not fixed: SLOP3-030 is the builder's ticket.)
- `user: {}` is not needed for `ctx.visitor.id` (the builder's diary says it is); `actors` says `ctx.visitor.name` is empty unless `user` with `profile` is declared, but the id is always there.
- A server-side, unforgeable bot is already possible with `sample` from an actor action (paid by the caller), at the price of streaming and server-held history; the brief's "use agent" ruled it out.

### What was tricky to build
- Deciding what counts as "the docs answered it". I used: a help page states it (yes), a page states part and the rest needed source or guessing (partly), only source or tests show it (no), or a page states it ambiguously and source decides (misleading).

### What warrants a second pair of eyes
- Table 3 in the design doc ("decisions against the docs") is my judgement per row; the evidence column says where each came from.
- Improvement 4 recommends option A (a used-up link still opens for people it let in). That is a product decision about what a "use" means.

### What should be done in the future
- Tell the SLOP3-030 owner about the duplicated Step 2 in its diary.

### Code review instructions
- Spot-check `scripts/06-claims-check.md` rows 1-3 against `scripts/01-tool-calls.md` calls 4-9 and `pkg/doc/topics/10-building-apps.md` lines 240-268.

### Technical details
- The builder's brief listed, under "Read first": 10-building-apps, 11-app-manifest, 20-page-runtime, 21-capability-db, 25-capability-user, 26-capability-room, 31-capability-agent, 30-capability-sample, 50-llm-access, 03-access-control; apps guestbook, pinboard, bench; AGENT.md.

## Step 4: Writing the findings, the playbook and the ranked improvements

I wrote sections 3-6 of the design doc and the playbook. The playbook exists twice on purpose: as a standalone Glazed help page draft (`playbooks/01-building-an-app-playbook.md`, slug `building-an-app-playbook`, `SectionType: GeneralTopic`) that can move into `pkg/doc/topics/` unchanged, and condensed inside section 4 of the design doc so the doc reads on its own; the note in section 4 says the playbook file is the copy to edit. Section 5 has 15 improvements in one table (kind, evidence, saving, cost, priority) and sketches for the top ones: the pointer text, a host-test skeleton, the invite decision (two options, with the error carrying `extra.fix`), a `--dev-credentials` local login, and a rule form for "documents I created".

`docmgr doctor --ticket SLOP3-031 --stale-after 30` first failed with five `invalid_frontmatter` errors: docmgr treats every `.md` in the ticket, including `scripts/*.md`, as a document. I gave the script outputs docmgr frontmatter (DocType `reference`, Intent `short-term`), changed the three generators to emit it, regenerated, and the doctor passed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** A playbook usable on its own by the next builder, and a ranked, costed list of changes, both traceable to the evidence.
**Inferred user intent:** Decide what to fix first.
**Commit (code):** N/A (not committed, per the brief)

### What I did
- Design doc: kept the frontmatter, the introduction, the summary callout (Status bullet updated) and sections 1-2; removed the empty docmgr template sections (Executive Summary … References) that sat above them; wrote 3 (3.1-3.8 with Tables 1-6), 4, 5 (Table 7, 5.1 sketches), 6.
- Playbook: ten steps (data and who writes it, manifest, page code, live data, guest names, model calls, access, three test layers, help page, deployment), each with decision, check, answering slugs and pitfall; troubleshooting table; See Also. Verified: slug unique in `pkg/` (`grep -rl building-an-app-playbook pkg` → none), YAML frontmatter parses (`yaml.safe_load`), every slug named exists (`grep -h '^Slug' pkg/doc/*/*.md`), `sample` from a page streams (`capability-sample` line 130), actor `sample` has no streaming option (`actors` "sample from an actor").
- `docmgr doc relate` (11 files on the design doc, 4 on this diary), `docmgr changelog update`, `docmgr task add/check`, index overview filled.

### Why
- The playbook follows the order in which decisions constrain each other: the data/writer decision first, because it decides whether an actor exists, which decides how the page writes and how it is tested.

### What worked
- `docmgr doctor --ticket SLOP3-031 --stale-after 30` → `✅ All checks passed` (after the frontmatter fix).

### What didn't work
- First doctor run: `[ERROR] invalid_frontmatter … scripts/01-tool-calls.md frontmatter delimiters '---' not found` (same for 02, 03, 05, 06). Fixed as above.

### What I learned
- The improvements that are cheap and backed by the clearest evidence are documentation pointers and packaging (playbook link, testing layers, node tests in CI, a shared login), not platform changes; the platform items (ownership rules, a store-side bot, guest names) each need a decision first.

### What was tricky to build
- Keeping the playbook general while every example comes from one app. I used the chat app's code only where it is the documented pattern (actor-written collections, the agent-in-the-asker's-page shape) and stated its limits (forgeable bot replies, fake engine not streaming).

### What warrants a second pair of eyes
- The "saving" column in Table 7 is an estimate from one session; open question 1 proposes measuring it with a second build from a one-line prompt.
- The `--dev-credentials` sketch must stay limited to `--local`; it writes an admin credential.

### What should be done in the future
- Move the playbook into `pkg/doc/topics/` (it is a draft here, per the brief), link it from `building-apps`, `agent-quickstart` and `AGENT.md`, and run `TestEveryPageLoads`.

### Code review instructions
- Read design doc section 3.1 and 3.7 first (the main finding), then Table 7.
- `docmgr doctor --ticket SLOP3-031 --stale-after 30`.

### Technical details
- Files: `design-doc/01-…md` (≈390 lines), `playbooks/01-building-an-app-playbook.md`, `scripts/01-06`, `scripts/04-go-minitrace-docmetrics/`.

## Step 5 (coordinator): Review, the staging evidence, and two diary repairs

I reviewed the analysis before committing it. The central claim, that the builder never read `building-apps`, holds: the doc-reads table shows only `wc -l` on it. I added the staging run (after the analysis brief was written) as evidence: the real model answered, and an administrator could not remove actor-only data, which becomes a finding, a playbook step and improvement 16. I also repaired the SLOP3-030 build diary, which two text insertions had scrambled; one of them was mine.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Check the analysis and complete it with what happened after it was briefed.

**Inferred user intent:** A study that reflects the whole build, deployment included.

**Commit (code):** N/A (docs only)

### What I did
- Checked the claims in the analysis agent's report against `scripts/05-doc-reads.md` (building-apps: 0 lines read, only `wc -l`) and the SLOP3-030 diary layout.
- Design doc: Table 5 row "`write: "self"` binds administrators too", section 3.9 (staging with a real model), improvement 16 (moderation for actor-only data; S for app and doc, M for a platform override; P1).
- Playbook: a paragraph after the data-pattern table: actor-only data needs its own moderation actions.
- SLOP3-030 diary repair, verified before writing: the builder's Step 1 Prompt Context mentions the heading text `"## Friction log"`; its own insertion of Step 2 matched there (inside a sentence) and again at the real heading, so Step 2 appeared twice; my Step 3 insertion matched the same wrapped line. Rebuilt as Step 1 (sentence rejoined), Step 2 once (the two copies were byte-identical, 6,783 characters), Step 3, Friction log. A backup of the damaged file is in my scratchpad.
- `docmgr doctor --ticket SLOP3-031` and a secret scan of both tickets.

### Why
- Insertions keyed on heading text must match a whole line that is a heading, not a substring; the lesson applies to every tool that edits these diaries.

### What worked
- The duplicate check (compare the two Step 2 copies before deleting one) made the repair safe.

### What didn't work
- My first repair attempt used fixed line indices and failed with `ValueError: substring not found` before writing anything; the second located the boundaries by searching the text.

### What I learned
- The analysis agent's top recommendations are all S-cost doc and tooling items; the platform items (a rule form for created documents, a store-side bot, guest names, an admin override for `self`) need decisions.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Improvement 16's platform half: whether an owner override for `write: "self"` weakens the guarantee apps rely on (the actor is the only writer).

### What should be done in the future
- Decide which improvements to make; publish the playbook into `pkg/doc`.

### Code review instructions
- Design doc sections 3.4 (Table 5), 3.9, 5 (row 16); playbook "data" section.

### Technical details
- SLOP3-030 diary headings after repair: Goal, Step 1, Step 2, Step 3 (coordinator), Friction log.

## Step 6 (coordinator): Designing and launching SLOP3-032, four Pi agents building three apps

The user asked for three apps (a poll, a shared board, a Q&A queue) to be built by Pi agents on lunaroute's `deepseek-4.1-flash` and `glm-5.3-flash` at low and high thinking, with a new design doc in this ticket, detailed diaries kept by the agents, and commits at appropriate intervals, so that the docs (the playbook and others) can be improved and the agents' problems pinpointed. I applied the vault playbook for comparing agent configurations: short briefs with a small fixed interface, a hidden acceptance suite written in parallel by a separate agent from the briefs alone, a blind letter per cell, and isolation by construction. The four agents were launched at about 02:20 UTC on 2026-12-01.

### Prompt Context
**User prompt (verbatim):** "ok, odo th poll, shared board, q&a queue apps, using lunaroute/deepseek-4.1-flash and glm-5.3-flash low and high thinking. Create a new design doc in the ticket, and then launch your 4 pi coding a gent subagents so that we can improve not just the playbook, but other docs or pinpoint what the issues the coding agent encounters.

Keep a detailed diary as you go, and tell the subagents they must also keep a detailed diary as they go and commit at approopriate intervals."

**Assistant interpretation:** Four Pi cells (2 models × 2 thinking levels), each building all three apps in one session, one turn per app; a design doc (02) for the experiment; diaries and commits required of every agent.

**Inferred user intent:** Measured, repeatable evidence of where slop's docs and tools fail coding agents, to drive doc and platform fixes.

**Commit (code):** `4e65125` on `eval/slop3-032-base` (playbook published and linked); this commit (design doc 02, harness, briefs)

### What I did
- Read the vault playbook and SLOP3-027's persona harness (`box.sh`, `net.mjs`, `inbox.mjs`, `run.mjs`), and Pi's flags. Checked lunaroute's thinking-level map: both models map `low`→`low` and `high`→`high`.
- Base revision `eval/slop3-032-base` (`4e65125`): the chat branch plus the SLOP3-031 playbook published as `slop help building-an-app-playbook` (one line changed: it pointed at the SLOP3-030 ticket, which is not in the base) and linked, with `tutorial-chat-app`, from the top of `building-apps`. `go test ./pkg/doc` ok.
- Briefs (`scripts/08-briefs/`): poll, board, qa, each a user's request plus `common-interface.md` and an action table; `system.md.tmpl` (ticket, investigation-format diary, friction log, scripts, commits, the machine, stop after the same failure twice, report) and `turn.md.tmpl`.
- Launched a Claude subagent to write the hidden suite (`scripts/10-hidden/`, uncommitted until the evaluation): one Go host test per app with a subtest per rule, reference implementations, wrong variants that must fail, `run-hidden.sh`.
- Harness (`scripts/07-eval-harness/`): `box.sh` (coding box), `inbox.mjs` (model and proxy sockets only), `net.mjs` and `hosts` (from SLOP3-027), `assign.mjs` (seed 32032 → letters and orders; key in `results/`, uncommitted), `launch.mjs` (keyless Pi dir, skills copied, `.gitconfig`, forwarder, three turns in one session, 150-minute limit, status, credential scan), `env.sh` (paths only).
- Four clones: `git clone --no-local --single-branch --no-tags --branch eval/slop3-032-base`, remote removed, tag `eval-base`, branch `slop3-032-<L>`. `go mod download` on the base first.
- Sanity box on clone A: Go, docmgr (`tickets=42`), Pi 1.5.1, Playwright (Chromium rendered a page), `slop` builds, every test package compiles (which warmed the shared build cache), `curl https://github.com` fails.
- Dry run of Pi in box A: the model answered through the forwarder (`POST /gw/v1/responses 200`) and listed exactly `diary, docmgr`. Moved the dry run's session out of A's home so the real turns do not resume it.
- Design doc 02 written; launched A–D in the background.

### Why
- A standalone single-branch clone has no other branches in its object store, so the box cannot reach main's commits, the hidden suite or the key even through git.
- The rotating app order gives a cold start for each app while keeping one session per agent.

### What worked
- The SLOP3-027 forwarder needed no change: the key never enters a box.

### What didn't work
- First sanity run: `go: go.mod requires go >= 1.26.11 (running go 1.25.5; GOTOOLCHAIN=local)`. The host's `/usr/local/go` is 1.25.5 and switches itself to the 1.26.11 toolchain in the module cache, which `GOTOOLCHAIN=local` forbids. Fix: bind that toolchain at `/opt/go` and put it first on PATH.
- Building `slop` in the box printed `go: writing stat cache: open /opt/gomod/cache/download/…/v0.0.0-…info…tmp: read-only file system` (VCS stamping writes to the module cache). Harmless but misleading for an agent; fixed with `GOFLAGS=-buildvcs=false`.
- `docmgr --version` prints nothing (no such command); `docmgr status` is the check.
- `docmgr doctor` failed on the briefs (`frontmatter delimiters '---' not found`): docmgr treats `.md` under `scripts/` as docs. The briefs now have frontmatter and `launch.mjs` strips it before sending, so the agents get the brief text only.
- My check command used `F=$T/design-doc/02-*.md`; zsh does not expand a glob in an assignment (the playbook's pitfall), so `sed` got the literal pattern. The doc itself had been written by its full name.

### What I learned
- The playbook's pitfalls recur exactly (zsh globs in assignments); its harness advice (key outside the box, rotate orders, hidden suite first) carried over directly.

### What was tricky to build
- Making the box complete enough for real development (Go toolchain, module and build caches, Playwright, docmgr, skills) while still holding nothing the agent should not see.

### What warrants a second pair of eyes
- Whether the fixed interface in the briefs gives away too much design (it fixes action names and a few fields; it says nothing about rules, actors, live data, guests or `agent`).
- The shared build cache is written by four boxes at once (Go's cache is safe for that).

### What should be done in the future
- When the agents finish: fetch each clone's branch as `eval/slop3-032-<L>`, run the hidden suite, run turn 4 (self-diagnosis), extract the transcripts, analyse, and fill the results into design doc 02 and design doc 01's improvements.

### Code review instructions
- `design-doc/02-…`; `scripts/07-eval-harness/{box.sh,launch.mjs}`; `scripts/08-briefs/`.

### Technical details
- Runs: `/home/manuel/code/wesen/slop-worktrees/slop3-032-runs/<L>/` (`status.json`, `turn-N-<app>.jsonl`, `net/`, `home/`); clones: `/home/manuel/code/wesen/slop-worktrees/slop3-032-<L>/`.
- The lunaroute-only agent dir is in the session scratchpad (`agentdir-032`, mode 700); delete it when the experiment ends.

## Step 7 (coordinator): SLOP3-032 scored: the hidden suite on all four agents

The last agent, B, ended at 11:16 UTC, so every agent's committed work went
through the frozen hidden suite on a fresh clone. A, C and D pass all 83
subtests; B scores 52/83. Its third app (poll) ran until the turn timeout
and was never committed, and its two committed apps fail the same two
rules. With the evaluation done, the suite, the reference apps, the results
and the configuration key are committed.

### Prompt Context

No new user prompt; the earlier "you can check on B and C, if they're
stuck, we'll just rerun more rounds later" (step 6) still applies.

### What I did

- `git fetch <clone> slop3-032-B:refs/heads/eval/slop3-032-B`, a fresh
  `git clone --no-local --single-branch` into the scratchpad, then
  `scripts/10-hidden/run-hidden.sh -o results/hidden/B <copy>`, as for
  A, C and D. B's 13 uncommitted paths at the end are listed in
  `results/hidden/B-uncommitted-at-end.txt`; they are not scored.
- Checked that the frozen files still match `FROZEN.md` (`sha256sum -c`:
  all five OK) before committing them.
- Added `scripts/10-hidden/go.mod`. The suite's files are `package host`
  and compile only once copied into `pkg/host`; without a module boundary,
  `go list ./...` at the root listed `…/scripts/10-hidden` as a package, so
  `go test ./...` would have failed on them. With the nested module,
  `go list ./... | grep -c 10-hidden` is 0. No frozen file changed.

### Why

- Scores are on committed work only, the same rule for every agent.

### What worked

| Agent | Model | Thinking | Order | poll | board | qa | Total |
|---|---|---|---|---:|---:|---:|---:|
| A | deepseek-4.1-flash | low | poll, board, qa | 28/28 | 26/26 | 29/29 | 83/83 |
| B | glm-5.3-flash | low | board, qa, poll | 0/28 (not committed) | 25/26 | 27/29 | 52/83 |
| C | glm-5.3-flash | high | qa, poll, board | 28/28 | 26/26 | 29/29 | 83/83 |
| D | deepseek-4.1-flash | high | poll, qa, board | 28/28 | 26/26 | 29/29 | 83/83 |

Turn times (UTC): A 02:09–03:02 (53 min for three apps), D 02:09–03:10
(61 min), C 02:09–04:09 (2 h), B 02:09–11:16 (board 42 min, qa 57 min,
poll 7 h 28 min until the turn timed out).

### What didn't work

- B, both committed apps, `no direct page writes by the store owner`:
  `zz_eval_common_test.go:401: owner's page wrote cards/hev-forged-owner
  (set) directly: {"result":{"rev":14,"version":1}}` (and the same for
  `questions/` in qa). The owner's page can write the collections without
  the actor.
- B, qa, `upvote again succeeds`: `zz_eval_qa_test.go:158: upvote as Cat
  {"id":"0mx4lrog6-bu3iuz"}: want success, got conflict: you already
  upvoted this question`.
- B, poll: during its 7.5-hour turn the agent ran, among other things,
  `sleep 1800; … ./slop docs ls votes votes …` in its own shell (seen at
  10:29 UTC), then hit the timeout with 13 uncommitted paths.

### What I learned

- The suite separates only B from the rest: three of four configurations
  pass everything, so it measures the floor, not the differences among good
  builds. Time does separate them: DeepSeek built all three apps in about an
  hour at either thinking level; GLM took two hours at high thinking and did
  not finish at low.

### What was tricky to build

- Committing Go test files under `ttmp/` without breaking `go test ./...`
  and without touching the frozen bytes (the nested `go.mod`).

### What warrants a second pair of eyes

- Whether B's owner-write failure comes from the db rules it wrote
  (`app.json`) or from how it set the owner's level; the transcript
  analysis should say.

### What should be done in the future

- Turn 4 (self-diagnosis) for each agent, transcript extraction and the
  friction analysis, then the doc improvements (step 6's plan).

### Code review instructions

- `results/hidden/B/results.md`, `scripts/10-hidden/go.mod`,
  `scripts/10-hidden/FROZEN.md`.

### Technical details

- B's evaluated head: `25d55ff6`.

## Step 8 (coordinator): Turn 4, the transcript analysis, and the doc fixes

This step finishes SLOP3-032. Each agent got a fourth turn in its own session: its hidden-suite result, every failing subtest with the test's output, a request for a `file:line` diagnosis without code changes, and a closing friction summary. Then the four Pi sessions went through the docmetrics profile, the agents' friction claims were checked against the code, and the claims that held became doc changes on PR #63. Design doc 02 has the results (section 13); design doc 01 has what changed in its improvements table (section 5.2).

### Prompt Context

**User prompt (verbatim):** "k, push, finish SLOP3-032"

(Before this, the user asked for a vault report "first"; it is committed and pushed in the go-go-parc vault as `2fc0164`.)

### What I did

- `launch.mjs` gained `--extra N NAME FILE [--minutes M]`: one more turn in the same Pi session (`--session-id run`) with a given message, logged as `turn-N-NAME.jsonl`. The turn timer now sends `SIGKILL` ten seconds after `SIGTERM`.
- `scripts/09-turn4/make-turn4.py results/hidden scripts/09-turn4` wrote `turn4-{A,B,C,D}.txt` from `results.json` and `results.md`. B's lists four failures; A, C and D say that every subtest passed.
- Ran all four in parallel with a 45-minute limit: A 1 min, B 6, C 3, D 2; one diary commit each; credential scans clean. Fetched the four clones again into `eval/slop3-032-{A,B,C,D}`; saved the final reports in `results/turn4/`.
- `scripts/11-friction/run.sh <scratch dir>`: `go-minitrace convert pi`, then `doc-consumption`, `source-probes`, `api-calls`, `failure-triage` and `episodes` per agent, into `scripts/11-friction/results/`.
- Three scripts in `scripts/11-friction/` read the Pi sessions directly: `lastmsg.py` (the final report of a turn), `pi-helptopics.py` (help pages and `pkg/doc` files in first-read order) and `pi-toolgrep.py` (tool calls whose arguments match a pattern).
- Checked each recurring friction claim in the code (design doc 02, Table 13.4) and B's `file:line` claims in commit `25d55ff6`.
- In the `slop3-030` worktree: cherry-picked the playbook's publication commit (`78a354ef`, from `eval/slop3-032-base`), then committed the doc fixes as `165e0da5` and pushed `task/slop3-030-chat-app` (PR #63). `GOWORK=off go test -tags sqlite_fts5 ./pkg/doc/` passes.

### Why

- One session per agent for turn 4, so the agent diagnoses with the context it built in; a fresh session would measure something else.
- The fixes go on PR #63 because the playbook they extend was not on `main`: it existed only on the evaluation base.

### What worked

- B's diagnosis was accurate on all four failures: `apps/board/app.json:8-10`, `apps/qa/app.json:8-11`, `apps/qa/actor.js:83` are the lines, and it corrected its own false "working tree is clean" from turn 3.
- The docmetrics profile ran on the Pi sessions unchanged (6 s for all four).

### What didn't work

- `docmetrics doc-consumption` reported `embedded_help_calls` 0, 0, 0 and 1, but 20, 4, 36 and 25 tool calls (A to D) mention `slop help`, most of them running it as `go run -tags sqlite_fts5 ./cmd/slop help …`, which the verb does not recognize. Counted with `pi-toolgrep.py` instead.
- `failure-triage` did not mark D's `pkill -f keep.sh` (exit 143) as a self-kill. Not investigated.
- A first grep for `429` in D's diary counted seven hits, all inside commit hashes.

### What I learned

- Entry points differed: A started from `building-apps`, B from `capability-agent` (the brief's word "agent"), C from `slop help --all`, D from a file listing. The two who read the playbook first (C, D) and A, who read `building-apps`, passed everything; B, who read neither, failed. With four runs that is an indication, not a result.
- Transfer within a session is large: the third app cost a quarter to a third of the first's tool calls for A, C and D.

### What was tricky to build

- Agents' friction claims need the same verification as anything else. C's "the `sample` cell must be on for `@admin`" is contradicted by `Governance.Policy` (`pkg/policy/policy.go:43`) and `GroupsOf` (`pkg/sysdb/records.go:115`); B's "documented nowhere" claims were partly wrong. Section 13.5 of design doc 02 lists them.

### What warrants a second pair of eyes

- The playbook now gives a `ttmp/` path for `approve-device.sh`; improvement 5 (a login command in the repository) would replace it.
- The new sentence in `capability-agent` ("`agent` is a page capability") becomes false when SLOP3-033 lands.

### What should be done in the future

- Improvement 6 (an e2e kit) is now the largest measured cost.
- go-minitrace `doc-consumption`: recognize `go run … ./cmd/<app> help <topic>`.
- Delete `agentdir-032` from the scratchpad (done at the end of this step).

### Code review instructions

- `scripts/07-eval-harness/launch.mjs` (the `--extra` path and the `SIGKILL`), `scripts/09-turn4/make-turn4.py`, `scripts/11-friction/run.sh`.
- `git show 165e0da5` in the `slop3-030` worktree for the doc changes.

### Technical details

```bash
source scripts/07-eval-harness/env.sh
node scripts/07-eval-harness/launch.mjs B --extra 4 diagnose scripts/09-turn4/turn4-B.txt --minutes 45
scripts/11-friction/run.sh <scratch dir>
```

**Correction (same day, while writing the vault report).** The `AGENT.md` line in `165e0da5` does not reach the agents it was written for: Pi loads `AGENTS.md` and `CLAUDE.md` (design doc 02, section 5 already said so), Codex `AGENTS.md`, Claude Code `CLAUDE.md`, and the repository has none of them. Table 13.4 and doc 01 section 5.2 now say "not fixed" and "partly done". Adding an `AGENTS.md` (or a `CLAUDE.md`) is left to the repository's owner, since it changes what every agent session in this repository loads.

## Step 9 (coordinator): SLOP3-036 launched, a before-and-after rerun of SLOP3-032

The doc fixes from step 8 needed a test. This step fixed the one fix that could not have worked (the pointer lived in `AGENT.md`, which no agent framework loads), installed a `slop` binary in the box, and launched twelve sessions: two documentation arms × DeepSeek and GLM at low thinking × three app orders. The design and the measures, written before any result, are design doc 03.

### Prompt Context

**User prompt (verbatim):** "Ok, now run the improvement slop sessions after fixing AGENTS.md and install slop binary."

Asked before acting, because both were the user's decisions: what `AGENTS.md` should contain (answer: a short file with only the repository-specific part of `AGENT.md`, which keeps the generic interactive rules such as "Then STOP. Don't do anything else", which could halt a sandboxed agent), and the scale (answer: twelve sessions, all in parallel).

### What I did

- `AGENTS.md` on PR #63 (`0b2e7c5b`): the build commands, the layout and the help pointer from `AGENT.md`; `AGENT.md` unchanged.
- `eval/slop3-036-before` = `eval/slop3-032-base`; `eval/slop3-036-after` = one commit (`3a37f2b3`, neutral message) on the same base with PR #63's head tree (`git diff --quiet` against the PR head: equal). The arms differ in five files.
- Harness: `launch.mjs` takes `EXP` (clone `CLONES/EXP-L`, git identity, `@EXP@` in the system prompt) and mounts `RUNS/bin/<arm>/slop` when the key gives an arm; `box.sh` binds `SLOP_BIN` at `/opt/bin/slop` when set; `--dry` takes `DRY_MSG`.
- `scripts/12-slop3-036/`: `assign.mjs` (seed 36036), `briefs/` (SLOP3-032's briefs and turn template byte for byte; the system prompt with `@EXP@` and one line about `/opt/bin/slop`), `env.sh`, `setup.sh` (twelve clones, the arm's branch deleted from each, two binaries).
- Recreated the lunaroute-only agent dir as `agentdir-036` (scratchpad, mode 700), as step 6 did for 032.
- Checks: in boxes, the before arm has no `AGENTS.md` and the old playbook, the after arm both fixes; a throwaway Pi session quoted `AGENTS.md` in an after clone and answered `NONE` in a before clone.
- Launched A–L at about 15:21 UTC.

### Why

- A neutral after commit: PR #63's commit messages describe the SLOP3-032 failures and the hidden suite.
- The same binary line in both arms, so the installed `slop` is not a difference between them.

### What should be done in the future

- When the sessions end: fetch the clones as `eval/slop3-036-<L>`, run the hidden suite, compute the measures of design doc 03, decide on turn 4, delete `agentdir-036`.

## Step 10 (coordinator): SLOP3-036 scored: the pointer and the `self` sentence worked, the pitfalls did not

All twelve sessions ended on their own between 16:03 and 17:53 UTC. I fetched them as `eval/slop3-036-<L>`, ran the frozen hidden suite on fresh clones, and computed design doc 03's measures with `scripts/12-slop3-036/measures.py`. Results are in design doc 03, section 6.

### What I did

- `sha256sum -c FROZEN.md` (five files OK), then `run-hidden.sh -o results/slop3-036/hidden/<L> <fresh clone>`, four at a time.
- `measures.py`: per session, the turn minutes and tool calls, the Pi usage totals, the first playbook read and the first app write (assistant-message index), harness reads, device-login calls and timeouts, exit-143 results, `429`s, `intercepts pointer events`, non-`self` write rules in the final `app.json`, `use('agent')` added to any `actor.js`, friction-log bullets, help slugs in first-read order.
- Spot-checked by reading: every exit 143 (all `pkill -f` patterns found in the shell's own command line), J's three timeouts (Playwright waiting for an Approve button on a pending person's approval page), D's and G's rules (`write: "admin"` on the collections).

### What didn't work

- Two zsh modifiers again: `slop3-036-$L:refs/…` (`:r`) made every fetch fail with `couldn't find remote ref slop3-036-Aefs/heads/…`, and `eval/slop3-036-$L:apps/…` (`:a`) emptied a `git show`. Fixed with `${L}`. A safety check also refused `rm -rf $S/$L`; rewritten as `"${S:?}/${L:?}"`.
- `measures.py` first read the rules at `app.json`'s top-level `db`; these manifests keep them under `capabilities.db`, so the first table showed no non-`self` rules for D and G although they failed the owner direct-write subtests. Fixed before any number was reported.
- Two sentences of the first results draft were wrong (the after arm "built all three test layers"; J "read the second-person recipe"); corrected against the file counts and the transcript.

### What I learned

- The pointer works: 6 of 6 after-arm agents read the playbook at message 1 to 3, against 2 of 6 before.
- Reading the playbook changes the scope (help pages, 5 of 6 against 2 of 6) and the cost (GLM: 3× cache reads, 2× minutes). The correctness gain is GLM's (242 → 248 of 249); DeepSeek was correct in both arms.
- Pitfalls written in a page did not change habits: `pkill -f` self-kills went from 7 to 12, harness reads from 16 to 18, and an after-arm agent hit the second-person trap the page describes. Those need tools, not prose.

### What should be done in the future

- The tooling items of design doc 01 (5: a login command; 6: an e2e kit with a server lifecycle; 10: an exported test harness) are now the evidence-backed next step; more prose in the playbook is not.
- Turn 4 was not run; the sessions are kept.
- `agentdir-036` deleted at the end of this step.
