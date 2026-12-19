---
Title: From Slop signals to WidgetKit - an intern implementation guide
Ticket: SLOP3-051
Status: active
Topics:
    - desktop
    - apps
    - slop
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/examples/desktop-notes/desktop.js
      Note: Running example
    - Path: repo://desktop/electron-builder.yml
      Note: Mac packaging
    - Path: repo://desktop/src/appproc/main.ts
      Note: State follower
    - Path: repo://desktop/src/main/desktop/scene.ts
      Note: Lifecycle and adapter dispatch
    - Path: repo://web/desktop-api/src/builder.ts
      Note: Desktop plan authoring
ExternalSources: []
Summary: Native widget publication from installed Slop desktop programs.
LastUpdated: 2026-12-17T15:56:25.433276-05:00
WhatFor: ""
WhenToUse: ""
---

# From Slop signals to WidgetKit

## 1. Start with the result

Add a note on one computer. An installed copy of Desktop Notes on the Mac shows one unread note in its menu bar. We want the owner to be able to choose **Slop** in Edit Widgets, select that Notes installation and see the same count on the desktop or in Notification Center. Clicking the count should open Notes. A second copy of the widget can show a different store. Neither copy needs a browser window left open.

A Slop app is a collection of files. A **store** holds a version of those files and the app's data. An **installation** is the owner's decision to run that store's desktop program on this Mac. A **widget** has two identities here. The program declares a named summary, such as `unread`. The person using macOS places an instance of a native widget and chooses a summary for it. Many instances may select the same summary. Removing an instance has no effect on the notes.

This guide starts from revision `1a652532`. Chapters 2 and 3 explain the existing implementation. The subsequent chapters specify the work in SLOP3-051. Treat pseudocode as an explanation of responsibilities. The ticket diary records which checks actually ran.

### Supported inputs and deliberate limits

The first version targets installed desktop programs on a signed, widget-enabled macOS 14 or newer build. macOS 14 supplies the desktop placement and App Intent configuration APIs we use. Support the small and medium system families. A program offers a title and optional heading, number or text metric, short list of strings, and a labelled route in its own app. The person picks a summary using the system configuration UI. Showing compact data and opening a page cover the Notes use case. A user who needs continuous typing, animations or a live DOM can already use `d.window`.

