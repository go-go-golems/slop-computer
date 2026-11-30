---
Title: 'Diary: slice A, the access model and the verb gate'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/allowed.go
      Note: the one verb gate
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/check.go
      Note: AudienceOf and Level with chain ceilings
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/principal.go
      Note: the new Principal, Limits and Delegate
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/principal_test.go
      Note: property tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/authz_test.go
      Note: explain --verb and program tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/verbs/verb.go
      Note: Table.Call through Allowed
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T18:39:50.349388984-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice A, the access model and the verb gate

This is the diary of the subagent that implemented slice A of SLOP3-028: the new `access.Principal` shape (subject, credential, chain, door, steps), tokens as one-link chains held in memory, chain ceilings in `Level`, and one verb gate (`access.Allowed`) that replaces `verbs.callable`. The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, starting from `fbf7251` (phase 0). Nothing was pushed.

## Step 1: Read the guide and map the blast radius

I read the guide's sections 6 to 13 and the code the slice touches: `pkg/access` (principal.go, check.go), `pkg/verbs` (verb.go, def.go), `pkg/authz`, the token resolvers in `pkg/doors/web/web.go` and `pkg/doors/pages/apitoken.go`, the actor visitor (`pkg/actor/actor.go`, `manager.go`), and `explain.can` in `pkg/commands/access.go`. The goal was to settle the few choices the guide leaves open before touching code, because the change is wide: 86 uses of `*access.Principal` outside `ttmp`, about 100 uses of the old kinds, scopes and `Role()`, and every verb definition carries `Scope`.

The outcome is a short list of local decisions (below) and no blocking question. Each one is small and keeps today's behaviour; they are recorded so a reviewer can check them.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for slice A (a subagent task, not a user message). Its operative parts: "Your slice (A): the access model and the verb gate, in memory. 1. The new Principal shape in pkg/access. A value type (pass `access.Principal`, not `*access.Principal`; the zero value means nobody and holds nothing) ... 2. Tokens become one-link chains, in memory only ... Keep the JavaScript-visible `ctx.visitor.via.kind` values exactly as today ... 3. The level function and audiences ... 4. One verb gate. In pkg/verbs remove `Verb.Scope` and `AdminOnly`; Effect becomes `read|write|govern|program` plus a separate `Stream bool` ... `access.Allowed(ctx, p, VerbSpec, store)` replaces `callable` ... Add an action `store.root` ... `slop explain can` must call `Allowed` ... 5. Other copies ... 6. Tests ..." plus rules (no compatibility layers, green at each commit, gofmt, stop after two failed fixes of the same error) and the diary requirement.
**Assistant interpretation:** Change the in-memory identity model and the verb gate only; storage, CLI and the later phases are out of scope.
**Inferred user intent:** Land the access model the later slices build on, with behaviour unchanged except where the guide says it changes on purpose.

### What I did
- Read `design-doc/01-...md` sections 6-13 (`sed -n 390,1100p`).
- `grep -rn '\*access\.Principal\|access\.Principal{' --include='*.go' .` (86 hits) and the old-field grep (106 hits) to size the change.
- Read `scripts/03-verb-dump/verbs.tsv` for every verb's scope, effect, action and AdminOnly. Mismatches between scope and effect: `app.verb`, `eval` (read/write), the ten govern verbs (write/govern), `sample.run` (write/stream). AdminOnly with a non-admin action: only `app.follow`, `sql.exec`, `sql.query` (all `store.admin`).

### Why
- The choices below have to be made once and applied everywhere; making them during the edit would scatter them.

### What worked
- `go list` shows `pkg/identity` does not import `pkg/access`, and `pkg/authz` imports `pkg/access` (for `CodeRightOf`). That fixes where things can live.

### What didn't work
- My first grep ran in zsh with an unquoted `--include=*.go`: `(eval):1: no matches found: --include=*.go`. Quoting the glob fixed it.

