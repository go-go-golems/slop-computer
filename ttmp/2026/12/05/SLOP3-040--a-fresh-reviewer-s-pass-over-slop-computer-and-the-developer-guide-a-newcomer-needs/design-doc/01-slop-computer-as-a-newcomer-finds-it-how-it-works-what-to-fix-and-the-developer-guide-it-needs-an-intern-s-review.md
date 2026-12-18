---
Title: 'slop-computer as a newcomer finds it: how it works, what to fix, and the developer guide it needs (an intern''s review)'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://README.md
      Note: Stale map; draft replacement in section 22
    - Path: repo://doc/design/slop-v3.md
      Note: Stale design doc to freeze as history (section 18)
    - Path: repo://internal/archtest/deps_test.go
      Note: The layering rules (sections 11, 25)
    - Path: repo://pkg/access/check.go
      Note: Checker.Decide, Level, AudienceOf (section 5)
    - Path: repo://pkg/actor/manager.go
      Note: Actor manager, reactors, alarms (section 8, B10-B14)
    - Path: repo://pkg/doors/pages/actors.go
      Note: Actor routes on live mounts (S2)
    - Path: repo://pkg/doors/pages/sandbox.go
      Note: /_s/ on sandbox origins (S1)
    - Path: repo://pkg/doors/pages/views.go
      Note: Views, rpcTable, grantedCaps (section 7)
    - Path: repo://pkg/host/host.go
      Note: Assembly order and Host-header dispatch (sections 2, 17)
    - Path: repo://pkg/identity/device.go
      Note: Device login stores secret_plain (S4)
    - Path: repo://pkg/kernel/apps.go
      Note: Running and activation (section 4)
    - Path: repo://pkg/kernel/kernel.go
      Note: DeleteStore leaves mounts (S3)
    - Path: repo://pkg/store/turn.go
      Note: Store.Do, the turn contract (section 4)
    - Path: repo://pkg/verbs/verb.go
      Note: Table.Call and Error.Status (sections 6, 14 B18)
ExternalSources: []
Summary: Intern-facing explanation of how slop works (Part I), a consolidated review of 145 findings from eight fresh reviewers with a prioritized plan (Part II), and the README and developer guide a newcomer needs (Part III).
LastUpdated: 2026-12-05T22:12:38.419420853-05:00
WhatFor: ""
WhenToUse: ""
---

# slop-computer as a newcomer finds it: how it works, what to fix, and the developer guide it needs

## How to read this document

This document is for someone who has just joined the project. It has three jobs, and it is organized in three parts to match.

