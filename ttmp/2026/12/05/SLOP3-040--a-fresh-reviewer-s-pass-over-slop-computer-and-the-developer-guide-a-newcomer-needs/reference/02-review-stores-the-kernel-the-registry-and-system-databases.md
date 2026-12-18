---
Title: 'Review: stores, the kernel, the registry and system databases'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:39:55.549478603-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: stores, the kernel, the registry and system databases

## Scope and method

**Area:** `pkg/store`, `pkg/kernel`, `pkg/sysdb` (with its 20 migrations), `pkg/registry`, `pkg/blobs`, `pkg/ids`, `pkg/apps`, `pkg/apptypes`: 5,591 lines of non-test Go at revision `d16fc496` (main after PR #65).

**Read:** every non-test file of those packages; their tests (`pkg/store/store_test.go`, `pkg/blobs/blobs_test.go`, `pkg/registry/*_test.go`, `pkg/apps/*_test.go`; `pkg/kernel` has none); and the callers needed to follow the flows: `pkg/commands/files.go` (`files.push`, `files.commit`, `files.put`, refs), `pkg/commands/stores.go` (log verbs), `pkg/commands/data.go` (export, import, SQL), `pkg/actor/manager.go` (activation, reactors, alarms), `pkg/doors/pages/site.go` and `views.go` (mount resolution, view catch-up), `pkg/client/folder.go` and `dev.go`. Docs checked against the code: `doc/design/slop-v3.md` §4 and Appendix A, `slop help store-data`, `slop help server-configuration`, `slop help app-manifest`.

**Ran** (nothing in the repository was changed; scratch code in `/tmp/claude-1000/storage-review-apYS/`):
- `GOWORK=off go test -tags sqlite_fts5` over the eight packages: all pass (kernel and ids have no tests).
- Four scratch Go programs (a module with `replace github.com/go-go-golems/slop-computer => <repo>`) that open real stores with `store.Open` and get permits from `pkg/access/accesstest`, one of them building a real `kernel.Kernel` over a fresh `system.db`. Each `wrong` finding below says whether it was verified this way.
- `EXPLAIN QUERY PLAN` with the `sqlite3` CLI on the store and system DDL for the hot queries.
- Greps for every `system.db` table and every `_meta` key, and an exported-symbol reference count. The shared `deadcode` output lists nothing in these packages, but deadcode's RTA treats exported methods of reflected types (goja) as reachable, so its silence is not evidence; the reference count found the dead code reported in R1 and R2.

## How it works

### Purpose and place

Everything slop keeps lives in three places, and these packages are the code for all three:

1. **One SQLite file per store** (`pkg/store`): documents, files (metadata only), snapshots, refs, the app's own SQL tables, a commit log, and the bookkeeping of the store's actor (alarms, reactor cursors, applied migrations).
2. **One `system.db` per server** (`pkg/sysdb` opens and migrates it and writes its log; five domain packages own the queries over it: `registry`, `identity`, `policy`, `llm`, `billing`): who exists, which stores exist, who may do what on them, where they are mounted, and the platform's own log.
3. **One blob directory per server** (`pkg/blobs`): file bytes, named by their SHA-256, shared by every store.

`pkg/kernel` holds them together. It is the only code that opens a store file, it creates and deletes stores (registry row and file together), it fans every commit out to subscribers, and it decides which version of its app a store runs, activating new versions on demand. `pkg/apps` parses `app.json`; `pkg/ids` makes ids and hashes secrets; `pkg/apptypes` only embeds two TypeScript declaration files (it is not storage).

Callers: the verbs in `pkg/commands` (CLI, HTTP API, MCP and `eval` all reach storage through them), the doors (`pkg/doors/pages` for pages and live views, `pkg/doors/api`, …) and the actor manager (`pkg/actor`), which plugs itself into the kernel at construction: `k.Activate`, `k.OnActivated`, `k.OnDeleted`, `k.Subscribe(m.onCommit)` (`pkg/actor/manager.go:103-111`).

```text
            verbs (pkg/commands)   doors (pages, api, mcp)   actor manager
                      \                   |                    /
                       v                  v                   v
   +-------------------------- pkg/kernel ------------------------------+
   | open-store cache  CreateStore/DeleteStore  Subscribe/publish        |
   | Running/Peek/activate (app versions)   Open/Permit (access checks)  |
   +-----|------------------|--------------------------|-----------------+
         v                  v                          v
   pkg/store           pkg/registry, identity,     pkg/blobs
   stores/<id>/store.db  policy, llm, billing      blobs/blobs/<ab>/<sha256>
   (one per store)        |  (domain queries)
                          v
                       pkg/sysdb: system.db (migrations, Tx, _log/_changes)
```

### On disk

The data directory, as the code builds it (not as the design document draws it):

| Path | Opened by | Holds |
| --- | --- | --- |
| `system.db` | `sysdb.Open` (`cmd/slop/cmds/serve.go:81`) | people, sessions, delegates, grants, invites, stores, bindings, mounts, policy, secrets, LLM ledger, billing, previews, schedules, the system log |
| `stores/<id>/store.db` | `kernel.openLocked` (`pkg/kernel/kernel.go:123`) | one store |
| `blobs/blobs/<ab>/<sha256>` | `blobs.Open(<data>/blobs)` then `Blobs.path` adds `blobs/` (`pkg/blobs/blobs.go:45-50`) | file bytes |
| `blobs/derived/…` | `Blobs.PutDerived` (unused in production, see R1) | — |
| `agent/{sessions,turns,timeline}.db` | the agent library behind `pkg/doors/pages/agent` | agent transcripts (outside this area) |

### A store

`store.Store` (`pkg/store/store.go:54`) is one open file with two handles: `rw`, a `*sql.DB` limited to one connection, and `w`, that connection pinned, which carries the SQLite authorizer and three SQL functions (`slop_principal()`, `slop_level()`, `slop_now()`); and `ro`, a pool of read-only connections for reads outside a turn. `Open` (`store.go:74`) creates the tables if missing, adds `_log.cause` to old files (`addLogCause`, `:198`), and seeds `_meta` on first open.

The tables (DDL at `store.go:20-51`):

| Table | One row per | Written by | Read by |
| --- | --- | --- | --- |
| `_meta` | setting | `Open` (seed), `Turn.SetMeta` | kernel (`app`, `app_ref`, `app_version`, `claims`), actor (`type`), `store.meta` verb |
| `_docs` | document (body `NULL` = tombstone) | `Turn.SetDoc/UpdateDoc/DeleteDoc/RestoreDoc` (`docs.go`) | `GetDoc`, `Query`, `DocsSince`, export |
| `_files` | file in zone `tree` or `assets` | `Turn.PutFile/PutBlob/RemoveFile` (`files.go:77-149`) | `Files`, `File`, `Snapshot`, export |
| `_log` | commit | `Turn.writeLog` (`turn.go:153`) | `Log`, `RecentLog`, `Head`, `CommittedBy` |
| `_changes` | change in a commit | `Turn.writeLog` | `Log` (via `changesOf`) |
| `_snapshots`, `_snapshot_files` | frozen tree / file in it | `Turn.Snapshot` (`files.go:194`) | `Snapshots`, `SnapshotFiles`, `SnapshotFile` |
| `_refs` | name → snapshot | `Turn.MoveRef/RemoveRef` | `Ref`, `Refs`, `RefAt` |
| `_migrations` | applied `sql/*.sql` | actor manager activation (`pkg/actor/manager.go:504-525`) | same, `app.status` |
| `_cursors` | reactor cursor | actor manager (`manager.go:628`, `:991`), `pkg/actor/sysreact.go:143` | same |
| `_alarms`, `_alarm_runs` | alarm / its last run | actor `alarm` module and manager | scheduler, `alarm.ls` |
| app tables | whatever `sql/*.sql` creates | actor and admin SQL through the authorizer | same |

`_meta` keys: `id`, `epoch`, `schema_version`, `app_ref` (seeded by `Open`); `type`, `owner`, `app` (set by `CreateStore`); `app_version` (set by activation); `claims` (`"1"` when the app has a claim reactor) and `claim:<guest>` (one per guest claim delivered). `schema_version` and `owner` are never read, and `epoch` is always `1` (R2).

### Turns and commits

Every write is a **turn**: `Store.Do(ctx, permit, fn)` (`pkg/store/turn.go:73`). In order:

1. Refuse a permit not decided for this store (`ErrNoPermit`); permits come only from `access.Checker.Decide`.
2. Take the store's mutex (one turn at a time), `BEGIN IMMEDIATE` on `w`, compute `t.Rev = max(_log.rev) + 1`, and set `s.cur = t` so the authorizer and the `slop_*` functions see the turn.
3. Run `fn(t)`. Each `Turn` method records a `Change` (`kind` doc, file, ref, snapshot, meta, claim). The authorizer adds `table` changes for app tables a statement may write, and `schema` for DDL.
4. After DDL, refuse app tables with foreign keys into kernel tables (`checkAppForeignKeys`, `sqlpolicy.go:170`).
5. If there are changes and the permit does not write, roll back with `ErrReadOnly`. Otherwise insert one `_log` row and one `_changes` row per change, `COMMIT`, unlock, and call `OnCommit(commit)`, which the kernel set to `Kernel.publish` (`kernel.go:131`, `:262`).

A turn without changes commits nothing and gets no rev, so revs are dense. Writes to the bookkeeping tables (`_alarms`, `_alarm_runs`, `_cursors`, `_migrations`) never call `record`, so they never make a commit on their own; the store log is a log of what apps can see, not of every write.

**Who may run which SQL** is decided per statement by the authorizer (`Store.authorize`, `sqlpolicy.go:53`), keyed by the turn's *caller*: `kernel` (everything except writing app tables, so app triggers never run with kernel authority), `actor` (read all, write app tables, savepoints), `actor-read`, `migration` (DDL on app names, FTS5 only), `admin-read`, `admin-write`. ATTACH is off (`SQLITE_LIMIT_ATTACHED 0`) and TEMP objects are denied. App names are those not starting with `_`, `sqlite_` or `slop_`.

### Representative flow: a page writes a document

1. The page door decides the viewer's permit for the store (outside this area) and calls `st.Do(ctx, pm, fn)`.
2. `fn` calls `t.SetDoc(path, body, ifVersion)` → `writeDoc` (`docs.go:140`): validate the path (`rt.ValidDocPath`), encode the body (`rt.EncodeBody`, 256 KiB and depth limits), read the current row on `w`, enforce `ifVersion`, enforce the 25,000-live-document quota once per turn (`addLive`), upsert `_docs` with `version+1` and `rev = t.Rev`, and record `Change{Kind:"doc", Version, Body, Prev}`. `Body` and `Prev` stay in memory so live views can be sent a patch without reading the store again.
3. `doLocked` writes `_log` and `_changes`, commits, and returns the `Commit`.
4. `Kernel.publish` calls every subscriber on the committing goroutine: the actor manager's `onCommit` (which spawns a goroutine and queues the store's reactor if one selects the commit), the page door's view fan-out, and any `log.wait` waiting on that store.

