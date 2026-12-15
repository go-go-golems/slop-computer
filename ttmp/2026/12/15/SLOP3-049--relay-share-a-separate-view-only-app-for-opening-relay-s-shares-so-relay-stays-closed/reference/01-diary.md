---
Title: Diary
Ticket: SLOP3-049
Status: active
Topics:
    - apps
    - access
    - authz
    - actors
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay-share/actor.js
      Note: the forwarding actor
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-046/pkg/caps/db/db.go
      Note: DB.Space skips bindings without a prefix (the --assets finding)
    - Path: repo://ttmp/2026/12/15/SLOP3-049--relay-share-a-separate-view-only-app-for-opening-relay-s-shares-so-relay-stays-closed/scripts/01-relay-share-e2e.mjs
      Note: the end-to-end test through relay-share
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T11:48:48.722329552-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

The chronological record of SLOP3-049: relay-share, a separate view-only
app that opens Relay's shares so the relay store needs no guest grant.

## Step 1: research, the platform probe, the ticket and the guide

The user asked why only admins could open share links on slop.f. On slop.f,
relay has no grants, and the shell refuses a visitor without a level on the
store before Relay's actor can decide. They then asked: "can we have a
separate app that has access to the relay store, but is only there for
viewing ?" I answered with a sketch. This step checked the platform
mechanisms that sketch relies on, created the ticket, and wrote the guide.

### Prompt Context

**User prompt (verbatim):** "name it replay-share. build, create a new docmgr ticket + design doc, then impement and commit ."

**Assistant interpretation:** build the separate viewer app sketched in the
previous answer. "replay-share" read as **relay-share**, the user's
spelling of Relay's share viewer, to be confirmed in the report. Ticket
and design doc first, then implementation, with commits.

**Inferred user intent:** Relay's share links work for guests and members
without opening Relay itself.

### What I did

- Read the platform's calls between stores (`slop help actors`, "Calls
  between stores"), `pkg/actor/modules.go` (`viaBinding`, `Self`,
  `selfOf`, `selfPrincipal`), `serveAssetBlob` (`pkg/doors/pages/rtassets.go`),
  the claim rules (`slop help access-control`, `Store.CommittedBy`) and
  `pkg/client/folder.go` (push reads regular files only).
- Built a probe app (scratchpad `probe/`: an action `fwd` that calls a
  bound store's action `{as: 'self'}`, then writes a doc; an action `who`
  that returns `ctx.visitor`), pushed it to stores `probe` and `probet` on
  the fake test server (port 18361), bound `relay` and `tgt`, and granted
  `store:probe` view on both.
- `docmgr ticket create-ticket --ticket SLOP3-049 …`, the design doc
  (`design-doc/01-…`), this diary, six tasks.

### Why

- The design is safe only if the person's id reaches relay from the
  platform, not from the viewer's code. I wanted that confirmed on this
  branch before writing it down.

### What worked

- `slop call probe fwd '{"alias":"tgt","action":"who"}' --as bea@example.com --write`:
  the target saw
  `{'id': 'store:probe', 'audience': 'store', 'level': 'view', 'cause': 'usr_f76876f15c4d0324c174e940', 'email': None, 'via': {'door': 'actor', 'kind': 'store'}}`,
  and the write after the `await` succeeded (`wrote: yes`).
- As `--as anonymous`: `cause: None`.
- Through relay with a made-up id: `err: {code: 'not_found', message: 'It was removed, it expired, or the link is incomplete.'}`.
  Codes and messages survive the hop.

### What didn't work

- `slop store new probe` answered `error: conflict: store probe exists`: an
  old probe store from an earlier ticket on this test server. I pushed over
  it (rev 4).

### What I learned

- `cause` is exactly the person behind the action, and the target sees no
  email for a store. So relay can take the id from the platform, and the
  viewer has to forward audience and email from its own `ctx.visitor`.
- A guest's claim reaches only stores where the guest committed. A guest
  who redeems an invite through relay-share commits in relay only as the
  store, so relay-share must write something of its own.

### What was tricky to build

- Nothing yet. The subtle part was the claim path (design 4.4), which a
  forwarding design would otherwise lose without any error.

### What warrants a second pair of eyes

- Design section 5: relay trusts relay-share's code to forward audience and
  email honestly. That is a deliberate choice, made by relay's admin
  through `share.viewer`.

### What should be done in the future

- Phases 1 to 5 of the guide.

### Code review instructions

- Read the design doc sections 4 and 5 first.

### Technical details

- Probe stores `probe` and `probet` and the grant `store:probe` on relay
  exist only on the scratchpad test server; they are removed at the end.

## Step 2: Relay's actor, the page split, relay-share, the tests

This step built the design in four commits on PR #70's branch. Relay's
actor now trusts one designated viewer store. Relay's viewer code is split
so a second app can run it. `apps/relay-share` is the viewer.

