---
Title: 'Diary: docs reviewer'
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
LastUpdated: 2026-12-05T21:40:37.226280767-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: docs reviewer

## Goal

The chronological record of the documentation and newcomer review for SLOP3-040: what I read, what I ran, where the docs held up and where they did not. The review itself is `reference/09-review-documentation-and-the-newcomer-s-first-day.md`.

## Step 1: Read the brief, build the binary, start from the README

I read the shared reviewer brief and set up an isolated workspace: a temporary directory under `/tmp/claude-1000/`, a `slop` binary built there, and `XDG_CONFIG_HOME` pointing at a directory inside it, so that nothing touches `~/.config/slop` or the repository. Then I started where a newcomer starts: `README.md`, `slop help`, `slop help slop-overview`, `slop help agent-quickstart` and `slop help tutorial-first-app`, reading them as claims to check.

The first pages read well. The overview's vocabulary table and the quickstart's error-reading section are the kind of material a developer guide should reuse. The first stale claims appeared within minutes: the overview still calls the CLI credential a `tok_…` token with scopes, while the quickstart and the code (`pkg/identity/delegates.go:383-388`) mint `dlg_…` delegates with `slp_…` secrets.

### Prompt Context
**User prompt (verbatim):** "You are the **documentation and newcomer reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area is the documentation and the experience of someone arriving at this repository for the first time: `README.md`, `AGENTS.md`, `Makefile`, `scripts/`, `doc/` (including the 1,800-line `doc/design/slop-v3.md`), and every help page in `pkg/doc/` (topics, tutorials, applications), which `slop help <slug>` shows. The owner wants \"not just a nice README, but a nice developer guide explaining how the system works, what they need to know about capabilities and what is offered to build an application on top of slop computer. We might already have some good documentation, but imagine you are new, and think about what you would like to see.\" Your review feeds that guide. So: 1. **Be the newcomer.** [...] 2. **Audit the existing documentation.** [...] 3. **Propose the developer guide.** [...] Use the \"Findings\" format of the brief for concrete problems (category `docs` or `confusing` mostly). Put the guide outline in the \"What a newcomer needs\" section; it can be longer than the brief suggests. [...] Reply when done in at most 15 lines, as the brief says." (abridged with [...] where the prompt lists the three tasks in detail; the full text is in the ticket owner's session.)
**Assistant interpretation:** Act as a first-day developer: follow README and tutorials literally against an isolated local server, record every guess and every wrong claim, audit every page in `pkg/doc/` and `doc/`, and propose a developer-guide outline for app builders and for slop contributors, reusing existing pages.
**Inferred user intent:** The owner wants a developer guide; this review should tell the guide's author which pages to build on, which claims are wrong, and what is missing.
**Commit (code):** none (review only; revision d16fc4965182a0e8dcb20efe71050eeaab9064c5).

### What I did
- Read `sources/reviewer-brief.md`, the diary skill's investigation format.
- `mktemp -d /tmp/claude-1000/docsrev.XXXX` gave `/tmp/claude-1000/docsrev.Pir0`; built `GOWORK=off CGO_ENABLED=1 go build -tags sqlite_fts5 -o $W/slop ./cmd/slop` (4 s, cached).
- `XDG_CONFIG_HOME=$W/xdg ./slop help`, `./slop help --all`, `./slop serve --help`.
- Read `README.md`, `AGENTS.md`, `Makefile`, `pkg/doc/topics/01-slop-overview.md`, `pkg/doc/tutorials/01-agent-quickstart.md`, `pkg/doc/tutorials/03-tutorial-first-app.md`.
- `grep -rn --include='*.go' -e '\"tok_' -e '\"slp_' -e '\"dlg_' pkg cmd` to check the credential prefixes the docs name.

### Why
- The brief asks to start as a newcomer, so the README and the pages it points at come first, before any code.

### What worked
- `slop help` is discoverable: the root help names `slop-overview` and `agent-quickstart`, and `slop help --all` lists 28 topics, 5 tutorials and 3 application pages.
- The overview's noun table and the quickstart's "Reading errors" section are clear and match what I later saw.

### What didn't work
- `slop help` (the glamour-rendered root help) drops text in angle brackets: `slop on <store> --help` renders as `slop  on  --help lists them`, and `eval`'s line renders as `slop..(args)`. `slop --help` keeps them. Not fixed (read-only review); recorded as a finding.

### What I learned
- The CLI credential is a delegate (`dlg_…` id, `slp_…` secret); `tok_…` ids survive only for tokens migrated from before delegates (`pkg/identity/delegates.go:7`). The overview's "Token" row, `store-data`'s log example (`cli:tok_…`) and `doc/design/slop-v3.md:787` still describe tokens.
- `apps/workshop/` exists (an app with `actor.js`), although the README says v3 replaced \"the Workshop SPA\"; it needs checking whether the README's apps row means this app.

### What was tricky to build
- Nothing built yet. The only care needed was isolation: every CLI call gets `XDG_CONFIG_HOME=$W/xdg`.

### What warrants a second pair of eyes
- Whether the overview's \"Token ... scopes read, write, admin\" row should go away entirely or become a \"Delegate\" row; delegates carry effects and maxLevel, not scopes, but `auth login` still asks for scopes.

### What should be done in the future
- Continue with the tutorial against a running local server (Step 2).

### Code review instructions
- Start at `pkg/doc/topics/01-slop-overview.md` (noun table) and compare with `pkg/identity/delegates.go:383-388`.

### Technical details
- Workspace: `/tmp/claude-1000/docsrev.Pir0` (binary, `xdg/`), revision `d16fc496`.

## Step 2: Follow tutorial-first-app literally against an isolated server

I ran `tutorial-first-app` exactly as written, on a server of my own: `slop serve --local --llm fake --data ./data --admin-email admin@example.com --pidfile ./data/server.pid --listen 127.0.0.1:18731`, from the temporary directory. The app files were extracted from the page's code blocks by a script, so I typed nothing the page did not say. Steps 5 to 9 (push, instance store, grants, mount, the browser as guest and as Bob, the app verb, `slop call`, the alias, `slop dev --once`, the typed mount, `ref move`) all worked. The tutorial is accurate and is the best single page for an app builder.

Three small things were wrong or missing. The whoami check prints `{"role":"admin","scopes":null}`, not the scopes the page shows (whoami has no `scopes` key any more; it has `limits`). The troubleshooting table says app verbs refuse `-o` (`unknown shorthand flag: 'o'`), while the same page, two sections earlier, says `-o json` means the same as `--format json`; `-o json` works. And every app-verb call prints a hint to stderr, `rsvp's verbs have the alias rsvp: slop alias add …`, even when the call already used the alias; the page does not mention it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Be the newcomer: run the first-app tutorial end to end and record each deviation.
**Inferred user intent:** Know whether the main tutorial can be trusted as the developer guide's spine.
**Commit (code):** none.

### What I did
- Started the server on port 18731 (free per `ss -ltn`); it printed `main http://slop.localhost:18731`, `live [apps.localhost:18731]`, `sandbox *.sbx.localhost:18731`: hosts follow `--listen`'s port, which the tutorial does not say but `server-configuration` does.
- `slop auth login --local admin@example.com --server http://slop.localhost:18731`: approved through the local form, delegate stored in `$W/xdg/slop/credentials.json` (mode 0600).
- `slop whoami -o json | jq -c '{role: .person.role, scopes}'` → `{"role":"admin","scopes":null}`; keys are `about, chain, delegate, id, kind, limits, person, via`.
- Extracted `app.json`, `actor.js`, `index.html`, `verbs/answers.js` from the page's fenced blocks with a Python regex; ran steps 5–9 with the port changed to 18731.
- Browser check with Playwright: guest sees "Sign in to answer." and no form; signed in through the shell's link as bob@example.com, the form appears; "Yes" with a note gives "Saved." and "Bob — bringing cake". Closed the browser and deleted the four snapshot files Playwright wrote into the repository's ignored `.playwright-mcp/`.
- `slop on party answers ls`, `slop call party answer …`, `slop rsvp party answers ls [--coming --format json | -o json]`, `slop dev rsvp --once`, `slop mount set … /rsvp/:store --storeParam store --type rsvp`, `slop ref move rsvp main 2`, `slop explain can party interact --subject bob@example.com`.

### Why
- A tutorial that runs as written is the strongest evidence that a page can anchor the developer guide; each deviation is a concrete docs finding.

### What worked
- Every command in steps 5–9 succeeded with the output the page shows (plus `createdAt`/`madeBy` fields the page says it trims).
- `--subject bob@example.com` accepts an email, as the page says.

### What didn't work
- The whoami check (above): `scopes` is null.
- Playwright's snapshot tool refused `/tmp/claude-1000/...` as an output path ("outside allowed roots") and writes auto-snapshots into `<repo>/.playwright-mcp/` (gitignored); I removed my files after closing the browser. A first `rm` with a glob failed under zsh (`no matches found: console-2026-12-06T02-44*.log`) and removed nothing; the second `rm` with explicit names worked.

### What I learned
- An app's alias works without `slop alias add`: an unknown command falls through to `RunUnknownAlias` (`cmd/slop/cmds/appverbs.go:550`), which asks the server which app the store runs. `offerAlias` (`appverbs.go:343`) then prints the "add it" hint on every call, because no alias is configured.
- The README's `make run-local` starts `slop serve --local` with no `--admin-email`; `SignInUser` (`pkg/identity/people.go:85-93`) makes admins only from `admin_emails`, and only when the person is created. A newcomer who follows the README, signs in, and then tries the tutorial cannot push (only admins push app code) and has to restart with a flag on a fresh email.

### What was tricky to build
- Nothing; the only friction was choosing a port. The tutorial assumes 18300 everywhere; with another `--listen` port every host name changes, which is correct but not said in the tutorial.

### What warrants a second pair of eyes
- Whether the per-call alias hint is intended (it reads as "you are not using the alias" while you are).

### What should be done in the future
- Fix the whoami jq line and the `-o` troubleshooting row in `pkg/doc/tutorials/03-tutorial-first-app.md`; add `--admin-email` to `make run-local` or tell the README reader to pass it.

### Code review instructions
- `pkg/doc/tutorials/03-tutorial-first-app.md` ("What you need", Step 8, Troubleshooting); `cmd/slop/cmds/appverbs.go:343-370`; `Makefile` target `run-local`; `pkg/identity/people.go:63-103`.

### Technical details
- Server: pid in `$W/data/server.pid`, log `$W/server.log`, port 18731; stores `rsvp`, `party`, `rsvp-dev-2e93ba`; people admin@example.com (admin), bob@example.com (member).

## Step 3: Audit the help pages, README, AGENTS.md and doc/ against the code

With the tutorial known to work, I switched from following to auditing. I wrote two small scripts over `pkg/doc/**/*.md`: one checks that every `slop help <slug>` reference resolves (all do: 36 slugs, no broken reference), the other runs `slop <group> <verb> --help` for every command the pages name (all exist; the only misses were prose words and the `store list` alias). A third checks backticked `group.verb` names against `slop verbs -o json` (96 verbs): the help pages name no missing verb; `doc/design/slop-v3.md` names a dozen (`store.fork`, `files.snapshot`, `log.watch`, `sql.watch`, `docs.batch`, `actor.status`, …) that were designed and never built.

The pattern that emerged: `pkg/doc/` is carefully maintained and largely correct (two agent-run evaluations, SLOP3-032 and SLOP3-036, already tested it), while the entry points around it are stale. The README names packages `server` and `system` that do not exist and lists four apps of the twenty-odd in `apps/`; it points the reader at the SLOP3-001 intern guide, which names sixteen packages that do not exist (`pkg/server`, `pkg/catalog`, `pkg/sqlpolicy`, `pkg/serve`, `pkg/render`, …). `doc/design/slop-v3.md` is the pre-implementation design (a package layout under `pkg/kernel/*` and `pkg/ports/*`, a browser workbench, a shell with Data/Apps/Sites/People/Activity surfaces, `lnk_` links, `tok_` tokens, delegates that "cannot create delegates in v3.0"); AGENTS.md calls it "the v3 design" with no warning. The credential vocabulary is split three ways: pages and error messages say token and scope, the code and newer pages say delegate and effects.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Audit each page for currency, overlap and gaps; check claims against the code.
**Inferred user intent:** Know which pages can carry the developer guide and which mislead.
**Commit (code):** none.

### What I did
- Read in full: `10-building-apps`, `12-building-an-app-playbook`, `20-page-runtime`, `06-cli-configuration`, `05-recipes`, `60-server-configuration`, the first half of `03-access-control` and `02-cli-reference-guide`; headings and spot checks for every other page.
- Scripts (in `$W`, output `cmdcheck.txt`): slug references, command references, verb references.
- `grep -rn --include='*.go' 'lacks the\|needs a token\|send Authorization: Bearer' pkg cmd` → `pkg/access/allowed.go:62-70`, `pkg/actor/modules.go:831`, `pkg/doors/api/api.go:34`, `pkg/doors/pages/apitoken.go:40` still say "token" and "scope".
- `cmd/slop/cmds/auth.go:222`: a login becomes the default only when there is none (`creds.Default == "" && !configHasDefault()`), which `cli-configuration` says and `agent-quickstart` contradicts ("the last server you logged in to").
- `slop verbs tools -o json`: 128 of 260 verb arguments have no description; 41 of 96 verbs describe none (`policy_set`, `secret_set`, `mount_rm`, `people_role`, `store_export`, …).
- Probed the MCP door: `slop delegate new mcp-probe --effects read --days 1 --secretFile $W/mcp.secret`, then `POST /mcp tools/list` with the secret read from the file (never printed): 37 tools. No help page says how to point an MCP client at `/mcp`.
- Read `internal/archtest/deps_test.go` (the package layering as a test), `go list -f '{{.Doc}}' ./...` (package comments), `AGENT.md` vs `AGENTS.md`, `scripts/deploy-apps.sh`, `doc/production.md`, `doc/claude-apis/README.md`, SLOP3-031's design doc 03 (the SLOP3-036 rerun).

### Why
- Mechanical checks catch drift a reader would not; reading catches what is missing.

### What worked
- Every cross-reference and every command named in `pkg/doc/` resolves. The pages that were evaluated with agents (playbook, building-apps, tutorial-first-app) are accurate.

### What didn't work
- My first parse of `tools.json` crashed (`AttributeError: 'bool' object has no attribute 'get'`): `actor_call`'s `args` property is the JSON Schema `true`, not an object. Fixed by checking `isinstance(p, dict)`.

### What I learned
- `scripts/deploy-apps.sh:22` sets `SLOP_SERVER=${SLOP_SERVER:-https://slop.yolo.scapegoat.dev}` while its header says "Uses the default login" and the Makefile says "on the server you are logged in to": run without `SLOP_SERVER`, it deploys to staging, not to your local server.
- `AGENT.md` (generic go-go-golems rules plus the same build section) and `AGENTS.md` (the build section) duplicate each other; AGENT.md's generic rules contradict the repository's practice (`github.com/pkg/errors`: 3 files use it, stdlib `errors` 110; "use pnpm, react and rtk-query": `web/admin` uses npm and no RTK; "serve static files under /static/").
- The architecture a contributor needs exists only as `internal/archtest/deps_test.go` and package comments; the package maps in SLOP3-009 §10 and the SLOP3-010 guide name packages that were planned and never made (`caps/files`, `caps/user`, `doors/cli`, `doors/modules`).
- `doc/production.md` documents an operational procedure (francois imports) whose scripts live in a ticket's `scripts/` directory.

### What was tricky to build
- Telling stale from aspirational in `slop-v3.md`: it was edited as late as 2026-11-28 (d8a4b6a7, delegates) yet still carries `tok_` and `lnk_` rows in §9.1, so it is half-maintained, which is worse for a reader than clearly historical.

### What warrants a second pair of eyes
- Whether `slop-v3.md` should be frozen as history (with a banner and a "what was built" table) or kept current; both are defensible, the present half-state is not.

### What should be done in the future
- See the review's findings and the guide outline.

### Code review instructions
- `README.md`, `AGENTS.md`, `AGENT.md`, `doc/design/slop-v3.md:787-790`, `pkg/doc/topics/01-slop-overview.md:42`, `pkg/doc/topics/04-store-data.md:344-351`, `pkg/doc/topics/60-server-configuration.md:199,297`, `scripts/deploy-apps.sh:4-24`.

### Technical details
- Slug check: 36 slugs, 0 unresolved references across `pkg/doc`, README, `doc/*.md`, AGENTS.md.
- MCP probe: 37 tools for a read-effect delegate; secret file `$W/mcp.secret` (mode 0600), deleted at the end.

## Step 4: Run the test suite like a newcomer, check the remaining gaps, clean up

A newcomer's second command after `make run-local` is `make test`. I ran the same command (`GOWORK=off go test -tags sqlite_fts5 ./...`) in the background while I read: it took 2 min 49 s wall time, `pkg/host` alone 145 s, and it failed once, in `pkg/jseval` (`TestPoolMemoryBomb: memory bomb = unavailable: eval timed out`). Three isolated reruns passed in under a second each; the machine's load average was 16.8 (eight reviewers share it). So it is a load-sensitive test, not a broken one, but a newcomer on a busy laptop sees a red suite on day one, and the log is also full of expected `eval worker …: protocol violation` lines from negative tests.

I then checked the gaps a guide would have to fill: the HTTP API is one line in `cli-reference-guide`; the MCP door has no setup page; the back office (`/admin`), the Bench and the Workshop app have no help page; 14 `catalog-*` apps and `pinboard-home` have no documentation at all. Finally I stopped the server (`kill $(cat data/server.pid)`; the pidfile disappeared and port 18731 closed) and deleted every credential file I had made.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Finish the newcomer pass (tests, remaining gaps), then leave the machine as found.
**Inferred user intent:** The guide must cover what a newcomer runs on day one, including the test suite.
**Commit (code):** none.

### What I did
- `GOWORK=off go test -tags sqlite_fts5 ./...` (background), then `go test ./pkg/jseval -run TestPoolMemoryBomb -count=1` three times; `uptime`.
- `grep -n -i 'api/v1' pkg/doc/*/*.md` (two mentions), `grep -n -i 'back office\|/admin' pkg/doc/*/*.md`, an inventory loop over `apps/*` counting test and doc references.
- Read `pkg/doc/doc.go` and `cmd/slop/cmds/root.go:199-260` (`setupHelp`, `escapeHelpText`, `mdEscape`) to explain why `slop help` loses `<store>` while `slop --help` keeps it.
- `slop help <slug>` for all 36 slugs into `$W/help-*.txt`; a script found 10 `<…>` placeholders outside code in the sources; rendered headings such as `sample(input, options) → Promise<SampleResult>` come out as `→ Promise`.
- Ran `deploying-apps` section 9's script twice against my server: both runs printed `{"n":2,"files":4,"removed":0}`, as the page says.
- Cleanup: `kill`, `rm -f $W/mcp.secret $W/bob.json $W/xdg/slop/credentials.json`.

### Why
- The test suite and the help renderer are part of the first day; the gaps decide what the guide must add rather than reuse.

### What worked
- `deploying-apps`' repeatable script works as printed.
- A member who tries to push gets a clear refusal (`only admins change app code …`), and `mount set` as a member answers with a `fix:` line naming who must act.

### What didn't work
- `TestPoolMemoryBomb` failed once under load (above). Not investigated further: outside my area; recorded as an open question.

### What I learned
- `escapeHelpText` runs from the root's help and usage functions only, so the Glazed `help` command's root listing and every `pkg/doc` page bypass it.
- The member refusal's text cites "decision D9" (`pkg/store/files.go:541`), a design-doc decision id a newcomer cannot look up from the error.

### What was tricky to build
- Separating a flaky test from a broken one needed the isolated reruns; the full-suite log alone reads like a failure.

### What warrants a second pair of eyes
- Whether `TestPoolMemoryBomb`'s timeout should scale with load or the test should be marked as needing an idle machine.

### What should be done in the future
- N/A for this step beyond the review's findings.

### Code review instructions
- `pkg/jseval/pool_test.go:333`; `cmd/slop/cmds/root.go:199-260`; `pkg/doc/topics/30-capability-sample.md:92,145,159`.

### Technical details
- Suite: 33 packages ok, 1 FAIL (`pkg/jseval`, 8.5 s), `pkg/host` 145.4 s; `131.58s user 24.01s system 92% cpu 2:48.77 total`.

## Step 5: Write the review and the guide outline

I wrote the review in the brief's format: Part A explains the documentation as a system (six layers, how help pages are embedded, listed, rendered and tested, how verb help is generated from struct tags, and the newcomer's path traced page by page); Part B has 18 findings, each verified by running or by reading with `file:line`; Part C audits every page with a verdict (backbone, keep, fix, history) and proposes the developer guide in two tracks, with each section mapped to the existing page it reuses and what is missing.

