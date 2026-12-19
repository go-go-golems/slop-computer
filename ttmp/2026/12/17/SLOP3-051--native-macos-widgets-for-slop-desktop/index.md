---
Title: Native macOS widgets for Slop Desktop
Ticket: SLOP3-051
Status: active
Topics:
    - desktop
    - apps
    - slop
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://desktop/src/main/desktop/widgets.ts
      Note: Approved display records and navigation
    - Path: repo://desktop/widgets/SlopWidgets.swift
      Note: Configurable SwiftUI widget and timeline
    - Path: repo://desktop/widgets/package.sh
      Note: Signed widget build
ExternalSources: []
Summary: Native widget publication from installed Slop desktop programs.
LastUpdated: 2026-12-17T15:56:19.323331-05:00
WhatFor: ""
WhenToUse: ""
---

# Native macOS widgets for Slop Desktop

Add one configurable WidgetKit extension to Slop Desktop. Each installed app can publish a compact view of its state. Desktop Notes supplies the first example.

- [Intern guide and implementation decisions](design-doc/01-from-slop-signals-to-widgetkit-an-intern-implementation-guide.md)
- [Investigation diary and validation evidence](reference/01-investigation-diary.md)
- [Tasks and release verification](tasks.md)
- [Change history](changelog.md)

Start with the guide, then reproduce the scene experiment with `node ttmp/2026/12/17/SLOP3-051*/scripts/01-scene.mjs` from the repository root. The signed gallery check is a separate release gate.

## Implementation map

- `6ebd7104` adds widget plans and the Desktop Notes example.
- `e255b6a2` adds the catalog, URL handling and desktop integration tests.
- `f409aa55` adds the Swift extension, native bridge and packaging. Run `make desktop-widget-test` from the repository root on macOS. The signed target is `make desktop-widgets`.
- [Obsidian project report, PR 17](https://github.com/go-go-golems/go-go-parc/pull/17) follows the count through the implementation.

The signed gallery test is still open. The ordinary package and the unsigned layout probe do not provide a working gallery installation. See [desktop/README.md](../../../../../desktop/README.md) for the release checklist.

[Implementation PR 71](https://github.com/go-go-golems/slop-computer/pull/71) includes the ticket and code. The full Go run reproduced two CLI alias test failures on the original main revision. See diary step 6 for details.
