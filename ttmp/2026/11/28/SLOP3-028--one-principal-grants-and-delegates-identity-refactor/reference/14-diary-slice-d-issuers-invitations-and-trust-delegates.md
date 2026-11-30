---
Title: 'Diary: slice D, issuers, invitations and trust delegates'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/check.go
      Note: 'level, grantsSeen, deadGrant: issuer liveness with O8''s rule'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/issuer_test.go
      Note: issuer liveness tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/commands/access.go
      Note: invite.new/ls/rm
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/actors/modules.go
      Note: 'bridge: UsingTrust with nobody behind'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/pages/siteinvites.go
      Note: the page door's invitations and redemption
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/one_principal_d_test.go
      Note: the slice's host tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/migrations_d_test.go
      Note: migrations 015-016 tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/trust.go
      Note: trust delegates and UseTrust
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/trust_test.go
      Note: trust delegate and migration 017 tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/registry/invites.go
      Note: invitations (were share links)
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/scripts/11-issuer-liveness/measure.py
      Note: D3 measurement
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T21:13:56.070990622-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice D, issuers, invitations and trust delegates

This is the diary of the subagent that implemented slice D of SLOP3-028 (guide phase 5): every grant gets an issuer and counts only while that issuer still holds its level, share links become invitations, and trusted modules act through a trust delegate held by the app instead of a `trusted` flag on the principal. The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, on top of slice C2 (`224ddca`). Nothing was pushed.

## Step 1: Read the guide and the code; measure D3 before changing the rule

