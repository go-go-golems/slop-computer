---
Title: Investigation diary
Ticket: SLOP3-051
Status: active
Topics:
    - desktop
    - apps
    - slop
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native widget publication from installed Slop desktop programs.
LastUpdated: 2026-12-17T15:56:31.578876-05:00
WhatFor: ""
WhenToUse: ""
---

# Investigation diary

## Step 1. Identify the existing data path and the macOS boundary

I traced the Notes count to a scene adapter before deciding where to put native code. The experiment found that the engine already suppresses repeated equal scalar values. A widget can use this mechanism without a new store subscription.

### Prompt context

**User prompt (verbatim)**

> Ok, create a new docmgr ticket, Create a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet points and pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and upload to remarkable.

**Additional user prompt (verbatim)**

> then implement, btw commit at appropriate intervals and keep a detailed diary as you work
>     (using the diary format from the skill).
>
> when done, Write a detailed project report for the obsidian vault in ~/code/go-go-golems/go-go-parc as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push to th emanuel-tulip fork and open a PR to the origin when done.

**Assistant interpretation.** Design then implement native configurable widgets, document each stage and publish both repositories through their forks.

**Inferred user intent.** Let app authors reach the macOS widget gallery through Slop's own desktop API.

### What I did

- Started with clean main `1a652532`, created SLOP3-051 and switched to `task/slop3-051-widgetkit`.
- Read the Notes example, shared builder, engine, app process, scene and installation lifecycle. Compared Apple's extension contract with the Magic Apps integration.
- Ran the ticket's `scripts/01-scene.mjs` with Node 26.8.1 and type-checked imports of WidgetKit, SwiftUI and AppIntents with swiftc against SDK 15.5.

### Why

The system widget gallery requires native rendering. A BrowserWindow cannot supply an entry. An extension for each dynamically installed app would require rebuilding signed code each time.

### What worked

`node --test desktop/src/main/desktop/scene.test.ts` passed all five tests. The probe observed creation at 0, updates to 3 and 0 for inputs 3, 3, 0, then removal. Swift imports, WidgetFamily.systemSmall and WidgetCenter.shared type-checked.

### What didn't work

- `xcodebuild -version` reported `xcode-select: error: tool 'xcodebuild' requires Xcode, but active developer directory '/Library/Developer/CommandLineTools' is a command line tools instance`. `xcrun --find appintentsmetadataprocessor` reported `unable to find utility "appintentsmetadataprocessor", not a developer tool or in PATH`. Test source and data here, leave signed discovery for a full Xcode environment.
- `go run -tags sqlite_fts5 ./cmd/slop help building-an-app-playbook` reported `operation not permitted` opening the Go cache. The approved rerun printed the playbook.

### What I learned

The process reads the head revision before querying state. Reusing its state signal also reuses that ordering. The installation owns the delegate and the main process controls the approved feature list.

### What was tricky to build

The extension has an independent lifetime. Sending UI objects across IPC would make the widget dependent on an open page. A selected record must remain identifiable across restarts.

### What warrants a second pair of eyes

Review group entitlements, ownership of the single catalog, and the handling of cached content after removal.

### What should be done in the future

Implement from the guide, measure the actual path and retain a signed macOS test gate.

### Code review instructions

Run the probe from the repository root using its full ticket path. Compare `Scene.apply` and `Scene.patch` with `desktop/src/appproc/main.ts`.

### Technical details

The probe uses a tray as the existing adapter and synchronous engine delivery to isolate equality filtering from scheduling. It exercises no Swift UI.

## Step 2. Deliver the intern guide

I revised the examples to specify where the unread signal originates and separated the SDK version from the Xcode requirement. I checked the diagrams against the direction of calls in the source and reviewed code block widths for the tablet.

### Prompt context

See step 1. The requested delivery is the guide itself, with the implementation log kept in the ticket.

### Evidence and commits

- `docmgr doctor --ticket SLOP3-051 --stale-after 30` passed and five primary files are related.
- `remarquee upload bundle` returned `OK: uploaded SLOP3-051 Native macOS Widgets for Slop Desktop.pdf -> /ai/2026/12/17/SLOP3-051`.

