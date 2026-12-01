---
Title: 'SLOP3-032 brief: common-interface'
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
## The fixed interface (an acceptance test will call it)

These parts are fixed so that one acceptance test can check every
implementation. Everything not listed here (the data layout beyond the
fields named, the page, how the model is called, the tests) is your design.

- **Where:** the app lives in `apps/<name>/`, and its manifest's `type` is
  `<name>`.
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
