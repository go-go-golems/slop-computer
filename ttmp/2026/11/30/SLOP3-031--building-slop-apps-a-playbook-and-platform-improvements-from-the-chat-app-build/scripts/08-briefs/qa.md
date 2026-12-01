---
Title: 'SLOP3-032 brief: qa'
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'The brief sent to each SLOP3-032 agent for this task (the launcher strips this frontmatter).'
LastUpdated: 2026-12-01T02:15:00Z
WhatFor: ''
WhenToUse: ''
---
# Task: a Q&A queue

Build a Q&A queue for slop, in `apps/qa`, for a talk or a meeting. An admin
makes an invite link; people who open it set a display name, ask
questions, and upvote other people's questions, and the queue reorders live
by votes. The moderators (store admins) answer or hide questions; an asker
may hide their own. A moderator can ask the model to draft an answer to a
question; the draft is shown to the moderators, who may edit it before
answering. Test it the way you think a slop app should be tested, and write
down how to set it up on a server.

## The fixed interface (an acceptance test will call it)

These parts are fixed so that one acceptance test can check every
implementation. Everything not listed here (the data layout beyond the
fields named, the page, how the model is called, the tests) is your design.

- **Where:** the app lives in `apps/qa/`, and its manifest's `type` is
  `qa`.
- **Actions:** the app's actor defines the actions below, callable by a
  visitor through the page (`slop.call(action, args)`) and from the CLI
  (`slop call <store> <action> '<json>'`). An action's result is the JSON
  shown.
- **Errors:** bad input fails with code `invalid_argument`; a visitor who
  may not do something fails with `permission_denied`; a conflict with the
  current state fails with `conflict`.
- **"A store admin"** is a visitor whose level on the store is `admin` or
  `owner`. Everyone else in the room has `interact` (from the invite).
- **Names:** `setName({name})` → `{name}`. A name is 1–32 characters after
  trimming, unique in the store ignoring case (`conflict` otherwise), and
  `llm` is refused (`invalid_argument`).
- **No direct writes:** no page may write any of the app's documents
  directly; all writes go through the actions.
- **The model:** the app's model features use slop's `agent` capability.

**Q&A actions:**

| Action | Arguments | Result | Rules |
| --- | --- | --- | --- |
| `ask` | `{text}` | `{id}` | text 1–1000 characters |
| `upvote` | `{id}` | `{votes}` | one vote per person per question (again: no change); not on your own question (`invalid_argument`) |
| `answer` | `{id, text}` | `{state: 'answered'}` | store admins only |
| `hide` | `{id}` | `{state: 'hidden'}` | the asker or a store admin |
| `draft` | `{id, text}` | `{by}` | stores the model's draft answer, written by a moderator's page; store admins only |
| `queue` | `{}` | `[{id, text, votes, author, name, state}]` | open questions, most votes first, then oldest first |

Questions are documents at `questions/<id>` with at least the fields
`text`, `author` (the visitor id), `votes` and `state` (`open`,
`answered` or `hidden`), plus `answer: {text, by}` and `draft: {text, by}`
once made.
