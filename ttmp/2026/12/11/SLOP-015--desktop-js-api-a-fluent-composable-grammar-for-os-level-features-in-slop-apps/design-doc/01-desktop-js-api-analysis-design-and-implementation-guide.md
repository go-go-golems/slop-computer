---
Title: 'Desktop JS API: analysis, design and implementation guide'
Ticket: SLOP-015
Status: active
Topics:
    - desktop
    - architecture
    - runtime
    - apps
    - agents
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: pkg/rt/manifest.go
      Note: ContractCaps and ParseManifest; where the desktop capability is declared and parsed
    - Path: pkg/doors/pages/views.go
      Note: grantedCaps decides per view which capabilities a page gets
    - Path: web/runtime/src/index.ts
      Note: claude.use(name) dispatch in the page runtime
    - Path: web/runtime/src/transport.ts
      Note: ask/post to the shell over postMessage
    - Path: pkg/doors/pages/assets/shell.js
      Note: the shell's message switch (consent, download, confirm); the desktop bridge joins it
    - Path: pkg/appverbs/appverbs.go
      Note: precedent - app JS fetched per app@snapshot and run outside the server with a scoped slop module
    - Path: desktop/src/main/index.ts
      Note: Slop Desktop's main process (SLOP-014), which becomes the desktop host
ExternalSources: []
Summary: "A fluent, composable JavaScript API through which slop apps declare and drive desktop features (tray, menu bar, windows, shortcuts, files, drop, badges, notifications) in Slop Desktop: the grammar, the builder with proxy diagnostics, signals and lambda phases, the IR/DAG and reconciler, live mutations for pages and agents, fragments, parameters, security, and a phased plan."
LastUpdated: 2026-12-11T10:40:00-05:00
WhatFor: "Onboarding an engineer to build the desktop capability, and reviewing its design."
WhenToUse: "Before implementing SLOP-015; when adding a component kind, a fragment, or a new path by which app code reaches the desktop."
---

# Desktop JS API: analysis, design and implementation guide

## 1. What this document is for

Slop Desktop (SLOP-014) runs a slop server on a person's computer and
shows it in an Electron window. Apps hosted on that server are still web
pages: they can store documents, call their actor and ask a model, but
they cannot put an icon in the menu bar, register a keyboard shortcut,
open a window of their own, or accept a file dropped on the dock. This
guide designs the JavaScript API that gives them those abilities.

The API has four properties that the rest of the document explains:

- **A small grammar of components.** Trays, menus, items, windows,
  shortcuts, drop targets, file handlers, notifications, the dock, and a
  few others. Every desktop feature is built from these kinds.
- **A fluent builder.** App code describes components by chaining calls
  (`d.tray('notes').icon(…).menu(m => m.item(…))`). The builder is
  wrapped in proxies that explain misuse precisely.
- **Two ways to change the desktop.** A declarative file, `desktop.js`,
  is evaluated into an intermediate representation (IR): a graph of
  component nodes and the values they depend on, which the host
  reconciles with the operating system. Pages and agents can also make
  direct, attributed, undoable mutations at runtime.
- **Lambdas at two times.** A function in the builder runs either while
  the plan is built (to generate structure) or at runtime (to compute a
  value or handle an event). The phase follows from where the function
  is used, and the builder enforces it.

Sections 2 and 3 teach the parts of slop and Slop Desktop the API builds
on. Section 4 states the problem and the constraints. Sections 5 to 12
describe the design, from concepts to processes to each mechanism.
Section 13 maps the design to files, section 14 gives the phased plan,
section 15 the tests, section 16 the decisions and open questions, and
section 17 the references.

**Current** means the code at commit `48a72e9a` (branch
`task/SLOP-014-desktop-app`). **Proposed** means this design. The
examples in the user-facing conversation that started this ticket are
the starting point; where this guide changes them, section 16.3 lists
the change and the reason.

### 1.1 One example to keep in mind

Most sections refer back to this app, a note-taking app called Notes.
Its desktop file puts a tray icon with an unread count in the menu bar,
registers a global shortcut that toggles a small "quick note" window,
and lets the person tune that window's opacity with a slider.

```js
// desktop.js in the Notes app's tree
export default (d, p) => {
  const unread = d.state('unread', 0);
  const opacity = p.slider('quickOpacity', {
    min: 0.3, max: 1, step: 0.05, default: 0.9,
  });

  d.tray('notes')
    .icon('icons/tray.png')
    .badge(unread.map((n) => (n > 0 ? n : null)))
    .menu((m) => m
      .item('Open Notes')
        .on('click', (ev, rt) => rt.open('/'))
      .item('Mark all read')
        .enabled(unread.map((n) => n > 0))
        .on('click', (ev, rt) =>
          rt.actor.call('markAllRead', {})));

  d.window('quick')
    .page('/quick')
    .size(420, 160)
    .opacity(opacity);

  d.shortcut('CmdOrCtrl+Shift+N')
    .global()
    .on('press', (ev, rt) => rt.window('quick').toggle());
};
```

```js
// actor.js: the actor changes the state; the tray follows.
// (Actors take their modules when they load.)
const desktop = use('desktop'), sql = use('sql');
defineActor({
  actions: {
    markAllRead: {
      requires: 'interact',
      run(ctx) {
        sql.exec('UPDATE notes SET read = 1');
        desktop.state('unread').set(0);
      },
    },
  },
});
```

A page of the same app can change the tray directly while it works:

```js
const desk = await claude.use('desktop');  // null outside
if (desk) {                                // Slop Desktop
  desk.live.tray('notes').status('busy');
}
```

## 2. The slop concepts this API builds on

### 2.1 Stores, apps and where app code runs

slop hosts apps on **stores**. A store is a durable container of JSON
documents, files, SQL tables and a commit log, held in its own SQLite
database. An **app** is a store whose file tree contains `app.json`.
Other stores **run** an app: a Notes store holding one person's notes
runs the app `notes`. Everything the server does is a **verb**
(`docs.get`, `store.new`, `log.wait`), and one verb table serves the
HTTP API, the back office and the `slop` CLI (`slop help
slop-overview`).

App code runs in three places today, each with different authority
(`slop help building-apps`, "Three places run app code"):

| Where | Runs | Authority |
|-------|------|-----------|
| page | browser, sandboxed iframe | the viewer's level |
| actor | server, goja, one turn at a time | the store itself |
| app verbs | the CLI's goja, on a person's machine | the person's token, one store |

This design adds a fourth place: the **desktop host**, which runs an
app's `desktop.js` on the person's computer with a credential limited
to one store. The closest precedent is app verbs, described in 2.5.

### 2.2 Pages, the shell and sandbox origins

A person opens a store through a **mount**, a host and path pointing at
a store (for example `/notes` on the live host `apps.localhost:18300`).
The live host answers with the **shell**, a small top-level page that
slop itself serves (`pkg/doors/pages/assets/shell.js`). The shell opens
a **view** (one open page of one store for one person) and frames the
app's page on the store's **sandbox origin**,
`s<20 hex>.sbx.localhost:18300`. The label is an HMAC of the store and
app (`pkg/doors/pages/views.go:76`), so every store and app pair has its
own origin and cannot read another's cookies or storage.

```
 Slop Desktop window (Electron BrowserWindow)
 +-------------------------------------------------+
 | shell  http://apps.localhost:18300/notes        |
 |  (slop's own code; trusted live origin)         |
 |  +-------------------------------------------+  |
 |  | app page (iframe)                          |  |
 |  | http://s3f…0a.sbx.localhost:18300/v/14/    |  |
 |  | window.claude, the app's own HTML and JS   |  |
 |  +-------------------------------------------+  |
 +-------------------------------------------------+
        postMessage, checked by origin both ways
```

The shell gives the frame a view secret by `postMessage`. The page's
runtime sends it as a bearer token on every call to the sandbox
origin's `/_rt/rpc`, `/_rt/events` and `/_rt/assets`
(`web/runtime/src/transport.ts`). Things the page must not be able to
fake, such as consent dialogs and file downloads, are asked of the shell
instead: the runtime's `ask(type, payload)` posts a message to the
parent, and the shell answers after showing the person a dialog
(`shell.js`, the `message` listener with cases `consent`, `download`,
`confirm`). The shell accepts a message only from its own frame and the
view's origin (`fromFrame`, `shell.js:68`).

### 2.3 Capabilities

A page reaches slop only through `window.claude.use(name)`, which
resolves to an API object or `null`. Each name is a **capability**. An
app declares the capabilities it uses in `app.json`:

```json
{
  "title": "Notes",
  "page": "index.html",
  "capabilities": { "db": {}, "assets": {} }
}
```

Three pieces of code decide what a page gets:

1. **Parsing.** `rt.ParseManifest` (`pkg/rt/manifest.go:50`) accepts
   only names in `ContractCaps` and parses each one's options. An
   unknown name marks the app version broken.
2. **Granting.** When the shell opens a view, `grantedCaps`
   (`pkg/doors/pages/views.go:98`) decides per viewer which declared
   capabilities the view may use. Some need a **policy cell**: a switch
   per app and audience set by an admin (`slop policy set notes assets
   @member on`; the list is `policy.PolicyCaps` in
   `pkg/policy/policy.go:20`).
3. **Resolving.** The runtime's `use(name)`
   (`web/runtime/src/index.ts`) returns `null` unless the name is in the
   view's granted table, and otherwise builds the API object.

A desktop capability follows the same three steps: a new name in
`ContractCaps`, a rule in `grantedCaps`, a case in `use()`.

### 2.4 Actors

