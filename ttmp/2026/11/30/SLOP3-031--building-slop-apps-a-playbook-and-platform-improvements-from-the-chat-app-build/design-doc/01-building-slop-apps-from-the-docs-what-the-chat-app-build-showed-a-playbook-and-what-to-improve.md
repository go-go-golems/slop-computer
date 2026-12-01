---
Title: 'Building slop apps from the docs: what the chat-app build showed, a playbook, and what to improve'
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
    - agent
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/actor.js
      Note: every write through actions because rules cannot express own documents
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/host/chat_test.go
      Note: the Go host test layer; drives /_rt/agent endpoints by hand
    - Path: repo://pkg/doc/topics/10-building-apps.md
      Note: the page the builder skipped; already has Testing and the actor-writes pattern
    - Path: repo://pkg/registry/invites.go
      Note: RedeemInvite filters used-up invites before the already-let-in check
    - Path: repo://ttmp/2026/11/30/SLOP3-030--chat-room-app-multi-participant-chat-with-an-llm-agent-bot-names-invite-links/reference/01-diary-building-the-chat-app.md
      Note: the builder's diary and friction log (the account being checked)
    - Path: repo://ttmp/2026/11/30/SLOP3-030--chat-room-app-multi-participant-chat-with-an-llm-agent-bot-names-invite-links/scripts/01-local-e2e/run.sh
      Note: browser e2e driver with the copied device-login snippet
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/playbooks/01-building-an-app-playbook.md
      Note: the playbook as a Glazed help page draft (building-an-app-playbook)
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/01-tool-calls.md
      Note: all 85 builder tool calls with timing and result sizes
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/02-phases.md
      Note: 'learning vs building: calls, wall time, tokens, bytes per category'
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/05-doc-reads.md
      Note: help pages, examples and source read, in order
    - Path: repo://ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/06-claims-check.md
      Note: friction log vs transcript vs docs, claim by claim
ExternalSources: []
Summary: 'An agent built a multi-participant chat app with an @llm bot (SLOP3-030) from slop''s help pages. This document studies that build as evidence: where the documentation answered the builder, where it had to read source or guess, which errors misled it, and which platform limits shaped the design. From that it derives a playbook for building slop apps and a ranked list of documentation and platform improvements.'
LastUpdated: 2026-11-30T20:14:47.445361383-05:00
WhatFor: Writing the slop app-building playbook; deciding which docs, examples, error messages and platform features to improve
WhenToUse: Before writing a new slop app or a help page about app building; when prioritizing developer-experience work
---

# Building slop apps from the docs

slop apps are a page (HTML and JavaScript), an `app.json` manifest that declares capabilities, optional actors (server code), and rules that decide who may read and write the app's data. Someone building an app learns all of this from the help pages (`slop help …`, `pkg/doc/topics`) and the example apps in `apps/`. Whether that material is enough is an empirical question, and the SLOP3-030 chat app gives a concrete case to answer it with.

In SLOP3-030 an agent with no prior knowledge of the app model was asked to build "a simple multi-participant chat with a llm chat bot you can address with @llm, use the 'agent' framework. allow the people joining to set their name", with access through invite links that stop after a number of uses. The task touches most of what an app author meets: the manifest, the page runtime, the document database and its rules, live updates, the `agent` capability and its billing, guests, invites, and testing against a server with a fake model. This document uses that build as evidence.

> [!summary]
> - **Evidence:** the builder's diary and its running friction log (SLOP3-030 `reference/`), its full transcript analysed with go-minitrace (help pages read, source files opened, failed attempts), the commits, and the end-to-end test.
> - **Outputs:** a playbook for building a slop app (the order of steps, the decisions, the checks), and a ranked list of improvements to help pages, examples, error messages and the platform.
> - **Status:** analysis done (2026-11-30). Findings in section 3, the playbook in section 4 (also `playbooks/01-building-an-app-playbook.md`, slug `building-an-app-playbook`), 15 ranked improvements in section 5, open questions in section 6. Evidence and scripts in `scripts/01`-`06`.

## 1. Questions

1. **Discovery.** Which help pages and examples did the builder read, in what order, and which did it never find? Did `slop help` lead it to the right page, or did it search the source tree?
2. **Sufficiency.** For each decision (manifest, data layout, rules, live updates, agent sessions, names for guests, testing), did the documentation answer it, partly answer it, or not at all? What did the builder do instead?
3. **Errors.** Which error messages did it meet, and did each one say what was wrong and what to do (the `fix` line convention)? Quote the misleading ones.
4. **Platform shape.** Which limits of the platform forced design choices? Known candidate: `agent` sessions belong to one person, so a shared bot must run in the asking person's page and write its answer into shared data, which lets a participant forge a bot message. Are there others (rules that cannot express "own documents", no server-side agent for a store, guest identity tied to a cookie)?
5. **Testing.** How hard was it to test an app end to end (a local server, `--llm fake`, logging a CLI in, invites, two browsers)? What would a harness or recipe save?
6. **Cost.** Roughly how many tool calls and how much time went to learning versus building?

## 2. Method

| Evidence | Where | What it gives |
| --- | --- | --- |
| Builder diary and friction log | SLOP3-030 `reference/01-diary-building-the-chat-app.md` (or as created) | the builder's own account, one friction bullet per event, written as it happened |
| Transcript | the builder's Claude Code transcript (JSONL), analysed with `go-minitrace` and the transcript-doc-friction-analysis queries (`doc-consumption`, `source-probes`, `failure-triage`, `episodes`) | what it actually read and ran, independent of its own account |
| Code and commits | branch `task/slop3-030-chat-app` | what the app needed, file by file |
| End-to-end run | SLOP3-030 `scripts/` | whether the invite, names, live updates and `@llm` worked as built |

