---
Title: Diary
Ticket: SLOP3-046
Status: active
Topics:
    - apps
    - agent
    - llm
    - page-runtime
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Chronological implementation diary for SLOP3-046: turning the relay-workbench prototype into apps/relay, an agent app on slop."
LastUpdated: 2026-12-14T21:10:00-05:00
WhatFor: "What was done, why, what failed and how to review it, step by step."
WhenToUse: "Resuming SLOP3-046 or reviewing apps/relay."
---

# Diary

## Goal

Turn the relay-workbench prototype (`~/Downloads/relay-workbench.zip`, a chat
workbench with a scripted fake model) into `apps/relay`, a full-featured slop app
whose model is the `agent` capability, and deploy it on the local slop server
(slop.f.scapegoat.dev). First a detailed intern-facing design guide, uploaded to
reMarkable; then the implementation with commits and this diary.

## Step 1: Ticket, prototype import, research and the design guide

I created ticket SLOP3-046 in a fresh worktree, imported the prototype into the
ticket, studied the prototype and the slop pieces it needs (agent sessions and
their event stream, db and its private subtree, assets, downloads, hosts), and
wrote the design guide with a second revision pass. The guide is uploaded to
reMarkable. Nothing is implemented yet.

The most consequential findings: the requested host `site.slop.f.scapegoat.dev`
is the server's *static* host, which cannot run an app with capabilities, so
Relay will mount on the live host `apps.slop.f.scapegoat.dev`; and the
prototype's artifacts are not real code (fixed renderer kinds with a decorative
code string), so with a real model they become model-written HTML in an
opaque-origin iframe.

### Prompt Context

**User prompt (verbatim):** "ok, create a new docmgr ticket and import / look at @~/Downloads/relay-workbench.zip and turn this into a full featureed use(agent) slop-computer app and deploy it to the local site.slop.f.scapegoat.dev .

So first, create a detailed design doc. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.


Then implement the work, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). You can use subagents if you think it's useful."

**Assistant interpretation:** Create a docmgr ticket, import and study the
prototype, write an intern-level design/implementation guide, upload it to
reMarkable, then build `apps/relay` on the `agent` capability, commit along the
way, keep this diary, and deploy to the local slop server.

**Inferred user intent:** A working, deployed agent workbench on their own slop
server, built from the prototype's UI, plus documentation good enough for a new
engineer to maintain it.

**Commit (code):** none yet (ticket docs only; see Step 2 for the first commit).

### What I did

- Worktree `../slop-worktrees/slop3-046`, branch `task/slop3-046-relay-workbench`
  from `origin/main` (2c208c71). The main checkout has unrelated staged work
  (`ttmp/vocabulary.yaml`, SLOP3-040), so it was left alone.
- `docmgr ticket create-ticket --ticket SLOP3-046 …`; added vocabulary topic
  `page-runtime`; design doc and this diary via `docmgr doc add`.
- Imported the prototype's sources, README, build and test scripts and nine
  screenshots into `sources/relay-workbench-proto/` (2.8 MB); recorded the zip's
  sha256 (`35e8b488…a3250d1`) in `SOURCE-ZIP.sha256`. Skipped the generated
  `index.html` (240 KB, rebuildable with `build.sh`) and the `exports/` samples.
- Read the prototype: `d-runtime.js` in full (the fake runtime and its `a` API),
  the state model in `a-core.js`, renderers and composer in `b-chat.js`, the
  widget and artifact views in `c-views.js`, export's jsPDF loading.
- Read slop: `pkg/doc/topics/31-capability-agent.md`, `web/runtime/src/agent.ts`,
  `web/runtime/src/chatapp/timeline.ts` (event names and payloads),
  `21-capability-db.md`, `22-capability-assets.md`, `29-capability-downloads.md`,
  `20-page-runtime.md`, `25-capability-user.md`, `61-llm-backend-pi.md`,
  `tutorials/02-deploying-apps.md`, the playbook, `apps/pinboard/js/agent.js`.
- Investigated the target server: `~/.config/slop/config.yaml` maps remote
  `local` to `https://slop.f.scapegoat.dev`; `systemctl --user cat
  slop-f.service` runs `~/.local/lib/slop-f/slop-codex-sample serve
  --config=~/.config/slop-f/slop.yaml … --listen=127.0.0.1:18343` behind a Caddy
  proxy; the config declares `static: [site.slop.f.scapegoat.dev]`,
  `live: [apps.slop.f.scapegoat.dev]`, `llm: pi` with tiers quick/default/complex.
- Checked the pinocchio sources for where `ChatToolArgumentsPatch` comes from
  (`pkg/chatapp/plugins/toolcall.go`: published from provider tool-call deltas).
- Wrote the guide (13 sections, ~1,250 lines), reread it, wrote review notes, and
  revised (below). Related five key files to it. Added ten phase tasks.
- Uploaded: `remarquee upload bundle … --name "SLOP3-046 Relay workbench intern
  guide" --remote-dir /ai/2026/12/14/SLOP3-046` → `OK: uploaded SLOP3-046 Relay
  workbench intern guide.pdf -> /ai/2026/12/14/SLOP3-046`.

### Why

- Agent over sample: server-kept history and tool loop, reload-safe (guide D2).
- No actor: everything is one person's, under `data/users/<uid>/` (guide D3).
- Separate script files rather than the prototype's concatenation: slop serves
  folders as is, and `slop dev` push-on-save stays usable (guide D9).

