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
