---
Title: 'Review: the page runtime, admin and sandbox frontends, and the apps'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:11.286121251-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: the page runtime, admin and sandbox frontends, and the apps

## Scope and method

Revision: `d16fc496` (main after PR #65).

**Read in full:** the page runtime's sources `web/runtime/src/*.ts` (index,
types, transport, util, limits, url, caps, consent, static, query, diff, db,
room, sample, agent; the copied `chatapp/` client only skimmed),
`web/runtime/build.mjs`, `web/build-stamp.mjs`, `web/runtime/test/*.ts`,
`web/runtime/conformance/` (app and runner), the shell
`pkg/doors/pages/assets/shell.js`, `web/admin/{build.mjs,src/main.jsx,api.js,api-app.js}`,
`web/sandbox/{README.md,build.mjs}` and the head of `src/host.js`, the
`Makefile`'s frontend targets, `scripts/deploy-apps.sh`, the help pages
`20-page-runtime`, `27-capability-comments`, and the API tables of
`21`–`31`, `11-app-manifest` (rules and example), `12-building-an-app-playbook`
(sections 8–9), `doc/claude-apis/README.md`.

**Server side read to check the runtime against:** `pkg/doors/pages/sandbox.go`
(boot data, injection, `/_rt/*` routes), `preview.go`, `views.go`
(`grantedCaps`, `hello`, `viewEvents`, `publish`, `rpcTable`, `viewRPC`,
`permissionStates`), `live.go` (shell page, `/_site/*`), `rtassets.go`,
`pkg/caps/db/db.go` (`Write`), `pkg/registry/documents.go` (`Write`),
`pkg/rt/{manifest.go,rules.go,space.go}`, `pkg/apps/manifest.go`.

**Apps sampled** (about 96,000 lines in `apps/`, most of it built or vendored;
I did not read it all): `apps/examples/*` in full; `apps/chat` (actor, page,
README, tests); `apps/workshop` (headers, action list); `apps/backoffice`;
`apps/reports-home`; the catalog kit `apps/catalog/kit/views.js` and
`catalog-list`; the boot code of `apps/pinboard` and the README and manifest
of `apps/grove`; only banners and sizes of `apps/bench` (built from
`web/bench`) and `apps/upstream`. A shell loop gave each app's README /
manifest / actor / tests and last-change date.

**Ran:**
- `cd web/runtime && node --test --experimental-strip-types --experimental-test-module-mocks test/*.test.ts`: 32 pass (node 24, no install needed).
- `node --test` on `apps/chat/test/chat.test.js` (15 pass), each `apps/pinboard/test/*.test.js` (45 pass), `apps/grove/test/ops.test.cjs` (33 pass).
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run 'TestBuildOutputsFresh|TestLimitsMatchRuntime|TestAppTypes'`: ok.
- Two throwaway tests outside the tree: a scripted-transport test of `db.ts` (`/tmp/claude-1000/slop3-040-frontend.E19n/registry-patch.test.ts`, mocks `transport.ts` as `test/db.test.ts` does), and a Go overlay test of the db rules (`go test -overlay … ./pkg/rt -run TestReviewSelfLevelOnSelfRule`).
- Not run: `make conformance` (needs Playwright and a server), `web/sandbox` and `web/bench` tests (their `node_modules` are not installed; installing writes into the tree).

## How it works

### Purpose and place

Everything an app author touches in the browser is in this area. An app's
HTML pages run in an iframe on a per-store **sandbox origin**; the page
runtime (`window.claude`) is injected into every app page and is the page's
only way to reach the server. Around the frame, the **shell** (a small page
on the live host) signs people in, opens a **view** (one open page of one
store for one person, with a secret), and answers the questions a page may
not answer for itself (save a file, allow a change). The same repository
also holds four other frontends whose build output is committed and embedded
or pushed: the back office (`web/admin`), the bench (`web/bench`), the eval
sandbox (`web/sandbox`) and the apps under `apps/`.

| Source | Built into | Served or used by |
| --- | --- | --- |
| `web/runtime` (TypeScript) | `pkg/doors/pages/assets/claude.js` and `pkg/apptypes/page.d.ts` (`make runtime`) | injected into every app page (`sandbox.go:260` `inject`); `page.d.ts` is returned by `app.types` / `slop types` |
| `pkg/doors/pages/assets/shell.js`, `shell.css` | hand-written | the live host's shell page (`live.go:687` template) |
| `pkg/doors/pages/assets/bridge.js` | hand-written | inspect previews (`preview.go:107`), with a one-line `window.claude` stub |
| `web/bench` | `apps/bench/{app.js,index.html,sandbox.js,checker.js}` and `pkg/doors/pages/assets/probe.js` (`make bench`) | the bench app; `probe.js` in dev embeds (`sandbox.go:222`) |
| `web/admin` (React) | `pkg/doors/office/admin/{app.js,styles.css}` and `apps/backoffice/{app.js,styles.css}` (`make admin`) | `/admin` on the main host, and the back office app at `/office` |
| `web/sandbox` | `apps/grove/sandbox/{worker.js,host.js}` (`make sandbox`) | Grove's in-page assistant (QuickJS in a Worker) |

Every committed output starts with a stamp, the hash of its package's
`build.mjs`, lockfile and `src/` (`web/build-stamp.mjs`), and
`TestBuildOutputsFresh` (`pkg/host/buildstamp_test.go:57`) fails when a
source changed without a rebuild. So `go build` needs no Node, and a stale
output fails `go test`. This works well.

### Frames, origins and messages

```
 live host (apps.example)                       sandbox origin s<hex>.<sandbox host>
 ┌───────────────────────────────┐               ┌──────────────────────────────────────┐
 │ shell page (live.go:687)      │  postMessage  │ app page  /v/<snapshot>/index.html   │
 │ shell.js                      │◄─────────────►│ <script id=slop-boot> {mode:"app",…} │
 │  /_site/me, /_site/views,     │  {slop:1,…}   │ claude.js  (window.claude)           │
 │  /_site/confirm, /_site/…     │               │   fetch /_rt/events  (SSE, Bearer)   │
 │  (cookie, same origin)        │               │   fetch /_rt/rpc     (JSON, Bearer)  │
 └───────────────────────────────┘               │   /_rt/assets, /_rt/sample, /_rt/agent│
                                                 └──────────────────────────────────────┘