### What worked

- `curl https://site.slop.f.scapegoat.dev/` answers slop's own "Not found" page
  through Caddy, which confirmed it is a slop host, and the config confirmed it is
  the static one.
- `SLOP_SERVER=local slop llm ls` shows `@admin` allowed with no budget, so the
  deployed app can use the model without changing LLM access.

### What didn't work

- `slop --remote local auth status` → `Error: unknown flag: --remote`. The CLI
  selects a server with `--server` or `$SLOP_SERVER`; `SLOP_SERVER=local` worked.
- A bash-style glob in zsh: `grep … --include=*.md` → `(eval):1: no matches found:
  --include=*.md` (zsh expands the unquoted glob). Quoted the patterns.

### What I learned

- The session object exposes events (`on`) but not its timeline snapshot, and
  `history()` returns only `{role, text}`; a page that wants rich parts must keep
  its own transcript (guide D4).
- `send`'s `context` is kept in the conversation (comment in `agent.ts`), so it is
  paid for on every later round; keep it small.
- slop.f's pi config has no `vision` model; image messages need a tier whose
  model reads images, or they fail `images_unavailable`.
- The sandbox page sets only `frame-ancestors` CSP, so `srcdoc` iframes and Blob
  Workers are possible.

### What was tricky to build

- Deciding where model output lives. Rendering needs parts (tool cards, widgets,
  versions) the server history does not keep, while the model's memory is the
  server history. The answer was two transcripts with one owner each: the server
  for the model, db for the page; the next message's context bridges gaps.

### What warrants a second pair of eyes

- The artifact sandbox argument (guide 7.4): opaque origin, no
  `allow-same-origin`, no `blob:` new-window export.
- The decision to mount on the live host instead of the requested static host.

### What should be done in the future

- Phase 1 must answer: `ctx.callId` vs `toolCallId`; whether pi streams tool
  arguments and reasoning; how reasoning segment ids name their run.

### Code review instructions

- Read the guide: `design-doc/01-relay-workbench-from-a-mocked-prototype-to-a-slop-agent-app-an-intern-s-guide.md`.
- `docmgr doctor --ticket SLOP3-046 --stale-after 30`.

### Technical details

Second-pass review notes (recorded before revising):

1. 7.2 did not say what happens when the reducer and `execute` both touch one tool
   card; added "two writers, one card" with a forward-only state order.
2. Reasoning segment ids were stated without evidence; now marked for phase 1, with
   the interim rule "accept reasoning events while the run is active".
3. `spec.interactive`/`spec.human` were used but undefined; 7.3 now defines
   `writes`, `interactive` and `waitsForPerson`.
4. Persistence had both `msgIds` in the chat and `chat` in each message; dropped
   `msgIds`, added `n` for ordering, and spelled out the dropped runtime fields.
5. No system prompt outline and no example `context`; both added to 7.3.
6. Regenerate was named but not explained; 7.1 now walks it through. Budget
   refresh after each run added to section 6.

## Step 2: Phase 1, the events of a real run

