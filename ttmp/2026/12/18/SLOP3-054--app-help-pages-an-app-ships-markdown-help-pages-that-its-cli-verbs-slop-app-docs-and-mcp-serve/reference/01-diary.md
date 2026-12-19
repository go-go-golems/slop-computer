---
Title: Diary
Ticket: SLOP3-054
Status: active
Topics:
    - cli
    - apps
    - documentation
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological record of SLOP3-054: reading app verbs, jsverbs and Glazed's help system, designing app help pages, then building them (pkg/apphelp, slop.docs, app.verbs/app.docs, the help word, the push check, Pinboard's pages)."
LastUpdated: 2026-12-18T18:45:00-05:00
WhatFor: "How app help pages were designed and built, with the failures and decisions on the way."
WhenToUse: "Resuming SLOP3-054, or reviewing its PR."
---

# Diary

## Goal

Record how app help pages were designed and built: what was asked, which
parts of slop (app verbs, the verb cache, the MCP door) and of its
dependencies (go-go-goja's jsverbs, Glazed's help system) they build on,
which decisions were taken and why, and how each part was checked.

## Step 1: Reading the verbs path and Glazed's help, writing the guide

I read how an app's verbs get from its tree to a command line (manifest,
`app.verbs`, the CLI cache, `appverbs.Execute`), how a verb's long help is
produced in jsverbs, how `slop help` uses Glazed's help system, and how the
other doors (app.verb, app.tools, MCP) see app verbs. The outcome is the
intern-level design and implementation guide
(`design-doc/01-app-help-pages-design-and-implementation-guide.md`), twelve
tasks, and the guide on reMarkable.

The decisive findings: (1) the per-call cobra tree that `Execute` builds is
plain cobra, not slop's Glazed-rendered root, so `slop pb kitchen help`
fails today and links from `--help` are just text appended to `Long`;
(2) whatever travels in the `app.verbs` answer is cached per
`app@snapshot`, follows pinned aliases and is read from disk for folder
aliases, which makes it the right carrier for pages; (3) Glazed's section
parser panics on wrong types and ignores unknown keys, so app pages (written
by any author, parsed by the server and every CLI) need a strict parser of
their own that keeps Glazed's format.

### Prompt Context

**User prompt (verbatim), first message:** "Also, do we have a way in jsverbs to provide help documentation (say from md files the same way we can use glazed help system or so). So that we can provide good agentic doc to OG with the CLI itself?"

**User prompt (verbatim), second message, after the lead agent answered:** "perfect, create a new ticket for the jsverbs docs part, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
 Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

You can run in parallel"

**Brief from the lead agent (summary, not verbatim):** own SLOP3-054 end to end; verify the lead's findings about jsverbs long help; the sketch (manifest key, app.verbs carries pages, `help`/`help <slug>`/search, `--help` links, agents' doors, Pinboard-style example app, docs) is a starting point to improve or argue against; do not touch `apps/tap` or the SLOP3-052 worktree, but say how Tap would move; ticket docs to main (own paths only), code on `task/slop3-054-app-help` in `slop-worktrees/slop3-054`; e2e on a scratch port (not 18371).

**Assistant interpretation:** Write the guide, upload it, then build app help pages with tests, help pages, an example app on main, an e2e check, a PR, and this diary.

**Inferred user intent:** OG (and any agent that drives an app only through its CLI) should find an app's concepts, workflows and references from the CLI itself, shipped and versioned with the app, without each app writing its own help library as Tap did.

### What I did

