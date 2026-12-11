---
Title: Diary
Ticket: SLOP-015
Status: active
Topics:
    - desktop
    - architecture
    - runtime
    - apps
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: pkg/doors/pages/assets/shell.js
      Note: message switch and frame checks read in Step 1
    - Path: web/runtime/src/transport.ts
      Note: ask/post to the shell read in Step 1
    - Path: pkg/appverbs/appverbs.go
      Note: the app-verbs precedent read in Step 1
ExternalSources: []
Summary: "Chronological record of the SLOP-015 research and design: what was read, which facts shaped the design, the review pass and the delivery."
LastUpdated: 2026-12-11T10:40:00-05:00
WhatFor: "Reconstructing how the desktop JS API design was researched and which evidence backs it."
WhenToUse: "Before implementing SLOP-015, or when a claim in the guide needs its evidence."
---

# Diary

## Goal

This diary records how the Desktop JS API guide (design-doc/01) was
researched, written, reviewed and delivered.

## Step 1: Research the extension points and write the guide

The request was to turn the earlier examples of a fluent desktop API
into an intern-level design guide in a new ticket, and to upload it to
the reMarkable. Before designing anything I traced how a capability
works end to end today (manifest parsing, the per-view grant, the
runtime's `use()`, the shell), how app code already runs outside the
server (app verbs), how a client can follow a store without a new
channel (`log.wait`), and how credentials can be narrowed (delegate
limits). Each of these became a part of the design.

I then wrote the guide, reread it as a newcomer, took review notes,
and revised. The review found three factual errors in the draft (an
actor example that calls `use()` inside an action, window routes as
sub-paths, and "Electron menus are immutable") and one gap (how goja
evaluates an ES module).

### Prompt Context

**User prompt (verbatim):** "Ok, create a new docmgr ticket and Create a
detailed analysis / design / implementation guide that is for a new
intern, explaining all the parts of the system needed to understand what
it is, with prose paragraphs and bullet points and pseudocode and
diagrams and api references and file references. It should be very clear
and technical. Store in the ticket and upload to remarkable."

Earlier request this builds on (verbatim): "Ok, we want to expose JS
modules JS APIs to slop computer app (like the use(agent) stuff etc...),
but for OS / Desktop level features: - menu bar - system tray - windows -
opening files - drag drop - icon status - keyboard shortcut registration
- etc... Create a JS API based on a fluent builder pattern around a core
grammar of composable components that can be customized with lambdas
(that can be run at build time, but also at runtime depending on the
component / grammar), with an IR / DAG pattern, or a more direct one
(say, mutations) if used for runtime stuff like an agent interacting
with the environment. You don't need to build your own parser or
interpreter, JS even if not sandboxed is fine. The JS can define
parameters (sliders, etc...). Implementation can use proxy objects to
return better diagnostics when the API is used improperly. You can use
"fragments" to extend individual components methods / attributes.
Output only examples, from simple to complex, on how to manage this."

**Assistant interpretation:** Create ticket SLOP-015 and a design guide
for the desktop capability sketched in the examples: grammar, builder,
proxies, lambda phases, IR/DAG, live mutations, fragments, parameters,
agents; grounded in slop's actual extension points; uploaded to the
reMarkable.
**Inferred user intent:** A design an intern can implement, consistent
with how slop already works, before any code is written.
**Commit (code):** none (design only); the ticket is committed with
this step.

### What I did

- `docmgr ticket create-ticket --ticket SLOP-015 …`, a design doc and
  this diary.
- Read: `pkg/doc/topics/20-page-runtime.md` (how a page gets
  `window.claude`, the shell, the capability table),
  `29-capability-downloads.md`, `40-actors.md` (module shape, actions),
  `41-using-app-verbs.md`, `10-building-apps.md` ("three places run
  app code").
- Read code: `web/runtime/src/index.ts` (`use()` dispatch),
  `transport.ts` (`post`, `ask`, view secret), `caps.ts` (`downloads`
  via `ask`), `pkg/doors/pages/assets/shell.js` (`fromFrame`, the
  message switch, `frame.src = view.url + location.hash`),
  `pkg/rt/manifest.go` (`ContractCaps`, `ParseManifest`),
  `pkg/apps/manifest.go` (`Slop.Verbs`), `pkg/appverbs/appverbs.go`
  (`Fetch`, goja runtime), `pkg/doors/pages/views.go` (`grantedCaps`,
  `viewOut`, `rt.View`), `pkg/policy/policy.go` (`PolicyCaps`),
  `pkg/store/turn.go` (`Commit`, `Change`), `pkg/access/principal.go`
  (`Limits`), `pkg/doors/pages/actors.go:312` (actor HTML CSP),
  `pkg/tscompile/tscompile.go` (profiles).
- Checked verbs with the built binary: `./slop verbs | grep …`
  (`log.wait`, `docs.*`, `delegate.new`, `app.tools`),
  `./slop log wait --help`, `./slop delegate new --help`,
  `./slop mount set --help --long-help` (param mounts take `--type`).
- Wrote the guide (17 sections), reviewed it, revised, checked
  code-block widths (`awk '/^```/{c=!c; next} c && length($0)>62'`).

### Why

- The design reuses existing mechanisms wherever one exists: the
  shell's `ask` path (as `downloads` does) for pages, app verbs'
  fetch-per-snapshot model for desktop files, documents plus
  `log.wait` for actor-to-desktop state, delegate limits for the
  installation's credential, `tscompile` for ES modules in goja. Each
  avoids a new server channel or a new trust mechanism.

### What worked

- Facts that decided the design, each from the code:
  - `ContractCaps` is a closed list and an unknown name breaks the app
    (`pkg/rt/manifest.go:70`): adding `desktop` there is necessary.
  - `grantedCaps` already gates by policy cells (`v.Policy["assets"]`)
    and role (`artifact`: `v.Role == admin`): the desktop rule fits.
  - The shell checks `e.source` and `e.origin` against its frame and
    the sandbox suffix (`shell.js:68`), and already mediates
    `download` and `confirm`: the desktop bridge is one more case.
  - `viewOut` carries `target`, `app` and `caps`, so the shell can
    name the store a message came from.
  - Actor HTML responses get `sandbox; default-src 'none'`
    (`actors.go:312`): no app code runs at the top of the live origin,
    so a preload limited to that origin is not reachable by apps.
  - `log.wait` returns commits with `changes[].kind/key/op`: a host
    can follow `desktop/state/*` documents with no new endpoint.
  - `access.Limits` has `Stores` and `MaxLevel`: one delegate per
    installation, limited to its store.

### What didn't work

- My first revision script stopped on an assertion:

  ```
  AssertionError: Slop Desktop bundles the same source with esbuild.
  goja supports `Prox
  ```

  The paragraph wraps after "Slop Desktop" in the file, so the
  pattern did not match. The script asserts every pattern before
  writing, so nothing was half-applied; I reran it with the correct
  line break.

### What I learned

- Review notes (before revising):
  1. Correction: the Notes actor example called `use('sql')` inside an
     action; actors take modules at load time (`40-actors.md`,
     "modules are taken at load time").
  2. Correction: `.page('/quick')` cannot be a sub-path; the shell
     loads `view.url + location.hash`, so routes are fragments.
  3. Correction: Electron menu items' `enabled`, `checked` and
     `visible` can change in place; only labels, accelerators and
     structure need a rebuild.
  4. Gap: how goja evaluates `export default` (answer:
     `pkg/tscompile`'s Actor profile, esbuild to CommonJS).
  5. Gap: section 8.5 used a `level` option that 6.1 did not define.
- The first examples needed several refinements against the real
  system; they are listed in the guide's section 16.3 rather than
  silently changed.

### What was tricky to build

- Where `desktop.js` runs. The page is untrusted and transient, the
  actor is a server-side turn machine without timers, and the server
  may serve several machines. Only the desktop host is always present
  and owns native objects, which decided D1; one utility process per
  installation (D3) keeps a misbehaving app from stalling the tray.

### What warrants a second pair of eyes

- The shell preload (9.2) changes SLOP-014's "no preload in the slop
  window" rule. The argument that apps cannot reach it rests on
  (a) preloads not running in subframes and (b) no app script at the
  top of the live origin. Both should be re-verified when implementing.
- `desktop.js` runs unsandboxed by design (the request allows it); the
  consent dialog is the boundary. Reviewers should agree with that
  before phase 3.

### What should be done in the future

- Implement phases 1–7 (tasks in the ticket).

### Code review instructions

- Read the guide's sections 5 (concepts), 7.5 (IR), 9.2 (bridge) and
  12 (security) first.

### Technical details

- Ticket: `ttmp/2026/12/11/SLOP-015--desktop-js-api-a-fluent-composable-grammar-for-os-level-features-in-slop-apps/`.

## Step 2: Deliver to the reMarkable

A routine delivery: the guide went up as one PDF with a two-level table
of contents, and the ticket was committed.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Upload the stored guide.
**Inferred user intent:** Read the guide on the tablet.
**Commit (code):** the commit that adds this entry (see the git log).

### What I did

- `remarquee upload bundle <guide> --name "SLOP-015 Desktop JS API
  design guide" --remote-dir /ai/2026/12/11/SLOP-015 --toc-depth 2
  --non-interactive`

### Why

- The ticket-aware destination keeps it next to the date of the work.

### What worked

- `OK: uploaded SLOP-015 Desktop JS API design guide.pdf ->
  /ai/2026/12/11/SLOP-015` (cloud delivery; device sync not checked).

### What didn't work

- No failures observed.

### What I learned

- N/A.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- N/A.

### What should be done in the future

- Re-upload under a new name when the guide changes (no `--force`, to
  keep annotations).

### Code review instructions

- N/A.

### Technical details

- Destination: `/ai/2026/12/11/SLOP-015/SLOP-015 Desktop JS API design
  guide`.
