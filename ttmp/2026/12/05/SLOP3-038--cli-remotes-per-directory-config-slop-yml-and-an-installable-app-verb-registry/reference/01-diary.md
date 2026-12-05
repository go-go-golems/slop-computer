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

## Step 5: Phase 1: `pkg/cliconfig`, `slop config show` and `slop config paths`

Implementation starts on a new branch, `task/slop3-038-cli-remotes`, in the worktree `slop-worktrees/slop3-038`, branched from `origin/main` after PR #63's merge. Phase 1 is the configuration package the other phases read from, and two commands that show what it found. Its tests passed on the first run, and the architecture rules now cover the new package.

### Prompt Context

**User prompt (verbatim):** "ok, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
**Assistant interpretation:** Implement the guide's five phases on a branch, a commit per phase or smaller, with this diary in investigation format.
**Inferred user intent:** The design working, reviewable step by step.
**Commit (code):** `2690786a` — "pkg/cliconfig: the CLI's configuration from the user file and .slop.yml/.slop.local.yml up to the git root; slop config show/paths (SLOP3-038)"

### What I did

- `git worktree add -b task/slop3-038-cli-remotes …/slop-worktrees/slop3-038 origin/main`.
- `pkg/cliconfig/cliconfig.go`: `ProjectFile`/`LocalProjectFile`; `Alias` (`Kind()`, `Folder()`, `PinnedStore()`), `File`, `Config` (`Origins`, `Files`); `UserPath` (`$SLOP_CONFIG`); `Candidates`; `projectDirs` (stat walk for `.git`, farthest first; outside a work tree only the current directory); `Load` (glazed `NewPlan` with `LayerUser` and `LayerRepo`, two `SourceSpec`s with discover functions); `ReadFile` (yaml.v3 `KnownFields(true)`, empty file allowed, the error names the file and the allowed keys); `RemoteURL`; `DefaultURL`; `NormalizeURL`; `UpdateUser` (temporary file and rename, mode 0600); `TreeDigest`.
- `pkg/cliconfig/cliconfig_test.go`: precedence through a nested tree, no walk outside a work tree, strict decoding (`token:`, a typo, an empty file), remote names and URL normalization, `UpdateUser`, the digest, alias kinds.
- `cmd/slop/cmds/config.go`: `slop config show` (rows of key, value, from) and `slop config paths` (rows of path, layer, found); registered in `root.go`.
- `internal/archtest/deps_test.go`: `pkg/cliconfig` added to `core`.
- `go vet`, `go test ./pkg/cliconfig/` (`ok`), `go test ./internal/archtest/` (`ok`), and `slop config paths -o table` from `apps/chat` in the worktree.

### Why

- Discovery as a glazed `SourceSpec` rather than a separate loader, so the plan's ordering and deduplication are the ones the other go-go-golems tools use.
- `config paths` does not call `Load`: it lists candidates with `os.Stat`, so it still works when a file does not decode, which is when it is needed.

### What worked

- All tests on the first run, for example the precedence test: default `yolo` from the root's `.slop.local.yml`, `remotes.local` from `apps/chat/.slop.yml`, the user file's `pb` kept, and `chat-dev`'s folder resolved against the root.
- `slop config paths` from `apps/chat` listed the user file, then `.slop.yml` and `.slop.local.yml` at the worktree root, `apps/` and `apps/chat/`.

### What didn't work

- My first `config.go` called `rootContext()`, which does not exist in `cmd/slop/cmds`; replaced by `context.Background()` before the first build. The editor kept showing the old `undefined: rootContext` and "not included in your workspace" diagnostics afterwards; the build and tests are clean.

### What I learned

- The worktree has a `.git` *file* (a git worktree), so the precedence test's `.git` directory and the real worktree exercise both forms of the stop condition.

### What was tricky to build

- Strict YAML and an empty file: `yaml.Decoder.Decode` returns `io.EOF` for an empty document, which must be an empty `File`, not an error.

### What warrants a second pair of eyes

- `UpdateUser` writes with mode 0600 although the file holds no secrets; it shares `~/.config/slop` with `credentials.json`, and 0600 costs nothing.

### What should be done in the future

- Phase 2: remotes and server resolution.

### Code review instructions

- `pkg/cliconfig/cliconfig.go` (`projectDirs`, `Load`, `merge`, `ReadFile`), then the tests.
- `GOWORK=off go test -count=1 ./pkg/cliconfig/ ./internal/archtest/`

### Technical details

```text
$ slop config paths -o table      (in slop3-038/apps/chat)
PATH                                            FOUND  LAYER
…/none.yaml ($SLOP_CONFIG)                      false  user
…/slop3-038/.slop.yml                           false  project
…/slop3-038/.slop.local.yml                     false  project
…/slop3-038/apps/.slop.yml                      false  project
…                                               …
```

