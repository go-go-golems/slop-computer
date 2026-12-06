---
Title: Diary
Ticket: SLOP3-039
Status: active
Topics:
    - slop
    - identity
    - apps
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T18:53:30.357074719-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

An intern-level analysis, design and implementation guide for letting a guest who signs in or registers keep what they did in an app, beyond what slop's existing claim already moves (grants and private documents). Stored in this ticket and uploaded to reMarkable. No code in this ticket yet.

## Step 1: Research: guests, the existing claim, actors and reactors

The question was whether a person who got LLM access through an invite link, as a guest, can "upgrade" that link and session to a real account by logging in or registering. The answer turned out to be "mostly yes, already". slop has a **claim**: when a guest signs in on the live host, the shell asks "Keep what you did as a guest?", and keeping it moves the guest's grants and copies its private documents. What it cannot move is data an app keeps under the guest's id, such as the chat app's names and message authors. The design question is how the app learns of the claim.

### Prompt Context

**User prompt (verbatim):** "So imagine we create an invite link for anonymous users to get access to LLM functionality, like in the chat demo app. Is there a way to have them "upgrade" that link and session to a real user, either by logging in, or by registering?"

then: "tgicket, design doc. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable."

**Assistant interpretation:** Design the missing piece, a claim hook for apps, as a guide that also teaches the guest, invite, sign-in and claim machinery it builds on.
**Inferred user intent:** Guests who become users should keep everything, including what apps store about them.

### What I did

