---
Title: 'Tap: a local event bus and dashboard workbench for agent telemetry, the JS API by example'
Ticket: SLOP3-052
Status: active
Topics:
    - apps
    - frontend
    - agent
    - runtime
    - sqlite
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Tap, a local slop app where producer agents push JSON events and a builder agent helps turn them into handlers and live dashboards: its JS API, designed as 19 examples with wireframes, kept here and built into one page.'
LastUpdated: 2026-12-18T13:09:48.672914068-05:00
WhatFor: ""
WhenToUse: ""
---

# Tap: a local event bus and dashboard workbench for agent telemetry, the JS API by example

## Overview

Tap's JS API, designed **only through examples**: 19 of them, simple to complex, each with
an explanation, code and an SVG wireframe. Producer agents (the OG) push arbitrary JSON
through `slop tap … push`; boards are builder programs over the event log; handlers in the
actor derive data; the builder agent (agent capability, `run_js` with `ws`) reads, saves,
plans and mutates. Step 1 is events + JSON; runtime tables are SLOP3-051.

**Status:** design done, not implemented.

- Index and reading guide: [design-doc/01-…](./design-doc/01-tap-s-js-api-by-example-queries-handlers-dashboards-fragments-docs-and-the-agent-s-mutations.md)
- Examples: [examples/](./examples/) (`NN-name.md` + `NN-name.svg`; `00-overview.svg`)
- The page: https://claude.ai/artifact/LSAJaWz34y6PW3xN364z1x (built by `scripts/02-build-artifact.mjs` into `artifact/index.html`)
- Wireframes: `scripts/01-wireframes.mjs`
- Diary: [reference/01-diary.md](./reference/01-diary.md)

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- apps
- frontend
- agent
- runtime
- sqlite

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
