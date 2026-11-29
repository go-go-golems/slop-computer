---
Title: 'Diary: slice C1, no more rebuilding'
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/actor/manager.go
      Note: selfEvent, VisitorOf, Call with the principal
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/actor/modules.go
      Note: Principal, Self, viaBinding, storesModule
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/actors/modules.go
      Note: the one module bridge
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/pages/actors.go
      Note: resumeView
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/pages/views.go
      Note: openView keeps the ref; viewOf closes ended views
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/one_principal_test.go
      Note: the slice's host tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/authenticate.go
      Note: Resume
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T19:42:36.059915833-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice C1, no more rebuilding

This is the diary of the subagent that implemented slice C1 of SLOP3-028: page views keep their credential and resume it on every call, actor events keep the `access.Principal` they were started with, one module bridge for `use('system')`, `use('workshop')` and `use('platform')`, `a.Self()` with its cause, and `use('stores')` acting as the caller by default. The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, on top of slice B (`063fadc`). Nothing was pushed.

## Step 1: Read the guide, the slice diaries and the code; settle the open choices

I read the guide sections the brief names (4, 5.1, 7.3, 8.5, 9.3, 9.4, 10.4, 10.5, 12 phase 4, 13), the diaries of slices A and B (`reference/10`, `reference/11`), the derivation evidence (`reference/06`, all of sections 1-8), and the code: `pkg/rt/views.go`, `pkg/doors/pages/{actors,views,live,embed,registry,space,storesrpc}.go`, `pkg/actor/{actor,manager,modules,sysreact,catalog}.go`, `pkg/doors/actors/{modules,platform,modworkshop}.go`, `pkg/store/{store,turn,files}.go`, `pkg/identity/{authenticate,delegates,sessions}.go`, and the tests the brief names. The point was to find the choices the guide leaves open before editing, because the slice crosses four packages and the actor runtime's event model.

