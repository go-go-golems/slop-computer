---
Title: 'slop vendor add from a folder or a store: an intern''s guide'
Ticket: SLOP3-034
Status: active
Topics:
    - slop
    - apps
    - vendoring
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://cmd/slop/cmds/vendor.go
      Note: the command, source parsing, onApp
    - Path: repo://pkg/client/folder.go
      Note: fileBytes and RefAt, reused by the store capture
    - Path: repo://pkg/commands/files.go
      Note: files.ls, files.cat, snap.ls and their view checks
    - Path: repo://pkg/npmvendor/build.go
      Note: bundle; where the resolve guard and TsconfigRaw go
    - Path: repo://pkg/npmvendor/vendor.go
      Note: Add, Options, Package (the lock row), Remove, Check
    - Path: repo://pkg/store/files.go
      Note: Store.Ref (numbers unchecked), guardCode, tree limits
ExternalSources: []
Summary: 'Design and implementation guide for two new slop vendor add sources: a local folder and store:<store>[@<rev>][/<dir>], both staged into the existing npm pipeline; reads at one snapshot number under the caller''s view permission; a tree digest and a source object in vendor.json; a build that reads only captured files. Synthesized from the SLOP3-035 design experiment.'
LastUpdated: 2026-12-01T05:40:17.005385416-05:00
WhatFor: Implementing folder and store sources for slop vendor add.
WhenToUse: Before changing pkg/npmvendor or cmd/slop/cmds/vendor.go for kit sharing.
---

# slop vendor add from a folder or a store: an intern's guide

This chapter designs two new sources for `slop vendor add`: a folder on
the author's disk, and the published code of another store, pinned to a
snapshot. By the end you should understand how slop stores app code
(trees, snapshots and refs), how `slop vendor add` turns an npm package
into files in an app today, how the CLI reads another store's files and
under whose authority, and how the two new sources fit into the existing
vendoring pipeline with one change at its start.

The motivating case is a **kit**: a small package with a page half and an
actor half, for example a helper that streams a model's answer into the
store and a page component that shows it, used by several apps. Today the
only way to share it is to copy its files into each app by hand. npm is the
only source `slop vendor add` knows, and a kit under development is not on
npm.

