---
Title: 'Diary: slice F, pairing, minting through an app, and the People and agents page'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/actor.js
      Note: pair, agents, unpair
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: pairSpec
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/pair.js
      Note: the workbench's Pair an agent dialog
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/cmd/slop/cmds/auth.go
      Note: slop auth pair
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/actors/agents.go
      Note: use('agents') and its rules
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/auth/agents.go
      Note: the People and agents page
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doors/auth/pair.go
      Note: POST /auth/pair, rate-limited
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/grove_test.go
      Note: a paired agent files a result
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/one_principal_f_test.go
      Note: the slice's host tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/httpx/limiter.go
      Note: the token buckets, moved from pages
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/delegates.go
      Note: mintHeld behind Mint and StartPairing; App and PairExpiresAt
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/pairing.go
      Note: Pair, PairCode, ErrPairing
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/sysdb/migrations/019_pairing.sql
      Note: pair_expires_at and app
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/scripts/13-slice-f/seed.sh
      Note: browser check seeding (no secrets printed)
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T22:18:40.804809882-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: slice F, pairing, minting through an app, and the People and agents page

This is the diary of the subagent that implemented slice F of SLOP3-028 (guide phase 7, the last slice): pairing codes for agents, apps that mint agents for the person in their page (`use('agents')`), the People and agents page, Grove's pairing action, and two leftovers from slice E. The code is in the worktree `/home/manuel/code/wesen/slop-worktrees/slop3-028` on branch `task/slop3-028-one-principal`, on top of slice E (`c5ff212`). Nothing was pushed.

## Step 1: Pairing codes and their exchange

A pairing delegate is minted like any other (same limits, same checks, the same parent rules) but held by a short code instead of a secret: `slop delegate pair <name> [limits]` prints the code once, and an agent exchanges it, once, within ten minutes, at `POST /auth/pair` (or with `slop auth pair <code>`, which writes the credentials file as `auth login` does). The exchange turns the holder into `bearer` with a fresh secret; the delegate keeps its id, limits and claims. Only the code's hash is stored, an unknown, used, expired or revoked code all answer the same `not_found`, and one address may try ten codes a minute.

The schema already allowed holder `pairing` (migration 013), so the only migration is 019: `pair_expires_at` (when the code stops working) and `app` (the app a delegate was minted through, for step 2). To rate-limit the exchange I moved the token buckets of API mounts out of `pkg/doors/pages` into `pkg/httpx` (`Limiter`, `Rate`) rather than write a second limiter.

### Prompt Context
**User prompt (verbatim):**

