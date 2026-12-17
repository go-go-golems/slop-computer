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
RelatedFiles: []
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