Reading turned up four conflicts between the guide's sketches and the code or the tests the brief says to keep; each is settled below and none needed to stop the work.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for slice C1 (a subagent task, not a user message). Its operative parts: "Your slice (C1): stop rebuilding principals at runtime. 1. Views keep the credential. A page view ... stores a reference to the credential it was opened with ... Each runtime call resumes it with an `identity.Resume(ref)` ... `viewPrincipal` and `ActingApp` resume instead of `PersonAs`. ... a delegate can now open a view and an embed (remove the \"a view would not keep the token's scopes\" refusals in `pages/embed.go`) ... 2. The actor runtime keeps the event's Principal. ... Expose it to Go code as `a.Principal()`. ... `VisitorOf` becomes a projection of the principal; no function turns a Visitor back into a Principal. 3. One module bridge. ... Delete `actAs`, `withChain` and the platform rebuild. Trusted reads with nobody behind the event keep today's behavior for now ... 4. `a.Self()` and its cause. ... Record the cause in the store log/`Who` and show it to callees ... add a `cause` field to the Visitor projection, omitted when empty). 5. Store-to-store calls default to the caller. ... `.call(action, args, {as: 'self'})` acts as `a.Self()` ... The actor's own `db` reads of other stores ... act as the app's store via `a.Self()` ... 6. Tests (pkg/host) ..." plus the out-of-scope list (permits, `store.Do(permit)`, removing `store.Who`, unexported fields, minters, `access.WhatIf`, `KernelCodeRight`, grant issuers, invites, trust delegates, renamed via kinds, claims, pairing), the rules (no compatibility layers; green and gofmt at each commit; stop after two failed fixes of one error) and the diary requirement.
**Assistant interpretation:** Make every runtime principal a derivation of an authenticated one (or the store itself), with views, actor events, modules and store calls carrying it instead of rebuilding from an id.
**Inferred user intent:** Close the by-reading findings of guide 5.1 and the rebuild class of bugs (5.1's escalation) structurally, so the later slices (permits, opaque fields) only have to make the remaining rebuilds uncompilable.

### What I did
- `sed -n 259,360p`, `392,730p`, `810,870p`, `960,1100p` of the guide; `cat` of `reference/10`, `reference/11`, `reference/06`.
- `go list -f '{{join .Imports " "}}' ./pkg/rt ./pkg/access ./pkg/identity ./pkg/actor ...` to see what may import what (`access` imports `rt`, so `rt.View` cannot hold an `access` type by name).
- `grep -rn 'viewPrincipal\|ActingApp\|PersonAs\|v\.User\b' --include='*.go' pkg cmd`; `grep -n 'visitor:' pkg/actor/*.go`; `grep -rln "use('stores')" pkg apps`.

### Why
- The conflicts below decide the shape of several files; settling them first avoided rewriting the stores module and the bridge twice.

### What worked
- The rebuild sites the brief names are few in code: `viewPrincipal`, `ActingApp`, `storeTitle` (#9), `actAs`/`withChain`, `platformModule`, the hand-built store-call Visitor and `storeVisitor`. `preview.go` (#11) is the only `PersonAs` caller outside this slice.

### What didn't work
- My first grep ran in zsh with an unquoted `--include=*.go`: `(eval):1: no matches found: --include=*.go` (the same slip slice A's diary records). Quoting fixed it.

### What I learned
- `rt.SetBinding` stores level `view` for every binding, and `bind.set` refuses `--level` without `--prefix` ("only an alias in the pages' db has a level"). So "the binding's level if one is set" can only mean a binding with a prefix: capping every store call at `view` would break every action that requires `interact`.
- `TestAlarmPlatformActsAsStore` asserts that an alarm may `platform.grants.set` with `store:pf`'s own grants, while guide 9.3's pseudocode refuses any module write by a store subject.
- `TestStoresOpenRechecks` is called by an admin, who holds admin on every store; with the caller as default its kept handle would keep reading after the grant to `store:reader` is removed.

### What was tricky to build
- N/A at this step.

### What warrants a second pair of eyes
- The decisions taken here (each also written where it is implemented):
  1. **Where the credential lives in a view.** `rt.View.Cred` is an `rt.Credential` (an interface with `ID()`), holding an `access.Ref` for a page's view and the event's `access.Principal` for an actor's turn view (`KindActor`); `rt` cannot name either type. `View.User` stays as the subject id (rules, rooms, payers read it).
  2. **The store-write refusal applies to trusted modules only.** Through `use('platform')` a store subject keeps today's behaviour: it acts with the grants made to `store:<id>`, and may write with them (`TestAlarmPlatformActsAsStore`). Through `system`/`workshop` a store subject may only read, and `Trusted` is set only when the subject is the actor's own store (nobody behind the event).
  3. **The binding caps the transient link only with a prefix** (see What I learned).
  4. **`{as: 'self'}` is not capped by the binding.** The brief says "today's behavior: the store's own grants"; guide 9.4 says `Binding.Level` caps it too. I followed the brief.
  5. **The actor's own `db` reads of other stores use `a.Principal()`**, which is `a.Self()` for alarms, reactors and setup. For a person's event they stay the person's (today's documented rule, SLOP3-009: "what that person could read through a page of this app, no more"), now within their delegate's limits. Reading as the store for a person's event would let Bea read what only `store:S` was granted (the confused deputy 10.5 warns of), so I read the brief's "act as the app's store via a.Self()" together with its parenthetical (the store-visitor case that read as nobody).
  6. **The cause** is a string on `access.Principal` (`Cause`, the id; provenance, never authority) and on the Visitor (`cause`, omitted when empty), and a new `_log.cause` column (added to existing stores by `ALTER TABLE` on open). An action's own-store writes keep `Who.ID` = the person (as `slop_principal()` and `_docs.by` expect), with no cause; a store acting as itself logs `store:<id>` with its cause. A reactor's cause is the commit that woke it; a system reactor has none (its entries name their own principals).
  7. **`TestStoresOpenRechecks` and the other tests of store grants say `{as: 'self'}`**; their assertions are unchanged.

### What should be done in the future
- N/A.

### Code review instructions
- Nothing to review yet.

### Technical details
- Guide 9.3's pseudocode is the contract for the bridge, 9.4's trace for store calls, 10.4 for refs.

## Step 2: Views keep the credential; events keep the principal; one bridge; stores as the caller

I implemented points 1-5 of the brief in one pass, because the call signatures tie them together: `Manager.Call` and `Serve` now take the principal beside the visitor, and the page door must pass the resumed principal. The tree built after the edits; the first full run failed in eight `pkg/host` tests, all expected consequences of the two intended behaviour changes (store calls as the caller, delegates opening embeds). After updating them the suite was green and I committed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Points 1-5 of the brief.
**Inferred user intent:** No runtime rebuild of a principal from an id in views, modules or store calls.
**Commit (code):** ef3452f — "views resume their credential; actor events keep their principal; one module bridge; use('stores') as the caller (SLOP3-028 slice C1)"

### What I did
- `pkg/access/principal.go`: `Ref{Subject, Kind, SessionID, Chain}` and `Principal.Ref()` (false for a store, the kernel, or a chain with a transient link); `Principal.Cause`; `IsSession()` is false for a session narrowed by a transient link; `Token()` names the credential's own delegate, not the chain's last (transient) link.
- `pkg/identity`: `bearer` split into `bearer` + `chainOf`; `Accounts.Resume(ctx, ref)`: a session must be live and the same person's, a delegate chain the same ids and all live, the person present and not disabled; otherwise `ErrUnauthenticated`. Resume writes nothing (no `last_used_at`).
- `pkg/rt/views.go`: `Credential` interface and `View.Cred`.
- `pkg/doors/pages`: `resumeView`/`viewPrincipal` (an `access.Ref` resumes, `Via("page")`; an `access.Principal` is the actor's event principal); `openView` stores `p.Ref()` and refuses a principal without one; `viewOf` closes a view whose credential ended ("the session or delegate it was opened with ended"); `siteLogout` closes the session's views at once; `newGuest` sets the new session's id; `ActingApp` is `viewPrincipal(...).Through("app:"+app)`; `storeTitle` takes the principal (rebuild #9 gone); `embed.go` lost `tokenEmbed` and its three refusals.
- `pkg/actor`: `event.principal`; `continueWith` and `Later` copy it; `a.Principal()`, `a.Self()`, `selfPrincipal`, `Manager.selfEvent` (setup, alarms, reactors, system reactors; `storeVisitor` deleted); `Manager.Call(..., p, vis, via)` and `Serve(..., p, vis)`; `VisitorOf` sets `Cause` and a store's `Payer`; `Visitor.Chain` deleted, `Visitor.Cause` added; `credOf` reports `token` for a chain with a transient link; `dbView` sets `Cred: a.Principal()`.
- `use('stores')` (`pkg/actor/modules.go`): `asSelf(opts)`, `viaBinding(b)` (a transient `Delegate` held by the store, `Stores: [target]`, `MaxLevel` the binding's level when it has a prefix, `Limits.Meet(p.Limits())` so `Narrow` accepts it, then `Through("store:"+S)`); `open(alias, {as})`, `call(action, args, {as})`; the handle derives its principal in each turn, so a kept handle acts for each event's caller; the callee gets `VisitorOf(me, target)`.
- `pkg/doors/actors`: `bridge(a, module, op, effect)` replaces `actAs`, `withChain` and the platform rebuild; `callVerb`, `platformModule` and the six workshop extras use it; the extras' own trust checks are gone (the bridge checks once).
- `pkg/store`: `Who.Cause`, `Commit.Cause`, `_log.cause` (schema and `addLogCause`), `Log` reads it.
- Apps relying on their own grants: `apps/blocks-site/actor.js`, `apps/catalog-shelf/actor.js`, `apps/catalog-curator/actor.js` open with `{as: 'self'}` (comments in `blocks-site/lib/fold.js`, `catalog-data/actor.js`). Docs: `pkg/doc/topics/40-actors.md` ("Calls between stores"), `21-capability-db.md`, `pkg/apptypes/actor.d.ts` (`open`/`call` options, `Visitor.cause`, `via.kind` wording).

### Why
- One commit: splitting views from events would have needed an intermediate where the actor's turn view had no credential, reading other stores as nobody for every event.

### What worked
- `GOWORK=off go build -tags sqlite_fts5 ./...` clean after three import fixes; `GOWORK=off go vet -tags sqlite_fts5 ./...` then found only the test callers of `Call`.
- After the test updates, `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...`: every package ok (`pkg/host` 39.4 s).

### What didn't work
- `go build`: `pkg/doors/pages/storesrpc.go:67:50: undefined: access` and `pkg/doors/pages/views.go:249:60: undefined: identity` (missing imports).
- `go vet`: `pkg/host/actor_bench_test.go:46:62: not enough arguments in call to h.a.Call`; my `sed` for the second call matched the first line too and produced `too many arguments in call to h.a.Call` (`access.Principal{}, access.Principal{}`); fixed by hand.
- First full run, `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...`:
  ```
  --- FAIL: TestActors            actors_test.go:223: actor.call map[action:catalog store:tracker]: want permission_denied, got 200 map[result:map[name:A]]
  --- FAIL: TestStoresOpenRechecks authority_test.go:372: actor.call map[action:read store:reader]: want permission_denied, got 200 map[result:true]
  --- FAIL: TestBenchInstances    bench_test.go:214: actor.call map[action:embed ...]: want not_granted, got 200 map[result:map[caps:... secret:slv_…]]
  --- FAIL: TestBlocksSiteLibs    blocks_site_libs_test.go:73: actor.call map[action:render ...]: want permission_denied, got 200
  --- FAIL: TestBlocksSitePublish blocks_site_publish_test.go:58: the reader does not show the edit
  --- FAIL: TestBlocksSiteReader  blocks_site_reader_test.go:47: home = 503
  --- FAIL: TestBlocksSiteUploads blocks_site_uploads_test.go:74: home without shared uploads:
  --- FAIL: TestCatalogCuratorApp catalog_curator_test.go:28: actor.call map[action:catalog store:catalog-curator]: want permission_denied, got 200
  --- FAIL: TestEmbeddedViews     devloop_test.go:336: actor.call map[action:embed ...]: want not_granted, got 200
  --- FAIL: TestStoresModuleReadsByRules serving_test.go:207: a store at view read past the target's rules: map[all:[notes/open notes/secret] secret:true]
  ```
  Each "got 200" is an admin caller now reading as themselves (admin everywhere) where the test checks the store's grant; the blocks-site failures are its reader on a live host (a guest with no access to the workspace). Fix: `{as: 'self'}` in the apps and in the test actors; the two embed assertions now check that a delegate's embed and renew succeed.

### What I learned
- `TestBlocksSiteReader`'s `home = 503` is how a route error surfaces through the site: the actor threw `permission_denied` on `stores.open('source')` for the guest.

### What was tricky to build
- **The handle outlives its turn.** `stores.open` returns an object an actor may keep in a module-level variable (`readerActor` does). The principal must come from the turn in progress on each use, not from the turn that opened it, or a kept handle would act for whoever opened it. `fresh(self)` computes `who(self)` inside the calling turn.
- **`Narrow` and transient links.** `Narrow` refuses limits wider than the principal's, so the link's limits are `lim.Meet(p.Limits())`; with no ID, `Narrow` keeps the credential (a session stays `CredSession` with a one-link chain), which is why `credOf` and `IsSession` now look at the chain.
- **Self's cause.** `a.Self()` inside an event that is already the store itself (a reactor) keeps that event's cause instead of naming itself; `selfPrincipal` drops a cause equal to the store.

### What warrants a second pair of eyes
- `Resume` runs on every view call (two queries for a session, up to `maxChain`+1 for a delegate). The epoch cache does not cover it, by design: sign-out does not move the epoch (sessions are written outside `Tx`).
- `viewOf` closes a view only on `ErrUnauthenticated`; any other error refuses that call and keeps the view.
- `VisitorOf` now gives a store visitor a payer, so a callee called `{as: 'self'}` may sample, charged to the calling store (it needs the callee app's `@store` cell and an LLM row for `store:<caller>`). Before, the hand-built store-call Visitor had no payer and could not sample. This follows "the subject pays" (guide 7.5 rule 5).
- `actor.call --as` still builds the person's principal with `subjectPrincipal` (root switch #5, D8's `identity.As` is a later slice); modules under `--as` act with it, as `actAs` did.

### What should be done in the future
- Preview rows still keep only a person id (`pages/preview.go`, the last `PersonAs` caller).

### Code review instructions
- Start at `pkg/actor/modules.go` (`Principal`, `Self`, `selfPrincipal`, `viaBinding`, `storesModule`), then `pkg/doors/actors/modules.go` (`bridge`), `pkg/actor/manager.go` (`selfEvent`, `VisitorOf`, `credOf`, `Call`), `pkg/identity/authenticate.go` (`Resume`), `pkg/doors/pages/actors.go` (`resumeView`) and `views.go` (`openView`, `viewOf`).
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/host -run 'Stores|Embed|Bench|Blocks|Catalog|Actors|Visitor|Alarm|Trust'`.

### Technical details
- Transient link for `S` calling through alias `crm` → `C`: `Delegate{ID: "", Name: "S via crm", IssuedBy: "store:S", Subject: p.Subject, Holder: {store, S}, Limits: {Stores: [C], MaxLevel: owner | binding level (prefix only), Effects: govern, Admin: true, Budget: -1, CanDelegate: false}.Meet(p.Limits())}`, then `Through("store:S")`; the callee's event via stays `store:S` (door `actor`).

## Step 3: The tests the brief asks for, and two fixes they forced

I added `pkg/host/one_principal_test.go` (seven tests) and `TestResume` in `pkg/identity/delegates_test.go`. Writing them exposed two gaps in Step 2's stores module: a handle opened as the caller checked the caller's access at `open`, so `open(alias).call(action, args, {as: 'self'})` could never run for a caller without access to the target (the brief's spelling of the self call); and a read-only delegate behind an event could call another store's action, which `actor.call` (Effect write) would refuse it. Both are fixed in the same commit as the tests. Every new regression test was checked against a mutation that undoes its fix.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Point 6 of the brief: regressions for guide 5.1's two by-reading findings, read-only delegates through every path, store calls by default and as self with the cause, sign-out, a delegate's view.
**Inferred user intent:** Evidence for each behaviour the slice changes, in tests that fail if the change is undone.
**Commit (code):** 0dc0d04 — "actors, host, identity: tests for resumed views, store calls as the caller, the two by-reading findings, read-only delegates (SLOP3-028 slice C1)"

### What I did
- `TestViewsEndWithTheirSession`: logout closes the view at once ("signed out"); deleting the session row (no epoch move) closes it on the next call ("ended").
- `TestDelegateViewKeepsItsLimits`: through `devbench` (trusted with workshop) the admin's own delegate gets an owner's embed whose `slop.call tables` (no `requires`: admin) works; a `delegate.new --level view` child gets a `view` embed whose `tables` call is `permission_denied`; after `delegate.rm` the view answers nothing.
- `TestStoreCallsActAsTheCaller`: caller `s` (alias `c`), callee `c`. Without grants all four actions are refused, the default's message says "as the caller"; with `store:s view` on `c`, `{as: 'self'}` gives `{id: store:s, cause: <bea>, kind: store, door: actor, level: view}` and the callee's log entry `principal store:s, cause <bea>`, while the default is still refused; with Bea's own grant the default gives `{id: <bea>, kind: token, door: actor}`; the callee's `sample` charges Bea (`llm.usage` used rises).
- `TestStoreCallDoesNotLendTheCalleeTrust` (finding 1): `tool` trusted with system lists people for the admin directly, but not for `store:s` calling it `{as: 'self'}`.
- `TestStoreReadsOtherStoresAsItself` (finding 2): an alarm of `dash` reads `contacts/c1` through a prefix alias into `crm`: false without a grant, true with `store:dash view`.
- `TestReadOnlyDelegateWritesNothing`: a `delegate.new --effects read` is refused a write step in `eval` and `app.verb`, and from GET routes on an API mount (`apiToken`) a `system.grants.set`, a `platform.stores.create` and a `stores.open('c').call('note')`; its read through `use('stores')` works; the admin's own delegate's platform and stores writes work.
- `TestReactorCause`: a reactor woken by Bea's action sees `{id: store:rx, cause: <bea>}` and logs `principal store:rx, cause <bea>, via reactor`.
- `TestResume` (pkg/identity): nobody; a session (and its refusal for another subject, after `DeleteSession`, for a disabled person); a two-link delegate chain (and its refusal for a different chain, after revoking the root); a transient link has no ref.
- `pkg/actor/modules.go`: no check at `open` (each use checks, `rev()` included); `call` refuses a caller whose limits do not reach write ("this token lacks the write scope (calling c's action note may write)").
- Docs: `40-actors.md` (a call needs a caller who may write); `TestEmbeddedViews`'s comment.
- `scripts/09-slice-c1-mutations/mutate.sh` and its output `mutate.out`.

### Why
- The read-only rule for calls: the guide (8.4) keeps `actor.call` a write "because an action may write as the actor"; a default store call is the same thing done on the caller's behalf, so the same rule applies. Reads through the handle stay allowed.

### What worked
- Mutations (`mutate.out`): trust lent to any store → `store:s listed people with the tool's trust: map[n:1]`; the turn view without `Cred` → `with view granted to store:dash, its alarm reads crm: false`; the write rule off → `a read-only delegate wrote through stores: map[ok:true]`; `viewOf`'s resume check off → `a view whose session ended: map[error:map[code:revoked message:the view is closed or expired]]`; `resumeView` rebuilt with `PersonAs` → `a view-only delegate's view called an admin action: map[result:[notes]]`.
- Final: `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` exit 0, 30 packages ok, `pkg/host` 47.1 s; `GOWORK=off go vet -tags sqlite_fts5 ./...` clean; `GOWORK=off go build ./...` (no tag) builds; `gofmt -l pkg cmd internal` empty; `node --test test/ops.test.cjs` in `apps/grove`: pass 8, fail 0.

### What didn't work
- First run of the new tests: `one_principal_test.go:191: as self: map[code:permission_denied message:usr_4297… cannot read c through c (as the caller; {as: 'self'} reads with the store's own grants)]` — the open-time check (see above).
- `pkg/identity/delegates_test.go:421:35: not enough arguments in call to a.SetRole` (it takes the acting admin and a via); fixed.
- `TestStoreReadsOtherStoresAsItself` was flaky: `alarm.fire map[name:look store:dash]: 404 map[error:map[code:not_found message:dash has no alarm "look"; slop alarm ls dash lists them]]` in 1 of 3 runs. `alarm.fire` reads `_alarms` through the store's read-only connection right after the push; the other alarm tests make calls in between. An `actor.call ping` before the first fire fixed it (`-count=20`: 0 failures, and 0 for `TestAlarmPlatformActsAsStore`). I did not investigate the read-after-push visibility itself; it predates this slice.
- `gofmt -l` flagged the new test file (one long closure); `gofmt -w`.
- `node --test test/` in `apps/grove` reports one failing "test" (the directory invocation, as slice B's diary notes); the file itself passes.

### What I learned
- With the resume check disabled, `viewOf` still refuses the call (any `resumeView` error returns nil), only without closing the view; the test's message check is what tells the two apart.

### What was tricky to build
- Reaching an actor with a read-only delegate: `actor.call` is a write, so the test goes through GET routes on an API mount with the `apiToken` middleware, the path guide 5.1 names.
- `use('system')`'s write is a govern verb; for the read-only delegate the bridge's `Verbs.Check` refuses it before any confirmation is asked, which is the refusal the test sees. For the admin it would ask for a confirmation, so the admin's positive control covers only platform and stores.

### What warrants a second pair of eyes
- The new rule that a default store call needs write effect (not in the guide's text; derived from 8.4).
- `TestDelegateViewKeepsItsLimits` opens the embed's RPC on `origin + "/v/"`, building the view map the `rpc` helper expects by hand.

### What should be done in the future
- The `alarm.fire`-after-push visibility (above), if it shows up elsewhere.

### Code review instructions
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/host -run 'TestViewsEnd|TestDelegateView|TestStoreCall|TestStoreReads|TestReadOnlyDelegate|TestReactorCause' -v` and `./pkg/identity -run TestResume -v`.
- `scripts/09-slice-c1-mutations/mutate.sh` from the worktree root.

### Technical details
- Commits on `task/slop3-028-one-principal` after slice B: ef3452f, 0dc0d04.

## Step 4: What this slice leaves for later

A short inventory, so the next slice starts from facts rather than this diary's prose.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The report's "deferred or questionable" items.
**Inferred user intent:** A clean handoff.

### What I did
- `grep -rn 'PersonAs' --include='*.go' pkg cmd` (non-test): only `pages/preview.go` and its definition in `web.go`.

### Why
- N/A.

### What worked
- N/A.

### What didn't work
- No failures in this step.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Rebuild sites left, by `reference/06` §6 number: #11 preview (`PersonAs(pv.Person)`), #18 `subjectPrincipal` for `explain --subject` and `actor.call --as` (D8, `identity.As`), #19/#20 audience-only lookups, #21 the dead-link check, #23 `serveBoundAsset`'s store principal, the doors' `newGuest` (`access.PersonPrincipal` with the new session id).
- Trust for a store's own events is still `Principal.Trusted` (trust delegates come later); `a.Self()` is spelled in Go, while the manager builds self events with the same `selfPrincipal`.

### What should be done in the future
- Slice C2 and later per the brief's out-of-scope list; `{as: 'self'}` capped by `Binding.Level` (guide 9.4) if the maintainers want it.

### Code review instructions
- N/A.

### Technical details
- N/A.