The design in one paragraph: the source argument of `slop vendor add`
becomes one of three forms: an npm spec (as today), a path starting with
`./`, `../` or `/` (a folder), or `store:<store>[@<ref or n>][/<dir>]` (a
store's code at one snapshot). The two new sources copy the package's
files into the same temporary `node_modules/<name>` directory the npm
source fills, and everything after that point (esbuild bundles for pages
and the actor, type declarations, the lock, `slop.imports`) is today's code
unchanged. The lock row gains a `source` object and a content digest, so
the vendored files record where they came from. Reading a store uses the
caller's own view permission and the existing `files.ls` and `files.cat`
verbs, at one snapshot number.

## 1. The parts of slop this change touches

### 1.1 Trees, snapshots and refs

A **store** holds an app's data and its files. Its files live in a
**tree**: paths with content, each file identified by its SHA-256
(`store.File{Path, SHA256, Size}`, `pkg/store/files.go:21`). A
**snapshot** is an immutable, numbered copy of the tree
(`store.Snapshot{N, Tree, Message, By, At}`, `files.go:351`). A **ref** is
a name that points at a snapshot number and can move: `main` is the
published code, `draft` the code being prepared. `slop push` writes a new
snapshot; publishing moves `main` to it.

An app's code can live in a different store from the one it runs in. An
**instance** is a store that runs another store's app: `app.status` on it
reports the instance (`store`), the **app store** whose code it runs
(`app`), the ref it follows (`ref`) and the snapshot it runs (`n`)
(`AppStatusOut`, `pkg/commands/mounts.go:421`). People usually know the
instance's name (the room they use), not the app store's.

### 1.2 What `slop vendor add` does today

`slop vendor add preact@10.24.3 preact preact/hooks` makes an npm package
usable from an app without a server-side `npm install`
(`slop help deploying-apps`, section 11). The command is
`cmd/slop/cmds/vendor.go`; the work is `npmvendor.Add`
(`pkg/npmvendor/vendor.go:102`):

```text
Add(Options{Dir, Spec, Entries, Actor, Registry}):
  name, range = splitSpec(Spec)                         vendor.go:94
  check every entry is name or name/…                    vendor.go:111
  read app.json and vendor/vendor.json (the lock)
  tree = registry.resolveAll(name, range)               registry.go:235
  for each package in tree: download tarball, checkIntegrity (SRI), unpack
      into work/node_modules/<path>                     registry.go:118, 134; build.go:24
  for pages and for the actor (entries already installed plus the new ones):
      bundle(work, name, entries, actor, peers)          build.go:100
  declarations(work, …)                                  build.go:180
  prepare(app.json, lock, …) → new files, import maps, lock row   vendor.go:388
  commit: write vendor/<name>@<version>/…, app.json slop.imports, vendor.json
```

Three details matter for the new sources:

- **Two builds.** Pages get one ES-module build for the browser (ES2022,
  with shared chunks); the actor gets one CommonJS build per entry for goja
  (neutral platform, ES2020, `main` before `module`), written as `.cjs`
  (`build.go:120–135`).
- **Peers stay imports.** A package's `peerDependencies` are passed to
  esbuild as externals, so the bundle imports them by name and the app must
  map them itself; `Add` warns with the `slop vendor add` command that
  would provide each missing one (`vendor.go:237–251`).
- **The lock.** `vendor/vendor.json` holds one `Package` row per vendored
  package: `version`, `integrity` (the npm SRI string), `dependencies`,
  the `page` and `actor` import maps, and the SHA-256 of every file written
  (`vendor.go:39`). `slop vendor` (no subcommand) checks the files on disk
  against those hashes (`Check`, `vendor.go:318`).

With `--store <app store>`, `onApp` (`vendor.go:107`) pulls the store's
draft into a temporary folder, runs the same code there, and pushes the
result back as the new draft, conditional on the draft not having moved.

### 1.3 Reading another store's files from the CLI

The CLI reaches a store through verbs. Two read a tree at a snapshot:

| Verb | Input | Authority | Result |
|---|---|---|---|
| `files.ls` | `store`, `prefix`, `at` (a number or a ref name) | view on that store (`files.go:46`) | `[]store.File` whose path starts with `prefix` |
| `files.cat` | `store`, `path`, `at`, `as: "base64"` | view on that store | the file's bytes |
| `ref.ls` | `store` | read | `{refName: n}` |
| `snap.ls` | `store` | read (`files.go:186`) | `[]store.Snapshot`, newest first |

The client wraps them: `Client.fileBytes` calls `files.cat` with
`as: "base64"` (`pkg/client/folder.go:179`), `Client.RefAt` resolves a ref
name through `ref.ls` (`folder.go:132`), and `Client.Pull` copies a whole
tree (`folder.go:146`).

Two facts shape the design. First, `files.ls` filters by plain string
prefix (`files.go:65`): a prefix `kits/room` also matches
`kits/room-old/…`, so the prefix must end in `/`. Second, a snapshot number
is not checked for existence: `Store.Ref` returns any number as it is
(`pkg/store/files.go:398`), so `files.ls --at 999` on a store with ten
snapshots lists nothing rather than failing, and `RefAt` returns 0 for a
ref that does not exist. The design fixes the first in the store (V3,
section 4.3) and checks the second in the CLI.

### 1.4 Who may change an app's code

Pushing app code is a platform admin's act. `files.push` and
`files.commit` require `StoreAdmin` (`pkg/commands/files.go:161`), and the
store refuses a write to a tree that holds `app.json` unless the turn's
permit carries the code right (`Turn.guardCode`, `pkg/store/files.go:535`),
which only a platform admin's permit has (`code: p.IsAdmin()`,
`pkg/access/permit.go:131`). An app therefore runs only code an admin
pushed into it.

Vendoring does not change this. It writes files into the consuming app's
folder (or its draft, with `--store`); those files reach the running app
only through the same admin push as any other code. The source store's
later changes cannot reach the consumer: its bytes were copied, not
linked.

At runtime, an actor can already read another store's files through a
binding, but only as data (`slop help actors`, "Calls between stores"); a
page loads only its own app's files (`pkg/doors/pages/code.go:74`). Neither
supplies code to import. Vendoring is the path for that.

### 1.5 How TypeScript is compiled

