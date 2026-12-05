---
Title: 'Review notes on the first draft of design doc 01'
Ticket: SLOP3-039
Status: active
Topics:
    - slop
    - identity
    - apps
DocType: reference
Intent: short-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'The second-pass review of the guide: comprehension gaps and technical corrections recorded before revising.'
LastUpdated: 2026-12-05T19:30:00-05:00
WhatFor: 'What the second pass changed and why.'
WhenToUse: 'When reviewing the guide.'
---

# Review notes on the first draft

Comprehension gaps
- C1 §2.2 uses "audience" before defining it: say it is the group a person is in by role (`@guest`, `@member`, `@subscriber`, `@admin`).
- C2 §5.3 D2 introduces "store metadata" without saying what it is: key/value settings of a store that only slop writes (`_meta`, `Turn.SetMeta`).
- C3 Nothing says when the reactor runs relative to the person's next page load: it runs after the commit, asynchronously; say what the page sees meanwhile.

Technical corrections (checked in the code)
- T1 §2.1: an invite's grant has `via` = the invite's id (`inv_…`; `RedeemInvite`, `pkg/registry/invites.go:138`), not `invite:inv_…`.
- T2 §7.1: `Turn` has `SetMeta` and `Meta`, no `DeleteMeta`; clear the flag with `SetMeta("claims", "")`.
- T3 §3.2: the example commit's `"via": "page>action"` is not the verified label format; mark the example illustrative and drop the via value.
- T4 §4.2 step 1: `siteClaim` makes a transaction only for stores where it found private documents, not for every place; say so.
- T5 §7.2: read `claim:<guest>` inside the transaction (`t.Meta`), or two concurrent claims could both pass the check.
- T6 §2.2: "with the budget of their own account" is loose: the `@guest` row applies to the account too, and usage from then on is counted for the account.
