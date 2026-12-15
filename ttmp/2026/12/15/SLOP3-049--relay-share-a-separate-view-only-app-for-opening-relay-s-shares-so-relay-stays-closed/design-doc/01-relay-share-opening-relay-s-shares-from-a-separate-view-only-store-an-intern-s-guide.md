---
Title: 'relay-share: opening Relay''s shares from a separate view-only store, an intern''s guide'
Ticket: SLOP3-049
Status: active
Topics:
    - apps
    - access
    - authz
    - actors
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/actor.js
      Note: relay's share actions, which gain the forwarded visitor
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/share.js
      Note: the viewer side moves to shareview.js
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/pkg/actor/modules.go
      Note: use('stores'), as self, cause
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/pkg/doors/pages/rtassets.go
      Note: serveAssetBlob and --assets bindings
ExternalSources: []
Summary: A second app, relay-share, opens Relay's shares for guests and members, so the relay store needs no @guest grant. Its actor forwards three view actions to Relay's actor as itself; Relay trusts the one store an admin names as its viewer to say who is asking.
LastUpdated: 2026-12-15T11:48:48.243590422-05:00
WhatFor: Understanding and changing how Relay's share links are opened without opening Relay itself.
WhenToUse: Before touching apps/relay-share, Relay's share.* actions, or the grants and bindings that connect the two stores.
---

# relay-share: opening Relay's shares from a separate view-only store, an intern's guide

## 1. Summary

SLOP3-048 let a Relay user share a chat or a tile by link, and lets them
choose who may open it:

- only people added (by email, or through invite links);
- signed-in people with the link;
- anyone with the link.

Relay's actor makes that decision, and it can only run once slop has let
the visitor into the `relay` store. Slop's shell checks the visitor's level
on the store **before** the app loads, so a guest needs `@guest view` on
`relay` to follow a link at all. That grant opens Relay's whole page
(its code and its landing page) to everyone.

This ticket moves the *viewing* of shares into a second app, **relay-share**,
in its own store (`relay-share`, mounted at `/relay-share`):

- **Grants:** `relay-share` gets `@guest view`. `relay` gets no guest grant
  and stays as closed as its owner wants.
- **Page:** Relay's read-only viewer: the renderers the HTML export already
  uses, plus the shared view, the sign-in and no-access messages, and the
  "shared with you" list. It has no composer, model, tools or workspace.
- **Actor:** three forwarding actions (`share.open`, `share.chunk`,
  `share.withMe`) and a `claim` reactor. Each forwards to Relay's actor
  through a binding, **as the store itself**.
- **Relay's actor:** trusts exactly one store to speak for its visitors, the
  one its admin names with `share.viewer`. Relay takes the visitor's id from
  the platform (`ctx.visitor.cause`), and their audience, email and name
  from the viewer.

The share records, the snapshots and the access rules stay where SLOP3-048
put them. Once a viewer is configured, links point at `/relay-share`. A
Relay without one keeps opening links itself.

## 2. Background an intern needs

### 2.1 Stores, apps, levels and the shell's gate

A **store** is slop's unit of data and access: documents, files, uploads,
a log of commits, and an **app** (the pushed tree: `app.json`, a page,
optionally `actor.js`). People get a **level** on a store through
**grants**: `view < interact < admin < owner`. A grant names a person
(`usr_…`), a guest (`vis_…`), a store (`store:<id>`), or a group:
`@guest`, `@member`, `@subscriber`.

A **mount** puts a store's page at a URL: `apps.<host>/<path>`. The shell
at that URL (`pkg/doors/pages/live.go`, `assets/shell.js`) checks the
visitor's level on the store and refuses visitors without one:

- a guest gets "Sign in";
- a signed-in person gets "no access".

The page then runs in an iframe on a per-store sandbox origin
(`<hash>.sbx.<host>`). The gate is per store, so to let someone open any
part of an app you have to grant them a level on its store.

```text
browser ──GET apps.host/relay#share=…──▶ shell (live host)
                                          │ level on store "relay"?
                         none ────────────┤──▶ "Sign in" / "no access"   (app never loads)
                         view+ ───────────┘──▶ iframe: relay's page on its sandbox origin
```

### 2.2 Actors and actions