- **Part I explains the system.** What slop does for the people who use it, what runs when it does it, and how the pieces fit, with one worked example followed through every layer. Read it first, in order.
- **Part II is a review.** Eight reviewers, each new to the code, read one area of the system in full at revision `d16fc496` (main, after PR #65) and reported what is wrong, what can be deleted, what is more complicated than it needs to be and what misleads a reader. Part II consolidates their findings into one prioritized list and a plan. The project has no backwards-compatibility obligations, so "delete it" is always an option.
- **Part III designs the documentation a newcomer needs:** a README and a developer guide, built mostly from help pages that already exist.

The eight area reviews in this ticket's `reference/` directory carry the detail: each has its own "how it works" chapter, every finding with its evidence (`file:line`, the command that verified it), and the reviewer's diary. This document cites them as **[storage]**, **[access]**, **[actors]**, **[pages]**, **[doors]**, **[cli]**, **[frontend]** and **[docs]**, with the finding number: **[pages 1]** is finding 1 of the pages review. Section 25 lists the files.

Paths are relative to the repository root. To try anything below, build and use the binary as the help pages assume:

```sh
GOWORK=off go build -tags sqlite_fts5 -o ~/.local/bin/slop ./cmd/slop    # cgo and a C compiler: SQLite
slop help slop-overview                                                   # the documentation is in the binary
```

---

# Part I. How slop works

## 1. What slop is for

slop is a server that hosts small web applications for a group of people and for the AI agents working with them. One binary, `slop`, is both the server (`slop serve`) and the command-line client. An application on slop gets, without writing any server code of its own:

- a durable place for its data, with documents, files, SQL tables and a history of every change;
- sign-in, guests, share links and per-person access levels;
- live updates: a change made by one person appears on everyone's page;
- optionally, server-side JavaScript that runs one event at a time;
- optionally, metered access to a language model, with budgets per person;
- a command line, an HTTP API and MCP tools for every operation, so an agent can do anything a person can.

### A worked example: the chat room

The repository ships a chat app (`apps/chat`, documented in `slop help chat`). Following it from installation to a guest's message introduces every part of the system. Later chapters refer back to the step numbers.

1. **An admin installs the app.** `slop store new chat && slop push apps/chat --store chat` creates a **store** named `chat` and uploads the app's files into it. A store is the unit of data in slop: one SQLite file holding documents, files, tables and a log. The uploaded files (`app.json`, `index.html`, `app.js`, `chat.js`, `actor.js`) are frozen as **snapshot** 1 and the **ref** `main` now points at it. Because the tree contains `app.json`, the store `chat` is an **app**.
2. **The admin creates a room.** `slop store new lobby --app chat --type chat` creates a second store, `lobby`, which **runs** the app `chat`. The room's messages will live in `lobby`; its code stays in `chat`. A hundred rooms would be a hundred stores running one app.
3. **The admin puts it on the web.** `slop mount set apps.example.com /lobby lobby` creates a **mount**: requests for `/lobby` on the **live host** `apps.example.com` are served by the store `lobby`.
4. **The admin decides who may use the model.** `slop policy set chat sample @guest on` turns on a **policy cell**: the app `chat` may make model calls for the audience `@guest` (the cell `sample` covers both model capabilities, `sample` and the `agent` the chat bot uses). `slop llm set @guest on --budget 50000` gives every guest 50,000 tokens a month. Both are needed for the bot to answer a guest.
5. **The admin invites people.** `slop invite new lobby --level interact --uses 5 --url https://apps.example.com/lobby` prints a link with a secret (`?k=k_…`). Whoever opens it gets the **level** `interact` on `lobby`.
6. **A guest opens the link.** Their browser has no account, so slop makes them a **guest** (`vis_…`, a cookie) and records a **grant**: `vis_… interact on lobby, via the invitation`. The page they see is the **shell**, a small page of slop's own; it opens a **view** (one open page of one store for one person) and loads the app's `index.html` in a frame on a separate **sandbox origin**, a host name of its own for this store, so the app cannot read slop's cookies.
7. **The page reads and writes data.** The app's JavaScript calls `await claude.use('db')` and subscribes to the `messages` collection. To post, it calls the **actor**'s action `post` with `slop.call('post', {text})`. The actor is the app's `actor.js`, running on the server, one event at a time for this store. It checks that the guest has a name, writes `messages/<id>` with `author: vis_…`, and commits. Every open page of `lobby` receives the new message over its event stream.
8. **The bot answers.** A message mentioning `@llm` makes the actor write a pending reply. The asker's page opens its `agent` session (`claude.use('agent')`), sends the question, and streams the answer into the reply through the actor's `botUpdate` action. The model's tokens are metered against the guest's 50,000.
9. **The guest signs in.** On signing in, the shell offers to keep what the guest did. Keeping it moves the grant to the account and delivers a **claim** to the actor's `claim` reactor, which re-attributes the guest's name and messages (SLOP3-039).

Every term in bold is defined in section 3. Before the definitions, the next section shows what is running on the server while this happens.

## 2. The running system

### One process, four kinds of host

`slop serve` is one Go process. It answers on several host names, and the `Host` header of each request decides which part of the server handles it (`Server.ServeHTTP`, `pkg/host/host.go:214`; the classification is `Config.HostKind`, `pkg/config/config.go:224`).

| Host kind | Example | Serves | Credential it reads |
| --- | --- | --- | --- |
| **main** | `slop.example.com` | sign-in, the back office, the HTTP API `/api/v1/<verb>`, MCP `/mcp`, CLI login | the `slop_session` cookie, or `Authorization: Bearer <delegate secret>` |
| **live** | `apps.example.com` | the shell at every mount path, `/_site/*` (the shell's own API), actor HTTP routes, guests and share links | the per-host `__Host-slop_site` cookie |
| **static** | `site.example.com` | stores' files as a plain website | none: everyone is anonymous |
| **sandbox** | `s<20 hex>.sbx.example.com` | an app's pages, one origin per store and app, and the runtime bridge `/_rt/*` | the view secret (`Bearer slv_…`) only, never cookies |

In development every host is a `*.localhost` name on one port (`slop.localhost:18300`, `apps.localhost:18300`, `site.localhost:18300`, `s….sbx.localhost:18300`), derived by `Config.Defaults` (`pkg/config/config.go:142`). A request for a host the server does not know gets `421 Misdirected Request`.

### The parts and how they connect

```text
 browsers                 CLI, agents, scripts
    │                         │
    ▼                         ▼
 ┌──────────────────────── pkg/host: Host-header dispatch ─────────────────────────┐
 │  live / static / sandbox hosts          main host (one http.ServeMux)            │
 │  pkg/doors/pages                        pkg/doors/{auth,api,mcp,billing,office}  │
 │   shell, views, /_rt/rpc, /_rt/events    sign-in, /api/v1/<verb>, /mcp            │
 └──────┬───────────────────────────────────────┬───────────────────────────────────┘
        │ capability calls                      │ verb calls
        ▼                                       ▼
 pkg/caps/{db,room,sample}          pkg/verbs: the verb table (Table.Call)
        │                                       │ ← pkg/commands: the 96 verbs
        │      ┌────────────────────────────────┤
        ▼      ▼                                ▼
 pkg/actor: one actor per store,       pkg/jseval: eval worker processes
 one turn at a time (goja)             (programs that call verbs)
        │
        ▼
 pkg/kernel: opens stores, creates and deletes them, activates app versions,
 fans every commit out to subscribers (actors, open views, log watchers)
        │                         │                              │
        ▼                         ▼                              ▼
 pkg/store: stores/<id>/store.db  pkg/sysdb: system.db           pkg/blobs: blobs/
 (documents, files, tables, log)  (people, grants, mounts,       (file bytes by
                                   policy, budgets, system log)   SHA-256)
 Decisions on every path: pkg/identity (who is calling) → pkg/access (may they)
```

The arrows are calls. Three points the diagram makes that no page in `slop help` says:

- **Pages and the CLI take different roads to the same stores.** A page calls **capabilities** through its view (`/_rt/rpc` → `pkg/doors/pages` → `pkg/caps/db`); the CLI, the HTTP API, MCP and `eval` call **verbs** (`/api/v1/<verb>` → `pkg/verbs` → `pkg/commands`). Both end in a store **turn** with a **permit** from `pkg/access`.
- **The kernel is the only code that opens a store file.** Everything else asks it (`Kernel.Store`, `Kernel.Open`, `pkg/kernel/kernel.go:108`, `pkg/kernel/open.go:22`).
- **Every commit is broadcast.** When a turn commits, the kernel calls its subscribers on the committing goroutine (`Kernel.publish`): the actor manager (reactors), the page door (live views) and `log.wait`.

The construction order lives in `pkg/host/host.go`: `Open` builds the kernel, the actor manager and the eval pool (`:127`); `New` builds the verb table and the doors (`:162`); `Build` adds OIDC, Stripe and the model backend (`:74`); `Serve` starts the background loops (`:290`): the actor scheduler, the Stripe worker, a one-minute housekeeping tick and a daily guest sweep. [doors 5] finds the order fragile (section 17).

## 3. The vocabulary, with the types behind it

Each word below is used everywhere: in the code, the CLI, errors and the help pages. The third column is where to read the code. Words marked ⚠ are used for more than one thing, or have older names still in use; Part II proposes fixes.

| Word | What it is | Code |
| --- | --- | --- |
| **store** | One SQLite file plus a registry row: documents (JSON at paths like `messages/m1`), files, SQL tables, a commit log, alarms | `store.Store`, `pkg/store/store.go:54`; registry row `sysdb.StoreRow` |
| **app** | A store whose file tree contains `app.json`. Other stores **run** it | `apps.Parse`, `pkg/apps/manifest.go:87` |
| **snapshot**, **ref** | A frozen tree, numbered 1, 2, 3… per store; a ref (`main`, `draft`) names one | `Turn.Snapshot`, `pkg/store/files.go:194`; `_refs` |
| **turn**, **commit**, **rev** | A turn is one write transaction on one store; if it changed anything it becomes a commit with the next **rev** (revision number) and a list of changes | `Store.Do`, `pkg/store/turn.go:73`; `store.Commit` |
| **activation** | Making a store run a new snapshot of its app: the app's SQL migrations, then the actor's `setup` | `Kernel.Running`, `pkg/kernel/apps.go:58` |
| **actor** | The live server-side instance of one store's app (`actor.js` in goja), handling one **event** at a time | `actor.Actor`, `actor.Manager`, `pkg/actor/` |
| **action**, **reactor**, **alarm**, **route** | The actor's entry points: called by a page or the CLI; run after matching commits; run at a time; HTTP requests | `defineActor({actions, on, every, alarms, http})` |
| **mount** | A host plus a path pattern that serves a store | registry `mounts`, `pkg/registry/mounts.go` |
| **view** | One open page of one store for one person: a secret, a frozen access decision and an event stream | `rt.View`, `pkg/rt/views.go:38` |
| **capability** | A named API a page or actor asks for with `use(name)`: `db`, `user`, `room`, `assets`, `files`, `sample`, `agent`… | `grantedCaps`, `pkg/doors/pages/views.go:98`; `pkg/caps/` |
| **policy cell** | Whether one app may use one costly capability for one audience | `policy.Governance.Policy`, `pkg/policy/policy.go:46` |
| **person**, **guest** | Someone signed in (`usr_…`, with a **role**: pending, member, admin, disabled); a visitor without an account (`vis_…`) | `sysdb.Person`; `pkg/identity` |
| **principal** | Whoever acts on a request or turn: the subject, the credential, the delegate chain, the door it came through, the cause | `access.Principal`, `pkg/access/principal.go:354` |
| **delegate** ⚠ | A credential held by a program (the CLI, an agent) that acts as a person within limits. Older code, errors and pages still say **token** and **scope** | `access.Delegate`, `identity.DelegateRow` |
| **level** | Standing on one store: `view` < `interact` < `admin` < `owner` | `rt.Level`, `pkg/rt/rules.go:11` |
| **grant** | A level for a subject (a person, a guest, `store:<id>`, or a group) on one store, live while its issuer still holds it | `sysdb.Grant` |
| **audience** / **group** ⚠ | The class of a caller (guest, member, subscriber, admin, store) and the same five names as grant subjects (`@guest`…); the same set under two types | `access.Audience`, `access.Group`, `pkg/access/check.go:14,31` |
| **effect** ⚠ | What an operation does: read < write < govern, or program; a delegate's limit. The device login still calls these **scopes** | `access.Effect`, `pkg/access/principal.go:187` |
| **permit** | Proof that an access decision ran for one store; a turn needs one | `access.Permit`, `pkg/access/permit.go:29` |
| **verb** ⚠ | One server operation, `group.name` (`docs.set`), served to the CLI, HTTP, MCP and `eval`. Also used for an app's own JavaScript commands, **app verbs** | `verbs.Verb`, `pkg/verbs/verb.go:34`; `pkg/appverbs` |
| **door** ⚠ | A package serving part of the HTTP surface (`pkg/doors/*`), and the label of how a request came in (`via`: `cli`, `mcp`, `page`…) | `pkg/doors/`, `Principal.ViaLabel` |

Three relationships matter more than any single word:

- **A store runs an app; the app is another store.** `lobby`'s `_meta` table says `app = chat` and `app_ref = main`; `chat`'s ref `main` points at snapshot `n`; `lobby` has activated `n` once its `app_version` equals it. Pushing a new snapshot to `chat` makes every store running it activate the new version on its next request.
- **Access is a level on a store, then the app's own rules.** The platform decides a level (from grants, ownership and role, capped by the audience and the credential); the app's `app.json` rules then decide which paths need which level, and an action's `requires` decides which actions do.
- **Everything that changes a store is a commit.** A page's write, an actor's turn, a CLI `docs set`, a push and a claim all become commits in the same log, and all reach the same subscribers.

## 4. Data: stores, turns, the system database and blobs

Everything slop keeps lives in three places under the data directory, and `pkg/kernel` holds them together ([storage], "How it works").

| Path | Package | Holds |
| --- | --- | --- |
| `stores/<id>/store.db` | `pkg/store` | one store: documents, file metadata, snapshots, refs, the app's SQL tables, the commit log, alarms, reactor cursors |
| `system.db` | `pkg/sysdb`, queried by `registry`, `identity`, `policy`, `llm`, `billing` | people, sessions, delegates, the store registry, grants, invitations, mounts, policy cells, model budgets, billing, the system log |
| `blobs/blobs/<ab>/<sha256>` | `pkg/blobs` | file bytes, named by their hash and shared by every store |

### A store's tables

A store file has a handful of tables whose names start with `_` and whatever tables the app's migrations create (DDL in `pkg/store/store.go:20-51`):

- `_docs`: one row per document: path, JSON body, version, the rev that last wrote it. A deleted document is a row with a `NULL` body.
- `_files`: one row per file in one of two zones, `tree` (the app's or site's files) and `assets` (uploads). Bytes are in the blob directory; the row has the hash, size and content type.
- `_snapshots`, `_snapshot_files`, `_refs`: frozen trees and the names that point at them.
- `_log`, `_changes`: one row per commit (rev, time, principal, cause, via, app version, summary) and one row per change in it (kind, key, op, version).
- `_meta`: settings: `app`, `app_ref`, `app_version` (which app version runs), `type`, `claims`, …
- `_migrations`, `_cursors`, `_alarms`, `_alarm_runs`: the actor's bookkeeping. Writes to these never make a commit of their own.

### The turn: the only way to write

Every write to a store, from any caller, is a **turn**: `Store.Do(ctx, permit, fn)` (`pkg/store/turn.go:73`). In outline:

```go
// pkg/store/turn.go, simplified
func (s *Store) Do(ctx context.Context, pm access.Permit, fn func(*Turn) error) (*Commit, error) {
    if !pm.For(s.ID) { return nil, ErrNoPermit }       // permits come only from access.Checker.Decide
    s.mu.Lock()                                          // one turn at a time per store
    tx := BEGIN IMMEDIATE on the one write connection
    t := &Turn{Rev: max(_log.rev) + 1, permit: pm}
    if err := fn(t); err != nil { ROLLBACK; return nil, err }   // fn calls t.SetDoc, t.PutFile, t.Exec, …
    if len(t.changes) == 0 { COMMIT; return nil, nil }          // nothing changed: no commit, no rev
    if !pm.Writes() { ROLLBACK; return nil, ErrReadOnly }
    INSERT INTO _log (rev, principal, cause, via, app, summary); INSERT INTO _changes (one per change)
    COMMIT; s.mu.Unlock()
    s.OnCommit(commit)                                   // the kernel's publish: actors, views, log.wait
    return commit, nil
}
```

Four consequences follow, and each comes up again later:

- **Revs are dense and ordered per store.** A reader that remembers "I have seen up to rev 41" can ask for everything after it. Live views, reactors and `log.wait` all work this way.
- **A turn holds the store's only writer.** A slow turn (an actor handler that computes for seconds) blocks every other write to that store.
- **App SQL is checked statement by statement.** An SQLite authorizer (`Store.authorize`, `pkg/store/sqlpolicy.go:53`) decides each statement by the turn's *caller kind*: the kernel, an actor, a migration or an admin.
- **The change list is what everyone else sees.** Reactors match on it, pages receive it, and the log shows it. A change recorded in a turn that was then partly rolled back is a lie ([actors 2], section 14).

### Apps, snapshots and activation

A store runs an app through three `_meta` keys: `app` (the app store's id), `app_ref` (the ref it follows, usually `main`) and `app_version` (the snapshot it has activated). `Kernel.Running(id)` (`pkg/kernel/apps.go:58-130`) compares the ref's current snapshot with `app_version`, and when they differ it **activates** in one turn: it runs the app's `sql/*.sql` migrations in name order (each recorded with its checksum), then the actor's `setup` and `smoke`, then sets `app_version`. A failure rolls the turn back, is remembered in memory, and the store keeps its previous version. Activation is lazy: the next request that needs the store triggers it.

```mermaid
sequenceDiagram
  participant CLI as slop push apps/chat --store chat
  participant V as files.push verb
  participant S as store chat
  participant K as kernel
  participant L as store lobby
  CLI->>V: manifest [{path, sha256}]
  V-->>CLI: missing_blobs; CLI uploads them (files.blobs), retries
  V->>S: one turn: tree := manifest; Snapshot → ref main = n
  Note over L: lobby runs chat@main, app_version = n-1
  L->>K: next request: Running(lobby)
  K->>L: activation turn: migrations, setup, app_version = n
```

### The system database

`system.db` is one SQLite file opened once (`sysdb.Open`, `pkg/sysdb/sysdb.go:56`), migrated by 20 embedded migrations. Five domain packages each embed the same handle and own some tables: `registry` (stores, grants, invitations, bindings, mounts, previews, schedules), `identity` (people, sessions, delegates, device codes, handoffs), `policy` (policy cells, app secrets), `llm` (model access, ledger), `billing` (comps, Stripe). Writes that change access go through `DB.Tx`, which bumps an in-memory **epoch** after commit; open views compare it to decide whether to re-check access (section 7). [storage C1] notes that about 25 writes bypass `Tx` and that the rule "decision-relevant writes use `Tx`" is written nowhere.

## 5. Who may do what

Every request and every actor turn answers two questions: who is acting, and may they do this. [access] traces the full pipeline; here is its shape.

```text
 request credential                                      the answer
 (cookie, Bearer slp_…, view secret, device/pair code)
        │ pkg/identity: Authenticate, Resume(ref), Mint, Pair
        ▼
 access.Principal {subject usr_/vis_/store:/system, credential, delegate chain, door, cause}
        │ pkg/access: Checker
        ├─ AudienceOf(p) ......... guest | member | subscriber | admin | store   (role, chain, billing)
        ├─ Level(p, store) ........ max(owner, admin role, grants) then min(audience ceiling, each delegate)
        ├─ gate (verbs) ........... the verb's effect within the chain's limits; admin-only verbs; sign-in
        └─ Decide(p, Op) ......... all of the above for one store  ──▶  Permit
        │
        ▼ the app's own rules, outside pkg/access
 app.json db rules per path (pkg/rt/rules.go) · an action's `requires` (pkg/actor) ·
 policy cell app × capability × audience (pkg/policy) · LLM access and budget (pkg/llm)
        │
        ▼
 store.Do(permit, …)
```

Points a newcomer needs, each from [access] unless noted:

- **Principals are never built by hand.** Three **minters** make root principals (credentials, apps, kernel), created once by `pkg/host` (`host.Open`); `internal/archtest/roots_test.go` enforces that only the host calls `access.NewMinters`. Everything else derives: `Narrow` (a delegate), `Via` and `Through` (labels, never authority).
- **A delegate is a ceiling.** A CLI login, an agent's pairing and an admin's `--as` all produce a chain of delegates; the effective limits are the field-by-field minimum of the chain (`Limits.Meet`, `pkg/access/principal.go:236`).
- **Grants are live only while their issuer holds the level.** A grant made by an admin who later loses admin stops counting (`deadGrant`, `pkg/access/check.go:318`).
- **Verbs and pages decide at different times.** A verb decides on every call (`Table.Call`, `pkg/verbs/verb.go:259`). A page's view decides once when it opens and caches the level, audience, policy cells and path space; it re-decides when `system.db`'s epoch moved and once a minute (section 7).
- **The level is only the first half.** The app's `app.json` decides per path which level reads and writes (`{ "path": "messages", "read": "view", "write": "self" }`; `self` means only the actor writes), and each action's `requires` decides who may call it. `slop explain can <store> --subject <who> --path <p>` prints the whole decision as a trace and is the first tool to reach for ([access], "What a newcomer needs").
- **A model call needs four yeses** from four places: the app declares `sample` or `agent`; the policy cell is on for the caller's audience; the payer has LLM access; budget is left (`llm.Ledger.Reserve`, `pkg/llm/ledger.go:141`). Who pays: the viewer for a page, the visitor (or the store) for an actor.

## 6. The verb table and its doors

A **verb** is one server operation, defined once and served everywhere. [cli] traces it in full.

```go
// pkg/commands/docs.go (shape): one definition
verbs.Def[DocsSetIn, DocsSetOut]{
    Name: "docs.set", Doc: "Write documents…",
    Action: authz.DocWrite,          // the floor: which level on the store, admin role or not
    Effect: access.EffectWrite,      // what it does; capped by the credential's limits
    Run: func(req verbs.Req, in DocsSetIn) (DocsSetOut, error) { … req.Permit … },
}.Verb()   // reflects In/Out into JSON Schemas, CLI arguments and flags, an MCP tool
```

The `In` struct's tags are the whole interface: `json:"store"` names the argument, `slop:"pos=1"` makes it the first positional argument on the CLI, `jsonschema_description:"…"` documents it for the CLI, `slop verbs tools` and MCP at once. `commands.Install` (`pkg/commands/commands.go:60`) puts the 96 verbs into a `verbs.Table`. Five ways in reach the same `Table.Call`:

| Way in | Code | Notes |
| --- | --- | --- |
| CLI `slop docs set notes t1 --data '{…}'` | `cmd/slop/cmds/root.go:303` makes one cobra command per verb; `client.Call` posts it | the CLI compiles the verb list in; a CLI older than the server lacks new verbs (`slop verb <name> --json` reaches them) |
| HTTP `POST /api/v1/docs.set` | `pkg/doors/api/api.go:47` | JSON in, `{"result"}` or `{"error":{code,message,extra}}` out; SSE for streaming verbs |
| MCP `tools/call docs_set` | `pkg/doors/mcp/mcp.go` | delegate bearer only; tools are verbs with `.` → `_`, plus apps' own verbs |
| `slop eval` programs | `pkg/commands/eval.go:31`, `pkg/jseval` | JavaScript in a separate worker process; each `slop.docs.set({…})` comes back to `Table.Call` as the caller |
| actor modules, `app.verb` | `pkg/doors/actors`, `pkg/commands/appverbs.go` | server-side callers |

`Table.Call` runs the **gate** (the verb's effect within the credential's limits, admin role, signed in), then, for a verb on a store, `Access.Decide` on that store, then `Run` with the permit. Errors are `verbs.Error{Code, Message, Trace, Extra}`, and `Error.Status()` maps codes to HTTP statuses ([cli 2]: several codes fall through to 500).

## 7. Pages: the shell, views and the runtime bridge

An app's pages never talk to slop's main API. They talk to their **view** through the **runtime** that slop injects into every page, `window.claude`. [pages] and [frontend] cover the two sides of this protocol; neither side is written down anywhere except in `views.go`, `shell.js` and `transport.ts`, which is one of the gaps Part III fills.

### Frames and origins

```text
 live host apps.example.com                      sandbox origin s<hex>.sbx.example.com
 ┌──────────────────────────────┐                ┌───────────────────────────────────────┐
 │ shell page (live.go:687)     │  postMessage   │ app page /v/<snapshot>/index.html     │
 │ shell.js                     │◄──────────────►│ <script id=slop-boot> {mode:"app", …} │
 │  GET /_site/me               │   {slop:1, …}  │ claude.js (window.claude)             │
 │  POST /_site/views → secret  │                │  GET  /_rt/events  (SSE, Bearer slv_) │
 │  /_site/confirm, /claim, …   │                │  POST /_rt/rpc     (JSON, Bearer slv_)│
 │  (site cookie, same origin)  │                │  /_rt/sample, /_rt/agent, /_rt/assets │
 └──────────────────────────────┘                └───────────────────────────────────────┘
```

1. The browser loads a mount path on the live host and gets the **shell**. The shell asks `/_site/me` who is signed in (making a guest if the store admits one), then `POST /_site/views {path, invite}`. The server decides access (`openView`, `pkg/doors/pages/views.go:159`) and answers `{view, secret, url, origin, level, caps}`.
2. The shell frames the `url` on the store's sandbox origin. The server injects the boot data and `claude.js` into the page's `<head>` (`sandbox.go:212`, `:260`).
3. The page's runtime posts `hello` to the shell; the shell hands it the secret by `postMessage`, never in a URL. From then on the runtime sends the secret as a bearer token and never sends cookies.
4. The runtime opens `/_rt/events` (server-sent events: `hello`, `doc`, `peers`, `room`, `access`, `reload`, `revoked`) and sends calls to `/_rt/rpc` as `{method, args, key}`; the `key` makes a retried write run once (`once.go`).

### Five layers of checks on a page's call

[pages] lists where a page's access is decided; a developer adding a capability needs all five:

1. **At open:** the level on the store, the audience, the policy cells and the path space are decided and frozen on the view (`openView`).
2. **On every call:** the secret is live, the request came to this store's own sandbox origin, the opening credential still resumes (signing out closes the view), and if `system.db`'s epoch moved, access is re-decided (`viewOf`, `views.go:240`; `confirm`, `live.go:620`).
3. **Per method:** the method is in `rpcTable` (`views.go:585`), its capability is in `grantedCaps(v)`, and its `authz` floor passes against the view's level (`viewMay`).
4. **Per path:** `pkg/caps/db` resolves the path (the view's own store, an alias to another store, or a registry document), applies the app's rules, and gets a permit with `Access.Decide`.
5. **Asynchronously:** a follower of the system log re-checks views when grants or policies change, and a one-minute tick re-checks every view (`review.go`).

### Following one write from a page

`await (await claude.use('db')).doc('notes/n1').set({text: 'hi'})`:

1. `db.ts` validates the path and body, shows the write to local subscribers at once (`hasPendingWrites: true`), and sends `db.write {path, op: "set", body}`, or a patch against the last known version when it is at most a quarter of the body.
2. `viewRPC` (`views.go:623`) runs layers 2 and 3, then `rpcDBWrite` → `capsdb.DB.Write` (`pkg/caps/db/db.go:287`) runs layer 4 and one store turn.
3. The commit reaches `Door.publish` (`views.go:526`), which sends it to every view that watches the store. Each view's stream goroutine filters it through the read rules and writes an SSE `doc` event; the page's runtime applies it to its local mirror and calls `onSnapshot` callbacks.

In the chat app, posting goes through the actor instead (`slop.call('post', …)`), because `messages` is `write: "self"`: only the actor writes it, so the author is always the caller and never what the page claims.

## 8. Actors: one store, one event at a time

An **actor** is the server half of an app: its `actor.js`, loaded into a goja JavaScript VM, once per store that runs the app. [actors] is the full account.

```js
// actor.js: the module shape (slop help actors)
const db = use('db');
defineActor({
  setup(ctx) {},                                   // once per new app version
  actions: { post: { requires: 'interact', run(ctx, args) { … } } },   // called by pages, CLI, MCP
  http:    { 'GET /feed': { level: 'public', run(ctx, req) { … } } },  // HTTP routes on mounts
  every:   { digest: { every: '1h', run(ctx) { … } } },                // recurring alarms
  on:      { 'doc:messages/*'(ctx, commit) { … }, claim(ctx, commit) { … } },  // reactors
});
```

### Events, turns and awaits

Everything that reaches an actor is an **event** (an action call, an HTTP request, an alarm, a reactor run, a continuation). Events wait in the store's **inbox** (at most 256, `pkg/actor/inbox.go`); the actor's goroutine takes them one at a time, and each runs as one store **turn** (section 4) under a 5-second limit (`actor.TurnLimit`).

```text
 Manager.Call(store, action, args, principal)            pkg/actor/manager.go:656
   ├─ Get: Kernel.Running (may activate), build the actor if none runs (load actor.js)
   ├─ mayCall (requires vs the visitor's level), checkArgs (the action's args schema)
   └─ send → inbox ──▶ Actor.loop takes it ──▶ turnFor: permit, Store.Do(BEGIN)
                                                   run(ctx, args) under the 5 s limit
        ┌──────────────────────────────────────── returns a value → COMMIT, reply
        └── awaits real I/O (fetch, sample, time.sleep, another store's call)
              → COMMIT what was written so far; the event is parked
              → when the I/O ends, a continuation event runs the code after the await
                in a new turn; the reply goes out when the handler's promise settles
```

The await rule is the one app authors trip over: **writes before an `await` on real I/O are already committed**, and the code after it runs in a new transaction, so it must re-read before writing. `db`, `sql`, `files` and `platform` calls are not I/O; they answer inside the turn.

### Reactors and alarms

- A **reactor** (`on: { 'doc:messages/*'(ctx, commit) }`) runs after commits whose changes match its selector (`doc:<glob>`, `file:<glob>`, `table:<name>`, `ref:<name>`, `snapshot`, `schema`, `claim`, `*`). The cursor of each reactor lives in `_cursors` and moves in the same turn as the handler's writes, so delivery is exactly once. A reactor turn reads up to 5,000 commits and queues another turn if more remain (PR #65).
- An **alarm** runs at a time (`alarm.at`) or on a schedule (`every`). `_alarms` holds them per store; their earliest time is mirrored into `system.db` so the scheduler (`Manager.Start`, a one-second tick) knows which stores to wake.

### Modules

`use(name)` resolves a module in one of four ways ([actors 17] proposes one): a built-in switch (`sql`, `db`, `files`, `alarm`, `time`, `stores`, `fetch`, `secrets`, …), modules the doors provide (`room`, `sample`, `platform`, `agents`), and a catalog (`database`, `express`, `fs`, `path`, `yaml`, `crypto`, `events`, `buffer`, and the trusted `system` and `workshop`); `require(name)` has its own list of eight names. `use('stores').open(alias)` reaches another store through a **binding**, re-deciding access on every call.

### The JavaScript runtimes

slop runs JavaScript in three places, and only the first is an actor:

| Runtime | Package | Where it runs |
| --- | --- | --- |
| Actors: a go-go-goja `engine.Runtime` with its own event loop, one per running store | `pkg/actor/enginehost.go` | in the server process, guarded by the 5 s turn limit only |
| `slop eval` programs: a fresh goja runtime per program | `pkg/jseval` | in a `slop eval-worker` child process with memory and CPU rlimits; verb calls go back to the server over a pipe |
| App verbs: an app's `verbs/*.js` commands | `pkg/appverbs` | in the CLI on the person's machine (`slop on <store> …`), or on the server for `app.verb` and MCP |

A fourth, the "direct" actor host, was removed in SLOP3-021; its config key and interface remain ([actors 14, 15]).

## 9. The CLI around the verb table

Besides one command per verb, `cmd/slop/cmds` adds local commands (`push`, `pull`, `dev`, `call`, `eval`, `import`, `vendor`, `types`), sign-in (`auth login` by device code, `--local` against a development server, pairing), and the configuration of SLOP3-038 ([cli], "Which server, which token"):

```text
server:  --server <remote|URL>  >  $SLOP_SERVER  >  default in config.yaml / .slop.yml / .slop.local.yml  >  "default" in credentials.json
token:   $SLOP_TOKEN  >  credentials.json servers[<normalized URL>]
```

- `~/.config/slop/config.yaml`: remotes (names for servers), the default, aliases. `.slop.yml` and `.slop.local.yml` in each directory from the git root down override it key by key.
- `~/.config/slop/credentials.json`: one login per server URL. It still holds a second "default" that `slop config show` does not show ([cli 8]).
- **App verbs**: an app lists JavaScript files under `slop.verbs` in `app.json`; `slop on <store> <words…>` fetches and caches them and runs them locally in a fresh goja VM whose only module is `require("slop")`, which reaches the store through verbs. An **alias** (`slop pb <board> …`) is a saved `slop on` for one app on one server.

## 10. The frontends and the apps

The repository holds five frontends whose build outputs are committed, so `go build` needs no Node ([frontend], "How it works"):

| Source | Built into (Makefile target) | Used by |
| --- | --- | --- |
| `web/runtime` (TypeScript) | `pkg/doors/pages/assets/claude.js`, `pkg/apptypes/page.d.ts` (`make runtime`) | injected into every app page; `slop types` |
| `pkg/doors/pages/assets/shell.js` | hand-written | the shell on live hosts |
| `web/admin` (React) | `pkg/doors/office/admin/` and `apps/backoffice/` (`make admin`) | the back office at `/` on the main host, and as an app at `/office` |
| `web/bench` | `apps/bench/` (`make bench`) | the bench, an in-browser development tool |
| `web/sandbox` | `apps/grove/sandbox/` (`make sandbox`) | Grove's in-page assistant (QuickJS in a Worker) |

Each output starts with a stamp, a hash of its sources, and `TestBuildOutputsFresh` (`pkg/host/buildstamp_test.go:57`) fails when a source changed without a rebuild. This works well.

`apps/` has 24 directories besides `examples/` (3) and `upstream/` (2): platform tools (`workshop`, `bench`, `backoffice`, `blocks-site`), complete apps with help pages (`chat`, `pinboard`, `grove`), small list pages, and one showcase spread over 15 `catalog*` directories. Nothing says which ship ([frontend 11]). For a newcomer the reading order is `apps/examples/guestbook` (85 lines: a page, an actor action, `db` subscriptions), then `apps/examples/journal` (migrations, a reactor, an alarm, an HTTP route), then `apps/chat` (a complete, tested app with a help page and a tutorial).

## 11. Tests and tooling

- **`make test`** runs `go test` with the tags (about three minutes; `pkg/host` alone 66–145 s depending on load). Most end-to-end tests are in `pkg/host`: 88 files, about 230 tests, all serial, each starting a whole server in-process with `newHarness` (`pkg/host/harness_test.go:44`). Helpers: `tokenFor` (a person and a delegate), `call`/`fail` (verbs), `browser` (a signed-in session), `site`/`openView`/`rpc`/`events` (a page's view), `waitFor` (poll instead of sleep). Every verb result is checked against its output schema (`schema_check_test.go`).
- **Overlay tests** let you try a scenario against the real code without adding a file: write `zz_test.go` outside the tree, map it into the package with `go test -overlay overlay.json`. The reviewers of this ticket verified most findings this way.
- **CI** is one workflow, `.github/workflows/publish-image.yaml`: `make test-ci` (Go tests plus a TypeScript check), then an image. It runs neither the linter (49 standing findings, `sources/golangci-lint.txt`) nor about 180 Node tests of the runtime and the apps ([frontend 13]).
- **The architecture rules are a test:** `internal/archtest/deps_test.go` lists which package layers may import which; it is the only written statement of the layering ([docs], "What I needed").

---

# Part II. The review

## 12. How the review was done

Eight reviewers, each given one area and no history of the project, read their area in full at `d16fc496` and wrote a review in a fixed format: how the area works, findings, what a newcomer needs, open questions ([brief]: `sources/reviewer-brief.md`). Every finding carries a category, a severity, an effort and its evidence. "Verified" means the reviewer ran something: a scratch program against real store files, a throwaway server, or a test added with `go test -overlay`, which compiles a file into a package without writing it into the tree. "Read" means the claim rests on the code alone. Shared evidence: a dead-code report (`sources/deadcode.txt`) and the linter's findings (`sources/golangci-lint.txt`).

The reviews contain 145 findings. This part does not repeat them; it ranks them across areas, groups the ones that share a fix, and says what to do. I checked every high-severity finding about code against the code myself, and ran one that a reviewer could only read (S3 below). Severities here are mine, across areas; the reviewers rated within theirs.

Three findings were reported independently by two or three reviewers: the device login's stored secret ([access 1], [doors 1]), the consent flow that never runs ([frontend 5], [pages 4]) and the v2 `slop.permissions` list ([frontend 6], [pages 7]).

## 13. Fix first: security

These change what a person can do to someone else's data or session. Each has a small fix; together they are one or two days of work with tests.

| # | Finding | Who can do it | Evidence | Fix |
| --- | --- | --- | --- | --- |
| S1 | `/_s/<store>/…` on a sandbox origin serves any store's HTML as a page on another store's origin | any member who can create a store and push a page | [pages 1], verified (`TestReviewStoreFilesOnSandboxOrigin`); I read the code | serve `/_s/` on sandbox origins only for the origin's own store, or always with `CSP: sandbox` and `attachment` |
| S2 | actor HTTP routes on a live mount without an API policy serve unsandboxed HTML and pass `Set-Cookie`, on the origin that holds the visitor's session | an app's code (admins push code), or an XSS in a route that renders user content | [pages 2], verified (`TestReviewActorHTMLOnLiveHost`) | on live hosts, `CSP: sandbox` on actor HTML and drop `Set-Cookie` and CSP headers from actor responses |
| S3 | deleting a store leaves its mounts (and bindings, and stores running it) pointing at its id; whoever creates a store with that id takes over the mount | any member, after an admin deletes a mounted store | [storage W5]; **verified by me** (`TestReviewDeletedStoreMount`: `/blog/` served the member's page) | `DeleteStore` deletes the store's mounts and bindings in the same transaction, and refuses while stores run it as their app |
| S4 | an approved device login that the CLI never collects keeps the delegate's secret in plain text in `system.db`, collectable after the code expired; rows are never deleted; `POST /auth/device` is unauthenticated and unlimited | anyone with a copy of `system.db` (a backup); anyone can grow the table | [access 1], [doors 1, 2], both verified; I read the code | mint the delegate at poll time, so no secret is stored; refuse polls after expiry; rate-limit and sweep `device_codes` |
| S5 | `slop.read` returns the viewer's private `data/users/<id>/…` documents from another store, which the db paths refuse, and ignores the alias's level | an app that has a read alias to another store | [pages 3], verified (`TestReviewSlopReadPrivate`) | route `slop.read` through `pkg/caps/db`'s path rules |
| S6 | an action's `requires` and argument schema are checked against one version's actor; a queued event can run on the next version's code | a caller whose call is queued while a new version activates | [actors 1], verified (`TestReviewRequiresAcrossVersions`: a viewer ran v2's admin-only action) | re-check `requires` and args in the event's closure, against the actor that runs it |
| S7 | `files.download` and `downloads.save` check extensions and sizes inside the page; the shell saves whatever the page posts, and the help page calls the page-side checks a guarantee | any app's page | [frontend 10], read | move the checks into `shell.js`; reword `capability-files` |
| S8 | server configuration ignores unknown keys and validates little: `trust_proxy_header:` (singular) or `singup:` silently do nothing, and `local: true` (anyone signs in as anyone) has no guard | an operator's typo | [doors 3], verified | strict YAML decoding (`KnownFields(true)`) and a `Config.Validate` that refuses `local: true` with `scheme: https` |
| S9 | `access.Decide` without `Op.Need` hands out a write permit at level `none`, even to an anonymous caller; today every such caller checks access elsewhere | a future caller that forgets `Need` | [access 3], verified | make `Need` required and add an explicit, greppable `PermitRegardless` for the actor turn, the claim and the kernel |

Smaller hardening items, each an hour or less: `?problem=` on the sign-in page renders any text an attacker puts in a link ([doors 9], verified); the client address is the leftmost `X-Forwarded-For` entry, which the client controls behind an appending proxy ([doors 10]); one HMAC key signs both public sandbox labels and secret sign-in state, without domain separation ([pages 12]); `fetch` from actors does not refuse private or loopback addresses, although the design document says it does ([actors 12]); `@guest` model budgets are per guest id, which a visitor renews by clearing cookies, up to 30 new guests an hour per address ([access 9]).

## 14. Fix next: bugs

These produce wrong results or lose data, without crossing a person's boundary. Grouped by area; each line names the review finding with the scenario and the evidence.

**Stores and the kernel** ([storage])
- B1. `log show --limit` above 1,000 returns old commits presented as the newest (W1, verified: head 2,500, `--limit 2000` returned revs 600..501).
- B2. `store export` fails on any app table over 10,000 rows, and builds the whole bundle with every blob in memory (W2, verified). Export is the documented way to move a store between servers.
- B3. A change of content type alone never makes a new snapshot, so re-pushing cannot fix how a file is served (W3, verified; the `.woff2` case of SLOP3-021).
- B4. A store has one working tree shared by all refs: `files put` is thrown away by the next `files commit`, a push to `draft` becomes `main` on the next plain snapshot, and `store export` exports the draft (W4, verified at the store level). The help page's remedy for "a `files put` does not show" is one of the commands that drops it. This one needs a decision (section 20).
- B5. A numeric ref is never checked (`app follow s 999` activates a snapshot that does not exist), and `app_version` is a bare number, so a re-created app store's followers skip its migrations (W6 verified, W7 read).

**Identity, access and model access** ([access])
- B6. OIDC sign-in looks people up by email only; when a person's verified email changes at the provider, sign-in fails with `UNIQUE constraint failed: people.oidc_subject` and they are locked out (2, verified).
- B7. `LLMFor` and `ResetLLMUsage` read the wall clock while the ledger uses the injectable one (16); `llm rm` logs removals that removed nothing (12); `SetPolicy`'s error lists a stale set of capabilities (15).
- B8. Nothing is pruned: expired sessions, device codes and settled model holds stay forever (17).

**Actors** ([actors])
- B9. `sql.transaction` rolls back document writes but keeps their change records: the log, reactors and pages see a change that never happened (2, verified). `database.begin()` already refuses document writes for this reason.
- B10. All reactors of a store run in one turn, so one that throws rolls back every cursor, on every later commit; one bad handler silently stops all of an app's reactions, the `claim` reactor included (3, verified).
- B11. An `async` reactor is accepted; its code after `await` runs outside exactly-once, and a throw there is committed and logged nowhere (4, verified).
- B12. A failed continuation turn does not end its handler: later continuations commit after the caller got the error, the park count goes to −1 and the actor never retires (5, verified).
- B13. `slop eval` results, `fetch().json()`, `sample.json()` and alarm data are wrapped Go maps: `push` on a nested array is silently lost (6, verified).
- B14. `mount.routes` leaks a runtime and a goroutine per call on a broken store (8, verified); the scheduler runs an extra empty turn per alarm and retries a broken store's due alarm every second forever (9, verified); plain `http:` routes' `level` is not validated, so a typo makes a route silently unreachable (21).

**Pages and the runtime** ([pages], [frontend])
- B15. A page's `set` after a `get` on a registry document (`_stores/<id>/_grants/…`) is sent as a patch, which the registry refuses, and the patch path skips the shell's confirmation ([frontend 1], verified with a scripted transport).
- B16. `db.acquire` with `data` answers `unavailable` where `db.write` answers `invalid_argument` ([pages 9], verified); a view can join 17 rooms where the limit is 16 ([pages 10], verified).
- B17. `make conformance`, which the README advertises, fails by construction: it tests the `comments` capability, which slop never grants, and carries v2 files ([frontend 2], read).

**CLI, verbs and the server** ([cli], [doors], [docs])
- B18. `Error.Status` answers HTTP 500 for codes it does not list: `app_error`, `actor_error`, `confirmation_required`, `failed_precondition`, `already_exists` ([cli 2], verified; 36 places produce them). An app's refusal is reported as a server fault, and clients may retry it.
- B19. A global flag before `slop on` or an alias is read as the store: `slop -o json on t1 counter ls` → `no store "-o"` ([cli 1], verified).
- B20. `slop serve --config f --listen X` listens on X but serves the file's hosts and answers 421 on its own port ([doors 4], verified).
- B21. `make run-local` starts a server with no admin, and since a role is set only at a person's first sign-in, a newcomer who signs in first can never push app code there ([docs 3], verified as a member); `make deploy-apps` defaults to the staging server while its header says "the server you are logged in to" ([docs 4], read).
- B22. MCP loses the output schema of every verb whose result is a pointer or a map ([cli 19], verified); `slop verbs tools <unknown>` prints its error twice ([cli 12]).

## 15. Fix when it hurts: performance

None of these is a problem at today's sizes; each becomes one as stores grow. All are measured unless marked.

| # | What | Measured | Fix |
| --- | --- | --- | --- |
| P1 | `Store.Log` runs one query per commit ([storage P1]) | 32 ms for 1,000 commits vs 3.2 ms with one join | one ranged query for the changes, as `sysdb.LogAfter` does |
| P2 | no index on `_docs(rev)`, `_log(principal)`, system `_changes(kind, key)` ([storage P2]) | 35 ms per view catch-up on 20,000 documents | three `CREATE INDEX IF NOT EXISTS` |
| P3 | a document query decodes the whole collection in Go ([storage P3]) | ~1 s for a one-result query over 20,000 documents | translate filters, order and limit to SQL with `json_extract` |
| P4 | the kernel never closes a store it opened ([storage P4]) | 5 file descriptors per store, forever | an LRU of open stores with reopen-on-use handles |
| P5 | one `Decide` reads the directory 9 times and billing standing 7 times ([access 10]) | ~30 SQLite queries per decision | compute the audience once per decision; memoize issuers |
| P6 | every commit to a store whose actor is idle builds the actor, only to look for reactors ([actors 7]) | 5 writes → 5 loads of `actor.js` | record reactor selectors in store meta at activation (as `claims` already is) |
| P7 | every commit and every minute's review scans all open views ([pages 13]) | not measured | index views by target store |
| P8 | `TouchPerson` writes `system.db` on every API and MCP request, `ping` included ([doors 7]) | read | update at most once a minute |

## 16. Delete: legacy and dead code

The project has no backwards-compatibility obligations, so code that exists for an old client, an old data layout or a removed feature can go. A newcomer pays for each of these: they read it, search for its callers, and wonder what it protects. This is the cheapest and safest work in the review. Most items are a deletion plus the line in a help page that mentions it.

**D1. v2 leftovers in the page runtime and `pkg/rt`** ([frontend 3–8], [pages 4, 7])
- the runtime's static "player" mode (`web/runtime/src/static.ts`, the branch in `index.ts:18-22`): no v3 code produces `mode: "static"`;
- the comments client and `room.sendToClaudeSession` (about 90 lines calling methods the server does not have), the shell's `compose` handler, and their types in `page.d.ts`;
- the consent machinery: the runtime's `request`, the shell's consent dialog, `POST /_site/views/<id>/consent` (which stores nothing) and the `permissions.state` RPC. Every capability is reported `granted`, so none of it runs (unless per-viewer consent is planned; section 20);
- `capabilities.slop.permissions` with v2's names (`versions:push`, `routes:write`…): validated, stored, read by nothing, and able to break an app with a typo; with it `Caps.Permission`, `View.Perms` (every view-open answer carries `"permissions": null`), `Out.Change`, `Caps.RuleList`, `Caps.Composer`, `View.Subs`;
- claude.ai stubs no app uses: `use("self")`, `artifact.metadata`, `slop.subscribeUrl`, invented asset quotas;
- `web/runtime/conformance/app/.slop/artifact.json` and `"kind": "page"`.

**D2. The token and scope vocabulary** ([access 5, 6], [cli 8], [doors 11], [docs 5])
- The device login and pairing answer `{token, tokenId, scopes}` "as v2's CLI shares"; `access.ScopeLimits`, `identity.ScopesForRole`, `CheckScopes`, `scopesOf` and `sysdb.Scope*` translate scope words into effects. The verb gate's errors say "this token lacks the write scope" to a delegate that has effects, not scopes.
- `credentials.json` keeps v2's format (`token`, `tokenId`, an unread `Version`), fallbacks for URLs saved before normalization, and a second `default` that `slop config show` does not show.
- Replace all of it with one vocabulary (delegate, effects) and one place for the default server (`config.yaml`).

**D3. Migration and compatibility code** ([cli 7], [storage L1], [access 7], [actors 14, 15], [doors 11])
- `migrateAliases` (the pre-SLOP3-038 `aliases.json`), called six times, with its tests and doc paragraph;
- `addLogCause` on every store open, and 20 system migrations that replay retired tables (`tokens`, `links`, `app_modules`). Squash them into one `001_init.sql` holding today's schema, with a test that a fresh database matches a migrated one;
- branches only migrated rows could reach: `system`-subject trust, empty grant issuers, `holder_kind 'store'`, `delegates.issued_by` (always equal to `subject`);
- the removed "direct" actor runtime: `actors.runtime` (one legal value), `RuntimeEngine`, the one-implementation `vmHost` interface, `turnOwner` and its goroutine-id parser, and comments comparing with it;
- `test`/`--test` (a second spelling of `--llm fake`), `ctx.principal` (an alias of `ctx.visitor`), the undocumented `every.cron`.

**D4. Dead code** (each checked by grep or `deadcode`)
- billing: `NextAccessChange`, `SubscriptionPerson`, `Gateway.SetCancelAtPeriodEnd`, fields kept from the predecessor project; `llm.Ledger.Release`; `access.Checker.Groups`; `Principal.Steps` ([access 8]);
- storage: `Registry.SetStoreApp`, `slop.reads` (parsed, never used), `_meta` keys `schema_version`, `owner`, `epoch`, `_alarms.running`, `_cursors.epoch` ([storage R2], [actors 13]);
- verbs: the untyped-verb path (all 96 verbs are typed), `Args.B`, `Args.Strings` ([cli 11]); `RunMethod`, used by one benchmark ([pages 8]); `host.New`'s "no kernel" branch with its second `NewMinters` call ([doors 6]); `jseval.Serve`; `modFunc.Confirm`; the empty `pkg/doc/examples/` ([docs 18]);
- duplicated commands: `slop actor call` next to `slop call` ([cli 10]); `confirm.approve` as a CLI command and MCP tool, which always refuses outside a browser session ([cli 9]).

**D5. Unused features that need a yes or no** (section 20)
- the go-go-goja compatibility modules `fs`, `path`, `database`, `storage`, `yaml`, `crypto`, `events`, `buffer`: no app in the repository uses them; about 1,400 lines of code and 560 of tests ([actors 16]);
- blob garbage collection: `Blobs.Collect`, derived files and the `blob_refs` table exist only in tests, so no blob is ever deleted ([storage R1]);
- the back office built twice, at `/` (built in) and as the app at `/office` ([frontend 14]).

## 17. Simplify: structure that makes change hard

These are larger changes. None is urgent; each makes the next feature in its area cheaper. They are listed by area with the one idea behind each.

**Access** ([access 4, 5, 10, 11, 14])
- `pkg/authz` and `pkg/access` copy one table (`access.VerbSpec` repeats `authz.Spec`) to avoid an import cycle that does not exist, and two functions check a floor. Move actions into `access`.
- `Audience` and `Group` are the same five names under two types; the order of levels is defined four times (`rt.Level`, `sysdb.LevelRank`, `registry.LevelRank`, a SQL `CASE`).
- "May this payer spend now" is written three times (pages and `sample.run`, the agent capability, actors). One `Ledger.Admit`.

**Storage** ([storage F1–F3, C1])
- A store's `type`, `app` and `owner` live in the registry row and in `_meta`, written in two transactions and read from either. Keep the registry row.
- `pkg/registry` is four packages: the row store, page-facing registry documents, a mount's HTTP API policy, and actor route patterns. `Kernel` is also a service locator for every domain and holds guest and billing logic.
- `sysdb.DB` embeds `*sql.DB`, so any package can write any table and bypass the epoch.

**Verbs and the CLI** ([cli 13–17])
- Store access is decided twice per verb call: by `Table.Call`, then again by `kernelEnv.open` in 48 places. Let `Table.Call` open the store it decided on and pass it in `Req`.
- `pkg/commands` files do not match verb groups (`app.*` is in three files, `store.show` in `mounts.go`).
- Two output stacks: built-in verbs print YAML through `printOut`, app verbs print Glazed tables, glued by flag rewriting.
- The server and the CLI each have their own copy of the app-verb plumbing (source types, glob matchers, limits, title readers, an `app.json` parser).

**Doors and the host** ([doors 5, 7, 8], [pages 6, 8])
- The host is assembled in an order-dependent sequence: billing and the model backend arrive after the verbs, so the verbs reach them through closures, and four objects get fields set after construction. Resolve configuration-dependent pieces first, then build once.
- `pkg/doors/pages` is 23 files with two god files (`views.go` 1,134 lines, `live.go` 746). It has five seams: the live host's site API, the runtime bridge, page adapters of capabilities, serving bytes, and the actor HTTP gateway, which is an app's API door and has nothing to do with pages.
- The auth door is four doors (sign-in, CLI credentials, confirmations, the agents page) with five copies of the same inline page CSS; API and MCP duplicate their streaming code.

**Actors** ([actors 3, 17–20])
- `manager.go` (1,289 lines) and `actor.go` (1,259) each mix six concerns; the seams are named in [actors 18].
- Four mechanisms resolve a module name, with duplicate caches and two savepoint APIs (the cause of B9).
- Reactors share one turn (the cause of B10); give each reactor key its own turn.
- Activation loads `actor.js` in a throwaway runtime and again on first use.

**Tests and CI** ([frontend 13], [doors 13, 14], lint)
- CI runs neither the linter (49 findings) nor about 180 Node tests (the runtime's transport, its local document mirror, the agent client, three apps). Add both to `make test-ci`.
- The 88 host test files are named after tickets and review rounds (`one_principal_c2_test.go`, `grove_g3a_test.go`), and helpers used by 10–15 files live in feature files. Rename by subject; move shared helpers into the harness.
- The host suite is strictly serial and uses fixed sleeps as assertions in places; nothing obviously prevents `t.Parallel`.

## 18. Names and documentation drift

### Words that mean two things

A newcomer's first difficulty is vocabulary, and several words in slop mean more than one thing. Each costs every reader a little, and each is cheap to fix while the codebase is still young.

| Word | Its meanings today | Proposal |
| --- | --- | --- |
| verb | a platform operation (`docs.set`); an app's JavaScript command (`slop on … `, `app.verbs`, `pkg/appverbs`); `pkg/commands` holds the verbs | "verb" for the platform; "app command" for an app's (`pkg/appcmd`, `app.commands`) ([cli 13]) |
| token, scope | the old name of a delegate; the old name of an effect | delegate, effects everywhere (D2) |
| audience, group | the same five names as two types | one `Group` type ([access 5]) |
| via | a principal's door label in the log; a grant's origin (`direct` or an invitation); `ctx.visitor.via` | keep the label; rename a grant's to `source` ([access 5]) |
| door | a package serving HTTP; the label of how a call came in | define both; move `doors/web` out of `doors` ([doors 12]) |
| `self` | the level nobody holds (only the actor writes), and `{self}` in a path (exactly this viewer) | rename the level (`actor`); the flagship example in `slop help app-manifest` gets it wrong ([frontend 9]) |
| board | the store in app-verb code (`require("slop").board()`), a Pinboard word | `store()` |

Comments make the same problem worse: 135 comments in the CLI area alone cite test rounds ("round g-3 G3-13") or tickets as the reason for code ([cli 22], [storage C2]). A reader cannot look them up; the comment should state what the code guarantees.

### Documentation that contradicts the code

The help pages in `pkg/doc` are the strongest part of the documentation: the docs reviewer followed `tutorial-first-app` end to end on an isolated server, browser steps included, and it worked as printed ([docs], "How it works"). The stale parts are the entry points around them and some details inside them.

| Where | What is wrong | Finding |
| --- | --- | --- |
| `README.md` | names packages `server` and `system`, which do not exist; lists 3 of 24 apps; points at the SLOP3-001 intern guide, which names 16 packages that do not exist | [docs 1] |
| `doc/design/slop-v3.md` | presented as "the v3 design" but is the pre-implementation design, half updated: a package layout never built, unbuilt features (`store.fork`, `actor-host`, log retention, images, `ctx.exclusive`, 250 ms turns), a view protocol that does not match, three lost diagrams | [docs 2], [pages 5], [storage D1], [actors 12] |
| `AGENT.md` / `AGENTS.md` | duplicates; `AGENT.md`'s generic rules contradict the repository (`pkg/errors`, pnpm everywhere, `/static/`) | [docs 12] |
| `slop help app-manifest` | the main example's `notes/{self}` rule with level `self` gives nobody access | [frontend 9], verified |
| `slop help capability-files` | "the page never sees the bytes; executables cannot be saved": enforced only inside the page | [frontend 10] |
| `slop help actors` | "`require(name)` resolves these names": only eight do; `system:` reactors undocumented | [actors 10, 11], verified |
| `slop help store-data` | the remedy for "a `files put` does not show" drops the put | [storage W4] |
| `slop help agent-quickstart` | says every login becomes the default server; only the first does | [docs 6] |
| `slop help app-verbs`, `cli-reference-guide` | describe aliases "learned" on first use (pre-SLOP3-038); the effects table lists `stream` and omits `program` | [cli 3, 5] |
| `slop help server-configuration` | the back office is not at `/admin`; `--pidfile` missing; "tokens" in `system.db` | [doors 16], [storage D1] |
| `slop help llm-access` | budgets "per person": `@guest` budgets are per guest id | [access 9] |
| every verb's `--help` and MCP schema | 128 of 260 arguments have no description | [docs 7] |
| `slop help` (no argument) | lists alarms and aliases but not actors, page-runtime, app-manifest, deploying or the playbook | [docs 10] |
| nowhere | the HTTP API and how to connect an MCP client; the page↔shell↔server wire protocol | [docs 11], [doors 16], [pages], [frontend] |

## 19. The plan

Six phases, each a pull request or a few, each independently useful. The order puts risk reduction first and lets later phases delete less-reviewed code before it is restructured.

| Phase | Scope | Size | Done when |
| --- | --- | --- | --- |
| 1. Security | S1–S9 and the hardening list (section 13) | S each, ~2 days | each finding has a regression test in `pkg/host` (the reviewers' overlay tests are ready to copy), and `slop help` no longer claims a guarantee the code lacks |
| 2. Bugs | B1–B22 (section 14), starting with B9–B12 (actors), B18 (statuses) and B6 (OIDC) | S each, ~1 week | each has a test; B4 waits for its decision |
| 3. Delete | D1–D4 (section 16), D5 after the decisions | M, mostly mechanical | `deadcode` and a grep for `v2`, `token`, `scope`, `migrat` find nothing unexplained; help pages updated in the same PRs |
| 4. CI | golangci-lint, the Node tests and doc checks in `make test-ci` | S | CI fails on a lint finding, a Node test, a broken `slop help` reference, or an undescribed verb argument |
| 5. Documentation | Part III: README, the developer guide, the two new pages, the drift table of section 18, `slop-v3.md` frozen as history | M | a newcomer can follow the README to a running server with an admin and a first app, and the guide's contributor track to their first verb |
| 6. Restructure | section 17 and the performance table (section 15), one area per PR | L | per area: the files split along the named seams with no behaviour change, and the performance numbers re-measured |

Phase 3 is the cheapest large win: it is mostly deletion, the tests stay green, and the system a newcomer reads afterwards is noticeably smaller. Phase 6 should wait for phase 3 in each area, so that nothing is restructured only to be deleted.

## 20. Decisions the owner needs to make

These block parts of the plan; everything else is an implementer's choice.

1. **The working tree** (B4). Keep it as a staging area, or make snapshots the only versioned tree (files put and actor tree writes become one-change commits onto a ref)? No app in the repository depends on today's behaviour.
2. **Per-viewer consent** (D1). Planned (then the consent plumbing needs a server side), or not (then delete it)?
3. **go-go-goja script compatibility** (D5). A goal (then the eight modules need users and docs), or not (then about 2,000 lines go)?
4. **Blob garbage collection** (D5). Implement a mark-and-sweep, or delete the dead code and document that blobs are never deleted?
5. **One back office or two** (D5); and is the Workshop app superseded by the bench ([frontend], open questions)?
6. **`slop-v3.md`.** Freeze it as history with a banner (recommended), or keep it current next to the developer guide?
7. **Where the developer guide lives.** `doc/guide/` for contributors (read on GitHub) plus help pages for app builders (in the binary), or one home (Part III, section 23)?
8. **A reactor that keeps failing** (B10). Skip it after N attempts with a log line and an `app status` warning, or mark it broken?
9. **`fetch` and private addresses.** Should actors' `fetch` refuse private and loopback addresses (the design says it does), or is the origin allowlist enough?
10. **`app.verb` limits.** An app's CLI commands run on the server for any viewer, for up to four minutes, with no per-caller limit, unlike `eval` ([cli], open questions). Intended?

---

# Part III. The documentation a newcomer needs

## 21. What the reviewers had to reconstruct

Each reviewer listed what they needed to understand their area and found in no README or help page. The lists overlap; merged, they are the gaps a developer guide must fill.

1. **A picture of the running system.** Hosts and what each serves, with the credential each reads; doors; the verb table; the kernel; stores, `system.db` and blobs; the actor manager; eval workers. No help page has a system diagram, and the design document's three were lost in an export. (Section 2 of this document is a first version.)
2. **A glossary that maps words to types**, including which words are the same thing (section 3).
3. **The store's mechanics:** the tables, the turn contract (one writer, dense revs, what makes a commit), how a store picks its app version, the two logs, what is cached ([storage]).
4. **The access pipeline as code,** in order, with the function that does each step, and the two decision paths (verbs decide per call, views decide at open and on epoch changes) ([access]).
5. **The wire protocols:** the HTTP API (`/api/v1/<verb>`, auth per credential, errors, streaming), MCP (endpoint, header, tool names, client configuration), and the page↔shell↔server protocol (boot data, the `postMessage` types, `/_site/*`, `/_rt/*`, the events) ([docs 11], [doors], [pages], [frontend]).
6. **The actor's turn model:** events, the inbox, turns, what counts as I/O, parks and continuations, activation, idle retirement ([actors]).
7. **Recipes for changing slop:** add a verb, add a page capability, add an actor module, write a host test ([cli], [pages], [actors], [doors]).
8. **Getting started without traps:** prerequisites (Go 1.26 with cgo and a C compiler, the `sqlite_fts5` tag, `GOWORK=off`), a local server with an admin, `slop` on the PATH, what `make test` costs and which log noise is expected ([docs]).
9. **What is in `apps/`:** which apps ship, which are examples, which are showcases, which three to read first ([frontend 11]).

## 22. A README that works as written

The README should get a newcomer to a running server and point them at one of two reading paths. Everything else belongs in the guide. A proposed text, to be checked against the code when written:

```markdown
# slop

slop hosts small web apps for a group of people and their AI agents. One Go binary is
the server and the CLI. Apps keep their data in stores (SQLite: documents, files, tables,
a log), run pages in the browser on the `window.claude` runtime, and optionally an actor
(JavaScript on the server, one event at a time per store). Every operation is a verb,
served to the CLI, an HTTP API, MCP and `slop eval`.

## Run it locally

Needs Go 1.26 with cgo (SQLite) and a C compiler.

    make build && export PATH=$PWD:$PATH
    slop serve --local --llm fake --admin-email you@example.com --pidfile data/server.pid &
    slop auth login --local you@example.com --server http://slop.localhost:18300
    slop whoami

Then build your first app: `slop help tutorial-first-app`. The documentation is in the
binary: `slop help` lists the main pages, `slop help --all` every page.

## Read next

- Building an app: `slop help slop-overview`, `tutorial-first-app`, `building-apps`,
  `building-an-app-playbook`.
- Changing slop: `doc/guide/` (architecture, life of a request, how to add a verb or a
  capability, the test harness), then `AGENTS.md`.

## The repository

| Path | What it is |
| --- | --- |
| `cmd/slop` | the binary: `serve` and every verb as a command |
| `pkg/` | the server; `doc/guide/02-architecture.md` maps its packages |
| `internal/archtest` | the layering rules, as a test |
| `apps/` | apps pushed as stores; `apps/README.md` says which ship, which are examples |
| `web/` | frontends whose build output is committed (`make runtime admin bench sandbox`) |
| `pkg/doc/` | the `slop help` pages |
| `doc/` | the guide; `doc/design/slop-v3.md` is the original design, kept as history |
| `scripts/`, `deploy/` | deployment |
| `ttmp/` | tickets: working notes, designs and diaries; history, not reference |

## Make targets

`make test` (Go, ~3 min) · `make test-ci` (what CI runs) · `make build` ·
`make runtime|admin|bench|sandbox` (need Node) · `make deploy-apps` (needs SLOP_SERVER).
```

The README's map must be generated from `go list ./...` and `ls apps` when it is written, not copied from this proposal.

## 23. The developer guide

### Where it lives

The help pages in `pkg/doc` are written for people and agents with the binary and no source: app builders. They should stay the reference for that reader, and the guide should link to them rather than repeat them. Contributors read the source on GitHub, so their chapters belong in the repository as `doc/guide/`. The proposal ([docs], "The developer guide"), extended with the other reviewers' lists:

- **Part 0, for everyone,** one short chapter: the idea, the system diagram, the glossary, and running locally. Sections 1–3 of this document are a draft of it.
- **Track A, building an app on slop:** mostly links to existing help pages in a reading order, plus five new pages.
- **Track B, changing slop:** mostly new chapters, written from Part I of this document and the eight reviews' "How it works".

### Track A: building an app

| Chapter | Existing page to reuse | New |
| --- | --- | --- |
| A1. Your first app, end to end | `tutorial-first-app` (after fixing two drifted lines) | — |
| A2. Kinds of app and what runs where | `building-apps` | — |
| A3. The store and its data | `store-data`, `capability-db` | **one conceptual page**: documents, files, snapshots and refs, tables, the log; how a page write, an actor turn and a CLI write all become commits |
| A4. What slop offers | `app-manifest`, `page-runtime`, the capability pages, `actors` "Other modules" | **one table of every capability and module**: name, page or actor, declared where, granted when (level, policy cell, trust), who pays, its page. It replaces four partial lists ([docs 15]) |
| A5. Pages | `page-runtime`, `capability-*` | — |
| A6. Actors | `actors`, `alarms` | **the turn model as a diagram** (section 8 of this document) |
| A7. Access for app builders | `access-control` (725 lines), `recipes` | **a two-page summary** in front of it: levels, grants, rules, `requires`, policy cells, guests and the claim, and `slop explain can` |
| A8. Models | the playbook's step 6, `capability-sample`, `capability-agent`, `llm-access` | — |
| A9. Command-line verbs for your app | `app-verbs`, `using-app-verbs`, `cli-configuration` | — |
| A10. Deploying | `deploying-apps`, `cli-configuration` | — |
| A11. Testing | `building-apps` "Testing", the playbook's step 8 | **testing an app outside this repository**: the Go harness is internal to `pkg/host` |
| A12. Programs and agents | `agent-quickstart`, `cli-reference-guide` | **"Calling slop from programs"**: the HTTP API, MCP setup for Claude Code and Codex, `eval` |
| A13. Worked examples | `tutorial-chat-app`, `chat`, `pinboard`, `grove` | **`apps/README.md`**: every directory, what it demonstrates, whether it ships |

### Track B: changing slop

| Chapter | Sources | Content |
| --- | --- | --- |
| B1. Repository tour | this document §2, `go list ./...` | every top-level directory and package in one line; what is committed build output |
| B2. Build, test, lint | `AGENTS.md`, `Makefile`, [docs], [doors] | tags, `GOWORK=off`, cgo; `make test` vs `make test-ci`; one test; timings; expected log noise; overlay tests |
| B3. Architecture | `internal/archtest/deps_test.go`, package comments, §2 | the layers with today's packages, as a diagram; Host-header dispatch; construction order |
| B4. Life of a request | §6–8, [cli], [pages], [actors] | three traces with `file:line`: a CLI verb, a page's `db` write, an actor action |
| B5. Identity and access internals | §5, [access] | the glossary of types, the pipeline, minters, the two decision paths, the money path |
| B6. Wire protocols | [pages], [frontend] | the page↔shell messages, `/_site/*`, `/_rt/*` and the events, generated from `rpcTable` where possible |
| B7. Recipe: add a verb | [cli], "What a newcomer needs" | below |
| B8. Recipe: add a page capability | [pages], "What a newcomer needs" | below |
| B9. Recipe: add an actor module | [actors] | the catalog, module classes, trust, `actor.d.ts` (after [actors 17] unifies the mechanisms) |
| B10. The test harness | [doors], "What a newcomer needs" | `newHarness`, `tokenFor`, `call`/`fail`, `browser`, `site`/`openView`/`rpc`, `waitFor`, `checkOutputs`, the eval-worker `TestMain`, what the harness does not run (the scheduler, the minute tick) |
| B11. Documentation conventions | `pkg/doc/doc.go` | help-page frontmatter, `IsTopLevel`, the rule "a behaviour change updates its help page", tickets in `ttmp/` |
| B12. Release and deployment | `.github/workflows/publish-image.yaml`, `server-configuration` | the image, the GitOps step, staging, backups |
| B13. History | `slop-v3.md` (frozen), the ticket index | one line per ticket that changed the system's shape |

### Two recipes, as the guide would give them

**Add a verb.** All of this is in the code today; none of it is written down ([cli], "What a newcomer needs").

1. Write `XxxIn` and `XxxOut` structs in `pkg/commands/<group>.go`. Tags: `json:"name"` (no `omitempty` means required), `slop:"pos=N"` for a positional CLI argument, `jsonschema_description:"…"` for its help (CLI, `slop verbs tools` and MCP all show it).
2. Add a `verbs.Def[XxxIn, XxxOut]{Name: "group.name", Doc, Action, Effect, Run}` to the group's function. `Action` (from `pkg/authz/actions.go`) is the floor: the level on the store, or admin. `Effect` is `read`, `write`, `govern` or `program`. A verb on a store names its store argument `store` (or sets `StoreArg`).
3. In `Run`, write with `req.Permit`; return `verbs.Errf(code, …)` with a code `Error.Status` maps (B18).
4. A new group gets a one-line description in `groupShort` (`cmd/slop/cmds/root.go:281`).
5. The CLI command, `POST /api/v1/group.name`, the MCP tool `group_name` and `slop.group.name()` in `eval` follow automatically. Rebuild the CLI: its verb list is compiled in.
6. Test it in `pkg/host` with `h.call(token, "group.name", args)` and `h.fail(…)`; the harness also checks the result against the output schema.

**Add a page capability** ([pages], "What a newcomer needs").

1. Declare it in `rt.ContractCaps` and parse its options in `rt.ParseManifest` (`pkg/rt/manifest.go`).
2. Decide when a view gets it in `grantedCaps` (`pkg/doors/pages/views.go:98`): declared, and for costly ones a level, sign-in and a policy cell (add the cell to `policy.PolicyCaps`).
3. Add its methods to `rpcTable` (`views.go:585`), each with an `authz.Action` floor; put the implementation in `pkg/caps/<name>` if actors will share it.
4. Mirror any limit in `web/runtime/src/limits.ts` (a test compares them with `pkg/rt/limits.go`), write the runtime side in `web/runtime/src`, run `make runtime`.
5. Write its help page (`pkg/doc/topics/2x-capability-<name>.md`) and add it to the capability table (A4).

## 24. Keeping the documentation current

The docs reviewer checked every help page by script: every `slop help <slug>` reference resolves, every `slop <group> <verb>` command a page names exists, every backticked verb name is real. All pass today ([docs], "Keeping it current"). Turning those scripts into tests is nearly free and catches the next rename:

- extend `pkg/doc/doc_test.go` with the reference, command and verb-name checks, and a check that no `<…>` placeholder appears outside code (they render as nothing, [docs 9]);
- a test over `commands.Verbs(nil)` that fails on a verb argument without a description, with an allowlist for self-evident ones;
- one glossary (Part 0 of the guide) and the rule that error messages use its words;
- one home per fact: the local test-server recipe is written out in six pages today, the capability inventory in four, each slightly different ([docs 15]).

---

## 25. References

**This ticket** (`ttmp/2026/12/05/SLOP3-040--…/`):

| Tag | File | Diary |
| --- | --- | --- |
| [storage] | `reference/02-review-stores-the-kernel-the-registry-and-system-databases.md` | `reference/10-diary-storage-reviewer.md` |
| [access] | `reference/03-review-identity-access-policy-billing-model-access-and-capabilities.md` | `reference/11-diary-access-reviewer.md` |
| [actors] | `reference/04-review-actors-and-the-javascript-runtimes.md` | `reference/12-diary-actors-reviewer.md` |
| [pages] | `reference/05-review-the-pages-door-live-hosts-views-the-runtime-bridge-and-pkg-rt.md` | `reference/13-diary-pages-reviewer.md` |
| [doors] | `reference/06-review-the-other-doors-api-auth-mcp-billing-office-web-actor-modules-the-host-and-server-configuration.md` | `reference/14-diary-doors-reviewer.md` |
| [cli] | `reference/07-review-the-cli-verbs-the-client-and-app-verbs.md` | `reference/15-diary-cli-reviewer.md` |
| [frontend] | `reference/08-review-the-page-runtime-admin-and-sandbox-frontends-and-the-apps.md` | `reference/16-diary-frontend-reviewer.md` |
| [docs] | `reference/09-review-documentation-and-the-newcomer-s-first-day.md` | `reference/17-diary-docs-reviewer.md` |

- [brief]: `sources/reviewer-brief.md`; shared evidence: `sources/deadcode.txt`, `sources/deadcode-with-tests.txt`, `sources/golangci-lint.txt`, `sources/revision.txt`.
- The coordinating diary: `reference/01-diary.md`.

**The Go APIs a newcomer calls most** (signatures at `d16fc496`):

| API | Where | Use |
| --- | --- | --- |
| `(*Store).Do(ctx, permit access.Permit, fn func(*Turn) error) (*Commit, error)` | `pkg/store/turn.go:73` | the only way to write a store (section 4) |
| `(*Turn).GetDoc(path) (Doc, error)`, `SetDoc(path, body map[string]any, ifVersion int64) (int64, error)` | `pkg/store/docs.go:51,75` | documents inside a turn; `ifVersion` > 0 is a compare-and-set |
| `(*Turn).PutFile(zone, path string, data []byte, ctype string) (File, error)`, `Snapshot(message, ref string) (int64, error)` | `pkg/store/files.go:77,194` | files and snapshots |
| `(*Turn).Exec(caller, q, args...)`, `Query(caller, q, args...) ([]map[string]any, error)` | `pkg/store/turn.go:219,230` | app SQL, checked by the authorizer per `caller` |
| `(*Kernel).Store(ctx, id)`; `Open(ctx, p, id, need rt.Level, what, hidden) (*store.Store, access.Decision, error)` | `pkg/kernel/kernel.go:108`, `open.go:22` | a store by id, with or without an access decision |
| `(*Kernel).Running(ctx, id) (Running, error)` | `pkg/kernel/apps.go:58` | which app version a store runs; activates a newer one |
| `(*Kernel).CreateStore`, `DeleteStore`, `Subscribe(fn func(*store.Commit)) func()` | `pkg/kernel/kernel.go:174,227,249` | lifecycle and the commit fan-out |
| `(*Checker).Decide(ctx, p Principal, op Op) (Decision, error)` with `Op{Store, Need, Effect, Admin, Name, Hidden}` | `pkg/access/check.go:104`, `permit.go:14` | the access decision; `Decision.Permit` goes to `Store.Do` |
| `verbs.Def[In, Out]{Name, Doc, Action, Effect, StoreArg, Run}.Verb()` | `pkg/verbs/def.go` | define a verb (section 23, "Add a verb") |
| `(*Table).Call(ctx, p access.Principal, name string, a Args) (any, error)` | `pkg/verbs/verb.go:259` | run a verb as a principal: gate, decision, `Run` |
| `(*Manager).Call(ctx, storeID, action string, args any, p access.Principal, vis Visitor, via string) (any, error)` | `pkg/actor/manager.go:656` | call an actor's action |
| `(*Manager).Fire(ctx, id, name string) error` | `pkg/actor/manager.go:1149` | fire an alarm now (tests: the harness runs no scheduler) |
| `(*capsdb.DB).Write(ctx, v *rt.View, in WriteIn) (int64, int64, error)` | `pkg/caps/db/db.go:287` | a page's `db` write: path rules, decision, turn |

**Code to read first**, in order: `pkg/host/host.go` (assembly and dispatch), `pkg/kernel/kernel.go` and `apps.go` (stores and activation), `pkg/store/turn.go` (the turn), `pkg/access/check.go` and `permit.go` (decisions), `pkg/verbs/verb.go` and `def.go` (the table), `pkg/doors/pages/views.go` (views and the runtime bridge), `pkg/actor/manager.go` and `actor.go` (actors), `internal/archtest/deps_test.go` (the layering).

**Help pages that are already good** and should anchor the guide: `slop-overview`, `tutorial-first-app`, `building-apps`, `building-an-app-playbook`, `page-runtime`, `capability-db`, `actors`, `alarms`, `access-control`, `deploying-apps`, `server-configuration`, `cli-reference-guide`.
