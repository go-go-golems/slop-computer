---
Title: Diary
Ticket: SLOP3-038
Status: active
Topics:
    - slop
    - cli
    - config
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T16:35:20.800651055-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Write an intern-level analysis, design and implementation guide for three CLI changes: named remotes (several slop servers, one token each), per-directory configuration files found by walking up to the git root, and a registry of app verbs that can be installed from a remote store or a local folder, every verb staying scoped to one store on one server. Store it in this ticket and upload it to reMarkable. No code in this ticket yet.

## Step 1: Research: the CLI's servers and tokens, app verbs, and glazed's config plans

The question came out of a conversation about installing app verbs locally. The user decided that everything stays store-scoped, that the CLI must manage several remote servers (and so several tokens), and that settings should also come from per-directory files looked up hierarchically up to the git root, pointing at clay or glazed for existing code. This step read the current CLI and found the existing configuration machinery.

The machinery exists in glazed, not clay: `glazed/pkg/config` (in v1.4.3, which slop already requires) has a layered `Plan` with system, user, repo (git root) and working-directory sources, and two go-go-golems tools use it with a committed `.<app>.yml` and a personal `.<app>.override.yml`. It discovers the git root and the working directory only, not the directories between them. The reading also confirmed two defects that several servers make visible: aliases forget their server, and every login moves the default server.

### Prompt Context

**User prompt (verbatim):** "create new docmgr ticket, also allow loading settings / configured remote and all that from a .sloprc and .sloprc.local or something so that we can configure things per directory (look it up hierarchically / git root, I think we have code for omething like that in ../go-go-golems/clay or something like that? or maybe there's better solutions).

Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable."

**Earlier decisions it builds on (verbatim):** "every stays store scoped, athough we should be able to manage different slop remote servers too. How does thta change your design (and potentially slop the CLI as it is right now, since we now prob need to manage multiple tokens)"

**Assistant interpretation:** One ticket and one guide covering remotes, per-directory config files and the app-verb registry, for a reader new to slop; reMarkable upload.

**Inferred user intent:** Work with several slop servers from one CLI, let a repository declare which server and which app verbs it uses, and install app verbs explicitly, without widening what a verb may touch.

### What I did

