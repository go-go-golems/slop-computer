---
Title: "Evidence: authentication and identity storage"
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
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T03:10:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Evidence: authentication and identity storage

This document records how slop turns a request into an `access.Principal` today, and what system.db keeps about people, sessions, tokens, device logins, guests, handoffs, grants and share links. It describes current behaviour only. The one exception is the list of oddities and duplication in section 7.

**Revision.** Every `file:line` below is from the worktree on branch `task/slop3-027-grove-workbench` at `5f1253a`. That branch is `origin/main` at `c5c6658` plus the SLOP3-027 commits. Lines that exist only on this branch are marked **[branch]**. I checked them with `git log c5c6658..HEAD -- <file>` and `git blame` (see the diary). In this area only one branch commit matters: `9e707bf` ("actors: ctx.visitor.via …"). It adds `Principal.TokenName`, sets it in the two bearer resolvers, and adds `Visitor.CameWith` and `credOf`. Everything else cited is also on `origin/main`.

**Live evidence.** Section 6 was run against a throwaway `slop serve --local`. The scripts and their outputs are in the scratchpad: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/authtrace/trace.sh` (plus `trace2.sh`, `trace3.sh` and the `*.out` files). The secrets in what is quoted below are redacted.

---

## 0. The short version

- One struct, `access.Principal` (`pkg/access/principal.go:21-35`), carries every caller. `Kind` is one of `user`, `guest`, `token`, `store` or `system`. A token principal is a person principal that was then mutated: `Kind`, `TokenID`, `TokenName` and `Scopes` are overwritten after `PersonPrincipal` builds it (`pkg/doors/web/web.go:56`, `pkg/doors/pages/apitoken.go:41`).
- People are rows of `people` with kind `user` (`usr_…`) or `guest` (`vis_…`), and a role from `pending|member|admin|disabled|guest` (`pkg/sysdb/migrations/001_init.sql:4-15`). There is no separate visitor table. A guest is a person.
- Sessions are host-bound. The secret is stored only as a hash and the CSRF token in plaintext (`001_init.sql:17-24`, `pkg/identity/sessions.go:47-75`). Tokens are not host-bound. They have scopes, an optional expiry, `last_used_at` and `revoked_at` (`001_init.sql:26-35`), and they name no parent credential.
- A bearer token is resolved in two copies of the same code: the main host (`web.go:47-57`) and live-host API mounts (`apitoken.go:30-41`). Cookies are also resolved in two places: the main host (`web.go:59-71`) and live hosts (`pkg/doors/pages/live.go:82-102`). About ten other places rebuild a principal from a stored person id through `web.Sessions.PersonAs` (`web.go:79-85`).
- A grant is a row `(store, subject, level, via, created_by)` (`001_init.sql:126-134`). A link grant is an ordinary grant whose `via` is the link id. It counts only while the link is live and its creator still holds the link's level (`pkg/access/check.go:200-208,253-269`).
- Scopes cap what a token may do, at five separate places: verbs, HTTP method, token minting, kindCap and the admin role cap. They never cap its level on a store, except that a token with no scopes holds nothing (`check.go:230-231`).

---

## 1. `access.Principal` (`pkg/access/principal.go`)

### 1.1 Kinds

`principal.go:12-18`: `KindUser="user"`, `KindGuest="guest"`, `KindToken="token"`, `KindStore="store"`, `KindSystem="system"`. The comment on `Kind` (`:22`) says "guest with an empty Person is an id-less visitor". In practice an anonymous caller is a **nil** `*Principal` everywhere I looked (`web.go:61,65`, `live.go:84-92`, `pkg/commands/access.go:24-25`). `AudienceOf(nil)` is `guest` (`check.go:94-95`).

### 1.2 Fields: what they mean and who sets them

| Field | Meaning | Set by |
|---|---|---|
| `Kind` | The kind above | `PersonPrincipal` gives user or guest (`principal.go:41-47`). Overwritten to `token` at `web.go:56`, `apitoken.go:41` and `pkg/doors/actors/modules.go:211`. `store` literals at `actors/modules.go:199`, `actors/platform.go:40`, `pkg/actor/modules.go:603`, `pkg/doors/pages/actors.go:322`, `pkg/commands/access.go:27` and `pkg/commands/policy.go:183`. `system` only in `access.System` (`principal.go:116`) |
| `Person *sysdb.Person` | The user or guest. For a token, the token's person (`:23`) | `PersonPrincipal` only (`principal.go:46`) |
| `TokenID` | The token's `tok_…` id (`:24`) | `web.go:56` and `apitoken.go:41` only. **Not** set by `actors/modules.go:211`, which makes Kind token with scopes but no id |
| `TokenName` **[branch]** | The name the person gave the token (`:25-27`). The actor sees it as `ctx.visitor.via.tokenName` | `web.go:56` and `apitoken.go:41` **[branch]** |
| `Scopes` | The token's scopes (`:28`). Lines 28-29 show as branch in blame only because gofmt realigned them | `web.go:56`, `apitoken.go:41`, and `actors/modules.go:211` (from `Visitor.Scopes`, which comes from `pkg/actor/manager.go:400-402`) |
| `Store` | The store id of a store principal (`:29`) | The store literals listed under `Kind` |
| `Trusted` | A store principal admitted by a live trust row (`:30-33`) | Only `actors/modules.go:200` (`s.Gov.Trusted(...)`) |
| `Via` | The door the request came in by (`:34`) | The `PersonPrincipal(p, via)` argument. Overwritten by `api.go:41` (`http`), `api.go:43` (`office`), `api.go:55` (`cli`) and `mcp.go:86` (`mcp`). Copied and overwritten by `pkg/commands/eval.go:46-47` (`eval`) and `pkg/commands/appverbs.go:225-228` (`verb`, if empty). `System.Via="kernel"` (`principal.go:116`) |

The `via` strings passed to `PersonAs` or `PersonPrincipal`: `"http"` (`web.go:52,67`, `apitoken.go:36`), `"page"` (`live.go:94,125`, `pages/storesrpc.go:68`, `pages/actors.go:26`), `"actor"` (`pages/actors.go:27-29`), `"preview"` (`pages/preview.go:29`), `"app:<app>"` (`pages/registry.go:34`, `actors/modules.go:206`, `actors/platform.go:45`) and `""` (`check.go:265`, `commands/access.go:40,52`, `commands/policy.go:192`, `commands/billing.go:126`).

### 1.3 Methods

- **`PersonPrincipal(p sysdb.Person, via string)`** (`principal.go:37-47`) returns Kind `guest` when `p.Kind=="guest"` and `user` otherwise. It deliberately does **not** refuse a disabled account (`:38-40`). The refusal lives in `web.Sessions.PersonAs` (`web.go:79-85`).
- **`ID()`** (`principal.go:49-63`): `""` for nil, `"system"`, `"store:"+Store`, otherwise `Person.ID`. A token's ID is its person's id. This is what logs and grants record.
- **`ViaLabel()`** (`principal.go:65-75`): `Via`, defaulting to `"http"`, plus `":"+TokenID` when there is a token id. Observed values: `http:tok_9af5…`, `cli:tok_9af5…`, `mcp:tok_9af5…` and `office` (section 6).
- **`Role()`** (`principal.go:77-90`): `""` without a person. An admin's token without the `admin` scope acts as `member` (`:86-88`). Otherwise it is `Person.Role`, so a guest returns `"guest"`, not the `""` the comment at `:77` says.
- **`IsAdmin()`** (`principal.go:92-96`): system, `Role()=="admin"`, or a `Trusted` store.
- **`HasScope(need)`** (`principal.go:98-113`): every non-token principal has every scope (`:101-103`). `read` is "has any scope" (`:105-106`). `write` is `write` or `admin` (`:107-108`). `admin` is `admin` (`:109-110`). Anything else is false.
- **`System`** (`principal.go:115-116`): `{Kind: system, Via: "kernel"}`.

### 1.4 How identity feeds access (context only)

- `AudienceOf` (`check.go:91-121`) gives: nil → guest; system → admin; trusted store → admin; store → store; no person or guest → guest (`:104-105`). Otherwise it switches on `p.Role()`: disabled → none, pending → guest, admin → admin, member → subscriber if `Checker.Subscribed` says so, else member (`:107-119`).
- `kindCap` (`check.go:225-238`): store and system have no ceiling. A token with **no scopes** gets none (`:230-231`). Audience none gets none and audience guest gets `interact` (`:232-235`).
- `Matches` (`check.go:123-137`): a store principal matches only `store:<id>`. `@guest`, `@member` and `@subscriber` match by audience. `@admin` and `@store` are never grant subjects. Anything else must equal `p.ID()`.

---

## 2. What system.db keeps (`pkg/sysdb`)

system.db is opened with WAL and `_foreign_keys=on` (`pkg/sysdb/sysdb.go:55-68`). Migrations are embedded and applied in name order (`sysdb.go:73-139`). Every domain writes `_log` and `_changes` rows through `sysdb.Log` (`sysdb.go:157-174`). Write transactions bump an epoch and call listeners (`sysdb.go:207-228`). The domain handle is `identity.Accounts{*sysdb.DB}` (`pkg/identity/accounts_db.go:6-9`), created in `pkg/host/host.go:117`. `web.Sessions` is created at `host.go:119`.

### 2.1 Tables (columns in brief)

| Table | Columns (file:line) | Notes |
|---|---|---|
| `people` | `id` (`usr_…` or `vis_…`), `kind` CHECK user/guest, `email` UNIQUE, `oidc_subject` UNIQUE, `name`, `role` CHECK pending/member/admin/disabled/guest, `created_at`, `last_seen_at`, `created_ip`, `claimed_by` (`001_init.sql:4-14`). Index `(kind,last_seen_at)` (`:15`) | Guests are rows here, so there is no visitors table. `created_ip` is written only for guests (`pkg/identity/people.go:150`). `claimed_by` is written only by `MoveGrants` (`pkg/identity/guests.go:113`) |
| `sessions` | `id_hash` PK, `person` FK→people ON DELETE CASCADE, `host`, `csrf`, `from_guest`, `created_at`, `expires_at` (`001_init.sql:17-24`). `id_token` (`006_session_id_token.sql:4`) | The secret is hashed and the CSRF token is plaintext (`sessions.go:53-54`) |
| `tokens` | `id` PK (`tok_…`), `hash` UNIQUE, `person` FK CASCADE, `name`, `scopes` (space-separated), `created_at`, `expires_at` NULL=never, `last_used_at`, `revoked_at` (`001_init.sql:26-35`) | No host and no parent/issuer column |
| `device_codes` | `device_hash` PK, `user_code` UNIQUE, `name`, `scopes`, `days`, `approved_by`, `denied`, `token_id`, `token_plain` ("handed out once, then cleared"), `created_at`, `expires_at` (`001_init.sql:37-48`) | `approved_by` and `token_id` have no FK |
| `handoffs` | `code_hash` PK, `person`, `host`, `return_path`, `state`, `expires_at` (`001_init.sql:50-56`) | `person` has no FK |
| `login_flows` | `state` PK, `binding_hash`, `nonce`, `verifier`, `return_path`, `expires_at` (`002_login_flows.sql:3-9`) | OIDC flows in progress |
| `grants` | `store` FK→stores CASCADE, `subject`, `level` CHECK view/interact/admin/owner, `via` DEFAULT 'direct', `created_by`, `created_at`. PK `(store,subject,via)`, index on `subject` (`001_init.sql:126-134`) | `subject` has no FK because it can be `usr_`, `vis_`, `store:<id>` or `@group`. One subject can hold several grants on one store, one per `via` |
| `links` | `id` PK (`lnk_…`), `store` FK CASCADE, `level` CHECK view/interact, `token_hash` UNIQUE, `created_by`, `created_at`, `expires_at`, `revoked_at` (`001_init.sql:136-144`) | No uses column. Uses are counted from `grants` (`pkg/registry/links.go:34-36`) |
| `origins` | `label` PK, `store`, `app` (`001_init.sql:172-176`) | Sandbox label → store and app (`pkg/identity/handoffs.go:56-70`) |
| `previews` | `label`, `store`, `n`, `person`, `parent`, `expires_at` (`004_previews.sql:3-9`) | A person-bound preview origin, resolved through `PersonAs` (`pages/preview.go:29`) |
| `llm_access` | `subject` (`usr_…`, `vis_…`, `@guest`…`@admin`), `allowed`, `budget_tokens`, … (`001_init.sql:187-192`) | Another subject-keyed table besides grants |
| `comps`, `stripe_*`, `checkout_attempts` | `person` FK CASCADE (`001_init.sql:58-98`) | Billing, keyed by person |
| `app_modules` | `app`, `module`, `granted_by`, `granted_at`, `config` (`003_app_modules.sql:3-8`, `012_app_module_config.sql:3`) | The trust rows behind `Principal.Trusted` |
| `_log` / `_changes` | `rev`, `at`, `principal`, `via`, `summary` / `rev`, `seq`, `kind`, `key`, `op`, `before`, `after` (`001_init.sql:214-228`) | The `principal` column is `Principal.ID()`. The `via` column is usually `ViaLabel()`, but identity writes fixed words (section 7) |

### 2.2 Go types

- `sysdb.Person{ID, Kind, Email, Name, Role, CreatedAt, LastSeenAt}` (`pkg/sysdb/records.go:18-27`). It has no `oidc_subject`, `created_ip` or `claimed_by`, because `personCols` does not read them (`people.go:14`).
- Roles: `RolePending`, `RoleMember`, `RoleAdmin`, `RoleDisabled` and `RoleGuest` (`records.go:10-16`). Scopes: `ScopeRead`, `ScopeWrite` and `ScopeAdmin` (`records.go:29-34`). `SplitScopes` is `strings.Fields` (`sysdb.go:294-295`).
- `sysdb.Grant{Store, Subject, Level, Via, CreatedBy, CreatedAt, Link *GrantLink, Inactive}` (`records.go:46-59`). `Link` is filled from the `links` join (`pkg/registry/stores.go:168-191`).
- `sysdb.GrantLink{Creator, Level, RevokedAt, ExpiresAt}` and `Live(now)` = not revoked and (no expiry or expiry in the future) (`records.go:61-74`).
- `sysdb.Link{ID, Store, Level, CreatedBy, CreatedAt, ExpiresAt, RevokedAt, Uses}` (`records.go:83-93`). `LevelRank` and `ValidLevel` are at `records.go:76-80`.
- `identity.Session{Person, Host, CSRF, FromGuest, ExpiresAt}` (`sessions.go:15-22`).
- `identity.Token{ID, Person, Name, Scopes, CreatedAt, ExpiresAt*, LastUsedAt*, RevokedAt*}` is never shown with its secret (`sessions.go:111-121`).
- `identity.DeviceCode{UserCode, Name, Scopes, Days, ApprovedBy, Denied, ExpiresAt}` (`pkg/identity/device.go:14-23`).
- `identity.Handoff{Person, Host, Return, State}` (`handoffs.go:15-21`). `identity.LoginFlow{BindingHash, Nonce, Verifier, ReturnPath}` (`pkg/identity/flows.go:12-18`).

### 2.3 Identifier and secret formats (`pkg/ids/ids.go`)

`New(prefix, n)` gives prefix plus n random bytes as hex (`ids.go:13-20`). `Secret(prefix)` gives prefix plus 32 random bytes as base64url (`:22-29`). `UserCode()` gives `XXXX-XXXX` from an unambiguous alphabet (`:42-57`). `Hash` is hex SHA-256, the only form a secret is stored in (`:59-63`).

| Thing | Shape | Source |
|---|---|---|
| user / guest | `usr_`/`vis_` + 24 hex | `people.go:97,149` |
| session secret | `ses_…` | `sessions.go:49` |
| token secret / id | `slp_…` / `tok_` + 24 hex | `sessions.go:158,160` |
| device secret | `dev_…` | `device.go:30` |
| handoff code | `hnd_…` | `handoffs.go:26` |
| link token / id | `k_…` / `lnk_` + 24 hex | `pkg/registry/links.go:19-20` |
| live-host state | `st_…`, HMAC-bound to a guest id | `live.go:356,57-75` |
| embed token | `emb_…` (in memory) | `pages/embed.go:149` |

`device_codes.token_plain` is the one place a usable secret sits in system.db in plaintext. It stays there from approval until the poll clears it (`device.go:78-79,113`).

---

## 3. `pkg/identity`: sign-in and who a person is

### 3.1 Sessions (`sessions.go`)

- `CreateSession` uses `SessionDays = 30` (`:24-26,42-45`). `CreateSessionFor` (`:47-56`) makes a `ses_` secret and a CSRF of 16 hex bytes, and stores `ids.Hash(secret)`, the person, the host, the CSRF, `from_guest` and the expiry.
- `SessionBySecret(secret, host)` (`:58-75`) looks up by hash with `expires_at > now` (`:62-63`). A session whose host differs (case-insensitive) is `ErrNotFound` (`:70-72`), so **a session is valid on exactly one host**. Reading a session never touches `last_seen_at`.
- `SeeGuest` (`:30-40`) renews a guest's session and `people.last_seen_at` to `GuestDays` from now, at most once a day (`:35`).
- `DeleteSession` (`:92-95`; its doc comment is misplaced at `:77`). `SetSessionIDToken` and `SessionIDToken` (`:78-90`) keep the OIDC id token for RP-initiated logout.
- Cookies. Main host: `slop_session` or `__Host-slop_session` (`web.go:29-35`), HttpOnly, SameSite Lax, 30 days (`pkg/doors/auth/auth.go:98`). Live hosts: `slop_site` or `__Host-slop_site`, SameSite Strict. The state cookie is Lax (`live.go:32-55`). A handoff session cookie lasts 30 days (`live.go:409`). A guest's cookie lasts 400 days and its session 90 days, renewed on use (`live.go:118-124`).

### 3.2 Tokens (`sessions.go`, `pkg/commands/people.go`)

- **`CreateToken(person, name, scopes, days)`** (`sessions.go:156-175`) makes an `slp_` secret and a `tok_` id. Expiry is `now+days` when `days>0`, else NULL (`:161-164`). It inserts the hash and writes the log `principal=person, via="auth", "token … created"` (`:170-171`). The secret is returned once.
- **`TokenBySecret(secret)`** (`sessions.go:200-212`) looks up by hash. Revoked or expired is `ErrNotFound` (`:207-209`). **Every** successful resolution writes `last_used_at` (`:210`, error ignored). Disabled people are refused later, in `PersonAs`.
- `Tokens(person)` (`:214-237`, `""` for all), `Token(id)` (`:239-242`), and `RevokeToken(actor, via, id)` (`:244-257`), which sets `revoked_at` and logs.
- **Scope rules.** `ScopesForRole`: admin → read, write, admin; member → read, write; anyone else → nil (`:97-106`). So pending, disabled and guest people cannot make tokens. `MaxAdminTokenDays = 90` (`:108-109`). `CheckTokenGrant(role, scopes, days)` (`:128-154`) checks, in order: days in 0..366 (`:131-133`); the role allows tokens (`:134-137`); each scope is one the role allows, deduplicated (`:139-146`); at least one scope (`:147-149`); the admin scope needs 1..90 days (`:150-152`).
- **`token.new` verb** (`people.go:41-72`). It has `Scope: Write` (`:41`), so a read-only token cannot mint tokens (observed). Only `Person.Kind=="user"` may call it (`:45-47`). Default scopes are read and write (`:48-51`). **A token caller cannot ask for a scope it lacks** (`:52-58`, checked with `HasScope`, so a write token may mint a read token). Then `CheckTokenGrant(p.Role(), …, days default 30)` (`:59`). Because it uses `Role()`, an admin's non-admin token can only mint member scopes. Finally `CreateToken(p.ID(), …)` (`:67`). Nothing records which credential minted the token.
- `token.ls` (`people.go:28-40`, `--all` admins only) and `token.rm` (`:73-91`, owner or admin, logged with `p.ViaLabel()`).
- **Admin-token rules, all together:** admin scope only for role admin (`sessions.go:100-101`); 1..90 days (`:150-152`); without the admin scope an admin's token acts as member (`principal.go:86-88`); a verb refused that way says "needs a token with the admin scope" (`pkg/verbs/verb.go:336-338`).
- **Disabling a user** deletes their sessions and revokes their tokens in the same transaction (`people.go:131-138`).

### 3.3 CLI device login (`pkg/identity/device.go`, `pkg/doors/auth/device.go`, `cmd/slop/cmds/auth.go`)

1. `slop auth login` (`cmd/slop/cmds/auth.go:21-103`) POSTs `/auth/device {name, days, scopes?}` (`:44-55`). The default name is `slop CLI on <hostname>` and the default is 30 days (`:35-38,101`).
2. `deviceStart` (`auth/device.go:29-63`, unauthenticated) checks name ≤ 80 characters, days in 0..366 and the scope words (`:43-52`). It calls `StartDevice` (`identity/device.go:28-37`): a `dev_` secret, stored hashed, a user code, and 10 minutes to live (`:25-26`). The response holds `deviceCode`, `userCode` and the verification URLs (`auth/device.go:58-62`).
3. A person opens `/device?code=…`. `devicePage` (`:106-138`) requires a **session**: a token is redirected to log in (`:107-111`). It offers `ScopesForRole(p.Person.Role)`, checking the requested scopes or, failing that, all of them (`:118-127`). With the admin scope checked it clamps days to 1..90 (`:129-131`).
4. `deviceDecide` (`:140-172`) needs the session CSRF as a form field (`:146`). It can deny (`:156-159`), or it runs `CheckTokenGrant(p.Person.Role, form scopes, days)` (`:162`) and then `ApproveDevice` (`:167`). `ApproveDevice` (`identity/device.go:61-81`) creates the token **for the approving person** with the device's name (`:74`) and writes `approved_by`, `token_id` and `token_plain` (`:78-79`).
5. The CLI polls `/auth/device/token` every 2 seconds for up to 11 minutes (`cmds/auth.go:60-71`). `PollDevice` (`identity/device.go:89-118`) returns, depending on state: denied, pending, expired, already collected, or the secret once, clearing `token_plain` (`:113`). The handler answers `{token, tokenId, name, scopes, expiresAt, user}` (`auth/device.go:82-84`).
6. The CLI saves a `Login` to `~/.config/slop/credentials.json` or `$SLOP_CREDENTIALS`, mode 0600 (`pkg/client/client.go:18-48,69-84`; `cmds/auth.go:76-92`). `client.Resolve` prefers `$SLOP_TOKEN` over the stored token (`client.go:109-112`).

Observed: `device_codes` kept `scopes=''` (the CLI asked for none, so the page chose), `approved_by` set and `token_plain` cleared (trace §5).

### 3.4 Sign-in on the main host (`pkg/doors/auth`, `identity/oidc.go`, `flows.go`, `people.go`)

- Routes are at `auth.go:19-26`. `/auth/login` starts OIDC unless `local` is set (`auth.go:48-56`). `/auth/local` works only with `Cfg.Local` (`:58-78`).
- `signIn` (`auth.go:81-100`) runs `SignInUser`, refuses a disabled account (`:86-88`), runs `CreateSession(p.ID, r.Host, "")` (`:89`), keeps the id token (`:93-97`) and sets the main-host cookie (`:98`).
- **OIDC.** `Setup` (`pkg/doors/auth/oidc.go:27-50`). `oidcStart` (`:53-67`) makes the state, nonce, PKCE verifier and a browser binding, then calls `SaveLoginFlow` with a 10-minute lifetime (`identity/flows.go:20-30`, which also prunes expired flows) and sets the flow cookie. `oidcCallback` (`auth/oidc.go:71-108`) calls `ConsumeLoginFlow` (single use, binding hash must match; `flows.go:32-54`), then `Exchange` (`identity/oidc.go:114-145`: PKCE, nonce, issuer check `:141-143`, userinfo fallback for name and email `:129-140`). It requires a verified email (`auth/oidc.go:99-102`) and signs in with subject `issuer|subject` (`:103`).
- **`SignInUser(email, name, subject, admins, signupOpen)`** (`people.go:60-107`) finds the person **by lowercased email** (`:64,73`). For an existing person it updates `last_seen_at`, fills `name` if empty, and sets `oidc_subject` only if it was NULL (`:74-81`). A new person gets `usr_…`, kind user, and a role of pending, or member when signup is open, or admin when the email is in `admin_emails` (`:85-97`). It logs `signed up as <role>` with via `auth` (`:103`). `oidc_subject` is never read back. `admin_emails` only affects creation.
- `logout` (`auth.go:106-131`) deletes the session and goes to the provider's end-session URL (`identity/oidc.go:147-175`). `sessionInfo` (`auth.go:134-141`) reports a session only (`sess != nil`) and returns its CSRF.
- **Who a person is.** `Person(id)`, `PersonByEmail` and `People(kind)` (`people.go:25-58`). `SetRole` works only for users, with role one of pending, member, admin or disabled (`:109-144`). `TouchPerson` (`:155-158`) is called once per API and MCP request (`pkg/doors/api/api.go:64`, `pkg/doors/mcp/mcp.go:114`).

### 3.5 Guests: how a page visitor gets an account (`live.go`, `people.go`, `guests.go`)

- Guests exist **only on live hosts**. `siteOpenView` (`live.go:256-315`): when the browser has no principal (`:281`), a guest id is created only if the store gives an anonymous caller `view` (`Can(ctx, nil, …)`) **or** the request carries a share-link token (`:285-288`). Otherwise the answer is 401 "sign in to open this".
- `newGuest` (`live.go:104-126`) takes its limit from `Cfg.GuestsPerHour`, or `identity.GuestsPerHour = 30` when that is 0 or less (`:107-110`; `pkg/config/config.go:48-50`, yaml `guests_per_hour`). `GuestsFrom(ip, now-1h)` counts `people` rows with `kind='guest' AND created_ip=?` (`guests.go:26-31`). At or over the limit it returns `ErrTooManyGuests`, which is HTTP 429 `rate_limited` (`live.go:111-113,290-292`). `CreateGuest(ip)` (`people.go:146-153`) inserts `vis_…`, kind guest, role guest, name "Guest" and `created_ip`. Then it creates a session for `GuestDays = 90` (`live.go:118`; `guests.go:12-17`), sets the site cookie, and returns `PersonPrincipal(g, "page")` (`live.go:125`).
- **Kept alive:** every `sitePrincipal` for a guest calls `SeeGuest` (`live.go:98-100`).
- **Swept:** the `guest.sweep` verb (admin; `pkg/commands/access.go:193-199`) calls `Kernel.SweepGuests` (`pkg/kernel/guests.go:60-93`). That runs `StaleGuests` (`guests.go:33-49`, `last_seen_at < cutoff`) and deletes private docs, then `DeleteGuest` (`guests.go:51-63`) deletes the grants by hand (no FK) and then the person (sessions cascade).
- **Claimed:** a guest who signs in on a live host keeps their guest id in the HMAC-signed state cookie (`live.go:355-361`). The callback creates the user's session with `from_guest` (`live.go:397-404`). `/_site/me` offers a claim when the guest left documents or grants (`live.go:235-237`; `pkg/doors/pages/sitelinks.go:85-109`). `/_site/claim {keep}` (`sitelinks.go:115-177`) copies the private docs and calls `MoveGrants(guest, user)` (`guests.go:83-117`). That keeps the higher level and the same `via`, sets `created_by` to the user and `people.claimed_by`, and logs with via `claim`. Then `SettleClaim` clears `from_guest` (`guests.go:119-123`).
- A guest's limits: audience guest (`check.go:104-105`), level at most `interact` (`check.go:234-235`), and no write verbs (`verb.go:341-343`).

### 3.6 Handoffs: a main-host sign-in carried to a live host (`handoffs.go`, `live.go`)

1. `/_site/login` on the live host (`live.go:355-364`) sets a Lax state cookie of `stateValue(state, guest)` and redirects to the main host's `GET /auth/handoff` (registered at `pkg/doors/pages/door.go:116`).
2. `handoff` (`live.go:368-386`) needs the host to be a live host and a state. It runs `Web.Principal(r)` and **requires `Kind == user`**: tokens and nobody are sent to log in (`:375-379`). Then `CreateHandoff` (`handoffs.go:23-30`): an `hnd_` code, hashed, valid for 2 minutes (`:12-13`). It redirects to `/_site/callback?code=`.
3. `siteCallback` (`live.go:390-411`) runs `TakeHandoff(code, host)` (`handoffs.go:32-54`: single use, host must match, expired handoffs pruned). It checks the state cookie's HMAC and state (`live.go:393-402`), then `CreateSession(h.Person, r.Host, fromGuest)` and sets the site cookie.

---

## 4. Every place a credential becomes a Principal

### 4.1 The resolvers

| # | Where | Credential | Chain | Result | Refusals |
|---|---|---|---|---|---|
| R1 | `web.Sessions.Principal` (`web.go:43-72`), main host | `Authorization: Bearer` | `TokenBySecret` → `PersonAs(t.Person,"http")` → overwrite Kind, TokenID, TokenName, Scopes (`:47-57`) | Kind token, Via http | Bad, revoked or expired token: **error** (`:49-51`). Gone or disabled person: `ErrNotFound` (`:53-55`). **No fallback to the cookie** (observed) |
| R2 | same (`web.go:59-71`) | cookie `slop_session` | `SessionBySecret(c, r.Host)` → `PersonAs(sess.Person,"http")` | Kind user (or guest), Via http, plus `*Session` for CSRF | Any failure gives nobody: `nil, nil, nil` (`:60-62,64-66,68-70`) |
| R3 | `pages.apiTokenStep` (`apitoken.go:17-54`), live-host API mounts with the `apiToken` middleware | Bearer | `TokenBySecret` → `PersonAs(t.Person,"http")` → the same overwrite (`:31-41`) | Kind token, Via http | 401 if the token is invalid or the person cannot sign in (`:32-40`). 401 without a bearer if `Required` (`:23-27`). 403 `insufficient_scope` for a non-GET/HEAD/OPTIONS method without write (`:44-47`) or for no scope at all (`:48-51`). It replaces the site principal (`pages/actors.go:160-164`) |
| R4 | `pages.sitePrincipal` (`live.go:77-102`), live hosts | cookie `slop_site` | Unsafe cross-origin requests are nobody (`:83-85`) → `SessionBySecret` → `PersonAs(...,"page")` → `SeeGuest` for guests | Kind user or guest, Via page, plus `*Session` | Silent nil |
| R5 | `pages.newGuest` (`live.go:104-126`) | none (a new browser) | `CreateGuest` → `CreateSessionFor` → `PersonPrincipal(g,"page")` | Kind guest | 429 by address |

### 4.2 Doors that consume R1 or R2 and then adjust

- **`/api/v1`** (`api.go:28-77`; routes only `GET /api/v1/verbs` and `POST /api/v1/{verb}`, `:20-26`). `apiPrincipal` (`:30-46`) returns 401 for nobody **or** any R1 error (`:31-35`). A session must send `X-CSRF-Token == sess.CSRF` (`:36-39`). Then **Via is overwritten**: a token gets `http` (`:40-41`) and a session gets `office` (`:42-43`). In `apiCall`, `X-Slop-Via: cli` with a token sets Via `cli` (`:54-56`). That header is client-set and only labels the request. The client sets it on every call (`pkg/client/client.go:148,204`). Then `TouchPerson`, `WithPrincipal` and `Verbs.Call` (`api.go:64-76`).
- **`/mcp`** (`mcp.go:71-88`): a cross-site `Origin` is refused (`:74-79`). It requires R1 and `Kind == token`, so sessions are refused with 401 (`:80-85`). Via becomes `mcp` (`:86`).
- **`/auth/session`, `/device`, the billing pages** need `sess != nil`, which means a session and not a token (`auth.go:135-136`, `auth/device.go:107-108,141-142`). Billing also needs `p.Kind == user` (`pkg/doors/billing/billing.go:63-64,96-97`).
- **`/auth/handoff`** needs `p.Kind == user` (`live.go:375-376`).

### 4.3 Places that rebuild a principal from a stored person id (`PersonAs`)

`PersonAs(id, via)` (`web.go:74-85`) loads the person, returns nil if it is missing or `RoleDisabled`, and otherwise returns `PersonPrincipal`. It is called by:

| Caller | via | What the id comes from |
|---|---|---|
| `web.go:52,67`, `apitoken.go:36`, `live.go:94` | http / page | a token or session row |
| `pages/actors.go:22-31` `viewPrincipal` | page / actor | `rt.View.User`. A view keeps only its person, so a token-opened view would lose its scopes. That is why embeds refuse tokens (`pages/embed.go:132-133,157-161,183-185,203-205`) |
| `pages/registry.go:30-35` `ActingApp` | `app:<app>` | `View.User` |
| `pages/storesrpc.go:68` | page | a person id for title reads |
| `pages/preview.go:29` | preview | `previews.person` |
| `actors/modules.go:192-214` `actAs` | `app:<app>` | `Visitor.ID`. With `Visitor.Scopes` non-nil it **re-marks the principal as Kind token with those scopes, but without TokenID or TokenName** (`:210-212`). A `store:` visitor becomes a store principal, `Trusted` if the app holds the module (`:195-202`) |
| `actors/platform.go:33-48` | `app:<app>` | `Visitor.Payer`. It **does not carry `Visitor.Scopes`** (contrast `modules.go:210-212`). A `store:` visitor becomes a store principal |

`PersonPrincipal` called directly, with no disabled check: `live.go:125` (a new guest), `check.go:265` (the link creator in `deadLink`), `commands/access.go:40,52` (explain `--subject` and `@member`/`@admin` stand-ins named `usr_any-<role>`), `commands/policy.go:192` and `commands/billing.go:126`.

### 4.4 From Principal to the actor's Visitor

`Manager.VisitorOf(ctx, p, store)` (`pkg/actor/manager.go:375-405`) sets `ID = p.ID()`, `Payer = Person.ID` (`:397-399`), and `Scopes` copied for tokens (`:400-402`). **[branch]** `CameWith`/`credOf` (`manager.go:407-433`) set `Cred` (session, token, store, system or anonymous), `TokenID` and `TokenName`. `actor.call --as <person>` (admins only) builds the visitor from `subjectPrincipal(as)` but keeps the admin's own credential via `vis.CameWith(p)` (`pkg/commands/actors.go:56-79`; lines 77-79 **[branch]**). The `via` string becomes `cli (as …, by usr_…)` (`:68`).

### 4.5 Duplication, in one place

- R1 and R3 are the same five lines (`web.go:48-56`, `apitoken.go:31-41`). They differ only in error handling and in R3 checking scopes against the HTTP method.
- R2 and R4 are the same pattern with different cookies, cross-origin rules, `via` and guest renewal.
- "Is the caller a session?" is asked four ways: `sess != nil` (auth, device, billing), `p.Kind == KindToken` (api, mcp, embed, token.new), `p.Kind == KindUser` (handoff, billing, siteCreate), and `credOf` **[branch]**.
- A Kind token principal is built in three places, and only two of them set `TokenID` (`web.go:56`, `apitoken.go:41` vs `actors/modules.go:211`).

---

## 5. Share links

### 5.1 Creation

- `Registry.CreateLink(actor, via, store, level, expiresAt)` (`pkg/registry/links.go:13-30`) allows only view or interact (`:16-18`; the schema CHECK is `001_init.sql:139`). It makes a `k_` token stored hashed and an `lnk_` id, stores `created_by = actor`, and logs.
- Callers: the `link.new` verb (`commands/access.go:139-167`; Action `StoreOwner`; owner or platform admin `:143-145`; default level view; `--days`; returns the token once and optionally `url?k=`), and `/_site/links` (`sitelinks.go:22-46`; `managed` needs owner or admin, `live.go:486-501`), which returns `origin + path + "?k=" + token` (`sitelinks.go:45`).
- Listing: `Registry.Links` counts `Uses` as `count(grants WHERE via = link.id)` (`links.go:32-50`). `link.ls` (`commands/access.go:168-176`). `/_site/access` lists only live links, filtered inline (`live.go:534-539`).

### 5.2 Redemption, which creates a grant

1. The shell posts `/_site/views {path, link}`. The link comes from `?k=` (`live.go:256-260`).
2. Without a principal, a guest is created because a link is present (`live.go:281-297`).
3. `redeemLink(store, token, p)` (`sitelinks.go:73-81`) computes `have = Access.Level(p, row).LevelName()`, the caller's current effective level with link grants included, and calls `Registry.RedeemLink(store, token, p.ID(), have)`.
4. `RedeemLink` (`links.go:88-120`), in one transaction, selects the link by token hash and store with not revoked and not expired (`:98-99`). Otherwise `ErrNotFound` becomes 403 `link_invalid` (`live.go:298-303`). If `LevelRank[have] >= link level` nothing is written: "a link never lowers" (`links.go:106-108`). Otherwise it upserts `grants(store, subject=p.ID(), level=link.level, via=link.id, created_by=subject, created_at)` (`:109-113`) and logs with principal subject and via `"link"` (`:115-116`).
5. Then `openView` runs at the new level (`live.go:304`). Later opens need no link (`pkg/host/access_test.go:143-147`).

Redemption exists only on live hosts. There is no verb that redeems a link. `RedeemLink` has one caller (`sitelinks.go:79`).

### 5.3 Liveness: when a link grant counts

- `Registry.Grants` LEFT JOINs `links ON l.id = g.via` and fills `Grant.Link` with the creator, level, revoked and expires (`stores.go:168-191`).
- `Checker.level` (`check.go:167-223`): for each matching grant with `g.Link != nil` it skips the grant when judging a creator (`withLinks=false`, `:200-203`). Otherwise `deadLink` decides, and a dead link adds a trace line and is skipped (`:204-207`). A live grant contributes at most admin (`:211-212`).
- **`deadLink`** (`check.go:249-269`) returns, in order:
  1. `"its link was revoked or has expired"` if `!GrantLink.Live(now)` (`:254-256`; `records.go:72-74`);
  2. live if the creator is `"system"` or `""` (`:257-259`);
  3. `"its link's creator is gone"` if the creator's person row cannot be read (`:260-263`);
  4. `"its link's creator no longer holds <level>"` if `level(PersonPrincipal(creator,""), st, withLinks=false) < link level` (`:264-267`). The creator is judged as a person session (not a token), without any link grants, so links cannot hold each other up (`:164-166`).
- `GrantInactive` exposes the same reason for `grant.ls` (`check.go:240-247`; `commands/stores.go:145-147`).
- **Revocation does two things.** `RevokeLink` (`links.go:63-86`) sets `revoked_at` **and deletes** every grant with `via = link id` (`:77`), and the pages door re-checks open views (`sitelinks.go:63-67`). **Expiry deletes nothing.** Expired link grants stay in `grants` and stop counting through `Live` (and `Uses` still counts them).
- Claims move link grants with their `via` intact, so liveness follows them to the user (`guests.go:98-100`).
- Tests: `TestShareLinks` (`pkg/host/access_test.go:117-208`) and the creator-demotion case (`pkg/host/authority_test.go:115-129`). Both pass at this revision (diary step 6).

---

## 6. One trace end to end: `slop token new laptop`, then `curl … /api/v1/store.ls`

Setup (`trace.sh`): local sign-in as `alice@example.com` (member, because signup is open by default), then `slop auth login` approved through `/device` with read and write for 30 days. That stored `tok_8dd8…` named "slop CLI on box" in `creds.json`.

### 6.1 `slop token new laptop`

CLI side:
1. `addVerbCommands` (`cmd/slop/cmds/root.go:248-270`) makes `slop token new` from the verb `token.new`. `TokenNewIn.Name` is positional 1 (`commands/people.go:136`), so `laptop` becomes `in["name"]` (`root.go:320-322`).
2. `client.Resolve` (`client.go:93-114`) picks the server (`--server`, `$SLOP_SERVER`, then `creds.Default`) and the token (`$SLOP_TOKEN`, then the stored login).
3. `Client.Call("token.new", {"name":"laptop"})` sends `POST /api/v1/token.new` (`client.go:179-188`) with `Content-Type: application/json`, `X-Slop-Via: cli` and `Authorization: Bearer <CLI token>` (`client.go:147-151`).

Server side:
4. `Server.ServeHTTP` dispatches the main host (`host.go:158-164`) to `POST /api/v1/{verb}` and `apiCall` (`api.go:25,48`).
5. `apiPrincipal` calls `Sessions.Principal` (R1): `TokenBySecret` (hash lookup, live check, `last_used_at` written), then `PersonAs(usr_b68f…,"http")`, then `PersonPrincipal`, then the overwrite to Kind token, `tok_8dd8…`, "slop CLI on box", read and write. There is no session, so no CSRF check. Via goes `"http"` (`api.go:41`) then `"cli"` (`api.go:54-56`).
6. `TouchPerson` (`api.go:64`) runs, then `Verbs.Call` (`verb.go:269-288`), whose `Check`/`callable` (`verb.go:303-345`) tests `HasScope("write")` (true) and the Account action's floor (`pkg/authz/actions.go:36,64`). Account is not a store action, so there is no store check.
7. `token.new`'s Run (`people.go:42-71`): the person is a user; scopes default to read and write; the caller is a token, so each scope must be one it has (true); `CheckTokenGrant("member", [read write], 30)` passes; `CreateToken(usr_b68f…, "laptop", [read write], 30)` inserts the tokens row and `_log` rev 3 `principal=usr_b68f…, via=auth`.

Observed output (secret redacted):
```
{"info":{"createdAt":1795853459027,"expiresAt":1798445459027,"id":"tok_9af58f865dba4eff98d2e965",
 "name":"laptop","person":"usr_b68f768166fc1fe5a6329a24","scopes":["read","write"]},"token":"slp_6YdT…"}
