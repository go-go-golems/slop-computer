---
Title: 'App help pages: design and implementation guide'
Ticket: SLOP3-054
Status: active
Topics:
    - cli
    - apps
    - documentation
    - agents
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/apps/manifest.go
      Note: 'The manifest: slop.verbs today, slop.docs added here (Parse validates the globs)'
    - Path: repo://pkg/commands/appverbs.go
      Note: 'app.verbs (sources at a snapshot), app.verb, app.tools; app.docs is added beside them'
    - Path: repo://pkg/appverbs/appverbs.go
      Note: 'Source, Fetch and its cache, Scan, Execute (the per-call cobra tree the help command joins)'
    - Path: repo://pkg/appverbs/folder.go
      Note: 'FolderSource: a folder alias reads the pages from disk too'
    - Path: repo://cmd/slop/cmds/appverbs.go
      Note: 'slop on and slop <alias>: runOn, runAlias, noVerbs, appGuide'
    - Path: repo://pkg/apphelp/apphelp.go
      Note: 'Built: page parser, Load, Check, Search, About'
    - Path: repo://pkg/appverbs/help.go
      Note: 'Built: the help word, --help links, search over pages and verbs'
    - Path: repo://pkg/doors/mcp/mcp.go
      Note: 'The MCP door: every verb is a tool, app verbs are tools; its instructions name app_docs'
    - Path: abs:///home/manuel/go/pkg/mod/github.com/go-go-golems/go-go-goja@v0.10.8-0.20261108231830-9d7ede7027c7/pkg/jsverbs/scan.go
      Note: 'handleDocTemplate and finalizeVerb: where a verb''s long help comes from today'
    - Path: abs:///home/manuel/go/pkg/mod/github.com/go-go-golems/glazed@v1.4.3/pkg/help/model/parse.go
      Note: 'Glazed''s section parser: the front matter format app pages reuse'
ExternalSources: []
Summary: 'An app ships markdown help pages with Glazed front matter (slop.docs in app.json). They travel with its verb sources (app.verbs, cached per snapshot), and slop <alias> <store> help lists, shows and searches them; a verb''s --help names the pages about it. app.docs serves the same pages to MCP clients and slop app docs. slop push refuses pages that do not load.'
LastUpdated: 2026-12-18T18:30:00-05:00
WhatFor: 'Understanding app verbs, their help and Glazed help pages well enough to build or review app help pages.'
WhenToUse: 'Read before changing how an app documents itself to the CLI, MCP clients or coding agents.'
---

# App help pages: design and implementation guide

## Status: built (PR #74)

