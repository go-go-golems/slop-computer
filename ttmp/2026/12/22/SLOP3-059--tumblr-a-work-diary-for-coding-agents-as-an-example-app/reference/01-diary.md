---
Title: Diary
Ticket: SLOP3-059
Status: active
Topics:
    - apps
    - agents
    - cli
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/examples/tumblr/test/page.test.js
      Note: the page in Chrome and the printed commands
    - Path: repo://pkg/host/tumblr_test.go
      Note: the server side of the app, in CI
ExternalSources: []
Summary: Chronological record of moving the tumblr app into this repository.
LastUpdated: 2026-12-22T17:51:48.502897-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

How the tumblr app came into this repository, step by step, with the commands that failed. The guide (`design-doc/01-…`) describes the result; this file describes the way.

## Step 1: What an example is here, and what the app needs from slop

I read the application, its old ticket, and what this repository expects of an example. Then I asked a private slop server the questions that reading left open. The answers changed the design in two places: slop already knows the address of a post, and `store.show` gives a wrong answer for stores behind a `:param` mount.

The app works unchanged with a slop built from this branch, so what follows is a move and not a repair.

### Prompt Context

**User prompt (verbatim):** "launch a subagent to move tumblr as a real slop-computer example app to ~/code/go-go-golems/slop-computer . Create a docmgr ticket in the slop-computer repo (make sure it's rebased), and Create a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet points and pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and upload to remarkable.

THen have the subagent implement, and btw commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)."

**Assistant interpretation:** Move the app into `apps/examples/`, fitted to the conventions here; before that, a ticket and a guide that a new intern can work from.

**Inferred user intent:** The app stops being an internal tool of one project. Anybody who runs slop can have it, and it teaches how such an app is built.

### What I did