`actor.js` is an app's server side (`slop help actors`). An **action**
`{requires, run(ctx, args)}` is called from the page with
`slop.call(name, args)`, from the CLI with `slop call`, or from another
store's actor.

- `requires` is checked first. A caller with no level gets `not_found`.
- `ctx.visitor` says who is calling: `{id, audience, level, email?, name, cause, via}`.
- `ctx.fail(code, msg)` refuses. The caller sees `code: msg`.
- An actor reads and writes its own store's documents through `use('db')`,
  including the private `data/users/<id>/…` paths that pages can't read
  for other people. This is what SLOP3-048's sharing relies on.

### 2.3 Bindings and calls between stores

A **binding** is a named alias on one store that points at another:
`slop bind set relay-share relay relay` means "on relay-share, `relay` is
the store relay". An actor uses it through `use('stores')`
(`pkg/doc/topics/40-actors.md`, "Calls between stores"):

```js
const t = use('stores').open('relay', { as: 'self' });
const r = await t.call('share.open', { id, key });
```

- **As the caller** (the default), the target decides on the person behind
  the event, with that person's own level there. For a guest following a
  link, that level is nothing, which is exactly the problem.
- **As itself** (`{as: 'self'}`), the target sees `store:relay-share`, with
  the level granted to that store (`slop grant set relay store:relay-share view`).
  `ctx.visitor.cause` holds the id of whoever made the store act. The
  platform sets it (`pkg/actor/modules.go`, `selfOf`/`selfPrincipal`):
  - for an action, it is the action's caller (`usr_…` or `vis_…`);
  - for a reactor, it is the commit's principal;
  - for an anonymous visitor without a guest id, it is empty.

  The comment there calls cause "provenance, never authority": the platform
  never grants anything because of it. An app may still choose to trust a
  store it designated to say who is behind a call, and this design does
  exactly that, for one store (section 5).

The probe in this ticket's diary (Step 1) confirmed, on this branch:

- `cause` is the person's id, and the target sees `email: null` (the store
  has no email);
- errors come back with their `code` and `message`;
- the forwarding action can write after the `await`;
- a `view` grant to the store is enough to call Relay's view actions.

### 2.4 Uploads and `/_blob/`

An uploaded image is served at `/_blob/<id>` on the store's sandbox origin.
The URL itself is the capability: an `<img>` sends no credentials.
`serveAssetBlob` (`pkg/doors/pages/rtassets.go`) looks the id up in the
origin's store, then in the stores of its aliases that share uploads
(`Space.AssetStores`). SLOP3-048 snapshots refer to images as
`/_blob/<asset>`, so relay-share needs relay among those stores.

One catch, found while building this (diary Step 2): `DB.Space`
(`pkg/caps/db/db.go`) only builds aliases from bindings **with a
`--prefix`**. A binding without one is "a read alias for the actor and
slop.stores only", and its `--assets` is ignored for `/_blob/`, although
`slop bind set --help` says `--assets` lets "its pages show them". So the
binding gets `--prefix shares`. On relay, `shares` is actor-only (rule
`self`), and a prefix alias reads as the visitor at their own level on
relay (none), so `relay/…` gives the viewer's pages nothing to read.

### 2.5 A guest who signs in: the claim

A guest is a browser cookie (`vis_…`). When that browser signs in and the
person chooses **Keep it**, slop tells the apps where the guest "did
something": wrote, or called an action that committed. Only stores whose
actor has a `claim` reactor are told. The reactor gets a commit whose
changes include `{kind: 'claim', key: '<vis_…>'}`, with `commit.principal`
set to the account (`slop help access-control`, "A guest who signs in").

The store-level check is `Store.CommittedBy` (`pkg/store/files.go`): is
there any commit by that principal in the store's log? A guest who redeems
an invite through relay-share commits in **relay** only as
`store:relay-share`. So relay-share has to commit something of its own,
or the claim never reaches it.

### 2.6 SLOP3-048 in one paragraph

A share is a record `shares/<id>` in relay. Only Relay's actor reads or
writes it (db rule `self`). It names an owner, a root object, a general
access mode, people and an expiry. Its snapshot is the export bundle in
80,000-character chunks at `data/users/<owner>/relay/shared/<id>.<v>.<n>`,
which the owner's page writes. A link is `<page>#share=<id>&key=<hex>`
(restricted shares: `#share=<id>`; invites: `&invite=<hex>`). Only hashes
are stored.