The design below is built on `task/slop3-054-app-help`
(https://github.com/go-go-golems/slop-computer/pull/74): `17b3d68a`
(`pkg/apphelp`, the manifest key), `df4a0a25` (server, CLI, cache, push
check, MCP), `8007d9f4`, `2db9014d` (Pinboard's pages), `b957b75c` (host
tests), `c56b2d33` (slop help pages), `6a31b56b` (footer, lint). Unit and
host tests pass, and the end-to-end check (`scripts/03-e2e.sh`, transcript
`scripts/03-e2e.out`) passes 41 checks against a local server. The examples
in section 5.6 are real outputs. Where building changed the plan:

| Planned | Built, and why |
| --- | --- |
| Footer lines `Verbs: slop pb kitchen coll query --help` | Commands in code spans (`` Verbs: `slop pb kitchen coll query --help` ``): at a terminal glamour read `<topic>` as an HTML tag and dropped it (found by the e2e's pty check). |
| Search lines may repeat | A verb's arguments are already in its long help (`argumentHelp`), so the verb search reads the long help and only the *flags'* help, and a hit shows each line once. |
| `help --search "<words>"` | Also `help --search where minutes` (the words after the flag join the query) and `-s`. |
| An app with pages and no verbs answers `help` | Also `--help` and `-h`; a pinned alias of such an app is still refused (it has no verbs to pin). |
| Glamour at a terminal | As planned; note that glamour (as for `slop help`) asks the terminal for its background colour (OSC 11), so a pty transcript holds those queries. |

## How to read this guide

This guide is written for someone new to slop. The first half teaches the
parts of the system that app help pages touch: what an app is, how its
command-line verbs travel from the server to the CLI, how their help is
produced today, and what Glazed's help system is. The second half is the
design and a step-by-step implementation plan, with pseudocode, the exact
files to change and the tests to write.

Paths are absolute. The repository is
`/home/manuel/code/wesen/slop-computer` (the code for this ticket is on the
branch `task/slop3-054-app-help` in the worktree
`/home/manuel/code/wesen/slop-worktrees/slop3-054`). Two dependencies are
read from the Go module cache:

- go-go-goja (jsverbs):
  `/home/manuel/go/pkg/mod/github.com/go-go-golems/go-go-goja@v0.10.8-0.20261108231830-9d7ede7027c7/pkg/jsverbs`
- Glazed v1.4.3 (help system):
  `/home/manuel/go/pkg/mod/github.com/go-go-golems/glazed@v1.4.3/pkg/help`

A useful first command, from the repository root, prints the page that
explains app verbs to their users:

```sh
go run -tags sqlite_fts5 ./cmd/slop help using-app-verbs
```

## 1. Executive summary

An app on slop can ship **command-line verbs**: JavaScript functions in its
tree that become commands such as `slop pb kitchen clip add`. People and
coding agents use them; one agent, called OG below, drives apps *only*
through these verbs, so the verbs' help is its main reference. Today each
verb can carry one paragraph of long help (`long:` or a `doc` block), and
that is all. An app cannot ship the kind of documentation `slop help`
gives slop itself: topic pages, tutorials, worked examples, searchable,
listed in one place. Tap, the first app built for OG, worked around the gap
with two verbs (`api show`, `api search`) that print a reference held in a
JavaScript file.

This ticket adds **app help pages**:

1. An app lists markdown files in `app.json`
   (`"slop": {"docs": ["docs/*.md"]}`). Each file is one page with the
   same front matter as a Glazed help page (`Slug`, `Title`, `Short`,
   `Topics`, `Commands`, `SectionType`, …).
2. The pages travel with the verb sources in `app.verbs`, at the same
   snapshot, and the CLI caches them with the sources.
3. The CLI adds a `help` word under every store:
   - `slop pb kitchen help` lists the app's pages;
   - `slop pb kitchen help collections` prints one (markdown as written
     when piped, rendered at a terminal);
   - `slop pb kitchen help --search "where minutes"` searches the pages
     and the verbs' own help;
   - `slop pb kitchen --help` and each verb's `--help` name the pages that
     are about them (the page's `Commands` front matter).
4. A new server verb, `app.docs`, serves the same pages to the doors that
   have no local CLI: `slop app docs <store> [slug]` and the MCP tool
   `app_docs`.
5. `slop push` refuses an app whose pages do not load (bad front matter,
   duplicate slugs, too many or too large), before anything is written.
   The server tolerates bad pages (it leaves them out and says why), so a
   bad page never breaks an app's verbs.
6. Pinboard (`apps/pinboard`) ships three pages as the worked example, and
   the slop help pages (`using-app-verbs`, `app-manifest`, `app-verbs`,
   `building-an-app-playbook`) explain the feature, with a new reference
   page `app-help-pages` for authors.

## 2. The problem, seen from the agent's side

The clearest way to see the gap is to follow what OG can learn about an
app from the command line today. Pinboard is the example; its verbs are in
`/home/manuel/code/wesen/slop-computer/apps/pinboard/verbs/`.

```text
$ slop pb kitchen --help
pinboard's verbs on Kitchen (kitchen) (what it is, its rules and refusals: slop help pinboard)

Usage:
  slop pb kitchen [command]

Available Commands:
  board       All commands for board
  clip        All commands for clip
  coll        All commands for coll
```

```text
$ slop pb kitchen coll query --help
Rows of one collection. Conditions are field<op>value, for example
--where 'minutes<30' --where 'tags~easy' (~ is "contains").

Arguments:
  <coll>         The collection (required)
…
```

That is the whole of it. Each verb has a one-line `short`, optionally one
long paragraph, and its flags. What is missing is everything an agent needs
*between* verbs:

- **Concepts.** What a board holds, what an id like `clip:vldtwysxg1` is,
  what level a verb needs, how collections differ from clips.
- **Workflows.** Which verbs to chain to do a task ("import a reading
  list", "tag everything about X"), with the exact commands.
- **Reference tables.** The condition syntax of `coll query`, the values
  a field takes, the errors and what to do about each.
- **Search.** "Which verb removes a tag?" has no answer short of reading
  every `--help`.

The only place such pages exist is `slop help <slug>`, whose pages are
compiled into the slop binary (`/home/manuel/code/wesen/slop-computer/pkg/doc/`).
Apps that ship with slop (Pinboard, Grove, Chat) get a page there, and
`appGuide` in `/home/manuel/code/wesen/slop-computer/cmd/slop/cmds/appverbs.go`
points the verbs' help at it ("slop help pinboard"). That has three limits:

1. **Only apps in slop's repository** can have such a page. An app pushed
   by anyone else cannot.
2. **The page is versioned with the CLI, not with the app.** A new push of
   the app changes its verbs at once (the CLI fetches them per snapshot);
   the page changes only when people upgrade slop.
3. **One page per app.** It cannot be split into topics, and it cannot be
   searched together with the verbs.

Tap (the SLOP3-052 branch, `apps/tap`) hit all three. Its stopgap is a
help library in JavaScript (`apps/tap/verbs/lib/help.js`, 236 lines of
entries such as `['ws.rows', '(query, params?)', 'Promise<rows>', 'Run a
query …']`) and two verbs, `slop tap <store> api show [name]` and
`api search <words>`, that print it. That works, but every app that wants
documentation would have to write its own help library, its own search and
its own output format, and none of it would be reachable from MCP or
listed by any common command.

The goal of this ticket is a platform feature that makes that stopgap
unnecessary: an app writes markdown pages, and the platform lists, shows,
searches and links them wherever the app's verbs are visible.

## 3. Background: the parts of the system

This section explains, in order, the pieces the feature is built from.
Each subsection ends with the files to read.

### 3.1 Apps, stores and snapshots

slop hosts **stores**. A store is a versioned tree of files plus documents
and SQL tables. A store that holds an `app.json` at the root of its tree is
an **app**; another store can **run** that app (its metadata names the app
store, and the ref it follows, usually `main`). Pinboard is an app store
called `pinboard`; `kitchen` is a store that runs it.

Every `slop push <dir> --store <app>` replaces the app's tree and records a
**snapshot**, numbered 1, 2, 3, …. A snapshot never changes. A store that
runs an app runs one snapshot of it at a time; when the ref moves, the
store activates the new snapshot on its next use (migrations, the actor's
setup). The pair `app@snapshot` (for example `pinboard@3`) therefore names
an immutable set of files, and everything derived from those files (the
parsed manifest, the scanned verbs, and now the help pages) can be cached
under that name forever.

The kernel resolves "what does this store run" in `Kernel.Running`
(`/home/manuel/code/wesen/slop-computer/pkg/kernel/apps.go`, line 58),
which returns a `kernel.Running{Store, App, N, Manifest, Active, …}`. `N`
is the snapshot, `Manifest` the parsed `app.json` of that snapshot.

### 3.2 The manifest and its `slop` block

`app.json` is parsed by `apps.Parse`
(`/home/manuel/code/wesen/slop-computer/pkg/apps/manifest.go`, line 87).
Fields that are specific to slop live under `"slop"`:

```go
// pkg/apps/manifest.go (today)
type Slop struct {
	Reads    map[string]Read `json:"reads,omitempty"`
	Fetch    []string        `json:"fetch,omitempty"`
	Secrets  []string        `json:"secrets,omitempty"`
	Platform []string        `json:"platform,omitempty"`
	Modules  []string        `json:"modules,omitempty"`
	Verbs    *Verbs          `json:"verbs,omitempty"`   // command-line verbs (SLOP3-016)
	Imports  *Imports        `json:"imports,omitempty"`
}

type Verbs struct {
	Alias   string   `json:"alias,omitempty"` // slop <alias> <store> …
	Include []string `json:"include"`         // globs of the verb files and the files they require
	Title   string   `json:"title,omitempty"` // a document whose "title" names a store
}
```

Pinboard's block is
`"slop": { "verbs": { "alias": "pb", "include": ["verbs/*.js"], "title": "board/meta" } }`.
`Parse` checks the shape (1 to 16 relative globs, an alias of at most 16
lowercase letters). It does **not** read the files the globs name; nothing
at push time does. The manifest is parsed on the server when a store first
uses a snapshot (`Kernel.manifest`, `pkg/kernel/apps.go` line 182); a
manifest that does not parse marks the app "broken" (`slop app status`
shows why).

Two facts here shape the design:

- An unknown key under `slop` is ignored by `apps.Parse` (it decodes into
  a struct) and by `rt.ParseManifest`. A new key such as `slop.docs` is
  therefore safe to push to a server that predates it: that server simply
  does not serve the pages.
- `slop push` does no app-specific checking today; it uploads the tree
  (`Client.Push`, `/home/manuel/code/wesen/slop-computer/pkg/client/folder.go`
  line 104, then the server verb `files.push`).

### 3.3 App verbs: from JavaScript files to cobra commands

A verb is a JavaScript function marked with `__verb__`:

```js
// apps/pinboard/verbs/coll.js (excerpt)
doc`---
verb: query
---
Rows of one collection. Conditions are field<op>value, for example
--where 'minutes<30' --where 'tags~easy' (~ is "contains").`;

function query(coll, where, orderBy, desc, limit) {
  return require("slop").board().call("query", { coll, where: (where || []).map(condition), orderBy, desc, limit });
}
__verb__("query", {
  parents: ["coll"],
  short: "Rows of a collection",
  fields: {
    coll: { argument: true, help: "The collection" },
    where: { type: "stringList", help: "Conditions: field<op>value" },
    …
  },
});
```

The library that reads these files is **jsverbs**, in go-go-goja. It
parses each file with goja's parser *without running it*, collects the
`__verb__`, `__section__`, `__package__` calls and `doc` blocks, and builds
a `jsverbs.Registry` of `VerbSpec`s (`model.go`: `Name`, `Short`, `Long`,
`Parents`, `Tags`, `Fields`, `OutputMode`, …). From a registry it builds
Glazed commands, which Glazed turns into cobra commands.

slop wraps jsverbs in `/home/manuel/code/wesen/slop-computer/pkg/appverbs/`:

| Symbol | File:line | What it does |
| --- | --- | --- |
| `Source` | `appverbs.go:52` | What `app.verbs` answers: `Store, Type, App, Snapshot, Alias, Title, Include, Unchanged, Files, Actions`. |
| `Fetch` | `appverbs.go:75` | Calls `app.verbs`, with the cache (3.4). |
| `Scan` | `appverbs.go:185` | `jsverbs.ScanSources` with slop's options (TypeScript, the stdin field parser of SLOP3-053), then slop's own passes: `topLevel`, `argumentHelp`, `stdinHelp`, `checkTypes`. Returns `*Registry` (embeds `*jsverbs.Registry`). |
| `Execute` | `appverbs.go:369` | Builds a **fresh cobra tree for one command line** and runs it (below). |
| `argumentHelp` | `appverbs.go:247` | Appends an "Arguments:" block to a verb's `Long`. Glazed lists only flags. |
| `noteLists` | `appverbs.go:442` | Appends the `-o json` note to every verb that prints rows. |
| `strictVerbGroups` | `appverbs.go:418` | A group refuses an unknown word, naming the nearest verb. |
| `FolderSource` | `folder.go:29` | A `Source` read from a folder on disk (folder aliases, SLOP3-038). |

`Execute` deserves a closer look, because the `help` word will be added to
the tree it builds. For `slop pb kitchen coll query recipes`, the CLI calls

```go
appverbs.Execute(ctx, src, client, board,
    []string{"slop", "pb", "kitchen"},        // use: the words before the verb
    "pinboard's verbs on Kitchen (kitchen)", // short: the store word's help line
    []string{"coll", "query", "recipes"},     // args: the rest of the command line
    stdout, stderr, appverbs.WithStdin(…))
```

and `Execute` does:

```text
reg      := Scan(src)                                  // parse the JS, build the registry
commands := reg.CommandsWithInvoker(invoker(…))        // one Glazed command per verb
top      := cobra.Command{Use: "slop"}                 // a new root, not slop's real root
parent   := top → "pb" → "kitchen"                     // one cobra command per word of use
parent.Short = short
glazedcli.AddCommandsToRootCommand(parent, commands)   // groups (board, clip, coll) and verbs
hideGlazedFlags, strictVerbGroups, noteLists           // slop's adjustments
top.SetArgs(["pb", "kitchen", "coll", "query", "recipes"])
top.ExecuteContext(ctx)
```

```mermaid
flowchart TD
  top["top: slop (fresh cobra root)"] --> pb["pb"]
  pb --> kitchen["kitchen (parent): Short = pinboard's verbs on Kitchen"]
  kitchen --> board["board (group)"]
  kitchen --> clip["clip (group)"]
  kitchen --> coll["coll (group)"]
  coll --> query["query (Glazed command, Long = doc block + Arguments + -o note)"]
  coll --> insert["insert"]
  clip --> add["add"]
  kitchen -.->|this ticket adds| help["help (app help pages)"]
```

The tree lives for one command line. Its help is **plain cobra help**: the
`top` command is not slop's real root, so Glazed's markdown help renderer
(set up on the real root in `setupHelp`, `cmd/slop/cmds/root.go` line 201)
does not apply to it. Everything a verb's `--help` shows is in its cobra
`Short`, `Long` and flags, which is why slop's passes append text to
`Long`.

Two consequences:

- Typing `slop pb kitchen help` today reaches `strictVerbGroups`' handler
  on `kitchen` and fails: `unknown command "help" for "slop pb kitchen":
  its verbs are board, clip, coll (slop pb kitchen --help)`. (Cobra's own
  `help` command is added to `top`, where no command line reaches it.)
- A verb's `--help` can name related pages simply by appending a block to
  its `Long`, as `argumentHelp` and `noteLists` do.

### 3.4 How the CLI gets the verbs: `app.verbs` and the cache

App verbs are not compiled into the CLI. On every `slop on <store> …` or
`slop <alias> <store> …`:

```mermaid
sequenceDiagram
  participant CLI as slop CLI (cmd/slop/cmds/appverbs.go)
  participant Cache as ~/.config/slop/verbs/<server>/
  participant Srv as server: app.verbs (pkg/commands/appverbs.go)
  participant K as kernel.Running
  CLI->>Cache: stores/kitchen → "pinboard@3"; apps/pinboard@3.json exists?
  CLI->>Srv: app.verbs {store: kitchen, have: "pinboard@3"}
  Srv->>K: Running(kitchen) → app pinboard, N 3, Manifest
  alt still runs pinboard@3
    Srv-->>CLI: {app, snapshot: 3, unchanged: true, files: []}
    CLI->>Cache: read apps/pinboard@3.json
  else another snapshot
    Srv->>Srv: verbFiles: files of the snapshot matching slop.verbs.include
    Srv-->>CLI: {app, snapshot: 4, files: [{path, source}, …]}
    CLI->>Cache: write apps/pinboard@4.json, stores/kitchen = pinboard@4
  end
  CLI->>CLI: appverbs.Execute(src, …)
```

The server side is `verbSources` (`pkg/commands/appverbs.go` line 128):
it opens the store at the `view` level (anyone who may view a store that
runs the app may read its verbs, even if the app store itself is private),
asks the kernel which snapshot the store runs, and reads the matching
files **as the platform** with `verbFiles` (line 165), bounded to 200 files
and 2 MiB. The client side is `Fetch` (`pkg/appverbs/appverbs.go` line 75)
with `readCached`/`writeCached`; the cache layout is documented in
`slop help using-app-verbs` ("How the CLI finds verbs").

A **pinned alias** (`slop alias add pbx store:kitchen`) keeps an installed
copy of a `Source` (`installed/pbx.json`) and checks it against a digest of
its files (`sourceDigest`, `cmd/slop/cmds/alias.go` line 286). A **folder
alias** reads the files from disk each time (`FolderSource`).

The important property for this ticket: **whatever travels in the
`app.verbs` answer is cached per snapshot, follows pinned aliases, and is
read from disk for folder aliases**, at no extra cost per command.

### 3.5 The other doors: `app.verb`, `app.tools` and MCP

Agents that cannot run the CLI's JavaScript runtime reach verbs through the
server:

- `app.verb` (`runVerb`, line 206) runs one verb on the server with its
  values as JSON. `slop app verb kitchen "coll query" --values '{"coll":"recipes"}'`.
- `app.tools` (`tools`, line 272) lists every verb of every app the caller's
  stores run, as MCP tools (`pb_coll_query`), with a JSON schema each.
- The MCP door (`/home/manuel/code/wesen/slop-computer/pkg/doors/mcp/mcp.go`)
  answers `tools/list` with **every server verb the token may call**
  (`store_new`, `app_verbs`, …) plus the app tools, and routes a call of an
  app tool to `app.verb`.

Every server verb is also a CLI command generated from its definition:
`app.verbs` is `slop app verbs <store>`, and `slop verbs` lists them all. So
a new server verb `app.docs` becomes, with no further code, the CLI command
`slop app docs <store> [slug]` and the MCP tool `app_docs`.

### 3.6 Long help for one verb today

A verb's long help (cobra `Long`) comes from, in order:

1. `long:` in `__verb__({...})`;
2. otherwise a top-level `doc` block whose front matter names the
   function: `` doc`---\nverb: query\n---\nprose` ``.

The trace through jsverbs' `scan.go`:

```text
extractor.visit(item)                       // ParsedItemDoc for doc`…`
  handleDocTemplate(raw)                    // scan.go:648
    frontmatter, body := splitFrontmatter(raw)
    target := meta["verb"] or meta["symbol"]
    file.Docs[target] = trimmed body        // dropped when no verb: key
Registry.finalizeVerbs()                    // scan.go:411
  fn.Doc = file.Docs[fn.Name]               // when the function has none
  finalizeVerb: verb.Long = fn.Doc          // scan.go:460, when long: was empty
command.go: cmds.WithLong(verb.Long)        // becomes cobra's Long
```

The goja parser slop uses does not read JSDoc comments (`fn.Doc` is set
only from `doc` blocks), and a `doc` block without a `verb:` key is
dropped. So there is exactly one long text per verb, and nowhere to put a
page that is about several verbs, or about none.

### 3.7 Glazed's help system, and how `slop help` uses it

Glazed (`github.com/go-go-golems/glazed`, v1.4.3 in `go.mod`) has a help
system that slop uses for `slop help`. Its unit is a **section**: one
markdown file with YAML front matter.

```markdown
---
Title: "Using an app's command-line verbs"
Slug: "using-app-verbs"
Short: "Run any app's verbs with slop on or an alias …"
Topics:
- app-verbs
- cli
Commands:
- "on"
- app
Flags:
- server
IsTopLevel: true
ShowPerDefault: true
SectionType: GeneralTopic
---
Apps can ship command-line verbs: …
```

| API | Where | What it does |
| --- | --- | --- |
| `model.Section` | `pkg/help/model/section.go` | `Slug, SectionType, Title, SubTitle, Short, Content, Topics, Flags, Commands, IsTopLevel, IsTemplate, ShowPerDefault, Order`. |
| `model.ParseSectionFromMarkdown` | `pkg/help/model/parse.go` | Front matter (via `adrg/frontmatter`) into a `Section`; requires `Slug` and `Title`. Uses unchecked type assertions (`title.(string)`), so a wrong type **panics**. |
| `help.NewHelpSystem` | `pkg/help/help.go:102` | A `HelpSystem` over an in-memory SQLite store (`pkg/help/store`, `modernc.org/sqlite`; full-text search with the `sqlite_fts5` build tag). |
| `(*HelpSystem).LoadSectionsFromFS`, `AddSection` | `help.go:119`, `:155` | Load pages; a page that does not parse is skipped silently. |
| `(*HelpSystem).QuerySections` | `pkg/help/dsl_bridge.go:14` | The query DSL: `type:example AND topic:db`, `"text"`. |
| `help.RenderToMarkdown` | `pkg/help/render.go:23` | Executes a template and renders the markdown with glamour (styled at a terminal, the `notty` style otherwise). |
| `help_cmd.SetupCobraRootCommand` | `pkg/help/cmd/cobra.go` | Installs `help`, `help <slug>`, `--topic`, `--command`, `--query`, `--all` on a cobra root, and a help renderer that lists, under each command's help, the sections whose `Commands` name it. |

slop's side is small. `pkg/doc/doc.go` embeds the pages under
`pkg/doc/{topics,tutorials,examples,applications}` and loads them with
`LoadSectionsFromFS`, under a `recover` because of the panic noted above.
`setupHelp` (`cmd/slop/cmds/root.go` line 201) builds one `HelpSystem`
per CLI start and calls `SetupCobraRootCommand` on slop's root.
`pkg/doc/doc_test.go` (`TestEveryPageLoads`) checks that every page parses,
because the loader would skip a bad one silently.

Two things Glazed does not offer for app pages:

- **A per-app namespace.** One `HelpSystem` holds one set of slugs; the
  help command is wired to the real root (`slop help …`), and its texts
  name `root.CommandPath() + " help"`. App pages belong under a store
  (`slop pb kitchen help`) and must not collide with slop's own slugs.
- **Untrusted input.** slop's pages are compiled in and tested. App pages
  are written by any app author and parsed by the server and every CLI
  that runs the app's verbs. The parser must not panic, must report what
  is wrong with a page, and must refuse text that is not text (terminal
  escape sequences).

So the design reuses Glazed's **page format** (and its renderer for
terminals), and not its store or help command.

## 4. Requirements

The feature must let an app author:

- R1. Write help pages as markdown files in the app's tree, in the format
  slop's own pages use, and list them in `app.json`.
- R2. Say which verbs a page is about, so the verbs' `--help` point to it.
- R3. Learn about a broken page before anyone else does: at `slop push`,
  and when previewing with a folder alias.

It must let a user of the app (a person or an agent such as OG):

- R4. List the app's pages, read one, and search them, from the same
  command line they run the verbs from: `slop <alias> <store> help`.
- R5. Find the pages from the places they already look: the store's
  `--help`, each verb's `--help`, and a search that also covers the verbs.
- R6. Read the pages of the snapshot the store runs (pages and verbs of
  one push always agree), and the pages of a pinned alias's snapshot.
- R7. Reach the same pages without the CLI's runtime: `slop app docs` and
  MCP.

Non-goals:

- Pages for slop itself (that is `slop help`, unchanged).
- Indexing app pages in `slop help` (it has no store, so no app).
- Rendering pages in the browser or the app's own page.
- HTML, images or links between apps.

## 5. Design

### 5.1 The shape of the solution

```mermaid
flowchart LR
  subgraph tree["app tree (apps/pinboard)"]
    AJ["app.json: slop.docs = [docs/*.md]"]
    MD["docs/overview.md, docs/collections.md, …"]
    VJ["verbs/*.js"]
  end
  tree -->|slop push: Client.Push checks pages first| SNAP["snapshot pinboard@4"]
  SNAP -->|app.verbs: files + docs| CLI["slop CLI: Source cached per app@snapshot"]
  SNAP -->|app.docs: list / slug / search| DOORS["slop app docs, MCP app_docs"]
  CLI --> EX["appverbs.Execute: help word, --help links, search"]
  FOLDER["folder alias: FolderSource reads docs from disk"] --> EX
```

The pages are files of the snapshot, like the verb files. They take the
path the verb files take (server → `app.verbs` → CLI cache → `Execute`),
and a second, smaller path for the doors that have no CLI (`app.docs`). One
package, `pkg/apphelp`, parses, checks, lists, links and searches pages,
and every path uses it, so a page means the same thing everywhere.

### 5.2 Decisions

Each decision below gives the context, the options, the choice and its
consequences.

**D1. Pages are markdown files with Glazed front matter, not `doc` blocks.**
jsverbs already has `doc` blocks, and slop already wraps jsverbs' parser
(SLOP3-053's stdin field), so slop could keep `doc` blocks that carry a
`slug:` instead of a `verb:`. Rejected: a page in a JavaScript template
literal cannot contain a backtick without escaping (every code span would
need `\``), is not previewed by editors or GitHub as markdown, and must be
in a file the verbs' globs include, so it would be downloaded and parsed
with the code. Markdown files with the front matter of `slop help` pages
are what authors already write for slop and Glazed (`glaze help
how-to-write-good-documentation-pages` describes the format), and a page
could later be loaded into a Glazed `HelpSystem` unchanged. **Chosen:
markdown files.** `doc` blocks and `long:` stay what they are: the long
help of one verb.

**D2. The manifest key is `slop.docs`, not `slop.verbs.docs`.**
Pages document the app, not only its verbs: what its data is, the actor
actions `slop call` reaches, the page. An app with an actor and no verbs
(agents use `slop call`) benefits as much. With `slop.docs`, `app.docs`
serves pages for such an app, and `slop on <store> help` works for it
too. **Chosen: `"slop": {"docs": ["docs/*.md"]}`**, a list of 1 to 16
globs that must end in `.md`. The suffix rule makes the selection
explicit: images or notes next to the pages are never read as pages.

**D3. Pages travel in the `app.verbs` answer, and `app.docs` serves the
other doors.** Options:

| | In `app.verbs` (chosen) | Only through a new `app.docs`, fetched on demand |
| --- | --- | --- |
| Round trips for `help`, `help <slug>`, `help --search` | none (cached) | one each |
| A verb's `--help` naming its pages | free: the pages are local | one more call per `--help`, or no links |
| Pinned alias | its pages are the pinned snapshot's | the newest snapshot's pages beside old verbs |
| Folder alias (preview before push) | `FolderSource` reads them | impossible: not pushed yet |
| Cost | the first fetch of a snapshot carries the pages (at most 2 MiB; Pinboard's are a few KiB) | none on verb calls |

The cache makes the cost of the first column one transfer per snapshot.
`app.docs` exists anyway for MCP and `slop app docs`, and it shares the
server code that reads the pages.

**D4. A strict parser of slop's own, producing Glazed-compatible pages.**
Glazed's `ParseSectionFromMarkdown` panics on a wrong type, ignores
unknown keys (`Comands:` would be silently dropped) and accepts any
bytes. `pkg/apphelp` parses the front matter with `gopkg.in/yaml.v3` into
a map, refuses unknown keys (naming the known ones), checks each value's
type, requires `Slug` (lowercase letters, digits, `-`, at most 64) and
`Title`, and refuses control characters other than tab and newline
anywhere in the file. YAML 1.2 (yaml.v3) also reads a bare `on` as a
string, the trap `pkg/doc/doc.go` documents for Glazed's YAML 1.1 parser.

**D5. `help` is a reserved word under the store.** The `help` command is
added to the store word's cobra command (`parent` in 3.3). A verb whose
path starts with `help` would collide, so `Scan` refuses it, with an error
naming the file. No app in the repository has one (checked: Pinboard,
Grove, and Tap on its branch).

**D6. Piped: markdown as written; at a terminal: rendered.** `slop help`
renders its pages with glamour even when piped (the `notty` style), which
re-wraps lines, indents everything by two spaces and turns `__verb__` into
bold "verb" (visible in `slop help app-verbs | head`). An agent reads
markdown better than any rendering of it, and code blocks must reach it
byte for byte. So `help <slug>` prints the page's markdown unchanged when
stdout is not a terminal, and renders it with Glazed's renderer
(`help.RenderToMarkdown`, glamour) when it is.

**D7. `slop push` refuses bad pages; the server tolerates them.** The push
check runs in `Client.Push`, so `slop push`, `slop dev` and `slop vendor`
all get it, before anything is uploaded. The server cannot rely on it
(older CLIs, `files.commit`, the Workshop), so when it reads pages it
leaves out what does not load and says why, and **a bad page never
breaks an app's verbs**. The CLI shows those problems under
`help`'s listing, on stderr.

**D8. Search is a small ranked word search in Go, over pages and verbs.**
Glazed's query DSL needs its SQLite store, and its text search answers
"slug - title" without the matching lines. An agent searching "remove a
tag" wants the page and the line, and the verb `clip tag`. So:
every word of the query must occur in a page (case-insensitive, in its
slug, title, short, topics, commands or content); hits are ranked by where
the words occur (slug and title first, then short, topics and commands,
then the number of content lines); each hit shows up to three matching
lines. In the CLI, the verbs' own help (path, short, long, field help) is
searched the same way and listed after the pages. `app.docs` searches
pages only (it does not scan verbs).

### 5.3 The page format

A page is a UTF-8 markdown file whose first line is `---`, followed by
YAML front matter, a line `---`, and the markdown body.

```markdown
---
Title: "Collections and queries"
Slug: collections
Short: "Rows in named collections: coll ls, coll query with --where conditions, coll insert with --set."
SectionType: GeneralTopic
Topics: [collections, queries]
Commands: [coll, "coll query", "coll insert"]
Order: 2
---
A collection is a named set of rows on a board, …

## Conditions

| Form | Meaning | Example |
| --- | --- | --- |
| `field==value` (or `=`) | equal | `--where 'kind==soup'` |
…
```

| Key | Type | Required | Meaning in app pages |
| --- | --- | --- | --- |
| `Slug` | string: `a-z`, `0-9`, `-`, at most 64 | yes | The page's name: `help <slug>`. Unique within the app. |
| `Title` | string, one line | yes | Shown in lists and as the page's heading. |
| `Short` | string, one line | no (recommended) | One sentence under the title in lists and search hits. |
| `SubTitle` | string | no | Kept, as in Glazed. |
| `SectionType` | `GeneralTopic`, `Example`, `Application`, `Tutorial` | no (`GeneralTopic`) | Groups the list. |
| `Topics` | list of strings | no | `help --topic <t>`; searched. |
| `Commands` | list of strings | no | The verbs the page is about, by their words after the store: `"coll query"`, or a group `coll` for all its verbs. Those verbs' `--help` name the page. |
| `Order` | integer | no (0) | Order within a group of the list, then by slug. |
| `Flags`, `IsTopLevel`, `IsTemplate`, `ShowPerDefault` | as Glazed | no | Accepted so that a Glazed page loads unchanged; no effect. |

Anything else in the front matter is refused: `docs/x.md: unknown key
"Comands" (the keys are Slug, Title, Short, …)`.

**Limits** (the same as the verb files'): at most **100 pages** and
**2 MiB** of pages in all.

### 5.4 The manifest block

```json
"slop": {
  "verbs": { "alias": "pb", "include": ["verbs/*.js"], "title": "board/meta" },
  "docs": ["docs/*.md"]
}
```

`apps.Parse` checks `slop.docs` as it checks `slop.verbs.include`: 1 to 16
globs, relative (no leading `/`, no `..`), each ending in `.md`
(`docs/*.md`, `docs/**/*.md`). Errors:
`app.json: slop.docs: 1 to 16 globs`,
`app.json: slop.docs: "docs/*" is not a relative glob of .md files in the tree`.

### 5.5 The wire: `app.verbs` and the CLI cache

`app.verbs` gains two fields; `appverbs.Source` mirrors them:

```go
// pkg/commands/appverbs.go
type AppVerbsOut struct {
	… // unchanged
	Files       []AppVerbFile `json:"files"`
	Docs        []AppVerbFile `json:"docs,omitempty"`        // the help pages (slop.docs), raw
	DocsProblem string        `json:"docsProblem,omitempty"` // why none were sent (limits)
}
```

The pages are sent **raw** (path and text), like the verb files: the CLI
parses them with `pkg/apphelp`, so the format can improve with the CLI and
old caches are reparsed. The server reads them in `docFiles(ctx, run)`,
which matches the snapshot's files against `slop.docs` and applies the
limits. Over a limit, it sends no pages and a `docsProblem`
("pinboard ships more than 100 help pages"), not an error, so the verbs
still work.

`app.verbs` now answers for an app that ships pages but no verbs too:
`files` is empty, `docs` holds the pages, and the `note` says so. The
`have`/`unchanged` exchange is unchanged.

**The cache format.** A cached `apps/pinboard@3.json` written by an older
CLI has no `docs` key, although the server would now send pages for that
snapshot. Since `unchanged: true` makes the CLI trust its cache, such an
entry would hide the pages until the next push. The CLI therefore writes
`"format": 2` into each cache entry, and `readCached` ignores an entry
without it: the first run after the upgrade fetches each snapshot once
more. (An entry written by the new CLI from a server that predates this
ticket has `format: 2` and no pages, which is correct until the server is
upgraded; an app pushed with `slop.docs` *before* the server upgrade then
shows its pages from its next push. The guide to app verbs says so.)

**Pinned aliases.** `sourceDigest` covers the verb files; it adds the
pages to the digest when there are any, so an installed copy without pages
keeps its digest, and one with pages is checked as a whole.

### 5.6 The CLI

The CLI changes are in `pkg/appverbs` (a new file `help.go`) and a few
lines in `cmd/slop/cmds/appverbs.go`. Everything below happens inside
`Execute`, on the per-call cobra tree, so `slop on`, every alias kind and
the remote `app.verb` path share it.

**`help`: the list.** Grouped as Glazed groups (general topics, examples,
applications, tutorials), each page with its title and short:

```text
$ slop pb Kitchen help
pinboard@2's help pages (slop pb Kitchen help <slug> reads one; help --search <words> searches them and the verbs):

General topics
  overview     Pinboard from the command line
               What a board holds, how to name it, which verb does what at which level, the ids you will see, and what the output looks like.
  collections  Collections and queries
               Rows with fields in named collections: coll insert with --set, how values are typed, coll query with --where conditions, order and limits.

Examples
  recipes      Recipes: whole command lines
               Add links from a file, retag clips in bulk, export a collection to CSV, and ask the board's agent and check what it did.
```

Pages that did not load are named on stderr (`help: docs/zz-bad.md: line
4: unknown key "Comands" (the keys are Slug, Title, …)`), and so are
`Commands` entries that name no verb (`help: docs/typo.md: Commands: "coll
qeury" is no verb or group of pinboard`).
An app without pages answers with what there is instead: its verbs
(`slop pb kitchen --help`) and slop's page about it when slop ships one.

**`help <slug>`: one page.** Piped, the markdown as written with a heading
and a footer that says where to go next:

```text
$ slop pb Kitchen help collections | cat
# Collections and queries

Rows with fields in named collections: coll insert with --set, how values are typed, coll query with --where conditions, order and limits.

A collection is a named set of rows on a board: recipes, contacts, a
…
---
Verbs: `slop pb Kitchen coll --help`
Topics: collections, queries (`slop pb Kitchen help --topic <topic>`)
All pages: `slop pb Kitchen help`
```

At a terminal the same markdown is rendered with glamour. A slug that is
no page, but words that are a verb (`help coll query`), print that verb's
`--help`, as `git help <command>` would. Anything else is an error with
the nearest slug: `no help page "colections" in pinboard@2; did you mean
"collections"? (slop pb Kitchen help lists them; slop pb Kitchen --help
lists the verbs)`, exit status 1.

**`help --search <words>`**: pages, then verbs.

```text
$ slop pb Kitchen help --search contains
2 matches for "contains" in pinboard@2:

  collections  Collections and queries (page: slop pb Kitchen help collections)
      | `~` | contains, ignoring case | `--where 'name~soup'` |

  coll query   Rows of a collection (verb: slop pb Kitchen coll query --help)
      --where 'minutes<30' --where 'tags~easy' (~ is "contains").
```

**`help --topic <t>`** lists the pages with that topic.

**Links from `--help`.** `Execute` appends to the store word's `Long` a
block listing every page (`Help pages (slop pb Kitchen help <slug>; help --search <words> searches them and the verbs):`),
and to each group's and verb's `Long` the pages whose `Commands` name it
or a group above it:

```text
$ slop pb Kitchen coll query --help
Rows of one collection. Conditions are field<op>value, for example
--where 'minutes<30' --where 'tags~easy' (~ is "contains").

Arguments:
  <coll>         The collection

Output: rows. -o json prints a JSON list, …

Help pages:
  slop pb Kitchen help overview     Pinboard from the command line
  slop pb Kitchen help collections  Collections and queries
  slop pb Kitchen help recipes      Recipes: whole command lines
```

(Pinboard's `overview` names every group in `Commands`, and `recipes`
names `coll query`, so all three pages are about this verb.)

**An app with pages and no verbs.** `noVerbs` in
`cmd/slop/cmds/appverbs.go` lets `slop on <store> help …` through when the
answer has pages, and its error for any other word ends with "its help
pages: slop on <store> help".

### 5.7 `app.docs` and MCP

```go
// pkg/commands/appverbs.go
type AppDocsIn struct {
	Store  string `json:"store" slop:"pos=1"`
	Slug   string `json:"slug,omitempty" slop:"pos=2"` // one page, whole
	Search string `json:"search,omitempty"`            // words that must all appear
	Topic  string `json:"topic,omitempty"`             // only pages with this topic
}

type AppDocsOut struct {
	Store    string        `json:"store"`
	App      string        `json:"app"`
	Snapshot int64         `json:"snapshot"`
	Alias    string        `json:"alias,omitempty"`
	Pages    []AppDocEntry `json:"pages"`          // list and search: no content
	Page     *apphelp.Page `json:"page,omitempty"` // slug: the page with its content
	Problems []string      `json:"problems,omitempty"`
	Note     string        `json:"note,omitempty"`
}

type AppDocEntry struct {
	Slug, Title, Short, Type string
	Topics, Commands         []string
	Lines                    []string // search: the matching lines
}
```

`app.docs` is a read verb on the store (`authz.StoreRead`, like
`app.verbs`), so it is also `slop app docs <store> [slug] [--search …]
[--topic …]` and the MCP tool `app_docs`. The MCP door's `initialize`
instructions get one sentence: an app's tools are its command-line verbs
(`pb_clip_add`), and `app_docs {store}` lists the help pages of the app a
store runs, `app_docs {store, slug}` reads one.

### 5.8 Where each check runs

| Check | `apps.Parse` (server, at use) | `slop push` (`Client.Push`) | server read (`docFiles`, `app.docs`) | CLI (`Execute`, `FolderSource`) |
| --- | --- | --- | --- | --- |
| `slop.docs` globs (count, relative, `.md`) | refuses: app broken | (through the server) | | `FolderSource`: a bad glob is a problem `help` names |
| at most 100 pages, 2 MiB | | refuses the push | sends none, says why | lists none, says why |
| front matter parses, known keys, types | | refuses the push | `app.docs`: leaves the page out, in `problems` | leaves the page out, says so on `help` |
| slug format, unique | | refuses the push | same | same |
| control characters, UTF-8 | | refuses the push | same | same |
| `Commands` name real verbs | | (no verbs scanned) | (no verbs scanned) | `help` warns on stderr |

### 5.9 Security

App pages are data written by the app's author, the same author whose
verbs already run on the user's machine and whose verb help is already
printed to the terminal. Pages add no new capability: they are never
executed, never fetched from anywhere but the snapshot, and read only by
people who may view a store that runs the app (the same rule as for verb
sources). Two risks remain and are handled:

- **Terminal escape sequences.** A page printed to a terminal could carry
  `ESC [ …` sequences that move the cursor, rewrite earlier output or set
  the window title. Pages with control characters other than tab, newline
  and carriage return are refused at load (push refuses; the CLI and
  server leave the page out). Glamour's rendering does not add any.
- **Size.** Bounded as verb files are (100 pages, 2 MiB), at push, on the
  server and in the CLI.

Verb `short`/`long` texts have the first risk too; that is outside this
ticket and noted as a follow-up.

## 6. Implementation guide

The work splits into seven steps that each build and test on their own.

### Step 1: `pkg/apphelp` (new)

```go
package apphelp

// File is a page's source: its path in the app's tree and its text.
type File struct {
	Path   string `json:"path"`
	Source string `json:"source"`
}

// Page is one help page.
type Page struct {
	Path, Slug, Title, SubTitle, Short, Type string
	Topics, Commands, Flags                  []string
	Order                                    int
	Content                                  string // the markdown after the front matter
}

const MaxPages, MaxBytes = 100, 2 << 20

func ValidGlob(g string) bool                 // relative, no .., ends in .md
func Match(globs []string, path string) bool  // doublestar
func Parse(path string, src []byte) (*Page, error)
func Load(files []File) (*Pages, []string)    // pages in list order; problems "path: why"
func Check(files []File) error                // limits + Load: nil, or one error naming every problem

type Pages struct{ … }
func (ps *Pages) All() []*Page                // grouped by type (Glazed's order), then Order, then slug
func (ps *Pages) Get(slug string) *Page
func (ps *Pages) Nearest(slug string) string  // for "did you mean"
func (ps *Pages) Topic(t string) []*Page
func (ps *Pages) About(path string) []*Page   // pages whose Commands name path or a group above it
func (ps *Pages) Search(q string) []Hit
type Hit struct { Page *Page; Score int; Lines []string }
func Score(words []string, fields ...Field) (int, []string) // shared with the verbs' search
```

`Parse`, in pseudocode:

```text
Parse(path, src):
  if not utf8.Valid(src): error "not UTF-8 text"
  for each line, each byte b < 0x20 except \t \n \r, or b == 0x7f:
      error "line N: a control character (0x1b): help pages are text"
  if first line != "---": error "no front matter: the file starts with ---, then Slug, Title, …"
  split at the next line "---" → front, body (missing: error "front matter not closed by ---")
  yaml.v3 decode front into map[string]any (error: "front matter: <yaml error>")
  for each key: unknown → error "unknown key %q (the keys are …)"
  string keys (Slug Title SubTitle Short SectionType): must be strings, one line
  list keys (Topics Commands Flags): must be lists of strings (trimmed, non-empty)
  Order: integer; IsTopLevel IsTemplate ShowPerDefault: booleans
  Slug: required, matches ^[a-z0-9][a-z0-9-]{0,63}$
  Title: required
  SectionType: default GeneralTopic, else one of the four
  Commands: each entry's words joined by one space
  return Page{…, Content: body with leading blank lines removed}
```

`Load` parses every file, drops a page whose slug an earlier page (by
path) already has (`docs/b.md: slug "overview" is also docs/a.md's`), and
returns the problems. `Check` adds the limits and turns the problems into
one error for the push.

`Search`, in pseudocode:

```text
words := lowercase fields of q
for each page:
  score := 0
  for each word w:
    in := false
    if w in slug or title:          score += 10; in = true
    if w in short:                  score += 5;  in = true
    if w in topics or commands:     score += 5;  in = true
    n := content lines containing w (code blocks included)
    if n > 0:                       score += min(n, 5); in = true
    if not in: skip this page       // every word must occur
  lines := up to 3 content lines containing any word, trimmed, at most 160 runes
  hits += {page, score, lines}
sort hits by score desc, then slug
```

### Step 2: the manifest (`pkg/apps/manifest.go`)

Add `Docs []string \`json:"docs,omitempty"\`` to `Slop` and, in `Parse`:

```go
if d := m.Slop.Docs; d != nil {
	if len(d) == 0 || len(d) > 16 {
		return nil, fmt.Errorf("app.json: slop.docs: 1 to 16 globs")
	}
	for _, g := range d {
		if !apphelp.ValidGlob(g) {
			return nil, fmt.Errorf("app.json: slop.docs: %q is not a relative glob of .md files in the tree", g)
		}
	}
}
```

Tests next to the existing manifest tests.

### Step 3: the server (`pkg/commands/appverbs.go`)

- `docFiles(ctx, run) ([]AppVerbFile, string, error)`: like `verbFiles`,
  but matching `run.Manifest.Slop.Docs` with `apphelp.Match`; over a limit
  it returns no files and the problem text.
- `verbSources`: an app with pages but no verbs is answered (files empty,
  docs set, note "ships no command-line verbs; its help pages: slop on
  <store> help"); otherwise the docs are added beside the files after the
  `have` check. `runVerb` and `tools` do not need pages: `verbSources`
  takes a `withDocs bool`.
- `app.docs`: `docSources` (open the store at view, `Running`, `docFiles`),
  `apphelp.Load`, then by input: one page by slug (`not_found` with the
  nearest slug), the search hits, the topic's pages, or all pages.
- `source(o)` copies `Docs` and `DocsProblem` into the `appverbs.Source`.

Tests in `/home/manuel/code/wesen/slop-computer/pkg/host/pinboard_verbs_test.go`
(it pushes the real `apps/pinboard`): `app.verbs` carries the pages;
`have` still answers `unchanged`; `app.docs` lists, shows, searches,
filters by topic, answers `not_found` for an unknown slug; a pushed app
with one bad page serves the others and names the bad one in `problems`
(push through the API, which does not check).

### Step 4: the CLI's sources (`pkg/appverbs`)

- `Source` gets `Docs []File`, `DocsProblem string` and `Format int`.
- `writeCached` sets `Format = cacheFormat` (2); `readCached` returns nil
  for any other format.
- `FolderSource` reads `slop.docs` from the folder's `app.json` and the
  matching files under its directory, with the limits.
- `cmd/slop/cmds/alias.go` `sourceDigest` adds the pages when there are
  any.

### Step 5: the help word and the links (`pkg/appverbs/help.go`, new)

In `Execute`, after the Glazed commands are added to `parent`:

```text
pages, problems := apphelp.Load(src.Docs); add src.DocsProblem to problems
problems += commandsProblems(pages, reg)            // Commands entries that name no verb
parent.AddCommand(helpCommand(parent, use, src, reg, pages, problems, stdout, stderr))
linkPages(parent, use, pages)                       // Long of the store word, groups and verbs
```

`helpCommand` is a plain cobra command: `Use: "help [slug | verb words]"`,
flags `--search` (string) and `--topic` (string), `Args: ArbitraryArgs`.
Its `RunE`:

```text
switch:
  --search given:  hits := pages.Search(q) + verbHits(reg, q); print them, or "no page or verb matches"
  --topic given:   list pages.Topic(t)
  no args:         list all (problems on stderr)
  pages.Get(args[0]) != nil: print the page (raw if stdout is not a terminal, else glamour), then the footer
  parent.Find(args) is a verb or group: print its help (cmd.Help())
  else: error no help page …, did you mean …
```

`Scan` refuses a verb whose path starts with `help` (D5).

### Step 6: the push check (`pkg/client/folder.go`)

In `Client.Push`, after `ReadDir` and before any call:

```text
appJSON := data[sha of "app.json"]; none → return
decode only {"slop": {"docs": [...]}}; empty → return
files := every listed path that apphelp.Match(docs, path), with its data
if err := apphelp.Check(files); err != nil:
    return "app.json's slop.docs: <n> help pages do not load; nothing was pushed:\n  docs/x.md: …"
```

Test in `pkg/client`: a folder with a bad page fails before any request
(the test client points at an unreachable server).

### Step 7: the doors, the docs and the example

- `pkg/doors/mcp/mcp.go`: the `instructions` sentence (5.7).
- `cmd/slop/cmds/appverbs.go`: `noVerbs` lets `help` through for an app
  with pages; `appGuide` unchanged.
- Help pages, `/home/manuel/code/wesen/slop-computer/pkg/doc/`:
  - new `topics/43-app-help-pages.md` (`slop help app-help-pages`): the
    format, the manifest key, linking, checks, limits, search, for
    authors;
  - `topics/41-using-app-verbs.md`: a section "An app's help pages" for
    users and agents, troubleshooting rows;
  - `topics/11-app-manifest.md`: the `slop.docs` row, section and errors;
  - `tutorials/04-app-verbs.md`: a short "Help pages" section that points
    to `app-help-pages`;
  - `topics/12-building-an-app-playbook.md` step 9: any app writes its own
    pages; apps shipped with slop also get a `slop help <app>` page.
- The example: `apps/pinboard/docs/` with three pages (overview,
  collections, recipes for agents) and `"docs": ["docs/*.md"]` in
  `apps/pinboard/app.json`. Every command in them is run against a local
  server before it is written down.

## 7. How Tap would move to app help pages

Tap (`apps/tap` on `task/slop3-052-tap`) has two kinds of documentation
for OG today:

1. `slop help tap` (`pkg/doc/applications/04-tap.md`, about 10 KB in
   slop's repository): setup, concepts, the verbs.
2. `slop tap <store> api show [name]` and `api search <words>`
   (`apps/tap/verbs/api.js` over `apps/tap/verbs/lib/help.js`): the
   JavaScript API that the dashboard agent and OG write against, with
   signatures, examples and tags, searched together with the example
   boards' source and **the store's own event types and fields**.

With app help pages, the recommended move is:

- **Concepts, workflows and the verb reference** go to
  `apps/tap/docs/*.md`: `overview` (what Tap is, events, runs, boards),
  `pushing-events` (`push`, `batch` with stdin, NDJSON, `Commands:
  [push, batch]`), `queries` (`q`, `sql`), `boards`, `handlers`,
  `recipes` (`SectionType: Example`). `slop help tap` keeps setup and
  deployment (it is about installing Tap on a server, which is slop's
  business) and points to `slop tap <store> help`.
- **The static API reference** in `lib/help.js` is still needed by the
  page's agent (`help('ws.rows')` in the browser), so it stays the source
  of truth, and a small node script generates `docs/api.md` from it (one
  section per entry: signature, returns, text, example), with a node test
  that fails when the generated page is stale. `slop tap <store> help api`
  and `help --search ws.rows` then replace `api show` and `api search`
  for the static part.
- **The store-specific part** (this store's event types and fields) is
  data, not documentation: it stays a verb (`types`, `fields` exist).
  `api search` can be retired once `help --search` covers the rest, or
  kept as a thin verb that searches the store's types only.

Nothing in this ticket changes `apps/tap`; the SLOP3-052 work decides
when to move.

## 8. Testing and validation plan

| Layer | What | Where |
| --- | --- | --- |
| unit | `Parse`: a good page; no front matter; unclosed; unknown key; wrong types; bad slug; missing title; bad `SectionType`; control characters; not UTF-8; a bare `on` is a string | `pkg/apphelp/apphelp_test.go` |
| unit | `Load`: duplicate slugs, order, problems; `Check`: limits; `Search`: AND, ranking, lines; `About`: verb, group, prefix | same |
| unit | manifest `slop.docs` errors | `pkg/apps/manifest_test.go` |
| unit | `Execute`: `help` list, `help <slug>` (raw when piped), `--search` pages and verbs, `--topic`, `help coll query`, unknown slug, `--help` links on store word, group and verb, problems on stderr, a reserved `help` verb refused | `pkg/appverbs/help_test.go` |
| unit | cache: an entry without `format` is refetched; `FolderSource` reads pages | `pkg/appverbs` |
| unit | push check refuses bad pages before any request | `pkg/client` |
| host | `app.verbs` with pages, `unchanged`; `app.docs` list/slug/search/topic/not_found/problems | `pkg/host/pinboard_verbs_test.go` |
| docs | every slop help page loads | `pkg/doc/doc_test.go` (existing) |
| e2e | a local `slop serve --local` on a scratch port; push Pinboard; `slop pb <store> help`, `help <slug>`, `--search`, verb `--help`; `slop app docs`; a bad page refused by `slop push`; the old binary's answer to `help` for comparison | `scripts/01-serve.sh`, `02-setup.sh`, `03-e2e.sh` in this ticket |

Where it is meaningful, a test is shown to fail without the change (for
example, the cache test against the old `readCached`).

## 9. Risks and open questions

1. **`slop.docs` or `slop.verbs.docs`.** D2 chooses the former. If
   reviewers prefer the pages to be strictly a verbs feature, the change
   is one struct field and the no-verbs branch of `verbSources`.
2. **Push refusal.** A bad page refuses the whole push (D7). An author in
   a hurry cannot push code with a page in progress; the fix is to move the
   page out of the glob. Is a `--no-check` escape hatch wanted? Not built.
3. **Global search.** `slop help --search` does not search app pages
   (there is no store). An agent with aliases might expect it; out of
   scope.
4. **Escape sequences in verb help** (`short`, `long`, field help) are
   printed unfiltered today; the same filter could apply there.
5. **An app pushed with `slop.docs` before the server knew the key**: its
   pages show from its next push (5.5).

## 10. API and file reference

| What | Path |
| --- | --- |
| Manifest | `/home/manuel/code/wesen/slop-computer/pkg/apps/manifest.go` |
| Server verbs `app.verbs`, `app.verb`, `app.tools`, `app.docs` | `/home/manuel/code/wesen/slop-computer/pkg/commands/appverbs.go` |
| CLI sources, cache, scan, the per-call tree | `/home/manuel/code/wesen/slop-computer/pkg/appverbs/appverbs.go` |
| Folder aliases | `/home/manuel/code/wesen/slop-computer/pkg/appverbs/folder.go` |
| Remote run, `Cache`, `InputSchema` | `/home/manuel/code/wesen/slop-computer/pkg/appverbs/remote.go` |
| The help word (new) | `/home/manuel/code/wesen/slop-computer/pkg/appverbs/help.go` |
| Page parsing, search (new) | `/home/manuel/code/wesen/slop-computer/pkg/apphelp/apphelp.go` |
| `slop on`, aliases, `noVerbs`, `appGuide` | `/home/manuel/code/wesen/slop-computer/cmd/slop/cmds/appverbs.go` |
| Pinned aliases, `sourceDigest` | `/home/manuel/code/wesen/slop-computer/cmd/slop/cmds/alias.go` |
| `slop help` setup | `/home/manuel/code/wesen/slop-computer/cmd/slop/cmds/root.go` (`setupHelp`) |
| `slop push`, `Client.Push` | `/home/manuel/code/wesen/slop-computer/pkg/client/folder.go` |
| MCP door | `/home/manuel/code/wesen/slop-computer/pkg/doors/mcp/mcp.go` |
| slop's help pages | `/home/manuel/code/wesen/slop-computer/pkg/doc/` |
| Pinboard (the example) | `/home/manuel/code/wesen/slop-computer/apps/pinboard/` |
| jsverbs scan (`handleDocTemplate`, `finalizeVerb`) | `…/go-go-goja@v0.10.8-0.20261108231830-9d7ede7027c7/pkg/jsverbs/scan.go` |
| Glazed section model and parser | `…/glazed@v1.4.3/pkg/help/model/{section,parse}.go` |
| Glazed help command and renderer | `…/glazed@v1.4.3/pkg/help/cmd/cobra.go`, `…/pkg/help/render.go` |
| The closest earlier ticket (verb stdin) | `/home/manuel/code/wesen/slop-computer/ttmp/2026/12/18/SLOP3-053--verb-stdin-an-app-s-command-line-verbs-read-piped-input-through-a-declared-field/` |
