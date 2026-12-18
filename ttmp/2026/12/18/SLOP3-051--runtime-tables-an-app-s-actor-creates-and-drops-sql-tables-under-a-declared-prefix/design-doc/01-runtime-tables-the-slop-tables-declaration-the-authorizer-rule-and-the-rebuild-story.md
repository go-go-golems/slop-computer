---
Title: 'Runtime tables: the slop.tables declaration, the authorizer rule and the rebuild story'
Ticket: SLOP3-051
Status: active
Topics:
    - sqlite
    - actors
    - apps
    - security
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/store/sqlpolicy.go
      Note: the SQLite authorizer; caller kinds; the one gate this design widens
    - Path: repo://pkg/store/turn.go
      Note: Turn (caller, schema flag), Exec/Query, the commit path that runs checkAppForeignKeys
    - Path: repo://pkg/actor/manager.go
      Note: activate() runs sql/*.sql as CallerMigration; where the prefix ban on migrations goes
    - Path: repo://pkg/actor/modules.go
      Note: use('sql') calls t.Query/t.Exec as CallerActor
    - Path: repo://pkg/apps/manifest.go
      Note: app.json parsing; slop.* fields; where slop.tables is declared and checked
    - Path: repo://pkg/store/export.go
      Note: export/restore read sqlite_schema, so runtime tables travel; Restore runs as CallerMigration
ExternalSources: []
Summary: 'Let an app that declares slop.tables {prefix} create, alter and drop SQL tables, indexes and views whose names start with that prefix from its actor at runtime, instead of only through sql/*.sql migrations. One authorizer rule, one commit-time schema check, a ban on the prefix in migrations, docs. Written for later; Tap (SLOP3-052) starts on a fixed events table with JSON instead.'
LastUpdated: 2026-12-18T13:30:00-05:00
WhatFor: 'Implementing runtime tables, or deciding whether an app needs them instead of JSON in a fixed table.'
WhenToUse: 'Before changing pkg/store/sqlpolicy.go, the actor sql module, or the "Changing tables" docs.'
---

# Runtime tables: the slop.tables declaration, the authorizer rule and the rebuild story

## Executive Summary

Today a store's SQL tables are created only by migrations (`sql/NNN_name.sql`),
which run when a new version of the app activates. An actor can read every
table and write app tables, but it cannot run DDL. That is the right default.
Some apps, though, need to shape their storage while they run. Tap
(SLOP3-052), a local telemetry workbench, is the first: its in-page agent
decides, at the person's request, to keep `mm.fault` events in a typed table
with an index on `cpu`, and later to drop that table and rebuild it from the
raw event log.

This design adds one opt-in declaration and one authorizer rule:

```json
{ "slop": { "tables": { "prefix": "t_", "max": 64 } } }
```

With it, the app's actor may run `CREATE TABLE`, `CREATE INDEX`,
`CREATE VIEW`, `ALTER TABLE` and the matching `DROP`s through its ordinary
`use('sql')`, but only on names that start with `t_`. Migrations may not touch
`t_*` names, so a later push can never collide with a table made at runtime.
A commit-time check closes the one hole the SQLite authorizer leaves open
(`ALTER TABLE … RENAME TO`), and enforces `max`.

Everything downstream works unchanged: the `schema` entry in the log,
`on: { schema }` reactors, `checkAppForeignKeys`, export and restore (they read
`sqlite_schema`), `slop sql schema` and `slop sql query`.

## Problem Statement

`pkg/store/sqlpolicy.go` is the SQLite authorizer on the store's writer
connection. Every statement is prepared under a **caller kind** that the turn
carries (`Turn.caller`, set by `Turn.WithCaller`):

| Caller | May |
|---|---|
| `kernel` | everything except writing app tables |
| `actor` | read everything; INSERT/UPDATE/DELETE on app tables; savepoints |
| `actor-read` | read everything; savepoints |
| `migration` | DDL on app names (tables, indexes, views, triggers, FTS5), writes |
| `admin-read` / `admin-write` | read / write app tables (`slop sql query`, `sql exec --write`) |

App names are those not starting with `_`, `sqlite_` or `slop_`
(`appName`). DDL is allowed only for `CallerMigration`. The help page
`slop help store-data` ("Changing tables: migrations") says so: "A table is
created and changed only by migrations".

What this rules out:

- **Storage shaped by the data or the user at runtime.** Tap receives
  arbitrary JSON from producer agents. The person (through the in-page
  agent) decides which event types deserve typed columns and indexes. A
  migration needs a push of a new app version for each such decision, which
  the in-page agent cannot do and which would apply to every store running
  the app.
- **Rebuilds.** A projection whose shape changed (a new column, a different
  key) wants `DROP` and `CREATE` and a replay. With migrations only, the
  projection's shape is frozen into the app's code.
- **Documents do not scale for this.** A store holds at most 25,000
  documents (`slop help actors`, "Limits and timeouts"), and documents have
  no SQL indexes.

The fallback that needs no core change is one fixed table with a JSON column
(`events(seq, ts, type, data JSON)`) queried with `json_extract`. Tap starts
there (SLOP3-052). It is fine at tens of events per second for a while; it
gets slow for wide aggregations over millions of rows, and rebuilds of
derived state stay awkward because derived state then also lives as JSON.

## Proposed Solution

### 1. The declaration

`app.json`, under `slop` (slop-only fields live there; `capabilities` keeps
the claude.ai contract's shape):

```json
{
  "actor": "actor.js",
  "slop": {
    "tables": { "prefix": "t_", "max": 64 }
  }
}
```

| Field | Rule |
|---|---|
| `prefix` | Required. `^[a-z][a-z0-9]{0,11}_$`: lowercase, ends in `_`, at most 13 characters. Must be an app name (`appName`), so not `_`, `sqlite_`, `slop_`. |
| `max` | Optional, default 64, at most 1024: how many tables (type `table`, not indexes or views) with the prefix the store may hold. |

`apps.Parse` validates it (`pkg/apps/manifest.go`, beside `Platform` and
`Modules`). No policy cell: the app's own code decides who may cause DDL
(an action with `requires: 'admin'`, typically), exactly as it already
decides who may cause writes. The store's data is the store's.

### 2. The authorizer rule

`Turn` gains `tablePrefix string`, set by the actor manager on every turn of
an app that declares `slop.tables` (the manager has `r.Manifest`). In
`authorize`, for `CallerActor` only:

```go
case CREATE_TABLE, DROP_TABLE, CREATE_VIEW, DROP_VIEW:
    ok = caller == CallerActor && runtimeName(t, a1)
case CREATE_INDEX, DROP_INDEX:
    ok = caller == CallerActor && runtimeName(t, a1) && runtimeName(t, a2)  // index and its table
case ALTER_TABLE:
    ok = caller == CallerActor && runtimeName(t, a2)                         // a2 is the table
// sqliteMade (sqlite_autoindex_*, sqlite_sequence) stays allowed when its table is a runtime name
// triggers, virtual tables (FTS5), ANALYZE, REINDEX: still migration-only in v1
```

`runtimeName(t, n)` is `t.tablePrefix != "" && strings.HasPrefix(lower(n), t.tablePrefix)`.
Each allowed statement sets `t.schema = true`, as migrations do today.

`CallerActorRead` (the read-only `database` module) gets nothing new.
`admin-write` (`slop sql exec --write`) gets nothing new either; an admin who
wants a runtime table calls the app's action.

### 3. The commit-time schema check

mattn's authorizer passes `ALTER TABLE`'s table but not the new name of a
`RENAME TO`, so `ALTER TABLE t_x RENAME TO posts` would pass the rule above
and move a table out of the prefix. The commit path already runs
`checkAppForeignKeys` when `t.schema` is set (`pkg/store/turn.go`). Next to
it, `checkRuntimeSchema`:

1. On the first DDL of the turn (first time `t.schema` flips), record the
   set of app objects from `sqlite_schema` (name, type, tbl_name, sql).
2. At commit, read it again and diff. For a turn whose DDL came from
   `CallerActor`:
   - every **added**, **removed** or **changed** object must have a
     runtime name (and its `tbl_name` too, for indexes);
   - the number of runtime tables must be at most `max`.
3. Violations roll the turn back with
   `invalid_argument: runtime tables must start with "t_"; this turn created "posts"`
   or `quota_exceeded: at most 64 runtime tables (t_*); this store has 64`.

This also catches anything the authorizer did not see (a view renamed by a
table rename, SQLite's own rewriting of dependent objects).

### 4. Migrations may not use the prefix

In `activate()` (`pkg/actor/manager.go`), migrations run as
`CallerMigration`. With `slop.tables` declared, the activation turn sets
`t.banPrefix = prefix` while the migrations run, and the authorizer denies
migration DDL on names with that prefix:

```
migration sql/004_cache.sql: not authorized: "t_cache" uses the runtime table prefix t_ (slop.tables)
```

`Restore` (`pkg/store/export.go`) also runs as `CallerMigration` and must
recreate runtime tables, so the ban is a turn flag set only by `activate`,
not a property of the caller kind.

### 5. The actor's API

Nothing new is required: `use('sql')` runs the DDL.

```js
const sql = use('sql');
defineActor({ actions: {
  defineTable: { requires: 'admin', run(ctx, { name, columns }) {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(name)) ctx.fail('invalid_argument', 'table names are lowercase words');
    const cols = Object.entries(columns).map(([c, ty]) => {
      if (!/^[a-z][a-z0-9_]{0,40}$/.test(c) || !['INTEGER', 'REAL', 'TEXT', 'BLOB'].includes(ty)) ctx.fail('invalid_argument', 'bad column ' + c);
      return `"${c}" ${ty}`;
    });
    sql.run(`CREATE TABLE IF NOT EXISTS "t_${name}" (seq INTEGER PRIMARY KEY, ${cols.join(', ')})`);
    return sql.all(`SELECT name, sql FROM sqlite_schema WHERE name = ?`, 't_' + name);
  } },
} });
```

A structured helper is phase 2 (below): `use('tables')` with
`create(name, {columns, primaryKey, indexes})`, `addColumn`, `drop`,
`list()`, `describe(name)`, which adds the prefix, quotes identifiers and
checks types. It is convenience over the same rule, and the safer surface
for agent-supplied names.

### 6. The rebuild story (what Tap does with it)

A projection table `t_faults` built from `events` changes shape:

1. Create `t_faults__v2` (new shape) while `t_faults` keeps serving.
2. Replay `events` into it in chunks, one actor turn per chunk (a turn's
   JavaScript may run 5 s), continued by an alarm; keep
   `{table, version, seq, total}` in a status document the page shows.
3. When the chunk loop reaches the head, in one turn: apply the events that
   arrived meanwhile, `DROP TABLE t_faults`,
   `ALTER TABLE t_faults__v2 RENAME TO t_faults`. Both names carry the
   prefix, so the schema check passes.

## Design Decisions

- **A prefix, not a list of names.** The app's agent invents names at
  runtime; a list would need a push for each. A prefix is one rule the
  authorizer and the commit check both apply, and it makes runtime tables
  visible as such in `slop sql schema`.
- **No policy cell.** Policy cells gate what reaches outside the store
  (models, fetch, secrets, platform). DDL on the store's own data is like
  writing it; the app's actions already gate that with `requires`.
- **Actor only, never the page or `sql exec`.** The actor is the place where
  the app's own checks run. Keeping `admin-write` without DDL keeps
  `slop sql exec` predictable.
- **Triggers and FTS5 stay migration-only in v1.** A trigger runs inside
  other statements with their authority; a runtime trigger on `t_*` could
  write non-prefix app tables whenever the actor writes `t_*`. The actor can
  already do those writes itself, so this is not an escalation, but it makes
  the runtime schema harder to reason about. Add later if an app needs it.
- **Migrations banned from the prefix.** Without this, a migration
  `CREATE TABLE t_x` collides with a runtime `t_x` in one store and not in
  another, and the version breaks in some stores only.

## Alternatives Considered

- **JSON in a fixed table (what Tap starts with).** No core change.
  `events(seq, ts, type, run, source, data JSON)` plus a fixed
  `derived(view, key, data JSON)` table. Queries use `json_extract`.
  Good enough at tens of events per second; slower for wide aggregations;
  derived state stays untyped; indexes on JSON paths need expression indexes,
  which also need DDL. Kept as step 1 of SLOP3-052.
- **Expression indexes only.** Allow `CREATE INDEX t_… ON events(json_extract(data, '$.cpu'))`
  at runtime and nothing else. Smaller, but no typed projections and no
  rebuild by table swap. Could be a subset of this design (index-only prefix).
- **A per-app SQLite file the actor owns.** Full freedom, no authorizer
  change, but it leaves the store: no log, no export, no `slop sql`, no
  reactors, no snapshots. Rejected.
- **Allow DDL for `CallerActor` on all app names.** Simplest, but a runtime
  `DROP TABLE` of a migration-made table would break the app's next
  activation in that store only. Rejected for the prefix.

## Implementation Plan

Phase 1, core (one PR):

1. `pkg/apps/manifest.go`: `Slop.Tables *Tables {Prefix string; Max int}`;
   validation; tests in `manifest_test.go`.
2. `pkg/store/turn.go`: `Turn.tablePrefix`, `Turn.banPrefix`, setters;
   snapshot of app objects at first DDL; `checkRuntimeSchema` beside
   `checkAppForeignKeys`.
3. `pkg/store/sqlpolicy.go`: the `CallerActor` DDL cases above; the
   `banPrefix` denial for `CallerMigration`.
4. `pkg/actor/manager.go`: set `tablePrefix` on every actor turn of an app
   with `slop.tables`; set `banPrefix` around migrations in `activate`.
5. Tests (`pkg/store`, `pkg/actor`):
   - create/alter/drop on `t_x` succeeds and logs a `schema` change;
   - `CREATE TABLE posts` from the actor is denied;
   - `CREATE INDEX t_i ON posts(x)` is denied (index on a non-runtime table);
   - `ALTER TABLE t_x RENAME TO posts` rolls back at commit;
   - `max` is enforced at commit;
   - a migration creating `t_x` fails activation with the message above;
   - export then import into a new store keeps `t_x` and its rows;
   - an app without `slop.tables` behaves exactly as today;
   - an `on: { schema }` reactor sees the runtime DDL commit.
6. Docs: `slop help store-data` ("Changing tables"), `slop help actors`
   (the SQL section), `slop help app-manifest` (the field), and
   `slop help building-apps` (when to use runtime tables vs migrations).

Phase 2, convenience: `use('tables')` (`create`, `addColumn`, `drop`,
`list`, `describe`, `swap(from, to)` for the rebuild), with names prefixed
and identifiers quoted by slop.

Phase 3, Tap: projections that `.materialize()` into `t_*` tables
(SLOP3-052, example 18 of the design doc there).

## Open Questions

- **Changing the prefix between versions.** Old `t_*` tables stay, are app
  tables, are writable by the actor, but no longer droppable. Refuse a
  prefix change at activation while runtime tables with the old prefix
  exist? Or allow it and document it? Leaning: refuse, with a message that
  says how to drop them first.
- **Long DDL and the 5 s turn limit.** `CREATE INDEX` over millions of rows
  runs inside one Go call; the turn's JavaScript timer may not interrupt it.
  Measure; consider a row-count guard or documenting "index before you fill".
- **`slop sql schema` marking.** Show `runtime: true` for prefix objects?
- **Should `slop sql exec --write` (admins) get DDL on the prefix too**, for
  repairs without a code change?

## References

- `slop help store-data`, "SQL tables" and "Changing tables: migrations"
- `slop help actors`, "Limits and timeouts", "Other modules"
- SLOP3-052, Tap: the app that needs this, and its "events + JSON first" step
