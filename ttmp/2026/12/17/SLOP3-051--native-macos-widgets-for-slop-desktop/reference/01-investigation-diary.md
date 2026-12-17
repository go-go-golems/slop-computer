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
