---
Title: Diary
Ticket: SLOP-015
Status: active
Topics:
    - desktop
    - architecture
    - runtime
    - apps
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: pkg/doors/pages/assets/shell.js
      Note: message switch and frame checks read in Step 1
    - Path: web/runtime/src/transport.ts
      Note: ask/post to the shell read in Step 1
    - Path: pkg/appverbs/appverbs.go
      Note: the app-verbs precedent read in Step 1
ExternalSources: []
Summary: "Chronological record of the SLOP-015 research and design: what was read, which facts shaped the design, the review pass and the delivery."
LastUpdated: 2026-12-11T10:40:00-05:00
WhatFor: "Reconstructing how the desktop JS API design was researched and which evidence backs it."
WhenToUse: "Before implementing SLOP-015, or when a claim in the guide needs its evidence."
---

# Diary

## Goal

This diary records how the Desktop JS API guide (design-doc/01) was
researched, written, reviewed and delivered.

## Step 1: Research the extension points and write the guide

The request was to turn the earlier examples of a fluent desktop API
into an intern-level design guide in a new ticket, and to upload it to
the reMarkable. Before designing anything I traced how a capability
works end to end today (manifest parsing, the per-view grant, the
runtime's `use()`, the shell), how app code already runs outside the
server (app verbs), how a client can follow a store without a new
channel (`log.wait`), and how credentials can be narrowed (delegate
limits). Each of these became a part of the design.

I then wrote the guide, reread it as a newcomer, took review notes,
and revised. The review found three factual errors in the draft (an
actor example that calls `use()` inside an action, window routes as
sub-paths, and "Electron menus are immutable") and one gap (how goja
evaluates an ES module).

### Prompt Context

**User prompt (verbatim):** "Ok, create a new docmgr ticket and Create a
detailed analysis / design / implementation guide that is for a new
intern, explaining all the parts of the system needed to understand what
it is, with prose paragraphs and bullet points and pseudocode and
diagrams and api references and file references. It should be very clear
and technical. Store in the ticket and upload to remarkable."

Earlier request this builds on (verbatim): "Ok, we want to expose JS
modules JS APIs to slop computer app (like the use(agent) stuff etc...),
but for OS / Desktop level features: - menu bar - system tray - windows -
opening files - drag drop - icon status - keyboard shortcut registration
- etc... Create a JS API based on a fluent builder pattern around a core
grammar of composable components that can be customized with lambdas
(that can be run at build time, but also at runtime depending on the
component / grammar), with an IR / DAG pattern, or a more direct one
(say, mutations) if used for runtime stuff like an agent interacting
with the environment. You don't need to build your own parser or
interpreter, JS even if not sandboxed is fine. The JS can define
parameters (sliders, etc...). Implementation can use proxy objects to
return better diagnostics when the API is used improperly. You can use
"fragments" to extend individual components methods / attributes.
Output only examples, from simple to complex, on how to manage this."

**Assistant interpretation:** Create ticket SLOP-015 and a design guide
for the desktop capability sketched in the examples: grammar, builder,
proxies, lambda phases, IR/DAG, live mutations, fragments, parameters,
agents; grounded in slop's actual extension points; uploaded to the
reMarkable.
**Inferred user intent:** A design an intern can implement, consistent
with how slop already works, before any code is written.
**Commit (code):** none (design only); the ticket is committed with
this step.

### What I did

- `docmgr ticket create-ticket --ticket SLOP-015 …`, a design doc and
  this diary.
- Read: `pkg/doc/topics/20-page-runtime.md` (how a page gets
  `window.claude`, the shell, the capability table),
  `29-capability-downloads.md`, `40-actors.md` (module shape, actions),
  `41-using-app-verbs.md`, `10-building-apps.md` ("three places run
  app code").
- Read code: `web/runtime/src/index.ts` (`use()` dispatch),
  `transport.ts` (`post`, `ask`, view secret), `caps.ts` (`downloads`
  via `ask`), `pkg/doors/pages/assets/shell.js` (`fromFrame`, the
  message switch, `frame.src = view.url + location.hash`),
  `pkg/rt/manifest.go` (`ContractCaps`, `ParseManifest`),
  `pkg/apps/manifest.go` (`Slop.Verbs`), `pkg/appverbs/appverbs.go`
  (`Fetch`, goja runtime), `pkg/doors/pages/views.go` (`grantedCaps`,
  `viewOut`, `rt.View`), `pkg/policy/policy.go` (`PolicyCaps`),
  `pkg/store/turn.go` (`Commit`, `Change`), `pkg/access/principal.go`
  (`Limits`), `pkg/doors/pages/actors.go:312` (actor HTML CSP),
  `pkg/tscompile/tscompile.go` (profiles).
- Checked verbs with the built binary: `./slop verbs | grep …`
  (`log.wait`, `docs.*`, `delegate.new`, `app.tools`),
  `./slop log wait --help`, `./slop delegate new --help`,
  `./slop mount set --help --long-help` (param mounts take `--type`).
- Wrote the guide (17 sections), reviewed it, revised, checked
  code-block widths (`awk '/^```/{c=!c; next} c && length($0)>62'`).

### Why

- The design reuses existing mechanisms wherever one exists: the
  shell's `ask` path (as `downloads` does) for pages, app verbs'
  fetch-per-snapshot model for desktop files, documents plus
  `log.wait` for actor-to-desktop state, delegate limits for the
  installation's credential, `tscompile` for ES modules in goja. Each
  avoids a new server channel or a new trust mechanism.

### What worked

- Facts that decided the design, each from the code:
  - `ContractCaps` is a closed list and an unknown name breaks the app
    (`pkg/rt/manifest.go:70`): adding `desktop` there is necessary.
  - `grantedCaps` already gates by policy cells (`v.Policy["assets"]`)
    and role (`artifact`: `v.Role == admin`): the desktop rule fits.
  - The shell checks `e.source` and `e.origin` against its frame and
    the sandbox suffix (`shell.js:68`), and already mediates
    `download` and `confirm`: the desktop bridge is one more case.
  - `viewOut` carries `target`, `app` and `caps`, so the shell can
    name the store a message came from.
  - Actor HTML responses get `sandbox; default-src 'none'`
    (`actors.go:312`): no app code runs at the top of the live origin,
    so a preload limited to that origin is not reachable by apps.
  - `log.wait` returns commits with `changes[].kind/key/op`: a host
    can follow `desktop/state/*` documents with no new endpoint.
  - `access.Limits` has `Stores` and `MaxLevel`: one delegate per
    installation, limited to its store.

### What didn't work

- My first revision script stopped on an assertion:

  ```
  AssertionError: Slop Desktop bundles the same source with esbuild.
  goja supports `Prox
  ```

  The paragraph wraps after "Slop Desktop" in the file, so the
  pattern did not match. The script asserts every pattern before
  writing, so nothing was half-applied; I reran it with the correct
  line break.

### What I learned

- Review notes (before revising):
  1. Correction: the Notes actor example called `use('sql')` inside an
     action; actors take modules at load time (`40-actors.md`,
     "modules are taken at load time").
  2. Correction: `.page('/quick')` cannot be a sub-path; the shell
     loads `view.url + location.hash`, so routes are fragments.
  3. Correction: Electron menu items' `enabled`, `checked` and
     `visible` can change in place; only labels, accelerators and
     structure need a rebuild.
  4. Gap: how goja evaluates `export default` (answer:
     `pkg/tscompile`'s Actor profile, esbuild to CommonJS).
  5. Gap: section 8.5 used a `level` option that 6.1 did not define.
- The first examples needed several refinements against the real
  system; they are listed in the guide's section 16.3 rather than
  silently changed.

### What was tricky to build

- Where `desktop.js` runs. The page is untrusted and transient, the
  actor is a server-side turn machine without timers, and the server
  may serve several machines. Only the desktop host is always present
  and owns native objects, which decided D1; one utility process per
  installation (D3) keeps a misbehaving app from stalling the tray.

### What warrants a second pair of eyes

- The shell preload (9.2) changes SLOP-014's "no preload in the slop
  window" rule. The argument that apps cannot reach it rests on
  (a) preloads not running in subframes and (b) no app script at the
  top of the live origin. Both should be re-verified when implementing.
- `desktop.js` runs unsandboxed by design (the request allows it); the
  consent dialog is the boundary. Reviewers should agree with that
  before phase 3.

### What should be done in the future

- Implement phases 1–7 (tasks in the ticket).

### Code review instructions

- Read the guide's sections 5 (concepts), 7.5 (IR), 9.2 (bridge) and
  12 (security) first.

### Technical details

- Ticket: `ttmp/2026/12/11/SLOP-015--desktop-js-api-a-fluent-composable-grammar-for-os-level-features-in-slop-apps/`.

## Step 2: Deliver to the reMarkable

A routine delivery: the guide went up as one PDF with a two-level table
of contents, and the ticket was committed.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Upload the stored guide.
**Inferred user intent:** Read the guide on the tablet.
**Commit (code):** the commit that adds this entry (see the git log).

### What I did

- `remarquee upload bundle <guide> --name "SLOP-015 Desktop JS API
  design guide" --remote-dir /ai/2026/12/11/SLOP-015 --toc-depth 2
  --non-interactive`

### Why

- The ticket-aware destination keeps it next to the date of the work.

### What worked

- `OK: uploaded SLOP-015 Desktop JS API design guide.pdf ->
  /ai/2026/12/11/SLOP-015` (cloud delivery; device sync not checked).

### What didn't work

- No failures observed.

### What I learned

- N/A.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- N/A.

### What should be done in the future

- Re-upload under a new name when the guide changes (no `--force`, to
  keep annotations).

### Code review instructions

- N/A.

### Technical details

- Destination: `/ai/2026/12/11/SLOP-015/SLOP-015 Desktop JS API design
  guide`.

## Step 3: Phase 1 — the builder library and the engine

The user asked to implement the design. Phase 1 is the part everything
else uses: `web/desktop-api/`, a dependency-free TypeScript library with
the grammar (`kinds.ts`), the builder with its diagnosing proxies
(`builder.ts`), the runtime engine (`engine.ts`) and the testing kit
(`testing.ts`). It runs in Node (tests, and later the app process) and,
bundled by esbuild into `pkg/desktopapi/assets/desktop-api.js`, in goja
for the CLI. 21 tests pass and the bundle is under the source-stamp
check.

### Prompt Context

**User prompt (verbatim):** "Ok, implement SLOP-015, btw commit at
appropriate intervals and keep a detailed diary as you work
    (using the diary format from the skill)."

Mid-step message (verbatim): "also, write a vault report in
~/code/go-go-golems/go-go-parc about the desktop work so far, and push to
manuel-tulip and open a PR. Write a detailed project report for the
obsidian vault in ~/code/tulip/playback-vault (instead of go-go-parc) as a
deep dive technical analysis blog post using a textbook writing style (no
analogies, see skill). Commit and push the playback-vault when done.

But not in playback-vault, but really in go-go-parc this time since it's
go-go-golems work"

**Assistant interpretation:** Implement phases 1–7 of design-doc/01 with
commits and diary entries per phase; at the end, write a go-go-parc
report on the desktop work (SLOP-015 included), branch from
`origin/main`, push to the `manuel-tulip` fork, open a PR.
**Inferred user intent:** A working desktop capability and a durable
write-up of it.
**Commit (code):** see the commit adding this entry ("desktop-api:
builder, engine and testing kit (SLOP-015 phase 1)").

### What I did

- Checked the mechanisms phase 1 and 2 rely on: `web/build-stamp.mjs`
  and `TestBuildOutputsFresh` (`pkg/host/buildstamp_test.go:57`);
  `tscompile.Compile` uses esbuild's TS loader for every file, so `.js`
  works with the `Actor` profile (CommonJS); app verbs load files with
  `goja_nodejs/require` and a custom loader; Electron 45's Node is
  24.22.3 with `process.features.typescript === 'strip'`, so the app
  process can `import()` desktop files from disk, `.ts` included.
- `src/errors.ts`: `DesktopError` (code, at, hint, choices), `where()`
  (first stack frame outside the library), Damerau-Levenshtein
  `suggest`, `unknownName`.
- `src/kinds.ts`: prop types, accelerator normalization and reserved
  keys, durations, `KINDS` (tray, menu, item, separator, menubar,
  window, shortcut, drop, files, dock, timer, state, local, param.*),
  `FEATURES`, `RENDERED`.
- `src/builder.ts`: records, the proxy (`wrap`), forwarding of
  child-creating methods (`item`, `separator`, `submenu`, `radio`,
  `dynamic`) to the menu, signals (`state`, `local`, params, `map`,
  `when`, `derive`, `runtime`), fragments (`fragment`, `use`, `extend`,
  attributes as setters, `attr`, `wrap`), `plan()` with validation,
  edges and cycle check, `runDynamic`.
- `src/engine.ts`: values, rank-ordered propagation, batched patches,
  async `d.runtime` with dynamic dependency tracking and `every`,
  effects, timers, handlers through wrappers, instance lambdas, dynamic
  submenus, parameter checks, the `rt` additions (`params`, `state`,
  `timer.every`).
- `src/testing.ts` (`simulate`), `src/index.ts`, `src/goja.ts`
  (`globalThis.SlopDesktop.plan(entry, optsJSON)` → IR JSON).
- `build.mjs` (stamped IIFE, target es2017), `package.json` (esbuild
  approved in `allowScripts`), `tsconfig.json`, `Makefile` target
  `desktop-api`, an entry in `TestBuildOutputsFresh`.
- Tests: `test/builder.test.ts` (12), `test/engine.test.ts` (9),
  `test/fixtures.ts` (the guide's Notes example).

### Why

- **Derived signals get ids in a `signals` table** instead of inline
  `$map` values in props (the guide's 7.5 showed them inline). A
  derived signal used by two props would otherwise be duplicated and
  computed twice; with ids the IR is an explicit DAG
  (`edges: [["state:unread","sig:1"],["sig:1","tray:notes"]]`).
- **`radio` is sugar** over items with a `checked` signal and a click
  that sets it, so the IR needs no `radio` kind (consistent with D5:
  the host sees one closed grammar).
- **Rank order** for propagation: base signals 0, derived signals by
  creation order (a derived signal can only read signals that existed
  when it was made), props after, effects last. `d.runtime` reads may
  point forward; the loop then simply processes them next.

### What worked

- `node --test test/*.test.ts` → `pass 21, fail 0`; `npx tsc -p
  tsconfig.json` → exit 0.
- Diagnostics as designed, for example:

  ```
  tray has no method 'tooltp'. Did you mean 'tooltip'?
    tray methods: attr, badge, icon, label, menu, on, status, tooltip,
    use, visible, wrap
    at …/test/builder.test.ts:79:46
  ```

- `node build.mjs` → `pkg/desktopapi/assets/desktop-api.js` (47,595
  bytes); `go test ./pkg/host -run TestBuildOutputsFresh` → ok.

### What didn't work

- First run of the builder tests: 3 failures, all locations wrong:

  ```
  actual: 'node:async_hooks:226:14',
  expected: /builder\.test\.ts:\d+:\d+$/,
  ```

  `where()` skipped frames matching `/desktop-api/`, which also matches
  the test file's own path (`web/desktop-api/test/…`), and did not skip
  `node:` frames. Fixed: the library pattern is `/desktop-api\/src\//`
  (and the bundle name), every `node:` frame is skipped, and
  `Error.stackTraceLimit` is raised to 50 while capturing (proxy →
  method → value() chains can exceed V8's default of 10).
- `engine.test.ts` imported the example from `builder.test.ts`, which
  registered the builder tests twice (33 results); moved to
  `test/fixtures.ts`.

### What I learned

- `methodsFor` initially spread the common methods (`on`, `use`, `attr`,
  `wrap`) after the kind's own, so `d.use` was replaced by the node-level
  `use`. Kind methods now win, and the root has no common methods.

### What was tricky to build

- Dynamic submenus need builder calls at runtime. `runDynamic` switches
  the context to a `dynamic` phase, collects the items created into a
  separate list (never the plan's nodes), prefixes their lambda ids with
  the menu id, and drops the previous run's items and lambdas.

### What warrants a second pair of eyes

- Dependency tracking for an async `d.runtime` only sees `get()` calls
  made before its first `await` (tracking is synchronous). This is
  documented behavior; a reviewer may prefer an explicit `deps` option.

### What should be done in the future

- Phase 2: the Go side.

### Code review instructions

- `web/desktop-api/src/builder.ts` (`wrap`, `value`, `plan`), then
  `engine.ts` (`start`, `propagate`, `evalRuntime`, `dispatch`).
- `make desktop-api` (npm ci, tsc, tests, build).

### Technical details

- Value refs in props: `{"$state"}`, `{"$local"}`, `{"$param"}`,
  `{"$sig"}`, `{"$instance": λ}`, `{"$dynamic": λ}`.

## Step 4: Phase 2 — the capability, the verb, the CLI, the actor module

Phase 2 puts the desktop capability into slop itself: `capabilities.desktop`
is parsed and validated on push, the `desktop` policy cell exists, a page
view on a desktop server can be granted the capability, the verb
`app.desktop` hands out the desktop files, `slop desktop plan` evaluates
them in goja, and actors get `use('desktop')`. An example app,
`apps/examples/desktop-notes`, exercises all of it. The IR goja computes
for the example equals the IR Node computes, checked against one golden
file from both sides.

### Prompt Context

**User prompt (verbatim):** see Step 3.
**Assistant interpretation:** Phase 2 of the plan.
**Inferred user intent:** The server and CLI half of the capability.
**Commit (code):** see the commit adding this entry ("desktop capability:
manifest, policy, grant, app.desktop, slop desktop plan, use('desktop')
(SLOP-015 phase 2)").

### What I did

- `pkg/rt/manifest.go`: `desktop` in `ContractCaps`; `Caps.Desktop`
  (`entry`, `include`, `features`, `level`); `parseDesktop` with
  defaults (`desktop.js`, `[entry]`, `interact`) and errors;
  `DesktopFeatures`.
- `pkg/policy/policy.go`: `desktop` in `PolicyCaps` (default off);
  `pkg/commands/policy.go`: the row appears for apps that declare it.
- `pkg/rt/views.go`: `View.Desktop`; `pkg/doors/pages/views.go`:
  `openView` sets it from `s.Cfg.DesktopMode()`, and `grantedCaps`
  grants `desktop` (with its features) when the server is in desktop
  mode, the viewer's audience is admin, the policy cell is on and the
  app declares it.
- `pkg/commands/appdesktop.go`: the verb `app.desktop` (store, have),
  reading the snapshot's files that `include` matches; non-UTF-8 files
  in base64 (`encoding: "base64"`).
- `pkg/desktopapi/desktopapi.go`: the embedded library, `Fetch`,
  `FolderSource`, `Plan` (each code file through `tscompile.Compile`
  with the `Actor` profile, a `goja_nodejs/require` loader over the
  compiled files, the library's `SlopDesktop.plan`, a timeout, and
  `*Error` for a thrown `DesktopError`).
- `cmd/slop/cmds/desktop.go`: `slop desktop plan [store] [--folder]
  [--platform] [--summary]`.
- `pkg/actor/modules.go`: `use('desktop')` → `state(name).get/set`.
- `apps/examples/desktop-notes/`: `app.json`, `actor.js` (add,
  markAllRead, deleteAll; recounts unread into desktop state),
  `desktop.js` (tray with badge and tooltip from state, template
  submenu from a build lambda, a dynamic Recent submenu, a confirm
  fragment, a quick window with an opacity slider, a global shortcut
  from `p.shortcut`, a drop target on the tray), `index.html`,
  `fragments/confirm.js`, `templates/`, `icons/`.
- Tests: `pkg/host/desktop_test.go` (app.desktop, actor state, the grant
  across four cases, manifest errors), `pkg/desktopapi/plan_test.go`
  (golden parity, error shape, a loop interrupted),
  `web/desktop-api/test/parity.test.ts` (writes and checks the golden).

### Why

- **One document for state** (`desktop/state`, one field per name)
  instead of the design's `desktop/state/<name>`: see "What didn't work".
  It also means the host follows exactly one document.
- **Base64 for binary files**: the tray icon is a PNG in the app's tree,
  and the installation's delegate cannot read the app's own store
  (`files.cat`), so `app.desktop` carries it.
- **Golden file checked from both sides** instead of running Node from Go
  tests: the Go suite does not depend on Node, and any drift between
  the evaluators fails one side or the other.

### What worked

- `./slop desktop plan --folder apps/examples/desktop-notes --summary`:

  ```
  desktop-notes@0: 17 nodes, 3 signals, 8 edges, 13 lambdas; features:
    drop, shortcuts, tray, windows
    tray       tray:notes            badge icon tooltip
    menu       tray:notes/menu/3     dynamic label
    item       tray:notes/menu/6     label  on: click
    shortcut   shortcut:param-quickKey  accel global  on: press
    drop       drop:capture          accept highlight targets  on: drop
  ```

- Errors from goja:

  ```
  error: tray has no method 'tooltp'. Did you mean 'tooltip'?
    tray methods: attr, badge, icon, label, menu, on, status, tooltip, …
    at desktop.js:3:10
  error: window needs the feature "windows" in capabilities.desktop.features
    app.json declares: tray
    at desktop.js:2:11
  ```

- `go test ./pkg/desktopapi` → ok (goja IR equals Node's golden);
  the four host tests → ok; `./pkg/host` in full → ok (139 s);
  `./pkg/rt/... ./pkg/apps/... ./pkg/commands/... ./pkg/actor/...
  ./pkg/doors/... ./pkg/policy/... ./pkg/doc/...` → ok.
- `golangci-lint --new-from-rev=1eafe2ff` → 0 issues (after the fixes
  below).

### What didn't work

- `slop desktop plan --folder apps/examples/desktop-notes` first said
  `error: app.json: capabilities.db: rule "notes/**": bad segment "**"`;
  db rule paths are collection paths (`"notes"`), not globs.
- `TestActorDesktopState` failed:

  ```
  actor.call …: 400 map[error:map[code:invalid_argument
    message:desktop/state/unread is not a document path]]
  ```

  A document path has an even number of segments (collection/doc), so
  `desktop/state/<name>` names a collection. The state now lives in the
  document `desktop/state`, a field per name.
- Lint: `QF1001: could apply De Morgan's law` on the entry check, then
  a gofmt finding after my fix; both corrected.
- `go test ./cmd/...`: `TestAliasesAreBoundToTheirServer` and
  `TestMigrateAliases` fail, the macOS-only failures recorded in
  SLOP-014's diary (Step 4); unrelated.

### What I learned

- goja's reported location for a chained call can be one step early:
  `.tooltp` on line 4 is reported at `desktop.js:3:10` (the `.icon`
  call), because esbuild's source map for the transformed chain maps
  coarsely. Node reports the exact line. The Go test checks only that
  the location names `desktop.js:2:` for a one-line chain.

### What was tricky to build

- `require` paths: goja_nodejs's loader receives resolved paths such as
  `fragments/confirm.js`; the loader cleans them and tries `.js`, `.ts`
  and `/index.js`, and the entry is required as `./desktop.js`.

### What warrants a second pair of eyes

- `app.desktop` gives any viewer of a store the desktop files (as
  `app.verbs` does for verbs). They are app code, not data; confirm
  that is acceptable for apps with private stores.

### What should be done in the future

- Phase 3: the host.

### Code review instructions

- `pkg/rt/manifest.go` (`parseDesktop`), `pkg/doors/pages/views.go`
  (`grantedCaps`), `pkg/commands/appdesktop.go`,
  `pkg/desktopapi/desktopapi.go` (`Plan`), `pkg/actor/modules.go`
  (`desktopModule`).
- `go test -tags sqlite_fts5 ./pkg/desktopapi ./pkg/host -run
  'Desktop|Plan' -count=1`; `./slop desktop plan --folder
  apps/examples/desktop-notes --summary`.

### Technical details

- Grant rule: `v.Desktop && v.Role == "admin" && v.Policy["desktop"] &&
  v.Caps.Desktop != nil` → `caps.desktop = {features: […]}`.

## Step 5: Phases 3 and 4 — installations, the app process, the scene, the Electron adapters

Slop Desktop now runs desktop apps. The owner installs a store from the
settings window (a consent dialog lists what the desktop file gets);
Slop Desktop mints a delegate for that store, mounts it at
`/desktop/<store>` on the live host, turns the app's desktop policy
cell on and writes the snapshot's desktop files to disk. Each
installation runs in its own app process (an Electron utility process),
which plans the desktop file, runs the engine and follows the store's
`desktop/state` document with `log.wait`. The main process holds a
scene (plan values plus live overrides, per owner, with a journal) and
Electron adapters that turn it into a tray, menus, windows, global
shortcuts and the dock badge. The smoke test drives all of it in the
real app.

### Prompt Context

**User prompt (verbatim):** see Step 3.
**Assistant interpretation:** Phases 3 and 4 of the plan, together:
the host is only testable end to end with adapters.
**Inferred user intent:** desktop apps that actually run.
**Commit (code):** see the commit adding this entry ("Slop Desktop runs
desktop apps: installations, app processes, scene, Electron adapters
(SLOP-015 phases 3-4)").

### What I did

- `desktop/src/main/desktop/api.ts`: verb calls with a token over
  `net.ts` (`POST /api/v1/<verb>`, Host header).
- `installations.ts`: `installations.json` plus a folder per store
  (`delegate.secret`, `params.json`, `code/<app>@<n>/`,
  `windows.json`); install (consent, `slop delegate new … --store
  --level --days 30 --secretFile`, `slop mount set`, `slop policy set
  <app> desktop @admin on`, write code), update (applies a snapshot that
  asks for no more; otherwise `pending`), uninstall (delegate rm, mount
  rm, folder), candidates. The owner's CLI login does the owner's work.
- `src/appproc/main.ts`: the app process. Imports the desktop file with
  `import()`, plans it, runs `Engine`; its `rt` (actor.call,
  docs.get/query, open, window, notify, confirm, dialog, live) goes to
  the server with the delegate or to the main process as requests;
  follows `desktop/state`.
- `appprocess.ts`: the channel (utility process or `fork`), request
  numbering both ways, timeouts.
- `scene.ts`: plan values, live overrides as per-prop stacks of
  `{owner, value}`, all-or-nothing batches checked against `KINDS`,
  release by owner, journal; `apply` keeps a root's native object when
  its structure is unchanged and rebuilds it otherwise.
- `host.ts`: `DesktopHost`: lifecycle (start resolves when the plan is
  shown; restart up to 3 times a minute after a crash), install,
  update/approve, params, dispatch, `live(op, owner)`, requests.
- `adapters/electron.ts`: tray (title = label, badge, status mark;
  context menu; dynamic submenus refreshed on close and every minute;
  drop-files/drop-text to `drop` nodes), menu bar (composed into the
  application menu while a window of the app has focus), windows
  (opened lazily at `<url>#<route>`, instance lambdas for page and
  title, position presets, hideOn, remembered bounds), shortcuts (global
  with fallback and a `conflict` event; local ones as hidden menu
  accelerators), dock (badge is the sum across apps), introspection.
- `electron.ts`: utility process spawn, `HostUI` (consent and confirm
  dialogs, open/save dialogs, notifications; writes only to a path the
  person chose), and test answers.
- `index.ts`: one host per running server (`startDesktop` after the
  server is up, `stopDesktop` when it stops), IPC for the settings
  window, "Desktop apps…" in the tray menu, Slop Desktop's own windows
  take the application menu back, `globalThis.slopDesktopTest` under
  `SLOP_DESKTOP_TEST=1`.
- Settings window: a "Desktop apps" section (state, error, pending
  update, parameter controls by kind, restart, remove, install picker,
  check for updates).
- `build.mjs` bundles `dist/appproc.cjs`.
- Tests: `scene.test.ts` (4: create/patch routing, owners and release,
  whole-batch checks, re-apply keep/rebuild/drop), `host.test.ts` (the
  real binary: install, follow, click, confirm refused, dynamic menu,
  params, live set/release, crash restart, uninstall), smoke test
  section (below).

### Why

- **`import()` of files on disk instead of a `vm` context** (the
  guide's phase 3 said `vm`): Node's module loader resolves the app's
  relative imports, gives real stack traces with file names for
  diagnostics, and needs no loader of our own. The app process is
  already its own OS process, so a `vm` context adds no isolation. A
  `package.json` with `"type":"module"` is written next to the code.
- **The owner's CLI login for install**, the delegate for everything
  else: installing needs owner rights (delegate, mount, policy); the
  running app gets only its store at the declared level.
- **Overrides as per-prop stacks by owner**: releasing one owner (a
  page closing, a lease ending) restores whatever is under it, another
  owner's override or the plan, without remembering "previous" values.

### What worked

- `make desktop-test` → 16 pass (incl. `host.test.ts`, 2.7 s against
  the real server); `web/desktop-api` → 22 pass.
- `npm run smoke` (real Electron, real binary):

  ```
  - installed desktop-notes: a tray icon, a global shortcut (registered:
    true), menu ["Open Notes","Quick note…",{"New from template":
    ["idea","meeting"]},{"Recent":[]},"—","Mark all read (off)",
    "Delete all notes"]
  - an actor call set desktop/state; the tray shows '1'
  - the shortcut opened the quick window
    (http://apps.localhost:18450/desktop/notes#/quick), opacity 0.95,
    route /quick in the app
  - a parameter changed the open window's opacity to 0.6
  - a live change showed busy on the tray; releasing it restored the plan
  - Mark all read (a menu click in the app process) cleared the badge
  - the installation started again on launch; removing it took the tray
    and shortcut away
  smoke: ok
  ```

### What didn't work

- `tsc`: `src/renderer/settings.ts(121,7): error TS2590: Expression
  produces a union type that is too complex to represent.` from a
  generic `el<K>(tag, props: Partial<HTMLElementTagNameMap[K]>)`;
  props are now `Record<string, unknown>`.
- One smoke run failed with `AssertionError [ERR_ASSERTION]: Expected
  values to be strictly equal` (the message was cut by my grep); three
  reruns passed. The likely race: the engine flushes patches per
  microtask, so the badge and the menu item's `enabled` can arrive in
  separate patches; the test now waits for both.
- `log.wait` cannot report the head revision (a large `after` only
  times out), so the follower starts at the `desktop/state` document's
  own `rev`.

### What I learned

- Electron forwards the `utilityProcess` message as `e.data` on
  `process.parentPort`; `child_process.fork` gives the message itself.
  The app process handles both, so one file runs in tests and the app.
- Tray titles are the only way to read a tray's state back on macOS
  (`getTitle`); there is no tooltip getter, so introspection reports
  titles and menu labels.

### What was tricky to build

- Keeping native objects across a new plan: a root keeps its handle
  only if its kind, events, signal-bound props and children's shape are
  unchanged (`signature`); otherwise it is destroyed and created again.
  Overrides of nodes the new plan lacks are dropped and journaled.
- Menu item updates: enabled/checked/visible change the existing
  `MenuItem`; any other change (a label) rebuilds the context menu.

### What warrants a second pair of eyes

- `HostUI.write` only writes to a path the save dialog returned, once.
- The consent dialog is skipped in test mode (`SLOP_DESKTOP_TEST=1`);
  that environment variable comes from whoever starts the app.
- A packaged app forks `appproc.cjs` from inside `app.asar`; not yet
  checked with `SMOKE_APP`.

### What should be done in the future

- Phase 5: the page capability, the shell bridge (preload on the live
  origin), leases, and runtime-created windows.
- The quick window shows the shell's top bar; a window may want the
  app's page alone.

### Code review instructions

- Start with `desktop/src/main/desktop/host.ts`, then `scene.ts`,
  `src/appproc/main.ts`, `installations.ts`, `adapters/electron.ts`.
- `cd desktop && node --test src/main/desktop/*.test.ts`; `npm run
  smoke` (needs `make build`).

## Step 6: Phase 5 — pages on the desktop: runtime capability, shell bridge, live layer

A page of an installed app can now change what the desktop shows.
`claude.use('desktop')` in the page asks the shell, the shell hands the
call to `window.slopDesktop` (a preload that exists only at the top of
the live origin), the main process checks the sender and the operation,
and the bridge applies it to the scene with the page's view (or one of
its leases) as the owner. When the view closes, or its window closes,
crashes or navigates away, everything it changed is undone. The smoke
test does exactly that from the real page in the quick window.

### Prompt Context

**User prompt (verbatim):** see Step 3.
**Assistant interpretation:** Phase 5 of the plan.
**Inferred user intent:** pages and the desktop file act on the same
desktop, safely.
**Commit (code):** see the commit adding this entry ("pages on Slop
Desktop: claude.use('desktop'), the shell bridge, leases and runtime
windows (SLOP-015 phase 5)").

### What I did

- `web/runtime/src/desktop.ts`: `claude.use('desktop')`: null unless the
  shell answers `hello` with `installed: true`; `live.tray/window/menu/
  dock` (set, status, enable, disable, flash), `live.window(id)` actions,
  `live.batch(fn)` (one op), `live.lease({ttl, label})` (ops carry the
  lease), `live.create.window(id)…open()`, `live.state(name)`,
  `live.snapshot()`, `live.journal.list/undo`, `plan()`, `onMessage`.
  Typed in `types.ts` (so `page.d.ts` has it); `make runtime` output
  rebuilt (`claude.js`, `page.d.ts`).
- `pkg/doors/pages/assets/shell.js`: `case "desktop"` forwards
  `{store: view.target, app, view, op}` to `window.slopDesktop.send`;
  `close(v)` tells it the view closed; window messages go to the frame
  as `desktop.message`.
- `desktop/src/preload/shell.ts` (`dist/shell-preload.cjs`): exposes
  `slopDesktop` when `location.origin` equals `--slop-live-origin`
  (an `additionalArguments` flag). The slop window and desktop apps'
  windows get this preload.
- `desktop/src/main/desktop/bridge.ts`: `LiveBridge`: ops set, flash,
  batch, window, create, notify, lease, release, state.get/set,
  snapshot, journal, plan, undo, closed; owner `view:<id>` or
  `lease:<id>` (a lease belongs to the view that took it); `#ref`
  selectors find items by `.id(ref)`; leases end on release, TTL (1 s
  to 1 h) or their view; `closeSender` for a window that went away.
- `electron.ts`: `registerBridgeIPC`: only the top frame whose origin is
  the live origin may call; watches each calling `webContents` for
  `destroyed`, `render-process-gone` and main-frame navigation.
- `scene.ts`: `create` (runtime windows `live:<owner>/<id>`, checked
  against the window kind) and `release(owner, inst?)` destroying them;
  `host.ts`: `window`, `create`, `stateGet/stateSet` (the installation's
  delegate), journal persisted to `journal.jsonl` (last 1,000).
- Example: "Mark all read" got `.id('markRead')` (golden IR
  regenerated from Node with `UPDATE_GOLDEN=1`; goja still equal).
- Tests: `web/runtime/test/desktop.test.ts` (scripted shell),
  bridge section in `host.test.ts`, smoke test step.

### Why

- **The view as owner, leases under it**: a page that crashes cannot
  leave the tray saying "busy" forever; its view closes, the window's
  `webContents` goes away, and both paths release.
- **Two checks of the sender** (preload's origin test, then
  `senderFrame.parent === null && senderFrame.origin === live` in the
  main process): the preload alone would trust the renderer.
- **Live node methods return promises instead of chaining** (the guide
  showed `set()` returning the node): each call is a round trip that can
  fail with a code (`not_found`, `invalid_argument`); a chain would hide
  those errors. `live.batch` is the way to make several changes at once.

### What worked

- `host.test.ts` bridge section (real server): `hello`, `#markRead`
  label override, a lease setting `busy`, a lease refused to another
  view, a created window destroyed with its view, a 1 s lease ending,
  `state.set` reaching the tray badge through `log.wait`, the journal
  attributing `lease:<id>`, `journal.jsonl` on disk.
- `npm run smoke`:

  ```
  - a parameter changed the open window's opacity to 0.6
  - the page took a lease and showed busy on the tray; closing its
    window undid it
  smoke: ok
  ```

- `web/runtime`: `pnpm test` → 37 pass (2 new); `go test ./pkg/doors/...
  ./pkg/apptypes/...` ok; `./pkg/host` ok (142 s, incl.
  `TestBuildOutputsFresh`); desktop `npm test` 16 pass.

### What didn't work

- `make runtime` fails at `pnpm check`, before my change too (checked
  with `git stash`):

  ```
  test/vectors.test.ts(4,22): error TS2307: Cannot find module
    'node:test' or its corresponding type declarations.
  test/consent.test.ts(10,40): error TS7006: Parameter 'f' implicitly
    has an 'any' type.
  ```

  `tsconfig.json` includes `test/` and the package has no
  `@types/node`. I checked `src` alone (`tsc --noEmit` with an include
  of `src` only: clean) and built with `pnpm build`. Not fixed here.

### What I learned

- Messages the shell posts without an `id` reach the runtime as
  `shell:<type>` events (`transport.ts`), which is how
  `desktop.message` gets to `onMessage` without new plumbing.

### What was tricky to build

- Undo across installations: `scene.release(owner)` walked every
  installation; a page's `journal.undo({owner})` now passes its store so
  it cannot release another app's owners.

### What warrants a second pair of eyes

- `registerBridgeIPC`'s sender check (`e.senderFrame.origin`, top frame
  only) and that no app content runs at the top of the live origin:
  actor HTML there is served with `Content-Security-Policy: sandbox`
  (opaque origin).
- The slop window's preload argument fixes the live origin at window
  creation; after a port change the bridge is absent there until the
  window is recreated (fails closed).

### What should be done in the future

- Phase 6: file associations and open-file routing; dock drop.
- Fix `web/runtime`'s `pnpm check` (add `@types/node`, or exclude
  `test/`).

### Code review instructions

- `desktop/src/main/desktop/bridge.ts`, `registerBridgeIPC` in
  `electron.ts`, `desktop/src/preload/shell.ts`, the `desktop` case in
  `shell.js`, `web/runtime/src/desktop.ts`.
- `cd desktop && node --test src/main/desktop/host.test.ts && npm run
  smoke`; `cd web/runtime && pnpm test`.

## Step 7: Phase 6 — files: open-file routing, dialogs, dock drops

Files reach desktop apps three ways now. A file opened with Slop
Desktop (Open With, or dropped on its dock icon) goes to the
installation whose `d.files.associate({ext})` names its extension, or
whose dock `drop` accepts its type; with several, the person picks one;
with none, the system opens it as usual. `rt.dialog.open` returns
`PickedFile`s, and `rt.dialog.save` writes the one path the person
chose. The example app opens `.md`/`.txt` files as notes and gained
Import… and Export…; the smoke test opens a file through a real
`open-file` event and runs both dialogs.

### Prompt Context

**User prompt (verbatim):** see Step 3.
**Assistant interpretation:** Phase 6 of the plan.
**Inferred user intent:** desktop apps that work with the person's files.
**Commit (code):** see the commit adding this entry ("desktop apps open
files: open-file routing, dialogs, dock drops (SLOP-015 phase 6)").

### What I did

- `web/desktop-api`: `FILE_TYPES` (md, txt, json, csv, pdf, png, jpg,
  eml, ics) in `kinds.ts`; `files.associate` with another extension
  adds a diagnostic ("Slop Desktop does not open .docx files; it opens
  …"). Bundle rebuilt.
- `desktop/electron-builder.yml`: `fileAssociations` for those types,
  `role: Viewer`, `rank: Alternate` (offered in Open With, never the
  default).
- `desktop/src/main/desktop/files.ts`: `mimeOf`, `fileItem`, `accepts`,
  `targetsFor(path, installations)` (a `files` node by extension, else a
  `drop` node targeting `dock` that accepts the type; one per app).
- `host.ts`: `openFiles(paths)`: one target → `open` (or `drop` with
  `target: 'dock'`); several → `ui.choose`; none → `ui.openDefault`.
- `electron.ts`: `choose` (a message box with one button per app),
  `openDefault` (`shell.openPath`), test answers for both.
- `index.ts`: `open-file` registered in `will-finish-launching` (so a
  launch by opening a file is caught); file arguments on Windows and
  Linux (startup and `second-instance`); files wait in `pendingFiles`
  until the installations have started.
- Example: `files` feature, `files.associate({ext: ['md','txt']})`,
  Import… (`rt.dialog.open`) and Export… (`rt.dialog.save`) after a
  separator at the end of the tray menu (indexes 8 and 9; earlier item
  indexes unchanged). Golden IR regenerated; Go tests now expect 6
  features.
- Tests: `files.test.ts` (routing, accept patterns, the diagnostic);
  `host.test.ts` (one app takes `.md`, `.csv` goes to the system,
  Import… and Export…, two installations → choose); smoke test step.

### Why

- **Rank Alternate**: if Slop Desktop were the default for `.md`, "no
  app takes this file, open it the usual way" would hand the file back
  to Slop Desktop.
- **open-file in `will-finish-launching`**: macOS delivers the file that
  launched the app before `ready`; a handler added later misses it.

### What worked

- `node --test src/main/desktop/files.test.ts` → 3 pass; `host.test.ts`
  → pass (3.7 s); desktop `npm test` → 19 pass; `web/desktop-api` → 22
  pass; `go test ./pkg/desktopapi` and the desktop host tests → ok.
- Smoke:

  ```
  - a .md file opened with Slop Desktop became a note, and the app notified
  - Import… read a picked file; Export… wrote the chosen file
  smoke: ok
  ```

### What didn't work

- `host.test.ts` failed once on my own ordering:

  ```
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    actual: 'notify Imported 1 note',
    expected: 'default /var/folders/…/x.csv',
  ```

  The file-open handler notifies; the test now waits for that
  notification and clears the log before the `.csv` case.

### What I learned

- `app.emit('open-file', {preventDefault() {}}, path)` from Playwright's
  `app.evaluate` exercises the real handler; there is no other way to
  make macOS send the event in a test.

### What was tricky to build

- Nothing beyond the ordering above; the app process already turned
  `files` and `items` with `kind: 'file'` into readable handles.

### What warrants a second pair of eyes

- The file types are fixed at build time; an app that associates other
  types gets a diagnostic, not an error.
- The packaged app's `Info.plist` entries were not checked (no
  `make desktop` run in this step).

### What should be done in the future

- Phase 7: `asTools` for agents, undo by owner from the settings
  window, the testing kit, the `capability-desktop` help page.

### Code review instructions

- `desktop/src/main/desktop/files.ts`, `openFiles` in `host.ts`, the
  `open-file` block at the top of `index.ts`.
- `cd desktop && node --test src/main/desktop/files.test.ts
  src/main/desktop/host.test.ts && npm run smoke`.

## Step 8: Phase 7 — agent tools, undo by owner, the testing kit, docs; two bugs found on the way

The last phase gives pages agent tools over the desktop (`asTools`),
lets the owner undo any owner's live changes from the settings window,
ships the testing kit to app authors (`slop desktop kit`), and documents
the capability (`slop help capability-desktop` plus rows in six pages).
Two bugs surfaced while testing delegate renewal: the delegate id was
never read (so Remove never revoked the delegate), and a replaced app
process's late exit was treated as a crash of its successor.

### Prompt Context

**User prompt (verbatim):** see Step 3.
**Assistant interpretation:** Phase 7 and the documentation.
**Inferred user intent:** a finished feature: agents, authors' tests,
help pages.
**Commit (code):** see the commit adding this entry ("agent tools,
undo by owner, the testing kit, delegate renewal, docs (SLOP-015
phase 7)").

### What I did

- Runtime: `desk.asTools({allow, confirm, as})`: a closed list of
  operations (`window.open/focus/close/toggle/create`, `tray.set`,
  `tray.status`, `notify`), input schemas listing the plan's ids (the
  bridge's `hello` now returns `ids: {window, tray}`), each call sent
  with `agent` and `confirm`.
- Bridge: owner `agent:<as>`; `confirm: true` asks through
  `host.confirm` (a native dialog) and fails `declined` on no.
- Host: `statuses()` lists `owners`; settings window shows them with
  Undo (`desktop:undo` IPC); updates to the settings window are
  debounced (150 ms) since live changes come in bursts.
- Testing kit: `simulate` gained `save` (a pretend save target,
  `dialog.write` recorded) and `file()`/`text()` helpers;
  `web/desktop-api/build.mjs` also emits
  `pkg/desktopapi/assets/desktop-testing.mjs` (ESM, stamped, in
  `TestBuildOutputsFresh`); `desktopapi.Kit` embeds it; `slop desktop
  kit [--out dir]` writes it. `test/kit.test.ts` runs the built kit on
  the example app (5 tests).
- Delegate renewal: `Installations.renew(inst, now, force)` after 20
  days: mint into `delegate.secret.new`, rename, revoke the old one;
  `DesktopHost.renew` at start and every update check, restarting a
  running app process so it gets the new secret.
- Consent dialog now says the desktop file runs as a program with the
  owner's permissions.
- Docs: `pkg/doc/topics/32-capability-desktop.md` (new); rows in
  `page-runtime`, `app-manifest`, `building-apps`, `access-control`,
  `actors`; a "Desktop apps" section and files in `desktop-app`. The
  guide got section 16.4 (what the code does differently).

### Why

- **Agent changes do not end with the page**: an agent acting for the
  person may outlive the page that gave it tools; the owner sees and
  undoes them in Settings.
- **The kit as a file, not a package**: nothing is published to npm;
  the file is the same bundle the tests in this repository run.

### What worked

- `web/desktop-api` 27 pass, `web/runtime` 38 pass, desktop 19 pass,
  `go test ./pkg/...` all ok, `golangci-lint --new-from-rev=1eafe2ff`
  0 issues, `npm run smoke` ok.
- `./slop desktop kit --out <dir>` →
  `wrote …/desktop-testing.mjs`.

### What didn't work

- The renewal test first failed with `actual: false, expected: true`;
  printing the error showed none: renewal worked, but `delegateId` was
  `''` before and after, because `slop delegate new -o json` answers
  `{info: {id}, secret, …}`, not `{id}`. Every installation so far had
  an empty `delegateId`, so **Remove never revoked the delegate**. Now
  read from `info.id` (`delegateIdOf`, which throws if absent).
- Then `the old delegate is gone` failed: `slop delegate ls` lists
  revoked delegates with `revokedAt`; the test checks that instead.
- Then the test passed but node reported:

  ```
  Error: Test "install the example, follow the store, handle events"
  … generated asynchronous activity after the test ended. This
  activity created the error "Error: notes7 is not installed on this
  desktop" … uncaughtException
  ```

  `start(store)` stops the running process and starts another; the old
  process's `exit` arrived after `stopping` had been cleared for the new
  one, so it counted as a crash: it removed the new process's scene and
  scheduled a restart (which then ran after uninstall and threw
  synchronously inside `void start().catch()`). Every handler now acts
  only if its process is still the store's current one; `stop()` sets
  the status itself (the `stopping` set is gone); `start()` returns a
  rejected promise instead of throwing; a restart checks the
  installation still exists. This also affected the real app on every
  update or restart.
- `make runtime` still fails at `pnpm check` (Step 6); built with
  `pnpm build` again after `asTools`.

### What I learned

- `slop delegate new` output nests the row under `info`; `delegate ls`
  keeps revoked rows.

### What was tricky to build

- The lifecycle fix: messages from a process outlive the decision to
  replace it. Comparing `this.procs.get(store) === proc` in each handler
  is the one check that covers stop, restart, update and crash.

### What warrants a second pair of eyes

- `asTools` lets the page choose the agent's owner name and whether to
  confirm; the page is the app's own code, so this is the app's policy,
  not a security boundary.
- Renewal restarts a running app process (a brief gap in its tray).

### What should be done in the future

- `make runtime`: fix `pnpm check` (add `@types/node`, or exclude
  `test/`).
- A packaged-app smoke run (`SMOKE_APP`) to check the utility process
  from `app.asar` and the bundle's file types.
- The quick window shows the shell's top bar.

### Code review instructions

- `web/runtime/src/desktop.ts` (`tools`), `desktop/src/main/desktop/
  bridge.ts` (agent owner, confirm), `host.ts` (`start`/`stop`
  lifecycle, `renew`), `installations.ts` (`renew`, `delegateIdOf`),
  `pkg/doc/topics/32-capability-desktop.md`.
- `cd web/desktop-api && npm test`; `cd desktop && npm test && npm run
  smoke`; `./slop help capability-desktop`.

## Step 9: Vault report (milestone)

A textbook-style project report on the desktop work, with SLOP-015 as its
subject and a link to the SLOP-014 report, went to the go-go-parc vault:
`Projects/2026/12/11/PROJECT REPORT - slop v3 - Desktop Apps - A Builder
Grammar, an App Process and a Live Layer on Slop Desktop - A Technical
Deep Dive.md`, on branch `report/slop-015-desktop-apps` (from
`origin/main`), commit `8ac0e453`, pushed to the `manuel-tulip` fork,
PR https://github.com/go-go-golems/go-go-parc/pull/15.

**User prompt (verbatim):** "also, write a vault report in
~/code/go-go-golems/go-go-parc about the desktop work so far, and push to
manuel-tulip and open a PR. […] But not in playback-vault, but really in
go-go-parc this time since it's go-go-golems work"

- Figures in the report were checked against the code: the golden IR (21
  nodes, 3 signals, 8 edges, 16 lambdas), `git diff --stat
  a0145ba4..HEAD` without the ticket and generated bundles (8,579 added
  lines; my first figure, 8,800, counted an unrelated SLOP-014 docs
  commit), and the smoke test's menu line from a fresh run.
- The PR body first showed `\`desktop\`` with literal backslashes (escaped
  backticks inside a quoted heredoc); fixed with `gh pr edit --body-file`.

## Step 10: Screenshots for both reports; a second example app; five bugs the screenshots exposed

The user asked for screenshots in both vault reports, then for "cool"
and "slick" demo apps. Native captures were not possible (below), so the
shots are each window's own page rendered by Chromium at 2x, framed on a
gradient. To have something worth showing, the notes page was redesigned
and a second example, `apps/examples/desktop-focus` (a focus timer in the
menu bar), was added. Staging realistic scenes surfaced five real bugs,
all fixed with tests.

### Prompt Context

**User prompts (verbatim):** "did you take screenshots for both
reports/" · "yes, nice screenshots" · (mid-turn) "you can add more
screenshots please of cool shit." · "make your demo apps look cool / add
more if you think that warrants it" · "like, make it look slick
graphically too" · "sorry i had aerospace enabled again, in case the
screenshots are weird"
**Assistant interpretation:** Real screenshots of the apps in both
reports, of good-looking demo apps, framed for presentation.
**Commit (code):** see the commit adding this entry.

### What I did

- `apps/examples/desktop-notes/index.html`: redesigned (glass header with
  live counts, a grid of tinted note cards, a "Pop out ↗" button per note
  that opens a page-created window, `#/note/<id>` and a compact
  `#/quick`); the meeting template has real lines. Ids the tests use
  (`#status`, `#text`, `#list li`, `body.quick`) are unchanged.
- `apps/examples/desktop-focus/`: actor (start, stop, complete, finish;
  sessions under `sessions/`), `desktop.js` (a 1 s timer, a tray label
  counting down, a radio menu from `p.choice`, `p.toggle` for seconds, a
  `d.runtime` count of today's sessions feeding the menu and the dock
  badge, a global shortcut, a notification at the end), a template icon
  drawn with PIL, a dark glass page with a glowing progress ring.
  Tests: `TestPlanFocusExample` (goja), `web/desktop-api/test/focus.test.ts`.
- `scripts/01-report-screenshots.mjs`: runs the real app and server in a
  throwaway profile, stages notes (backdated), focus sessions and a
  running session, a draft app with a typo, an update asking for `dock`,
  a backup; captures ten views. `scripts/02-frame-screenshots.py` frames
  them.

### Why

- **Page renders instead of screen captures:** `screencapture` here
  returns only the wallpaper and the menu bar's left side, and
  `CGWindowListCopyWindowInfo` returns windows without names: kitty has
  no Screen Recording permission (also outside the command sandbox), and
  granting it requires restarting kitty, which ends the session. The
  user chose in-app captures.
- **An emulated viewport per shot** (`Emulation.setDeviceMetricsOverride`
  with explicit width and height, then `Page.captureScreenshot`): the
  first shots came out at AeroSpace's tiled sizes (864×2135, 1295×693)
  and at 1x on this display. With the viewport emulated, every shot has
  exactly its intended size whatever the window manager does.
- **Zoom 2 for pages with an app frame:** the device scale override does
  not reach the cross-origin app iframe (its own renderer process): the
  shell was sharp and the app content upscaled. `setZoomFactor(2)` in a
  viewport twice the size renders the iframe natively at 2x.

### What didn't work

- The settings shot showed "Running on port 18470" above a Port field of
  `18300`: the settings form is filled once, before the first save picks
  the port; pressing Save afterwards would ask to move the server back.
  Fixed: the form refills when the first run completes; the smoke test
  now asserts the field shows the chosen port.
- The pending update never appeared: `statuses()` returned the cached
  status, whose `pending` was copied only on process state changes, so
  an update check marking a version pending was invisible. Fixed: read
  from the installation each time; `host.test.ts` pushes a v2 asking for
  `dock` and checks.
- The Desktop apps card logged `error: live:view:…/note-… focus: no node
  live:view:…` for every event of a page-created window (and, outside
  test mode, would have notified "focus failed"): the window adapter
  dispatches `open`, `focus`, `blur`, `closed` for every window, and the
  desktop file has no node for runtime windows. Fixed in
  `DesktopHost.dispatch`; tested.
- Diagnostics read `at /private/var/folders/…/code/notes-draft@1/desktop.js:17:5`:
  macOS's `/var` is a link to `/private/var`, stack traces carry the
  real path, and the app process set its source root to the unresolved
  one. Fixed with `realpathSync`; `host.test.ts` installs a draft with a
  typo and checks the error ends in `at desktop.js:N:M`.
- The settings window printed "Data: … Log: …" on one line (`\n` in a
  paragraph); `#folders` now has `white-space: pre-line`. Log lines in
  the Desktop apps card were stamped in UTC; now local time.
- Framing: `Image.linear_gradient('L').rotate(45)` left diamond-shaped
  corners in the background, and drawing the hairline with alpha onto
  the RGBA canvas replaced pixels (a black border). Fixed with a blended
  diagonal gradient and the line on its own layer.
- The log window was not captured: its text names the home folder or
  the host name (the script checks and skips it). The back office's
  Activity tab names the host too (the CLI delegate is "Slop Desktop CLI
  on <host>"); the Stores tab is shown instead.

### What I learned

- Pages that would be screenshotted for a report are a cheap end-to-end
  review: four of the five bugs were visible only as wrong text on
  screen, with every test passing.

### What warrants a second pair of eyes

- The staged data (backdated notes, seeded sessions, a session moved to
  14:59 left) is written through the CLI; the reports say the shots are
  staged.

### Code review instructions

- `desktop/src/main/desktop/host.ts` (`statuses`, `dispatch`),
  `desktop/src/appproc/main.ts` (`realpathSync`),
  `desktop/src/renderer/settings.ts` (`firstRunDone`),
  `apps/examples/desktop-focus/desktop.js`.
- `node scripts/01-report-screenshots.mjs <dir> && python3
  scripts/02-frame-screenshots.py <dir> <framed>`.

## Step 11: The PR #68 review, part 1: one rule for unset values, and the local fixes

The review of PR #68 (nine findings, all real) is designed in the SLOP-015
guide (16.5) and the SLOP-014 guide (14), committed first as `15aef368`.
This step implements the first group: a single validation rule for
prop values (finding 3), and the three local fixes (5, 7, 9).

### Prompt Context

**User prompt (verbatim):** "ok, well extend the design docs of both
tickets to tackle the code review issues in the order you talked about,
then build and push"
**Assistant interpretation:** Write the decisions into both guides, then
implement them in the order unset values → local fixes → installation
state → store state → dynamic scopes, commit per step, push.
**Commit (code):** see the commit adding this entry.

### What I did

- `web/desktop-api/src/kinds.ts`: `PropType` gains `nullable` and
  `fixed`; `nullable(p)` and `fixed(p)` wrap types; the tray's tooltip,
  label, badge and status are nullable; window `page`, shortcut `accel`,
  drop `targets` and files `ext` are fixed. `propWhy(kind, prop, v)` and
  `checkProp(kind, prop, v, live)` are the one rule; the engine and the
  scene call them instead of their own lists (`['badge', 'label',
  'tooltip']` twice, `page/accel/targets/ext` once).
- `web/runtime/src/desktop.ts`: `status('idle')` sends `'idle'`, as do
  batches and the agent tool.
- Bridge `create` opens the window unless `open: false`, with `args`;
  the page's `create.window(…).open(args)` is one operation, and the
  agent's `window.create` tool now shows its window.
- `desktop-notes/app.json`: `"level": "admin"`; host test clicks "Delete
  all" with the confirmation answered yes and checks the notes are gone.
- `supervisor.ts`: the child ends once, by `exit` or by an `error` from
  a process with no PID; `stop()` waits on that ending.
- Tests: scene table test (every value the runtime and tools send),
  runtime test (the create tool is one opening `create`), host test
  (created window opens; delete with yes), supervisor test (a
  non-executable binary: `failed` with `EACCES`, `stop()` returns).

### What worked

- `web/desktop-api` 29 pass; `web/runtime` 37 pass + 1 skipped (as
  before); scene 5 pass; supervisor 4 pass; host test pass;
  `go test ./pkg/desktopapi ./pkg/host -run 'Plan|Desktop|BuildOutputsFresh'` ok.

### What didn't work

- `go test` failed before running anything:

  ```
  go: could not create module cache: mkdir /Users/manuel.odendahl/go/pkg/mod: file exists
  ```

  `~/go/pkg/mod` is now a symlink (made today, 16:06) to
  `/Volumes/SSD/offload/go-mod`, and `/Volumes/SSD` is an empty mount
  point: the disk is not mounted. I left the symlink alone and ran Go
  with `GOMODCACHE=<scratchpad>/gomodcache` (`go mod download`, 1.3 GB,
  15 s).

### What warrants a second pair of eyes

- `fixed` props: a live change to a window's `page` or a shortcut's
  `accel` is refused, as before; the rule now lives in `KINDS`.

### Code review instructions

- `web/desktop-api/src/kinds.ts` (end), `desktop/src/main/desktop/scene.ts`
  (`batch`), `desktop/src/main/supervisor.ts` (`end`).

## Step 12: The PR #68 review, part 2: installations reconcile; root delegates; mounts move with the port

The second group of review findings (2, 6, 8) had one cause: an
installation owns a delegate, a mount, a policy cell and a URL, and each
was set in one code path and changed in another. This step implements
the design (SLOP-015 16.5.3, SLOP-014 14.2-14.4): root delegates minted
with the launch secret, one reconcile step that asks the delegate itself
whether it still fits, a server verb that moves mounts to a new port,
and a daily CLI-login check.

### Prompt Context

**User prompt (verbatim):** see Step 11.
**Assistant interpretation:** Group A of the review.
**Commit (code):** see the commit adding this entry.

### What I did

- Server: `POST /auth/desktop/delegate {name, store, level, days}` and
  `POST /auth/desktop/revoke {id}` (launch secret). The delegate route
  acts as the owner through a one-call session (`ownerPrincipal`), so
  `Mint` makes a root: one store, level ≤ admin, effects write, no admin
  power, no delegating, at most 90 days.
- Server: `mount.rehost {from, to}` (platform admin; `to` a configured
  live or static host) over `Registry.RehostMounts`: moves rows in one
  transaction keeping aliases and API policy, logs a removal and a
  mount per path, keeps paths `to` already mounts.
- `installations.ts`: `mintDelegate` / `revoke` through the routes
  (secret file written mode 0600 via `.new` + rename); `checkDelegate`
  (`whoami` with the installation's secret: a chain of one, the
  installation's level, more than 10 days left), `ensureDelegate`,
  `ensurePlace` (mount on the current live host, policy cell),
  `moveMounts(oldPort)`; `url(store)` derived from the port; the stored
  `url` and `delegateAt` are gone.
- `host.ts`: `reconcile(store, place, now)` replaces `renew`; runs
  before every start (with place), after approving an update (with
  place: a new level gets a new delegate first), and on the update timer
  (delegate only; a replaced delegate restarts a running app process).
- `index.ts`: `renewCLILogin()` after a start and daily; a port change
  records the old port, and `afterRunning` moves the mounts (CLI
  `mount rehost`) before the desktop apps start, then recreates the Slop
  window; the launch secret is passed to the installations; the settings
  window says mounts move.
- Help pages: `capability-desktop` (installing), `desktop-app` (the port,
  desktop apps).
- Tests: `TestDesktopDelegatesAreRoots` (no secret 401, level owner 400,
  a narrow root by `whoami`, revoke → 401), `TestMountRehost`; host test:
  the delegate is a root at the app's level; reconcile replaces it near
  expiry and after a revocation behind its back; approving a level
  change gives a delegate at the new level; a real port change (server
  restarted on another port, mounts moved, the app process follows a
  store change on the new port); smoke: a port change in the settings
  window moves a mount.

### What didn't work

- The host test first failed with `/auth/desktop/delegate: 404 page not
  found`: it runs the repository's `slop` binary, which was older than
  the routes. Rebuilt it.
- The smoke test's port change timed out waiting for the mount although
  the log said `port 18450 → 18457: moved 1 mounts`: `mount.ls` rows are
  `{mount: {host, path, store, …}, kind, url}` and I read `path` at the
  top level, in the test and in `ensurePlace` (which therefore re-set
  the mount every time). Both read `mount.path` now; the host test
  checks the mount row too.
- `golangci-lint`: two unchecked `rows.Close` and a named return in
  `RehostMounts`; the rows are read by `mountsOn` with a deferred close.
- `go test ./cmd/...`: the two macOS-only alias tests fail as before.

### What worked

- `go test ./pkg/...` all ok; `TestDesktopDelegatesAreRoots` ok;
  `golangci-lint --new-from-rev` 0 issues; desktop 21 pass; host test
  7.5 s; smoke ok with the new step:

  ```
  - changing the port to 18457 moved the mounts (/notes)
  ```

### What warrants a second pair of eyes

- The delegate routes accept any store name; the delegate only acts on
  it as far as the owner can. They refuse levels above admin.
- `mount.rehost` moves from any host, including one this server no
  longer serves (the point of it); `to` must be served.

### Code review instructions

- `pkg/doors/auth/desktop.go` (`desktopDelegate`, `desktopRevoke`),
  `pkg/registry/mounts.go` (`RehostMounts`), `pkg/commands/mounts.go`
  (`mount.rehost`), `desktop/src/main/desktop/installations.ts`,
  `host.ts` (`reconcile`), `index.ts` (`renewCLILogin`,
  `moveMountsAfterPortChange`).

## Step 13: The PR #68 review, part 3: one document per state value

Store state was one document, `desktop/state`, with a field per name.
The actor replaced a field; Slop Desktop and the app process used
`docs.update`, which merges nested objects (`rt.Merge`), so the same
`set` meant two things (finding 1). Each value is now its own document,
`desktop/state/values/<name>` with `{value}`, and every writer replaces
it (SLOP-015 16.5.4).

### Prompt Context

**User prompt (verbatim):** see Step 11.
**Commit (code):** see the commit adding this entry.

### What I did

- `pkg/actor/modules.go`: `use('desktop').state(name)` reads and
  `SetDoc`s `desktop/state/values/<name>`.
- App process: `loadState` queries the collection; the follower reacts
  to changes whose key starts with `desktop/state/values/`;
  `persistState` uses `docs.set`; following starts at the store's head
  (`log.show {limit: 1}`, read before the values) instead of a
  document's own revision, which no longer exists when there is no state
  yet.
- `host.ts` `stateGet`/`stateSet` (a page's `live.state`): `docs.get`
  and `docs.set` of the value document.
- Focus page: follows the collection; the screenshot script seeds values
  with `docs set` (batch).
- Help: `capability-desktop` (store state section, `rt.state`, the
  signals table, troubleshooting) and `actors`.
- Tests: `TestActorDesktopState` reads the value documents; host test:
  `{a: 1, b: 2}` then `{a: 3}` reads back `{a: 3}`.

### What worked

- `go test ./pkg/host -run Desktop` ok; host test ok (6.9 s); smoke ok.

### What was tricky

- Where to start following: the old code used the state document's own
  `rev`; with per-value documents and no values yet, that would have been
  0 (replaying the store's whole log once). `log.show` without `after`
  returns the newest commits, so `limit: 1` is the head.

## Step 14: The PR #68 review, part 4: dynamic menus get their own builder scope

A dynamic submenu's lambda used to add items through the enclosing
`sm`, a builder bound to the plan's one context; `runDynamic` switched
that context's phase, output list and id prefix for the run and switched
them back afterwards. Two menus filling at once (an `await` in each)
therefore wrote into each other's output (finding 4). Each run now has
its own scope (SLOP-015 16.5.5).

### Prompt Context

**User prompt (verbatim):** see Step 11.
**Commit (code):** see the commit adding this entry.

### What I did

- `builder.ts` `runDynamic`: a scope `Object.create(ctx)` per run (own
  `phase`, `dynamicOut`, `dynamicPrefix`; the plan's tables shared), a
  menu builder bound to it (`wrap(menu, scope, false)`, not cached on the
  record) passed as the lambda's second argument; the scope's phase
  becomes `runtime` when the run ends, so a kept builder stops working;
  runs of one menu are chained so they do not overlap.
- `plan_built`'s hint names `dynamic(async (rt, menu) => menu.item(…))`.
- `desktop-notes/desktop.js` Recent menu, `capability-desktop` help.
- Tests: two menus whose runs interleave keep their own items and ids;
  using `sm` inside the run fails with `plan_built` and the hint.

### What worked

- desktop-api 31 pass; runtime 38 pass; `go test ./pkg/...` ok;
  `golangci-lint --new-from-rev` 0 issues; desktop 21 pass; smoke ok.

### What warrants a second pair of eyes

- Breaking change for desktop files that call `sm.item` inside
  `dynamic`: only the example did; it fails loudly with the fix in the
  hint.
- The Go module cache symlink (`~/go/pkg/mod` → an unmounted
  `/Volumes/SSD`) is untouched; every Go command here ran with a
  scratchpad `GOMODCACHE`.
