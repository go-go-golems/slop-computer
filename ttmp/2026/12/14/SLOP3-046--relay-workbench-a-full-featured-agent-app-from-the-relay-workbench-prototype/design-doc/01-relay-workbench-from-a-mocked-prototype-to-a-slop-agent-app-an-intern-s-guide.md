---
Title: 'Relay workbench: from a mocked prototype to a slop agent app, an intern''s guide'
Ticket: SLOP3-046
Status: active
Topics:
    - apps
    - agent
    - llm
    - page-runtime
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/pinboard/js/agent.js
      Note: 'Reference agent panel: session cache, fresh seeding, Ask/Read-only modes'
    - Path: repo://pkg/doc/topics/31-capability-agent.md
      Note: Session rules, limits, errors, fake engine
    - Path: repo://ttmp/2026/12/14/SLOP3-046--relay-workbench-a-full-featured-agent-app-from-the-relay-workbench-prototype/sources/relay-workbench-proto/src/d-runtime.js
      Note: The fake runtime whose a-API is the UI contract the real agent must fill
    - Path: repo://web/runtime/src/agent.ts
      Note: 'The agent capability runtime: open, send, on, imageResult, Tool.mode'
    - Path: repo://web/runtime/src/chatapp/timeline.ts
      Note: Event names and payload shapes the RunReducer consumes
ExternalSources: []
Summary: 'How the relay-workbench prototype (a chat workbench driven by a scripted fake model) becomes apps/relay, a slop app whose model is a real agent session: the prototype, the slop platform pieces it needs, the architecture, the page tools, persistence, testing and deployment.'
LastUpdated: 2026-12-14T21:00:00-05:00
WhatFor: Onboarding an engineer who will build or maintain apps/relay; the reference for its tool catalog, session keys and data layout.
WhenToUse: Before changing apps/relay, before adding a tool to it, or when building another agent workbench on slop.
---

# Relay workbench: from a mocked prototype to a slop agent app

## 1. What this document is for

**Relay** is a chat workbench: a window where a person talks to a model and the
model answers with more than text. It shows its reasoning as it thinks, runs
steps (tools) whose input and output you can inspect, draws small interactive
widgets inline (a chart, a mortgage calculator), builds whole HTML apps
("artifacts") with versions you can diff, writes long documents section by
section, asks you to fill in a form or approve a step, works on images, and
can hand parts of a task to several helper agents at once. Every one of those
objects can be dragged out of the conversation into a tiled dock, so a chat,
the app it is building, a document and the raw event log sit side by side.

We received this as a **prototype** (`~/Downloads/relay-workbench.zip`,
imported into this ticket under `sources/relay-workbench-proto/`). The
prototype is complete as an interface but has no model behind it: every answer
is a pre-written script that a fake runtime "streams" with timers. The task of
ticket SLOP3-046 is to turn it into a real **slop app**, `apps/relay`, in which
the answers come from a real model through slop's `agent` capability, the
model's tools really run, the work is saved per person, and the app is
deployed on the local slop server (`slop.f.scapegoat.dev`).

This guide is written for an engineer who knows JavaScript and HTTP but has not
worked on slop or on this prototype. It explains, in order:

1. what the prototype is and how it is put together (section 2);
2. the parts of slop the app depends on, and the one constraint each imposes
   (section 3);
3. what changes, as a mapping from each mocked behaviour to its real
   replacement (section 4);
4. the architecture of `apps/relay` and each of its mechanisms: sessions, the
   run loop, the tool catalog, approvals, artifacts, documents, images,
   subagents, persistence and export (sections 5 to 7);
5. the decisions and their alternatives (section 8), the phased implementation
   plan (section 9), testing (section 10), deployment (section 11), and the
   risks and open questions (section 12).

Section 13 lists the files to read. Where this document states how slop
behaves, it cites the help page or source file the claim comes from; where it
states how Relay *will* behave, that is the proposal.

### Screens to look at first

The prototype's screenshots are in `sources/relay-workbench-proto/shots/`. Look
at three of them before reading further:

- `09-bench.png`: the whole workbench. A sidebar of chats on the left; a dock
  split into tiles; a chat tile with an inline mortgage calculator; a document
  ("Offline mode spec") in its own tile; a Library tile; an Events tile
  streaming raw events (`content_block_start`, `content_block_delta`, …).
- `07-agents.png`: an artifact being edited in a chat (a tool step,
  `eval const art = await env.artifacts.get('Mortgage calculator')`, then an
  artifact card "Mortgage calculator · app · v2"), and a dashboard artifact
  previewed in its own tile.
- `05b-diff.png`: the artifact tile in Diff mode, showing v1 → v2 line changes.

Everything in those screens must still work when the model is real.

## 2. The prototype

### 2.1 How it is built

The prototype is one self-contained HTML file produced by concatenation
(`build.sh` cats `src/head.html`, then the JavaScript files inside one
`(() => {'use strict'; … })()` wrapper, into `index.html`). There is no
framework: DOM elements are built with a tiny `h(tag, attrs, ...children)`
helper, and views redraw themselves when a bus tells them an object changed.

| File | Lines | What it contains |
| --- | --- | --- |
| `src/head.html` | 383 | the CSS (light and dark themes) and the static shell: header, sidebar, dock |
| `src/a-core.js` | 500 | utilities (`h`, `esc`, `fmtMs`), the state object `S`, the event bus (`on`, `emit`, `touch`, `bump`), chat creation, the tab and tile tree, drag and drop, menus, the sidebar, the command palette, layout presets |
| `src/b-chat.js` | 403 | a small Markdown renderer with code highlighting, the transcript view, the renderers for every message part, the composer, send, stop, regenerate |
| `src/c-views.js` | 355 | the widgets (`chart`, `stats`, `calc`, `table`, `pricing`, `meter`), the artifact renderers, and the artifact, doc, library, events (inspector) and scenarios views |
| `src/c2-images.js` | 284 | image objects, pixel analysis (palette, brightness, ratio), canvas edits (crop, grayscale, posterize, invert, resize), procedurally drawn sample images, thumbnails, quick look, the image tile, uploads |
| `src/g-export.js` | 310 | exports (Markdown, HTML, PDF via jsPDF, SVG, PNG), off-screen snapshots, the tab menu, saving through the `downloads` capability with a copy dialog fallback |
| `src/d-runtime.js` | 276 | **the fake model runtime**: `runAgent(chat, scenario)` and `makeApi(...)`, plus keyword routing of free text to a scenario |
| `src/e-scen.js` | 706 | sample data, artifact source strings, the 30-odd scenario scripts, and `boot()` |

Two of these files are the mock: `d-runtime.js` and `e-scen.js`. The other
six are the workbench itself, and most of their code carries over.

### 2.2 The state model

All state lives in one object `S` (`a-core.js`):

```js
const S = {
  objs: new Map(),   // every object by id: chats, artifacts, docs, widgets, images
  tabs: new Map(),   // tab key -> {key, view, ref}: a view ('chat', 'doc', …) of an object
  tree: null,        // the dock layout: nested splits whose leaves are tiles of tabs
  focus: null,       // the focused tile
  live: new Set(),   // tool parts currently running (drives the header's "running" count)
  speed: 1,          // mock playback speed (½×, 1×, 2×, 4×, Max)
  …
}
```

The **objects** in `S.objs` are the nouns of the workbench. Each has an `id`
with a one-letter prefix and a `type`:

| Type | Shape (abridged) | Created by |
| --- | --- | --- |
| `chat` | `{title, msgs[], events[], queue[], attach[], run, parent, model, mode, thinking}` | New chat, or a subagent |
| `artifact` | `{kind, label, title, versions: [{code, building, note, props}], state}` | `a.artifact(...)` |
| `doc` | `{title, rev, sections: [{id, h, intent, body, state}], writing}` | `a.doc(...)` |
| `widget` | `{kind, title, props, state, location: 'inline' \| 'tile'}` | `a.widget(...)` |
| `image` | `{src (data URL), w, h, bytes, title, desc, source}` | upload, sample, or a tool |

A **message** in `chat.msgs` is `{id, role: 'user' | 'agent', branches:
[[part, …], …], bi, status, model, ms, tokens, inTok}`. `branches` holds one
list of parts per regeneration and `bi` is the branch shown (the "‹ 2/2 ›"
control in the screenshots). A **part** is one block of an answer, tagged by
`t`:

| `t` | Fields | Rendered as |
| --- | --- | --- |
| `text` | `md`, `live` | Markdown, with a caret while `live` |
| `think` | `text`, `t0`, `t1`, `done` | a collapsible "Thought for 1.2 s" block |
| `tool` | `name`, `input`, `lang`, `state`, `output`, `ms`, `images`, `writes` | a step card: input code, a state badge, output; Run/Decline buttons in state `ask` |
| `widget` | `wid` | the widget, inline, with "drag out" and "tile" handles |
| `artifact` | `aid` | an artifact card with version and line count, and Open |
| `doc` | `did` | a doc card that opens the doc tile |
| `form` | `title`, `fields`, `values`, `state` | an inline form; the run waits until Submit |
| `confirm` | `title`, `items`, `state` | Approve / Decline; the run waits |
| `choices` | `options` | follow-up buttons that send a message |
| `images` | `ids`, `caption` | thumbnails |
| `agents` | `ids` | the subagent chats with their live status |
| `note`, `receipt`, `fail`, `cites` | text fields | small annotations, an error box with Retry, footnote sources |

