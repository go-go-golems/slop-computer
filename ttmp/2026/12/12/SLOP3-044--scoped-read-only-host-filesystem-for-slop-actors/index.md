---
Title: Scoped read-only host filesystem for Slop actors
Ticket: SLOP3-044
Status: complete
Topics:
    - security
    - goja
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/actor/catalog.go
      Note: Module lifecycle
    - Path: repo://pkg/config/config.go
      Note: Server configuration
    - Path: repo://pkg/doors/actors/modules.go
      Note: Grant lookup
    - Path: repo://pkg/host/host.go
      Note: Module installation
ExternalSources: []
Summary: Expose metadata from an owner-approved Linux root to one reviewed Slop store version.
LastUpdated: 2026-12-12T18:26:42.035588614-05:00
WhatFor: ""
WhenToUse: ""
---

# Scoped read-only host filesystem for Slop actors

## Goal

Expose metadata from an owner-approved Linux root to one reviewed Slop store version.

Build the scoped module first using a tiny test actor. NCDU-002 consumes the walk contract. NCDU-003 exercises it under desktop authentication. Keep actor fs in memory. Do not add byte or mutation verbs.

Done when a matching store can enumerate the fixture and every other store, version or revoked cursor is denied. Prove confinement and cleanup independently of ncdu.

## Start here

- [Intern guide and shared API contract](/home/manuel/code/wesen/2026-12-13--ncdu-agent/ttmp/2026/12/12/NCDU-003--private-local-ncdu-on-slop-desktop/design-doc/01-from-a-linux-directory-to-a-private-ncdu-workbench.md)
- [Implementation tasks](tasks.md)
- [Implementation diary](diary/01-implementation-diary.md)
- [Changelog](changelog.md)

## Related tickets

- [NCDU-002](/home/manuel/code/wesen/2026-12-13--ncdu-agent/ttmp/2026/12/12/NCDU-002--incremental-disk-indexing-and-safe-queries-for-ncdu/index.md)
- [NCDU-003](/home/manuel/code/wesen/2026-12-13--ncdu-agent/ttmp/2026/12/12/NCDU-003--private-local-ncdu-on-slop-desktop/index.md)