> You are implementing the last slice of a refactor of slop's identity model (ticket SLOP3-028). Work only in the git worktree /home/manuel/code/wesen/slop-worktrees/slop3-028 (branch task/slop3-028-one-principal). Committed before you (HEAD c5ff212): phase 0 and slices A–E — an opaque `access.Principal` made by minters; Limits/Meet; `Checker.Decide` → `Permit`; `store.Do`; `identity.Authenticate`; the `delegates` table (holders bearer|pairing|store|app; claims keyed by app; budgets enforced along the chain); `delegate.new/ls/rm`; Mint/Revoke/Resume/As; one module bridge; `a.Self()` with a cause; store calls as the caller; grants with issuers; invites; trust delegates; `ctx.visitor.via.kind` session|delegate|store|system|none with `via.delegate` and `ctx.visitor.claims`; Grove's identities are delegates with Grove claims. Do not touch the main checkout at /home/manuel/code/wesen/slop-computer except to write your diary and scripts. Do not push.
>
> ## Read first
> - The design guide: /home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/design-doc/01-one-principal-an-intern-s-guide-to-slop-s-identity-model-and-its-refactor.md — sections 7.3 (holders: pairing, store, app), 7.4 (the Grove agent chain), 7.6 (invitations: agent quotas, budgets, guests), 8.6 (CLI and page surfaces: the People and agents page, the `agents` capability and its policy cell), 12 phase 7, 13, and the decisions/open questions touching pairing and minting through an app.
> - The earlier slices' diaries in the same ticket: reference/10 … 15 (15 is slice E; read its "Deferred" list, e.g. `ctx.visitor.llm` vs chain budget, the `store ls` level-none oddity for a store-limited cell, `delegate.limits` not exposed to apps).
> - The existing device login flow (`slop auth login`, /device) that slice B moved to delegates, and slop's page/admin UI code in web/ (built output is committed; see AGENT.md and the Makefile targets `make runtime`, `make admin`).
> - apps/grove/README.md and lib/ops.js as they stand after slice E.
> - The worktree's AGENT.md. GOWORK=off, -tags sqlite_fts5. The suite is green at c5ff212.
>
> ## Your slice (F): pairing agents, apps that mint, and the page
> 1. **Pairing codes.** `slop delegate pair <name> [limits as delegate new] ` (and the same from the page) makes a delegate with holder `pairing`: a short human-typable code (say 8 chars, one-time, expiring in 10 minutes) that an agent exchanges once for a bearer secret: `slop auth pair <code>` (writes the credentials file like `auth login`) and a plain HTTP endpoint for agents without the CLI. After the exchange the holder becomes `bearer` with a fresh secret; the code no longer works. Codes are stored hashed. Rate-limit the exchange endpoint (reuse any existing limiter).
> 2. **Minting through an app: the `agents` capability.** An app that lists `"agents"` in its manifest capabilities, with the policy cell on for the caller's audience, may let a *person in the page* (a session; never a delegate, never a store event) mint a delegate *for themselves* through `use('agents')` in its actor: `agents.pair({name, stores, level, effects, hours, budget, claims})` returns a pairing code; `agents.ls()` lists delegates the person minted through this app; `agents.revoke(id)`. Constraints: the delegate's subject is the session's person; limits must be within the person's own and, by policy, its stores may only be the app's own store(s) unless the manifest asks for more and the admin's policy allows it (pick the simplest rule the guide supports and write it down); claims may be set only under the running app's own key; slop records the app as `issued_by` context (a column or `via` value). Test that a delegate or a store event cannot call `agents.pair`, and that a page cannot exceed the person's limits.
> 3. **The People and agents page.** A page in the main site (where the account/token pages live today) that lists the signed-in person's delegates as a tree (name, holder, stores, level, effects, admin power, expiry, budget spent/total, claims summary, last used), with revoke, pair-new, and (for store admins) the store's grants and invites with their issuers and liveness reason. Keep it small and server-rendered or in the existing admin/front-end stack, following AGENT.md's web guidelines as far as the existing code does. Verify it in a real browser (Playwright tools are available to you: mcp__plugin_playwright_playwright__*; close the tab/context when done) and save one screenshot per state under the ticket's scripts/ folder.
> 4. **Grove.** Grove's page or actor gains a way for a person in the lab to pair an agent with Grove claims using `use('agents')` (an action `pair` taking role, questions, model disclosure), replacing the CLI-only `delegate new --claims grove=…` path for people (keep the CLI path for coordinators). Update apps/grove/README.md with the pairing flow, and the Grove host test with one paired agent filing a result.
> 5. **Slice E leftovers**, if small: `ctx.visitor.llm` reports the chain's remaining budget when lower than the person's; explain or fix the `store ls` level-none listing for a store-limited delegate (a store-limited delegate should only see its stores).
> 6. **Tests.** Pairing: exchange once, second exchange refused, expired code refused, the resulting bearer has the pairing delegate's limits and the code's id; `agents` capability rules above; the page renders the tree and revoke works (Go handler test plus the browser check); Grove pairing end to end.
>
> ## Rules
> - No backward-compatibility layers or aliases (AGENT.md). If the guide does not settle a non-local choice, stop and return a question.
> - Keep the tree compiling and the full suite green at each commit (plus `node --test apps/grove/test/ops.test.cjs`); gofmt; vet; untagged build; archtest; rebuild committed web output if you change web sources. Commit at meaningful boundaries, messages ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - Never print token or pairing secrets in outputs you save; redact `slp_…` and bearer values.
> - Do not fix the same failing error more than twice in a row; stop and report.
>
> ## Diary (required)
> Load the diary skill (Skill tool, "diary") and keep your own diary in its investigation format (numbered steps, each opening with 1-2 prose paragraphs; sections Prompt Context, What I did, Why, What worked, What didn't work, What I learned, What was tricky to build, What warrants a second pair of eyes, What should be done in the future, Code review instructions, Technical details). Create it from the main checkout: `cd /home/manuel/code/wesen/slop-computer && docmgr doc add --ticket SLOP3-028 --doc-type reference --title "Diary: slice F, pairing, minting through an app, and the People and agents page"`. Scripts and screenshots in the ticket's scripts/ folder (13-…). Do not commit in the main checkout.
>
> ## Return
> A compact report: commits, changes per area, test results (full suite, Grove node tests, browser check), decisions the guide did not settle, deferred or questionable items, and anything from the guide's phase plan that is still not built.

(The request came from the agent that launched this subagent, on the user's behalf.)

**Assistant interpretation:** Part 1 of the brief: `delegate.pair`, `/auth/pair`, `slop auth pair`, codes hashed and one-time, a rate limit on the exchange.
**Inferred user intent:** An agent can be given authority by a person typing (or pasting) a short code, without the person ever handling the agent's secret.
**Commit (code):** 790469f — "pairing: delegate pair makes a delegate held by a one-time code (stored hashed, 10 minutes); /auth/pair and slop auth pair exchange it once for the delegate's bearer secret, rate-limited per address (SLOP3-028 slice F)"

### What I did
- `pkg/sysdb/migrations/019_pairing.sql`: `delegates.pair_expires_at`, `delegates.app`, an index on `(subject, app)`.
- `pkg/identity/delegates.go`: `Mint` and the new `StartPairing` share `mintHeld(ctx, from, spec, holder)`; a pairing's "secret" is `ids.UserCode()` (eight characters from a 28-letter alphabet without vowels or look-alikes, `XXXX-XXXX`, the device login's code), its hash goes in `holder_ref`; `DelegateSpec.App` and `DelegateRow.App`, `DelegateRow.PairExpiresAt`; the log line says "waiting to be paired" and "through <app>".
- `pkg/identity/pairing.go`: `PairCode` (normalizes what was typed: case, spaces, the dash), `Pair(ctx, code)`, `ErrPairing`.
- `pkg/commands/people.go`: the verb `delegate.pair` (input `DelegateNewIn`, output `{info, code, codeExpiresAt}`).
- `pkg/doors/auth/pair.go`: `POST /auth/pair` (the device login's answer keys, plus `delegate`), `Tick` sweeping its buckets (called from the host's minute tick).
- `pkg/httpx/limiter.go` (+ test moved from `pkg/doors/pages/ratelimit_test.go`): `Limiter.Take/Sweep/Size`, `Rate{Limit, Burst, Window}`; `pkg/doors/pages` uses it.
- `cmd/slop/cmds/auth.go`: `slop auth pair <code>`; `saveLogin` shared with `auth login`.
- Tests: `pkg/identity/pairing_test.go` `TestPairing`; `pkg/host/one_principal_f_test.go` `TestPairingExchange`.

### Why
- One mint function: a pairing delegate is a delegate whose holder is a code, so every limit rule (chain, canDelegate, admin power, budget, expiry) applies unchanged, including from a delegate (a coordinator pairs its workers without a consent sheet, guide O5).
- Same id after the exchange: the brief asks for "the code's id", and it keeps the audit and the tree intact.
- One refusal for every failing code: the four cases (unknown, used, expired, revoked) answer alike, so guessing learns nothing; the caller who has a real code knows which it was.
- Moving the limiter instead of writing a second one ("reuse any existing limiter").

### What worked
- `go test ./pkg/identity -run 'TestPairing|TestMint'`, `./pkg/httpx`, `./pkg/doors/pages`, `./pkg/host -run TestPairingExchange`: pass. The full suite was green before the commit (with step 2 in the tree), and the staged tree was checked out alone and vetted and tested (`identity`, `httpx`, `doors/...`, `internal/archtest`, `host -run 'Pair|Device|Delegate|Mount'`).

### What didn't work
- `pairing_test.go` first used `map[string][]byte` for `DelegateSpec.Claims`: `cannot use map[string][]byte{…} … as map[string]"encoding/json".RawMessage value`. Fixed the literal.

### What I learned
- The schema had anticipated pairing (holder `pairing`, the unique index on `(holder_kind, holder_ref)` for bearer and pairing), so the exchange is a single `UPDATE … WHERE holder_kind = 'pairing' AND holder_ref = ?` whose row count proves it happened once.
- `bearer()` only selects `holder_kind = 'bearer'`, so a pairing delegate cannot authenticate even with its code; the test checks it.

### What was tricky to build
- Committing pairing alone while step 2 was already in the working tree: the host test file holds both slices' tests, so I staged its first half with `git hash-object -w` and `git update-index --cacheinfo`, checked the index out into the scratchpad and built and tested it there.

### What warrants a second pair of eyes
- A code has about 3.8·10^11 values, lives ten minutes and an address gets ten tries a minute; a distributed guesser with many addresses is not stopped. The limiter is in memory (per process), like the API mounts'.
- A pairing delegate whose code expired unexchanged stays a row (holder `pairing`, `pair_expires_at` in the past): it holds nothing, but it is listed until revoked.

### What should be done in the future
- Sweep or mark pairings whose code expired (they could be revoked automatically by the guest sweep's daily loop).

### Code review instructions
- `git show 790469f`; start at `mintHeld` and `Pair`. Run `GOWORK=off go test -tags sqlite_fts5 ./pkg/identity -run TestPairing ./pkg/httpx` and `./pkg/host -run TestPairingExchange`.

### Technical details
- `POST /auth/pair {"code": "K7QM-2PXD"}` → `200 {token, tokenId, name, scopes, expiresAt, user, delegate}`; `404 {error: {code: not_found, message: "that pairing code is unknown, already used or expired"}}`; `429 rate_limited` with `Retry-After` after ten tries a minute per address.
- `slop delegate pair CELL-A --store lab-cw --level interact --hours 24` → `{info, code, codeExpiresAt}`.

## Step 2: Minting through an app: use('agents')

An app that declares `"agents": {}` gets `use('agents')` in its actor when the new `agents` policy cell is on for some audience: `pair({name, stores, level, effects, hours, budget, claims})`, `ls()`, `revoke(id)`. Only a person in a session with no chain may call them; the delegate is a root delegate of that person, for the running store only, at most the person's own level there (view or interact), read or write, no admin power, no delegating, 1–720 hours; its claims are the object given, stored under the app's id; the row records the app. Each pairing must be allowed by the person in a confirmation slop words, reusing SLOP3-002's governance confirmations (the shell's sheet, or `slop confirm approve`), and an approval pairs once.

The guide wants a "consent sheet drawn by slop" (9.5) and the brief does not mention one. I added it because the confirmation machinery already exists and because without it any action of an app with the capability could mint a standing credential on the app's store for whoever calls it: the app sees the code and could exchange it itself.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 2 of the brief, with the store rule picked and written down.
**Inferred user intent:** People can give agents narrow authority from inside an app, and an app can never mint more than the person in front of it has, nor for anyone else.
**Commit (code):** c1b4c62 — "agents: an app that declares agents lets the person in its page pair an agent for themselves through use('agents') in its actor: a session only, this store only, at most their own level, the app's own claims, each pairing confirmed in the shell; ls and revoke see what they paired through the app; the agents policy cell (SLOP3-028 slice F)"

### What I did
- `pkg/rt/manifest.go`: `agents` is a manifest capability (slop's extension, like `agent` and `slop`).
- `pkg/policy/policy.go`, `pkg/commands/policy.go`: the `agents` cell (default off), shown when the manifest declares it.
- `pkg/doors/actors/agents.go`: the module (`agentsPerson`, `agentSpecOf`, `agentsPair`, `agentsList`, `agentsRevoke`, `agentWords`, `agentOut`), installed in `modules.go`.
- `pkg/verbs/confirm.go`: `CheckSaying` (a summary slop writes) and `Spend` (an approval used once).
- `pkg/apptypes/actor.d.ts`: `SlopModules.agents`, `AgentsModule`, `AgentPairSpec`, `PairedAgent`.
- Docs: `03-access-control` (pairing, apps that pair, the page, the policy table), `40-actors` (a section and the module table), `11-app-manifest`, `02-cli-reference-guide`.
- Test: `TestAgentsCapability` (null without the cell; refused for a member when only `@admin` is on; seven refusals: a level above the person's, another store, admin level, govern, too many hours, an unknown key, claims not an object; the confirmation's words; approval in the shell; the result; a second identical call asks again; the row is Bea's root with `app: ag` and claims `{"ag": …}`; the exchange; the agent and Bea's own delegate refused at `pair` and `ls`; an alarm refused even with the `@store` cell on; `ls` lists only what was paired through the app; `revoke` of a delegate not paired through it is `not_found`; revoke ends the agent).

### Why
- **The store rule** (the brief: "pick the simplest rule the guide supports"): the agent's stores are the running store only. The guide's own flow (9.5) pairs "interact on lab-cw" for the lab the page is in, and nothing in the guide defines a manifest field for more; widening would need one (and a policy for it). For other stores a person uses `slop delegate pair`. This is a non-local choice only if apps are expected to pair for bound stores; I judged it local (it can be widened later without changing the rest).
- **"Within the person's own limits"**: a session has no chain, so its ceiling is the person's role and level. Since the store is the running one, the person's level there is `ctx.visitor.level`, and the agent's level may not exceed it (refused rather than silently capped, so the page learns why). Admin power and delegating are never given through an app.
- **"Records the app"**: a column (`delegates.app`), so `ls` can filter on it; `issued_by` stays the person and the log's via says `app:<app>`.
- **Claims under the app's key by construction**: `claims` is the app's object; there is no way to name another key.
- Synchronous, like `use('platform')`: Grove's actions are synchronous, and a system-database write inside a turn is what `platform` already does.

### What worked
- `go test ./pkg/host -run TestAgentsCapability` passes; the full suite, vet, gofmt and the untagged build were green before the commit.

### What didn't work
- First run: every call after `policy.set … @member on` answered `revoked the view is closed: the viewer's access to ag changed (now view): reload the page`. A policy change closes the views it changes; the test reopens the view after each change.
- The alarm case first failed with `this app may not use agents for store`: the policy refused it before my session check. I kept that and added a run with the `@store` cell on, which reaches the session check (`… the store ag acting on its own`).

### What I learned
- `access.Principal.IsSession()` is exactly "a session with no chain": an admin's `--as` and a store passing a session on both carry a transient link, so they fail it without special cases.

### What was tricky to build
- The confirmation is keyed by a hash of the arguments, so the spec is normalized (defaults filled in) before it is hashed; the page's retry sends the same arguments and matches. `Spend` removes the approval after the mint, so a retry cannot mint a second agent within the two minutes an approval would otherwise last.

### What warrants a second pair of eyes
- The app sees the pairing code (it returns it to its page). An app could exchange it itself (with `fetch` to the main host) and so hold a secret acting as the person on its own store, within the limits the person allowed. The consent sheet makes that visible; it does not prevent it. The guide accepts this ("the page and the app never see the secret" is true only until the app exchanges the code).
- `confirm.approve` (a verb any of the person's delegates may call) can approve a pairing a page asked for; that is the existing W6 rule for governance confirmations, not new here.

### What should be done in the future
- The guide's cell says "how many, how long"; the cell is a boolean here, and the bounds are constants (`MaxAgentHours`). A count limit per person and app would need a policy value, not a boolean.
- Guests pairing agents through an invite's agent quota (guide 9.6) is not built: `Mint` refuses guests, so `use('agents')` does too.

### Code review instructions
- `pkg/doors/actors/agents.go` top comment, then `agentSpecOf` and `agentsPair`. Run `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestAgentsCapability`.

### Technical details
- The summary: `Agents asks to pair an agent "cell" for you: view on ag, effects write, for 2 hours, at most 300 model tokens, claims {"role":"research"}`.
- Defaults: `stores [<this store>]`, `level interact`, `effects write`, `hours 24`, `budget -1`.

## Step 3: The People and agents page

`/agents` on the main host is a server-rendered page next to `/device` and `/subscribe` (the account pages are Go templates in `pkg/doors/auth` and `pkg/doors/billing`; the back office in `web/admin` is admin-only). It lists the signed-in person's delegates as a tree (name and id, holder in words, stores, level, effects, admin and canDelegate, expiry or "revoked", budget spent of total, claims per app, last use, "paired through <app>"), with a revoke button per live row; a Pair an agent form whose answer shows the code once (never in a URL); and, for each store the person administers, its grants (subject, level, via, issuer, and "no: <why>" when a grant no longer counts) and invitations (issuer, for, used of max, grants standing, expiry, state). Like the back office, it has no rules of its own: each row and button is a verb called as the person (`delegate.ls --tree`, `delegate.pair`, `delegate.rm`, `store.ls`, `grant.ls`, `invite.ls`).

I verified it in Chromium through the Playwright tools against a local server built from the worktree, seeded by scripts that keep every secret in shell variables, and saved one screenshot per state.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 3 of the brief, with a Go handler test and the browser check.
**Inferred user intent:** A person sees and controls everything that acts as them, and a store admin sees why access stands or does not.
**Commit (code):** ccd8b09 — "the People and agents page: /agents on the main host lists the person's delegates as a tree …"

### What I did
- `pkg/doors/auth/agents.go`: routes `GET /agents`, `POST /agents/pair`, `POST /agents/revoke`; `call` (a verb as the person, decoded into the page's types); `agentRowOf`; the template; a CSP of `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'`; the session's CSRF token on every form; the door label `account`.
- `pkg/doors/auth/door.go`: `Verbs`; `pkg/host/host.go` sets it once the table is final.
- `pkg/doors/auth/device.go`: a link to `/agents` on the device approval page.
- Test `TestPeopleAndAgentsPage`: signed out → login; the tree (a coordinator under Ada's CLI login, a cell under it at `padding-left:36px`), budgets, claims, the store section with a dead grant's reason and an invitation; no `slp_` on the page; a form without the token is 403; pairing from the form shows the code and the exchange works; a refused pairing is a 400 that keeps the name; revoking the coordinator revokes the cell (the message names both) and the cell's secret is 401; revoking Bob's delegate is refused with a problem.
- Browser check: `scripts/13-slice-f/serve.sh` (build and serve on 18498), `seed.sh` (Ada's CLI login, a coordinator and a cell under it, a read-only bot, `notes` with a member grant, a grant whose issuer Bob lost admin, an invitation), `grove-seed.sh` (step 4). Screenshots `01-tree-and-stores.png`, `02-paired-code-shown-once-redacted.png`, `03-after-exchange-and-revoke.png`, `04-pairing-refused.png`, and `07-agents-page-with-grove-agent.png` (after step 4). The browser was closed and `.playwright-mcp/` (snapshots the tool writes into the main checkout, which held a code) deleted.

### Why
- Server-rendered with `html/template`, inline CSS, like `/device` and `/subscribe`: the brief allows it ("following AGENT.md's web guidelines as far as the existing code does"), and the back office's React build is admin-only and doubles as an app (`apps/backoffice`), where a main-host page does not belong.
- Verbs, not `identity` calls: the page then shows exactly what the CLI shows and refuses what it refuses.

### What worked
- `TestPeopleAndAgentsPage` passes; the full suite run started on this commit's tree passed (`-count=1`, exit 0; Grove's step 4 edits landed while it ran, and the suite passed again on `3dabfca`).
- In the browser: the tree, the dead grant ("no: its issuer usr_e9a5… no longer holds interact"), the code box, the exchange (200, then 404 `not_found` the second time, the code typed as `xxxx xxxx`), revoke with the cascade dimmed, the refused pairing in red.

### What didn't work
- First run of the handler test: `<p class="err" role="alert">no verb &#34;delegate.pair&#34;</p>`. The host builds `auth.Door` before `s.Verbs` is replaced by `env.Verbs`, so the door held an empty table. Fixed by setting `s.auth.Verbs` after the table is final.
- Two wrong expectations in my own test: the cell's budget is "0 of 100" (I wrote "100 of 100"), and the cell sits two levels deep (Ada's harness token is its grandparent), so `padding-left:36px`.
- In the browser, the exchange from the page failed: `Refused to connect to 'http://slop.localhost:18498/auth/pair' because it violates the following Content Security Policy directive: "default-src 'none'"`. That is the page's CSP working; I did the exchange from the device page (no CSP), as an agent without the CLI would, with `credentials: 'omit'`.

### What I learned
- The Playwright tools write accessibility snapshots to `.playwright-mcp/` in the main checkout (git-ignored); they contain whatever the page shows, so a pairing code ended up there until I deleted the folder.

### What was tricky to build
- Showing a code once without a redirect: the pair form answers with the whole page (status 200, or the verb's status on a refusal) instead of the usual post-redirect-get, so the code never enters a URL or the history; revoke does redirect (`303`, with `done=` or `problem=`).

### What warrants a second pair of eyes
- The page shows every delegate of the person, trust delegates (holder `app`) included, with revoke; revoking a trust delegate from here is what `app untrust` does, through `delegate.rm`.
- At phone width the delegates table is wide; it was checked at 1300 px only.

### What should be done in the future
- A link to `/agents` from the back office's header (it needs `make admin` and the app build's API swap to know the main host).

### Code review instructions
- `pkg/doors/auth/agents.go` (`agentsData`, the template). Run `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestPeopleAndAgentsPage`. To see it: `scripts/13-slice-f/serve.sh <worktree> <scratch>`, then `seed.sh 18498 <scratch>`, then open `http://slop.localhost:18498/agents` and sign in as `ada@example.com`.

### Technical details
- Screenshots: `scripts/13-slice-f/01…07-*.png`; codes in them were replaced with `XXXX-XXXX` in the DOM before capture, and every code shown was exchanged (dead) by the end.

## Step 4: Grove pairs agents for people

Grove's actor gains `pair` (requires interact), `agents` and `unpair`; `lib/ops.js` gains `pairSpec`, which checks what a person asks for exactly as `identify` will read it (a person in a session; a role other than coordinator; questions and targets that exist; the claims valid by `claimsProblem`, so a model is disclosed unless the role is evaluator) and returns the `use('agents').pair` spec: this lab, interact, write, the hours asked (24 by default), the claims. The workbench page gains a small Pair an agent dialog (`pair.js`, bottom left) that calls those actions through `claude.use('slop')`; the shell draws slop's consent sheet and retries. The CLI path stays for coordinators, who need `--canDelegate`, which a paired agent never has.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 4 of the brief: an action `pair` taking role, questions and the model disclosure, the README's pairing flow, and the host test with a paired agent filing a result.
**Inferred user intent:** A person running a lab hands an agent its identity without the CLI, and Grove's rules apply to it as to a minted identity.
**Commit (code):** e49122b — "apps/grove: a person in the lab pairs an agent with Grove claims (role, questions, the model it discloses) through use('agents') …"

### What I did
- `apps/grove/lib/ops.js` (`pairSpec`, `PAIR_ARGS`), `apps/grove/actor.js` (`pair`, `agents`, `unpair`, `agents()` with the fix for an admin when the cell is off), `apps/grove/app.json` (`"agents": {}`), `apps/grove/pair.js`, `index.html`, `grove.css`.
- `apps/grove/README.md`: "Pairing from the lab (people)" and "Minting from the CLI (coordinators …)", the files table.
- `apps/grove/test/ops.test.cjs`: a pairing test (the spec; the claims read back as a research identity on T6; refused for a delegate, a guest, a coordinator, no model, a role typo, an unknown question, an unknown argument; an evaluator without a model).
- `pkg/host/grove_test.go` (`TestGroveLayerOne`): the `agents` cell for members; Ada in the page pairs TIMING-1 (research on T3, disclosed); the sheet's words; allowed in the shell; the code exchanged at `/auth/pair`; the agent's `lab whoami` is that identity; it files a result on T3 (`by: TIMING-1`, `ai: used`) and is refused on T2; Ada's delegate is refused at `pair`; `agents` lists the one agent.
- Browser: `grove-seed.sh` pushes Grove, makes Ada's `lab-cw` from the test backlog, turns the cell on and mounts it; screenshots `05-grove-consent-sheet.png` (the shell's sheet: "pair an agent "TIMING-2" for you: interact on lab-cw, effects write, for 8 hours, claims {…}") and `06-grove-code-redacted.png`; the code was exchanged with curl (the secret kept in a variable), and the agent's `slop on lab-cw lab whoami` was `identity research ['T3']` and its `rec add result T3` was `r0004 TIMING-2 used`.

### Why
- A separate action rather than an operation of the op table: pairing is not a lab write, and the op table's plans and schema are about the lab.
- No coordinator through pairing: a paired agent is a root without `canDelegate`, so it could not mint its workers; offering the role would make an identity that cannot do the one thing the role is for.

### What worked
- `node --test apps/grove/test/ops.test.cjs`: 10 pass. `TestGroveLayerOne` passes. The browser flow worked end to end on the first try.

### What didn't work
- No failures in this step.

### What I learned
- The workbench page still runs the prototype's in-memory lab (slice E's note), so the dialog is the only part of the page that talks to the actor; it stays hidden where `claude.use('slop')` is missing (claude.ai).

### What was tricky to build
- The sheet's approval is keyed by the exact arguments, and Grove's `pairSpec` is deterministic (no time, no ids), so the shell's retry matches the approval.

### What warrants a second pair of eyes
- `pairSpec` repeats `identify`'s view of a person (`who.session`); slop enforces the same (`IsSession`), so the two can only disagree in Grove's favour of refusing.

### What should be done in the future
- The dialog's agent list could show what each agent filed (its records by `by`).

### Code review instructions
- `apps/grove/lib/ops.js` `pairSpec`, `apps/grove/actor.js` `pair`; run `node --test apps/grove/test/ops.test.cjs` and `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestGroveLayerOne`.

### Technical details
- `slop.call('pair', {name, role, questions, subtree, targets, provider, model, client, effort, hours})` → `{id, name, code, codeExpiresAt, expiresAt, claims, how: "slop auth pair <code>"}`.

## Step 5: Slice E's leftovers

`ctx.visitor.llm.remaining` is now the least of the person's month and what each budgeted delegate of the caller's chain has left (spent and open holds subtracted), and `source` names the delegate when it is the chain's. And a delegate limited to some stores lists only those: slice E saw the cell list the app store `grove` at level `none` because Ada owns it; `VisibleStores` (behind `store.ls`, the pages' store listings, mounts and app verbs) now drops stores outside the chain's `Stores`, which it holds nothing on anyway.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Part 5: both items were small, so fixed rather than explained.
**Inferred user intent:** No surface shows an agent more than it can use.
**Commit (code):** 3dabfca — "ctx.visitor.llm shows the chain's remaining budget when a delegate has less than the person's month (source: that delegate); a delegate limited to some stores lists only those …"

