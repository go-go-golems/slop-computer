# SLOP3-040 reviewer brief (shared by every reviewer)

You are one of eight reviewers making a fresh pass over slop-computer. You have never seen it before. Each reviewer covers one area; your prompt names yours, your review file and your diary file. Read this whole brief before starting.

## What slop-computer is (enough to start)

slop is a Go server (one binary, `slop`) that hosts apps on **stores**. A store is one SQLite database holding documents (JSON at paths), files (a versioned tree with snapshots and refs), SQL tables, a commit log, and alarms. An **app** is a store whose tree has `app.json`; other stores *run* it. An app has pages, which run in the browser on a `window.claude` runtime in a sandboxed origin, and optionally an **actor** (`actor.js`, JavaScript on goja), which runs on the server one turn at a time per store. **Mounts** put stores on hosts. **Grants** (view < interact < admin < owner), **audiences** (guest, member, subscriber, admin) and **policies** decide who may do what. The same table of **verbs** (`store.new`, `docs.get`, …) serves the CLI, the HTTP API, MCP and server-side `eval`. People sign in (OIDC or a local form); visitors without an account are guests (`vis_…`). Model access (`sample`, agents) is metered per person.

- Repository: `/home/manuel/code/wesen/slop-computer`, revision in `sources/revision.txt` of this ticket (main, after PR #65).
- Ticket: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/` (below: `$T`).
- Build and test: always `GOWORK=off` and `-tags sqlite_fts5`, e.g. `GOWORK=off go test -tags sqlite_fts5 ./pkg/store/`. The CLI: `GOWORK=off go run -tags sqlite_fts5 ./cmd/slop help <slug>`.
- Most end-to-end tests are in `pkg/host/*_test.go` (a harness that runs the whole server in-process).
- Help pages are in `pkg/doc/`; the v3 design is `doc/design/slop-v3.md`; older tickets are in `ttmp/`. Treat all docs as claims to verify against the code, not as truth.

## What to produce

The owner asked for "a big review pass. Imagine you are a fresh reviewer, and assess: confusing parts, complexity, things that can be removed, things that are wrong, things that can be refactored, deprecated legacy wrappers (assume we have no backwards compatibility obligations)." The results feed an intern-facing design document and a developer guide, so your review has two parts.

### Part A: how your area works (for an intern)

Explain your area as you came to understand it. A capable programmer who has never seen slop should be able to read it and explain the area to someone else.
- Its purpose and its place in the whole (what calls it, what it calls).
- The main types and their relationships, with `path/file.go:line` references.
- One representative flow traced end to end, e.g. "a page writes a document", with the functions involved in order.
- A small diagram (ASCII or mermaid) where relationships or sequences matter.
- Write in prose paragraphs with bullets where they help. No analogies; explain the actual mechanism.

### Part B: findings

Each finding has:
- **Category**: one of `wrong` (a bug or incorrect behavior), `remove` (dead code, unused features, or no longer needed), `legacy` (compatibility shims, deprecated wrappers, migration code, old names kept for compatibility; we have **no backwards-compatibility obligations**), `complexity` (more machinery than the job needs), `refactor` (structure that makes change hard: duplication, misplaced responsibility, god files), `confusing` (names, comments or structure that mislead a reader), `docs` (a doc claim that the code contradicts).
- **Severity**: high, medium or low. **Effort**: S, M or L.
- **Evidence**: `path:line` and a short quote or description. For `remove`, show that nothing uses it: the grep you ran, or the deadcode/lint output. For `wrong`, describe the concrete scenario (inputs or state, then the wrong result) and say whether you verified it by running something (a test, a command) or only by reading.
- **Suggestion**: what to do instead, in one to three sentences.

Quality over count. Ten verified, specific findings beat fifty guesses. Label uncertainty instead of overstating it. Do not report style nits that `gofmt` or a linter would settle, unless they mislead a reader.

Shared evidence already gathered (read it; don't redo it):
- `$T/sources/deadcode.txt`: `deadcode ./...` (no test roots); `deadcode-with-tests.txt`: with test roots.
- `$T/sources/golangci-lint.txt`: golangci-lint findings (lint is not run in CI: the only workflow is `.github/workflows/publish-image.yaml`).

### Part C: what a newcomer needs (for the developer guide)

A short list. What did you need to know to understand your area that no README or help page told you? What would a developer building an app on slop, or changing slop itself, want explained about your area? Point at existing pages that already do it well.

## Format of your review file

Your review file already exists with docmgr frontmatter. Keep the frontmatter and replace the body with:

```
# <title>
## Scope and method        (what you read, what you ran)
## How it works            (Part A)
## Findings                (Part B: a summary table first: #, category, severity, effort, one line; then one subsection per finding)
## What a newcomer needs   (Part C)
## Open questions          (things you could not settle)
```

## Your diary (mandatory)

Keep your own diary in your diary file, in the `diary` skill's detailed investigation format: load the skill (`Skill` tool, `diary`) and follow it. Each step has the sections Prompt Context, What I did, Why, What worked, What didn't work, What I learned, What was tricky to build, What warrants a second pair of eyes, What should be done in the future, Code review instructions, Technical details. Write steps as you go (at least one per major part of your work), not all at the end.

## Rules

- **Do not change the repository** except your two files: no edits to code or other docs, no `git checkout`, `stash`, `commit`, `reset` or `clean`. Other reviewers work in the same tree at the same time. The ticket owner commits your files.
- Reading is your main tool. Running tests or small commands to verify a claim is welcome. Put temporary files in your own new directory under `/tmp/claude-1000/` (create one with `mktemp -d`), never in the repository.
- If you run the `slop` CLI, isolate its configuration: `XDG_CONFIG_HOME=$(mktemp -d)` (it must never read or write `~/.config/slop`). If you start a server, use a free port and a temporary data directory, and stop it when done.
- Never print or save secrets: tokens (`slp_…`, `tok_…`), invite secrets (`k_…`), pairing codes, API keys.
- When done, reply with at most 15 lines: your three to five most important findings (one line each) and anything you could not finish.
