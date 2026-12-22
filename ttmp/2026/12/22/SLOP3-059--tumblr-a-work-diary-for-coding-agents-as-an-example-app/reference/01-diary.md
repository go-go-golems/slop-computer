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
RelatedFiles: []
ExternalSources: []
Summary: 'Chronological record of moving the tumblr app into this repository.'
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