### What I learned
- `access.Allowed` cannot call `authz.Of` without an import cycle (`authz -> access`). The guide's `VerbSpec` carries the action; here it carries the action's floor (Store, Level, Admin) resolved by the caller instead.
- `Effect` must live in `pkg/access`, because `Limits.Effects` is one. `verbs.Verb.Effect` uses `access.Effect` directly; there is no second type.

### What was tricky to build
- N/A at this step.

### What warrants a second pair of eyes
- The local decisions:
  1. `access.Effect` has a bottom, `EffectNone` ("may do nothing"), below read. A token with no scopes gets `Limits{MaxLevel: none, Effects: none}` so it still cannot call any verb, as today (`HasScope(read)` was false for it). Without a bottom it would gain non-store reads such as `whoami`.
  2. The zero `Principal` (subject none) keeps today's audience for a nil principal: guest. So an anonymous visitor still matches `@guest` grants; "holds nothing" is read as "no authority of its own".
  3. `VerbSpec{Name, Effect, Store, Level, Admin}`: the floor is resolved by `pkg/verbs` from `authz.Of(action)`.
  4. `Visitor` keeps the display fields `TokenID`/`TokenName` (what `ctx.visitor.via` shows, which `--as` sets from the admin) and replaces `Scopes` with `Chain` (the authority modules act with). Merging them would let `--as` narrow by the admin's token, a behaviour change.
  5. `ViaLabel` uses the last step when there is one (`eval`), else the door, so log rows and `ctx.visitor.via.door` stay as today after `p.Through("eval")`.
  6. `explain.can` gains a `verb` argument: with it, the answer is exactly `Allowed` for that verb. `--action` alone has no effect to check, so it is asked as a read (documented in its trace).

### What should be done in the future
- N/A.

### Code review instructions
- Nothing to review yet.

### Technical details
- Guide 9.2 pseudocode is the contract for `Allowed` and `Level`.

## Step 2: The new Principal, Level's chain ceilings and Allowed in pkg/access

I rewrote `pkg/access/principal.go` around the guide's shape and added `pkg/access/allowed.go`. `Principal` is a value of `Subject`, `Cred`, `Chain`, `Door`, `Steps` and (for now) `Trusted`. `Limits` has `Meet`, `Within`, `Allows` and `NoLimits`; `ScopeLimits` maps a token's scopes onto limits; `TokenPrincipal` builds the one-link chain. `check.go` lost `kindCap`; `audienceCap` keeps the audience ceilings and a loop adds one ceiling and one trace line per chain link. `AudienceOf` lowers admin to member when `p.Limits().Admin` is false, and is safe on a nil `*Checker` so the gate works on a table without stores.

The packages `access`, `authz` and `verbs` compiled on the first try after this step.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 1 and 3 of the brief, and the `Allowed` half of item 4.
**Inferred user intent:** One place that decides levels and verb calls, with tokens expressed as chains.
**Commit (code):** a2adf5d (together with steps 3 and 4) — "access: one Principal value, tokens as one-link chains, one verb gate (SLOP3-028 slice A)"

### What I did
- `pkg/access/principal.go`: Subject/Cred/Delegate/Holder/Limits/Effect types; `PersonPrincipal` (Cred session), `StorePrincipal`, `TokenPrincipal`; methods `ID`, `Limits`, `IsSession`, `Token`, `Via`, `Through`, `Narrow`, `IsAdmin`, `ViaLabel`. Removed `Kind*`, `TokenID`, `TokenName`, `Scopes`, `Role()`, `HasScope()`, `access.System`.
- `pkg/access/check.go`: `AudienceOf`, `Matches`, `level` on values; chain ceilings.
- `pkg/access/allowed.go`: `VerbSpec{Name, Effect, Store, Level, Admin}` and `Checker.Allowed` per guide 9.2.
- `pkg/authz/actions.go`: `StoreRoot` with code.push's spec.

### Why
- `Effect` sits in `access` because `Limits.Effects` is one; `verbs` uses `access.Effect` (no second type).
- The refusal messages keep today's text ("this token lacks the write scope", "%s needs a token with the admin scope", "%s is for admins", "sign in to %s"); `pkg/host/modules_test.go:91` checks "admin scope".

### What worked
- `GOWORK=off go build -tags sqlite_fts5 ./pkg/access ./pkg/authz ./pkg/verbs` passed with no output.

### What didn't work
- My first `Write` of principal.go was refused: `File has not been read yet. Read it first before writing to it.` I read three lines and wrote again.

### What I learned
- The guide's guest rule (`v.Effect != read && aud == guest && !spec.Store`) would refuse `eval` to guests, which today has Scope read and is allowed. I exempt `program` from the guest rule as from the effect check, since its steps are checked.

### What was tricky to build
- `Meet` must be a true meet for the property test: `Stores` nil means any and an empty slice means none, so the intersection of two non-nil lists is always non-nil; the result is sorted and deduplicated so `Meet(a,b)` and `Meet(b,a)` compare equal. `Effects` "" is normalized to `none`.

### What warrants a second pair of eyes
- `Limits.Within` compares `Expires` and `Budget` with 0 and -1 meaning "no cap"; `Narrow` relies on it.
- The guest rule now refuses only non-store writes, and tests the audience, so pending users are refused non-store writes too (guide 9.2, on purpose). A guest's store writes go to the level and the db rules.

### What should be done in the future
- Slice B replaces `ScopeLimits`/`TokenPrincipal` with rows from a delegates table.

### Code review instructions
- Read `pkg/access/principal.go`, then `pkg/access/allowed.go`, then the chain loop at the end of `Checker.level` in `pkg/access/check.go`.

### Technical details
- Scope mapping: none → `MaxLevel none, Effects none`; read → `Effects read`; read,write → `Effects write`; +admin → `Admin true`, and `Effects govern` when write is also there.

## Step 3: Callers: verbs, doors, the actor bridge, explain.can

With `access` settled, I removed `Verb.Scope` and `AdminOnly`, changed every `*access.Principal` to `access.Principal`, and fixed callers until the tree built. Most of it was mechanical (scripts below); the rest was hand-edited: the token resolvers, the door labels, the actor `Visitor`, the module and platform bridges, `whoami`, `token.new`, and `explain.can`.

A dump of the new verb table, compared against the evidence dump `scripts/03-verb-dump/verbs.tsv` under the intended mapping (stream → write+Stream; eval, app.verb → program; AdminOnly store.admin → store.root), was identical for all 93 verbs. That comparison caught one regression of my own script first: `sample.run` had lost its write effect.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 2, 4 and 5 of the brief.
**Inferred user intent:** The new model used everywhere, with no old fields left and no adapters.
**Commit (code):** a2adf5d — "access: one Principal value, tokens as one-link chains, one verb gate (SLOP3-028 slice A)"

