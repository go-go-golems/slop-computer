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
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/test/viewer.test.js
      Note: escaping and stand-in completeness
    - Path: repo://ttmp/2026/12/15/SLOP3-047--relay-self-contained-interactive-html-exports-of-tiles-and-conversations/scripts/02-export-e2e.mjs
      Note: end-to-end export test
ExternalSources: []
Summary: Chronological record of designing and implementing interactive, self-contained HTML exports in Relay (SLOP3-047).
LastUpdated: 2026-12-15T10:00:12.717897839-05:00
WhatFor: 'Following the work step by step: what was tried, what failed, what was decided'
WhenToUse: Resuming or reviewing SLOP3-047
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

## Step 2: the read-only Relay, the bundle, the tests, the deploy

This step built what the design describes, in two code commits on the PR #70
branch:
- **6269702d** adds `READONLY`, `js/viewer.js`, `exportBundle` and the new
  menu items.
- **807d75c3** moves the embedding helpers into `core.js` and adds the node
  tests.

Exports pass end to end. One script builds a chat with every kind of part in
Relay, exports it and six single tiles, then opens each file from `file://`
with every request aborted: 24/24 checks pass. The existing Relay suite still
passes 44/44. Unit tests pass 20/20. Deployed to slop.f as rev 130.

### Prompt Context