`decide(s, v, key, now, hash)` (`apps/relay/share/access.js`) says whether
visitor `v = {id, audience, email}` may open share `s`. The page's
`bootShared` calls `share.open`, then `share.chunk` for every chunk, then
`restoreBundle(data)` and opens the root tab read-only.

## 3. The problem, precisely

| Requirement | With `@guest view` on relay (SLOP3-048) | With relay-share |
| --- | --- | --- |
| A guest can follow an anyone-link | yes | yes |
| Relay's page (code, landing) is closed to people the owner did not let in | no: everyone loads it | yes |
| `relay` keeps the grants its owner chose | no: needs `@guest view` | yes |
| Shares, snapshots and rules stay in one place | yes | yes (still relay) |
| Owners need no new steps | yes | yes |

A view-level visitor in Relay gets the landing page and cannot use the
model or the workspace, so the old setup was safe. But it means anyone can
load Relay's code and probe its actor's view actions, and the admin has to
open the workbench's store to run a viewer. This ticket separates the two.

## 4. The design

### 4.1 Two stores

```text
                 apps.host/relay-share#share=<id>&key=<k>
                               │
                 shell: level on relay-share? ── @guest view: yes
                               │
  ┌────────────────────────────▼──────────────────────────────┐
  │ store relay-share (app relay-share)                       │
  │  page: Relay's renderers + shareview.js + boot.js         │
  │  actor: share.open / share.chunk / share.withMe ──┐       │
  │         claim reactor ─────────────────────────────┤       │
  │  docs: guests/<vis_…> (actor-only)                 │       │
  └────────────────────────────────────────────────────┼───────┘
       binding "relay" (--assets) · as self            │ store:relay-share, cause = the visitor
  ┌────────────────────────────────────────────────────▼───────┐
  │ store relay (app relay): no guest grant                    │
  │  actor: share.* (decide, redeem, …) + share.viewer + share.claim
  │  docs: shares/<id>, invites/<h>, config/viewer (actor-only)│
  │        data/users/<owner>/relay/shared/<id>.<v>.<n>        │
  │  uploads: /_blob/<id> (drawn on relay-share via --assets)  │
  └────────────────────────────────────────────────────────────┘
```

Grants and bindings:

| Command | Why |
| --- | --- |
| `slop bind set relay-share relay relay --prefix shares --assets` | relay-share's actor reaches relay as `relay`; relay's uploads are served on relay-share's origin (only a prefix binding does that, 2.4; `shares` is actor-only) |
| `slop grant set relay store:relay-share view` | relay-share, acting as itself, may call relay's `requires: 'view'` actions (and nothing that needs `interact`) |
| `slop grant set relay-share @guest view` | everyone may open the viewer (a view-level visitor can only call its three actions) |
| `slop policy set relay-share user.email @member on` | relay-share's actor sees a member's verified email, so it can forward it |
| `slop call relay share.viewer '{"store":"relay-share","url":"https://apps.host/relay-share"}'` | relay trusts relay-share to say who is asking, and owners' links point there |

`relay` itself keeps whatever its owner wants (for example `@member interact`,
or nothing). It needs no guest grant and no email policy for viewing. The
email policy on `relay` still matters for the owner's Share dialog, which
uses it to warn when email matching is off.

### 4.2 Opening a share, step by step

```text
viewer page (relay-share)          relay-share actor                     relay actor
──────────────────────────         ─────────────────                     ───────────
bootShared(link)
 slop.call('share.open',
   {id,key,invite}) ───────────▶ share.open: requires view
                                  who = {audience,email,name} of ctx.visitor
                                  t = stores.open('relay',{as:'self'})
                                  r = await t.call('share.open',
                                        {id,key,invite, for: who}) ─────▶ share.open: requires view
                                                                           v = visitor(ctx, args)
                                                                             ctx.visitor.id == 'store:'+viewer.store
                                                                             → {id: cause, ...args.for}
                                                                           redeem invite, decide(s, v, key)
                                                                           count the open
                                  ◀──────────── {share, as, invited} ──────
                                  if invited=='ok' and v is a guest:
                                     db guests/<vis_…> = {at}   (so a claim reaches relay-share)
 ◀────────────── {share, as, invited}
 for n in 0..chunks-1:
  slop.call('share.chunk',{id,key,n,v}) ─▶ forwards ──────────────────▶ share.chunk: decide again, read
                                                                          data/users/<owner>/relay/shared/…
 restoreBundle(JSON(pieces)); openTab(root)
```

