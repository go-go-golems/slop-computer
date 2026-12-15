---
Title: 'Self-contained interactive HTML exports: a read-only Relay in one file'
Ticket: SLOP3-047
Status: active
Topics:
    - apps
    - frontend
    - sandbox
    - security
    - publishing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/chat.js
      Note: 'chat tile and parts: read-only checks'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/export.js
      Note: today's exports; gets exportBundle
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/viewer.js
      Note: 'new: stand-ins and boot for exported files'
    - Path: repo://ttmp/2026/12/15/SLOP3-047--relay-self-contained-interactive-html-exports-of-tiles-and-conversations/scripts/01-probe.mjs
      Note: feasibility probe (own sources, CSP and srcdoc)
ExternalSources: []
Summary: An HTML export of a Relay tile or a whole conversation becomes one file that carries Relay's own renderers, the exported data and the artifacts' code, opens anywhere without a network, and looks and behaves like the tile, read-only.
LastUpdated: 2026-12-15T10:00:12.325533856-05:00
WhatFor: Designing and implementing interactive HTML exports in apps/relay
WhenToUse: Before changing apps/relay/js/export.js or adding the viewer
---

# Self-contained interactive HTML exports: a read-only Relay in one file

> **Where the code is.** Relay (`apps/relay/`) is on PR #70
> (`task/slop3-046-relay-workbench`) until it merges. File references below
> are to that branch. The ticket that built Relay is SLOP3-046. Its intern
> guide explains the parts used here: the dock, parts, widgets, artifacts and
> storage.

## 1. What is asked

The user asked:

> Can we allow the HTML export of tiles to contain the necessary javascript
> (either generated or the framework provided) so that they are
> self-contained? same for exporting a full conversation, it should look like
> the tile.

Today an HTML export is a **static snapshot**. Relay renders the tile off
screen, freezes it (buttons removed, inputs disabled, selects replaced by
text), and saves the frozen HTML with the page's CSS. Several things are lost:
- A calculator's sliders no longer move.
- A chart no longer shows values on hover.
- A table no longer sorts.
- A conversation's tool steps and reasoning can't be expanded.
- An artifact inside a conversation is only a card, not the running app.
- A conversation is laid out as a document (a heading, then a column of
  messages), not as the chat tile.

The goal: an HTML export is **one file** that carries the JavaScript it
needs, opens in any browser from disk without a network, and shows the
exported tile as it looks and works in Relay, read-only. That JavaScript is:
- Relay's own renderers (the "framework");
- the code the model wrote (artifacts).

## 2. How exports work today

`apps/relay/js/export.js` builds every export. For HTML:

```
EXPORTS[view](tab) → menu items → job(…) → saveFile(name, data)
                                     │
   chat:     chatSnapshot(c)   ─┐    │
   widget:   widgetSnapshot(w) ─┼─ snapshot(build) ─ render off screen at -30000px
   doc:      docSnapshot(d)    ─┘                    wait two frames, decode images
                                                     freeze(host): strip buttons, disable inputs
                                                     → host.innerHTML
   htmlDoc(title, body) = <style>pageCss()</style> + <main class="xw"><h1>…</h1>{body}</main>
```

| tile | HTML export today | what is lost |
|---|---|---|
| chat | `chatSnapshot`, a column of frozen messages under an `<h1>` | the tile's look; expanding steps and reasoning; widgets' interaction; artifacts (a card only); versions ‹ › |
| widget | `widgetSnapshot`, the frozen widget | sliders, segment controls, chart hover, table sorting |
| doc | `docSnapshot`, the rendered doc | the Read / Markdown switch (minor) |
| artifact | the app's own HTML (`ST.loadCode`) | nothing for the app; earlier versions, the diff and the code view |
| image | (PNG, PDF, SVG only) | — |

The other formats (Markdown, PDF, SVG, PNG, JSON) are fine as they are and
are out of scope.

## 3. The idea: ship Relay, read-only, with the data

Relay's renderers are already plain functions from data to DOM:
- `WIDGETS[kind](el, w)` draws a widget;
- `PARTS[t](c, m, p)` draws one part of a message;
- `VIEWS[view](tab)` draws a tile;
- `renderDock()` lays the tiles out.

An interactive export can therefore be **Relay itself, minus everything that
talks to the server**, plus a copy of the exported objects:

```
 Relay in the browser (today)                  the exported file
┌──────────────────────────────────┐          ┌──────────────────────────────────┐
│ core.js  ui.js  chat.js          │  copied  │ <style> page CSS                 │
│ views.js images.js               ├─────────►│ <script> core ui chat views      │
│                                  │  as text │          images + viewer.js      │
│ export.js store.js agent.js      │          │ <script type=application/json>   │
│ tools.js boot.js                 │   not    │   {root, objs, code, models}     │
│ _slop/claude.js (runtime)        │  copied  │                                  │
│ db · agent · assets (server)     │          │ artifacts: srcdoc iframes,       │
└──────────────────────────────────┘          │   sandbox="allow-scripts …"      │
                                              │ images: data: URLs               │
                                              └──────────────────────────────────┘
```

`viewer.js` is a new file of about 150 lines. It replaces `boot.js`,
`store.js`, `agent.js`, `tools.js` and `export.js` in the export:
- it defines the few names the renderers use from those files, as read-only
  stand-ins (section 6.2);
- it fills `S.objs` from the embedded JSON;
- it lays out one tile with the exported tab;
- it sets `READONLY = true`, which hides the controls that would change
  anything.

A conversation export is then the chat tile: the same bar, messages, step
cards, reasoning, widgets and version switch. The composer is gone, and
clicking an artifact's **Open** opens it beside the chat, running.

## 4. Evidence: what a probe showed

`scripts/01-probe.mjs` (this ticket) checked the two things this design
depends on. It ran against a local `--llm fake` server and a file:// page.

**1. The page can read its own source files.** `fetch(script.src)` from
Relay's frame returns every script (200, sandbox origin
`s…sbx.localhost`). Sizes:

| file | bytes | in the export |
|---|---:|---|
| `js/core.js` | 42,229 | yes (renderers use `RelayCore`) |
| `js/ui.js` | 31,230 | yes (dock, tabs, menus, palette, `h`, `esc`) |
| `js/chat.js` | 31,837 | yes (markdown, parts, the chat tile) |
| `js/views.js` | 24,750 | yes (widgets, artifact, doc, library views) |
| `js/images.js` | 21,832 | yes (image view, thumbnails) |
| `js/export.js` | 26,840 | no |
| `js/store.js`, `agent.js`, `tools.js`, `boot.js` | 53,161 | no |
| `_slop/claude.js` (slop runtime) | 121,799 | no |
| page CSS (`pageCss()`) | 32,776 | yes |

The fixed cost is about **152 KB of JS + 33 KB of CSS**, before data. Images
dominate everything else.

**2. A `srcdoc` artifact frame inherits the export's CSP.** In a file:// page
with an `<iframe sandbox="allow-scripts allow-forms" srcdoc="…">`:

| export CSP | viewer script | artifact inline script | artifact `fetch()` | artifact CDN `<script src>` |
|---|---|---|---|---|
| none | runs | runs | fails (opaque origin) | loads |
| `script-src 'unsafe-inline'`, `connect-src` none | runs | runs | blocked | **blocked** |
| `script-src 'unsafe-inline' https:` | runs | runs | blocked | loads |

Artifacts are written inline by default: the system prompt says "inline CSS
and JS, no external files unless the person asks". When the person did ask,
the artifact loads a library from a CDN, and the export's policy decides
whether that still works offline or online (decision D3).

## 5. The exported file

```html
<!DOCTYPE html>
<html lang="en" data-relay-export="1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="…D3…">
<title>{title} · Relay export</title>
<style>{pageCss()}{export-only rules}</style>
</head>
<body>
<header id="hd">Relay · {title} · exported {date} · read-only</header>
<aside id="sb"></aside><main id="dock"></main><div id="toasts"></div>
<script type="application/json" id="relay-data">{escaped JSON, section 6.1}</script>
<script>{core.js}</script>
<script>const STARTERS = RelayCore.STARTERS;</script>
<script>{ui.js}</script> <script>{chat.js}</script> <script>{views.js}</script>
<script>{images.js}</script> <script>{viewer.js}</script>
</body>
</html>
```

- The scripts stay **separate `<script>` elements, in the app's order**, so
  they behave exactly as in Relay: classic scripts share one global scope, and
  each file's top-level names are visible to the next. Each source is embedded
  after replacing `</script` with `<\/script`.
- The header has the same markup as `index.html`'s, so the dock's layout CSS
  still applies. Its buttons are reduced to Layout and Search; a read-only
  note replaces the model status.

### 5.1 Embedding JSON safely

Model output is untrusted. A message can contain `</script><script>…`. The
JSON goes in `<script type="application/json">`, which the browser does not
execute, and is escaped so it can't close that element:

```js
const embed = v => JSON.stringify(v)
  .replace(/</g, '\\u003c')          // no "</script>", no "<!--"
  .replace(/ /g, '\\u2028').replace(/ /g, '\\u2029');
// read back: JSON.parse(document.getElementById('relay-data').textContent)
```

All text from the data is rendered by the same code as in Relay: `h()` with
text nodes, the markdown renderer's escaping, and `esc()`. That path is
already safe for model output in the app, and the export changes nothing in
it.

## 6. Building the bundle

```js
// export.js
async function exportBundle(root) {                  // root: {view, ref}
  const objs = await collect(root);                  // 6.1: the closure of what the tile shows
  const code = await artifactCode(objs);             // every version of every artifact
  await inlineImages(objs);                          // /_blob/<id> → data: URL
  const js = await viewerSources();                  // 6.3
  const data = { v: 1, app: 'relay', exportedAt: Date.now(), root, objs, code,
                 models: (AG.limits?.models || []).map(({ provider, id, name }) => ({ provider, id, name })) };
  return viewerHtml({ title: titleOf(root), css: pageCss(), js, data });
}
```

### 6.1 What goes in: the closure of the root

The export carries exactly what the root tile can show, and nothing else from
the workspace:

| root | objects included |
|---|---|
| chat | the chat; every message, every version (branch); each part's object (widget `wid`, artifact `aid`, doc `did`, image `ids`); images attached to user messages; subagent chats (`agents` part `ids`), recursively, with their messages |
| widget | the widget |
| doc | the doc |
| artifact | the artifact and every version's code |
| image | the image |

- **Messages may not be loaded yet.** Chats load their messages lazily
  (`c.loaded`, `ST.loadMsgs`). `collect` awaits `ST.loadMsgs` for every chat
  it includes.
- **Objects are serialized with the store's body functions**
  (`ST.chatBody`, `ST.msgBody`, `ST.objBody`). Those already drop runtime
  fields: `run`, `queue`, `_resolve`, live DOM references and `raw` streamed
  arguments. So the export holds what the database holds, and nothing that
  exists only in a running page.
- **Artifact code** lives in separate documents (`code/<aid>.<n>`).
  `artifactCode` calls `ST.loadCode(a, i)` for every version and stores the
  results in `code["<aid>.<n>"]`. The viewer's `ST.loadCode` reads from there.
- **Images:** restored images have `src: '/_blob/<asset>'`, which only the
  server can answer. `inlineImages` fetches each one and replaces `src` with a
  `data:` URL. Images created in this page already hold a `data:` URL.

### 6.2 What the viewer stands in for

Computed from the sources rather than guessed: these are names declared in the
left-out files and used by the included ones.

| name | declared in | used by | in the viewer |
|---|---|---|---|
| `ST` | store.js | chat, views, images | `loadCode(a, i)` reads `data.code`; `loadMsgs` resolves at once; every `save*` and `remove` does nothing |
| `AG` | agent.js | chat | `{available: false, reason: 'This is an exported copy', limits: {models: data.models}, runs: new Map(), sessions: new Map()}` |
| `sendUser`, `regenerate`, `stopChat`, `runStarter`, `runStarterSomewhere` | agent.js | ui, chat, views | do nothing (their controls are hidden; see 6.4) |
| `logEv` | agent.js | chat | does nothing |
| `EXPORTING` | export.js | chat | `false` |
| `EXPORTS`, `tabMenu` | export.js | ui | `{}`, and a tab menu with Close and Split only |

(`models`, `RC`, `Run` and `block` also match a naive scan, but only as local
variables or words inside strings.) A unit test keeps this list honest (10.1).

### 6.3 Where the JS comes from

`viewerSources()` fetches the included files at export time:

```js
const VIEWER_FILES = ['js/core.js', 'js/ui.js', 'js/chat.js', 'js/views.js', 'js/images.js', 'js/viewer.js'];
let sources = null;
const viewerSources = () => sources ||= Promise.all(VIEWER_FILES.map(f =>
  fetch(f, { cache: 'force-cache' }).then(r => r.ok ? r.text() : Promise.reject(new Error(f + ': HTTP ' + r.status)))));
```

- `viewer.js` is an app file like the others. Relay never runs it itself, it
  only ships it.
- Fetching the running version's own files means an export always matches the
  Relay that made it. There is no second copy to keep in step and no build
  step.

### 6.4 Read-only: one flag, few places

`viewer.js` sets `READONLY = true` (the app defines `READONLY = false` in
`ui.js`). The renderers check it in these places:

| where | in the app | in an export |
|---|---|---|
| `VIEWS.chat` (chat.js ~88) | bar: Events, Starters, Clear; the composer | bar: title and count; no composer |
| `renderMsg` footer (chat.js ~180) | ‹ › versions, Copy, Regenerate, Events | ‹ › versions, Copy |
| `PARTS.choices` (chat.js ~301) | buttons send a message | buttons shown, disabled ("this is an exported copy") |
| `PARTS.form`, `PARTS.confirm` | answered or waiting | as answered; never waiting (a waiting one exports as "not answered") |
| `PARTS.tool` approvals | Run this step / Decline when `ask` | never shown |
| `PARTS.fail` | Retry | no Retry |
| `emptyState` | starters | "This chat was empty" |
| image view (images.js ~250) | Export… | hidden |
| drag-out to a new tile | yes | yes (layout is local and changes nothing) |

Everything that only changes the view still works:
- expanding steps and reasoning;
- version ‹ ›;
- a widget's sliders and segments;
- chart hover and table sorting;
- a doc's Read / Markdown switch;
- an artifact's versions, Code, Diff and Reload;
- tabs, splits and the palette.

Widget state changes (a moved slider) call `ST.saveObjSoon` and so are kept
only until the page closes.

## 7. "It should look like the tile"

The export lays out a dock with **one tile holding the root tab**, the same
way Relay shows a tile:

| root | the export shows |
|---|---|
| chat | the chat tile, without the composer. Artifacts, docs and widgets open beside it when clicked (their objects are in the bundle). Subagent chats open the same way. |
| widget | the widget tile (`VIEWS.widget`): title bar, the widget at tile size, live |
| doc | the doc tile with Read / Markdown |
| artifact | the artifact tile: the app running in its sandboxed frame, with v1…vN, Code and Diff |
| image | the image tile |

- The sidebar starts closed. ≡ opens it and lists the exported objects, as in
  Relay.
- Width and theme follow the reader's window and `prefers-color-scheme`, as
  the app does.
- A link to an object that is not in the bundle opens nothing and shows a
  toast: "not included in this export".

## 8. The export menu

| tile | HTML items |
|---|---|
| chat | **HTML**: interactive, the chat tile (new default) · *HTML, no scripts*: today's static snapshot |
| widget | **HTML**: interactive, the widget tile · *HTML, no scripts* |
| doc | **HTML**: interactive · *HTML, no scripts* |
| artifact | **HTML: the app alone** (today's: the artifact's own document) · **HTML: the tile, every version** (new) |
| image | **HTML** (new): the image tile |

The static snapshot stays because some destinations strip or refuse scripts,
such as mail clients and some document stores.

## 9. Security and privacy

- **No server access in the file.** The slop runtime (`_slop/claude.js`) is
  not included and nothing calls `claude.use`. The viewer can't reach the
  database, the model or the person's session, even if opened next to Relay.
- **Model-written code stays sandboxed.** Artifacts run in `<iframe
  sandbox="allow-scripts allow-forms">` with `srcdoc`, an opaque origin, as in
  the app (`ART_SANDBOX`, views.js). They can't read the viewer's DOM or its
  data.
- **The CSP** (decision D3) limits what the viewer and the artifact frames can
  load. With `connect-src 'none'` nothing in the file can send data anywhere
  with `fetch`, XHR or WebSockets.
- **What is shared is visible to the sharer.** An export contains the whole
  closure of section 6.1: every version of every message, reasoning text, tool
  inputs and outputs, attached images, and subagent transcripts. The menu item
  says so ("everything in this chat, including reasoning and tool steps"). An
  option to leave out reasoning is listed under open questions.
- **Size.** The bundle builder totals the data before saving. Over 25 MB it
  asks before saving and offers to leave out images.

## 10. Testing

### 10.1 Unit (node, `test/core.test.js` or a new `test/viewer.test.js`)

- `embed()` round-trips through `JSON.parse`, and its output never contains
  `</script` or `<!--`, including for `"</script><script>alert(1)</script>"`.
- **The stand-ins are complete.** Parse the included files and the left-out
  files the same way as section 6.2 does, and fail if an included file uses a
  name declared only in a left-out file that `viewer.js` does not define.

### 10.2 Browser (extend SLOP3-046's `scripts/05-relay-e2e/e2e-fake.mjs`)

For each root (chat with widgets, an artifact, a doc, subagents and images;
a chart widget; a calc widget; a doc; an artifact with two versions; an
image):

1. Build the bundle in Relay and write it to a file.
2. Open it as `file://…` in a fresh context where every request except
   `file:`, `data:`, `blob:` and `about:` is aborted and counted.