### Snapshots, refs, drafts, and the version a store runs

- The **tree** zone of `_files` is one mutable working tree per store. A **snapshot** (`Turn.Snapshot`, `files.go:194`) freezes it: `_snapshot_files` gets its rows and `tree` is the SHA-256 of `path\tsha256\n` lines. When the target ref already points at a snapshot with the same `tree` hash, nothing is written and that number is returned. Snapshots are numbered 1, 2, 3… per store.
- A **ref** (`_refs`) names a snapshot: `main`, `draft`, `proposal/x1` (`refNameRe`, `files.go:245`). "Draft" is only a ref name: `slop dev` and the workshop module push to `draft` (`pkg/client/dev.go:172`, `pkg/doors/actors/modworkshop.go:37-38`).
- **App code** is a tree with `app.json`. `guardCode` (`files.go:547`) refuses any change to the tree or refs of a store holding app code, and any write of `app.json`, unless the permit has the code right (platform admins).
- **Which version a store runs** is three `_meta` keys: `app` (the app store's id, default the store itself), `app_ref` (the app's ref it follows, default `main`) and `app_version` (the snapshot number it has activated). `Kernel.Running(id)` (`pkg/kernel/apps.go:58-130`) resolves `n = app.Ref(app_ref)`. If `n == app_version` the store is active at `n`. Otherwise it activates: one turn under the kernel's system permit (`via activate`) runs the `Activator` (the actor manager's `activate`: the app's `sql/*.sql` in name order, each recorded with its checksum in `_migrations`; then the actor's `setup`; `manager.go:492-541`) and sets `app_version = n`. A failure rolls the turn back, is remembered in memory per `store@n` (so it is not retried on every request), and the store keeps serving its previous version. `Peek` answers the same question without activating. Activation is lazy: it happens on the next request that needs the store, or eagerly for the stores named in `files.push`/`files.commit`'s `activate` argument.

