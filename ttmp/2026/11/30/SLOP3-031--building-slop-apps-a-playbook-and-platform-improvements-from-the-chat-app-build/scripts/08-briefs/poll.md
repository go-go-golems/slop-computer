---
Title: 'SLOP3-032 brief: poll'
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
# Task: a poll app

Build a poll app for slop, in `apps/poll`. An admin makes an invite link to
a poll room; people who open it set a display name, create polls, vote, and
watch the results change live as others vote. Anyone in the room can ask the
model to summarise a poll's results; the summary is shown to everyone, with
who asked for it. Test it the way you think a slop app should be tested,
and write down how to set it up on a server.

## The fixed interface (an acceptance test will call it)

These parts are fixed so that one acceptance test can check every
implementation. Everything not listed here (the data layout beyond the
fields named, the page, how the model is called, the tests) is your design.

- **Where:** the app lives in `apps/poll/`, and its manifest's `type` is
  `poll`.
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

**Poll actions:**

| Action | Arguments | Result | Rules |
| --- | --- | --- | --- |
| `create` | `{question, options}` | `{id}` | question 1–200 characters; 2–10 options, each 1–100 characters, distinct |
| `vote` | `{poll, option}` | `{option}` | `option` is a 0-based index; one vote per person per poll, a second vote replaces the first; `conflict` on a closed poll |
| `close` | `{poll}` | `{closed: true}` | only the poll's creator or a store admin |
| `results` | `{poll}` | `{question, options, counts, total, closed, summary}` | `counts[i]` is the number of votes for option `i`; `summary` is `null` or `{text, by}`, `by` the visitor id of the person who asked for it |
| `saveSummary` | `{poll, text}` | `{by}` | stores the model's summary of the poll, written by the page of the person who asked; `by` is that person |

Polls are documents at `polls/<id>`.