The two accounts are compared: where the friction log and the transcript disagree (a page it says it read but never opened, or source it read and did not mention), the transcript is taken as the record. The analysis scripts and their outputs go in this ticket's `scripts/`.

## 3. Findings

The build was short and mostly smooth. The builder (a Claude Code subagent on claude-opus-5-5) ran for **16.6 minutes and 85 tool calls**, from 01:12:17Z to 01:28:50Z, and produced a working app on the first end-to-end run: two commits on `task/slop3-030-chat-app` (`4184da2` the app and its tests, 1,130 lines; `4e47048` the help page and README, 160 lines), 15 node tests, a Go host test, and a two-browser Playwright run with screenshots. The findings below explain why it went well, where it still read source or guessed, and where its own account of the build is wrong.

One fact frames all of them. The builder's brief was unusually complete: it named ten help pages to read first, three example apps, two earlier tickets' scripts for the local server and CLI login, the exact admin commands, and an agreed design down to the document layout and the throttle interval. Most of the discovery an unaided builder would face was done for it. The measurements here are therefore a lower bound on what the next builder will meet; the playbook in section 4 is meant to give that builder the same head start without a hand-written brief.

### 3.1 Discovery: what it read, in what order, and what it never opened

The builder read help pages as files (`cat`, `sed -n`, `grep` on `pkg/doc/topics/*.md`), never through `slop help <slug>`; the only `slop help` call was to check its own new page. go-minitrace's `doc-consumption` verb counts 21 such Bash reads and zero `slop help` reads. Table 1 is compiled from the tool calls (`scripts/05-doc-reads.md` has the commands and line counts).

**Table 1.** Help pages in reading order.

| order | t (s) | page (slug) | lines | lines seen | named in brief |
| --- | --- | --- | --- | --- | --- |
| 1 | 8 | `capability-agent` | 360 | 360 | yes |
| 2 | 10 | `capability-db` | 408 | ~408 | yes |
| 3 | 20 | `capability-user` | 265 | 265 | yes |
| 4 | 22 | `access-control` | 692 | ~120 (greps for invite, guest; lines 340-420) | yes |
| 5 | 43 | `capability-slop` | 326 | 250 | no |
| 6 | 66 | `page-runtime` | 300 | 121 | yes |
| 7 | 67 | `actors` | 606 | ~110 (greps; lines 527-560) | no |
| 8 | 76 | `llm-access` | 248 | 30 (grep guest/budget) | yes |
| 9 | 500 | `server-configuration` | 340 | 18 (grep local) | no |
| 10 | 728 | `pinboard` (applications) | 325 | 40 (frontmatter to copy) | no |
| — | 8 | **`building-apps`** | 314 | **0** (`wc -l` only) | **yes, first** |
| — | 8 | `app-manifest` | 367 | 0 | yes |
| — | 8 | `capability-room` | 270 | 0 | yes |
| — | 8 | `capability-sample` | 365 | 0 | yes |
| — | — | `tutorial-first-app`, `deploying-apps`, `agent-quickstart` | 1,547 | 0 | no |

Two pages the brief listed were reasonably skipped (`capability-room`, because the brief said to keep presence out; `capability-sample`, because the brief said to use `agent`). The consequential omission is `building-apps`, listed first. It contains the pattern the builder later reconstructed from `capability-db` and the guestbook ("Let the actor write what others must not forge"), and a **Testing** section that covers the local server, the device login, `slop dev`, `slop call`, `slop explain can`, Playwright with frames, and the fake model. The builder's friction log then states that "nothing in the repo says how app e2e tests are run in a browser" and proposes adding "a 'Testing an app' section in `building-apps`". That section exists. What it lacks is narrower: node tests, Go host tests, and where Playwright comes from (section 3.5).

Example apps were read for structure: guestbook (`app.json`, `actor.js`, `index.html`, `style.css`), pinboard (`app.json`, test file heads, `actor.js` queries, page and CSS heads), grove (README head). Bench was listed but only `ls`'d.

Source files were read where no page answered (Table 2). None of these reads was a search for something documented elsewhere; each answered a question the docs do not cover.

**Table 2.** Source read instead of docs.

| t (s) | files | question | docs |
| --- | --- | --- | --- |
| 51-63, 326-336 | `pkg/host/examples_test.go`, `harness_test.go`, `agent_test.go`, `access_test.go` | how a Go test pushes an app, opens a view with an invite, calls actions, drives an agent session; how to get a guest's id | none |
| 161 | `.github/workflows/*` | does CI run node tests? (no) | none |
| 179-182 | `pkg/actor/actor.go` (`fail`) | does `ctx.fail` accept any code? (yes) | partly: `actors` lists five codes |
| 393-403 | `pkg/doors/pages/live.go`, `siteinvites.go`, `pkg/registry/invites.go`, `assets/shell.js` | why a used-up invite refuses a person it let in | ambiguous (3.3) |
| 731-758 | `pkg/doc/doc.go`, `doc_test.go`, `shell.js` | where app help pages go; that `?k=` leaves the address bar | none |

### 3.2 Sufficiency: each decision against the docs

**Table 3.** Decisions and whether the documentation answered them.