I read guide sections 7.2, 7.3, 8.3, 9.2, 9.3, 9.6 (the brief's "7.6, invitations" is 9.6 in the guide as it stands), 10.5, 11 (D3, D9), 12 (phase 5), 13 and 14 (O6, O8), `reference/04` on grants, links and trust rows, and the C2 diary's deferred list. Then the code: `pkg/access/{check,minter,principal}.go`, `pkg/registry/{links,stores}.go`, `pkg/identity/{authenticate,delegates,guests}.go`, `pkg/policy/modules.go`, `pkg/actor/{catalog,modules}.go`, `pkg/doors/actors/modules.go`, `pkg/doors/pages/{sitelinks,live}.go`, `pkg/commands/{access,actors}.go`, the migrations and `internal/archtest/roots_test.go`.

The brief asked to measure first: which direct grants would stop counting under issuer liveness. I wrote `scripts/11-issuer-liveness/measure.py`, which implements the rule independently of the Go code (O8's recursion included) over a copy of a `system.db`, opened read-only. There is no `~/.local/share/slop`; `slop serve --local` defaults to `./data`, and no checkout has one. The only local data directories are three caches under `~/.cache/slop-v3-import/` from November 2. All three have zero grants, so nothing real would be lost and there was nothing to stop for. The staging server (slop.yolo) is not readable from here. On a seeded scenario dataset (the current schema, made by a real `slop serve --local`, plus `seed.sql`) the script finds the seven direct grants and one link grant the scenario was built to lose.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for slice D (a subagent task, not a user message). Its operative parts: "Your slice (D): grants with issuers, invitations, trust delegates. 1. **Measure first (D3).** Before changing the rule, write a script (ticket scripts/11-…) that, for a slop data directory, lists every direct grant whose `created_by` would make it stop counting under issuer liveness ... If the real data shows grants that would be lost and are clearly intended ..., stop and report before changing behavior. 2. **Issuer liveness.** Every grant counts only while its issuer still holds at least its level (guide 9.2), generalizing `deadLink`. Use O8's recommended rule for recursion ... Grants with `created_by` empty or `system` ... count as issued by the owner. ... Each ignored grant gets a trace line ... Keep share links working exactly as today ... 3. **Invitations (guide 7.6).** ... `slop invite new <store> --level view|interact [--email E] [--hours N] [--uses N]` ... `slop invite ls <store>`, `slop invite rm <id>` ... if share links and invites turn out to be the same thing with a different landing (guest creation), unify them and say so ... 4. **Trust delegates (root switch #4, O6).** `slop app trust <app> <module>` makes a delegate with holder `app:<app>`, subject the admin who ran it, effects read ..., admin power yes, and records which module it is for (a claim or a column; pick one). The bridge uses it through `a.Self()` narrowed by that delegate instead of `Trusted`; it is live only while its subject is a platform admin ... Migrate existing trust rows to such delegates and drop the old table/flag. Remove `Minter.Trust`, `Actor.Trusted` and the unexported `trusted` flag on Principal. Every existing trust test keeps its assertions. 5. **Tests.** ..." plus the out-of-scope list (via kinds, claims semantics, budgets, pairing codes, the people-and-agents page, Grove), the rules (no compatibility layers; stop and ask on a non-local choice; green, gofmt, vet, untagged build at each commit; archtest green; stop after two failed fixes of one error) and the diary requirement.
**Assistant interpretation:** Finish guide phase 5: one liveness rule for every grant, share links generalized into invitations, and the last flag-based root switch (#4) replaced by a stored, revocable delegate.
**Inferred user intent:** After this slice every source of authority in slop is either a principal's own standing or a stored, attributable, revocable record whose issuer's standing it depends on; nothing is a flag.

### What I did
- `scripts/11-issuer-liveness/measure.py <system.db>`: reads people, stores, links, grants and subscriptions read-only; for each grant whose issuer is not the system and not the owner, judges the issuer by O8 (owner column, `@admin`, grants issued by the owner or the system, guests capped at interact) and lists the grants whose issuer holds less than `min(level, admin)`. Link grants are listed apart.
- `scripts/11-issuer-liveness/seed.sql`: two stores owned by olga and one case per row (an admin's grant, the owner's, a grant through an owner-made admin, one through a non-owner grant, a demoted admin's, a removed person's, a disabled person's, a cycle, the kernel's, a group grant, links by the owner and by a member).
- Ran it on a fresh schema (`slop serve --local --data $SCRATCH/d3/data`, stopped after the schema existed) plus the seed (`scenario.out`), and on copies of the three cached data directories (`local-data.out`).

### Why
- The script reimplements the rule rather than calling the Go code so that it can be run against a data directory before the code changes, and so it is a second opinion on the Go rule.

### What worked
- Real data: `local_data` 0 people, 0 grants; `s6data` 1 person, 100 stores, 0 grants; `s7data` 1 person, 2 stores, 0 grants. Direct grants that would stop counting: 0 in each. Link grants: 0.
- Scenario: 15 grants (13 direct, 2 link); 7 direct and 1 link grant would stop counting, exactly the rows built to (dan's re-grant through cara, the demoted admin's, the removed and the disabled issuer's, both halves of the cycle, pat's interact above the view pat holds; the link made by dan).

### What didn't work
- The first scenario put an owner-made `@member view` grant on the same store as every case, so every member held `view` and the view-level re-grants all survived (4 found instead of 7). That was the script being right; I moved the group-grant case to a second store.

### What I learned
- O8's rule is strict: a person who holds a level only through a grant that a non-owner made (say, a store admin made by the owner) is judged as holding nothing when they grant further. In the scenario, cara (admin by the owner's grant) can grant dan interact, and dan's further grant to eve dies. The guide's recommendation accepts this; it is the price of termination in one step.

### What was tricky to build
- Nothing in the script itself. The real data question was where the data lives: `slop serve` defaults to `./data` relative to where it runs, not an XDG path; I searched `~/code`, `/tmp`, `~/.cache` and `~/.local` for `system.db`.

### What warrants a second pair of eyes
- The measurement says nothing about staging (slop.yolo), which is the only deployment with real people. Running `measure.py` on a copy of its `system.db` before deploying this slice would be the real D3 review.

### What should be done in the future
- Run `measure.py` against staging's `system.db` (copied, read-only) before deploying.

### Code review instructions
- `python3 -I scripts/11-issuer-liveness/measure.py <copy of system.db>`; `scenario.out` and `local-data.out` are the recorded runs (paths to scratch replaced by `$SCRATCH`).

### Technical details
- The script needs no `issuer` column: it derives the issuer as migration 015 does (link creator, else `created_by`, else system). It prints only ids, levels and reasons.

## Step 2: Issuer liveness for every grant

With nothing to lose in the real data, I changed the rule. Migration 015 adds `grants.issuer` and fills it the way the guide's 8.3 says. `deadLink` became `deadGrant`, applied to every grant: a link grant still dies with its link, and any grant not issued by the system dies when its issuer no longer holds `min(level, admin)` on the store. The commit is `f5c3aa7`.

The recursion follows O8 with one refinement I had to add: the issuer is judged by its non-grant sources plus the grants issued by the owner or the system, and an owner's grant there counts only while the owner holds the level by non-grant sources alone. Without that last part, `TestLinkGrantsEndWithCreator` failed: the creator there is the store's owner, disabled, and treating "issued by the owner" as always live kept the grant alive. So the brief's "grants with created_by empty or system count as issued by the owner" became "count as issued by the system, which is always live", and owner-issued grants are judged (the owner's own level: the column, unless disabled).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Generalize `deadLink` to every grant with O8's termination rule, keep share links' behavior and their tests, and trace every ignored grant.
**Inferred user intent:** One liveness rule instead of a special case for links (D3).
**Commit (code):** f5c3aa7 — "access: every grant has an issuer and counts only while the issuer holds its level; O8's one-step rule (SLOP3-028 slice D)"

### What I did
- `pkg/sysdb/migrations/015_grant_issuer.sql`: `issuer TEXT NOT NULL DEFAULT 'system'`, filled from the link's creator, else `created_by`, else `system`.
- `pkg/sysdb/records.go`: `Grant.Issuer`; `GrantLink` loses `Creator` (the issuer is on the grant).
- `pkg/registry/stores.go`: `Grants` reads the issuer; `SetGrant` writes `issuer = actor` (`system` for none). `pkg/registry/links.go`: `RedeemLink` writes the link's creator as issuer (created_by stays the redeemer). `pkg/identity/guests.go`: `MoveGrants` (a guest's grants claimed by a user) keeps each grant's issuer.
- `pkg/access/check.go`: `level(ctx, p, st, seen)` with `seen` one of `everyGrant` (Level), `ownersGrant` (judging an issuer: only grants by the owner or the system), `noGrant` (judging the owner behind an owner's grant); `deadGrant` replaces `deadLink`; `GrantInactive` covers every grant; ignored grants trace `grant <subject> <level> on <store> (<via>) ignored: its issuer <id> no longer holds <level>` (or `is gone`, or `its link was revoked or has expired`). A `store:<id>` issuer is judged as that store acting as itself.
- Tests: `pkg/access/issuer_test.go` (`TestGrantDiesWithItsIssuersLevel`, `TestGrantOfARemovedMember`, `TestOwnerAndAdminGrantsSurvive`, `TestIssuerCyclesTerminate`), `pkg/identity/migrations_d_test.go` (`schemaBefore` helper, `TestGrantsMigrateWithIssuers`).
- `pkg/doc/topics/03-access-control.md`: sources and the Grants section explain issuers.

### Why
- A separate `issuer` column rather than reusing `created_by`: for a link grant the row's author (the redeemer) and the authority it spends (the link's maker) differ, and the guide's schema names it.
- `noGrant` for the owner: one more step, still bounded, and it keeps a disabled owner's share links dying as today.

### What worked
- `go test -tags sqlite_fts5 ./pkg/access/` and the share-link host tests (`TestShareLinks`, `TestLinkGrantsEndWithCreator`, `TestExpiredLinkGrantsInert`, `TestGuestClaim`) pass unchanged. Full suite: `go test -tags sqlite_fts5 ./...` green (72 s).

### What didn't work
- First version: `ownersGrant(g, st)` treated a grant issued by the owner as live without judging the owner. `go test ./pkg/host/ -run 'Link|Grant|...'` failed: `authority_test.go:129: a link whose creator holds nothing must not open the store` (the creator was the disabled owner). Fixed by judging owner-issued grants too (`noGrant`).
- Two of my own test expectations were wrong, not the code: the grants table's key is `(store, subject, via)`, so a second direct grant to the same subject replaces the first; and O8 ignores a grant whose issuer holds the level only through another non-owner grant (my "cara by bob's live grant" expected view, the rule says none). I rewrote the cases to say what the rule says.

### What I learned
- The brief's "created_by empty or system count as issued by the owner" and the guide's "`system` (always live)" differ when the owner is disabled. I followed the guide: such grants are the system's.

### What was tricky to build
- Termination with owners. O8 says "plus grants whose issuer is the owner", but an owner can be disabled, and then judging the owner's grant needs the owner's level, which needs grants again. The three-valued `grantsSeen` bounds it: Level → judge the issuer with owners' grants → judge the owner with no grants. No path recurses further and nothing can cycle.

### What warrants a second pair of eyes
- Performance: every matching grant not issued by the system now costs a person lookup and a second grants read for its issuer (a third for an owner-issued grant while judging). Stores with many re-granted people will feel it on every Level call. A per-call cache of `(issuer, store) → level` would be the fix if it shows.
- Claimed direct grants migrated from before this slice: `MoveGrants` used to overwrite `created_by` with the claiming user, so migration 015 makes them self-issued, and they die (the user judged without that grant). They are rare (a guest who held a direct grant, then signed up and kept it). The measure script lists them.

### What should be done in the future
- N/A beyond the staging measurement.

### Code review instructions
- `pkg/access/check.go` (`level`, `grantsSeen`, `deadGrant`, `byOwner`, `bySystem`); then `pkg/access/issuer_test.go`.
- `go test -tags sqlite_fts5 ./pkg/access/ ./pkg/identity/ && go test -tags sqlite_fts5 ./pkg/host/ -run 'Link|Grant|Share|Guest|Claim|Worked|Explain'`.

### Technical details
- `deadGrant(g, st, seen)`: link dead → reason; issuer `""`/`system` → live; else need `min(level, admin)`; issuer judged with `ownersGrant` (from Level) or `noGrant` (while judging).

## Step 3: Invitations are share links; unify them

Before writing invitations I read how share links work, and they already are what the brief describes: opening `?k=<secret>` on a live host makes a guest when nobody is signed in (or reuses the guest by its cookie, `siteOpenView` → `newGuest`), writes a grant via the link, and since step 2 that grant's issuer is the link's maker, so it dies with the maker's level. The only differences were a recorded email, a bound on uses, hours instead of days, and who may make one. So, as the brief allowed, I unified them rather than adding a second mechanism: the `links` table became `invites` (guide 8.3 and D9 say the same), `link.new/ls/rm` became `invite.new/ls/rm`, and everything that named links followed. The commit is `c2c270d`.

The one behavior change beyond the new options is who may invite: the brief says "a store's admin", where share links needed the owner (`store.owner`). An admin of a store can already `grant set` any level up to their own, so letting them invite at view or interact adds no power. With that, `store.owner` had no user left and I removed the action.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** `slop invite new/ls/rm` with `--level`, `--email`, `--hours`, `--uses`; the landing makes or reuses a guest and writes a grant issued by the inviter, via the invite; revoking removes its grants; unify with share links if they are the same thing.
**Inferred user intent:** One way to let someone in without an account, attributable to whoever let them in.
**Commit (code):** c2c270d — "invites replace share links: invite.new/ls/rm with --email, --hours, --uses; a guest by the link, the grant issued by the inviter (SLOP3-028 slice D)"

### What I did
- `pkg/sysdb/migrations/016_invites.sql`: `invites (id, store, level, issuer, secret_hash, email, max_uses, used, created_at, expires_at, revoked_at)`, filled from `links` (same ids and hashes, `created_by` → `issuer`, `used` = grants it gave), then `DROP TABLE links`. I left out the guide's `makes_guest`, `agent_quota` and `budget` columns: they belong to pairing and budgets, later slices.
- `pkg/sysdb/records.go`: `Invite` (with `Live`: not revoked, not expired, not used up) replaces `Link`; `GrantInvite` replaces `GrantLink`.
- `pkg/registry/invites.go` (was `links.go`): `CreateInvite(actor, via, InviteSpec)`, `Invites`, `InviteByID`, `RevokeInvite`, `RedeemInvite` (refuses revoked, expired or used up; only a written grant increments `used`). New ids are `inv_`.
- `pkg/commands/access.go`: `invite.new` (`--level`, `--email`, `--hours`, `--uses`, `--url`), `invite.ls`, `invite.rm`, all `authz.StoreAdmin`; `pkg/authz/actions.go`: `StoreOwner` removed.
- Pages: `siteinvites.go` (was `sitelinks.go`), `/_site/invites` and `/_site/invites/<id>/revoke`, `siteOpenView` takes `invite` and answers `invite_invalid` (the guide's code); `siteAccess` returns `invites`; the system-log follower reacts to `invite` changes. `pkg/registry/registry.go` `storeVersion` reads invites. `pkg/registry/live.go` `Affects` lists `invite`.
- `pkg/doors/pages/assets/shell.js` (hand-written): the new endpoint, field and code. `web/admin/src/views.jsx`: the store's Invitations table (email, used of max, standing) and `invite.*`; rebuilt with `npm ci && node build.mjs && node build.mjs --app ../../apps/backoffice` (outputs `pkg/doors/office/admin/*`, `apps/backoffice/*`).
- `use('system').invites.{list,create,revoke}` replace `links.*` (`pkg/doors/actors/modsystem.go`).
- `scripts/reports/publish.py` calls `invite new --hours` and reads `invite`/`secret`. Docs: `03-access-control.md` (an Invitations section replaces Share links; the floor table; the trace example; troubleshooting), `02-deploying-apps.md`, `01-pinboard.md`, `11-app-manifest.md`, `doc/claude-apis/README.md`, the CLI group list.
- Tests: the share-link host tests moved to the new names (`token` → `secret`, `days` → `hours`, `link_invalid` → `invite_invalid`, `its link was revoked` → `its invite was revoked`), assertions unchanged. New `pkg/host/one_principal_d_test.go`: `TestInvitationMakesAGuestAndDiesWithItsInviter` (a store admin by the owner's grant invites; guest with the level; same guest by cookie; used and uses; the grant's via and issuer; the inviter lowered to view → no access and the explain trace line; back to admin → access; revoke → gone and `invite_invalid`; an interact member may not invite), `TestInvitationsUsedUpOrExpiredRefuse`. `pkg/identity/migrations_d_test.go`: `TestLinksMigrateToInvites`.

### Why
- Unify instead of a second table: the landing, the grant, the liveness and the revocation were already identical; two mechanisms would have had to be kept in step forever.
- `?k=` stays the URL parameter: it is the shell's and every existing link's, and renaming it would only break links people have already sent.

### What worked
- Every test listed in guide 13 for links passes with only the renames: `TestShareLinks`, `TestLinkGrantsEndWithCreator`, `TestExpiredLinkGrantsInert`, `TestGuestClaim`, and live_test's private-cache test. Full suite green; vet clean; untagged build.

### What didn't work
- The first full run failed two tests I had not touched: `pathspace_test.go:723: store.type: no "_stores/crm type=contacts" (saw [])` and `pathspace_test.go:827: grant raised: no "_stores/crm level=interact" (saw [])`. Cause: `storeVersion` in `pkg/registry/registry.go` still read `SELECT id FROM links`; the query failed after the table was dropped, its error is discarded, and the version stayed 0, so the live refresh sent nothing. My earlier grep looked for `INTO grants|FROM grants` and the Go names, not the SQL table name. Fixed by reading `invites` and the `invite` change kind.

### What I learned
- A dropped table is found by the compiler only through Go names; raw SQL that swallows its error fails as a silent zero. `grep -rn "links" --include=*.go` over SQL strings is the check to run when dropping a table.

### What was tricky to build
- Making sure no use was consumed by re-opening: `RedeemInvite` returns before writing when the visitor already holds the level, and `used` is incremented only beside a written grant, in the same transaction.

### What warrants a second pair of eyes
- Inviting moved from the owner to a store's admins (the brief's wording). The page shell's sharing dialog (`managed` in `pkg/doors/pages/live.go`) still requires the owner or a platform admin, as before: I left the page's UI alone.
- An expired invite's grants stop counting (as expired links' did, `TestExpiredLinkGrantsInert`), but a used-up one's do not: `GrantInvite.Live` ignores uses on purpose.