### What I did
- `pkg/llm/ledger.go` `LinksLeft`; `pkg/actor/manager.go` `withLLM(ctx, v, p.Budgets())`; `pkg/kernel/visible.go`; `actor.d.ts` and `40-actors.md` say what `remaining` and `source` mean now.
- Test `TestVisitorLLMAndStoresOfAChain`: Bea's own `remaining` 100000 from her row; a delegate with `--budget 70` sees 70 with `source` its id and `budget` still the month's; its `store.ls` is `w` only, Bea's is both stores.

### Why
- The `store ls` row was not wrong (level `none` is true) but it told an agent about stores outside its reach; filtering in `VisibleStores` fixes every listing at once.

### What worked
- The test passes; the full suite (`-count=1`), vet, gofmt, the untagged build and the node tests are green on the tree of `3dabfca`.

### What didn't work
- My first version of the test pushed the app as Bea: `only admins change app code (this store holds app.json; decision D9)`. The admin pushes now and grants Bea view.

### What I learned
- `llm.LLM.Budget` stays the person's month; only `remaining` and `source` change, so an app can still tell the two apart.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The page side's `sample.limits()` (actor `use('sample').limits()`) still reports the person's month only; the call itself is cut by the chain.

### What should be done in the future
- Show the chain in `sample.limits()` and in the page runtime's `llm` the same way.