| Decision | Answered? | Where / what the builder did instead |
| --- | --- | --- |
| Who writes messages and names (rules vs actor) | **yes** | `capability-db`: `{self}` only as the last segment; the level `self` that nobody holds = "only the actor". Chose actor actions with `write: "self"`, deviating from the brief's page-writes design, with the reason in its diary. |
| Manifest fields | **yes** (by example) | copied the shape of guestbook's and pinboard's `app.json`; `app-manifest` never read |
| Page runtime, iframe, `claude.use` | **yes** | `page-runtime` (first 140 lines) |
| Live data (`onSnapshot`, `orderBy`/`limit`) | **yes** | `capability-db` |
| Actor API (`where` queries, `ctx.visitor`, `ctx.fail`) | **partly** | `actors` greps, pinboard's `actor.js`; read `pkg/actor/actor.go` for `fail` codes |
| Names for guests | **partly** | `capability-user` says guests have no name; nothing on app-level names. Built `people/<id>` with uniqueness and reserved names. |
| `agent` session, `context`, `onText`, `limits()` | **yes** | the builder: "the agent help page's API table and error table were enough to write `ask()` without reading source" |
| A bot shared by several people | **no** | `capability-agent` says sessions belong to one person in one store but has nothing on multi-person use, streaming into shared data, or forgery. The design came from the brief. |
| Who pays | **yes** | `capability-agent`, `llm-access`, `building-apps` |
| Admin setup (store, mount, policy, llm, invite) | **yes** | the brief gave the commands; the builder checked flags with `--help` |
| Invite reuse after the limit | **misleading** | see 3.3 |
| Testing: node | **no** | grove's README shows `node --test <file>`; nothing says these are outside `go test` and CI |
| Testing: Go host test | **no** | read four test files |
| Testing: browser e2e | **partly** | `building-apps` "Testing" (unread); Playwright location undocumented |
| Fake model behaviour | **yes** | `capability-agent` "Testing with `--llm fake`" |
| Where the app's help page goes | **no** | grepped for `Slug: "pinboard"`, found `pkg/doc/applications/` |
| Deployment | not attempted | the brief did not ask; `scripts/deploy-apps.sh` was not extended |

### 3.3 Errors met

The transcript marks no call as failed: every failing command ended in `| tail` or `| head`, so its exit status was 0. A scan of the result text (`scripts/03-masked-failures.md`) finds 17 error signals in 11 of the 85 calls. Only three come from slop.

slop's convention for a next step is the `fix` field: a CLI verb's error carries `extra.fix`, and the CLI prints it as a `fix:` line (`client.Describe` in `pkg/client/client.go`). The live host's page endpoints answer through `httpx.Fail(w, status, code, message)`, which has no place for one, and `ctx.fail(code, msg)` in an actor takes none either.

**Table 4.** Errors and whether each said what to do.

| Error (quoted) | Source | Useful next step in the message? |
| --- | --- | --- |
| `403 … invite_invalid: this invitation has expired, was used up or was revoked` (from `TestChatApp`, for a person the invite had already let in) | `pkg/doors/pages/live.go:301` | **no.** It does not say which of the three, and it does not say that the visitor already has access. The shell (`shell.js:100`) offers a "Try without it" button, so a browser user recovers; an API client or test does not. |
| `error: unknown command "store new" for "slop"` followed by `If this is an app's alias, name a store after it (`slop pb <board> …`)…` | `cmd/slop/cmds/appverbs.go` `Explain` | **misleading.** The cause was a quoted loop variable passing `"store new"` as one word; the hint sends the reader to app aliases. A word containing a space could get its own hint. |
| `note: guests cannot read lobby: signed-in visitors with a grant can; grant @guest view to make it public` (from `slop mount set`) | `pkg/commands/mounts.go:80` | **partly.** Correct, but for an invite-only store the suggested fix is the wrong one; it could add "or send an invitation (`slop invite new`)". |
| `Error: Cannot find module '…/apps/chat/test'` | Node 24, `node --test <dir>` | not slop; one call to fix |
| `(eval):1: no matches found: --include=*.go` (and 5 more unquoted globs) | zsh | not slop; 7 calls partly or wholly lost. A shell habit, worth one line in `AGENT.md`. |
| `find / -maxdepth 6 … playwright-core` moved to the background after 120 s | the harness's tool timeout | not slop; the cost of Playwright not being in the repo |

### 3.4 Platform constraints that shaped the design

Each row is a property of slop that forced a choice. The first two together produced the app's main security caveat.

**Table 5.** Constraints and their consequences.

| Constraint | Evidence | Consequence in `apps/chat` |
| --- | --- | --- |
| `agent` sessions belong to one person in one store, and run from the page | `capability-agent` lines 45-48; the actor's `use()` list has `sample` but no `agent` | the bot runs in the asker's page; the asker's budget pays; the answer reaches others only by the page writing it into shared data |
| The rule language has no "documents I created": `{self}` only as the last path segment | `capability-db` lines 97-101 | `messages` and `people` are `write: "self"` and every write goes through an actor action (`setName`, `post`, `botUpdate`, 89 lines); streaming costs one actor turn per update (every 400 ms per active reply) |
| The server cannot tell model text from page text | follows from the first row | a participant can write any text into a bot reply they asked for; the UI shows "asked by <name>" on every bot reply |
| A shared, unforgeable bot needs `sample` from an actor action | `actors` "sample from an actor" | not used (the brief required `agent`); it would give up streaming and server-held history |
| A guest is a cookie (`vis_…`); `user` gives guests no name | `access-control` line 383; `capability-user` | names are app data in `people/<id>`; another browser is another person and takes another invite use |
| Guests hold at most `interact` | `access-control` lines 288, 323 | fine for chat; an app needing guest admin rights is impossible |
| `RedeemInvite` filters `used < max_uses` before checking whether the visitor already holds the level | `pkg/registry/invites.go:120-140` | a used-up link refuses the people it let in; `TestChatApp` now asserts this behaviour |
| No pruning; 25,000 documents per store | `capability-db` line 261 | a busy room eventually fails writes with `quota_exceeded` |
| A dead page leaves its bot reply unfinished | follows from the first row | the app treats a reply with no update for 90 s as interrupted |
| `write: "self"` binds administrators too; there is no override | staging, after the build: `slop docs rm lobby messages/0mx4159ba-nnudw1` → `rule messages/0mx4159ba-nnudw1: write needs self` (same for the bot reply and `people/vis_…`) | test messages cannot be removed; the app needs its own moderation actions and has none |