App TypeScript is compiled per file by `tscompile.Compile`
(`pkg/tscompile/tscompile.go:101`) under the app's own `tsconfig.json`,
which supplies the options that change output (`jsx`,
`jsxImportSource`, …) and whose `extends` is not followed. Vendored code
is different: esbuild bundles it, and by default esbuild looks for a
`tsconfig.json` next to each source file and in its parent directories, and
follows `extends`. A probe in the experiment (Fable's cell,
`01-bundle-kit-probe.go`) showed both sides: a `.tsx` file inside
`node_modules` compiled with its package's `tsconfig.json`
(`React.createElement`), and with `TsconfigRaw` set the same file compiled
with the given settings (`preact/jsx-runtime`).

## 2. Decisions

| # | Decision | Simplest alternative | Why |
|---|---|---|---|
| V1 | One positional source: `./…`, `../…` or `/…` is a folder; `store:<store>[@<rev>][/<dir>]` is a store; anything else is npm. | Separate flags (`--from-folder`, `--from-store`). | The source stays in the position the npm spec has. An npm name cannot contain `:` or start with `.` or `/`, so the forms cannot collide. A bare `room-kit` keeps meaning npm even if a folder of that name exists. |
| V2 | Both sources stage files into `work/node_modules/<name>`; bundling, declarations, `prepare` and `commit` are unchanged. | Copy the kit's source files into `vendor/` and let `tscompile` compile each file. | Per-file compilation does not resolve a kit's relative imports into one module, nor make CommonJS for the actor. One build path for all three sources. |
| V3 | A store revision is a ref name (default `main`) or a number; a name is resolved once to a number and every read uses that number. `Store.Ref` is changed to refuse a number that has no snapshot. The lock records the number. | Read at the ref name; check a number with `snap.ls` in the CLI. | `main` can move between `files.ls` and the last `files.cat`; reading at one number means the files come from one snapshot, and the lock names it. A missing number is a store bug, not a vendoring one: today `files.ls`, `files.cat`, `slop pull --at` and actor and page reads at a snapshot all read an empty tree for it. Fixing `Store.Ref` once is a few lines (section 4.3). |
| V4 | If `app.status` says the named store runs another store's app, the files are read from that app store, and the command says so. | Require the app store's name. | The request is "the files of the app running in another store"; people know the instance. |
| V5 | Reading a store needs the caller's own view permission on the store whose files are read. | A new "may vendor from" permission, or reading through the instance's binding. | `files.ls` and `files.cat` already check it, and a person who can view the code can already `slop pull` it. Vendoring copies nothing they could not read. |
| V6 | The lock row's `integrity` is a SHA-256 over the package's files; its `version` is `tree-` and the first 12 hex digits of it; a new `source` object says where the files came from. | Use `package.json`'s `version`. | The brief requires integrity and revision. A folder has no revision but its content, a kit may have no version, and an edit without a version bump would otherwise keep the same label. |
| V7 | Kits bundle their dependencies or declare them as peers; a non-empty `dependencies` is refused. | Resolve a kit's dependencies from npm. | A pinned folder or snapshot would then also depend on the registry at add time. npm packages are vendored with `slop vendor add <npm>` and shared as peers. |
| V8 | The build reads only the captured files: an esbuild resolve plugin keeps imports inside the package or in its declared peers, and `TsconfigRaw` is the kit's own `tsconfig.json` (not following `extends`), or `{}`. | Rely on the staging directory. | esbuild resolves absolute imports and follows `tsconfig` `extends` anywhere on disk. A store kit is written by someone else; `import cfg from "/home/…/config.json"` would put a local file into output the admin pushes. |
| V9 | Re-adding updates; adding a name that is vendored from a different origin is refused until `slop vendor rm`. | Replace silently. | An import name should not change supplier (npm to folder, one store to another) without the author saying so. |

### The source, in detail

`store:` is a prefix the CLI parses before npm's `splitSpec`:

```text
store:<store>[@<rev>][/<dir>]
  store  a store name                              store:lobby
  rev    a ref name or a snapshot number            store:lobby@main, store:lobby@17
  dir    the package's directory in the tree        store:lobby@17/kits/room-kit
```

`dir` must be a clean relative path (`store.ValidFilePath`,
`pkg/store/files.go:39`); without it the package is the tree's root, whose
`package.json` sits beside the app's `app.json`. A folder path is resolved
against the shell's working directory before `onApp` changes into a
temporary copy for `--store` (`vendor.go:107`).

### Who may vendor from a store, in detail

The person running the command needs view permission on the store whose
files are read: the app store, when the named store is an instance. A
person who can see the instance but not its app store gets the app store's
normal refusal from `files.ls`. No admin right on the source is needed and
none is used: the source store only answers reads. The consuming side is
unchanged: writing the consumer's folder needs nothing; pushing it needs a
platform admin (section 1.4).