Errors pass through unchanged. If relay refuses with
`audience_required: Sign in to open this.`, relay-share rethrows that code
and message, and the page shows the same "Sign in" message it shows in
Relay.

### 4.3 Who relay thinks is asking

Relay's actor builds the visitor it gives to `decide` and `redeem` in one
function:

```js
// apps/relay/actor.js
function visitor(ctx, args) {
  const v = ctx.visitor;
  if (v.audience === 'store') {
    const cfg = viewerConfig();                        // config/viewer, or null
    if (cfg && v.id === 'store:' + cfg.store) {        // the store relay's admin named
      return A.forwarded(v.cause, args && args.for);   // id from the platform, the rest from the viewer
    }
    return { id: v.id, audience: 'store', email: '', name: '' };   // any other store: itself
  }
  return { id: v.id || '', audience: v.audience || '', email: v.email || '', name: v.name || '' };
}
```

`A.forwarded(cause, f)` (pure, in `share/access.js`, unit-tested) returns:

- `id`: `cause` if it is a `usr_…` or `vis_…` id, else `''`. The viewer
  cannot choose it.
- `audience`: `f.audience` if it is `guest`, `member`, `subscriber` or
  `admin`, else `guest`.
- `email`: `f.email` normalized, if it is an email address, else `''`. It
  is ignored for a guest.
- `name`: `f.name`, cut to 80 characters.
- `via`: `'viewer'`.

What each outcome means:

- A guest with a cookie is `{id: vis_…, audience: guest}`, and invites
  with "guests too" work for them.
- An anonymous visitor without one is `{id: '', audience: guest}`. Like
  in Relay, they can open anyone-links and nothing else.
- A member is `{id: usr_…, audience: member, email}`, so restricted
  shares that list their email open for them.
- The owner, opening their own link through the viewer, is
  `{id: owner}`, and `decide` answers `as: 'owner'`.

The owner-only actions (`share.save`, `publish`, `mine`, `remove`,
`invite`, `uninvite`) never use `visitor(ctx, args)`. They check
`ctx.visitor` directly, which for a store is not a signed-in person, so
they refuse with `audience_required`. They also need `interact`, which
relay-share doesn't hold. A viewer can open shares on its visitors'
behalf, and nothing more.

### 4.4 The claim

```text
guest (vis_g) opens  …/relay-share#share=S&invite=T   (invite allows guests)
  relay: redeem → people += {id: vis_g}
  relay-share: guests/vis_g = {at}             ← relay-share's own commit, by vis_g
guest signs in as usr_u and chooses "Keep it"
  slop: relay-share's log has a commit by vis_g and its actor has `claim`
        → claim commit in relay-share: {kind:'claim', key:'vis_g'}, principal usr_u
  relay-share on.claim:
     await stores.open('relay',{as:'self'}).call('share.claim', {from:'vis_g', to:'usr_u'})
                                                         (cause = usr_u, set by the platform)
     delete guests/vis_g
  relay share.claim: viewer only; from vis_…, to usr_…, to == cause
     moveGuest(from, to): people and invites' `by` lists, as relay's own claim reactor does
```

Relay's own `claim` reactor stays for guests who used Relay directly.
Both paths share one function, `moveGuest(from, to)`.

### 4.5 Configuring the viewer: `share.viewer`

| Call | Who | Does |
| --- | --- | --- |
| `share.viewer {}` | admin of relay | returns `{viewer: {store, url, at} \| null}` |
| `share.viewer {store, url}` | admin of relay | names the viewer; `store` is a store id (`^[a-z0-9][a-z0-9-]{0,62}$`), `url` an `http(s)` address without `?` or `#` |
| `share.viewer {clear: true}` | admin of relay | forgets it: links open in Relay again |

It is stored at `config/viewer`, which only the actor can read or write.
`share.mine` returns `viewer: {url}` (or `null`), and the owner's page uses
it to build links:

```js
// apps/relay/js/share.js
function linkFor(s, invite) {
  const base = SHARE.viewer?.url || (typeof SHARE.slop?.pageUrl === 'function' ? SHARE.slop.pageUrl() : '');
  return base ? base + RelayCore.shareHash({ id: s.id, key: …, invite }) : '';
}
```

Why the URL is configured rather than discovered: relay's page cannot
learn another store's mount, and the viewer could be mounted on another
host. The admin who designates the viewer already knows where they
mounted it.

### 4.6 What relay-share keeps

Only `guests/<vis_…>` `{at}`, written when a guest's invite redemption
succeeds and deleted after the claim is forwarded. Its db rule is
`read: self, write: self`. It never holds shares, snapshots or keys.

## 5. Trust and security

| Question | Answer |
| --- | --- |
| Can any store with a grant on relay speak for people? | No. Only the store named in `config/viewer`; others are treated as themselves (`audience: 'store'`), and `decide` refuses them anything but anyone-links with the key. |
| Can relay-share's code pick who it speaks for? | It picks the audience, email and name it forwards, but not the id: that is `cause`, set by the platform. The audience and email it forwards are its own `ctx.visitor`'s, set by the platform for its visitor. So relay trusts relay-share's **code** to forward honestly. That is why only an admin of relay can designate it, and whoever may push code to relay-share should be someone relay's admins trust. |
| What can relay-share read in relay directly? | With `view` as itself: what relay's db rules give `view`. `shares/`, `invites/` and `config/` are `self` (actor only), and `data/users/…` of another store is hidden from an actor (`resolve` in `pkg/actor/modules.go`). It can call relay's `requires: 'view'` actions and nothing else. |
| Uploads | `--assets` makes every relay upload id resolvable on relay-share's origin. The ids are unguessable and only appear in snapshots a visitor was allowed to open. This is the same capability-URL rule as SLOP3-048: images stay reachable after sharing stops. |
| Guests probing | A guest can call relay-share's three actions, which forward with the guest's own identity: the same answers relay would give them directly, no more. |
| Rate | Every open and chunk is two actor turns. Chunks are at most 64 per share; the page fetches 4 at a time. |
| Revoking | `slop grant rm relay store:relay-share`, or `share.viewer {clear: true}`, stops the viewer at once: it then opens only anyone-links (as itself), or nothing. |

## 6. The page

### 6.1 Sharing Relay's code without symlinks

`slop push` reads only regular files (`pkg/client/folder.go`, `ReadDir`
skips anything else), so relay-share cannot link to Relay's renderers. A
build script assembles the pushed tree:

```text
apps/relay-share/
  app.json actor.js index.html boot.js   relay-share's own
  build.mjs                              node apps/relay-share/build.mjs [out]  (default: apps/relay-share/dist)
  README.md test/
apps/relay-share/dist/                   gitignored (dist/), what `slop push` sends
  app.json actor.js index.html js/boot.js           (own)
  style.css js/core.js js/ui.js js/chat.js js/views.js js/images.js js/docs.js
  js/export.js js/standins.js js/viewer.js js/shareview.js vendor/jspdf.*   (copied from apps/relay)
```

The copied list is the one the HTML export already embeds (`VIEWER_FILES`
in `export.js`), plus `export.js` (Export ▾ in the shared view),
`shareview.js` and the vendored jsPDF. `build.mjs` refuses to build if a
file is missing and writes `BUILD.json` with each source's SHA-256, so
`slop app status` shows which Relay files a viewer runs.

### 6.2 What moves in Relay

- `js/share.js` splits in two:
  - `js/share.js`: the owner's side, Relay only (dialog, Shares view,
    publishing, `linkFor`);
  - `js/shareview.js`: the viewer's side, used by Relay and relay-share:
    `readOnlyMode`, `sharedBar`, the `notice` and `landing` views,
    `viewerMessage`, `bootShared`, `loadShared`, `bootLanding`,
    `sharedRow`, `openShared`, `ago`.