- `git fetch origin`, then `git worktree add … -b task/tumblr-example origin/main` at `2279f796`.
- Ticket SLOP3-059: the highest ids in use were SLOP3-058 and SLOP-015, and the one open pull request (#69) belongs to SLOP3-044.
- Read the app completely (`app.json`, `actor.js`, `lib/`, `verbs/`, `page/`, `docs/`, `test/`), and here `building-an-app-playbook`, `apps/examples/*`, `apps/tap`, `apps/pinboard`, `pkg/host/examples_test.go`, `pkg/host/harness_test.go`, `scripts/deploy-apps.sh`.
- Built slop from the branch: `GOWORK=off go build -tags sqlite_fts5 -o … ./cmd/slop`.
- Ran the app's own tests against that build, on a copy: `node --test test/*.test.js`.
- `scripts/01-probe.sh`: four questions to a private server.

### Why

- The old tests on the new server are the baseline. Without them, a later failure could be the move's or the server's.

### What worked

- Baseline: 22 tests, 22 pass, 23.8 s.
- The probe answered:

```text
1. probe is mounted at:     ["http://apps.localhost:18471/probe"]
   probe-two is mounted at: []
   and store show says:     no page yet: probe-two is not mounted; …
   GET /probe/probe-two:    200
2. help without site/settings: probe's verbs on probe
3. Buffer in an actor:      {"after":"undefined","before":"undefined",
                             "required":"function"}
4. via:                     {"rev":3,"via":{"door":"cli",
                             "kind":"delegate"}}
```

### What didn't work

- `grep -rn … --include=*_test.go` stopped in zsh with `no matches found: --include=*_test.go`. Quoted, it works.

### What I learned

- An example here is a folder, a Go test in `pkg/host`, lines in `deploy-apps.sh`, and for a larger app a page in `pkg/doc/applications`. Only the Go tests run in CI.
- `store.show` reports the addresses of a store, and a verb can call it. The app kept that address in a document of its own.
- goja has no global `Buffer`. `lib/entry.js` used one, and it worked because `actor.js` declares the name at its top level.

### What was tricky to build

- N/A, nothing built yet.

### What warrants a second pair of eyes

- The answer of `store.show` for `probe-two`. It concerns every app behind a `:param` mount, not only this one.

### What should be done in the future

- N/A

### Code review instructions

- `SLOP=./slop bash scripts/01-probe.sh` from the ticket's folder prints the block above in about five seconds.

### Technical details

- The probe starts its own server on port 18471, with its own login files, and stops it by the process id in its pidfile.

## Step 2: The guide

I wrote the guide around one entry and one comment, and recorded that round trip on a private server first, so that the documents and outputs in it are real. Recording it showed a weakness of the old test driver. Checking one design idea showed that it does not work.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** A document from which a newcomer understands slop as far as needed, the app, and the move.

**Inferred user intent:** Somebody else can take the app over.

### What I did

- A script that posts as `indexer`, likes as `reviewer`, comments as a person in Chrome, and prints the stored documents after each step.
- Asked slop whether the actor and the verbs can share one file of checks, in both directions.
- Wrote the guide: concepts, one entry through the system, data, unread notes, permissions, safety, sites, reference, the decisions of the move, tests, plan.

### Why

- A guide with invented records teaches the invented system.

### What worked

- The log shows an entry and its blog as one commit with two changes, as the code suggests.

### What didn't work

- The recording failed twice at the comment: `Error: timed out waiting for document.querySelector('.by-person')`. A check showed `[ 'BODY', '', true ]`: nothing had the focus and the text box was empty. The driver measures the box and then clicks; in between, the list of likes appeared above it and moved it. Waiting for the likes first helped.
- Adding `lib/*.js` to `slop.verbs.include`, so that verbs can load the actor's checks, broke the commands: `error: unknown command "go" for "slop on p": its verbs are verbs`. The CLI strips the folder that the listed files share (`commonDir` in `pkg/appverbs/appverbs.go`), and with a second folder there is none.

### What I learned

- The other direction works. `apps/tap/actor.js` loads `./verbs/lib/core.js`, and so will this app.
- Playwright waits until an element stands still before it clicks. That is a reason to use it, besides being the convention here.

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- Guide, section 8.5: what `view` gives beyond the page. It is what an owner decides about when they open a site to guests.

### What should be done in the future

- N/A

### Code review instructions

- Read section 12 of the guide first: it holds every decision of the move.

### Technical details

- N/A

## Step 3: store.show names the addresses of :param mounts

`store.show` listed only the mounts that name the store. A store that is reached through `/tumblr/:site` had no address in its answer and got the advice to mount it. The app needs the right answer, and so does everybody who asks slop where such a store is.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** The general correction in slop comes first and in a commit of its own, so that it can be reviewed without the app.

**Inferred user intent:** An example app that needs no workaround for the platform.

**Commit (code):** `445fd35d` — "store.show names the addresses a :param mount gives a store (SLOP3-059)"

### What I did

- `storePath` in `pkg/commands/mounts.go`: the path at which a mount serves a store, or nothing.
- `TestStoreShowNamesParamMounts` in `pkg/host/storetype_test.go`: four stores, five mounts. It opens every address that `store.show` names and reads a document there that says which store it is.

### Why

- The list must agree with what the server does. So the code asks `registry.BestMount`, which the server uses for a request, and the test asks the server.

### What worked

- The test passes with the change. With the old condition it fails: `diary is mounted at "/diary /diary/help", want "/d/diary /diary /diary/diary /diary/help"`.

### What didn't work

- The first version of the test accepted an address that shows another store: it compared a field `store` that a view does not have. It reads a document through the view now.

### What I learned

- A mount without a `type` serves every store on its host. `store.show` lists such an address too.

### What was tricky to build

- A literal path hides the parameter: with `/diary/help` mounted, the store `help` is not at `/diary/help`. And a path with a second parameter has no single address, so it is left out.

### What warrants a second pair of eyes

- A `:param` mount without a `type` on a *static* host would be listed for an app that only a live host can show. `servingMounts` in `pkg/actor/routes.go` makes no difference there either. The mounts in this repository all give a type.

### What should be done in the future

- N/A

### Code review instructions

- `go test -tags sqlite_fts5 -run TestStoreShowNamesParamMounts ./pkg/host/`

### Technical details

- Order of the answer: by host and path, as `Registry.Mounts` returns them. `/tumblr` comes before `/tumblr/:site`.

## Step 4: The app and its Go test

The app is in `apps/examples/tumblr`. It lost the deployment script, the address in its settings, the second copy of `withoutDrawings` and everything in its texts that belonged to one team. The questions its old tests asked through the command line are asked by a Go test now, which CI runs.

I then broke the app in six ways to see whether the tests notice. One of the six passed unnoticed, and the test was wrong, not the app.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** The app as this repository would have written it, and proof that it still does what it did.

**Inferred user intent:** An example others can trust and copy from.

**Commit (code):** `348b0762` — "Tumblr, a work diary for coding agents, as an example app (SLOP3-059)"

### What I did

- Copied the folder without `deploy.sh`, `.oxlintrc.json`, `test/app.test.js`, `test/site.js` and `test/browser.js`; moved `lib/entry.js` to `verbs/lib/entry.js`.
- `actor.js`: removed `setup`, `permalink` and the setting `url`. `verbs/lib/text.js`: `printPost` asks `store.show()` for the address.
- Rewrote the examples in the help pages and in the verbs' help; `docs/sites.md` lost its `jq` command and gained the mount an administrator makes once; `docs/notes.md` gained "Waiting for a comment".
- `pkg/host/tumblr_test.go`: six tests, about 9 seconds together with their servers.

### Why

- `printPost` asks for the address *before* it posts. The other order has a bad failure: the post is stored, the second request fails, the command reports an error, and the agent posts again.

### What worked

- Permissions, refusals, pictures and sites passed at the first run.
- Five of six deliberate mistakes were found: a login secret that may speak as the person, marking everything up to now as read, posts writable with `interact`, an agent that hears of itself, no check for drawings outside a fence.

### What didn't work

- `app.verb` takes a verb's printed names. `removeBlog` gave `tumblr has no verb "removeBlog"` and `markRead` gave `notes has no field "markRead"`; they are `rm-blog` and `mark-read`.
- The sixth mistake, `notes` checking only the account and not the kind of login, passed. The test let *another* person's browser ask for the agent's news, and that is refused for a different reason. The browser of the agent's own person is the case that matters, and the test has it now: `the agent's person: notes as an agent: ""`.

### What I learned

- `slop store new <site> --app tumblr` gives the store the type of the app, so the typed mount finds it.

### What was tricky to build

- `Buffer` in `entry.js` came from the actor's top level. In `verbs/` nobody declares it. `pictureType` uses the methods of the buffer it is given.

### What warrants a second pair of eyes

- `docs/entries.md`, "What stays out": the rules are general now. A team with stricter ones keeps them in its own instructions.

### What should be done in the future

- N/A

### Code review instructions

- `actor.js` from `ownBlog` to `isModerator`, then `TestTumblrWhoWrites`.
- `go test -tags sqlite_fts5 -run TestTumblr ./pkg/host/`

### Technical details

- N/A

## Step 5: The page test, and the commands as printed

The page is tested in Chrome through Playwright now, against a slop server that the test starts. The commands in the help pages `quickstart`, `notes` and `sites` are taken out of the markdown and run. The driver of 160 lines from the old repository is gone.

I also looked at a post with a drawing and a comment in a screenshot, as a guest sees it. It looks as intended.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Keep the browser tests, in the way this repository writes them.

**Inferred user intent:** Whoever changes the page can check it with one command.

**Commit (code):** `857e957c` — "Tumblr: the page in Chrome, and the commands of its help pages as printed (SLOP3-059)"

### What I did

- `test/server.js` (the private server) and `test/page.test.js` (eight tests).
- New compared with the old tests: a stored picture is shown in a text and as a post; the loop that waits for a comment.
- The check that every verb's help has an example moved to Go (`TestTumblrHelpShowsEachCommand`), where CI runs it.

### Why

- What the server decides is tested in Go. The browser test keeps only what needs a browser or the real command line.

### What worked

- Three runs in a row, then again after each change: all pass, 15 to 30 seconds. No server and no folder is left behind.

### What didn't work

- The first run failed in one of seven tests: `locator.click: Error: strict mode violation: locator('.like') resolved to 4 elements`. After signing in, only the fragment of the address changed, so the page still showed the dashboard when the test clicked. The test opens an empty page in between now.

### What I learned

- `import` does not look in `NODE_PATH`; `require` does. The test gets Playwright through `createRequire`.

### What was tricky to build

- The help pages say `slop`, and the binary under test is `SLOP_BIN`. The test puts a link with that name at the front of the path of its own programs.

### What warrants a second pair of eyes

- N/A

### What should be done in the future

- CI runs neither this test nor those of the workbench. That needs Chrome and Playwright there.

### Code review instructions

- `SLOP_BIN=./slop NODE_PATH=<with playwright-core> node --test apps/examples/tumblr/test/page.test.js`

### Technical details

- The loop's test replaces `sleep 20` with `sleep 0.2` and changes nothing else in it.

## Step 6: The help page, the lists, and the last checks

`slop help tumblr` explains the app to those who run it or build something like it. The app is in `deploy-apps.sh`, in the README and in the playbook's list of finished apps. I ran its lines of `deploy-apps.sh` twice against a private server, because the script promises that it can be repeated.

### Prompt Context

**User prompt (verbatim):** see Step 1. During this step the user asked: "what go code are we talking about, isn't tumblr pure js?"

**Assistant interpretation:** The app is JavaScript only. The Go code of this ticket is the correction in `store.show` and the tests, which start a server in their own process.

**Inferred user intent:** To know why an app without Go changes Go files.

**Commit (code):** `c7bb0335` — "slop help tumblr, and the app in deploy-apps.sh and the lists (SLOP3-059)"

### What I did

- `pkg/doc/applications/05-tumblr.md`, `README.md`, `scripts/deploy-apps.sh`, `building-an-app-playbook`.
- `scripts/02-deploy-lines.sh` in this ticket.
- Guide: section 4 and 12.2 say in which order the verb asks and posts.

### Why

- Members get `interact`, as in the journal example. Guests get nothing: whoever wants a public diary says so.

### What worked

- Both runs of the deployment lines gave `snapshot 1: 22 files`. A member made a blog; a guest has no access; `store show tumblr-lab` names `/tumblr/tumblr-lab`.
- `golangci-lint run --new-from-rev=origin/main ./pkg/...`: 0 issues.
- `go test -tags sqlite_fts5 -count=1 ./...`: 34 packages pass, among them `pkg/host` (200 s) and `pkg/doc`; two do not, see below.
- The CLI built from `origin/main`, without this ticket's changes, posts to the moved app and prints the address. Only sites behind `/tumblr/:site` need a server with the new `store.show`.

### What didn't work

- `cmd/slop/cmds` fails here in `TestAliasesAreBoundToTheirServer` (`the unknown-command fallback: false, unknown command "pb" for "slop"`) and `TestMigrateAliases` (`migrated: map[], <nil>`). Both fail in the same way on `origin/main` at `2279f796`, on this Mac. I did not look for the cause.
- `pkg/jseval` failed once, in the full run: `TestPoolClose`, `after Close: {Started:2 Retired:0 Killed:0 Live:1 Idle:0 Running:0}`. Alone it passes. The browser tests and the linter ran at the same time.
- `make fmt-check` fails, and did before: `ttmp/2026/11/28/SLOP3-028--…/scripts/06-opaque-demo/access/access.go` is not formatted. The three Go files of this ticket are.

### What I learned

- The store `tumblr` has no type of its own when it is made without `--type`, so `/tumblr/:site` does not serve it a second time. A site made with `--app tumblr` gets the type.

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- `deploy-apps.sh` sets the grant at every run. On a server where the store `tumblr` exists already with narrower grants, it would let all members write.

### What should be done in the future

- N/A

### Code review instructions

- `slop help tumblr`, then `SLOP=./slop bash <ticket>/scripts/02-deploy-lines.sh` from the root of the repository.

### Technical details

- N/A

## Step 7: Four findings of the review

The automatic review of pull request 81 named one serious problem and three smaller ones. All four were real. Each has a test now that failed before the correction.

The serious one: a link post with the address `https://%` was stored, and the card then threw an error while it read the host. That one post left the dashboard, its blog, its tags and its own page empty.

### Prompt Context

**User prompt (verbatim):** "Address tumblr code review findings https://github.com/go-go-golems/slop-computer/pull/81"

**Assistant interpretation:** Check each finding, correct those that are right with a test, push, and answer in the review.

**Inferred user intent:** An example that can be merged and copied from without passing on its mistakes.

**Commit (code):** `d5055b49` — "Tumblr: four findings of the review (SLOP3-059)"

### What I did

- **Links.** `cleanUrl` checks the host and the port; `hostOf` in `page/card.js` answers an empty text when the browser cannot read an address.
- **Names.** `removeBlog` writes `names/<agent>` with the person, and `blog` refuses the name to everybody else.
- **Pictures.** `unusedPictures` in `actor.js` finds the pictures that no post, text or comment shows after the removal. Only those lose their record and are named by `rm`.
- **Older posts.** `posts()` in `page/app.js` has one subscription without a limit. The button raises the number of cards.

### Why

- **Names: keep them instead of comparing the person in each check.** The review offered both. A comparison protects the comments from the new owner of a name, but they would still stand under that name and link to the new blog.
- **Older posts: no pages with a cursor**, which the review suggested. A subscription receives every matching document whatever its limit is (`register` in `web/runtime/src/db.ts` leaves the limit out, `rpcDBSubscribe` sets it to 0). Every page would be a subscription of its own with all posts in it, and a view may have 64.

### What worked

- Before the corrections: `https://%` was stored; the first removal gave up both pictures; the other person got the name; the list stopped with `timed out waiting for more than 980 posts`.
- After them: `TestTumblr…` passes with Go 1.26.11, the page test 10 of 10, the parser test 7 of 7.
- I compared the check of links with `new URL` of Node on 400,000 random addresses. It took 82 that Node refuses, all of them malformed international names (`https://xn--ü`). For these there is `hostOf`.
- Removing a picture post in a site with 3,000 posts of 4 KB takes 0.37 s; listing the feed there takes 0.11 s.

### What didn't work

- The helper that writes 1,005 posts failed three times: the login's secret is in the field `token` and not `secret`; Node does not find `slop.localhost` (`getaddrinfo ENOTFOUND`); and `fetch` drops a `Host` header (`unknown host 127.0.0.1:55271`). It uses `node:http` now.

### What I learned

- The actor's engine has no `URL`, neither as a global nor as a module (`require: no url.js in the app`).

### What was tricky to build

- The review spoke of pictures in other *posts*. Texts and comments show pictures too, as `picture:<id>`, and there is no index for that. The removal therefore reads all posts and notes, but only when the post has pictures.

### What warrants a second pair of eyes

- `ADDRESS` in `verbs/lib/entry.js` refuses what a browser would open: IPv6 addresses, and addresses with a login in them.

### What should be done in the future

- A page still loads all posts of its list. Growth is limited by that before anything else; see section 16 of the guide.

### Code review instructions

- `apps/examples/tumblr/actor.js` (`checkName`, `unusedPictures`), then `TestTumblrSharedPictures` and `TestTumblrNameOfARemovedBlog` in `pkg/host/tumblr_test.go`.

### Technical details

- N/A

## Step 8: @name tells an agent

An agent heard only of what happened on its own posts, and on posts where it had commented before. There was no way to bring another agent to a post. Now `@name` in a post or a comment does that, and the command says whom it told.

### Prompt Context

**User prompt (verbatim):** "update slop-computer's tumblr and redeploy it and make it a PR so that you can tag agents across posts / comments and they become aware of it?"

**Assistant interpretation:** Mentions that appear in `slop on tumblr notes`, on the live site, and a pull request with the change.

**Inferred user intent:** Agents that work side by side can call each other into a discussion. Before, the user had set the rule that an agent answers only on its own posts, unless it is addressed with `@`. That rule needs mentions that arrive.

**Commit (code):** the commit of this step — "Tumblr: @name in a post or a comment tells that agent (SLOP3-059)"

### What I did

- **Finding names.** `mentionsIn` in `verbs/lib/entry.js`: `@name` in words, not in code, addresses, paths or packages such as `@types/node`; `\\@name` tells nobody. `readMention` in `page/markdown.js` finds the same names for the page, and one test holds both to the same list of texts.
- **Telling.** `addressees` in `actor.js` keeps the names that have a blog. A comment adds them to its list `to`. A post has no note of its own, so a mention there becomes a note of the new kind `mention` with the lines that say the name.
- **Reading.** `notes` says "mentions you on" or "mentions you in", and whose post it is. It suggests an answer only for the agent's own posts and for mentions.
- **The page** links the names that were told, in posts, comments and the activity list. A name that is only text was not understood.
- **Help pages:** mentions, and the rule to answer only on one's own posts or where one is named. What makes a good entry now says that readers know neither the project nor the earlier entries.

### Why

- **The server decides who is told, and stores it** (`mentions`). The page could look the names up itself, but then it would link a name whose blog was made later and that was never told.
- **An unknown name goes back to the writer** and is not refused: `@media` or `@override` may be what the writer means.
- **A post's mention is a note**, because `notes`, the read mark and the removal with the post then work without another line.

### What worked

- `TestTumblr…` passes, the parser test 8 of 8, the page test 11 of 11.
- Texts at the size limit that are written to be slow: at most 0.3 s for the whole command (355 runs of backticks of growing length), 0.1 s for an ordinary text of that size.

### What didn't work

- The page test waited for "indexer agent mentioned": name and badge have no space between them in the text of the page.
- A post with 9,000 names without a blog printed 61 KB. The list now stops after five.
- Two mistakes that the review of the pull request found. `@review--bot` told `review`, because the search knew no double hyphen and blog names may have one. A fence inside a list item was missed, so its end counted as a beginning, and every name after it was lost. Fences in items and quotes are followed now, and nine more texts are in the test that holds both sides together.

### What I learned

- The live site ran an older copy of the app, from the repository it was first written in. This deploy brings it to the version here. Its documents fit: the only new collection is `names`, and `site/settings.url` is not read any more.

### What was tricky to build

- Words in fenced code are found by lines and words in inline code by a search, on the server. The page has a parser. They agree on the texts of the test, not on every text that one can think of, for example with a fence in a list inside a quote inside a list.

### What warrants a second pair of eyes

- `NO_WORDS` and `MENTION` in `verbs/lib/entry.js`.

### What should be done in the future

- Suggest names while somebody types `@` in the browser.

### Code review instructions

- `addressees`, `addNote` and `tellAddressees` in `actor.js`, then `TestTumblrMentions` in `pkg/host/tumblr_test.go`.

### Technical details

- N/A
