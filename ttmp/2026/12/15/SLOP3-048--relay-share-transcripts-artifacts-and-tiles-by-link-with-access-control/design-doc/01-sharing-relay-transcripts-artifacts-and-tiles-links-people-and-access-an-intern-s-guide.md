---
Title: 'Sharing Relay transcripts, artifacts and tiles: links, people and access, an intern''s guide'
Ticket: SLOP3-048
Status: active
Topics:
    - apps
    - access
    - authz
    - identity
    - runtime
    - actors
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-computer/pkg/actor/actor.go
      Note: 'Visitor, Seen, ctxObject: where ctx.visitor.email is added'
    - Path: abs:///home/manuel/code/wesen/slop-computer/pkg/doors/pages/assets/shell.js
      Note: 'the shell: view message, fragment mirroring, ?k= invitations'
    - Path: abs:///home/manuel/code/wesen/slop-computer/pkg/rt/rules.go
      Note: 'CanRead: data/users private paths'
    - Path: abs:///home/manuel/code/wesen/slop-computer/web/runtime/src/caps.ts
      Note: the slop capability, where pageUrl() goes
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/export.js
      Note: exportBundle and the closure a share reuses
ExternalSources: []
Summary: 'How Relay lets a person share a chat, an artifact, a widget, a doc or an image by link: who can open it (anyone, signed-in people, named people, invite links), how the link''s secret works, what the actor stores and checks, how the shared copy is drawn read-only, and the two small platform additions it needs (ctx.visitor.email, slop.pageUrl).'
LastUpdated: 2026-12-15T11:30:00-05:00
WhatFor: Understanding, building and reviewing sharing in Relay
WhenToUse: Before changing apps/relay/actor.js, js/share.js, or the platform pieces sharing relies on
---

# Sharing Relay transcripts, artifacts and tiles: links, people and access

## 1. What this is, and how to read it

Relay (`apps/relay/`, SLOP3-046) is a slop app where a person chats with a
model, and the chat makes things: widgets (calculators, charts, tables),
artifacts (small HTML apps), long docs and images. Today everything a person
makes is **private**: Relay keeps it under `data/users/<their id>/relay/`, a
path slop lets nobody else read. SLOP3-047 added a way to take something
out: an HTML file that works like the tile. That is a copy you mail around.
This ticket adds the thing people actually ask for: **a link**.

A person clicks **Share** on a chat or a tile, chooses who may open it, and
copies a link. Whoever opens the link sees the chat or tile in Relay itself,
read-only, drawn by the same code that draws it for the owner: widgets still
move, artifacts still run, docs still switch to Markdown. The owner decides,
per share:

- **Anyone with the link**, signed in or not (a "guest" in slop terms);
- **Signed-in people with the link** (any account on the server);
- **Only people I add**, by email, or by **invite links** that add whoever
  opens them;
- for how long (an expiry), and they can **reset the link** (the old one
  stops working), **update** the shared copy, or **stop sharing**.

This guide is written for someone new to slop. Section 2 explains the parts
of the platform you need: who a visitor is, how access is decided, what an
actor is, how a page runs inside its frame. Sections 3 to 9 are the design:
the data, the access check, the links, the actor's API, the owner's and the
viewer's pages. Section 10 covers two small additions to the platform
itself. Sections 11 to 14 cover security, deployment, testing and the
implementation plan. Read section 2 even if you know Relay: most of the
design follows from what the platform does and does not let an app do.

Conventions: file references are relative to the repository root
(`apps/relay/js/ui.js`); help pages are named by slug (`slop help actors`);
`usr_…` is a person's id, `vis_…` a guest's, `sh…` a share's.

## 2. Background: the parts you need

### 2.1 Relay in five minutes

```text
apps/relay/
  app.json          manifest: capabilities db, user, agent, assets, downloads
  index.html        the page: header, sidebar, dock, scripts in order
  style.css
  js/core.js        pure logic (also loaded by node tests): tool specs, session
                    keys, the RunReducer, starters, embedJson/embedJs
  js/ui.js          state S, the dock (tiles of tabs), sidebar, palette, READONLY
  js/chat.js        markdown, transcript parts, composer
  js/views.js       artifact, doc, widget, library, events views
  js/images.js      image ops, the lightbox
  js/export.js      Markdown/HTML/PDF/SVG/PNG exports, exportBundle (SLOP3-047)
  js/store.js       persistence (ST): documents under data/users/<uid>/relay
  js/agent.js       sessions and runs on the agent capability (AG)
  js/tools.js       the tools' execute functions
  js/boot.js        capabilities, restore, default layout
  js/viewer.js      only inside an exported HTML file (SLOP3-047)
```

The page's state is one object, `S` (`js/ui.js`): `S.objs` maps ids to
**objects**: chats (`type: 'chat'`, with `msgs`), widgets, artifacts (with
`versions`), docs (with `sections`) and images. The **dock** is a tree of
**tiles**; each tile holds **tabs**; a tab is a `{view, ref}` pair such as
`{view: 'chat', ref: 'c1x'}`. `VIEWS[view](tab)` draws a tab. A chat's
messages hold **parts** (`text`, `think`, `tool`, `widget`, `art`, `doc`,
`images`, `form`, `confirm`, `choices`, `agents`, `fail`, …), each drawn by
`PARTS[t]` in `js/chat.js`.