- Read the claim path on `main` (`b4144701`, PR #64 merged): `siteLogin` (`pkg/doors/pages/live.go:356`, the guest's id in the state cookie), `handoff` (`:369`), `siteCallback` (`:393`, `CreateSession(…, fromGuest)` at `:407`), `siteMe` (`:224`, `claim` from `claimable`), the `/_site/claim` route (`:215`); `claimable` and `siteClaim` (`pkg/doors/pages/siteinvites.go:88`, `:118`); `MoveGrants` and `SettleClaim` (`pkg/identity/guests.go:87`, `:125`); `CreateSession` (`pkg/identity/sessions.go:43`); the shell's `offer` (`pkg/doors/pages/assets/shell.js:261`).
- Read `GuestPlaces` and `PrivateDocs` (`pkg/kernel/guests.go`): a guest's places are its grants' stores and every store granted to `@guest`.
- Read the actor runtime: `defineActor`'s groups (`readShape`, `pkg/actor/actor.go:508`), reactors (`onCommit` `pkg/actor/manager.go:864`, `react` `:905` exactly-once with a cursor, `selects` `:960` with `kind:pattern` selectors), system reactors (`pkg/actor/sysreact.go`), the reactor's visitor (`store:<id>`, cause = the commit's principal; `pkg/doc/topics/40-actors.md`).
- Read the store's `Change` and `Commit` (`pkg/store/turn.go:24`, `:38`), `Turn.record` (`:194`) and `SetMeta` (`:292`, a platform-only `meta` change).
- Read the chat app's data model (`apps/chat/actor.js`: `people/<id>`, `messages.author`, `askedBy`) and agent sessions (`pkg/doors/pages/agent/agent.go:218`, owned by the person's id in pinocchio's sessions API).
- Checked: no table records which stores a guest opened (views are in memory, `rt.NewRegistry`).

### Why

- The guide must teach the existing claim before it can extend it, and the extension should reuse a delivery mechanism the actor runtime already has.

### What worked

- `selects` already accepts any change kind: a `claim` change would match a reactor keyed `claim` with no change to the selector code.

### What didn't work

- My first assumption, that public rooms (stores granted to `@guest`) were outside the claim's reach, was wrong: `GuestPlaces` includes them. The design therefore needs a filter so that only apps that declare a claim handler receive it.

### What I learned

- The claim already moves an invite's grant to the account, so access survives even when the invite is used up.

### What was tricky to build

- N/A (research).

### What warrants a second pair of eyes

- N/A yet.

### What should be done in the future

- Write the guide (step 2).

### Code review instructions

- N/A.

### Technical details

- Inspected revision: `main` at `b4144701`.

## Step 2: The guide: draft, review notes, revision, upload

The guide is written, reviewed once, and on reMarkable. It teaches people, sessions, grants, invites, model access, actors and reactors, and then the existing claim step by step. Its design adds a `claim` change kind, written into each participating store's log in the claim's own transaction and delivered to apps by their reactors. The review fixed one comprehension gap per new term and five technical details checked against the code.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The guide in the ticket, uploaded.
**Inferred user intent:** A design an intern can implement, with the existing machinery explained.
**Commit (code):** N/A (documentation)

### What I did

- Drafted the guide (chapters 1–12) in the scratchpad.
- Checked the claims the draft depended on: `RedeemInvite`'s grant `via` is the invite's id (`pkg/registry/invites.go:138`); `Turn` has `SetMeta` and `Meta`, no `DeleteMeta` (`pkg/store/turn.go:292`, `:301`); chat's `setName` refuses a name whose `people` document has another id (`apps/chat/actor.js:24`), so the former guest blocks "Bea"; no help page mentions the claim (`grep` over `pkg/doc`: 0).
- Wrote `reference/02-first-draft-review-notes.md` (C1–C3, T1–T6), then revised; a consistency read fixed section 6.2's "remove it" against the corrected pseudocode.
- Related five files; `docmgr doctor`: clean; `remarquee upload bundle … --name "SLOP3-039 From Guest to Account Claim Hook Intern Guide" --remote-dir /ai/2026/12/05/SLOP3-039`: `OK: uploaded`.

### Why

- Reactors as the carrier: they are already exactly-once and durable, and `selects` matches a new change kind without modification. The alternatives (a pushed event, a `system:` reactor, a page action) are compared in the guide's D1.
- The activation-time flag (`claims` store metadata) instead of a manifest flag: one declaration (the reactor), no second one that could disagree.

### What worked

- Every central claim of the guide has a file and line; the chat example uses only `db` calls the chat and Pinboard actors already use.

### What didn't work

- The draft's commit example used `"via": "page>action"`, a format I had not verified; now marked illustrative.

### What I learned

- The claim is entirely undocumented in `slop help`; the implementation's documentation phase must add it, not only the hook.

### What was tricky to build

- The claim's store set: `GuestPlaces` includes every `@guest` store, so delivering to all places would write into stores the guest never used. The design filters to stores whose app declared the reactor, and lists narrowing by actual activity under Later.

### What warrants a second pair of eyes

- D2's filter still delivers to `@guest` stores the guest may never have used, when their app follows claims. The handler finds nothing there, but the store's log records the guest-to-account link.
- D4's per-store guard (`claim:<guest>` metadata) is one metadata row per claimed guest per store.

### What should be done in the future

- Implementation (guide chapter 10), on a branch from `main`.

### Code review instructions

- Read the guide; check chapter 4 against `siteinvites.go` and `live.go`, and D1–D6 against chapter 7's pseudocode.

### Technical details

- reMarkable: `/ai/2026/12/05/SLOP3-039/SLOP3-039 From Guest to Account Claim Hook Intern Guide.pdf`.

## Step 3: Phases 1 and 2: the claim change, the activation flag, siteClaim

The platform side works. Activation records whether an app follows claims, `siteClaim` writes a `claim` change once per store and guest into the stores that do, and the app's reactor receives it. A host test covers it with three stores, two of whose apps follow claims and one of which has already been told: only the right store moves its data, exactly once. It passed on its first run, together with the existing `TestGuestClaim`.

### Prompt Context

**User prompt (verbatim):** "Implement, make sure to update the documentation"
**Assistant interpretation:** Implement the guide's four phases on a branch from `main`, the help pages included; keep this diary.
**Inferred user intent:** Guests who become accounts keep their app data, and the platform's documentation says how.
**Commit (code):** `ab8f5d5b` — "A claim reaches the apps: a claim change in the store log for apps with a claim reactor (SLOP3-039)"

### What I did

- Worktree `slop-worktrees/slop3-039`, branch `task/slop3-039-claim-hook` from `origin/main` (`3e18cc8b`).
- `pkg/store/turn.go`: `Turn.RecordClaim(guest)` appends `Change{Kind: "claim", Key: guest, Op: "claim"}`; the `Kind` comment lists `claim`.
- `pkg/actor/manager.go` (`setup`, after the reactor cursors): `claims` is `"1"` when a key of `on` has the kind `claim` (`strings.Cut(name, ":")`), else `""`; `SetMeta` only when it changed.
- `pkg/doors/pages/siteinvites.go` (`siteClaim`): loops over `GuestPlaces` instead of the stores with private documents; skips a store with neither documents nor `claims`; in the same transaction as the copies, `RecordClaim` and `SetMeta("claim:"+guest, user)` when `t.Meta("claim:"+guest)` is empty; the answer adds `apps`.
- `pkg/host/claim_test.go`, `TestClaimReactor`:
  - setup: `notesApp(withClaim)`, an actor that writes `notes/*` with `by: ctx.visitor.id`, and in its claim version re-attributes them and records `claims/<guest>` with a counter;
  - stores: `lobby` (follows), `plain` (doesn't), and `told` (follows, but `claim:<guest>` is preset through `accesstest.Kernel`);
  - flow: the guest notes in all three through invites, signs in, keeps;
  - checks: the answer says `apps: 1, grants: 3`; lobby's note becomes the account's; `claims/<guest>` has `times: 1` with `cause` the account; nothing changes in `plain` or `told`.
- `go test` of `pkg/host` (both claim tests), `pkg/store`, `pkg/actor`, `pkg/doors/...`: `ok`.

### Why

- The flag is computed from the selector's kind, not by matching a sample commit, so `claim`, `claim:*` and `claim:vis_*` all count.

### What worked

- `selects` needed no change: the reactor keyed `claim` received the commit through the unchanged `onCommit` and `react`.

### What didn't work

- My first test draft used a `Kernel.System()` that does not exist and `docs.ls` with a `prefix` it does not take; fixed before running (`accesstest.Kernel(st.ID)`, `coll`).

### What I learned

- The claim reached the reactor fast enough that the test's `waitFor` passed in its first polls (the whole test took 0.09 s).

### What was tricky to build

- The retry guard must be read inside the transaction (`t.Meta`) rather than with the store's `Meta` before it, which the test's preset `told` store exercises.

### What warrants a second pair of eyes

- `siteClaim` now opens every place (as `PrivateDocs` already did) and reads one metadata key in each.

### What should be done in the future

- Phase 3 (chat's handler) and phase 4 (documentation).

### Code review instructions

- `siteClaim` in `pkg/doors/pages/siteinvites.go`; the end of `setup` in `pkg/actor/manager.go`; `RecordClaim`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestClaimReactor|TestGuestClaim' ./pkg/host/`

### Technical details

- `POST /_site/claim {keep: true}` now answers `{kept, docs, grants, apps}`.