- Read `pkg/client/client.go` at `task/slop3-030-chat-app` (`e67950e5`): `Credentials{Version, Default, Servers map[url]Login}`, `CredentialsPath` (`$SLOP_CREDENTIALS`), `Resolve(server)` (flag, `$SLOP_SERVER`, the file's default; `$SLOP_TOKEN` overrides the token).
- Read `cmd/slop/cmds/auth.go`: `saveLogin` sets `creds.Default = server` on every login and pairing.
- Read `cmd/slop/cmds/appverbs.go`: `verbsDir(server)` (one cache directory per normalized server URL, SLOP3-017 F5), `knownAliases()` (merges every server's `aliases.json` into one map), `aliasInfo{App, Type, Title}` (no server), `runAppVerbs` (resolves the server with `resolve()`, then `resolveBoard`).
- Read `pkg/appverbs/appverbs.go`: `Source`, `Fetch(c, store, cacheDir)` (`stores/<store>` holds the `app@snapshot` last seen; `apps/<app@snapshot>.json` the files; `app.verbs` with `have` answers `unchanged`), `Execute`, `Board`, `Module` (the `slop` module scoped to one store).
- Read `pkg/commands/appverbs.go`: `app.verbs` needs view on the store, serves the verb files of the snapshot the store runs (`K.Running`), read as the platform, so the app's own store may be private.
- Read `pkg/apps/manifest.go` (`Verbs{Alias, Include, Title}`) and `pkg/doc/topics/41-using-app-verbs.md` ("Each server has its own cache directory, so the same alias may mean different apps on different servers").
- Searched clay and glazed for upward discovery: found `glazed/pkg/config/plan.go` and `plan_sources.go` (`NewPlan`, `WithLayerOrder`, `WithDedupePaths`, `SystemAppConfig`, `XDGAppConfig`, `HomeAppConfig`, `GitRootFile`, `WorkingDirFile`, `ExplicitFile`, `Resolve`, `Explain`); confirmed the package is in `glazed@v1.4.3` in the module cache; found its users `sqleton/cmd/sqleton/config.go` (`.sqleton.yml`, `.sqleton.override.yml`) and `go-minitrace/pkg/minitracecmd/repositories.go` (`.go-minitrace.yml`, `.go-minitrace.override.yml`).
- Read SLOP3-034's design doc for the source grammar (`./`, `../`, `/`, `store:<store>[@<rev>][/<dir>]`), which is designed but not implemented.
- Counted the server-resolution call sites in `cmd/` and `pkg/`: 24 (`client.Resolve` or `resolve()`).

### Why

- The guide has to teach the current CLI before it can change it, and the per-directory files should use the configuration code the go-go-golems tools already share rather than a new loader.

### What worked

- The precedents were all in place: a layered plan in glazed, a naming convention in two tools, a per-server cache in slop, and a source grammar from SLOP3-034.

### What didn't work

- `git show $B:cmd/slop/cmds/appverbs.go` in zsh failed with `fatal: ambiguous argument 'origin/task/slop3-030-chat-appmd/slop/cmds/appverbs.go'`: zsh read `$B:c` as a history modifier. Rewritten as `"${B}:cmd/…"`.

### What I learned

- glazed's plan finds files at the git root and the working directory only; a monorepo with settings at both the root and an app directory needs every directory in between, which is one new discovery function.
- `app.verbs` cannot serve an older snapshot of an app; it serves what the store runs now. An installed copy therefore pins the snapshot it saw, and a `@rev` source would need read access to the app's own store (the SLOP3-034 path).

### What was tricky to build

- N/A (research).

### What warrants a second pair of eyes

- Whether to follow the ecosystem's `.override.yml` name or the requested `.local` meaning for the personal file (decided in the guide, section 5.2).

### What should be done in the future

- Write the guide (step 2).

### Code review instructions

- N/A (no code).

### Technical details

- Inspected revision: `task/slop3-030-chat-app` at `e67950e5`; glazed `v1.4.3` (slop's `go.mod`).

## Step 2: The guide: first draft, review notes, revision

I wrote the guide in one pass, then reread it as its only reader and recorded the problems before changing anything (`reference/02-first-draft-review-notes.md`). The second pass found four comprehension gaps and six technical errors. The most important was a contradiction: the precedence table let `--server` override an alias's server, while the alias section said an alias is bound to one server. The revision makes the binding strict: another server named by flag or environment is an error. That is the only way a pinned copy's code never receives another server's token.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The guide itself, revised once, in the ticket.
**Inferred user intent:** A document an intern can implement from.
**Commit (code):** N/A (documentation; ticket commit below)

### What I did

- Checked the three command names before writing: `slop __complete ''` lists the top-level commands (`actor alarm app auth … verb verbs whoami`, plus the learned aliases `grove` and `pb`); `verbs` is taken (it lists server verbs), `remote`, `config` and `alias` are free.
- Drafted the guide (chapters 1–11) in the scratchpad.
- Second pass: `reference/02-first-draft-review-notes.md` (C1–C4, T1–T6), then the revisions.
- Verified the corrected facts: Pinboard's `app.json` (`{"alias": "pb", "include": ["verbs/*.js"], "title": "board/meta"}`) and the start of `apps/pinboard/verbs/board.js` (the `describe` verb, now the guide's example); `HomeAppConfig` is `~/.<app>/config.yaml` (`plan_sources.go`); `resolveBoard`'s title fallback message.

### Why

- The strict alias binding (C3) follows from the user's decision that everything stays store-scoped: a store scope means nothing if the code can be pointed at a different server with that server's token.

### What worked

- Running the review as notes first: every note points at a passage, and each revision is one replacement.

### What didn't work

- My first verb-file example (`__verb__("ls", { short: … })` around a `docs.list` call) was guessed syntax; replaced by Pinboard's real `describe`.
- §4.1 first claimed the failure message is `no store "kitchen"`; for an alias with a title document, `resolveBoard` searches by title and answers `none of your pinboards is called "kitchen"`.

### What I learned

- `slop __complete ''` on this machine shows the problem of section 4.1 directly: `grove` (local server) and `pb` (staging) are both top-level commands whatever the default is.

### What was tricky to build

- Keeping one story through the document after the C3 change: the precedence table, the alias section, the pseudocode (`runAlias`), the implementation-plan step references and the risks all had to change together; a final grep found two stale "step 5" references and one helper (`MustURL`) not in the API.

### What warrants a second pair of eyes

- D2, the file names (`.slop.yml`, `.slop.local.yml` against the ecosystem's `.override.yml`).
- Whether learning follow aliases automatically should stay (section 10, open question).

### What should be done in the future

- Upload to reMarkable (step 3); then implementation in the phases of chapter 9.

### Code review instructions

- Read the guide top to bottom; then check sections 5.5, 5.6 and 8.3 against each other.

### Technical details

- Guide: `design-doc/01-remotes-per-directory-configuration-and-the-app-verb-registry-an-intern-s-guide.md`, about 6,600 words.

## Step 3: Upload

The guide went to reMarkable as one PDF; the ticket's documents pass `docmgr doctor` after adding the `config` topic to the vocabulary.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Deliver the guide to reMarkable.
**Inferred user intent:** Read and annotate it there.
**Commit (code):** N/A

### What I did

- `docmgr vocab add --category topics --slug config` (doctor had warned `unknown topics value(s): config`); `docmgr doctor --ticket SLOP3-038`: no errors or warnings.
- `remarquee upload bundle <guide> --name "SLOP3-038 Remotes Project Config and Alias Registry Intern Guide" --remote-dir /ai/2026/12/05/SLOP3-038 --toc-depth 2 --non-interactive`: `OK: uploaded SLOP3-038 Remotes Project Config and Alias Registry Intern Guide.pdf -> /ai/2026/12/05/SLOP3-038`.

### Why

- One document, so one PDF with a table of contents two levels deep.

### What worked

- The upload on the first attempt.

### What didn't work

- N/A.

### What I learned

- N/A.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- N/A.

### What should be done in the future

- Implementation, phase 1 (`pkg/cliconfig`), after the reviewer's answer on D2 (file names).

### Code review instructions

- N/A.

### Technical details

- reMarkable: `/ai/2026/12/05/SLOP3-038/SLOP3-038 Remotes Project Config and Alias Registry Intern Guide.pdf`.

## Step 4: The reviewer's two decisions

The reviewer settled both open points of step 2. The file names stay `.slop.yml` and `.slop.local.yml`. Aliases are no longer added automatically: `slop on <store>` prints the `slop alias add` command for an app's missing alias and writes nothing, and `slop on <store> --add-aliases` adds it. The guide now describes that throughout; the open question about automatic learning is gone.

### Prompt Context

**User prompt (verbatim):** "1. file names: your choice is better
2. slop alias add"

and, while I was editing: "2. add slop on --add-aliases"

**Assistant interpretation:** D2 accepted. Aliases are added only on request: by `slop alias add`, or by `slop on <store> --add-aliases`; plain `slop on` prints the command.
**Inferred user intent:** The list of top-level commands changes only when the person asks, with a one-flag shortcut for the common case.
**Commit (code):** N/A (documentation)

### What I did

- Guide, section 5.2: D2 marked accepted.
- Section 5.6: the follow row's "written by" (`slop alias add --app`, `slop on --add-aliases`); "Learning aliases" rewritten as "Aliases are added on request" (the stderr hint, `--add-aliases` taken out of the arguments by hand like `--server`, because `slop on` has `DisableFlagParsing`; the collision refusal moved into `slop alias add`); the rationale for the three kinds.
- Chapter 6: `slop on` (changed) and `slop on --add-aliases` (new). Section 7.2: `rememberAlias` and `aliases.json` go away. Section 7.3: the migration keeps today's aliases once, then aliases are added only on request. Chapter 9, phase 3, and chapter 10 (the open question removed).

### Why

- An alias is a top-level command; adding one silently whenever a store is opened is what produced the mixed `grove`/`pb` list of section 4.1.

### What worked

- The changes touched eight passages, found with one grep for "learn", `rememberAlias`, `aliases.json` and D2.

### What didn't work

- N/A.

### What I learned

- N/A.

### What was tricky to build

- `slop on` cannot declare `--add-aliases` as a cobra flag: everything after the store belongs to the verbs. `runAppVerbs` already takes `--server` out by hand; the new flag follows the same path.

### What warrants a second pair of eyes

- The one-time migration of existing `aliases.json` files still adds aliases without an explicit request (to keep today's commands working); the reviewer may prefer dropping them and letting `slop on` print the hint.

### What should be done in the future

- Implementation, phase 1, on a branch from `origin/main` (PR #63 is merged).

### Code review instructions

- Guide sections 5.6, 6 and 7.3.

### Technical details

- reMarkable: v2 of the guide, next to v1.