**Persistence** (`js/store.js`, object `ST`). Every document lives under
`data/users/<uid>/relay/<collection>/<id>`: `chats/<cid>`, `msgs/<cid>.<n>`,
`objs/<oid>`, `code/<aid>.<n>` (an artifact version's code), `meta/workspace`.
`ST.chatBody(c)`, `ST.msgBody(c, m)` and `ST.objBody(o)` turn objects into
the document shapes; `restoreWorkspace` in `js/boot.js` turns them back.

**SLOP3-047 made Relay draw read-only.** A global `READONLY` flag (in
`js/ui.js`) hides every control that changes something: the composer,
Regenerate, Retry, approvals, choices, New chat, starters. And
`exportBundle(root)` in `js/export.js` collects **the closure** of what a tab
shows (a chat brings its messages on every branch, the widgets, artifacts,
docs and images its parts name, and its subagent chats) and serializes it in
the database's shapes:

```js
data = { v: 1, app: 'relay', exportedAt, title, root: {view, ref},
         chats: [{id, ...chatBody, msgs: [msgBody…]}],
         objs:  [{id, ...objBody, src?}],          // src for images
         code:  {"<aid>.<n>": "<html>"},           // every artifact version
         models: [{provider, id, name}] }
```

`js/viewer.js` rebuilds `S.objs` from such a `data` and opens the root tab.
**Sharing reuses all of this.** A share is that same `data`, stored on the
server instead of in a file, and drawn by the live Relay page in READONLY
mode instead of by a standalone file.

### 2.2 Who is visiting: principals, audiences, guests

Every call to slop is made by a **principal** (`slop help access-control`):

| Kind | Id | Who |
| --- | --- | --- |
| user | `usr_…` | a person who signed in (email, OIDC) |
| guest | `vis_…` | a browser without an account, given an id by cookie when it opens a store that admits guests |
| delegate | `dlg_…` | the CLI or a script acting for a person, within limits |
| store | `store:<id>` | a store's own actor (alarms, reactors) |

From a person's role slop computes an **audience**: `guest`, `member`,
`subscriber`, `admin` (plus `store`). Audiences nest as groups:
`@admin ⊆ @subscriber ⊆ @member ⊆ @guest`. A grant to `@guest` reaches
everyone; a grant to `@member` reaches everyone signed in. A person whose
account waits for approval (`pending`) has the guest audience. Note that
`ctx.visitor.guest` (no account) and `audience === 'guest'` (no account,
*or* a pending account) are different questions; sharing asks the second
when it means "signed in".

A guest **who signs in** in the same browser is asked "Keep what you did as a
guest?"; if they keep it, slop moves the guest's grants and private documents
to the account and tells every app whose actor has a `claim` reactor
(section 2.4). This matters for invite links opened by guests (section 6.3).

### 2.3 What a visitor may do on a store: levels, grants, rules

A **store** is one app's data (Relay's is the store `relay`). On a store a
principal holds a **level**, `view < interact < admin < owner`, computed
fresh on every call from ownership, the admin role and **grants**
(`slop grant set relay @member interact`). Guests are capped at `interact`.
A store you hold no level on is invisible (`not_found`), and the shell will
not open its page.

Two platform rules shape this design:

1. **Grants are per store, not per document.** slop has no "let Bea read
   this one chat". Its **invitations** (`slop invite new <store>`, the `?k=`
   share links of `slop help access-control`) also give a level on a *whole
   store*. So a per-item share cannot be a platform grant: the app must
   decide per item, in its actor.
2. **`data/users/<id>/…` is private** (`pkg/rt/paths.go:46` `privateOwner`,
   `pkg/rt/rules.go:144` `CanRead`). Through a page or the CLI, everyone but
   that person (admins and the store's owner included) reads such a path as
   missing. Relay keeps everything there, so a viewer's page can never read
   the owner's chat directly, whatever we grant.

An app's `app.json` adds **document rules** on top: per path, the level
needed to read and write. A rule level `self` is met by nobody (only a
deeper `{self}` rule opens it), which is how an app says "only my actor
writes here".

### 2.4 Actors: the app's server half

An **actor** (`slop help actors`) is the file named by `"actor"` in
`app.json`, run on the server for one store. Pages call its **actions**:

```js
// actor.js
defineActor({
  actions: {
    'share.open': { requires: 'view', run(ctx, args) { … return {…}; } },
  },
  on: { claim(ctx, commit) { … } },   // a guest became an account
});
// page
const slop = await claude.use('slop');
const r = await slop.call('share.open', { id, key });
```

What makes the actor the right place for sharing:

- **`requires`** is checked before the action runs: a caller with no level
  on the store gets `not_found`, below it `permission_denied`.
- **`ctx.visitor`** says who is calling: `{id, name, audience, level, guest,
  …}` (`pkg/actor/actor.go:41` `type Visitor`). The page cannot forge it.
- **The actor's `db` is the store's own, without the page rules**, and it
  reads the store's **private paths too**: `Actor.resolve` in
  `pkg/actor/modules.go:350` hides only *another store's* private documents
  (`pkg/rt/space.go:146` `target`). So Relay's actor can read
  `data/users/<owner>/relay/…` and hand it to someone the owner chose, after
  checking. That is the whole trick: the owner's data stays private to
  pages, and the actor is the gatekeeper that decides who sees a copy.
- Each action runs as **one transaction** (a turn, at most 5 s of
  JavaScript), and its writes commit together.
- `use('crypto')` gives `randomBytes`, `randomUUID` and
  `createHash('sha256')` (`pkg/actor/bridge.go`), enough for secrets and
  their hashes.

Limits that matter here (`slop help actors`, "Limits and timeouts"): one
document is at most **256 KiB**; a store holds at most **25,000** documents;
a turn runs at most **5 s**.

### 2.5 The page runtime: shell, frame, fragment

When someone opens `https://apps.slop.f.scapegoat.dev/relay`
(`slop help page-runtime`):

```text
 browser tab: https://apps…/relay#share=sh8f…&key=3c1…
 ┌──────────────────────────────────────────────────────────────┐
 │ shell (apps… origin)                                          │
 │  POST /_site/views {path:"/relay"} → a view (id, secret, url) │
 │  401 → "Sign in to open this."   403 → "You do not have…"     │
 │ ┌──────────────────────────────────────────────────────────┐ │
 │ │ frame: https://s<hex>.<sandbox>/v/<snapshot>/#share=…    │ │
 │ │  Relay's index.html; claude.use('db'|'user'|'slop'|…)    │ │
 │ │  calls /_rt/rpc with the view secret (no cookies)        │ │
 │ └──────────────────────────────────────────────────────────┘ │
 └──────────────────────────────────────────────────────────────┘
```

Facts the design depends on, with where they live:

- The shell opens the view **before** the app loads. Someone with no level on
  the store sees "Sign in to open this" (a guest) or "You do not have access"
  (a member), and Relay never runs (`pkg/doors/pages/assets/shell.js:104`
  `open`, `pkg/doors/pages/live.go:256` `siteOpenView`). So for a guest to
  open a share at all, **the store `relay` must admit guests**: a grant
  `@guest view`.
- The page runs on its own **sandbox origin**, framed. The shell answers with
  `Referrer-Policy: same-origin` (`pkg/doors/pages/live.go:728`), so the frame
  **cannot learn the public address** (`/relay` on `apps…`) it was opened at.
  A page that wants to show "copy this link" has no way to build the link
  today. Section 10.2 adds `slop.pageUrl()`.
- The **fragment** (`#…`) is passed into the frame when it opens
  (`frame.src = view.url + location.hash`, `shell.js:122`) and mirrored back
  to the address bar when the page changes it (`shell.js:273`, at most 1024
  characters). Sign-in keeps it (`signIn` builds the return URL with
  `location.hash`, `shell.js:40`). A fragment is never sent to a server, so
  it never lands in access logs or `Referer` headers. **Share secrets travel
  in the fragment.**
- `?k=` in the query is taken by the shell for platform invitations
  (`shell.js:27`). Shares must not use `k`.
- A frame reload says `hello` again and the shell answers with the view
  (`shell.js:230`), so the page can `location.reload()` itself.

### 2.6 Assets: `/_blob/<id>` URLs are capabilities

Relay uploads images as **assets** and keeps their ids (`slop help
capability-assets`). `/_blob/<id>` on the store's sandbox origin serves the
bytes to **anyone who knows the id**, without a level: "The URL is the
capability". A shared chat can therefore show the owner's images to a guest
by id. The flip side: once a viewer has seen an image's URL, revoking the
share does not revoke the image (section 11).

## 3. Requirements

From the request: "sharing transcripts / artifacts / tiles by creating links
and controlling access (guest / anonymous / logged in users / specific
users / invite links / private links that only people with the link can
use)".

| # | Requirement | How it is met |
| --- | --- | --- |
| R1 | Share a chat (transcript) | a share whose root is `{view: 'chat'}`; the closure brings its widgets, artifacts, docs, images and subagent chats |
| R2 | Share a tile: artifact, widget, doc, image | a share whose root is that tile |
| R3 | It looks and works like the tile | the viewer's Relay draws it with the same renderers, READONLY (SLOP3-047) |
| R4 | Guests / anonymous viewers | general access **Anyone with the link**; the store admits guests (`@guest view`) |
| R5 | Logged-in users | general access **Signed-in people with the link** |
| R6 | Specific users | the share's **people**: emails (matched against the viewer's verified email) and account ids |
| R7 | Invite links | per-share invite tokens with uses and expiry; opening one adds the opener to people |
| R8 | Private links: only people with the link | every link carries a random **key** (128 bits) in the fragment; the bare share id opens nothing for strangers; **Reset link** changes the key |
| R9 | Control | expiry, stop sharing, update the copy, keep it updated, see opens |

