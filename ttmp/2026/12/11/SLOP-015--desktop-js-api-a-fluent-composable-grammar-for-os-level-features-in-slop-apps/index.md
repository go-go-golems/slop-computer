---
Title: 'Desktop JS API: a fluent, composable grammar for OS-level features in slop apps'
Ticket: SLOP-015
Status: active
Topics:
    - desktop
    - architecture
    - runtime
    - apps
    - agents
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design for a desktop capability in slop apps: a fluent builder over a closed grammar of desktop components, evaluated into an IR/DAG that Slop Desktop reconciles with the OS, plus attributed live mutations for pages and agents."
LastUpdated: 2026-12-11T11:51:56.931911-05:00
WhatFor: ""
WhenToUse: ""
---

# Desktop JS API: a fluent, composable grammar for OS-level features in slop apps

## Overview

Slop apps get a `desktop` capability for OS-level features in Slop
Desktop (SLOP-014): tray, menu bar, windows, shortcuts, files, drop,
dock badge, notifications and parameters. Apps describe them in
`desktop.js` with a fluent builder; the host evaluates it into an IR
(a DAG of nodes and signals) and reconciles it with Electron. Pages and
agents make attributed, undoable live changes through the shell.

Status: design delivered; nothing is implemented yet.

- Design guide: [design-doc/01](./design-doc/01-desktop-js-api-analysis-design-and-implementation-guide.md)
- Diary: [reference/01-diary.md](./reference/01-diary.md)

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- desktop
- architecture
- runtime
- apps
- agents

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