### What should be done in the future
- The guide's invite fields for pairing and budgets (`agent_quota`, `budget`, `makes_guest`) when phase 7 needs them.

### Code review instructions
- `pkg/registry/invites.go`, `pkg/sysdb/migrations/016_invites.sql`, `pkg/commands/access.go` (`invite.*`), `pkg/doors/pages/siteinvites.go`, then `pkg/host/one_principal_d_test.go`.
- `go test -tags sqlite_fts5 ./pkg/host/ -run 'Invitation|Share|Link|Guest|Registry' ./pkg/identity/ -run Migrate`.

### Technical details
- `slop invite new <store> --level view|interact [--email E] [--hours N] [--uses N] [--url U]` → `{invite: {id, store, level, issuer, email, maxUses, used, createdAt, expiresAt, uses}, secret, url}`; `slop invite ls <store>`; `slop invite rm <id>`.

## Step 4: Trust delegates replace the trusted flag

Root switch #4 was a flag: `Minter.Trust` set `Principal.trusted` on a store principal, and `AudienceOf` then gave that store the admin audience through a trusted module. I replaced it with what the guide's 10.5 describes. `slop app trust <app> <module>` now mints a delegate whose subject is the admin who ran it, held by the app (`holder_kind 'app'`, `holder_ref` the app store), for the module (a `module` column, plus `module_config` for the admin's configuration), with effects `read`, admin power and at most `admin`. With nobody behind an event, the module bridge asks for `a.UsingTrust(module)`: `a.Self()` handed to `identity.UseTrust`, which checks the delegate is current and mints the root (subject the admin, credential and chain the trust delegate, cause the store). The commit is `8407046`.

