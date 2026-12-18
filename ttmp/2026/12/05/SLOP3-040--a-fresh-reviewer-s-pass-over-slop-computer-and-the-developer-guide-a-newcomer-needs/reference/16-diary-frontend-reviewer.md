---
Title: 'Diary: frontend reviewer'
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
LastUpdated: 2026-12-05T21:40:34.497262523-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: frontend reviewer

The frontend and apps reviewer's diary for SLOP3-040: the page runtime
(`web/runtime` → `pkg/doors/pages/assets/claude.js`), the shell and other
hand-written assets, `web/sandbox`, `web/admin`, the apps under `apps/`, and
the page-side help pages. Review file:
`reference/08-review-the-page-runtime-admin-and-sandbox-frontends-and-the-apps.md`.
Revision reviewed: `d16fc496` (main after PR #65).

## Step 1: Orientation, and reading the page runtime against the server

I read the shared brief, then the runtime's TypeScript sources in full
(`web/runtime/src/*.ts`, about 2,900 lines with the copied chatapp client),
the Makefile's frontend targets, and the server side the runtime talks to
(`pkg/doors/pages/sandbox.go` injection, `views.go` hello and RPC table,
`live.go` `/_site/*`). The goal was to know exactly what a page gets, and to
check each runtime method against what the server serves.

The result is a set of concrete mismatches: several runtime code paths can
never run on this server (static mode, the comments methods, consent
prompts, `room.sendToClaudeSession`), and one path is wrong (a `set` after a
`get` on a registry document is sent as a patch, which the registry refuses).

### Prompt Context
**User prompt (verbatim):** "You are the **frontend and apps reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area: what an app author touches in the browser and the apps that ship. [...] Reply when done in at most 15 lines, as the brief says." (abridged here: the full prompt lists the directories, the help pages and the questions to keep in mind; it came from the ticket owner's orchestrating agent.)
**Assistant interpretation:** Review the browser side of slop and the shipped apps as a newcomer: explain how it works (Part A), list verified findings (Part B), say what the developer guide needs (Part C), and keep this diary.
**Inferred user intent:** Feed an intern-facing design document and developer guide with evidence-backed findings, without touching the shared working tree.
**Commit (code):** none (review only; the ticket owner commits these files).

### What I did
- Read `sources/reviewer-brief.md`, the diary skill's investigation format.
- Read `web/runtime/src/{index,types,transport,util,limits,url,caps,consent,static,query,diff,db,room,sample,agent}.ts`, `web/runtime/build.mjs`, `web/build-stamp.mjs`, `Makefile`.
- Read the server's side: `pkg/doors/pages/sandbox.go:195-275` (boot data and injection), `preview.go:90-116`, `views.go:98-145` (`grantedCaps`), `views.go:584-612` (`rpcTable`), `views.go:1065` (`permissionStates`), `live.go:318-343` (`siteViewCall`), `pkg/caps/db/db.go:284-360` (`Write`), `pkg/registry/documents.go:232-273`.
- Grepped history for the runtime's static mode: `git log --oneline -G'"mode":\s*"static"|"mode": "static"' --all -- '*.go'` → only `73c4c119` (v2 removal) and earlier v2 commits.
- Ran the runtime's unit tests without installing anything: `cd web/runtime && node --test --experimental-strip-types --experimental-test-module-mocks test/*.test.ts` → 32 pass, 0 fail (node v24.18.0).
- Wrote a scripted-transport test in my temp dir (`/tmp/claude-1000/slop3-040-frontend.E19n/registry-patch.test.ts`) that mocks `transport.ts` the way `test/db.test.ts` does and answers `db.write op=patch` with the registry's refusal.
- Ran `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run 'TestBuildOutputsFresh|TestLimitsMatchRuntime|TestAppTypes' -count=1` → ok.

### Why
- The fastest way to find doc/code drift in a client runtime is to list every RPC method name the client sends and compare it with the server's method table.

### What worked
- The method-name comparison: runtime sends `comments.create|reply|resolve|sendToClaude` and `room.sendToClaudeSession`; `rpcTable()` has none of them; `room.canSendToClaudeSession` is a stub that returns `false`.
- The scripted test reproduced the registry patch problem: rpc calls `[["db.get",""],["db.write","patch"]]`, shell never asked, error `invalid_argument the registry takes set, update and delete`.

### What didn't work
- `grep -rn ... --include=*.go` in zsh failed with `(eval):1: no matches found: --include=*.go` (zsh globbing). Quoting the pattern (`--include='*.go'`) fixed it.
- A broad grep for "static" mode across `apps/` matched minified bench output and flooded the output (53 KB); I narrowed it to `pkg web doc cmd` and to Go files.

### What I learned
- The page runtime is only ever injected with `mode: "app"` (`sandbox.go:212`); previews get a one-line stub `window.claude` and `bridge.js` instead (`preview.go:107-116`).
- `grantedCaps` never grants `comments`, so `claude.use("comments")` is always `null`; the help page `capability-comments` says so correctly.
- The server reports every granted capability as `"granted"` (`permissionStates`), and `/_site/views/<id>/consent` is a no-op returning `{ok:true}`: the consent dialog machinery never runs.

### What was tricky to build
- Testing runtime behavior without `node_modules` or a server: Node 24 strips types natively, and `mock.module` on the absolute `file://` URL of `src/transport.ts` lets a test outside the repository import `src/db.ts` with a scripted transport.

### What warrants a second pair of eyes
- The registry patch finding depends on an app with `capabilities.db.stores: "admin"`; no shipped app uses `_stores/<id>/_grants|_bindings|_llm` paths from a page, so it is latent.

### What should be done in the future
- Run the runtime's node tests in CI (`make runtime-test`); today CI runs only `make test-ci` (Go tests plus `tsc` for one fixture).

### Code review instructions
- `web/runtime/src/db.ts:400-415` (the patch branch bypasses `writeRPC`), `pkg/registry/documents.go:238-246`.
- `web/runtime/src/index.ts:18-22`, `web/runtime/src/static.ts` (dead static mode).
- `web/runtime/src/caps.ts:135-184` vs `pkg/doors/pages/views.go:584-612`.

### Technical details
- Registry refusal: `pkg/registry/documents.go:245` `return 0, errf("invalid_argument", "the registry takes set, update and delete")`.
- Patch heuristic: `db.ts:405` sends a patch when `patchSize(p) <= JSON.stringify(body).length / 4` and a known body exists.

## Step 2: Shell, back office, sandbox, the apps, and the docs against the code

With the runtime understood, I moved outward: the hand-written shell
(`pkg/doors/pages/assets/shell.js`), the back office (`web/admin`, built
twice), the eval sandbox (`web/sandbox`), and a sample of the apps. I did not
read all ~96,000 lines of `apps/`: I read `apps/examples/*` in full,
`apps/chat` (actor, page, README), `apps/workshop` (headers and action list),
`apps/backoffice`, `apps/reports-home`, the catalog kit
(`apps/catalog/kit/views.js`) and one view (`catalog-list`), the heads of
`apps/pinboard` and `apps/grove`, and only the build banners and sizes of
`apps/bench` and `apps/upstream`.

The main results: apps/ has no stated notion of which apps "ship" (the deploy
script, the help pages and the README each name a different set); the
catalog views only deploy correctly through a ticket script that rewrites a
hard-coded staging URL; all app and runtime node tests pass but none runs in
CI; and two help-page claims are contradicted by the code (the manifest
page's `self` level example, and `files.download`'s "the page never sees the
bytes").

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Sample the apps rather than read them all, and say what was sampled.
**Inferred user intent:** Know which apps a newcomer should read, which are abandoned or test-only, and where code is duplicated.
**Commit (code):** none.

### What I did
- Per-app matrix (README, app.json, actor, tests) with a shell loop over `apps/*/`; last-change dates with `git log --format=%ad --date=short -1 -- <dir>`.
- Read `scripts/deploy-apps.sh` (the apps it installs) and compared with `pkg/doc/applications/` (pinboard, grove, chat) and the README's `apps/` row.
- Ran the apps' node tests: `node --test apps/chat/test/chat.test.js` (15 pass), each `apps/pinboard/test/*.test.js` (45 pass in all), `apps/grove/test/ops.test.cjs` (33 pass). Ran `web/runtime`'s chatapp-copy and agent tests (12 pass).
- Checked which apps Go tests push: `grep -rn --include='*_test.go' -oE 'appDir\(t, "[^"]+"' pkg`.
- Verified the `self` level claim of `slop help app-manifest` with an overlay test that never touches the tree: `go test -overlay overlay.json ./pkg/rt -run TestReviewSelfLevelOnSelfRule -v` (test file in `/tmp/claude-1000/slop3-040-frontend.E19n/selfrule_test.go`). Output: `own note at owner: read=false write=false` for every level.
- Measured history of committed build outputs with `git cat-file --batch-check` over every version of each output.
- Compared `blocks-site/vendor/*.js` with `upstream/blocks/src/*.js` with `cmp` (identical, documented as vendored).

### Why
- A help page claim about access rules is cheap to check with the compiled rules (`rt.CompileRules`), and an overlay test keeps the shared tree unchanged.

### What worked
- `go test -overlay` is a clean way to run a throwaway test inside a package without writing into the repository.
- The catalog kit factors the catalog views well (`SlopCatalog.load/header/viewer`); the duplication there is small.

### What didn't work
- `ls apps/*.js` style globs in zsh (`(eval):1: no matches found: apps/*.js`) aborted one grep; I listed explicit directories instead.
- I did not run `web/sandbox` or `web/bench` tests: their `node_modules` are not installed, and installing would write into the tree.

### What I learned
- The back office exists twice from one source: built in at `/admin` (`pkg/doors/office/admin`, verbs over `/api/v1` with the session cookie) and as an app at `/office` (`apps/backoffice`, verbs through the actor's trusted `system` module). `build.mjs --app` swaps `api.js` for `api-app.js`.
- `apps/bench/checker.js` is a 6 MB bundle of the TypeScript compiler; 64 versions are in history, but delta compression keeps that to 2.7 MB on disk.
- The shell's iframe has no `sandbox` attribute (`live.go:687`); isolation is by origin only. The download dialog's checks (extension list, size) run only in the page's runtime.

### What was tricky to build
- Deciding what "ships": `deploy-apps.sh` installs workshop, backoffice, bench, blocks-site, blocks, pinup and the three examples; help pages exist for pinboard, grove and chat, none of which the script installs; the playbook says "an app that ships with slop gets a help page".

### What warrants a second pair of eyes
- Whether the Workshop app (SLOP3-002) is superseded by the bench (SLOP3-022/023); both are admin tools over the `workshop` module with review threads. I did not use either in a browser.
- Whether Chrome lets a cross-origin, unsandboxed iframe start a download without the shell (I read the markup; I did not run a browser).

### What should be done in the future
- A `make test-js` target that runs every node test (runtime, sandbox, bench, chat, pinboard, grove), called from `test-ci`.

### Code review instructions
- `scripts/deploy-apps.sh:28-70`, `pkg/doc/topics/12-building-an-app-playbook.md:301-307`, `README.md:35`.
- `apps/catalog/kit/views.js:21`, `ttmp/2026/11/06/SLOP3-015…/scripts/02-deploy.py:148-156`.
- `pkg/doc/topics/11-app-manifest.md:55,148-150`, `pkg/rt/rules.go:162-163`.
- `pkg/doc/topics/28-capability-files.md:186-191`, `web/runtime/src/caps.ts:372-390`, `pkg/doors/pages/assets/shell.js:221-229`.

### Technical details
- `meets(have, need Level) bool { return need != LevelSelf && have >= need }` (`pkg/rt/rules.go:163`): `self` is never met, on a `{self}` rule too.
- Build-output history (versions, raw, on disk): `apps/bench/checker.js` 64, 382 MB, 2.7 MB; `apps/bench/app.js` 100, 48 MB, 1.1 MB; `apps/bench/sandbox.js` 100, 83 MB, 0.8 MB; `claude.js` 16, 1.4 MB, ~0.

## Step 3: Writing the review, and checking its own numbers

I wrote the review file (Part A with a frame diagram and a traced document
write, 16 findings, the newcomer list, open questions), then re-checked
every count and `path:line` I had taken from combined `cat -n` output, where
line numbers run on across files. Several were off and are fixed in the
file; one claim was softened from inference to fact.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Produce the review in the brief's format; quality over count; label uncertainty.
**Inferred user intent:** A review the ticket owner can fold into the intern design doc and developer guide without re-verifying every reference.
**Commit (code):** none.

### What I did
- Wrote `reference/08-review-the-page-runtime-admin-and-sandbox-frontends-and-the-apps.md` (frontmatter kept).
- Re-checked line numbers with `grep -n` against the real files: `views.go:610` (`permissions.state`), `views.go:638-640` (`capability_removed`), `live.go:339-340` (consent no-op), `deploy-apps.sh:35-72`, `README.md:38-39`.
- Recounted the catalog: 15 directories (`catalog` + 14 `catalog-*`), 12 without `app.json` (11 static views and the index), 3 live apps. My first draft said 14 and 13.
- Counted `test(` calls in `web/sandbox/test` and `web/bench/test` (57) to state finding 13's size honestly: 125 tests run by me, about 180 in all.
- Checked the agent help page's session members against `agent.ts` (`on`, `send`, `stop`, `history`, `delete`, `close`, `running`, `open`, `list`, `limits` all exist).

### Why
- `cat -n a.ts b.ts` numbers lines continuously, so any reference to the second file taken from that output is wrong; I had used that form for `consent.ts`+`static.ts`, `room.ts`+`sample.ts` and others.

### What worked
- `grep -n` on the exact symbol before citing it.

### What didn't work
- My first finding 4 draft said `comments.delete` resolving a thread "shows the code was never exercised against a server": an inference, not evidence. Replaced with the fact (it sends `comments.resolve`).

### What I learned
- The page-side help pages are accurate about the runtime's surface; the drift is in the other direction: the runtime and shell carry code for things the server never does (static mode, comments, consent, `sendToClaudeSession`).

### What was tricky to build
- Classifying the claude.ai compatibility code: some stubs are part of the contract Blocks and Pinup run against (`artifact.edit`/`sync` are in the 0.2.75 guide), others are not (`use("self")`, `artifact.metadata`, `subscribeUrl`). Finding 7 names only the latter.

### What warrants a second pair of eyes
- Finding 10 (download checks only in the page) and the open question on whether an unsandboxed cross-origin iframe can download by itself: verified by reading only.
- Finding 14 (two back offices): I may be missing why both exist.

### What should be done in the future
- N/A for this review beyond the findings themselves.

### Code review instructions
- Start with the findings table in the review file; findings 1, 2, 9 and 10 carry the most risk.
- Re-run the two throwaway tests: `/tmp/claude-1000/slop3-040-frontend.E19n/registry-patch.test.ts` (`node --test --experimental-strip-types --experimental-test-module-mocks <file>`) and `selfrule_test.go` via `go test -overlay /tmp/claude-1000/slop3-040-frontend.E19n/overlay.json ./pkg/rt -run TestReviewSelfLevelOnSelfRule -v`.

### Technical details
- Overlay file: `{"Replace":{"<repo>/pkg/rt/zz_review_selfrule_test.go":"/tmp/claude-1000/slop3-040-frontend.E19n/selfrule_test.go"}}`.
- Nothing in the repository was changed except the two files of this reviewer; no `node_modules` were installed.
