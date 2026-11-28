---
Title: 'One Principal: an intern''s guide to slop''s identity model and its refactor'
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/access/check.go
      Note: Level = max over sources then min over ceilings; kindCap; deadLink (the rule the proposal generalizes)
    - Path: repo://pkg/access/principal.go
      Note: 'Today''s Principal: kinds, scopes, Role() downgrade, HasScope'
    - Path: repo://pkg/actor/manager.go
      Note: 'VisitorOf, storeVisitor, withLLM: the actor''s view of its caller'
    - Path: repo://pkg/doors/actors/modules.go
      Note: 'callVerb and actAs: the trusted-module bridge, rebuilt from the visitor'
    - Path: repo://pkg/doors/actors/platform.go
      Note: 'Confirmed escalation: PersonAs(v.Payer) drops token scopes (lines 44-45)'
    - Path: repo://pkg/doors/web/web.go
      Note: Bearer and cookie resolution (R1, R2) and PersonAs, the rebuild the refactor removes
    - Path: repo://pkg/verbs/verb.go
      Note: 'Table.Call and callable: Scope, AdminOnly, the guest rule; replaced by access.Allowed'
ExternalSources: []
Summary: How slop decides who is acting and what they may do today (people, sessions, tokens, guests, share links, levels, verbs, actors, trusted modules), what is wrong with it, and a refactor into one Principal built from grants and delegates, with APIs, pseudocode, diagrams, a phased plan and tests.
LastUpdated: 2026-11-28T04:00:00-05:00
WhatFor: Understanding slop's identity and permission model, and implementing the one-Principal refactor.
WhenToUse: Before changing authentication, tokens, grants, share links, trusted modules, actor visitors, or anything that lets an app or agent act for a person.
---

# One Principal: an intern's guide to slop's identity model and its refactor

## How to read this

This guide is for someone who knows Go and some JavaScript but has not worked on slop. It has three parts.

- **Part I (sections 1–4)** teaches how slop works today: what it is, how a request becomes a *principal* (the object that says who is acting), how slop decides what that principal may do, and what happens to the principal after the request has been authenticated.
- **Part II (section 5)** lists what is wrong with today's design, including one confirmed security bug.
- **Part III (sections 6–15)** proposes a refactor into one `Principal` built from two primitives, *grants* and *delegates*, and gives the APIs, the key flows, the decisions, a phased implementation plan, the tests, and a glossary of every term.

Every claim about current behavior cites `file:line` at commit **`5f1253a`** on branch `task/slop3-027-grove-workbench` (that is `origin/main` at `c5c6658` plus the SLOP3-027 commits). Lines marked **[branch]** exist only on that branch. The detailed evidence, with more citations than this guide carries, is in this ticket's `reference/02` (authentication and storage), `reference/04` (authorization) and `reference/06` (derivation). Part III is a proposal: nothing in it is implemented.

A good way to start in the repository:

```sh
git switch task/slop3-027-grove-workbench   # or origin/main, minus the [branch] lines
less pkg/access/principal.go pkg/access/check.go pkg/verbs/verb.go
go test -tags sqlite_fts5 ./pkg/host \
  -run 'TestShareLinks|TestLinkGrants|TestReadTokens|TestAdminPower|TestVisitorVia'
```

---

# Part I: how slop works today

## 1. What slop is, in enough detail to follow the rest

slop is a Go server for small web apps and the people and agents who use them. Five ideas carry everything in this guide.

**A store** is a unit of data with an owner: documents, files, SQL tables and a history log, kept in its own SQLite file. Each store has an id (`notes`, `lab-cw`, `kitchen`). Most access questions in slop are "what *level* does this caller hold on this store?"

**An app** is code that runs on stores. An app's code lives in its own store (for example the store `pinboard` holds `app.json`, `index.html`, `actor.js`), and data stores run it (`slop store new kitchen --app pinboard`). An app may have:

- **a page**: HTML and JavaScript that runs in a sandboxed iframe in the browser and talks to slop through a runtime (`claude.use('db')`, `claude.use('slop')`, …);
- **an actor**: server-side JavaScript (`actor.js`, run in goja, a Go JavaScript engine) with named *actions* that pages, the CLI and other stores call, plus alarms and *reactors* (handlers that run after a commit changes matching documents);
- **verbs**: CLI commands the app ships (`slop pb kitchen clip add …`), also offered to MCP clients as tools.

**A door** is a way in: the browser on the main host (`slop.localhost`) or on a *live host* where apps are mounted (`apps.localhost`), the HTTP API (`POST /api/v1/<verb>`), MCP (`POST /mcp`, for AI agents), and the CLI (which calls the HTTP API).

**A verb** is one platform operation with a name (`docs.set`, `store.new`, `grant.set`, `actor.call`, …). There is one verb table (`pkg/verbs`, 93 verbs) and every door calls into it. The CLI's commands, the HTTP API and MCP's tool list are all generated from that table.

**A principal** is the answer to "who is acting?" for one request or one actor event. Today it is the Go struct `access.Principal` (`pkg/access/principal.go:21-35`). Every permission decision takes one.

One ordinary day, to make these concrete:

1. Ada signs in with her browser and opens the Pinboard app on the store `kitchen`, mounted on a live host. The page calls the actor action `addClip` (`apps/pinboard/actor.js:79`). The actor writes a document under `clips/` in `kitchen`.
2. Ada runs `slop token new laptop` and puts the token in a coding agent's environment. The agent runs `slop pb kitchen clip ls` (an app verb; `pb` is Pinboard's alias) and `slop docs ls kitchen` (a platform verb).
3. Later an alarm or a reactor of the app runs: code that fires on a timer or after a commit (Pinboard has none, but many apps do). Nobody is behind that event, so the store acts as itself.

In each step slop must answer two questions: **who is acting** (Ada in a browser, Ada's token held by an agent, the store `kitchen` itself) and **what may they do** (Ada's level on `kitchen`, the token's scopes, the app's permissions). Part I explains how it answers today.

```text
   browser            CLI / agent           MCP client
  (cookie)          (bearer token)        (bearer token)
      |                   |                     |
      v                   v                     v
 +-----------+     +-------------+       +------------+
 | live host |     | /api/v1     |       | /mcp       |      doors
 | main host |     |             |       |            |
 +-----------+     +-------------+       +------------+
      |                   |                     |
      +---------  credential -> Principal  -----+          authentication
                          |
          +---------------+----------------+
          v                                v
   verb table (pkg/verbs)          actor actions (pkg/actor)  authorization
          |                                |
          +--------------> stores <--------+                 data
```

## 2. Who someone is: people, credentials, and the Principal

### 2.1 People and guests

Everyone slop knows is a row in the `people` table of `system.db` (`pkg/sysdb/migrations/001_init.sql:4-15`).

- A **user** (`usr_…`) signed in through OIDC or, in development, a local form. Users are found **by email** (`pkg/identity/people.go:60-107`). A new user's *role* is `member` when signup is open, `pending` when it needs approval, or `admin` when the email is listed in `admin_emails`.
- A **guest** (`vis_…`) is a browser that opened an app page without signing in. Guests are also rows in `people`, with kind `guest` and role `guest`. A guest is created only on a live host, only if the store lets anonymous callers view it or the request carries a share link, and at most `guests_per_hour` per IP address (`pkg/doors/pages/live.go:104-126,256-315`). A guest who later signs in can *claim* their guest's grants and documents (`pkg/doors/pages/sitelinks.go:115-177`).
- Roles are `pending | member | admin | disabled | guest` (`pkg/sysdb/records.go:10-16`). A disabled person's sessions are deleted and tokens revoked when they are disabled (`pkg/commands/people.go:131-138`).

### 2.2 Credentials: sessions and tokens

A **credential** is what a request presents to prove who it is. Today there are two kinds, both stored hashed in `system.db`.

| Credential | Shape | Stored as | Bound to | Lifetime | Used by |
|---|---|---|---|---|---|
| Session | cookie `slop_session` (main host) or `slop_site` (live host), secret `ses_…` | `sessions(id_hash, person, host, csrf, from_guest, expires_at)` (`001_init.sql:17-24`) | **one host** (`pkg/identity/sessions.go:70-72`) | 30 days; guests 90, renewed on use | browsers |
| Token | `Authorization: Bearer slp_…` | `tokens(id tok_…, hash, person, name, scopes, expires_at, last_used_at, revoked_at)` (`001_init.sql:26-35`) | nothing (any host) | `--days`, default 30, 0 = never; admin tokens 1–90 | CLI, agents, MCP, HTTP clients |

A token has **scopes**: `read`, `write`, `admin` (`pkg/sysdb/records.go:30-34`). Members may hold read and write, admins all three (`ScopesForRole`, `sessions.go:97-106`). A token minted by another token cannot have more scopes than its minter (`pkg/commands/people.go:52-58`), but nothing records which credential minted it (`sessions.go:170`).