## 3. The kit, and the commands

A kit is an ordinary package directory. Its `package.json` names it and
lists its entry points through `exports`, which esbuild already resolves:

```text
kits/room-kit/
  package.json      {"name": "room-kit", "exports": {"./page": "./page.ts", "./actor": "./actor.ts"},
                     "peerDependencies": {"preact": "*"}}
  page.ts           export function Answer(props) { … }   // imports preact, ./shared.ts
  actor.ts          export function streamAnswer(db, id, text) { … }
  shared.ts
  tsconfig.json     {"compilerOptions": {"jsx": "react-jsx", "jsxImportSource": "preact"}}
```

```sh
# From a folder next to the app (the app's folder is the current directory)
slop vendor add ../kits/room-kit room-kit/page
slop vendor add --actor ../kits/room-kit room-kit/actor

# From the published code of the app the store "lobby" runs
slop vendor add store:lobby/kits/room-kit room-kit/page                # main, resolved to its number
slop vendor add --actor store:lobby@17/kits/room-kit room-kit/actor    # snapshot 17

# Into an app store's draft instead of a folder (as today)
slop vendor add --store chat-app store:lobby@17/kits/room-kit room-kit/page

slop vendor            # check vendored files against the lock; shows each source
slop vendor rm room-kit
```

The app then uses the kit like any vendored package:

```js
// page code
import { Answer } from 'room-kit/page';
// actor.js
const { streamAnswer } = require('room-kit/actor');
```

`room-kit` has no default export path, so the entry names are given
explicitly, as with any npm package. `preact` is a peer: the bundle imports
it by name, and the app maps it with its own `slop vendor add preact`; the
existing warning names that command when the map is missing.

## 4. How an add runs

```mermaid
flowchart LR
    A[npm spec] -->|resolveAll, tarballs, SRI| W
    B[folder] -->|walk regular files| C[captured files]
    D[store:...] -->|app.status, ref.ls, files.ls, files.cat at n| C
    C -->|digest, package.json name| W[work/node_modules/name]
    W --> E[bundle: page ESM, actor CJS]
    E --> F[declarations, prepare]
    F --> G[vendor/name@version/..., slop.imports, vendor.json]
```

Only the boxes on the left are new. The capture step produces a list of
`(relative path, bytes)` pairs, the same for both new sources:

```text
captureFolder(root):
  require root is a directory, not a symbolic link
  walk root; skip any path segment that starts with "." or is "node_modules"
  for each entry: refuse a symbolic link or a non-regular file
                  read bytes; add (relative slash path, bytes)

captureStore(c, store, rev, dir):
  st = c.Call("app.status", {store, peek: true})
  code = st.app if st.app != "" and st.app != store else store       // V4
  n = rev is a number ? rev : c.RefAt(code, rev or "main")
  if rev is a name and n == 0: fail "no snapshot or ref <rev>"
  files = c.Call("files.ls", {store: code, at: n, prefix: dir + "/"})   // "/" ends the prefix;
                                    // a missing n fails here with not_found (section 4.3)
  if files is empty: fail "<code>@<n> has no files under <dir>/"
  for each f in files (skipping the same "." and node_modules segments):
      b = c.fileBytes(code, f.Path, n)                                 // files.cat at n
      require sha256(b) == f.SHA256 and len(b) == f.Size
      add (f.Path without "dir/", b)

stage(files):
  check limits (section 7); parse package.json; require a valid package name
  require no "dependencies"                                            // V7
  digest = treeDigest(files); write files to work/node_modules/<name>
```

`app.status` is called with `peek: true` because a plain status activates
a pending version (`mounts.go:434`); a command that only reads must not.

Everything after `stage` is today's `Add`, with three inputs that differ
for the new sources: the package's `peerDependencies` become the externals
(as for npm), the resolve plugin and `TsconfigRaw` of V8 are set, and the
lock row gets the new fields.

### 4.1 The digest and the lock row

```text
treeDigest(files):
  sort files by path (byte order)
  h = sha256()
  for each (path, bytes): h.write(path); h.write(0x00); h.write(sha256(bytes))
  return h.sum()
```

The NUL separator and the fixed-length file hash make the encoding
unambiguous. The digest depends only on paths and contents, not on file
times, modes or the order the filesystem lists them in, so the same kit
gives the same digest from a folder and from a store.

