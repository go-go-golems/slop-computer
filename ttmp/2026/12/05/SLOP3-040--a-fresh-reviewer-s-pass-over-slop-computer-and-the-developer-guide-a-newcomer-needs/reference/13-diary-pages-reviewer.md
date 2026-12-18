---
Title: 'Diary: pages reviewer'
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
Summary: "Diary of the SLOP3-040 pages reviewer: reading pass, overlay-test verification of security findings, writing the review."
LastUpdated: 2026-12-05T21:40:26.673008739-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: pages reviewer

This is the diary of the pages reviewer of SLOP3-040: a fresh read of `pkg/doors/pages` (with `pkg/doors/pages/agent`) and `pkg/rt`, producing `reference/05-review-the-pages-door-live-hosts-views-the-runtime-bridge-and-pkg-rt.md`. Steps are written as the work goes.

## Step 1: Orientation and a first full read of the area

I read the shared brief, then every non-test file of `pkg/doors/pages` and `pkg/rt`, in the order a request meets them: `door.go` (the struct and its entry points), `live.go` (the live host: shell, site session, handoff, `/_site/*`), `views.go` (views, the event stream, the RPC table), `sandbox.go` (the per-store origin), then the capability files and the byte-serving files. I followed the db capability into `pkg/caps/db/db.go`, which the door delegates to, because the end-to-end trace of a page write runs through it. The outcome is a working map of the door and a list of about fifteen candidate findings to verify.

### Prompt Context
**User prompt (verbatim):**

> You are the **pages reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files).
>
> Your area: `pkg/doors/pages` (22 files, about 5,100 lines, plus `pkg/doors/pages/agent`) and `pkg/rt` (about 1,700 lines). The JavaScript the pages door serves (`pkg/doors/pages/assets/`, built from `web/runtime`) belongs to the frontend reviewer; read it only where you need the other side of a protocol. The help pages `pkg/doc/topics/20-page-runtime.md` and the capability pages `21-…` to `31-…` describe the intended behavior; verify the server side.
>
> Questions to keep in mind (not a checklist; follow the evidence):
> - Hosts and roles (main, live, static, sandbox), mounts, the shell, views and view secrets, the runtime bridge (`/_rt/rpc` and friends), how a capability call from a page (`claude.use('db')`) reaches the store and is checked (`pkg/rt` rules, paths, queries, limits). Trace one page document write end to end.
> - Site sign-in handoff, invites, claims, previews, reviews, the code/registry/once/space/storebytes/storesrpc/apichain/apitoken files: which are central, which are legacy or rarely used?
> - Is one 22-file package the right shape? Where are the seams?
> - Security-relevant shapes: origin checks, CORS, cookie scopes, view-secret lifetime. Report concrete problems with evidence; do not speculate.
> - There are no backwards-compatibility obligations: flag compatibility code.
>
> Your files (they exist, with frontmatter; keep it):
> - Review: `$T/reference/05-review-the-pages-door-live-hosts-views-the-runtime-bridge-and-pkg-rt.md`
> - Diary: `$T/reference/13-diary-pages-reviewer.md`
> where `$T` is the ticket directory above.
>
> Reply when done in at most 15 lines, as the brief says.

**Assistant interpretation:** Review the pages door and `pkg/rt` as a newcomer: explain how they work (Part A), report verified findings (Part B), list what a newcomer needs (Part C), and keep this diary. Change nothing else in the repository.
**Inferred user intent:** Material for an intern-facing design document and a developer guide, plus a cleanup list the owner can act on.

### What I did
- Read `sources/reviewer-brief.md`, the diary skill's investigation format, and the two files I own.
- Read `pkg/doors/pages/{door,live,views,sandbox,site,storebytes,rtassets,rtfiles,space,actors,siteinvites,embed,sample,agent,apichain,apitoken,cors,code,preview,registry,storesrpc,review,once}.go`, `pkg/doors/pages/agent/agent.go`, and all of `pkg/rt/*.go` (non-test).
- Read `pkg/caps/db/db.go` to trace `db.write`.
- Checked the shared evidence: `grep -E "doors/pages|pkg/rt" sources/{deadcode,deadcode-with-tests,golangci-lint,staticcheck}.txt` returned nothing; neither deadcode nor lint has findings in this area.
- Checked who may write actor code: `authz.CodePush` is `{Store, LevelAdmin, Admin: true}` (`pkg/authz/actions.go:65`) and `store/files.go:541` refuses app code changes without the code right; `mount.set` is `authz.PlatformAdmin` (`pkg/commands/mounts.go:56-58`).

### Why
- A request-order read gives the mental model Part A needs; the capability files only make sense after the view and RPC machinery.

### What worked
- The code is well commented; most functions say why they exist and name the ticket that introduced them.

### What didn't work
- No failures in this step. The shared deadcode and lint outputs have nothing for this area, so dead code has to be found by grep.

