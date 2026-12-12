---
Title: 'Slop Desktop: a self-contained app to start and manage a local slop server'
Ticket: SLOP-014
Status: active
Topics:
    - desktop
    - architecture
    - auth
    - cli
    - deployment
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design for Slop Desktop: an Electron app that supervises the slop binary, signs its window in with a launch secret, and sets up the CLI against the local server."
LastUpdated: 2026-12-10T15:34:48.545174-05:00
WhatFor: ""
WhenToUse: ""
---

# Slop Desktop: a self-contained app to start and manage a local slop server

## Overview

Slop Desktop is a proposed desktop app that installs, starts and manages a
local slop server: an Electron shell that runs `slop serve` as a child
process, opens a window on the main host already signed in, offers a
tray menu (state, restart, logs, backups, settings) and configures the
`slop` CLI for the local server.

Status: design delivered; nothing is implemented yet.

- Design guide: [design-doc/01](./design-doc/01-slop-desktop-analysis-design-and-implementation-guide.md)
- Diary: [reference/01-diary.md](./reference/01-diary.md)
- Probes: `scripts/01-electron-localhost-probe.js`,
  `scripts/02-wkwebview-localhost-probe.swift`

Key findings: on macOS only Chromium (and curl) resolve `*.localhost`,
so the system web view (Tauri, Wails) cannot show slop and the Go CLI
cannot reach a local server; `--local` sign-in grants admin to any local
caller.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- desktop
- architecture
- auth
- cli
- deployment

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