```json
"room-kit": {
  "version": "tree-3f9a0c41d2e7",
  "integrity": "sha256-P5oMQdLn…",
  "source": {"kind": "store", "server": "https://slop.example", "store": "room-app",
             "snapshot": 17, "dir": "kits/room-kit"},
  "page":  {"room-kit/page": "vendor/room-kit@tree-3f9a0c41d2e7/page.js"},
  "actor": {"room-kit/actor": "vendor/room-kit@tree-3f9a0c41d2e7/actor.cjs"},
  "files": {"vendor/room-kit@tree-3f9a0c41d2e7/page.js": "<sha256>", "…": "…"}
}
```

A folder's source is `{"kind": "folder", "path": "../kits/room-kit"}`,
the path relative to the app's folder (absolute if it cannot be made
relative). `server` is the configured server URL without credentials.
`source` is added to `npmvendor.Package` with `omitempty`: a lock with only
npm rows reads and writes exactly as before.

### 4.2 The build reads only what was captured

esbuild would otherwise read outside the staged package in two ways, and
both are closed for the new sources:

```go
// pkg/npmvendor/build.go — proposed, for folder and store sources only
plugin := api.Plugin{Name: "kit-only", Setup: func(b api.PluginBuild) {
	b.OnResolve(api.OnResolveOptions{Filter: ".*"}, func(a api.OnResolveArgs) (api.OnResolveResult, error) {
		if isBare(a.Path) {
			if isPeer(a.Path, peers) { return api.OnResolveResult{Path: a.Path, External: true}, nil }
			if a.Kind == api.ResolveEntryPoint || isSelf(a.Path, name) {
				return api.OnResolveResult{}, nil   // the entries, and the package importing itself by name
			}
			return api.OnResolveResult{}, fmt.Errorf("%s imports %s: a kit bundles its code or declares it in peerDependencies", a.Importer, a.Path)
		}
		p := filepath.Clean(filepath.Join(filepath.Dir(a.Importer), a.Path))
		if filepath.IsAbs(a.Path) || !within(p, pkgDir) {
			return api.OnResolveResult{}, fmt.Errorf("%s imports %s, outside the package", a.Importer, a.Path)
		}
		return api.OnResolveResult{}, nil   // esbuild resolves it (extensions, index files)
	})
}}
opts.Plugins = append(opts.Plugins, plugin)
opts.TsconfigRaw = kitTsconfig   // the captured tsconfig.json, or "{}"; extends is not followed
```

`TsconfigRaw` follows `tscompile`'s rule for app code (section 1.5): the
package's own settings decide `jsx` and `jsxImportSource`, and nothing
outside the package is read. A kit written with
`"jsxImportSource": "preact"` builds as its author tested it.

### 4.3 The store change: a snapshot number must exist

`Store.Ref` (`pkg/store/files.go:398`) resolves a ref name with a query and
returns `ErrNotFound` for an unknown name, but returns any number as it is.
The change makes a number take the same path, with the query the store
already uses before moving a ref (`files.go:264`):

```go
if n, err := strconv.ParseInt(at, 10, 64); err == nil {
	var c int
	if err := s.ro.QueryRowContext(ctx, `SELECT count(*) FROM _snapshots WHERE n = ?`, n).Scan(&c); err != nil {
		return 0, err
	}
	if c == 0 {
		return 0, ErrNotFound
	}
	return n, nil
}
```

Every caller already handles `ErrNotFound` from an unknown ref name:
`files.ls` and `files.cat` answer `not_found: no snapshot or ref <at>`
(`noSnapshot`, `pkg/commands/files.go:33`), and the actor's store reads,
the page's file reads and previews (`pkg/actor/modules.go:496`,
`pkg/doors/pages/storebytes.go:80`, `pkg/commands/preview.go:40`) report
their own not-found. With the change, a mistyped `store:lobby@999` fails at
the first `files.ls` with the server's message, and so does
`slop pull --at 999`, which today writes an empty folder.

## 5. Updating and removing

**Update** is the same command again. For a folder, `slop vendor add
../kits/room-kit room-kit/page` after editing the kit captures the new
files; a new digest gives a new `version`, so the outputs move to a new
`vendor/room-kit@tree-…/` directory and the old one is removed, as an npm
version change does today. For a store, name the new revision
(`store:lobby@18/…`) or let `main` resolve to its current number. As
today, an add rebuilds every entry name already installed for the package
on both sides, so updating the page half from a changed kit rebuilds the
actor half from the same files.