## Step 6: Phase 2: remotes, server resolution, a default that stays put

Every command that resolves a server now goes through `client.ServerURL`: the flag, then `$SLOP_SERVER` (each a remote name or a URL), then the configuration files' default, then `credentials.json`'s. A login sets the default only on a machine that has none. `slop remote add|ls|rm|default` manage the names. The resolution tests passed on the first run; the CLI tests failed to build once, on a helper name that already existed in the package.

### Prompt Context

**User prompt (verbatim):** see Step 5.
**Assistant interpretation:** Phase 2 of the guide (sections 5.4 and 5.5).
**Inferred user intent:** Several servers by name, and logins that do not redirect later commands.
**Commit (code):** `42bba017` — "Remotes: --server and $SLOP_SERVER take a remote name, a .slop.yml can set the default, a login no longer moves it (SLOP3-038)"

### What I did

- `pkg/client/client.go`: `Credentials.LoginKey` (exact key, else a key that normalizes to the URL); `Resolve` loads the configuration for the working directory and calls `ResolveWith`; `ServerURL(cfg, server)` implements the precedence; the error with no server names `slop remote add` and `slop remote default`.
- `cmd/slop/cmds/auth.go`: login resolves its server with `ServerURL` (names, the default) and, when a name or a default chose it, prints `Logging in to <url> (remote X from <file>)` first; `saveLogin` drops older keys of the same server and sets `creds.Default` only if it is empty and no configuration file sets a default; `printDefault` after login and pairing; `auth status` marks the effective default; `logout` finds the login with `LoginKey`.
- `cmd/slop/cmds/remote.go`: `remote add` (name `^[a-z][a-z0-9_-]{0,39}$`, `http(s)://` URL, a different URL under the same name is a conflict), `remote ls` (named remotes, then logins no remote names, each with its login: email or name, scopes, expiry), `remote rm` (refused while a user-file alias uses it, or when a project file names it), `remote default` (warns when a project file's default still wins here).
- Tests: `pkg/client/client_test.go` (`TestResolveWithRemotes`: user and project defaults, names and URLs, `$SLOP_SERVER`, `$SLOP_TOKEN`, an old login's un-normalized key, an unknown name, the credentials fallback); `cmd/slop/cmds/remote_test.go` (`TestRemoteCommands`, `TestRemoteRowHidesTheToken`, `TestLoginKeepsTheDefault` with two local servers); `cmd/slop/cmds/main_test.go` (`TestMain`: temporary `SLOP_CONFIG` and `SLOP_CREDENTIALS`, no `SLOP_SERVER`/`SLOP_TOKEN`).
- `go test ./pkg/client/` (`ok`), `go test ./cmd/slop/cmds/` (`ok … 20.284s`); a manual run with temporary files: `remote add` twice, `remote default yolo`, `remote ls -o table` and `config show -o table` in a directory whose `.slop.yml` says `default: local`.

### Why

- `credentials.json` keeps its format and its `default`: logins made before this change keep working, and a person who never adds a remote sees no difference except that a second login no longer takes over.

### What worked

- `TestLoginKeepsTheDefault`: two `--local` logins to two servers leave the first as the default; with a configured default, a first login leaves `credentials.json`'s empty.
- The manual run: in the project directory `remote ls` marks `local` as the default and `config show` gives the `.slop.yml` as its origin; outside it, `store ls` went to `yolo`.

### What didn't work

- `go vet ./cmd/slop/cmds/`: `run redeclared in this block … refs_test.go:44:6: other declaration of run`. My test helper had the name of an existing one; renamed to `runQuiet`.

### What I learned

- The manual `store ls` outside the project reached the real staging server (`error: unauthenticated: sign in, or send Authorization: Bearer <token>`): with an empty temporary credentials file no token was sent, but a manual check of resolution should use a remote that points nowhere.

### What was tricky to build

- Isolation: once `Resolve` reads `~/.config/slop/config.yaml`, every test in `cmd/slop/cmds` depends on the developer's file. `TestMain` points `SLOP_CONFIG` and `SLOP_CREDENTIALS` at an empty temporary directory for the whole package; individual tests override with `t.Setenv`.

### What warrants a second pair of eyes

- `slop auth login` without `--server` now logs in to the default server instead of failing with `--server is required the first time`; with no default anywhere the error says how to name one.
- `saveLogin` reads the configuration to decide about the default; a configuration file that does not decode makes it set no default rather than fail the login.

### What should be done in the future

- Phase 3: aliases bound to their remote.

### Code review instructions

- `pkg/client/client.go` (`ServerURL`, `ResolveWith`, `LoginKey`), `cmd/slop/cmds/auth.go` (`saveLogin`, `printDefault`, `serverOrigin`), `cmd/slop/cmds/remote.go`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./pkg/client/ ./cmd/slop/cmds/`

### Technical details

```text
$ slop remote ls -o table          (in a directory whose .slop.yml says default: local)
NAME   URL                              DEFAULT  FROM              LOGIN
local  http://slop.localhost:18300      true     …/config.yaml     none: slop auth login --server local
yolo   https://slop.yolo.scapegoat.dev  false    …/config.yaml     none: slop auth login --server yolo
```

## Step 7: Phase 3: aliases bound to their server, added on request

The alias registry exists: `slop alias add|ls|rm`, alias commands built from the configuration files, each running only on its remote, `slop on` printing the `slop alias add` command (or adding it with `--add-aliases`), and the one-time migration of the old `aliases.json` files. A test with two local servers, each running Pinboard, shows the change that matters. With the default on server two, `slop pb kitchen board describe` runs on server one, where `pb` belongs; `--server two` and `SLOP_SERVER=two` are refused.

### Prompt Context

**User prompt (verbatim):** see Step 5.
**Assistant interpretation:** Phase 3 of the guide (section 5.6, follow aliases; chapter 6 commands; section 7.3).
**Inferred user intent:** Aliases that cannot be confused between servers, and no commands added behind the person's back.
**Commit (code):** `7af2a2b1` — "Aliases bound to their server and added on request: slop alias add|ls|rm, slop on --add-aliases, the aliases.json migration (SLOP3-038)"

### What I did

- Rewrote `cmd/slop/cmds/appverbs.go`: `aliasInfo`, `knownAliases`, `rememberAlias` removed; `addAppCommands` adds `on` and one command per configured alias (skipping built-in names, which it records in `builtinNames`), runs `migrateAliases` first, and turns aliases off with one stderr line if a configuration file does not decode; `takeFlags` takes `--server` and `--add-aliases` out of verb command lines; `runOn`; `runAlias` (resolves the alias's remote, refuses another server named by flag or environment); `aliasSource` (follow kind; pinned and folder return an error until phase 4); `resolveTarget` (by id, or by title among `store.ls` rows whose `app` is the alias's app, using the title document of any of them); `offerAlias`; `addAlias` (name rules, built-ins, collisions); `migrateAliases`; `serverKey` uses `cliconfig.NormalizeURL` (same keys as before); `RunUnknownAlias` runs once and prints the hint instead of remembering; `Explain`'s texts.
- `cmd/slop/cmds/alias.go`: `slop alias add <name> --app <app> [--remote r]`, `alias ls` (kind, remote, URL, app, source, origin, a note for names that cannot be commands), `alias rm` (user file only; a project file's alias is that file's).
- Tests: `alias_test.go` (`pinboardServer`: a local server, an admin login, `apps/pinboard` pushed, one instance; `slop(...)` runs a freshly built root; `TestAliasesAreBoundToTheirServer`; `TestMigrateAliases`); `main_test.go` also sets `XDG_CONFIG_HOME` to the temporary directory.
- `go test ./cmd/slop/... ./pkg/client/ ./pkg/cliconfig/ ./internal/archtest/`: all `ok` (`cmd/slop/cmds` 26.4 s).

### Why

- `RunUnknownAlias` still runs the command once (SLOP3-026 P-2: people type `slop pb <store>` before learning `slop on`), but no longer saves the alias: the reviewer's rule is that aliases are added on request. The guide did not mention this path; it is consistent with section 5.6.
- Title lookup without new configuration fields: `store.ls` rows carry `app`, so the title document comes from any store of that app.

### What worked

- The bound alias: `pb` added for remote `one`; `slop pb kitchen board describe` printed `Untitled board  (kitchen)` with `two` as the default.
- The hint and the flag: `slop on attic board describe` printed `slop alias add pb --app pinboard --remote two` and wrote nothing; `--add-aliases` with `pb` taken printed `Alias pb not added: conflict: pb is one's pinboard (…)`; after `slop alias rm pb`, `--add-aliases` added `pb` for `two`.
- The migration: a known server's `aliases.json` became `pb: {remote: https://slop.yolo.example, app: pinboard}`; an unknown server's was dropped; both files renamed `.migrated`.

### What didn't work

- The first run of the test failed: `alias_test.go:73: pb on its own server, with two as the default: "", <nil>`. The alias had run on the right server (its output, `Untitled board  (kitchen)`, appeared in the test log), but glazed writes verb output to `os.Stdout` itself, not to the cobra command's writer that `appverbs.Execute` sets. The test helper now swaps `os.Stdout` for a pipe during the call. The CLI's behaviour is unchanged (it always printed to the process's stdout).

### What I learned

- Building the root command now runs `migrateAliases` against `os.UserConfigDir()`. Without `XDG_CONFIG_HOME` in `TestMain`, running the test suite on a developer's machine would have migrated and renamed their real `aliases.json` files. Caught before the first run of the new tests.

### What was tricky to build

- `slop on` and alias commands have `DisableFlagParsing` (everything after the store is the verbs'), so `--add-aliases`, like `--server`, is taken out of the arguments by hand anywhere on the line (`takeFlags`).

### What warrants a second pair of eyes

- A configuration file that does not decode turns every alias off for that run, with one line on stderr; the other commands work and `slop config paths` shows the files.
- `slop alias add` without `--remote` binds the alias to this directory's server (flag, environment or default), written as a remote name when one has that URL, else as the URL.

### What should be done in the future

- Phase 4: pinned and folder aliases, `slop alias update`.

### Code review instructions

- `cmd/slop/cmds/appverbs.go` (`addAppCommands`, `runAlias`, `resolveTarget`, `offerAlias`, `addAlias`, `migrateAliases`, `RunUnknownAlias`), `cmd/slop/cmds/alias.go`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestAliasesAreBoundToTheirServer|TestMigrateAliases' ./cmd/slop/cmds/`

### Technical details

```text
slop on attic board describe   (default: two; pb is one's)
  stderr: pinboard's verbs have the alias pb: slop alias add pb --app pinboard --remote two (or slop on … --add-aliases)
slop pb kitchen --server two board describe
  error: invalid_argument: pb runs on one (http://slop.localhost:…), not on two: for that server's stores use slop on <store> --server two, or add an alias for it: slop alias add pb-two --remote two --app pinboard
```

## Step 8: Phase 4: pinned and folder aliases, `slop alias update`

The two other kinds of alias work. A pinned alias runs an installed copy whose digest is checked on every run, warns when the store has moved on, and refreshes with `slop alias update`. A folder alias reads the verbs from disk on every run, so an edit shows up immediately without a push. Both tests passed on their first run.

### Prompt Context

**User prompt (verbatim):** see Step 5.
**Assistant interpretation:** Phase 4 of the guide (sections 5.6 and 5.7).
**Inferred user intent:** Verbs at a version you chose, and verbs you are writing, both still store-scoped and server-bound.
**Commit (code):** `1d620026` — "Pinned and folder aliases, slop alias update (SLOP3-038)"

### What I did

- `pkg/appverbs/folder.go`: `FolderSource(dir)` builds a `Source` from disk. When the folder or its parent has an `app.json` with `slop.verbs`, its include globs apply relative to that file (doublestar, as `app.verbs` matches them), and the alias, type and title come from it. Otherwise every `.js`/`.ts` under the folder counts, skipping `node_modules` and dot directories. The limits are 200 files and 2 MiB, as on the server.
- `cmd/slop/cmds/alias.go`:
  - `addSourceAlias`: `store:<store>` goes through `install`; a folder must contain verb files that scan.
  - `install`: `appverbs.Fetch` with no cache sends no `have` and so receives the files. It checks `--app` against what the store runs, writes `<verbs dir of the server>/installed/<name>.json`, and records app, snapshot and `sourceDigest` (`cliconfig.TreeDigest` over path and source).
  - `readInstalled` checks the digest.
  - `removeInstalled`.
  - `updateCmd` (`slop alias update [<name>]`, the user file's pinned aliases only).
- `cmd/slop/cmds/appverbs.go`: `aliasSource` runs the three kinds:
  - pinned: resolves the target with `resolveTarget` (for the app check and the current snapshot), refuses a pinned alias declared in a project file, reads the copy, and warns on a snapshot difference;
  - folder: `FolderSource`, with an app check when `app` is set.
- Tests:
  - `TestPinnedAndFolderAliases`: install, run, push a changed app (`Untitled board` → `Renamed board`) and expect the warning while the pinned code still runs, tamper with the copy and expect a refusal, update and expect the new code with no warning, `rm` deletes the copy; then a folder alias in a copy of `apps/pinboard`, run, edit `board.js`, run again.
  - `TestFolderSource`.
- All affected packages: `ok` (`cmd/slop/cmds` 29.9 s).

### Why

- The installed copy sits next to the verb cache but not in it: the cache may be cleared, and `app.verbs` cannot serve an old snapshot again.
- Pinned aliases only in the user file. The copy is per machine, and a project file cannot carry it. A pinned alias in a committed file would fail on every other clone.

### What worked

- After the push, the pinned run printed `kitchen runs pinboard@N; pbx is pinned at @M (slop alias update pbx)` and still said `Untitled board`; after the update it said `Renamed board` with no warning.
- The tampered copy: `pbx's installed copy is tree-…, but the alias records tree-…: it changed on disk; slop alias update pbx installs it again`.
- The folder alias printed `Folder board` right after the edit, with no push.

### What didn't work

- My first draft of the test resolved `apps/pinboard` relative to the working directory after `t.Chdir`. Replaced before the first run by `repoRoot`, computed when the package loads.

### What I learned

- An instance store activates its app's newest snapshot on its next use (`Kernel.running` with `activate`), so the pinned-copy warning appears on the first run after a push, without any upgrade step. A store without an `app` setting runs itself, so `store:<app store>` is a valid pinned source too.

### What was tricky to build

- The pinned path asks the target for its current verbs (`resolveTarget`) only to learn its app and snapshot, then runs the copy instead. That downloads the target's files when they changed, a cost of one call per new snapshot, cached afterwards.

### What warrants a second pair of eyes

- A folder alias without `--app` runs against any store and does no app check. That is the developer's own code on their own store; with `--app` it checks.

### What should be done in the future

- Phase 5: help pages and `.gitignore`.

### Code review instructions

- `pkg/appverbs/folder.go`, `cmd/slop/cmds/alias.go` (`install`, `readInstalled`, `updateCmd`), `aliasSource` in `appverbs.go`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestPinnedAndFolderAliases|TestFolderSource' ./cmd/slop/cmds/ ./pkg/appverbs/`

### Technical details

```yaml
aliases:
  pbx: {remote: one, app: pinboard, source: "store:kitchen", snapshot: 1, digest: tree-…}
  pbf: {remote: one, app: pinboard, source: /…/pinboard-dev/verbs}
```

## Step 9: Phase 5: documentation, the full suite, the pull request

The help pages now describe what the code does. A new `slop help cli-configuration` page covers remotes, the order of the files, and the three kinds of alias. `using-app-verbs` no longer says that aliases are learned and remembered, and the CLI reference lists the new commands. The repository's full test suite passes. The branch is pushed as PR #64, and the guide has an "As implemented" section for the places where the code went beyond the design or narrowed it.

### Prompt Context

**User prompt (verbatim):** see Step 5.
**Assistant interpretation:** Phase 5 of the guide, then a reviewable branch.
**Inferred user intent:** A finished, documented change to review and merge, as PR #63 was.
**Commit (code):** `e857f3c4` — "doc: slop help cli-configuration (remotes, .slop.yml, aliases); using-app-verbs and the CLI reference for server-bound aliases (SLOP3-038)"; PR https://github.com/go-go-golems/slop-computer/pull/64

### What I did

- `pkg/doc/topics/06-cli-configuration.md` (slug `cli-configuration`): remotes, the resolution order, the files with a `.slop.yml`/`.slop.local.yml` example, the three alias kinds with their commands, troubleshooting.
- `pkg/doc/topics/41-using-app-verbs.md`:
  - "Two ways to call them": aliases are added and bound to a server;
  - the `--help` paragraph;
  - "How the CLI finds verbs", step 3: the hint and `--add-aliases`;
  - the cache tree (`installed/` instead of `aliases.json`) and its clearing paragraph;
  - "A fresh machine: aliases are learned" rewritten as "Adding an alias";
  - "Other servers";
  - three troubleshooting rows;
  - See Also.
- `pkg/doc/topics/02-cli-reference-guide.md`: rows for `slop remote`, `slop config`, `slop alias`; `slop on`'s `--add-aliases`. `.gitignore`: `.slop.local.yml`.
- `go test ./pkg/doc/` (`ok`); `go run ./cmd/slop help cli-configuration` renders; `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...`: no failing package (1 min 17 s).
- `git push -u origin task/slop3-038-cli-remotes`; `gh pr create` → PR #64.
- Guide: section 11, "As implemented".

### Why

- The old page taught the behaviour this change removes ("learns it and runs the command"); leaving it would send the next reader to the wrong mental model.

### What worked

- Every sentence of the new pages was checked against the code: the alias command's short help (`The pinboard app's verbs on yolo: …`), the unknown-alias error, the strict-decoding error text.

### What didn't work

- N/A.

### What I learned

- N/A.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- The behaviour changes listed in the PR description: the login default, unknown aliases no longer remembered, a broken configuration file turning aliases off.

### What should be done in the future

- Review and merge PR #64.
- Later (guide, chapter 10): a trust step for project files, `store:<app store>@<rev>` sources, several logins per server, moving the ancestor walk into glazed.

### Code review instructions

- The PR's five commits in order (`2690786a`, `42bba017`, `7af2a2b1`, `1d620026`, `e857f3c4`); `slop help cli-configuration`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...`

### Technical details

- Branch `task/slop3-038-cli-remotes`, worktree `slop-worktrees/slop3-038`, based on `origin/main` after PR #63.

## Step 10: The try on the real machine, and the review on PR #64

Two things happened in this step. A try of the branch against the user's real configuration showed that my phase 5 `slop help` check had already migrated their aliases, unintentionally. It also found that their yolo login had expired, and that `remote ls` printed the expiry as a raw number. Then Codex's two review findings on PR #64 turned out to be real bugs, both fixed with tests. The first: pinned copies could be overwritten before the registry was checked. The second: names only a project file defines could be written into the user file.

### Prompt Context

**User prompt (verbatim):** "go ahead, run it." and, during the try, "address code review comments"
**Assistant interpretation:** Run the two-minute try I had suggested (PR #64 was not merged, so "run it" was the try); then fix what the review on PR #64 found.
**Inferred user intent:** Confidence that the branch works on a real machine, and a PR whose review comments are answered.
**Commit (code):** `970e1eb1` — "Review on PR #64: pinned copies staged under their digest; project-only remote names never written into the user file"; `2e032fd3` — "slop remote ls: a login's expiry as a date, marked when it has passed"

### What I did

- Backed up `~/.config/slop/config.yaml` (scratchpad `slop-config-backup-20261205-175157`) before running anything; built `slop-pr64` from the branch.
- Found `config.yaml` already present (mtime 17:14:41) with `pb: {remote: https://slop.yolo.scapegoat.dev, app: pinboard}`, and both `aliases.json` renamed `aliases.json.migrated` (contents intact: `pb` from yolo, `grove` from `slop.localhost_18498`). The commit times place 17:14:41 between phase 4 (17:12:57) and phase 5 (17:16:10): my `go run ./cmd/slop help cli-configuration`, run without `SLOP_CONFIG`/`XDG_CONFIG_HOME`, built the root and ran `migrateAliases` on the real directory. `grove` was dropped as designed, since `credentials.json` has no login for that local test server.
- Try: `alias ls` (pb, follow, bound to yolo), `remote add yolo https://slop.yolo.scapegoat.dev`, `remote ls` (yolo default, login `wesen@… [read write admin], expires 1.7962373...`), `config show`; `store ls` → `unauthenticated`, with the installed binary as well: the login expired on 2026-12-02. `SLOP_SERVER=http://slop.localhost:18300 slop pb <x> …` → the binding error, as designed.
- Review comment 4813658941 (alias.go): `install` wrote `installed/<name>.json` before `addAlias` checked the registry. Fix: copies are `installed/<name>@<digest>.json`, written by `stage` (temporary file, rename); `addPinned` checks the name and conflicts first; a same-remote, same-store alias is installed again (new digest recorded, old copy deleted after the configuration moved); `updateCmd` stages all, then one `UpdateUser`, then deletes old copies; on any failure it deletes only the copies it staged and changed nothing. `keepCopy` globs `<name>@*.json` (alias names cannot contain `@`).
- Review comment 4813658945 (remote.go): `remote default` refuses a name the user file does not define; `userRef` writes a user-file remote name with that URL, else the URL, for `alias add --remote`, `--add-aliases` and the migration.
- `remote ls`: `expiry()` prints `expiresAt` (milliseconds) as a date, with `(expired: slop auth login again)` when it has passed.
- Tests: `TestPinnedAndFolderAliases` rewritten around the review's cases (refused conflicting add keeps the alias working; repeated add after a new snapshot records the new digest and leaves one copy; tamper and update; a failing update with `store.rm attic` changes nothing and leaves `pbx` working; `rm` leaves no copies); `TestRemoteCommands` (project-only default refused, alias records the URL); `TestRemoteRowHidesTheToken` (expiry dates).
- All affected packages `ok` (`cmd/slop/cmds` 30.8 s); pushed; replied on both review threads with the commit and the tests.

### Why

- Digest-named copies remove the ordering problem instead of guarding it: no write ever replaces the file the configuration points at, so every failure leaves a consistent alias.
- A URL instead of a project-only name keeps the user file meaningful in every directory.

### What worked

- Each review scenario reproduced as a test and passed after the fix; the repeated add now prints `pbx: pinboard @1 tree-… → @2 tree-…`.

### What didn't work

- My phase 5 `go run … help` changed the user's real configuration. The outcome is the one their first run of the new binary would have produced, and the originals are kept as `*.migrated`, but it was not authorized at the time. Any manual run of a branch binary must set `SLOP_CONFIG` and `XDG_CONFIG_HOME` to temporary paths unless the run is meant to touch the real files.
- `store ls -o json 2>/dev/null | python3 …` hid the `unauthenticated` error and failed in the JSON parse; rerun with stderr visible.

### What I learned

- Every CLI invocation, `slop help` included, builds the root and so runs the migration. That is the design, a one-time step on first run, but it means "just look at the help" is not side-effect free on this branch.

### What was tricky to build

- `updateCmd`'s cleanup must not delete a copy whose digest did not change (an update of an unchanged store re-stages the file in use); `drop` deletes only staged copies whose digest differs from the configuration's.

### What warrants a second pair of eyes

- Whether the migration should run on `slop help` and other read-only commands, or only before the first command that uses aliases.

### What should be done in the future

- The user: `slop auth login --server yolo` (the login expired), then `slop pb <board> board describe` to finish the try; merge PR #64.

### Code review instructions

- `cmd/slop/cmds/alias.go` (`addPinned`, `stage`, `keepCopy`, `updateCmd`, `userRef`), `remote.go` (`remote default`, `expiry`).
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestPinnedAndFolderAliases|TestRemoteCommands|TestRemoteRowHidesTheToken' ./cmd/slop/cmds/`

### Technical details

- Review threads: https://github.com/go-go-golems/slop-computer/pull/64#discussion_r4813842671, #discussion_r4813842726.

## Step 11: The migration runs only before commands that use aliases; the rename; the installed binary

This step settles the open question of step 10. The one-time `aliases.json` migration no longer runs whenever the CLI is built, which meant on every command, `slop help` included. It now runs before `slop on`, before `slop alias …`, and in the unknown-command fallback. In the fallback, an alias that the migration has just created runs immediately, so the first `slop pb <store>` after an upgrade works as it did. Earlier in the step, at the user's request, I installed the branch build as their `slop`, and rebound their migrated `pb` from the yolo URL to the `yolo` remote.

### Prompt Context

**User prompt (verbatim):** "install the new slop binary , it's fine", then "rename", then "ok" (to: fold the migration change into #64 now, start the test kit once #64 is merged)
**Assistant interpretation:** Install the PR build in `~/.local/bin`; rebind `pb` to the remote name; make the migration lazy.
**Inferred user intent:** Use the branch day to day, and remove the side effect of read-only commands before merging.
**Commit (code):** `44491080` — "The aliases.json migration runs before commands that use aliases, not on every command"

### What I did

- Installed the build: `~/.local/bin/slop` backed up as `slop.pre-pr64`, the branch build installed. The first install reported `slop (devel)`: builds in the git worktree carry no VCS stamp, even with `-buildvcs=true`. Rebuilt from a plain clone of the branch (`v0.0.0-20261205225652-2e032fd31715`); after this step's commit, reinstalled from a clone at `44491080`.
- The user logged in (`slop auth login --server yolo`: "Logging in to https://slop.yolo.scapegoat.dev (remote yolo from …/config.yaml)", then "… is the default server."). The try then passed: `slop pb s-qm6hrx4c board describe` printed `My First Board`; `--server http://slop.localhost:18300` was refused; `slop on s-qq6zpndw` printed no hint, since `pb` exists for yolo.
- Rename: `slop alias rm pb`, `slop alias add pb --app pinboard --remote yolo`; the refusal message now reads `pb runs on yolo (https://slop.yolo.scapegoat.dev)`.
- Code:
  - `addAppCommands` no longer calls `migrateAliases`;
  - `runOn` and the four `slop alias` subcommands call it first;
  - `RunUnknownAlias` calls it, reloads the configuration, and runs the word as an alias if it now is one.
- Tests:
  - `TestMigrateAliases`: building the CLI (`Root()`) leaves `aliases.json` in place, and `slop alias ls` migrates it;
  - `TestAliasesAreBoundToTheirServer`: an old `aliases.json` for server one, then `slop pb kitchen board describe` gives `unknown command`, then `RunUnknownAlias` migrates and runs it, and `pb` is `{remote: one, app: pinboard}`.
- Affected packages `ok`; pushed; guide section 11 has a line for it.

### Why

- A command that only reads (`help`, `version`, `config paths`) should not write the user's files; the migration belongs to the commands that read aliases.

### What worked

- The fallback test: before migration `pb` is an unknown command; `RunUnknownAlias` returns handled without error and the alias exists, bound to the remote name `one` (via `userRef`, since the user file names that URL).

### What didn't work

- `slop --version` showed `(devel)` for worktree builds; plain-clone builds are stamped.

### What I learned

- `slop --help` lists only aliases already in the configuration; on the first run after an upgrade it shows none until a command that uses aliases has run once. A small cost for not writing files on `help`.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- N/A.

### What should be done in the future

- After PR #64 is merged: the end-to-end test kit, on a new ticket and a branch from main.

### Code review instructions

- `RunUnknownAlias` and `runOn` in `cmd/slop/cmds/appverbs.go`; `slop alias` subcommands in `alias.go`.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestMigrateAliases|TestAliasesAreBoundToTheirServer' ./cmd/slop/cmds/`

### Technical details

- Installed: `slop v0.0.0-20261205230830-444910804919 (444910804919 2026-12-05T23:08:30Z)`; old binary `~/.local/bin/slop.pre-pr64`.

## Step 12: A flaky test in PR #64's CI: the Go runtime faulting under the eval memory limit

The user pasted a failed CI run of PR #64: `TestPoolMemoryBomb` in `pkg/jseval` (SLOP3-029's eval worker processes), which this branch does not touch. Under parallel load it failed 17 times in 180 local runs. Each failure was the same crash: Go 1.26's garbage collector faulting inside the worker when a 512 MiB string allocation hit `RLIMIT_DATA`, where the runtime normally reports "out of memory". The pool now treats a fault inside the Go runtime as the memory limit; under the same load, 0 failures in 180 runs.

### Prompt Context

**User prompt (verbatim):** the pasted tail of a `make test-ci` log, ending in `--- FAIL: TestPoolMemoryBomb (0.23s) … pool_test.go:341: one big repeat = internal: the eval worker exited (exit status 2)`, with no message of its own.
**Assistant interpretation:** Find out why CI failed and fix it.
**Inferred user intent:** A green PR #64.
**Commit (code):** `03df827e` — "jseval: a worker's runtime faulting under the memory limit is resource_exhausted, not internal (flaky TestPoolMemoryBomb)"

### What I did

- `gh run list`: the failure was `publish-image` (which runs `make test-ci`) on `44491080`; the same job passed on this branch at 22:16 and 22:57, so it is flaky, and `44491080` touched only `cmd/slop/cmds`.
- `go test -count=40 -run TestPoolMemoryBomb ./pkg/jseval/`: 40 passes, so the flake needs load.
- Built a test binary with a temporary, uncommitted change that logs the whole stderr of a crashed worker (`pool.go` restored right after, `git status` clean). I ran it as 12 parallel processes of 15 runs each: 17 failures, all `pool_test.go:341: one big repeat = internal: the eval worker exited (exit status 2)`.
- Tabulated each crash: all 17 were `exit status 2 | SIGSEGV: segmentation violation | goroutine 0 | runtime.(*spanQueue).tryDrain(...)` (`mgcmark_greenteagc.go:520`, `addr=0x0`), with goroutine 1 in `goja.(*Runtime).stringproto_repeat`.
- `pkg/jseval/pool.go`: `runtimeFault(stderr)` (a `SIGSEGV`/`SIGBUS` whose first goroutine's top frame starts with `runtime.`), and a case in `exitError` mapping exit status 2 with `runtimeFault` to the memory error. `TestRuntimeFault`: the GC trace counts as a runtime fault; a goja frame on top, a fatal error and an empty stderr do not.
- Stress run with the fix: 12 × 15, 0 failures. `go test ./pkg/jseval/`: `ok`. Committed on the PR branch and pushed; CI run 47583935420 started.

### Why

- The cause is in the Go runtime and cannot be changed here. GC experiments are build-time options, and the worker is the slop binary itself. What the pool controls is what it reports. A fault inside the runtime, in a worker running a program under a memory limit, is an allocation failure in practice. A fault in our own code or in goja keeps its frame on top and still reports `internal`.

### What worked

- Reproducing under load and logging the whole stderr: the first line alone (`SIGSEGV: segmentation violation`, all CI showed) did not say where the fault was.

### What didn't work

- 40 sequential runs passed; the flake only shows when several test processes compete for CPU and memory.

### What I learned

- Go 1.26's green tea collector can fault rather than report "out of memory" when a large allocation fails under `RLIMIT_DATA`. Worth an upstream report with the trace if it persists in later Go releases.

### What was tricky to build

- Telling a runtime fault from one in user code: a Go crash report prints the faulting goroutine first, so the frame right after the first `goroutine N … :` line is the faulting one. The pool keeps the first 8 KiB of stderr, which contains it.

### What warrants a second pair of eyes

- A genuine runtime bug unrelated to memory would now be reported as "eval exceeded its memory limit". That is rare, and the program failed either way, but the message would mislead.

### What should be done in the future

- Check CI on `03df827e`; consider an upstream Go issue.

### Code review instructions

- `runtimeFault` and `exitError` in `pkg/jseval/pool.go`; `TestRuntimeFault`.
- Stress: `go test -c -tags sqlite_fts5 -o jseval.test ./pkg/jseval/`, then 12 parallel `./jseval.test -test.run TestPoolMemoryBomb -test.count=15` from `pkg/jseval`.

### Technical details

```text
SIGSEGV: segmentation violation
PC=0x43c09d m=4 sigcode=1 addr=0x0

goroutine 0 gp=… m=4 mp=… [idle]:
runtime.(*spanQueue).tryDrain(…)
	…/src/runtime/mgcmark_greenteagc.go:520 +0x5d
…
goroutine 1 gp=… m=nil [runnable]:
github.com/dop251/goja.(*Runtime).stringproto_repeat(…)
```
