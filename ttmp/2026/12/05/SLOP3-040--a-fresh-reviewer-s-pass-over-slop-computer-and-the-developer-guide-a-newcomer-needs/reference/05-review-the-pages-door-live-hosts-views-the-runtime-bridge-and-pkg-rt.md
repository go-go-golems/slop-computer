---
Title: 'Review: the pages door (live hosts, views, the runtime bridge) and pkg/rt'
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
Summary: "Fresh review of pkg/doors/pages and pkg/rt: how hosts, views, the runtime bridge and access layers work (with a traced db.write), 13 findings (two high: /_s/ on sandbox origins runs any public store HTML; actor HTML on live mounts is unsandboxed and can answer confirmations), and what a newcomer needs."
LastUpdated: 2026-12-05T21:40:03.354099285-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: the pages door (live hosts, views, the runtime bridge) and pkg/rt

## Scope and method

**Read in full (non-test):** all 23 files of `pkg/doors/pages` (5,304 lines), `pkg/doors/pages/agent/{agent,meter}.go` (436 lines), all 9 files of `pkg/rt` (1,726 lines). **Read for the other side of a protocol or a claim:** `pkg/caps/db/db.go` (the db capability the door delegates to), `pkg/caps/room/room.go` (Join), `pkg/actor/manager.go:742-860` (`Serve`, `toRes`), `pkg/host/host.go:160-250` (wiring, `trustedDefaults`), `pkg/authz/actions.go`, `pkg/commands/{mounts,stores}.go` (who may mount and create), `pkg/doors/pages/assets/shell.js`, `web/runtime/src/{transport,consent,db,room}.ts`, the help pages `20-page-runtime`, `21-capability-db`, `24-capability-slop`, `25-capability-user`, `27-capability-comments`, `40-actors`, and `doc/design/slop-v3.md` §10 and appendix E.