```
`_log`: `3|usr_b68f768166fc1fe5a6329a24|auth|token tok_9af58f865dba4eff98d2e965 (laptop) created`. The row does not say it was minted by `tok_8dd8…` through the CLI.

### 6.2 `curl -X POST -H 'Authorization: Bearer slp_…' http://slop.localhost:18377/api/v1/store.ls`

Note that it has to be **POST**. `GET /api/v1/store.ls` answered 405, because only `GET /api/v1/verbs` exists (`api.go:22-25`).

The chain is the same as steps 4-6, with no `X-Slop-Via`, so Via stays `"http"`. Then `store.ls` (`commands/stores.go:23-64`; Scope Read, Action Account): `VisibleStores` (`pkg/kernel/visible.go:10-44`) builds the subjects `[usr_b68f…, @guest, @member]` from `p.ID()` and `Matches` over the audience. It takes the owned stores from `Registry.Stores(owner)` and the granted ones from `StoresGranted(subjects)` (`pkg/registry/stores.go:85-119`). For each row, `Access.Level` gives the `level` field.

**The resulting Principal** (from `whoami` with the same token, plus the code paths above):

| Field / method | Value |
|---|---|
| `Kind` | `"token"` |
| `Person` | `&{ID:"usr_b68f768166fc1fe5a6329a24", Kind:"user", Email:"alice@example.com", Name:"Alice", Role:"member", CreatedAt:1795853456557, LastSeenAt:…}` |
| `TokenID` | `"tok_9af58f865dba4eff98d2e965"` |
| `TokenName` **[branch]** | `"laptop"` (set at `web.go:56`; `whoami` does not print it) |
| `Scopes` | `["read","write"]` |
| `Store`, `Trusted` | `""`, `false` |
| `Via` | `"http"` (`"cli"` with `X-Slop-Via: cli`, `"mcp"` on `/mcp`) |
| `ID()` | `"usr_b68f768166fc1fe5a6329a24"` |
| `ViaLabel()` | `"http:tok_9af58f865dba4eff98d2e965"` (observed; `cli:tok_…` and `mcp:tok_…` were also observed) |
| `Role()` / `IsAdmin()` | `"member"` / `false` |
| `HasScope` | read true, write true, admin false |
| Audience / kindCap | member (no billing) / no ceiling (it has scopes) |