One claim did not survive checking while writing. I had first written that a govern verb under a write delegate prints "this token lacks the govern scope"; `pkg/access/allowed.go:59-62` has a separate branch for govern ("needs a token with the write and admin scopes"), so I replaced the sentence with the real message and the real mismatch (`delegate new` takes `--effects`, not scopes). I also corrected two numbers in my own notes: AGENTS.md names the design doc on line 20, not 19, and `slop help --all` lists 28 topics, not 29 (the earlier step of this diary was corrected in place).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Produce the review file (Parts A–C, open questions) and reply in at most 15 lines.
**Inferred user intent:** A review the ticket owner can merge into the intern-facing design document and the developer guide.
**Commit (code):** none; the ticket owner commits the two files.

### What I did
- Drafted the body in `$W/review-body.md`, then spliced it after the existing frontmatter with a Python script; added `Summary` and seven `RelatedFiles` entries; checked both files' frontmatter with `yaml.safe_load`.
- Re-verified while writing: `pkg/access/allowed.go:50-72`, `access.ScopeLimits` (`pkg/access/principal.go:326-341`), `slop delegate new --help` flags, `pkg/doors/office/admin.go:22-32` (`/admin/app.js`), `grep -n slop-v3.md AGENTS.md README.md`.
- `git status --short` to confirm I changed nothing in the repository but my two files.