The CLI gets its first token through a **device login**: `slop auth login` shows a code; a person approves it in a browser session; the server mints a token for that person and hands it to the polling CLI once (`pkg/identity/device.go:28-118`, `pkg/doors/auth/device.go:29-172`). Agents usually get a token with `slop token new` and `SLOP_TOKEN=slp_…` (`pkg/client/client.go:109`).

### 2.3 The Principal struct

```go
// pkg/access/principal.go:21-35 at 5f1253a (comments shortened)
type Principal struct {
    Kind      string        // user | guest | token | store | system
    Person    *sysdb.Person // the user or guest; for a token, the token's person
    TokenID   string        // tokens only
    TokenName string        // tokens only            [branch]
    Scopes    []string      // tokens only
    Store     string        // store principals: the store id
    Trusted   bool          // set only by the trusted-module bridge
    Via       string        // the door: cli, http, mcp, eval, page, office, app:<app>, ...
}
```

An anonymous caller is a `nil` `*Principal`. The methods everything reads:

- `ID()` returns the person's id (also for a token), `store:<id>`, or `system` (`principal.go:49-63`). Logs and grants record this.
- `Role()` returns the person's role, except that **an admin's token without the `admin` scope acts as `member`** (`principal.go:82-90`).
- `IsAdmin()` is true for the kernel, for role admin, and for a `Trusted` store (`principal.go:94-96`).
- `HasScope(need)` is true for anything that is not a token; for a token, `read` means "any scope", `write` means write or admin, `admin` means admin (`principal.go:100-113`).

### 2.4 How a request becomes a Principal

Five code paths turn a credential into a principal (`reference/02` §4.1):

| # | Where | Credential | What it does |
|---|---|---|---|
| R1 | `web.Sessions.Principal`, `pkg/doors/web/web.go:47-57` | bearer token, main host | `TokenBySecret` → `PersonAs(t.Person, "http")` → **overwrite** `Kind`, `TokenID`, `TokenName`, `Scopes` |
| R2 | same, `web.go:59-71` | session cookie, main host | `SessionBySecret(c, r.Host)` → `PersonAs(sess.Person, "http")` |
| R3 | `pages.apiTokenStep`, `pkg/doors/pages/apitoken.go:30-41` | bearer token on an app's API mount | a copy of R1 |
| R4 | `pages.sitePrincipal`, `pkg/doors/pages/live.go:77-102` | site cookie, live host | like R2, with `via "page"`, and renews guests |
| R5 | `pages.newGuest`, `live.go:104-126` | none (new browser) | creates a guest and a session |

`PersonAs(id, via)` (`web.go:74-85`) loads a person by id, returns nil for a missing or disabled one, and builds `PersonPrincipal(person, via)`, a user or guest principal. After R1–R5, each door **mutates** `Via` in place: `/api/v1` sets `http` for tokens and `office` for sessions, then `cli` if the client sent the header `X-Slop-Via: cli` (`pkg/doors/api/api.go:40-56`); `/mcp` accepts only tokens and sets `mcp` (`pkg/doors/mcp/mcp.go:80-86`).

Here is what Ada's laptop token produces on `POST /api/v1/store.ls` (observed in `reference/02` §6):

```text
Kind       "token"
Person     {ID: usr_b68f…, Kind: user, Role: member, Email: alice@example.com}
TokenID    "tok_9af5…"      TokenName "laptop"     Scopes ["read","write"]
Via        "http"           ID() "usr_b68f…"       ViaLabel() "http:tok_9af5…"
```

Notice what the struct cannot say. It has no idea whether the token was minted by Ada in her browser or by another token, it has no limit on which stores the token may touch, and a token principal is really a person principal with four fields patched afterwards.

## 3. What someone may do: levels, grants, verbs and actors

### 3.1 Levels and audiences

A **level** is what a caller holds on one store: `none < view < interact < admin < owner` (`pkg/rt/rules.go:11-20`). There is also `self`, "a level nobody holds", used in db rules to mean "only the app's actor may write this".

An **audience** is a coarse group computed from the principal, never stored: `none` (disabled), `guest` (guests and pending users), `member`, `subscriber` (a member with a paid subscription), `admin`, `store` (`pkg/access/check.go:15-25,92-121`). The groups nest: `@guest ⊇ @member ⊇ @subscriber ⊇ @admin`; `@store` stands alone (`pkg/sysdb/records.go:100-114`).

### 3.2 Grants and share links

A **grant** gives a subject a level on a store: a row `grants(store, subject, level, via, created_by)` (`001_init.sql:126-134`). The subject is a person (`usr_…`, `vis_…`), a store (`store:<id>`), or a group (`@guest`, `@member`, `@subscriber`). `via` says where the grant came from: `direct` for `slop grant set`, or a link id.

A **share link** is a URL with a secret (`?k=k_…`) that gives whoever opens it a level (view or interact) on one store (`pkg/registry/links.go:13-30`). Opening it on a live host *redeems* it: slop creates a guest if needed and writes a grant with `via = <link id>` (`links.go:88-120`). Such a grant counts only while the link is alive **and its creator still holds the link's level** (`deadLink`, `check.go:249-269`). That last rule matters for this guide: it is delegation with live attenuation. If Ada shares an interact link and later loses her own interact grant, every grant made through her link stops counting, without anyone touching those grants.

### 3.3 The level function

One function computes a caller's level on a store: `Checker.Level` (`pkg/access/check.go:160-223`). Its comment describes the rule exactly: "the max over every source, then the min over every ceiling".

```text
level(p, store) =
    min( max(sources),  ceiling )

sources:   the kernel                         -> owner
           a store on itself                  -> owner
           the store's owner column == p.ID() -> owner
           p's audience is @admin             -> admin
           each live grant matching p         -> min(grant level, admin)
ceiling:   kindCap(p):  a token with no scopes -> none
                        audience none           -> none
                        audience guest          -> interact
                        otherwise               -> owner (no ceiling)
```

Each step appends a line to a *trace* (`Decision.Trace`), which errors and `slop explain can` show. Note what the ceiling does **not** look at: a token's scopes beyond "has any", the app, policy, or which stores the token was meant for. A read-only token holds its person's full level on every store (`reference/04` §3.3, `TestReadTokensReadAtTheirLevel`).

### 3.4 Verbs: Scope, Effect and Action

Each verb (`pkg/verbs/verb.go:46-67`, typed form `pkg/verbs/def.go:76-85`) declares three things about permission:

- **Scope** (`read | write`): which token scope the credential needs.
- **Effect** (`read | write | govern | stream`): what the operation does. `govern` means "changes governance; an app's call needs the person's confirmation"; `stream` means "the result arrives in parts". Effect defaults from Scope in two duplicated places (`verb.go:113-118`, `def.go:94-99`).
- **Action** (`pkg/authz/actions.go:19-68`): what kind of operation it is, with a *floor*: whether it targets a store, the minimum level on that store, and whether it needs a platform admin.

| Action | Store? | Floor | Admin? | Examples |
|---|---|---|---|---|
| `store.read` | yes | view | | `files.cat`, `app.verb` |
| `doc.read` / `doc.write` | yes | view | | `docs.get` / `docs.set` (db rules decide per path) |
| `actor.call` | yes | view | | `actor.call` (the actor decides further) |
| `store.admin` | yes | admin | | `grant.set`, `files.push` |
| `store.owner` | yes | owner | | `link.new` |
| `code.push` | yes | admin | yes | replacing app code |
| `account` | | | | `token.new`, `whoami` |
| `platform.admin` | | | yes | `people.role`, `policy.set`, `mount.set` |
| `program` | | | | `eval`, `import.folder` ("each step is checked as it runs") |

`Table.Call` (`verb.go:269-288`) runs these checks in order:

```text
Table.Call(p, verb, args):
  1. callable(p, v):                                         verb.go:326-345
       p.HasScope(v.Scope)            else "this token lacks the write scope"
       authz.Of(v.Action) declared    else internal
       action needs admin / v.AdminOnly  => p.IsAdmin()
       v.Scope != read && p.Kind == guest  => "sign in to ..."
  2. required arguments present
  3. if the action targets a store:  Stores.Check(p, store, floor)  -> Level()
       (the decision is discarded; Run usually opens the store again)
  4. v.Run(ctx, p, args)  (typed verbs reject unknown arguments only here)
```

Trace: Mia holds an interact grant on `shared`. With a `read,write` token, `docs.set shared notes/a` passes step 1, passes the floor (view ≤ interact), and in `Run` passes the db rule (writes default to interact). With a `read` token it stops at step 1: `permission_denied: this token lacks the write scope` (observed, `reference/04` §6).