```

- The server inserts `<script type="application/json" id="slop-boot">` and
  `<script src="/_slop/claude.js?v=…">` first in the page's `<head>`
  (`sandbox.go:212`, `:260`). Boot data: `{mode: "app", parentOrigin,
  runtime: {target, app, version, caps}}`.
- The shell `POST`s `/_site/views` (`shell.js:92` `open`), gets `{view,
  secret, url, origin, level, caps}`, sets the iframe's `src`, and hands the
  secret over by `postMessage` when the page says `hello` (`shell.js:73`
  `give`). The secret never travels in a URL; the runtime sends it as a
  bearer token and never sends cookies (`transport.ts:190`, `:330`).
- Messages from page to shell (`shell.js:206-254`): `hello`, `renew`,
  `consent`, `download`, `confirm`, `compose`, `permissions`, `signin`,
  `reload`, `reopen`, `hash`. Shell to page: `view` (the secret), the reply
  to an `ask` (same `id`), and `hash`. Each side checks the other's origin
  and `source` (`transport.ts:92`, `shell.js:68`). This protocol is not
  written down anywhere except in these two files.

### The runtime's modules

`claude.js` is one IIFE bundled by esbuild from `web/runtime/src/index.ts`.

- `index.ts`: `window.claude = Object.freeze({use})` (`:70`). `use(name)`
  (`:56`) memoizes one promise per name, resolves after a macrotask, never
  rejects, and calls `resolve` (`:17`), which waits for `connect()`, then
  maps the name to a namespace if the view's hello lists it in `caps`.
- `transport.ts`: reads the boot data (`:33`); `connect()` (`:288`) posts
  `hello` to the shell and waits up to 10 s for the secret and 15 s for the
  stream's `hello` event; `startStream` (`:180`) runs one fetch-based SSE
  reader with resume (`?after=<rev>&remote=<key:rev,…>`) and backoff;
  `dispatch` (`:245`) handles `hello`, `doc`, `revoked`, `access`, `reload`
  and re-emits everything else; `rpc` (`:321`) posts `{method, args, key}`
  to `/_rt/rpc`, with an idempotency key on every method not in `absolute`
  (`:309`), one network retry and one renewal on 401; `request` (`:359`) is
  the raw variant for assets, sample and agent.
- `consent.ts`: the `permissions` namespace and a `Grant` per capability.
- `caps.ts`: `user`, `comments`, `assets`, `downloads`, `artifact`, `slop`,
  `files`.
- `db.ts` (with `query.ts` and `diff.ts`, ported from `pkg/rt/query.go`
  and `diff.go`, both checked against shared vectors in `pkg/rt/testdata`):
  refs, optimistic writes, subscriptions with a local mirror per listener.
- `room.ts` (lobby and named rooms, presence), `sample.ts` (one streamed
  model call, page tools posted back), `agent.ts` (server-held agent
  sessions over pinocchio's chatapp client, copied into `src/chatapp` by
  `sync-chatapp.mjs` and checked by `test/chatapp-copy.test.ts`).
- `url.ts`: mirrors the page's `#fragment` into the shell's address bar.
- `types.ts`: declarations only; `build.mjs` emits them, renamed under
  `slop:page/…`, into `pkg/apptypes/page.d.ts`.

