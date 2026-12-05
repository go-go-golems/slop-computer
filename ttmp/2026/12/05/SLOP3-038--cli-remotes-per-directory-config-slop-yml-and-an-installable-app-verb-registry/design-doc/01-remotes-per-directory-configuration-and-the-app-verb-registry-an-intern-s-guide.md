---
Title: 'Remotes, per-directory configuration and the app-verb registry: an intern''s guide'
Ticket: SLOP3-038
Status: active
Topics:
    - slop
    - cli
    - config
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/corporate-headquarters/glazed/pkg/config/plan_sources.go
      Note: glazed config plan sources
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/cmd/slop/cmds/appverbs.go
      Note: aliases without a server (knownAliases, runAppVerbs)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/appverbs/appverbs.go
      Note: 'Source, Fetch, Execute: the verb runtime reused'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/client/client.go
      Note: Credentials and Resolve, the server precedence the design changes
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/commands/appverbs.go
      Note: app.verbs, the server side
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/cmd/slop/cmds/alias.go
      Note: slop alias, installed copies
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/cmd/slop/cmds/remote.go
      Note: slop remote
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/appverbs/folder.go
      Note: FolderSource
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/cliconfig/cliconfig.go
      Note: the configuration package (files, discovery, merge, remotes, digest)
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/doc/topics/06-cli-configuration.md
      Note: the help page
ExternalSources: []
Summary: 'Intern guide: named remotes for several slop servers (tokens stay one per URL), per-directory .slop.yml/.slop.local.yml files found up to the git root with glazed''s config plan, and an alias registry whose app verbs follow a store, come from an installed copy or from a folder, always on one server and one store.'
LastUpdated: 2026-12-05T16:35:18.187479041-05:00
WhatFor: Understanding the CLI's server resolution, app verbs and glazed config plans well enough to implement remotes, project config files and the alias registry.
WhenToUse: Before changing pkg/client.Resolve, saveLogin, the app-verb commands, or adding slop remote, slop config or slop alias.
---

# Remotes, per-directory configuration and the app-verb registry: an intern's guide

This guide explains a change to the `slop` command-line program (the CLI). Today the CLI talks to one slop server at a time, chosen by a URL. After the change it knows several servers by name, reads settings from files in the directories you work in, and lets you install an app's command-line verbs explicitly, from a server or from a folder on disk. Chapters 1 to 3 teach the parts of slop and of glazed the change touches. Chapter 4 shows what goes wrong today, with references to the code. Chapters 5 to 8 give the design, its interfaces and pseudocode. Chapter 9 is the implementation plan, chapter 10 the risks and the work left for later.

