# relay-share

Opens [Relay](../relay/README.md)'s shares for people who cannot open Relay
itself: guests, and members without a level on the relay store. A share link
(`…/relay-share#share=<id>&key=<hex>`) shows the shared chat or tile
read-only, working like the tile: calculators move, artifacts run, images
show, and it can be exported. Without a link, a visitor sees what is shared
with them by name. Nothing here talks to a model or keeps a workspace.

The design is `ttmp/2026/12/15/SLOP3-049--…/design-doc/01-…md` (on main).

## How it works

The page is Relay's renderers (`js/core.js` … `js/export.js`), the viewer's
side of sharing (`js/shareview.js`) and stand-ins for Relay's workspace
(`js/standins.js`), with this app's `boot.js`. The actor forwards
`share.open`, `share.chunk` and `share.withMe` to Relay's actor, through
the binding `relay`, as this store. Relay trusts it to say who is asking
once an admin of relay has named it (`share.viewer`):

- the person's id is the call's cause, set by the platform;
- their audience, email and name come from this actor's `ctx.visitor`.

The shares, their snapshots and the rules stay in relay. This store keeps
only `guests/<vis_…>` for guests who accepted an invite here, so that
their claim reaches it when they sign in. It forwards the claim to relay
(`share.claim`).

## Setting it up

```sh
node apps/relay-share/build.mjs                        # apps/relay-share/dist: own files + Relay's
slop store new relay-share
slop push apps/relay-share/dist --store relay-share
slop mount set <apps host> /relay-share relay-share
slop bind set relay-share relay relay --prefix shares --assets   # reach relay; draw its images (see below)
slop grant set relay store:relay-share view            # call relay's view actions as itself
slop grant set relay-share @guest view                 # anyone may open the viewer
slop policy set relay-share user.email @member on      # forward a member's verified email
slop call relay share.viewer '{"store":"relay-share","url":"https://<apps host>/relay-share"}'
```

The binding needs a `--prefix`: a sandbox origin serves a bound store's
uploads (`/_blob/<id>`) only through bindings that map into its pages' db
(`DB.Space` skips the others), whatever `slop bind set --help` says about
`--assets` alone. `shares` is actor-only on relay (rule `self`), so the
alias `relay/…` gives the viewer's pages nothing to read.

Relay then needs no `@guest` grant. Owners' links point at the viewer; a
Relay without `share.viewer` opens links itself, as before. To disconnect:
`slop call relay share.viewer '{"clear":true}'` or
`slop grant rm relay store:relay-share`.

Rebuild and push after changing any of the Relay files the build copies
(`build.mjs`, `FROM_RELAY`); `BUILD.json` in the pushed tree lists their
SHA-256.

## Files

```
app.json      manifest: actor, db rule guests (actor-only), user (profile, email), downloads
actor.js      the forwarding actions and the claim reactor
index.html    the page: Relay's scripts, standins.js, shareview.js, boot.js
boot.js       a link opens the share (bootShared); otherwise the landing page
build.mjs     assembles dist/ (gitignored) from these files and Relay's
test/         node --test apps/relay-share/test/*.test.mjs
```