### What I did
- `pkg/verbs/verb.go`: `Table.Access *access.Checker` replaces `Table.Stores`; `Call` runs `Check` (verb exists, gate without the store, required args), then looks the store up and calls `Allowed` with it; `Verb.Spec()`; `Callable(ctx, p, v)`; `Check(ctx, p, name, a)`. Error messages for the store floor are kernelEnv.open's ("X on S needs L", "no store S").
- `pkg/verbs/def.go`: `Def.Effect access.Effect`, `Def.Stream`; `Effect` type removed from verbs.
- Every `Def`: `Scope: verbs.Write` → `Effect: access.EffectWrite` (dropped where an Effect existed), `Scope: verbs.Read` and `AdminOnly: true` dropped; `eval`, `app.verb` → `EffectProgram`; `app.follow`, `sql.exec`, `sql.query` → `authz.StoreRoot`; `sample.run` → `Effect write, Stream true`.
- `pkg/doors/web/web.go`: `Principal` returns the zero value for nobody; `PersonAs` returns `(Principal, bool)`; new `TokenAs` builds the chain; `WithPrincipal` deleted (and the registry `Host.WithPrincipal` method). `pkg/doors/pages/apitoken.go` uses `TokenAs` and `Limits().Effects`.
- `pkg/doors/api/api.go`, `pkg/doors/mcp/mcp.go`: `p.Via("office"|"http"|"cli"|"mcp")`, decided by `p.IsSession()` / `Cred.Kind`.
- `pkg/commands/eval.go`: `p.Through("eval")`; `pkg/commands/appverbs.go`: the door kept, `Via("verb")` when empty.
- `pkg/actor`: `Visitor.Scopes` → `Visitor.Chain`; `CameWith` takes token id and name from `p.Token()`; `credOf` maps `CredDelegate` → "token".
- `pkg/doors/actors/modules.go`, `platform.go`: `withChain` re-narrows the rebuilt person with `Narrow` over the visitor's chain; `actAs`'s write flag is `v.Effect != access.EffectRead`.
- `pkg/commands/people.go`: `whoami` kind via `kindOf`, scopes read from the token row; `token.new` compares `ScopeLimits(requested)` with `p.Limits()`.
- `pkg/commands/access.go`: `explain.can --verb` (new) is `Allowed` for that verb; `--action` goes through `Allowed` as a read; `groupPrincipal` returns `(p, ok, err)` because the zero principal now means @guest.

### Why
- The visitor keeps the display fields `TokenID`/`TokenName` separate from `Chain`, because `actor.call --as` shows the admin's token while acting with the person's (empty) chain; merging them would narrow `--as` calls by the admin's token.

### What worked
- After the fixes `GOWORK=off go build -gcflags=-e -tags sqlite_fts5 ./...` printed nothing, and the first full run `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` was all `ok` (pkg/host 57.5 s) after updating the four test files that used removed fields.

### What didn't work
- `files=$(grep -rl ...) && sed -i ... $files` in zsh: `sed: can't read pkg/kernel/open.go` followed by the file list — zsh does not split an unquoted variable. Rerun under `bash -c` with `xargs`.
- My nil-fixer script first matched the operator column and printed `NOMATCH pkg/doors/auth/auth.go 136 	if p == nil || sess == nil {`; Go reports these errors at the `nil` operand. Matching any `x == nil` spanning the column fixed it. `go vet` stops at the first type error per package, so I switched to `go build -gcflags=-e` to see all of them.
- The scope-rewrite regex kept `Effect: verbs.EffectStream` lines' existing Effect and dropped `Scope: Write`, so `sample.run` became Effect read. The verb-table diff caught it; fixed to `Effect: access.EffectWrite, Stream: true`.
- An unchecked `str.replace` in my edit of `eval.go` missed a comment because an earlier script had already rewritten `verbs.EffectRead`; fixed in 8ef8897.

### What I learned
- `p == nil` checks become `p.ID() == ""` (only nobody has an empty id); `Subject.IsGuest()` is a guest's account only, not nobody.

### What was tricky to build
- `explain.can --subject @guest` used `(nil, nil)` both for "anonymous" and for "not a group"; with a value type these collide, hence the `ok` result.

### What warrants a second pair of eyes
- `actAs` now treats program verbs (eval, app.verb) as writes through a module, so a store principal (alarm, reactor) is refused them; today their Scope read let them through. Guide 9.3 asks for effect; no test covers it.
- `ViaLabel` of a token's call through a module now carries the token id (`app:grove:tok_…`), because the bridge re-narrows with the chain instead of re-marking only the scopes. The door parser (`pkg/actor/actor.go` `door`) cuts at the first `:`, so `ctx.visitor.via.door` is unchanged.
- `explain.can --action` asks with effect read; only `--verb` checks a write's effect. A reviewer may prefer a different default.

