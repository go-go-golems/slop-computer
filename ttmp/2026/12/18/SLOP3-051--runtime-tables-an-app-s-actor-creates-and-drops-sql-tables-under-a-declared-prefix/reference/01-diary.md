---
Title: Diary
Ticket: SLOP3-051
Status: active
Topics:
    - sqlite
    - actors
    - apps
    - security
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological record of SLOP3-051: why runtime tables came up, what the authorizer allows today, and the design written for later."
LastUpdated: 2026-12-18T13:10:09.476008973-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Record how the runtime-tables design came about and what was verified in the code
while writing it, so whoever implements it later starts from evidence.

## Step 1: From "can we make creating tables a capability?" to a design for later

The question came up while scoping Tap (SLOP3-052), a local slop app where producer
agents push arbitrary JSON events and an in-page agent builds dashboards and handlers.
I had told the user that an in-page agent cannot create SQL tables at runtime because
only migrations run DDL, and they asked whether that could become a capability. I read
the authorizer and the activation path, answered "yes, small change", and the user
asked for a ticket and design doc to tackle later, with Tap starting on events + JSON.

The outcome is the design doc in this ticket: a `slop.tables {prefix, max}` declaration,
`CallerActor` DDL on prefix names in the authorizer, a commit-time schema diff that
closes the rename hole, a ban on the prefix in migrations, and the rebuild-by-swap story.
Nothing is implemented.

### Prompt Context
**User prompt (verbatim):** "can we make creating tables a capability?"

Then: "yes, do one ticket + design doc so we can tackle it later, and start with events + JSON for the first step." (the same message goes on to ask for the Tap JS API examples; see SLOP3-052's diary, Step 1, for the full text)

And, mid-work: "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as you work btw"

**Assistant interpretation:** Write a docmgr ticket with a design doc for runtime table creation by an app, grounded in the current SQL authorizer, without implementing it.
**Inferred user intent:** Unblock typed, rebuildable storage for Tap later, without making it a prerequisite for Tap's first step.

### What I did
- Read `slop help store-data` ("SQL tables", "Changing tables: migrations"), `slop help actors` ("Other modules", "Limits and timeouts").
- Read `pkg/store/sqlpolicy.go` (caller kinds, `authorize`, `appName`, `sqliteMade`, `checkAppForeignKeys`), `pkg/store/turn.go` (`Turn`, `Do`, `allChanges`, `Exec`/`Query` via `WithCaller`), `pkg/actor/manager.go` (`activate`: migrations as `CallerMigration`, `_migrations` sha check), `pkg/store/export.go` (`Restore` runs as `CallerMigration`), `pkg/apps/manifest.go` (`Slop` fields, `Parse`).
- Created the ticket and wrote `design-doc/01-runtime-tables-…md`; added eight tasks.

### Why
- A prefix instead of a list of names: the agent invents names at runtime.
- No policy cell: DDL on the store's own data is like writing it, which actions gate with `requires`.
- Ban the prefix in migrations so a later push cannot collide with a runtime table in some stores only.

### What worked
- The authorizer is a single function keyed on caller kind, so the change is local.
- `t.schema` already triggers `checkAppForeignKeys` and a `schema` log change; export/restore read `sqlite_schema`. Runtime tables would travel and be reported without further work.

### What didn't work
- No failures; nothing was run beyond reading code and help pages.

### What I learned
- mattn's authorizer callback gets `(action, arg1, arg2, dbName)`; for `ALTER TABLE` arg2 is the table, and the new name of `RENAME TO` is not passed. A rule in the authorizer alone would let `ALTER TABLE t_x RENAME TO posts` move a table out of the prefix. Hence the commit-time schema diff.
- `Restore` uses `CallerMigration` too, so "migrations may not use the prefix" must be a turn flag set only by `activate`, not a rule on the caller kind.
- A store holds at most 25,000 documents, so events cannot be documents; SQL is required either way.

### What was tricky to build
- Keeping three paths apart that share one caller kind: migrations (must not touch the prefix), restore (must recreate prefix tables), and the actor (may touch only the prefix). Solved in the design with two turn fields, `tablePrefix` (actor turns) and `banPrefix` (activation's migrations).

### What warrants a second pair of eyes
- The commit-time diff: snapshot `sqlite_schema` app objects at the first DDL of a turn, diff at commit; any added/removed/changed object must carry the prefix. Check that SQLite's rewriting of dependent views/indexes on a rename cannot produce a false negative.
- Long `CREATE INDEX` inside one Go call versus the 5 s JavaScript turn limit.

### What should be done in the future
- The eight tasks in `tasks.md`; decide the open questions first.

### Code review instructions
- Start at `pkg/store/sqlpolicy.go` `authorize` and `pkg/store/turn.go` `Do`; then the design doc's "Proposed Solution" 2–4.

### Technical details
- Proposed declaration: `"slop": {"tables": {"prefix": "t_", "max": 64}}`; prefix `^[a-z][a-z0-9]{0,11}_$`.
- Error texts proposed: `invalid_argument: runtime tables must start with "t_"; this turn created "posts"`, `quota_exceeded: at most 64 runtime tables (t_*)`, `migration sql/004_cache.sql: not authorized: "t_cache" uses the runtime table prefix t_ (slop.tables)`.