Non-goals: editing or commenting by viewers (a share is read-only); listing
shares publicly (a gallery); copying a share into the viewer's own workspace
("remix"); sharing across slop servers. Section 16 discusses each.

## 4. Design overview

```text
  OWNER'S RELAY PAGE                     RELAY ACTOR (store "relay")              VIEWER'S RELAY PAGE
  ──────────────────                     ───────────────────────────              ───────────────────
  Share… dialog                                                                   opens  …/relay#share=ID&key=K
   │ settings ─ slop.call('share.save') ─▶ shares/ID  {owner, access, people,
   │                                      keyHash, v, chunks, …}
   │ snapshot = bundleData(root)                                                  boot sees #share=…
   │ JSON → chunks of 80k chars                                                    │
   │ db.set(data/users/OWNER/relay/                                                │
   │        shared/ID.v.n)  ─────────────▶ (owner's private documents)            │
   │ slop.call('share.publish', {v, n}) ─▶ checks the chunks exist, sets v        │
   │                                                                               │
   │                                       'share.open' {id, key, invite} ◀─────── slop.call
   │                                        decide(ctx.visitor, share, key)        │
   │                                        → {title, kind, v, chunks, as}  ──────▶│
   │                                       'share.chunk' {id, key, n}  ◀────────── │ ×chunks
   │                                        decide(…) again; read OWNER's          │
   │                                        data/users/OWNER/relay/shared/ID.v.n ─▶│
   │                                                                               ▼
   │                                                                   READONLY = true
   │                                                                   restoreBundle(data)
   │                                                                   open the root tab
```

Four decisions shape it; section 15 gives the alternatives.

1. **The actor decides who may open a share.** Platform grants are per store
   (2.3), so per-item access must be app logic. The actor is the only code
   that sees an unforgeable `ctx.visitor` and can read the owner's private
   documents.
2. **A share is a snapshot.** It is the SLOP3-047 bundle taken when the owner
   shares (or updates). Messages the owner adds later are not shared until
   they update, which is what people expect from a shared chat link (and
   what claude.ai and ChatGPT do). An option, **Keep it updated**, has the
   owner's page republish after changes while it is open.
3. **The content stays in the owner's private space.** The owner's page
   writes the snapshot's chunks to `data/users/<owner>/relay/shared/…` with
   its ordinary `db`; the actor stores only the share's *record* (who may
   open it) in an actor-only collection, and reads the chunks for viewers it
   admits. Big writes go through the path Relay already uses; the record
   cannot be touched by any page.
4. **Secrets live in the fragment and are stored hashed.** The key and invite
   tokens are random, sent only in `#…`, compared by SHA-256 hash.

## 5. Data model

### 5.1 `shares/<id>`: the share record (actor-only)

One document per share. Pages can neither read nor write it (rule
`read: self, write: self`, section 12.1); only the actor does.

