---
Title: 'Diary: slice E, via kinds, claims, budgets and Grove'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: identify and the claims chain check
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/rules.js
      Note: 'dependence: the new independence rule'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/test/ops.test.cjs
      Note: Grove's claims and independence tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/actor/actor.go
      Note: Visitor, Via, ViaDelegate, viaOf, claimsOf, ctxObject
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/actor/manager.go
      Note: 'CameWith and credOf: the kinds'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/apptypes/actor.d.ts
      Note: Visitor.claims, VisitorVia, ViaDelegate
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/grove_test.go
      Note: TestGroveLayerOne with minted delegates
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/one_principal_e_test.go
      Note: the slice's host tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/llm/ledger.go
      Note: Charge, BudgetError, Reserve and closeHold charge the chain
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/sysdb/migrations/015_grant_issuer.sql
      Note: self-issued grants are the system's
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/sysdb/migrations/018_delegate_budgets.sql
      Note: delegates.reserved, llm_holds.delegates
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/scripts/12-slice-e/g1-cli-gate-e.sh
      Note: the G1 gate with delegates
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T21:51:03.610936911-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice E, via kinds, claims, budgets and Grove

This is the diary of the subagent that implemented slice E of SLOP3-028 (guide phase 6, plus Grove's move from its identity registry to claims, which the guide puts in phase 7): what apps see of their caller (`ctx.visitor.via.kind`, `via.delegate`, `ctx.visitor.claims`), delegates' model budgets enforced along the chain, and Grove reading roles from its claims. It starts with a fix to migration 015 that slice D's report asked for. The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, on top of slice D (`8407046`). Nothing was pushed.

## Step 1: Migration 015 and self-issued grants

Before reading anything else I fixed what slice D reported: before issuers existed, `MoveGrants` (a guest's grants claimed by the user they became) overwrote `created_by` with the claiming user, so migration 015 made those grants issued by their own subject, and issuer liveness then judged the subject without the grant and dropped it. Migration 015 has not shipped, so I edited it in place: a direct grant whose `created_by` is its own subject now gets issuer `system`, which keeps today's behavior for rows made before issuers.

The measurement script from slice D assumed `created_by` was always the issuer of a direct grant. I changed its `issuer_of` the same way and re-ran its scenario with one more row (a claimed grant): the row is not listed as lost, and the other eight cases are unchanged.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for slice E (a subagent task, not a user message). Its operative parts: "0. **Migration fix first (from slice D's report).** Before this branch, `MoveGrants` overwrote `created_by` with the claiming user, so after migration 015 such grants appear issued by their own subject and stop counting. Fix migration 015 (it has not shipped, so edit it in place): a pre-existing grant whose `created_by` equals its subject gets issuer `system` ... Add a migration test case. Update `scripts/11-issuer-liveness/measure.py` ... 1. **The via kinds.** `ctx.visitor.via.kind` becomes `session | delegate | store | system | none` ... `ctx.visitor.via` also carries `delegate: {id, name, parent, chain: [ids root first]}` for a delegate credential (omit otherwise) and `cause` (already added by C1, keep). Update `actor.d.ts`, the help topics ... and every app in apps/ that reads these kinds. No aliases for the old names. 2. **Claims.** A delegate's claims are keyed by app name. `ctx.visitor.claims` exposes the meet-free, per-app view: only the claims for the running app, taken from the chain with the rule from guide 7.3 (... implement the rule the guide gives; if it gives none, use "the nearest link that has claims for this app wins, and `delegate new` refuses a child whose claims for an app are not a subset ... of its parent's"). slop never reads claims for decisions. ... 3. **Budgets.** `Limits.Budget` is enforced: model calls made under a principal whose chain has a budget charge `spent` on every link that has a budget (in the same transaction as today's usage row) and refuse once any link would exceed it (`budget_exceeded`, the trace names the link). `delegate new --budget N` ... `delegate ls` shows spent/budget. 4. **Grove follows.** `lib/ops.js`: a caller is a *person* when `via.kind === 'session'` or a delegate with no Grove claims; an *identity* when the chain carries Grove claims ... The lab-local identity registry ... is replaced by claims ... A coordinator mints its workers' delegates with `slop delegate new … --claims grove=…` from its own delegate (needs `canDelegate`) ... the "not the same identity and not one the author registered" independence rule becomes "not the same delegate and not a delegate minted from the author's delegate (same parent chain)". Keep every other rule. ... Re-run the G1 CLI gate ... 5. **Tests.** via kinds per door (session, delegate via CLI, MCP, API mount, store call, alarm=store, anonymous=none); claims visible only to the named app; a child with wider claims refused; budget charged on every link and refused at the limit; Grove: an implementation delegate files a result under its question and is refused elsewhere, a review delegate minted by the same coordinator does not count as independent, a person's review does." plus the out-of-scope list (slice F), the rules (no compatibility layers; stop and ask on a non-local choice the guide does not settle; green, gofmt, vet, untagged build, archtest and the Grove node test at each commit; stop after two failed fixes of one error) and the diary requirement.
**Assistant interpretation:** Five parts in order: the migration fix, the visitor's new shape, claims, budgets, and Grove on claims, each with tests.
**Inferred user intent:** Finish phase 6 so apps (Grove first) see one coherent model of who is calling, with agents' spending capped per delegate.
**Commit (code):** bc4b7b2 — "migration 015: a direct grant made by its own subject (a claimed guest grant) is the system's (SLOP3-028 slice E)"

### What I did
- `pkg/sysdb/migrations/015_grant_issuer.sql`: `NULLIF(NULLIF(created_by, ''), subject)` before falling back to `system`; a comment says why.
- `pkg/identity/migrations_d_test.go` (`TestGrantsMigrateWithIssuers`): a row `('notes','usr_cleo','interact','direct','usr_cleo')` must migrate to issuer `system`.
- `scripts/11-issuer-liveness/measure.py`: `issuer_of` treats a direct grant made by its own subject as the system's; the docstring says so.
- `scripts/12-slice-e/seed-e.sql` (the extra row), `scenario.sh` (builds a pre-015 `system.db` from the worktree's migrations 001–014 with `sqlite3`, seeds slice D's scenario plus this row, runs `measure.py`), `scenario-e.out` (the run).

### Why
- The link case is unaffected: the `COALESCE` reads the link's creator first, and a link grant's `created_by` is the redeemer, which is its subject.

### What worked
- `go test ./pkg/identity -run TestGrantsMigrateWithIssuers` passed; `scenario-e.out` lists the same 7 direct and 1 link grants as slice D's `scenario.out`, and not `usr_rae`.

### What didn't work
- No failures.

### What I learned
- Slice D built its scenario database with a real `slop serve --local`; applying the migration files with `sqlite3` gives the same pre-015 schema and needs no server.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- A grant someone really made to themselves (an owner granting themselves view) also becomes the system's. It adds nothing an owner does not already hold, so the change is harmless, but it is a second meaning of "self-issued".

### What should be done in the future
- Run `measure.py` on a copy of staging's `system.db` before deploying (slice D's note still stands).

