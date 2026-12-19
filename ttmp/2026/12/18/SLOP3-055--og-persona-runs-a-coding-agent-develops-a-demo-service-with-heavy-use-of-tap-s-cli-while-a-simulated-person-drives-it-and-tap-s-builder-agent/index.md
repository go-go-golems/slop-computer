---
Title: 'OG persona runs: a coding agent develops a demo service with heavy use of Tap''s CLI while a simulated person drives it and Tap''s builder agent'
Ticket: SLOP3-055
Status: active
Topics:
    - agents
    - agent
    - cli
    - apps
    - experiment
    - documentation
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Measure and improve the OG (a coding agent using Tap's CLI) with persona runs in which a simulated person drives it and Tap's page agent at the same time, on a demo Node service with planted problems."
LastUpdated: 2026-12-18T18:26:38.132630109-05:00
WhatFor: ""
WhenToUse: ""
---

# OG persona runs: a coding agent develops a demo service with heavy use of Tap's CLI while a simulated person drives it and Tap's builder agent

## Overview

Tap's page agent has been measured over four persona rounds (SLOP3-052);
the OG, the coding agent Tap was built for, never has. This ticket designs
and builds persona runs for it: pi with deepseek develops **pantry**, a
small Node service with planted problems, in a sandbox, using Tap's CLI to
record measurements, benchmarks, tests and progress; Tap's page agent
builds boards over those events; a simulated person talks to both at the
same time; a checker settles the facts (including its own load test of
the OG's final code) and Codex audits the claims.

**Status:** design written
([design-doc/01-og-persona-runs-design-and-implementation-guide.md](./design-doc/01-og-persona-runs-design-and-implementation-guide.md));
its decisions D1-D6 and D8 await the user's confirmation; nothing is built.
Diary: [reference/01-diary.md](./reference/01-diary.md).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- agents
- agent
- cli
- apps
- experiment
- documentation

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