- `js/viewer.js` splits in two. relay-share loads `export.js` (Export ▾
  in the shared view), and `viewer.js` re-declared `EXPORTS` and
  `EXPORTING` as stand-ins. Classic scripts share one scope, so both
  can't load.
  - `js/standins.js` holds the stand-ins for store, agent, tools and the
    owner's side of sharing (`ST`, `AG`, `sendUser`, `shareOf`, …), plus
    `DATA = null` and `viewerKeys()`. The export file and relay-share load
    it.
  - `js/viewer.js` is export-only: export.js's stand-ins, `DATA` from
    `#relay-data`, and `viewerBoot()`.
  - `VIEWER_FILES` becomes core, ui, chat, views, images, standins,
    viewer. `test/viewer.test.js` checks that `standins.js` covers every
    name relay-share's page uses and declares none of them twice.
- `js/docs.js` (new): `DOCS.chat`, `part`, `msg` and `obj`, the database's
  document shapes. They used to be `ST.chatBody`, `partBody`, `msgBody`
  and `objBody` in `store.js`, which relay-share doesn't load, and
  `bundleData` needs them for Export. `store.js` delegates to them.
- `shareview.js` tells the two hosts apart by whether `ST.init` exists
  (the stand-in has none):
  - in Relay: "Open my Relay", and the landing page's "using Relay needs
    an admin" note;
  - in relay-share: neither.

### 6.3 relay-share's boot

```js
// apps/relay-share/boot.js
function boot() {
  initHeader(); setSidebar(false); renderSidebar();
  on('objs', renderSidebarList); on('focus', renderSidebarList);
  // ⌘K, Ctrl+\, Escape; narrow-screen resize, as viewer.js does
  addEventListener('hashchange', () => {
    const l = RelayCore.parseShareHash(location.hash);
    if (l && (!SHARED || SHARED.share.id !== l.id)) location.reload();
  });
  const link = RelayCore.parseShareHash(location.hash);
  if (link) return bootShared(link);
  return (async () => {
    const [slop, user] = await Promise.all([claude.use('slop'), claude.use('user')]);
    const me = user ? await user.me().catch(() => null) : null;
    bootLanding(me, slop);
  })();
}
```

`index.html` has the header the export uses (brand "Relay", Search) and
loads, in order: `core.js`, `STARTERS`, `ui.js`, `chat.js`, `views.js`,
`images.js`, `docs.js`, `export.js`, `standins.js`, `shareview.js`,
`boot.js`.

## 7. API reference

### relay (changed)

| Action | requires | Change |
| --- | --- | --- |
| `share.open {id, key?, invite?, for?}` | view | the visitor is `visitor(ctx, args)`: the viewer's forward when the caller is the designated viewer |
| `share.chunk {id, key?, n, v?, for?}` | view | same |
| `share.withMe {for?}` | view | same |
| `share.mine` | interact | also returns `viewer: {url} \| null` |
| `share.viewer {store?, url?, clear?}` | admin | new: read, set or clear the designated viewer |
| `share.claim {from, to}` | view | new: only from the designated viewer; moves a guest's places to the account (`to` must equal `cause`) |

### relay-share (new)

| Action / reactor | requires | Does |
| --- | --- | --- |
| `share.open {id, key?, invite?}` | view | forwards with `for`; on a guest's successful invite, writes `guests/<vis_…>` |
| `share.chunk {id, key?, n, v?}` | view | forwards with `for` |
| `share.withMe {}` | view | forwards with `for` |
| `on.claim` | (reactor) | for each claimed guest it knows, `share.claim {from, to}` on relay; deletes `guests/<from>` |

`app.json`: `actor`, db rule `guests` (`self`/`self`), `user` with scopes
`profile` and `email`, `downloads`. No `agent` and no `assets` (it uploads
nothing; it reads relay's through the binding).

## 8. Testing

- **Unit** (`apps/relay/test/share.test.js`): `forwarded()` covers cause
  shapes, audiences, a bad email, a guest's email ignored, and a long name.
- **CLI on the test server:**
  - before `share.viewer`, relay-share opening a restricted share gets
    `audience_required` (relay sees a store);
  - after it, the same call as bea opens it;
  - `slop explain can relay view --subject anonymous` is `none`;
  - `share.viewer` as a member gets `permission_denied`.
- **End to end** (`scripts/01-relay-share-e2e.mjs`): SLOP3-048's flows,
  with links through `/relay-share` and relay without a guest grant:
  - a guest gets "Sign in" at `/relay`;
  - the owner's link points at `/relay-share`;
  - anyone-link for a guest (calculator, artifact, image from relay's
    upload);
  - members-only and the sign-in round trip;
  - restricted by email;
  - invite and used-up invite;
  - landing list;
  - Reset link;
  - update;
  - a guest's invite plus sign-in plus Keep it, after which the share
    lists the account;
  - Stop sharing;
  - no page errors.
- **Regression:** SLOP3-048's `02-share-e2e.mjs` (Relay opening its own
  links, with `@guest view` set for that run), SLOP3-046's `e2e-fake.mjs`,
  SLOP3-047's export test, and the node tests.