### 3.5 What testing cost

The builder wrote three layers of tests, and each needed something the repository does not provide:

- **Node tests** (`apps/chat/test/chat.test.js`, 230 lines, 15 tests) passed on the first run. Nothing runs them except a person: `make test` and CI run `go test ./...` only, and the repository's other node tests (`apps/pinboard/test`, `apps/grove/test`) are in the same position. The builder checked CI by hand (call 28).
- **The Go host test** (`pkg/host/chat_test.go`, 177 lines) lives inside the platform's `host` package because the helpers (`newHarness`, `appDir`, `openView`, `rpc`) are unexported test code there. To test the guest's agent session it drives the runtime's HTTP endpoints by hand (`POST /_rt/agent/sessions`, `POST …/messages`, a polling `GET`), copied from `agent_test.go`. Learning these helpers took 14 calls of reading tests.
- **The browser e2e** (`run.sh` 59 lines, `e2e.cjs` 122 lines) passed on its first run. Its device-login block (11 lines of `curl` to `/auth/local`, `/auth/session` and `/device`) was copied from SLOP3-027; the same approval snippet now exists in 11 files across SLOP3-027, -028, -029 and -030. Playwright was found in an `npx` cache (`~/.npm/_npx/420ff84f11983ee5/node_modules`, version 1.61.1) after a `find /` timed out, and the script runs only with `NODE_PATH` pointing there, so it is not reproducible on another machine as written.

The fake model answers in one piece (`echo: Bea: @llm hello`), so no layer saw intermediate streaming on screen. The node tests cover the throttle and the update queue with fake `onText` chunks; a real model on staging remains untried.

### 3.6 Learning versus building

Table 6 sums the 85 calls by category (`scripts/02-phases.md`; labels in `02-phases.py`). Wall time runs from the previous call's result to this call's result, so the model's thinking counts toward the call it produced.

**Table 6.** Where the 16.6 minutes went.

| Category | Calls | Wall (min) | Output tokens | Tool output read (KB) |
| --- | --- | --- | --- | --- |
| Learning: help pages | 11 | 0.7 | 3,736 | 83.3 |
| Learning: example apps, earlier tickets | 4 | 0.8 | 3,922 | 17.6 |
| Learning: how apps are tested (tests, CI) | 14 | 0.7 | 3,312 | 26.4 |
| Learning: Go source and repo layout (`fail`, invites, help-page location) | 11 | 0.7 | 2,791 | 13.3 |
| **Learning, total** | **40 (47%)** | **2.9 (17%)** | **13,761 (19%)** | **140.6 (81%)** |
| Building the app and tests | 9 | 3.4 | 26,312 | 1.3 |
| Running tests, fixing, committing | 5 | 1.1 | 2,521 | 1.4 |
| E2E setup (binary, Playwright search, CLI flags) | 9 | 2.7 | 3,162 | 10.9 |
| E2E scripts and run | 6 | 1.0 | 6,625 | 7.9 |
| Help page, README, full suite | 4 | 1.7 | 3,899 | 1.8 |
| **Building, total** | **33 (39%)** | **9.9 (60%)** | **42,519 (59%)** | **23.3** |
| Diary and ticket bookkeeping, orientation | 12 | 3.8 (23%) | 15,538 (22%) | 9.0 |
| **Total** | **85** | **16.6** | **71,818** | **173.0** |

Learning took almost half of the calls but under a fifth of the time: the reads were fast and the model wrote little while reading. Its real cost is context. 81% of the bytes the model read came from learning, the context grew from 53 k tokens after the first page to 187 k by the end, and go-minitrace's `api-calls` verb counts 10.2 M cache-read tokens over 80 API calls. Of the e2e setup's 2.7 minutes, 2 were the Playwright search. The single largest avoidable cost was that search; the largest avoidable *risk* was skipping `building-apps`.

### 3.7 Where the builder's account and the transcript disagree

The friction log was requested 2.5 minutes into the build (a `queued_command` at 01:14:51Z) and written in two passes. It is accurate about most events and about costs to within a call or two. `scripts/06-claims-check.md` checks each claim; the disagreements, where the transcript is taken as the record:

- The diary says the builder read `building-apps`, `app-manifest`, `capability-room` and `capability-sample`. It line-counted them and printed none.
- The friction log says no documentation covers app testing or browser tests. `building-apps` does, partly (3.1).
- Costs: the CLI-help loop took 3 calls, not 1; finding where help pages go took 5, not 3.
- Not mentioned: six zsh glob failures; a 30.4 KB output persisted to a file and re-read in pieces; and the builder's own diary was damaged when `s.replace('## Friction log', step2 + '## Friction log')` also matched those words inside Step 1's Prompt Context, inserting Step 2 twice (its check `grep -c "^## Step"` printed 2 and did not notice).

### 3.8 Answers to the six questions