The **actor** is an app's server-side code, `actor.js`, one instance
per store, written as `defineActor({ actions, every, on, http, … })`
and run in goja (`slop help actors`). It takes modules with `use(name)`
at load time (`use('db')`, `use('sql')`, `use('alarm')`). An **action**
is a named function callers invoke with a level check (`requires`):
pages with `(await claude.use('slop')).call(name, args)`, the CLI with
`slop call <store> <action>`, app verbs through their `slop` module.

The actor writes the store's documents without the page rules. Every
write is a **commit** in the store's log, with a list of changes
(`store.Commit`, `store.Change` in `pkg/store/turn.go:24`):

```json
{ "store": "notes-7", "rev": 912, "via": "actor",
  "changes": [
    { "kind": "doc", "key": "desktop/state/unread",
      "op": "set" } ] }
```

The verb `log.wait` (`slop log wait <store> --after <rev>`) returns the
commits after a revision as soon as one exists, or an empty list after
a timeout (at most 300 s). Any client with read access can follow a
store this way. The design uses it to carry state from actors to the
desktop without a new server channel (section 8.4).

### 2.5 App verbs: app code outside the server

An app may ship command-line verbs (`slop help app-verbs`). The manifest
lists JavaScript files under `slop.verbs.include`
(`pkg/apps/manifest.go:56`). The CLI fetches them with the verb
`app.verbs`, which returns the files of the snapshot the store runs;
the CLI caches them per `app@snapshot` and asks again with `have` to
learn whether they changed (`appverbs.Fetch`,
`pkg/appverbs/appverbs.go:75`). It then runs a verb in a goja runtime
with one native module, `slop`, scoped to one store and authenticated
with the person's own token, so the store's rules apply exactly as for
a page.

`desktop.js` is handled the same way: fetched per `app@snapshot`, run
on the person's machine, reaching the server only through a scoped
module. The differences are that it runs in Node.js inside Slop Desktop
rather than goja inside the CLI, and that it keeps running (it handles
events and recomputes values) instead of exiting after one command.

### 2.6 Delegates

The CLI and other clients authenticate with **delegates**: credentials
that act as a person, limited by `access.Limits`
(`pkg/access/principal.go:219`): which stores (`Stores`), the highest
level on them (`MaxLevel`), the highest effect (read, write, govern),
an expiry, a model-token budget, and whether they may mint further
delegates. `slop delegate new <name> --store notes-7 --level interact
--days 30` makes one. Slop Desktop's CLI login (SLOP-014,
`slop auth desktop`) may delegate, so the desktop host can mint one
delegate per installed app, limited to that app's store.

## 3. Slop Desktop today (SLOP-014)

Slop Desktop is an Electron app in `desktop/`. Its main process
(`desktop/src/main/index.ts`) supervises the `slop` server as a child
process (`supervisor.ts`), signs its window in as the **owner** (the one
person the desktop server is for, an admin) with a launch secret, keeps
a tray menu for the server itself, and stores a CLI login. The parts
this API changes or reuses:

- **The slop window has no preload script.** Pages from slop, including
  other people's apps, get no access to the Electron app. Section 9.2
  adds a narrow bridge for the shell only, and explains why that keeps
  the property for app pages.
- **Requests from the main process** go to `127.0.0.1` with an explicit
  `Host` header (`desktop/src/main/net.ts`), because Node cannot resolve
  `slop.localhost` on macOS.
- **The owner's CLI login** is stored by `slop auth desktop`
  (`cmd/slop/cmds/auth_desktop.go`) and may mint delegates.
- **Desktop mode on the server** (`config.Desktop`,
  `cfg.DesktopMode()`) tells the server it runs for one owner on one
  machine.
- **Pure-Node modules with tests.** `supervisor.ts`, `settings.ts` and
  others run under `node --test`; the Electron layer is tested end to
  end with Playwright (`desktop/test/smoke.mjs`). The new code follows
  the same split.

## 4. The problem

### 4.1 What apps need

The request names these features: the menu bar, the system tray,
windows, opening files, drag and drop, icon status, keyboard shortcut
registration, and "etc.". Concretely, an app needs to:

- put an icon in the tray (macOS menu bar extras, Windows notification
  area, Linux status notifier) with a menu, a badge and a status;
- add menus to the application menu bar while its windows have focus;
- open its own pages in their own windows, with size, position, frame
  and "always on top";
- register keyboard shortcuts, both global (work when Slop Desktop is in
  the background) and local (only when an app window has focus);
- receive files: from an open dialog, from the OS ("Open With"), dropped
  on its tray icon or the dock; and save files through a save dialog;
- show a badge on the dock, post notifications;
- expose settings (sliders, toggles, choices, shortcut recorders) that
  the person adjusts without editing code;
- let an agent drive all of this, with limits, attribution and undo.

### 4.2 Constraints the operating system imposes

These facts shape the grammar; an intern implementing an adapter will
meet each of them.

| Feature | Constraint |
|---------|------------|
| menu bar | One application menu per process (`Menu.setApplicationMenu`); apps cannot each own it |
| dock badge | One per process (`app.dock.setBadge`); shared by all apps |
| file types | Declared in the bundle's `Info.plist` at build time; not addable at runtime |
| tray drop | `Tray` `drop-files` exists on macOS only |
| global keys | `globalShortcut.register` returns false when another program holds the key |
| notifications | Windows needs an AppUserModelID; macOS asks the person once |

Section 10 explains how each adapter handles its row.

### 4.3 Security constraints

- `desktop.js` is code from an app. Installing it on the desktop must be
  a deliberate act by the owner, who sees what it will do.
- An app's pages are untrusted web content in sandboxed iframes; they
  must reach desktop features only through the capability, only for
  their own store, and only for features the app declared.
- The design may run `desktop.js` without a sandbox (the request says
  so). The boundary is the owner's consent at install time, the same
  boundary as installing any desktop program; section 12 states what is
  and is not protected.

## 5. Concepts

This section defines every term the later sections rely on, with the
Notes example.

### 5.1 Installation

An **installation** is one store whose app declares the desktop
capability, enabled on this Slop Desktop by the owner. Notes might be
installed for the store `notes-7`. Component ids are scoped to an
installation, so two installations of the same app (two Notes stores)
each have their own tray `notes`. An installation records:

```json
{
  "store": "notes-7",
  "app": "notes",
  "snapshot": 14,
  "delegate": "dlg_…",
  "url": "http://apps.localhost:18300/desktop/notes-7",
  "features": ["tray", "windows", "shortcuts"],
  "approved": "2026-12-11T15:02:00Z"
}
```

### 5.2 desktop.js and the builder

`desktop.js` is a JavaScript module in the app's tree whose default
export is a function of two arguments: `d`, the **builder root**, and
`p`, the **parameter builder**. Calling it once produces a **plan**.
The builder is a small library, the same in every place that evaluates
desktop files (section 7.1).

### 5.3 Components, kinds and nodes

A **component** is one desktop thing: a tray icon, a menu item, a
window, a shortcut. Its **kind** is one of a closed list (section 6.2).
In the plan each component is a **node** with an id, a kind, **props**
(its attributes: label, icon, enabled, size) and **handlers** (functions
for its events: click, press, drop). Nodes form a tree (a tray contains
a menu, a menu contains items) plus dependency edges (section 5.6).

### 5.4 Values: literals, signals and lambdas

A prop's value is one of:

- a **literal**: `'Open Notes'`, `420`, `true`;
- a **signal**: a named value that changes over time and that props can
  follow. Three sources exist:
  - `d.state(name, initial)`: **store state**, persisted in the store's
    document `desktop/state/<name>` and changed by actors, pages or the
    desktop file. Every device that installed the store sees it.
  - `d.local(name, initial)`: **local state**, kept in memory by the
    host for this installation only.
  - `p.slider(...)`, `p.toggle(...)`, …: **parameters**, set by the
    person in Slop Desktop's settings and saved locally.
- a **derived value**: `signal.map(fn)`, `d.derive([a, b], fn)`, or
  `d.runtime(fn)`, computed at runtime from signals.

### 5.5 Lambdas and phases

A **lambda** is a function the app passes to the builder. Each lambda
has a **phase**: **build** (runs while the plan is made, once) or
**runtime** (runs later, possibly many times). The phase follows from
the position of the function; the app never states it.

| Where the function appears | Phase | When it runs | async | Example |
|---|---|---|---|---|
| a builder callback | build | during plan, once | no | `menu(m => m.item(…))` |
| `d.runtime(fn, opts)` | runtime | when its signals change, or `every` | yes | `d.runtime(rt => …)` |
| `signal.map(fn)`, `d.derive` | runtime | when inputs change | no | `unread.map(n => n > 0)` |
| `.on(event, fn)` | runtime | per event | yes | `.on('click', …)` |
| an instance prop | runtime | per window opened | no | `.page(ctx => …)` |
| `submenu.dynamic(fn)` | runtime | each time the menu opens | yes | recent items |
| `d.effect(signals, fn)` | runtime | when the signals change | yes | sync a param |

A build lambda shapes the plan: it may loop over the app's files to make
one menu item per template. A runtime lambda computes a value or reacts
to an event while the desktop runs. The distinction matters because the
plan is computed in several places (the host, the CLI, tests), while
runtime lambdas exist only in the host's app process (section 8).

The builder enforces the phase. A build lambda that returns a Promise,
or that reads a signal's current value, is an error with an explanation
(section 7.4); a runtime lambda's result is checked when it runs.

### 5.6 The IR: a graph of nodes and values

The **IR** (intermediate representation) is the plan as data: JSON that
names every node, every prop value, and every lambda by an id. Signals
and lambdas become references:

```json
{ "id": "tray:notes", "kind": "tray",
  "props": {
    "icon": "icons/tray.png",
    "badge": { "$map": { "of": { "$state": "unread" },
                         "fn": "λ1" } } },
  "children": ["tray:notes/menu"] }
```

