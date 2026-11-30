---
Title: 'Diary: slice C2, permits, opaque principals and minters'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/internal/archtest/roots_test.go
      Note: roots-are-few and escape-hatch rules
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/accesstest/accesstest.go
      Note: test minters, principals, permits
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/minter.go
      Note: Minter, NewMinters, Root, Trust
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/permit.go
      Note: Permit, Op, Decide
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/principal.go
      Note: opaque Principal, Delegate, Ref; Link; nobody
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/whatif.go
      Note: WhatIf and the Explain methods
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/host.go
      Note: 'Open: the one NewMinters call'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/one_principal_c2_test.go
      Note: the slice's host tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/as.go
      Note: identity.As for actor.call --as
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/refs.go
      Note: Seal and ResumeSealed for previews
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/store/turn.go
      Note: Do takes a permit; ErrNoPermit, ErrReadOnly
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T20:34:46.645875898-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice C2, permits, opaque principals and minters

This is the diary of the subagent that implemented slice C2 of SLOP3-028: the last rebuilds of a principal from an id, `identity.As` for `actor.call --as`, permits that the store requires for every write, an opaque `access.Principal` whose roots only minters make, and an architecture test that keeps it that way. The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, on top of slice C1 (`0dc0d04`). Nothing was pushed.

## Step 1: Read the guide, the slice diaries and the code; settle what the guide leaves open

I read guide sections 4, 8.1, 8.4, 9.3, 9.4, 10 (all of it), 11 (D8, D10, D11), 12, 13, the C1 diary (`reference/12`) and `reference/06` §6, then the code the slice touches: `pkg/access/{principal,check,allowed}.go`, `pkg/authz/code.go`, `pkg/store/turn.go`, `pkg/verbs/{verb,def}.go`, `pkg/commands/{env,access,actors,policy,billing,preview,data,docs}.go`, `pkg/kernel/{kernel,open,apps,guests}.go`, `pkg/caps/db/db.go`, `pkg/actor/{actor,manager,modules}.go`, `pkg/doors/actors/modules.go`, `pkg/doors/pages/{actors,live,preview,views,rtassets,sitelinks}.go`, `pkg/identity/{authenticate,sessions,accounts_db}.go`, `pkg/host/host.go`, `cmd/slop/cmds/serve.go`, and the archtest.

The inventory is small enough to do by hand but wide: 1 `PersonAs` caller (preview), 4 `PersonPrincipal`/`StorePrincipal` callers outside access and identity, 10 hand-built `store.Who` literals plus `who(p, d)` (17 callers) in commands, 2 `authz.CodeRightOf` sites, and about 25 `access.Principal{}` values, most of which mean "an anonymous visitor" rather than "nobody". That last fact drives one of the decisions below.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for slice C2 (a subagent task, not a user message). Its operative parts: "Your slice (C2): make widening impossible to write. 1. **Finish the rebuilds.** Remove every remaining construction of a principal from an id outside `identity`/`access`: preview (#11), #18-#21, #23, and any `PersonAs`/`PersonPrincipal`/`subjectPrincipal` left. `actor.call --as` becomes `identity.As(ctx, admin Principal, person string, write bool)` per D8 ... 2. **Permits.** `access.Permit` (unexported fields; zero value permits nothing) is produced only by the decision ... The store accepts writes only with a permit for itself ... Fold `authz.CodeRight` into the permit; `KernelCodeRight` disappears ... Verb `Run` functions that write receive the permit (or the Decision carrying it) from the dispatcher ... 3. **Opaque Principal.** ... The zero Principal is nobody. 4. **Minters.** `access.NewMinters() (credentials, apps, kernel Minter)`; only pkg/host (server start) calls it ... `access.WhatIf` ... replaces whatever `explain.can --as` builds today. 5. **The architecture test** ... 6. **The compiler demo.** ... 7. **The binding cap on `{as:'self'}`** ... 8. **Tests.** ..." plus the out-of-scope list (grant issuers, invites, trust delegates, renamed via kinds, claims, budgets, pairing, the people page), the rules (no compatibility layers; stop and ask on a non-local choice the guide does not settle; green, gofmt, vet and an untagged build at each commit; stop after two failed fixes of one error) and the diary requirement.
**Assistant interpretation:** Make every principal in the running system a term of guide 10.2's grammar, enforced by the compiler (opaque types, minters) and by one architecture test, and make the store refuse any write that does not carry a permit decided for it.
**Inferred user intent:** The class of bug behind guide 5.1 (rebuilding authority from an id, patching limits on afterwards, hand-filled `Who`) cannot be written again; the next slices (grant issuers, trust delegates) start from a small, closed API.