### What I learned
- The door has four HTTP faces (main-host handoff, live host, static host, sandbox origin) and one in-memory registry of views (`rt.Registry`).
- Every page capability call is `POST /_rt/rpc {method,args,key}` on the store's sandbox origin with `Authorization: Bearer slv_…`; `viewOf` resumes the credential the view was opened with and rechecks access when the system epoch moved.
- The db capability lives in `pkg/caps/db`; the door's `views.go` functions `dbGet`, `readable`, `writeRoute`, `dbWrite`, `route` are one-line wrappers that convert errors.
- Actor HTTP routes on a live mount without an API policy are served with the actor's own headers and no CSP (`actors.go:287-313`); with a policy, HTML gets `sandbox`.

### What was tricky to build
- N/A (reading step). The tricky part of reading was that the access decision is spread over four places: `openView` (Can at open), `viewOf`/`confirm` (epoch recheck per call), `viewMay` (authz floor per method) and `grantedCaps` (manifest plus policy plus level per capability).

### What warrants a second pair of eyes
- Whether actor-route HTML on a live host is intended (the comments in `storebytes.go:92-95` and `live.go:716-719` say app bytes never run on a session host).
- `slop.read` (`actors.go:85-151`) reads another store as the viewer without the alias's level ceiling and without the "another store's private documents" rule of `rt/space.go:259-271`.

### What should be done in the future
- Verify the candidates with tests run through `go test -overlay` (no repository change).

### Code review instructions
- Start at `pkg/doors/pages/door.go` (struct, `New`, entry points), then `live.go:154` (`serveLive`), `views.go:623` (`viewRPC`), `sandbox.go:75` (`serveSandbox`).

### Technical details
- Revision under review: `d16fc496` (`sources/revision.txt`).
- Line counts (non-test): `pkg/doors/pages` 5,304 lines in 23 files, plus `agent/` 436 lines; `pkg/rt` 1,726 lines in 9 files.

## Step 2: Verifying the security candidates with overlay tests

I turned the four candidates that matter most into Go tests and ran them with `go test -overlay`, so the test files live in my temp directory and the repository is untouched. Three security-relevant behaviours were confirmed exactly as read; one assertion of mine was wrong about a header (the host adds `frame-ancestors 'none'` to every live-host answer), which does not change the finding because that CSP does not restrict scripts.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Turn reading-level suspicions into verified findings, without changing the repository.
**Inferred user intent:** Findings with evidence the owner can trust.

### What I did
- Wrote `/tmp/claude-1000/pages-review.WoUL/zz_pages_review_test.go` (package `host`, reusing the harness: `newHarness`, `pageApp`, `guestView`, `rpc`) and `zz_rt_review_test.go` (package `rt`).
- Ran: `GOWORK=off go test -tags sqlite_fts5 -overlay $D/overlay.json ./pkg/host/ -run 'TestReview' -v -count=1` and `GOWORK=off go test -tags sqlite_fts5 -overlay $D/overlay-rt.json ./pkg/rt/ -run TestReviewRoomLimit -v -count=1`, where the overlay JSON maps `pkg/host/zz_pages_review_test.go` (and `pkg/rt/zz_rt_review_test.go`) to the temp files.
- Ran the area's own tests and vet: `GOWORK=off go test -tags sqlite_fts5 ./pkg/rt/ ./pkg/doors/pages/... -count=1` (all ok) and `go vet` on the same packages (clean).
- Checked the consent path end to end by grep: no server code produces a permission state other than `"granted"` (`grep -rn '"prompt"\|"denied"' pkg --include='*.go'` finds only `pkg/identity/device.go`).
- Checked which epoch bumps happen per request (`sysdb.Tx` bumps; `CreateGuest`, `SetOrigin`, `SeeGuest` use `ExecContext`, so they do not).

### Why
- The brief asks for `wrong` findings to say whether they were verified by running something; the overlay keeps the shared tree clean while other reviewers work in it.