On the test server, with relay closed to guests:

- the new end-to-end test passes 43/43, including a guest who accepts an
  invite and keeps it as an account;
- SLOP3-048's test passes 37/37, Relay's suite 44/44 and the export test
  24/24;
- unit tests: 38/38.

### Prompt Context

**User prompt (verbatim):** see Step 1. During this step the user added
"publish to f when done" (Step 3).

**Assistant interpretation:** implement phases 1 to 4 of the guide.

**Inferred user intent:** working share links for guests and members
without opening Relay.

**Commit (code):** fbeea17d (actor), 72ffa523 (relay-share and the
split), 9981039b (docs.js), 9b6cecc2 (dialog, README, guide).

### What I did

**Actor (fbeea17d).**

- `share/access.js`:
  - `forwarded(cause, f)`: the id from the cause, `audience` one of four
    (else guest), the email only for a signed-in audience, the name cut
    to 80;
  - `viewerSettings`;
  - `moveGuestShare` and `moveGuestInvite`.
- `actor.js`:
  - `viewerConfig()` reads `config/viewer`;
  - `visitor(ctx, args)` forwards only for `store:<cfg.store>`;
  - `share.viewer` (admin);
  - `share.claim` (viewer only, `to === cause`);
  - `moveGuest`, shared with the claim reactor;
  - `share.mine` returns `viewer`.
- `app.json`: rule `config` with `self`/`self`.
- Five new unit tests.

**Page split and the app (72ffa523).**

- `share.js` became the owner side and `shareview.js` the viewer side.
  `inRelay()` gates "Open my Relay" and the admin note.
- `viewer.js` split into `standins.js` and an export-only `viewer.js`;
  `VIEWER_FILES` gained `standins.js`.
- `apps/relay-share`: `app.json`, `actor.js`, `index.html`, `boot.js`,
  `build.mjs` (assembles `dist/` and refuses to delete a folder it didn't
  build), `test/build.test.mjs`, README.
- `viewer.test.js`: an `uncovered()` helper, and a test that
  `standins.js` covers relay-share's page.
- Both boots reload only when the fragment names another share
  (`OPENING`).

**Export in relay-share (9981039b).**

- The serializers moved to `docs.js` (`DOCS`). `store.js` delegates to
  them, and `bundleData` uses them directly.

**Dialog (9b6cecc2).**

- No email warning when a viewer is set.
- README "Sharing" covers both setups, plus the new files.
- SLOP3-046 guide 7.13: a paragraph pointing here.

**Test server setup:**

```sh
slop store new relay-share; node apps/relay-share/build.mjs; slop push apps/relay-share/dist --store relay-share
slop mount set apps.localhost:18361 /relay-share relay-share
slop bind set relay-share relay relay --prefix shares --assets
slop grant set relay store:relay-share view; slop grant set relay-share @guest view
slop policy set relay-share user.email @member on; slop grant rm relay @guest
slop call relay share.viewer '{"store":"relay-share","url":"http://apps.localhost:18361/relay-share"}'
```

**E2E:** `scripts/01-relay-share-e2e.mjs`.

### Why

- `restoreBundle`, the renderers and the viewer's boot already existed
  for the export file. Splitting files rather than copying code keeps one
  copy of everything that draws other people's content.

### What worked

