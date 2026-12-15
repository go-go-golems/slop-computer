---
Title: Diary
Ticket: SLOP3-048
Status: active
Topics:
    - apps
    - access
    - authz
    - identity
    - runtime
    - actors
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T11:08:20.265849814-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

Sharing in Relay: a person shares a chat, an artifact, a widget, a doc or an
image by link, and decides who can open it (anyone, signed-in people, named
people, invite links), for how long, and can reset or stop it. This diary
records the work step by step.

## Step 1: research and the design guide

This step read how slop decides access, what an actor can read, and how a
page runs in its frame. Then it wrote the intern guide
(`design-doc/01-sharing-relay-transcripts-artifacts-and-tiles-links-people-and-access-an-intern-s-guide.md`).

The design follows from three platform facts. First, grants and
invitations are per store, so access to one share has to be decided by
Relay's actor. Second, the actor can read its own store's private
`data/users/<id>/…` paths, which pages cannot. Third, a framed page cannot
learn its own public address, and an actor cannot learn the visitor's
email. Those two gaps become two small platform additions.

### Prompt Context

**User prompt (verbatim):** "now implement sharing transcripts / artifacts /
tiles by creating links and controlling access (guest / anonymous / logged
in users / specific users / invite links / \"private links that only people
with the link can use), etc...

Create a new docmgr ticket + design doc, Create  a detailed analysis /
design / implementation guide that is for a new intern, explaining all the
parts of the system needed to understand what it is, with prose paragraphs
and bullet point sand pseudocode and diagrams and api references and file
references. It should be very clear and technical. Store in the ticket and
the nupload to remarkable.

then implement, commit at appropriate intervals and keep a detailed diary as
you work (using the diary format from the skill)"

**Assistant interpretation:** design and build per-item sharing for Relay,
with access modes for guests, members, named people, invite links and
secret links; document it for an intern; upload the guide to reMarkable.

**Inferred user intent:** Relay's work should be easy to show to others,
with real control over who sees it, like Google Docs or claude.ai share
links.

### What I did

- Read `slop help access-control` (principals, audiences, levels, grants,
  store-level invitations with `?k=`, the guest claim) and `slop help
  actors` (actions, `ctx.visitor`, limits, the claim reactor, modules).
  Also read `slop help capability-user` (scopes, `user.email`), `slop help
  capability-slop` (`call`, `visitor`, `signIn`), `slop help
  capability-assets` ("the URL is the capability") and `slop help
  page-runtime` (the shell, the frame, fragment mirroring).
- Checked the private-path rule in code: `pkg/rt/paths.go:46`
  `privateOwner`, `pkg/rt/rules.go:144` `CanRead`. Pages and other stores
  are refused, but the actor's own `db` reads its store's private paths:
  `pkg/actor/modules.go:350` `resolve` hides only another store's
  (`pkg/rt/space.go:146`).
- Checked what `ctx.visitor` holds (`pkg/actor/actor.go:41`): no email.
  `VisitorOf` (`pkg/actor/manager.go:413`) has `Person.Email` at hand, and
  `Seen`/`ctxObject` (`actor.go:971`, `:990`) are where the fields shown to
  JavaScript are filtered.
- Checked the shell (`pkg/doors/pages/assets/shell.js`):
  - it takes `?k=` for invitations;
  - it passes the fragment into the frame (`frame.src = view.url +
    location.hash`) and keeps it across sign-in;
  - it sends the frame `{type: 'view', view, secret, expiresAt}`;
  - `pkg/doors/pages/live.go:728` sets `Referrer-Policy: same-origin`, so
    the frame cannot learn the public URL.
- Checked slop.f:
  - `slop grant ls relay` is empty, so only the owner and admins can open
    Relay; a guest would get "Sign in" from the shell before Relay runs;
  - `slop policy ls relay`: `user.email` and `sample` are off by default.
- Checked the actor's `crypto` (`pkg/actor/bridge.go`: `randomBytes`,
  `createHash`) and the query operators (`array-contains` exists,
  `pkg/rt/query.go:57`).
- Checked Relay's renderers for script injection, since a share is drawn in
  the viewer's own Relay origin.
  - `md()`/`inline()` escape first and allow only `https?:` links.
  - The sources part's `href: s.url` takes any URL, and image `src` comes
    straight from data. Both are now in the design's validation list.
- Wrote the guide: background (section 2), requirements, the data model,
  the decision procedure with its table, links, the actor API, the page's
  three boot modes, the two platform additions, security, deployment,
  testing and the phases.

### Why

- Snapshot, not live (D2). A live share would leak messages added later,
  and the server would have to rebuild the closure within 5-second turns.
- Content in the owner's private space, record in actor-only paths (D3).
  Big writes use the path Relay already uses, and no page can touch who has
  access.
- Secrets in the fragment, stored hashed (D4). The fragment never reaches
  the server, and the shell owns `?k=`.

### What worked

- The fragment path works end to end on paper: the shell passes it in,
  mirrors it out and keeps it across sign-in. That made links with secrets
  possible without touching the shell's invitation flow.

### What didn't work

- `docmgr doc relate --doc $D/design-doc/01-*.md` failed with
  `Error: doc not found: "ttmp/…/design-doc/01-*.md"`: the glob was inside
  a variable assignment, so it was not expanded. `G=$(ls …)` fixed it.
- The first Write of the guide was refused ("File has not been read yet")
  because docmgr had created the file. I read it, then wrote it.

### What I learned

- An app's actor is the only place per-item access can live on slop today:
  platform grants stop at the store, and private paths stop at the person.
- "Signed in" means `audience` in member/subscriber/admin. `visitor.guest`
  is false for a pending account, which still has the guest audience.

### What was tricky to build

- Granting `@guest view` on the whole store is required: the shell refuses
  a visitor with no level before the app runs. That widens who can open
  Relay, so the design adds a landing mode, and keeps every Relay document
  either private or actor-only.

### What warrants a second pair of eyes

- The two platform additions (guide section 10). `ctx.visitor.email` must
  never appear without the email scope and the `user.email` cell, and
  `Seen` must clear it for every other projection.

### What should be done in the future

- Phases 1 to 5 (guide section 14).

### Code review instructions

- Read the guide, sections 2, 6, 10 and 11 first.