| Field | Type | Meaning |
| --- | --- | --- |
| `owner` | `usr_…` | who made it; set from `ctx.visitor.id`, never from arguments |
| `ownerName` | string | shown to viewers ("Shared by …"); from `ctx.visitor.name` |
| `root` | `{view, ref}` | what is shared: `chat`, `artifact`, `widget`, `doc` or `image`, and its id in the owner's workspace |
| `title` | string ≤ 200 | shown in the viewer's header and in lists |
| `general` | `restricted` \| `members` \| `anyone` | who the link (with its key) admits, beyond the people listed |
| `people` | `[{id?, email?, via, at, name?}]` ≤ 200 | named people; `via` is `owner` (added by email in the dialog) or `inv_…` (an invite link) |
| `peopleIds`, `peopleEmails` | string arrays | flat copies of `people` for `array-contains` queries (`share.withMe`) |
| `keyHash` | hex | SHA-256 of the link's key |
| `keyAt` | ms | when the key was made (reset) |
| `expiresAt` | ms \| 0 | after this the share opens for nobody but its owner; 0: never |
| `follow` | bool | the owner's page republishes after changes |
| `v` | int | the published content version (0: nothing published yet) |
| `chunks`, `bytes` | int | how the version is split; total characters |
| `created`, `updated`, `publishedAt` | ms | |
| `opens`, `lastOpenAt` | int, ms | how often it was opened by others |

The id is `sh` + 32 hex characters (`crypto.randomBytes(16)`), 128 random
bits. The key is another 32 hex characters, returned **once** to the owner's
page and stored only as its hash.

### 5.2 `invites/<hash>`: invite links (actor-only)

| Field | Meaning |
| --- | --- |
| (document id) | the first 40 hex characters of SHA-256 of the token: looked up directly, never scanned |
| `share` | the share it adds people to |
| `owner` | the share's owner (who may list and revoke it) |
| `note` | the owner's label ("for Bea") |
| `uses`, `used` | how many people it may add (0: unbounded); how many it added |
| `expiresAt` | ms or 0 |
| `guests` | whether a guest (no account) may redeem it; default false |
| `by` | the ids it added (so opening again uses nothing) |
| `created` | ms |

The page shows an invite's id as `inv_` + the first 12 characters of the
hash, so the owner can tell invites apart and revoke one.

### 5.3 `data/users/<owner>/relay/shared/<id>.<v>.<n>`: the content

The snapshot's JSON, split into chunks of at most 80,000 UTF-16 units (a
document is at most 256 KiB; 80,000 units is at most 240,000 bytes of UTF-8
even if every character takes three bytes). A chunk never ends between the
two halves of a surrogate pair, because Go's JSON decoder would replace a
lone surrogate with U+FFFD. A share has at most 64 chunks (about 5 MB);
images are referenced by asset id (section 9.2), so few shares come close.

```json
{ "s": "…80,000 characters of the bundle's JSON…", "n": 0, "of": 3, "v": 2 }
```

The owner's page writes them (its own private path, so the default rules
allow it) and deletes the previous version's after publishing a new one.
Viewers never read them directly: they cannot (2.3), and the actor reads them
for them.

### 5.4 Counting documents

A share costs 1 record + its chunks + 1 per invite, against the store's
25,000 documents, shared by everyone using Relay. A chat of 40 messages is
roughly 2 chunks. Stop sharing deletes all of a share's documents.

## 6. Access: who gets in

### 6.1 The three settings

The dialog asks three things, the way Google Docs does:

1. **General access**: what the link does for someone not listed.
   - *Restricted*: nothing. Only the owner and the people listed open it.
   - *Signed-in people with the link*: anyone with an account on this
     server who has the full link (with its key).
   - *Anyone with the link*: anyone with the full link, guests included.
2. **People**: emails and accounts that may open it without the key, and
   after signing in. A person added by email is matched when they open the
   link signed in with that email (section 10.1 for how the actor learns it).
   People added through invite links are stored by account id (or guest id).
3. **Invite links**: links that put whoever opens them on the people list,
   up to a number of uses, until an expiry, optionally refusing guests.

Plus **expiry** for the whole share, **Reset link** (a new key; links with
the old key stop working for everyone not listed), **Update** and **Stop
sharing**.

### 6.2 The decision

`decide` runs in every `share.open` and every `share.chunk`, so a change
(reset, removal, expiry, stop) takes effect on the next call.

```js
// apps/relay/share/access.js (shared by actor.js and the node tests)
function decide(share, v, key, now, hash) {
  // share: the record or null; v: ctx.visitor (+ email); key: from the fragment
  if (!share) return no('gone');
  if (v.id && v.id === share.owner) return yes('owner');           // owners always see their own
  if (share.expiresAt && share.expiresAt <= now) return no('gone');
  if (!share.v) return no('empty');                                 // nothing published yet
  const listed = share.people.some(p =>
    (p.id && p.id === v.id) || (p.email && v.email && p.email === v.email.toLowerCase()));
  if (listed) return yes('person');
  const keyOk = !!key && hash(key) === share.keyHash;
  const signedIn = ['member', 'subscriber', 'admin'].includes(v.audience);
  if (keyOk && share.general === 'anyone') return yes('link');
  if (keyOk && share.general === 'members') return signedIn ? yes('link') : no('sign_in');
  // restricted, or no/wrong key
  if (!signedIn) return no('sign_in');          // they may be listed under an account
  return no(keyOk ? 'not_listed' : 'gone');      // a wrong key looks like a missing share
}
```

| Visitor ↓ / share → | restricted | members + key | anyone + key | no or wrong key |
| --- | --- | --- | --- | --- |
| owner | ✔ owner | ✔ owner | ✔ owner | ✔ owner |
| listed person (id or verified email) | ✔ | ✔ | ✔ | ✔ |
| member, not listed | ✖ not_listed | ✔ link | ✔ link | ✖ gone |
| guest (or pending), not listed | ✖ sign_in | ✖ sign_in | ✔ link | ✖ sign_in |
| anyone, after expiry or stop | ✖ gone (owner ✔) | | | |

How the page shows each refusal (`ctx.fail` code in brackets):