The references form a **directed acyclic graph** (DAG): edges run from
each signal to the values and nodes that depend on it. The DAG decides
what to recompute when a signal changes (section 8.3). The IR contains
only the core kinds of section 6.2, whatever fragments the app used
(section 11), so the host only ever has to understand one closed
grammar.

### 5.7 Reconciler and adapters

The **reconciler** in Slop Desktop's main process turns IR nodes into
real operating-system objects and keeps them equal to the IR. For each
kind there is an **adapter** with three operations: create a native
object for a node, apply changed props to it, and destroy it. When the
plan changes (a new app snapshot, a hot reload) the reconciler computes
a diff and applies only that (section 10).

### 5.8 Live mutations

Pages and agents change the desktop directly through the **live** API:
`desk.live.tray('notes').set({ badge: 3 })`. A live change does not
edit the plan. It is an **override** layered on top of the plan's value,
owned by whoever made it (a page view, a lease, an agent session), and
removed when its owner ends. Every live change is written to a
**journal** with its owner and the value it replaced, so it can be
undone (section 9.3).

### 5.9 Fragments

A **fragment** adds builder methods (and stored attributes) to one or
more kinds: `badgeFromQuery(sql)` on trays, `confirm(message)` on menu
items. A fragment's methods are written with core builder calls, so
they compile into core nodes and leave the IR's grammar unchanged
(section 11).

### 5.10 Diagnostics

Every builder object is a JavaScript `Proxy`. Its `get` trap knows the
methods valid for the node's kind (core plus fragments) and throws a
`DesktopError` with a suggestion, the list of valid names, and the
source location of the call when an app uses a name that does not
exist. Signals trap conversion to primitives. The plan step validates
the whole graph (section 7.4).

## 6. The API

This section is the reference an app author uses. Sections 7 to 10
explain how it is implemented.

### 6.1 Declaring the capability

```json
{
  "title": "Notes",
  "page": "index.html",
  "actor": "actor.js",
  "capabilities": {
    "db": {},
    "desktop": {
      "entry": "desktop.js",
      "include": ["desktop.js", "fragments/**",
                  "kits/**", "templates/**", "icons/**"],
      "features": ["tray", "windows", "shortcuts",
                   "notifications", "files", "drop"]
    }
  }
}
```

- `entry`: the desktop file (default `desktop.js`).
- `include`: globs of the files the desktop file imports or reads at
  build time (1 to 16), as for app verbs.
- `features`: what the app may do. A plan that uses a kind outside this
  list fails with a diagnostic. The owner sees this list when
  installing.
- `level`: the highest level the installation's credential holds on
  its store, `view`, `interact` (default) or `admin` (section 8.5).
  The owner sees it when installing.

The policy cell `desktop` (proposed, default off) decides which
audiences may get the capability in pages:
`slop policy set notes desktop @admin on`.

### 6.2 The kinds

| Kind | Feature | Created by | Main props | Events |
|------|---------|------------|------------|--------|
| `tray` | tray | `d.tray(id)` | icon, tooltip, label, badge, status, visible | click, drop |
| `menu` | (with parent) | `.menu(fn)`, `.submenu(label, fn)` | | open |
| `item` | (with parent) | `m.item(label)` | label, accel, enabled, checked, visible | click |
| `separator` | | `m.separator()` | | |
| `radio` | | `m.radio(signal, options)` | | |
| `menuBar` | menu | `d.menuBar(fn)` | | |
| `window` | windows | `d.window(id)` | page, title, size, position, opacity, onTop, frame | open, closed, focus, blur, message |
| `shortcut` | shortcuts | `d.shortcut(accel)` | accel, global, fallback | press, conflict |
| `drop` | drop | `d.drop(id)` | targets, accept, highlight | drop, reject |
| `files` | files | `d.files.associate(spec)` | ext, role | open |
| `dock` | dock | `d.dock()` | badge, bounce, menu | |
| `notify` | notifications | `rt.notify(…)` (runtime only) | title, body, sound | click |
| `timer` | timers | `d.every(interval)` | interval | tick |
| `param.*` | (none) | `p.slider` and others | see 6.4 | change |
| `state`, `local` | (none) | `d.state`, `d.local` | initial | change |

### 6.3 The root builder `d`

```ts
interface Root {
  tray(id: string): Tray;
  menuBar(fn: (bar: MenuBar) => void): MenuBar;
  window(id: string): Window;
  shortcut(accel: string | Signal<string>): Shortcut;
  drop(id: string): Drop;
  files: { associate(spec: FileSpec): Files };
  dock(): Dock;
  every(interval: string): Timer;

  state<T>(name: string, initial: T): Signal<T>;
  local<T>(name: string, initial: T): Signal<T>;
  derive<T>(of: Signal<any>[],
            fn: (...v: any[]) => T): Signal<T>;
  runtime<T>(fn: (rt: Runtime) => T | Promise<T>,
             opts?: { every?: string }): Signal<T>;
  effect(of: Signal<any>[],
         fn: (v: any[], rt: Runtime) => unknown): void;

  fragment(name: string, spec: FragmentSpec): Fragment;
  use(f: Fragment | ((d: Root) => Fragment)): Root;
  extend(kind: Kind, spec: FragmentSpec): void;

  readonly build: BuildContext;   // section 7.3
}
```

Every component builder returns itself, so calls chain. Container
methods take a callback that receives the child builder. A method that
names a child creates it and returns the **child** (for example
`m.item('Open')` returns the item, so `.on(…)` applies to the item);
the next `.item(…)` call on an item is forwarded to its parent menu,
which is what lets a menu read as one chain. The proxy implements that
forwarding (section 7.2).

### 6.4 Parameters `p`

| Method | Value | Settings control |
|--------|-------|------------------|
| `p.slider(id, {min, max, step, default, label})` | number | range input |
| `p.toggle(id, {default, label})` | boolean | checkbox |
| `p.choice(id, {options, default, label})` | string | select or radio |
| `p.text(id, {default, label, pattern})` | string | text input |
| `p.color(id, {default, label})` | `#rrggbb` | color input |
| `p.shortcut(id, {default, label})` | accelerator | key recorder |

Each returns a signal. Values are saved per installation on this
computer (`installations/<store>/params.json`). Slop Desktop's settings
window shows one section per installation with a control per
parameter, generated from the `param.*` nodes of the IR.

### 6.5 Signals

```ts
interface Signal<T> {
  get(): T;                 // runtime only
  set(v: T): void;   // state, local, params; runtime
  map<U>(fn: (v: T) => U): Signal<U>;
  when(pred: (v: T) => boolean): Signal<boolean>;
}
```

### 6.6 The runtime object `rt`

Runtime lambdas receive `rt`, scoped to the installation:

```ts
interface Runtime {
  // this app's server side, with the installation's delegate
  actor: { call(action: string,
                args?: object): Promise<any> };
  docs: { get(path: string): Promise<any>;
          query(path: string, q?: object): Promise<any[]> };
  assets: { upload(file: DroppedFile): Promise<string> };

  // desktop
  open(route: string): Promise<void>; // main window, #route
  window(id: string): LiveWindow; // open, toggle, focus
  focused(): LiveWindow | null;
  notify(title: string, opts?: NotifyOpts): void;
  confirm(message: string): Promise<boolean>;
  dialog: { open(o): Promise<PickedFile[]>;
            save(o): Promise<SaveTarget | null> };
  timer: { every(i: string, fn: () => boolean | void): Stop };
  params: { get(id: string): any;
            set(id: string, v: any): void };
  live: Live;                          // section 9.3
  openSettings(): void;
}
```

### 6.7 The page API

```ts
const desk = await claude.use('desktop');  // or null
interface DesktopCap {
  live: Live;                       // section 9.3
  plan(): Promise<Plan>;            // the installed IR
  asTools(o: ToolOpts): AgentTool[];  // section 9.4
  installed(): Promise<boolean>;
}
```

`claude.use('desktop')` is `null` when the app does not declare the
capability, when the viewer is not granted it, when the page is not in
Slop Desktop, or when the store is not installed.

### 6.8 The actor API

```js
const desktop = use('desktop');   // null if not declared
desktop.state('unread').set(3); // desktop/state/unread
desktop.state('unread').get();  // reads it
```

The actor module is only a helper over the store's documents (section
8.4); it does not talk to any desktop.

## 7. The builder library

### 7.1 One library, three evaluators

The builder is plain JavaScript with no Node or browser dependencies, so
the same file evaluates desktop files everywhere:

| Evaluator | Engine | Purpose |
|-----------|--------|---------|
| Slop Desktop app process | Node.js (Electron utilityProcess) | build and run |
| `slop desktop plan` | goja in the CLI | print and check the IR |
| tests | Node.js | `plan()` and `simulate()` |

The source lives in `web/desktop-api/src/` (TypeScript), next to the
page runtime in `web/runtime/`. Its build writes
`pkg/desktopapi/assets/desktop-api.js`, committed and embedded in the
`slop` binary like `pkg/doors/pages/assets/claude.js`, with the
source-hash stamp that `TestBuildOutputsFresh` checks. Slop Desktop
bundles the same source with esbuild. goja supports `Proxy` and
`Symbol.toPrimitive`, which the builder needs.

Desktop files are ES modules (`export default`), which goja does not
load directly. The CLI passes them through `pkg/tscompile`, which
already turns app files into CommonJS for goja with esbuild's transform
(the `Actor` profile, `pkg/tscompile/tscompile.go`), so `desktop.ts`
works as well as `desktop.js`. The app process in Slop Desktop loads
them the same way, so both evaluators see identical code.

### 7.2 Builder objects and the proxy

Each builder call creates or returns a **record** (plain data: id, kind,
props, handlers, children, source location) and wraps it in a proxy.

