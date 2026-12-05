---
Title: 'Review notes on the first draft of design doc 01'
Ticket: SLOP3-038
Status: active
Topics:
    - slop
    - cli
    - config
DocType: reference
Intent: short-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'The second-pass review of the guide: comprehension gaps and technical corrections recorded before revising.'
LastUpdated: 2026-12-05T17:30:00-05:00
WhatFor: 'What the second pass changed and why.'
WhenToUse: 'When reviewing the guide.'
---

# Review notes on the first draft (before revising)

Comprehension gaps
C1 §3 defines "Verb entry (or alias)", the rest uses "alias": one term, "alias".
C2 §5.3 shows follow/pinned/folder entries before §5.6 defines them: forward pointer.
C3 §5.5 table lets --server/$SLOP_SERVER override an alias's remote, but §5.6 says an alias is bound to one remote: a reader cannot tell which holds. Decide: the alias's remote decides; another server named by flag or env is an error.
C4 §1.3 verb example uses guessed syntax: replace with Pinboard's verbs/board.js `describe` (real).

Technical corrections
T1 §4.1 says the failure is `no store "kitchen"`; for pb (title set) resolveBoard falls back to a title search and answers `none of your pinboards is called "kitchen"`. Fix, label as read from the code.
T2 §5.2 "agents call it hundreds of times a session": unsupported; rephrase.
T3 §1.4 HomeAppConfig path is ~/.<app>/config.yaml.
T4 $SLOP_TOKEN without $SLOP_SERVER goes to whichever server resolves, including an alias's remote: risk entry.
T5 a project file's alias replaces a user alias of the same name in that directory: risk entry (redirect).
T6 §5.2 .git as a file: worktrees and submodules; the walk stops at the nearest work-tree root (a submodule's own root).