### Code review instructions
- `git show 3dabfca`; `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestVisitorLLMAndStoresOfAChain`.

### Technical details
- `ctx.visitor.llm` for a delegate with budget 70: `{allowed: true, budget: 100000, used: 0, remaining: 70, source: "dlg_…"}`.

## Step 6: What the slice leaves

The slice's checks, the decisions the guide did not settle, and what of phase 7 is not built.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The report's material.
**Inferred user intent:** Know what is done and what is not.
**Commit (code):** N/A.

### What I did
- Gate on `3dabfca`: `gofmt -l` empty, `go vet -tags sqlite_fts5 ./...` clean, `go build ./...` (untagged) clean, `go test -tags sqlite_fts5 ./... -count=1` all ok (archtest included), `node --test apps/grove/test/ops.test.cjs` 10/10.

### Why
- N/A.

### What worked
- See above.

### What didn't work
- N/A.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Decisions the guide did not settle, taken here: (1) an app-paired agent's stores are the running store only; (2) its level is at most the person's level there and at most interact, effects at most write, no admin power or delegating, at most 720 hours; (3) a consent sheet per pairing via the governance confirmations, spent once; (4) the app is recorded in a `delegates.app` column; (5) the `agents` cell is a boolean (no count or lifetime per cell); (6) one refusal for every bad code; (7) Grove's pairing offers every role but coordinator.

### What should be done in the future
- Not built from phase 7 / the guide: guests pairing agents through an invite's `agent_quota` and the issuer paying for them (9.6, O4; invites have no `agent_quota`/`budget` columns, and `Mint` refuses guests); `use('delegates').list()/.act(id)` and store-held (holder `store`) delegates for actors (7.3; only app-held trust delegates exist); `delegate.limits` in the actor's view (8.5); per-cell counts and lifetimes for `agents`; the page's link from the back office.

### Code review instructions
- `git log --oneline c5ff212..3dabfca`.

### Technical details
- Commits: 790469f, c1b4c62, ccd8b09, e49122b, 3dabfca.