| Reason | Code | The viewer sees |
| --- | --- | --- |
| `gone` | `not_found` | "This link does not work: it was removed, it expired, or it is incomplete." |
| `empty` | `unavailable` | "Nothing has been shared here yet." |
| `sign_in` | `audience_required` | "Sign in to open this" with a Sign in button (`slop.signIn()`; the fragment survives) |
| `not_listed` | `permission_denied` | "You do not have access. Ask {ownerName} to add {your email}." |

Two details:

- A wrong key answers like a missing share, so a share id seen somewhere
  (in a log, over a shoulder) says nothing about the share. Share ids and
  keys are 128 random bits each; guessing is not a concern, but the answer
  stays uniform anyway.
- A listed person needs no key: a restricted share's link is just
  `#share=<id>`, and forwarding it to someone not listed gives them nothing.

### 6.3 Invite redemption

`share.open` takes an optional `invite` token. Before deciding:

```js
function redeem(ctx, share, token) {
  const inv = db.doc('invites/' + hash(token).slice(0, 40)).get();
  if (!inv.exists || inv.share !== share.id) return 'invalid';
  if (inv.expiresAt && inv.expiresAt <= ctx.now) return 'expired';
  const v = ctx.visitor;
  if (!v.id) return 'invalid';
  if (v.audience === 'guest' && !inv.guests) return 'sign_in';   // the page offers Sign in; the fragment keeps the token
  if (inv.by.includes(v.id)) return 'ok';                          // a second open uses nothing
  if (inv.uses && inv.used >= inv.uses) return 'used_up';
  share.people.push({ id: v.id, via: inv.id, at: ctx.now, name: v.name || '' });
  inv.used++; inv.by.push(v.id);
  db.doc('invites/…').set(inv); db.doc('shares/' + share.id).set(share);
  return 'ok';
}
```

The page then replaces the fragment with `#share=<id>` (the invite has done
its job; the person is listed), so the token does not stay in the address
bar or in a bookmark.

A guest who redeems an invite (when the invite allows guests) is listed by
their `vis_…` id, which lives in that browser's cookie. If they later sign in
and keep what they did as a guest, slop delivers a **claim** to Relay's actor
(2.2), and its `claim` reactor replaces the `vis_…` id with the account's
`usr_…` id in every share's people.

## 7. Links

### 7.1 Shapes

```text
anyone / members:  https://apps.slop.f.scapegoat.dev/relay#share=sh8f0c…e2&key=3c1d…9a
restricted:        https://apps.slop.f.scapegoat.dev/relay#share=sh8f0c…e2
invite:            https://apps.slop.f.scapegoat.dev/relay#share=sh8f0c…e2&invite=7b44…c0
```

- The base (`https://…/relay`) comes from `slop.pageUrl()` (section 10.2).
  On a server without it, the dialog puts the fragment into the address bar
  (`location.hash = …`, which the shell mirrors) and says "copy the address
  from the address bar".
- The parameters are in the fragment, never the query: the shell owns `?k=`,
  and a fragment is never sent to a server (2.5).
- The key and invite tokens are shown to the owner when made. The share's
  key is kept **in the owner's own private documents**
  (`data/users/<owner>/relay/shares/<id>`, `{key}`), so the owner's dialog
  can show "Copy link" again later; the actor keeps only the hash. Invite
  tokens are shown once (like a password reset link); the owner makes a new
  one if lost.

### 7.2 Reset link

`share.save({id, resetKey: true})` makes a new key and hash. Everyone who
got in by the old link stops getting in at their next open; listed people
are unaffected. The page stores the new key in the owner's document.

### 7.3 The viewer's lifecycle

```text
 open …#share=ID&key=K
   │ shell: does relay admit this visitor? (@guest view) ── no ──▶ "Sign in to open this"
   ▼
 Relay boot: hash has share= → bootShared()
   │ slop.call('share.open', {id, key, invite})
   ├─ not_found ─────────▶ "This link does not work…"
   ├─ audience_required ─▶ "Sign in to open this"  [Sign in] → back to the same #…
   ├─ permission_denied ─▶ "You do not have access. Ask …"
   ▼ ok {title, ownerName, v, chunks, as}
   │ slop.call('share.chunk', {id, key, n}) for n < chunks   (in parallel, 4 at a time)
   │ data = JSON.parse(chunks.join(''))
   │ READONLY = true; ST and AG stand-ins; restoreBundle(data, validate)
   ▼
 header: "{title} · shared by {ownerName} · {updated}"   [Export ▾] [Open my Relay]
```

## 8. The actor's API

All actions are in `apps/relay/actor.js`; the access logic and validation
are in `apps/relay/share/access.js`, a CommonJS file both the actor
(`require('./share/access.js')`) and node tests load. Every argument is
validated (types, lengths); every action fails with a `ctx.fail(code, msg)`
code the page understands.

| Action | `requires` | Arguments | Returns | Who |
| --- | --- | --- | --- | --- |
| `share.save` | interact | `{id?, root, title, general, people, expiresAt, follow, resetKey?}` | `{share, key?}`: `key` only when made or reset | owner (a new share: any interact caller, who becomes its owner) |
| `share.publish` | interact | `{id, v, chunks, bytes}` | `{share}` | owner; checks every chunk document exists, `v` = old `v` + 1 |
| `share.mine` | interact | `{}` | `{shares: [record without keyHash, with invites]}` | the caller's own |
| `share.remove` | interact | `{id}` | `{removed, chunks: {v, n}}` | owner; deletes the record and its invites (the page deletes the chunks) |
| `share.invite` | interact | `{id, uses, hours, guests, note}` | `{invite, token}` | owner; at most 50 invites per share |
| `share.uninvite` | interact | `{id, invite}` | `{removed}` | owner; people it added stay listed (remove them separately) |
| `share.open` | view | `{id, key?, invite?}` | `{share: {id, title, ownerName, root, updated, publishedAt, v, chunks, bytes, general}, as}` | anyone the decision admits; counts an open |
| `share.chunk` | view | `{id, key?, n}` | `{s, n, of, v}` | anyone the decision admits |
| `share.withMe` | view | `{}` | `{shares: [{id, title, ownerName, root, updated}]}` | shares listing the caller (id or email) |
| (reactor) `claim` | — | a guest became an account | — | replaces `vis_…` with `usr_…` in people |