1. **Discovery.** The brief, not `slop help`, led the builder to the pages. It read the capability pages it needed, skipped `building-apps`, never opened a tutorial, and found `pkg/doc/applications/` by grepping. It searched source only for questions the docs do not answer.
2. **Sufficiency.** The capability pages answered every API question. The gaps are cross-cutting: a bot shared by several people, app-level names for guests, the three test layers, where an app's help page goes, and the invite edge case.
3. **Errors.** Three slop messages; none gave a correct next step (Table 4). The `invite_invalid` case is the one that cost a test failure and four source reads.
4. **Platform shape.** Per-person page-side `agent` plus rules without ownership forced an actor for every write and left bot replies forgeable by the asker (Table 5).
5. **Testing.** Three layers, none of them packaged: node tests outside CI, host tests coupled to unexported platform test helpers, and a browser e2e that depends on a copied login snippet and a Playwright found in a cache.
6. **Cost.** 40 of 85 calls and 2.9 of 16.6 minutes went to learning, but 81% of the bytes read. With a terse brief the learning share would be larger; that is untested.

### 3.9 After the build: staging with a real model

The coordinator deployed the app to slop.yolo with the admin commands of section 4 (SLOP3-030 diary, Step 3). A one-use invite opened in a fresh browser, the name dialog appeared, and "@llm in one short sentence: what is 17 times 23?" was answered "17 times 23 is 391." in about 6 seconds, attributed "asked by Claude test (you)". The script waited for the final text, so streaming on screen was still not observed. Removing the test exchange afterwards failed for the administrator (Table 5, last row): data an app makes actor-only is beyond the platform's administrative tools. This adds a step to the playbook: an app that uses `write: "self"` must define how its data is moderated.

## 4. The playbook

The playbook is written as a help page so it can move into `pkg/doc` unchanged: `playbooks/01-building-an-app-playbook.md` in this ticket (slug `building-an-app-playbook`, `SectionType: GeneralTopic`). Its content is reproduced here without the frontmatter.

> [!note]
> The authoritative copy is the playbook file; edit that one. This copy is for reading the design doc on its own.

A slop app is a folder with a page (`index.html` and its scripts), a manifest (`app.json`) that declares the capabilities the page uses and the rules for its documents, and, optionally, an actor (`actor.js`) that runs on the server. The playbook gives the order in which to make an app's decisions, so that an early choice does not have to be undone later. Each step names the decision, a check that proves it, the help pages that answer it, and the mistake that cost time when the chat app was built.

The order matters most for the first step. Who writes which documents decides whether you need an actor, which decides how the page writes, how you test, and what a hostile participant can do.

**Read first.** `building-apps` (all of it, including **Testing** and **Before calling it production**), `capability-db`, `actors` (module shape, the `ctx` table, the JavaScript dialect), `page-runtime` (first half), `tutorial-first-app` (once, if you have never deployed an app), the capability pages you use, `access-control` and `llm-access` (invitations, guests, the llm table), and skim the `pinboard`, `grove` and `chat` application pages.

**1. Decide the data and who writes it.** For each collection, who creates documents and who changes them:

| What the collection needs | Mechanism | Example |
| --- | --- | --- |
| Anyone with a level writes anything | a rule with `write: "interact"` | a shared whiteboard |
| One document per person, written by that person | `{self}` rule; the page writes directly | `votes/{self}` |
| Many documents per person in a shared collection, each changed only by its author | actor actions; rule `write: "self"` | chat `messages`, guestbook `sign` |
| Checks across documents (unique names, rate limits, one at a time) | actor actions | chat `setName`, `post` |

Check: `slop explain can <store> --path messages/x --op write --subject <who>` says no for page users; a test's direct `db.write` is refused. Docs: `capability-db`, `building-apps` ("Let the actor write what others must not forge"). Pitfall: `{self}` may only be the last segment, so the rule language cannot say "documents I created"; a `{self}` rule under a prefix needs the prefix rule to set both `read` and `write`.

**2. Write the manifest.** Declare only what the code uses. Check: `slop app status <store>` is not `broken` after the push. Docs: `app-manifest`, `building-apps` ("Choosing capabilities"). Pitfall: `sample` and `agent` also need a policy cell; a `null` capability is "off", not an error.

**3. Shape the page code.** A controller without DOM that receives the capabilities, a thin view, and one shared module (UMD) for rules used by the page, the actor (`require('./x.js')`) and node tests. Check: node tests with fake `db`/`slop`/`agent` pass. Docs: `page-runtime`, `actors` ("The JavaScript dialect": goja, ES2020, no `TextEncoder`). Pitfall: the page runs in an iframe on a sandbox origin.

**4. Wire the live data.** `onSnapshot` for what others write, bounded lists, your own writes in order. Check: two browser contexts see each other's writes. Docs: `capability-db`, `building-apps` ("Own your own document"). Pitfall: streaming into a shared document from two calls in flight can commit out of order; chain updates on one promise and let the actor refuse updates after the final state.

**5. Give guests names.** Guests are `vis_…` ids by cookie with no name; store names as app data (`people/<id>`) through an actor that trims, bounds and de-duplicates them, and resolve them when rendering. Check: a taken or reserved name is refused. Docs: `capability-user`, `access-control`. Pitfall: a new browser is a new guest and takes another invite use.

**6. Choose how the model is called.**

| | `agent` (page) | `sample` (page) | `sample` (actor action) |
| --- | --- | --- | --- |
| History | server-held per session key | none | none |
| Streaming | yes | yes | no |
| Belongs to / pays | the viewer | the viewer | the caller (the store for alarms) |
| Forgeable in shared data by a participant | yes | yes | no |

A bot shared by a room on `agent` runs in the asker's page, sends the room's recent history as `context`, and writes the answer through an actor action only the asker may call for that reply; label it with who asked. Check: with `--llm fake` the session answers, and a `null` capability or exhausted `limits()` shows a reason. Docs: `capability-agent`, `capability-sample`, `actors` ("sample from an actor"), `llm-access`. Pitfall: the fake engine answers in one piece, so streaming must be tested with fake `onText` in node and with a real model on staging.

**7. Set up access.**

