---
Title: '05: what the builder read, in order'
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
    - documentation
DocType: reference
Intent: short-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Help pages, example apps, earlier tickets and Go source the SLOP3-030 builder read, with line counts."
LastUpdated: 2026-11-30T20:43:18.113959-05:00
WhatFor: "Evidence for the SLOP3-031 design doc"
WhenToUse: "When checking a finding against the builder's transcript"
---

# 05: What the SLOP3-030 builder read, in order

Compiled by hand from `01-tool-calls.csv` (call numbers `#`) and the line counts of the pages in the worktree (`wc -l pkg/doc/*/*.md`). "Lines seen" counts the lines that reached the model: `sed -n a,bp` ranges, `grep | head -N` hits (counted by re-running the same grep), whole files for `cat`. "Named in brief" = the builder's prompt listed it under "Read first".

## Help pages (pkg/doc)

| order | t+s | # | page (slug) | lines | lines seen | how | named in brief |
|---|---|---|---|---|---|---|---|
| 1 | 8 | 4 | 31-capability-agent (`capability-agent`) | 360 | 360 | `cat` | yes |
| 2 | 10-12 | 5, 6 | 21-capability-db (`capability-db`) | 408 | ~408 | `cat` (30.4 KB output persisted, 2 KB preview), then `sed -n 60,408p` | yes |
| 3 | 20-22 | 7, 8 | 25-capability-user (`capability-user`) | 265 | 265 | `sed -n 1,200p`, `sed -n 200,265p` | yes |
| 4 | 22-25 | 8, 9 | 03-access-control (`access-control`) | 692 | ~120 | `grep -i invite` (10 hits), `sed -n 340,420p`, `grep -i guest` (34 hits) | yes |
| 5 | 43 | 11 | 24-capability-slop (`capability-slop`) | 326 | 250 | `grep -n "" \| head -250` | no |
| 6 | 66 | 19 | 20-page-runtime (`page-runtime`) | 300 | 121 | `sed -n 20,140p` | yes |
| 7 | 67-69 | 20, 21 | 40-actors (`actors`) | 606 | ~110 | `grep` headings/ctx/requires (73 hits), `sed -n 527,560p`, `grep where\|query` (5) | no |
| 8 | 76 | 23 | 50-llm-access (`llm-access`) | 248 | 30 | `grep -i guest\|budget` (30 hits) | yes |
| 9 | 500 | 56 | 60-server-configuration | 340 | 18 | `grep -i local` | no |
| 10 | 728 | 73 | applications/01-pinboard (`pinboard`) | 325 | 40 | `head -40` (to copy the frontmatter) | no |
| — | 8 | 4 | 10-building-apps (`building-apps`) | 314 | **0** | only `wc -l` | **yes** |
| — | 8 | 4 | 11-app-manifest (`app-manifest`) | 367 | **0** | only `wc -l` | **yes** |
| — | 8 | 4 | 26-capability-room (`capability-room`) | 270 | **0** | only `wc -l` | yes |
| — | 8 | 4 | 30-capability-sample (`capability-sample`) | 365 | **0** | only `wc -l` | yes |
| — | — | — | tutorials/03-tutorial-first-app, 02-deploying-apps, 01-agent-quickstart | 1547 | 0 | never opened | no |

`slop help <slug>` was never used to read; the only `slop help` call was `slop help chat` (#77) to check the builder's own new page.

## Example apps and earlier tickets

| t+s | # | what | why (from the command) |
|---|---|---|---|
| 2 | 1 | `AGENT.md` (head -150), `ls apps apps/examples pkg/doc/topics` | orientation |
| 28 | 10 | `apps/examples/guestbook/app.json`, `actor.js`; `ls` of pinboard, bench, grove | the actor-writes pattern (guestbook `sign`) |
| 47 | 12 | `apps/pinboard/app.json`, heads of `apps/pinboard/test/*.js`, Makefile test lines | how apps are tested |
| 72 | 22 | `grep db.collection/where( apps/*/actor.js` | the actor's query API |
| 110 | 24 | SLOP3-029 `scripts/04-live/live.sh`, SLOP3-027 `scripts/12-g3a/approve-device.sh` | local server + CLI device login (named in brief) |
| 113 | 25 | guestbook `index.html`, `style.css`; heads of pinboard `index.html`, `style.css` | page structure and styling |
| 518 | 58 | SLOP3-000 `sources/lab/test/ui.mjs` (head -15) | where Playwright comes from |
| 725 | 72 | `apps/grove/README.md` (head -30) | how app docs are laid out |

## Go source and tests read instead of docs

| t+s | # | file | question it answered | did a help page answer it? |
|---|---|---|---|---|
| 51-63 | 14-18 | `pkg/host/examples_test.go`, `harness_test.go`, `agent_test.go` | how a Go host test pushes an app, opens a view, calls actions, drives an agent session | no (building-apps "Testing" covers the CLI/browser path, not host tests) |
| 161 | 28 | `.github/workflows/*` | are node tests run in CI? (no) | no |
| 179-182 | 30, 31 | `pkg/actor/actor.go` (`fail`) | may `ctx.fail` use any code? | partly (actors lists five codes) |
| 326-336 | 40-45 | `pkg/host/access_test.go`, rpc method names in tests | open a view with an invite in a test; a guest's visitor id | no |
| 393-403 | 48-51 | `pkg/doors/pages/live.go`, `assets/shell.js`, `siteinvites.go`, `pkg/registry/invites.go` (`RedeemInvite`) | why a used-up invite refuses someone it already let in | no (access-control is ambiguous) |
| 731-733 | 74, 75 | `pkg/doc/doc.go`, `doc_test.go` | where app help pages go and what checks them | no |
| 758 | 77 | `pkg/doors/pages/assets/shell.js` | that `?k=` is stripped from the address bar | no |
