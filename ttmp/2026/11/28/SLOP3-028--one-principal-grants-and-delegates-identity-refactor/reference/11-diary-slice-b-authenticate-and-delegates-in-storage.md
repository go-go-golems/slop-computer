---
Title: 'Diary: slice B, Authenticate and delegates in storage'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/internal/archtest/deps_test.go
      Note: identity may import access and rt
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/commands/delegates.go
      Note: delegate.new spec and the tree
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/web/web.go
      Note: Presented and the main host's Principal
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/delegates_test.go
      Note: every door agrees, cascade, handoff
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/authenticate.go
      Note: the one Authenticate
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/delegates.go
      Note: Mint, Revoke and the bearer chain
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/delegates_test.go
      Note: Authenticate, Mint, revoke, migration tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/sysdb/migrations/013_delegates.sql
      Note: delegates replace tokens
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T19:10:48.916793713-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice B, Authenticate and delegates in storage

This is the diary of the subagent that implemented slice B of SLOP3-028: one `identity.Authenticate` for every door, and the `delegates` table replacing `tokens` (migration, chain loading, `Mint`, `Revoke`, the `delegate.*` verbs, the device login). The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, on top of slice A (`8ef8897`). Nothing was pushed.

## Step 1: Read the guide, slice A's diary and the evidence; settle the open choices

I read guide sections 7.3, 8.2, 8.3, 8.6, 9.1, 12 (phases 1 and 3) and 13, slice A's diary (`reference/10`), and the authentication evidence (`reference/02`, sections 3 and 4), then the code: `pkg/identity` (sessions, tokens, device), `pkg/doors/web/web.go` (R1/R2), `pkg/doors/pages/live.go` (R4/R5) and `apitoken.go` (R3), `pkg/commands/people.go` (token verbs), `pkg/doors/auth/device.go`, `cmd/slop/cmds/auth.go` and `pkg/client/client.go`. The point was to settle, before writing code, the choices the guide leaves open, because the change crosses storage, four doors, the verb table and the CLI.

Reading the doors found a regression from slice A: `/auth/handoff` (`pkg/doors/pages/live.go:375`) tested `p.Subject.IsUser()`, which is true for a delegate, where before slice A it required `p.Kind == KindUser` (`git show fbf7251:pkg/doors/pages/live.go`, line 376). A bearer secret could therefore be traded for a live-host session cookie, which carries no limits.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief for slice B (a subagent task, not a user message). Its operative parts: "Your slice (B): one Authenticate, and delegates in storage. 1. `identity.Authenticate(r, host)` returns `(access.Principal, *Session, error)` per guide 9.1: a bad bearer is an error (no fall-back to the cookie); a stale cookie is nobody; nothing is nobody. Every door uses it ... 2. The `delegates` table replaces `tokens`. Add a migration per guide 8.3 ... Migrate every `tokens` row to a root delegate with a bearer holder: the same secret hash ... Drop `tokens`. `device_codes.token_id` points at delegates. Ids: keep `tok_` for migrated rows or use `dlg_` for new ones; pick one rule and write it down. 3. Loading a chain ... 4. Minting. `identity.Mint(from Principal, spec)` ... 5. Verbs and CLI. Replace `token.new/ls/rm` with `delegate.new/ls/rm` (no aliases) ... 6. Tests ..." plus the out-of-scope list (views keeping a credential, a.Self(), permits, unexported fields, grant issuers, invites, trust delegates, the Visitor projection, claims semantics, pairing), the rules (no compatibility layers, green at each commit, stop after two failed fixes of one error) and the diary requirement.
**Assistant interpretation:** Make identity the only place a request becomes a principal, store delegates with their chains, and replace the token verbs and the device login's token with delegates; leave later phases alone.
**Inferred user intent:** Delegates become real (stored, chained, revocable) while every door keeps its own non-identity rules, so later slices (views, permits, pairing) have one source of principals to build on.