The inspected revision is `task/slop3-030-chat-app` at `e67950e5` (PR #63), with glazed `v1.4.3` as `go.mod` requires it. Nothing in this guide is implemented yet.

## 1. The parts of slop you need

### 1.1 Servers, stores and apps

A **slop server** hosts apps for people. Everything it holds lives in **stores**: a store is a versioned container of files (an app's code) and documents (an app's data). Each version of a store's files is a **snapshot**, numbered 1, 2, 3, … per store.

An **app** is code pushed into its own store, the **app store** (for example the store `pinboard` holds Pinboard's code). People do not use the app store directly. They use **instance stores** created from it: `slop store new kitchen --app pinboard` makes a store `kitchen` that *runs* Pinboard at some snapshot of the app store. A server can hold many instances of one app, and each instance records which app and which snapshot it runs. The server answers that question with `K.Running(ctx, store)` (`pkg/kernel`), which returns the app's store id and the snapshot number.

Every person has a **level** on each store (`view`, `interact`, `admin`, `owner`). The levels decide what the person may read and do there.

### 1.2 The CLI, verbs and logins

The CLI is one Go binary, `cmd/slop`. Most of its commands are **verbs**: named server operations such as `store.ls` or `files.push`, sent as `POST /api/v1/<verb>` with JSON arguments. `slop store ls` calls `store.ls`. The verb table is compiled into the binary (`pkg/commands`), so the CLI knows every verb's flags without asking the server.

To call verbs the CLI needs a **login**: a bearer token for a **delegate**, which is a credential that acts as a person with limited **scopes** (`read`, `write`, `admin`). `slop auth login --server <url>` obtains one through a device login (a person approves a code in a browser; on a local test server, `--local <email>` approves it directly, SLOP3-037). The CLI stores logins in `~/.config/slop/credentials.json` (mode 0600; `$SLOP_CREDENTIALS` replaces the path). The file maps a server URL to its login and remembers a default server:

```json
{
  "version": 1,
  "default": "https://slop.yolo.scapegoat.dev",
  "servers": {
    "https://slop.yolo.scapegoat.dev": {"token": "slp_…", "tokenId": "dlg_…", "name": "slop CLI on f", "scopes": ["read", "write"]},
    "http://slop.localhost:18300":     {"token": "slp_…", "tokenId": "dlg_…", "name": "test", "scopes": ["read", "write", "admin"]}
  }
}
```

So the CLI can already hold one token per server. What decides which server a command talks to is `client.Resolve(server)` in `pkg/client/client.go`:

1. the `--server <url>` flag (a persistent flag on the root command, `cmd/slop/cmds/root.go:60`);
2. otherwise `$SLOP_SERVER`;
3. otherwise the file's `default`.

The token is `$SLOP_TOKEN` if set, otherwise the login stored under that exact server URL. Twenty-four call sites in `cmd/` and `pkg/` go through `Resolve` (directly or through `cmds.resolve()`), so changing `Resolve` changes every command.

### 1.3 App verbs

Some apps ship their own command-line commands, called **app verbs**. They are JavaScript (or TypeScript) files in the app's tree, declared in the app's manifest `app.json`:

```json
{ "slop": { "verbs": { "alias": "pb", "include": ["verbs/*.js"], "title": "board/meta" } } }
```

`include` names the files; `alias` gives the app a short top-level command; `title` names a document whose `title` field lets you refer to a store by title instead of id (`pkg/apps/manifest.go`, type `Verbs`). A verb file is plain JavaScript: functions, each followed by a `__verb__` call with the metadata that go-go-goja's **jsverbs** package reads to build a command with flags and help. Pinboard's `verbs/board.js` starts like this (shortened):

```js
function describe() {
  const b = require("slop").board();          // the one store named on the command line
  const d = b.call("describe", { max: 30 });  // a call to that store's actor, as you
  return (d.title || "Untitled board") + "  (" + b.id + ")";
}
__verb__("describe", { parents: ["board"], short: "What is on the board", output: "text" });
```

`slop pb kitchen board describe` runs it against the store `kitchen`.

Running a verb does not happen on the server. The CLI fetches the files and runs them itself:

```mermaid
sequenceDiagram
  participant U as you
  participant CLI as slop CLI
  participant S as slop server
  U->>CLI: slop pb kitchen clip ls
  CLI->>S: app.verbs {store: kitchen, have: "pinboard@1287"}
  alt the store still runs pinboard@1287
    S-->>CLI: {unchanged: true}
  else it runs a newer snapshot
    S-->>CLI: {app, snapshot, alias, files: [{path, source}]}
  end
  Note over CLI: scan with jsverbs, build the command tree,<br/>run "clip ls" in a goja runtime
  CLI->>S: verb calls made by the script, as you, on store kitchen only
  S-->>CLI: results
  CLI-->>U: output
```

Three properties of this flow matter for the design:

- **`app.verbs` needs only `view` on the instance.** It reads the verb files from the app store's snapshot as the platform, so the app's own store may stay private (`verbSources` and `verbFiles` in `pkg/commands/appverbs.go`). It always serves the snapshot the instance runs *now*; it cannot serve an older one.
- **Verbs are store-scoped.** The runtime has one native module, `slop`, bound to the one store named on the command line (`Module` in `pkg/appverbs/appverbs.go`). Every call it makes is a normal verb call with your token, so the store's rules and your level apply as they would for the page. Verbs reach no file system, process or network.
- **The CLI caches verb files per server.** `verbsDir(server)` (`cmd/slop/cmds/appverbs.go`) is `~/.config/slop/verbs/<host>-<hash>/`, one directory per normalized server URL (SLOP3-017 F5). Inside it, `stores/<store>` holds the `app@snapshot` last seen for that store, `apps/<app>@<snapshot>.json` holds the files, and `aliases.json` maps aliases the CLI has seen to `{app, type, title}`. `Fetch` sends the cached `app@snapshot` as `have`, so an unchanged app costs one small call.

The commands are `slop on <store> <words…>` for any store, and `slop <alias> <store> <words…>` for an alias the CLI has seen. `addAppCommands` (`cmd/slop/cmds/appverbs.go`) adds one top-level command per known alias at start-up, and `slop --help` lists them as "The pinboard app's verbs".

### 1.4 glazed configuration plans

glazed is the go-go-golems library slop's CLI uses for commands, help and output. Its package `glazed/pkg/config` finds configuration files in layers. A **plan** is a list of **sources**; each source has a layer and a function that discovers zero or more paths; `Resolve` runs the sources in layer order and returns the files found, lowest precedence first. The caller reads the files in that order and lets later files override earlier ones.

| Layer | Built-in source | Path it finds |
| --- | --- | --- |
| `LayerSystem` | `SystemAppConfig(app)` | `/etc/<app>/config.yaml` |
| `LayerUser` | `XDGAppConfig(app)`, `HomeAppConfig(app)` | `~/.config/<app>/config.yaml`, `~/.<app>/config.yaml` |
| `LayerRepo` | `GitRootFile(name)` | `<git root>/<name>` (git root from `git rev-parse --show-toplevel`) |
| `LayerCWD` | `WorkingDirFile(name)` | `<current directory>/<name>` |
| `LayerExplicit` | `ExplicitFile(path)` | a path given by the user |

`Plan.Explain` returns a report of every source, the paths it found and why the others were skipped, which is what a "where did this setting come from" command needs. Two go-go-golems tools already use this: sqleton (`cmd/sqleton/config.go`) reads `.sqleton.yml` and `.sqleton.override.yml` at the git root and in the working directory; go-minitrace (`pkg/minitracecmd/repositories.go`) does the same with `.go-minitrace.yml`. slop already requires glazed `v1.4.3`, which contains the package, so no dependency changes.

One limitation matters here: the plan looks at the git root and the working directory, not at the directories between them. In a repository where the root says "use the local test server" and `apps/chat/` adds a verb folder, running `slop` in `apps/chat/verbs/` would miss `apps/chat/`'s file. Section 5.2 adds that walk.

## 2. What the change is for

Three situations motivate it.

- **Several servers.** You use Pinboard on the staging server `slop.yolo.scapegoat.dev` and test an app on a local server at `http://slop.localhost:18300`. Both logins sit in `credentials.json`, but you can only address a server by its full URL, and the CLI's behaviour depends on which server happens to be the default.
- **A project that knows its server.** A repository that builds a slop app wants `slop` run inside it to talk to the local test server, while `slop` run in your home directory keeps talking to staging. Today that takes `--server` on every command or an exported `$SLOP_SERVER`.
- **Installed verbs.** You want an app's verbs available as a command before you first use them, at a version you chose, and you want to run verb files from a folder while you write them, before pushing the app.

The requirement that stays fixed: **every app verb remains store-scoped.** It runs with your token on one server and acts only on the store you name on the command line.

## 3. Vocabulary used in the rest of this guide

- **Remote**: a name for a slop server URL, such as `yolo` for `https://slop.yolo.scapegoat.dev`. Introduced by this design.
- **Login**: the token stored in `credentials.json` for one server URL. Unchanged.
- **Config file**: a YAML file with remotes, a default remote and verb entries. There is one user file and any number of project files.
- **Alias**: one named command in the registry, such as `pb`, bound to one remote. Today an alias is something the CLI remembers after first use; after the change it is an entry in a config file that says which server it runs on and where its verb files come from.
- **Target store**: the store named on the command line when an alias runs (`kitchen` in `slop pb kitchen clip ls`).

## 4. What goes wrong today

### 4.1 Aliases forget their server

`aliasInfo` is `{App, Type, Title}`: it records no server. `knownAliases()` reads `aliases.json` from every server's cache directory and merges them into one map, and `addAppCommands` adds a command for each. When you then run `slop pb kitchen …`, `runAppVerbs` resolves the server with `resolve()`, that is, the flag, `$SLOP_SERVER` or the default, not the server where `pb` was learned.

On a machine with both servers, `slop __complete ''` lists `grove` (learned from the local server) and `pb` (learned from staging) as top-level commands regardless of the default. With the local server as default, `slop pb kitchen clip ls` asks the local server for `kitchen`. Reading `resolveBoard`: the store is not found there, and because Pinboard's alias has a title document the CLI then searches that server's stores by title and answers `none of your pinboards is called "kitchen"`. The board exists; it is on the other server. If both servers had an app with the alias `pb`, whichever `aliases.json` the glob read last would win. The help page `using-app-verbs` already warns that "the same alias may mean different apps on different servers"; the code does not keep them apart.

### 4.2 Every login moves the default

`saveLogin` (`cmd/slop/cmds/auth.go`) ends with `creds.Default = server`. One `slop auth login --server http://slop.localhost:18300` (for example to test an app, with `--local`) without a separate `$SLOP_CREDENTIALS` silently points every later command at the test server, including `slop pb`.

### 4.3 Servers exist only as URLs, and settings only as flags or environment

There is no name for a server, no place to say "in this directory use that server", and no record of which file a setting came from. An agent or a script working in a project repository has to export `$SLOP_SERVER` itself.

### 4.4 Verbs cannot be installed or run from a folder

Verbs arrive only through `app.verbs` from a store, on first use, at the snapshot that store runs. To run a verb file you are editing, you push the app first.

## 5. The design

### 5.1 Overview

```mermaid
flowchart TD
  U["~/.config/slop/config.yaml<br/>(user; written by slop remote and slop alias)"] --> M
  P1["&lt;git root&gt;/.slop.yml"] --> M
  P2["&lt;git root&gt;/.slop.local.yml"] --> M
  P3["… each directory down to the current one:<br/>.slop.yml, then .slop.local.yml"] --> M
  M["merged config:<br/>default, remotes, aliases,<br/>each value with its origin file"] --> R
  F["--server flag / $SLOP_SERVER"] --> R
  R["resolve the remote<br/>(name or URL → URL)"] --> T
  C["credentials.json<br/>(tokens by URL, unchanged)"] --> T
  T["client: URL + token"] --> V["verb calls"]
  M --> A["alias entry → verb files<br/>(follow / pinned / folder)"]
  A --> X["jsverbs runtime,<br/>slop module scoped to the target store"]
  T --> X
  style C fill:#fff3d6
  style M fill:#e8f0ff
```

Four pieces, each answering one of the problems in chapter 4:

1. **Remotes** (5.4): names for server URLs, used by `--server`, `$SLOP_SERVER`, the default and every alias.
2. **Config files** (5.2, 5.3): a user file and project files found from the current directory up to the git root, merged with recorded origins.
3. **Server resolution** (5.5): one precedence order; the default stops moving on login.
4. **The alias registry** (5.6): every alias is an entry bound to one remote, whose verb files come from the store it runs on (follow), from an installed copy (pinned) or from a folder.

Tokens do not move. `credentials.json` keeps one login per server URL, as today.

### 5.2 Config files and where they are found

There are three kinds of file:

| File | Where | Written by | Committed to git |
| --- | --- | --- | --- |
| user config | `~/.config/slop/config.yaml` (`$SLOP_CONFIG` replaces the path) | `slop remote …`, `slop alias …`, the first login | n/a |
| project file | `.slop.yml` in any directory from the git root down to the current directory | people, by hand | yes |
| local project file | `.slop.local.yml` beside it | people, by hand | no (add it to `.gitignore`) |

The project files are found by walking up from the current directory, collecting `.slop.yml` and `.slop.local.yml` in each directory, and stopping at the **git work-tree root**: the first directory that contains a `.git` entry. That entry is a directory in an ordinary clone and a file in a git worktree or a submodule, so the walk stops at the nearest work tree, which for a submodule is the submodule's own root, as `git rev-parse --show-toplevel` would answer. Outside a work tree, only the current directory is read. The walk never goes above the work-tree root, so a file in your home directory cannot leak into every repository.

For a run in `~/code/shop/apps/chat/verbs`, inside the work tree `~/code/shop`, the files are read in this order (lowest precedence first):

```text
~/.config/slop/config.yaml            user
~/code/shop/.slop.yml                 repository root, committed
~/code/shop/.slop.local.yml           repository root, yours
~/code/shop/apps/chat/.slop.yml       nearer directory, committed
~/code/shop/apps/chat/verbs/.slop.yml current directory (if present)
```

Each existing file is read; missing ones are skipped. A nearer directory overrides a farther one, and within one directory the `.local` file overrides the committed one.

The discovery is a glazed `SourceSpec` in the `LayerRepo` layer whose discover function performs the walk, added to a plan after `XDGAppConfig("slop")`. That keeps `Plan.Explain` for `slop config paths`. The walk looks for `.git` with `os.Stat` rather than running `git rev-parse` as glazed's `GitRootFile` does: the CLI runs once per command, often many times a minute in scripts and agent sessions, and a stat walk starts no process, works where git is not installed, and is not redirected by `GIT_DIR` set in a hook.

**Decision record D2, file names.** Context: the request suggested `.sloprc` and `.sloprc.local`; sqleton and go-minitrace use `.<app>.yml` and `.<app>.override.yml`. Decision: `.slop.yml` and `.slop.local.yml`. Rationale: the `.yml` extension tells editors and linters the format, as the existing tools do; `.local` says what the request asked for, "not committed, yours", which `override` does not. Consequence: one more name than the ecosystem uses. Status: accepted (review, 2026-12-05).

### 5.3 What a config file contains, and how files merge

A config file has three keys:

```yaml
# ~/code/shop/.slop.yml  (committed: the whole team uses the local test server here)
default: local
remotes:
  local: http://slop.localhost:18300
aliases:
  chat-dev:
    remote: local
    source: ./apps/chat/verbs        # a folder, relative to this file
```

```yaml
# ~/.config/slop/config.yaml  (user; written by the CLI)
default: yolo
remotes:
  yolo: https://slop.yolo.scapegoat.dev
aliases:
  pb:
    remote: yolo
    app: pinboard                    # follow: the verbs of the store it runs on
  grove:
    remote: local
    app: grove
  pbx:
    remote: yolo
    source: store:kitchen            # pinned: an installed copy
    app: pinboard
    snapshot: 1287
    digest: tree-3f2a9c1d07be
```

- `default` is a remote name.
- `remotes` maps a name to a URL.
- `aliases` maps a command name to an entry. The example shows the three kinds of entry, follow (`pb`, `grove`), pinned (`pbx`) and folder (`chat-dev`), which section 5.6 explains.

**Merging.** Files are applied lowest precedence first. `default` is replaced by each file that sets it. `remotes` and `aliases` merge **by key**: an entry in a later file replaces the entry of the same name from an earlier one, and keys only in earlier files stay. The loader records, for every key, the file it came from, so `slop config show` can print it. Removing a key defined in an earlier file is not supported in this version.

**Strict decoding.** Each file is decoded with unknown keys rejected (`yaml.v3` `KnownFields(true)`). A typo is reported with its file and line, and a `token:` key, the one thing that must never be in a config file, is an error rather than a silently ignored value. Tokens live only in `credentials.json`.

**What a project file can and cannot do.** A project file is text from a repository you cloned. It can choose the default remote, define remotes and define aliases. It cannot hold a token. It cannot make a token go to another server: tokens are looked up by the exact server URL, so a remote whose URL you never logged into gets no token at all. It cannot widen what a verb may touch: every alias still acts only on the store named on the command line. An alias may not take the name of a built-in command (`store`, `auth`, `on`, …); such an entry is reported and skipped.

### 5.4 Remotes

A remote is a name and a URL. Remotes come from the config files; `slop remote add` writes them to the user file. Wherever the CLI takes a server today, it now takes a remote name or a URL:

```bash
slop remote add yolo https://slop.yolo.scapegoat.dev
slop auth login --server yolo              # stores the login under the URL, as today
slop store ls --server yolo
SLOP_SERVER=local slop store ls
slop remote ls
```

`slop remote ls` prints one row per remote: the name, the URL, the file that defines it, whether it is the default, and the login stored for its URL (who, scopes, expiry, or "not logged in"). It reads `credentials.json` but never prints a token.

A value containing `://` is a URL; anything else is a remote name, and an unknown name is an error that lists the known ones. URLs are normalized (scheme and host lower-cased, the trailing slash removed) before they are used as keys, with the function the verb cache already uses (`serverKey`'s normalization in `cmd/slop/cmds/appverbs.go`, moved to `pkg/cliconfig`). For logins saved before this change, the lookup tries the exact stored string first.

### 5.5 Which server a command talks to

The precedence becomes:

| Order | Source | Example |
| --- | --- | --- |
| 1 | `--server <name or URL>` | `--server yolo` |
| 2 | `$SLOP_SERVER` (name or URL) | `SLOP_SERVER=local` |
| 3 | `default` from the merged config files | `.slop.yml` in the repository says `local` |
| 4 | `default` in `credentials.json` (logins made before this change) | |

**An alias decides its own server.** For `slop <alias> …` the alias's remote is the server, whatever the default is, so `slop pb kitchen clip ls` always talks to `yolo`. A `--server` or `$SLOP_SERVER` that names the same server is accepted; one that names another server is an error (`pb runs on yolo (https://slop.yolo…); for this server's stores use slop on <store>, or add an alias for it: slop alias add pb-local --remote local --app pinboard`). That keeps the rule "an alias never runs on another server" true even for a pinned copy, whose code came from one server and must not receive another server's token.

`$SLOP_TOKEN` keeps its meaning: the token for whatever server the command resolved to. Agents and tests set `$SLOP_SERVER` and `$SLOP_TOKEN` together; nothing changes for them.

**Logins no longer move the default.** `saveLogin` sets the user file's `default` only when no default exists anywhere (the first login on a machine). Changing it is explicit: `slop remote default <name>`. This is a behaviour change. A person who relied on "the last login becomes the default" now types `slop remote default`; the login prints which server is the default afterwards so the difference is visible.

### 5.6 The alias registry

Every alias is an entry in a config file, bound to one remote. The entry's `source` says where its verb files come from, and there are three kinds:

| Kind | Entry | Where the files come from at run time | Written by |
| --- | --- | --- | --- |
| **follow** | `{remote, app}`, no `source` | the target store, through `app.verbs`, with today's cache (what `slop pb` does now) | `slop alias add <name> --app <app>`, or `slop on <store> --add-aliases` |
| **pinned** | `{remote, app, source: store:<store>, snapshot, digest}` | an installed copy, taken from `<store>` at install time | `slop alias add <name> store:<store>` |
| **folder** | `{remote, source: <path>, app?}` | the folder, read on every run | `slop alias add <name> ./dir`, or a project file |

The three kinds exist because they serve three different needs: verbs that track the app as each store runs it (follow, today's behaviour, now bound to a server and added on request), a reviewed version that does not change under you (pinned), and verbs you are writing (folder).

**Running an alias.** `slop <alias> <target> <words…>`:

1. Find the entry; resolve its remote (section 5.5) to a URL and that URL's token.
2. Resolve the target to a store id, by id or, with the entry's `title` document, by title, as `resolveBoard` does today.
3. Get the verb files:
   - **follow**: `appverbs.Fetch(client, target, cacheDir(remote))`, exactly as now. If the target runs a different app than the entry's `app`, stop with an error (`kitchen runs chat, not pinboard; slop on kitchen runs chat's verbs`).
   - **pinned**: read the installed copy and check its digest. Call `app.verbs {store: target, have: "<app>@<snapshot>"}` to learn what the target runs. A different app is the same error as above. The same app at another snapshot is a warning, not an error: `kitchen runs pinboard@1302; your pb is pinned at @1287 (slop alias update pb)`.
   - **folder**: read the folder (section 5.7). If the entry names an `app`, check the target's app as above.
4. Scan with jsverbs and run with `appverbs.Execute`, whose `slop` module is bound to the target store and calls the entry's remote with its token.

```mermaid
sequenceDiagram
  participant U as you
  participant CLI as slop CLI
  participant CFG as merged config
  participant S as server of the alias's remote
  U->>CLI: slop pbx kitchen clip ls
  CLI->>CFG: alias pbx?
  CFG-->>CLI: {remote: yolo, source: store:kitchen, app: pinboard, snapshot: 1287}
  CLI->>CLI: remote yolo → https://slop.yolo…, token from credentials.json
  CLI->>CLI: read installed copy, check digest
  CLI->>S: app.verbs {store: kitchen, have: pinboard@1287}
  S-->>CLI: {unchanged: true}  (or a newer snapshot → warning)
  CLI->>S: verb calls from the script, on kitchen only
  S-->>CLI: results
```

**Aliases are added on request (follow entries).** Today, when `slop on <store>` runs an app that declares an alias, `runAppVerbs` calls `rememberAlias` and the alias becomes a command without anyone asking. After the change the registry only changes when a person asks:

- `slop on <store> …` runs the verbs and, when the app declares an alias that no alias for this remote provides, prints one line on stderr with the command that would add it: `pinboard's verbs have the alias pb: slop alias add pb --app pinboard --remote yolo`. It writes nothing.
- `slop on <store> --add-aliases …` does the same run and also adds the alias, exactly as that printed `slop alias add` would. `slop on` parses its own flags by hand (its command has `DisableFlagParsing`, because the verbs have their own flags; `--server` is already taken out of the arguments in `runAppVerbs`), so `--add-aliases` is taken out the same way, anywhere on the line.
- `slop alias add` refuses a name that an alias bound to another remote already uses, and says what to do: `pb is yolo's pinboard; for this server's, choose another name: slop alias add pb-local --remote local --app pinboard`. Two servers can no longer share a command name.

Adding on request keeps the list of top-level commands under the person's control: a store you opened once does not add a command to your CLI, and the alias it would add is one copy-paste away.

**Installing (pinned entries).** `slop alias add <name> store:<store> [--remote r]` calls `app.verbs` on `<store>` with no `have`, receives the files of the app snapshot the store runs, writes them to `~/.config/slop/verbs/<server>/installed/<name>.json`, and records `app`, `snapshot` and a `digest` in the entry. `slop alias update <name>` repeats this and replaces the copy. The copy is kept outside the `apps/` cache directory because a cache may be cleared and `app.verbs` cannot serve an old snapshot again.

The digest is the tree digest designed for vendoring in SLOP3-034: SHA-256 over the files sorted by path, each contributing its path, a NUL byte and the SHA-256 of its bytes, written as `tree-<first 12 hex digits>`. It lets `slop alias ls` and the run show that the installed copy is the one recorded. Reusing SLOP3-034's definition means both features compute the same value for the same files.

**Folder entries.** `source` is a path; a relative path is relative to the directory of the file that declares the entry, so a committed `.slop.yml` can point at `./apps/chat/verbs` and work on every clone. Section 5.7 says which files in the folder are verbs.

### 5.7 Reading verbs from a folder

The verb runtime takes an `appverbs.Source` (a list of `{path, source}` files plus the app's name, alias and title). For a folder, the CLI builds that `Source` itself:

- If the folder, or its parent, contains an `app.json` with `slop.verbs`, its `include` globs select the files, relative to the directory of that `app.json`. A folder entry pointing at an app's `verbs/` directory therefore behaves exactly as the pushed app will.
- Otherwise every `.js` and `.ts` file under the folder is included.

The files then go through the same `Scan` (jsverbs with slop's TypeScript transform) and `Execute` as files from a store. There is no second runtime. go-go-goja also offers `jsverbs.ScanDir`, but building a `Source` keeps one scanning path for all three kinds.

Folder verbs remain store-scoped: they act on the target store named on the command line, on the entry's remote, with your token.

## 6. The commands

| Command | What it does |
| --- | --- |
| `slop remote add <name> <url>` | adds a remote to the user file |
| `slop remote ls` | remotes with URL, origin file, default marker and login status |
| `slop remote rm <name>` | removes a remote from the user file (refused while a user-file alias uses it) |
| `slop remote default <name>` | sets the user file's default |
| `slop config show` | the merged config, each value with the file it came from |
| `slop config paths` | every file the discovery considered, found or not (`Plan.Explain`) |
| `slop alias add <name> store:<store> [--remote r]` | installs a pinned copy |
| `slop alias add <name> <dir> [--remote r] [--app a]` | adds a folder entry |
| `slop alias add <name> --app <app> [--remote r]` | adds a follow entry |
| `slop alias ls` | every alias: kind, remote, app, snapshot and digest or folder, origin file |
| `slop alias update [<name>]` | refreshes pinned copies |
| `slop alias rm <name>` | removes an entry from the user file (and its installed copy) |
| `slop auth login` (changed) | sets the default only when none exists, and prints the default |
| `slop on <store>` (changed) | no longer remembers aliases; prints the `slop alias add` command for an app's alias that is missing |
| `slop on <store> --add-aliases` (new) | also adds that alias (a follow entry for this remote) |

The commands that write (`remote add|rm|default`, `alias add|update|rm`) write only the user file. Project files are edited by people and never rewritten by the CLI, so their comments and layout survive; the user file is CLI-managed and its comments are not preserved.

## 7. Interfaces and files

### 7.1 A new package, `pkg/cliconfig`

```go
package cliconfig

// File names of the project files (section 5.2).
const ProjectFile, LocalProjectFile = ".slop.yml", ".slop.local.yml"

// Alias is one entry of the alias registry (section 5.6).
type Alias struct {
	Remote   string `yaml:"remote"`
	App      string `yaml:"app,omitempty"`
	Source   string `yaml:"source,omitempty"`   // "" follow; "store:<store>" pinned; a path: folder
	Snapshot int64  `yaml:"snapshot,omitempty"` // pinned
	Digest   string `yaml:"digest,omitempty"`   // pinned: tree-<12 hex>
	Dir      string `yaml:"-"`                  // directory of the file that declared it
}

// File is one config file as written.
type File struct {
	Default string            `yaml:"default,omitempty"`
	Remotes map[string]string `yaml:"remotes,omitempty"`
	Aliases map[string]Alias  `yaml:"aliases,omitempty"`
}

// Config is the merged result, with the origin of every key.
type Config struct {
	File
	Origins map[string]string // "default", "remotes.yolo", "aliases.pb" → path
	Files   []string          // the files read, lowest precedence first
}

func Load(ctx context.Context, cwd string) (*Config, error)          // discovery + strict decode + merge
func (c *Config) RemoteURL(nameOrURL string) (string, error)         // "yolo" or a URL → normalized URL
func (c *Config) DefaultURL() (string, string, bool)                 // URL, origin file, found
func UserPath() string                                               // $SLOP_CONFIG or ~/.config/slop/config.yaml
func UpdateUser(change func(*File) error) error                      // read, change, write the user file atomically
func NormalizeURL(u string) string
func TreeDigest(files map[string][]byte) string                      // SLOP3-034's digest
```

### 7.2 Changes to existing code

| File | Change |
| --- | --- |
| `pkg/client/client.go` | `Resolve(server)` takes a name or a URL; uses `cliconfig.Load` for remote names and the default (the order of section 5.5). `credentials.json` keeps its format. |
| `cmd/slop/cmds/auth.go` | `saveLogin` sets the default only when none exists (writes the user config) and prints the default. |
| `cmd/slop/cmds/appverbs.go` | `addAppCommands` builds the alias commands from the merged config, not from `aliases.json`; `runAppVerbs` takes the alias's remote; `rememberAlias` and `aliases.json` go away: `runAppVerbs` prints the `slop alias add` hint, or with `--add-aliases` (taken out of the arguments like `--server`) writes the follow entry; `verbsDir` uses `cliconfig.NormalizeURL`. |
| `pkg/appverbs/appverbs.go` | `FolderSource(dir) (*Source, error)` (section 5.7); `ReadInstalled` / `WriteInstalled` for pinned copies. `Fetch`, `Scan` and `Execute` are unchanged. |
| `cmd/slop/cmds/remote.go`, `config.go`, `alias.go` | new: the commands of chapter 6. |
| `pkg/doc/topics/41-using-app-verbs.md`, `02-cli-reference-guide.md`, a new `cli-configuration` page | the files, the precedence, remotes and the registry. |

No server change is needed: `app.verbs` already serves everything the registry uses.

### 7.3 Migrating `aliases.json`

Existing `aliases.json` files record no server URL, and their directory name (`<host>-<hash>`) cannot be turned back into a URL. On the first run after the change, the CLI matches each cache directory against the servers in `credentials.json` (same `serverKey`), writes follow entries for the matches into the user file, and renames each `aliases.json` to `aliases.json.migrated`. Aliases of a server with no stored login are dropped; `slop on <store>` on that server prints the `slop alias add` command for them. The migration keeps the commands people have today; from then on, aliases are added only on request.

## 8. Pseudocode

### 8.1 Loading the configuration

```go
func Load(ctx context.Context, cwd string) (*Config, error) {
	plan := config.NewPlan(config.WithLayerOrder(config.LayerUser, config.LayerRepo), config.WithDedupePaths()).
		Add(userSource(),                      // $SLOP_CONFIG, or XDGAppConfig("slop")
			projectSource(cwd))                // the walk below, in LayerRepo
	files, _, err := plan.Resolve(ctx)
	if err != nil { return nil, err }
	c := &Config{File: File{Remotes: map[string]string{}, Aliases: map[string]Alias{}}, Origins: map[string]string{}}
	for _, f := range files {                  // lowest precedence first
		var part File
		if err := decodeStrict(f.Path, &part); err != nil { return nil, err }   // names file and line
		if part.Default != "" { c.Default, c.Origins["default"] = part.Default, f.Path }
		for n, u := range part.Remotes { c.Remotes[n], c.Origins["remotes."+n] = NormalizeURL(u), f.Path }
		for n, a := range part.Aliases { a.Dir = filepath.Dir(f.Path); c.Aliases[n], c.Origins["aliases."+n] = a, f.Path }
		c.Files = append(c.Files, f.Path)
	}
	return c, nil
}

// projectFiles: from the work-tree root down to cwd, each directory's
// .slop.yml then .slop.local.yml; outside a work tree, cwd's only.
func projectFiles(cwd string) []string {
	dirs := []string{cwd}
	if top := workTreeRoot(cwd); top != "" {            // first ancestor with a .git entry
		for d := cwd; d != top; d = filepath.Dir(d) { dirs = append(dirs, filepath.Dir(d)) }
	}
	slices.Reverse(dirs)                                // farthest first
	var out []string
	for _, d := range dirs {
		for _, n := range []string{ProjectFile, LocalProjectFile} {
			if isFile(filepath.Join(d, n)) { out = append(out, filepath.Join(d, n)) }
		}
	}
	return out
}
```

### 8.2 Resolving the server

```go
func Resolve(server string) (*Client, error) {             // pkg/client
	cfg, err := cliconfig.Load(ctx, cwd)
	if err != nil { return nil, err }
	if server == "" { server = os.Getenv("SLOP_SERVER") }
	var url string
	switch {
	case server != "":
		url, err = cfg.RemoteURL(server)                   // name or URL
	default:
		if u, _, ok := cfg.DefaultURL(); ok { url = u } else { url = creds.Default }   // step 4: older logins
	}
	if url == "" { return nil, errNoServer }               // names `slop remote add` and `slop auth login`
	tok := os.Getenv("SLOP_TOKEN")
	if tok == "" { tok = creds.LoginFor(url).Token }       // exact stored key first, then normalized
	return &Client{Server: url, Token: tok, …}, nil
}
// An alias resolves its own remote; a --server or $SLOP_SERVER naming another URL is an error (section 5.5).
```

### 8.3 Running an alias

```go
func runAlias(cfg *cliconfig.Config, name string, a cliconfig.Alias, target string, words []string) error {
	c, err := client.Resolve(a.Remote)
	if err != nil { return err }
	if o := firstNonEmpty(flagServer, os.Getenv("SLOP_SERVER")); o != "" {
		if u, err := cfg.RemoteURL(o); err != nil || u != c.Server {
			return boundElsewhere(name, a.Remote, o)       // section 5.5
		}
	}
	board, err := resolveTarget(c, a, target)               // id or title, as resolveBoard does
	if err != nil { return err }
	var src *appverbs.Source
	switch kind(a) {
	case follow:
		src, err = appverbs.Fetch(c, board.ID, cacheDir(c.Server))
		if err == nil && src.App != a.App { return wrongApp(board.ID, src.App, a.App) }
	case pinned:
		src, err = appverbs.ReadInstalled(c.Server, name, a.Digest)            // checks the digest
		if err != nil { return err }
		now, err := c.Call("app.verbs", map[string]any{"store": board.ID, "have": a.App + "@" + itoa(a.Snapshot)})
		if err != nil { return err }
		if app(now) != a.App { return wrongApp(board.ID, app(now), a.App) }
		if !unchanged(now) { warnf("%s runs %s@%d; %s is pinned at @%d (slop alias update %s)", …) }
	case folder:
		src, err = appverbs.FolderSource(abs(a.Dir, a.Source))
		if err == nil && a.App != "" { err = checkApp(c, board.ID, a.App) }
	}
	if err != nil { return err }
	return appverbs.Execute(ctx, src, c, board, use, short, words, stdout, stderr)  // slop module: board.ID only
}
```

## 9. Implementation plan

Each phase ends with its tests passing and a commit; the documentation phase can follow the code.

1. **`pkg/cliconfig`.** Types, `projectFiles`, the glazed plan, strict decoding, merging with origins, `NormalizeURL`, `TreeDigest`, `UpdateUser` (write to a temporary file and rename, as `Credentials.Save` does). `slop config show` and `slop config paths`. Tests: a temporary tree with a `.git` directory, files at the root, in a subdirectory and in the current directory, checking precedence, `.local` over committed, origins, a `token:` key rejected with its file name, a typo rejected, and no walk outside a work tree.
2. **Remotes and resolution.** `client.Resolve` with names and the new precedence; `slop remote add|ls|rm|default`; `saveLogin` keeps the default. Tests: name and URL resolution, the default from a project file, `$SLOP_SERVER=<name>`, a login that does not move an existing default, `remote ls` showing a login without its token. Re-run `TestAuthLoginLocal` (SLOP3-037), which sets `$SLOP_CREDENTIALS` and `--server` and must not depend on the developer's own config: tests set `$SLOP_CONFIG` to a temporary file.
3. **Server-bound aliases (follow).** `addAppCommands` from the config; `runAppVerbs` with the alias's remote; `slop alias add --app` (follow entries) and its name-collision refusal; the `slop alias add` hint and `--add-aliases` in `slop on`; the `aliases.json` migration. Tests with two local servers (`startServer` from `cmd/slop/cmds/auth_test.go`), an app with verbs pushed to each (`apps/pinboard` ships verbs), checking that `slop pb` uses its own server whatever the default is.
4. **Pinned and folder entries.** `slop alias add|ls|update|rm`, installed copies with digests, `FolderSource`, the app check and the snapshot warning. Tests: install from a store, push a new app snapshot, see the warning, `update`, the digest check failing on a changed copy; a folder entry run against a store on a local server.
5. **Documentation.** A `cli-configuration` help page (files, precedence, remotes, `config show`), `using-app-verbs` (aliases bound to servers, the registry), the CLI reference rows, and a `.slop.local.yml` line in this repository's `.gitignore`.

A useful first command for phase 1:

```bash
cd ~/code/wesen/slop-worktrees/slop3-030      # PR #63's branch
GOWORK=off go test -tags sqlite_fts5 ./cmd/slop/cmds/ ./pkg/client/
```

## 10. Risks, open questions and later work

**Risks.**

- **Changed behaviour of logins.** People used to "the last login is the default" will see commands go to the old default. The login now prints the default; the help page says how to change it.
- **A repository can redirect your commands.** A committed `.slop.yml` with `default: local` makes `slop` in that repository talk to another server than you expect. `slop config show` prints the origin, and a command that resolved its server from a project file can say so in its error messages. It cannot leak a token: tokens are looked up by exact URL.
- **A repository can ask you to log in elsewhere.** `slop auth login --server <name>` with a name a project file defines starts a device login on that URL; the login prints the URL and the file that defined it before it starts.
- **Stale pinned copies.** A pinned alias runs older code than the store runs; the warning says so on every run.
- **A repository can redefine an alias.** A project file's `pb` replaces your user file's `pb` inside that repository, possibly bound to another remote. `slop alias ls` shows the origin of each alias, and the alias still acts only on the store you name, on its own server.
- **`$SLOP_TOKEN` alone.** A token in `$SLOP_TOKEN` is sent to whichever server the command resolves to, as today; with an alias that is the alias's server. Scripts should set `$SLOP_SERVER` with it; then a mismatch with an alias's server is an error before any call is made.

**Open questions, not blocking.**

- Whether removing a key defined in an earlier file is needed (for example a project that wants to hide a user alias). Not in this version.

**Later.**

- A trust step for project files that define aliases or remotes (record the file's hash on first use and ask again when it changes, as direnv does).
- `store:<app store>@<rev>/<dir>` as an alias source, reading an app's own store at any revision with `files.ls`/`files.cat` (needs view on the app store; SLOP3-034's reader).
- Several logins per server (`--as <login>`), for a personal login and an agent delegate side by side.
- Moving the ancestor walk into glazed as a `config.AncestorFiles(name)` source, for the other tools.

## 11. As implemented (PR #64)

The code follows chapters 5 to 8, with these differences and additions, each explained in the diary step named:

- **An unknown alias typed with a store** (`slop pb kitchen …` before `pb` is added) still runs once, as SLOP3-026 made it do, but no longer remembers the alias; it prints the `slop alias add` command (diary step 7). The guide did not cover this path.
- **Finding a store by title** uses `store.ls`: the rows carry each store's `app`, so an alias searches the stores that run its app and takes the title document from any of them. Aliases need no `type` or `title` fields (step 7).
- **A configuration file that does not decode** turns the aliases off for that run with one line on stderr; every other command, `slop config paths` included, still works (step 7).
- **Pinned aliases live only in the user file.** A pinned alias declared in a project file is refused when run, because its copy exists on one machine only (step 8).
- **`slop auth login` without `--server`** logs in to the default server instead of failing; with no default anywhere, the error names `slop remote add` and `slop remote default` (step 6).
- **The `aliases.json` migration** runs before the commands that use aliases (`slop on`, `slop alias`, and the unknown-command fallback, which then runs the migrated alias at once), not on every command, so `slop help` writes nothing (diary step 11).
- **Tests** run with temporary `SLOP_CONFIG`, `SLOP_CREDENTIALS` and `XDG_CONFIG_HOME` (`cmd/slop/cmds/main_test.go`), so they never read or migrate a developer's own files (steps 6 and 7).

## 12. References

- `pkg/client/client.go`: `Login`, `Credentials`, `CredentialsPath`, `Resolve`.
- `cmd/slop/cmds/auth.go`: `authLoginCmd`, `saveLogin`.
- `cmd/slop/cmds/appverbs.go`: `verbsDir`, `serverKey`, `knownAliases`, `rememberAlias`, `addAppCommands`, `runAppVerbs`, `resolveBoard`.
- `cmd/slop/cmds/root.go`: the `--server` flag, the command list.
- `pkg/appverbs/appverbs.go`: `Source`, `Fetch`, `Scan`, `Execute`, `Board`, `Module`.
- `pkg/commands/appverbs.go`: `app.verbs` (`AppVerbsIn`, `AppVerbsOut`, `verbSources`, `verbFiles`), `app.verb`, `app.tools`.
- `pkg/apps/manifest.go`: `Verbs`.
- `pkg/doc/topics/41-using-app-verbs.md`: the help page for app verbs.
- glazed `v1.4.3`, `pkg/config/plan.go` and `plan_sources.go`: `NewPlan`, `WithLayerOrder`, `WithDedupePaths`, `Resolve`, `Explain`, `XDGAppConfig`, `GitRootFile`, `WorkingDirFile`.
- Precedents: `sqleton/cmd/sqleton/config.go`, `go-minitrace/pkg/minitracecmd/repositories.go`.
- SLOP3-034 design doc: the source grammar and the tree digest. SLOP3-037: `slop auth login --local`, `TestAuthLoginLocal`, `startServer`.