## 9. Implementation plan

1. Relay's actor: `visitor(ctx, args)`, `forwarded`, `config/viewer`,
   `share.viewer`, `share.claim` and `moveGuest`, and `viewer` in
   `share.mine`; db rule `config`. Unit tests.
2. Relay's page: split `share.js` and `shareview.js`, make `viewer.js`
   work without data, and have `linkFor` use the viewer. Relay's suites
   must still pass.
3. `apps/relay-share`: `app.json`, `actor.js`, `index.html`, `boot.js`,
   `build.mjs`, README.
4. The test server: build, push, bind, grant, designate; CLI checks; the
   e2e.
5. Docs: Relay's README "Sharing" (the two setups), the SLOP3-046 guide
   note, and the diary.

## 10. Decisions and alternatives

- **D1. A second store, not `@guest view` on relay.** The user asked for
  Relay to stay closed. A store is slop's unit of access, so the viewer
  needs its own.
- **D2. Forward to relay's actor rather than copy snapshots into
  relay-share.** Copying would duplicate every snapshot and its access
  rules, and would need relay to write into relay-share. Forwarding keeps
  one source of truth; the cost is a second actor turn per call.
- **D3. Trust one designated store, not any store with a grant.** A grant
  to a store can exist for other reasons (a dashboard reading something),
  so speaking for people is a separate, explicit act of relay's admin.
- **D4. The id from `cause`, the rest from the viewer.** The id is what
  matters most (owner, people lists, invites), and the platform sets it.
  The store-as-itself principal has no email or audience of the person,
  so the viewer forwards those from its own `ctx.visitor`.
- **D5. A build step, not runtime loading.** relay-share's actor could
  read Relay's files through the binding (`t.files.text`) and the page
  could inject them. That would always match Relay's version, but it
  bypasses HTTP caching, sends ~300 KB through actor calls on every page
  load, and evaluates code that arrives as data. A built tree is ordinary
  static files.
- **D6. Not the same app pushed to two stores.** Pushing `apps/relay` to
  `relay-share` would carry the agent, the workspace code and every owner
  action into the guest-facing store, gated only by levels.
- **D7. Links follow the configuration.** With a viewer, links point at
  it. Without one, Relay opens its own links as before, so nothing breaks
  on a server that never sets one up.

## 11. Open questions and future work

- Old links that point at `/relay` keep working only for people with a
  level on relay. The owner can copy the new link from the Shares view. An
  automatic redirect from Relay to the viewer for visitors without a level
  would need the shell to load Relay for them, which is the thing this
  ticket avoids.
- `cause` is documented as provenance. If slop grows a first-class "act
  for this person through that store" principal, `share.viewer` should use
  it.
- A viewer for several Relay stores (one viewer, many workbenches) would
  need `relay` aliases per source. Not needed now.

## 12. References

- `apps/relay/actor.js`, `apps/relay/share/access.js`: SLOP3-048's actor and rules.
- `apps/relay/js/share.js`, `js/viewer.js`, `js/export.js` (`VIEWER_FILES`, `viewerHtml`).
- `pkg/actor/modules.go`: `storesModule`, `viaBinding`, `asSelf`, `selfOf`, `selfPrincipal`, `resolve`.
- `pkg/actor/actor.go`: `Visitor` (`Cause`, `Email`).
- `pkg/doors/pages/rtassets.go`: `serveAssetBlob` (aliases with `--assets`).
- `pkg/store/files.go`: `CommittedBy` (who gets a claim).
- `pkg/client/folder.go`: `ReadDir` (push reads regular files only).
- `slop help actors` ("Calls between stores", "A guest becomes an account"), `slop help access-control`.
- SLOP3-048 design: `ttmp/2026/12/15/SLOP3-048--…/design-doc/01-…md`.