```js
// sketch: the proxy around one node record
function wrap(rec, ctx) {
  return new Proxy(rec, {
    get(r, name) {
      if (typeof name === 'symbol') return undefined;
      const m = ctx.methods(r.kind)[name];
      if (m) return (...a) => m(r, ctx, where(), ...a);
      // m.item('A').item('B'): forward to the parent
      const up = r.parent && ctx.methods(r.parent.kind)[name];
      if (up) return (...a) =>
        up(r.parent, ctx, where(), ...a);
      throw unknownMethod(r.kind, name, ctx, where());
    },
    set(r, name) {
      throw new DesktopError(
        `${r.kind} '${r.id}' cannot be assigned ` +
        `(.${String(name)} = …); call a method instead`);
    },
  });
}
```

`ctx.methods(kind)` is the method table for a kind: the core methods
plus methods from every fragment applied to the node or extending the
kind. `where()` captures the caller's location from
`new Error().stack` (both V8 and goja format `file:line:col`).

A typical core method records a prop and returns the node:

```js
const trayMethods = {
  icon(r, ctx, at, v) {
    r.props.icon = value(ctx, 'icon', v, at,
                         { type: 'asset' });
    return wrap(r, ctx);
  },
  menu(r, ctx, at, fn) {
    const m = child(r, 'menu', `${r.id}/menu`, at);
    buildPhase(ctx, fn, wrap(m, ctx), at);
    return wrap(r, ctx);
  },
  // tooltip, label, badge, status, visible, on, use …
};
```

`value()` normalizes what the app passed: a literal is checked against
the prop's type; a signal becomes a reference; a function becomes a
build lambda (called now, its result checked) unless the prop accepts
instance lambdas (`window.page`, `window.title`), in which case it is
registered as a runtime lambda.

### 7.3 Build context `d.build`

Build lambdas may read the app's tree, which is why `include` lists the
files a desktop file reads:

```ts
interface BuildContext {
  app: string; snapshot: number; store: string;
  platform: 'darwin' | 'win32' | 'linux';
  files(glob: string): { path: string; stem: string;
                         text(): string }[];
  json(path: string): any;
}
```

A plan depends only on the app snapshot, the store id and the platform.
It does not depend on parameter or state values, which are signals.
The plan can therefore be cached per `(app@snapshot, store, platform)`
and recomputed only when one of those changes.

### 7.4 Validation and diagnostics

Errors are thrown as `DesktopError` with `code`, `message`, `at` (the
source location) and, where useful, `hint` and `choices`. The checks:

| Check | When | Example message |
|-------|------|-----------------|
| unknown method | the call | `tray has no method 'tooltp'. Did you mean 'tooltip'?` |
| unknown event | `.on()` | `item has no event 'clik'. Events: click` |
| wrong value type | the call | `window.size(width, height): width is "420px", not a number` |
| signal used as value | conversion | `param 'o' is a signal, not a number (used with +); use .map(…)` |
| async build lambda | after the call | `icon(λ) ran at build time and returned a Promise` |
| signal read at build | `get()` | `state 'unread' is read at build time; use .map or d.runtime` |
| undeclared feature | plan | `shortcut needs the feature "shortcuts" in capabilities.desktop.features` |
| duplicate id | plan | `two windows named 'quick' (desktop.js:4, desktop.js:9)` |
| missing content | plan | `window 'editor' has no content; add .page('/route')` |
| reserved key | plan | `shortcut Cmd+Q is reserved by the system` |
| cycle | plan | `derive cycle: a → b → a` |

Suggestions come from edit distance (Damerau-Levenshtein, distance at
most 2) against the method table. The conversion trap:

```js
// sketch: a signal refuses to be used as a plain value
function signal(ref, ctx) {
  const s = { ref, map: (fn) => mapped(s, fn, ctx) };
  return new Proxy(s, {
    get(t, k) {
      if (k === Symbol.toPrimitive || k === 'valueOf'
          || k === 'toString') {
        return () => { throw signalAsValue(ref, where()); };
      }
      if (k === 'get' && ctx.phase === 'build') {
        return () => {
          throw signalReadAtBuild(ref, where());
        };
      }
      return t[k];
    },
  });
}
```

### 7.5 Producing the IR

`plan()` runs the default export with fresh `d` and `p`, then walks the
records:

```
plan(entry, buildCtx):
  ctx = new Context(phase = 'build', buildCtx)
  module.default(root(ctx), params(ctx))
  ctx.phase = 'done'
  for each record r in creation order:
    check features, ids, required props (7.4)
  edges = []
  for each prop value v of each node n:
    for each signal reference s inside v:
      edges.push([s.id, n.id])
  check edges for cycles (DFS, three colors)
  return {
    app, snapshot, store, platform,
    nodes: records → JSON (lambdas → "λ<n>"),
    edges,
    lambdas: { λn: { phase, src, accepts } },
    features: used kinds → features,
    diagnostics: warnings
  }
```

The lambda functions themselves stay in the evaluating process in a
table keyed by `λ<n>`. Only the app process keeps that table (section
8); the CLI and tests discard it, or keep it for `simulate()`.

A full IR for section 1.1's example:

```json
{
  "app": "notes", "snapshot": 14, "store": "notes-7",
  "platform": "darwin",
  "features": ["tray", "windows", "shortcuts"],
  "nodes": [
    { "id": "state:unread", "kind": "state",
      "props": { "initial": 0 } },
    { "id": "param:quickOpacity", "kind": "param.slider",
      "props": { "min": 0.3, "max": 1, "step": 0.05,
                 "default": 0.9 } },
    { "id": "tray:notes", "kind": "tray",
      "props": { "icon": "icons/tray.png",
        "badge": { "$map": { "of": { "$state": "unread" },
                             "fn": "λ1" } } },
      "children": ["tray:notes/menu"],
      "src": "desktop.js:7:5" },
    { "id": "tray:notes/menu", "kind": "menu",
      "children": ["tray:notes/menu/0",
                   "tray:notes/menu/1"] },
    { "id": "tray:notes/menu/0", "kind": "item",
      "props": { "label": "Open Notes" },
      "on": { "click": "λ2" } },
    { "id": "tray:notes/menu/1", "kind": "item",
      "props": { "label": "Mark all read",
        "enabled": { "$map": { "of": { "$state": "unread" },
                               "fn": "λ3" } } },
      "on": { "click": "λ4" } },
    { "id": "window:quick", "kind": "window",
      "props": { "page": "/quick", "size": [420, 160],
        "opacity": { "$param": "quickOpacity" } } },
    { "id": "shortcut:CmdOrCtrl+Shift+N",
      "kind": "shortcut",
      "props": { "accel": "CmdOrCtrl+Shift+N",
                 "global": true },
      "on": { "press": "λ5" } }
  ],
  "edges": [
    ["state:unread", "tray:notes"],
    ["state:unread", "tray:notes/menu/1"],
    ["param:quickOpacity", "window:quick"]
  ],
  "lambdas": {
    "λ1": { "phase": "runtime", "src": "desktop.js:9:24" },
    "λ2": { "phase": "runtime", "src": "desktop.js:12:13" },
    "λ3": { "phase": "runtime", "src": "desktop.js:14:24" },
    "λ4": { "phase": "runtime", "src": "desktop.js:15:13" },
    "λ5": { "phase": "runtime", "src": "desktop.js:25:9" }
  }
}
```

Value forms, in full:

| Form | Meaning |
|------|---------|
| any JSON | literal |
| `{"$state": n}` | store state `desktop/state/<n>` |
| `{"$local": n}` | host-local state |
| `{"$param": n}` | parameter |
| `{"$map": {"of": v, "fn": λ}}` | `fn(value of v)` |
| `{"$derive": {"of": [v…], "fn": λ}}` | `fn(...values)` |
| `{"$runtime": {"fn": λ, "every": "15s"}}` | `d.runtime` |
| `{"$instance": λ}` | per opened window |

## 8. The app process: running desktop.js

### 8.1 Processes

```
+-------------------- Slop Desktop ----------------------+
| main process (Electron)                                 |
|  supervisor (SLOP-014)    reconciler + adapters         |
|  installations manager    live layer, journal           |
|  shell bridge (IPC)                                     |
|     ^ IR, patches, live ops     | events (click, drop)  |
|     |                           v                       |
|  app process: notes-7     app process: tasks-2  (…)     |
|   desktop.js + builder     desktop.js + builder         |
|   lambda table, signals                                 |
+-------|-------------------------------------------------+
        | HTTP 127.0.0.1 (Host: slop.localhost), delegate
        v
   slop server  (log.wait, docs.get, actor actions, assets)
```

Each installation runs in its own Electron `utilityProcess` (a Node.js
child process the main process starts and talks to over a
`MessagePort`). Reasons:

- A runtime lambda that loops or blocks stalls only its app process,
  never the main process, which owns every window and the tray.
- A crash is contained: the main process restarts the app process and
  logs the error under the installation.
- Stopping an installation is killing one process.

The main process owns all native objects (Electron requires tray, menu,
window and shortcut objects to live there). The app process owns the
app's JavaScript, its lambdas and its signal values.

### 8.2 Messages between main and app process

```ts
// main → app
type ToApp =
  | { t: 'start'; install: Installation;
      files: SourceFile[]; params: Record<string, any> }
  | { t: 'event'; node: string; event: string;
      lambda: string; payload: any; seq: number }
  | { t: 'param'; id: string; value: any }
  | { t: 'state'; name: string; value: any }
  | { t: 'instance'; lambda: string; args: any;
      seq: number }
  | { t: 'stop' };

// app → main
type ToMain =
  | { t: 'plan'; ir: IR }
  | { t: 'patch'; ops: PropPatch[] }  // values changed
  | { t: 'live'; op: LiveOp; seq?: number }
  | { t: 'done'; seq: number; result?: any;
      error?: SerializedError }
  | { t: 'log'; level: string; text: string };
```