### 3.5 Inside an app: actions, db rules, policy cells, budgets

Four more checks apply to app code.

- **Actor actions** declare `requires: 'view' | 'interact' | 'admin' | 'owner'`. An action without it needs admin. `Manager.Call` compares the caller's level with `requires` before running it (`pkg/actor/manager.go:588-636`).
- **db rules** in `app.json` set per-path read and write levels for pages and verbs (`pkg/rt/rules.go:108-160`). They bind visitors, **not** the app's own actor, which writes its store without rules (`pkg/actor/modules.go:315-381`).
- **Policy cells** let a platform admin turn an app's *capabilities* on per audience: `assets, sample, user.email, fetch, secrets, platform, stores` (`pkg/policy/policy.go:20`). For example `slop policy set grove sample @member on` lets members' pages and actors call language models through Grove.
- **LLM budgets** (`llm_access`, `pkg/llm/llmaccess.go`) say how many model tokens a person or group may spend. The **payer** is the person behind the event; alarms and reactors pay as `store:<id>` (`manager.go:355-373`).

### 3.6 The actor's view of its caller

An actor never receives a `Principal`. It receives an `actor.Visitor` (`pkg/actor/actor.go:40-85`), built in one place, `VisitorOf` (`manager.go:376-404`), and shown to JavaScript as `ctx.visitor`:

```js
// what an actor action sees for Ada in the page (5f1253a)
ctx.visitor = { id: 'usr_ada', name: 'Ada', audience: 'member', level: 'interact',
                guest: false, subscribed: false, llm: {...},
                // via is [branch]
                via: { door: 'page', kind: 'session', token: null, tokenName: null } }
```

`via` was added on this branch (SLOP3-027 P1) so that an app can tell a person in the page (`kind: 'session'`) from an agent holding their token (`kind: 'token'`). The Visitor also carries hidden fields the actor runtime uses: `Payer`, `Scopes`, `View`, `Cred`, `TokenID` (`actor.go:40-65`).

## 4. After authentication: where principals are copied and rebuilt

So far a request becomes a principal once. In practice the principal is copied, patched, or rebuilt from an id at least 25 times after that (`reference/06` §6). This section walks the important cases, because they are what the refactor changes.

### 4.1 Page views keep only a person id

When a browser opens an app page, slop creates a **view**: a server-side record with its own secret that the page uses for every runtime call (`pkg/rt/views.go:33-75`). A view stores the viewer as `User string` (`views.go:39`), a person id, and nothing about the credential: no session id, no token, no scopes. Every runtime call rebuilds a principal from that id:

```go
// pkg/doors/pages/actors.go:22-31
func (s *Door) viewPrincipal(ctx context.Context, v *rt.View) *access.Principal {
    if v.User == "" { return nil }
    via := "page"; if v.Kind == rt.KindActor { via = "actor" }
    return s.Web.PersonAs(ctx, v.User, via)
}
```

Consequences: tokens cannot open views (embeds refuse them because "a view would not keep the token's scopes", `pages/embed.go:157-161`), and signing out does not close a person's views; they live up to an hour (`live.go:413-419`, `rt/views.go:21`).

### 4.2 Trusted modules and `use('platform')` rebuild the person

Some apps may call platform verbs from their actor. Two mechanisms exist:

- **Trusted modules** (`use('system')`, `use('workshop')`): an admin trusts an app with a module (`slop app trust <app> system`), stored in `app_modules` and valid only while that admin is still an admin (`pkg/policy/modules.go:25,67-80`). The bridge `callVerb` → `actAs` (`pkg/doors/actors/modules.go:145-214`) rebuilds the caller with `PersonAs(visitor.ID, "app:<app>")` and, for a token, re-marks it `Kind: token` with the visitor's scopes, **but without the token's id or name**.
- **`use('platform')`** (`pkg/doors/actors/platform.go:24-75`): an app lists verbs in `slop.platform` and an admin turns the `platform` policy cell on. It rebuilds the caller with `PersonAs(visitor.Payer, "app:<app>")` and **never applies the token's scopes** (`platform.go:44-45`).

### 4.3 eval, app verbs and `--as` copy and patch