### Noteworthy decisions or failures

The receipt confirms cloud delivery. Device synchronization and appearance were not independently observed.

### Remaining requirements and next action

Implement the feature on the ticket branch. Keep the signed gallery test separate from source and runtime tests.

## Step 3. Make a widget part of the shared plan

After the design commit `56d6dc6c` I added a widget root, optional display fields and a required title. Notes binds the metric directly to the existing unread signal. The page live layer cannot override any of the fields.

### Prompt context

See step 1. The goal is an author API usable without Swift per app.

### What I did

- Extended `DesktopFeatures`, `FEATURES`, `KINDS`, `RENDERED` and the builder. Reused `value`, `setter`, `ident` and `buildChild` with a flat node.
- Added approval text and updated the example and its expected feature lists. Added negative builder tests and a host assertion for the new consumer.
- Regenerated the parity fixture and both embedded assets. Moved generation before testing in the Make recipe.

### Why

The same functions can check literal values and signal outputs. A second component tree inside a widget would duplicate the dependency tracking and introduce unsupported layouts.

### What worked

`make desktop-api` passed 32 tests including the testing kit and Node parity. The fixture shows `state:unread` connected directly to `widget:unread`. `go test -tags sqlite_fts5 ./pkg/desktopapi -run TestPlan` was covered by the combined targeted run.

### What didn't work

- `UPDATE_GOLDEN=1 node --test test/parity.test.ts` initially reported `widget.content needs a function that builds it, not an object`. I had swapped the callback and node arguments to `buildChild`. Reordered them and reran.
- `node --test "test/*.test.ts"` under web/desktop-api reported `capabilities.desktop.features: unknown "widgets"` from the previous generated testing kit. Rebuilding before testing fixed this for subsequent grammar edits too.

### What I learned

A build step supplies an import used by the tests. A successful TypeScript check alone did not exercise the shipped JavaScript.

### What was tricky to build

The widget uses the same object for the callback and root, so the builder records direct property references. The absence of child nodes is intentional.

### What warrants a second pair of eyes

Check that the consent list mentions widget exposure even when a store already has windows.

### What should be done in the future

Install the scene adapter, test removal, then build the extension.

### Code review instructions

Compare the JSON fixture with Notes and run `make desktop-api`. Read the host assertion beside the tray assertion.

### Technical details

The declared feature is plural `widgets`. The kind is singular `widget`. Both evaluators must agree on these names.

## Step 4. Route approved summaries through the scene

Starting at `6ebd7104` I connected the new plan kind to a catalog that owns current routes and publishes only display data. A real Electron smoke run exercised an actor update through to the serialized card and back into Notes via a synthetic system URL event.

### Prompt context

See step 1. The author should be able to present an app summary and open its source page while keeping existing platform behavior intact.

### What I did

- Added the catalog, feature recheck, exact link grammar, and current installation lookup. Wired the handler before Electron ready and deferred delivery until both startup navigation and host startup finish.
- Added recording-sink tests to the real scene, plus a smoke sink in the existing test mode. The recording sink prevents the test profile from writing production data.
- Checked the bridge prerequisites with clang and Swift. The SDK accepted the SwiftUI widget, and a locally linked Node-API addon loaded from Node.

### Why

A URL can come from any application. A digest identifies a current card but grants no execution authority. Navigation uses the host's existing `ui.open` method. The map carries the route separately so the extension never handles app-supplied destinations.

### What worked

- `node --test src/main/desktop/widgets.test.ts` from desktop passed both tests. Two stores, one denied installation, a burst of scalar changes, plan-only properties, stale links and a failing sink were exercised.
- `make desktop-test && make desktop-smoke` completed successfully after the fixture correction. The smoke log included `widget snapshot followed the actor and its URL opened Notes` and `smoke: ok`. Restart retained the identifier. Removal published an empty list.
- `swiftc -application-extension -parse-as-library -typecheck` on the two extension sources targeting macOS 14 succeeded with Swift 6.1.2. Loading the addon returned a function and publishing outside an entitled bundle threw the expected App Group error.

### What didn't work