### Representative flow: `slop push` to activation

```mermaid
sequenceDiagram
  participant CLI as slop push (pkg/client)
  participant V as files.push (pkg/commands/files.go)
  participant S as app store (pkg/store)
  participant K as kernel
  participant A as actor manager
  CLI->>CLI: ReadDir: [{path, sha256, size}] + bytes (no type)
  CLI->>V: files.push {store, files, ref, ifAt, activate}
  V-->>CLI: missing_blobs {missing}
  CLI->>V: files.blobs, then files.push again
  V->>S: Do(permit): refIsAt(ref, ifAt); PutBlob each; RemoveFile the rest; Snapshot(msg, ref) → MoveRef
  S->>K: OnCommit → publish(commit)
  K->>A: onCommit (goroutine): Get(app store) → may activate the app store itself
  V->>K: activate list: statusOf → Running(instance)
  K->>S: instance.Do(system permit): Activator (migrations, setup) + SetMeta(app_version)
  K->>K: system.db log "store X runs app@n" (separate Tx)
```

Step by step: `client.ReadDir` hashes the folder (`pkg/client/folder.go:30`); the verb (`files.go:161`, body `push` at `:416`) requires `ifAt`, opens the store at admin level, and `readManifest` stores inline content as blobs and answers `missing_blobs` for sums the blob directory lacks (`Blobs.Missing`); the client uploads them (`files.blobs`) and retries. In one turn the tree becomes exactly the manifest and is snapshotted onto the ref. Every store whose `app` is this store and whose `app_ref` is this ref activates the new snapshot the next time `Running` is asked about it.

### system.db

`sysdb.Open` (`pkg/sysdb/sysdb.go:56`) opens one `*sql.DB` (WAL, `_txlock=immediate`, foreign keys on) and applies the embedded migrations in name order, each in its own transaction with foreign keys off and `foreign_key_check` before commit (`:76-139`). `DB.Tx` (`:208`) is the write path that matters: after commit it bumps an in-memory `Epoch` (decisions cached by the page door hold while it is unchanged) and calls every `Listen` callback (the actor manager's `system:` reactors, the page door's live registry documents). `sysdb.Log` (`:158`) writes the system log, `_log` plus `_changes` with `before`/`after` strings, inside the caller's transaction.

There is one system database, not several. Five domain types each embed the same `*sysdb.DB`: `registry.Registry` (`pkg/registry/registry_db.go:9`), `identity.Accounts`, `llm.Ledger`, `policy.Governance`, `billing.Book`; `kernel.New` builds them all over the one handle (`pkg/kernel/kernel.go:72-74`). Table ownership is mostly clean: `people`, `sessions`, `device_codes`, `handoffs`, `origins`, `login_flows` → identity; `delegates` → identity (and `llm` for budgets); `stores`, `grants`, `invites`, `bindings`, `mounts`, `mount_log`, `previews`, `schedules` → registry (but `identity.MoveGrants` also writes `grants`); `app_policy`, `secrets` → policy; `llm_*` → llm; `comps`, `stripe_*`, `checkout_attempts` → billing. `blob_refs` belongs to nobody.

### Kernel versus registry

- **The registry** (`registry.Registry`) is rows in `system.db` about stores: their registry row (`id`, `type`, `app`, `owner`, `created_at`, `made_by`), grants, invites, bindings (aliases), mounts and their undo log, inspect previews, and the alarm schedule mirror. Every mutating method writes its system-log entry in the same transaction. The same package also serves those rows to pages as documents (`registry.Docs`: `_stores`, `_stores/<id>/_grants|_bindings|_llm`, `_people`, each read and written by running the verb that owns the row as the viewer, `documents.go`), versioned by the system revision that last changed the row (`LastChange`, `storeVersion`, `registry.go:64-97`) and kept live by `registry.Live`. It also holds a mount's HTTP API policy (`api.go`) and actor route patterns (`routes.go`).
- **The kernel** owns the store files: the cache of open stores (`Kernel.Store`, opened on first use and kept until deletion or shutdown), creation (`CreateStore`: registry row, file, then a `created` turn setting `type`/`owner`/`app` in `_meta`), deletion (`DeleteStore`: registry row, close, forget caches, `OnDeleted`, remove the directory), the commit fan-out, app resolution and activation, and the checked way from a principal to a store (`Kernel.Open`, `Permit`, `systemPermit`, `pkg/kernel/open.go`). It also carries some unrelated duties: guest places, claims and the guest sweep (`guests.go`), the store list a principal sees (`visible.go`), and billing standing (`billing.go`).

### Blobs, ids, apps