The view code never mutates the DOM directly from the runtime. The runtime
changes a part and calls `bump(part)`, which marks the chat dirty; on the next
animation frame `flush()` emits `obj:<id>` and the chat view re-renders the
parts whose version `v` changed. Keep this in mind: **the real runtime will
produce the same part objects and call the same `bump`**, and the renderers do
not need to know that the model became real.

### 2.3 The fake runtime is the UI contract

`d-runtime.js` exports `runAgent(chat, scenario, options)`. It creates the
agent message, builds an API object `a` with `makeApi`, and calls
`scenario.run(a)`. A scenario is a script against `a`:

```js
// e-scen.js, the "Inline widgets" scenario, abridged
async run(a) {
  await a.think('The person wants to see widgets inline…')
  await a.say('Here is revenue against cost by month:')
  await a.widget('chart', { rows, x: 'month', ys: ['revenue', 'cost'] }, 'Revenue and cost by month')
  await a.say('And a calculator whose sliders recompute as you move them:')
  await a.widget('calc', {}, 'Mortgage calculator')
}
```

Each `a.*` call does three things: it appends or updates a part (so the
transcript shows it), it sleeps to imitate streaming, and it logs events in the
shape of Anthropic's streaming API (`message_start`, `content_block_start`,
`content_block_delta`, `tool_result`, `message_delta`, `message_stop`) into
`chat.events`, which the Events tile shows. The complete `a` API is: `think`,
`say`, `tool`, `tools`, `widget`, `artifact`, `doc`, `docWrite`, `showDoc`,
`showImages`, `form`, `confirm`, `choices`, `cites`, `note`, `receipt`,
`fail`, `agents`, `wait`, `pick`, `event`.

This list is the most useful thing in the prototype for us: it is an exact
inventory of what a model answer can contain in this UI. Section 4 maps each
entry to its real counterpart.

Three more mock-only mechanisms exist and will be removed:

- **Keyword routing** (`route()` in `d-runtime.js`): free text is matched
  against regular expressions (`/chart|widget|calculator/` → the widgets
  scenario) to pick a script. A real model reads the text itself.
- **Speed control** (`S.speed`, the ½× … Max buttons): playback speed of fake
  streaming. A real stream has its own speed.
- **Scenarios** as runnable scripts (`SCENARIOS` in `e-scen.js`, the
  Scenarios tile, `/slash` commands). They become *starter prompts*: real
  messages the person can send with one click (section 7.10).

### 2.4 What the prototype already does well and keeps

The dock (tabs, tiles, drag and drop, split, layout presets), the command
palette, the Markdown renderer, the part renderers, the six widgets, the
artifact tile with Preview / Code / Diff, the doc tile with Read / Markdown,
the Library, the Events inspector, image thumbnails and quick look, canvas
image edits, and all exports. These are about 2,300 of the 3,200 lines, and
they carry over with small changes.

## 3. The slop pieces Relay stands on

This section teaches the parts of slop that Relay touches. Each subsection
ends with the constraint that shapes the design.

### 3.1 An app, a store, a mount

A **slop app** is a folder: a page (`index.html` and its scripts), a manifest
`app.json` that declares the **capabilities** the page may use, and
optionally a server-side actor (`actor.js`). The app's code is pushed into a
**store** (`slop push apps/relay --store relay`); a store is a versioned file
tree plus a document database. A **mount** gives a store an address on one of
the server's **hosts** (`slop mount set apps.slop.f.scapegoat.dev /relay
relay`). Source: `slop help building-an-app-playbook`, `slop help
deploying-apps` (`pkg/doc/topics/12-building-an-app-playbook.md`,
`pkg/doc/tutorials/02-deploying-apps.md`).

A server has hosts with roles. The local server's config
(`~/.config/slop-f/slop.yaml`) declares:

```yaml
hosts:
  main: slop.f.scapegoat.dev            # sign-in, back office, API
  live: [apps.slop.f.scapegoat.dev]     # apps in the shell: sessions, capabilities
  static: [site.slop.f.scapegoat.dev]   # published files only, no sessions
  sandbox: sbx.slop.f.scapegoat.dev     # each store's pages run on s<hex>.sbx…
llm: pi
pi:
  models:
    quick:   lunaroute/glm-5.3-flash:low
    default: lunaroute/deepseek-4.1-flash:medium
    complex: openai-codex/gpt-6-astra:high
```

**Constraint.** An app that declares a capability can only be mounted on a
**live** host; the server refuses a static mount
(`invalid_argument: … runs a live app (capabilities or an actor): mount it on
a live host`, `02-deploying-apps.md`, "Live or static host"). The request
named `site.slop.f.scapegoat.dev`, which is this server's static host. Relay
therefore deploys to the live host of the same server,
`https://apps.slop.f.scapegoat.dev/relay` (decision D1).

### 3.2 The page runtime and the frame

When a person opens a mount, the live host serves the **shell**, a small
top-level page that handles sign-in. The shell opens a **view** (one open
page, of one store, for one person) and frames the app's page on the store's
own **sandbox origin** (`s<20 hex>.sbx.slop.f.scapegoat.dev`). slop inserts
`/_slop/claude.js` into every HTML page of the app, so `window.claude` exists
before the page's scripts run. A page asks for a capability with
`await claude.use(name)`, which resolves to an API object or to `null` when
the capability is not declared or not granted to this viewer
(`pkg/doc/topics/20-page-runtime.md`).

**Constraints.**

- Every capability may be `null`. The page must render something useful
  without it ("the model is not available here"), not crash.
- The sandbox page has no restrictive `script-src` policy (the sandbox door
  sets only `frame-ancestors`, `pkg/doors/pages/sandbox.go`), so nested
  `srcdoc` iframes and Web Workers built from Blobs work. That is what lets
  Relay render model-written HTML and run model-written code (sections 7.4
  and 7.6).
- The view's secret lives in the runtime's memory and is sent as a bearer
  token; it is not a cookie. A nested iframe with an opaque origin cannot use
  it (section 7.4).

### 3.3 The `agent` capability: conversations the server keeps

This is the capability that replaces the fake runtime. Read `slop help
capability-agent` (`pkg/doc/topics/31-capability-agent.md`) in full; the
runtime that implements it is `web/runtime/src/agent.ts`.

An **agent session** is a conversation held on the server: its history, its
system prompt, its model settings and its tool loop. The page opens a session
by a **key** it chooses, sends one message at a time, and the server adds the
message to the history, runs model rounds, asks the page to run a tool when the
model calls one, and streams the answer back. The page never resends the
history.

```js
const agent = await claude.use('agent');                 // null: not declared or not allowed
const lim = await agent.limits();                       // {available, allowed, remaining, models, modelTiers}
const s = await agent.open('relay:p1:c42:default:std:b0', {
  title: 'Q3 planning', system: SYSTEM, modelTier: 'default',
  maxRounds: 30, toolTimeout: 30 * 60_000,
  tools: [{ name: 'show_widget', description: '…', inputSchema: {…},
            execute: async (input, { signal, callId }) => '…result for the model…' }],
});
s.fresh;                                                 // true: this open created it
const off = s.on(ev => console.log(ev.name, ev.payload)); // every event of the session
const r = await s.send('Chart revenue by month', {
  context: '[workspace]\n…',                             // extra text, after the message
  images: [blob],                                        // up to four
  onText: ({ text }) => …,                               // the answer so far
  signal: abortController.signal,                        // Stop
});
r.text; r.truncated;
```