The initial `make desktop-test` reported `+ undefined` instead of the expected pending features in host.test.ts:255. The fixture tried to replace a literal ending in `"files"]`. Adding widgets after files meant it never requested dock. I changed the fixture to parse the JSON and append dock before pushing the new version.

### What I learned

The sign-in page and installed programs finish independently. Waiting for plans alone can let initial window navigation overwrite a widget click.

### What was tricky to build

The scene's callbacks are synchronous. Microtask batching reads the current map when it runs. Closing drains the empty state and fences deferred work so a replaced host cannot overwrite the next host's catalog.

### What warrants a second pair of eyes

Check the distinction between a synthesized Electron URL event and Launch Services delivering one at cold launch. The latter still requires the installed signed bundle.

### What should be done in the future

Package the native artifacts and exercise the Swift decoder with data from the TypeScript producer.

### Code review instructions

Trace `widgetKey` through `flushWidget` and `openWidget`. Compare `widgetCatalog` with the fixture in `widgets.test.ts` and the isolated sink in `desktop/test/smoke.mjs`.

### Technical details

The identifier is the lowercase SHA-256 digest of store, colon and full node ID. Equal JSON avoids redundant publication. The last success marker advances only after a successful synchronous write.

## Step 5. Compile the native components and inspect the package layout

With host integration at `e255b6a2`, I added the WidgetKit target and an in-process Node-API bridge. I could compile and link both sides on this Mac. The SDK tests cover the actual shared data representation and local atomic replacement. The signed extension and macOS discovery remain a release check.

### Prompt context

See step 1. The goal is one native extension usable by multiple installed apps, with the existing package available to people without signing prerequisites.

### What I did

- Added `desktop/widgets` with a SwiftUI view, configurable App Entity query, timeline provider, shared data model and Foundation group lookup.
- Added the Node-API C entry point and Swift publisher. Generated separate host and sandboxed extension entitlements from one group name. Kept Electron helper entitlements unchanged.
- Added a Release Xcode project, build overlay, developer test and package targets. Documented them in desktop/README.md and updated the embedded desktop help page.

### Why

The existing packaging configuration builds without Xcode. A separate widget target makes the Apple toolchain and signing requirements explicit without forcing them onto every build. Using a native module keeps the reload call inside the containing application.

### What worked

- `CLANG_MODULE_CACHE_PATH="$TMPDIR/slop-widget-cache" make desktop-widget-test` passed. The TypeScript scene exported a 191-byte UTF-8 record containing café and 東京. Swift verified the metric, link and list, read back replacement and removal from inside the reload callback, and observed no callback after an intentionally failed write.
- `lipo -archs desktop/release/widget-test/SlopWidgets.node` printed `x86_64 arm64`. A probe using `ELECTRON_RUN_AS_NODE=1` loaded the module with Electron 45.5.0 and verified that an unconfigured process could not publish. Electron also logged `task_name_for_pid: (os/kern) failure (5)` in the sandbox.
- `plutil -lint` accepted the project, extension Info.plist and generated entitlement plists. `bash -n widgets/package.sh` passed from desktop.
- An isolated unsigned layout probe used electron-builder 26.18.1, a local Electron distribution, a test group and the locally linked executable inside a temporary extension directory. `CSC_IDENTITY_AUTO_DISCOVERY=false node_modules/.bin/electron-builder --config release/widget-test/probe.json --mac dir --arm64 --publish never` inherited electron-builder.yml. I verified the executable under PlugIns, addon and slop under Resources, AtomApplication, the test group, scheme and minimum version in the resulting bundle. This used existing staged slop binaries only to check file placement.

### What didn't work

The first native test reported `lipo: unknown architecture specification flag: release/widget-test/SlopWidgets.node in specifying -verify_arch operation`. The command consumes all remaining arguments as architectures. I placed the input file before `-verify_arch` in both scripts. See step 1 for the missing full Xcode diagnostic.

### What I learned

A directly linked Swift executable can validate the Swift sources but omits the App Intents metadata extraction step. The packaging script checks for that metadata before signing. The layout probe is deliberately excluded from release artifacts.

### What was tricky to build

