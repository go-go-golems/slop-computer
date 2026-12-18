# Changelog

## 2026-12-18

- Initial workspace created

## 2026-12-18

Design and implementation guide (intern level): page format, slop.docs, pages in app.verbs, help word, app.docs/MCP, checks, Tap migration; uploaded to reMarkable /ai/2026/12/18/SLOP3-054; diary step 1; tasks

## 2026-12-18

Built on task/slop3-054-app-help (PR #74): pkg/apphelp + slop.docs (17b3d68a); app.verbs pages, app.docs, help word, --help links, cache format 2, folder/pinned, push check, MCP (df4a0a25, 8007d9f4); Pinboard docs (2db9014d); host tests (b957b75c); slop help pages (c56b2d33); footer code spans + lint (6a31b56b). E2E on 18394: 41 checks (scripts/03-e2e.sh, 03-e2e.out). Guide updated as built and uploaded again as a new document.

### Related Files

- /home/manuel/code/wesen/slop-worktrees/slop3-054/pkg/apphelp/apphelp.go — Page parser, Load, Check, Search
- /home/manuel/code/wesen/slop-worktrees/slop3-054/pkg/appverbs/help.go — The help word and --help links

## 2026-12-18

Decisions on the open questions (made by the SLOP3-052 session, the user delegated them): keep the manifest key slop.docs; a help page that fails to parse refuses the push, with no --no-check flag. Tap moves its help onto app help pages after PR #74 merges.
