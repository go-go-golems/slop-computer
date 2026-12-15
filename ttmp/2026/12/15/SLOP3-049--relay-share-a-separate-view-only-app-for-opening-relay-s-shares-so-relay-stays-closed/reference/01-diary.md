---
Title: Diary
Ticket: SLOP3-049
Status: active
Topics:
    - apps
    - access
    - authz
    - actors
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T11:48:48.722329552-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

The chronological record of SLOP3-049: relay-share, a separate view-only
app that opens Relay's shares so the relay store needs no guest grant.

## Step 1: research, the platform probe, the ticket and the guide

The user asked why only admins could open share links on slop.f. On slop.f,
relay has no grants, and the shell refuses a visitor without a level on the
store before Relay's actor can decide. They then asked: "can we have a
separate app that has access to the relay store, but is only there for
viewing ?" I answered with a sketch. This step checked the platform
mechanisms that sketch relies on, created the ticket, and wrote the guide.

### Prompt Context

**User prompt (verbatim):** "name it replay-share. build, create a new docmgr ticket + design doc, then impement and commit ."

**Assistant interpretation:** build the separate viewer app sketched in the
previous answer. "replay-share" read as **relay-share**, the user's
spelling of Relay's share viewer, to be confirmed in the report. Ticket
and design doc first, then implementation, with commits.

**Inferred user intent:** Relay's share links work for guests and members
without opening Relay itself.

### What I did

- Read the platform's calls between stores (`slop help actors`, "Calls
  between stores"), `pkg/actor/modules.go` (`viaBinding`, `Self`,
  `selfOf`, `selfPrincipal`), `serveAssetBlob` (`pkg/doors/pages/rtassets.go`),
  the claim rules (`slop help access-control`, `Store.CommittedBy`) and
  `pkg/client/folder.go` (push reads regular files only).
- Built a probe app (scratchpad `probe/`: an action `fwd` that calls a
  bound store's action `{as: 'self'}`, then writes a doc; an action `who`
  that returns `ctx.visitor`), pushed it to stores `probe` and `probet` on
  the fake test server (port 18361), bound `relay` and `tgt`, and granted
  `store:probe` view on both.
- `docmgr ticket create-ticket --ticket SLOP3-049 …`, the design doc
  (`design-doc/01-…`), this diary, six tasks.

### Why

- The design is safe only if the person's id reaches relay from the
  platform, not from the viewer's code. I wanted that confirmed on this
  branch before writing it down.

### What worked

- `slop call probe fwd '{"alias":"tgt","action":"who"}' --as bea@example.com --write`:
  the target saw
  `{'id': 'store:probe', 'audience': 'store', 'level': 'view', 'cause': 'usr_f76876f15c4d0324c174e940', 'email': None, 'via': {'door': 'actor', 'kind': 'store'}}`,
  and the write after the `await` succeeded (`wrote: yes`).
- As `--as anonymous`: `cause: None`.
- Through relay with a made-up id: `err: {code: 'not_found', message: 'It was removed, it expired, or the link is incomplete.'}`.
  Codes and messages survive the hop.

### What didn't work

- `slop store new probe` answered `error: conflict: store probe exists`: an
  old probe store from an earlier ticket on this test server. I pushed over
  it (rev 4).

### What I learned

- `cause` is exactly the person behind the action, and the target sees no
  email for a store. So relay can take the id from the platform, and the
  viewer has to forward audience and email from its own `ctx.visitor`.
- A guest's claim reaches only stores where the guest committed. A guest
  who redeems an invite through relay-share commits in relay only as the
  store, so relay-share must write something of its own.

### What was tricky to build

- Nothing yet. The subtle part was the claim path (design 4.4), which a
  forwarding design would otherwise lose without any error.

### What warrants a second pair of eyes

- Design section 5: relay trusts relay-share's code to forward audience and
  email honestly. That is a deliberate choice, made by relay's admin
  through `share.viewer`.

### What should be done in the future

- Phases 1 to 5 of the guide.

### Code review instructions

- Read the design doc sections 4 and 5 first.

### Technical details

- Probe stores `probe` and `probet` and the grant `store:probe` on relay
  exist only on the scratchpad test server; they are removed at the end.