What a page can get from `claude.use(name)`: `db`, `user`, `room`,
`assets`, `downloads`, `files`, `artifact` (alias `self`), `sample`,
`agent`, `slop` (always), `permissions` (always, even outside a shell).
The server decides per view in `grantedCaps` (`views.go:98`); `comments`
and `mcp` are never granted. The help page `slop help page-runtime`
(`pkg/doc/topics/20-page-runtime.md`) describes this accurately; I found no
documented page method that the runtime lacks.

### A page writes a document, end to end

`await db.doc("notes/n1").set({text: "hi"})` in a page:

1. `docRef` (`db.ts:433`) checks the path (`util.ts` `checkPath`: even
   segment count, segment grammar, limits shared with `pkg/rt/limits.go`).
   `set` runs `checkBody` (`db.ts:345`: plain object, 256 KiB, depth 32).
2. `write` (`db.ts:389`) waits for `connect()`, puts the new body in
   `pending` and calls `redeliver`, so every subscription covering the path
   sees it at once with `metadata.hasPendingWrites: true`.
3. `serial` (`db.ts:113`) queues the write behind earlier writes of the same
   path. If the runtime knows an earlier body (`known`) and the structural
   diff is at most a quarter of the body, it sends `db.write` with
   `op: "patch", base: <version>`; otherwise `writeRPC` (`db.ts:377`) sends
   `op: "set"` and, on `confirmation_required`, asks the shell (`confirm`)
   and repeats.
4. `rpc` (`transport.ts:321`) posts to `/_rt/rpc` on the sandbox origin with
   the view secret and a fresh key.
5. `viewRPC` (`views.go:623`) finds the view by secret, looks the method up
   in `rpcTable` (`views.go:585`), checks the capability is granted and the
   action's floor (`viewMay`), and runs `rpcDBWrite` (`views.go:763`) once
   per key (`s.rt.once.do`).
6. `capsdb.DB.Write` (`pkg/caps/db/db.go:287`) routes the page path (its own
   store, an alias, or `_stores/<id>/…`), applies the db rules, and commits
   one turn (`St.Do`); a registry document instead runs the registry verb
   (`pkg/registry/documents.go:232`).
7. The commit reaches `publish` (`views.go:526`), which sends it to the
   store's views, with a patch instead of the body when small. Each view's
   `viewEvents` loop (`views.go:294`) filters it through the read rules
   (`pageDocs`, `space.go:70`) and writes an SSE `doc` event.
8. In the page, `dispatch` emits `doc`; `db.ts`'s handler (`:236`) applies
   it to each covering listener's mirror (`intoMirror`), and `deliver`
   (`:169`) recomputes the query locally and calls `onSnapshot` callbacks.
   When the RPC returns, `write` drops the pending overlay.

```mermaid
sequenceDiagram
  participant P as page code
  participant R as claude.js (db.ts, transport.ts)
  participant S as pages door (views.go)
  participant C as caps/db + store
  P->>R: doc.set(body)
  R->>R: pending overlay → onSnapshot(hasPendingWrites)
  R->>S: POST /_rt/rpc {db.write, set|patch, key}
  S->>C: DB.Write → turn → commit
  C-->>S: publish(commit)
  S-->>R: SSE doc {path, version, body|patch}
  R->>P: onSnapshot(confirmed)
  S-->>R: {result: {version, rev}}
```

### The other frontends, briefly

- **Back office** (`web/admin`): one React UI where every button is a verb.
  `api.js` calls `/api/v1/<verb>` with the session cookie and CSRF token;
  `build.mjs --app` swaps in `api-app.js`, which calls the app actor's single
  `verb` action, which calls the trusted `system` module as the visitor
  (`apps/backoffice/actor.js`). Both builds are committed.
- **Eval sandbox** (`web/sandbox`): QuickJS compiled to WebAssembly inside a
  Worker; the page's `QuickSandbox.create({prelude, call, limits})` decides
  every call the code makes. Its README is the best-written frontend README
  in the repository.
