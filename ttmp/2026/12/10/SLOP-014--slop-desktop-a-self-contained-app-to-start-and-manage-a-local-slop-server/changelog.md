# Changelog

## 2026-12-10

- Initial workspace created

## 2026-12-10

Researched slop serve, hosts, sign-in, device login and CLI credentials; probed *.localhost resolution (Electron reaches all hosts; WKWebView, Go and Node do not on macOS 15.8.3); wrote the intern design guide and revised it after a review pass

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/ttmp/2026/12/10/SLOP-014--slop-desktop-a-self-contained-app-to-start-and-manage-a-local-slop-server/design-doc/01-slop-desktop-analysis-design-and-implementation-guide.md — the design guide
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/ttmp/2026/12/10/SLOP-014--slop-desktop-a-self-contained-app-to-start-and-manage-a-local-slop-server/scripts/02-wkwebview-localhost-probe.swift — evidence for choosing Electron

## 2026-12-10

Delivered the design guide to reMarkable (/ai/2026/12/10/SLOP-014); wrote the go-go-parc deep-dive report and opened go-go-golems/go-go-parc#13 from the manuel-tulip fork

## 2026-12-10

Phase 1 (b574c57d): CLI dials *.localhost on loopback; TestAuthLoginLocal now passes on macOS. Phase 2 (d1999d2f): desktop mode, /auth/desktop/{handoff,callback,approve}, slop auth desktop, help page desktop-app

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/cmd/slop/cmds/auth_desktop.go — slop auth desktop
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/pkg/doors/auth/desktop.go — desktop sign-in routes

## 2026-12-11

Phases 3-4 (be610c1c, cb786b09): desktop/ Electron app with supervisor, signed-in window, tray, settings/first run, backups, CLI install, updater; 11 unit tests and a Playwright smoke test against the real app

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/src/main/index.ts — Electron main process
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/src/main/supervisor.ts — server supervision
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/test/smoke.mjs — end-to-end smoke test

## 2026-12-11

Phase 5 (9ec2d5e5): electron-builder packaging per architecture, make desktop targets, smoke test of the packaged app (bundled slop, eval). Design guide section 13 records deviations and what is not done (signing, x64/Linux/Windows)

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/electron-builder.yml — packaging

## 2026-12-11

Docs brought up to the build: troubleshooting, CLI configuration and reference, quickstart, overview, macOS config paths, local-systemd, README, AGENT(S).md, new desktop/README.md; guide corrected in place and re-uploaded (as built); vault report chapter 10 and PR #13 rebased onto origin/main

### Related Files

- /Users/manuel.odendahl/code/go-go-golems/slop-computer/desktop/README.md — developer README
- /Users/manuel.odendahl/code/go-go-golems/slop-computer/pkg/doc/topics/90-troubleshooting.md — local servers and Slop Desktop
