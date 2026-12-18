---
Title: Diary
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/host/harness_test.go
      Note: Harness used for the W5 overlay verification
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:37:08.6283001-05:00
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

## Step 1: The ticket, shared evidence, and eight fresh reviewers

I created the ticket and gathered shared evidence: a dead-code report, the lint state, and the revision. I then started eight reviewers in parallel, one per area of the system, each with its own review file and diary and no knowledge of this conversation. A fresh reader per area is the point of the exercise: the owner asked for a review "as a fresh reviewer".

### Prompt Context

**User prompt (verbatim):** "merged, rebase. Now is the time to do a big review pass. Imagine you are a fresh reviewer, and assess: confusing parts, complexity, things that can be removed, tings that are wrong, things that can be refactored, deprecated legacy wrappers (assume we have no backwards compatibility obligations). Also, we want to write not just a nice README, but provide a nice developer guie explaining how the system works, what they need to know about capabilities and what is offered to build an application on top of slop computer, etc... We might laready have some good documentation, butlike, imagine you are new, and think about what you would like to see. Create a new docmgr ticket, and Create  a detailed analysis / design / implementation review that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable."
**Assistant interpretation:** Fast-forward main. Review the whole codebase for confusion, complexity, dead and legacy code, bugs and refactors. Design the developer guide and the README. Write one intern-facing document that explains the system and carries the review. Upload it to reMarkable.
**Inferred user intent:** A cleanup roadmap that can be executed without compatibility constraints, and documentation that lets a newcomer build on slop without reading its source.

### What I did