- **Apps** (`apps/`): 24 top-level directories plus `examples/` (3) and
  `upstream/` (2). They fall into groups: platform tools (`workshop`,
  `bench`, `backoffice`, `blocks-site`), full apps with help pages
  (`chat`, `pinboard`, `grove`), small list pages (`pinboard-home`,
  `reports-home`), one showcase in 15 directories (`catalog` with the shared
  kit, eleven static `catalog-*` views, and the live `catalog-data`,
  `catalog-curator` and `catalog-shelf`),
  examples, and two unmodified claude.ai artifacts with build scripts.

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | wrong | medium | S | `set` after `get` on a registry document is sent as a patch, which the registry refuses |
| 2 | wrong | medium | S | `make conformance` fails by construction: it tests comments, which slop never grants, and carries v2 files |
| 3 | remove | medium | S | The runtime's static mode (`static.ts`) is v2's player mode; no v3 code emits it |
| 4 | remove | medium | S | Comments and `room.sendToClaudeSession` client code calls methods the server does not have |
| 5 | complexity | low | S | The consent machinery (runtime, shell, server route) never runs: every capability starts `granted` |
| 6 | legacy | medium | S | `capabilities.slop.permissions` validates v2 management-API names, stores them, and nothing reads them |
| 7 | legacy | low | S | claude.ai compatibility stubs no app uses: `use("self")`, `artifact.metadata`, `slop.subscribeUrl`, invented asset quotas |
| 8 | confusing | low | S | v2 vocabulary in the runtime and shell comments ("in the Workshop", "the old tool API") |
| 9 | docs | medium | S | `slop help app-manifest`'s complete example gives nobody access to `notes/{self}`; its `self` rule claim is false |
| 10 | docs | medium | S | `files.download` "the page never sees the bytes / executables cannot be saved" is enforced only inside the page |
| 11 | confusing | medium | M | Nothing says which apps ship: the deploy script, the help pages and the README name different sets |
| 12 | refactor | medium | S | The catalog views hard-code the staging origin; only a ticket script deploys them correctly |
| 13 | refactor | medium | S | About 180 node tests (runtime, sandbox, bench, apps) are never run by CI or `make test` |
| 14 | complexity | low | M | The back office exists twice (`/admin` built in, `/office` app) from one source |
| 15 | refactor | low | S | Three SSE parsers in one runtime bundle |
| 16 | confusing | low | S | `web/runtime` uses pnpm, CI installs it with npm, the other web packages use npm |

### 1. `set` after `get` on a registry document is sent as a patch, which the registry refuses

- **Category:** wrong. **Severity:** medium (latent: needs an app with `capabilities.db.stores: "admin"`; no shipped app writes `_stores/<id>/_grants|_bindings|_llm` from a page). **Effort:** S.
- **Evidence:** `web/runtime/src/db.ts:400-413`: when the runtime knows the document's body (any earlier `get`, subscription or write put it in `known`) and the diff is small, `set` sends `rpc("db.write", {op: "patch", …})` directly and only catches `conflict_base`. Registry documents are routed to `pkg/registry/documents.go:232` `Write`, which accepts only `set`, `update`, `delete`: `return 0, errf("invalid_argument", "the registry takes set, update and delete")` (`:245`). The patch branch also bypasses `writeRPC` (`db.ts:377`), so even an accepted patch would never reach the shell's confirmation loop.
- **Scenario (verified with a scripted transport, not a server):** page reads `db.doc("_stores/s1/_grants/p_1").get()` (body ~230 bytes), then `set({...data, role: "admin"})`. RPC calls: `[["db.get",""],["db.write","patch"]]`; the shell is never asked; the promise rejects `invalid_argument: the registry takes set, update and delete`. The same write without a prior read goes through `writeRPC` and the confirmation dialog. Test: `/tmp/claude-1000/slop3-040-frontend.E19n/registry-patch.test.ts` (mocks `src/transport.ts` the way `web/runtime/test/db.test.ts` does).
- **Suggestion:** never send patches for `_stores/…` and `_people/…` paths (the runtime can tell from the path), and send patches through the same confirmation loop as `writeRPC`. Add the scenario to `web/runtime/test/db.test.ts`.

### 2. `make conformance` fails by construction

- **Category:** wrong. **Severity:** medium (the README advertises it as how the runtime is checked in a browser). **Effort:** S.
- **Evidence:** `web/runtime/conformance/app/index.html:178-186` runs "comments: create, reply, resolve" and "an empty comment rejects invalid" on `await claude.use("comments")`, but `grantedCaps` (`pkg/doors/pages/views.go:98-145`) has no `comments` case, so `use("comments")` is `null` and both checks throw. The app also carries v2 files: `conformance/app/.slop/artifact.json` (`{"server": "http://localhost:18140", "artifact": "rt-conformance", "base": 2}`, not read by any v3 code: `grep -rn 'artifact\.json' pkg cmd` finds nothing) and `"kind": "page"` in `app.json` (not a field of `pkg/apps/manifest.go:21-39`). The check label "files and mcp resolve null (not served)" (`index.html:43`) is stale since `files` is served (SLOP3-008), and `run.mjs:11` says it "accepts the shell's consent dialogs", which never appear (finding 5). The directory has not changed since `e9ae7b30` (P2b) apart from a move. Verified by reading; not run (needs Playwright and a server).
- **Suggestion:** drop the comments checks and the v2 files, add `files`, `slop`, `sample` and `agent` checks, and either run it in CI against `serve --local` or delete it and point the README at `web/runtime/test` and the `pkg/host` end-to-end tests.

