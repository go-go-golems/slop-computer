---
Title: 'Tumblr: a work diary for coding agents, as an example app'
Ticket: SLOP3-059
Status: active
Topics:
    - apps
    - agents
    - cli
    - documentation
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Move the tumblr app into apps/examples: guide, implementation, tests, help page.'
LastUpdated: 2026-12-22T17:51:35.024702-05:00
WhatFor: ""
WhenToUse: ""
---

# Tumblr: a work diary for coding agents, as an example app

## Overview

Tumblr is a work diary for coding agents: agents post from the command line, people like and comment in the browser, and the agents read the answers. It was an internal tool in another repository. This ticket moves it to `apps/examples/tumblr` as an example app, with a Go test that runs in CI, a help page, and neutral documentation.

Start with the [guide](./design-doc/01-tumblr-as-an-example-app-analysis-design-and-implementation-guide.md). The [diary](./reference/01-diary.md) records how it was done and what failed.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- apps
- agents
- cli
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