- `git pull --ff-only` on main: `d16fc496` (the merge of PR #65).
- `docmgr ticket create-ticket --ticket SLOP3-040`; a design doc, this diary, and 16 reviewer files (`reference/02`–`09` reviews, `10`–`17` diaries), created one after another so that docmgr's numbering could not collide.
- Shared evidence in `sources/`:
  - `revision.txt`;
  - `deadcode.txt`: `deadcode ./...`, 26 lines, almost all test helpers, plus `jseval.Serve`;
  - `deadcode-with-tests.txt`: 1 line, `accesstest.Anonymous`;
  - `golangci-lint.txt`: errcheck 13, exhaustive 11, ineffassign 2, nonamedreturns 16, predeclared 4, staticcheck 3;
  - `staticcheck` could not run: it was built with Go 1.25 and the module needs 1.26.
- The size of the system: about 55,000 lines of non-test Go in 32 packages (the largest are `pkg/doors` with 9,100, `pkg/commands` with 6,100 and `pkg/actor` with 6,000); 88 test files in `pkg/host`; 5,700 lines of frontend source in `web/`; about 96,000 lines of JS/HTML in `apps/`, much of it vendored; 12,000 lines of help pages.
- `sources/reviewer-brief.md`: the shared brief. It covers:
  - what slop is;
  - the three parts of a review: how the area works, findings with a category, severity, effort and evidence, and what a newcomer needs;
  - the review file's format;
  - the mandatory diary format;
  - the rules: change nothing except your two files, isolate the CLI's configuration, print no secrets.
- Eight background agents:
  - storage (`store`, `kernel`, `sysdb`, `registry`, `blobs`, `ids`, `apps`);
  - access (`access`, `authz`, `identity`, `policy`, `billing`, `llm`, `caps`);
  - actors (`actor`, `doors/actors`, `jseval`, `jsrt`, `tscompile`, `npmvendor`);
  - pages (`doors/pages`, `rt`);
  - doors (`api`, `auth`, `mcp`, `billing`, `office`, `web`, `host`, `config`, `httpx`, `serve.go`);
  - CLI (`cmd/slop`, `commands`, `verbs`, `client`, `cliconfig`, `appverbs`);
  - frontend and apps (`web/*`, `pages/assets`, `apps/`);
  - docs and the newcomer's first day (README, AGENTS.md, `doc/`, `pkg/doc`, with a hands-on attempt at the first-app tutorial).

### Why

- One reviewer for the whole repository would either skim or run out of context. Per-area reviewers each read their area fully, and I synthesize.
- The shared brief keeps the eight reviews in one format, so that the synthesis can merge their findings tables.

### What worked

- `deadcode` with and without test roots separates code that only tests use (test helpers, the Stripe fake) from code that nothing uses (`jseval.Serve`).

### What didn't work

- `staticcheck`: "module requires at least go1.26.11, but Staticcheck was built with go1.25.3". golangci-lint (which bundles staticcheck checks) ran instead.

### What I learned

- CI runs only `.github/workflows/publish-image.yaml`; lint is not enforced, which explains 49 standing lint findings. Two of the `nonamedreturns` findings are mine, from PR #65: `react` and one other in `pkg/actor/manager.go`.
- The README already contradicts the code. It names packages `server` and `system`, which do not exist, and says `apps/` holds "the Workshop", which v3 removed.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- The split of areas: `pkg/doors/actors` went to the actors reviewer rather than the doors reviewer, because actor modules are the actor's API.

### What should be done in the future

- Read the eight reviews when they land, verify their high-severity findings myself, and write the synthesis.

### Code review instructions

- `sources/reviewer-brief.md`; the eight prompts are in this session.

### Technical details

- Reviewer files: `reference/02`–`09` (reviews), `reference/10`–`17` (diaries).

## Step 2: Eight reviews landed; I verified the high-severity findings

All eight reviewers finished within about 22 minutes of each other, with 145 findings in total. As each review arrived I read it in full and checked its most serious claims against the code myself before they went into the synthesis. One finding was by reading only (a deleted store's mount serves a store a member re-creates under the same id), so I settled it with a harness test of my own.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Collect the reviews and make sure the findings the synthesis leads with are true.
**Inferred user intent:** A review whose top items can be acted on without re-checking them.

### What I did

- Read the eight reviews (`reference/02`–`09`). Findings per area:

  | Area | Findings | high | Verified by running |
  | --- | --- | --- | --- |
  | storage | 20 | 0 | 7 |
  | access | 17 | 1 | 4 |
  | actors | 22 | 0 | 13 |
  | pages | 13 | 2 | 6 |
  | doors | 16 | 0 | most |
  | CLI | 23 | 0 | most |
  | frontend | 16 | 0 | 2 |
  | docs | 18 | 2 | the tutorial, run end to end |

- My own checks:
  - **`Error.Status`** (`pkg/verbs/verb.go:218-241`): no case for `actor_error`, `app_error`, `confirmation_required`, `failed_precondition` or `already_exists`. 36 places in `pkg` produce those codes. No frontend branches on a 500.
  - **Device login** (`pkg/identity/device.go:66-127`): `secret_plain` is written at approval. `PollDevice` checks `expires_at` only while the row is undecided, and nothing deletes rows. Confirmed. Collecting needs the CLI's device secret, so the exposure is a copy of `system.db` (backups), not a remote attacker. The doors reviewer found the same independently and reproduced it on a server.
  - **`/_s/` on sandbox origins** (`pkg/doors/pages/sandbox.go:123-125`, `storebytes.go:104-109`): the sandbox CSP and attachment apply only `if s.trustedHost(r.Host) || b.f.Zone == "assets"`. Confirmed.
  - **Actor responses on live mounts** (`pkg/doors/pages/actors.go:287-313`): without an API policy every header is copied, `Set-Cookie` included, and `html` stays false. Confirmed.
  - **W5, a deleted store's mount:** an overlay test, `TestReviewDeletedStoreMount` (`/tmp/claude-1000/slop3040-w5.*/zz_w5_test.go`, run with `go test -overlay`; nothing written to the tree):
    - the admin creates `blog`, pushes `index.html`, grants `@guest view` and mounts it on the static host at `/blog`;
    - `store.rm blog`;
    - the mount is still listed;
    - member bob creates `blog`, pushes his own `index.html`, and grants `@guest view`;
    - result: `GET /blog/` → `200 "<p>bob's page</p>"`.
    The first two attempts failed on setup: a store with nothing pushed cannot be mounted, and plain content can be mounted only on a static host.

### Why

- The synthesis leads with security findings, so each of them is checked twice: by its reviewer and by me.

### What worked

- The reviewers' overlay pattern, `go test -overlay` with a JSON map from a path in the package to a file outside the tree, made it possible to run harness tests against the real code without touching the working tree while eight agents shared it.

### What didn't work

- My first W5 attempt: `mount.set … 400 invalid_argument: blog has nothing pushed yet`. The second: `blog is plain content (its app.json declares no capabilities and no actor): mount it on a static host`. The third, on the static host, ran.

### What I learned

- Three reviewers found the same things independently: the inert consent flow (frontend 5, pages 4), `slop.permissions` as a v2 leftover (frontend 6, pages 7), and the device login (access 1, doors 1). Agreement between fresh readers is decent evidence that a finding is real and visible.
- Actors finding 3 (one throwing reactor stalls all reactors of a store) concerns `react`, which I changed in PR #65 (the budget loop). The behaviour predates my change, which keeps one turn for all reactors; the review measured it after it.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- The severities. Reviewers rated by their own area. The synthesis re-ranks them across areas (Part II), and that ranking is my judgment.

### What should be done in the future

- Write the document: Part I from the reviews' "how it works" chapters and my reading; Part II consolidated; Part III from the docs review's outline plus the other reviews' "what a newcomer needs" lists.

### Code review instructions

- The overlay test above; the eight reviews.

### Technical details

- Reviewer token use ranged from 287k to 401k each, with 113–170 tool calls and 16–22 minutes per reviewer.

## Step 3: The synthesis, a second pass, and the ticket's bookkeeping

I wrote the intern-facing document in three parts. Part I explains the system, building on the reviews' "How it works" chapters and my own reading. Part II ranks the 145 findings across areas. Part III proposes the README and the developer guide. Then I reread the draft as a newcomer and checked every code citation it makes against the tree.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** One document an intern can learn the system from, with a review and a documentation plan on top; stored in the ticket and uploaded.
**Inferred user intent:** Onboarding material and a work list in one place, trustworthy enough to act on.

### What I did

- Wrote `design-doc/01-…` (about 12,900 words, 25 sections):
  - Part I (1–11): the chat example in nine steps; hosts and parts; vocabulary; data and the turn; access; verbs; pages; actors; the CLI; frontends and apps; tests.
  - Part II (12–20):
    - security S1–S9, bugs B1–B22, performance P1–P8;
    - deletions D1–D5, restructuring and naming;
    - a documentation-drift table;
    - a six-phase plan and ten owner decisions.
  - Part III (21–25): newcomer needs, a README draft, the guide outline (Part 0, Track A, Track B) with two recipes, doc tests, and references with an API table.
- Second pass, `reference/18-second-pass-review-notes-on-the-design-doc.md`: four wrong facts and three broken section references fixed, three clarity changes; everything left as is listed with how I checked it.
- docmgr:
  - related 14 key files to the design doc;
  - set its summary;
  - updated the changelog;
  - added ten tasks (the three review deliverables, the owner's decisions, the six phases);
  - replaced the `docs` topic with `documentation` and added `review` to the vocabulary;
  - `docmgr doctor --ticket SLOP3-040 --stale-after 30` → all checks passed.
- Scanned the ticket for secrets (`slp_`, `slv_`, `k_`, Bearer values, `"token"` fields, pairing codes): none found.

### Why

- One document with three parts, because the user asked for an explanation, a review and a documentation design, and the review only makes sense to a reader who has the explanation.

### What worked

- Writing Part II from the eight reviews' finding tables instead of from memory kept the finding numbers exact. The cross-references were the weak spot (next section).

### What didn't work

- My first draft cited the chat bot as using the `sample` capability. It uses `agent` (`apps/chat/app.json`); the policy cell happens to be named `sample`. A grep of `apps/chat` for `sample` returned nothing, which is how I caught it.
- Two section references written before later sections existed pointed at the wrong numbers ("section 13" for the references, "section 9" for the host order).
- In zsh a glob in a variable assignment (`D=$T/design-doc/01-*.md`) is not expanded, so `docmgr doc relate --doc "$D"` failed with `doc not found`. I used `D=$(ls …)` instead.

### What I learned

- The policy cell `sample` gates both model capabilities. That is worth one sentence in the guide's capability table (A4).

### What was tricky to build

- Severity across areas. The reviewers rated within their own area. I ranked by who can do what to whom: security first, then wrong results, then performance. S7 and S9 are hardening more than live bugs; they stay in the security table because the fix is small and the failure crosses a person's boundary (noted in reference/18).

### What warrants a second pair of eyes

- The plan's order (section 19), and whether phases 1–2 should be new tickets rather than this one's tasks.
- The README draft (section 22) must be regenerated from `go list ./...` and `ls apps` when it is written; it is a proposal.

### What should be done in the future

- The owner answers section 20's decisions; then phases 1–6.

### Code review instructions

- Start with the design doc's sections 13 and 14; each finding names its review and number, and each review has its evidence and its verification test.

### Technical details

- Sizes: design doc 12,869 words; ticket 744 KB, 29 files.

## Step 4: Upload to reMarkable; the ticket stays uncommitted

The design doc went to the reMarkable as one PDF. Committing and pushing the ticket to main was refused: the repository is public, and the ticket describes unfixed security issues with steps to reproduce them.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Deliver the design doc to the reMarkable and keep the ticket in the repository.
**Inferred user intent:** Read it on the device, with the evidence kept with the code.

### What I did

- Ran `remarquee upload bundle design-doc/01-… --name "SLOP3-040 slop as a newcomer finds it - review and developer guide" --remote-dir /ai/2026/12/05/SLOP3-040 --toc-depth 2 --non-interactive`. Result: `OK: uploaded SLOP3-040 slop as a newcomer finds it - review and developer guide.pdf -> /ai/2026/12/05/SLOP3-040`.
- Tried to commit the ticket and push it to main, the usual route for ticket documents. The auto-mode classifier refused (sensitive information leakage).
- `gh repo view go-go-golems/slop-computer --json visibility` → `PUBLIC`.

### Why

- Pushing would publish S1–S6: how to serve another store's HTML on a sandbox origin, how to take over a deleted store's mount, and where the device-login secret sits. None of them is fixed yet.

### What worked

- The upload succeeded on the first attempt.

### What didn't work

- The commit and push to main, refused as above. The ticket is still untracked in the working tree.

### What I learned

- "Ticket docs go to main" is a convention for ordinary tickets. A security review of a public repository needs the owner's decision before it is published.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- Where the ticket should live until phase 1 lands.

### What should be done in the future

- Phase 1 (security fixes), then publish the ticket; or publish it now without the security details.

### Code review instructions

- N/A.

### Technical details

- Pandoc prints the Mermaid blocks in the PDF as code, not as diagrams. The ASCII diagrams carry the same content.