### What worked
- R1 (actor HTML on a live mount without an API policy): `GET /x/p` answered `200`, `Content-Type: text/html; charset=utf-8`, CSP `frame-ancestors 'none'` only, and `Set-Cookie: slop_site=chosen; Path=/` passed through from the actor.
- R2 (`slop.read` and private documents): `db.get dd/users/<guest>/prefs` through a prefix alias returned `exists:false`; `slop.read {alias:"crmr", op:"get", path:"data/users/<guest>/prefs"}` returned `exists:true, body:{secret:1}`.
- R3 (store files on another store's sandbox origin): member bob's public store `bobpub` holding `evil.html` was served at `http://sa1903b9a7f5ec3e53e69.sbx.localhost:18399/_s/bobpub/main/evil.html` (the victim store's frame origin) with `200`, `text/html`, no CSP, no `Content-Disposition`.
- R4 (`db.acquire` error mapping): acquire with `data` that makes the document exceed 256 KiB answered `{code: unavailable, message: the call failed}` (and logged `rpc db.acquire: a document body is …`); the same merge through `db.write op:update` answered `invalid_argument`.
- Rooms: a view that never joins the lobby joined 17 named rooms (`MaxRooms` is 16); after joining the lobby, 16.

### What didn't work
- My first assertion in `TestReviewActorHTMLOnLiveHost` expected an empty CSP and failed: `csp="frame-ancestors 'none'"`. Cause: `pkg/host/host.go:246-249` (`trustedDefaults`) sets that header on every main and live answer. Recovery: none needed; the finding is about script execution and cookies, which that header does not govern.

### What I learned
- App code (actor.js included) can only be pushed with the code right, which only platform admins hold (D9), so R1 is about XSS and confirmation bypass by admin-installed apps, not about members' code. R3 is different: any member can make a public store with an HTML file.
- `host.go:241-245` already names "an actor page's" CSP as something a handler may set on a trusted origin, so actor HTML on live hosts is by design; the comments in `storebytes.go` and `live.go` that say app bytes never run there are what disagrees.
- An in-tree app does serve HTML from user content this way: `apps/blocks-site/actor.js:193-226` renders pages on a live `:id` mount (`pkg/host/blocks_site_publish_test.go:23`).

### What was tricky to build
- Making the overlay path absolute: `go test -overlay` wants the key to be the absolute path of the virtual file inside the module (`$PWD/pkg/host/zz_pages_review_test.go`).

### What warrants a second pair of eyes
- R3's escalation beyond storage: a page on the victim's sandbox origin could `window.open` the victim's live mount and reach `popup.frames[0]` (same origin) to drive the app's runtime as the victim. I reasoned this from the same-origin policy and did not run it in a browser.

### What should be done in the future
- Write the review; keep R1-R3 as the high-priority items.

### Code review instructions
- Re-run: create the two overlay JSON files as above and run the two `go test` commands. Expected output is quoted under What worked.

### Technical details
- Temp dir: `/tmp/claude-1000/pages-review.WoUL/` (tests and overlay files).
- Test names: `TestReviewActorHTMLOnLiveHost`, `TestReviewSlopReadPrivate`, `TestReviewStoreFilesOnSandboxOrigin`, `TestReviewAcquireError`, `TestReviewRoomLimit`.

## Step 3: Writing the review, and correcting it against the code

I wrote the review body (Part A with the host table, the five access layers, a traced `db.write` with a mermaid sequence, the file map and the seams; Part B with 13 findings; Part C; open questions) into `reference/05-…md`, keeping the frontmatter and filling its `Summary`. Before finishing I re-checked every line reference, because some of my notes came from multi-file `cat -n` runs whose numbering continues across files; I recomputed those with `grep -n` per file.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Produce the review in the brief's format and a short reply.
**Inferred user intent:** A document an intern can learn from and an owner can act on.

### What I did
- Wrote the body from `/tmp/claude-1000/pages-review.WoUL/review-body.md` into the review file with a small Python splice after the frontmatter.
- Recomputed line numbers for `rt/space.go`, `rt/rules.go`, `rt/paths.go`, `rt/query.go`, `pages/{rtassets,space,review,once,cors,agent,apitoken,preview,storesrpc}.go`.
- Added a sixth overlay test, `TestReviewOpenAnswerPermissions`, to confirm the `"permissions": null` claim of finding 7 (`open answer has permissions key: true, value: <nil>`).
- Read `60-server-configuration.md` "Hosts, DNS and TLS" and corrected Part C item 1: that page does have a host table; what is missing is which credential each host reads.
- Corrected counts: `Door` has 24 fields (14 injected), `rpcTable` has 24 entries.
- `git status --short` shows only the untracked ticket directory and `.idea/` (not mine); no repository file changed.

### Why
- The brief asks for `path:line` evidence; wrong line numbers would cost the next reader more than a missing finding.

### What worked
- All six overlay tests reproduce the behaviours quoted in the review.

### What didn't work
- My first draft cited line numbers from `cat -n a.go b.go`, which numbers continuously across files (for example `rt/space.go`'s `target` appeared as line 259; it is line 149). Fixed by `grep -n` per file.
- My first draft said no help page lists the hosts side by side; `60-server-configuration.md:146-176` does. Fixed.

### What I learned
- The pages door is in better shape than its size suggests: the access model is careful and well commented. The problems are at the edges: alternate paths that skip a rule the main path enforces (`/_s/` on sandbox origins, actor HTML on live hosts, `slop.read`), and features whose other half never shipped (consent, `slop.permissions`).

### What was tricky to build
- Severity of finding 2. It depends on who writes actor code; only platform admins can (D9), so I rated it high with the condition spelled out, instead of critical.

### What warrants a second pair of eyes
- Finding 1's browser-level escalation (`window.open` plus `frames[0]`) is reasoned, not run.
- Whether finding 2's behaviour is intended: `host.go:241-245` mentions "an actor page's" CSP, which suggests actor pages on live hosts are deliberate.

### What should be done in the future
- Fix findings 1 and 2 first (each is a small change with a regression test ready in the temp directory); then remove the inert consent path and the v2 leftovers before any package split.

### Code review instructions
- Read `reference/05-review-the-pages-door-live-hosts-views-the-runtime-bridge-and-pkg-rt.md`; re-run the overlay tests as in Step 2.

### Technical details
- Overlay tests: `/tmp/claude-1000/pages-review.WoUL/zz_pages_review_test.go` (6 tests, package `host`) and `zz_rt_review_test.go` (package `rt`).