I built a throwaway probe app, ran it on two disposable local servers (the fake
engine and the real pi backend with slop.f's models), and recorded every agent
event of eight runs as fixtures. The recordings answered the open questions of
the design, and corrected one of its claims: on pi, text segments do not name
their run.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Phase 1 of the plan: verify the event contract before building on it.
**Inferred user intent:** A working app; this step removes guesswork from the reducer.
**Commit (code):** see the commit after this entry ("SLOP3-046: phase 1 event probe, fixtures, test scripts").

### What I did

- `scripts/01-event-probe/app/` (`app.json`, `index.html`): opens a session with
  `probe_echo` and `probe_long`, logs every `session.on` event and each
  `execute`'s `ctx`, exposed as `window.__probe.run(key, prompt, opts)`.
- `scripts/02-serve.sh fake|pi`: a disposable `slop serve --local` on 18361
  (fake) or 18362 (pi, the slop.f tier models), state under `$RELAY_TEST`.
- `scripts/03-setup-app.sh <port> <dir> <store> <path>`: CLI login with an
  isolated `XDG_CONFIG_HOME`, push, mount, `policy set … sample @admin on`.
- `scripts/04-browser.mjs`: playwright-core helpers (launch the cached
  Chromium, sign in at `/_site/login`, find the `.sbx.` frame).
- `scripts/01-event-probe/drive.mjs`: runs four prompts per server and writes
  `fixtures/fake.json` and `fixtures/pi.json`.
- Installed `playwright-core@1.57.0` into the scratchpad (not the repo); the
  Chromium build was already in `~/.cache/ms-playwright`.

### Why

- The reducer is the core of the app; building it on unverified event shapes
  would have produced bugs visible only with a real model.

### What worked

- Fake: 4/4 runs, ~0.3 s each. Pi: 4/4 runs: text 21 s, one tool call 46 s,
  long-argument tool call 64 s, reasoning on `complex` 11 s.
- `ctx.callId` equals the events' `toolCallId` on both engines
  (`call_fe81bcd3`; `call_resp_a7d509d2cfe137b726319c66_0`).
- pi streams tool arguments: the 25-line HTML argument came as 54
  `ChatToolArgumentsPatch` events (APPEND mode).
- Reasoning on `complex` (gpt-6-astra): `ChatReasoningPatch` +
  `ChatReasoningSegmentFinished`, with `parentMessageId` = the run id.

### What didn't work

- First push: `error: permission_denied: only admins change app code (this store
  holds app.json; decision D9)`; then `--scopes read,write,admin` →
  `invalid_argument: scopes must be chosen from: read, write`. Cause: the server
  had no `admin_emails`; adding it to the config did not help because
  `admin@example.com` had already signed in (admin is assigned at first
  sign-in). Fix: wipe the disposable data dirs, `admin_emails` in the config from
  the start (now in `02-serve.sh`).
- The first CLI login on a test server printed "is the default server" — that
  would have changed the real `~/.config/slop` default; avoided by the isolated
  `XDG_CONFIG_HOME` (real `credentials.json` mtime unchanged, Dec 13).
- A filesystem-wide `find / -name playwright-core` ran past 120 s and was stopped.

### What I learned

- The fake engine sends no `ChatToolCall*` events, only
  `ChatFrontendToolCallRequested`/`…ResultReceived`.
- pi sends no `…SegmentStarted`; the first patch opens a segment.
  `ChatTextSegmentFinished` has the final text in `content`;
  `ChatReasoningSegmentFinished` has none.
- On pi a text segment's `messageId` is the provider's item id
  (`openai_responses:resp_…:item:msg_…`) and carries neither `parentMessageId`
  nor the chat run id; `correlation.runId` is an inference-run uuid, not the chat
  run. The design's `parentOf` rule was wrong for pi; 7.2 now uses a negative
  rule (drop only events that name another run).
- `limits()` on these servers: `{allowed, available, maxPromptBytes: 262144,
  modelTiers: [inherit, quick, default, complex], models: [...], remaining:
  null, tools: {maxCount: 16}}`. **`tools.maxCount` is 16**: the catalog has 17
  tools, one too many.

### What was tricky to build

- Signing in a browser on a `--local` server: the live host's
  `/_site/login?return=/probe` redirects to the main host's handoff and a
  form (`#email`, a button) posting to `/auth/local`; after it, the shell frames
  the app on a `*.sbx.localhost` origin, so the driver waits for that frame.

### What warrants a second pair of eyes

- The negative belonging rule relies on one run at a time per session.

### What should be done in the future

- Cut the tool catalog to at most 16 (merge `view_image` into `analyze_image`,
  which can return the image too).

### Code review instructions

- `RELAY_TEST=… SLOP_BIN=… scripts/02-serve.sh pi` (background), then
  `scripts/03-setup-app.sh 18362 scripts/01-event-probe/app probe /probe`, then
  `PW_DIR=<dir with playwright-core> node scripts/01-event-probe/drive.mjs 18362 pi out.json`.

### Technical details

Event order, pi, one tool call:
`ChatUserMessageAccepted ChatRunStarted ChatToolCallStarted
ChatToolArgumentsPatch×8 ChatToolCallRequested ChatProviderCallFinished
ChatFrontendToolCallRequested ChatFrontendToolResultReceived ChatTextPatch×2
ChatTextSegmentFinished ChatProviderCallFinished ChatRunFinished`.
Same, fake: `ChatUserMessageAccepted ChatRunStarted ChatProviderCallFinished
ChatFrontendToolCallRequested ChatFrontendToolResultReceived ChatTextPatch×4
ChatTextSegmentFinished ChatProviderCallFinished ChatRunFinished`.

## Step 3: Phases 2 to 4, the port, the agent core and the tools

This step turned the prototype into `apps/relay`: the dock, transcript, widgets,
docs, images and exports carried over almost unchanged, and the fake runtime
(scenarios, keyword routing, the speed control, the built-in mortgage and
dashboard "artifacts") was replaced by four new files that talk to slop.
`core.js` holds everything that can be tested without a browser; `agent.js`
owns sessions and runs; `tools.js` implements the 16 tools; `store.js` keeps
the workspace under `data/users/<uid>/relay`.

The fake-engine end-to-end test passes 21 of 21 checks. The checks cover
widgets, errors, the artifact frame's isolation, v2 and its diff, Ask and
Decline, Read-only, forms, run_js, unknown ids and a reload. Commits: 7f58bf0b
(the port), 52bb875a (e2e and fixes).

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Assistant interpretation:** implement the phases of the design guide,
committing at working boundaries.

**Inferred user intent:** a Relay that really runs on the agent capability, not
a reskinned mock.

### What I did

- `js/core.js` (UMD, so node and the page share it):
  - tool specs;
  - system prompt;
  - session keys `relay:p1:<chat>:<tier>:<std|low>:b<n>`;
  - `buildContext` / `seedContext` under the byte caps;
  - `partialJsonString` for streamed tool arguments;
  - widget normalizers (model-facing props → the prototype renderers' shapes);
  - `RunReducer` (events → transcript parts);
  - the 13 starters.
- `test/core.test.js` replays the recorded fake and pi streams: 15 tests.
- `js/agent.js`:
  - one session per (chat, tier, thinking, branch), at most 6 open;
  - a `Run` per send, which owns the parts, the reducer and `callTool`;
  - the mode gate: Read-only blocks `writes` tools, Ask waits on the card;
  - `ERR_TEXT` maps error codes to sentences;
  - regenerate starts a new branch (a fresh server conversation, seeded with
    the transcript before the message).
- `js/tools.js`, the 16 tools:
  - `run_js` runs in a Blob Worker per call. A prelude replaces
    fetch/XHR/WebSocket/importScripts. The call has a 10 s timeout and gets the
    abort signal.
  - `render_svg` rasterizes the SVG via an `<img>` and a canvas.
  - `spawn_subagents` creates child chats that run in parallel and returns
    their answers as YAML.
- `js/store.js` and `js/boot.js`:
  - capabilities are opened in parallel;
  - the workspace is restored and dangling tabs are pruned;
  - debounced saves.
- Edits to the ported files:
  - the artifact view is an `iframe sandbox="allow-scripts allow-forms"` with
    `srcdoc` and lazy code loading;
  - the chat's composer persists Mode, Model and Thinking;
  - Clear deletes message docs and starts a new branch;
  - artifact export is the app's own HTML (an opaque frame can't be
    snapshotted);
  - jsPDF 2.5.1 is vendored with its MIT license.
- Tests under `scripts/05-relay-e2e/`:
  - `boot.mjs`: a boot check.
  - `e2e-fake.mjs`: 21 checks driven by fake-engine `/tool` scripts.
  - `e2e-real.mjs`: runs starters on a real model and records results and
    screenshots.

### Why

- Classic scripts in one global scope keep the prototype code as it was (no
  module rewrite). The price is that names must not collide; a grep over the
  top-level declarations found none.
- The tool → page contract `{output, result}` separates what the card shows from
  what the model reads (an image result for `analyze_image` and `edit_image`).

### What worked

- Boot on the fake server: no page errors, model "on", default layout.
- `node --test apps/relay/test/core.test.js`: 15/15.
- `e2e-fake.mjs 18361`: 21/21. The artifact frame reports "isolated":
  `parent.document` throws, as an opaque origin should.

### What didn't work

- First e2e run, 19/21:
  - ask_user's check regex expected unescaped JSON; the fake engine echoes
    escaped quotes. This was a test bug.
  - run_js: the prelude made `fetch` throw synchronously, so
    `fetch().then(...)` threw instead of rejecting. Also, a thrown error's stack
    (blob URL lines) went to the model. Fixed: `fetch` returns a rejected
    promise, and errors are reported as `Name: message (line n)` plus console
    output.
- Second run, 11/16: the test used page-wide selectors. With data from the
  first run, the saved chats opened as more tabs, so selectors matched two
  elements (`strict mode violation: locator('form.frm select') resolved to 2
  elements`). Fixed by giving each test run its own chat, scoping selectors to
  the visible chat view, and naming the artifact per run.
- Third run crashed: `TypeError: Cannot add property 1, object is not
  extensible`. The db snapshot data is frozen, and `restoreWorkspace` mutated
  the saved tree. Fixed: `loadAll` returns a `structuredClone`.

### What I learned

- db snapshot data (`d.data()`) is frozen; anything the page edits must be
  cloned.
- The fake engine's tool echo makes it a good harness: the final text contains
  the exact tool result the model would read.

### What was tricky to build

- Ask mode with streamed arguments: the card exists (state `input`) before
  `execute` is called, so the approval buttons appear on the card that already
  shows the arguments. `waitFor` resolves on the button or on abort.
- Restoring layout: the tabs in the saved tree may point to deleted objects.
  `removeTabFromTree` on each before the first render, and a fresh default
  layout if no tile is left.

### What warrants a second pair of eyes

- `tools.js` `write_doc_section` trims the section body to fit the doc under the
  256 KiB document limit; it cuts from the end of that section only.
- `clearChat` deletes `msgs/<chat>.<n>` for every n up to the count it knows;
  a count that is out of date leaves orphans (harmless, never loaded: messages
  are queried by chat and only kept if they match).

### What should be done in the future

- Real-model starters (running now), images, subagents, deploy.

### Code review instructions

- Start with `apps/relay/js/agent.js` (`Run.callTool`, `startRun`), then
  `js/tools.js`, then `js/core.js` `RunReducer`.
- Validate: `node --test apps/relay/test/core.test.js`; with a fake server on
  18361, `scripts/03-setup-app.sh 18361 apps/relay relay /relay` then
  `PW_DIR=… node scripts/05-relay-e2e/e2e-fake.mjs 18361 <shots>`.

### Technical details

- App manifest: capabilities `db {}`, `user {}`, `agent {}`, `assets {}`,
  `downloads true`; page `index.html`; scripts in order core, ui, chat, views,
  images, export, store, agent, tools, boot.

## Step 4: Phases 6 to 9, real model runs, the connection budget, the deploy

This step ran Relay against a real model. On the local pi server, the default
tier is lunaroute/deepseek-4.1-flash. It also extended the fake-engine test to
regenerate, tier switches, subagents, images, a run queue and PDF export:
34/34. Relay is deployed on slop.f.

The main finding is a hang that only shows over HTTP/1.1. Every open agent
session holds a streaming request, and a browser allows six connections per
host. Relay now reads the page's protocol and budgets runs, subagents and idle
sessions to fit.

Commits: 8814095f, 34ef0817, de6c14f6.

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Assistant interpretation:** finish the phases, run it for real, deploy to
the slop.f site.

**Inferred user intent:** a working app on their own server, not just green
tests.

### What I did

- Real-model batch 1 on the pi server: starters widgets, artifact, doc, three
  chats in parallel, run by `scripts/05-relay-e2e/e2e-real.mjs`.
- Phase 6:
  - `seesImages(chat)` reads `limits().models[].images` for the chat's tier;
  - when the model can't see images, Relay sends no blobs, adds a line to the
    context, and image tools return text only.
- Extended `e2e-fake.mjs`:
  - regenerate (a second version, on a fresh `…:b1` session, seeded);
  - Model switch (new `…:complex:…` session);
  - two subagents;
  - analyze/edit/render images, and their assets;
  - three chats at once;
  - PDF export.
- Found and fixed the connection hang (see What didn't work):
  - `connectionBudget()`;
  - a slot queue for top-level runs, with a waiting note;
  - `trimSessions` keeps only running sessions plus the idle budget;
  - subagents capped per parent, and a child's session closed when it ends.
- Deployed to slop.f:
  - `SLOP_SERVER=local slop store new relay`;
  - `slop push apps/relay --store relay` (rev 2, then rev 4);
  - `slop mount set apps.slop.f.scapegoat.dev /relay relay`;
  - `slop policy set relay sample @admin on`.
- README for the app; the design guide updated: 7.1 connection budget, 7.7,
  7.10 images when a model cannot see them, 11 the deploy as done.

### Why

- Closing an idle session is lossless (`open()` with the same key re-attaches
  to the server conversation), so the budget costs only a re-attach.
- A queue with a visible note is better than a silent hang or a refusal.

### What worked

- Batch 1, real model, every tool call `ok`, no page errors:
  - widgets: 46 s, three `show_widget` and `offer_choices`;
  - artifact: 661 s. The model wrote a 433-line mortgage app, v2 via
    `update_artifact`, and checked the payment with `run_js`. 34k characters of
    reasoning; deepseek is slow at high reasoning.
  - doc: 521 s, `create_doc` and nine `write_doc_section` calls, a 9-section
    spec at rev 10.
- The artifact runs in its sandboxed frame with a chart, sliders and
  tooltips (screenshot `view-artifact.png`).
- Fake e2e: 34/34.
- slop.f: `slop app status relay` reports `broken: ""` and five capabilities;
  `https://apps.slop.f.scapegoat.dev/relay` returns 200 over HTTP/2.

### What didn't work

- The extended fake e2e timed out in subagents: `TimeoutError:
  frame.waitForFunction: Timeout 40000ms exceeded`. The same spawn in a fresh
  chat worked, with one or two children.
  - The difference: the test chat already had three open sessions (b0, b1,
    b1-complex). Add two children's streams and the page's own requests had no
    connection left.
  - `web/runtime/src/agent.ts` attaches each session with `ChatSession.attach`,
    a streaming fetch.
- Real-model batch 2 (9 starters at once) stalled with no tool call after
  start, for the same reason: nine streams on `http://apps.localhost`, which is
  HTTP/1.1. I stopped it (TaskStop) and reran it after the fix, two chats at a
  time.
- After the fix, the reload check failed: `reload restores the messages · 32 →
  0`. This was a test artifact. The three queue-test chats took the front, and
  messages load lazily when a chat's view renders. The test now opens its chat
  after the reload.
- The Chrome extension was not connected, and slop.f uses OIDC, so no
  scripted browser check ran on slop.f itself.

### What I learned

- `performance.getEntriesByType('navigation')[0].nextHopProtocol` in the app's
  frame: `http/1.1` on the local servers. slop.f's apps host answers HTTP/2
  (`curl -w %{http_version}` → 2).
- The slop.f binary is from Dec 9 and has no vcs stamp. Its strings carry
  every runtime marker Relay uses, the same as the current build.

### What was tricky to build

- Keeping the parent from deadlocking on its children. Subagents run inside
  the parent's slot rather than taking slots. Otherwise two parents waiting on
  children would hold both slots forever.

### What warrants a second pair of eyes

- `acquireSlot` / `releaseSlot` in `agent.js`: a run that throws before
  `finishRun` would hold its slot. `startRun`'s `finally` always calls
  `finishRun`, which releases it.
- Budget numbers (2 runs, 1 child, 0 idle on HTTP/1.1) leave room for the
  page's other requests. They are not derived from a measurement of how many
  the runtime itself holds.

### What should be done in the future

- A signed-in person checks slop.f once: a starter and a reload.
- Decide whether members get `sample` on slop.f.
- (Correction, after the user pointed it out.) An earlier note here said
  slop.f had no vision tier. That was wrong. `limits()` on the pi server
  reports `images: true` for glm-5.3-flash, deepseek-4.1-flash and gpt-6-astra
  (`scripts/01-event-probe/fixtures/pi.json`). So `seesImages` is true and
  images go as pixels. The fallback is for other servers.

### Code review instructions

- `apps/relay/js/agent.js`: `connectionBudget`, `acquireSlot`,
  `trimSessions`, `startRun`.
- `apps/relay/js/tools.js`: `spawn_subagents`.
- Validate: `e2e-fake.mjs 18361` → 34/34; `e2e-real.mjs 18362 <dir>
  widgets,artifact,doc`.

### Technical details

- Batch 1 tokens (in/out): widgets 11,517/1,198; artifact 60,413/23,558; doc
  77,468/12,156.

## Step 5: the user's first test on slop.f, and real-model batch 2

The user tried Relay on slop.f. The choice buttons under a reply could not be
clicked: they were greyed out (their screenshot shows the `offer_choices` card,
then three disabled buttons). This step fixed that and ran the second batch of
real-model starters (two chats at a time on the HTTP/1.1 test server).

The user also corrected me on vision. I had said the slop.f tiers had no
vision model. In fact all three read images, and the server's `limits()`
reported `images: true` for each all along. That note was fixed in commit
05482e83.

### Prompt Context

**User prompts (verbatim):**
- "what models are you testing against?"
- "deepseek-4.1-flash is vision model"
- "in fact all 3 are"
- "can i test the server somewhere?"
- "[Image #1] i have the issue that i can't click any of the choices offered"

**Assistant interpretation:** answer, correct the record, fix the bug and
deploy the fix.

### What I did

- Answered with the tier table:
  - Fast is `lunaroute/glm-5.3-flash:low`;
  - Balanced is `lunaroute/deepseek-4.1-flash:medium`;
  - Deep is `openai-codex/gpt-6-astra:high`.
  Every real run so far was on Balanced.
- Checked `scripts/01-event-probe/fixtures/pi.json`. All three tiers have
  `images: true`, so `seesImages` was true and images went as pixels. Corrected
  the guide (section 11) and the Step 4 note.
- The choices bug:
  - `chat.js` draws `choices` buttons with
    `disabled: p.picked != null || !!c.run`.
  - Parts are redrawn only when `p.v` changes, and `finishRun` didn't bump the
    part. The buttons kept the state they were drawn with mid-run until a
    reload.
  - `refreshChoices(c)` now bumps every unpicked choices part when a run starts
    and when it ends.
  - Two e2e checks added: the buttons are enabled after the reply, and a click
    sends the option's message. 36/36.
  - Pushed to slop.f (b328b0f2).
- Batch 2 (form, agents, imgedit, code, ask, plot): all `done`, no page
  errors, 1,370 s in total, two at a time.

### What worked

- Vision, real model: on imgedit the model read the poster's text from the
  pixels and noticed the crop had cut the word "Field".
- Plot: `run_js` → `render_svg` → `analyze_image`, then a check table against
  known sine/cosine values.
- Ask mode: the runner approved each step; artifact, doc and eight sections.
- Subagents: three children, one at a time (HTTP/1.1 budget), all done.

### What didn't work

- The choice buttons on slop.f, as above.
- One `show_widget` call in the agents run had no `kind`: `kind must be one of
  chart, stats, table, meter, calc, pricing; got undefined`. The model read the
  error and its next call was right, which is the behaviour the error message
  is there for.
- The agents run spawned a second round of three "compact" subagents. The
  first answers were about 6,000 characters each and the model asked for
  shorter ones. That cost more, but the tool behaved correctly.

### What I learned

- A redraw-on-version renderer needs every state its drawing reads (`c.run`
  here) to bump the parts that read it. I checked the other parts that read
  `c.run`:
  - The message footer (Regenerate, Copy) is rebuilt on every render, so it
    was fine.
  - A `fail` part's Retry button had the same bug: it is pushed in
    `finishRun` before `c.run` clears. `refreshChoices` bumps it too.

### What should be done in the future

- Real runs on Fast and Deep (batch 3, running).

### Code review instructions

- `apps/relay/js/agent.js` `refreshChoices`; `chat.js` `choices` renderer.

## Step 6: exports on slop.f, chart axes, and the last real runs

The user exported a chart widget opened as a tile on slop.f, and it failed. The
toast said "Export failed: can't access property "textContent", $(...) is
null". The same screenshot showed a chart with all 23 hour labels crowded on
the x axis and the series name drawn twice. Both are fixed, and every export
of every object type is now under test.

Commits: e985cbc3 (Retry redraw), f7076a2b (exports, chart).

### Prompt Context

**User prompt (verbatim):** "taking a widget, exporting as tile, then export
as html or pdf or so does not seem to work well. [Image #2] [Image #3] (on
slop.f)"

**Assistant interpretation:** find why exports fail, and fix what the chart
screenshot shows.

### What I did

- `export.js`: `pageCss = () => $('style').textContent`. The prototype had its
  CSS inline. Relay links `style.css`, so `$('style')` is null and every
  snapshot export threw. It now reads `document.styleSheets[*].cssRules`.
- `views.js` `lineChart`:
  - an x label every k-th point, keeping about 56 px apart;
  - no y clamp at 0 when values go negative (tides);
  - the end-of-line name only with two or more series.
- e2e check 9h: overrides `saveFile` and `toast`, runs every item of
  `EXPORTS.chat/widget(chart)/widget(stats)/doc/artifact/image`, and fails on a
  red toast or an empty file. Result: 24 files, 37/37.
- Batch 3, real models:
  - vision on Balanced: 65 s; the model described the harbour sample's sunset,
    ridges and boat from its pixels;
  - widgets on Fast (glm-5.3-flash): 11 s;
  - widgets on Deep (gpt-6-astra): 34 s;
  - all `ok`.
- Pushed to slop.f after each fix.

### What didn't work

- The first run of the new export check timed out: `locator.fill: Timeout
  30000ms exceeded`. Check 9f had brought three other chats to the front, so
  the test chat's composer was hidden. The test now reopens its chat first.

### What I learned

- The fake e2e covered the PDF path (9g) but no snapshot export. An export
  test has to run all of them; one per family isn't enough.

### What warrants a second pair of eyes

- `pageCss` reads every same-origin stylesheet. A cross-origin one would throw
  on `cssRules`, which is why each sheet is read inside a try/catch.

### Code review instructions

- `apps/relay/js/export.js` `pageCss`; `apps/relay/js/views.js` `lineChart`;
  e2e 9h.

## Step 7: any model, any thinking level

The user asked for a full choice of models and thinking levels, based on the
model list. They weren't sure whether `use('agent')` already had a model
query API. It has everything needed:
- `agent.limits().models` lists every model a session may use, with
  `thinkingLevels`.
- `agent.open()` takes `model`.

So this was an app change only. Relay now has a filterable model picker and a
per-model Thinking menu. Commit c58e35a3, live on slop.f.

### Prompt Context

**User prompt (verbatim):** "allow full choice of models and thinking levels
(based on the model list, i'm not sure if use(agent) already has a model query
api or so"

**Assistant interpretation:** find what the capability offers, then expose
every model and every level it accepts.

### What I did

- Read the path from the page to the provider:
  - `web/runtime/src/agent.ts` `OpenOptions` has `modelTier`, `model` and
    `effort`, sent as session labels;
  - `pkg/doors/pages/agent/agent.go:277` reads them into `llm.Options`;
  - `pkg/llm/gepp/sample.go` `pick` looks the model up among
    `dir.Available()`, and falls back to the tier if it isn't there;
  - `backend.go` `lookup` accepts `provider/id:level` with any pi level;
  - `pkg/llm/validate.go` allows `effort` only as `low|medium|high`;
  - `Backend.Models()` (= `limits().models`) is the tier models, then every
    available model: the same set `pick` accepts.
- `core.js` (tested):
  - `LEVELS`, `modelEntry`, `levelsOf`, `fitLevel`;
  - `openOptions`, which turns a chat's choice into `open()` options. A level
    travels in the reference; a tier with a level names the tier's model;
  - `modelLabel`;
  - `sessionKey(chat, model, level, branch)`: `relay:p2:…`.
- A chat's `thinking: boolean` became `level`. Saved chats migrate:
  `thinking: false` becomes `low`, anything else becomes auto.
- Composer: a model button that opens `openModelPicker`, and a Thinking
  `<select>` with auto plus the model's levels. The picker lists the tiers,
  then all models by provider with "reads images · thinking …", and has a
  filter box (Enter picks the first match).
- `placeMenu` factored out of `openMenu` so the picker reuses it.
- e2e (40/40):
  - the picker lists 3 tiers plus every model, and filtering to nothing shows
    nothing;
  - a chosen model gets its own session key (`…:test/fake:auto:…`);
  - the composer names the chosen model.

### What worked

- On the pi server the picker lists 67 models. Choosing "opus" in the filter
  gave "Claude Opus 4.5 (latest)" with Thinking auto, off, minimal, low,
  medium, high and xhigh.
- Real runs:
  - `widgets@balanced:off` ran on lunaroute/deepseek-4.1-flash (18 s);
  - `widgets@lunaroute/glm-5.3:low` ran on lunaroute/glm-5.3 (18 s);
  - `widgets@openai-codex/gpt-5.6-luna:minimal` ran on
    openai-codex/gpt-5.6-luna (29 s).
  The last two are no tier's model, so the choice is honored.

### What didn't work

- The e2e's Escape press: `TypeError: Cannot read properties of undefined
  (reading 'press')`. A Playwright `Frame` has no `keyboard`. The test now
  presses Escape on the filter input.
- `balanced:off` still streamed reasoning (2048, 499, 266 and 350 characters).
  The level reached the server, but geppetto's pi `thinking.go` sends no
  reasoning setting for `off` on the OpenAI Responses API (`if off { return c
  }`), so deepseek's default applies. This is recorded in the guide. Relay
  can't do better from the page.

### What I learned

- `low` and `minimal` do apply: under 60 characters of reasoning each, against
  thousands at auto.

### What warrants a second pair of eyes

- A tier with a level opens on the tier's *current* model by reference. If the
  admin later changes the tier, that chat stays on the old model until its
  level changes or a new chat starts.

### Code review instructions

- `apps/relay/js/core.js` `openOptions`; `js/chat.js` `openModelPicker`; the
  composer's `sync`.

## Step 8: the bling models on slop.f

The user expected pi's new bling models (for example `bling/q4`, Qwen4
35B-A3B) in Relay's picker. Fixing that took two server-side changes and no
change to Relay's code:
- slop.f loads pi's model catalog only at startup, so it needed a restart.
- bling's API is plain HTTP on a LAN address, which geppetto's outbound-URL
  guard refuses. bling now has an HTTPS address on the tailnet.

### Prompt Context

**User prompts (verbatim):**
- "ok don't you see the bling moels on there, like qwen4 q4 ? they should be
  in pi now"
- "ok restart it"
- the pasted Relay error ("model: connection base URL policy: http scheme is
  not allowed (runtime_error)") with "where is that coming from?"
- "you can use its tailscale name or i think bling.scapegoat.dev or something?"
- "ok"
- "i started it"

### What I did

- slop.f's journal showed "Pi models ready (Geppetto): 61" at its Dec 13 start.
  `~/.pi/agent/models.json` changed on Dec 14 at 20:12, and a server started
  later listed 67. With the user's OK: `systemctl --user restart
  slop-f.service`, which loaded 67, and all five apps answered 200.
- Traced the error:
  - `geppetto/pkg/security/outbound_url.go` refuses `http` (and private or
    loopback IPs) unless allowed;
  - pi's `bindConnection` allows them only with `pi.WithLocalProviders()`;
  - slop's `pkg/host/host.go` never passes that option (only tests do), and
    `slop.yaml` has no setting for it.
- Both suggested names resolve to bling's Tailscale IP, 100.117.186.55, which
  the guard allows (100.64/10 is not "private"). But nothing served there: the
  API (`lunatic-local`) listens only on 192.168.0.93:18672, and bling had no
  `tailscale serve`.
- With the user's OK I tried `tailscale serve` over SSH. It was refused
  ("serve config denied"), and sudo on bling needs a password, so the user ran
  `sudo tailscale serve --bg --https=443 http://192.168.0.93:18672`.
- `https://bling.tail879302.ts.net/v1/models` returned 200 (`["q4"]`) after the
  first certificate fetch.
- Backed up `~/.pi/agent/models.json` to
  `models.json.bak-2026-12-14-bling-https`. Then replaced bling's `baseUrl` in
  both places it occurs (the provider, and a per-model override on `q4`).
  `diff` shows only those two lines changed.
- Restarted slop-f.service (67 models, all apps 200).
- Verified on the local pi server, which reads the same file:
  - `widgets@bling/q4`: done in 45 s;
  - `table@bling/q4:low`: done in 49 s;
  - every tool call `ok`, no page errors.

### What didn't work

- `tailscale serve` as the user: `sending serve config: Access denied: serve
  config denied`. On bling, `sudo -n true` gives "a password is required", so
  that step was left to the user.
- The first HTTPS request failed verification (`ssl_verify=1`) while Tailscale
  fetched the certificate. The next try returned 200.
- The old URL appeared twice in `models.json`. I stopped and inspected before
  replacing; both were bling's.

### What I learned

- `bling.scapegoat.dev` resolves to the same Tailscale IP, but the `tailscale
  serve` certificate covers only `bling.tail879302.ts.net`, so that is the
  name to use.
- A model can be in `limits().models` and still fail at call time: the URL
  policy is checked when the connection is bound, not when the catalog is
  listed.

### What should be done in the future

- slop could have an admin opt-in, `pi.local_providers`, that passes
  `pi.WithLocalProviders()`, for LAN providers without HTTPS.
- slop.f reloads pi's catalog only on restart. A reload (signal or admin verb)
  would avoid restarts.

## Step 9: the code review on PR #70

The Codex review on PR #70 (at a43f36d4) raised three findings: one P1 and two
P2. All three were real, and all three are fixed. Each has a regression check
in the fake e2e, and each check fails on the previous code. Commit 32fa9da1,
live on slop.f (rev 116).

### Prompt Context

**User prompt (verbatim):** "address the code review issues found on the PR
as well"

**Assistant interpretation:** fix every finding of the PR review, with tests.

### What I did

- Read the findings: `gh api repos/go-go-golems/slop-computer/pulls/70/comments`.
- **P1, `store.js` `loadMsgs`:** it set `c.loaded = true` before its query
  returned. A send in that window appended to the empty `c.msgs`, saved itself
  as `msgs/<chat>.0` over the stored first message, and was then dropped when
  the load replaced `c.msgs`.
  - Fix: one in-flight load promise per chat (`c._loadingMsgs`), and `loaded`
    set only after success.
  - `sendUser` on a persisted, unloaded chat waits for the load, then sends.
    If the load fails, it keeps the attachments, says so and sends nothing.
    If storage is off, it doesn't loop.
- **P2, `chat.js` `clearChat`:** `stopChat` only starts cancelling, so
  `finishRun`'s `ST.saveMsg` (and debounced saves) wrote deleted documents
  back.
  - Fix: `ST.saveMsg` skips a message that is no longer in `c.msgs`.
  - Clear also empties `c.queue`.
- **P2, `views.js` artifact Diff:** the previous version was requested only
  inside `if (typeof v.code !== 'string')`. After a reload, Preview had loaded
  the current version, so Diff never asked for the previous one.
  - Fix: request it whenever Diff needs it.
- e2e checks (fake engine), 44/44:
  - 9i: Clear during a 4 s run leaves 0 message documents;
  - after the reload: a send to the unloaded chat waits, keeps both turns
    (40 → 42), stored message 0 is unchanged, and all 42 are stored;
  - Diff of a two-version artifact renders after the reload.

### What worked

- Stashing only `apps/relay/js` and rerunning showed all five new checks
  failing on the old code (39/44):
  - "1 message documents left";
  - "40 → 40";
  - stored message 0 had become "sent before its messages loaded";
  - "40 stored, 42 expected";
  - Diff never rendered.

### What didn't work

- The first version of the early-send check passed for the wrong reason. The
  test chat was in front before the reload, so boot loaded it. Its count
  check failed ("40 → 42" but `early` was true). The test now leaves another
  chat in front, and records "loaded when sent: false".

### What warrants a second pair of eyes

- `saveMsg`'s `c.msgs.includes(m)` guard also covers a message removed any
  other way. Nothing removes single messages today.

### Code review instructions

- `apps/relay/js/store.js` `loadMsgs` and `saveMsg`; `agent.js` `sendUser`;
  `chat.js` `clearChat`; `views.js` artifact `draw`.
- e2e sections 9i and 10 in `scripts/05-relay-e2e/e2e-fake.mjs`.