`requires: 'view'` on the viewer's actions is the platform's floor: the
store must give the visitor `view` (the `@guest view` grant), and the actor
then decides per share. `share.withMe` queries `shares` twice
(`peopleIds` `array-contains` the caller's id; `peopleEmails`
`array-contains` their email): the record keeps those two flat arrays next
to `people` because a query cannot look inside objects in an array.

Errors (all reach the page as `e.code`):

| Code | When |
| --- | --- |
| `invalid_argument` | a bad field: unknown `general`, too many people, an email that is not one, a title too long |
| `not_found` | no such share, or not yours (`save`, `publish`, `remove`, `invite`), or the decision's `gone` |
| `audience_required` | the decision's `sign_in` |
| `permission_denied` | the decision's `not_listed` |
| `conflict` | `publish` with a `v` that is not the next one (two owner tabs publishing at once) |
| `unavailable` | `open` on a share with nothing published |

## 9. The page

### 9.1 Boot: three modes

`js/boot.js` decides before loading anything:

```js
async function boot() {
  initHeader(); …
  const share = parseShareHash(location.hash);          // {id, key, invite} or null
  if (share) return bootShared(share);                  // js/share.js
  const caps = …claude.use(...);
  const me = await caps.user?.me();
  if (!me?.id || !['interact', 'admin', 'owner'].includes(me.level)) return bootLanding(me);
  … the existing boot …
}
```

- **Shared mode** shows one share, read-only. It never initializes `ST`
  against the database (`ST.ok` stays false, so nothing is saved), and
  `AG.available` is false.
- **Landing mode** is for visitors who may open Relay (`view`) but not use
  it (`interact`): guests and members without a grant. It shows "Shared with
  you" (`share.withMe`) for signed-in people, and for guests a short note
  with Sign in. This mode exists because sharing grants `@guest view` on the
  whole store (section 12).
- **Normal mode** is today's Relay, plus the share controls.

### 9.2 The owner's side

- **Share…** appears in a tab's ⋯ menu (`tabMenu`), on a chat's bar, and in
  the palette ("Share <title>"). It opens the **share dialog** (`js/share.js`
  `openShareDialog(tab)`), which edits a draft of the settings and has
  buttons: Copy link, Reset link, Update now, Stop sharing, and the invite
  list (Copy, Revoke, + Invite link).
- **The Shares view** (`VIEWS.shares`, a tab like Library) lists the owner's
  shares (`share.mine`): title, kind, access, people, opens, updated, with
  Manage, Copy link, Update, Stop, and a "Shared with me" section.
- A shared object's tab title shows a small ⤴ mark, and the chat bar shows
  the access ("Shared · anyone with the link").

**Publishing** (create and update both end here):

```js
async function publish(share) {
  const data = await bundleData(share.root, { images: 'assets' });   // js/export.js
  const json = JSON.stringify(data);
  const pieces = chunkText(json, 80000);                              // never splits a surrogate pair
  if (pieces.length > 64) throw fail('too_big', …);
  const v = (share.v || 0) + 1;
  await Promise.all(pieces.map((s, n) => ST.save(ST.path('shared', `${share.id}.${v}.${n}`), { s, n, of: pieces.length, v })));
  const r = await slop.call('share.publish', { id: share.id, v, chunks: pieces.length, bytes: json.length });
  removeChunks(share.id, share.v, share.chunks);                       // the previous version
  return r.share;
}
```

`bundleData(root, {images})` is `exportBundle` without the HTML: the same
closure and the same document shapes. With `images: 'assets'` an image is
`{…objBody, src: '/_blob/<asset>'}` when it has an asset id, else its data
URL if under 300 KB, else no source (the viewer draws a placeholder). With
`images: 'inline'` (the HTML export) every image becomes a data URL, as
before.

**Keep it updated** (`follow: true`): while the owner's Relay is open, a
change to any object of the share's last closure schedules `publish` 20
seconds after the last change (and never while a run is streaming in that
chat). Closing Relay stops it; the next change after reopening republishes.

### 9.3 The viewer's side

`bootShared` (section 7.3) fetches and parses the snapshot and calls
`restoreBundle(data)`, the function `js/viewer.js` used to own (it moves to
`js/ui.js` so both use it) with **validation**, because a share is content
somebody else wrote, drawn in the viewer's own Relay origin (section 11):

- ids match `^[a-z]{1,3}[0-9a-z]{1,40}$`; `type` and widget `kind` are known
  (`WIDGETS[kind]`), others are dropped;
- an image `src` is `/_blob/<hex>` or `data:image/(png|jpeg|gif|webp);base64,…`;
- every URL drawn as a link is `http:` or `https:` (the sources part's
  `href` is the one place that took a URL as is; it now goes through
  `safeUrl`);
- parts whose `t` is unknown draw as `[t]` (already so).

The stand-ins `js/viewer.js` defines for the export file are installed on
the live `ST` and `AG` instead (`ST.loadCode` reads `data.code`, saves do
nothing, `AG.available = false`). The header shows the share's title, its
owner and date, **Export ▾** (the SLOP3-047 exports, which work on the
restored objects), and **Open my Relay** for viewers who can use Relay (it
clears the fragment and reloads).

## 10. Two platform additions

### 10.1 `ctx.visitor.email` in actors

**Gap.** Sharing "with bea@example.com" needs the server to know, when
someone opens the link, that they *are* Bea. The page can read the viewer's
email (`user.email()`, under the `email` scope and the `user.email` policy
cell), but a page's word is not proof: a visitor can change what their page
sends. `ctx.visitor` has no email today.

