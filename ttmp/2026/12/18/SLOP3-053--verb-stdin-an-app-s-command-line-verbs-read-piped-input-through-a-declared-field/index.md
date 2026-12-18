---
Title: 'Verb stdin: an app''s command-line verbs read piped input through a declared field'
Ticket: SLOP3-053
Status: active
Topics:
    - cli
    - apps
    - goja
    - security
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/appverbs/appverbs.go
      Note: The app verbs runtime this ticket extends
ExternalSources: []
Summary: "App verbs read piped stdin through one declared field of type stdin (text, lines, json, ndjson; size cap; phase 2 streams with host-side batching). A field type, not a capability."
LastUpdated: 2026-12-18T14:37:58.321570735-05:00
WhatFor: ""
WhenToUse: ""
---

# Verb stdin: an app's command-line verbs read piped input through a declared field

## Overview

App verbs (`slop <alias> <store> <verb>`) cannot read stdin, so `qemu-trace | slop tap <store> batch`
does not work and agents fall back to `curl` with the CLI token. This ticket adds a per-verb
field type `stdin` (formats `text`, `lines`, `json`, `ndjson`; a `max` size; `stream: true` in
phase 2). The CLI reads stdin only for a verb that declares one, only into that field, never from a
terminal. Through MCP and `slop app verb --values` the field is an ordinary JSON value.

- Design: [design-doc/01-verb-stdin-a-stdin-field-type-for-app-verbs.md](./design-doc/01-verb-stdin-a-stdin-field-type-for-app-verbs.md)
- Diary: [reference/01-diary.md](./reference/01-diary.md)
- Code: branch `task/slop3-053-verb-stdin` (worktree `slop-worktrees/slop3-053`), PR https://github.com/go-go-golems/slop-computer/pull/73
- E2E: `scripts/01-serve.sh`, `02-setup.sh`, `03-e2e.sh` (transcript `03-e2e.out`), test app `scripts/stdin-app/`

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- cli
- apps
- goja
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