### What should be done in the future
- Slice B: `identity.Authenticate`, delegates storage; later slices: permits, views keeping a credential, opaque fields.

### Code review instructions
- `pkg/verbs/verb.go` (`Call`, `Check`, `gate`, `Spec`), `pkg/doors/web/web.go` (`TokenAs`), `pkg/doors/actors/modules.go` (`actAs`, `withChain`), `pkg/actor/manager.go` (`VisitorOf`, `CameWith`, `credOf`), `pkg/commands/access.go` (`explain.can`).
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/access ./pkg/verbs ./pkg/commands ./pkg/host`.

### Technical details
- Verb-table check: a throwaway test printing `name, effect, stream, action` for `listed().All()`, sorted and diffed against the evidence TSV transformed with awk; output `SAME`, 93 lines each.

## Step 4: New tests, full suite, commits

I added the tests the brief asks for and checked that two of them fail on a mutated `pkg/access` (Meet taking the max level; the Stores ceiling disabled), then restored the code. The full suite is green at every commit.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 6 of the brief.
**Inferred user intent:** Evidence that narrowing never widens and that the gate and explain agree.
**Commit (code):** 4d5d01c — "access, host: tests for narrowing, admin tokens, explain --verb and programs (SLOP3-028 slice A)"; 8ef8897 — "commands: eval's read-only comment says effect, not scope (SLOP3-028 slice A)"

### What I did
- `pkg/access/principal_test.go`: `TestLimitsMeetIsAMeet`, `TestNarrowNeverWidens` (400 random cases over an in-memory Directory), `TestAdminTokenWithoutTheAdminScopeIsAMember`, `TestChainCeilings`.
- `pkg/host/authz_test.go`: `TestExplainVerbMatchesTheDispatcher` (read and read-write tokens over docs.get, docs.set, grant.ls, grant.set, sql.query, files.ls on a stranger's store), `TestReadTokensRunProgramsOfReads` (an inline app with a read verb and a write verb).

### Why
- Pinboard's verbs all go through `actor.call` (Effect write), so they cannot show a read program; the inline app uses `board().docs.get` and `docs.set`.

### What worked
- Mutation checks: `MaxLevel: max(...)` in Meet → `--- FAIL: TestLimitsMeetIsAMeet`; Stores ceiling disabled → `--- FAIL: TestChainCeilings`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...`: all packages ok; `gofmt -l pkg cmd` empty; `GOWORK=off go vet -tags sqlite_fts5 ./pkg/...` clean; `GOWORK=off go build ./...` (no tag) builds.

### What didn't work
- First draft of the program test used Pinboard's `board describe`: `403 ... this token lacks the write scope`, because its verb calls `actor.call`. Same as before the refactor; replaced with the inline app.
- First eval read used `.data.title` on `docs.get`'s result: `TypeError: Cannot read property 'title' of undefined`; the test now checks the returned JSON.

### What I learned
- `TestNarrowNeverWidens` does not catch a missing Stores ceiling, because both sides skip it consistently; `TestChainCeilings` covers it.

### What was tricky to build
- Drawing delegates inside a limit: `within` meets a random limit with the parent's and retries until `Within` holds.

### What warrants a second pair of eyes
- Whether `explain.can --verb`'s grid should cover every verb in the table (guide 13 says so); this one covers six verbs across both outcomes.

### What should be done in the future
- A grid over every verb and more principals once `Run` receives the decision (later slice).

### Code review instructions
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/access -v -run 'Meet|Narrow|Admin|Chain'` and `./pkg/host -run 'ExplainVerb|ReadTokensRunPrograms'`.

### Technical details
- Commits on `task/slop3-028-one-principal`: a2adf5d, 4d5d01c, 8ef8897 (on top of fbf7251). 67 files changed, 1431 insertions, 655 deletions.
