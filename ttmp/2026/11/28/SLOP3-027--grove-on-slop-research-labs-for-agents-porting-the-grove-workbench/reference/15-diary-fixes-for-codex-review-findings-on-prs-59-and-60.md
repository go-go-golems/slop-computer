---
Title: 'Diary: fixes for Codex review findings on PRs 59 and 60'
Ticket: SLOP3-027
Status: active
Topics:
    - apps
    - agent
    - bench
    - runtime
    - llm
    - architecture
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: identify/identity decide by via.delegate.claimed (P1)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/rules.js
      Note: questionPut and linkRm scope checks (P2)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/test/ops.test.cjs
      Note: Grove tests for all three findings
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/actor/actor.go
      Note: ViaDelegate.Claimed and claimsOf (P1)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/grove_claims_test.go
      Note: end-to-end null-claims test (P1)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/delegates.go
      Note: mint refuses non-object app claims (P1)
ExternalSources: []
Summary: 'Fixes for three Codex review findings on PRs 59/60: null Grove claims promoted a delegate to its person (P1), question.put reparenting outside scope (P2), link.rm without a scope check (P2).'
LastUpdated: 2026-11-29T17:48:31.172969614-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: fixes for Codex review findings on PRs 59 and 60

## Goal

Chronological record of fixing three verified Codex review findings on PRs
#59 and #60 in the `task/slop3-028-one-principal` worktree
(`/home/manuel/code/wesen/slop-worktrees/slop3-028`, base 5230bc4, PR #60).
Commits there, not pushed.

## Step 1: P1, null Grove claims made a delegate its person

I began with the security finding, since it was the one that could hand an
agent its person's rights. Its cause turned out to be one level below what
the finding described: slop's `ctx.visitor.via.delegate.claims` printed
`null` both for a link without Grove claims and for a link whose Grove claims
were the JSON value `null`. So Grove had no way to tell "this link has
claims" from what slop showed it. The fix has two parts. slop now refuses an
app's claims that are not a JSON object at mint, and it exposes
`via.delegate.claimed` (one boolean per link) so an app can see whether a
link has the key. Grove decides identity from `claimed`: if any link has
Grove claims the caller is an identity, and claims that are not claims make
that identity invalid (it may only read). Only a chain with no Grove key at
any link is a person.

The end-to-end host test reproduced the exploit before the fix. A research
worker under a coordinator scoped to T2, with its stored row edited to
`{"grove":null}`, showed up in `lab whoami` as `kind: person` and added
question `ESC` under the lab root `CW`.

### Prompt Context
**User prompt (verbatim):** "look at acodex code review comments"
**Assistant interpretation:** The parent agent verified three Codex findings (P1 null claims promote a delegate to a person; P2 question.put reparenting outside scope; P2 link.rm without scope check) and delegated fixing them in the slop3-028 worktree. Each fix needs a test that fails without it, the full gate stays green, and the commits are not pushed.
**Inferred user intent:** Close the review findings on the open PRs before merge, with proof that each fix matters.
**Commit (code):** cedeb1c — "An app's claims are a JSON object, and a chain with Grove claims at any link is an identity, never its person (Codex review of PR 59/60, P1)"

### What I did
- `pkg/identity/delegates.go` `mintHeld`, which `Mint`, `StartPairing` and so `delegate new`, `delegate pair` and `use('agents').pair` all share: each app's claims value must start with `{` and be valid JSON. Anything else gets a `MintError{invalid_argument, "the claims for <app> are <shape>, not a JSON object", Fix: "give them as an object of the app's own fields, --claims <app>='{"…":…}' …, or leave them out"}`. `claimsShape` names the shape (null, a list, a string, a number, a boolean).
- `pkg/actor/actor.go`: `ViaDelegate.Claimed []bool` (`json:"claimed"`) is filled in `viaOf` from whether `l.Claims[app]` has the key. `claimsOf` now returns the nearest link that has the key, whatever its value (before, it used `ok && len(c) > 0`). That matches `commands.chainClaims`, which already let a present key override.
- `apps/grove/lib/ops.js`: `identify` uses `dlg.claimed.some(Boolean)` where it used `v.claims`. `identity` builds its links from `chain`/`claims`/`claimed`, keeping the claimed ones (before, `.filter(x => x.c)` dropped null, `""`, `false` and `0`). It also reads the nearest claimed link's claims itself instead of `v.claims`, so the Grove fix does not depend on `claimsOf`.
- Grove test helper `asDelegate` (`apps/grove/test/ops.test.cjs`) now mirrors slop: `claimed` is `'grove' in DELEGATES[d]`, and `mint(L, id, { grove: null })` is a claimed null link.
- Tests: `pkg/identity` TestMint (5 shapes refused, `{}` accepted, since slop does not read contents); `pkg/actor` TestViaOf (expectations gain `claimed`) and the new TestNullClaimsAreClaimed; the new `pkg/host/grove_claims_test.go` TestNullGroveClaimsAreNotAPerson; the new Grove test "Grove claims that are not claims make an invalid identity, never a person" (null, [], '', false, 0, {}, 'coordinator'; a claim-less leaf under a null link; a null root; a plain chain is still a person).
- Docs: `pkg/apptypes/actor.d.ts` (`claimed`, and a note on `claims`), `slop help actors` (40-actors.md), `slop help access-control`, `slop help grove` (02-grove.md), the Grove README, and the `delegate new` claims field description.

### Why
- Grove can only be fixed if slop shows it whether a link has the key. Without a presence signal, a stored `null` and a missing key look the same to the actor, so a Grove-only fix cannot hold for rows stored before mint validation, and the brief required that it hold. The alternatives I rejected: replacing stored null with something like `{}` (slop would be inventing claims), changing what "no claims" looks like in `claims` (breaks the documented "null where a link has none"), or refusing such delegates at authentication (Grove would never see them, but the brief wanted Grove to treat them as invalid identities).
- `claimsOf` choice, as the brief asked me to document it: a present key always wins, null included. A null link therefore hides its parents' claims from `ctx.visitor.claims`, so an app that ignores `claimed` still cannot pick up the parent's wider claims through it. Grove does not rely on this either way.

### What worked
- Grove suite: 31/31 at commit 1, then 33/33. Full Go suite (`GOWORK=off go test -tags sqlite_fts5 -count=1 ./...`) passed at commit 1 (about 94 s wall time) and again at the final tree. gofmt clean; `go vet ./...` clean; untagged `go build ./...` ok; `internal/archtest` ok.
- Without-fix runs (each fix reverted alone, then restored with `git apply`):
  - Mint validation reverted, `go test ./pkg/host -run TestNullGroveClaimsAreNotAPerson`:
    ```
    --- FAIL: TestNullGroveClaimsAreNotAPerson (0.24s)
        grove_claims_test.go:23: delegate.new map[claims:grove=null hours:2 name:escape]: want invalid_argument, got 200 map[result:map[conduct:the agent acts only as this delegate: …
    ```
    and `go test ./pkg/identity -run TestMint`:
    ```
    delegates_test.go:202: {Stores:[] MaxLevel:owner Effects:write Admin:false Expires:0 Budget:-1 CanDelegate:false}: want invalid_argument "the claims for grove are null, not a JSON object", got <nil>
    ```
  - Grove `ops.js` reverted (slop's `claimed` in place), the host test shows the exploit itself:
    ```
    grove_claims_test.go:44: lab whoami with null Grove claims: {"adopt":"no: …","delegate":"dlg_e946268bd89a7233fcca197f","id":"usr_80a4b6899c98a0658c10e22a","kind":"person","label":"ada","role":"person","session":false,"via":"http:dlg_e946268bd89a7233fcca197f"}
    grove_claims_test.go:49: q add with null Grove claims: 200 map[result:map[output:glaze result:map[flags: flags_note: id:ESC parent:CW state:idea state_note: title:escaped]]]
    grove_claims_test.go:52: a delegate with null Grove claims added a question: [{"flags":"",…,"id":"CW",…
    ```
    and the Grove node test:
    ```
    ✖ Grove claims that are not claims make an invalid identity, never a person (2.927607ms)
      AssertionError [ERR_ASSERTION]: null
      + actual - expected
      + 'person'
      - 'identity'
          at TestContext.<anonymous> (…/apps/grove/test/ops.test.cjs:758:12)
    ```

### What didn't work
- No failures beyond the intended without-fix runs. One self-inflicted gofmt issue: adding `"encoding/json"` with sed after `"context"` in `delegates_test.go` put it out of import order. `gofmt -w` fixed it.

### What I learned
- The finding said "`if (dlg && v.claims)` is falsy for null". That is true, but it is only the visible symptom. `via.delegate.claims` could not express "present but null" at all, so the brief's "any link carries a Grove key" could not be computed from what slop showed. `false`, `0` and `""` were never ambiguous on the wire, but the old `.filter(x => x.c)` dropped them too, so they were the same escape.
- `use('agents').pair` already refused non-object claims at its JS-argument layer, and `claims: null` there means "no claims" (skipped). Only `delegate new` / `delegate pair` (the `app=json` string form and the object form) let null through.

### What was tricky to build
- Making the Grove fix independent of `claimsOf`. `identity()` used `v.claims` (nearest by slop's rule) for role, scope and disclosure. Under the old `claimsOf` (`len(c) > 0`) a null link was a present key, so `v.claims` was raw `null`. Under other rules it could have been a parent's claims while the chain check flagged the child. Reading the nearest claimed link's value from `via.delegate.claims` itself keeps role, scope and the `invalid` reason on the same link.
- The test helper had to mirror slop exactly. `'grove' in DELEGATES[d]` separates `{ parent }` (no key: a person, or the parent's identity) from `{ grove: null }` (a claimed null link).

### What warrants a second pair of eyes
- `ViaDelegate.Claimed` is new runtime API surface (`actor.d.ts`, drift test). Is a parallel boolean array the right shape, or would per-link objects be better? Per-link objects would be a larger break.
- Is the object check strict enough? A value must start with `{` after trimming and be valid JSON. `{}` is accepted (slop does not read contents), and Grove treats `{}` as invalid (no role).
- An invalid identity whose nearest claims are not an object gets `scope` = whole lab and `role: 'invalid'`. Every write is refused before scope matters (`authorize` checks `invalid` first). Reads are at store level anyway.

### What should be done in the future
- Other apps that read `ctx.visitor.claims` truthiness should switch to `via.delegate.claimed`. Today only Grove gives claims meaning.
- Optionally list stored delegates whose claims are not objects (a one-off SQL audit on staging/prod: `SELECT id, claims FROM delegates WHERE claims IS NOT NULL`, with each app's value checked) and re-mint them.

### Code review instructions
- Start with `apps/grove/lib/ops.js` `identify`/`identity`, then `pkg/actor/actor.go` `viaOf`/`claimsOf`, then `pkg/identity/delegates.go` `mintHeld` (the claims loop) and `claimsShape`.
- Validate: `cd /home/manuel/code/wesen/slop-worktrees/slop3-028 && node --test apps/grove/test/ops.test.cjs && GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/host -run 'TestNullGroveClaims|TestActorTypesDrift' ./pkg/actor ./pkg/identity`.

### Technical details
- Wire shape: `ctx.visitor.via.delegate = { id, name, parent, chain: [ids], claims: [json|null], claimed: [bool] }`. For a coordinator → null-worker chain: `"claims":[{"role":"coordinator"},null],"claimed":[true,true]`.
- Refusal: `invalid_argument: the claims for grove are null, not a JSON object`, fix `give them as an object of the app's own fields, --claims grove='{"…":…}' (slop help grove, when the app has a help page, says which), or leave them out`.
- Grove's invalid reason for a null link: `<dlg id>: Grove claims are an object {role, questions, …}`, shown by `lab whoami` as `invalid`. Writes fail with `permission_denied: <label>'s Grove claims do not hold: …`.

## Step 2: P2, question.put reparenting and link.rm without a scope check

The two P2 findings are both Grove scope checks, so they went in one
commit. For an existing question, `question.put` authorized
`covers(fields.parent || q.parent || id) || covers(id)`. That let a
coordinator scoped to T6 overwrite T7 and move it under T6 just by putting
`parent: 'T6'` in the set. Now an existing question is authorized where it
is (the question itself, or its current parent, is in scope). If `parent`
changes, the destination must also be in scope; moving to the top level
(`parent: null`) needs a whole-lab scope. New questions are unchanged.
`link.rm` now refuses an identity a link whose origin is outside its
questions, with `link.add`'s message and the `beyondScope` fix.

Both tests were written first and failed on the unfixed code. Both pass
with the fix.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Fix the two P2 findings with tests that fail without the fixes.
**Inferred user intent:** Identities cannot change the lab outside their questions through question.put or link.rm.
**Commit (code):** c09090a — "Grove: an identity changes a question where it is now and moves it only inside its questions; link.rm checks the origin as link.add does (Codex review of PR 59/60, P2 x2)"

### What I did
- `apps/grove/lib/rules.js` `questionPut`: the identity branch is split into a new case (as before) and an existing case: current position, then destination when `'parent' in fields && fields.parent !== q.parent`. The refusal text now also says "and everything under them" for a subtree scope, as `recordAdd`'s does.
- `rules.js` `linkRm`: after the not_found check, `!covers(L, who.scope, a.origin)` → `permission_denied` with `beyondScope(who, a.origin)`.
- Tests in `apps/grove/test/ops.test.cjs`: "question.put moves a question only from and to the identity's questions" covers outside moved in (the Codex case), outside in place, inside moved out, inside moved to the top, inside staying, a new question under T6, a new one under T7, and a whole-lab coordinator moving to T6 and to the top. "link.rm removes only links that start from the identity's questions" covers an out-of-scope origin refused with the link kept, and an in-scope one removed.
- `slop help grove` (02-grove.md) says both rules.

### Why
- The current position has to come first. Otherwise the destination check alone (which is what the old `fields.parent || …` did) authorizes the move itself. The destination check is separate so an identity cannot move one of its own questions out of its scope either.

### What worked
- Grove 33/33; full Go suite, gofmt and vet green at the final tree (c09090a).
- Without the fix (tests written before the change):
  ```
  ✖ question.put moves a question only from and to the identity's questions (3.732982ms)
    AssertionError [ERR_ASSERTION]: Missing expected exception.
        at fixOf (…/apps/grove/test/ops.test.cjs:274:37)
        at TestContext.<anonymous> (…/apps/grove/test/ops.test.cjs:786:3)
  ✖ link.rm removes only links that start from the identity's questions (0.935019ms)
    AssertionError [ERR_ASSERTION]: Missing expected exception.
        at fixOf (…/apps/grove/test/ops.test.cjs:274:37)
        at TestContext.<anonymous> (…/apps/grove/test/ops.test.cjs:805:3)
  ```
  Line 786 is `co.question('T7', { parent: 'T6', title: 'mine now' })`; line 805 is `co.unlink('T7', 'uses', 'T')`.

### What didn't work
- My first destination check used `fields.parent && covers(…)`, which would have refused a whole-lab coordinator a move to the top level, a change from before. I switched to `covers(L, scope, null)`, which is true only for an empty scope (`path(L, null)` is `[]`), and gave the top-level case its own message and fix (`give T6a a parent among them, or a person moves it`).

### What I learned
- `covers` with a null question is already the right "top level" rule: true for a whole-lab scope, false otherwise.

### What was tricky to build
- Splitting the two commits so each was green. I saved the full `rules.js`, test file and 02-grove.md to the scratchpad, reverted the P2 parts, committed P1 after a full suite run, then restored the files and committed P2.

### What warrants a second pair of eyes
- `linkRm` checks scope after `not_found`, so an out-of-scope identity learns whether a link exists. It can read links anyway (`links` is a read).
- Editing an existing question under one of the identity's questions (current parent in scope, not subtree) is still allowed, as before. Only the move is newly constrained.

### What should be done in the future
- N/A

### Code review instructions
- `apps/grove/lib/rules.js` `questionPut` (identity block) and `linkRm`; the two new tests at the end of `apps/grove/test/ops.test.cjs`.
- `node --test apps/grove/test/ops.test.cjs`.

### Technical details
- Refusals: `T7 is outside coordinator's questions (T6)` with fix `ask the person who paired or minted you for a delegate whose Grove claims include T7: …`; `coordinator cannot move T6a to the lab's top level: its questions are T6` with fix `give T6a a parent among them, or a person moves it`; `T7 is outside coordinator's questions (T6): a link starts from one of them`.