Observed: `{"result":[]}` before any store. After `store.new notes` with the same token, `store.ls` returned `[{"id":"notes","kind":"content","level":"owner","owner":"usr_b68f…",…}]`, and `_log` rev 4 has `via = http:tok_9af5…` (`trace2.out`). Side effects of each call: `tokens.last_used_at` (`sessions.go:210`) and `people.last_seen_at` (`api.go:64`).

### 6.3 Related observations from the same server (`trace2.out`, `trace3.out`)

- A bad bearer gives 401 `unauthenticated`, **even with a valid session cookie and CSRF** (R1 does not fall back to the cookie).
- A session caller on `/api/v1/whoami`: Kind user, `via:"office"`, no token. Without `X-CSRF-Token` it gets 403 "missing or wrong X-CSRF-Token".
- The session on `/mcp` gets 401. The token on `/mcp` `whoami` gets `via:"mcp:tok_9af5…"`.
- A read token made by the laptop token: `store.new` and `token.new` both answer "this token lacks the write scope". The laptop token asking for `admin` gets "a token cannot make a token with more scopes than its own", which fires before `CheckTokenGrant`. The member's session asking for `admin` gets "scopes must be chosen from: read, write". The session asking for `days:0` gets a token with no `expiresAt`.
- `token.rm` of the read token, then using it, gives 401.
- `grant.set @member view` stored `via=direct, created_by=usr_b68f…`. `link.new interact days 1` stored `created_by=usr_b68f…` with an expiry. `explain.can --subject anonymous` as a member gets "only admins explain other people's access".