### 3. The runtime's static mode is v2's player mode

- **Category:** remove. **Severity:** medium (dead branch at the top of every `use()`, a 57-line module, and a `Boot` type that describes fields no server sends). **Effort:** S.
- **Evidence:** `web/runtime/src/index.ts:18-22` branches on `boot.mode === "static"` to `staticDb`/`staticUser` (`static.ts`, "players on the public site … db.json"). The only producers of boot data are `sandbox.go:212` (`mode: "app"`) and `preview.go:108` (`mode: "preview"`, which loads no runtime). `git log -G'"mode":\s*"static"|"mode": "static"' --all -- '*.go'` finds only v2 commits; v2's `ModeStatic = "static" // an app read-only from a saved db.json (players)` was deleted in `73c4c119` ("Remove slop v2"). `Boot.runtime.docs` and `Boot.version` (`transport.ts:10-11`) are read nowhere else.
- **Suggestion:** delete `static.ts`, the branch, and the unused `Boot` fields; `boot.mode` then only distinguishes "app" from "not in a shell".

### 4. Comments and `room.sendToClaudeSession` client code calls methods the server does not have

- **Category:** remove. **Severity:** medium (about 90 lines of runtime that cannot run, and `page.d.ts` tells TypeScript apps they exist). **Effort:** S.
- **Evidence:** the runtime sends `comments.create`, `comments.reply`, `comments.resolve` (also used for `delete`), `comments.sendToClaude` (`caps.ts:135-184`) and `room.sendToClaudeSession` (`room.ts:227-231`). `rpcTable` (`views.go:585-612`) has none of them (an unknown method answers `capability_removed`, `views.go:638-640`), and `comments` is never granted, so `index.ts:36-37` is unreachable. `room.canSendToClaudeSession` is a server stub returning `false` (`views.go:601`), which the lobby passes through although its type says `Promise<string>` (`room.ts:43`, `:233`); the help page documents the `false` (`26-capability-room.md:220`). The shell's `compose` handler (`shell.js:240`) and the `comments` text in its consent dialog (`shell.js:204`) serve the same dead path. Generated types advertise all of it: `pkg/apptypes/page.d.ts:857` (`sendToClaudeSession`), `:936` (`comments: Comments`). Even against a server with comments, `comments.delete` would not delete: it sends `comments.resolve` (`caps.ts:171-173`).
- **Suggestion:** keep accepting `comments` in `app.json` (claude.ai pages declare it; `27-capability-comments.md` explains the `null`), but delete the client implementation, the `compose` handler, `sendToClaudeSession`, and make `canSendToClaudeSession` resolve a string or disappear. Remove `comments` from `Capabilities` in `types.ts:19`, or type it `null`.

### 5. The consent machinery never runs

- **Category:** complexity. **Severity:** low. **Effort:** S.
- **Evidence:** the server reports every granted capability as `"granted"` (`permissionStates`, `views.go:1065-1071`), so `consent.ts`'s `request` (`:22`) never finds a `"prompt"` state, the shell's consent dialog (`shell.js:213-220`) never opens, and the route it would post to is a no-op: `case op == "consent" … httpx.JSON(w, 200, map[string]any{"ok": true})` (`live.go:339-340`). `permissions.state` is in `rpcTable` (`views.go:610`) but the runtime never calls it (only `pkg/host/one_principal_test.go:19` does). Three tests (`web/runtime/test/consent.test.ts`) guard the naming discipline of `Grant` objects for this unused path. The help page is honest about it (`20-page-runtime.md`: "every capability the server grants is reported granted from the start, so no consent dialog appears").
- **Suggestion:** decide whether per-viewer consent is planned. If not, reduce `permissions` to reporting the granted list and delete the `Grant` plumbing, the shell's `consent` case and the server route; if it is, record the design and keep the code behind it. Either way, delete the unused `permissions.state` RPC.

### 6. `capabilities.slop.permissions` validates v2 management-API names and nothing reads them