**User prompt (verbatim):** see Step 1 ("then impement, commit at appropriate
intervals and keep a detailed diary as you work …").

**Assistant interpretation:** implement phases 1 to 5 of the design on the
open PR, test it, deploy it to slop.f.

**Inferred user intent:** HTML exports that open anywhere and behave like the
tile.

**Commit (code):** 6269702d, 807d75c3 and 437dd06d (guide 7.12), on
`task/slop3-046-relay-workbench` (PR #70).

### What I did

- `ui.js`: `let READONLY = false`.
  - Under it, the empty dock, the ＋ menu, the sidebar top bar and starters,
    and the palette offer only what an export has: the library and its
    objects.
  - `newChat()` returns `null`.
  - `openTab` refuses a ref that is not in `S.objs`. It shows "That is not
    included in this export" (or "no longer in the workspace" in Relay). This
    covers design 6.5, missing objects.
- `chat.js`, under `READONLY`:
  - no composer, no Events/Starters/Clear bar, no Regenerate or Events in the
    message footer, no Retry, no step approvals, no Approve/Decline on a
    confirm;
  - choices disabled; forms drawn as done ("Not answered" if they never got
    an answer);
  - the empty state is one line;
  - the agents part skips a subagent that is not in the file.
- `views.js`: the widget tile's "Back to the chat" shows only when the chat
  is in the file.
- `images.js`: the lightbox hides Attach and Export….
  - That Export… called `exportMenuFor`, which did not exist anywhere. It was
    a latent bug in Relay, now defined in `export.js`.
- `js/viewer.js` (new):
  - stand-ins: `ST` (saves do nothing; `loadCode` reads `DATA.code`), `AG`
    (`available: false`, with the exported model names), `EXPORTING`,
    `EXPORTS`, `tabMenu`, `exportMenuFor`, and `sendUser`, `regenerate`,
    `runStarter` and `runStarterSomewhere` (each shows a toast);
  - `restoreExport()` rebuilds chats (`loaded: true`, parts given `v` and
    `_c`) and objects;
  - `viewerBoot()` opens the root tab with the sidebar closed, plus the same
    keys as `boot.js` (Ctrl+K, Ctrl+\, Esc);
  - it sets `window.__relay` for tests.
- `export.js`:
  - `VIEWER_FILES`, `viewerSources()` (fetched once, cached, retried after a
    failure);
  - `collectExport(root)`: the closure, awaiting `ST.loadMsgs` for an
    unloaded chat and recursing into subagent chats;
  - `dataUrlOf`;
  - `askExportSize` (above 25 MB: save it all, leave out images, or cancel);
  - `exportBundle`, and `viewerHtml` with the CSP from design D3, the header
    (a "read-only · <time>" pill) and the scripts in app order.
- Menus:
  - chat, doc and widget: **HTML** (interactive) and **HTML, no scripts**
    (the old snapshot, saved as `-static.html`);
  - artifact: **HTML: the app alone** and **HTML: the tile** (`-tile.html`);
  - image: **HTML** added.
- Image PNG/PDF/SVG exports now go through `dataUrlOf`.
  - Before this, they handed `/_blob/…` URLs to `dataUrlBytes`, which expects
    a `data:` URL. Exporting an image restored from the database was broken;
    only images made in the session worked.
- `core.js`: `embedJson` and `embedJs`, exported on `RelayCore`.
- `test/viewer.test.js`:
  - escaping round-trips;
  - `embedJs` keeps the meaning;
  - the stand-in completeness check (design 10.1);
  - `VIEWER_FILES` matches `index.html`'s order.
- `scripts/02-export-e2e.mjs` (this ticket): the end-to-end test.
- README; SLOP3-046 guide 7.12.

### Why

- `READONLY` is a flag the renderers read instead of a second set of
  renderers, so an export cannot drift from the tile.
  - The completeness test is what keeps `viewer.js` in step. A new call from
    `chat.js` into `agent.js` fails the test, not a user's file.
- `openTab` checks the ref in Relay too. That is a small change in behaviour
  there: a stale ref toasts instead of opening a tab that draws nothing. The
  e2e suite still passes.

### What worked

- First smoke run: a 199 KB chat export opened from disk with no errors and
  no requests. The `</script><script>window.__x=1</script>` message shows as
  text, and `__x` stays undefined.
- `scripts/02-export-e2e.mjs 18361 <out>`: 24/24.
  - Every file reports no page errors and no network.
  - Sizes: chat 251 KB; single tiles 189 KB; image 235 KB.
  - In the chat file: the same messages and part types as in Relay (24
    messages), a step card expands, ‹ shows the other version, the answered
    form shows its answer, choices are disabled, Open runs the artifact (v2)
    beside the chat, the subagent chat opens.
  - calc: a slider takes the payment from $1,610 to $5,368. chart: hover
    reads "M7 · Value 106". table: a header click reorders. doc: Markdown
    shows the source. artifact: v1 and v2 both run, and Diff shows added
    lines. image: drawn from a `data:` URL.
- The completeness test catches a gap. With `const logEv = noop;` deleted
  from `viewer.js` it fails with "viewer.js must define: logEv (declared in
  agent.js, used by chat)". Restored, it passes.
- `node --test apps/relay/test/*.test.js`: 20/20.
- `e2e-fake.mjs 18361`: 44/44.
- `SLOP_SERVER=local slop push apps/relay --store relay`: rev 130.
  `https://apps.slop.f.scapegoat.dev/relay/js/viewer.js` returns 200.

### What didn't work

- `node --check js/export.js` failed with
  `SyntaxError: Invalid regular expression: missing /`.
  - Cause: the Python heredoc that wrote `embedJson` turned ` ` and
    ` ` into the raw characters. U+2028 is a line terminator in a JS
    regex literal.
  - Fixed by writing the escapes back. `grep -c $' ' *.js` now gives 0
    for every file.
- The same edit left the SVG item's new `async () => {` body unclosed. My
  regex for the end of the line did not match `` `)) }]; ``; I fixed it by
  hand.
- `node --test apps/relay/test/` failed with
  `Cannot find module '…/apps/relay/test'` (Node 24 does not take a
  directory). Use `apps/relay/test/*.test.js`.
- The first unit run failed two tests.
  - `embedJs` compared `r.source`, which changes on purpose: `<!--` becomes
    `<\!--`, the same regex with a different source text. The test now
    compares what the regex matches.
  - The completeness check reported `runStarterSomewhere` and `block`.
    - `runStarterSomewhere` was declared on a `const a = …, b = …` line, and
      the declaration scanner takes one name per statement. `viewer.js` now
      declares one name per line.
    - `block` came from the run_js worker source, which `tools.js` carries
      as a template string. The scanner now strips strings before looking
      for declarations.
- The first e2e run gave 22/24: "a step card expands" and "‹ shows the other
  version" failed.
  - Debugging showed both work. The click bumps the part, and the redraw
    comes on the next animation frame, after the test had already read the
    attribute. The test now waits 250 ms after each click.
- After the export e2e, `e2e-fake.mjs` gave 43/44: "show_widget renders the
  stats" failed.
  - The export test had left its chat in Relay's saved workspace, and the
    check counts `.wg .stat` across every visible chat view. The calculator
    also draws `.stat`.
  - After closing those tabs, 44/44. The export e2e now closes its tabs
    before it ends.

### What I learned

- A part's redraw is asynchronous (`touch` → `requestAnimationFrame`), so
  browser tests must wait for the frame after a click, in Relay or in an
  export.
- Writing JS through Python string literals is risky for `\u` escapes. Check
  with `node --check` straight after each scripted edit.

### What was tricky to build

- The completeness test is a static scan, not a parser. It finds top-level
  declarations in the left-out files and looks for each name as an
  identifier in the shipped files, after stripping comments and strings. It
  can miss a use through `window[name]` and can over-report a name that is
  also a local variable; `localNames` removes the common cases. It is good
  enough to fail on a real gap, as the `logEv` check shows.
- `collectExport` must await `ST.loadMsgs` for chats restored but not yet
  opened. Otherwise exporting a subagent chat nobody has looked at since the
  reload would export it empty.

### What warrants a second pair of eyes

- The `openTab` guard in Relay. `tabFor` with a ref not in `S.objs` used to
  open an empty tab; now it toasts and returns `null`. Callers that use the
  return value: `viewerBoot` handles `null`; the others in Relay ignore it.
- The CSP allows `https:` scripts in artifacts (D3). A file someone else made
  can therefore run remote code inside its sandboxed artifact frames, the
  same as in Relay. It still cannot send data back (`connect-src 'none'`),
  though it can load an image from a URL.

### What should be done in the future

- `askExportSize` (more than 25 MB) has not been exercised end to end; only
  its code path has been read. A test would need a lower limit, or a 25 MB
  image.
- An export of a chat that ran on another user's server still names that
  server's models in the footer. That is harmless; leave it.

### Code review instructions

- Start with `apps/relay/js/viewer.js`, then `exportBundle` in
  `apps/relay/js/export.js`. Then `grep -n READONLY apps/relay/js/*.js`.
- Unit: `node --test apps/relay/test/*.test.js`.
- End to end, on a fake server (SLOP3-046 `scripts/02-serve.sh fake`, then
  `03-setup-app.sh`):
  `RELAY_HELPERS=<SLOP3-046>/scripts/04-browser.mjs PW_DIR=… node scripts/02-export-e2e.mjs 18361 <out>`.
  It writes `<out>/*.html` and a screenshot of each.

### Technical details

- File layout: CSP meta, `<style>` (the page's CSS rules), header markup,
  `#sb`, `#dock` and `#toasts`, then
  `<script type="application/json" id="relay-data">`, core, the `STARTERS`
  line, then ui, chat, views, images and viewer.
- Data: `{v, app, exportedAt, title, root: {view, ref}, chats: [chatBody + id + msgs: [msgBody]], objs: [id + objBody (+ src for images)], code: {"<aid>.<n>": code}, models}`.