**Changing origin is refused.** Before building, `Add` compares the new
source with the lock row of the same name. A different `kind`, folder
path, server, store or `dir` fails with
`room-kit is already vendored from <origin>; run slop vendor rm room-kit first`.
A different revision or content at the same origin is an update. This
check runs for npm adds too, so `slop vendor add room-kit` cannot silently
replace a folder kit with an npm package of the same name.

**Remove** is unchanged: `slop vendor rm room-kit` deletes the recorded
files and import names using only the lock (`Remove`, `vendor.go:284`). It
needs neither the folder nor the source store.

**Check** (`slop vendor`) is unchanged except that each row's output shows
its source, so a reviewer sees `room-kit  store room-app@17/kits/room-kit`
next to `preact  npm 10.24.3`.

## 6. Errors

`slop vendor` reports errors as Go errors with a message, as today; a
verb's refusal keeps its code and message from the server.

| Where | Message |
|---|---|
| Parsing `store:` | `store source is store:<store>[@<ref or number>][/<directory>]`; `invalid package directory <dir>` |
| Folder | the OS error for a missing path; `<path>: symbolic links are not package files`; `<path>: not a regular file` |
| Store reads | the verb's own error (`not_found`, `permission_denied`) for an unknown or hidden store, and `not_found: no snapshot or ref <n>` for a missing number (section 4.3); `no snapshot or ref <rev>` from the CLI for an unknown ref name (the same message); `<store>@<n> has no files under <dir>/` |
| Store bytes | `<store>@<n>/<path>: expected sha256 <a>, got <b>` |
| Package | `no package.json in <source>`; the existing `"<name>" is not a package name`; `<name>: a kit bundles its dependencies or declares them as peers` |
| Origin | `<name> is already vendored from <origin>; run slop vendor rm <name> first` |
| Build | `<file> imports <path>, outside the package`; `<file> imports <name>: a kit bundles its code or declares it in peerDependencies`; the existing `bundling <name>: …` |
| Push (`--store`) | unchanged: the draft moved (`conflict`), or the caller is not a platform admin (`permission_denied`) |

## 7. Limits

| Limit | Value | Reason |
|---|---|---|
| Files in one package | 5,000 | A store tree's limit (`MaxTreeFiles`, `pkg/store/files.go:33`): a store source cannot hold more, and a folder gets the same bound. |
| One file | 50 MiB | A tree file's limit (`MaxTreeFile`, `files.go:31`). |
| Bytes captured in one add | 256 MiB | npm's unpacked limit for one add (`maxUnpacked`, `registry.go:40`). |
| Store requests | the client's existing request timeout | No new timeout or retry. |

## 8. Files and phases

| File | Change |
|---|---|
| `pkg/npmvendor/source.go` (new) | `Source`, `captureFolder`, `stage`, `treeDigest`; the capture callback type for stores. |
| `pkg/npmvendor/vendor.go` | `Options` gains `Folder string`, `Store func(ctx, add func(path string, b []byte) error) error` and `Source *Source`; `Add` stages from them instead of the registry when set; `Package.Source`; the origin check; `Check` reports sources. |
| `pkg/npmvendor/build.go` | The resolve plugin and `TsconfigRaw` for the two new sources. |
| `cmd/slop/cmds/vendor.go` | Parse the source forms; resolve a folder path before `onApp`; usage and examples. |
| `cmd/slop/cmds/vendor_store.go` (new) | `captureStore`: `app.status --peek`, `ref.ls`, `files.ls`, `files.cat`, hash checks. |
| `pkg/client/folder.go` | Export `fileBytes` as `FileBytes` for `captureStore`. |
| `pkg/store/files.go` | `Store.Ref` refuses a number with no snapshot (section 4.3). |
| `pkg/doc/tutorials/02-deploying-apps.md` (section 11), `pkg/doc/topics/11-app-manifest.md` (`slop.imports`, `vendor/`), `pkg/doc/topics/04-store-data.md` | The two sources, the kit layout, who may read a store, the lock's `source`. |

`npmvendor` gets no slop client: the CLI hands it a function that delivers
the store's files, so the package stays testable with a fake.