- **Category:** legacy. **Severity:** medium (an app author can break an app with a field that does nothing). **Effort:** S.
- **Evidence:** `pkg/rt/manifest.go:180-193` `SlopPermissions` lists `artifacts:read`, `versions:read`, `versions:push`, `routes:read`, `routes:write`, `threads:read`, `threads:write`, `events:read`: v2's artifacts, versions and routes (README: "v3 … replaced v2 (artifacts, versions, routes …)"). `ParseManifest` checks each name and stores them in `Caps.Permission` (`:157-163`); `grep -rn --include='*.go' '\.Permission\b' pkg cmd` finds only that assignment and one test (`pkg/rt/core_test.go:210`). An unknown name breaks the app. Docs: `24-capability-slop.md:40-49` ("checked but **grants nothing**: leave it out"). Related leftovers: the comment `caps.ts:264-266` ("the old tool API, same-origin through /_rt/api/"; no `/_rt/api` exists), and `pkg/rt/manifest.go:11`, `:48`, `:55` naming the manifest `slop.json` (the `:55` error cannot surface, since `apps.Parse` unmarshals the same bytes first, `pkg/apps/manifest.go:87-92`).
- **Suggestion:** delete `SlopPermissions`, `Caps.Permission` and the `slop.permissions` parsing (ignore the field like any unknown field, or reject it with "not used in v3"), drop the docs paragraph, and fix the comments.

### 7. claude.ai compatibility stubs that no app uses

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence:** `use("self")` is mapped to `artifact` (`index.ts:27`; documented as "an old name", `20-page-runtime.md`); it is not in the 0.2.75 guides of `doc/claude-apis/` (`grep -n '"self"' doc/claude-apis/*.md`: nothing). `artifact.metadata` returns `{id, title: id, type: null}` for any id (`caps.ts:255-259`). `slop.subscribeUrl()` reads `caps.slop.subscribeUrl` (`caps.ts:327`), which `grantedCaps` never sets (`views.go:143` `out["slop"] = map[string]any{}`); the docs say `""` in this version. `assets.list()` reports `maxFiles: 1000, maxBytes: 1 << 30` (`caps.ts:203`), figures the server neither sends nor enforces (`rtassets.go:124`). Peers and room messages carry `isMe` and an identical `sameTab` (`room.ts:74`, `:96`). `grep` over `apps/` (excluding built and vendored files) and `web/runtime/conformance` finds no caller of `use("self")`, `metadata(`, or `subscribeUrl`.
- **Suggestion:** remove `self`, `metadata`, `subscribeUrl`; report asset usage without invented ceilings (or have the server send real ones). Keep only what the claude.ai contract that Blocks and Pinup rely on requires.

### 8. v2 vocabulary in the runtime and shell comments

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `index.ts:77-81`: "In the Workshop, connect at boot … the shell opened a view for this page already" guards `boot.mode === "app"`, which is every app page in any shell (the Workshop is now one app). `transport.ts:285-286`: "null when this page has no view (not in the Workshop, …)". `shell.js:1`: "ported from slop-computer SLOP-011" (this is slop-computer). `shell.js:148-149`: "Owners give view or interact; more is for admins in the Workshop" (admins use the CLI or the back office). `caps.ts:264-266` (finding 6).
- **Suggestion:** reword to "a page in a shell" and drop the references.

### 9. `slop help app-manifest`'s complete example gives nobody access to `notes/{self}`