```bash
slop store new chat && slop push apps/chat --store chat -m "chat"
slop store new lobby --app chat --type chat
slop mount set apps.example.com /lobby lobby
slop app status lobby
slop policy set chat sample @guest on
slop llm set @guest on --budget 50000
slop invite new lobby --level interact --uses 5 --hours 168 --url https://apps.example.com/lobby
```

Check: `slop explain can`, `slop invite ls` (`used`). Docs: `deploying-apps`, `access-control`, `llm-access`. Pitfalls: the `mount set` note about guests is the intended state for an invite-only store; a used-up invite refuses everyone, including people it let in (they open the page without `?k=`).

**8. Test in three layers.**

| Layer | How | In `make test`/CI |
| --- | --- | --- |
| node | `node --test apps/<app>/test/<file>.test.js` (a file, not a directory) | no |
| Go host test | `Test<App>` in `pkg/host`: `newHarness`, `appDir`, `h.push`, `openView(site, live, path, invite)`, `rpc(g, v, "slop.call", …)`, `h.a.SetLLM(&llm.Fake{})`; model `chat_test.go` | yes |
| browser e2e | local `slop serve --local --llm fake`, CLI login, step 7, Playwright with one context per guest and `frameLocator('iframe')`; model SLOP3-030 `scripts/01-local-e2e/` | no |

Check: all three pass; screenshots at desktop and phone width; no `slp_…`/`k_…` in saved output. Docs: `building-apps` ("Testing"), `capability-agent` ("Testing with `--llm fake`"); host helpers only in `pkg/host/*_test.go`. Pitfalls: Playwright is not a repository dependency (set `NODE_PATH`; never `find /`); the CLI device approval on a local server must be scripted over HTTP.

**9. Write the app's help page** in `pkg/doc/applications/NN-<app>.md`, `SectionType: Application`, slug = app name, plus a short `apps/<app>/README.md` pointing to it: setup, who pays, access and invite behaviour, what participants (and hostile ones) can do, data, tests. Check: `go run ./cmd/slop help <app>`; `go test ./pkg/doc/` (`TestEveryPageLoads`).

**10. Deploy.** Add the app to `scripts/deploy-apps.sh` (each step safe to repeat), deploy to staging, try a real model with two real browsers, then go through "Before calling it production" in `building-apps`. Check: a rerun of the script changes nothing.

## 5. Improvements, ranked