### What I did
- `sed -n` over the guide sections above; `cat` of `reference/12`; `sed -n '/^## 6/,/^## 7/p' reference/06-evidence-principal-derivation.md`; `cat scripts/04-authority-sites/count.out`.
- `grep -rn 'PersonAs\|PersonPrincipal\|StorePrincipal\|subjectPrincipal' --include='*.go' pkg cmd | grep -v _test.go`, the same for `access.Principal{`, `store.Who{`, `CodeRight`, and `.Do(ctx` on stores.
- `grep -rn 'kernel.New(\|actor.New(\|host.New(\|host.Build(\|NewAccounts(' --include='*.go' .` to see who builds what the minters must reach.

### Why
- The minters must reach identity, the actor runtime and the kernel; the permits must reach every store write; both decide constructor signatures in five packages, so they had to be settled before editing.

### What worked
- The rebuild sites the brief names were all still where `reference/06` and the C1 diary put them; nothing new had appeared.

### What didn't work
- No failures in this step.

### What I learned
- `kernel.New` and `actor.New` are called by `cmd/slop/cmds/serve.go` and the host test harness, before `host.Build`. For "only pkg/host calls `access.NewMinters`" the host must build the kernel and the actor manager itself.
- `store` already imports `authz`, which imports `access`, so `store.Do(ctx, access.Permit, fn)` needs no new edge and no cycle.
- A preview row is the only place a credential reference outlives the process; views are in memory.
- `Session.ID` is the hash of the cookie's secret and delegate ids are shown by `delegate.ls`: a `Ref` built from fields would resume someone's credential without its secret, so `Ref` must be opaque too and its stored form sealed.

### What was tricky to build
- N/A at this step.