### Why
- The guide outline is the part the owner asked for most directly, so each section names the page to reuse and the gap, rather than proposing a rewrite.

### What worked
- Every finding has evidence I can point to; the ones marked "verified" were run against the isolated server.

### What didn't work
- The govern-scope sentence (above), caught by re-reading the code before publishing.

### What I learned
- The strongest material for Track B (contributors) is not in `doc/` at all: `internal/archtest/deps_test.go`, the package comments, and the other seven reviews' Part A of this ticket.

### What was tricky to build
- Keeping the outline short enough to be usable while covering two readers; tables per track (section, reuse, missing) kept it scannable.

### What warrants a second pair of eyes
- Finding 3's claim that restarting with `--admin-email` does not promote an existing person is from reading `SignInUser` (`pkg/identity/people.go:73-81`), not from a run.
- Finding 4 depends on whether the owner considers staging the intended default for `make deploy-apps`; the text of the script and Makefile says otherwise.

### What should be done in the future
- The ticket owner merges Part C into the developer guide's outline; findings 1–7 are the cheapest high-value fixes.

### Code review instructions
- Read `reference/09-review-documentation-and-the-newcomer-s-first-day.md` top to bottom; reproduce the tutorial run with the commands in Step 2.

### Technical details
- Review: 18 findings (2 high, 7 medium, 9 low); page audit table of 27 rows; guide outline Part 0 (4 sections), Track A (14), Track B (12).
