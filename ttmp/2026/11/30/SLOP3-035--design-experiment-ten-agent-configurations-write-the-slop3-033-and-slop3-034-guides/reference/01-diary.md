---
Title: Diary
Ticket: SLOP3-035
Status: active
Topics:
    - slop
    - agents
    - experiment
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-30T22:41:09.235204456-05:00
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

# Diary: SLOP3-035, ten configurations write the SLOP3-033 and SLOP3-034 guides

The coordinator's diary of the design experiment. The experiment's design
is design doc 01; each cell keeps its own diary in its own worktree
(`ttmp/…/SLOP3-033-<L>…/reference/` and `SLOP3-034-<L>…`).

## Step 1: Tickets, matrix, harness and launch

The user asked for two intern guides (backend `use('agent')`, and vendoring
from a folder or a store), then asked for them to be written by an agent
matrix instead, with the plan repeated back first. After confirmation (with
worktrees instead of clones, diaries for everyone, and a ticket for the
experiment), I created SLOP3-033, SLOP3-034 and SLOP3-035, wrote the briefs,
adapted SLOP3-032's harness to worktrees, found that two of the requested
GPT models do not exist for this Codex account and substituted the newest
of each family, and launched all ten cells at 03:46 UTC.

### Prompt Context

**User prompt (verbatim):** "I want use('agent') on the backend, using
geppetto / pinocchio we should already have everything. can apps / pages /
actors import from other stores' code / apps code?"

**User prompt (verbatim):** "open two tickets, one for bcakend agent, one for
vendoring from folder or store. For each Create  a detailed analysis /
design / implementation guide that is for a new intern, explaining all the
parts of the system needed to understand what it is, with prose paragraphs
and bullet point sand pseudocode and diagrams and api references and file
references. It should be very clear and technical. Store in the ticket and
the nupload to remarkable.

---

In fact, let's do our agent matrix for this, and have subagents design out
different versions of the same ticket. Use ds 4.1 flsa high, glm-5.3-flash
high, gpt-6.2 luna (in codex) low + high, gpt-6.2 terra low + high, gpt-6.2
sol low, gpt-6.2 astsra low, opus 5.5 low, fable 5.5 low.

efore you start, repeat this back to me and how you will run the agnts, so
i can confirm"

**User prompt (verbatim):** "worktrees, not separt clone.

otherwise ok, make sure they all write their diaries, and you write your
too, as well as a ticket tracking the overall design experiment"

**Assistant interpretation:** Run the design half of the vault playbook:
ten cells, same brief, own worktree each, two design documents per cell
with diaries and commits; judge blind; synthesise the final guides into
SLOP3-033 and SLOP3-034; upload those to reMarkable; track it all in
SLOP3-035 with this diary.

**Inferred user intent:** Get the best possible guide for each feature, and
learn which configurations design well on this codebase.

### What I did

- Answered the two questions from the code before the matrix request:
  actors already have `db`, `room` (`room.emit` after the commit) and
  `sample` with tools; `use('agent')` is null in actors; the page agent
  (`pkg/doors/pages/agent/agent.go`) is pinocchio's chatapp HTTP API on
  geppetto; `chatapp.Service` has an in-process API (`SubmitPrompt`,
  `SubmitPromptRequest`, `Stop`, `Running`, `WaitIdle`, `Snapshot`); the
  model layer streams (`Sampler.Run(ctx, charge, limits, req, emit,
  execute)`, and the actor's `sample` passes `emit = nil` at
  `pkg/doors/actors/sample.go:93`); code sharing between apps exists only
  through `slop vendor add` from an npm registry.
- Created the tickets with docmgr and added the vocabulary topics
  `actors`, `vendoring`, `agents`, `experiment`.
- Wrote `scripts/02-briefs/common.md.tmpl` (policy), `agent.md.tmpl`,
  `vendor.md.tmpl` (tasks: goal, motivating case, constraints, starting
  points; no API proposed) and `claude-harness-note.md.tmpl`.
- Wrote `scripts/01-harness/assign.mjs` (seed 35035; letters alternate
  the order of the two tasks) and ran it.
- Saved every ref (`results/refs-before.txt`, 39 refs) and created ten
  worktrees at `4e65125`, branches `design/slop3-035-<l>`.
- Adapted SLOP3-032's box and launcher: `box.sh` binds the worktree at its
  own path plus the shared `.git` (`GITDIR`) read-write and changes into
  the worktree; `launch-pi.mjs` takes the provider and model from the key,
  writes `common.md.tmpl` as the system prompt, and runs the two tasks with
  a 120-minute limit each. `run-codex.sh` is the kit's launch and resume
  pair for one cell.