- `blobs.Blobs` (`pkg/blobs/blobs.go`): `Put`/`PutReader` stream to a temp file while hashing, then rename into place (an existing blob of the same size is reused); `Stat`/`Missing` back the `missing_blobs` protocol; `Read` re-verifies the hash on every read; `Open` streams for HTTP. Nothing in production deletes a blob (R1).
- `ids` (`pkg/ids/ids.go`): `New` (prefix + hex), `Secret` (prefix + 32 random bytes, base64url), `Slug` (base32, store ids `s-xxxxxxxx`), `UserCode` (device codes), `Hash` (hex SHA-256: secrets are stored only as hashes).
- `apps.Parse` (`pkg/apps/manifest.go:87`) reads `app.json`: the claude.ai capabilities block through `rt.ParseManifest`, and slop's own fields under `slop` (fetch origins, secrets, platform capabilities, trusted Go modules, CLI verbs, import maps); `Manifest.Live()` says whether the app needs a live host.

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| W1 | wrong | medium | S | `log show --limit` above 1,000 returns commits from the wrong end of the log |
| W2 | wrong | medium | S | `store export` fails on any app table over 10,000 rows, and holds every blob in memory |
| W3 | wrong | medium | S | A content-type-only change never reaches a snapshot, so a re-push cannot fix a served type |
| W4 | wrong | medium | M | The working tree is shared by all refs: `files put` is lost on the next commit, draft trees leak into `main` and exports |
| W5 | wrong | medium | S | Deleting a store leaves its mounts (and bindings, followers) pointing at an id anyone can reuse |
| W6 | wrong | low | S | Numeric refs are never checked: `app follow s 999` activates a snapshot that does not exist |
| W7 | wrong | low | S | `app_version` is a bare snapshot number: a re-created app store's followers skip migrations |
| P1 | refactor | medium | S | `Store.Log` runs one query per commit (1,001 for a page of 1,000; 10× slower than one join) |
| P2 | refactor | medium | S | Missing indexes: `_docs(rev)`, `_log(principal)`, system `_changes(kind, key)` |
| P3 | refactor | medium | L | `Store.Query` decodes the whole collection in Go: 1 s for a one-result query over 20,000 documents |
| P4 | refactor | medium | M | The kernel never closes a store it opened: 5 file descriptors each, forever |
| R1 | remove | medium | S | No blob garbage collection exists; its code (`Collect`, derived files) and `blob_refs` are dead |
| R2 | remove | low | S | Dead schema and fields: `_alarms.running`, `_meta.schema_version`/`owner`/`epoch`, `SetStoreApp`, `slop.reads`, … |
| L1 | legacy | low | S | `addLogCause` and 20 system migrations that replay retired tables (tokens, links, app_modules) |
| F1 | refactor | medium | M | A store's `type`, `app` and `owner` live in two places, and code reads both |
| F2 | refactor | medium | M | `pkg/registry` is four packages in one, and table ownership leaks across domains |
| F3 | refactor | low | M | `Kernel` mixes store lifecycle with guests and billing, and is a service locator |
| C1 | confusing | low | S | `system.db` has two write paths; only one bumps the epoch that cached decisions trust |
| C2 | confusing | low | S | Misplaced doc comments and overloaded fields mislead readers |
| D1 | docs | medium | S | The design document's storage chapter describes retention, blob refcounts, images, forks and SQL queries that do not exist |

### W1. `log show --limit` above 1,000 returns the wrong commits

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `Store.Log` replaces any limit outside 1..1000 with 100: `if limit <= 0 || limit > 1000 { limit = 100 }` (`pkg/store/files.go:460-462`). `RecentLog` computes its window from the head and the caller's limit, then calls `Log` with that limit: `from := head - int64(limit)` … `s.Log(ctx, from, limit)` (`:524-535`). The `log.show` verb passes `--limit` through unchecked (`pkg/commands/stores.go:191-196`). Scenario: a store at rev 2,500, `slop log show s --limit 2000` → `from = 500`, `Log` returns revs 501..600, reversed: the commits from 1,900 to 2,000 revisions ago, presented as "the newest". `log show --after 0 --limit 5000` silently returns 100. **Verified** with a scratch program: `RecentLog(2000): head=2500 got 100 commits, first rev 600, last rev 501`.
- **Suggestion:** Validate the limit once, in the verb (invalid_argument above the maximum), and make `Log` clamp to the maximum rather than to 100. Make `RecentLog` its own query (`ORDER BY rev DESC LIMIT ?`) instead of deriving a window from the head.

### W2. `store export` fails on a table over 10,000 rows

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `tableRows` reads each app table with `scanRows(rows, 10000, …)` (`pkg/store/export.go:250-258`), and `scanRows` returns `more than 10000 rows` when it reaches the limit (`pkg/store/turn.go:328-330`). `Export` calls it for every table and own-content FTS table (`export.go:148-157`). The `store.export` verb then reads every referenced blob into memory and base64-encodes it into the one response (`pkg/commands/data.go:56-70`). **Verified:** an app table of 10,001 rows → `Export with 10001 rows: err=more than 10000 rows`. The help page offers export as the way to move a store between servers (`slop help server-configuration`, section "Moving stores between servers").
- **Suggestion:** Read table rows without a cap (page through by rowid if memory matters) and stream the folder format instead of building one bundle; fetch blobs separately, mirroring the upload side's `missing_blobs`/`files.blobs` protocol.

### W3. A content-type-only change never reaches a snapshot

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `PutBlob` treats a new type for the same bytes as a change and records `file put` (`pkg/store/files.go:118-129`). `Snapshot` hashes only `path\tsha256` (`:208-212`) and returns the existing snapshot when the ref already points at that hash (`:214-217`). Pages serve the type stored in the snapshot (`resolveStoreFile` → `SnapshotFile`, `pkg/doors/pages/storebytes.go:80-86`; `Content-Type` from `b.f.Type`, `:124`). The CLI sends no type (`pkg/client/folder.go:53`), so the server's `TypeOf` decides at push time. Scenario: fonts pushed while the server typed `.woff2` as `application/octet-stream` (the SLOP3-021 bug, comment at `files.go:46-49`); after the fix, re-pushing the same folder commits "put file" but leaves `main` at the old snapshot with the old type. **Verified:** `snapshot n1=1 n2=1; commit changes=[{file tree:kit/plex.woff2 put …}]; served (snapshot) type="application/octet-stream"; working tree type="font/woff2"`.
- **Suggestion:** Include the type in the tree hash (`path\tsha256\ttype\n`). Existing snapshots keep their hashes; the next push of an unchanged tree makes one new snapshot, which is harmless.

### W4. The working tree is shared by every ref, and almost nothing uses it correctly

- **Category:** wrong. **Severity:** medium. **Effort:** M.
- **Evidence:** a store has one tree zone in `_files` (`pkg/store/store.go:27-30`), not one per ref. `files.push` replaces it with the manifest whatever the target ref (`pkg/commands/files.go:433-457`); `files.commit` first resets it to the ref's snapshot (`t.ResetTree(at)`, `:629`); the page publish does the same (`pkg/doors/pages/rtassets.go:192`). Only two writers snapshot the tree as it is: the actor's `files.snapshot()` (`Snapshot(msg, "")`, i.e. onto `main`, `pkg/actor/modules.go:561-571`) and `import.folder` (`pkg/commands/data.go:118`); `store.export` exports the working tree, not `main` (`pkg/store/export.go:135-144`). `slop dev` pushes to `draft` (`pkg/client/dev.go:172`), so after a dev session the working tree is the draft. Consequences:
  - `files put <store> readme.txt` on the tree is discarded by the next `files commit` (and replaced by the next `push`). **Verified** by replaying `commit`'s steps after a `PutFile`: `main=2 holds [index.html]; working tree [index.html]`. The help page's troubleshooting row for "A `files put` does not show on the page" recommends exactly `slop push`, or `files commit` (`pkg/doc/topics/04-store-data.md:455`; also `:205-206`), both of which drop the put.
  - After a push to `draft`, a plain snapshot publishes the draft to `main`. **Verified** at the store level: `main -> 4; main's index.html is the draft's: true`. Through an actor this needs `files.snapshot()` in a store whose tree was pushed to another ref (not driven end to end).
  - `store export` of an app store after `slop dev` exports the draft's code, and `import folder` snapshots it onto `main`.
- **Suggestion:** Make snapshots the only versioned tree: drop the `tree` zone from `_files` (keep `assets`), turn `files put/rm` on the tree into a one-change `files.commit` onto a ref, have the actor's tree writes go through a commit, and make export read a ref (default `main`). If the working tree stays, a push or commit to a ref other than `main` must not touch it, and the help page's remedy must change. No example app under `apps/` calls the actor's `files.snapshot()` (grep for `snapshot(` finds only unrelated functions), so little depends on today's behavior.