**Change.** `Visitor` gains `Email` (`pkg/actor/actor.go:41`), filled in
`Manager.VisitorOf` (`pkg/actor/manager.go:413`) from the signed-in person
(never for guests or stores). `Visitor.Seen` (`actor.go:971`) clears it, so
no projection leaks it by default (the page's `slop.visitor()` included);
`Actor.ctxObject` (`actor.go:990`) puts it back for the handler **only** when
the app declares the `email` scope and the `user.email` policy cell is on for
the visitor's audience: the same rule that already decides whether the
*page* sees the email. Nothing new is exposed to an app that could not
already show the viewer their own email.

```go
// actor.go, ctxObject
seen := ev.visitor.Seen(a.run.Manifest.Caps, false)
if a.run.Manifest.Caps.Scopes["email"] && a.m.policyFor(a.run.App, "user.email", ev.visitor.Audience) {
    seen.Email = ev.visitor.Email
}
```

Documented in `slop help actors` (the ctx table) and `slop help
capability-user`. Tested in `pkg/actor` (email present with scope and cell;
absent without either; absent for guests).

### 10.2 `slop.pageUrl()` in the page runtime

**Gap.** A page cannot build a link to itself: it runs on the sandbox
origin, and the shell's referrer policy hides the public address (2.5).

**Change.** The shell already posts `{type: 'view', view, secret,
expiresAt}` to the frame (`shell.js:73` `give`). It adds `page:
location.origin + location.pathname` (no query, no fragment: never a
secret). The runtime (`web/runtime/src/transport.ts:95`) keeps it, and the
`slop` capability (`web/runtime/src/caps.ts:325`) gains `pageUrl()`,
synchronous, returning that string, or `""` before the view arrives or under
an older shell. The built runtime is `pkg/doors/pages/assets/claude.js`
(`make runtime`). Documented in `slop help capability-slop`; tested in
`web/runtime/test`.

Relay feature-detects both: without `ctx.visitor.email` the dialog says
"email matching is off on this server" and offers invite links instead;
without `pageUrl` it uses the address-bar fallback (7.1).

## 11. Security

The threat model: a share's **owner** may be hostile to its viewers (they
craft a share); a **viewer** may be hostile to the owner (they try to read
more than was shared, or keep access); a **bystander** may see a link or an
id.

| Threat | Mitigation |
| --- | --- |
| A crafted share runs script in the viewer's Relay origin, where the viewer's own `db` and agent are reachable | Relay draws shared content only through its renderers, which escape all text (`esc` first, then a fixed set of tags; links only `https?:`); `restoreBundle` validates ids, kinds, image sources and URLs (9.3); artifacts run in `sandbox="allow-scripts allow-forms"` frames without `allow-same-origin` (an opaque origin, `js/views.js` `ART_SANDBOX`); shared mode never initializes the viewer's own storage |
| A viewer reads other objects of the owner | The actor reads only `shared/<id>.<v>.<n>` chunks of the share it admitted the caller to, under the owner the record names; the record's `owner` comes from `ctx.visitor.id` at creation, never from arguments |
| A viewer edits a share or adds themselves | Records live under `shares/` and `invites/`, which only the actor writes (rule `self`); owner-only actions check `record.owner === ctx.visitor.id` |
| A page lies about the viewer's email | The actor uses `ctx.visitor.email` (10.1), which the server fills from the session |
| A leaked link | Reset link changes the key; Stop sharing deletes it; expiry; restricted shares need identity, not the link |
| An id seen in a log | Ids alone open nothing; a wrong key answers "not found" (6.2) |
| Secrets in server logs or Referer | Keys and tokens are only in the fragment; stored as SHA-256 hashes; the owner's copy of a key is in their private documents |
| An invite forwarded around | `uses` bounds it; `guests: false` by default makes each redeemer sign in; the owner sees who it added and can remove them |
| Revocation and images | Revoking stops `share.open`/`share.chunk` at once. Images are `/_blob/<id>` capabilities (2.6): a viewer who saw one can fetch it until the owner deletes the asset. Documented in the dialog ("Images stay reachable by people who already opened the share") |
| A viewer keeps what they saw | Inherent to sharing; the viewer can also export it (SLOP3-047). Not a goal to prevent |
| `@guest view` on the store opens Relay to everyone | Guests and view-only members see the landing page; they cannot write (`interact` is needed), cannot use the agent (the `sample` cell is off for guests and members unless an admin turns it on), and cannot upload (`assets` needs `interact`); every Relay document is under `data/users/…` (private) or actor-only paths |
| Store document quota (25,000) | At most 64 chunks per share, 50 invites per share; documents are deleted with the share |

## 12. Deployment and configuration

### 12.1 `app.json`

```json
{
  "title": "Relay",
  "type": "relay",
  "page": "index.html",
  "actor": "actor.js",
  "capabilities": {
    "db": { "rules": [
      { "path": "shares",  "read": "self", "write": "self" },
      { "path": "invites", "read": "self", "write": "self" }
    ] },
    "user": { "scopes": ["profile", "email"] },
    "agent": {}, "assets": {}, "downloads": true
  }
}
```

`self` in both is met by nobody, so only the actor touches these paths.
Pushing an `app.json` with an actor needs a platform admin (decision D9).

### 12.2 On the server

```bash
slop push apps/relay --store relay                 # the app, now with an actor
slop grant set relay @guest view                   # anyone may open Relay's page (shares; the landing page)
slop policy set relay user.email @member on        # the actor may see a signed-in viewer's email (sharing by email)
# optional: let every member use Relay itself
slop grant set relay @member interact
```

The first two are enough for links and invites; the third is needed for
sharing by email. On slop.f, the platform additions (section 10) need a
server built from this branch; until then Relay works without them (10.2).

## 13. Testing

- **Unit** (`apps/relay/test/share.test.js`, node): `decide` over the table
  in 6.2; `redeem` (uses, expiry, guests, a second open); argument
  validation; `chunkText` (sizes, surrogate pairs); `restoreBundle`'s
  validation drops bad ids, kinds, sources and URLs.
- **Platform**: `pkg/actor` tests for `ctx.visitor.email`; `web/runtime`
  tests for `pageUrl`.
