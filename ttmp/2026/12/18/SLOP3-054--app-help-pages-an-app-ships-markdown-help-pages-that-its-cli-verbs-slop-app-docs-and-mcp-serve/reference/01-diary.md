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
LastUpdated: 2026-12-18T17:40:00-05:00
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