A click on "Mark all read" travels like this:

```
 person      main: menu adapter    app process        server
   | click        |                    |                 |
   |------------->| event{node,λ4}     |                 |
   |              |------------------->| λ4(ev, rt)      |
   |              |                    | rt.actor.call   |
   |              |                    |---------------->|
   |              |                    |  action runs,   |
   |              |                    |  writes desktop/|
   |              |                    |  state/unread=0 |
   |              |                    |<----------------|
   |              |<------ done{seq} --|                 |
   |   (later: log.wait sees the commit, 8.4; the badge  |
   |    and the item's enabled prop update, 8.3)         |
```

### 8.3 Signals and propagation

The app process holds the current value of every signal and every
derived value. When a signal changes, it recomputes exactly the values
that depend on it, in dependency order, and sends one patch:

```
on signal s changed to v:
  values[s] = v
  dirty = all nodes reachable from s in the DAG
  for n in topologicalOrder(dirty):
    for each prop p of n whose value refers to a dirty input:
      newValue = evaluate(n.props[p])
      if newValue != current[n][p]:
        current[n][p] = newValue
        patch.push({ node: n.id, prop: p,
                     value: newValue })
  queueMicrotask(flush patch to main as one message)
```

Topological order guarantees that a value computed from two signals
that both depend on `s` is computed once, after both inputs (no
intermediate, inconsistent value is shown). Batching in a microtask
means several signal changes in one turn produce one patch.

`d.runtime(fn)` values track their dependencies dynamically: while
`fn` runs, every `signal.get()` records an edge from that signal to the
runtime value, and the next run replaces the recorded set. Their edges
therefore do not appear in the IR's static `edges`; the IR marks them
with `"dynamic": true`. A runtime value with `every` also reruns on
that interval. An async runtime value that is still running when its
inputs change again is not restarted; its result is discarded and it
runs once more after it settles.

### 8.4 Store state over log.wait

`d.state('unread', 0)` binds to the document `desktop/state/unread` in
the installation's store, with the body `{"value": 0}`. Nothing new is
needed on the server:

```
follower(installation):
  rev = (docs.query desktop/state).rev   // initial values
  loop:
    commits = log.wait(store, after = rev, timeout = 55)
    for c in commits:
      for ch in c.changes where ch.kind == 'doc'
          and ch.key starts with 'desktop/state/':
        name = ch.key after 'desktop/state/'
        value = ch.op == 'rm' ? initial(name)
              : (docs.get ch.key).value
        send {t:'state', name, value} to the app process
      rev = c.rev
```

The follower runs in the app process with the installation's delegate.
The actor's `use('desktop')` module (section 6.8) writes the same
documents: `desktop.state('unread').set(3)` is
`db.doc('desktop/state/unread').set({ value: 3 })`. A page may also set
store state through `desk.live.state('unread').set(3)`, which the host
writes with its delegate. Because the state is a document, it
survives restarts and is the same on every device that installs the
store.

### 8.5 The rt object's credentials

`rt.actor.call`, `rt.docs` and `rt.assets` call the server with the
installation's delegate, minted at install time with the owner's
desktop CLI login:

```
delegate.new {
  name: "Slop Desktop: notes-7",
  store: ["notes-7"], level: "interact",
  effects: "write", days: 30
}
```

`interact` is the default; an app that needs more for its handlers
declares it (`capabilities.desktop.level: "admin"`), and the owner sees
it at install. The host renews the delegate before it expires, as it
renews the CLI login (SLOP-014). Requests go to `127.0.0.1` with
`Host: slop.localhost:<port>` (SLOP-014's `net.ts`).

### 8.6 Errors in runtime lambdas

A lambda that throws or rejects is logged under the installation with
its source location (`λ4 at desktop.js:15:13: …`). An event handler's
error is shown once as a notification ("Notes: Mark all read failed")
and does not stop other handlers. A value lambda that throws keeps the
prop's previous value and marks the node with `status: 'error'` in the
settings window's installation view. A lambda that runs longer than 30
seconds is reported; the app process is restarted after 3 reports in
a minute.

## 9. Pages, live mutations and agents

### 9.1 Granting the capability

`grantedCaps` (`pkg/doors/pages/views.go:98`) gains one case:

```go
case "desktop":
    // Only on a Slop Desktop server, only for the owner
    // (an admin), and only where the policy allows it.
    if s.Cfg.DesktopMode() && v.Role == "admin" &&
        v.Policy["desktop"] {
        out[name] = map[string]any{
            "features": v.Caps.Desktop.Features,
        }
    }
```

`s.Cfg` is not available in the free function today; the case is added
where the door's config is in reach (the call site in `openView`, or by
passing a flag on `rt.View`). The capability also needs `"desktop"` in
`rt.ContractCaps` with an options parser, and `"desktop"` in
`policy.PolicyCaps`.

### 9.2 From the page to the host: the shell bridge

The page cannot reach Electron: it is a sandboxed iframe on its own
origin, and the slop window has no preload (SLOP-014). The path is
therefore the same one `downloads` uses, extended by one hop:

```
 page (iframe)      shell (top frame)     main process
 runtime desktop.ts shell.js              bridge.ts
  | ask('desktop',{op})|                     |
  |------------------->| fromFrame(e) ok?    |
  |                    | view.caps.desktop?  |
  |                    | slopDesktop.send({  |
  |                    |  store: view.target,|
  |                    |  view: view.view,   |
  |                    |  op })              |
  |                    |-------------------->| installed?
  |                    |                     | feature?
  |                    |                     | id owned?
  |                    |                     | live.apply
  |                    |<--------------------| result
  |<-------------------| post({id, result})  |
```

The new pieces:

- **Runtime** (`web/runtime/src/desktop.ts`, a case in `index.ts`):
  `desktop` resolves to `null` unless the hello table grants it and the
  shell answers `ask('desktop', {op: 'hello'})` with
  `{installed: true}`. Every API call is an `ask('desktop', {op})`.
- **Shell** (`shell.js`): a `case "desktop"` that forwards
  `{store: view.target, app: view.app, view: view.view, op}` to
  `window.slopDesktop.send` and posts the answer back. Outside Slop
  Desktop `window.slopDesktop` does not exist and the shell answers
  `{installed: false}`.
- **Preload for the slop window** (`desktop/src/preload/shell.ts`):
  exposes `slopDesktop` with `contextBridge` only when
  `location.origin` is exactly the live host's origin. It is a preload
  of the top frame only (Electron does not run preloads in subframes
  unless `nodeIntegrationInSubFrames` is set), so app iframes never
  see it.

Why this keeps SLOP-014's property: no app code runs at the top of the
live origin. The live host serves the shell (slop's own code) at
mounts, and actor HTML responses there carry `Content-Security-Policy:
sandbox; default-src 'none'` (`pkg/doors/pages/actors.go:312`), which
both forbids scripts and gives the document an opaque origin, so the
preload's origin check fails for them. The main process still checks
every request (installation, feature, id ownership), and treats the
`store` the shell names as the only scope the page has.

### 9.3 The live layer

The live layer in the main process holds **overrides**: prop values set
directly, each with an owner. The effective value of a prop is the
most recent override of a live owner, or else the plan's value:

```
effective(node, prop):
  o = overrides[node][prop] filtered to live owners,
      newest first
  return o ? o.value : planValue(node, prop)
```

Owners:

| Owner | Created by | Ends when |
|-------|------------|-----------|
| `view:<id>` | a page's `desk.live` call | the view closes (frame unload, shell renew) |
| `lease:<id>` | `desk.live.lease({ttl})` or `rt.live.lease` | `release()`, TTL, or its view closes |
| `agent:<session>` | an agent tool call (9.4) | the session ends, or `journal.undo` |
| `host:<store>` | `rt.live` in `desktop.js` | the installation stops |

When an owner ends, its overrides are removed and each affected prop
returns to the next override or the plan value. This is what makes
"set the tray to busy while importing" safe: if the page crashes, the
view closes and the tray returns to its plan state.

Operations:

```ts
interface Live {
  tray(id): LiveNode;  window(id): LiveWindow;
  menu(selector): LiveNode;          // '#export' or id path
  state(name): { get(); set(v) };    // store state (8.4)
  batch(fn: (tx: Live) => void): Promise<void>;
  lease(o: { ttl: string; label?: string }): Promise<Lease>;
  create: { window(id): LiveWindowBuilder };  // ephemeral
  snapshot(): Promise<Record<string, any>>;
  journal: Journal;
}
interface LiveNode {
  set(props: object): LiveNode;
  status(s: 'idle' | 'busy' | 'error' | 'attention'):
    LiveNode;
  flash(): LiveNode;
  enable(): LiveNode; disable(): LiveNode;
}
```

A batch is validated as a whole before any change applies (ids exist,
props are valid for the kind, values have the right type); if any op is
invalid, none applies. Native application can still fail part way (for
example a window that closed meanwhile); the journal then records what
did apply.

The **journal** is an append-only list per installation, kept in
memory and in `installations/<store>/journal.jsonl` (last 1,000
entries):

```json
{ "at": "2026-12-11T15:20:03Z", "owner": "agent:ses_9",
  "op": "set", "node": "tray:notes", "prop": "badge",
  "value": 12, "prev": { "source": "plan", "value": 3 } }
```

`journal.undo({owner})` removes that owner's overrides (the "prev" of
each entry is informational: undo works by owner, not by replaying).

Runtime-created nodes (`live.create.window('preview-n42')`) live in the
overlay under the owner (`live:<owner>/preview-n42`) and are destroyed
with it. They are never part of the plan.

### 9.4 Agents

A page that uses `claude.use('agent')` can give the agent desktop tools
generated from the installed plan:

```js
const tools = desk.asTools({
  allow: ['window.open', 'window.focus', 'tray.set',
          'notify'],
  confirm: ['window.open'],
});
```

`asTools` reads the plan's nodes and produces one tool per allowed
operation, with an input schema that enumerates the ids that exist:

```json
{ "name": "desktop_window_open",
  "description": "Open a window of this app: quick.",
  "inputSchema": { "type": "object",
    "properties": { "id": { "enum": ["quick"] },
                    "args": { "type": "object" } },
    "required": ["id"] } }
```

Each tool's `execute` calls the live layer with the owner
`agent:<session id>`, so the journal attributes every change and
`journal.undo({owner: 'agent:ses_9'})` removes all of them. Operations
in `confirm` show the shell's confirmation dialog first, through the
same `ask` path as `downloads`. The allowed operations are a closed
list (open, focus, close, toggle, set, status, notify, create window);
registering shortcuts, associating files and changing parameters are
not offered to agents.

## 10. The reconciler and the adapters

### 10.1 Applying a plan

```
apply(installation, nextIR):
  prev = installed[installation].ir or empty
  diff = diffIR(prev, nextIR)       // by node id
  for op in diff in order (removes, then adds parents
                           before children, then sets):
    remove: adapter(kind).destroy(handle)
    add:    handle = adapter(kind).create(node,
                       effectiveProps(node))
    set:    adapter(kind).update(handle,
                       { [prop]: effective(node, prop) })
  installed[installation].ir = nextIR
  drop overrides whose node no longer exists
    (journal: "dropped: node removed by plan")
```

`diffIR` compares nodes by id: a node present only in `prev` is
removed, only in `next` added, in both with different literal props
or a different kind is updated (a kind change is remove + add).
Reference-valued props are compared by their reference, not their
current value; current values arrive as patches (8.3).

Patches from the app process go through the same `update` path:

```
on patch from app process:
  for {node, prop, value} in ops:
    planValues[node][prop] = value
    if no live override for (node, prop):
      adapter(kind).update(handle, { [prop]: value })
```

### 10.2 The adapters

Each adapter is a module in `desktop/src/main/desktop/adapters/` with
`create`, `update`, `destroy` and an event hook. Notes on each:

- **tray** → `Tray`. `badge` and `label` become `tray.setTitle()` on
  macOS (text beside the icon) and a composited icon on Windows and
  Linux. `status` swaps the icon for a variant
  (`icons/tray.png` → `icons/tray-busy.png` when present, else a
  drawn overlay dot). `drop` uses `tray.on('drop-files')`, macOS only;
  elsewhere a `drop` target of `tray` is skipped with a warning in the
  plan's diagnostics.
- **menuBar** → the application menu is one per process. The adapter
  composes it: Slop Desktop's own menus, then the menus of the
  installation whose window has focus, then a "Window" menu. On every
  focus change it calls `Menu.setApplicationMenu` with the composed
  menu.
- **menu / item / separator / radio** → `Menu`/`MenuItem`. After
  `Menu.buildFromTemplate`, a `MenuItem`'s `enabled`, `checked` and
  `visible` can be set in place, but its label, accelerator and the
  menu's structure cannot. The adapter sets the first three directly
  and, for any other change, rebuilds the menu that contains the item
  and reattaches it (`tray.setContextMenu`, or the composed
  application menu). `dynamic`
  submenus call their lambda in the app process on `menu-will-show`
  and rebuild.
- **window** → `BrowserWindow`, loading the installation's URL with
  the route as its fragment:
  `http://apps.localhost:<port>/desktop/<store>#/quick`. Mounts do not
  route sub-paths to pages; the shell loads the frame at
  `view.url + location.hash` (`shell.js:122`), so a fragment is how a
  page learns its route (`slop help page-runtime`, deep links).
  Windows of an installation get the shell preload (9.2) and the same
  navigation rules as the slop window (`isSlopURL`). `remember('bounds')`
  saves bounds in `installations/<store>/windows.json`.