3. Check:
   - no page errors;
   - no network requests;
   - `document.title`.
4. Per root:
   - **chat:** the same number of `.msg`, and the same part types in order,
     as the tile in Relay. A tool card and a reasoning block expand. ‹ ›
     switches versions. An artifact card's Open shows the running artifact
     beside the chat. No composer.
   - **calc:** moving a slider changes the payment.
   - **chart:** hovering changes the tip text.
   - **table:** clicking a header reorders the rows.
   - **doc:** the Markdown switch shows source.
   - **artifact:** v1 and v2 both run; Diff shows changes.
   - **escaping:** a chat whose text contains `</script><script>window.__x=1</script>`
     renders that text, and `window.__x` is undefined.
5. Screenshot the tile in Relay and the export at the same size, for review.

### 10.3 By hand

Export a real conversation on slop.f (artifact, doc, widgets, images). Open it
from disk in Firefox and Chrome, then from a phone.

## 11. Implementation plan

1. **`READONLY` and the viewer.**
   - Add `READONLY = false` to `ui.js`.
   - Add the section 6.4 checks.
   - Write `js/viewer.js`: the stand-ins (6.2) and the boot: read the data,
     fill `S.objs`, one tile with the root tab, header, `renderDock()`.
   - Test by hand with a bundle written by a node script from a saved
     workspace.
2. **The bundle.**
   - In `export.js`: `collect`, `artifactCode`, `inlineImages`,
     `viewerSources`, `embed` and `viewerHtml`.
   - Change the menu items (section 8), keeping the static snapshot as
     "HTML, no scripts".
3. **Size, toasts, missing objects.**
   - The 25 MB check, with an option to leave out images.
   - "not included in this export" for links to missing objects.
4. **Tests.** 10.1 and 10.2, plus screenshots.
5. **Docs.** The app README's export section, SLOP3-046's guide section 7.12,
   and this ticket's diary.

Each step is a commit on PR #70 (or its successor, if #70 has merged).

## 12. Decisions

- **D1. Ship Relay's own renderers rather than a separate "viewer build".**
  - Why: one copy of the rendering code, so exports always look like the app,
    and there is no build step (Relay is classic scripts).
  - Cost: about 185 KB per export.
- **D2. Fetch the sources at export time** rather than embedding them in
  Relay as strings.
  - Why: no duplication, and the export matches the running version.
  - Cost: the export needs the app's files to be reachable, which is always
    true while Relay runs.
- **D3. CSP** (recommended):

  ```
  default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:;
  img-src data: blob: https:; font-src data: https:; media-src data: blob:;
  frame-src about: data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'
  ```

  - Artifacts that load a library from a CDN keep working when online, as they
    do in Relay. Nothing in the file can send data with `fetch`, XHR or
    WebSockets.
  - The stricter alternative drops `https:` from `script-src` and
    `style-src`. Then exports are fully offline, and CDN-based artifacts break
    (the probe: "cdn blocked").
- **D4. Keep the static snapshot** as "HTML, no scripts", for destinations
  that strip scripts.
- **D5. Read-only, not editable.**
  - The export never talks to a model and never saves.
  - Widget state changes live until the page closes.
  - Importing an export back into Relay is a possible follow-up. The data uses
    the database's document shapes, which makes that straightforward later.

## 13. Open questions

- Should a chat export offer to leave out reasoning text and tool inputs and
  outputs (a "clean" export)?
- Should the Events (raw stream) of a chat be included? They are not saved
  today: they exist only for runs seen in the current page.
- CDN-loaded artifact libraries could be inlined at export time, so the file
  works offline under the strict CSP. That needs network access from Relay's
  page to the CDN, and is larger. Is it worth it?

## 14. Files

| file | role |
|---|---|
| `apps/relay/js/export.js` | today's exports; gets `exportBundle` and the new menu items |
| `apps/relay/js/viewer.js` | new: stand-ins and boot for exported files |
| `apps/relay/js/ui.js` | `READONLY`; dock, tabs, `store` (already safe without `localStorage`) |
| `apps/relay/js/chat.js` | `VIEWS.chat`, `renderMsg`, `PARTS`: read-only checks |
| `apps/relay/js/views.js` | widgets, the artifact view (`ART_SANDBOX`, `ST.loadCode`), doc view |
| `apps/relay/js/images.js` | image view: hide Export… when read-only |
| `apps/relay/js/store.js` | `chatBody`, `msgBody`, `objBody`: the serialization the bundle reuses |
| `ttmp/2026/12/15/SLOP3-047…/scripts/01-probe.mjs` | the feasibility probe of section 4 |