**Ran:**
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/rt/ ./pkg/doors/pages/... -count=1` (ok) and `go vet` on the same packages (clean).
- Six verification tests, added with `go test -overlay` so no file in the repository changed (tests in `/tmp/claude-1000/pages-review.WoUL/`): `TestReviewActorHTMLOnLiveHost`, `TestReviewSlopReadPrivate`, `TestReviewStoreFilesOnSandboxOrigin`, `TestReviewAcquireError`, `TestReviewOpenAnswerPermissions` (package `host`, using the harness) and `TestReviewRoomLimit` (package `rt`). Results are quoted in the findings; the diary (`reference/13-diary-pages-reviewer.md`, step 2) has the commands.
- The shared `deadcode`, `golangci-lint` and `staticcheck` outputs have nothing for these packages, so unused code below was found by grep (commands given per finding).

Revision: `d16fc496`.

## How it works

### Purpose and place

The pages door is the part of the server that browsers talk to when they use an app, as opposed to the main host's API, CLI and MCP doors. It answers four kinds of host, which `pkg/host/host.go` dispatches by `cfg.HostKind(r.Host)`:

| Host | Entry point | What it serves | Credentials it reads |
| --- | --- | --- | --- |
| main | `Door.MainRoutes` (`door.go:116`) | only `GET /auth/handoff`, the start of a live-host sign-in | the main-host session (`web.Sessions.Principal`) |
| live (site) | `Door.ServeLive` → `serveLive` (`live.go:155`) | the **shell** page at mount paths, actor HTTP routes on mounts, `/_site/*` calls from the shell, `/_s/` store files, `/_slop/` embedded assets | the per-host site cookie `__Host-slop_site` (SameSite=Strict, HttpOnly); on mounts whose API policy enables `apiToken`, a bearer token instead |
| static | `Door.ServeStatic` → `serveStatic` (`site.go:68`) | a mounted store's app files as a plain website, actor routes, `/_s/` | none: everything runs as an anonymous visitor |
| sandbox | `Door.ServeSandbox` → `serveSandbox` (`sandbox.go:75`) | one origin per store+app, `s<20 hex>.<sandbox host>`: the app's pages with the runtime injected, the runtime bridge `/_rt/*`, uploads `/_blob/<id>`; also preview origins `p<label>` and embed addresses `/e/<token>/…` | the **view secret** (`Authorization: Bearer slv_…`) only; no cookies |

A **mount** (registry row: host, path pattern, store or `:param`, type, create-app, alias template, optional API policy) maps a path on a live or static host to a store; `resolve` (`site.go:39`) finds the longest matching mount, the store, its row and what it runs (`kernel.Running`).

What the door calls: `kernel.Kernel` (stores, access decisions, `Running`, `Rules`), `identity.Accounts` (sessions, guests, handoffs, sandbox labels, `Resume` of a view's credential), `registry.Registry` (mounts, grants, invites, bindings, previews), `actor.Manager` (actions, HTTP routes, visitors), `policy.Governance` (policy cells), `pkg/caps/{db,room,sample}` (the capabilities' implementations), `llm` (sampling and the ledger), `verbs.Confirmations`. What calls it: `pkg/host` builds it (`host.go:186-205`), dispatches hosts to it, calls `Tick` every minute, `ReviewPerson` on billing changes (`host/billing.go:26`), and hands `Embed/RenewEmbed/CloseEmbed` and `Rooms()` to the actors door. The kernel's commit hook (`K.Subscribe(s.publish)`) and the system database's listener (`Sys.Listen(followSystem)`) feed it changes (`door.go:77-101`).

`pkg/rt` is a leaf library with no I/O. It holds the contract's vocabulary and the in-memory view registry: levels and db rules (`rules.go`), path validation and the private-path rule (`paths.go`), manifest capability parsing (`manifest.go`), queries (`query.go`), body limits and merge (`body.go`), the JSON diff used for patch sync (`diff.go`), the path space of aliases and `_stores` (`space.go`), the contract's numeric limits (`limits.go`, mirrored by `web/runtime/src/limits.ts` and checked by a test), and `View`/`Registry` (`views.go`).

### Main types

- `pages.Door` (`door.go:36-73`): the composition root. Exported fields are injected by the host; `New` (`door.go:77`) builds the private state: `rt *rtState` (views registry, server key, db leases, the idempotency cache, embed addresses; `views.go:40-50`), `reg *registry.Docs` (the registry served as documents under `_stores`/`_people`), `db *capsdb.DB` (the db capability with `dbHost` as its host), `rooms *caproom.Rooms`, `samples` (sample calls in flight), the agent service (built lazily), and an HTTP rate `limiter` for API mounts.
- `rt.View` (`rt/views.go:38-82`): one open page of one store for one person. It carries `ID`, `Secret`, `Target` (the store), `App`, `Version`, `User`, `Cred` (an `access.Ref` to the session or delegate it was opened with, resumed on every call), `Role` (audience), `Level`, `Caps` (the parsed manifest), `Policy` (the app's policy cells for that audience, frozen at open), `Space` (aliases and `_stores` reach, frozen at open), `Epoch` (the system epoch the decision was made at), and private stream state: one buffered channel (512), subscriptions, rooms, emit bucket and `remote` (cursors for other stores the view follows). Views live only in memory; a restart ends them and the shell reopens.
- `rt.Registry` (`rt/views.go:321-507`): views by id and by secret, plus a one-hour memory of why a view closed (`Why`). `Sweep` closes views that expired (`ViewTTL` 1 h), never connected (15 s) or lost their stream (2 min).
- `rt.Space` / `rt.Target` (`rt/space.go`): a page path resolves to a store, a path in it, whether it is the holder store (`Own`), a level ceiling (`Cap`) and whether it is a registry document. `Space.PagePaths` is the inverse used by the stream.
- `rt.Rules` (`rt/rules.go`): compiled manifest db rules; `Need` gives the read and write levels for a path (deeper rules override, `{self}` matches the viewer's id), `CanRead`/`CanWrite` add the `data/users/<id>/` privacy rule (`paths.go:49`).
- `rt.Caps` (`rt/manifest.go:28-39`): what an app version declares.
- `capsdb.DB`, `capsdb.Route`, `capsdb.Reader` (`pkg/caps/db/db.go`): resolve a path for a view, read, query, write, and map committed documents back to page paths. The page door and the actor runtime share it.
- `viewOut` (`views.go:148-155`): the answer to opening a view: the view, its secret, the frame URL and origin, the level, the granted capabilities.
- `rtFail` (`views.go:63-68`): a protocol error with a contract code; `dbErr`, `regErr`, `roomErr`, `actorFail` convert the capability packages' errors into it.

### Access is decided in five layers

1. **At open** (`openView`, `views.go:159`): `K.Access.Can(p, store, view)`, the running app must be pushed and usable, and the view freezes level, audience, policy cells and path space. A view needs a resumable credential (`p.Ref()`), so anonymous visitors are given a guest id first (`siteOpenView`, `live.go:282-298`).
2. **On every call** (`viewOf`, `views.go:240`): the secret must be live, the request must come to that store's own sandbox origin (`originStore` context value set in `serveSandbox`), the credential must still resume (signing out or revoking a delegate closes the view), and `confirm` (`live.go:620`) re-decides access when the system epoch moved since the last decision (`recheck`, `live.go:642`, closes the view on any change of level, audience, policy cells, aliases or levels on followed stores).
3. **Per method** (`viewRPC`, `views.go:623`): the method must exist in `rpcTable`, its capability must be in `grantedCaps(v)` (`views.go:98`: declared, and for assets/sample/agent/artifact also level, sign-in and policy), and `viewMay` checks the method's `authz.Action` floor against the view's level (`views.go:617`).
4. **Per path** (`capsdb.Route`/`WriteRoute`): the path space's ceiling, `min(viewer level, ceiling)`, the target store's rules, and for writes a fresh `K.Access.Decide` that returns a store permit capped at that level and labelled `app@version`.
5. **Asynchronously**: `followSystem` (`registry.go:57`) reads the system log after each system write and rechecks views of stores, people and apps that moved; `Tick` rechecks every view each minute (`review.go:25`), so subscription periods and comps that end are noticed.

### Trace: a page writes a document

`await (await claude.use('db')).doc('notes/n1').set({text: 'hi'})` in an app page framed by the shell:

1. The runtime (`web/runtime/src/db.ts`) sends `db.write {path, op:"set", body}`; if it knows the previous body and a patch is at most a quarter of it, it sends `op:"patch"` with `base` instead. `transport.ts:323-332` adds a random `key` (writes are not in the `absolute` set) and POSTs `/_rt/rpc` on the page's own origin with `Authorization: Bearer slv_…`.
2. `host.go` sees a sandbox host and calls `Door.ServeSandbox`. `serveSandbox` (`sandbox.go:75`) splits the label off the host, looks it up (`People.Origin`, a row written by `sandboxURL` when the view was opened), puts the store id in the request context and routes `/_rt/rpc` to `viewRPC`.
3. `viewRPC` (`views.go:623`) calls `viewOf`: `Registry.Lookup(secret)` (rejects expired), origin-store check, `resumeView` (`actors.go:31`, `People.Resume(ref)`), `confirm` (epoch). It reads at most 256 KiB + 64 KiB, finds `db.write` in `rpcTable` (`views.go:585`), checks `grantedCaps(v)["db"]` and `viewMay(v, authz.DocWrite)`.
4. Because the call has a key of at most 64 bytes, it runs through `onceCache.do` (`once.go:34`) keyed by (store, person, key) with a detached two-minute context: a resend after a network error waits for and receives the first result.
5. `rpcDBWrite` → `dbWrite` → `capsdb.DB.Write` (`db.go:287`): `Route` resolves `notes/n1` with `v.Space.Resolve` (`rt/space.go:77`) to the holder store (`Own`, ceiling owner); `WriteRoute` (`db.go:262`) checks `Rules.CanWrite` at `min(v.Level, ceiling)` and asks `K.Access.Decide(viewer, write)` for a permit, capped and labelled.
6. `rt.ParseBody` enforces a JSON object of at most 256 KiB and depth 32; `st.Do(permit, turn)` runs one store turn: read the current document, check `ifVersion`, then `SetDoc` (or `UpdateDoc`, the patch applied with `rt.Apply`, or `DeleteDoc`). The commit gets a rev; the answer is `{version, rev}`.
7. The kernel calls `Door.publish` (`views.go:526`) with the commit. For each document change over 512 bytes it computes `rt.Diff(prev, body)` and sends a patch instead when it is at most a quarter of the body. It hands the `rt.Out` to every view whose target is this store or that follows it (`Registry.Reaching`, `rt/views.go:415`) with `View.Send` (non-blocking; a full queue closes the stream, and the runtime reconnects with `?after=`).
8. Each view's stream goroutine (`viewEvents`, `views.go:294`) receives it. If the rev skips ahead it catches up from the table (`DocsSince`); otherwise `pageDocs` (`space.go:72`) asks `capsdb.Reader.PagePaths` for the page paths that show this document, that the view subscribed to (`View.Wants`) and that the viewer may read, and writes an SSE `event: doc` per path, with `rev` only on the commit's last document so a resume point never splits a commit.

```mermaid
sequenceDiagram
  participant P as page (sandbox origin s<label>)
  participant H as pkg/host
  participant D as pages.Door
  participant C as caps/db
  participant K as kernel/store
  P->>H: POST /_rt/rpc {method:"db.write", key} Bearer slv_…
  H->>D: ServeSandbox
  D->>D: serveSandbox: label → (store, app); viewRPC
  D->>D: viewOf: Lookup secret, origin check, Resume credential, confirm(epoch)
  D->>D: rpcTable, grantedCaps, viewMay(DocWrite), onceCache
  D->>C: DB.Write(view, in)
  C->>C: Space.Resolve → Route; Rules.CanWrite; Access.Decide → permit
  C->>K: st.Do(permit, SetDoc)
  K-->>C: commit rev
  C-->>D: {version, rev}
  D-->>P: 200 {result:{version, rev}}
  K-)D: publish(commit)
  D-)D: Registry.Reaching → View.Send(rt.Out)
  D-->>P: (open GET /_rt/events) event: doc {path, version, body|patch, rev}
```

### The live host and sign-in

The shell (`serveShell`, `live.go:692`; `assets/shell.js`) is a small top-level page at every mount path. It calls `/_site/me`, `POST /_site/views {path, invite}` to open a view, frames the returned sandbox URL, and hands the frame the secret by `postMessage` (never in a URL). It renews the secret every 45 minutes (`POST /_site/views/<id>/renew`, which rechecks access and extends `Expires`; the secret itself does not change), shows sharing (`/_site/access`, `/_site/grants`, `/_site/invites`), confirmation dialogs (`/_site/confirm/<id>`) and download prompts outside the app's frame. Every `/_site/*` call except login and callback must be same-origin (`sameOrigin`, `live.go:130`: `Sec-Fetch-Site`, `Origin`, JSON content type). Independently, `sitePrincipal` (`live.go:86`) treats any unsafe cross-origin request as anonymous, because sandbox origins can be same-site with the live host.

Sign-in is a handoff from the main host: `GET /_site/login` sets a Lax state cookie holding `state.guest.hmac` and redirects to `main/auth/handoff?host&return&state`; the main host (signed-in sessions only, never delegates) creates a one-time code bound to host, return path and state and redirects to `live/_site/callback?code=`; the callback takes the code, checks the state against the cookie and creates a site session that remembers the guest the browser was (`FromGuest`). That guest's private documents and grants can then be claimed (`/_site/claim`, `siteinvites.go`).

### The rest, briefly

- **Static hosts** (`site.go:68`): files of the store's app at a snapshot, with cache classes derived from facts in `storebytes.go` (public/private × moving/immutable/no-store), client-side routing fallback, `notFound` page, and actor routes as an anonymous visitor.
- **Store bytes** (`storebytes.go`): `writeStoreBytes` is the single writer of store-file responses; on trusted hosts (main, live) and for uploads anywhere it adds `CSP: sandbox` and `Content-Disposition: attachment` for non-media. `code.go` serves `.ts/.tsx` compiled and injects import maps into HTML on page routes.
- **Actor HTTP routes and API mounts** (`actors.go:168-324`, `apichain.go`, `apitoken.go`, `cors.go`): on a mount, a matching actor route answers before the shell. A mount with an API policy runs a fixed middleware chain (rate limit, CORS, methods, body size, bearer token, per-visitor rate limit) before the actor is built, then filters the response (types, headers, size; HTML sandboxed). Without a policy the actor's response is sent as it is.
- **Capabilities served by the door:** `db.*` (via `caps/db`), `room.*` (via `caps/room`), `user.*` (`views.go:945-1061`), `assets.*` and `artifact.publish` (`rtassets.go`), `files.*` (`rtfiles.go`), `slop.call/read/stores` (`actors.go`, `storesrpc.go`), `sample` as its own streamed endpoint `/_rt/sample` (`sample.go`), `agent` as pinocchio's chat API at `/_rt/agent` (`agent.go`, `agent/`), uploads at `POST /_rt/assets`.
- **Previews and embeds:** `preview.go` serves an inspect preview on its own `p<label>` origin while the requesting credential still resumes; `embed.go` lets a tool app trusted with the workshop module open a view of another store framed by the tool's own sandbox origin.
- **Registry documents:** `registry.go` serves the registry as documents and keeps live registry subscriptions current from the system log.

### Which files are central

| Central (every page uses them) | Used by specific features | Peripheral |
| --- | --- | --- |
| `door.go`, `live.go` (shell, session, handoff, view open, access recheck), `views.go` (view lifecycle, stream, RPC dispatch), `sandbox.go`, `space.go` (glue to `caps/db`), `once.go`, `storebytes.go`, `registry.go` (system-log follower), `review.go` | `site.go` (static hosts), `code.go` (TypeScript pages), `rtassets.go`, `rtfiles.go`, `sample.go`, `agent.go`, `actors.go` (slop.* and actor routes), `siteinvites.go` (share links, claims), `storesrpc.go` (`slop.stores.list`), `apichain.go`/`apitoken.go`/`cors.go` (only mounts with an API policy) | `preview.go` (tool previews, `preview.new` verb), `embed.go` (the workshop module's bench) |

### Is one package the right shape?

It works, but the files are not organized by the seams that exist. There are five:

1. **The site layer**: the live host's own HTTP API and session (`live.go` minus the view parts, `siteinvites.go`, the handoff). It knows cookies and the shell; nothing else does.
2. **The runtime bridge**: views, the stream, RPC dispatch, idempotency, rechecks (`views.go:1-690`, `once.go`, `review.go`, `registry.go`'s follower, `live.go:592-679`). This is the natural home of most of `pkg/rt/views.go` too.
3. **Page adapters of capabilities**: the argument decoding and error mapping for each capability (`views.go:684-1134` for db/user/rooms, `rtassets.go`, `rtfiles.go`, `sample.go`, `agent.go`, `actors.go:53-151`, `storesrpc.go`). The implementations already moved to `pkg/caps/*`; the adapters stayed.
4. **Serving bytes**: `site.go`, `sandbox.go`, `storebytes.go`, `code.go`, `preview.go`, `embed.go`.
5. **The actor HTTP gateway**: `actors.go:153-385`, `apichain.go`, `apitoken.go`, `cors.go`. It is the HTTP API door of an app and has nothing to do with pages.

The two god files are `views.go` (1,134 lines: lifecycle, stream, dispatch, db wrappers, user, rooms) and `live.go` (746 lines: cookies, principal, handoff, sharing, view open, rechecks, the shell template, confirmations).

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | wrong | high | S | `/_s/` on a sandbox origin runs any public store's HTML on another store's origin (member-controlled) |
| 2 | wrong | high | S | Actor routes on a live mount without an API policy serve unsandboxed HTML and pass `Set-Cookie` on the session origin; an app can answer its own confirmation |
| 3 | wrong | medium | S | `slop.read` reads the viewer's private documents in other stores and ignores the alias's level ceiling |
| 4 | legacy | medium | S | The consent flow is inert end to end: the server always reports `granted`; the `/consent` endpoint does nothing |
| 5 | docs | medium | M | The design doc's view protocol (§10.5, appendix E) describes endpoints, methods and events that do not exist |
| 6 | refactor | medium | L | One 23-file package with two god files; five seams named above |
| 7 | legacy | low | S | v2 leftovers in `pkg/rt`: `slop.permissions` (checked, grants nothing), write-only `Caps` fields, `View.Perms`, `Out.Change`, `View.Subs` |
| 8 | refactor | low | S | `RunMethod` duplicates `viewRPC`'s checks for one benchmark; `rpcTable` rebuilt per call; one-line wrappers; `viewPermit` duplicates `capsdb.WriteRoute` |
| 9 | wrong | low | S | `db.acquire` with `data` answers `unavailable` where `db.write` answers `invalid_argument` |
| 10 | wrong | low | S | A view can join `MaxRooms + 1` named rooms |
| 11 | confusing | low | S | Stale and misplaced comments: `rt`'s package doc, "P6" notes, `viewOf`'s doc on `closedMsg`, `agent.View.App` holds a store id |
| 12 | refactor | low | S | One HMAC key for public sandbox labels and secret sign-in state MACs, same input shape, no domain separation |
| 13 | complexity | low | M | Every commit and every minute's review scans all open views |

### 1. `/_s/` on a sandbox origin runs any public store's HTML on another store's origin

- **Category:** wrong. **Severity:** high. **Effort:** S.
- **Evidence:** `sandbox.go:123-125` serves `/_s/<any store>/<ref>/<path>` on every sandbox origin as the anonymous visitor; `writeStoreBytes` (`storebytes.go:104-109`) adds `CSP: sandbox` and `attachment` only on trusted hosts or for the `assets` zone, so a tree file of another store is served as a live page. The help page promises the opposite: "Each store and app pair has its own origin, so one app's pages cannot read another's cookies or storage" (`pkg/doc/topics/20-page-runtime.md`, "The page runs inside a frame", item 2); so does the design (`slop-v3.md` §10: "Pages always run on their store's own origin").
- **Scenario (verified by running `TestReviewStoreFilesOnSandboxOrigin`):** a member (bob, no admin rights) runs `store.new bobpub`, pushes `evil.html` (no `app.json`, so no code right is needed), and grants `@guest view`. `GET http://sa1903b9a7f5ec3e53e69.sbx.localhost:18399/_s/bobpub/main/evil.html`, where that host is the sandbox origin of another store's app (the victim's frame URL in the same test is `http://sa1903b9a7f5ec3e53e69.sbx.localhost:18399/v/1/…`), answered `200`, `text/html; charset=utf-8`, no CSP, no `Content-Disposition`. A link to that URL runs bob's script with the victim store's `localStorage` and IndexedDB. Not verified in a browser, but following from the same-origin policy: the script can also `window.open` the victim app's live mount and reach the app frame (`popup.frames[0]`, same origin), whose runtime holds the visitor's view, and act as them (read and write documents, call actions, sample on their budget). The shell sets no `Cross-Origin-Opener-Policy` that would cut that reference.
- **Suggestion:** on sandbox origins, serve `/_s/` only for the origin's own store (and the stores its aliases share), or always with the trusted-host headers (`CSP: sandbox; default-src 'none'`, attachment for non-media). Subresource loads such as `<script src="/_s/kit/3/kit.js">` keep working under the second option. Add the test above as a regression test.

### 2. Actor routes on a live mount without an API policy serve unsandboxed HTML and pass `Set-Cookie`

- **Category:** wrong. **Severity:** high (medium if every app mounted on a live host is fully trusted, see below). **Effort:** S.
- **Evidence:** `actors.go:287-313`: without an API policy, `html` stays false and every actor header is copied (`w.Header().Set(k, v)`), including `Set-Cookie`; HTML gets `CSP: sandbox` only when `api != nil`. The live host's default CSP is only `frame-ancestors 'none'` (`host/host.go:246-249`). Comments elsewhere promise what this breaks: `storebytes.go:92-95` "Pages run only from a store's tree on the static and sandbox hosts, which hold no sessions"; `live.go:716-719` (`siteConfirm`) "The shell runs outside the app's frame, so the app can neither draw nor answer this dialog".
- **Scenario (verified by running `TestReviewActorHTMLOnLiveHost`):** an actor route `'GET /p': {level:'public', run: () => ({html:'<script>fetch("/_site/me")</script>', headers:{'Set-Cookie':'slop_site=chosen; Path=/'}})}` on a plain live mount answered `200 text/html`, CSP `frame-ancestors 'none'`, `Set-Cookie: slop_site=chosen; Path=/`. Consequences, by reading: (a) a script in that page runs with the visitor's site session, so its `fetch('/_site/confirm/<id>', {method:'POST'})` carries `Sec-Fetch-Site: same-origin` and the right `Origin`, passes `sameOrigin` (`live.go:130-141`) and approves a pending confirmation (`live.go:733-743`). The app learns the confirmation id from its own failed call (`rtFail.Confirm` is sent to the page, `views.go:672-674`), so an app trusted with the `system` module can approve the governance write the confirmation exists to stop, if it gets the person to load one of its routes within the two minutes; (b) the actor can set `__Host-slop_site` and so sign the visitor in as another person; (c) any escaping bug in a route that renders user content as HTML runs with the visitor's session. `apps/blocks-site/actor.js:193-226` renders pages from a source store's blocks this way, on a live `:id` mount (`pkg/host/blocks_site_publish_test.go:23`).
- **Why not "critical":** actor code can only be pushed with the code right, which only platform admins hold (`authz.CodePush` is `Admin: true`, `pkg/authz/actions.go:65`; `store/files.go:541`). The risk is apps an admin installed but does not fully trust, and XSS, not members' code.
- **Suggestion:** treat live mounts without a policy like API mounts on the two points that matter: send `CSP: sandbox` (plus `default-src 'none'` unless the mount opts in) on actor HTML on live hosts and drop `Set-Cookie` and CSP headers from actors everywhere on trusted hosts. Apps that want full pages on a live host should serve them from their tree through the shell, or from a static host.

### 3. `slop.read` reads the viewer's private documents in other stores and ignores the alias's level

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `actors.go:97-123`: `rpcSlopRead` opens the bound store with the viewer's principal and reads with `rules.CanRead(path, p.ID(), d.Level)`, which lets a person read their own `data/users/<id>/…` (`rt/rules.go` `CanRead` with `privateOwner`). The db path refuses exactly that: `rt/space.go:145-157` ("Another store's private documents (data/users/<id>/…) are not reachable: only that person may read them, and only through that store's own app, so an app reaching in cannot read them on their behalf"), and `21-capability-db.md` says "Another store's `data/users/…` documents are never reachable either way." `slop.read` is a third way. It also reads at the viewer's full level on the target (`d.Level`), where a prefix alias caps at the binding's `--level`; `24-capability-slop.md` documents the full level, so that half is by design, but it means the alias level is not the bound it looks like.
- **Scenario (verified by running `TestReviewSlopReadPrivate`):** store `crm` holds `data/users/<guest>/prefs = {secret:1}`; app store `dash` has a prefix alias `dd → crm:data` and a read alias `crmr → crm`. As that guest, `db.get dd/users/<guest>/prefs` answered `{exists:false}`; `slop.read {alias:"crmr", op:"get", path:"data/users/<guest>/prefs"}` answered `{exists:true, body:{secret:1}}`. `slop` is granted to every app view (`views.go:141-143`).
- **Suggestion:** route `slop.read` through the same rule as the path space: refuse `privateOwner` paths of another store (reuse `rt.Space.target`'s check), or implement `slop.read` on `capsdb` so there is one read path. Decide whether read aliases have a level and apply it.

### 4. The consent flow is inert end to end

- **Category:** legacy. **Severity:** medium (a whole UI path that cannot run). **Effort:** S.
- **Evidence:** `permissionStates` (`views.go:1063-1071`) reports `"granted"` for every granted capability, and its comment says consent "arrive[s] with LLM access in P6", which shipped without it. No server code produces another state: `grep -rn '"prompt"\|"denied"' pkg --include='*.go' | grep -v _test` finds only `pkg/identity/device.go:22`. The runtime asks for consent only for states that are `"prompt"` (`web/runtime/src/consent.ts:21-38`), so the shell's consent dialog (`assets/shell.js:213-218`) and its `POST /_site/views/<id>/consent` never run; and if they did, the server's handler stores nothing (`live.go:339-340` returns `{ok:true}`). `permissions.state` (`views.go:610-612`) is a constant table.
- **Suggestion:** decide whether any capability needs consent on slop. If not, delete the `/consent` op, the shell's `consent` case, `request()` in `consent.ts` and simplify `permissionStates`; if yes (sample is the candidate), make the server store the answer per view and report `"prompt"` until then.

### 5. The design doc's view protocol does not match the implementation

- **Category:** docs. **Severity:** medium (the design doc is what an intern reads first). **Effort:** M.
- **Evidence:** `doc/design/slop-v3.md:970-992` and appendix E (`:1744-1776`) describe `POST /api/views {store}`, `GET /api/views/<v>/events?after=<epoch>.<rev>`, `POST /api/views/<v>/rpc`, methods such as `db.set`, `db.release`, `assets.upload`, `comments.*`, `sample.create`, `slop.sql.select`, `slop.log.watch`, `slop.spawn.view`, and events `commit`, `rows`, `reset`, `sample`, `tool_use`. The code has `POST /_site/views {path, invite}` (`live.go:199-200`), `GET /_rt/events?after=<rev>&remote=<key:rev,…>` and `POST /_rt/rpc {method, args, key}` on the sandbox origin (`sandbox.go:102-107`), the method table at `views.go:585-614`, sampling as a separate streamed `POST /_rt/sample` (`sample.go:155`), and events `hello`, `doc`, `peers`, `room`, `access`, `reload`, `revoked` (`views.go:285-507`, `live.go:650`). "The view lives while its stream is connected" (`:992`) is also not what happens: a view outlives a dropped stream by `IdleGrace` (2 min, `rt/views.go:20-24`).
- **Suggestion:** replace §10.5 and appendix E with the current protocol, generated from `rpcTable` if possible, or point them at `20-page-runtime.md` and a short wire-protocol section there.

### 6. One 23-file package with two god files

- **Category:** refactor. **Severity:** medium. **Effort:** L.
- **Evidence:** the five seams in "Is one package the right shape?" above; `views.go` 1,134 lines, `live.go` 746 lines; `Door` has 24 fields, 14 of them injected (`door.go:36-73`). The actor HTTP gateway (`actors.go:153-385` with `apichain.go`, `apitoken.go`, `cors.go`) has no relation to pages. The capability implementations already moved out (`pkg/caps/db`, `pkg/caps/room`, `pkg/caps/sample`), leaving their page adapters behind in `views.go`.
- **Suggestion:** split along the seams: a `site` part (session, handoff, sharing, claims), a `bridge` part (views, stream, dispatch; absorbing `rt/views.go`), page adapters next to each capability, and the actor HTTP gateway as its own door. Do it after finding 4 and 7 remove code, so less moves.

### 7. v2 leftovers in `pkg/rt`

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence (`grep -rn '\.Perms\b\|\.Subs()\|\.RuleList\|\.Composer\|\.Permission\b' pkg cmd --include='*.go'`):**
  - `SlopPermissions` (`rt/manifest.go:180-193`) uses v2's management vocabulary (`artifacts:read`, `versions:push`, `routes:write`, `threads:*`); `ParseManifest` validates `capabilities.slop.permissions` against it (`manifest.go:150-163`) and stores `Caps.Permission`, which nothing reads outside `core_test.go:210`. The help page says it "is checked but **grants nothing**: leave it out" (`24-capability-slop.md`).
  - `Caps.RuleList` (`manifest.go:31`, set at `:92`) and `Caps.Composer` (`:34`, set at `:141`) are written and never read.
  - `View.Perms` (`rt/views.go:55`, "approved slop permissions") is never set; because `viewOut` embeds `*rt.View`, every open answers `"permissions": null` next to the real states in `hello` (verified: `TestReviewOpenAnswerPermissions` logs the key present with a nil value).
  - `Out.Change` (`rt/views.go:87`) is never set or read; `View.Subs` (`rt/views.go:283-292`) has no caller.
- **Suggestion:** delete them; make an unknown `slop.permissions` entry an ignored field (or an error) rather than a v2 table.

### 8. Duplicated dispatch checks and thin wrappers

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `RunMethod` (`door.go:137-161`) repeats `viewRPC`'s three checks (`views.go:638-651`); its only caller is `pkg/host/db_bench_test.go:38-44` (`grep -rn RunMethod pkg`). `rpcTable()` (`views.go:585`) builds a new 24-entry map with closures on every RPC. `dbGet`, `readable`, `writeRoute`, `dbWrite` (`views.go:728-788`) and `route` (`space.go:53`) each call one `s.db` method and convert the error. `viewPermit` (`views.go:698-714`) re-implements the permit logic of `capsdb.WriteRoute` (`caps/db/db.go:273-281`), and `rpcDBAcquire` (`views.go:790-846`) writes its `data` through its own `st.Do` instead of `capsdb.Write`.
- **Suggestion:** have `viewRPC` call one `dispatch(v, method, args)` that `RunMethod` also uses; build the table once in `New`; convert errors once in `viewRPC` and call `s.db` directly; give `capsdb` a `Permit(view, store)` and an `Update` that `acquire`, assets and artifact publish use.

### 9. `db.acquire` with `data` answers `unavailable` where `db.write` answers `invalid_argument`

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `views.go:834-839` returns the store's error unconverted; `viewRPC` maps any non-`rtFail` error to `unavailable: the call failed` and logs it (`views.go:665-670`). `capsdb.Write` passes the same error through `StoreFail` (`caps/db/db.go:358-360`).
- **Scenario (verified by running `TestReviewAcquireError`):** with `notes/n1` holding 200 KiB, `db.acquire {path:"notes/n1", holder:"h1", data:{b:<200 KiB>}}` answered `{code:"unavailable", message:"the call failed"}` and logged `rpc db.acquire: a document body is a JSON object of at most 256 KiB and 32 levels`; the same merge via `db.write op:"update"` answered `invalid_argument` with that message. The runtime may retry `unavailable`.
- **Suggestion:** write through `capsdb` (finding 8) or wrap with `capsdb.StoreFail` and `dbErr`.

### 10. A view can join `MaxRooms + 1` named rooms

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `rt/views.go:516`: `if room != "" && len(v.rooms) > MaxRooms` counts the lobby `""` only when the page joined it, and uses `>`. `caps/room/room_test.go:81` loops to `MaxRooms+1` and only checks that some join fails, so it does not pin the bound.
- **Scenario (verified by running `TestReviewRoomLimit`):** a view that never joins the lobby joined 17 named rooms (`MaxRooms` is 16); after joining the lobby, 16.
- **Suggestion:** count named rooms only (`len(v.rooms) - lobby >= MaxRooms`) and make the test assert exactly `MaxRooms` successes.

### 11. Stale and misplaced comments

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `rt/limits.go:1-6`, the package doc: "A page opened in the Workshop gets a view; … this package, which keeps a contract-shaped document store per target artifact, rooms, assets, comments and sample". `rt` keeps no documents (that is `pkg/store`), and has no assets, comments or sample. `grantedCaps` "(P6 adds the policy matrix and LLM access.)" (`views.go:96-97`) although it uses both. `views.go:227-239`: `viewOf`'s doc comment sits above `closedMsg`, after an undocumented `type originStore struct{}`. `agent.View.App` (`agent/agent.go:59`) holds the view's target store, not its app (`agent.go:59` in the door passes `App: v.Target`). `door.go:1` ("SLOP3-010 PR 3") and `views.go:35-38` ("ported from slop-computer's rt.go") describe history, not the code.
- **Suggestion:** rewrite `rt`'s package doc to list what it holds (levels and rules, paths, manifests, queries, diff, path space, the view registry); remove the P6 notes; move the doc comments; rename `agent.View.App` to `Store`.

### 12. One key for public labels and secret MACs

- **Category:** refactor (hardening). **Severity:** low. **Effort:** S.
- **Evidence:** `label` (`views.go:76-80`) publishes 20 hex digits of `HMAC(key, store + "\x00" + app)` in every sandbox host name; `stateValue` (`live.go:57-63`) authenticates sign-in state with 24 hex digits of `HMAC(key, state + "\x00" + guest)`, binding the browser to the guest whose data it may claim. Same key, same input shape, no purpose prefix; per `60-server-configuration.md` (`secret_key_file`) the key also protects app secrets. I found no way to make the inputs collide today, only because store ids match `^[a-z0-9][a-z0-9-]{0,62}$` (`registry/stores.go:12`) and guest ids contain `_`.
- **Suggestion:** prefix each MAC's input with its purpose (`"label\x00"`, `"state\x00"`), or derive one subkey per purpose.

### 13. Every commit and every minute's review scans all open views

- **Category:** complexity. **Severity:** low (not measured). **Effort:** M.
- **Evidence:** `Registry.Reaching` (`rt/views.go:415-431`) copies every view and locks each one to test `Watching`; `publish` calls it for every commit of every store (`views.go:546`). `ReviewAll` (`review.go:25-34`), run every minute by `Tick`, calls `reviewViews` per distinct target, and each call runs `Reaching` again, then `recheck` per view (`live.go:642`: an access decision, one policy lookup per policy cell, a bindings query, and one level lookup per followed store).
- **Suggestion:** index views by target and by followed store in `rt.Registry`; in `ReviewAll`, iterate views once.

## What a newcomer needs

1. **A host map with credentials.** `60-server-configuration.md` ("Hosts, DNS and TLS") has a good table of the four hosts from the operator's side, and `20-page-runtime.md` explains the shell and the sandbox from the page's side. Neither says which credential each host reads (main session, site cookie, nothing, view secret), that `/_site/*` is the live host's own API for the shell, that the sandbox never sees cookies, or that actor routes run on the live host itself. The table at the top of "How it works" is a starting point.
2. **The current wire protocol.** `/_site/views`, `/_rt/rpc` with `key`, `/_rt/events` with `after` and `remote`, `/_rt/sample`, `/_rt/agent`, `/_rt/assets`, and the event names. Today the only reliable source is `views.go` and `web/runtime/src/transport.ts`; the design doc's appendix E is wrong (finding 5).
3. **Where access is decided for a page.** The five layers (open, per call with the epoch, per method, per path, asynchronous rechecks) and which file holds each. Without this, a developer adding a capability will not know that `grantedCaps` and `viewMay` are both needed and that `Policy` and `Space` are frozen at open.
4. **That `pkg/caps/db` is the db capability.** The door's `views.go` looks like it implements `db.*`, but it wraps `capsdb`; actors use the same package. `21-capability-db.md` is the right page for behaviour and is accurate on what I checked (except that `slop.read` bypasses its private-path rule, finding 3).
5. **How to add a capability**: declare it in `rt.ContractCaps` and parse its options in `ParseManifest`, decide in `grantedCaps`, add methods with an `authz.Action` to `rpcTable`, add it to `policy.PolicyCaps` if a policy cell gates it, mirror limits in `web/runtime/src/limits.ts`, write the runtime side. No page lists these steps.
6. **What an app author must know about actor routes on live hosts**: they answer before the shell, they run on the session origin, and only an API policy sandboxes them (finding 2). `40-actors.md` documents routes and limits but not where their output runs.
7. **Pages that already do this well:** `20-page-runtime.md` (frame, view, runtime lifecycle), `21-capability-db.md` (rules, private paths, other stores, the table of ways to read across stores), `24-capability-slop.md` (confirmations, `via: agent`), `27-capability-comments.md` (a clear "declared for compatibility, never granted" page).

## Open questions

- Is the global system epoch the intended invalidation unit? Every `sysdb.Tx` (mounts, grants, policies, handoffs, previews, LLM access changes) makes every open view re-decide access on its next call (`live.go:620-638`). I checked that guest creation, sandbox labels and session renewals do not use `Tx`, so ordinary page traffic does not bump it; I did not measure the cost on a busy server.
- Should `/_s/` exist on sandbox and static hosts at all? The only in-tree use on a sandbox host is a test (`typescript_pages_test.go:110-113`); the docs describe it only for static hosts (`10-building-apps.md:211-221`).
- Finding 1's escalation from storage access to driving the victim's view through `window.open(...).frames[0]` is reasoned from the same-origin policy, not run in a browser. Adding `Cross-Origin-Opener-Policy: same-origin` to the shell would close that path whatever the answer.
- The view secret never rotates: `renew` extends it (`live.go:328-335`, `rt/views.go:394-398`). It is usable only on the store's own sandbox origin and only while the opening credential resumes, so I did not report it; a rotation on renew would bound a leaked secret to 45 minutes.
- `siteOpenView` creates a guest (row, session, cookie) before checking an invitation (`live.go:286-304`), so a request with any non-empty `invite` on a private store makes a guest, bounded by the per-IP hourly guest limit. Probably harmless; worth a second look by the access reviewer.
