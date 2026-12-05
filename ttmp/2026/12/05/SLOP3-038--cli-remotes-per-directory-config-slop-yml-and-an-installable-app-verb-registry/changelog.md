# Changelog

## 2026-12-05

- Initial workspace created

## 2026-12-05

Intern guide (design doc 01): remotes, .slop.yml/.slop.local.yml discovery to the git root on glazed's config plan, server-bound alias registry (follow, pinned, folder); reviewed once; uploaded to reMarkable

## 2026-12-05

Decisions: file names .slop.yml/.slop.local.yml accepted; aliases added only on request (slop alias add, or slop on --add-aliases; plain slop on prints the command). Guide revised, v2 uploaded

## 2026-12-05

Implemented in five commits on task/slop3-038-cli-remotes, PR #64: pkg/cliconfig and slop config; remotes and resolution; server-bound aliases added on request; pinned and folder aliases; docs. Full suite passes. Guide section 11: as implemented

## 2026-12-05

Review on PR #64 addressed (970e1eb1: digest-named pinned copies, project-only remote names kept out of the user file); remote ls expiry dates (2e032fd3); the phase 5 help check had migrated the user's real aliases (recorded in diary step 10)

## 2026-12-05

Migration runs only before alias-using commands (44491080); branch build installed as the user's slop; pb rebound to the yolo remote

## 2026-12-05

PR #64 CI: flaky TestPoolMemoryBomb (Go 1.26 GC faulting under RLIMIT_DATA) classified as the memory limit, 03df827e