- Read `pkg/apps/manifest.go` (`Slop`, `Verbs`, `Parse`), `pkg/commands/appverbs.go` (`verbSources`, `verbFiles`, `runVerb`, `tools`), `pkg/appverbs/appverbs.go` (`Source`, `Fetch`, `readCached`/`writeCached`, `Scan`, `Execute`, `argumentHelp`, `strictVerbGroups`, `noteLists`), `pkg/appverbs/folder.go`, `pkg/appverbs/remote.go`, `cmd/slop/cmds/appverbs.go` (`runOn`, `runAlias`, `noVerbs`, `appGuide`), `cmd/slop/cmds/alias.go` (`sourceDigest`, `readInstalled`), `cmd/slop/cmds/root.go` (`setupHelp`), `pkg/doc/doc.go`, `pkg/doors/mcp/mcp.go`, `pkg/kernel/apps.go` (`Running`, `manifest`), `pkg/client/folder.go` (`Push`, `ReadDir`), `pkg/commands/files.go` (`files.push`).
- Read jsverbs (`scan.go` `handleDocTemplate`, `finalizeVerbs`, `finalizeVerb`, `handlePackage`; `goja_parser.go`; `model.go`) and Glazed's help (`help.go`, `model/parse.go`, `model/section.go`, `render.go`, `cmd/cobra.go`, `store/store.go`).
- Read the help pages `building-an-app-playbook`, `using-app-verbs`, `app-manifest`, `app-verbs` (tutorial), and SLOP3-053's design doc, diary and e2e scripts.
- Read Tap's `app.json`, `verbs/api.js`, `verbs/lib/help.js` and verb list on `task/slop3-052-tap` with `git show` (read only).
- Built the baseline binary from `origin/main` (44ca0a06) into the scratchpad, and ran `slop-base help app-verbs`, `slop-base help --topic app-verbs`, `slop-base app --help`, `slop-base verbs --help`.
- Probed today's `help` under a store with a throwaway test (`pkg/appverbs/zz_probe_test.go`, deleted after).
- `docmgr ticket create-ticket --ticket SLOP3-054 …`, `docmgr doc add` (design doc, diary), twelve `docmgr task add`.
- Wrote the guide; uploaded it: `remarquee upload bundle design-doc/01-app-help-pages-design-and-implementation-guide.md --name "SLOP3-054 App help pages design guide" --remote-dir "/ai/2026/12/18/SLOP3-054" --toc-depth 2 --non-interactive` → `OK: uploaded SLOP3-054 App help pages design guide.pdf -> /ai/2026/12/18/SLOP3-054`.

### Why

