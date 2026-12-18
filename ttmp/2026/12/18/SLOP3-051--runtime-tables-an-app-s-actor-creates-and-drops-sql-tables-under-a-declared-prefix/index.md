---
Title: 'Runtime tables: an app''s actor creates and drops SQL tables under a declared prefix'
Ticket: SLOP3-051
Status: active
Topics:
    - sqlite
    - actors
    - apps
    - security
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Opt-in runtime DDL for an app's actor on tables whose names start with a declared prefix (slop.tables). Designed now, built later; Tap (SLOP3-052) starts on events + JSON."
LastUpdated: 2026-12-18T13:09:48.526364739-05:00
WhatFor: ""
WhenToUse: ""
---

# Runtime tables: an app's actor creates and drops SQL tables under a declared prefix

## Overview

Let an app that declares `"slop": {"tables": {"prefix": "t_"}}` create, alter and drop
tables, indexes and views named `t_*` from its actor at runtime. Today only migrations
(`sql/*.sql`) may run DDL (`pkg/store/sqlpolicy.go`). The change is one authorizer rule,
one commit-time schema check (it closes `ALTER TABLE … RENAME TO`), a ban on the prefix
in migrations, and docs.

**Status:** designed, not started. Tap (SLOP3-052) needs it for typed projections and
rebuilds by table swap, and starts without it (a fixed `events` table with JSON).

- Design: [design-doc/01-runtime-tables-…](./design-doc/01-runtime-tables-the-slop-tables-declaration-the-authorizer-rule-and-the-rebuild-story.md)
- Diary: [reference/01-diary.md](./reference/01-diary.md)

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- sqlite
- actors
- apps
- security

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design/ - Architecture and design documents
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts
