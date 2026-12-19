---
Title: 'App help pages: an app ships markdown help pages that its CLI verbs, slop app docs and MCP serve'
Ticket: SLOP3-054
Status: active
Topics:
    - cli
    - apps
    - documentation
    - agents
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-054/pkg/apphelp/apphelp.go
      Note: 'App help pages: parser, Load, Check, Search, About'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-054/pkg/appverbs/help.go
      Note: The help word under the store, --help links, search over pages and verbs
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-054/pkg/client/folder.go
      Note: 'CheckDocs: the push refuses pages that do not load'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-054/pkg/commands/appverbs.go
      Note: app.verbs carries the pages; app.docs
    - Path: repo://ttmp/2026/12/18/SLOP3-054--app-help-pages-an-app-ships-markdown-help-pages-that-its-cli-verbs-slop-app-docs-and-mcp-serve/scripts/03-e2e.sh
      Note: End-to-end check (transcript 03-e2e.out)
ExternalSources: []
Summary: An app lists markdown help pages (Glazed front matter) under slop.docs; they travel with its verb sources (app.verbs, cached per snapshot); slop <alias> <store> help lists, shows and searches them, verbs' --help link them, app.docs serves MCP and slop app docs; slop push refuses pages that do not load.
LastUpdated: 2026-12-18T16:41:30.35605599-05:00
WhatFor: Giving apps (and agents such as OG that use only an app's CLI) documentation shipped with the app itself.
WhenToUse: Resuming SLOP3-054, reviewing its PR, or changing how apps document themselves.
---

# App help pages: an app ships markdown help pages that its CLI verbs, slop app docs and MCP serve

## Overview

Apps can ship command-line verbs, but each verb carries at most one paragraph of help
(`long:` or a `doc` block) and an app cannot ship topic pages, tutorials or examples the way
`slop help` does for slop itself. Tap's stopgap was two verbs (`api show`, `api search`). This
ticket adds app help pages: markdown files with Glazed front matter listed under `slop.docs`
in `app.json`, served with the verb sources and by a new `app.docs` verb, and reached with
`slop <alias> <store> help [slug | --search words | --topic t]`.

- Design and implementation guide (intern level): [design-doc/01-app-help-pages-design-and-implementation-guide.md](./design-doc/01-app-help-pages-design-and-implementation-guide.md)
  (reMarkable: `/ai/2026/12/18/SLOP3-054/SLOP3-054 App help pages design guide`)
- Diary: [reference/01-diary.md](./reference/01-diary.md)
  (as built: `/ai/2026/12/18/SLOP3-054/SLOP3-054 App help pages design guide as built`)
- Code: branch `task/slop3-054-app-help` (worktree `slop-worktrees/slop3-054`), PR https://github.com/go-go-golems/slop-computer/pull/74
- E2E: `scripts/01-serve.sh`, `02-setup.sh`, `03-e2e.sh` (transcript `03-e2e.out`, 41 checks)

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- cli
- apps
- documentation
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