The rules that shape every agent page (from the help page, "The rules that
shape every agent page"):

1. **Settings are fixed at `open`.** Tier (`quick`, `default`, `complex`),
   model, effort (`low`, `medium`, `high`) and the system prompt belong to the
   session for its life. Opening the same key with other settings returns the
   old session unchanged. So the settings go *into the key*: a new tier is a
   new key and a new conversation.
2. **`fresh` means the server has no history.** When the page has an earlier
   conversation for that chat (under another tier, or from a regenerated
   branch), it sends it once in the first message's `context`.
3. **Tools are registered at `open`**, with their `execute` functions, for the
   life of the session object (the runtime re-registers them before each
   message). `execute` must route each call to the message that is running
   now, not capture one message's state.
4. **Each open session object holds one long-lived event stream.** Keep one
   session object per conversation on screen and `close()` the others.
5. **One message runs at a time per session**; a second `send` rejects
   `run_active`.

`context` is appended to the message and **kept in the conversation**
(`agent.ts`: "Appended after the message and kept in the conversation: send
what changed"), at most 65,536 bytes. Everything sent as context is paid for
again on every later round, so Relay sends a compact workspace summary, not
the whole workspace (section 7.3).

**The event stream.** `session.on(fn)` calls `fn({name, payload, ordinal})`
for every event of the session. The events come from pinocchio's chatapp
protocol; their reducer is `web/runtime/src/chatapp/timeline.ts`, which is the
best documentation of their payloads:

| Event | Payload fields used by Relay | Meaning |
| --- | --- | --- |
| `ChatUserMessageAccepted` | `messageId`, `content` | the server accepted the message |
| `ChatRunStarted` | `messageId`, `model`, `startedAtMs` | a run (one answer) started; `messageId` is the run id |
| `ChatReasoningSegmentStarted` / `ChatReasoningPatch` / `ChatReasoningSegmentFinished` | `messageId` (segment id), `text`, `mode`, `final` | the model's reasoning, streamed |
| `ChatTextSegmentStarted` / `ChatTextPatch` / `ChatTextSegmentFinished` | `messageId` (`<run>:text:<n>`), `text`, `mode` | the answer's text, one segment per stretch between tool calls |
| `ChatToolCallStarted` / `ChatToolArgumentsPatch` / `ChatToolCallRequested` | `toolCallId`, `toolName`, `arguments` (a delta), `input` | the model is calling a tool; its JSON arguments may stream |
| `ChatFrontendToolCallRequested` | `toolCallId`, `toolName`, `input`, `mode` | the server asks a page to run the tool (the runtime then calls `execute`) |
| `ChatFrontendToolResultReceived` | `toolCallId`, `result`, `status`, `error` | the page's result reached the server |
| `ChatProviderCallFinished` | `usage` (`inputTokens`, `outputTokens`, `cachedTokens`) | one model round ended |
| `ChatRunFinished` / `ChatRunStopped` / `ChatRunFailed` | `truncated`, `reason`, `code`, `error`, `finishedAtMs` | the run ended |

A text patch's `mode` is `…_APPEND` (add to the segment) or a replace mode;
`timeline.ts`'s `applyPatch` shows the rule. Section 7.2 turns this stream
into the prototype's parts.

**How it is paid for and allowed.** `agent` spends like `sample`: the app
declares `"agent": {}`, the app's policy cell `sample` must be on for the
viewer's audience (`slop policy set relay sample @member on`), and the viewer
needs LLM access and budget (`slop llm ls`; on slop.f, `@admin` is allowed with
no budget limit). Each model round is held on the viewer's monthly budget.
Sessions belong to **one person in one store**; nobody else can list or read
them.

**Images.** `send(prompt, {images})` takes up to four images; a tool can
return `agent.imageResult(value, blobs)` so the model sees images it produced
(a rendered chart, an edited photo) in the next round. The runtime converts
images to JPEG of at most 1568 px. The tier's model must read images; slop.f
has no `vision` fallback model configured, so a non-vision tier answers
`images_unavailable` (`pkg/doc/topics/61-llm-backend-pi.md`), which Relay
shows as a normal error.

**Testing.** `slop serve --llm fake` answers with a script: `/tool NAME {json}`
calls a tool and answers with its result, `/sleep MS text` waits, anything
else is `echo: …`. The help page is explicit that a page must not detect the
fake engine or parse messages itself (section 10).

### 3.4 Storage: `db`, a private subtree, and `assets`

`db` is a document database per store, Firestore-shaped: documents at paths
with an even number of segments, collections at odd ones, `get`, `set`,
`update`, `delete`, queries, and live `onSnapshot` listeners
(`pkg/doc/topics/21-capability-db.md`). Two facts decide Relay's data layout:

- **`data/users/<id>/…` is private to that person.** Everyone else, the
  store's owner included, finds nothing there and cannot write it. A
  workbench is personal, so all of Relay's documents live under
  `data/users/<uid>/relay/…`, with `uid` from `(await claude.use('user')).id()`
  (or `me().id`).
- **A document is at most 256 KiB** (serialized), and a page write is its own
  commit; there are no transactions from a page and the last writer wins. A
  long chat or an artifact with many versions does not fit in one document,
  so messages and artifact versions get one document each (section 7.9).

Images are binary and too large for documents. The **`assets`** capability
uploads a Blob (`assets.upload(blob) → {id, url}`, PNG/JPEG/GIF/WebP up to 20
MiB, SVG refused) and serves it at `/_blob/<id>`; the page keeps the id in a
document (`pkg/doc/topics/22-capability-assets.md`). Showing a blob needs no
level: anyone who has the 33-character id can load it. Relay treats asset ids
as private references and never puts them anywhere public.

### 3.5 `user` and `downloads`

`user` (`"user": {}`) gives the viewer's id (`usr_…`, or `vis_…` for a guest)
and level. `downloads` (`"downloads": true`) offers a file the page generated
through the shell's save dialog: `downloads.save({filename, data})`, at most 50
MiB, with an extension allow-list that includes `md html pdf svg png csv json`
(`pkg/doc/topics/29-capability-downloads.md`). The prototype already exports
through `downloads` and falls back to a copy dialog.

### 3.6 Reference apps worth reading

- `apps/pinboard/js/agent.js` (253 lines): an agent panel with one session per
  thread and tier, the `fresh` → earlier-messages pattern, `fitBytes` to keep
  context under the limit, and **Ask / Read-only / Auto modes implemented inside
  a tool's `execute`** (an Ask-mode call waits on a promise that a "Run" button
  resolves). Relay copies this approach.
- `apps/chat/`: the playbook's worked example, including its tests.
- `apps/examples/agent-images/`: the smallest page that sends images and
  returns `imageResult`.

## 4. From mock to real: the mapping

The table below takes every entry of the prototype's `a` API (section 2.3)
and says what produces it once the model is real. "Tool" means a page tool
that the model calls; section 7.3 defines each one.

| Prototype call | Real source | Notes |
| --- | --- | --- |
| `a.think(text)` | `ChatReasoning*` events | only when the tier's model reasons and Thinking is on |
| `a.say(md)` | `ChatText*` events | one text part per text segment |
| `a.tool({name, input, output})` | `ChatToolCall*` + `ChatFrontendTool*` events, and the tool's `execute` | the step card's input is the tool's arguments, its output the string returned to the model |
| `a.tools([...])` (parallel) | the model calling several tools in one round | the runtime runs them one at a time ("Tool calls run one at a time and are never retried"); the cards show them in order |
| `a.widget(kind, props, title)` | tool `show_widget` | the tool adds a `widget` part after its step card |
| `a.artifact({code, …})` | tools `create_artifact`, `update_artifact` | the code is real HTML, rendered in a sandboxed iframe |
| `a.doc`, `a.docWrite`, `a.showDoc` | tools `create_doc`, `write_doc_section`, `read_doc` | |
| `a.form(spec)` | tool `ask_user` | `execute` waits until the person submits |
| `a.confirm(spec)` | tool `confirm` | `execute` waits for Approve / Decline |
| `a.choices(options)` | tool `offer_choices` | non-blocking; buttons send a message |
| `a.showImages`, `tool({images})` | tools `analyze_image`, `edit_image`, `render_svg` | they return `agent.imageResult`, so the model sees the images |
| `a.agents(specs)` | tool `spawn_subagents` | each subagent is a child chat with its own session |
| `a.fail(title, msg)` | `ChatRunFailed`, or a rejected `send` | the `fail` part with Retry |
| `a.note`, `a.receipt` | the page itself (Stop, queue, read-only blocks) | |
| `a.cites(list)` | not provided | the server does not fetch the web; Markdown footnotes still render |
| `a.wait`, `a.pick`, `a.event` | removed | playback devices of the mock |
| `S.speed`, `route()`, scenarios | removed | starter prompts replace scenarios |

What becomes **new** with a real model, with no prototype counterpart:

- **Persistence.** The prototype forgets everything on reload. Relay saves
  chats, messages, objects, images and the layout (section 7.9).
- **Model availability and budget.** The header shows whether the model is
  available and the remaining budget from `agent.limits()`.
- **Real errors.** `permission_denied`, `quota_exceeded`, `not_granted`,
  `images_unavailable`, `upstream_error`, `run_active` (section 7.11).
- **Tier switch and regenerate as new sessions.** The server history is
  append-only, so a regenerated answer or another tier is a new session seeded
  with the earlier transcript (section 7.1).
- **Code that runs.** `run_js` executes the model's JavaScript in a Worker
  (section 7.6), and artifacts are model-written HTML (section 7.4).

## 5. Architecture

### 5.1 The picture

```text
 Browser: the shell (apps.slop.f…/relay)
 └─ iframe: Relay page on s<hex>.sbx.slop.f…           slop server (slop-f.service)
    ┌─────────────────────────────────────────┐        ┌──────────────────────────────┐
    │ ui.js  chat.js  views.js  images.js     │        │ /_rt/agent/sessions …        │
    │   (dock, transcript, widgets, tiles)    │        │   session history (per key)  │
    │        ▲ parts, bump()                  │  POST  │   model rounds ──────────────┼──► pi backend
    │        │                                │ ─────► │   tool loop                  │    (lunaroute …)
    │ agent.js: Sessions, Run, RunReducer ◄───┼─events─┤   ChatText/Reasoning/Tool…   │
    │        │  tool calls → execute()        │ ◄───── │   ChatFrontendToolCallReq.   │
    │        ▼                                │ result │                              │
    │ tools.js: show_widget, create_artifact… │ ─────► │                              │
    │        │                                │        │ /_rt/rpc  db.*  assets.*     │
    │ store.js: db + assets (write queue) ────┼──────► │   data/users/<uid>/relay/…   │
    │                                         │        │   /_blob/<asset id>          │
    │   nested iframe (srcdoc, opaque origin) │        └──────────────────────────────┘
    │   = an artifact's HTML                  │
    │   Worker (Blob URL) = run_js            │
    └─────────────────────────────────────────┘
```

There is **no actor**. Everything Relay does is personal: one person's
conversations, objects and files. The playbook's rule for choosing an actor
("Many documents per person in one shared collection, each changed only by its
author" or "values that need a check across documents") does not apply,
because nothing is shared between people (decision D3).

### 5.2 The app folder

```text
apps/relay/
  app.json             manifest (section 5.3)
  index.html           static shell markup; loads style.css and js/*.js in order
  style.css            the prototype's CSS (from src/head.html)
  js/core.js           pure logic shared with node tests (UMD): tool schemas, the
                       event reducer, partial-JSON reading, widget prop normalizers,
                       context building, byte fitting, mode gating
  js/ui.js             from a-core.js: utilities, state, bus, tabs/tiles, drag and
                       drop, menus, sidebar, palette, layouts
  js/chat.js           from b-chat.js: Markdown, transcript, part renderers, composer
  js/views.js          from c-views.js: widgets, artifact/doc/library/events views,
                       starters view
  js/images.js         from c2-images.js: image objects, analysis, edits, samples
  js/export.js         from g-export.js: exports, tab menu, downloads
  js/store.js          new: persistence (db documents, write queue, assets)
  js/agent.js          new: capability setup, session cache, run loop, events
  js/tools.js          new: the tool catalog's execute functions
  js/boot.js           new: boot sequence (replaces boot() in e-scen.js)
  vendor/jspdf.umd.min.js   PDF export without a CDN
  test/core.test.js    node --test of js/core.js
  README.md
```

The prototype's files are loaded as separate classic scripts instead of
being concatenated. Top-level `const` and `function` declarations of classic
scripts share one global scope, so the cross-file references keep working as
long as `index.html` loads the files in dependency order and only `boot.js`
starts anything. `core.js` is written in the UMD shape the playbook recommends
so node tests can `require` it (`12-building-an-app-playbook.md`, step 3).

### 5.3 The manifest

```json
{
  "title": "Relay",
  "type": "relay",
  "page": "index.html",
  "capabilities": {
    "db": {},
    "user": {},
    "agent": {},
    "assets": {},
    "downloads": true
  }
}
```

- `db: {}`: the default rules (read `view`, write `interact`) are enough
  because every document Relay writes is under the private
  `data/users/<uid>/` subtree.
- `user`: the viewer's id for those paths.
- `agent`: the model. It spends under the `sample` policy cell (section 3.3).
- `assets`: image uploads.
- `downloads`: exports.

No `sample`: Relay has no one-shot calls. Chat titles are derived from the
first message rather than asking a model (decision D8).

## 6. A message, end to end

Before the mechanisms one by one, follow one ordinary message through the
system. The person types *"Chart revenue and cost for the last six months and
tell me which month had the best margin"* in a new chat, Balanced model, Auto
mode, Thinking on.

1. **Composer.** `sendUser(chat, text, [])` appends a user message with one
   `text` part, saves it (`store.saveMsg`), titles the chat from the text, and
   calls `startRun(chat, text, [])`.
2. **Session.** `sessions.forChat(chat)` builds the key
   `relay:p1:<chatId>:default:std:b0` and looks for an open session object in
   its cache. There is none, so it calls `agent.open(key, {system, modelTier:
   'default', tools: TOOLS(chat.id), …})`. The server creates the session:
   `fresh` is `true`, but the chat has no earlier messages, so nothing extra
   is sent.
3. **Run.** `startRun` creates the agent message `{role: 'agent', branches:
   [[]], status: 'streaming'}`, a `RunReducer` for it, and an
   `AbortController`; sets `chat.run`; subscribes the reducer with
   `session.on`; and calls `session.send(text, {context, signal})`. `context`
   is a short header: mode, the workspace summary (titles and ids of recent
   artifacts and docs), and the attached image list.
4. **Events.** The server answers 202 and streams events. `ChatRunStarted`
   gives the run id; the reducer records it and logs `message_start` in the
   Events tile. `ChatReasoningPatch` events grow a `think` part.
   `ChatToolCallStarted {toolName: 'show_widget'}` adds a `tool` part in state
   `input`; argument patches fill its input.
5. **Tool.** The server sends `ChatFrontendToolCallRequested`; the runtime calls
   the registered `execute(input, {callId, signal})`. `execute` looks up the
   chat's current run, finds the step card for `callId`, applies the mode
   (Auto: run now), validates and normalizes the props, creates a widget
   object, appends a `widget` part after the card, marks the card `ok` with
   output `"shown chart 'Revenue and cost' (6 rows)"`, and returns that string
   to the model.
6. **Answer.** The model's next round streams text: "March had the best
   margin…". `ChatTextPatch` events grow a `text` part with a caret.
7. **End.** `ChatRunFinished` arrives; `send` resolves `{text, truncated:
   false}`. `finishRun` closes live parts, records duration and token usage
   (from `ChatProviderCallFinished`), saves the message and the widget object,
   clears `chat.run`, refreshes `agent.limits()` for the header's budget
   meter, and starts the next queued message, if any.

If the person had pressed **Stop** at step 4, the `AbortController` aborts,
`send` rejects with `cancelled`, the server stops the run (`ChatRunStopped`),
and `finishRun` marks the message `stopped`, keeps what streamed, and adds the
note "Stopped by you. What streamed so far is kept."

## 7. The mechanisms

### 7.1 Sessions and keys

**The key.** A session key is
`relay:p<P>:<chatId>:<tier>:<think>:b<branch>`, for example
`relay:p1:c9k2:default:std:b0`:

| Segment | Values | Why it is in the key |
| --- | --- | --- |
| `p<P>` | prompt version, `p1` | the system prompt is fixed at open; a new prompt version must start new sessions instead of resuming old ones |
| `chatId` | the chat's id | one conversation per chat |
| `tier` | `quick` (Fast), `default` (Balanced), `complex` (Deep) | tier is fixed at open |
| `think` | `std` (Thinking on: the tier's effort) or `low` (Thinking off: `effort: 'low'`) | effort is fixed at open |
| `b<branch>` | `b0`, `b1`, … | a regenerated answer continues on a new server conversation |

**Seeding a fresh session.** When `open` returns `fresh: true` and the chat
already has messages before the point where this session takes over (another
tier, another branch), the first `send` carries the earlier transcript in
`context`:

```js
// js/core.js
function seedContext(transcript, live, maxBytes = 60000) {
  // transcript: [{role: 'user'|'agent', text, tools: ['show_widget …'], objects: ['artifact a3 v2']}]
  const lines = transcript.map(t => (t.role === 'user' ? 'Person: ' : 'Relay: ') + t.text
    + (t.tools.length ? '\n  [steps] ' + t.tools.join('; ') : '')
    + (t.objects.length ? '\n  [made] ' + t.objects.join('; ') : ''));
  const earlier = '[earlier in this chat; you do not have it in your history]\n' + lines.join('\n\n');
  return fitBytes(earlier + '\n\n' + live, maxBytes);   // drops the oldest part first
}
```

**Choosing a model and a thinking level.**
- `agent.limits().models` lists every model a session may use:
  - first the tier models, then every other available model;
  - each entry is `{provider, id, name, reasoning, thinkingLevels, images,
    tier}`.
- `agent.open()` takes `modelTier`, `model` and `effort`. The server (in
  `pkg/llm/gepp`):
  - resolves `model` against exactly that list (`pick`, `lookup`);
  - accepts a reference with a level, `provider/id:level`, where the level is
    any of `off minimal low medium high xhigh`;
  - falls back to the tier, silently, if the model is not listed.
- `effort` alone accepts only `low|medium|high` (`pkg/llm/validate.go`), so
  Relay sends a level inside the reference.

A chat stores:
- `model`: a tier (`fast|balanced|deep`) or a reference `provider/id`;
- `level`: `''` for auto, or one of that model's levels.

`RelayCore.openOptions(models, model, level)` turns those into `open()`
options:

| chat | open() options |
|---|---|
| balanced, auto | `{modelTier: 'default'}` |
| balanced, xhigh | `{modelTier: 'default', model: 'lunaroute/deepseek-4.1-flash:xhigh'}` (the tier's model) |
| kimi-coding/k3, high | `{modelTier: 'default', model: 'kimi-coding/k3:high'}` |
| kimi-coding/k3, medium | `{modelTier: 'default', model: 'kimi-coding/k3'}` (k3 has no medium: auto) |
| a model no longer listed | `{modelTier: 'default'}` and a toast |

- The session key holds both choices:
  `relay:p2:<chat>:<tier or provider/id>:<level or auto>:b<n>`.
- The composer has a model picker: the tiers, then every model by provider,
  with a filter. It also has a Thinking menu with auto and the chosen model's
  levels.
- `seesImages` reads the chosen model's `images` flag.

A caveat found in a real run: `off` is not "no reasoning" for every model.
- For models served over the OpenAI Responses API (lunaroute's), pi sends no
  reasoning setting for `off`. The model then uses its own default.
- deepseek-4.1-flash at `off` still streamed about 3k characters of reasoning.
- Levels from `minimal` up are sent as an effort and do apply: glm-5.3 at
  `low` and gpt-5.6-luna at `minimal` streamed under 60 characters each.

**Regenerate.** "Regenerate" on an agent message increments the chat's
`branchSeq`, adds an empty branch to that message (`m.branches.push([])`,
`bi` points at it), and runs the same user prompt on the key `…:b<branchSeq>`.
That session is fresh, so its first message is seeded with the transcript
*before* the regenerated message. Later messages of the chat continue on the
newest branch's key. The "‹ 1/2 ›" control switches which branch is shown; it
does not switch sessions.

**The cache and the connection budget.** `sessions` keeps open session
objects in a Map by key. Each open session holds a *streaming request* (the
runtime's `ChatSession.attach` reads its event stream with `fetch`). That matters
more than it looks:

- Over HTTP/2 or HTTP/3, streams share one connection, so many open sessions
  cost little.
- Over **HTTP/1.1**, each stream holds one of the **six connections per host**
  a browser allows. When streams hold all six, the run's own requests (the
  send, the tool results) wait for a connection that never frees, and the run
  hangs with no error. Phase 4 hit this twice:
  - a chat with three sessions (two versions and a tier switch) spawned two
    subagents;
  - a test started nine chats at once.

So `agent.js` reads the page's protocol once
(`performance.getEntriesByType('navigation')[0].nextHopProtocol`) and sets a
budget:

| protocol | chats running at once | subagents at once (per parent) | idle sessions kept |
|---|---|---|---|
| `h2`, `h3` | 6 | 2 | 2 |
| `http/1.1` | 2 | 1 | 0 |

- A chat over the limit waits, with a note in its transcript ("Waiting: 2
  chats are already running here"), and starts when a slot frees. Stop works
  while waiting.
- Subagents run inside their parent's slot.
- Idle sessions beyond the budget are closed, most recently used kept. This is
  lossless: `open()` with the same key attaches to the same server
  conversation, so the next message continues it (`fresh` is false).
- A session with a run in progress is never closed: closing it would leave its
  tool calls unanswered until `toolTimeout` (rule 5 of the help page's
  troubleshooting).

The local test servers (`http://apps.localhost:<port>`) speak HTTP/1.1.
`apps.slop.f.scapegoat.dev` speaks HTTP/2.

**Routing tool calls.** Tools are registered per session, and every session
belongs to exactly one chat, so each `execute` closes over the *chat id*, not
the message:

```js
// js/agent.js
function toolsFor(chatId) {
  return TOOL_SPECS.map(spec => ({
    name: spec.name, description: spec.description, inputSchema: spec.inputSchema,
    mode: spec.waitsForPerson ? 'human' : undefined,     // ask_user, confirm: a person answers
    execute: (input, ctx) => {
      const run = runs.get(chatId);                     // the message in flight for this chat
      if (!run) throw new Error('no message of this chat is running in this page');
      return run.callTool(spec, input, ctx);            // modes, step card, the tool itself
    },
  }));
}
```

### 7.2 The run and the event reducer

`RunReducer` (in `core.js`, so it is tested in node) turns the event stream of
one run into the prototype's parts. It owns an ordered list of parts and maps
from server ids to parts:

```js
class RunReducer {
  constructor(parts, hooks) { this.parts = parts; this.runId = ''; this.byId = new Map(); this.hooks = hooks; this.usage = {in: 0, out: 0, rounds: 0}; }
  apply(ev) {
    const p = ev.payload || {};
    switch (ev.name) {
      case 'ChatRunStarted':          if (!this.runId) this.runId = p.messageId; return this.hooks.log('message_start', p);
      case 'ChatReasoningSegmentStarted':
      case 'ChatReasoningPatch':
      case 'ChatReasoningSegmentFinished': return this.text('think', p, ev.name);
      case 'ChatTextSegmentStarted':
      case 'ChatTextPatch':
      case 'ChatTextSegmentFinished':      return this.text('text', p, ev.name);
      case 'ChatToolCallStarted':          return this.tool(p.toolCallId, {name: p.toolName, state: 'input'});
      case 'ChatToolArgumentsPatch':       return this.toolArgs(p.toolCallId, p.arguments);
      case 'ChatToolCallRequested':        return this.tool(p.toolCallId, {input: p.input, state: 'pending'});
      case 'ChatFrontendToolCallRequested':return this.tool(p.toolCallId, {name: p.toolName, input: p.input, state: 'pending'});
      case 'ChatProviderCallFinished':     return this.addUsage(p.usage);
      case 'ChatRunFinished':              return this.end('done', p);
      case 'ChatRunStopped':               return this.end('stopped', p);
      case 'ChatRunFailed':                return this.end('error', p);
    }
  }
  …
}
```

The details the reducer must get right:

- **Belonging.** The page learns its run id only from events (`send` does not
  return it): the first `ChatRunStarted` on the chat's session while a run is
  active sets `runId`. The phase 1 recordings (`scripts/01-event-probe/
  fixtures/`) show which events name their run: run, provider and tool events
  carry it as `messageId`; reasoning events carry it as `parentMessageId`; text
  segments on the fake engine use `<run>:text:<n>`, but **on pi a text segment's
  `messageId` is a provider id** (`openai_responses:resp_…:item:msg_…`) with no
  run reference. So the rule is negative: an event is dropped only when it names
  *another* run (a `chat-msg-…` `messageId` or `parentMessageId` that is not
  `runId`, or a `…:text:` id whose prefix is not `runId`); everything else that
  arrives while the run is active belongs to it. Because each session belongs
  to one chat and runs one message at a time, the only stream this can
  misattribute is a second tab sending on the same session, which the page
  refuses anyway (`run_active`).
- **Segments.** A part is keyed by the segment's `messageId`. The first event
  of a segment creates the part (pi sends no `…SegmentStarted`; patches come
  first); `CHAT_STREAM_PATCH_MODE_APPEND` patches add text, other modes replace
  it (`timeline.ts`'s `applyPatch`); `ChatTextSegmentFinished` carries the
  final text in `content` and ends the caret; `ChatReasoningSegmentFinished`
  carries no text, so the accumulated text stays.
- **Tool order.** A tool part is created on the first event that names its
  call: `ChatToolCallStarted` on pi, `ChatFrontendToolCallRequested` on the
  fake engine (which sends no `ChatToolCall*` events at all). Parts appear in creation order, so a step
  card sits between the text before and after it.
- **Two writers, one card.** The runtime calls `execute` from its own handler
  of `ChatFrontendToolCallRequested`; Relay's listener sees the same event.
  Which runs first is not specified, so both create the card if it is missing
  (`run.card(callId)`), and a card's state only moves forward along
  `input → pending → ask → run → ok | err | declined | stopped`. A late
  `pending` from the reducer never undoes `run` set by `execute`.
- **Objects follow their step.** When a tool creates a widget, artifact, doc,
  images or a form, the tool calls `run.insertAfter(callId, part)`, which puts
  the object part immediately after that call's card.
- **Streaming arguments.** If the backend streams tool arguments
  (`ChatToolArgumentsPatch`), the reducer keeps the raw JSON text and, for
  `create_artifact`, `update_artifact` and `write_doc_section`, reads the
  partially received string field (`code`, `markdown`) with
  `partialJsonString(raw, 'code')` so the artifact's Code view and the doc
  section fill in while the model writes. Phase 1 confirmed pi streams them (a
  25-line HTML argument arrived as 54 patches); the fake engine does not, and
  there the object appears complete when the tool runs.
- **Events tile.** Every event is also logged to `chat.events` as `{t, type,
  cat, msg, data, sum}`, so the existing inspector keeps working. Categories:
  reasoning and text events are `stream`, tool events `tool`, parts created by
  tools `ui`, run and provider events `meta`, failures `error`.

`finishRun` runs in the `finally` of `send` and is the single place that
settles a message: it closes live text and thinking parts, marks unfinished
tool cards `stopped`, resolves pending forms and confirms as declined,
records `ms`, tokens and status, saves, clears `chat.run`, and dequeues.

### 7.3 The tool catalog

Every tool is a page tool: `execute` runs in the page. The model sees `name`,
`description` and `inputSchema`. The strings below are the contract; the
exact descriptions live in `core.js` (`TOOL_SPECS`) next to the schemas.

Two flags per tool drive the modes of section 7.8: **writes** (the tool
changes the workspace, so Read-only blocks it) and **interactive** (the tool is
itself a question to the person, so Ask mode does not ask again). Only
`ask_user`, `confirm` and `offer_choices` are interactive (and the first two,
which make the run wait for an answer, also carry `waitsForPerson`, section
7.8); every other tool,
including `run_js` and `spawn_subagents`, waits for Run this step in Ask mode.

| Tool | writes | Input (abridged) | Returns to the model |
| --- | --- | --- | --- |
| `show_widget` | no | `{kind: 'chart'\|'stats'\|'table'\|'meter'\|'calc'\|'pricing', title, props}` | `shown <kind> '<title>'` and a one-line summary, or the validation error |
| `create_artifact` | yes | `{title, code, note?}` (a complete HTML document) | `artifact <id> v1 (<n> lines)`; the tile opens beside the chat |
| `update_artifact` | yes | `{id, code, note?}` (the full new version) | `artifact <id> v<n>, +<a> −<d> lines` |
| `read_artifact` | no | `{id, version?}` | the code (cut at 16,000 characters) |
| `create_doc` | yes | `{title, sections: [{heading, intent}]}` | `doc <id> with <n> pending sections` |
| `write_doc_section` | yes | `{id, heading, markdown, mode?: 'replace'\|'append'}` | `doc <id> rev <n>: '<heading>' written (<words> words)` |
| `read_doc` | no | `{id}` | the doc as Markdown |
| `list_workspace` | no | `{type?, query?}` | YAML list of chats, artifacts, docs, widgets, images with ids and one-line descriptions |
| `run_js` | no | `{code, label?}` | the returned value as YAML and `console.log` lines, or `Error: …` |
| `ask_user` | no | `{title, fields: [{name, label, type, options?, value?}], submit?}` | the submitted values as JSON, or `declined` |
| `confirm` | no | `{title, items?: [string]}` | `approved` or `declined` |
| `offer_choices` | no | `{options: [{label, message}]}` | `shown <n> choices` |
| `analyze_image` | no | `{id}` | `imageResult`: the image itself, plus size, ratio, brightness, contrast and palette as YAML |
| `edit_image` | yes | `{id, op: 'crop'\|'grayscale'\|'posterize'\|'invert'\|'resize', arg?}` | `imageResult` with the new image, and its id |
| `render_svg` | yes | `{title, svg, width?}` | `imageResult` with the PNG rendered from the SVG, and its id |
| `spawn_subagents` | no | `{tasks: [{title, prompt}]}` (at most 4) | each subagent's final answer |

Why this set:

- **Ids, not titles.** Tools that change an object take its id; the prompt
  context and `list_workspace` give the model ids. Titles are not unique.
- **Full versions, not patches.** `update_artifact` takes the whole new code.
  The diff view computes the changes; the model does not have to produce a
  correct patch (decision D6).
- **The model can see what it made.** `render_svg` and `edit_image` return the
  image through `imageResult`, so the model can check its own plot or crop in
  the next round. `analyze_image` re-shows an earlier image with its
  measurements.
- **At most 16.** `agent.limits().tools.maxCount` is 16 on these servers
  (phase 1), which is why `view_image` was folded into `analyze_image`.
- **Errors are answers.** A tool that throws reaches the model as `error:
  <message>` and the model carries on (`31-capability-agent.md`, "Tools").
  Validation errors are written for the model: `props.rows must be a non-empty
  array of objects; got 0 rows`.

**The system prompt** (`SYSTEM` in `core.js`, versioned by the key's
`p<P>` segment) tells the model, in this order: that it is Relay, a workbench
whose answers can contain widgets, artifacts, docs and images; to prefer
showing over describing (a chart via `show_widget` rather than a Markdown
table of numbers); that an artifact is one complete HTML document with inline
CSS and JS and no external dependencies unless asked; to refer to objects by
the ids given in context and `list_workspace`; that `update_artifact` takes the
full new code; to write long documents by `create_doc` then one
`write_doc_section` per section; to use `ask_user` when it needs several
answers and `confirm` before broad changes; what the modes mean and that a
declined step must not be retried; and to keep prose answers short when an
object carries the content.

**The context of a message** is built by `buildContext(chat)` in `core.js`. A
typical one, about 600 bytes:

```text
[mode] auto
[workspace] 3 artifacts, 1 doc, 2 images (newest first; ids for tools)
  artifact a7 "Mortgage calculator" v2, 118 lines
  artifact a3 "Project health" v1, 64 lines
  doc d2 "Offline mode spec" rev 6, 5 sections
  image i9 "harbour.png" 640x420
[attached] i9 "harbour.png" 640x420
```

**Validation.** `core.js` has one normalizer per widget kind that accepts the
schema's model-friendly names and produces the renderer's props, for
example:

```js
// model input                                       renderer props (c-views.js)
{ kind: 'stats', props: { items: [                   { items: [ {l: 'Revenue', n: '$1.2M', d: '+8%'} ] }
  {label: 'Revenue', value: '$1.2M', detail: '+8%'} ] } }
```

### 7.4 Artifacts: model-written HTML in a sandbox

An artifact is a small app the model writes: one complete HTML document
(inline CSS and scripts). The artifact object keeps an ordered list of
versions. The tile shows Preview, Code, and Diff against the previous version,
as in the prototype, except that Preview now runs the real code:

```js
const frame = h('iframe', {
  sandbox: 'allow-scripts allow-forms',   // no allow-same-origin, no allow-top-navigation, no allow-popups
  srcdoc: version.code,
  title: artifact.title, class: 'artifact-frame',
});
```

The security argument, step by step:

- `sandbox` without `allow-same-origin` gives the document an **opaque
  origin**. It cannot read the Relay page's DOM, `localStorage` or cookies,
  and its requests carry none of the sandbox origin's credentials.
- The view secret that authorizes `/_rt/*` calls lives in the runtime's
  memory in the Relay page; the artifact cannot reach it.
- The runtime only accepts `postMessage` from the shell's origin, so a message
  from an opaque origin is ignored. Relay itself does not listen to messages
  from artifact frames.
- Without `allow-top-navigation` and `allow-popups` the artifact cannot
  navigate the app away or open windows.
- Relay does **not** offer "open the artifact in a new window" through a
  `blob:` URL, because a `blob:` document created by the page would run with
  the page's own origin.

The artifact can still load scripts and fetch from the internet (there is no
CSP on it). That is the same freedom the model's code would have in any
artifact host; it is noted in section 12.

Versions are saved as separate documents (section 7.9). The diff
(`diffLines` in `c-views.js`, an LCS over lines) is unchanged. PNG/SVG export
of an artifact is not possible (a cross-origin frame cannot be snapshotted);
its export is the HTML file.

### 7.5 Documents

A doc is a title and a list of sections `{id, h, intent, body, state:
'pending' | 'writing' | 'done'}`, with a revision counter `rev`, exactly as in
the prototype. `create_doc` makes the outline (every section `pending`, its
`intent` shown in italics) and opens the doc tile beside the chat.
`write_doc_section` replaces or appends one section's body and bumps `rev`.
While arguments stream, the section shows `writing` and fills in (section
7.2). A doc is one document in db; at 256 KiB it holds about 40,000 words,
which is the limit Relay states in the tool description ("keep a doc under
30,000 words").

### 7.6 Running the model's code: `run_js`

The prototype's `eval` steps ("`const art = await env.artifacts.get(…)`")
become `run_js`. The code runs in a **dedicated Web Worker** created from a
Blob, not in the page:

```js
// js/tools.js, sketch
async function runJs(code, { signal }) {
  const env = workspaceSnapshot();                     // plain data: chats, artifacts (with code), docs, images (no pixels)
  const w = new Worker(URL.createObjectURL(new Blob([WORKER_PRELUDE], { type: 'text/javascript' })));
  const done = new Promise((resolve) => {
    w.onmessage = (e) => resolve(e.data);              // {ok, value, logs} or {ok: false, error, logs}
    w.onerror = (e) => resolve({ ok: false, error: e.message, logs: [] });
  });
  const timer = setTimeout(() => w.terminate(), 10_000);
  signal.addEventListener('abort', () => w.terminate(), { once: true });
  w.postMessage({ code, env });
  const r = await Promise.race([done, timeout(10_000)]);
  clearTimeout(timer); w.terminate();
  return formatResult(r);                               // YAML of value, cut to 9,000 characters, plus logs
}
```

The worker prelude wraps the code in an `async function (env, console)`,
provides `env.artifacts.get(idOrTitle)`, `env.docs.get(…)`, `env.chats.list()`,
captures `console.log`, and replaces `fetch`, `XMLHttpRequest`, `WebSocket` and
`importScripts` with functions that throw, so code meant for computation does
not reach the network by accident. The worker has no DOM and no access to the
view secret. The worker is a boundary against accidents and against the code
hanging the page (it is terminated after ten seconds); it is not a defense
against a hostile model, which already has the person's session (section 12).

`run_js` does not change the workspace: `env` is a copy. Changes go through
the tools that make them, which keeps the mode rules (section 7.8) in one
place.

### 7.7 Subagents

`spawn_subagents({tasks})` creates one **child chat** per task
(`parent: <chat id>`, same tier and thinking setting, mode inherited), shows an
`agents` part listing them with their live status, and runs them in parallel
(two at a time over HTTP/2, one at a time over HTTP/1.1: see "The cache and the
connection budget" in 7.1): each child opens its own session (its own key, since the key holds its chat
id), sends the task's prompt, and runs its own tools. When all have ended, the
tool returns:

```yaml
- title: Contoso Chat onboarding
  status: done
  answer: "Seven steps; the first value is reached in about 15 minutes…"
- title: Fabrikam Docs onboarding
  status: error
  answer: "quota_exceeded: the monthly budget is spent"
```

Rules: at most four tasks; children cannot spawn subagents (the tool is not in
their tool list); stopping the parent stops the children; each child's
transcript is a normal chat in the sidebar, under its parent. Children spend
the same person's budget, which is why the tool asks for approval in Ask mode
like any other step.

### 7.8 Modes: Auto, Ask, Read-only

The composer's Mode control is per chat and applies inside `run.callTool`,
before the tool's own code runs (the pinboard pattern):

```js
async callTool(spec, input, ctx) {
  const card = this.card(ctx.callId, spec, input);            // the step card for this call
  if (this.chat.mode === 'read' && spec.writes) {
    card.fail('ReadOnlyError: Read-only mode blocks every edit.');
    return 'error: Read-only mode is on; this step would change the workspace. Tell the person what you would change, or ask them to switch Mode to Auto or Ask.';
  }
  if (this.chat.mode === 'ask' && !spec.interactive) {      // ask_user, confirm, offer_choices are already interactive
    const ok = await card.askApproval(ctx.signal);           // resolves on Run this step / Decline / Stop
    if (!ok) return 'declined: the person declined this step. Do not retry it; ask what they would prefer.';
  }
  card.running();
  try { const out = await spec.run(this, input, ctx); card.ok(out); return out.forModel; }
  catch (e) { card.fail(String(e.message || e)); throw e; }
}
```

The mode is also stated in each message's `context` (`[mode] ask`), so the
model knows why steps are declined or blocked.

`ask_user` and `confirm` are registered with `mode: 'human'` (the runtime's
`Tool.mode`, `web/runtime/src/agent.ts`), which tells the server a person is
answering. Their sessions also use `toolTimeout: 30 minutes`, so an open form
does not time out while the person thinks.

### 7.9 Persistence

**Layout.** All paths are below `B = data/users/<uid>/relay` (private to the
person, section 3.4):

| Path | One document per | Body |
| --- | --- | --- |
| `B/meta/workspace` | person | `{v: 1, tree, tabs, focus, sidebar, theme, seq}`: the dock layout |
| `B/chats/<chatId>` | chat | `{title, created, updated, parent, tier, thinking, mode, branchSeq, last}` |
| `B/msgs/<msgId>` | message | `{chat, n, role, branches: [[part…]], bi, status, ms, usage, images, created}`; `n` orders a chat's messages |
| `B/objs/<objId>` | artifact, doc, widget, image | the object's saved fields; runtime-only fields (a part reference, `building`, DOM nodes, `_resolve`) are dropped. An artifact keeps `versions: [{n, note, lines, at}]` without code; a widget keeps its `state` (slider positions), saved 1 s after the last change |
| `B/code/<objId>.<n>` | artifact version | `{code}` |

Why this shape:

- One document per message keeps every document far below 256 KiB. A message
  whose parts still exceed about 200 KiB (a very long tool output) is saved
  with tool outputs cut to 4,000 characters and a note.
- Artifact code is per version, so twenty versions of a 30 KB app are twenty
  small documents, not one oversized one.
- Images are assets; the object stores `{asset, w, h, bytes, mime, title,
  desc, source}` and is shown at `/_blob/<asset>`.

**Loading.** `boot.js` reads the workspace document, the chat list
(`collection(B/chats).orderBy('updated', 'desc').limit(200).get()`) and the
objects (`collection(B/objs).limit(1000).get()`). A chat's messages load when
the chat is first shown (`where('chat', '==', id)`, sorted by `n` in the
page), and an artifact's code
when its tile or card first needs it. Relay **does not subscribe** with
`onSnapshot` to its own documents: only this person writes them, and the
playbook says not to apply snapshots of documents only you write
(`12-building-an-app-playbook.md`, step 4).

**Saving.** `store.save(path, body)` goes through one promise chain per path,
so writes to one document commit in order. During a run, the message is saved
at most every 1.5 s and once at the end; objects are saved when a tool
creates or changes them; the workspace document is saved 500 ms after the
last layout change. A failed save shows a toast and is retried once.

**Two tabs.** If the same person opens Relay in two tabs, both write the same
documents and the last writer wins. Relay does not coordinate tabs in this
ticket (section 12).

### 7.10 Images and starters

**Attaching.** "+ Image" (upload, paste, drop on the chat, or a sample),
exactly as in the prototype. A new image is uploaded with `assets.upload` at
once; the chip shows it while the upload runs. The four procedurally drawn
samples (harbour, poster, chart, pricing table in `c2-images.js`) stay: they
are real pixels, useful to try vision without a file at hand.

**Sending.** A message's attached images are fetched as Blobs (from memory
right after upload, from `/_blob/<id>` later) and passed as `send(text,
{images})`. The context lists them with ids (`[attached] i7 harbour.png
640×420`), so tools can refer to them.

**When the model cannot see images.** `limits().models[]` says, for each tier,
whether its model reads images (`images: false`). `seesImages(chat)` looks up
the chat's tier. If its model can't see images, Relay does three things:
- it sends no blobs;
- it adds a line to the context saying the model cannot see the attached
  images and should use `analyze_image` and say so plainly;
- `analyze_image`, `edit_image` and `render_svg` return text only, with no
  `imageResult`.

The server would otherwise refuse the message with `images_unavailable`. If the
tier is unknown, Relay counts it as able to see images and lets the server
judge.

**Starters** replace scenarios. The Starters tile (and the palette) lists
prompts grouped as the scenarios were: *Inline widgets*, *Build an
artifact*, *Edit the artifact*, *Write a long doc*, *Ask with a form*,
*Approve each step* (sets the chat to Ask), *Read-only*, *Subagents*,
*Describe an image* (attaches the harbour sample), *Edit an image*, *Plot as an
image*, *Run code*. A starter is `{group, title, prompt, mode?, attach?}`;
choosing one opens a new chat and sends the prompt. There are no scripts behind
them.

### 7.11 Errors and degraded states

| Situation | Where it shows | What the person sees |
| --- | --- | --- |
| `claude.use('agent')` is `null` | header and composer | "The model is not available for you here." The workspace still opens; Send is disabled |
| `limits().available` false or `remaining` 0 | header | "No model budget left this month"; Send disabled |
| `send` rejects `permission_denied`, `not_granted` | the message's `fail` part | the reason, no Retry |
| `quota_exceeded`, `budget_exceeded` | `fail` part | the reason, no Retry |
| `upstream_error`, `unavailable` | `fail` part | the reason, Retry |
| `images_unavailable`, `image_rejected` | `fail` part | "This model cannot read images; choose Deep, or remove the images", Retry |
| `run_active` | toast | "Another tab is answering in this chat" |
| `cancelled` (Stop) | note | "Stopped by you. What streamed so far is kept." |
| `truncated: true` | note | "Cut short at the round limit; ask to continue" |
| `db` or `assets` is `null` | toast at boot | "Your work is not saved here" (the app still runs) |

### 7.12 Export

The prototype's exports carry over unchanged in behaviour: a chat to Markdown,
HTML or PDF; a doc to Markdown, HTML, PDF or SVG; a widget to SVG or PNG; an
image to PNG; an artifact to HTML. Files go through `downloads.save`, and the
copy dialog is the fallback when `downloads` is `null`. jsPDF is vendored into
`vendor/` and loaded on demand from the app's own files instead of a CDN.

Since SLOP3-047, **HTML** on a chat, widget, doc, artifact or image tab saves an
*interactive* file: a read-only Relay in one HTML document. `exportBundle(root)`
in `export.js` collects what the tab shows (a chat brings its messages on
every branch, the widgets, artifacts, docs and images its parts name, and its
subagent chats), serializes them with the same `chatBody`, `msgBody` and
`objBody` functions the database uses, turns `/_blob/` images into `data:`
URLs, and writes them as escaped JSON (`RelayCore.embedJson`) next to the
app's own `core`, `ui`, `chat`, `views` and `images` scripts, fetched from the
running app. `js/viewer.js` replaces `store`, `agent`, `tools`, `export` and
`boot`: it sets `READONLY = true`, defines stand-ins for the names the
renderers use from those files, and opens the exported tile. `READONLY` hides
every control that changes something (the composer, Regenerate, Retry,
approvals, choices, New chat, starters). The old static snapshot is still
there as **HTML, no scripts**. The design is
`ttmp/2026/12/15/SLOP3-047--.../design-doc/01-...md`, on main.

### 7.13 Sharing (SLOP3-048)

A person can share a chat or a tile by link (the chat bar's **⤴ Share**, a
tab's ⋯ menu). Relay now has an actor (`actor.js`): a share is a record
there (`shares/<id>`, which only the actor reads or writes) saying who may
open a snapshot the owner's page wrote to
`data/users/<owner>/relay/shared/<id>.<v>.<n>`. The snapshot is the export
bundle of 7.12, with images by asset. The actor reads it for the visitors it
admits, which a page could never do: `data/users/<id>/` is private to pages,
but an actor reads its own store's private paths.

Access is decided by `share/access.js` `decide`: the owner; people listed by
account or verified email (`ctx.visitor.email`, a platform addition of
SLOP3-048); anyone signed in with the link's key; or anyone with the key,
guests included. Invite links add whoever opens them to the list. A link
(`#share=<id>&key=<hex>`) boots Relay into a read-only shared view
(`js/share.js` `bootShared`), and visitors who may open Relay but not use it
get a landing page. The full design, for an intern, is
`ttmp/2026/12/15/SLOP3-048--relay-share-transcripts-artifacts-and-tiles-by-link-with-access-control/design-doc/01-sharing-relay-transcripts-artifacts-and-tiles-links-people-and-access-an-intern-s-guide.md`
(on main).

Links can also open in a separate store, **relay-share** (SLOP3-049,
`apps/relay-share`). It runs Relay's renderers with `js/standins.js` and
`js/shareview.js`, and its actor forwards the three view actions to
Relay's, as itself. Relay trusts it once an admin names it
(`share.viewer`), so `relay` needs no `@guest` grant. The design is
`ttmp/2026/12/15/SLOP3-049--relay-share-a-separate-view-only-app-for-opening-relay-s-shares-so-relay-stays-closed/design-doc/01-relay-share-opening-relay-s-shares-from-a-separate-view-only-store-an-intern-s-guide.md`.

## 8. Decisions

**D1. Mount on the live host `apps.slop.f.scapegoat.dev/relay`.**
*Context:* the request named `site.slop.f.scapegoat.dev`, the static host.
*Alternatives:* a static mount (refused by the server for an app with
capabilities); a static landing page that links to the live mount (adds a
store and a mount for nothing). *Decision:* the live host of the same server.
*Status:* decided; called out to the requester.

**D2. The model is the `agent` capability, not `sample`.**
*Context:* the workbench is multi-turn with tools and long runs. *Alternatives:*
`sample` with the page resending history (pinboard's fallback). *Decision:*
`agent`: the server keeps history (and the provider's prompt cache), tool
loops survive across rounds, reloading finds the conversation. *Consequence:*
settings in the key; fresh sessions need seeding.

**D3. No actor.**
*Context:* all data is one person's. *Alternatives:* an actor that writes
messages so they cannot be forged. Forgery matters when others read the data;
here nobody else can. *Decision:* page writes to `data/users/<uid>/`.

**D4. The page keeps its own transcript; the session keeps the model's.**
*Context:* `session.history()` returns only `{role, text}`, and the session
object exposes events but not its timeline snapshot. The transcript needs
parts (cards, widgets, versions). *Decision:* Relay stores its parts in db and
renders from them; the server's history is what the model remembers.
*Consequence:* the two can diverge if a run is lost mid-way (the page closes
during a run); the next message's context lists what the page has, which is
enough for the model to recover.

**D5. Artifacts are complete HTML documents in an opaque-origin iframe.**
*Alternatives:* the prototype's fixed renderer kinds (not real), or running
artifact code in the page (unsafe: it would hold the view's capabilities).
*Decision:* `srcdoc` with `sandbox="allow-scripts allow-forms"`.

**D6. `update_artifact` takes the whole new version.**
*Alternatives:* search/replace edits (smaller outputs, but fragile with
flash models). *Decision:* whole versions; the page computes the diff.
*Revisit* if artifacts grow beyond about 1,000 lines.

**D7. Settings in the session key; regenerate is a new branch session.**
*Context:* the server history is append-only. *Decision:* tier, thinking and
branch are key segments; a new key is seeded with the transcript up to the
branch point. *Consequence:* switching tier costs one larger first message.

**D8. No `sample` capability; titles from the first message.**
A model-made title would spend a call per chat for little.

**D9. Separate script files instead of a concatenated build.**
slop serves the folder as is; separate files keep `slop dev`'s push-on-save
loop and readable stack traces. No build step.

## 9. Implementation plan

Each phase ends with something that runs. Commits are per phase or smaller.

**Phase 1: spike, the events of a real run.** A throwaway page in the ticket
(`scripts/01-event-probe/`) that opens a session with two probe tools and logs
every event as JSON. Run it against a local server with the pi backend and
against `--llm fake`. Record the streams as fixtures (`apps/relay/test/
fixtures/*.json`). Answer: is `ctx.callId` equal to the events' `toolCallId`?
Does pi send `ChatToolCallStarted` and `ChatToolArgumentsPatch` for page
tools? Does it send reasoning events? Which usage fields arrive?

**Phase 2: port the shell.** Create `apps/relay` from the prototype: split CSS
and scripts, remove `d-runtime.js`, the scenario scripts, the speed control
and keyword routing; keep everything else; `boot.js` starts an empty
workspace. Push to a local server and check the dock, palette, library and
image tile work with no model.

**Phase 3: the agent core.** `core.js` (`RunReducer`, `fitBytes`,
`seedContext`, `partialJsonString`), `agent.js` (capability setup, header
status, session cache, `startRun`, `finishRun`, stop, queue, errors), the
Events tile on real events. Node tests replay the phase 1 fixtures. Check:
plain text answers stream with thinking blocks; Stop works; errors show.

**Phase 4: tools.** `TOOL_SPECS` and normalizers in `core.js`; `tools.js`:
`show_widget`, `create_artifact`, `update_artifact`, `read_artifact`,
`create_doc`, `write_doc_section`, `read_doc`, `list_workspace`, `run_js`,
`ask_user`, `confirm`, `offer_choices`; modes in `callTool`. The artifact tile's
Preview becomes the sandboxed iframe.

**Phase 5: persistence.** `store.js`; save and load chats, messages, objects,
code versions and the workspace; reload restores the dock.

**Phase 6: images.** Uploads to assets, samples, sending images,
`analyze_image`, `edit_image`, `render_svg`.

**Phase 7: subagents, regenerate, tier switch, starters.**

**Phase 8: export and polish.** Vendored jsPDF; the header's budget meter; the
README; a `slop help relay` page if time allows.

**Phase 9: test and deploy.** The fake-engine browser test (section 10), a
real-model run on a local pi server, then deployment to slop.f and a check
there.

## 10. Testing

The playbook's three layers (`12-building-an-app-playbook.md`, step 8),
adapted:

1. **Node tests** (`node --test apps/relay/test/core.test.js`): the reducer
   replays recorded event streams and must produce the expected parts
   (thinking, text segments around tool cards, objects after their card,
   stop and failure endings); `partialJsonString` on truncated JSON; every
   widget normalizer on good and bad input; `fitBytes` and `seedContext` stay
   under their byte limits; mode gating (`read` blocks writes, `ask` waits).
2. **Browser test against the fake engine.** A local `slop serve --local
   --llm fake --pidfile …`, the CLI logged in with `slop auth login --local
   admin@example.com`, the app pushed, mounted and allowed, then Playwright
   through the shell (`frameLocator('iframe')`). The messages are the fake
   engine's scripts, so the test exercises the real tool path:
   `/tool show_widget {"kind":"stats","title":"T","props":{"items":[…]}}`
   shows a widget; `/tool create_artifact {"title":"Hello","code":"<!doctype
   html><h1>hi</h1>"}` opens an artifact tile whose iframe contains `hi`;
   in Ask mode a `/tool create_doc …` waits for Run this step; in Read-only it
   is blocked; a reload restores the chat, the widget and the artifact.
   Screenshots at desktop and phone width. The page is the same on every
   engine; it does not detect the fake engine.
3. **Real model.** The fake engine cannot tell whether the model picks the
   right tool. A local server with `llm: pi` (the configuration the
   `ncdu` servers on this machine use) runs the starters by hand and with
   Playwright; then the same on the deployed app.

## 11. Deployment

On `slop.f.scapegoat.dev` (remote `local` in `~/.config/slop/config.yaml`; the
CLI talks to it with `SLOP_SERVER=local`):

```bash
export SLOP_SERVER=local
slop store new relay                                      # the app's store (it also runs the app)
slop push apps/relay --store relay -m "relay: first version"
slop app status relay                                     # broken: "" and the capabilities listed
slop mount set apps.slop.f.scapegoat.dev /relay relay     # https://apps.slop.f.scapegoat.dev/relay
slop policy set relay sample @admin on                    # allow the model for admins …
slop policy set relay sample @member on                   # … and for members (optional)
slop policy ls relay
```

Pushing app code needs a platform admin, which the CLI's login on slop.f is.
Later versions are `slop push` again; open views reload on the new snapshot.

**What was done (2026-12-14).**
- Store `relay` created, pushed (rev 2, then rev 4) and mounted at
  `https://apps.slop.f.scapegoat.dev/relay`.
- `slop app status relay` reports `broken: ""` and the five capabilities.
- `sample` is on for `@admin` only. Turning it on for `@member` is the owner's
  call.
- The slop.f build (Dec 9) carries every agent-runtime marker Relay uses
  (`imageResult`, `modelTiers`, `maxCount`, `toolTimeout`, `images_unavailable`).
- `limits()` reports `images: true` for all three tiers (glm-5.3-flash,
  deepseek-4.1-flash, gpt-6-astra), so images go to the model as pixels. The
  fallback in section 7.10 is for servers whose models can't.
- slop.f signs in with OIDC, so the scripted browser tests run against the
  local `--local` servers, not slop.f. A check on slop.f is done by a person
  who is signed in.

## 12. Risks and open questions

- **Model latency.** Phase 1 runs on the local pi server took 11 to 64 s per
  message (`deepseek-4.1-flash` spends ~20 s per round with tools). The UI must
  make a long wait legible: the step card shows streaming arguments, and the
  header shows the running count.
- **Tool-use quality of the configured models.** `deepseek-4.1-flash` and
  `glm-5.3-flash` must call tools with valid JSON. The validation messages are
  written to let a model correct itself; the Deep tier is the fallback.
- **Context growth.** Context stays in the history and is paid again every
  round; Relay keeps it under about 4 KB per message except when seeding.
- **Artifact network access.** Artifacts can load scripts and fetch from the
  internet. Acceptable for a personal workbench; a CSP on `srcdoc` (`<meta
  http-equiv="Content-Security-Policy">` injected into the code) is the
  follow-up if that changes.
- **Asset ids are bearer references.** Anyone with a `/_blob/<id>` URL can load
  that image.
- **Two tabs of one person** overwrite each other's saves (last writer wins),
  and both may try to run on the same session (`run_active`). A cooperative
  lease (`db.doc(…).acquire`) per chat is the follow-up if this matters.
- **A run lost mid-way** (tab closed while the model works): the server
  finishes the run, but its tool calls wait for a page until `toolTimeout`, and
  the page's transcript ends at its last save. The next message's context
  tells the model what the page has.

## 13. Files to read

Prototype (this ticket, `sources/relay-workbench-proto/`):

- `README.md`: the prototype's own overview and the `a` API.
- `src/d-runtime.js`: `runAgent`, `makeApi`: the UI contract (section 2.3).
- `src/b-chat.js`: `renderPart`, `composer`, `sendUser`.
- `src/c-views.js`: `WIDGETS`, `VIEWS.artifact`, `diffLines`, `VIEWS.inspector`.
- `src/a-core.js`: `S`, `on`/`emit`/`touch`/`bump`, `mkChat`, tabs and tiles.

slop:

- `pkg/doc/topics/31-capability-agent.md` and `web/runtime/src/agent.ts`: sessions.
- `web/runtime/src/chatapp/timeline.ts`: the event names and payloads.
- `pkg/doc/topics/21-capability-db.md`: paths, the private subtree, limits.
- `pkg/doc/topics/22-capability-assets.md`, `29-capability-downloads.md`, `25-capability-user.md`.
- `pkg/doc/topics/20-page-runtime.md`: the frame, `claude.use`.
- `pkg/doc/topics/12-building-an-app-playbook.md`, `pkg/doc/tutorials/02-deploying-apps.md`.
- `pkg/doc/topics/61-llm-backend-pi.md`: tiers, thinking levels, images.
- `apps/pinboard/js/agent.js`: sessions and modes in a working app.

Local server: `~/.config/slop-f/slop.yaml` (hosts, models),
`~/.config/systemd/user/slop-f.service`.
