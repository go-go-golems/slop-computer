---
Title: Diary
Ticket: SLOP3-058
Status: active
Topics:
    - tap
    - slop
    - agents
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological diary of SLOP3-058: board contracts for Tap."
LastUpdated: 2026-12-19T13:40:00-05:00
WhatFor: "What was done, what failed, and why, in order"
WhenToUse: "Resuming or reviewing SLOP3-058"
---

# Diary

## Goal

Give every Tap board a contract: a hand-written explanation and declared event schemas in the board's JavaScript, published to the store, checked at build time and against the data, and served as one document to the CLI, HTTP, the page (with a Copy button) and the page agent. A coding agent pointed at a board should get everything it needs to instrument a service for it.

## Step 1: The ticket, reading the code, and the intern guide

The user asked whether a board could expose the schema it expects, and then whether hand-written schemas could be declared in a board's JavaScript, with a hand-written explanation of the board. I proposed a design in conversation. Then I created this ticket and read the parts of Tap the design touches. The guide (`design-doc/01-…`) records what exists, the design, and a seven-phase plan. Three things I found changed the design.

### Prompt Context
**User prompt (verbatim):** "can each board expose documentation on the schema it expects over HTTP? or jsverb? (and in the UI, with maybe a clipboard functionality), so that one can easily point a coding agent at the relevant board and they get all they need?" then "handwritten is good too though, as part of the schema. Maybe a board can register event schemas through JS? it's nice to have some higiher level handwritten explanation about the board itself too" then "Cerate a new docmgr ticket for tis, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable. Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) When done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the bsidian vault when done (go-go-parc vault). When done, run a review round and improve things if appropriate. Then update the report."
**Assistant interpretation:** A ticket and intern guide for board contracts (declared schemas and docs in board source, published to the store, checks, one contract on every surface). Then implement it on PR #72's branch with a diary, write the vault report, run a review round, improve, and update the report.
**Inferred user intent:** Point a coding agent at a board and have it instrument a service correctly, without a conversation about which events and fields the board needs.

### What I did
- Created SLOP3-058 with a design doc and this diary.
- Read, in `apps/tap/`:
  - `verbs/lib/dsl.js`: `tap` object, `dash`, node methods, `create`, `build`, the IR;
  - `verbs/lib/core.js`: expression nodes, `extend`, `row`, the query builder, `reads`, `inferFields`, `storeRows`;
  - `actor.js`: `types`, `typeDoc`, `describe`, `ingest`, `http`;
  - `verbs/board.js`: `scope`, `check`, `save`;
  - `verbs/index.js`: `types`, `fields`, `describe`, `endpoint`;
  - `js/app.js`: `boardHead`, `boardDocs`, `evalDocs`, `drawer`, `panes`;
  - `js/render.js` `md`;
  - `app.json` document rules.
- Read in slop:
  - `pkg/doc/topics/40-actors.md`: reactors, `setup`, HTTP routes;
  - `pkg/actor/manager.go`: a route's response fields `json | html | text | body | headers`; the request has `path, params, query, headers`;
  - `pkg/store/turn.go`: `Commit.changes[] = {kind, key, op}`.
- Checked slop.f's `tap` mount: `"routes":["POST /api/events","GET /api/head"]` with `apiToken` required.
- Wrote the guide:
  - the system's parts;
  - an inventory of what exists, with files;
  - the design: declarations, string docs, publishing by a reactor, field use, build checks, the contract object and markdown, the surfaces, ingest warnings;
  - phases with fixtures, tests, an API and file reference, risks.

### Why
- The design follows from what is already there. Boards are written from four places in two runtimes, while `types/` is writable only by the actor. So the actor publishes declarations from a document reactor, not from each writer.

### What worked
- Three findings shaped the design:
  - `tap.type(t).doc(d)` already exists (`dsl.js:309`), but writes to `env.typeDocs`, which nothing reads.
  - A string passed to `dash().doc()` or a panel's `.doc()` is silently dropped: `evalDocs` reads `x.summary`.
  - `board check` and `board save` never print the DSL's build warnings (`create().warnings`), so new build-time checks would be invisible from the CLI.

### What didn't work
- `mount ls -o json`, filtered by a field that does not exist at the top level, printed `[{}]`. The mount record is under `.mount`.

### What I learned
- Every field a query reads is a `path` node in its spec, and the node above it says how it is used. So a board's needs can be derived without running a query.

### What should be done in the future
- Phase 1.
