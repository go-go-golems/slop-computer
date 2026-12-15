---
Title: Diary
Ticket: SLOP3-047
Status: active
Topics:
    - apps
    - frontend
    - sandbox
    - security
    - publishing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological record of designing and implementing interactive, self-contained HTML exports in Relay (SLOP3-047)."
LastUpdated: 2026-12-15T10:00:12.717897839-05:00
WhatFor: "Following the work step by step: what was tried, what failed, what was decided"
WhenToUse: "Resuming or reviewing SLOP3-047"
---

# Diary

## Goal

A record of SLOP3-047: making Relay's HTML exports of tiles and whole
conversations self-contained and interactive. Each step covers what was done,
what failed, and why things are the way they are.

Code is on PR #70 (`task/slop3-046-relay-workbench`) while Relay is unmerged.
This ticket's documents go to `main`.

## Step 1: ticket, probe and design

This step created the ticket, checked the two facts the design depends on with
a probe, and wrote the design doc. The probe showed two things:
- Relay's page can read its own script files: about 152 KB of renderer code
  plus 33 KB of CSS.
- An artifact's `srcdoc` frame inherits the export file's CSP.

The design is a read-only Relay in one file: Relay's own renderers, a small
`viewer.js` standing in for the server-facing files, and the exported objects
as embedded JSON.

### Prompt Context

**User prompt (verbatim):** "Can we allow the HTML export of tiles to contain
the necessary javascript (either generated or the framework provided) so that
they are self-contained? same for exporting a full conversation, it should look
like the tile.

Create a new docmgr ticket and design doc."

While the design was being written, two more messages arrived:
- "then impement, commit at appropriate intervals and keep a detailed diary as
  you work (using the diary format from the skill)"
- "address the code review issues found on the PR as well"

The review fixes went to SLOP3-046 (its diary, Step 9; commit 32fa9da1).

**Assistant interpretation:** design interactive HTML exports that carry their
own JS and look like the tile, then build them.

**Inferred user intent:** an export someone else can open and use like the
tile, without Relay or a network.

### What I did

- Read `apps/relay/js/export.js`. HTML exports are `snapshot()` → `freeze()`
  (buttons removed, inputs disabled, selects turned into text) → `htmlDoc()`.
  A chat export is a column under an `<h1>`, not the tile.
- Counted, per renderer file, the references to the app's server-facing parts
  (`ST`, `AG`, `sendUser`, …).
- Computed the names declared in the files an export leaves out (`export`,
  `store`, `agent`, `tools`, `boot`) and used by the files it keeps (`core`,
  `ui`, `chat`, `views`, `images`). The real ones:
  - `ST`, `AG`, `logEv`, `sendUser`, `regenerate`, `stopChat`, `runStarter`
    and `runStarterSomewhere`;
  - `EXPORTING`, `EXPORTS` and `tabMenu`.
  `models`, `RC`, `Run` and `block` were false positives: local variables and
  words in strings.
- Wrote `scripts/01-probe.mjs` and ran it on a local `--llm fake` server and a
  file:// page.
- Created ticket SLOP3-047. The next free number: 044 and 045 appear in old
  commits.
- Wrote the design doc (`design-doc/01-…`): today's exports, the bundle, its
  closure rules, the stand-ins, the read-only switches, the menu, security,
  tests, a plan and decisions D1 to D5.

### Why

- Shipping Relay's own renderers (D1), fetched from the running app (D2),
  keeps one copy of the rendering code. An export then looks like the tile by
  construction.

### What worked

- Probe 1: `fetch(script.src)` from the app frame returns every file (200).
  Sizes: core 42,229; ui 31,230; chat 31,837; views 24,750; images 21,832.
  CSS 32,776.
- Probe 2, an artifact in a sandboxed `srcdoc` frame inside a file:// page:
  - inline scripts run under every policy tried;
  - `fetch` fails (opaque origin) even without a CSP;
  - a CDN script loads unless the CSP leaves `https:` out of `script-src`.

### What didn't work

- The probe first imported SLOP3-046's browser helpers by a relative path, and
  failed: `ERR_MODULE_NOT_FOUND …/slop3-047-docs/ttmp/2026/12/14/SLOP3-046…`.
  SLOP3-046's ticket is on PR #70's branch, not on `main`. The helper path now
  comes from `$RELAY_HELPERS`.
- The first Write of the design doc was refused, because the tool needs a Read
  first. Re-issued after reading the template.

### What I learned

- The system prompt asks for inline artifacts ("no external files unless the
  person asks"), so CDN libraries are the exception. They still decide the
  CSP: with `https:` allowed, CDN artifacts work online.

### What should be done in the future

- Implement phases 1 to 5 of the design (section 11).

### Code review instructions

- Design: `design-doc/01-self-contained-interactive-html-exports-a-read-only-relay-in-one-file.md`.
- Probe: `RELAY_HELPERS=<SLOP3-046>/scripts/04-browser.mjs PW_DIR=… node scripts/01-probe.mjs 18361 <out>`.