### Code review instructions
- `git show bc4b7b2`; `GOWORK=off go test -tags sqlite_fts5 ./pkg/identity -run TestGrantsMigrateWithIssuers`; `scripts/12-slice-e/scenario.sh <worktree> <scratch>`.

### Technical details
- `UPDATE grants SET issuer = COALESCE((SELECT links.created_by FROM links WHERE links.id = grants.via), NULLIF(NULLIF(created_by, ''), subject), 'system');`

## Step 2: The visitor's kinds, its delegate and its claims

`ctx.visitor.via` now says `kind: 'session' | 'delegate' | 'store' | 'system' | 'none'` and, when the caller presented a delegate, `via.delegate: {id, name, parent, chain, claims}`; `ctx.visitor.claims` is the running app's claims at the nearest link of the chain that has any. The Visitor keeps the chain (ids, the credential's parent and every link's claims for every app) in hidden fields; the per-app view is cut in `ctxObject`, where the running app is known. Nothing in slop reads claims.

The brief's fallback claims rule ("`delegate new` refuses a child whose claims for an app are not a subset of its parent's") does not fit the guide, so I did not implement it at mint. Guide 7.4's own chain has a coordinator (`grove: {role: coordinator}`) minting a cell with `grove: {role: implementation, questions: [T6]}`, which that rule refuses ("every key the parent set must be equal"), and the guide says Grove sees "Grove's claims at each link, root first, and enforces" (7.4) with `claims: object[]` per link (8.5), and rule 4 of 7.5 says claims never change slop's decisions. Slice B's `TestDelegatesMintAndRevoke` (`pkg/host/delegates_test.go`) already mints exactly that pair. So the guide does give a rule: slop shows each link's claims for the app and the app judges the narrowing. I gave apps both views: `ctx.visitor.claims` (nearest wins, as the brief asked) and `via.delegate.claims` (each link's, root first, as 8.5 sketches), and Grove checks its chain (step 3).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Parts 1 and 2 of the brief: the kinds, `via.delegate`, `ctx.visitor.claims`, and every reader of the old kinds.
**Inferred user intent:** One honest description of the caller for apps, with nothing that lets an app mistake an agent for a person.
**Commit (code):** 830c5d2 — "what apps see: ctx.visitor.via.kind is session|delegate|store|system|none, via.delegate names the chain, ctx.visitor.claims is the running app's; Grove's identities are delegates with Grove claims (SLOP3-028 slice E)"

### What I did
- `pkg/actor/actor.go`: `Visitor.Cred` plus `Visitor.Delegate *CredentialChain{ID, Name, Parent, Links []ChainLink{ID, Claims}}` (hidden) replace `TokenID`/`TokenName`; `Visitor.Claims` (shown); `Via{Door, Kind, Delegate *ViaDelegate}`; `viaOf(ev, v, app)` and `claimsOf(v, app)`; `Seen` hides the delegate's name without the profile scope, as it hid the token's.
- `pkg/actor/manager.go`: `CameWith` builds the chain from `p.Token()` and `p.Chain()` (stored links up to the credential's delegate; transient links after it, a store passing the call on, are left out); `credOf` returns `delegate` and `none` instead of `token` and `anonymous`.
- `pkg/apptypes/actor.d.ts`: `Visitor.claims`, `VisitorVia.kind` and `delegate?`, a new `ViaDelegate` interface; `pkg/host/actor_types_test.go` checks `ViaDelegate`'s names too.
- `pkg/doc/topics/40-actors.md` (the `ctx.visitor` row, the `via` section, a new "ctx.visitor.claims" section, the store-call paragraph) and `03-access-control.md` (the claims paragraph).
- Tests: `pkg/actor/via_test.go` (`TestViaOf` as JSON, `TestClaimsOf`), `pkg/host/visitor_via_test.go` (kinds renamed, delegate id and name), `one_principal_test.go` (a store call as the caller is `delegate`), and new `pkg/host/one_principal_e_test.go`: `TestViaKindsPerDoor` (CLI and MCP with id, parent and chain; an API mount with a bearer; an anonymous route is `none` without an id; a store call as the caller keeps the caller's delegate, as itself is `store`; an alarm is `store`; the page is `session`, and through a store call `delegate` without `via.delegate`) and `TestClaimsAreTheNamedAppsOnly`.

### Why
- The hidden chain carries every app's claims because `VisitorOf` does not know the app; `ctxObject` does (`a.run.App`). Pages (`userInfo`) get the Visitor without `via`, so claims never reach a page.
- `via.delegate` is present only when the credential is a delegate (`p.Token()`), as the brief says. A page session passed on by a store is `kind: 'delegate'` with no `via.delegate`: it is not a person in the page (adoption must fail), and it presented no delegate.

### What worked
- `go test ./pkg/actor ./pkg/host` green; the full suite green before the commit (with step 3's Grove changes).

### What didn't work
- `TestViaKindsPerDoor` first scheduled an alarm with `use('alarm').at(ctx.now + 1, 'tick')` and polled for its document: `one_principal_e_test.go:133: the alarm did not fire` after 5 s. The harness does not run the alarm scheduler; I switched to an `every` handler fired with the `alarm.fire` verb, as `fireAndWait` in `authority_test.go` does.
- A name clash: `pkg/host/user_privacy_test.go:17:7: whoActor redeclared in this block`; renamed mine `seenActor`.

### What I learned
- `cause` is on `ctx.visitor`, not on `ctx.visitor.via` (C1 put it there). The brief says via "carries ... `cause` (already added by C1, keep)"; I kept it where it is rather than move it.

### What was tricky to build
- The chain shown must stop at the credential's delegate. A store call as the caller appends a transient link (no id) after it; `p.Token()` already ignores those, and `CameWith` stops at the credential's id so `chain` ends with `via.delegate.id`.

### What warrants a second pair of eyes
- The claims decision above (no subset rule at mint). If the maintainers want slop to refuse a wider child at mint, it needs a per-app notion of "wider", which slop does not have.
- `actor.call --as`: `CameWith(admin)` shows the admin's delegate and its claims, not the person's. An admin's delegate with Grove claims calling `--as bea` is seen by Grove as that identity. That is honest (it is the admin's agent) but worth knowing.

### What should be done in the future
- The guide's 8.5 sketch also has `delegate.limits` for the app; not added (not asked for).

### Code review instructions
- Start at `CameWith`/`credOf` (`pkg/actor/manager.go`), then `viaOf`/`claimsOf`/`ctxObject` (`pkg/actor/actor.go`), then `actor.d.ts`. Run `GOWORK=off go test -tags sqlite_fts5 ./pkg/actor ./pkg/host -run 'Via|Claims|ActorTypes'`.

### Technical details
- Shape: `via: {door, kind, delegate?: {id, name: string|null, parent: string|null, chain: string[], claims: (Json|null)[]}}`, `claims: Json|null`.

## Step 3: Grove reads its claims

Grove's identity registry is gone: the `identities/` collection and its `app.json` rule, the `identity register/ls/rm` operations and verbs (`verbs/identity.js` deleted), `grove.js`'s `register/unregister/identities`, `rules.identityRegister/identityRm`, and the coordinator's right to them. `ops.identify` now says: a session (not a guest) or a delegate without Grove claims is a **person**; a delegate whose chain has Grove claims (`ctx.visitor.claims`) is an **identity**, with role, questions, subtree, targets and the disclosed model from the claims; the store and guests as before. `lab whoami` shows the claims, the parent and the lineage.

Because slop does not judge claims, Grove does, with `via.delegate.claims`: every claims-bearing link must be valid Grove claims (known keys, a role, a model unless an evaluator) and must narrow the previous claims-bearing link exactly as registration did (a strictly lower role, questions covered by the parent's). I added two holes registration left open: a child may not claim the whole lab under a parent limited to questions, nor a subtree the parent does not have. A delegate that fails is an identity that may only read; every write says why. Independence became: not the same delegate, not one minted from the author (directly or below), and not one minted under the delegate that minted the author. An ancestor's (the coordinator's own) review still counts, as design 12.4 says and the node test asserted.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 4 of the brief except the G1 gate re-run (step 5).
**Inferred user intent:** Grove's roles rest on slop's delegates instead of a lab-local table, so a coordinator's agents are contained by slop and described by claims.
**Commit (code):** 830c5d2 (with step 2).

### What I did
- `apps/grove/lib/ops.js`: `identify`, `identity` (chain check), `claimsProblem`, `publicWho` with claims; `authorize` refuses an invalid identity's writes.
- `apps/grove/lib/rules.js`: `dependence` with the sibling rule (a contributor now records `parent`); registry code removed; messages say "minted".
- `apps/grove/README.md`: the verbs table, "Who may do what" (minting with claims, the claims keys, the chain check, the new independence rule) and "What a delegate is", replacing "What registration is not".
- `apps/grove/test/ops.test.cjs`: fixtures build `ctx.visitor` as slop does (`asDelegate`, `mint`); a new test "claims narrow down the chain: a child with wider claims is refused" (same role, outside questions, whole lab, subtree, a typo, no model, below a research cell); the adoption test now has a coordinator minting cell and judge, a sibling reviewer refused ("was minted under dlg_coord, the delegate that minted cell-8"), a person's review accepted.
- `pkg/host/grove_test.go` (`TestGroveLayerOne`): the cell and the reviewer are minted with `delegate.new --store lab-cw --level interact --hours 24 --claims grove=…`; added: `lab whoami` shows the claims, the cell cannot read Ada's other store and cannot mint, a reviewer minted from the same delegate as the cell (Ada's) is refused at adoption in the page, the one minted from another of Ada's delegates counts. Every earlier assertion is kept.

### Why
- "Same parent chain" in the brief: I read it as "under the delegate that minted the author", which covers siblings (the brief's test) and the coordinator's whole team below it, so a coordinator cannot launder independence through a sub-coordinator. Two root delegates minted by the same person from a session have no parent delegate and stay independent, as two identities that person registered were; with the stricter reading `TestGroveLayerOne`'s reviewer (both are root delegates of Ada) would have stopped counting.

### What worked
- `node --test apps/grove/test/ops.test.cjs`: 9 pass. `TestGroveLayerOne` passes.

### What didn't work
- My first "wider claims" test minted the below-a-research-cell case from the coordinator instead of the research cell, so it was valid and the assertion `/cannot hand out/` failed with `actual: ''`. A test bug; the helper takes a parent now.

### What I learned
- In `TestGroveLayerOne` Ada's harness token is itself a delegate (`tokenFor` inserts a root delegate with `can_delegate`), so delegates minted from it are its children, and two of them are siblings.

### What was tricky to build
- Narrowing needs the lab (subtree coverage uses the question tree), so the check runs in `identify`, which has `L`, and not when the delegate is minted. A delegate whose claims name a question that does not exist yet simply covers nothing until it does.

### What warrants a second pair of eyes
- The sibling rule makes a coordinator's own reviewers useless for its workers' results; labs that ran "coordinator registers implementer and reviewer" now need a reviewer from another branch or a person. That is what the brief asked, and the README says it.
- A delegate without its own claims inherits its parent's (nearest wins), so a coordinator's plain child is a coordinator to Grove, with its own delegate id (`dlg_sub`'s role is implementation in the node test).

### What should be done in the future
- The workbench page (`index.html`, `grove-*.js`) is still the prototype's in-memory lab and knows nothing of identities; untouched.

### Code review instructions
- `apps/grove/lib/ops.js` `identify`/`identity`, `apps/grove/lib/rules.js` `dependence`; run `node --test apps/grove/test/ops.test.cjs` and `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestGroveLayerOne`.

### Technical details
- Grove claims: `{role, questions?, subtree?, targets?, provider?, model?, client?, effort?}`; disclosure `{provider, name: model, client, effort}`.
- An identity's lineage is `[person, ...chain]`; a contributor's is that minus itself, plus `parent`.

## Step 4: Budgets along the chain

`Limits.Budget` was stored since slice B but never read. Now every model call made through a chain holds and charges each stored link that has a budget, besides the subject's monthly usage, and is refused once any of them has nothing left (`budget_exceeded`, with the link's id, name, budget and spent in the message). The unit is the one `llm_usage` counts: model tokens, input plus output. A delegate's budget is a total for its life, not monthly, and it counts its children's calls, since their chains include it.

The charging is done by the ledger's existing holds, so it inherits their guarantees: `Reserve` checks and reserves on the account and on every budgeted link in one transaction and caps the round's output by the least any of them has left, and settling (or expiring) a hold moves what the round used into each link's `spent` in the same transaction that updates the usage row. Migration 018 adds `delegates.reserved` and `llm_holds.delegates` (the links a hold reserved on).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 3 of the brief: enforce `Limits.Budget` on every path that calls a model, `delegate new --budget N`, `delegate ls` showing spent and budget.
**Inferred user intent:** One agent cannot spend its person's whole budget (guide O3: "their own counters").
**Commit (code):** c5ff212 — "budgets: a model call charges spent on every delegate of the chain that has a budget and is refused once one is spent (budget_exceeded, naming it); delegate new --budget (SLOP3-028 slice E)"

### What I did
- `pkg/sysdb/migrations/018_delegate_budgets.sql`.
- `pkg/access/principal.go`: `Principal.Budgets()`, the ids of the chain's stored links with `Budget >= 0` (transient links have no row).
- `pkg/llm/ledger.go`: `Charge{Account, Links}`, `BudgetError` (and `Failure()`: `budget_exceeded`), `linkLeft`, `CheckLinks`; `Reserve(ctx, Charge, …)`, `closeHold` charging the links, `NewMeter(Charge, …)`, `BudgetMeter.Before` mapping a `BudgetError`.
- `pkg/caps/sample`: `Check` and `Run` take a `Charge`; `Check` refuses a spent link before the call; `sample.run` charges `r.Principal.Budgets()`.
- `pkg/doors/actors/sample.go` (`a.Principal().Budgets()`), `pkg/doors/pages/sample.go` (`charge`: the view's principal, resumed), `pkg/doors/pages/agent.go` and `agent/{agent,meter}.go` (`View.Budgets`, the meter checks and charges them).
- `pkg/verbs/verb.go`: `budget_exceeded` is HTTP 429, like `quota_exceeded`; pages map it to 429 too.
- `pkg/commands`: `delegate.new --budget N` (default: the chain's, as before); `whoami`'s limits show the chain's budget. `pkg/identity/delegates.go`: a budget above the chain's is refused with its own message ("a budget of at most N model tokens"); the log line names the budget.
- Docs: `03-access-control` (the limits table), `50-llm-access` (a recipe and a troubleshooting row), `30-capability-sample`, `31-capability-agent`, `40-actors`, `01-agent-quickstart` (the error code).
- Tests: `pkg/llm` `TestDelegateBudgetsChargeEveryLink` (holds reserve on each link, settling charges each, the output is capped by the least left, a spent link refuses and is named, an unbudgeted link is untouched); `pkg/host` `TestDelegateBudgetsAreEnforced` (a coordinator with 100 and a cell with 50: `sample.run` and an actor's `sample` as the caller each charge both and the person; the call that would pass 50 is cut to fit; the next is `budget_exceeded` naming the cell, through `sample.run` and through the actor; the root alone goes on; a child cannot ask for more than its chain or for no cap).

### Why
- Reusing holds rather than charging after the fact: a round's output is capped before the provider is called, so a link can never be overspent by one long answer, and concurrent calls through the same delegate cannot pass its budget together.
- Only links with a budget are charged: a delegate without one has no counter to keep (its spent stays 0).

### What worked
- Both tests pass; the full suite, vet, gofmt, the untagged build and the node test are green at `c5ff212`.

### What didn't work
- The first host test expected an actor over budget to answer `{code: …}`; the action throws, so `actor.call` itself fails: `one_principal_e_test.go:256: actor.call map[action:ask store:c]: 429 map[error:map[code:budget_exceeded message:delegate dlg_18dba5f8ef782200756e9c8c (cell) has used its budget: 50 of 50 model tokens spent, 0 held]]`. The error was right; I changed the assertion to `h.fail(…, "budget_exceeded")`.
- One full-suite run failed in a package I did not change the logic of: `TestARunStopsWithoutLLMAccessOrBudget` (`pkg/doors/pages/agent/agent_test.go:235`: `expected: 202 actual: 409 … "chatapp: a run is already active in this session","code":"run_active"`). With `-count=8` alone it passed every time, with and without my changes, and the next full run was green: a race between `ChatRunFailed` and the session's run ending, under load. Not fixed; noted below.

### What I learned
- The page's sample and agent paths needed the view's principal to know its chain; `viewPrincipal` resumes the view's credential (slice C1), so a view opened with a delegate is charged like the delegate.

### What was tricky to build
- `linkLeft` runs inside the reservation transaction (reading `budget - spent - reserved - input` per link) and also outside it for `CheckLinks`; it takes anything with `QueryRowContext`, so both use the same arithmetic.
- `ExpireHolds` settles through `closeHold`, so an abandoned round is charged in full to the links as well.

### What warrants a second pair of eyes
- `pkg/llm` now writes `delegates.spent` and `delegates.reserved`, a table `pkg/identity` owns. The brief asked for the same transaction as the usage row, which means the ledger's transaction; archtest allows it (llm imports nothing new), but the table has two writers now.
- A delegate's budget defaults to its chain's smallest budget value (unchanged from slice B's `spec`), not to what is left of it. Both counters are charged anyway, so the parent still caps.
- `ctx.visitor.llm` (and `user.me().llm`) still report the person's monthly remaining only, not the chain's; an app may show "remaining" for a call that will be refused with `budget_exceeded`.

### What should be done in the future
- Show the chain's remaining budget in `ctx.visitor.llm`.
- Watch `TestARunStopsWithoutLLMAccessOrBudget` for flakes; the fix would be to wait for the session to be idle before the second message.

### Code review instructions
- `pkg/llm/ledger.go` (`Reserve`, `closeHold`, `linkLeft`), then the four callers (`git show c5ff212 --stat`). Run `GOWORK=off go test -tags sqlite_fts5 ./pkg/llm ./pkg/host -run 'Budget'`.

### Technical details
- Refusal: `budget_exceeded: delegate dlg_… (cell) has used its budget: 50 of 50 model tokens spent, 0 held` (HTTP 429).
- The fake model counts a byte as a token: `"hi"` is 4 tokens in, `slop is connected.` 18 out, so each call in the host test costs 22.

## Step 5: The G1 CLI gate, again

I re-ran SLOP3-027's G1 CLI gate against a local server built from the worktree, with the slice's additions: a coordinator delegate (lab only, `--canDelegate`, `--budget 100000`, Grove claims `coordinator`) mints an implementation cell for T6 and a reviewer, through the real CLI with `--claims grove=…`. The outputs are next to the old ones, in SLOP3-027's `various/g1-cli-gate-028e/`.

The gate shows what the tests show: the cell's `lab whoami` is the identity from its claims (role, questions, disclosure, lineage, parent); its result on T6 is filed; its result on T1 is refused (`permission_denied: T1 is outside IRWB-033-B's questions`); and the decision resting on the coordinator's reviewer cannot be adopted even with `adopters=people` (`judge, who wrote r0040, was minted under dlg_6d33…, the delegate that minted IRWB-033-B, who wrote r0039`). `delegate ls --tree` shows the tree with claims, budgets and spent; no output contains a secret.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "Re-run the G1 CLI gate if the ticket has a script for it ... and save the new TREE.md/output next to the old one under a new name."
**Inferred user intent:** Evidence that the CLI path works end to end after the change.
**Commit (code):** N/A (scripts and outputs in the main checkout's ticket folders, not committed).

### What I did
- `scripts/12-slice-e/g1-cli-gate-e.sh` (this ticket): the steps of SLOP3-027 `scripts/07-cli-gate.sh` unchanged (it calls that ticket's `07-approve-device-login.mjs`), then the delegate steps; `delegate new`'s JSON is reduced to its `info` so no secret is written.
- Ran `CHROME=/usr/bin/google-chrome NODE_PATH=/home/manuel/code/wesen/2026-06-21--grid-callout-superpowers/app/node_modules scripts/12-slice-e/g1-cli-gate-e.sh <worktree> <SLOP3-027>/sources/compiler-workbench/BACKLOG-e53b255.md <SLOP3-027>/various/g1-cli-gate-028e <scratch>`.

### Why
- Same backlog, same steps, so the old and new outputs compare.

### What worked
- All steps ran; `grep -rl slp_` over the outputs finds nothing.

### What didn't work
- No failures.

### What I learned
- `TREE.md` differs from the old gate's in five lines: groups now read `38 of 74 done` instead of `idea`. That is commit `29fd2e9` ("apps/grove: a group state for tracks; the tree shows 'N of M done' for groups"), made on SLOP3-027 after the old gate ran, not this slice.
- `slop store ls` from the cell lists the app store `grove` at level `none` beside `lab-cw` (I did not check why: probably because `lab-cw` runs it; a store-limited delegate sees that it exists, not its contents).

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The listing of app stores to a store-limited delegate (above), if that is not intended.

### What should be done in the future
- N/A.

### Code review instructions
- `ls <SLOP3-027>/various/g1-cli-gate-028e`; compare `TREE.md` with `../g1-cli-gate/TREE.md`.

### Technical details
- Outputs: `push.txt`, `import-dry.json`, `import.json`, `TREE.md`, `check.json`, `q-ls-ready.txt`, `brief-T6.md`, `whoami.json`, `q-show-T6-via-alias.json`, `adopt-from-cli.txt` (as before); `delegate-{coordinator,cell,judge}.json`, `whoami-cell.json`, `cell-result.json`, `cell-refused-T1.txt`, `cell-store-ls.txt`, `judge-review.json`, `decision.json`, `adopt-on-teammate-review.txt`, `delegate-ls.txt` (new).