Each improvement is tied to evidence from this build: a friction-log item (FL), a transcript call number (#, from `scripts/01-tool-calls.md`), or a table above. "Saving" is for the next builder of a comparable app, in tool calls and minutes, or the risk removed. Cost: S is under a day, M a few days, L a design and more. Priority: P0 cheap and clearly worth it, P1 worth it, P2 needs a decision first.

**Table 7.** Improvements.

| # | Change | Kind | Evidence | Saving | Cost | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Publish the playbook as `slop help building-an-app-playbook`; link it from the top of `building-apps`, from `agent-quickstart`'s "Build and deploy an app" row, and from `AGENT.md` | doc | 3.1 (building-apps skipped), 3.7 | the brief's discovery work, for builders who get no brief; the testing and pattern sections stop being missed | S | P0 |
| 2 | Extend `building-apps` "Testing" with the node layer and the Go host layer (helpers, a 30-line skeleton, `chat_test.go` as the model), the agent HTTP endpoints for tests, and a "Documenting your app" paragraph on `pkg/doc/applications/` | doc | FL "How are app tests run", "Help page placement"; #12-18, #40-45, #71-75 | ~19 calls of reading tests and grepping | S | P0 |
| 3 | Run `apps/*/test/*.test.{js,cjs}` in `make test` and CI: a Go test that runs `node --test` per file when `node` is on `PATH` (as `TestAppTypes` does for `tsc`) | tooling | FL "nothing says node app tests are not part of `go test`"; #28; three apps' node tests never run | regressions in page logic caught; one less thing to check by hand | S | P0 |
| 4 | Decide the invite re-open behaviour, then make code, error and doc agree (sketch below) | platform + error + doc | Table 4 row 1; FL "Re-opening a used-up invite"; #47-52 | one failing test, four source reads; a confusing message for real guests | S | P0 |
| 5 | A one-command local login: `slop serve --local --dev-credentials <file>` writes an admin credential at start-up, or `scripts/dev-login.sh` in the repo (sketch below) | tooling | FL "E2E server + CLI login"; the snippet in 11 files over 4 tickets | the copied 11-line block in every e2e script; one class of fragile shell | S | P0 |
| 6 | An app e2e kit: a pinned Playwright dev dependency (one `package.json` under `web/e2e/`), a helper module (`openApp(context, url)` → the app frame; one context per guest), and a `run.sh` template (server, login, push, store, mount, invite, redaction, cleanup) | tooling + example | FL "Finding Playwright"; #57-61 (2.1 min, one 120 s timeout); `run.sh`/`e2e.cjs` written from scratch | ~2 min and 5 calls of searching; 180 lines of script per app shrink to the app-specific part | M | P1 |
| 7 | `capability-agent`: a "A bot several people share" section: sessions are per person, the asker's page streams into shared documents through an actor, who pays, what a participant can forge, and `sample` from an actor as the unforgeable alternative; link `slop help chat` | doc | Table 3 "shared bot: no"; Table 5 rows 1-4 | the design the brief had to supply | S | P1 |
| 8 | Small doc fixes: `capability-db` "a list where people edit only their own entries needs an actor; see guestbook and chat"; `actors` "`ctx.fail` passes any code string; these five are the common ones"; `capability-user` "for names guests choose, store them as app data (see chat)" | doc | FL items on rules, `ctx.fail`; #30-31; Table 3 names | 2-5 calls each | S | P1 |
| 9 | CLI messages: when the unknown word contains a space, say "`"store new"` reached slop as one word: run `slop store new …`"; `mount set` note adds "or invite people: `slop invite new <store> …`" | error message | Table 4 rows 2-3; #62-64 | 2 calls; a wrong lead | S | P1 |
| 10 | Export the host-test harness as a package for app tests (`pkg/apptest`: `New(t)`, `Push(app dir)`, `OpenView(invite)`, `Call(action, args)`, `Agent(key).Send(prompt, context)`), so app tests stop living in `pkg/host` and stop hand-driving `/_rt/agent/*` | tooling | 3.5; `chat_test.go` lines 140-160 | ~10 calls of reading per app; tests decoupled from platform internals | M | P1 |
| 11 | `AGENT.md` guard: "zsh: quote globs in arguments (`--include='*.go'`); loop over multi-word commands with `bash -c`" | doc (agent instructions) | `03-masked-failures.md`: 7 zsh glob failures, the `"store new"` loop | ~7 calls | S | P1 |
| 12 | A rule form for "documents I created" (sketch below) | platform | Table 5 row 2; FL "own messages in a shared collection" | for simple comment/chat collections, no actor; the chat app would still keep its actor for uniqueness, rate limits and one-in-flight | M | P2 |
| 13 | A store-side bot: `agent` (or streaming `sample`) callable from an actor and paid by the caller, so a shared bot's answer is written by the server | platform | Table 5 rows 1, 3, 4; the hostile-participant list in `slop help chat` | removes the forgeable bot reply and the "interrupted" state from a closed tab | L | P2 |
| 14 | Per-store display names for guests in `user` (`user.setName(name)`, `me().name`, `profiles()` resolve them), so apps stop re-implementing `people/<id>` | platform | Table 3 names; `apps/chat` `setName` | ~40 lines and one test block per multi-person app | M | P2 |
| 15 | go-minitrace: treat `queued_command` attachments as instructions in `episodes`; flag pipelines whose output shows `FAIL`, `Error:` or `no matches found` in `failure-triage` | tooling (analysis) | this ticket's diary, Step 2 | correct numbers in the next study | S | P2 |
| 16 | Moderation for actor-only data: a playbook step and a chat `remove` action (a person removes their own messages; a store admin removes any), and decide whether a store owner may override `write: "self"` from the CLI (`slop docs rm --as-actor` or an `admin` level that passes `self`) | doc + app + platform | 3.9; Table 5 last row | test and abusive content can be removed | S (app, doc) / M (platform) | P1 |

### 5.1 Sketches for the top items

**Improvement 1: the pointer.** The first lines of `building-apps` after its intro:

```markdown
Building your first app? Follow `slop help building-an-app-playbook`: the
order of decisions (data and who writes it, manifest, page, live data,
names, model calls, access, tests, docs, deployment), with the check and
the help page for each. Read this page whole; its Testing and
"Before calling it production" sections are part of the playbook.
```

and in `AGENT.md`: `Building or changing an app under apps/: read slop help building-an-app-playbook and slop help building-apps first.`

**Improvement 2: the host-test skeleton** for `building-apps` "Testing":

```go
func TestMyApp(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.a.SetLLM(&llm.Fake{})                       // agent/sample answer from the fake engine
	live := h.cfg.Hosts.Live[0]
	h.call(admin, "store.new", map[string]any{"id": "myapp"})
	h.push(admin, map[string]any{"store": "myapp", "files": appDir(t, "myapp")})
	h.call(admin, "store.new", map[string]any{"id": "one", "app": "myapp"})
	h.call(admin, "mount.set", map[string]any{"host": live, "path": "/one", "store": "one"})
	inv := h.call(admin, "invite.new", map[string]any{"store": "one", "level": "interact", "uses": 2}).(map[string]any)
	g := h.site(live)                             // one cookie jar = one guest
	st, v := openView(g, live, "/one", inv["secret"].(string))
	if st != 200 { t.Fatalf("open: %d %v", st, v) }
	out := rpc(g, v, "slop.call", map[string]any{"action": "post", "args": map[string]any{"text": "hi"}})
	_ = out                                       // out["result"] or out["error"]["code"]
}
```

**Improvement 4: the invite decision.** Today `RedeemInvite` selects the invite with `AND (max_uses IS NULL OR used < max_uses)` and only then checks whether the visitor already holds the level, so a used-up link refuses the people it let in. Two consistent options:

| Option | Change | Doc sentence |
| --- | --- | --- |
| A. The link keeps working for the people it let in (recommended) | In `RedeemInvite`, select without the `max_uses` condition; if `have >= level`, return "nothing added"; otherwise refuse when `used >= max_uses`. An expired or revoked invite still refuses everyone (their grants stop counting too). | "Once its uses are taken, the link lets in nobody new; the people it let in can still open it." |
| B. A used-up link is dead for everyone | No code change; `live.go` adds a `hint` when the visitor already has a grant on the store. | "Once its uses are taken, the link answers `invite_invalid` to everyone; people it let in open the page without it." |

Either way the error should say which condition applied (`expired`, `used up`, `revoked`) and, when the visitor already has access, what to open instead:

```json
{"error": {"code": "invite_invalid", "message": "this invitation is used up (2 of 2)",
           "extra": {"fix": "you already have interact on this store: open /lobby without the link"}}}
```

This needs `httpx.Fail` (or a sibling, `httpx.FailFix`) to carry `extra.fix` the way CLI verb errors do, which would help every page-facing error, not only this one.

Option A matches what people expect from a link they were sent and what `access-control` already half-says ("Opening it again by someone it already let in uses nothing").

**Improvement 5: local login.** The block every e2e script copies:

```bash
slop auth login --name e2e --scopes read,write,admin > login.log 2>&1 &
code=$(grep -o 'code=[A-Z0-9-]*' login.log | cut -d= -f2)
curl -c jar -b jar -X POST "$url/auth/local" --data-urlencode email=admin@example.com …
csrf=$(curl -c jar -b jar "$url/auth/session" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p')
curl -c jar -b jar -X POST "$url/device" --data-urlencode code=$code --data-urlencode csrf=$csrf \
     -d scope=read -d scope=write -d scope=admin -d days=1 -d decision=approve
```

Proposed, valid only with `--local`:

```bash
slop serve --local --llm fake --data ./data --admin-email admin@example.com \
           --dev-credentials ./creds.json        # writes an admin delegate for admin@example.com
SLOP_CREDENTIALS=./creds.json slop whoami
```

The cheaper interim step is the same snippet as `scripts/dev-login.sh <server-url> <email> <creds-file>` in the repository, named in `building-apps` step 1.

**Improvement 12: "documents I created".** A sketch of the rule extension, not a design:

```json
{ "path": "messages", "read": "view", "write": "interact", "own": true }
```

With `own: true`, a page may create a document under `messages/` if it has `write` level, and may update or delete it only if the document's creator (the commit's `by`, which slop already records) is the viewer. The owner and the actor are unaffected. Open points: whether "creator" is the first writer or a stored field, what a delete-and-recreate by another person means, and how `slop explain can` reports it.