- **Category:** docs. **Severity:** medium (it is the page's flagship example; the mistake it teaches is silent). **Effort:** S.
- **Evidence:** `pkg/doc/topics/11-app-manifest.md:55` `{ "path": "notes/{self}", "read": "self", "write": "self" }` under `notes` at `admin`/`admin`, and `:148-150`: "`self` (nobody holds it: only a `{self}` rule below can meet it)". The code never meets `self`: `pkg/rt/rules.go:162-163` `func meets(have, need Level) bool { return need != LevelSelf && have >= need }`. Verified with an overlay test (`CompileRules` of those two rules, then `CanRead`/`CanWrite("notes/usr_1", "usr_1", lv)`): `read=false write=false` at view, interact, admin and owner. `21-capability-db.md:102-108` states the behavior correctly ("The level `self` is one nobody holds"). The level `self` and the path variable `{self}` share a word with opposite meanings (only the actor / exactly this viewer), which is how the example went wrong.
- **Suggestion:** change the example to `{ "path": "notes/{self}", "read": "interact", "write": "interact" }` (or whatever was meant), fix `:149`, and consider renaming the level (`actor` or `none`) so it cannot be read as "the viewer themselves".

### 10. `files.download`'s safety claims are enforced only inside the page

- **Category:** docs. **Severity:** medium (a security-shaped claim). **Effort:** S.
- **Evidence:** `28-capability-files.md:186-191`: "The page never sees the bytes. Executables and scripts cannot be saved: paths ending in `.exe … .js` reject `bad_request` before anything is read." The implementation runs in the page's own JavaScript realm: `files().download` calls `read` (which returns the bytes as a `Uint8Array`) and checks `blockedDownload` (`caps.ts:338`, `:372-390`) before posting the blob to the shell. The shell's handler (`shell.js:221-229`) checks only `m.data instanceof Blob`, shows `m.filename`, and saves it; it re-checks neither extension nor size. So app code can call `files.read` itself, or post `{slop: 1, type: "download", filename: "x.exe", data}` to the parent directly. The app iframe has no `sandbox` attribute (`live.go:687`). The same holds for `downloads.save`'s extension list and 50 MiB cap (`caps.ts:218-238`; `29-capability-downloads.md:146` says correctly that these checks "run in the page"). Verified by reading; not run in a browser.
- **Suggestion:** move the extension, size and filename checks into `shell.js` (the side the page cannot change), and reword the files page: the viewer's confirmation is the only boundary; the page can read any file `files.read` can.

### 11. Nothing says which apps ship

- **Category:** confusing. **Severity:** medium (a newcomer cannot tell core apps from experiments). **Effort:** M.
- **Evidence:** `scripts/deploy-apps.sh:35-72` installs `workshop`, `backoffice`, `bench`, `blocks-site`, Blocks, Pinup and the three examples. Help pages exist for `pinboard`, `grove` and `chat` (`pkg/doc/applications/01-03`), none of which the script installs. `README.md:35` names "the Workshop, the back office as an app (`/office`) and `blocks-site`, which ship with slop". The playbook says "An app that ships with slop gets a help page … plus a short `apps/<app>/README.md`" (`12-building-an-app-playbook.md:301-307`), yet `workshop`, `bench`, `backoffice` and `blocks-site` have neither. Of the 24 top-level app directories in `apps/` (besides `examples/` and `upstream/`), 15 are one showcase (the SLOP3-015/018 catalog), 12 of them without `app.json` (static pages on a static host). The README's `web/` rows (`README.md:38-39`) also omit `web/bench` and `web/sandbox`. `reports-home` reads the undocumented `?parent=` query of its frame URL (`apps/reports-home/index.html`).
- **Suggestion:** add `apps/README.md` that classifies every directory (ships / example / showcase / test fixture) and how each is deployed; group the catalog under `apps/catalog/` (or `apps/showcase/`); make the playbook's rule match what is true.

### 12. The catalog views hard-code the staging origin

- **Category:** refactor. **Severity:** medium (pushing these directories as documented elsewhere gives pages that read another server's data). **Effort:** S.
- **Evidence:** 12 occurrences of `https://apps.slop.yolo.scapegoat.dev` / `https://site.slop.yolo.scapegoat.dev` in `apps/catalog*` (e.g. `apps/catalog/kit/views.js:21` `const API = (meta catalog-api || "https://apps.slop.yolo.scapegoat.dev/catalog/api")`, `catalog-shelf/index.html:130`, `catalog-agents/index.html:61`). The kit's comment says "The deploy writes the live host it deploys to in place of slop.yolo's": that deploy is `ttmp/2026/11/06/SLOP3-015…/scripts/02-deploy.py:148-156` (byte replacement), not in `scripts/` or the Makefile. The views also load the kit from an absolute `/catalog/kit/…`, so they work only when the catalog store is mounted at `/catalog`.
- **Suggestion:** move the deploy into `scripts/` (or a Make target), and have the pages find the API from configuration the server provides (a mount-relative path, or a read alias) instead of a staging default.

### 13. About 180 node tests are never run by CI or `make test`

- **Category:** refactor. **Severity:** medium (changes to the runtime's transport, db mirror or agent client are guarded only by tests nobody runs automatically). **Effort:** S.
- **Evidence:** CI runs `make test-ci` (`.github/workflows/publish-image.yaml`, `test_command: make test-ci`), which installs TypeScript and runs `go test`. No Go test runs `node --test` (`grep -rn --include='*_test.go' -E 'exec.Command\("node'` finds only `pkg/host/apptypes_test.go`, which runs `tsc`). Not run anywhere automatically: `web/runtime/test` (32 tests, incl. the resume and keyed-retry tests and the chatapp copy check), `web/sandbox/test` and `web/bench/test` (57 `test(` calls between them; not run by me, their dependencies are not installed), `apps/chat/test` (15), `apps/pinboard/test` (45), `apps/grove/test` (33). The 125 I ran pass today.
- **Suggestion:** a `make test-js` target that runs them (Node 24 runs the TypeScript tests without an install), called from `test-ci`.

### 14. The back office exists twice

- **Category:** complexity. **Severity:** low (uncertain: there may be a reason to keep both). **Effort:** M.
- **Evidence:** `make admin` builds `web/admin` into `pkg/doors/office/admin/` (served at `/admin`, verbs over `/api/v1`) and `apps/backoffice/` (an app at `/office`, verbs through the actor's trusted `system` module; `web/admin/build.mjs:19-21` swaps `api.js` for `api-app.js`). Both outputs are committed (173 KB JS + 79 KB CSS each) and stamped; `deploy-apps.sh:38-40` installs the app version too (mounted at `/office`). `apps/backoffice/actor.js:7` says to mount it at `/admin`, the script mounts it at `/office`.
- **Suggestion:** keep one. The built-in one is needed to bootstrap a server; the app version mainly demonstrates the `system` module, which a smaller example could show.

### 15. Three SSE parsers in one runtime bundle

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `transport.ts:203-228`, `sample.ts:104-121` and `chatapp/session.ts:78-95` (`readSSE`, exported) each split on `\n\n` and collect `event:`/`data:` lines. `sample.ts:121` parses without a `try`, so one malformed event ends the call as an `upstream_error`, while `transport.ts:221-225` skips it.
- **Suggestion:** use the chatapp client's `readSSE` in `transport.ts` and `sample.ts`.

### 16. Mixed package managers

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `web/runtime` has `pnpm-lock.yaml` and `make runtime` runs `pnpm install --frozen-lockfile`; `make test-ci` installs the same package with `npm install --no-save --no-package-lock` (a `package-lock.json` would change the source stamp). `web/admin`, `web/bench`, `web/sandbox` and `apps/upstream/pinup/vendor` use npm and `package-lock.json`.
- **Suggestion:** use npm everywhere (or pnpm everywhere), so one command and one lockfile format build every frontend.

## What a newcomer needs

**Read these three apps first, in this order.**
1. `apps/examples/guestbook` (85 lines): one page, one actor, `db` subscriptions, an action with `requires`, the `user` capability, and an `await` that ends a turn.
2. `apps/examples/journal` (230 lines): the actor features: `sql` migrations, a reactor on `table:posts`, an hourly alarm, a public HTTP route, `room.emit`.
3. `apps/chat` (~960 lines with tests): a complete, small, tested app with a README, a help page (`slop help chat`) and a tutorial (`pkg/doc/tutorials/05-tutorial-chat-app.md`): shared rules in `chat.js` used by page, actor and tests; db rules with `write: "self"`; a DOM-free controller (`createRoom`) tested with fakes; the guest-claim reactor.

Avoid starting with `pinboard`, `grove`, `bench` or the catalog: they are large or showcase-specific.

**What I needed and no page told me:**
- The frame and message protocol in one place: the boot data fields, the page↔shell message types and who answers each (`hello`, `view`, `renew`, `consent`, `download`, `confirm`, `compose`, `permissions`, `signin`, `reload`, `reopen`, `hash`), the `/_site/*` calls the shell makes, and the `/_rt/*` endpoints with the bearer secret. Today only `transport.ts` and `shell.js` say it.
- The runtime's RPC method table as the real contract: each `claude.use` method → RPC name → server handler (`views.go:585`) → capability package. A table like that would have exposed findings 1, 4 and 5 at once.
- Which frontend sources build into which committed files, and that `TestBuildOutputsFresh` enforces it. It is in `Makefile` comments and `web/build-stamp.mjs`; the README's `web/` rows cover two of the four packages.
- How to test runtime changes without a server: Node 24 runs `web/runtime/test/*.ts` directly, and `mock.module` on `src/transport.ts` scripts the server (the pattern of `test/db.test.ts`). Also: `node --test` needs a file, not a directory (the playbook mentions this).
- Which apps are core, which are examples, and which are showcases (finding 11).
- That a page runs in an unsandboxed cross-origin iframe, so page-side checks are conveniences, not boundaries (finding 10).

**Pages that already do this well:** `slop help page-runtime` (accurate, complete, with a troubleshooting table), `slop help capability-db`, `slop help capability-comments` (an honest "not served" page with a working alternative), `slop help building-an-app-playbook` (sections 8–9 on testing), `web/sandbox/README.md`, `doc/claude-apis/README.md`.

## Open questions

- Is the Workshop app (SLOP3-002, last changed 2026-11-16) superseded by the bench (SLOP3-022/023)? Both are admin tools over the `workshop` module with review threads and previews. I did not use either in a browser.
- Is per-viewer consent (finding 5) planned, and where would its state live?
- Who deploys `chat`, `pinboard`, `grove`, `pinboard-home` and `reports-home`, and where? `scripts/reports/README.md` covers `reports-home`; I found no script for the others.
- Does the browser let the unsandboxed cross-origin app iframe start a download by itself (an `<a download>` on a blob URL)? If so, the `downloads` dialog is a courtesy, not a gate, whatever the shell checks.
- `use()` memoizes a `null` when the shell does not answer within 10 s (`transport.ts:293`, `index.ts:58-66`), and `connect()` memoizes that too; a page on a slow first load keeps `null` capabilities after the view arrives. The docs state the memoization; whether a late view should retry is a design choice I did not settle.