Before changing anything I measured what depended on the flag: with `Actor.Trusted` short-circuited to return its argument, only `TestSystemModule` failed (its reactor's `system.stores.list()`). Every other trust test exercises the gate, not the principal, and all of them pass unchanged after the switch.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make `app.trust` a stored delegate of the trusting admin, held by the app; use it, through `a.Self()`, wherever `Trusted` was used; migrate trust rows; delete `Minter.Trust`, `Actor.Trusted`, `Principal.trusted`, and the old table.
**Inferred user intent:** No authority from a flag: the last root switch that was not a credential becomes one, revocable and attributed to a person, live only while that person is an admin.
**Commit (code):** 8407046 — "trust delegates: app.trust mints a delegate of the admin held by the app, for the module; the bridge reads through a.Self() using it; Trusted is gone (SLOP3-028 slice D)"

### What I did
- `pkg/sysdb/migrations/017_trust_delegates.sql`: `delegates.module`, `delegates.module_config`, a partial unique index (one live trust per app and module); every `app_modules` row becomes a delegate (`dlg_` id, subject and issuer `granted_by`, name `trust <app> with <module>`, `created_at` = `granted_at`); `DROP TABLE app_modules`.
- `pkg/identity/trust.go`: `TrustLimits`, `ModuleTrust`, `Trust` (platform admins only; revokes the app's earlier delegate for the module, logs the `module` change as before plus a `delegate` change), `Untrust` (revokes), `ModuleTrust` (live row; `Current` = subject `system` or a person whose role is admin, today's `currentSQL`), `Trusted`, `AppModules`, `UseTrust(ctx, self, app, module)`, `ErrNotTrusted`.
- `pkg/identity/delegates.go`: `DelegateRow.Module` (so `slop delegate ls` shows it); `chainOf` refuses a chain with an app-held link, so a trust delegate is never resumed or authenticated as a chain.
- `pkg/actor/modules.go`: `Actor.UsingTrust(module)` replaces `Actor.Trusted`. `pkg/doors/actors/modules.go`: `bridge` checks the gate with `People.Trusted`, uses `UsingTrust` for its own store's events with nobody behind (read effects only, as before), then adds `Through("app:<app>")`; `Install` reads `People.ModuleTrust`. `pkg/doors/actors/door.go`: `People *identity.Accounts` replaces `Gov`. `pkg/host/host.go` passes it.
- `pkg/commands/actors.go`: `app.trust`/`app.untrust`/`app.modules` on `K.People`; `app.modules`' `trusted` rows gain `delegate`.
- Removed: `access.Minter.Trust`, `Principal.trusted`, its `AudienceOf` and `IsAdmin` branches, `pkg/policy/modules.go`.
- Tests: `pkg/identity/trust_test.go` (`TestTrustDelegate`: the principal's subject, credential, chain, cause, door and limits; only a store acting as itself, only the trusted module; never resumed; lapses on demotion and returns on promotion; trusting again replaces and revokes the old one; untrust; `TestTrustRowsMigrateToDelegates`), `pkg/host/one_principal_d_test.go` (`TestTrustDelegateReadsInAnAlarm`: an alarm reads another person's store's grants only once trusted; the delegate in `delegate ls` and in `app.modules`; untrust ends it; the trusting admin demoted ends it). `module_catalog_test.go`'s stale-configuration case writes the bad config with SQL into the live trust delegate instead of calling the removed `Gov.TrustModule` as `system`.
- `pkg/doc/topics/03-access-control.md`: the Trust section says what a trust delegate is and does.

### Why
- A `module` column, not a claim: claims never change slop's decisions (guide 7.5 rule 4), and which module a trust is for is exactly a slop decision (the gate).
- `module_config` beside it: `app_modules` also carried the module's configuration (SLOP3-012), including for modules on by default that need no trust (`database`, `fs`); dropping the table meant moving it.
- Every module's trust gets the same limits (read, admin power), as the brief says, including configuration-only grants of default modules. Only the bridge for `system` and `workshop` ever asks `UseTrust`, so for the others the delegate is a gate and a configuration, never a principal.
- Workshop's power with nobody behind it is read, as it was: the bridge refused every non-read verb from a store principal before (`a module write needs a person`), and still does before reaching the trust.
- `UseTrust` in identity: the result is a root of a credential (a delegate held by an app), so the credentials minter makes it; the actor runtime keeps only its apps minter.
- No expiry: trust rows never expired, and `Mint`'s 90-day rule for admin-power delegates is for bearer secrets that can leak; a trust delegate has no secret.

### What worked
- All trust tests named in guide 13 and the brief pass with their assertions unchanged: `TestTrustEndsWithItsAdmin`, `TestModuleTrust`, `TestModuleInterceptor`, `TestStoreCallDoesNotLendTheCalleeTrust`, `TestSystemModule`, the catalog and fs config tests, workshop, bench, blocks-site, devloop, backoffice, system reactor. Full suite green; vet; untagged build; archtest green (`UseTrust` mints in identity, which may hold a minter).

### What didn't work
- `TestTrustDelegateReadsInAnAlarm` first failed with `alarm.fire map[name:look store:tool]: 404 ... tool has no alarm "look"`: the actor had not run yet, so its alarms were not recorded. The test now calls an action first, as `TestStoreReadsOtherStoresAsItself` does.

### What I learned
- Only one test in the whole suite depended on the trusted flag's principal (the reactor in `TestSystemModule`); the trust tests guard the gate. The new alarm test is the first that pins the cross-store read with nobody behind.

### What was tricky to build
- The trust principal's door and steps. The old code took `a.Principal().Through("app:<app>")` and then flagged it, so the step survived. `Self()` carries no step, so the bridge now switches first and adds `Through("app:<app>")` last, for every branch, keeping the log's `via app:<app>`.
- A trust delegate must not become usable another way. Bearer authentication already filters `holder_kind = 'bearer'`, but `Resume` walks any delegate id in a sealed ref, so `chainOf` now refuses app-held links.

### What warrants a second pair of eyes
- `UseTrust` trusts the actor runtime's word that store `self` runs `app`: identity cannot check it without reading the registry's `stores.app`. `self` is a root only the apps minter makes, so this is the runtime vouching for its own store, but a reviewer may prefer identity to verify it.
- Migrated trust rows made by `system` (only tests make them; no production path does) stay current as gates and configurations, but `UseTrust` refuses them: there is no person to act as. A reactor through `system` trusted that way would now get `permission_denied` instead of admin reads.
- A trust delegate can also be revoked with `slop delegate rm <id>` by its admin or a platform admin; that is the same as `app untrust` except that it does not restart the app's actors, so `use()` keeps its object until the next call finds the trust lapsed (the interceptor checks on every call, so nothing more runs with it).

### What should be done in the future
- Guide 10.5's `a.Self().Using(id)` for general store- and app-held delegates (`use('delegates')`, phase 7) can reuse `UseTrust`'s checks.

### Code review instructions
- `pkg/identity/trust.go` (`UseTrust`), `pkg/doors/actors/modules.go` (`bridge`), `pkg/actor/modules.go` (`UsingTrust`), `pkg/sysdb/migrations/017_trust_delegates.sql`; then `pkg/identity/trust_test.go` and `TestTrustDelegateReadsInAnAlarm`.
- `go test -tags sqlite_fts5 ./pkg/identity/ ./internal/... && go test -tags sqlite_fts5 ./pkg/host/ -run 'Trust|Module|System|Workshop|Backoffice|Reactor'`.

### Technical details
- Trust delegate row: `holder_kind 'app'`, `holder_ref <app>`, `subject`/`issued_by` the admin, `max_level 'admin'`, `effects 'read'`, `admin 1`, `can_delegate 0`, `budget -1`, `module`, `module_config`, no expiry.
- `UseTrust` → `Root(PersonSubject(admin), Cred{Delegate, id}, [trust delegate], cause "store:<self>")`, then `Via(self.Door())`; `ErrNotTrusted` when no live row, the subject is not a person who is an admin, or `self` is not a store acting as itself.

## Step 5: Validation and hand-off

The three commits leave the suite green. I ran the full suite after each code change set and again after the last one, plus vet and the untagged build. Nothing was pushed and the main checkout was not touched except for this diary and the scripts folder.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The report: commits, changes per area, the D3 measurement, the suite, the decisions the guide left open, deferred items.
**Inferred user intent:** A reviewable hand-off.

### What I did
- `GOWORK=off go test -tags sqlite_fts5 ./...` (about 73 s), `go vet -tags sqlite_fts5 ./...`, `go build ./...` (no tag), `gofmt -l pkg cmd internal`.

### Why
- The rules ask for green, vet and the untagged build at each commit.

### What worked
- All green at `f5c3aa7`, `c2c270d` and `8407046`.

### What didn't work
- No new failures beyond those recorded in steps 2 to 4.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The decisions listed in steps 2 (system-issued grants are the system's, not the owner's; owner-issued grants are judged), 3 (store admins invite; `store.owner` removed) and 4 (uniform trust limits; `UseTrust` trusts the runtime about the app; `system`-made trusts cannot act).

### What should be done in the future
- Run `scripts/11-issuer-liveness/measure.py` on a copy of staging's `system.db` before deploying.
- Deploy the slice to slop.yolo and walk an invitation and a trusted app's alarm there.

### Code review instructions
- `git log --oneline 224ddca..8407046` in the worktree; each commit message lists its parts.

### Technical details
- Commits: `f5c3aa7` (issuers), `c2c270d` (invitations), `8407046` (trust delegates).