### What I did
- `sed -n 405,760p` and `sed -n 1014,1104p` of `design-doc/01-...md`; `cat reference/10-...md`; `sed -n 1,350p reference/02-...md`.
- Read the resolvers and every "is it a session?" site: `grep -rn 'sess == nil\|sess != nil\|IsUser()\|IsSession()\|CredDelegate' pkg cmd`.
- Checked the import graph: `GOWORK=off go list -f '{{.ImportPath}}: {{join .Imports " "}}' ./pkg/access ./pkg/identity ...` (identity imported neither access nor net/http; access imports only rt and sysdb).
- Grepped every use of the token API and the `token.*` verbs in code, tests, help pages and apps (Grove's identity registry checks `^tok_` ids, `apps/grove/lib/rules.js:43`).

### Why
- The choices below touch the schema, the CLI surface and Grove; making them once avoids rewriting them mid-edit.

### What worked
- Every token call site was in five places: `web.go`, `apitoken.go`, `device.go` (identity and door), `people.go` (verbs), and the tests' harness.

### What didn't work
- No failures in this step.

### What I learned
- The device page stays a page of scope checkboxes (the guide: "/device stays as it is"), so the scope words survive as the device login's vocabulary; `access.ScopeLimits` keeps mapping them to limits.
- Every token could make narrower tokens (`token.new` was a write verb, nothing else gated it). Under delegates that power is `CanDelegate`.

### What was tricky to build
- N/A at this step.

### What warrants a second pair of eyes
- The decisions taken here, each written down where it is implemented:
  1. **Ids:** migrated tokens keep their `tok_` ids (stored CLI logins, logs and Grove registrations keep matching); every delegate minted since is `dlg_` (`pkg/identity/delegates.go` header comment, `013_delegates.sql` header).
  2. **`can_delegate` for migrated tokens and device logins is 1**, because a token could mint tokens; a read-only one is still refused `delegate.new`, which is a write verb. New `delegate.new` delegates default to no `canDelegate`.
  3. **A token without scopes migrates revoked** (it held nothing; `effects` has no `none`). `CheckTokenGrant` never let one be made.
  4. **Defaults of `delegate.new` are the caller's own limits** (stores, level, budget); effects default to write, or the caller's when lower. Explicitly asking for more is refused. **The expiry alone is cut** to the chain's, since a child dies with its parent anyway.
  5. **The device login keeps its scope words**, mapped through `ScopeLimits`, and its delegate may delegate. Its HTTP answer and the credentials file keep their keys (`token`, `tokenId`) because slop v2's CLI shares that file (`pkg/client/client.go` comment).
  6. **`whoami`'s kind is `delegate`** and it shows `delegate`, `chain` and `limits` instead of `token`/`scopes` (there is no token row to read scopes from). `ctx.visitor.via.kind` stays `token` (phase 6 renames it).
  7. **Flag spelling:** `--canDelegate`, not `--can-delegate`: CLI flags are the verb's JSON argument names, which are camelCase everywhere (`--ifVersion`, `--orderBy`); a hyphenated alias would be an alias.

### What should be done in the future
- N/A.

### Code review instructions
- Nothing to review yet.

### Technical details
- Guide 9.1's pseudocode is the contract for `Authenticate`; 8.3's `CREATE TABLE delegates` for the migration.

## Step 2: Storage, Authenticate, Mint, Revoke; doors, verbs, device login and CLI

I wrote `pkg/sysdb/migrations/013_delegates.sql`, `pkg/identity/delegates.go` and `pkg/identity/authenticate.go`, removed the token code from `pkg/identity/sessions.go`, rewired the three doors and the device login, and replaced the token verbs. The tree built on the first `go build -gcflags=-e ./...`; the test changes were the harness, the four tests that named the token API, and two that asserted `tok_` ids. The full suite then failed only in the architecture test, which forbids what the guide asks for; the fix is Step 3.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 1-5 of the brief.
**Inferred user intent:** Delegates in storage, used by every door.
**Commit (code):** d8a4b6a — "identity: one Authenticate; delegates replace tokens (SLOP3-028 slice B)" (with Step 3's change)

### What I did
- `013_delegates.sql`: the guide's table plus a `max_level` CHECK, a unique partial index on `(holder_kind, holder_ref)` for bearer and pairing holders, indexes on subject and parent; `INSERT ... SELECT` from `tokens` mapping scopes as `ScopeLimits` does; `device_codes` rebuilt with `delegate_id REFERENCES delegates(id) ON DELETE CASCADE` and `secret_plain` (a `token_id` whose token is gone is dropped, so `foreign_key_check` passes); `DROP TABLE tokens`.
- `pkg/identity/delegates.go`: `DelegateRow` (listing shape, never the secret), `Delegate`, `Delegates`, `Mint`, `Revoke` (recursive CTE over `parent`), `bearer` (load by secret hash, walk parents to the root, all live, same subject, person exists and is not disabled; touch `last_used_at`), `ErrUnauthenticated`, `MintError`, `CheckScopes`, `ScopesForRole`, `MaxDays`, `MaxAdminDays`.
- `pkg/identity/sessions.go`: `Session.ID` (the row's hash, used for `Cred.SessionID` and by `SeeGuest`); token code removed.
- `pkg/identity/device.go`: `ApproveDevice(ctx, code, from Principal, scopes, days, deny)` mints a root delegate; `PollDevice` returns the delegate and the approved scopes.
- `pkg/identity/people.go` `SetRole(disabled)` revokes the subject's delegates; `guests.go` `DeleteGuest` deletes them.
- Doors: `web.Sessions.Principal` = `Authenticate` + `Via("http")`; `pages.sitePrincipal` = cross-origin refusal, `Authenticate` with the site cookie only, `SeeGuest`, `Via("page")`; `pages.apiTokenStep` = `Authenticate` with the bearer only, `Via("http")`, the safe-method check on `p.Limits().Effects`. `web.TokenAs` deleted. `device.go`, `auth.go` (`/auth/session`), `billing.go` test `p.IsSession()`; `/auth/handoff` tests `p.IsSession() && p.Subject.IsUser()`.
- Verbs (`pkg/commands/people.go`, new `pkg/commands/delegates.go`): `delegate.new` (`Claims` accepts an object or `app={json}`), `delegate.ls` (`--tree` orders each delegate under its parent with `depth`; `--all` for admins), `delegate.rm`; `whoami` shows the chain.
- CLI: `slop auth logout` calls `delegate.rm`; texts in `cmd/slop/cmds/auth.go`; a `delegate` group line in `root.go`.
- Help: `pkg/doc/topics/03-access-control.md` (the tokens section is now "Delegates: the CLI's and scripts' credentials"), `pkg/doc/tutorials/01-agent-quickstart.md`, `pkg/doc/topics/40-actors.md`, `doc/design/slop-v3.md`; Grove's `rules.js`, `verbs/identity.js` and README accept `dlg_` ids.
- Pure tests: `access.TokenPrincipal` removed (no production caller left); `pkg/access` tests use a local `tokenPrincipal` built with `PersonPrincipal(...).Narrow(...)`, `pkg/verbs/def_test.go` the same inline.

### Why
- `Revoke` marks every descendant revoked rather than relying only on the chain walk, so `delegate ls` shows them revoked; the walk still refuses a child whose parent died another way (expiry, an edited row).
- `Mint` returns a `DelegateRow` rather than the guide's `access.Delegate`, because the verb shows the row (created, expires, holder) and the secret.

### What worked
- `GOWORK=off go build -gcflags=-e -tags sqlite_fts5 ./...` printed nothing after the edits.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/access ./pkg/verbs ./pkg/identity ./pkg/commands ./pkg/doors/... ./pkg/sysdb`: all ok.

### What didn't work
- `GOWORK=off go build -tags sqlite_fts5 ./pkg/identity ./pkg/access`: `pkg/identity/sessions.go:7:2: "slices" imported and not used` after cutting the token code. Removed the import.
- First host run, `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/host`, with the harness's `tokenFor` minting through `Mint`:
  ```
  --- FAIL: TestWorkedExamples/5._an_owner_set_back_to_pending_holds_interact:_may_edit,_may_not_manage_access
      authority_test.go:430: permission_denied: this account cannot create delegates
  --- FAIL: TestBackofficeApp      backoffice_app_test.go:15: permission_denied: admin power is for platform admins only
  --- FAIL: TestConfirmations      confirm_test.go:17: permission_denied: admin power is for platform admins only
  --- FAIL: TestEvalProgram        stores_test.go:52: log entry = map[... via:eval:dlg_73c61ea924db68b955327e00]
  --- FAIL: TestSystemModule       system_module_test.go:37: permission_denied: admin power is for platform admins only
  ```
  The harness used to call `CreateToken`, which applied no role policy: tests deliberately give members admin-scoped credentials ("all scopes: the role decides") and mint for people set back to pending. `tokenFor` now writes the delegate row itself, with the same limits and `can_delegate`, and says why in its comment. `TestEvalProgram` asserted the id prefix: `eval:tok_` became `eval:dlg_` (the name changed, not the assertion).
- `node --test test/` in `apps/grove`: `Cannot find module '.../apps/grove/test'` (my invocation); `node --test test/ops.test.cjs` passed 8 of 8.

### What I learned
- The old R3 had two 401 messages ("the token is not valid", "the token's person cannot sign in"); one `Authenticate` error gives one. No test depended on the second.

### What was tricky to build
- The migration runs with foreign keys off and must pass `foreign_key_check`. `device_codes.token_id` had no foreign key before, so a code whose token was deleted with its person would make the new `delegate_id` reference dangle and abort the server's start. The copy keeps a `token_id` only when it is among the migrated delegates.
- `Revoke` collects the subtree first (recursive CTE), then updates row by row inside the same transaction, so the log lists exactly the delegates it revoked.

### What warrants a second pair of eyes
- **Behaviour change:** a delegate made from the CLI's login is that login's child, so `slop auth logout` (or revoking the login) revokes every delegate the CLI made. Before, tokens were independent. This is what the brief and guide ask for (parent = presenting delegate); it is documented in both help pages.
- The harness bypasses `Mint`'s role policy on purpose (see above). Mint's policy is tested directly in `pkg/identity` and through `delegate.new` in `pkg/host`.
- `/auth/handoff` refusing delegates restores pre-slice-A behaviour.

### What should be done in the future
- Pairing holders (slice F) can reuse the unique `(holder_kind, holder_ref)` index; `Mint` mints bearer holders only.

### Code review instructions
- Start with `pkg/sysdb/migrations/013_delegates.sql`, then `pkg/identity/delegates.go` (`Mint`, `Revoke`, `bearer`) and `pkg/identity/authenticate.go`, then the doors (`pkg/doors/web/web.go` `Presented`/`Principal`, `pkg/doors/pages/live.go` `sitePrincipal`/`handoff`, `pkg/doors/pages/apitoken.go`), then `pkg/commands/delegates.go` and the verbs in `people.go`.

### Technical details
- Scope mapping in SQL: `' ' || scopes || ' ' LIKE '% write %'` and `'% admin %'`: write+admin → govern; write → write; otherwise read; admin → `admin = 1`.

## Step 3: The architecture test forbids identity importing access and net/http

The first full run failed in `internal/archtest`:

```
--- FAIL: TestDependencyRules (2.15s)
    deps_test.go:152: forbidden import: pkg/identity -> net/http (domains know nothing of HTTP, goja, capabilities, the table's callers or doors)
    deps_test.go:152: forbidden import: pkg/identity -> pkg/access (identity imports no slop package but sysdb and ids (design §8: it can leave as its own module))
    deps_test.go:152: forbidden import: pkg/identity -> pkg/rt (identity imports no slop package but sysdb and ids (design §8: it can leave as its own module))
```

The guide (8.2) and the brief place `Authenticate` and `Mint` in `pkg/identity`, returning and taking `access.Principal`, and section 7.5 says only identity makes principals; so identity must import `access` (and `rt`, for levels). The HTTP half the guide does not need: its signatures are sketches ("names are proposals"). I kept net/http out of identity and changed one rule.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Keep both the guide's placement and as much of the layering as possible.
**Inferred user intent:** One function makes principals, and the domain layer stays free of HTTP.
**Commit (code):** d8a4b6a (same commit as Step 2)

### What I did
- `identity.Authenticate(ctx, identity.Presented{Host, HasBearer, Bearer, Cookie})` instead of `(r *http.Request, host)`. `web.Presented(r, bearer bool, cookie string)` reads only what a door asks for: the main host `(true, its cookie)`, live-host pages `(false, the site cookie)`, API mounts `(true, "")`.
- `internal/archtest/deps_test.go`: identity may import `pkg/access` and `pkg/rt` besides `sysdb` and `ids`, with a comment citing SLOP3-028 §8.2. `access` imports only `rt` and `sysdb`, so identity can still leave as a module, with them.

### Why
- Moving `Authenticate` into `pkg/doors/web` would have kept the rule but contradicted the guide's "only identity makes a principal from a credential".

### What worked
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./internal/... ./pkg/identity ./pkg/doors/...`: all ok; then the full suite: `EXIT 0`, 30 packages ok, `pkg/host` 51.2 s.

### What didn't work
- See the archtest output above (the only failure of that run).

### What I learned
- The archtest encodes SLOP3-010 design §8; the SLOP3-028 guide does not mention it.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- **The relaxed archtest rule is a non-local change.** A reviewer should confirm that identity importing `access` is acceptable (the guide requires it), or say where principals should be made instead.

### What should be done in the future
- N/A.

### Code review instructions
- `internal/archtest/deps_test.go` (the identity rule), `pkg/doors/web/web.go` (`Presented`).

### Technical details
- N/A.

## Step 4: New tests, a live run, and a bug found by a test

I added the tests the brief asks for, checked that two of them fail on mutated code, ran the CLI against a real server, and fixed one bug that a new test exposed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 6 of the brief, plus evidence from a running server.
**Inferred user intent:** Proof that every door agrees, that revocation cascades and that the migration keeps logins working.
**Commit (code):** 52d9fc9 — "identity, host: tests for Authenticate, Mint, revocation, the migration and every door (SLOP3-028 slice B)"; 063fadc — "identity: Mint refuses an empty store list instead of sorting it into any store (SLOP3-028 slice B)"

### What I did
- `pkg/identity/delegates_test.go`: `TestAuthenticate`, `TestMint`, `TestRevokeCascades`, `TestTokensMigrateToDelegates` (builds a database by running migrations 001-012 from `../sysdb/migrations` into a raw sqlite file with `_schema` rows, inserts tokens with scopes `read write`, `read`, `read write admin` and `''` and two device codes, then `sysdb.Open` applies 013).
- `pkg/host/delegates_test.go`: `TestDelegatesEveryDoorAgrees` (a delegate limited to `door-a`: `/api/v1`, `/mcp`, the CLI's `client.Client` and an API mount with `apiToken` reach `door-a` and not `door-b`; the person's own delegate reaches both), `TestDelegatesMintAndRevoke` (defaults inherited, expiry cut, three wider asks refused, admin from a member refused, no-`canDelegate` refused, the tree, someone else's revoke refused, cascade), `TestDelegatesDeadParentRefusesChild`, `TestHandoffRefusesADelegate`.
- `pkg/host/auth_test.go` `TestDeviceLoginWhoamiRevoke`: the collected id is a `dlg_` root, holder bearer, effects govern, admin, `canDelegate`, issued by the approver.
- `pkg/doors/web/web_test.go` `TestPresented`.
- Live: `scratchpad/live/trace.sh` (below) against `slop serve --local --listen 127.0.0.1:18391`.

### Why
- The handoff and the dead-parent tests are the two that guard against silent widening; I checked each fails without its fix.

### What worked
- Mutations: with the handoff check back to `!p.Subject.IsUser()`, `delegates_test.go:220: handoff with a delegate: 303 http://apps.localhost:18399/_site/callback?code=hnd_…`; with the chain's liveness check limited to the presented link, `delegates_test.go:199: child of a revoked parent: 200`. Both files restored and checked with grep.
- The first commit alone (new test files moved aside) passed the full suite.
- Live trace output (`/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/live/trace.out`, secrets redacted): `slop auth login` → `Logged in to http://slop.localhost:18391 as Alice with scopes [read write] (delegate dlg_4d67…)`; `whoami` shows `kind: delegate`, `chain`, `limits {effects: write, canDelegate: true, stores: null}`; `slop delegate new bot --store notes --effects read --days 7` → `parent: dlg_4d67…`, `stores: [notes]`; the bot reading `kitchen` → `error: not_found: no store kitchen`; the bot minting → `error: permission_denied: this token lacks the write scope`; `delegate ls --tree -o table` shows the bot at depth 1; after `slop auth logout` the bot → `error: unauthenticated: sign in, or send Authorization: Bearer <token>`; `_log` rev 6 `cli:dlg_4d67… | delegate dlg_4d67… revoked with 1 descendant(s)`; `sqlite_master` has `delegates` and no `tokens`.
- Final: `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` `EXIT 0` (pkg/host 59.8 s); `gofmt -l pkg cmd internal` empty; `GOWORK=off go vet -tags sqlite_fts5 ./pkg/... ./cmd/... ./internal/...` clean; `GOWORK=off go build ./...` (no tag) builds.

### What didn't work
- `pkg/host/sample_verb_test.go:13:6: hostTransport redeclared in this block`: I had written my own; I used the existing one.
- `pkg/identity/delegates_test.go:191:15: assignment mismatch: 2 variables but a.Mint returns 3 values`; fixed the call.
- The live trace's first run printed `error: no server: run slop auth login …` after logout, because logout forgets the default server; the rerun passes `--server`.
- **A real bug**, found while reviewing my own `Mint`: `slices.Compact(slices.Sorted(slices.Values(lim.Stores)))` turns an empty, non-nil store list into nil, and nil means any store, so `delegate.new --store ''` from a session minted an unrestricted delegate. The new assertion failed on the old code: `delegates_test.go:193: {Stores:[] ...}: want invalid_argument "at least one store", got <nil>`. `Mint` now refuses an empty list (063fadc).

### What I learned
- `slices.Sorted` returns nil for an empty sequence, which erases the nil-versus-empty distinction `Limits.Stores` relies on.

### What was tricky to build
- `TestTokensMigrateToDelegates` needs a database at migration 012. Running the migration files from disk in order and recording them in `_schema` as `migrations/<name>` (the name `sysdb.migrate` checks) lets `sysdb.Open` apply exactly 013.

### What warrants a second pair of eyes
- `TestDelegatesEveryDoorAgrees` compares outcomes per door, not whole principals (guide 13 says "the same Principal apart from Door"); comparing principals would need a debug endpoint.

### What should be done in the future
- A property test over random chains through the stored path (Mint/Authenticate), like slice A's in-memory `TestNarrowNeverWidens`.

### Code review instructions
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/identity -v` and `./pkg/host -run 'Delegates|Handoff|DeviceLogin' -v`.
- Live: `scratchpad/live/trace.sh` (needs `sqlite3` and a built `scratchpad/slop`).

### Technical details
- Commits on `task/slop3-028-one-principal` after slice A: d8a4b6a, 52d9fc9, 063fadc. `git diff --stat 8ef8897..HEAD`: 39 files changed, 1736 insertions, 513 deletions.