### What warrants a second pair of eyes
- The decisions taken here (each is also written where it is implemented):
  1. **The zero Principal is nobody; an anonymous visitor is a root.** Today `access.Principal{}` is the anonymous visitor (holds `@guest` grants). The brief says the zero value is nobody and must hold nothing and pass no verb, so identity mints an anonymous root (`Accounts.Anonymous`, and `Authenticate` with nothing presented), and the doors' "is this store public" checks ask an imagined anonymous visitor (`access.ImagineAnonymous`).
  2. **Previews keep a sealed ref.** identity seals a `Ref` with an HMAC key it holds; the key lives in the process only, so a preview (an hour's lifetime) ends with a restart, as a view does. A persistent key would need a key file or table; I chose the smaller change.
  3. **`identity.As`'s link**: holder kind `admin` (new; transient links only), effects read or (with `--write`) write, never govern, `CanDelegate` false, other limits uncut; the cause is the admin. `actor.call --as` keeps `Visitor.CameWith(admin)` so the visitor's credential is still the admin's (`TestVisitorVia`).

### What should be done in the future
- N/A.

### Code review instructions
- Nothing to review yet.

### Technical details
- Guide 10.2's grammar is the contract: `Root(credential) | P.Narrow(link) | P.Through(step) | P.Via(door) | As(admin, subject)`.

## Step 2: The last rebuilds, identity.As, WhatIf, sealed preview refs

I removed every construction of a principal from an id outside `access` and `identity` that slice C1 left: the preview, `explain.can --subject`, `llm.usage`/`sub.show` for another subject, the dead-link check (inside access, now an unexported root), the bound-asset read and the new-guest principal. `actor.call --as` is now `identity.As` with a `--write` flag. The first full run failed in `TestReactorCause`, which turned out to fail at `0dc0d04` as well (a race in C1's reactor cause); I fixed it locally and the suite was green.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Point 1 of the brief, plus the `WhatIf` part of point 4 (explain is one of the rebuild sites).
**Inferred user intent:** No code outside identity and access turns an id into authority.
**Commit (code):** 3035ff4 — "identity.As for actor.call --as; previews resume a sealed credential; explain imagines (WhatIf); no rebuild left outside access and identity (SLOP3-028 slice C2)"

### What I did
- `pkg/access/whatif.go`: `WhatIf` (one unexported `Principal`), `Imagine(p)`, `ImaginePerson`, `ImagineStore`, `ImagineAnonymous`, and `Checker.Explain`, `ExplainLevel`, `ExplainAudience`, `ExplainCan`. `Allowed` became a wrapper of an unexported `allowed` that `Explain` shares, so explain and the dispatcher cannot disagree.
- `pkg/identity/as.go`: `As(ctx, admin, person, write)` and the unexported `personAs`; `ErrNotAdmin`. `access.HolderAdmin`.
- `pkg/commands/actors.go`: `--as` through `People.As`; `ActorCallIn.Write` (`--write`, refused without `--as`).
- `pkg/commands/access.go`: `subjectWhatIf`, `groupWhatIf` replace `subjectPrincipal`, `groupPrincipal`; `policy.go` and `billing.go` ask `ExplainAudience`.
- `pkg/doors/pages/{site,storebytes,live}.go`, `pkg/commands/mounts.go`: public-store checks with `ExplainCan(ImagineAnonymous())`.
- `pkg/identity/refs.go`: `Seal`, `ResumeSealed` (HMAC-SHA256, key in `Accounts`); migration `014_preview_cred.sql`; `registry.Preview.Cred`; `preview.url` seals `p.Ref()` (refused when the principal has none); `servePreview` resumes it and checks the person; `web.Sessions.PersonAs` deleted.
- `pkg/doors/pages/live.go` `newGuest`: authenticates the new cookie with `People.Authenticate`.
- `pkg/actor`: `selfOf(id, p)` (shared by `Self`); `AssetRef.by` set in `Serve` to the route store's Self with the caller as cause; `serveBoundAsset` opens with `ref.Principal()`.
- `pkg/actor/manager.go` `onCommit`: a commit queues a reactor event only if some reactor selects it.
- Tests: `TestAs` (pkg/identity), `TestPreviewResumesItsCredential` and `TestActorCallAs` (new `pkg/host/one_principal_c2_test.go`); `TestDisabledAccountActsNowhere` now asks `People.As` instead of `PersonAs` (same assertions).

### Why
- `explain.can` is a what-if by nature; giving it a type that `Allowed` does not accept is guide 10.4's "a hypothetical principal can never act".
- A new guest's principal is now whatever its session authenticates to, so nothing in the door names the person's fields.

### What worked
- `GOWORK=off go build -tags sqlite_fts5 ./...` and `go vet` clean after two fixes below; `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` green on the second run.

### What didn't work
- `go build`: `pkg/doors/web/web.go:9:2: "context" imported and not used` (after deleting `PersonAs`); `go vet`: `pkg/host/subscriptions_test.go:464:24: h.srv.web.PersonAs undefined`. Fixed by dropping the imports and asking `People.As` in the test.
- First full run: `--- FAIL: TestReactorCause ... one_principal_test.go:402: the reactor's visitor: map[cause:usr_408a94a88af445ed288ef561 id:store:rx]`. Rerunning it alone failed 4 of 5 times. In a scratch worktree at `0dc0d04` it failed 4 of 6 times, with the ids printed: `cause:usr_da43… (bea usr_3a66…, admin usr_da43…)`: the cause was the admin. The admin's earlier push commits queue a reactor event (cause: admin) that runs after Bea's commit and delivers it. Fix: `onCommit` queues only for a commit some reactor selects; 8 of 8 runs then passed.
- `TestPreviewResumesItsCredential` first read `d["id"]`; `delegate.new` answers `{info: {id}, secret}`.

### What I learned
- The C1 diary's "green at 0dc0d04" was true of the runs it made; `TestReactorCause` depends on goroutine timing.

### What was tricky to build
- **The anonymous `--as`.** `As(admin, "anonymous", …)` narrows the zero subject with the link, so the anonymous call is read-only by default too and has the admin as cause; `credOf` still reports `anonymous` (its id is empty).

### What warrants a second pair of eyes
- `--as` on an action that writes is not yet refused in this commit: the actor's own store writes are not checked against the event's limits until the permits (Step 3).
- Bob calling `--as @x` now gets `invalid_argument` before `permission_denied` (the admin check moved into `As`).

### What should be done in the future
- N/A.

### Code review instructions
- `pkg/identity/as.go`, `pkg/access/whatif.go`, `pkg/identity/refs.go`, `pkg/commands/actors.go` (`actor.call`).
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/identity -run TestAs` and `./pkg/host -run 'TestPreview|TestActorCallAs|TestReactorCause|TestDisabledAccount'`.

### Technical details
- Seal format: `base64url(json{s,k,ses,c}) + "." + base64url(HMAC-SHA256(key, body))`.

## Step 3: Permits

I replaced `store.Who` with `access.Permit` everywhere a store is written. `Checker.Decide` is the only function that makes a permit; it loads the store row itself (a row passed in could claim any owner), runs the same gate as `Allowed`, and puts the permit on the `Decision`. The verb table decides once per call and hands the permit to `Run` in `verbs.Req`; every command that writes uses `req.Permit`. The suite was green after one expected failure (`TestActors`: `--as` is now read-only).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Point 2 of the brief (permits, `store.Do`, `CodeRight` folded in, `Run` receives the permit) and point 7 (the binding cap on `{as: 'self'}`).
**Inferred user intent:** The store can no longer be told who acts; it reads it from proof that a check ran.
**Commit (code):** 1a8851d — "permits: the store takes writes only with a permit Decide made for it; CodeRight folds into the permit (SLOP3-028 slice C2)"

### What I did
- `pkg/access/permit.go`: `Op{Store, Need, Effect, Admin, Name, Hidden}`, `Permit{p, store, level, write, code, via, app}` with read accessors, `Cap`, `ReadOnly`, `Labelled`, `For`; `Checker.Decide(ctx, p, op) (Decision, error)`; `Decision.Permit`; `VerbSpec.On(store)`.
- `pkg/store/turn.go`: `Do(ctx, access.Permit, fn)`; `ErrNoPermit` (zero permit, other store), `ErrReadOnly` (a change under a permit that does not write, checked at commit); `Turn.By()`; `slop_principal()`, `slop_level()`, `_docs.by`, files' `by` and D9 read the permit. `store.Who` deleted; `pkg/authz/code.go` deleted.
- `pkg/verbs`: `Run func(r Req, a Args)`; `Req.Permit`; `Table.Call` calls `Decide(spec.On(id))`.
- `pkg/commands`: `applyDocs`, `writeDocs`, `runSQL`, `push`, `commit`, `importFiles`, `removeRef` take the `verbs.Req`; every `who(p, d)` is `req.Permit`; `import.folder` asks `K.Permit` for the store it made; `who` deleted.
- `pkg/kernel`: `Open` decides (a read permit); `Permit(ctx, p, id)` for writes made on someone's behalf (`CreateStore`, `SetStoreType`); `systemPermit` for activation and the sweep, from a `system` principal held by the kernel.
- `pkg/actor`: `Manager.turnPermit` (an event's turn: write only when the event principal's limits reach write; labels via and app@version); `turnFor` and `alarmDone` use it; `store.ErrReadOnly` becomes `permission_denied` with a message naming `--as`/read-only credentials.
- `pkg/caps/db`: `Route.Permit`, decided in `WriteRoute` for the viewer, capped at the route's level; `capsdb.Who` deleted. `pkg/doors/pages`: `viewPermit` (uploads, asset delete, publish: the app store's permit carries the code right for an admin), the lease write uses the route's permit, the guest claim asks `K.Permit` for `p.Through("claim")`.
- `use('stores')`: `viaBinding(b, self)` narrows `Self()` by the binding's link too (point 7); `credOf` reports `store` for a store subject before looking at its chain.
- `pkg/access/accesstest`: `Permit(store, who, level, code)` and `Kernel(store)`, made by `Decide` over a one-store directory.
- Tests: `TestDecide` (pkg/access), `TestDoNeedsAPermitForItself` (pkg/store), `TestActorCallAsReadOnly`, `TestSelfCallCappedByBinding` (pkg/host); `TestActors` calls `--as … --write` where its action writes (assertions unchanged, plus one new refusal without `--write`); the four host tests and the store tests that built a `Who` use `accesstest`.

### Why
- The permit rides on `Decision` so that `e.open`, `K.Open` and `Decide` keep one return shape; a `Permit` copied out of a `Decision` is still unforgeable (no exported fields).
- `K.Open`'s permit is read-only: a write must use the permit decided for the verb's effect, so a write through a store opened for reading fails at commit instead of succeeding.
- `ErrReadOnly` at commit rather than at each write method: one check covers documents, files, refs, meta and app tables (the authorizer's `tables`), and a read-only turn that writes only kernel bookkeeping (`_alarm_runs`, `_cursors`, which record no change) still runs.

### What worked
- `GOWORK=off go vet -tags sqlite_fts5 ./...`, `GOWORK=off go build ./...` (no tag), `gofmt -l` empty, and `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` green.

### What didn't work
- A `python3` replace script aborted with `pkg/commands/data.go: missing '\t\t\t\tc, err := s.Do(ctx, who(p, d), func(t *store.Turn) error {'`: the one-tab pattern before it had already replaced the four-tab line (a substring). Rerun without that pair.
- `go build`: about thirty `declared and not used: ctx / p / d` in `pkg/commands` after the helpers took the `Req`; removed with a small script that reads `go vet`'s errors (`scripts/10-slice-c2/unused.py`), then two unused imports by hand.
- `go vet`: `pkg/verbs/def_test.go:76:9`, `pkg/host/authz_test.go:19:9`, `pkg/host/schema_check_test.go:27:11` (untyped `Run` literals of the old signature), `pkg/host/examples_test.go:68:32: undefined: store.Who` and three more; fixed.
- First full run: `--- FAIL: TestActors ... actors_test.go:87: ... 500 map[error:map[code:actor_error message:this turn may only read: its permit does not write]]`, the intended change; the code is now `permission_denied` and the test passes `write: true` where the action writes.

### What I learned
- Every write verb that writes a store names it with the `store` argument, so the dispatcher's permit is always for the store `Run` writes; `import.folder` (a new store) is the only `Run` that must decide for itself.

### What was tricky to build
- **A turn that cannot get a permit.** `turnFor` must report the decision's refusal the way any failed turn is reported (reply, park, `Later`'s failure), so `Do` is called with the zero permit (refused at once, before the JavaScript runs) and its error is replaced with the decision's.

### What warrants a second pair of eyes
- **Read-only credentials now cause no writes through an action.** This follows D8 ("read-only unless --write") and C1's rule for store calls, but it also applies to a read-only delegate reaching an actor through a GET route on an API mount: an action that writes now fails there. The guide does not say this; no test relied on the old behaviour.
- Page writes now log `via page:dlg_…` for a delegate's view (the principal's label) instead of a bare `page`.
- `slop_level()` in a kernel turn is now `owner` (the system principal's level) instead of `""`; in an alarm's bookkeeping turn it is the store's `owner` instead of `""`.
- `Decide` runs on every actor turn and every page write: one `StoreByID` and one `Grants` read more per turn than before (the event's visitor already paid for one).

### What should be done in the future
- Delete the second store opens in `Run`s that only need the store handle (guide phase 2, out of this slice's scope).

### Code review instructions
- Start at `pkg/access/permit.go` (`Decide`), `pkg/store/turn.go` (`Do`, `doLocked`), `pkg/verbs/verb.go` (`Call`), `pkg/actor/manager.go` (`turnPermit`), `pkg/caps/db/db.go` (`WriteRoute`).
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/access -run TestDecide`, `./pkg/store -run TestDoNeeds`, `./pkg/host -run 'TestActorCallAs|TestSelfCall|TestActors$'`.

### Technical details
- `Permit.Writes()` is true for a decided effect of write or govern; program (eval, app.verb) and read permits do not write.

## Step 4: An opaque Principal, minters, nobody, and the architecture test

I made `access.Principal`, `Delegate` and `Ref` opaque, added `access.NewMinters` with three kinds of minter, and moved every root to its minter: identity (sessions, delegate chains, anonymous visitors, `As`, stored delegates, unsealed refs), the actor runtime (`Self`, and `Trust` for the module bridge), the kernel (its system principal). The host's new `Open` is the one caller of `NewMinters`. The zero principal became nobody, which needed an anonymous root in identity and two changes in the page door. The architecture test fails on each kind of violation (shown below) and the compiler refuses the textbook's three lines against the real packages.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Points 3-6 and the rest of point 8 of the brief.
**Inferred user intent:** A principal can only be made where a root is legitimate, and the tree says so in types and in one test.
**Commit (code):** 224ddca — "access: an opaque Principal whose roots only minters make; the zero principal is nobody; archtest keeps roots few (SLOP3-028 slice C2)"

### What I did
- `pkg/access/principal.go`: `Principal{subject, cred, chain, door, steps, trusted, cause, root}`; accessors `Subject()` (clones the person), `Kind()`, `Person()`, `Cred()`, `Chain()`, `Door()`, `Steps()`, `Cause()`, `Nobody()`; `Narrow` gives a transient link the principal's subject and refuses to narrow nobody; nobody's `Limits()` hold nothing. `Delegate` with accessors, `DelegateRecord`, `Link(name, issuedBy, holder, limits)`. `Ref{ok, subject, kind, sessionID, chain}` with accessors and `Valid()`; the zero Ref resumes nothing.
- `pkg/access/minter.go`: `Minter{kind}`, `NewMinters()`, `Root(s, c, chain, cause)` (refuses another kind's root, a chain of another subject, a transient link in a root, a delegate credential that is not the chain's last link), `Delegate(record)`, `Ref(...)` (credentials only), `Trust(p)` (apps only, a store).
- `pkg/access/check.go`, `allowed.go`: nobody's audience is none, its level none, and the gate refuses it first ("nobody (no credential) may call …").
- `pkg/identity`: `NewAccounts(db, credentials)`; `Anonymous()`; `Authenticate` returns the anonymous root when nothing (or a stale cookie) is presented; `Resume`, `chainOf`, `Mint`, `As`, `personAs` and `ResumeSealed` mint through the minter.
- `pkg/kernel.New(cfg, sys, credentials, kernel)`; `pkg/actor.New(k, apps)`; `Manager.selfPrincipal`/`selfOf` mint; `Actor.Trusted(p, module)` checks the trust row itself and asks `Trust`; the bridge calls it.
- `pkg/host.Open(cfg, sys) (*commands.Env, error)`; `cmd/slop/cmds/serve.go` and the test harness use it; `host.New`'s branch without a kernel makes its own credentials minter.
- `pkg/doors/pages`: `sitePrincipal` gives an anonymous visitor (cross-origin unsafe requests, no session) instead of the zero value; the static host's, the sandbox's and an anonymous actor route's serving use `People.Anonymous()`.
- `pkg/access/accesstest`: `Minters`, `Person`, `Anonymous`, `Store`, `System`, `Delegate`, `Permit`, `Kernel`.
- `internal/archtest/roots_test.go`: `TestRootsAreFew` (NewMinters only in host and accesstest; the type `Minter` only in identity, actor, kernel, host, access, tests excepted; `Checker` literals only in the kernel; accesstest only from test files) and `TestNoEscapeHatchesNearPrincipals` (packages whose non-test files import `unsafe` or `reflect` and use `access.Principal`, listed with reasons: `pkg/verbs`, `pkg/actor`).
- `slop call --write`, `actor.call --write`; `pkg/doc/topics/03-access-control.md` and `40-actors.md` say `--as` is read-only without it.
- Tests: `TestZeroPrincipalIsNobody` (pkg/host); every test that built a principal or a delegate uses `accesstest`; slice A's property test (`TestNarrowNeverWidens`, with `TestLimitsMeetIsAMeet` and `TestChainCeilings`) runs over the opaque API unchanged in what it asserts; `TestResume`'s "nobody" case is now "an anonymous visitor's ref resumes an anonymous visitor; the zero Ref resumes nothing".
- Scripts: `scripts/10-slice-c2/archtest-violations.sh` (+ `.out`), `compiler-demo/` (`platform.go.txt`, `run.sh`, `build.out`), `mutate.sh` (+ `.out`).

### Why
- **accesstest, not export_test.go**: the store's, identity's, verbs' and host's tests need principals and permits from outside the access package, which an `export_test.go` cannot give them.
- **A Checker made elsewhere could forge permits** (a `Directory` that invents an owner), so the archtest pins Checker construction to the kernel; this is the realistic hole that the opaque `Permit` alone does not close.
- **`Actor.Trusted` checks the trust row itself** rather than trusting the bridge to have checked: the apps minter's `Trust` is reachable only through it.

### What worked
- `GOWORK=off go vet -tags sqlite_fts5 ./...`, `GOWORK=off go build ./...`, `gofmt -l pkg cmd internal` empty, `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` all packages ok (`pkg/host` 42.7 s), and `SLOP_BENCH=1 … -run TestBenchActorRuntime` ok.
- Archtest violations (`archtest-violations.out`), from a file in `pkg/commands` that calls `NewMinters`, names `Minter`, makes a `Checker`, imports `accesstest` and `reflect`, and one in `pkg/doors/web` that reflects on a principal:
  ```
  --- FAIL: TestRootsAreFew (0.43s)
      roots_test.go:158: pkg/commands/zz_violation.go: calls access.NewMinters (only pkg/host makes minters)
      roots_test.go:158: pkg/commands/zz_violation.go: makes an access.Checker (only the kernel makes one)
      roots_test.go:158: pkg/commands/zz_violation.go: names access.Minter (only identity, the actor runtime, the kernel and the host hold one)
      roots_test.go:158: pkg/commands: a non-test file imports pkg/access/accesstest
  --- FAIL: TestNoEscapeHatchesNearPrincipals (0.41s)
      roots_test.go:194: pkg/commands imports unsafe or reflect and uses access.Principal: list it in escapes with the reason, or drop the import
      roots_test.go:194: pkg/doors/web imports unsafe or reflect and uses access.Principal: list it in escapes with the reason, or drop the import
  ```
  and `ok` once the files are removed.
- The compiler demo (`compiler-demo/build.out`, go1.26.11), the textbook's chapter 7.1 lines and two more, against the real packages:
  ```
  internal/zzdemo/platform.go:16:23: cannot refer to unexported field subject in struct literal of type access.Principal
  internal/zzdemo/platform.go:17:11: a.personAs undefined (cannot refer to unexported method personAs)
  internal/zzdemo/platform.go:19:4: p.trusted undefined (cannot refer to unexported field trusted)
  internal/zzdemo/platform.go:20:20: cannot refer to unexported field store in struct literal of type access.Permit
  internal/zzdemo/platform.go:22:21: cannot use w (variable of struct type access.WhatIf) as access.Principal value in argument to t.Call
  ```
  The last line is the brief's "explain.can with a WhatIf cannot be passed to the dispatcher". `var p access.Principal` (line 18) compiles, as the textbook says it should: the zero value is nobody.
- Mutations (`mutate.out`), each undoing one fix: `{as: 'self'}` uncapped → `TestSelfCallCappedByBinding: level admin, want view`; turns always asking write → `TestActorCallAsReadOnly: want permission_denied, got 404 … lacks the write scope`; the store taking any permit → `TestDoNeedsAPermitForItself` fails; the gate letting nobody through → `TestZeroPrincipalIsNobody: nobody may call actor.call …`; nobody with a guest's audience and a computed level → `nobody's level on a public store: view`; `As` not read-only → `TestAs` fails; `As` for anyone → `TestActorCallAs: want permission_denied, got 200`; a preview rebuilding its person inside identity → `a revoked delegate's preview: 200`.

### What didn't work
- A `sed` over `$files` did nothing: zsh does not split an unquoted variable, so `sed` got one argument with newlines (`sed: can't read pkg/kernel/open.go …`). Rerun with `xargs`.
- A first Python rewrite aborted on `FileNotFoundError: … principal_tail.go` (I ran it before writing the tail file); nothing had been written.
- My first mutation script restored files with `git checkout --` after a `git stash; git stash apply`, which had left the index at the previous commit: seven files went back to commit 2's text (`[build failed]` for the following mutations). Recovered with `git checkout stash@{0} -- <files>` (`git diff stash@{0}` empty afterwards), and the script now copies and restores each file instead.
- Three mutations were not caught at first, each because a second layer also refuses: removing nobody's early return in `level` (the audience none is a ceiling of none too), removing nobody's audience (the early return), and skipping the liveness check of a revoked delegate in `chainOf` (`Level`'s chain ceiling refuses it). The script now removes both nobody checks at once, and mutates the preview by rebuilding the person inside identity.

### What I learned
- Most `access.Principal{}` values in the doors meant "an anonymous visitor"; only three were meant as nobody (`regPrincipal`, `ActingApp`, a view without a credential).

### What was tricky to build
- **Nobody vs anonymous.** Making the zero value hold nothing changed every path that used it to mean "no credential": identity now returns `Anonymous()` from `Authenticate`, the page door's `sitePrincipal` returns it for cross-origin writes and for a browser without a session, and three serving paths ask for it. The anonymous root's `Ref` is valid (an anonymous visitor's view resumes), the zero Ref is not.
- **`Subject()` must copy the person.** A `Subject` holds `*sysdb.Person`; returning the field would let any caller set `Role = "admin"` on the principal's own person.

### What warrants a second pair of eyes
- `escapes` lists `pkg/verbs` and `pkg/actor`: both import `reflect` for unrelated work. The rule is per package, so a future reflection on a principal in either would pass.
- The archtest's `Minter` rule is syntactic: it catches the type's name, not a value reached through another package's exported field (none exist: identity's, the kernel's and the actor runtime's minters are unexported fields).
- Sealed preview refs use a key that lives only in the process, so a restart ends every preview (an hour's lifetime anyway).

### What should be done in the future
- Phase 5's trust delegates replace `Minter.Trust` and `Actor.Trusted`.

### Code review instructions
- `pkg/access/minter.go`, `pkg/access/principal.go` (Principal, Ref, Narrow), `pkg/identity/authenticate.go`, `pkg/actor/modules.go` (`selfPrincipal`, `Trusted`), `pkg/host/host.go` (`Open`), `internal/archtest/roots_test.go`.
- `GOWORK=off go test -count=1 ./internal/archtest`; `scripts/10-slice-c2/archtest-violations.sh .`, `compiler-demo/run.sh`, `mutate.sh` from the worktree root.

### Technical details
- Kinds of root: credentials (person + session, person + delegate chain, anonymous), apps (store + store credential), kernel (system).

## Step 5: What this slice leaves

A short inventory for the next slice, from greps at `224ddca`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The report's counts and deferred items.
**Inferred user intent:** A clean handoff.

### What I did
- `grep -rn 'access\.Principal{[^}]' --include='*.go' pkg cmd internal | grep -v _test.go | grep -v '^pkg/access/\|^pkg/identity/'`: 0 (it cannot compile).
- `grep -rn 'access\.Principal{}' …` (same filter): 14 zero values, all nobody: error returns and the three deliberate nobodies above.
- `grep -rn 'Who{\|store\.Who\b' --include='*.go' pkg cmd internal`: 0. `grep -rn 'PersonAs\|PersonPrincipal\|StorePrincipal\|subjectPrincipal\|KernelCodeRight\|CodeRightOf' …`: 0.
- `grep -rln '\.Root(' --include='*.go' pkg | grep -v _test`: `pkg/identity/{as,authenticate,delegates}.go`, `pkg/actor/modules.go`, `pkg/kernel/kernel.go`, and the test helper.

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
- Decisions the guide did not settle, all recorded above: anonymous as a root (Step 1, 1); sealed preview refs with a process key (Step 1, 2); `As`'s link (Step 1, 3); read-only credentials cause no writes through an action (Step 3); `Decide` returns `(Decision, error)` with the permit on the decision rather than `(Permit, Decision)` (Step 3); `accesstest` rather than `export_test.go` (Step 4); a Checker rule in the archtest (Step 4).

### What should be done in the future
- Out of this slice (the brief's list): grant issuers, invites, trust delegates (`Minter.Trust` goes then), renamed via kinds, claims, budgets, pairing, the people page; guide phase 2's removal of the second store opens.

### Code review instructions
- `git log --oneline 0dc0d04..224ddca`.

### Technical details
- Commits: 3035ff4, 1a8851d, 224ddca.