- CLI checks (bea's restricted share `sh48a26b9b…`):
  - before `share.viewer`, `slop call relay-share share.open … --as bea@example.com`
    answered `audience_required: Sign in to open this.`;
  - after, it answered `as: person`;
  - cal got `not_found`, anonymous `audience_required`;
  - `share.viewer` as bea: `not_found: relay has no action "share.viewer"`
    (she has no level on relay);
  - the probe store forwarding bea's email: `audience_required`;
  - its `share.claim`: `permission_denied: Only Relay's viewer store forwards claims.`
- E2E 43/43. Highlights:
  - `/relay` asks a guest and bea to sign in;
  - links and invite links point at `/relay-share`;
  - the calculator moved ($1,610 → $5,368) and the artifact ran;
  - relay's upload drew on relay-share's origin;
  - Export built the interactive file in relay-share;
  - eve (guest) accepted a guests-allowed invite and was listed as
    `vis_…`. After signing in and clicking **Keep it**, the share listed
    `usr_…` and the guest id was gone.

### What didn't work

- `node --check actor.js`:
  `SyntaxError: missing ) after argument list` at `on: {`. My edit
  replaced the `on:` block with new actions *followed by* `},\n\n  on: {`,
  so `share.viewer` and `share.claim` landed after `actions` had closed.
  Moved them inside.
- `node --test relay-share/test/ relay/test/`: `✖ relay/test 'test failed'`.
  Node 24 takes a directory argument as a file. Globs work.
- E2E run 1, 10/12:
  - `FAIL guest: the image is drawn from relay's upload, on relay-share's origin`.
  - `frame.evaluate: TypeError: ST.objBody is not a function … at bundleData (…/js/export.js:315:33)`.
    `bundleData` called `store.js`'s serializers, which relay-share
    doesn't load. They moved to `docs.js`.
- The image: `fetch('/_blob/<id>')` on relay-share's origin answered
  `404 text/html`. My first id was wrong: `files ls --zone assets` printed
  a `sha256`, not the id. With the real path (`a05105902ef017dd563b54894d0f3a5a1`)
  it was still `404` with `--assets` alone and `200 image/png` with
  `--prefix shares --assets`. `DB.Space` (`pkg/caps/db/db.go`) skips
  bindings without a prefix (`if b.Prefix == "" … continue // a read alias for the actor and slop.stores only`),
  and `AssetStores()` reads only those aliases.

### What I learned

- `slop bind set --help` says `--assets` lets the store's "pages show
  them". In code, that holds only for prefix bindings. Either the help or
  `DB.Space` should change. I left the platform alone and used a prefix on
  an actor-only collection.
- An action that commits nothing is not "doing something" for claims
  (`CommittedBy`). relay-share's `guests/<vis_…>` write is what makes the
  claim reach it, and the e2e proves the whole chain.

### What was tricky to build

- Running Relay's renderers in a second app without loading its
  workspace code. Classic scripts share one scope:
  - a name declared in two files breaks the page;
  - a name used but declared nowhere breaks it at run time.

  `viewer.test.js` now checks both directions for relay-share's script
  list.

### What warrants a second pair of eyes

- `visitor(ctx, args)` in `apps/relay/actor.js`: only
  `ctx.visitor.id === 'store:' + cfg.store` forwards, and the id always
  comes from `cause`.
- The binding's prefix (`shares`) and what a page could read through
  `relay/…`: `explain can relay-share --path relay/x` gave `need: view`
  for bea, who has none on relay.

### What should be done in the future

- Decide whether `--assets` without a prefix should serve uploads to
  pages (then fix `DB.Space`), or fix `slop bind set --help`.

### Code review instructions

- `git show fbeea17d` (actor and tests), then `72ffa523`, `9981039b`,
  `9b6cecc2`.
- `node --test apps/relay/test/*.test.js apps/relay-share/test/*.test.mjs`.
- E2E: the setup above on a fake server, then
  `RELAY_HELPERS=… PW_DIR=… node scripts/01-relay-share-e2e.mjs <port> <out>`.

### Technical details

- Forwarded args: `for: {audience, email, name}`. Relay ignores them
  unless the caller is the designated viewer.
- `config/viewer`: `{store, url, at, by}`.

## Step 3: published to slop.f

The user asked: "publish to f when done". slop.f already ran this branch's
platform (Step 3 of SLOP3-048: binary at 6e2692e7, and no platform commits
since), so only the apps and their wiring went up. A guest browser opened a
share there through relay-share, while `/relay` asked them to sign in.

### Prompt Context

**User prompt (verbatim):** "publish to f when done"

**Assistant interpretation:** push Relay and relay-share to slop.f and
connect them as on the test server: the binding, the grants (including
`@guest view` on relay-share, which is what the viewer is for), the email
policy, and `share.viewer`.

**Inferred user intent:** share links work on f for people without access
to Relay.

### What I did

```sh
SLOP_SERVER=local slop store new relay-share
slop push apps/relay --store relay                        # rev 211
node apps/relay-share/build.mjs && slop push apps/relay-share/dist --store relay-share   # rev 2
slop mount set apps.slop.f.scapegoat.dev /relay-share relay-share
slop bind set relay-share relay relay --prefix shares --assets
slop grant set relay store:relay-share view
slop grant set relay-share @guest view
slop policy set relay-share user.email @member on
slop call relay share.viewer '{"store":"relay-share","url":"https://apps.slop.f.scapegoat.dev/relay-share"}'
```

- Then a throwaway anyone-share. `share.save` and `docs set` wrote one
  chunk, and `share.publish` published it. A Playwright guest opened
  `https://apps.slop.f.scapegoat.dev/relay-share#share=…&key=…`. Afterwards
  `share.remove` and `docs rm` cleaned up (`docs get` → `not_found`).

### What worked

- `broken: ""` for both apps. Relay's grants are now only
  `store:relay-share view`; relay-share's are `@guest view`.
- `explain can`: anonymous is `none` on relay and `view` on relay-share.
- The guest saw both messages ("shared by …, updated 3 min ago",
  Export ▾) with no page errors. On `/relay` the shell said
  "Sign in to open this."

### What didn't work

- Nothing.

### What should be done in the future

- Owners' existing links to `/relay` keep working only for people with a
  level on relay. Copy links again from the Shares view.