Both targets need the same App Group and distinct entitlements. The extension needs the sandbox, while V8 needs JIT in Electron. The overlay excludes the signed extension from re-signing by the outer packager.

### What warrants a second pair of eyes

Verify the two signed bundles on a full Xcode Mac, particularly App Intents discovery, cold navigation and whether a saved selection survives a period with no running installation.

### What should be done in the future

Run `make desktop-widgets` with a signing identity and follow the README release checklist. Verify a notarized artifact before distribution.

### Code review instructions

Start with `widgets/fixture.mjs` and `Check.swift`, then `Catalog.swift`, `Publisher.swift` and `SlopWidgets.swift`. Run the native target from the repository root. Inspect `config.py` and `package.sh` together.

### Technical details

The provider uses a single timeline entry and `.never`. The containing process requests reloads by kind after successful replacement. This leaves the refresh time under system control.

## Step 6. Check the whole repository and publish the report and pull requests

I compared the full test results against the upstream revision and opened a PR for each repository. The native feature work ends at `f409aa55`. The independent vault article is at `390e9643`. This entry records the remaining release gate and the evidence for keeping CLI migration outside this change.

### Prompt context

See step 1. The requested outcome includes reviewable commits, a detailed technical report in go-go-parc, fork pushes and upstream PRs.

### What I did

- Ran `go test -tags sqlite_fts5 ./...` twice to recover the failure details. Used `git archive 1a652532` in a temporary directory with a separate HOME for the test process to check the same two tests before any widget changes.
- Reviewed the report against the earlier desktop report, clarified the WidgetKit lifecycle and distinguished the storage limit from the SwiftUI line limit. Parsed the YAML frontmatter, checked the existing wikilink and compared the example JSON programmatically to the scene export.
- Pushed `report/slop3-051-widgetkit` to manuel-tulip/go-go-parc and `task/slop3-051-widgetkit` to manuel-tulip/slop-computer. Opened [report PR 17](https://github.com/go-go-golems/go-go-parc/pull/17) and [implementation PR 71](https://github.com/go-go-golems/slop-computer/pull/71).

### Why

A repository-wide failure deserves a baseline comparison before treating it as a regression or changing an unrelated package. The vault branch starts at its own upstream main to keep the article separate from earlier reports.

### What worked

The full run passed 34 Go packages including host, desktopapi and doc. The same two alias failures reproduced in the isolated baseline. The desktop, authoring and native checks are recorded in steps 3 through 5.

### What didn't work

- `TestAliasesAreBoundToTheirServer` reported `alias_test.go:106: the unknown-command fallback: false, unknown command "pb" for "slop"`. `TestMigrateAliases` reported `alias_test.go:191: migrated: map[], <nil>`. Both appeared on this branch and upstream.
- The vault PR connector result was ambiguous. A branch lookup found no existing PR. `gh pr create` succeeded. The Slop connector returned `fork_collab Fork collab can't be granted by someone without permission`. Repeating the request without granting maintainers write access to the fork succeeded.

### What I learned

`cmd/slop/cmds/alias_test.go` creates old aliases beneath XDG_CONFIG_HOME. `appverbs.go` reads beneath `os.UserConfigDir()`, which uses HOME/Library/Application Support on Darwin in this Go installation. The tests set different directories for the reader and writer.

### What was tricky to build

A release-level claim requires separate evidence for each boundary. The article's JSON snippet matches the tested record. The unsigned layout probe used an extension fixture and cannot prove gallery discovery. Both PRs retain that distinction.

### What warrants a second pair of eyes

The remaining task `zapp` requires signed execution. Verify credentials and entitlements locally without adding any signing material to Git.

### What should be done in the future

Run the release checklist on a signing Mac. Correct alias fixture isolation separately from the widget work.

### Code review instructions

Begin with the ticket index, follow the three code commits and use the package checks in desktop/README.md. The vault PR contains one new note.

### Technical details

The baseline command inside the extracted tree was `go test -tags sqlite_fts5 -exec "env HOME=$baseline" ./cmd/slop/cmds -run '^(TestMigrateAliases|TestAliasesAreBoundToTheirServer)$'`. It failed at the same two assertions. No CLI test or production alias files were changed.