### W5. A deleted store's id stays wired into mounts, bindings and followers

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `Kernel.DeleteStore` removes the registry row (grants, invites and the store's own bindings go by `ON DELETE CASCADE`), closes the file and removes the directory (`pkg/kernel/kernel.go:227-245`). `mounts.store` has no foreign key (`pkg/sysdb/migrations/001_init.sql`, table `mounts`) and nothing deletes the store's mounts (`grep -rn "DELETE FROM mounts"` finds only `RemoveMount` and `UndoMount`, `pkg/registry/mounts.go:154,177`). Bindings that *target* the deleted store (`bindings.target`) and stores whose `app` names it are not checked either; `store.rm` does no such check (`pkg/commands/stores.go:93-107`), unlike `ref.rm`, which refuses a ref that stores follow. The page door resolves a mount's store by id on every request (`pkg/doors/pages/site.go:48-61`). Store ids are chosen by their creator (`store.new --id`, any member). Scenario: an admin deletes `blog`, which is mounted at `example.com/`, without unmounting; a member creates a new store `blog` and grants `@guest` view; `example.com/` now serves the member's store. **By reading only** (a `pkg/host` harness test would settle it).
- **Suggestion:** In `DeleteStore` (one `system.db` transaction), refuse or cascade: delete the store's mounts and bindings targeting it, and refuse while other stores run it as their app (as `ref.rm` does for followers). Alternatively give `mounts.store` and `bindings.target` real foreign keys.

### W6. Numeric refs are never checked against existing snapshots

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `Store.Ref` returns any number as a snapshot without looking it up (`pkg/store/files.go:402-404`). `app.follow` validates the ref with `as.Ref(ctx, ref)` (`pkg/commands/actors.go:196`), so `slop app follow mine 999` is accepted; `Kernel.running` then finds no `app.json` in snapshot 999 (`manifest` returns nil without an error), activates with no migrations, and the store becomes plain content. `files ls --at 999` lists nothing instead of answering not_found (`files.go:55-62`). **Verified** with a real kernel: `after following 999: n=999 active=true usable=true manifest=false broken="" app_version=999`; and at the store level, `Ref("999") = 999, err=<nil>`, `SnapshotFiles(999) = 0 files`.
- **Suggestion:** Make `Ref` check `_snapshots` for a number and return `ErrNotFound` when it is missing. Decide whether pinning a store to a snapshot number through `app.follow` is a feature (the design says "or a pinned version") and document it if so.

### W7. `app_version` records only a snapshot number

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** activation stores `app_version = n` (`pkg/kernel/apps.go:243`) and `running` treats `app_version == n` as active (`:96-99`). The app's identity and tree are not part of it. `forgetStore` acknowledges that "an app store made again numbers its snapshots from 1" (`:160-164`) and clears the manifest cache, but the followers' `app_version` keeps the old number. Scenario: an admin deletes and re-creates app store `journal` (the bench's "reset dev data" does this for instances) and pushes three times; a follower activated at the old `journal@3` is "active" at the new `journal@3` without its migrations or setup running. **By reading.**
- **Suggestion:** Record what was activated as `app@n#tree` (the snapshot's `tree` hash) and compare all of it; W5's refusal to delete an app that stores run would also close this.

### P1. `Store.Log` is N+1

- **Category:** refactor (performance). **Severity:** medium. **Effort:** S.
- **Evidence:** `Log` reads the commits, then calls `changesOf` once per commit (`pkg/store/files.go:481-489`, `:506-521`). Callers on hot paths: the actor's reactor delivery reads pages of 200 (`pkg/actor/manager.go:935`, `:972`), `log.wait` re-reads after every wake-up (`pkg/commands/stores.go:224`), the actor's `stores` module reads 100 (`pkg/actor/modules.go:817`). **Measured:** `Log(0,1000): 32.3ms per call (1001 queries); one ranged join: 3.2ms`. `sysdb.LogAfter` already does it right: one query for the entries, one ranged query for their changes (`pkg/sysdb/sysdb.go:239-276`).
- **Suggestion:** Read changes with one `WHERE rev > ? AND rev <= ? ORDER BY rev, seq` query, as `LogAfter` does.

### P2. Three hot queries have no index

- **Category:** refactor (performance). **Severity:** medium. **Effort:** S.
- **Evidence:**
  - `DocsSince` filters `_docs` by `rev > ?` and orders by `rev` (`pkg/store/docs.go:237-255`); the only index is `_docs_coll` (`store.go:26`). Plan: `SCAN _docs` plus `USE TEMP B-TREE FOR ORDER BY`. **Measured:** 35 ms per call on 20,000 documents of 2 KB after a one-document commit. Callers: every view catch-up on resume and on every rev gap (`pkg/doors/pages/views.go:445`, `:483`), catch-up of followed stores (`:397`), and `PrivateDocs` for each of a guest's places on the claim page and in the sweep (`pkg/kernel/guests.go:59-78`).
  - `CommittedBy` (`files.go:497-504`): `SELECT 1 FROM _log WHERE principal = ?`, plan `SCAN _log`; a guest that never wrote scans the whole log. `ClaimPlaces` runs it for every store open to `@guest` with a claim reactor (`guests.go:38-50`).
  - System `_changes` has only its `(rev, seq)` key; `LastChange`, `lastChangeUpTo` and `storeVersion` (`pkg/registry/registry.go:64-97`) filter by `kind`/`key`, so SQLite walks back from the head until a match. `_stores` listings run `storeVersion` per reachable store, and `Docs.Doc` builds a whole collection to return one document (`documents.go:146-157`).
- **Suggestion:** Add `CREATE INDEX IF NOT EXISTS _docs_rev ON _docs(rev)` and `_log_principal ON _log(principal)` to the store schema (it runs on every open, so existing stores get them), and a system migration `CREATE INDEX _changes_kind_key ON _changes(kind, key, rev)`.

### P3. Document queries decode the whole collection

- **Category:** refactor (performance). **Severity:** medium. **Effort:** L.
- **Evidence:** `queryDocs` selects every live document of the collection, decodes each body the caller may read, and only then applies filters, order and limit in Go (`q.Apply`, `pkg/store/docs.go:200-234`). Callers: the page `db` capability (`pkg/caps/db/db.go:239`), the actor's `db` queries inside a turn (`pkg/actor/modules.go:427`, holding the store's only writer while it decodes), `docs.query` (`pkg/commands/docs.go:104`). **Measured:** `20,000 docs of ~2 KB; where n == 7 limit 1: 1 result(s) in 965ms` (1.2 s on the first run). The design says the opposite: "Queries are SQL over `_docs` with `json_extract`", with expression indexes (`doc/design/slop-v3.md` §4.3).
- **Suggestion:** Translate filters, order and limit to SQL with `json_extract` and keep the Go `Apply` only as the reference semantics in tests; apply the caller's read rule in SQL where it is a path prefix, and as a post-filter (with a re-query when the limit is not met) only when a rule is per document.

### P4. The kernel never closes a store it opened

- **Category:** refactor (performance). **Severity:** medium. **Effort:** M.
- **Evidence:** `Kernel.Store` adds every opened store to `k.open` (`pkg/kernel/kernel.go:108-134`); entries leave only in `DeleteStore` and `Close` (`:232-235`, `:271-277`). Several paths open many stores in a row: `ClaimPlaces`/`PrivateDocs` (every store open to `@guest`), `following` (every store running an app, `pkg/commands/files.go:767-790`), `storesRunning` (`pkg/commands/mounts.go:476`). **Measured:** `50 open stores (one write, a few reads each): 250 file descriptors, 5.0 per store`. At a 1,024 limit that is about 200 stores; `k.mu` is also held across the registry lookup and the file open, serializing every first open.
- **Suggestion:** Close idle stores (an LRU with a size cap and an idle timeout), with a reference count or a reopen-on-use handle so the actor manager and views never keep a closed `*store.Store` (the problem `OnDeleted` already works around for deletion).

### R1. There is no blob garbage collection; its code and table are dead

- **Category:** remove. **Severity:** medium. **Effort:** S (to remove) or M (to implement).
- **Evidence:** `Blobs.Collect`, `Blobs.Derived`, `Blobs.PutDerived`, `Blobs.CollectDerived` (`pkg/blobs/blobs.go:158-195`, `pkg/blobs/derived.go`) are referenced only from `pkg/blobs/blobs_test.go` (reference count over `pkg` and `cmd`, non-test files: 0). The `blob_refs` table (`001_init.sql`) is referenced by no Go code (grep for `FROM|INTO|UPDATE|JOIN blob_refs`: 0). `PutReader`'s `want` argument is `""` at its only production caller (`pkg/doors/pages/rtassets.go:56`). So deleted stores, removed files and superseded snapshots leave their bytes forever, while the design promises "a blob at zero for 7 days is deleted" (`slop-v3.md` §4.4).
- **Suggestion:** Decide. Either implement a mark-and-sweep `slop admin blobs gc` that walks every store's `_files` and `_snapshot_files` and calls `Collect` with a grace period, or delete `Collect`, the derived-file code, `blob_refs` and the design claim, and say in `slop help server-configuration` that blobs are never deleted.

### R2. Dead schema, meta keys and fields

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence** (each by grep over non-test Go in `pkg` and `cmd`):
  - `_alarms.running` is written as `0` everywhere and never set to 1 (`grep "running = 1\|SET running"`: 0), yet three queries filter on `running = 0` (`pkg/actor/manager.go:1114,1231,1278`) and `alarm.ls` shows it.
  - `_meta.schema_version` is seeded (`store.go:119`) and never read; `_meta.owner` is set by `CreateStore` (`kernel.go:205`) and never read (`Meta("owner")`: 0), and would go stale if ownership ever changed.
  - `_meta.epoch` is always `"1"` (nothing sets it again); it is copied into every `Commit.Epoch` and `_cursors.epoch`, and no code compares it (the cursor queries select only `rev`, `pkg/actor/manager.go:956`, `pkg/actor/sysreact.go:114`). The comment "Epoch changes when the store is restored from a backup" (`store.go:193`) describes a feature that does not exist.
  - `Registry.SetStoreApp` (`pkg/registry/stores.go:141-150`): no caller.
  - `apps.Manifest.Slop.Reads` is parsed and shape-checked (`pkg/apps/manifest.go:143-147`) and read nowhere else; the help page admits "Checked for shape only" (`pkg/doc/topics/11-app-manifest.md:220`).
  - `apps.Modules` (`pkg/apps/manifest.go:84`) hard-codes the names of the trusted Go modules (`system`, `workshop`) that the actor catalog registers at runtime (`Manager.Register`, `pkg/actor/catalog.go:181`), so adding a module means editing both; `Parse` could take the catalog's names instead. (Not dead, but a second list to keep in step.)
- **Suggestion:** Delete them (and `running` from the alarm queries), or for `epoch` implement the restore that would change it. Removing a column from existing store files needs no migration if the code simply stops naming it.

### L1. Migration code for data layouts nobody has to keep

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence:** `addLogCause` (`pkg/store/store.go:196-205`) runs on every store open to add `_log.cause` to stores made before SLOP3-028, although the `CREATE TABLE` already has the column (`:33`). `system.db` has 20 migrations; several only replay history: `007` rebuilds `app_policy` to widen a CHECK, `013` converts `tokens` into `delegates` and drops `tokens`, `015` back-fills grant issuers from `links`, `016` converts `links` into `invites` and drops `links`, `017` converts `app_modules` into trust delegates and drops it, `020` back-fills `login`. A newcomer reading `001_init.sql` sees `tokens`, `links` and `token_hash` tables that no longer exist. The brief states there are no backwards-compatibility obligations.
- **Suggestion:** Delete `addLogCause`. Squash the system migrations into one `001_init.sql` holding today's schema (dump it from a freshly migrated database); an existing `system.db` that recorded `001` as applied keeps its already-migrated schema, so only new servers run the new file. Add a test that compares a fresh database's `sqlite_master` with the migrated one before squashing.

### F1. `type`, `app` and `owner` live in two places

- **Category:** refactor. **Severity:** medium. **Effort:** M.
- **Evidence:** `CreateStore` writes them into the registry row (`Registry.AddStore`, `pkg/kernel/kernel.go:190`) and then, in a separate store turn, into `_meta` (`:205-222`); if that turn fails the registry row and file stay (no cleanup on the last error, `:223`). `SetStoreType` updates the registry, then the store, in two transactions (`:146-167`). Readers are split: the kernel resolves the app from `_meta.app` (`apps.go:76`), but `following` finds a ref's followers through the registry's `stores.app` (`pkg/commands/files.go:774`) and registry documents show `stores.app`; mounts match `stores.type` (`pkg/doors/pages/site.go:52`) while the actor's routes and `ctx.store.type` read `_meta.type` (`pkg/actor/routes.go:46`, `pkg/actor/actor.go:999`). The duplication exists so export bundles carry `type` and `app` (`metaKept`, `pkg/store/export.go:39`).
- **Suggestion:** Make the registry row the only source of `type`, `app` and `owner`; have export read them from the registry row, and drop them from `_meta`. Keep `_meta` for what only the store knows (`app_ref`, `app_version`, claims).

### F2. `pkg/registry` is four packages, and table ownership leaks

- **Category:** refactor. **Severity:** medium. **Effort:** M.
- **Evidence:** the package doc says it is "the platform's registry as documents" (`pkg/registry/registry.go:1-5`), which describes only `documents.go` and `live.go`. The package also holds the `system.db` queries for stores, grants, invites, bindings, mounts, previews and the alarm schedule (`stores.go`, `invites.go`, `bindings.go`, `mounts.go`, `previews.go`), a mount's HTTP API policy with rate-limit and CORS configuration (`api.go`, 448 lines), and actor route patterns (`routes.go`). Meanwhile `grants` is also written by `identity.MoveGrants` (`pkg/identity/guests.go:88-122`, which hard-codes its own level order in SQL), the actor scheduler's `schedules` table is under registry (`bindings.go:97-125`), and the sandbox `origins` table is under identity (`pkg/identity/handoffs.go:58-65`). Every domain type embeds the whole `*sysdb.DB`, so nothing enforces which package touches which table.
- **Suggestion:** Split `registry` into the row store (`registry`), the page-facing documents (`registrydocs`, next to the page door) and the mount API policy (`mountapi`, with `routes.go`). Move `MoveGrants`'s grant writes behind a registry method, and give each domain type its tables explicitly (an unexported `*sql.DB` plus methods) instead of an embedded handle.

### F3. `Kernel` mixes concerns

- **Category:** refactor. **Severity:** low. **Effort:** M.
- **Evidence:** besides store lifecycle and activation, `Kernel` holds every domain service as an exported field (`Sys`, `People`, `Registry`, `Ledger`, `Gov`, `Book`, `Blobs`, `Access`, `pkg/kernel/kernel.go:29-62`), and callers reach through it (`e.K.Registry.…`, `e.K.People.…`). It also implements guest places, claims and the sweep (`guests.go`), the visible-store list (`visible.go`), and billing standing with "francois's access policy" (`billing.go:11-36`, a predecessor project's name).
- **Suggestion:** Keep `kernel` to stores (open, create, delete, commit fan-out, activation). Move guests to a `guests` service over identity and kernel, `Standing`/`Policy` to `billing`, and pass the domain services to their users directly rather than through `Kernel`.

### C1. Two write paths into `system.db`

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `DB.Tx` bumps `Epoch` and calls the listeners (`pkg/sysdb/sysdb.go:208-228`); `Epoch`'s comment says "any write may have changed it, so the next use decides again" (`:46-50`). But `DB` embeds `*sql.DB`, and about 25 writes go around `Tx` (`grep -P '\bd\.ExecContext\('` in identity, registry, billing): sessions, `last_seen_at`, device codes, login flows, schedules, Stripe events, guest creation. None of them changes an access decision today, but the rule that decision-relevant writes must use `Tx` is written nowhere.
- **Suggestion:** Stop embedding `*sql.DB`; expose `Tx` for decision-relevant writes and a separately named method for bookkeeping writes that must not wake listeners, and state the rule in the package doc.

### C2. Misplaced comments and overloaded fields

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:**
  - "changesOf is one commit's changes, in order." sits above `CommittedBy`'s comment (`pkg/store/files.go:493-497`); `changesOf` itself is undocumented at `:506`.
  - "AppSchema lists the app's schema objects in creation order…" sits above `AppTables` (`pkg/store/export.go:41-45`); `AppSchema` at `:65` has no comment.
  - `Change.Version` is a document version for docs and a snapshot number for ref moves (`files.go:328`).
  - `type systemTx = *sql.Tx` (`pkg/kernel/kernel.go:280-281`) aliases a standard type for one use.
  - `Registry.Binding`/`BindingOf`/`Bindings` live in `bindings.go` next to the unrelated `SetSchedule`/`DueSchedules`.
  - Comments cite tickets (SLOP3-008, -009, -010, -028, -039) as the explanation; the reasoning is not in the repository's docs.
- **Suggestion:** Move the two comments to their functions; add a `Snapshot int64` field (or document the overload) on `Change`; drop the alias; move the schedule methods to their own file; replace ticket references with the one-sentence reason.

### D1. The design document's storage chapter describes a different system

- **Category:** docs. **Severity:** medium. **Effort:** S.
- **Evidence:** `doc/design/slop-v3.md` §4 states as fact: blobs at `blobs/sha256/<ab>/<cd>/<hash>` with a reference count in `blob_refs` and deletion after 7 days at zero (§4.1, §4.4); log retention at 100,000 changes, 32 MiB or 7 days, and tombstones kept as long (§4.5); `_meta.epoch` changing on restore with cursors carrying `(epoch, rev)` (§4.5); images by `VACUUM INTO` and forks (§4.6); `_leases`, `_changes.old/new`, `_snapshots.image/parent`, `_migrations.app` (§4.2); queries as SQL with `json_extract` and expression indexes (§4.3); `system.db` having "the same `_log`, `_changes` and `_docs` tables as any store" (§4.1). None of these exists (`grep -rli "vacuum into\|forked_from\|_leases\|json_extract\|_idx_"` over `pkg` and `cmd`: no hits; `system.db` has no `_docs`). The real blob path is `blobs/blobs/<ab>/<sha256>`. Separately, `slop help server-configuration` lists "tokens" in `system.db` (`pkg/doc/topics/60-server-configuration.md:282`), a table migration `013` dropped.
- **Suggestion:** Mark each design section as implemented, changed or not built (a status column in §4.2's table would do most of it), and fix the help page's table list. The developer guide should describe storage from the code (Part A above), not from §4.

## What a newcomer needs

What I had to reconstruct from code, because no page says it:

- **A map of the data directory and of every table**, with who writes and who reads each: the store tables and `_meta` keys (the tables in Part A), and the `system.db` tables by owning package. The only existing description is the design document, which differs from the code (D1).
- **The turn contract:** one writer per store, `BEGIN IMMEDIATE`, dense revs, what makes a commit (documents, files, app tables, refs, snapshots, schema, meta, claims) and what does not (alarms, cursors, migrations), `OnCommit` after unlock, and that a permit is required and comes only from `access.Checker.Decide`.
- **The SQL authorizer's caller kinds** and what each may do, in one table, for anyone writing actor SQL or migrations (`pkg/store/sqlpolicy.go`); `slop help store-data` lists the allowed migration statements but not the caller model.
- **How a store picks its app version:** `app`, `app_ref`, `app_version`; lazy activation in `Kernel.Running`; failures remembered in memory only (a restart retries); what activation runs (migrations by name with checksums, then `setup`); `Peek` versus `Running`.
- **What the working tree is** (W4) and that pages and actors run snapshots, never the tree.
- **The two logs:** each store's log (app-visible changes) and the system log (platform changes, `before`/`after`), and how registry documents are versioned from the system log.
- **What is cached and for how long:** open stores (forever), manifests per `app@n` (cleared at 1,024), activation failures (in memory). Tests and tools that delete and re-create stores depend on `forgetStore`.
- **Limits in one place:** 25,000 documents, 256 KiB per body, 5,000 tree files, 50 MiB per tree file, 20 MiB per asset, 10,000 rows per query result (which also caps export, W2), 1,000 commits per log page.
- **How to test storage code:** `store.Open` on a temp file plus `accesstest.Permit(store, who, level, code)` is all a turn needs (`pkg/store/store_test.go:19-34`); the kernel has no unit tests and is exercised through `pkg/host`'s harness.
- **That blobs are never deleted** (R1), so operators know disk only grows.

Pages that already do their part well: `slop help store-data` is an accurate CLI-level tour of documents, files, snapshots, refs, the log and export (apart from the remedy in W4); `slop help app-manifest` is honest about `slop.reads`; `slop help server-configuration`'s data-directory table and backup advice are right apart from "tokens".

## Open questions

- Is the working tree (W4) meant to stay as a staging area for actors that publish content with `files.snapshot()`? No example app uses it, which is why I suggest removing it, but the owner may have a use in mind.
- Is pinning a store to a snapshot number (`app follow <store> 3`) a supported feature? The design mentions "a pinned version"; the help page only speaks of refs. W6's fix depends on the answer.
- Should the guest sweep (`Kernel.SweepGuests`, `pkg/kernel/guests.go:81-116`) also remove what a guest wrote outside `data/users/<guest>/` (app table rows, assets)? It deletes only those documents and stops the whole sweep at the first store error; I did not test it.
- Does anything outside Go (scripts, apps, the admin UI) read `_meta.owner`, `schema_version` or `epoch` from `store.meta`'s output? I found no Go reader.
- W5 is by reading; a `pkg/host` harness test (mount, delete, re-create under another member, GET the mount) would confirm it before anyone changes `DeleteStore`.
- The `schedules` mirror of alarm times in `system.db` (written outside `Tx`) belongs to the actor reviewer's area; I did not judge whether it is still needed.