### 5.2 What the SLOP3-032 agents added (2026-12-01)

Four Pi agents built three apps each from these pages (design doc 02, section 13). Their transcripts and friction logs bear on Table 7 as follows; "done" means commit `165e0da5` on PR #63.

| # | Status after SLOP3-032 | Evidence |
| --- | --- | --- |
| 1 | Partly done: the playbook is published and `building-apps` links it (`78a354ef`); `AGENT.md` now points at `slop help` and the playbook (`165e0da5`), but Pi, Codex and Claude Code load `AGENTS.md` or `CLAUDE.md`, not `AGENT.md`, so the pointer reaches an agent only if it opens the file. | Two of four agents never opened the playbook; one read the `building-apps` paragraph that links it and did not follow it. Nothing in `AGENT.md` mentioned `slop help`. |
| 2 | Partly done: a table of the host-test helpers in the playbook's step 8. The 30-line skeleton and the agent HTTP endpoints are not written. | Three of four agents looked the helpers up in `pkg/host/harness_test.go`; one used `h.call` where `h.fail` was needed. |
| 5 | Still open, and confirmed: all four agents scripted or worked around the local CLI login. A second person cannot log in without `slop people role … member` first, because a pending person cannot approve a device; the playbook now says so. | D lost about 25 minutes to a second login that waited until a 420 s timeout. |
| 6 | Still open, and the largest remaining cost: each agent wrote its own browser driver. | A about 40 minutes over three apps; C about half its e2e time. |
| 8 | Extended: `capability-db` now says that `write: "admin"` lets admins' and the owner's pages write; `capability-agent` says that `agent` is a page capability. | B's `write: "admin"` rules failed "no direct writes" in two apps; A spent about 15 minutes before finding that `agent` is page-only. |
| 13 | Unchanged; SLOP3-033 designs `use('agent')` for actors. When it lands, the new sentence in `capability-agent` must change with it. | A's three apps run the model in the page because an actor could not. |
| new | Done: playbook pitfalls for `pkill -f` matching its own shell, the `guests_per_hour` quota in browser runs, and `[hidden]` overridden by a class's `display`. | C and D (`pkill`), B (`429`), A and D (`hidden`). |

### 5.3 What SLOP3-036 measured (2026-12-01)

A before-and-after rerun of SLOP3-032 (design doc 03, section 6): twelve sessions, the old docs against the fixes plus `AGENTS.md`. The pointer worked (the playbook read first in 6 of 6 sessions against 2 of 6), and the `self`/`admin` contrast closed the owner direct-write hole that two of three before-arm GLM sessions left open (GLM 242 → 248 of 249 hidden subtests). Reading the playbook first also raised the cost (GLM: three times the cache-read tokens), because agents then did its later steps. The pitfall lines (`pkill -f`, the second-person sign-in, the helper table, `[hidden]`) did not change the behaviour they describe. Improvements 5, 6 and 10 (tools) are therefore the next step, ahead of more prose.

## 6. Open questions

1. **Is a 17-minute build representative?** The brief did the discovery. A second build of a comparable app with a one-line prompt and the playbook as the only pointer would measure how much the playbook replaces; it is the natural test of section 4.
2. **Invite re-open:** option A or B (5.1)? It is a product decision about what a "use" means, and it affects every invite, not only chat.
3. **Ownership in rules or actors?** The actor also gives atomic multi-document writes, rate limits and uniqueness, which the chat app needed anyway. Is a rule form (improvement 12) worth its complexity for the apps that need only ownership?
4. **A server-side bot:** if `agent` becomes callable from an actor, who pays: the asker (as now), the store, or a per-app budget? And should the server stream an actor's model answer into a document itself?
5. **Where app tests live:** keep app host tests in `pkg/host`, or move them next to the app with an exported harness (improvement 10)? The second lets apps outside this repository be tested the same way.
6. **Guests as cookies:** should an invite remember the guests it made, so the same person on a second device is not a second "use"? Or is signing in the answer?
7. **Why `building-apps` was skipped** although the brief listed it first, among ten pages. A long reading list may lower compliance; a single "start here" pointer (improvement 1) is the cheap test.
8. **Streaming through actor turns:** one `botUpdate` turn every 400 ms per active reply was not measured under load or with a real model.