- `eval` (a program run on the server with every verb in scope) copies the caller: `inner := *p; inner.Via = "eval"` (`pkg/commands/eval.go:46-47`).
- `app.verb` (an app's verb run on the server) does `inner := *p; if inner.Via == "" { inner.Via = "verb" }` (`pkg/commands/appverbs.go:225-228`).
- `actor.call --as <person>` lets an admin call an action as someone else. It builds a person principal with `subjectPrincipal` and, on this branch, keeps the admin's credential in `ctx.visitor.via` with `Visitor.CameWith` (`pkg/commands/actors.go:56-79`). Without that fix, an admin token could pass an app's "a person in the page only" check.

### 4.4 Store-to-store calls act as the calling store

An actor can call another store's actor through an alias: `use('stores').open('crm').call('add', {...})` (`pkg/actor/modules.go:593-717`). The alias is a *binding* (`slop bind set S crm C`), and the target must grant `store:S` a level. The call is made as `store:S`, never as the person behind the event, so the callee sees `{id: 'store:S', audience: 'store', via: {door: 'actor', kind: 'store'}}` and has no payer, so it cannot call a model (`reference/06` §4).

A full trace of Bea clicking a button in app S, whose action calls store C:

```text
hop  where                       who exists                       what code there sees
---  --------------------------  -------------------------------  ------------------------
1    open the page               PersonAs(bea); view.User = bea   the view keeps an id
2    page runtime slop.call      the view's secret                no principal yet
3    rpcSlopCall                 PersonAs(bea) again              VisitorOf -> Visitor{bea}
4    Manager.Call(S, action)     event{visitor: bea, via: page}   mayCall(interact)
5    S's handler                 ctx.visitor = bea (session)
6    use('stores').open('crm')   Principal{store, S}              only store:S grants on C
7    .call('add')                Visitor{store:S}, built by hand  no payer, no Bea
8    C's handler                 ctx.visitor = store:S            cannot sample; no Bea
9    back in S                   continuation copies Bea          S resumes as Bea
```

---

# Part II: what is wrong

## 5. Findings

The evidence passes found problems at three levels: a confirmed security bug, places where the same question gets different answers, and missing concepts that new features need.

### 5.1 A confirmed privilege escalation: `use('platform')` drops token scopes

`platform.go:44-45` rebuilds the caller as a plain person. An admin's token *without* the admin scope normally acts as a member (`principal.go:86-88`). Through an app's platform op it becomes a full admin again.

The authorization pass ran this as a probe against a real server harness (`scripts/02-authz-probes/zz_platform_scope_test.go`, output `platform.out`):

| Call, with an admin's `read,write` token | Result |
|---|---|
| `grant.set {store: mias, subject: @guest, level: view}` directly, on member Mia's store | `404 not_found "no store mias"`: as a member it holds nothing there |
| `actor.call pf share`, an action that runs `platform.grants.set` with the same arguments | `200 {"ok": true}` |
| `grant.ls mias` afterwards | `@guest view`, created by the admin: Mia's store is now public |

Preconditions: an app that lists `grants.set` in `slop.platform`, and the `platform` policy cell on for the token's audience. Both are under an admin's control. The bug does not let a stranger in. What it breaks is the purpose of a non-admin token, which is to hand an agent less than the person's full power.

By reading only, not tested: the same rebuild lets a *read-only* token write through such an app. A read-only token cannot call `actor.call` (its Scope is write), but it can reach an actor through a `GET` on an app's API mount (`pages/apitoken.go:44-47` lets safe methods through), and the route's handler can call `use('platform')`.

This should be fixed now, independently of the refactor (phase 0 in section 11). Whether to fix it now is the maintainers' decision.

Two more problems were found by reading only and need tests before they are called bugs:

- **Confused deputy in store-to-store calls.** In a callee store C, `actAs` and `platform` act as the *calling* store S, but with the *callee* app's trust (`modules.go:195-200`, `platform.go:36-40`).
- **Store visitors read other stores as anonymous.** An actor's `db` reads of other stores go through page code, where `PersonAs("store:S")` returns nil (`pkg/actor/modules.go:274-290`). `use('stores')` meanwhile uses `store:S`'s grants. The same question gets two answers.

### 5.2 Five half-built delegation mechanisms

*Delegation* means one party acting on another's authority, narrowed. slop has five mechanisms that do this, each differently:

| Mechanism | Whose authority | Narrowed by | Recorded | Revocation |
|---|---|---|---|---|
| Token | the person's | scopes (verbs only), expiry | `tokens`, no issuer | per token, no cascade |
| Share link | the creator's (redeemer gets a grant) | level, expiry; dies if creator drops | `links` + grants with `via` | revoking deletes grants; expiry deletes nothing |
| Trusted module | the visitor's person | token scopes (`actAs` only), trust row | `app_modules` | trust row dies with the admin |
| `use('platform')` | the visitor's person | nothing | none | none |
| Store binding | the calling store's | `store:<id>` grants; `Binding.Level` ignored | `bindings` | per binding |

### 5.3 The same question, different answers

- **"Who is this?"** is rebuilt from an id in at least ten places (`reference/06` §6). Each rebuild loses something: the credential kind, the token id, the scopes, or the door.
- **"Is this a session?"** is asked four ways: `sess != nil`, `p.Kind == KindToken`, `p.Kind == KindUser`, and `credOf` [branch] (`reference/02` §4.5).
- **"Does this verb write?"** has two answers: Scope and Effect disagree for 13 verbs. This duplication caused the `eval --read-only` bug fixed in SLOP3-027 P0.
- **"Is this an admin?"** has five mechanisms: `Spec.Admin`, `AdminOnly` (redundant on 23 verbs), `IsAdmin()` inside verb bodies, the store level `admin` from `@admin`, and the view's cached role (`reference/04` §2).
- **"What is my level?"** is computed twice per store verb (`Table.Call` discards its decision; `Run` opens again), and twice per page call (the view's cached level and `VisitorOf`'s).
- **`slop explain can` disagrees with the dispatcher**: it never checks token scopes, `AdminOnly` or policy cells, so it says `ok: true` for a write the read-only token cannot make (`reference/04` §3.6).
- **"via"** means three things: the door on a principal, the source of a grant (`direct`, `lnk_…`), and a fixed word in log rows (`auth`, `link`, `claim`).

### 5.4 Missing concepts

The features we want next (apps that manage their own agents, invites for friends who will not sign up, agents that act for people with narrow permissions) need things the model cannot express:

- **Lineage**: who issued a credential, and from what. Tokens record no issuer.
- **Store limits**: a token for one store only. Tokens hold their person's level everywhere.
- **Holders inside slop**: a credential that only one store's actor can use, so there is no secret to steal.
- **Claims**: app-specific facts carried by a credential (Grove's role and questions).
- **Cascading revocation**: revoke a coordinator's credential, and every agent it minted stops working.

---

# Part III: the refactor

## 6. The idea in one paragraph

Every caller becomes one **Principal**: a **subject** (whose authority), a **credential** (what was presented), a **chain** of delegates (how that authority was narrowed on its way here), and a **door** (how the request came in, for information only). Permissions come from two primitives. A **grant** is a *source* of level: "this subject holds this level on this store, issued by that person", and it counts only while its issuer still holds that level. A **delegate** is a *ceiling*: "this holder may act as this subject, within these limits". A caller's level is the best any live source gives, cut by every ceiling: the subject's audience and each delegate in the chain. It is computed in one function, and **a principal is only ever derived (narrowed) from the one the request authenticated, never rebuilt from an id**.

```text
  SOURCES: take the max                      CEILINGS: take the min

  owner column == subject   -> owner         audience none            -> none
  audience admin            -> admin         audience guest           -> interact
  a store on itself         -> owner         each delegate in the chain:
  each matching grant whose                    store not in its Stores -> none
    issuer still holds it   -> its level       ended (expired/revoked) -> none
                               (at most        otherwise               -> its MaxLevel
                                admin)       (a session has no chain)

  level on the store  =  min( max(sources), every ceiling )
```

## 7. Concepts

### 7.1 Subject, credential, chain, door

```text
Principal
 |- Subject   whose authority:   person (user or guest) | store | system | none
 |- Cred      what was shown:    session | delegate | store | system | none
 |- Chain     narrowing path:    [d1, d2, ...]  root first   (empty for a session)
 |- Door      informational:     page | cli | http | mcp | office | route | actor | ...
 '- Steps     informational:     ["eval"], ["verb"], ["app:grove"], ...
```

- The **subject** answers "on whose authority?" Today that is `Principal.ID()`. A token's subject is its person.
- The **credential** answers "what did the caller prove?" A browser proves a *session*; a CLI, agent or script proves a *delegate*; an alarm or reactor is the *store* itself.
- The **chain** answers "how was this authority narrowed?" A personal token is a chain of one delegate. A coding agent minted by a coordinator agent has a chain of two.
- The **door** is kept for logs and for apps that want to show it. No permission depends on it, because the CLI's door is a header the client sets.

### 7.2 Grants: sources of level

A grant keeps today's meaning (subject, level, store) and gains an explicit **issuer**. A grant counts only while its issuer still holds at least the granted level, which is today's share-link rule (`deadLink`) applied to every grant. The owner column, `@admin`, and a store on itself stay as sources.

| Field | Meaning |
|---|---|
| `store`, `subject`, `level` | as today |
| `issuer` | who granted it: a person id, or `system` (always live) |
| `via` | the invite it came from, or `direct` |

**This changes behavior for direct grants.** Today a grant made with `slop grant set` survives after the granter loses access. Only link grants die with their creator (`TestLinkGrantsEndWithCreator`). Under the proposal, if Ada holds admin on `notes` through a grant, gives Bob `view`, and later loses her grant, Bob's `view` stops counting too. Grants made by the store's owner or by a platform admin are unaffected while those people stay owner or admin, and those are most grants. Which grants this affects can be listed before migrating: the grants whose `created_by` no longer holds the level they granted. That list is the review the maintainers need before accepting D3.

### 7.3 Delegates: ceilings, held by someone

A delegate says: **this holder may act as this subject, within these limits**.

| Field | Meaning | Example |
|---|---|---|
| `id` | `dlg_…` | `dlg_7a1f` |
| `parent` | the delegate it was narrowed from, or none for a root | `dlg_3c09` |
| `subject` | whose authority | `usr_ada` |
| `holder` | who may present it (below) | bearer secret hash |
| `limits` | the ceiling (below) | stores `[lab-cw]`, max `interact`, effects `write` |
| `claims` | app facts, keyed by app id | `{"grove": {"role": "research", "questions": ["T6"]}}` |
| `name` | for people | `IRWB-033-B` |
| `issued_by` | the principal id that minted it, for audit | `usr_ada` |
| `expires`, `revoked` | lifetime | 24 h |

**Holders.** A delegate names who may use it. There are three kinds:

- **bearer**: whoever presents its secret (a CLI, an agent, a script, a webhook sender). This is today's token.
- **pairing**: a short code that can be exchanged once for a bearer secret (section 9.5). Until then nobody can act with it.
- **store**: only one store's actor, from inside slop. It has no secret, so it cannot leak. For example, Ada lets Grove's actor in `lab-cw` file reviews in her other lab `lab-gpu` while she is away. She mints a delegate held by store `lab-cw`, for store `lab-gpu`, at interact, for a week, and the actor acts with it (`use('delegates').act(id)`, 8.6). This is what makes "tokens for actors" work without handing an actor a secret.

**Stored and transient links.** Most delegates are rows in a table, so they can be listed and revoked. A few derivations add a link that exists only for the duration of one call and is never stored: a store calling another store on a person's behalf (section 9.4), and an admin's `actor.call --as` (D8). A transient link obeys the same rules as a stored one. It simply has no id to revoke, because it ends with the call.

**Limits** are a value with an intersection:

```go
type Limits struct {
    Stores      []string // nil: any store
    MaxLevel    rt.Level // owner: no cap
    Effects     Effect   // the highest effect allowed: read < write < govern
                         // (a program verb is not compared: each of its steps is)
    Admin       bool     // may use admin power (today's admin scope)
    Expires     int64    // ms; 0: never
    Budget      int64    // model tokens this delegate may spend; -1: no cap of its own
    CanDelegate bool     // may mint stored delegates (Mint); transient links need none
}
func (a Limits) Meet(b Limits) Limits // field by field, the narrower of the two

// What a principal with no chain (a session, a store, the kernel) has: nothing is cut.
var NoLimits = Limits{MaxLevel: rt.LevelOwner, Effects: EffectGovern, Admin: true,
                      Budget: -1, CanDelegate: true}
```

Today's token scopes map onto `Effects` and `Admin`: `read` → effects read; `read,write` → effects write; `admin` → `Admin: true`.

`Admin` cuts **both** places admin power comes from. One is the platform-admin verbs (`people.role`, `policy.set`, …). The other is the `@admin` *source*, which makes an admin `admin` on every store. A chain without `Admin` lowers its subject's audience from admin to member, so neither applies. Today `Role()` does the same for an admin's token without the admin scope (`principal.go:86-88`). Forgetting the second half would let an admin's narrow agent hold admin on every store it is not store-limited from.

### 7.4 One concrete chain

Ada runs Grove. She mints a coordinator token for Claude Code; the coordinator mints a delegate for a research cell working on question T6.

```text
d1  subject usr_ada   holder bearer (Claude Code)   parent -
    limits  stores [lab-cw]   max admin     effects write   can_delegate   7 days
    claims  grove: {role: coordinator}

d2  subject usr_ada   holder bearer (Codex cell B)  parent d1
    limits  stores [lab-cw]   max interact  effects write   24 h   budget 200k
    claims  grove: {role: implementation, questions: [T6]}
```

When cell B calls `docs.set lab-cw …`, slop computes:

| Step | Value |
|---|---|
| Ada's sources on `lab-cw` | owner (the owner column) |
| ceiling from d1 | `lab-cw` is in stores; max admin |
| ceiling from d2 | `lab-cw` is in stores; max interact |
| level | min(owner, admin, interact) = **interact** |
| effect check | `docs.set` is write ≤ write: allowed |
| on `kitchen` | not in d2's stores: **none** |

If Ada revokes d1, d2 dies with it (its parent is gone). If the cell tries to mint a delegate, it is refused: d2 has no `CanDelegate`. Grove's actor sees `ctx.visitor.via.kind === 'delegate'` and `ctx.visitor.delegate.claims` = Grove's claims at each link, root first, and enforces "implementation on T6".

### 7.5 The rules

1. **One level function.** `level = min(max(sources of the subject), audience cap, every chain link's MaxLevel, none if a link's Stores excludes the store or a link is dead)`. The audience is the subject's, lowered from admin to member when the chain lacks `Admin`. Issuer liveness for grants is a source rule; chain limits are ceilings.
2. **Derive, never rebuild.** Only `identity` makes a principal from a credential (`Authenticate`, `Resume`). Everything else narrows an existing principal (`Narrow`) or records how it travelled (`Via`, `Through`). Two exceptions live in `identity` and are named for what they are. `As` is the admin-only `--as`, the one derivation that changes the subject. `Hypothetical` is the read-only "what would X get?" that `explain` uses, and it is never used to act.
3. **One verb gate.** `access.Allowed(p, verb, store)` decides effect, admin, guest and level once, returns the decision, and `Run` receives it instead of opening the store again. `slop explain can` calls the same function.
4. **Claims never change slop's decisions.** They are data for the app named in their key.
5. **The subject pays, within the chain's budgets.**

## 8. The API

The sketches below are Go and JavaScript for the proposed packages. Names are proposals; error handling and storage details are left out.

### 8.1 `pkg/access` (pure: no database)

```go
type SubjectKind string // "person", "store", "system", "none"
type Subject struct {
    Kind   SubjectKind
    ID     string        // usr_…, vis_…, store:<id>, system, ""
    Person *sysdb.Person // for persons
}

type CredKind string // "session", "delegate", "store", "system", "none"
type Cred struct {
    Kind      CredKind
    SessionID string // the session row, so a view can be closed when it ends
    Delegate  string // the last delegate's id
}

type HolderKind string // "bearer", "pairing", "store"
type Holder struct{ Kind HolderKind; Ref string }

type Delegate struct {
    ID, Parent, Name, IssuedBy string // ID "" for a transient link
    Subject                    Subject
    Holder                     Holder
    Limits                     Limits
    Claims                     map[string]json.RawMessage // by app id
    Created, Revoked           int64
}

type Principal struct {
    Subject Subject
    Cred    Cred
    Chain   []Delegate // root first
    Door    string
    Steps   []string   // derivations after the door: "eval", "verb", "app:grove"
}

func (p Principal) ID() string                 // Subject.ID, as today
func (p Principal) Limits() Limits             // Meet over the chain; no chain: NoLimits
func (p Principal) IsSession() bool            // Cred.Kind == "session"
func (p Principal) Via(door string) Principal  // a copy with Door set
func (p Principal) Through(step string) Principal // a copy with step appended to Steps
func (p Principal) Narrow(d Delegate) (Principal, error)
//   d.Subject must equal p.Subject and d.Limits must be within p.Limits().
//   Returns p with d appended. Used by Mint (which also needs p.Limits().CanDelegate)
//   and by slop's transient links (bindings, --as), which only ever narrow.

type Decision struct {
    OK       bool
    Code     string   // permission_denied | not_found
    Level    rt.Level
    Audience Audience
    Trace    []string // every source and ceiling, in order
}

// AudienceOf is the subject's audience, lowered from admin to member when
// p.Limits().Admin is false (a narrow delegate of an admin).
func (c *Checker) AudienceOf(ctx context.Context, p Principal) Audience
func (c *Checker) Level(ctx context.Context, p Principal, st sysdb.StoreRow) Decision
func (c *Checker) Allowed(ctx context.Context, p Principal, v VerbSpec,
                          st *sysdb.StoreRow) Decision
```

`VerbSpec` is what `Allowed` needs from a verb: its `Action` and `Effect`. Passing the spec keeps `pkg/access` independent of `pkg/verbs`.

### 8.2 `pkg/identity` (storage and authentication)

`ctx` is left out of the signatures below to keep them short. Every one takes a `context.Context` first.

```go
// The only function that turns a request into a Principal.
func (a *Accounts) Authenticate(r *http.Request, host HostKind) (
        access.Principal, *Session, error)
//   bearer secret -> delegate row + its chain -> Principal{Subject, Cred: delegate, Chain}
//   cookie        -> session row               -> Principal{Subject, Cred: session}
//   nothing       -> Principal{Subject: none}  (never nil)

// Resume rebuilds the principal a view or an event refers to. It fails if that
// credential has ended (signed out, revoked, expired).
func (a *Accounts) Resume(ref CredRef) (access.Principal, error)

// As is actor.call --as: admin only, and the one derivation that changes the subject.
// The result's chain ends in a transient link issued by the admin (D8).
func (a *Accounts) As(admin access.Principal, subject string) (access.Principal, error)

// Delegates
func (a *Accounts) Mint(from access.Principal, d DelegateSpec) (access.Delegate, Secret, error)
func (a *Accounts) Revoke(by access.Principal, id string) error // and every descendant
func (a *Accounts) Delegates(subject string) ([]access.Delegate, error)
func (a *Accounts) StartPairing(from access.Principal, d DelegateSpec) (code, id string,
        err error)
func (a *Accounts) Pair(code string) (Secret, access.Delegate, error) // works once

// Grants and invites
func (a *Accounts) Grant(by access.Principal, store, subject string, l rt.Level) error
//   the grant's issuer is by.ID(); by must hold l on the store (as grant.set checks today)
func (a *Accounts) Invite(by access.Principal, spec InviteSpec) (url, id string, err error)
func (a *Accounts) Redeem(secret string, p access.Principal) (access.Principal, error)

// What would this subject get? For explain only ("what would @member get?").
func (a *Accounts) Hypothetical(subject string) (access.Principal, error)
```

### 8.3 Storage

```sql
-- delegates replaces tokens; personal tokens become root delegates (one migration)
CREATE TABLE delegates (
  id           TEXT PRIMARY KEY,                 -- dlg_…
  parent       TEXT REFERENCES delegates(id) ON DELETE CASCADE,
  subject      TEXT NOT NULL,                    -- usr_…, vis_…, store:<id>
  issued_by    TEXT NOT NULL,
  holder_kind  TEXT NOT NULL CHECK (holder_kind IN ('bearer','pairing','store')),
  holder_ref   TEXT,                             -- secret hash; pairing-code hash; store id
  name         TEXT NOT NULL,
  stores       TEXT,                             -- JSON array; NULL = any
  max_level    TEXT NOT NULL DEFAULT 'owner',
  effects      TEXT NOT NULL DEFAULT 'write' CHECK (effects IN ('read','write','govern')),
  admin        INTEGER NOT NULL DEFAULT 0,
  can_delegate INTEGER NOT NULL DEFAULT 0,
  budget       INTEGER NOT NULL DEFAULT -1,
  spent        INTEGER NOT NULL DEFAULT 0,
  claims       TEXT,                             -- JSON object keyed by app id
  created_at INTEGER NOT NULL, expires_at INTEGER, last_used_at INTEGER, revoked_at INTEGER
);

ALTER TABLE grants ADD COLUMN issuer TEXT;
-- migration: a link grant's issuer is the link's creator (today's deadLink rule);
-- any other grant's issuer is its created_by; the kernel's grants are 'system'.
UPDATE grants SET issuer = COALESCE(
    (SELECT created_by FROM links WHERE links.id = grants.via),
    created_by, 'system');

-- invites replace links: an offer of a grant (and optionally a guest account)
CREATE TABLE invites (
  id TEXT PRIMARY KEY, store TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('view','interact')),
  issuer TEXT NOT NULL, secret_hash TEXT UNIQUE NOT NULL,
  makes_guest INTEGER NOT NULL DEFAULT 1,  -- no session: create a guest
  max_uses    INTEGER,                     -- NULL: unlimited
  agent_quota INTEGER NOT NULL DEFAULT 0,  -- agents each redeemer may pair (9.6)
  budget      INTEGER NOT NULL DEFAULT 0,  -- model tokens the issuer pays for, in total
  created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER
);
```

Sessions stay as they are. A session is the person themselves, not a delegate.

Trust rows (`app_modules`) also stay. What changes is how they are used (section 9.3). Today's rule that a trust row is "current" only while the admin who granted it is still an admin (`pkg/policy/modules.go:25`) is the same issuer-liveness rule that grants get. Whether to store trust as a grant is open (O6).

### 8.4 Verbs

```go
type Verb struct {
    Name   string
    Action authz.Action // the floor: store?, level, admin?
    Effect Effect       // read | write | govern | program
    Stream bool         // the result arrives in parts (today's Effect "stream")
    // Scope and AdminOnly are removed: Effect and Action say the same things once.
    Run func(ctx context.Context, p access.Principal, d access.Decision, a Args) (any, error)
}
```

- **`program`** is the effect of a verb whose work is other verbs: `eval` and `app.verb`. The gate lets it start, because each verb it runs is checked with the same principal. MCP marks it not read-only, and `eval --read-only` checks each step. Today these verbs need two fields for two questions. Scope read lets a read token start a program of reads. Effect write keeps MCP from calling them read-only (SLOP3-027 P0, commit `0f7a5ea`). The `program` effect answers both questions with one field.
- **`actor.call` stays `write`**, as today (its Scope is write), because an action may write as the actor. Letting actions declare their own effect is open (O7).
- `Run` receives the decision, so it does not open the store a second time.
- The three verbs where `AdminOnly` changes the outcome (`app.follow`, `sql.exec`, `sql.query`) get a new action `store.root` with the spec `code.push` already has: admin on the store, and a platform admin.

### 8.5 The actor's view

```ts
interface Visitor {
  id?: string; name: string; audience: string; level: string;
  guest: boolean; subscribed: boolean; llm?: {...};
  via: { door: string; kind: 'session' | 'delegate' | 'store' | 'system' | 'none' };
  delegate: null | {
    id: string; name: string;
    chain: { id: string; name: string }[];   // root first
    claims: object[];                        // this app's claims at each link, root first
    limits: { stores: string[] | null; maxLevel: string; expires: number | null };
  };
}
```

`VisitorOf(p Principal, store)` becomes a projection of the principal. The actor runtime keeps the event's `Principal` (not only the Visitor), so modules and store calls can derive from it.

### 8.6 For apps and people

| Surface | Proposed |
|---|---|
| CLI | `slop delegate new <name> --store lab-cw --level interact --hours 24 [--can-delegate] [--claims grove='{…}']`, `slop delegate ls [--tree]`, `slop delegate rm <id>` (cascades); `slop auth pair <code>`; `slop invite new <store> --level interact --agents 3 --days 7`, `slop invite ls/rm` |
| Page runtime | `claude.use('agents')`: `pair({name, claims, hours})` → `{code, id}` after a consent sheet slop renders; `list()`; `revoke(id)` |
| Actor | `ctx.visitor.delegate`; `use('stores').open(alias).call(action, args, {onBehalf: true})`; `use('delegates').list()` and `.act(id)` for the delegates this store holds |
| Policy | a cell `agents` per audience: may this audience pair agents through this app, how many, how long |
| Management | one slop-rendered page per store, "People and agents": invites, guests, delegates, budgets, revoke |

## 9. Key flows

### 9.1 Authenticating a bearer secret

```go
func (a *Accounts) Authenticate(r *http.Request, host HostKind) (
        access.Principal, *Session, error) {
    nobody := access.Principal{Subject: access.Nobody}
    if sec, ok := bearer(r); ok {
        // A bad bearer is an error, never a fall-back to the cookie
        // (as today, reference/02 §6.3).
        d, err := a.delegateBySecret(sec) // holder bearer, not revoked, not expired
        if err != nil { return nobody, nil, errUnauthenticated }
        chain, err := a.chainOf(d)        // parent links up to the root, every one live
        if err != nil { return nobody, nil, errUnauthenticated }
        subj, err := a.subject(d.Subject) // must exist and not be disabled
        if err != nil { return nobody, nil, errUnauthenticated }
        a.touch(d.ID)
        cred := access.Cred{Kind: access.CredDelegate, Delegate: d.ID}
        return access.Principal{Subject: subj, Cred: cred, Chain: chain}, nil, nil
    }
    if sess, ok := a.sessionFromCookie(r, host); ok { // the host's cookie, host-bound
        subj, err := a.subject(sess.Person)
        if err != nil { return nobody, nil, nil }      // a stale cookie is nobody, as today
        cred := access.Cred{Kind: access.CredSession, SessionID: sess.ID}
        return access.Principal{Subject: subj, Cred: cred}, sess, nil
    }
    return nobody, nil, nil
}
```

Doors then only add the door: `p = p.Via("mcp")`. The five resolvers R1–R5 become this one function plus `newGuest`, and the four "is it a session?" tests become `p.IsSession()`.

### 9.2 Deciding a verb call

```go
func (c *Checker) Allowed(ctx context.Context, p Principal, v VerbSpec,
                          st *sysdb.StoreRow) Decision {
    lim, aud := p.Limits(), c.AudienceOf(ctx, p) // member for an admin's narrow delegate
    spec := authz.Of(v.Action)
    switch {
    case v.Effect != EffectProgram && v.Effect > lim.Effects: // a program's steps are checked
        return deny("this credential may only " + lim.Effects.String())
    case spec.Admin && aud != AudAdmin:
        return deny(v.Name + " is for admins")
    case v.Effect != EffectRead && aud == AudGuest && !spec.Store: // no stores, delegates, ...
        return deny("sign in to " + v.Name)
    case !spec.Store:
        return allow(aud)
    }
    d := c.Level(ctx, p, *st)
    if d.Level < spec.Level {
        return d.denied(v.Name + " needs " + spec.Level.String())
    }
    return d.allowed()
}

func (c *Checker) Level(ctx context.Context, p Principal, st sysdb.StoreRow) Decision {
    aud := c.AudienceOf(ctx, p)
    t := newTrace(aud, p)
    src := c.sources(ctx, p.Subject, aud, st, t) // as today; each grant's issuer must be live
    ceil := audienceCap(aud)                      // none: none; guest: interact; else owner
    for _, d := range p.Chain {
        switch {
        case !d.Live(c.now()):
            ceil = rt.LevelNone
            t.add("delegate %s has ended", d.Name)
        case d.Limits.Stores != nil && !slices.Contains(d.Limits.Stores, st.ID):
            ceil = rt.LevelNone
            t.add("delegate %s is not for %s", d.Name, st.ID)
        default:
            ceil = min(ceil, d.Limits.MaxLevel)
        }
    }
    return t.decision(min(src, ceil))
}
```

`Table.Call` becomes: look up the verb, check the required arguments, call `Allowed`, then `Run(ctx, p, decision, args)`.

Three details differ from today on purpose:

- The guest rule tests the **audience**, not `Kind == guest`. That also covers pending people, whom today only `kindCap` stops (`reference/04` §7 item 10).
- The guest rule refuses only writes **outside a store** (`store.new`, `delegate new`, …). On a store, the audience ceiling (interact) and the store's rules decide. Today guests hold no tokens, so the difference never shows. With invites (9.6), a guest's paired agents must be able to call `actor.call` on the store they were invited to. Guests pair agents only through an invite's quota, never with `delegate new`.
- The admin rule tests the **audience** too. The audience is already lowered for a chain without `Admin`, so one test covers what `Spec.Admin`, `AdminOnly` and `Role()` do today.

### 9.3 A trusted module or platform call from an actor

Today `actAs` and `platformModule` each rebuild the person from an id, and each loses something different (section 4.2). Proposed: an actor event carries the `Principal` it was started with, and both bridges use **that** principal, marked as going through the app. The trust row stays what it is today: a gate that says the app may use the module at all.

```go
// One bridge for use('system'), use('workshop') and use('platform').
func (s *Door) callVerb(a *actor.Actor, module, verb string, args verbs.Args) (any, error) {
    // system/workshop: a current trust row; platform: the op in slop.platform and the cell on.
    // Checked once here, not three or four times as today (reference/06 §8 item 6).
    if !s.Gov.May(ctx, a.App(), module, verb, a.Audience()) {
        return nil, errNotAllowed
    }
    p := a.Principal().Through("app:" + a.App()) // the event's principal, as authenticated
    v := s.Verbs.Spec(verb)
    if p.Subject.Kind == access.SubjectStore && v.Effect != verbs.EffectRead {
        return nil, errors.New("a module write needs a person") // as today, modules.go:195
    }
    if v.Effect == verbs.EffectGovern {
        if err := s.Confirm.Check(p, a.Visitor().View, verb, args); err != nil {
            return nil, err                     // the person confirms in the page, as today
        }
    }
    return s.Verbs.Call(ctx, p, verb, args) // Allowed applies p's limits
}
```

What this fixes:

- A read-only delegate stays read-only through every module, and an admin's narrow delegate stays a member. This closes the escalation in 5.1, because `Allowed` sees the same chain the door saw.
- The token's id and the original door survive, so writes made through a module are traceable in the log (`Steps: ["app:grove"]`, `Cred.Delegate: dlg_…`).
- `write` means the verb's effect, not its scope (`reference/06` §8.7).

With nobody behind the event (an alarm, a reactor, setup), the subject is the store, as today. A trusted app's store then reads with admin audience, which is what `Trusted` does today (`principal.go:30-33`, `check.go:98-101`). Section 8.3 says how that might become a grant (O6).

### 9.4 A store-to-store call

By default a store calls as itself (`Subject: store:S, Cred: store`), as today. With `{onBehalf: true}`, S passes on the event's principal, narrowed by a **transient link** (section 7.3) that the binding defines: held by store S, for store C only, at most the binding's level.

```text
Bea in the page
  -> S.action                                  Principal{Subject: bea, Cred: session}
  -> use('stores').open('crm').call('add', args, {onBehalf: true})
       link = {holder: store S, stores: [C], max: binding.Level}   (transient, not stored)
  -> C.add                                     Principal{Subject: bea, Cred: session,
                                                         Chain: [link]}
C's ctx.visitor: id bea, via {door: actor, kind: delegate},
                 delegate {chain: [{name: "S via crm"}]}
```

Bea's level on C decides, cut by the binding. C can call a model and Bea pays. C also sees who is really behind the call, which today it cannot (`reference/06` §7, hop 8).

Without `onBehalf`, C sees `store:S`, and `Binding.Level` now caps that too (today `use('stores')` ignores it).

### 9.5 Pairing an agent from a page

```text
page (Ada's view)           slop                                 Ada's agent
-----------------           ----                                 -----------
agents.pair({name: 'CELL-A',
  claims, hours: 24}) ----> consent sheet, drawn by slop:
                            "Grove wants an agent CELL-A:
                             interact on lab-cw, 24 h"
                            Ada approves -> delegate dlg_…
                              (holder: pairing code)
   <---- {code: 'K7QM-2PXD', id: 'dlg_…'}
Ada gives the code to the agent ---------------------------->  slop auth pair K7QM-2PXD
                            Pair: code -> bearer secret,  <----
                            once (pairing -> bearer)      ---->  the CLI stores the secret
```

- The page and the app never see the secret.
- The delegate is a **root** delegate of Ada (a session has no chain). Its `issued_by` records Ada, and its name and claims record the app.
- Its limits are what the app asked for, which the sheet shows, cut by the `agents` policy cell for Ada's audience in this app.
- It ends when it expires or when Ada revokes it. Ending it when Ada signs out would need a flag that this design does not propose.

### 9.6 Redeeming an invite

```text
a friend opens https://apps.example/notes?i=i_…       (no account)
  Redeem(secret):
    invite live?                       else 403 invite_invalid
    makes_guest and no session    ->   CreateGuest + session   (rate-limited as today)
    Grant(issuer: invite.issuer, store, subject: the guest, level, via: invite.id)
      the grant counts while the issuer holds the level and the invite is live
  agent_quota > 0                 ->   the guest may pair that many agents (9.5)
```

Revoking the invite ends its grants: they stop counting at once, as link grants do today. The guest's agents are root delegates *of the guest*, not children of the invite. They do not need a cascade, because a delegate never holds more than its subject: with the grant gone, they hold nothing on that store either.

## 10. Decisions

| # | Context | Options | Decision | Why | Status |
|---|---|---|---|---|---|
| D1 | Agents need narrow permissions | separate accounts per agent; delegates | **delegates** | an agent acts for a person; separate accounts break payment, ownership and revocation | proposed |
| D2 | A credential used inside slop leaks if it is a secret | bearer only; bearer + held inside slop | **bearer, pairing and store holders**; views and modules use the authenticated principal itself | nothing inside slop needs a secret; fewer kinds than one per holder | proposed |
| D3 | Share links already attenuate | keep links special; generalize | **every grant has an issuer and counts only while the issuer holds its level**; links become invites | one liveness rule instead of `deadLink` as a special case; it changes direct grants (7.2), so review the affected grants first | proposed |
| D4 | Scope vs Effect duplication caused a bug | keep both; keep one | **Effect only** (`read`, `write`, `govern`, `program`), plus `Stream` | one answer to "does this write?"; `program` keeps read-only programs possible | proposed |
| D5 | Token formats | server records; offline caveat tokens (macaroons) | **server records** | revocation, audit and cascades need the server anyway | proposed |
| D6 | Views lose the credential | keep `User`; keep a credential reference | **views keep `Cred`** and `Resume` it per call | tokens can open views; signing out ends views | proposed |
| D7 | Store-to-store identity | always the store; always the person | **the store by default, the person with `onBehalf`** | keeps today's behavior and makes the person explicit | open (O1) |
| D8 | `actor.call --as` | special flag; a delegate | **`identity.As`: the person as subject, with a transient link issued by the admin** | `kind: 'delegate'` fails "a person in the page" checks without a special case; the log names the admin | proposed |
| D9 | Backward compatibility | compatibility layer; migrate data | **migrate rows** (tokens → root delegates, links → invites), no compatibility code | the user asked for coherence over compatibility; a data migration is not a layer | proposed |

## 11. Implementation plan

Each phase leaves the tree green and deletes more than it adds where it can. File references are where the work starts.

**Phase 0: fix the platform escalation now (independent).**
- `pkg/doors/actors/platform.go:44-45`: apply the visitor's scopes exactly as `actAs` does (`modules.go:210-212`), or refuse platform ops for token visitors until phase 4.
- Add a host test made from `scripts/02-authz-probes/zz_platform_scope_test.go`: an admin's non-admin token must not `grant.set` through `platform`. Today the probe passes, and its output shows the grant was written.
- Write tests for the two "by reading" findings (5.1): the store-call confused deputy and store visitors' cross-store reads.

**Phase 1: one Authenticate, derived doors.**
- New `identity.Authenticate`; delete R1–R5's duplicates (`web.go:47-71`, `apitoken.go:30-41`, `live.go:77-126`).
- `Principal` becomes a value with `Via`/`Through`; replace the `Via` assignments in the doors (`api.go:41,43,55`, `mcp.go:86`) and the two `inner := *p` copies (`eval.go:46`, `appverbs.go:225`).
- Delete `web.WithPrincipal` (never read) and `access.System` (unused).

**Phase 2: verbs declare Effect and Action only.**
- Remove `Verb.Scope` and `AdminOnly` (`pkg/verbs/verb.go`, `def.go`); add `Stream`.
- `access.Allowed` replaces `callable`; `Run` receives the decision; delete the second store opens (`docs.go:160`, `actors.go:48`, …).
- `explain.can` calls `Allowed` (fixes the disagreement in 5.3).

**Phase 3: delegates replace tokens.**
- Migration: `tokens` → `delegates` as root delegates (scopes → effects/admin).
- `Level` applies chain ceilings; `kindCap`'s token case goes.
- CLI: `slop delegate new/ls/rm` replace `slop token new/ls/rm`, which are removed. Existing secrets keep working, because their hashes move into `delegates`.
- The device login (`slop auth login`) mints a root delegate instead of a token; `/device` stays as it is.

**Phase 4: no more rebuilding.**
- Views store `Cred` and call `Resume` (`pkg/rt/views.go`, `pages/actors.go:22-31`).
- The actor runtime keeps the event's `Principal` (beside the Visitor; continuations copy it as they copy the visitor today, `actor.go:830-834`).
- `actAs` and `platformModule` are replaced by the one bridge in 9.3; `use('stores')` gets `onBehalf` (9.4); the actor's own cross-store `db` reads use the store's principal, not `viewPrincipal` (fixes the second finding in 5.1).
- A lint test: `PersonAs`, `PersonPrincipal` and `access.Principal{` appear only in `pkg/identity` and `pkg/access`.

**Phase 5: grants with issuers; invites.**
- First list the direct grants whose `created_by` no longer holds the level they gave (7.2), and decide with the maintainers what happens to them.
- `grants.issuer`; issuer liveness in `sources`; delete `deadLink`'s special case.
- `links` → `invites`; `Redeem` (9.6).

**Phase 6: the actor's view and money.**
- `Visitor` as a projection with `delegate` (8.5); claims per app; budgets checked along the chain; fix the stale payer comments (`pkg/actor/actor.go:48-50`, `pkg/caps/sample/sample.go:8-11`).
- The kinds in `ctx.visitor.via.kind` change: `token` becomes `delegate` and `anonymous` becomes `none`. Grove reads them where it decides who is calling (`apps/grove/lib/ops.js:60-69`), so update Grove and `pkg/apptypes/actor.d.ts` in the same commit.

**Phase 7: agents for apps.**
- Pairing (9.5), the `agents` page capability and consent sheet, the `agents` policy cell, the "People and agents" page.
- Store-held delegates and `use('delegates')` for actors (7.3).
- Grove replaces its identity registry with claims (SLOP3-027 G1 → P2b).

## 12. Testing

Unit tests prove rules; host tests prove doors; invariants catch regressions nobody thought of.

- **No derivation widens** (property test in `pkg/access`): for random chains and random grants, `Level(p.Narrow(d)) <= Level(p)` and `p.Narrow(d).Limits()` is within `p.Limits()`.
- **Every door agrees**: the same credential through `/api/v1`, `/mcp`, the CLI and an API mount yields the same `Principal` apart from `Door`.
- **Explain matches the dispatcher**: for every verb in the table and a grid of principals, `explain.can`'s answer equals whether `Table.Call` passes the gate.
- **Revocation cascades**: revoking a root delegate refuses every descendant on the next call. Revoking an invite stops its grants, so the guest's delegates hold nothing on that store either.
- **Limits survive every path**: a read-only delegate cannot write through `eval`, `app.verb`, `use('system')`, `use('platform')` or `use('stores')`. An admin's delegate without `Admin` holds no more than a member's anywhere. A guest's agent holds at most interact and cannot create stores or delegates.
- **Lint**: no `PersonAs`/`PersonPrincipal`/`access.Principal{` outside `pkg/identity` and `pkg/access`.
- **Existing tests to keep green** (all in `pkg/host`): `TestShareLinks`, `TestLinkGrantsEndWithCreator`, `TestExpiredLinkGrantsInert`, `TestGuestClaim`, `TestReadTokensReadAtTheirLevel`, `TestAdminPowerNeedsTheAdminScope`, `TestCallChecksTheFloor`, `TestExplainAction`, `TestAlarmPlatformActsAsStore`, `TestTrustEndsWithItsAdmin`, `TestStoresOpenRechecks`, `TestVisitorVia`, `TestGroveLayerOne`. Several assert today's names (`token`, `tok_…`); change the names, not what they assert.

## 13. Open questions

| # | Question | Blocks | Recommendation |
|---|---|---|---|
| O1 | Should store-to-store calls carry the person by default? | phase 4 only | no; `onBehalf` makes it explicit (D7) |
| O2 | Is a guest's browser session a "person in the page" for app checks? | nothing | yes, as today; apps read `ctx.visitor.guest` |
| O3 | Do delegates keep their own budget counters, or only cap the subject's? | phase 6 | their own counters, so one agent cannot spend a person's whole budget |
| O4 | Who pays for a guest's agents? | phase 7 | the invite's issuer, capped by the invite's budget |
| O5 | Should pairing require the page's consent sheet even for coordinators with `CanDelegate`? | phase 7 | no; minting by a delegate is already narrowed by its own limits |
| O6 | With nobody behind the event, a trusted app's store reads with admin audience (today's `Trusted`). Should that become a grant (subject `app:<app>`, every store, level admin, issued by the trusting admin), or stay a rule of its own? | phase 5 | a grant: issuer liveness then replaces the "current trust row" check, and `explain` can show it |
| O7 | Should actor actions declare an effect (`effect: 'read'`), so that a read-only delegate may call them? | nothing | yes, later; until then `actor.call` is `write`, as today |

## 14. Reference: where to read

| Topic | Files |
|---|---|
| The principal today | `pkg/access/principal.go` |
| Levels, audiences, grants, links | `pkg/access/check.go`, `pkg/registry/links.go`, `pkg/registry/stores.go` |
| People, sessions, tokens, devices, guests | `pkg/identity/*.go`, `pkg/sysdb/migrations/001_init.sql` |
| Doors | `pkg/doors/web/web.go`, `pkg/doors/api/api.go`, `pkg/doors/mcp/mcp.go`, `pkg/doors/pages/{live,apitoken,actors,views}.go` |
| Verbs and actions | `pkg/verbs/verb.go`, `pkg/verbs/def.go`, `pkg/authz/actions.go` |
| Actors and visitors | `pkg/actor/actor.go`, `pkg/actor/manager.go`, `pkg/actor/modules.go`, `pkg/apptypes/actor.d.ts` |
| Trusted modules and platform | `pkg/doors/actors/modules.go`, `pkg/doors/actors/platform.go`, `pkg/policy/modules.go` |
| Policy and budgets | `pkg/policy/policy.go`, `pkg/llm/llmaccess.go`, `pkg/caps/sample/sample.go` |
| Evidence for this guide | this ticket's `reference/02`, `04`, `06` (and their diaries `03`, `05`, `07`) |

## 15. Glossary

Terms marked *(proposed)* do not exist in the code yet.

| Term | Meaning |
|---|---|
| **action** | What a verb does, with a floor: whether it targets a store, the least level there, whether it needs a platform admin (`pkg/authz/actions.go`). |
| **actor** | An app's server-side JavaScript, run per store; its named actions are called by pages, verbs and other stores. |
| **audience** | A group computed from a principal: none, guest, member, subscriber, admin, store. Used for policy cells, group grants and the guest ceiling. |
| **binding** | An alias from one store to another (`slop bind set S crm C`), used by `use('stores')` and page db paths. |
| **ceiling** | Something that caps a level, whatever the sources give: the audience cap today, and delegates in the proposal. |
| **chain** *(proposed)* | The delegates a principal passed through, root first. A session has none. |
| **claim** *(proposed)* | App-specific data on a delegate, keyed by app id. slop stores it and never decides with it. |
| **credential** | What a request presents: a session cookie, a bearer secret; for alarms and reactors, the store itself. |
| **delegate** *(proposed)* | "This holder may act as this subject, within these limits." Replaces tokens and generalizes them. |
| **door** | A way in: the main host, a live host, `/api/v1`, `/mcp`, the CLI (which uses `/api/v1`). |
| **effect** | What a verb does to the world: read, write, govern (changes governance; apps need the person's confirmation), and *(proposed)* program. |
| **grant** | A row giving a subject a level on a store. A source. |
| **guest** | A person row (`vis_…`) created for an unsigned browser on a live host. |
| **holder** *(proposed)* | Who may use a delegate: whoever has its secret (bearer), whoever has its pairing code (once), or one store's actor. |
| **invite** *(proposed)* | An offer of a grant (and possibly a guest account) behind a secret URL. Replaces share links. |
| **issuer** | Who made a grant or a delegate. In the proposal, a grant counts only while its issuer still holds its level. |
| **level** | What a caller holds on one store: none < view < interact < admin < owner; `self` is held by nobody but the app's actor. |
| **limits** *(proposed)* | A delegate's ceiling: stores, max level, effects, admin, expiry, budget, may delegate. |
| **link (share link)** | Today: a secret URL that grants view or interact when opened; it dies with its creator's level. |
| **policy cell** | An admin's switch per app, capability and audience (`slop policy set grove sample @member on`). |
| **principal** | Who is acting, for one request or event. Today `access.Principal`; in the proposal subject, credential, chain, door. |
| **scope** | Today: a token's `read`, `write` or `admin`. In the proposal, the delegate's effects and admin limits. |
| **session** | A browser's sign-in, bound to one host. In the proposal, the person themselves, with no chain. |
| **source** | Something that gives a level: the owner column, the admin audience, a store on itself, a grant. |
| **subject** | Whose authority a principal carries: a person, a store, the kernel, or nobody. |
| **token** | Today: a bearer secret for a person with scopes (`slp_…`, id `tok_…`). In the proposal, a root delegate with a bearer holder. |
| **transient link** *(proposed)* | A chain link that exists only for one call and is never stored: a store calling on a person's behalf, `--as`. |
| **trust row** | An admin's permission for an app to use a trusted module (`slop app trust <app> system`); current only while that admin is an admin. |
| **verb** | One platform operation in the shared table (`pkg/verbs`), reachable from every door. |
| **view** | A page's server-side session with its own secret. Today it keeps only the viewer's person id. |
| **visitor** | What an actor sees of its caller (`ctx.visitor`), built from the principal by `VisitorOf`. |