---

## 7. Oddities and duplication

1. **Bearer resolution exists twice and is rebuilt twice more.** `web.go:47-57` and `apitoken.go:30-41` are copies. `actors/modules.go:210-212` re-marks a person principal as Kind token without TokenID or TokenName. `actors/platform.go:42-47` drops the visitor's scopes entirely. *Second eyes:* a read-only token visitor whose request reaches an actor that uses `platform` (`grants.set`, `store.new`, `mount.set`; `platform.go:17`) seems to act with the person's full write authority. I have not tested this.
2. **Cookie resolution exists twice** (`web.go:59-71` and `live.go:82-102`), with different cookie names, cross-origin rules, `via` and guest renewal.
3. **"Session or token?"** is asked four ways (§4.5). `Principal` is a mutable pointer whose `Kind`, `Via` and scopes are patched by doors after `PersonPrincipal` returns.
4. **"via" means three things.** It is the door on `Principal.Via`. It is the grant's source on `grants.via` (`direct`, `lnk_…`). In `_log.via` it is the door label, or a fixed word from identity code (`auth` for every token and sign-up, `sessions.go:170` and `people.go:103`; `link` `links.go:115`; `claim` `guests.go:107`; `sweep` `guests.go:60`; `site` from the pages door).
5. **Tokens have no lineage.** `token.new` limits a token to the minting token's scopes (`people.go:52-58`), but neither the `tokens` table nor the log records the minting credential or the door (`sessions.go:170`).
6. **The issuer of a grant is recorded inconsistently.** `SetGrant` records the actor (`stores.go:201,207`). `RedeemLink` records the *redeemer* (`links.go:111`). `MoveGrants` records the claimer (`guests.go:100`). The real issuer of a link grant is `links.created_by`, reachable only through the `via` join.
7. **Link liveness is computed in three places:** `GrantLink.Live` (`records.go:72-74`), the `RedeemLink` SQL (`links.go:98`), and the `/_site/access` filter (`live.go:536`, using `time.Now()` rather than `NowMs`). Revocation deletes grants (`links.go:77`). Expiry does not.
8. **Scope semantics are spread over seven places:** `HasScope` and `Role` (`principal.go`), `kindCap` (`check.go:230`), `callable` (`verb.go:326-345`, which hardcodes `"admin"` at `:336`), the method check (`apitoken.go:44-51`), `token.new` (`people.go:52-58`), `CheckTokenGrant` (`sessions.go:128-154`), and `deviceStart`, which repeats the scope words and the 0..366 range (`auth/device.go:43-52`).
9. **Identity rows are never swept.** Expired sessions, tokens and `device_codes` are never deleted. The only cleanup is opportunistic: handoffs on take (`handoffs.go:45`), login flows on save (`flows.go:23`), and sessions on logout or disable.
10. **Email is the identity key.** `SignInUser` matches by email only. `oidc_subject` is written but never read (`people.go:73-79`). `admin_emails` only affects a person's role at creation (`people.go:89-93`).
11. **Comments that disagree with the code.** `StaleGuests` says "that nobody claimed" but does not filter on `claimed_by` (`guests.go:33-35`). The `Role()` doc says `""` for guests, but a guest person returns `"guest"` (`principal.go:77,89`). The `DeleteSession` doc comment sits above `SetSessionIDToken` (`sessions.go:77-80`).
12. **A view keeps only a person** (`pages/actors.go:22-31`), so tokens cannot open views or embeds (`embed.go:157-161`). The limits of a non-session principal cannot survive into a page.