- **shortcut** → `globalShortcut.register` for `global()`, else a
  hidden menu item with an accelerator in the composed application menu
  (active only while one of the installation's windows has focus). A
  `false` from `register` triggers `fallback`, then the `conflict`
  event.
- **drop** → for `tray`, as above; for `dock`, `app.on('open-file')`
  (macOS) routed to drop targets naming `dock`. Drops on an app's own
  windows are not intercepted: the page receives them as ordinary DOM
  drag and drop events and handles them itself.
- **files** → see 10.3.
- **dock** → the dock badge is one per process. The adapter keeps one
  number per installation and shows the **sum** (`app.dock.setBadge`);
  a non-numeric badge from any installation shows `•`.
- **notify** → `Notification`, with the installation's title prefixed.
  At most 5 per minute per installation; more are dropped and logged.
- **timer** → `setInterval` in the app process (no native object); the
  reconciler only records it so the settings window can show it.

### 10.3 Files

File types are declared in Slop Desktop's `Info.plist` when the bundle
is built (`electron-builder.yml` `fileAssociations`) and cannot be
added at runtime. Slop Desktop therefore declares a fixed set (`md`,
`txt`, `json`, `csv`, `pdf`, `png`, `jpg`, `eml`, `ics`), and
`d.files.associate({ext})` only means "route these types to me". When
the OS opens a file with Slop Desktop (`app.on('open-file')` on macOS,
`second-instance` arguments on Windows and Linux), the host:

1. finds the installations whose `files` nodes match the extension;
2. if none, opens the file in the default way and shows nothing;
3. if one, sends an `open` event with a `PickedFile`;
4. if several, asks the person which app should open it.

A `PickedFile` is a handle, not a path the app may reuse later:

```ts
interface PickedFile {
  name: string; size: number; type: string;
  read(enc?: 'utf8'): Promise<string | Uint8Array>;
}
```

The host reads the file when the lambda calls `read()`, and only files
the person picked, opened or dropped are ever readable. `rt.dialog.save`
returns a target whose `write(data)` writes the one path the person
chose.

## 11. Fragments

A fragment is declared with a name, the kinds it applies to, optional
attributes, and methods:

```js
const badgeFromQuery = (d) => d.fragment('badgeFromQuery', {
  appliesTo: ['tray', 'dock'],
  attrs: { refreshEvery: { type: 'duration',
                           default: '30s' } },
  methods: {
    badgeFromQuery(node, path, q) {
      const n = d.runtime(async (rt) =>
        (await rt.docs.query(path, q)).length,
        { every: node.attr('refreshEvery') });
      return node.badge(n.map((v) => (v > 0 ? v : null)));
    },
  },
});
```

Applying it adds the methods to the proxy's method table for the
listed kinds:

```js
export default (d) => {
  d.use(badgeFromQuery);
  d.tray('notes')
    .refreshEvery('10s')
    .badgeFromQuery('notes', { where: { read: false } });
};
```

Rules:

- A fragment method receives the node's builder (`node`) and must
  return it or a child builder. It may only call builder methods; it
  cannot add props the core kind does not have. Attributes declared in
  `attrs` are stored on the node under `attrs` and become available to
  the fragment's methods through `node.attr(name)`; the reconciler
  ignores them.
- The IR records provenance: a node changed by a fragment carries
  `"fragments": ["badgeFromQuery"]` so diagnostics can say "set by
  fragment badgeFromQuery".
- `d.extend(kind, spec)` applies a fragment to every node of a kind in
  this plan (for example `confirm()` on every item).
- `node.wrap(event, mw)` lets a fragment wrap a handler: `mw(next)`
  returns a new handler that may call `next(ev, rt)` or not. This is
  how `confirm()` is written:

```js
d.extend('item', {
  methods: {
    confirm(node, message) {
      return node.wrap('click', (next) => async (ev, rt) =>
        (await rt.confirm(message)) && next(ev, rt));
    },
  },
});
```

- Two fragments defining the same method name on the same kind is a
  plan error naming both.

Because fragments only ever produce core nodes, the host, the CLI and
reviewers deal with one grammar, and a fragment library can grow
without host changes.

## 12. Security model

| Asset | Protected by |
|-------|--------------|
| the person's machine from desktop.js | the owner's consent at install (not a sandbox) |
| other stores from an installation | the installation's delegate: one store, `interact` |
| desktop features from undeclared use | `features` checked at plan and at every live op |
| desktop features from other viewers | `grantedCaps`: desktop mode, owner, policy cell |
| desktop features from app iframes | no preload in iframes; shell origin checks; host checks |
| one installation from another | ids scoped per installation; host checks the store |
| the person from surprise | journal, owners, undo; confirmations for agents |

What is **not** protected: `desktop.js` runs in a Node.js process. It
can read files and open network connections as the person's user
account, like any desktop program. The design accepts this (the
request allows unsandboxed JS) and makes it explicit:

- The **install dialog** lists the app, the store, the features, the
  delegate's level, and a plain statement: "Desktop code from this app
  runs on this computer with your permissions."
- Desktop files run with `vm.runInContext` inside the app process,
  with only the builder, `rt` and standard JavaScript in scope (no
  `require`, `process` or `fetch`). This is **not** a security boundary
  (Node's `vm` is escapable) but it keeps honest apps on the API and
  makes misuse deliberate. A later version may replace it with a real
  sandbox (section 16.2).
- A new snapshot of an app with **more** features than the owner
  approved is not applied until the owner approves again; one with the
  same or fewer applies automatically.

## 13. Code map

### 13.1 Server and CLI (Go)

| File | Change |
|------|--------|
| `pkg/rt/manifest.go` | `desktop` in `ContractCaps`; parse `entry`, `include`, `features`, `level` into `Caps.Desktop` |
| `pkg/policy/policy.go` | `desktop` in `PolicyCaps` (default off) |
| `pkg/doors/pages/views.go` | grant `desktop` (9.1) |
| `pkg/commands/appdesktop.go` | new verb `app.desktop`: the desktop files of the snapshot a store runs (like `app.verbs`) |
| `pkg/desktopapi/` | new: embed `assets/desktop-api.js`; `Fetch` (like `appverbs.Fetch`); `Plan` in goja |
| `cmd/slop/cmds/desktop.go` | new: `slop desktop plan <store>` and `--folder <dir>` |
| actor modules (`pkg/actor/modules.go`) | `use('desktop')`: the state helper (6.8) |
| `pkg/doc/topics/32-capability-desktop.md` | new help page |

### 13.2 Page runtime and shell

| File | Change |
|------|--------|
| `web/runtime/src/desktop.ts` | new: the `desktop` capability (`live`, `plan`, `asTools`) |
| `web/runtime/src/index.ts` | `case "desktop"` |
| `pkg/doors/pages/assets/shell.js` | `case "desktop"`: forward to `window.slopDesktop` |
| `web/desktop-api/` | new: the builder library and the testing kit |

### 13.3 Slop Desktop (TypeScript)

| File | Purpose |
|------|---------|
| `desktop/src/main/desktop/installations.ts` | install, approve, uninstall; delegate; mount |
| `desktop/src/main/desktop/appprocess.ts` | start, stop, restart utility processes |
| `desktop/src/appproc/main.ts` | the utility process entry: plan, lambdas, signals, follower |
| `desktop/src/main/desktop/reconciler.ts` | diff and apply (10.1) |
| `desktop/src/main/desktop/adapters/*.ts` | one per kind (10.2) |
| `desktop/src/main/desktop/live.ts` | overrides, owners, leases, journal (9.3) |
| `desktop/src/main/desktop/bridge.ts` | IPC from the shell preload (9.2) |
| `desktop/src/preload/shell.ts` | `slopDesktop` for the live origin only |
| `desktop/src/renderer/settings.*` | installations and parameters UI |
| `desktop/electron-builder.yml` | `fileAssociations` (10.3) |

### 13.4 Example and tests

- `apps/examples/desktop-notes/`: the app of section 1.1, extended with
  a drop target and a parameter, used by the smoke test.
- `web/desktop-api/test/`: builder unit tests (Node) and a goja parity
  test (`pkg/desktopapi/plan_test.go` runs the same fixtures).

## 14. Implementation plan

Each phase is mergeable on its own and ends with its tests.

**Phase 1 — The builder library.** `web/desktop-api/src/`: records,
proxies, method tables for all kinds, signals, `value()`
normalization, build lambdas, plan emission, validation, fragments,
`DesktopError`. Tests: one test per diagnostic in 7.4 (message, code,
location), IR snapshots for the examples, fragment composition, cycle
detection. Build output to `pkg/desktopapi/assets/` with the source
stamp.

**Phase 2 — Manifest, verb, CLI.** `desktop` capability parsing and
policy cell; `app.desktop` verb; `pkg/desktopapi.Fetch` and `Plan`
(goja); `slop desktop plan <store>|--folder <dir> [-o json]`. Tests:
manifest errors; verb with `have`; goja plan equals the Node plan for
every fixture.

**Phase 3 — Host: installations and the app process.** Install flow
with consent dialog, delegate minting, mount (`/desktop/:store`), the
utility process with `vm` context, plan on start, lambda table, event
dispatch, signal propagation, store-state follower over `log.wait`,
parameter storage and the settings section. Tests: the app process
under `node --test` with a fake main port and a real `slop` server
(as SLOP-014's supervisor tests do).

**Phase 4 — Reconciler and adapters.** Diff/apply, adapters for tray,
menu, menuBar, window, shortcut, dock, notify, timer. A test-only
introspection channel (`SLOP_DESKTOP_TEST=1`) lets Playwright read
the adapters' native state (tray title, menu labels, registered
shortcuts). Tests: reconciler with fake adapters (sequences of plans
and patches produce the expected create/update/destroy calls); smoke
test installs `desktop-notes`, checks the tray title follows an
actor call, toggles the quick window with the shortcut handler.

**Phase 5 — Pages and the live layer.** Runtime capability, shell
case, shell preload, bridge, live layer with owners, batch, leases,
journal, runtime-created windows. Tests: runtime unit tests with a
fake shell; smoke test that a page's lease is undone when its window
closes.

**Phase 6 — Files and drop.** Bundle file associations, open-file
routing, dialogs, tray and dock drop, `PickedFile`. Tests: open-file
routing with one and two matching installations; dialog stubs in the
smoke test.

**Phase 7 — Agents and the testing kit.** `asTools`, confirmations,
journal attribution and undo by owner; `@slop/desktop/testing`
(`plan`, `simulate` with fake adapters, `tick`, `click`, `drop`).
Help page `capability-desktop`.

## 15. Testing strategy

- **Builder (Node):** every method on every kind, every diagnostic,
  IR snapshots. These are fast and carry most of the grammar's
  correctness.
- **Parity (goja):** the CLI's goja evaluation must produce byte-equal
  IR for the same fixtures; this catches builder code that relies on
  V8-only behavior (stack formats, `Proxy` corner cases).
- **App process (Node, real server):** propagation order, batching,
  dynamic dependencies, store state over `log.wait`, error handling of
  lambdas, delegate scope (an `rt.actor.call` to another store is
  refused by the server).
- **Reconciler (Node, fake adapters):** diff correctness, override
  precedence, owner removal, menu rebuilds.
- **End to end (Playwright, Electron):** the `desktop-notes` app
  installed in a throwaway profile, as in SLOP-014's `smoke.mjs`.
- **Server (Go):** manifest parsing, the grant rule, the policy cell,
  the `app.desktop` verb.

## 16. Decisions, refinements and open questions

### 16.1 Decision records

**D1. desktop.js runs in the host, not in the server or the page.**
Desktop features belong to one machine and must work while no page is
open; the server may serve several machines; pages come and go. The
host is the only place that is always present and owns the native
objects. Alternative rejected: running desktop.js in the actor and
streaming commands to the host (the actor is a goja turn machine with
no timers, and would need a server-to-host channel).

**D2. A declarative plan plus a live layer, not one or the other.**
The plan gives installation-time review (features, consent),
idempotent reconciliation and hot reload. The live layer gives pages
and agents immediate, scoped changes that end with their owner.
Alternative rejected: only imperative calls (no review, no clean
recovery after a crash); only a plan (agents and pages would have to
rewrite app code to act).

**D3. One process per installation.** See 8.1. Alternative: one
shared process (fewer processes, but one app can stall all).

**D4. Store state through documents and log.wait.** No new server
channel, persistence for free, works from actors, pages and other
devices. Cost: latency of a commit and a long poll (tens of
milliseconds locally).

**D5. Fragments compile to core kinds.** Keeps the host's grammar
closed and reviewable. Cost: a fragment cannot add a new native
feature; that needs a core kind.

**D6. The shell bridge, not a server relay, for pages.** The shell
already mediates privileged requests (`downloads`, `confirm`); one hop
to the host keeps latency low and keeps desktop calls on the machine.
The server still decides the grant.

### 16.2 Open questions

- **A real sandbox for desktop.js.** Options: a QuickJS worker (as
  `web/sandbox` does for slop's eval), or Electron's sandboxed
  renderer. Not blocking: the consent model holds without it.
- **Which stores to install.** The first version installs by explicit
  choice in settings. Automatically installing every store whose app
  declares `desktop` would be convenient for the owner's own apps but
  surprising for apps shared with them.
- **Mount for windows.** The proposal creates one parametric mount
  `/desktop/:store` on the live host. An installation whose store
  already has a mount could use that instead; whether windows should
  then share the mount's URL is open.
- **Windows and Linux tray limits.** Some Linux desktops show tray
  menus but send no click events; `tray.on('click')` is then
  unavailable and the plan should warn.

### 16.3 Changes from the first examples

The conversation's examples were a first sketch. This design changes
them in these places, for the stated reasons:

| Example | Here | Why |
|---------|------|-----|
| `rt.db.query(sql)` | `rt.docs.query(path, q)`, or an actor action | `db` is a page capability; the host reaches the store through verbs with its delegate |
| `files.associate({ext})` adds types | routes types Slop Desktop declares | types are fixed in `Info.plist` at build |
| `d.drop().targets('window:…')` | drops on windows go to the page's DOM | the page already receives them; only tray and dock need the host |
| `ctx.phase` inside a prop lambda | instance lambdas (`.page(ctx => …)`) run per window | a prop's phase follows its position (5.5), never a runtime check |
| `desk.plan()` builds in the page | returns the installed IR | the plan is made in the host; pages only read it |
| tray `label` shows a count | `badge` for counts, `label` for text | separates numbers (summable for the dock) from text |
| `.page('/quick')` as a path | a fragment route, `…#/quick` | mounts do not route sub-paths; the shell forwards the fragment to the frame |
| `d.menuBar` always visible | shown while the app's window has focus | one application menu per process |

### 16.4 Changes made while implementing

The code (phases 1 to 7, diary steps 3 to 8) differs from the sections
above in these places; the code is right.

- **The app process imports the desktop file from disk** (section 8.1
  said a `vm` context). Slop Desktop writes the snapshot's files to
  `installations/<store>/code/<app>@<n>/` with a `package.json` of
  `{"type":"module"}`, and the app process `import()`s the entry. The
  process is already separate; Node's loader resolves relative imports
  and gives file names in stack traces.
- **Store state is one document**, `desktop/state`, a field per name
  (sections 6.8 and 8.4 said `desktop/state/<name>`): a document path
  has an even number of segments, so `desktop/state/<name>` names a
  collection. The follower starts from that document's own `rev`.
- **Live node methods return promises** (section 9.3 showed `set()`
  returning the node for chaining): each call can fail with a code;
  `live.batch` makes several changes at once.
- **Agent tools take `as`** (`asTools({allow, confirm, as})`), the name
  in `agent:<as>`, since tools are made before the session exists.
  Operations in `confirm` ask in a native dialog of the main process,
  not the shell's.
- **Delegates are renewed** after 20 of their 30 days (a new one, then
  the old one revoked); the guide did not say how they stay valid.
- **The testing kit ships as a file**: `slop desktop kit` writes
  `desktop-testing.mjs` (`plan`, `simulate`, `file`, `text`) into an app
  folder; there is no npm package.
- **Agents' changes outlive the page** that made the tools; they end by
  `journal.undo`, the Undo button in Settings, or quitting Slop Desktop.

### 16.5 The review of PR #68

PR #68 (go-go-golems/slop-computer#68) carries SLOP-014 and SLOP-015.
Its automated review made nine findings; each was checked against the
code and all are real. Three are local fixes. The other six are symptoms
of four design problems, and the fixes below address the problems, in
this order: unset values, the local fixes, installation state,
store state, dynamic-menu scopes. The SLOP-014 guide (section 14)
decides the parts that belong to Slop Desktop and slop's core: the
supervisor, CLI login renewal, root delegates and moving mounts.

| # | Finding | Problem | Section |
|---|---|---|---|
| 3 | `status('idle')` is refused; the tray stays busy | unset values are defined in three places | 16.5.1 |
| 5 | the agent's `window.create` never opens the window | local (create without open) | 16.5.2 |
| 9 | Notes' "Delete all" needs admin; the installation has interact | local (example), plus a test gap | 16.5.2 |
| 2 | approving a level change keeps the old delegate | installation state drifts | 16.5.3 |
| 6 | a port change leaves URLs and mounts on the old port | installation state drifts | 16.5.3 |
| 8 | delegates die with the CLI login | installation state drifts | 16.5.3 |
| 1 | store state deep-merges objects | two writers, two semantics | 16.5.4 |
| 4 | concurrent dynamic menus corrupt each other | shared build state across `await` | 16.5.5 |
| 7 | a spawn error hangs the supervisor | (SLOP-014 14.1) | |

#### 16.5.1 One rule for unset values

The tray kind declared `status` as one of `idle`, `busy`, `error`,
`attention`. The page runtime sent `null` for `idle`. The engine
(`engine.ts`) and the scene (`scene.ts`) each kept a list of props that
may be `null` (badge, label, tooltip), which did not include `status`.
So `status('idle')` from a page failed validation and the tray stayed
busy.

Nullability becomes part of a prop's type. `KINDS` marks the props whose
`null` means "unset" (`badge`, `label`, `tooltip`, `status`), and one
function decides every value at every layer:

```ts
checkProp(kind, prop, value): string | null   // why it is wrong, or null
```

The builder, the engine, the scene and the bridge call it; no layer
keeps its own list. `'idle'` is the one spelling of "no status" in the
API: the page runtime sends it as it is, and adapters show nothing for
`idle` and for `null`. A table test feeds every value the runtime and
agent tools can send through the scene.

#### 16.5.2 Local fixes

- **Creating a window opens it.** The bridge's `create` operation takes
  `open` (default true) and `args`; `live.create.window(id)….open(args)`
  is one round trip, and the agent's `window.create` tool, which sent
  only `create`, now shows the window it reports.
- **Notes asks for the level its menu needs.** "Delete all" calls an
  actor action that requires `admin`, and the installation's delegate
  was capped at the default `interact`. The example declares
  `"level": "admin"`. The tests missed it because every click on that
  item answered the confirmation with no; the host test now also answers
  yes and checks that the notes are gone.

#### 16.5.3 Installations reconcile

An installation owns things outside its own record: a delegate (with a
level, an expiry and a parent), a mount on the live host, the app's
policy cell, and the URL its windows load. Each was set in one code path
and changed in another, so a level change kept the old delegate, a port
change left the URL and the mount on the old port, and delegates made by
the CLI login expired with it.

One idempotent step replaces those paths. `reconcile(inst)` derives what
should exist from the installation, the current port and settings, looks
at what does exist, and repairs the difference:

```
reconcile(inst):
  url    = http://apps.localhost:<current port>/desktop/<store>   (derived, never stored)
  who    = whoami with the installation's secret
  if who fails, or who.chain has a parent (made by the CLI login),
     or who.limits.maxLevel != inst.level,
     or who.limits.expiresAt < now + 10 days:
       mint a root delegate (SLOP-014 14.3), swap the secret file,
       revoke the old delegate
  if what (mounts, policy) may have changed:            (install, approve, port change)
       mount.set <live host> /desktop/<store> <store>
       policy.set <app> desktop @admin on
```

It runs before every start (`startAll`, `install`, after approving an
update), on the update timer (the delegate check only, one HTTP call per
installation), and after a port change. The delegate's actual state
comes from the delegate itself (`whoami`), so a revoked or expired
credential is noticed too. Renewal, which was a separate rule (20 days
after minting), becomes one case of the same check.

Mounts orphaned by a port change are moved by `mount.rehost` (SLOP-014
14.4) for all of the owner's mounts; the reconciler then only has to
make sure its own mount exists.

#### 16.5.4 One document per state value

The actor's `use('desktop').state(name).set(v)` replaced a field of the
document `desktop/state`. Slop Desktop's `stateSet` and the app
process's `persistState` used `docs.update`, whose contract is to merge
nested objects recursively (`rt.Merge`). The same call therefore meant
different things depending on who made it, and setting `{a: 3}` after
`{a: 1, b: 2}` left `b`.

Each state value becomes its own document,
`desktop/state/values/<name>` with the body `{value}`. Setting a value
replaces that document (`docs.set`, `SetDoc`), so every writer has the
same semantics and writers of different names never touch each other.
The app process loads the collection at start and reloads a value when a
commit touches `desktop/state/values/<name>`. A field-replace mode for
`docs.update` was the alternative; it would change slop's documents
contract for one caller.

#### 16.5.5 Dynamic menus get their own builder

`runDynamic` set fields of the shared build context (`phase`,
`dynamicOut`, `dynamicPrefix`) and restored them when the callback's
promise settled. A dynamic menu is async by design, so two menus
building at the same time wrote into each other's output.

Each run gets a scope of its own, and the callback receives a builder
bound to it:

```js
sm.dynamic(async (rt, menu) => {
  const docs = await rt.docs.query('notes', { orderBy: 'at', desc: true, limit: 5 });
  for (const doc of docs) menu.item(doc.body.text).on('click', …);
});
```

Builder calls through `menu`, and through the items it makes, go to that
run's output whatever else runs meanwhile. Calls on any other builder
after the plan is built, including the submenu `sm` the callback closes
over, throw `plan_built` with a hint to use the menu passed to
`dynamic`. This is an API change: the example and the help page change
with it.

#### 16.5.6 Tests that would have caught them

| Finding | Test |
|---|---|
| 3 | the scene accepts every value the runtime and the agent tools send (table) |
| 5 | the agent tool's operation opens a window (runtime test); the bridge's `create` opens (host test) |
| 9 | "Delete all" with the confirmation answered yes deletes the notes (host test) |
| 2 | approving an update that raises the level gives the app process a delegate at that level (host test, `whoami`) |
| 6 | after a port change the installation's URL and mount use the new port (host test with two ports) |
| 8 | an installation delegate is a root (`whoami` chain of one) |
| 1 | setting an object value replaces it (actor and Slop Desktop sides) |
| 4 | two dynamic menus built at once each get their own items (builder test) |

## 17. References

### 17.1 Files

- `pkg/rt/manifest.go` — `ContractCaps`, `ParseManifest`, `Caps`.
- `pkg/doors/pages/views.go` — `grantedCaps`, `openView`, `viewOut`,
  `label`.
- `pkg/doors/pages/assets/shell.js` — `fromFrame`, the message switch.
- `pkg/doors/pages/actors.go:312` — CSP of actor HTML responses.
- `web/runtime/src/index.ts`, `transport.ts`, `caps.ts` (`downloads`).
- `pkg/apps/manifest.go` — `Slop`, `Verbs`, `Parse`.
- `pkg/appverbs/appverbs.go` — `Fetch`, the goja runtime for verbs.
- `pkg/commands/appverbs.go` — the `app.verbs` verb.
- `pkg/store/turn.go` — `Commit`, `Change`; `pkg/commands/stores.go`
  — `log.wait`.
- `pkg/access/principal.go:219` — `Limits`.
- `pkg/policy/policy.go:20` — `PolicyCaps`.
- `desktop/src/main/index.ts`, `supervisor.ts`, `net.ts`,
  `settings.ts` — Slop Desktop (SLOP-014).

### 17.2 Help pages

`slop help page-runtime`, `slop help app-manifest`,
`slop help actors`, `slop help app-verbs`, `slop help access-control`,
`slop help desktop-app`.

### 17.3 Electron APIs used

`Tray`, `Menu`, `MenuItem`, `Menu.setApplicationMenu`,
`BrowserWindow`, `globalShortcut`, `dialog`, `Notification`,
`app.dock.setBadge`, `app.on('open-file')`, `utilityProcess`,
`contextBridge`, `ipcMain`/`ipcRenderer`.

### 17.4 Related tickets

- SLOP-014 — Slop Desktop (the host this API extends).
- SLOP3-016 — app verbs (the precedent for app code outside the
  server).

### 17.5 Starting point for an implementer

```
git checkout task/SLOP-014-desktop-app
go run -tags sqlite_fts5 ./cmd/slop help page-runtime
sed -n 90,145p pkg/doors/pages/views.go
sed -n 215,262p pkg/doors/pages/assets/shell.js
cd desktop && node --test "src/**/*.test.ts"
```
