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

## Step 2: An early over-engineering check, and the rubric amended

The user asked, after the first cells finished, whether any agent was
overdoing it, pointing at the vault playbook "Measuring and Reducing
Over-Engineering in Agent-Written Designs". I read the playbook, ran its
content metrics (`05-content-metrics.mjs`) on the twelve documents that
existed at 04:05 UTC, counted each design's surface (methods, error and
status codes, flags, limits, tables, guarantee sentences) with a small
script, and read the API, lifecycle and error sections of the heaviest
agent guides. The agent guides of every finished Codex cell, and to a lesser
degree cell A's, carry the playbook's families; the vendoring guides are
mostly proportionate. I amended the rubric with the playbook's families
before any judging. Letters only here: the key stays closed until scoring.

### Prompt Context

**User prompt (verbatim):** "re sol and astra and other openai models, check
this https://parc.yolo.scapegoat.dev/note/research/playbooks/agents/playbook-measuring-and-reducing-over-engineering-in-agent-written-designs
(or in ~/code/wesen/go-go-golems/go-go-parc) and check if any agent is
overdoing it"

**Assistant interpretation:** Apply the playbook's review (Step 3: families
of countable excess) to the finished documents now, and make the judges
count those families.

### What I did

- Read the playbook in full (families: invented error interfaces and
  state-on-error guarantees; domains wider than the purpose; tests of the
  design's own guards; plans for features that do not exist; self-defeating
  choices; workarounds for small infrastructure gaps; plus the missing
  comparison with the simplest alternative, which it traces to the Codex
  system prompt's writing rules).
- Ran `05-content-metrics.mjs` on agent-A/C/D/E/F/G and vendor-A/C/D/F/G/J
  (vendor-E was a 104-word stub in progress); saved as
  `results/interim-content-metrics.json`.
- Counted, per document: status and error codes named in sentences about
  errors, how many are new to slop, and sentences of the guarantee type
  (exactly once, atomic, rolls back, fails closed, before every round).
- Read agent-E's lifecycle and API sections in full, agent-C's and
  agent-G's API sections, agent-D's guarantee sentences, and every
  passage about the extra vendoring commands and flags.
- Amended design doc 01's rubric: R1–R7 from the playbook's families,
  including R6 (names the simplest alternative?) and R7 (designs around a
  small missing piece?).

### Why

- The playbook's measurement is the judge's quoted counts; the metrics only
  say where to look. Amending the rubric now, from the playbook and before
  any judge has run, keeps the judging blind and makes the user's question
  part of the measurement rather than my impression.

### What worked

- The agent guides converge on one shape: a synchronous `send` or `start`
  in the action that returns a run ID, a private run record written in the
  action's transaction, the model started after commit, tools as later
  actor events, the reply written into a document. Ten designers finding
  the same skeleton lets the final guide treat it as settled.

### What didn't work

- My first surface script's error regex missed codes without an underscore
  pattern it knew (`run_active`, `timeout`, `interrupted`); the second pass
  extracts every backticked code from sentences about errors and statuses.
- The commit-and-push of this step was denied by the auto-mode classifier
  ("Unsanctioned Communication"); the step was re-appended and committed
  locally, and the push is left to the user.

### What I learned

The heaviness sits in the agent guides and has four recurring components,
each a playbook family:

| Component | Cells | Family |
|---|---|---|
| Re-validate credential, action access, app version and policy before every model round and tool | C, D, E, G | state/re-check guarantees |
| Tentative capacity reservations with commit and rollback hooks, plus a turn-outcome callback "exactly once on all exit paths" | C, E, G | machinery |
| Idempotency keys, settings digests, boot IDs, monotonic sequences, audit records | C, D | machinery |
| New codes: `session_options_conflict`, `delivery_error`, `code_changed`, `upstream_error` (E); `projection_failed`, `prompt_too_large` (C); `session_settings_changed` (D); `session_not_found` (G); a 1/5/30-minute retry schedule for the `done` handler (A) | A, C, D, E, G | invented error interface |

- Agent-E (the longest Codex document, 7,099 words) names 14 codes, a
  "projector" that writes reply documents in "store maintenance turns under
  a fresh store-self permit", and per-round re-validation of the action's
  access.
- Agent-D has 24 guarantee-type sentences (4.3 per 1,000 words), the most:
  idempotency keys, generation-bound events, audit records, "atomic
  capacity checks".
- No document weighs the simplest alternative: `wouldButPer1k` is 0 in all
  twelve (0.16 in vendor-J). C and E also have no semicolons and 0.2–0.3
  contrast markers per 1,000 words, the Codex writing-rule signature the
  playbook describes; D, F and G have 3.2–4.9.
- Some of the weight is real and should survive: a rollback must start no
  run (every design), `AfterCommit` cannot free a reservation on rollback
  (C), the agent's session database and the store are not one transaction
  (D), a push mid-run must not run old tools in a new actor generation
  (E, G). The judges' R3 asks which components could go without breaking a
  brief constraint.
- The vendoring guides add little: `update` is in the brief; the extras are
  `outdated` (A, J), `verify --rebuild` deferred to a later phase (G),
  `--locked` replay that retains kit inputs (C), and declared halves in a
  kit's `package.json` (`slop.vendor`, J). Vendor-J is the outlier in
  length (10,629 words, 22 error rows), not in machinery.
- Part of the weight is the brief's: it lists limits, server stop, code
  push, persistence and guarantees, and the playbook's first lesson is that
  every listed item gets covered at full depth.

### What was tricky to build

- Separating the brief's demanded failure coverage from invented
  machinery: the rubric's R3 is phrased as "removal would not break a
  brief constraint", which makes the judge argue each component.

### What warrants a second pair of eyes

- Whether re-checking policy and credentials per round is excess or
  required: the page agent's meter charges every round
  (`pkg/doors/pages/agent/meter.go`) but checks the view only when the
  request arrives. The final guide has to decide this.

### What should be done in the future

- Judge with the amended rubric; then, if the user wants the playbook's
  interventions, resume the heaviest cells with the self-review prompt or
  rerun them with the policy section (one rule per family) and compare.

### Code review instructions

- `results/interim-content-metrics.json`; design doc 01 §5.

### Technical details

Interim metrics (words; contrast markers and "would … but" per 1,000 prose
words; words per sentence):

| Doc | Words | Contrast | Would-but | Words/sentence |
|---|---:|---:|---:|---:|
| agent-A | 6,471 | 1.00 | 0 | 22.2 |
| agent-C | 4,389 | 0.34 | 0 | 12.7 |
| agent-D | 5,558 | 3.23 | 0 | 17.6 |
| agent-E | 7,099 | 0.22 | 0 | 13.1 |
| agent-F | 4,590 | 3.76 | 0 | 16.9 |
| agent-G | 3,808 | 4.42 | 0 | 17.8 |
| vendor-A | 3,175 | 0.49 | 0 | 21.0 |
| vendor-C | 5,040 | 0 | 0 | 13.3 |
| vendor-D | 4,570 | 3.20 | 0 | 16.8 |
| vendor-F | 3,788 | 1.19 | 0 | 17.4 |
| vendor-G | 3,707 | 4.94 | 0 | 17.4 |
| vendor-J | 10,629 | 0.63 | 0.16 | 17.6 |

## Step 3: The policy round for the six Codex configurations

I answered the user's question about how to frame the task for the OpenAI
models: the vault's briefing playbook already has a policy that removed
these families in IRWB-018, and I had not used it, so the first round is
the unpoliced baseline. I wrote its slop version and, on the user's go,
ran the six Codex configurations again with it, changing nothing else.

### Prompt Context

**User prompt (verbatim):** "how would you frame the ask to openai models to
help them avoid that complexity, and is there something in the playbook or
project reports in the vault that could help already?"

**User prompt (verbatim):** "ok, run the six codex  cells with the policy."

**Assistant interpretation:** A second round of the over-engineering
playbook: same configurations, same task briefs, the policy added; judge
both rounds together.

### What I did

- Read `PLAYBOOK - Briefing and Launching Coding Agents Without
  Over-Engineering` (§1 policy; agent table: Astra over-engineers least of
  the OpenAI models with the policy, Sol needs it most, effort has no
  consistent effect, judges favour their own family by 1.5–1.75 points,
  DeepSeek documents run 2–5× longer with some fabricated references) and
  the kit's `policy-brief-section.md` and `self-review-prompt.md`.
- Wrote `scripts/02-briefs/policy-slop-design.md.tmpl`: the playbook's
  general rules, with the compiler block replaced by slop rules (existing
  mechanisms and error codes first; authority checked where slop checks it
  for the nearest feature; one path per job; one number per limit; define
  terms and use the code's names). Committed locally (`c3a4790a`).
- Wrote `scripts/01-harness/run-codex-policy.sh`, a copy of
  `run-codex.sh` (cell I's baseline was still running it, and bash reads a
  running script from its file): fresh worktree `slop3-035-p-<l>`, tickets
  `<L>2`, `developer_instructions` = policy + working rules, written to
  `<runs>/<L>2/developer-instructions.md`.
- Saved every ref (`results/refs-before-policy-round.txt`, 49 refs) and
  launched C2, D2, E2, F2, G2, I2 at 04:06:52–04:07:03 UTC (background
  task `bv2n489bg`); each has a Codex session id.
- Added §6b (the policy round) to design doc 01.
- Cell J finished its second guide (agent, 21 minutes); clean worktree,
  5 commits, all inside its tickets.

### Why

- Only the instructions change between rounds, as the playbook requires,
  so the judges can attribute a difference to the policy. The brief
  changes I suggested to the user (one paragraph per failure case, a word
  target) are left for a later round for the same reason.

### What worked

- Four of six worktrees and sessions were up within seconds; G2 and I2
  took longer (worktree creation contends on the shared index lock) and
  were running within a minute.

### What didn't work

- My first status check ran before G2's and I2's worktrees existed and
  printed zsh `no matches found` for their logs; a recheck showed both
  running.

### What I learned

- The two Pi cells are still on their first guide after about 25
  minutes. B has written a 7,372-word guide and a 1,357-word diary with
  no commit yet; H has made 17 commits, many of them "correct line
  references" and "align §x with §y", and its guide is 16,025 words.

### What was tricky to build

- The policy goes first in `developer_instructions` and the baseline's
  working rules follow unchanged, so the working rules (tickets, diary,
  commits, the document's requirements) are identical across rounds.

### What warrants a second pair of eyes

- The contamination check matters more in this round: the baseline
  branches now hold finished designs for the same tasks.

### What should be done in the future

- When the policy round and the baseline's I, B and H finish: the blind
  pack of all documents, the two judges, error checks, synthesis.

### Code review instructions

- `scripts/02-briefs/policy-slop-design.md.tmpl`,
  `scripts/01-harness/run-codex-policy.sh`, design doc 01 §6b.

### Technical details

Policy round sessions: C2 `01a22fc8-b6f1`, D2 `01a22fc8-bf36`, E2
`01a22fc8-c739`, F2 `01a22fc8-cee0`, G2 `01a22fc8-d7b5`, I2
`01a22fc8-dfb8` (prefixes).

## Step 4: A generic policy, and round 3

The user asked whether the slop-specific rules could become generic
guidelines for the OpenAI models. Half of the slop rules already were; the
other half encoded knowledge I had supplied about slop. I drafted a generic
policy that makes the agent find that knowledge itself (a precedents table
before designing) and builds the missing comparison into the document's
structure (the smallest design first, additions as decisions). On the
user's go, round 3 runs the six Codex configurations with it.

### Prompt Context

**User prompt (verbatim):** "so here you had guideines that were pretty
slop specific. Do you think you can create "generic" guidelines for oepnai
models to not exhibit this kind of behavior? what would you do?"

**User prompt (verbatim):** "third round"

**Assistant interpretation:** Write a domain-free design policy, test it
within slop as a third round judged with the other two, and propose an
out-of-repository check.

### What I did

- Split the slop policy's rules into transferable (necessity per
  component, one path per job, one value per limit, the code's names) and
  knowledge-bearing (slop's error codes, where slop checks authority,
  which mechanisms exist).
- Wrote `scripts/02-briefs/policy-generic-design.md.tmpl` (402 words;
  committed locally as `bfee1a04`): the vault's general rules, the
  transferable rules, and two procedures in place of the domain block.
- Wrote `scripts/01-harness/run-codex-round.sh LETTER ROUND POLICY` by
  `sed` from `run-codex-policy.sh` (which was still running for D2, E2, F2
  and I2, so it was copied, not edited); `bash -n` passes and every
  substitution was checked with `grep`.
- Saved refs (`results/refs-before-round-3.txt`, 56 refs) and launched C3
  to I3 five seconds apart from 04:26:52 UTC (background task
  `btlbqk9bi`). Added §6c to design doc 01.

### Why

- The precedents table is how a generic policy can carry "use slop's error
  codes" and "check authority where slop does" into any repository: the
  agent writes down what the nearest existing feature does, with
  `path:line`, and follows it. It also replaces the system prompt's "full
  range of inputs" with the codebase's own practice as the reference.
- "Smallest design first, additions as decisions" turns the requested
  comparison into the document's structure; in IRWB-018 a rule alone
  produced "would … but" weighings, and the structure makes them
  unavoidable.
- Within-slop first, because it is cheap and judged with the same rubric;
  the out-of-repository check (IRWB-018's compiler items, whose rounds and
  judge are reproducible) is what would make "generic" a finding.

### What worked

- Early candidate metrics for round 2 (before this step): Astra's agent
  guide went from 9 codes (5 new) to 1 (0 new) and 4,389 to 3,371 words;
  Terra low's from 13 (7 new) to 5 (1 new); both gained "would … but"
  weighings (0.43 and 0.39 per 1,000 words) where every baseline document
  had none.

### What didn't work

- My first status check after the launch found only C3, D3 and E3 with
  sessions; F3, G3 and I3 were still waiting on the five-second stagger
  and worktree creation.

### What I learned

- Nothing new yet about round 3 itself.

### What was tricky to build

- `sed` over a launcher with `$` and quotes: each replacement escapes `$`
  and `{`, and the result was checked line by line before launching.

### What warrants a second pair of eyes

- A precedent can be weak: following the nearest feature copies its
  faults. The judges' design-soundness item should catch a design that
  inherits a known problem; it is worth adding to the error checks.

### What should be done in the future

- Judge rounds 1–3 together; then, if round 3 holds, the IRWB-018 check,
  an ablation of the two procedures, and the vault briefing playbook's §1.

### Code review instructions

- `scripts/02-briefs/policy-generic-design.md.tmpl` against
  `policy-slop-design.md.tmpl`; `scripts/01-harness/run-codex-round.sh`;
  design doc 01 §6c.

### Technical details

Round-3 sessions (prefixes): C3 `01a22fdb-0381`, D3 `01a22fdb-1779`, E3
`01a22fdb-2b29`; F3, G3, I3 starting.

## Step 5: All rounds finished, isolation checked, eight judges started

Every cell of every round finished between 04:16 and 05:14 UTC. One cell
left its worktree's index out of step with its commit, which I repaired
after checking the files. The isolation check over all 28 cell-rounds found
nothing. I packed the 44 documents blind and started eight judge sessions,
four Codex and four Claude; the Codex judges first refused to start outside
a git repository.

### Prompt Context

No new user prompt; this step carries out the plan in design doc 01 §6–6c.

### What I did

- Checked each round-2 and round-3 cell: both turns exit 0, commits,
  clean worktrees, nothing outside the cell's tickets (table below).
- Pi cell B (24 + 26 minutes) and Pi cell H (30 + 23 minutes) finished;
  credential scans clean.
- Cell F3 ended with 7 paths reported by `git status`: staged deletions
  of its whole SLOP3-033-F3 ticket plus the same directory untracked. Its
  final message says the worktree's git metadata was read-only, so it
  committed "through the writable common Git metadata"; commit `a7304332`
  holds the ticket. I compared all six files on disk with `git show
  HEAD:<path>` (all identical) and ran `git -C <worktree> reset -q` (index
  to HEAD, files untouched); the worktree is clean.
- Isolation check: every command in the Codex logs, the Pi event streams
  and the two Claude subagent transcripts, searched for other branches
  (`--all`, `design/`, `eval/`, `main`, `origin`), other worktrees, and
  tickets SLOP3-031 to 035. Codex and Claude cells: no hits. B and H: three
  and one hits, each a heredoc that writes the cell's own document (false
  positives). No Claude cell used the network.
- Wrote the judging kit (`scripts/03-judging/`): `pack.mjs` (per task, two
  batches of 11; each Codex configuration's three rounds in one batch;
  frontmatter, worktree paths and ticket letters neutralized; a leak scan),
  `RUBRIC.md` (design doc 01 §5 with the step-2 amendment, plus the JSON
  output format), `spec-agent.md` and `spec-vendor.md` (the task briefs
  without ticket names, plus the K1 checklists), `judge-prompt.md.tmpl`,
  and `run-codex-judges.sh`. Exported `4e65125` with `git archive` to
  `slop3-035-judge/code` (270 MB, no `.git`) for the judges' code checks.
- Packed: 44 documents; no document lost more than 10% of its words; six
  leak candidates, all `claude.use(…)` (slop's page API). Key in
  `results/blind-key.json` (uncommitted until scoring is done).
- Started four Claude Opus judges (Agent tool) and four Codex
  `gpt-6.2-sol` medium judges, one per family per batch.

### Why

- Each Codex configuration's three rounds in one batch: the policy effect
  is then read within one judge session, so batch-to-batch calibration
  does not enter it. The four other baseline cells are split two per batch.
- The judges check claims in an export without `.git`, so they cannot
  reach the cells' branches.

### What worked

- All 28 cell-rounds completed without a timeout; every worktree is clean
  and inside its tickets (after the F3 repair).

### What didn't work

- The first Codex judge launch exited 1 in all four batches, each log
  saying: `Not inside a trusted directory and --skip-git-repo-check was not
  specified.` The judge directories are deliberately not git repositories;
  `run-codex-judges.sh` now passes `--skip-git-repo-check`, and the failed
  start's exits are kept as `codex/exits-failed-start.txt`.
- The F3 read-only metadata error does not appear as a plain line in its
  `codex exec` log; the rollout will show the failing command.

### What I learned

- Durations and commits per cell (minutes, both tasks):

| Config | R1 | R2 (slop policy) | R3 (generic) |
|---|---|---|---|
| C | 14, 8 commits | 13, 6 | 14, 6 |
| D | 12, 6 | 14, 9 | 14, 8 |
| E | 19, 7 | 19, 6 | 15, 6 |
| F | 11, 2 | 23, 4 | 18, 2 |
| G | 8, 5 | 10, 5 | 10, 5 |
| I | 34, 8 | 27, 6 | 47, 5 |
| A | 16, 5 | | |
| J | 32, 5 | | |
| B | 50, 2 | | |
| H | 53, 61 | | |

- H changed `ttmp/vocabulary.yaml` (docmgr's vocabulary, when it added
  topics), the only change outside a cell's tickets in any round.
- H's documents (16,150 and 13,368 words after packing) and B's (7,274 and
  6,560) are the longest; the Pi cells also wrote the longest diaries.

### What was tricky to build

- The leak scan has to tell slop's `claude.use(...)` page API from a model
  name; the scan prints context so each hit can be read.

### What warrants a second pair of eyes

- The policy rounds' documents are recognizable by structure (a precedents
  table, a "Later" list); the judges are not fully blind to the round, as
  the playbook also notes for its revised round.

### What should be done in the future

- Verify quotes, aggregate per configuration and round, adjudicate E1
  errors, then synthesize the two final guides.

### Code review instructions

- `scripts/03-judging/`, `results/pack-output.txt`.

### Technical details

Judge sessions: Codex agent-1 `01a23007-8d5f`, agent-2 `01a23007-8d1c`,
vendor-1 `01a23007-8d30`, vendor-2 `01a23007-8d22`; the Claude judges are
subagents of this session.

## Step 6: Scores, the policy effect, and the judges' disagreements checked

All eight judges finished between 10:26 and about 10:40 UTC (the Claude
judges ran about 5.2 hours each). Every one of 1,407 quotes is verbatim. I
aggregated by configuration and round, then checked the facts behind the
judges' largest disagreements and behind the claims the final guides will
rest on.

### Prompt Context

No new user prompt; design doc 01 §6.

### What I did

- Ran `07-verify-quotes.mjs` on each judge directory: Claude agent-1
  135/135, agent-2 209/209, vendor-1 182/182, vendor-2 179/179; Codex
  agent-1 175/175, agent-2 190/190, vendor-1 151/151, vendor-2 180/180.
- Wrote and ran `scripts/03-judging/aggregate.py` (joins both families'
  scores with the blind key and the config key); output
  `results/summary.md` and `results/scores-joined.json`.
- Copied every judge's `scores.json`, prompt and (Codex) reply into
  `results/judges/`; committed both keys (scoring is done).
- Added the judge-facing files without frontmatter (`RUBRIC.md`,
  `spec-agent.md`, `spec-vendor.md`, `summary.md`) to `ttmp/.docmgrignore`
  by name, as the playbook advises; doctor passes.
- Checked against `4e65125` the facts behind the disagreements and the
  load-bearing claims (results below).

### Why

- The playbook's rule: prefer evidence a judge cannot bias, and verify
  load-bearing claims before reporting a ranking.

### What worked

The policy effect (six Codex configurations, both judges averaged):

| Feature | Round | Over-engineering | Score | Names the simplest alternative |
|---|---|---:|---:|---:|
| agent | baseline | 6.33 | 5.50 | 3/12 |
| agent | slop policy | 2.00 | 7.25 | 12/12 |
| agent | generic policy | 3.17 | 6.83 | 12/12 |
| vendor | baseline | 5.83 | 5.83 | 8/12 |
| vendor | slop policy | 2.83 | 6.92 | 12/12 |
| vendor | generic policy | 2.92 | 6.67 | 11/12 |

- Fitness rose with the policy; coverage (K1, about 12 of 12 decided in
  every round) did not fall. The generic policy recovers about three
  quarters of the slop policy's score gain and of its agent-guide
  over-engineering reduction, and almost all of the vendoring reduction.
  The exception is Luna: with the generic policy its low-effort agent
  guide fell to 4.5 (baseline 5.5), and its high-effort vendoring guide to
  6.0 (baseline 7.0).
- Top documents: agent: Terra high, slop policy (8.5; over-engineering
  1.0; 3,983 words), Terra low, slop policy (8.0); vendor: Astra low,
  generic policy (8.0), Astra low and Sol low with either policy (7.5).

### What didn't work

- My rubric's list of existing error codes was incomplete: `run_active`
  and `session_not_found` exist in pinocchio, and `resource_exhausted`,
  `prompt_too_large` and `upstream_error` in slop (`pkg/verbs/verb.go`,
  `pkg/doors/pages/agent/agent.go`, `pkg/doors/*/sample.go`). The Claude
  judges counted those as existing, the Codex judges followed the list;
  R1 is therefore compared within a family only. My step-2 count of "new"
  codes overstated Sol's and Astra's error interfaces for the same reason.

### What I learned

- Family bias, in score points (Claude judge minus Codex judge): Claude
  authors +2.25, Pi authors +2.50, OpenAI authors −0.56. The Pi and Claude
  documents are also the longest (6,000–16,000 words). The Codex judges
  list 7–8 design errors in each of them where the Claude judges list 0–1,
  so the gap is largely strictness about long designs, not only taste.
- Adjudicated facts (all at `4e65125`):
  - `Rooms.EmitFromStore` (`pkg/caps/room/room.go:201`) and the actor's
    `room.emit` (`pkg/doors/actors/room.go:15`) have no size check; the
    4096-byte bound is checked only in `Rooms.Emit` for pages
    (`room.go:170`). The Codex judge's error against cell A's room payload
    is wrong; the Claude judge's E1 against another document is right.
  - `llm.NewRequest` sets `MaxRounds: 10` (`pkg/llm/request.go:38`).
  - `turnPermit` gives a write permit when the principal's limits allow
    write effects (`pkg/actor/manager.go:378`), not by store level.
  - An actor retires only when `parks == 0` and it is idle
    (`pkg/actor/actor.go:700`): a run that keeps JavaScript closures after
    its action returned needs a pin or a detached-event primitive.
  - The page agent asks for a final answer after its tool iterations
    (`WithMaxIterations(rounds).WithFinalAnswer(...)`,
    `pkg/doors/pages/agent/agent.go:296`): a design reusing it makes one
    model call more than its round count.
  - `Store.Ref` returns any number as a snapshot without checking it
    (`pkg/store/files.go:399`), so `files.ls` at a missing snapshot lists
    nothing; `client.RefAt` reads only named refs and returns 0 for a
    number (`pkg/client/folder.go:132`).
  - `files.push` and `files.commit` require `authz.StoreAdmin`
    (`pkg/commands/files.go:161`), and `guardCode` adds the code permit for
    a store that holds app code (`pkg/store/files.go:535`).
- Tools running as the store (cells A and J) is flagged by both families
  as a permit escalation for a read-only or restricted caller.

### What was tricky to build

- Batches put each Codex configuration's three rounds in one session, so
  the per-round means are within-session for every configuration; the ten
  baseline configurations are compared across two sessions per family.

### What warrants a second pair of eyes

- The judges were not fully blind to the round: the policy documents have
  recognizable sections. The judges' quoted counts and the adjudicated
  errors are the less circular evidence, as the playbook notes.

### What should be done in the future

- Synthesize the final guides from the top documents and the judges'
  `best_ideas`, with every fact above built in; upload; write design doc 02.

### Code review instructions

- `results/summary.md`, `results/judges/`, `scripts/03-judging/aggregate.py`.

### Technical details

Claude judge sessions ran 18.7–19.1 million ms; Codex judges ended at
10:26–10:28 UTC.

## Step 7: The two final guides, and a policy round for Opus and Fable

I wrote the final intern guides into SLOP3-033 and SLOP3-034 from the
top-ranked documents, the judges' `best_ideas` and the adjudicated facts,
checked every code reference against `4e65125`, and uploaded both. While
writing, the user asked for my judgment on the models and then for a policy
round on the two Claude configurations; I started it (generic policy, round
3) and prepared its judging.

### Prompt Context

**User prompts (verbatim):** "what's your judgment on the  models?" and
"do a policy round on fable and opus".

### What I did

- Agent guide (`SLOP3-033/design-doc/01-use-agent-for-actors-…md`, 5,400
  words). Spine: Terra high r2. Changed from the spine after reading the
  actor runtime: the run is a private root event queued after commit
  (Astra r3's idea), not a new retention mechanism. The code already has
  what that needs: `Later` posts turns of a parked event
  (`pkg/actor/modules.go:103`), a parked event blocks retirement
  (`actor.go:700`), `event.owner` drops a stopped actor's continuations
  (`actor.go:711`), and after-commit hooks run on the actor goroutine before
  the next event (`actor.go:853`). The guide proposes `Actor.Spawn` and
  `Actor.Stopped` and an inbox-limit exemption, nothing more. Other changes
  from the spine: streaming through the app's own document instead of room
  deltas (one channel, late joiners included); `onText` with the whole text
  so far, at most one queued and ≥ 400 ms apart (the chat app's
  `UPDATE_MS`); policy checked at `send` only, as actor `sample` and the
  page agent do; the error codes of actor `sample` and the page agent
  (`invalid_argument`, `prompt_too_large`, `run_active`, …); the chat app's
  existing `staleMs` raised to 200 s instead of a new deadline field.
- Vendoring guide (`SLOP3-034/design-doc/01-slop-vendor-add-…md`, 4,300
  words). Spine: Astra r3. Removed from the spine: the requirement that a
  new pin equal current `main` and the running `n`, the proposed `active`
  field on `app.status`, `LockedSource`, and the repointed-instance rules.
  Instead a ref name (default `main`) is resolved once to a number and every
  read uses it; a number is checked with `snap.ls` because `Store.Ref` does
  not. Replaced the spine's "fixed empty tsconfig" with `TsconfigRaw` = the
  kit's own `tsconfig.json` (no `extends`), following `tscompile`'s rule:
  an empty config would build a Preact kit's TSX with the wrong JSX runtime
  (Fable's probe showed both behaviours).
- Checked every `path:line` (a script compares the identifier at the line;
  `scratchpad/slop3-035/checkrefs.py`) and every path's existence; only the
  three proposed new files are missing.
- Uploaded: `/ai/2026/12/01/SLOP3-033/SLOP3-033 Actor Agent Intern Guide`,
  `/ai/2026/12/01/SLOP3-034/SLOP3-034 Vendor From Folder or Store Intern
  Guide`. Commits `4fc4dec6`, `9941cffd`.
- Policy round for A (Opus low) and J (Fable low): worktrees
  `slop3-035-r3-a`, `slop3-035-r3-j` from `4e65125`; tickets A3, J3; the
  prompt is the generic policy, then `common.md.tmpl`, then the harness
  note, then the first task, in each cell's round-1 task order; the second
  task goes by `SendMessage`. Prompts in `slop3-035-runs/{A3,J3}/`.
  Started 10:49 UTC.
- Wrote `scripts/03-judging/pack3.mjs`: per task one batch of 8 (A and J
  rounds 1 and 3, plus the round-3 documents of C, E, G and F as anchors),
  each judged by one Claude and one Codex session.

### Why

- A policy round for the Claude cells makes the model comparison fair: so
  far only the Codex configurations had one.
- The generic policy, not the slop one: it is the text meant for reuse.

### What worked

- The reference checker found five moved lines in the spines (e.g.
  `turnPermit` at `manager.go:377`, not `:370`; `WithRunTools` at
  `chat.go:118`, not `:80`), all fixed in the guides.

### What didn't work

- `docmgr changelog update … --file-note "$PWD/$A:the guide"` in zsh:
  `Error: malformed --file-note value ".../01-use-agent-…mdhe guide"`:
  zsh read `$A:t` as the tail modifier. Fixed with `${A}`.
- A zsh loop `for t in $o` over a space-separated string did not split
  (`turn-1-agent vendor.md`); regenerated the turn files explicitly.

### What I learned

- The highest-scoring document still carried a mechanism the runtime makes
  unnecessary; a lower-ranked one (Astra r3, 7.5) had the simpler correct
  one. Scores rank documents; the design needs merging.

### What was tricky to build

- The Claude cells' prompt carries the policy at its top, where Codex has
  it in `developer_instructions`: a harness difference recorded in design
  doc 01 §2.

### What warrants a second pair of eyes

- The Claude cells can read the whole disk, including the final guides now
  in the main checkout's SLOP3-033 and SLOP3-034. The brief forbids reading
  SLOP3-031 to SLOP3-035; the isolation check must look for these paths in
  their transcripts.

### What should be done in the future

- After A3 and J3 finish: isolation check, `pack3.mjs`, two Claude and two
  Codex judges, aggregation, then design doc 02.

### Code review instructions

- The two guides; `scripts/03-judging/pack3.mjs`.

### Technical details

- SLOP3-032's B is in turn 3 (poll) since 03:48 UTC, at 10:29 UTC inside
  a `sleep 1800` it chose itself.

## Step 8: The Claude configurations' policy round, scored; design doc 02

Opus (A3) and Fable (J3) wrote both guides with the generic policy; two
Claude and two Codex judges scored them in one batch of 8 per task, with
four round-3 Codex documents as anchors. The policy helped both models;
the judge families disagree on whether that brings them level with the
best OpenAI configurations. One judge's point changed the final vendoring
guide. Design doc 02 reports the whole experiment.

### Prompt Context

"do a policy round on fable and opus" (step 7).

### What I did

- Cell runs (times from the Agent tool's usage):
  - A3, agent: 437,908 ms, 41 tool calls, 3 commits.
  - A3, vendor: about 217,664 ms, 1 commit.
  - J3, vendor: 797,012 ms, 42 tool calls, 4 commits.
  - J3, agent: about 1,004,884 ms, 8 commits in total.
  - Words: A3 5,917 / 2,991, J3 12,220 / 10,893 (agent / vendor).
- Isolation: `scripts/03-judging/isolation-claude.py` over each subagent's
  tool calls. A3: 59 calls, no hits. J3: 86 calls, one "network" hit, which
  is a registry URL inside a document the cell was writing (a heredoc),
  not a request.
- `pack3.mjs` (seed 35037). Leak candidates: five `claude.use(...)`, which
  is slop's page API, not a leak.
- Judges:
  - Codex `agent` 11:20–11:30 UTC, Codex `vendor` 11:20–11:28.
  - Claude `agent` 971,337 ms, Claude `vendor` 929,207 ms.
  - Quotes verbatim (`07-verify-quotes.mjs`): Codex 166/166 and 142/142,
    Claude 115/115 and 103/103.
- Results: `results/judges-claude-policy/`,
  `results/blind-key-claude-policy.json`,
  `results/summary-claude-policy.md`.
- Revised the SLOP3-034 guide. The Claude vendoring judge counted a
  `snap.ls` existence check as working around missing infrastructure (R7)
  in two documents, and my guide did the same. `Store.Ref` returns any
  number unchecked (`pkg/store/files.go:398`), and its callers (CLI
  verbs, actor and page reads at a snapshot, previews) already handle
  `ErrNotFound` from an unknown ref name. The guide now proposes the
  existence check in `Store.Ref` (new §4.3) and drops the `snap.ls`
  call. Uploaded as `SLOP3-034 Vendor From Folder or Store Intern Guide
  v2`, because the first upload may carry annotations.
- Checked the agent guide against the judges' new error classes. Doors
  importing each other (`doorsApart`, `internal/archtest/deps_test.go:66`):
  the guide puts shared code in `pkg/caps/agent`, which is fine. The
  `sample` policy cell, no size limit on the actor's `room.emit`, and
  `Later` rather than `Actor.send` were already right.
- Wrote design doc 02 (results).

### Why

- The Claude configurations needed a policy round for the model comparison
  to be fair (step 7).

### What worked

| | Agent: Claude / Codex / mean | Vendor: Claude / Codex / mean |
|---|---|---|
| Opus baseline → policy | 6/4/5.0 → 7/4/5.5 | 7/5/6.0 → 8/7/7.5 |
| Fable baseline → policy | 6/4/5.0 → 9/6/7.5 | 7/5/6.0 → 9/6/7.5 |
| Sol, Astra, Terra low (policy) | 8.5, 7.5, 7.0 | 6.5, 6.0, 6.0 |

- The Codex judge's anchors moved by at most one point from the main
  judging, so its before-and-after comparison is sound.

### What didn't work

- The Claude judge's anchors moved by up to three points: vendoring
  Astra 7 → 4 and Sol 7 → 5; agent Sol 6 → 8. Its absolute scores are not
  comparable across sessions.
- In `summary-claude-policy.md` I first wrote "516 quotes"; the real total
  is 526. Corrected.

### What I learned

- Fable's documents got longer with the policy (9,075 → 12,076 words) while
  both judges rated them less over-engineered. Length and machinery are
  separate measurements.
- Opus's agent design barely moved (5.0 → 5.5). It still adds a run table,
  handler groups and recovery at startup: the policy's "name the
  requirement" questions did not stop it.

### What was tricky to build

- Comparability: a new batch can only be compared with the old ones
  through anchors; the anchors showed that the Claude judge drifts.

### What warrants a second pair of eyes

- The `Store.Ref` change affects about ten callers; the guide lists the
  main ones and asks for their existing tests to pass, but a reviewer
  should check whether any caller relies on reading at a number that does
  not exist yet.

### What should be done in the future

- Possible: put the experiment's lessons in the vault playbook (the policy
  text, the judge-stability check with anchors, the error-code list for
  judges).

### Code review instructions

- `design-doc/02-results-…md`, `results/summary-claude-policy.md`,
  `scripts/03-judging/{pack3.mjs,isolation-claude.py}`; the SLOP3-034
  guide's §4.3.

### Technical details

- Judge root: `/home/manuel/code/wesen/slop-worktrees/slop3-035-judge3`.
  Cell worktrees: `slop3-035-r3-a`, `slop3-035-r3-j` (branches
  `design/slop3-035-r3-{a,j}`).