- **`slop.docs`, not `slop.verbs.docs`** (the lead's sketch): pages document the app (its data, its actor actions for `slop call`), and an app with an actor and no verbs gains as much. Recorded as D2 in the guide, with what it would take to switch.
- **Pages in `app.verbs`** rather than only fetched on demand: one transfer per snapshot (cached), local `--help` links and search, pinned aliases keep matching pages, folder aliases can preview before a push. `app.docs` serves MCP and `slop app docs` (D3).
- **Raw markdown when piped**: `slop help app-verbs | head` showed glamour's `notty` style turning `__verb__` into bold "verb" and re-wrapping lines; agents read markdown as written (D6).
- **Search in Go over pages and verbs**, not Glazed's SQLite DSL: agents want the matching lines and the verb that does the thing (D8).
- **Push refuses, server tolerates** (D7): `slop push` has no app-specific checks today, and the server must survive older CLIs and other writers, so a bad page is left out with a reason, never breaking verbs.

### What worked

- The probe of today's behaviour:

  ```text
  err=unknown command "help" for "slop pb kitchen": its verbs are board, clip, coll (slop pb kitchen --help)
  ```

- `slop-base app --help` lists `verbs`, `tools`, `status`…: every server verb is a CLI command, so `app.docs` will be `slop app docs` with no CLI code.
- Server-side unknown keys under `slop` are ignored (`apps.Parse` decodes into a struct; `rt.ParseManifest` only checks capabilities), so `slop.docs` in Pinboard's `app.json` is safe on older servers.

### What didn't work

- `docmgr task add` in a loop of twelve ran past the 120 s tool timeout (each call is slow in this repository of 64 tickets) and finished in the background; all twelve tasks were written.

### What I learned

- The lead's note said a verb's long help can also come from "a JSDoc comment on the verb's function". In this go-go-goja version (`v0.10.8-0.20261108231830-9d7ede7027c7`) the goja parser path sets `fn.Doc` only from `doc` blocks (`finalizeVerbs`, `scan.go:414`); `goja_parser.go` reads no comments. So there are two sources, `long:` and `doc` blocks. The guide says so (3.6).
- `__package__({short, long})` is parsed but its `short`/`long` are not used for a group's help (groups say "All commands for clip").
- `slop push` does not parse `app.json`; a bad manifest is found when a store first uses the snapshot (`Kernel.manifest`), and shows as "broken".
- Glazed's `ParseSectionFromMarkdown` uses unchecked type assertions (`title.(string)`), hence `pkg/doc/doc.go`'s `recover`.
- `slop verbs` lists the CLI's server verbs (built in), not app verbs.

### What was tricky to build

- Nothing built yet. The design question that took longest was the cache: an `apps/<app>@<n>.json` written by an older CLI has no `docs` key, and `unchanged: true` makes the CLI trust it, which would hide the pages until the next push. A cache format marker written by the CLI (`format: 2`, older entries refetched once) fixes it without changing the server's answer for older CLIs.

### What warrants a second pair of eyes

- D2 (`slop.docs` vs `slop.verbs.docs`) and D7 (refusing the whole push for one bad page) are the two decisions a reviewer may want otherwise.
- The pinned alias digest: adding pages to `sourceDigest` only when there are any keeps old installed copies valid.

### What should be done in the future

- Filter control characters in verb `short`/`long`/field help too (they reach the terminal unfiltered today).

### Code review instructions

- Read the guide's sections 5 and 6; they are the contract the code follows.

### Technical details

- Limits: 100 pages, 2 MiB in all (the verb files' are 200 files, 2 MiB).
- Slug: `^[a-z0-9][a-z0-9-]{0,63}$`. `SectionType`: GeneralTopic, Example, Application, Tutorial.
- Baseline binary: `/tmp/claude-1000/s/285564050643/scratchpad/e2e/slop-base` (origin/main 44ca0a06).

## Step 2: pkg/apphelp and the manifest key

I wrote the page package first, because every other part (server, CLI,
push check) uses it: a strict parser of Glazed front matter, `Load` (a set
of pages, duplicates and bad pages left out with a reason), `Check` (the
push's check: limits plus `Load`), `Search` with a small `Doc` scorer that
the verbs' search reuses, `About` (pages linked to a verb path), `Nearest`
(did you mean), and the glob rules. Then `slop.docs` in `apps.Parse`.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build section 6 step 1 and 2 of the guide.
**Inferred user intent:** One definition of a page, shared by every door.
**Commit (code):** `17b3d68a` — "SLOP3-054: pkg/apphelp (app help pages: strict Glazed-front-matter parser, Load, Check, Search, About) and slop.docs in the manifest"

### What I did

- `pkg/apphelp/apphelp.go`: `Parse` reads the front matter as a `yaml.Node`, so each error names the file's line; unknown keys, a key given twice, wrong kinds (scalar vs list), `Order` not `!!int`, booleans not `!!bool`, bad slug, missing title, unknown `SectionType`; CRLF normalised, BOM dropped; any control character other than tab (C0, DEL, C1 such as U+009B CSI) refused with its line.
- `pkg/apphelp/apphelp_test.go`: 8 tests (good page, CRLF/BOM, 19 refusals, order and duplicates, Check and limits, globs, topic/About/search, long line cut).
- `pkg/apps/manifest.go`: `Slop.Docs []string`, validated with `apphelp.ValidGlob`; `pkg/apps/docs_test.go`.

### Why

- `yaml.Node` rather than `map[string]any`: line numbers in every error, and the node kind tells a list from a scalar without guessing.
- C1 controls are refused too: U+009B is a one-character CSI on some terminals.

### What worked

- `go test -tags sqlite_fts5 ./pkg/apphelp ./pkg/apps` → `ok` (after the two fixes below).

### What didn't work

- `go build ./pkg/apphelp` → `pkg/apphelp/apphelp.go:118:38: invalid BOM in the middle of the file`: the Write tool turned `"﻿"` in my source into the literal character. Replaced with `"\xef\xbb\xbf"`.
- `TestTopicAboutSearch` → `apphelp_test.go:201: Search(about): 2`: my expectation (3) was wrong; only the two pages the `file()` helper writes say "About". Fixed the test.

### What I learned

- yaml.v3 reads a bare `on` as a string (YAML 1.2), so the trap `pkg/doc/doc.go` documents for Glazed's parser does not apply to app pages; a test pins it.

### What was tricky to build

- Search lines: a line must not be shown twice, and code fences (```` ``` ````) are never a useful line. The scorer ranks candidate lines by how many words they hold, dedupes by whitespace-collapsed text, keeps three, then restores document order.

### What warrants a second pair of eyes

- The refusal of unknown keys is stricter than Glazed. A page copied from a Glazed project with an extra key fails the push with the key's name; that is intended (typos), but it is a deliberate difference.

### What should be done in the future

- N/A.

### Code review instructions

- `pkg/apphelp/apphelp.go` top to bottom; `go test -tags sqlite_fts5 ./pkg/apphelp ./pkg/apps`.

### Technical details

- Slug `^[a-z0-9][a-z0-9-]{0,63}$`; limits 100 pages, 2 MiB; scores: slug/title 10, short/topics/commands 5, content lines 1 each up to 5, per word; a word found nowhere drops the page.

## Step 3: Pages through app.verbs, app.docs, the help word, the cache, the push check

This step built the path a page takes from the snapshot to the terminal,
and the doors beside it: `app.verbs` sends the pages, `app.docs` serves
them parsed, `Source` and its cache carry them, `FolderSource` reads them,
`Execute` adds the `help` word and the `--help` links, `Client.Push` checks
them, and the MCP door's instructions name `app_docs`. Unit tests for the
CLI side (`pkg/appverbs/help_test.go`) and the push check came with it.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Guide section 6 steps 3–7.
**Inferred user intent:** OG reads pages where it already runs the verbs.
**Commit (code):** `df4a0a25` — "SLOP3-054: app help pages served and shown: …"; `8007d9f4` — "SLOP3-054: apphelp search shows each matching line once"

### What I did

- `pkg/commands/appverbs.go`: `AppVerbsOut.Docs`, `DocsProblem`; `verbSources(…, docs bool)` (pages for `app.verbs`, not for `app.verb`); an app with pages and no verbs is answered, with the `have`/`unchanged` exchange; `docFiles` (sizes summed from `store.File.Size` before reading; over a limit: no pages and the reason); `app.docs` (`AppDocsIn{Store, Slug, Search, Topic}`, `AppDocsOut`, `AppDocEntry`).
- `pkg/appverbs/appverbs.go`: `Source.Docs`, `DocsProblem`, `Format`; `cacheFormat = 2` written by `writeCached`, required by `readCached`; `Scan` calls `reservedHelp`; `Execute` builds an `appHelp` and adds the command after `noteLists`.
- `pkg/appverbs/help.go` (new): `loadPages` (also `Commands` entries that name no verb), `reservedHelp`, the `help` command (`--search`/`-s`, `--topic`; slug, else verb words via `parent.Find`, else the nearest slug), `list`, `show` (raw unless stdout is a terminal, then `help.RenderToMarkdown`), `search` (pages, then verbs scored with `apphelp.Doc`), `link`.
- `pkg/appverbs/folder.go`: `slop.docs` read from the folder's `app.json`; bad globs become `DocsProblem`.
- `cmd/slop/cmds/appverbs.go`: `noVerbs(store, src, rest)` lets `help`, `--help`, `-h` through for an app with pages; `cmd/slop/cmds/alias.go`: `sourceDigest` adds the pages.
- `pkg/client/folder.go`: `CheckDocs` in `Push`; `pkg/client/docs_test.go` (an `httptest` server counts requests: zero on refusal).
- `pkg/doors/mcp/mcp.go`: one sentence in `instructions`.

### Why

- The help command sits on `parent` (the store word), the only command a `slop pb kitchen help` line reaches; cobra's own `help` is on the throwaway `top`.
- `--search` joins the words after it, because agents type `help --search remove a tag` without quotes.

### What worked

- `go test -tags sqlite_fts5 ./pkg/appverbs ./pkg/apphelp ./pkg/client ./pkg/apps` → all `ok`.

### What didn't work

- `go build ./...` → `cmd/slop/cmds/alias.go:243:37: not enough arguments in call to noVerbs`: `stage` (pinned alias install) calls it too; it passes `nil` (a pinned alias of an app without verbs stays refused).
- `go build ./...` → `pkg/client/folder.go:163:64: newline in string`: a `\n` in a Python heredoc became a real newline inside the Go string. Fixed with `\\n`.
- `TestHelpSearchPagesAndVerbs` printed `<id>  The clip's id (clip:…)` twice per verb: an argument's help is in the verb's long help already (`argumentHelp`) and I added the fields' help again. The verb search now adds only flags' help and drops the line equal to `short`; the scorer dedupes lines (`8007d9f4`, a separate commit because I had not staged `apphelp.go` with `df4a0a25`).

### What I learned

- `parent.Find(args)` on a non-root cobra command returns the command itself with the unknown words, not an error; the help command checks `target != parent && len(rest) == 0`.

### What was tricky to build

- The order inside `Execute`: `strictVerbGroups` gives the store word a `RunE` whose error lists the verbs; `unknownVerb` already skips a child named `help`, so adding the command after it keeps that list clean. `link` runs after `noteLists`, so "Help pages:" is the last block of a verb's `--help`.

### What warrants a second pair of eyes

- `docFiles` trusts `store.File.Size` for the 2 MiB limit before reading.
- `noVerbs` now lets `--help` through for an app with pages and no verbs; `Execute` then shows a store word with only `help` under it.

### What should be done in the future

- N/A.

### Code review instructions

- Start at `Execute` in `pkg/appverbs/appverbs.go`, then `pkg/appverbs/help.go`; then `verbSources`/`docFiles`/`docs` in `pkg/commands/appverbs.go`; then `CheckDocs`.
- `go test -tags sqlite_fts5 ./pkg/appverbs -run 'TestHelp|TestFetchRefetches|TestFolderSourceDocs' -v`.

### Technical details

- Over-limit text: `<app> ships more than 100 help pages: none are served`.
- Push refusal: `invalid_argument: app.json's slop.docs: N help pages do not load:\n  <path>: <why>…\nNothing was pushed. Fix the pages (slop help app-help-pages), or leave them out of slop.docs`.

## Step 4: Pinboard's pages, written from a local server

I started a local server (`scripts/01-serve.sh`, port 18394, state in my
scratchpad), pushed Pinboard and made a board `kb1` titled Kitchen
(`scripts/02-setup.sh`), ran every command the pages show, then wrote
`apps/pinboard/docs/{overview,collections,recipes}.md` from the real
output and added `"docs": ["docs/*.md"]` to Pinboard's `app.json`.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** One example app on main that exercises the feature.
**Inferred user intent:** Pages an agent can copy commands from.
**Commit (code):** `2db9014d` — "SLOP3-054: Pinboard ships three help pages (overview, collections, recipes) under slop.docs, every command run on a local server"

### What I did

- Ran `clip add/ls/tag`, `coll insert/ls/query` (`--where` each operator, `--order-by --desc`, `-o json`, `--format csv`), `board describe/log/ask-json`, a `while read` loop of `clip add`, a `jq` retag loop, and the error cases.
- Wrote the pages with the glazed-help-page-authoring conventions (no top `#` heading, troubleshooting table, See Also as commands).

### Why

- Pinboard is on main, small, and already has an alias and a `slop help pinboard` page, so the app pages can stay about using it from the CLI.

### What worked

- After the push: `slop pb Kitchen help`, `--help` links, `help collections`, `--search contains` and `slop app docs kb1 --search "remove tag"` all answered as designed on the first try.

### What didn't work

- `board ask-json` → `error: unavailable: this board's agent is off: an admin must allow sample for the pinboard app`. `slop policy set pinboard sample @member on` and `slop llm set @member on` turned it on (fake model).
- A first overview draft said "Three verbs print text … and nothing else prints when a verb returns nothing": garbled; two verbs print text. Rewritten.

### What I learned

- `--where 'name~Soup'` matches "Lentil soup": `~` ignores case. `--where 'minutes<'` returns no rows and no error. A collection that does not exist answers no rows, no error. These went into the collections page's troubleshooting.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- The ids and timestamps in the pages are from the local run (`clip:b5odqbcjj8`, `1797631284020`); they are examples.

### What should be done in the future

- N/A.

### Code review instructions

- `slop pb <board> help`, then each page; compare with `apps/pinboard/verbs/*.js`.

### Technical details

- Server: `slop serve --local --llm fake --config $HELP_TEST/server/server.yaml --pidfile …` on 127.0.0.1:18394; CLI isolated with `XDG_CONFIG_HOME` and `SLOP_CREDENTIALS` under `$HELP_TEST`.

## Step 5: Host tests, failing without the change, the full suite and lint

Server-level tests went into `pkg/host/apphelp_test.go`. Two tests were
shown to fail without their change. The full suite passed except for one
environmental failure, and lint found one issue in my code.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Tests for parsing, validation, the server response and the CLI, shown to fail without the change where meaningful.
**Inferred user intent:** Confidence that the feature works and stays working.
**Commit (code):** `b957b75c` — "SLOP3-054: host tests: …"

### What I did

- `TestAppHelpPages` (pushed Pinboard: `app.verbs` docs, `have`→`unchanged` with no docs, `app.docs` list order/no content, slug, `not_found` with "did you mean", search with lines, topic, no access for Dave) and `TestAppHelpPagesTolerated` (an app pushed through the API with a bad page and a duplicate slug, pages without verbs, 101 pages over the limit, an app without `slop.docs`).
- Without the format check in `readCached`: `help_test.go:227: old entry: <nil> 0 [app.verbs {"have":"pinboard@3","store":"s-1"}]` (FAIL). Without `CheckDocs` in `Push`: `docs_test.go:39: pushed: <nil>, 1 calls` (FAIL). Both restored with `git checkout`.
- `go test -tags sqlite_fts5 ./...` and `make lint` in the background.

### Why

- The two reverts are the checks whose absence would not show otherwise: an old cache silently hiding pages, and a push that silently sends bad pages.

### What worked

- Host tests passed on the first run (`--- PASS: TestAppHelpPages (0.47s)`, `--- PASS: TestAppHelpPagesTolerated (0.33s)`).

### What didn't work

- `go test ./...` → `--- FAIL: TestNoWalkOutsideAWorkTree … cliconfig_test.go:79: default "here" from [/tmp/TestNoWalkOutsideAWorkTree…/002/.slop.yml …/sub/.slop.yml], want only the current directory's file`. Cause: an empty `/tmp/.git` directory (Dec 12, not mine) makes `/tmp` look like a work tree. `TMPDIR` inside my scratchpad failed the same way (it is under `/tmp`); `TMPDIR=/dev/shm/slop3-054-tmp go test ./pkg/cliconfig` → `ok`. Left `/tmp/.git` alone.
- `make lint` → 50 issues, exit 2; in files this branch changed: `cmd/slop/cmds/appverbs.go:118` and `:570` (`nonamedreturns`, `takeFlags` and `RunUnknownAlias`, which predate this branch) and `pkg/apphelp/apphelp.go:159:10: ST1005: error strings should not end with punctuation or newlines` (mine: "… closed by a line ---"). Reworded (`6a31b56b`); `golangci-lint run` on the changed packages then reports nothing in the changed files.

### What I learned

- `make lint` is not clean on main (50 issues), so "lint passes" means "no findings in the changed files" here.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- N/A.

### What should be done in the future

- `TestNoWalkOutsideAWorkTree` could create its temp dirs under a directory it controls, or skip when `/tmp/.git` exists.

### Code review instructions

- `TMPDIR=/dev/shm/x go test -tags sqlite_fts5 ./pkg/host -run AppHelp -v`.

### Technical details

- N/A.

## Step 6: slop help pages, the end-to-end check, the PR, the guide as built

I wrote `slop help app-help-pages` (for authors) and updated
`using-app-verbs`, `app-manifest`, the `app-verbs` tutorial, the playbook's
step 9 (and its read-first table) and `pinboard`. Then the end-to-end
script `scripts/03-e2e.sh`, which found one real bug (the rendered page lost
`<topic>`). After the fix all 41 checks pass; PR #74 is open; the guide is
updated as built and uploaded again under a new name.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Docs in pkg/doc, e2e on a local server with scripts in the ticket, a PR, the guide as built.
**Inferred user intent:** The feature is documented where people and agents look, and proven on a real server.
**Commit (code):** `c56b2d33` — "SLOP3-054: help pages: app-help-pages (new), …"; `6a31b56b` — "SLOP3-054: help page footer commands in code spans (the terminal renderer dropped <topic>); error strings for lint"

### What I did

- `pkg/doc/topics/43-app-help-pages.md` (new); edits to `41-using-app-verbs.md` (a section "The app's help pages", cache note, MCP, three troubleshooting rows), `11-app-manifest.md`, `tutorials/04-app-verbs.md`, `12-building-an-app-playbook.md`, `applications/01-pinboard.md`. `go test ./pkg/doc/` → `ok`.
- `scripts/03-e2e.sh` (41 checks): the baseline binary's answer, list, `--help` links, page piped and at a pty (`script`), search, topic, unknown slug, verb words, `slop app docs` (list, slug, search), MCP (`initialize` instructions, `tools/list`, `tools/call app_docs`; the token read into a variable, never printed), a push refused for a typo with the snapshot unchanged, a folder alias showing the bad page on stderr, a pinned alias, an app with pages and no verbs, and the cache upgrade from the old binary. Transcript `scripts/03-e2e.out` (no tokens: `grep -cE "slp_|Bearer [A-Za-z0-9]|\"token\""` → 0).
- `git push -u origin task/slop3-054-app-help`; `gh pr create` → https://github.com/go-go-golems/slop-computer/pull/74.
- Stopped the server by its pidfile (pid 976474, `slop`).
- Guide: a "Status: built" section with the differences, real outputs in 5.6; uploaded as "SLOP3-054 App help pages design guide as built" (`OK: uploaded … -> /ai/2026/12/18/SLOP3-054`); the first upload is kept.

### Why

- A new name for the re-upload, so the first PDF (and any annotations on it) is not overwritten.

### What worked

- Baseline vs new: `slop-base pb Kitchen help` → `unknown command "help" for "slop pb Kitchen": its verbs are board, clip, coll (slop pb Kitchen --help)`; the new binary lists the three pages.
- Cache upgrade: `slop-base` wrote `pinboard@2.json` in a fresh `XDG_CONFIG_HOME`; the new binary with the same directory listed the pages (refetched once).

### What didn't work

- First e2e run: `FAIL: wanted [Collections and queries] in: ]11;?\[6n]11;?\[6n…`. Glamour asks the terminal for its background (OSC 11, then a cursor report) and styles each word separately, so the plain phrase is not in the raw bytes. The script now strips CSI and OSC sequences before checking.
- The same run showed the rendered footer as `Topics: collections, queries (slop pb Kitchen help --topic )`: glamour read `<topic>` as an HTML tag. The footer's commands are now code spans (`6a31b56b`), in both piped and rendered output; the unit test and the e2e check `slop pb Kitchen help --topic <topic>` survive rendering.

### What I learned

- Anything printed through glamour needs `<…>` inside code spans; `setupHelp`'s `mdEscape` exists for the same reason in slop's own help.

### What was tricky to build

- The pty check: `script -qec` gives the CLI a terminal; the output then holds escape sequences; reading it needs `sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\x1b\][^\x07\x1b]*\(\x07\|\x1b\\\)//g'`.

### What warrants a second pair of eyes

- D2 (`slop.docs`) and D7 (refusing the whole push) remain the two decisions to confirm.

### What should be done in the future

- Tap (SLOP3-052) moves its prose and `api show`/`api search` into `apps/tap/docs/` (guide section 7).
- Filter control characters in verb `short`/`long` too.

### Code review instructions

- PR #74. Run the e2e: build both binaries (`go build -tags sqlite_fts5 -o $HELP_TEST/slop ./cmd/slop` on the branch, `$HELP_TEST/slop-base` on main before the merge), `01-serve.sh &`, `HELP_APP=<branch>/apps/pinboard 02-setup.sh`, `HELP_APP=… 03-e2e.sh`, then `kill "$(cat $HELP_TEST/server/server.pid)"`.

### Technical details

- E2E port 18394; `HELP_TEST` was `/tmp/claude-1000/s/285564050643/scratchpad/e2e` (scratch, not kept).