- Probed the Codex models with a one-line request each.
- Ran a box sanity check for cell B without a model.
- Launched B and H (Pi), C, D, E, F, G and I (Codex), and A (Opus) and J
  (Fable) through the Agent tool, all at 03:46 UTC; checked that each had
  started (Pi event streams growing; each Codex log has a session id).
- Wrote design doc 01 with the rubric, fixed before any output.

### Why

- Worktrees were the user's choice; they share `.git`, so the box must bind
  it, and isolation from other branches can only be an instruction plus a
  transcript check, for every harness alike.
- The base is `4e65125`, not main, because the agent brief's motivating
  app (`apps/chat`, `slop help tutorial-chat-app`) is only there.
- The briefs propose no API. My own sketch (a `start` with a stream topic
  and an `onDone` event) would have anchored ten designs on one idea, and
  the point is to see the range.

### What worked

- The box works for a worktree: inside it, `pwd` is the worktree,
  `git branch --show-current` prints `design/slop3-035-b`, docmgr finds
  the worktree's `.ttmp.yaml` (42 tickets), go is 1.26.11, the module
  cache has pinocchio, `curl` fails (`net-closed`), and writes work.
- `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6-luna` and `gpt-6.1-terra` each
  answered `OK` to the probe.

### What didn't work

- `codex exec --skip-git-repo-check -s read-only -m gpt-6.2-luna -c
  model_reasoning_effort=low "Reply with exactly: OK"` exited 1 with
  `ERROR: The 'gpt-6.2-luna' model is not supported when using Codex with a
  ChatGPT account.`, and the same for `gpt-6.2-terra`. The models cache
  (`~/.codex/models_cache.json`) lists `gpt-6-luna` and `gpt-6.1-terra` as
  the newest of those families. I substituted them rather than stop: the
  user's intent is a low and a high cell for each of the two smaller
  families, and the substitution is named in the key, the design doc and
  every result.
- My first launcher adaptation left a header comment naming `CLONES`;
  fixed before the run.

### What I learned

- A Codex cell's sandbox can write only the workspace, its added roots and
  `/tmp`; without `GOCACHE` in `/tmp`, a design agent's `go test` probe
  would fail on the build cache. `run-codex.sh` sets it.
- `~/.codex/AGENTS.md` (294 words) is read by every Codex cell; it is a
  confound for the harness comparison and is recorded in design doc 01.

### What was tricky to build

- Codex's first turn takes the policy as `developer_instructions`, which
  must be a TOML string: the script JSON-encodes the policy text (a JSON
  string is a valid TOML basic string for this text) as the kit does.
- The Pi launcher's turn loop, status file and credential scan are
  SLOP3-032's; only the paths, the model split (`lunaroute/<model>`), the
  message source and the time limit changed, applied as exact replacements
  that assert each match once.

### What warrants a second pair of eyes

- The isolation check after the run: every transcript must be searched for
  other branches (`design/slop3-035-*`, `eval/slop3-032-*`, `main`), other
  worktrees, and `SLOP3-03[1-5]` paths.
- The Claude cells' harness line is the only text difference between
  harnesses besides the letter and the path.

### What should be done in the future

- Wait for the cells. Claude cells A and J need their second task sent
  with `SendMessage` when their first ends.
- Then the blind pack, the two judges, the error checks, the synthesis,
  the reMarkable upload and design doc 02.

### Code review instructions

- Start with `scripts/02-briefs/` (what every cell was told) and
  `scripts/01-harness/run-codex.sh` and `launch-pi.mjs` (how).
- Check the key against the matrix: `node -e 'console.log(require("./results/slop3-035-config-key.json").key)'`
  (after scoring; it is not committed before).

### Technical details

Assignment (seed 35035), order of the two tasks per letter, and launch:

| Letter | Harness | Order | Started |
|---|---|---|---|
| A | Claude | agent → vendor | 03:46 |
| B | Pi | vendor → agent | 03:46 |
| C | Codex | agent → vendor | 03:46 |
| D | Codex | vendor → agent | 03:46 |
| E | Codex | agent → vendor | 03:46 |
| F | Codex | vendor → agent | 03:46 |
| G | Codex | agent → vendor | 03:46 |
| H | Pi | vendor → agent | 03:46 |
| I | Codex | agent → vendor | 03:46 |
| J | Claude | vendor → agent | 03:46 |

The model per letter is in the key, not here, until scoring is done.
Background tasks: B `btt6d44v4`, H `bl15wmzm0`, C `bffyzlpmn`, D
`b43uy7g18`, E `byxb13hjn`, F `brlf2n58m`, G `brhks451n`, I `bqyxqj9zu`;
A and J are subagents of this session.