**Phase 1: folder source.** `source.go`, the `Options` and lock changes,
the build guard. Tests in `pkg/npmvendor`: a kit with `exports` for page and
actor, a shared relative module, a `.tsx` file with
`jsxImportSource: preact`, and a peer builds both sides; the page output
imports `preact` by name and the actor output `require`s nothing; the digest
is unchanged when files are listed in another order or touched, and changes
when one byte or one name changes; an import of `../outside.js`, of an
absolute path, or of an undeclared package fails before anything is
written; a symbolic link and a `dependencies` entry are refused; an npm-only
lock round-trips byte for byte; re-adding a changed kit moves the outputs
to the new `tree-…` directory; an npm add over a folder row is refused.
The existing tests (`TestAddForPagesAndActor`, `TestPeersStayImports`,
`TestRefusedAddChangesNothing`) pass unchanged.

**Phase 2: store source.** First the `Store.Ref` change, with a test in
`pkg/store` (a missing number is `ErrNotFound`, an existing one resolves)
and the existing tests of its callers passing unchanged. Then
`vendor_store.go` and the CLI parsing. Tests in `cmd/slop/cmds` against
recorded verb calls: `main` is resolved once and every `files.cat` uses the
number; a missing number and an unknown ref fail with
`no snapshot or ref`; a prefix `kits/room` does not pick up
`kits/room-old/`; a byte or size mismatch fails; an instance resolves to its
app store; no write verb is called.

**Phase 3: end to end.** In `pkg/host` with a real server: a person with
view on the app store vendors from an instance and gets the right files; a
person with view on the instance only gets the app store's refusal; a
non-admin can vendor into a folder but `--store` fails at the push with
`permission_denied`; after the source store publishes a new snapshot, the
consumer's page and actor keep running the old code until it re-vendors and
an admin pushes.

**Phase 4: help pages.** Update the three pages and check
`slop vendor add --help`, `slop help deploying-apps` and
`slop help app-manifest` against the kit example.

## 9. Left out, and Later

- Kit dependencies resolved from npm (V7): one line here, a design of its
  own if kits need them.
- Choosing a store revision by what an instance currently runs (`n` from
  `app.status`) instead of a ref: `main` is "published"; an instance that
  has not yet activated the newest `main` runs an older number, which can
  be named explicitly.
- Updating every vendored kit at once (`slop vendor update`), and reporting
  newer revisions.
- Vendoring from a store's working tree or assets, which are not code
  snapshots.

## 10. Reference

| Name | Where |
|---|---|
| `npmvendor.Add`, `Options`, `Package`, `Remove`, `Check`, `prepare` | `pkg/npmvendor/vendor.go:102`, `:49`, `:39`, `:284`, `:318`, `:388` |
| `bundle`, `declarations`, `unpack` | `pkg/npmvendor/build.go:100`, `:180`, `:24` |
| `Registry.resolveAll`, `tarball`, `checkIntegrity`, limits | `pkg/npmvendor/registry.go:235`, `:118`, `:134`, `:37` |
| The `vendor` command, `onApp` | `cmd/slop/cmds/vendor.go:18`, `:107` |
| `files.ls`, `files.cat`, `snap.ls`, `files.push`, `noSnapshot` | `pkg/commands/files.go:46`, `:73`, `:186`, `:161`, `:33` |
| `store.File`, `Snapshot`, `Store.Ref`, `ValidFilePath`, tree limits | `pkg/store/files.go:21`, `:351`, `:398`, `:39`, `:31` |
| `Turn.guardCode`; the code right | `pkg/store/files.go:535`; `pkg/access/permit.go:131` |
| `app.status` (`AppStatusOut`, peek) | `pkg/commands/mounts.go:421`, `:434` |
| `Client.fileBytes`, `RefAt`, `Pull` | `pkg/client/folder.go:179`, `:132`, `:146` |
| `tscompile.Compile` | `pkg/tscompile/tscompile.go:101` |

This guide was written from the SLOP3-035 design experiment: ten agent
configurations each wrote a version, two judge families scored them blind,
and the facts the designs disagreed on were checked against the code at
`4e65125`. Its spine is the highest-scoring document (gpt-6.2-astra, round
3); the source grammar and digest-as-version come from Astra's round 2, the
in-memory build guard and the `/`-terminated prefix from gpt-6.2-sol, the
`TsconfigRaw` evidence from Fable's probe, and the decision to read `main`
by number rather than require a hand-looked-up number from several others.
The `Store.Ref` change replaced a `snap.ls` check after a judge in the
policy round for the Claude configurations counted such a check as working
around missing infrastructure.
