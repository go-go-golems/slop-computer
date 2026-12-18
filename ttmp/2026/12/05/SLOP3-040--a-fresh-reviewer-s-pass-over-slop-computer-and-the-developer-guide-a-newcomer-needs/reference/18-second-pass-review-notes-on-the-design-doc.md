---
Title: Second-pass review notes on the design doc
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T22:11:53.859851008-05:00
WhatFor: ""
WhenToUse: ""
---

# Second-pass review notes on the design doc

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

# Second-pass review notes on the design doc

I reread the whole first draft as a newcomer would, checking every code citation it makes against the tree at `d16fc496` and every cross-reference against its own section numbers. Each note below gives what I found and what I changed.

## Wrong facts (fixed)

1. **The chat bot does not use `sample`.** Steps 4 and 8 said the bot calls `claude.use('sample')`. `apps/chat/app.json` declares `db`, `user` and `agent`. The page opens an `agent` session and streams the answer into the reply through the actor's `botUpdate` action (`apps/chat/app.js:95,103`). The policy cell is still `sample`, because that cell covers both model capabilities (`slop help chat`, `pkg/doc/applications/03-chat.md:45`). Both steps are rewritten, and section 5's "the app declares `sample`" now reads "`sample` or `agent`".
2. **`Kernel.Open` is at `open.go:22`**, not `:23`.
3. **`Turn.Exec` and `Turn.Query` are in `turn.go`**, not `files.go`. **`CreateStore`, `DeleteStore` and `Subscribe` are in `kernel.go`**, not `apps.go`. Both errors were in the new API table; both are fixed.
4. **The README draft promised that `make test-ci` runs Node tests and lint.** That is phase 4's goal, not today's behaviour, so it now says "what CI runs".

## Broken cross-references (fixed)

- "Section 13 lists the files" → section 25 (References).
- "[doors] … finds it fragile (section 9)" → "[doors 5] … (section 17)".
- B4 "needs a decision (section 18)" → section 20 (Decisions).
- A script over every "section N" in the document found no number outside 1–25.

## Clarity (changed)

- The heading "Worked example, step 7: a page writes a message" promised the chat example but traced a `notes/n1` write. Chat's messages are actor-written (`write: "self"`). It is now "Following one write from a page", and the closing paragraph explains why chat posts through the actor.
- "I checked every high-severity finding against the code" claimed too much: two of the high findings are about documentation. It now says "every high-severity finding about code".
- The user asked for API references. The draft cited functions in passing but had no table. Section 25 now opens with "The Go APIs a newcomer calls most": thirteen signatures, each checked by grep, with what each is for.

## Checked and left as is

- The `Store.Do` pseudocode against `pkg/store/turn.go:73-135`. The order is permit check, lock, `BEGIN IMMEDIATE`, rev, `fn`, read-only check, log, `COMMIT`, unlock, then `OnCommit`. The real code also checks foreign keys after schema changes and turns a panic in `fn` into a rollback. The outline omits both on purpose.
- The facts the README draft relies on: `slop serve --admin-email` (repeatable), `--pidfile` and `--local`, and `slop auth login --local <email>` (`cmd/slop/cmds/serve.go:59-62`, `auth.go:112`).
- The recipe names: `groupShort` (`root.go:281`), `verbs.Def.StoreArg` (`def.go:75`), the effects `read`/`write`/`govern`/`program` (`principal.go:191-195`), `rt.ContractCaps` and `rt.ParseManifest` (`manifest.go:43,50`), `policy.PolicyCaps` (`policy.go:20`), and the two limits files.
- The harness helpers: `newHarness` (`:44`), `browser`, `tokenFor`, `call`, `fail`, `site` and `waitFor` in `harness_test.go`. `openView`, `rpc` and `events` are package-level helpers in other test files.
- The doors finding numbers: [doors 7] includes `TouchPerson` (P8), and [doors 5, 7, 8] are the assembly order, the API/MCP duplication and the auth door (section 17).
- The reviewer files and their diaries: 02–09 and 10–17, in the order of the references table.

## Not changed, for the owner

- The severities in sections 13–15 are mine and rank across areas. S7 and S9 are hardening more than exploitable bugs today; they stay in the security table because the fix is small and the failure, when it comes, crosses a person's boundary.
- The doc ends Part III with references and has no Part IV. The plan (section 19) and the decisions (section 20) close Part II, because they follow from the findings.
