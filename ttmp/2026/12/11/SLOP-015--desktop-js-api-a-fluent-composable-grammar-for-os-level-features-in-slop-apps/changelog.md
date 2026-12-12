# Changelog

## 2026-12-11

- Initial workspace created

## 2026-12-11

Researched capabilities (manifest, grant, runtime use), the shell's ask path, app verbs, log.wait and delegate limits; wrote and reviewed the intern design guide for the desktop capability

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/ttmp/2026/12/11/SLOP-015--desktop-js-api-a-fluent-composable-grammar-for-os-level-features-in-slop-apps/design-doc/01-desktop-js-api-analysis-design-and-implementation-guide.md — the design guide

## 2026-12-11

Uploaded the guide to reMarkable: /ai/2026/12/11/SLOP-015

## 2026-12-11

Phases 1-4: builder library (web/desktop-api), capabilities.desktop + app.desktop + slop desktop plan + use('desktop'), installations and app processes, scene with live overrides, Electron adapters; smoke test runs desktop-notes in the real app

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/src/appproc/main.ts — the app process
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/src/main/desktop/host.ts — the desktop host
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/pkg/desktopapi/desktopapi.go — goja evaluation for slop desktop plan

## 2026-12-11

Phases 5-7: page capability and shell bridge with leases, file routing and dialogs, agent tools, undo by owner, testing kit (slop desktop kit), delegate renewal, capability-desktop help page; fixed delegate id parsing and stale process exits

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/src/main/desktop/bridge.ts — the live bridge
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/pkg/doc/topics/32-capability-desktop.md — the help page
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/web/runtime/src/desktop.ts — claude.use('desktop')
