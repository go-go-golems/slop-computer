---
Title: Sign out across live and main hosts
Ticket: SLOP3-042
Status: active
Topics:
    - auth
    - security
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/doors/auth/auth.go
      Note: main-host handoff validation and provider logout
    - Path: repo://pkg/doors/pages/assets/shell.js
      Note: browser navigation after logout
    - Path: repo://pkg/doors/pages/live.go
      Note: live-host logout and per-session view revocation
    - Path: repo://pkg/host/access_test.go
      Note: OIDC sign-out integration
    - Path: repo://pkg/host/live_test.go
      Note: cross-host, expiry, and account isolation tests
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T19:56:25.587453915-05:00
WhatFor: ""
WhenToUse: ""
---

# Sign out across live and main hosts

## Overview

<!-- Provide a brief overview of the ticket, its goals, and current status -->

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- auth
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