[Apple's WidgetKit overview](https://developer.apple.com/documentation/widgetkit/) explains who renders the view and schedules updates. Electron exposes a window and tray API. Its [widget request](https://github.com/electron/electron/issues/35751) was closed. [Magic Apps](https://docs.macmagic.app/shared/widgets/) describes an Electron integration using a signed extension, shared files and a native reload call. Use that division of responsibility. A web page in a borderless window would be simpler but would never appear in the system picker.

## 2. Find the count before writing any UI

Open `apps/examples/desktop-notes`. The manifest, `app.json`, names the page, server program and desktop program. The server program is called an **actor**. It owns actions such as `add` and `markAllRead`. Read `recount` in `actor.js` first. It queries unread notes, then stores just their count.

```js
const desktop = use('desktop');
desktop.state('unread').set(n);
```

Here `set(3)` writes a document with body `{"value":3}` at `desktop/state/values/unread`. The write does not address a particular Mac. A Mac reads it with a **delegate**, a credential restricted to its store and access level. The file `desktop/src/main/desktop/installations.ts` contains the code that obtains, checks and revokes this credential. Keep it on the Slop side of the design.

On the Mac, `desktop.js` runs in a separate Node utility process. It builds a **plan**, a description of objects and how their properties obtain values. `d.state('unread', 0)` returns a **signal**, a reference to a value that may change. A normal JavaScript conditional at build time would run once. A signal's `map` function runs again when the input changes.

```js
const unread = d.state('unread', 0);
d.tray('notes').icon('icons/tray.png')
  .badge(unread.map(n => n > 0 ? n : null));
```

The tray hides the badge when the count is zero. A widget can instead display zero. Both uses depend on the same signal. Keeping the presentation rules separate prevents a tray-specific null from becoming a missing widget count.

```text
actor.recount()                  server
    |
    v
desktop/state/values/unread      store document
    |
    | log.wait then docs.query
    v
state:unread                     utility process
    |             |
    v             v
tray badge      widget metric    plan properties
    |             |
    +------v------+
      Scene.patch                Electron main
```

### Read the startup and update code in this order

1. In `desktop/src/appproc/main.ts`, `begin` imports the entry and calls `plan`. It reads the store head revision **before** loading initial state. A write between those reads is still visible to the subsequent follower.
2. `Engine.start` computes initial properties. The process sends the intermediate representation (IR), which contains the plan nodes, together with their evaluated values. The host can render them without running the actor or interpreting signal functions.
3. `follow` waits for commits after the revision. When a relevant document changes, `loadState` reads values and calls `Engine.setBase`. The engine emits changed properties, called patches. A failed query can yield the initial default, so a displayed zero alone cannot prove a successful server read.
4. `desktop/src/main/desktop/host.ts` checks that each message belongs to the current process before applying it. A superseded process cannot legitimately restore its old plan.
5. `scene.ts` owns the current nodes and any live overrides. A root node with a registered **adapter** gets a handle from `create`. The scene passes that handle to `update` and `destroy`. Returning nothing from create loses those later callbacks.

### A small reproducible experiment

Run the ticket's `scripts/01-scene.mjs` with Node from the repository root, passing the repository-relative path to the script. It attaches a recording adapter to a real tray plan and uses synchronous engine patches. On Node 26.8.1 an initial 0 followed by 3, 3, 0 produced one creation, two updates and one destruction. The second 3 generated no update. This measures scalar equality in the engine. It says nothing about macOS scheduling. Reuse the scene instead of polling the store a second time.

## 3. Understand permission and version checks

The installed desktop file runs as a program with the user's permissions. A delegate limits server calls. It does not sandbox arbitrary Node code. Review the approval dialog in `desktop/src/main/desktop/electron.ts` and the update check in `Installations.update`. Additional features and changed access levels require approval. The owner should see that enabling widgets can show information on an unlocked desktop and in the system picker.

Give this capability its own feature, `widgets`. Reusing `windows` would silently add data publication to existing approvals. The adapter should consult the installation's approved features, even though the builder also checks the manifest. The app selects display data. The host supplies the store identity. Never export the delegate, installation directory, launch secret, document collection or a page's full state.

## 4. Add the author API

Extend the existing desktop feature list in the manifest. Keep the other features used by Notes. In the same default export that builds its tray, use the original `unread` signal declared in chapter 2.

```js
d.widget('unread')
  .title('Desktop Notes')
  .families('small', 'medium')
  .content(w => {
    w.heading('Unread notes');
    w.metric(unread);
    w.link('Open Notes', '/');
  });
```

A dashboard may add `w.list(rows)` where `rows` is a signal containing strings. These methods set named fields in a fixed layout. They do not append arbitrary UI components. The Swift view owns typography, line limits and spacing. Keep the count legible in small and give the list more room in medium. The entire card has one destination.

- `d.widget(id)` creates a root using the builder's existing local ID rules. `widget:unread` is unique within the installation.
- `title(text)` names the summary in the picker. `families(...names)` selects supported layouts and defaults to both. The extension registers both sizes once. Show guidance if a selected summary does not fit the chosen family.
- `content(fn)` runs synchronously at plan construction. `heading(text)`, `metric(numberOrText)` and `list(strings)` bind properties. Pass signals directly. A runtime callback is unnecessary for each refresh.
- `link(label, route)` uses the current app's slash-prefixed route. Without an explicit link, open the root. The renderer receives an opaque selection ID. Keep the route in the main process.

### Files to edit together

The Go manifest parser in `pkg/rt/manifest.go` checks `DesktopFeatures`. The TypeScript library under `web/desktop-api/src` checks `FEATURES` and `KINDS` in `kinds.ts`, then creates nodes in `builder.ts`. Add the root method, property types, required title and the rendered kind. Use existing setters, validation and synchronous callback checks. Mark publication fields plan-only for live overrides. A signal can still update its own property. This prevents a transient page override from becoming a persistent widget summary.

The Go CLI also runs the library through goja. `pkg/desktopapi/desktopapi.go` embeds a generated bundle. Rebuild with `make desktop-api` and include both stamped assets. The parity test compares the Node plan with `pkg/desktopapi/testdata/desktop-notes.ir.json` and Go checks the same fixture. Inspect the changed node and signal references before accepting a regenerated fixture. Updating TypeScript alone produces an inconsistent author experience.

## 5. Publish a catalog of summaries

A **catalog** is a single JSON document listing the summaries available to this Mac. The extension needs to enumerate choices and read the selected data. A single file supplies both operations without a directory scan or a separate index that might refer to a missing file.

```text
installation A     installation B
   widget:unread      widget:unread
         |                 |
         +--------+--------+
                  v
        scene widget adapter
                  |
        approved display fields
                  |
           Electron main
                  |
          native Node addon
                  |
      App Group / catalog.json
                  |
        WidgetKit extension
           /            \
     picker query    timeline entry
```

An **App Group** gives the containing app and its extension a shared directory. Resolve it through Foundation's `containerURL(forSecurityApplicationGroupIdentifier:)` in native code. Never infer a path from the user's home directory. Use the same signing team and group entitlement in both executables. [Apple's macOS App Group guidance](https://developer.apple.com/documentation/xcode/accessing-app-group-containers) explains the team-prefixed identifier used for this design.

### Identity and replacement

A stable key derived from the store and full node ID distinguishes two stores that both publish `widget:unread`. Titles can change. Array indices change when a different app is removed. Neither is a suitable key. A digest is convenient in a URL. It provides identity, not authorization.

```text
on create or update:
    read effective fields from env.props(id)
    check installation approval and field types
    replace the record for (store, id)
    schedule publication

on destroy:
    remove that record and its route
    schedule publication

on publication:
    serialize just current display records
    replace the catalog atomically
    request a reload for the Slop widget kind
```

Keep one writer in Electron main. Coalesce changes from the same turn, since a single action may change the heading and count. A writer that snapshots the map before queuing work risks restoring a removed installation. Read the current map at flush time. Replace the whole file so a concurrent reader sees a complete document. On startup reconcile even an empty set with disk. On orderly shutdown flush removal, since the host stops its installations. An abrupt kill may leave old data. A reload request does not erase views already cached by macOS.

Reduce fields before crossing into Swift. Stringify a finite numeric metric explicitly so the decoder needs only one display type. Bound text to the visible card and omit excess rows. A link should carry only the key. An application-supplied URL must never select another store, supply a shell command or call an actor.

## 6. Render and navigate

Create one SwiftUI widget extension under `desktop`. The app bundle must contain `Contents/PlugIns/SlopWidgets.appex`. Adding a new Notes store changes the catalog, not the signed binary. Apple documents the target in [Creating a widget extension](https://developer.apple.com/documentation/widgetkit/creating-a-widget-extension).

- An `AppEntity` represents a selectable summary. An `EntityQuery` enumerates suggestions from the current catalog and looks up saved IDs. Include the store in the display name to disambiguate copies.
- A `WidgetConfigurationIntent` holds the choice for one placed instance. See [Making a configurable widget](https://developer.apple.com/documentation/widgetkit/making-a-configurable-widget). Never fall back to a different store after deletion.
- An `AppIntentTimelineProvider` supplies placeholder, preview and timeline entries. Use fictitious sample content for a generic preview. For a real entry, look up the selected ID again. Its title or count may have changed since configuration.
- A SwiftUI view renders the entry using the environment's widget family. Mark personal content privacy sensitive. Supply a neutral message for missing choices, unreadable data and removed stores.
- After replacing data, call [reloadTimelines(ofKind:)](https://developer.apple.com/documentation/widgetkit/widgetcenter/reloadtimelines%28ofkind%3A%29/) in the containing app through a native addon. The argument identifies the registered widget kind, not the Notes store. [WidgetKit schedules actual refreshes](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date/). Never promise per-keystroke updates.

### Opening the correct page

```text
click -> widgetURL -> macOS open-url
                         |
              ready? ----+---- no -> retain key
                |                        |
               yes                startAll finishes
                |                        |
                +----------+-------------+
                           v
               current catalog lookup
                           |
               installations.url(store)
                     + '#' + route
                           |
                      openInSlop
```

Register the scheme in the macOS bundle and attach [Electron's open-url listener](https://www.electronjs.org/docs/latest/api/app/) before ready. Follow the existing `open-file` startup logic in `desktop/src/main/index.ts`. Validate the complete URL shape. Other programs can invoke it. A valid key only opens the currently approved app page through the host's own route construction. Test a click during cold start, another while running and a stale click after uninstall.

## 7. Build and verify in layers

Use the repository root for these commands. The initial Swift SDK probe succeeded with Command Line Tools and the macOS 15.5 SDK. The App Intents metadata processor was unavailable. A type check alone cannot demonstrate discovery by macOS.

```sh
make desktop-api
go test -tags sqlite_fts5 ./pkg/desktopapi ./pkg/host
make desktop-test
make desktop-smoke
```

1. Check the plan. Exercise missing permission, invalid metric, invalid family, a valid signal and the real Notes golden fixture. Check the Go manifest and goja result as well as the Node tests.
2. Inject a recording writer into the scene. Assert the initial zero survives, the update changes the selected metric, equal local IDs from two stores stay distinct and removal leaves the other store intact. Test failed writes without disabling the tray.
3. Decode an actual exported record in Swift. Verify the selector, removal fallback and small and medium layouts. Link the native addon and type-check the extension against a macOS SDK.
4. Build the extension with full Xcode so App Intents metadata is extracted. Give it a bundle identifier beneath `dev.go-go-golems.slop-desktop`. Match the containing app's versions and architectures. Sign the sandboxed extension with its own entitlements. Preserve its signature while packaging with `desktop/electron-builder.yml`. Sign the outer app last. Keep ordinary development and non-Mac builds usable without Apple credentials.
5. Inspect the final app with `codesign --verify --deep --strict` and inspect both entitlement sets. Install the signed build, launch once, approve Notes, then choose Slop in Edit Widgets. Place two sizes, select different stores and create a note in one. Verify the tray first, then observe the widget separately. Click both and repeat after quitting. Remove an installation and check the saved selection no longer opens the store.

If the gallery is empty, inspect the embedded extension, its metadata and signing before debugging the actor. If the picker is empty, compare the two group entitlements and check publication. If the picker works and the count lags, compare the actor document, engine patch, catalog and provider entry in that order. This separates a data error from a scheduled refresh.

## Later

- Arbitrary HTML belongs in a separate window experience because WidgetKit renders a constrained SwiftUI view.
- Mutating actions need a distinct authorization design for App Intents. Opening an existing page covers the current actions.
- Additional families and layout components need examples whose content cannot fit the two layouts.
- Multiple simultaneous desktop profiles sharing one App Group need explicit ownership. Use the default production profile for publication.