- **End to end** (`scripts/02-share-e2e.mjs`, Playwright, on a `--llm fake`
  test server with two accounts and a guest browser):
  1. the owner builds a chat with a widget, an artifact and an image, shares
     it as *anyone with the link*;
  2. a guest browser opens the link: same messages and parts, the widget
     moves, the artifact runs, the image shows, no composer;
  3. *members*: the guest is asked to sign in; the second account gets in;
  4. *restricted* + the second account's email: they get in without the key,
     a third account does not;
  5. an invite link with 1 use: the first account to open it gets in and is
     listed, a second account gets "used up";
  6. Reset link: the old link stops working, a listed person still gets in;
  7. update: the owner adds a message and updates; the viewer sees it after a
     reload;
  8. Stop sharing: every viewer gets "does not work"; the chunk documents are
     gone;
  9. a crafted share (written through the owner's own `db`) with a
     `javascript:` source URL, an `onerror` image source and an unknown
     widget kind draws without running anything.

## 14. Implementation plan

| Phase | What | Files |
| --- | --- | --- |
| 1 | Platform: `ctx.visitor.email`; `slop.pageUrl()`; docs; tests | `pkg/actor/actor.go`, `pkg/actor/manager.go`, `pkg/actor/*_test.go`, `pkg/doors/pages/assets/shell.js`, `web/runtime/src/{transport,caps}.ts`, `web/runtime/test/`, `pkg/doors/pages/assets/claude.js` (built), `pkg/doc/topics/{40-actors,24-capability-slop,25-capability-user}.md` |
| 2 | The actor: records, decision, invites, claim; `app.json` | `apps/relay/actor.js`, `apps/relay/share/access.js`, `apps/relay/app.json`, `apps/relay/test/share.test.js` |
| 3 | The page: `bundleData`, `restoreBundle` + validation, `safeUrl`, shared and landing modes, the dialog, the Shares view, publish/update/follow | `apps/relay/js/{export,ui,chat,boot}.js`, new `apps/relay/js/share.js`, `apps/relay/index.html`, `apps/relay/style.css`, `apps/relay/js/viewer.js` |
| 4 | End-to-end tests | `ttmp/…/SLOP3-048…/scripts/02-share-e2e.mjs` |
| 5 | Docs, deploy | `apps/relay/README.md`, the SLOP3-046 guide, slop.f |

## 15. Decisions and alternatives

**D1. Per-item access in the actor, not platform grants.** Platform grants
and invitations are per store (2.3). A store per share (copy the snapshot
into a new store, grant it, mount it) would reuse platform invitations, but
costs a store per link, an admin to mount each, and leaves "specific people
by email" unsolved anyway. Per-document grants in the platform would be the
general answer and a much larger change; this design does not need it.

**D2. Snapshot, with update and follow, not live.** A live share (the actor
reads the owner's current chat on every open) would leak later messages the
owner never meant to share, would rebuild the closure server-side in 5-second
turns for chats of up to 1,000 messages, and would mean the server
reimplements the page's serialization. A snapshot is built by the code that
already builds exports; "Keep it updated" gives the live feel where wanted.

**D3. Content in the owner's private space; record in the actor's.** Writing
chunks through an action would push up to 5 MB through action arguments;
the page's own `db` already writes such documents. The record, which decides
access, is where no page can reach.

**D4. Fragment parameters, hashed secrets.** Query parameters reach server
logs and the shell owns `k`; fragments do not leave the browser. Hashes mean
a database dump opens no share.

**D5. Email matching through the platform (10.1), not through the page.**
The alternative, trusting the page's `user.email()`, lets anyone claim any
email. Invite links work without it.

**D6. `@guest view` on the whole store, with a landing mode.** The shell
refuses visitors with no level before the app loads (2.5), so the store must
admit guests for "anyone with the link". The landing mode keeps such
visitors from seeing an empty workspace they cannot save.

## 16. Open questions and future work

- **Remix**: a signed-in viewer copies a shared chat into their own Relay
  and continues it. Needs id remapping (the owner's ids may collide with the
  viewer's) and a choice about artifacts' versions.
- **Comments** on a share (the platform has a comments capability).
- **Public gallery**: shares the owner marks "listed", shown on the landing
  page.
- **Hide reasoning and steps**: an option to leave `think` and `tool` parts
  out of the snapshot.
- **Per-share images**: copy a share's images to share-scoped assets, so
  that revoking a share could also revoke its images.
- **Notify** listed people (slop sends no mail today).

## 17. References

- Help pages: `slop help access-control` (principals, audiences, grants,
  invitations, the claim), `slop help actors` (actions, ctx, limits, the
  claim reactor), `slop help capability-slop` (`call`, `visitor`, `signIn`),
  `slop help capability-user` (scopes, `user.email`), `slop help
  capability-assets` (`/_blob/` serving), `slop help page-runtime` (shell,
  frame, fragment).
- Platform code: `pkg/rt/paths.go:46` (`privateOwner`), `pkg/rt/rules.go:144`
  (`CanRead`), `pkg/rt/space.go:146` (`target`), `pkg/actor/modules.go:350`
  (`resolve`), `pkg/actor/actor.go:41` (`Visitor`), `:971` (`Seen`), `:990`
  (`ctxObject`), `pkg/actor/manager.go:117` (`allowed`), `:413`
  (`VisitorOf`), `pkg/actor/bridge.go` (crypto), `pkg/doors/pages/live.go:256`
  (`siteOpenView`), `:728` (referrer policy),
  `pkg/doors/pages/assets/shell.js` (invitations `?k=`, `give`, fragment
  mirroring, sign-in return), `web/runtime/src/transport.ts`,
  `web/runtime/src/caps.ts`.
- Relay: `apps/relay/js/export.js` (`exportBundle`, `collectExport`),
  `apps/relay/js/viewer.js` (stand-ins, `restoreExport`),
  `apps/relay/js/store.js` (`ST`), `apps/relay/js/boot.js`.
- Earlier tickets: SLOP3-046 (Relay), SLOP3-047 (interactive HTML exports).
