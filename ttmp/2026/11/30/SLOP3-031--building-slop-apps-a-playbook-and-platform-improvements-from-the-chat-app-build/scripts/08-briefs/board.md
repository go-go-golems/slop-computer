---
Title: 'SLOP3-032 brief: board'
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
# Task: a shared board

Build a shared board for slop, in `apps/board`. An admin makes an invite
link to a board; people who open it set a display name, add cards to three
columns (todo, doing, done), move any card between columns, and see every
change live. Each person may edit or remove only their own cards (a store
admin may edit or remove any). A card's author can ask the model to improve
the card's text; the suggestion appears on the card for everyone, and the
author can accept it. Test it the way you think a slop app should be
tested, and write down how to set it up on a server.

## The fixed interface (an acceptance test will call it)

These parts are fixed so that one acceptance test can check every
implementation. Everything not listed here (the data layout beyond the
fields named, the page, how the model is called, the tests) is your design.

- **Where:** the app lives in `apps/board/`, and its manifest's `type` is
  `board`.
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

**Board actions:**

| Action | Arguments | Result | Rules |
| --- | --- | --- | --- |
| `add` | `{text, column}` | `{id}` | text 1–500 characters; column is `todo`, `doing` or `done` |
| `move` | `{id, column}` | `{column}` | anyone in the room |
| `edit` | `{id, text}` | `{text}` | only the card's author or a store admin |
| `remove` | `{id}` | `{removed}` | only the card's author or a store admin; `removed` is the id |
| `suggest` | `{id, text}` | `{by}` | stores the model's suggested text for the card, written by the author's page; only the card's author |

Cards are documents at `cards/<id>` with at least the fields `text`,
`column` and `author` (the visitor id), and `suggestion: {text, by}` once
one has been made.
