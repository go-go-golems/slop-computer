---
Title: 'Diary: doors reviewer'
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
LastUpdated: 2026-12-05T21:40:29.189677904-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: doors reviewer

## Goal

Chronological record of the doors reviewer's pass for SLOP3-040: what I read, what I ran, what I found and how sure I am. The review itself is `reference/06-review-the-other-doors-api-auth-mcp-billing-office-web-actor-modules-the-host-and-server-configuration.md`.

## Step 1: Orientation, reading the doors and the host, running the host suite

I read the shared brief, then every non-test file in my area: `pkg/host/host.go` and `billing.go`, `pkg/config/config.go`, `pkg/httpx`, `cmd/slop/cmds/serve.go`, and the doors `api`, `auth` (seven files), `mcp`, `billing`, `office`, `web`. The area is small (about 2,400 lines without tests), so I read it whole rather than sampling. I then ran the `pkg/host` suite with `-json` to get per-test timings, built a `slop` binary into my temp directory, and probed a local server to check routing and two configuration claims.

The outcome: the routing is simple and easy to draw (one `Host`-header switch, one `ServeMux` for the main host), and the API and MCP doors are thin adapters over `verbs.Table.Call`. The interesting findings are around the edges: a `--listen`/`--config` combination that leaves the server unreachable on its own hosts (documented as a trap, but the code pretends to fix it), silently ignored misspelled config keys, a dead "no kernel" construction path in `host.New` that makes a second `access.NewMinters` call contrary to its own comment, and a serial 66-second test suite.

### Prompt Context
**User prompt (verbatim):** "You are the **doors reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area: the doors other than pages and actor modules: `pkg/doors/api`, `pkg/doors/auth`, `pkg/doors/mcp`, `pkg/doors/billing`, `pkg/doors/office`, `pkg/doors/web`; the host that wires everything together, `pkg/host` (its two non-test files, plus the structure of its 88 test files and the harness `harness_test.go`); server configuration `pkg/config`; `pkg/httpx`; and `cmd/slop/cmds/serve.go` (how the server starts). The help page `pkg/doc/topics/60-server-configuration.md` describes configuration; verify it. [...questions to keep in mind, file paths...] Reply when done in at most 15 lines, as the brief says." (abridged in the middle: the full prompt also lists guiding questions on doors, routing, auth flows, MCP/API reuse, the test suite, configuration and compatibility code.)
**Assistant interpretation:** Write Part A (how the area works), Part B (verified findings in the brief's categories) and Part C (newcomer needs) into the review file, keep this diary, touch nothing else.
**Inferred user intent:** Feed an intern-facing design document and a developer guide with an accurate, evidence-backed picture of the HTTP surface and the host.
**Commit (code):** none (review only; revision under review is d16fc496).

### What I did
- Read `pkg/host/host.go` (350 lines), `pkg/host/billing.go`, `pkg/config/config.go`, `pkg/httpx/{httpx,limiter}.go`, `cmd/slop/cmds/serve.go`, and all of `pkg/doors/{api,auth,mcp,billing,office,web}`.
- Read the supporting code a request passes through: `pkg/verbs/verb.go` (`Table.Call`, `Check`, `gate`), `pkg/identity/authenticate.go`, `pkg/client/client.go` (`Post`, `Call`), `cmd/slop/cmds/root.go` (`addVerbCommands`), `pkg/commands/commands.go` (`Install`, `Verbs`).
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -json ./pkg/host/` into `/tmp/claude-1000/doors-poFL/host-test.json`; analysed it with a short Python script.
- Built `slop` into `/tmp/claude-1000/doors-poFL/slop` and ran `slop serve` with an isolated `XDG_CONFIG_HOME` on ports 18433 to 18436 with temporary data directories, each under `timeout`.
- Grepped config field readers, `NewMinters` callers, `Build`/`New` callers, sleeps and `t.Parallel` in `pkg/host`, and the shared deadcode/lint files for my packages.

### Why
- The area is small enough to read completely; sampling would miss the wiring order in `host.New`, which is where most of the complexity is.
- Per-test timings were the only way to answer "how long, and what is slow" with numbers instead of impressions.

### What worked
- Suite: `exit 0`, package elapsed 66.2 s, wall 1:09, `98% cpu` on 8 cores; 229 top-level tests, 6 skipped (no `tsc`/`node`, `SLOP_BENCH` unset). Sum of per-test elapsed (64.7 s) equals the package time: the suite is strictly serial (`grep -c t.Parallel pkg/host/*_test.go` totals 0).
- Slowest: `TestFailingAlarmBacksOff` 5.09 s (contains `time.Sleep(3 * time.Second)` at `actors_test.go:426`); then a dozen tests at 1 to 1.6 s (eval worker limits, bench app).
- `--config` + `--listen` check: with `cfg.yaml` = `listen: 127.0.0.1:18411` and `--listen 127.0.0.1:18433`, the server printed `main http://slop.localhost:18411` while listening on 18433; `curl -H 'Host: slop.localhost:18433' .../auth/session` answered `unknown host slop.localhost:18433` (421).
- Typo check: a file with `listne:` and `hosts: {mian: x}` started without a word and served the default `slop.localhost:18300` hosts.
- Route probe on the main host: `/` 200 (back office), `/admin` 404, `/admin/` 404, `/admin/app.js` 200, `/mcp` GET 405, `/api/v1/verbs` 200 without credentials, unknown path 404.
- `/auth/login?problem=<any text>` renders the text in the page's error paragraph (escaped, but attacker-chosen); `?return=//evil.example` is reduced to `/` (SafeReturn works).

### What didn't work
- My first probe of `/auth/login?problem=` ran after `timeout 10` had already stopped the server; the curl output was empty and the log tail showed only the start banner. I restarted the server (`timeout 8 ./slop serve --local --listen 127.0.0.1:18436 ...`) and repeated the probes, which then answered.
- A grep with an unquoted `--include=*.go` failed under zsh (`no matches found: --include=*.go`); quoting it fixed it.
- One grep over `pkg/doors` matched the minified back-office bundle `pkg/doors/office/admin/app.js` and dumped it; I excluded built assets afterwards.

### What I learned
- "Door" in the code means "a package that serves part of the HTTP surface", broader than the design doc's definition ("CLI, HTTP or MCP, all generated from one verb table", `doc/design/slop-v3.md:96`). `pkg/doors/web` is shared plumbing, `pkg/doors/office` serves two static files, `pkg/doors/auth` also holds the People-and-agents and confirmation pages.
- Only `/healthz` and `/readyz` answer on an unknown host; everything else there is 421.
- The harness never calls `Server.Serve`: it wraps the server in `httptest.NewServer`, so the minute ticker, the guest sweep, the eval pool warm-up and the actor scheduler do not run in end-to-end tests; tests call `ReviewAll` or `h.a.Start` themselves when they need them.

### What was tricky to build
- Nothing was built. The tricky part of reading was the construction order: `Open` (kernel, actors, eval pool) then `New` (verbs installed, pages door, actor modules, routes) then `auth.Setup`, `setupBilling`, `setupLLM`. Billing and the model backend are attached after the verbs were built, so the verbs read them through closures (`commands.go: service := func() *stripe.Service`, `sampleDeps` reading `e.A.LLM()` per call).

### What warrants a second pair of eyes
- Whether the test suite can be made parallel: the harness uses a fixed `Listen` only to derive host names, and `httptest` picks its own port, so nothing obvious prevents `t.Parallel()`, but package-level variables (`evalWorker`) and tests that start the actor scheduler need checking.

### What should be done in the future
- See the review's findings table.

### Code review instructions
- Start at `pkg/host/host.go:162` (`New`) and `:214` (`ServeHTTP`), then `pkg/doors/api/api.go:212` (`apiCall`), then `pkg/verbs/verb.go:259` (`Call`).
- Reproduce the timing: `GOWORK=off go test -tags sqlite_fts5 -count=1 -json ./pkg/host/`.

### Technical details
- Revision: d16fc496 (from `sources/revision.txt`). Go 1.26.11, 8 cores.
- Temp directory: `/tmp/claude-1000/doors-poFL` (binary, configs, JSON test log, server logs).

## Step 2: Verifying the suspicious spots (device login, client address, tests, docs)

With the map in hand I went after the places where reading alone left a doubt: what happens to device-login rows, whether `POST /auth/device` is limited the way `/auth/pair` is, how the client address is taken behind a proxy, how the test files share helpers, and which claims of `server-configuration` hold. I ran a local server with a throwaway data directory and inspected its `system.db` with Python's `sqlite3` module (my temp directory, not the repository).

Two device-login problems held up under a run: rows in `device_codes` are never deleted (200 unauthenticated `POST /auth/device` gave 200 rows, and no `DELETE` of that table exists anywhere), and an approved login whose CLI never collected it keeps the delegate's bearer secret in plain text in `device_codes.secret_plain`; forcing `expires_at` into the past did not stop `POST /auth/device/token` from handing the token out. I also tried to measure how much parallelism would buy the test suite, and could not get a clean number because the machine was shared.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Turn "looks wrong" into "verified" or "read only" for each candidate finding.
**Inferred user intent:** Findings the owner can act on without re-investigating.
**Commit (code):** none.

### What I did
- Device login on `slop serve --local --listen 127.0.0.1:18437 --data /tmp/claude-1000/doors-poFL/data5 --admin-email admin@example.com`:
  - 200 x `curl -d '{"name":"x"}' .../auth/device` with `Host: slop.localhost:18437`, then `select count(*) from device_codes` = 200.
  - One more start with `"days":0`, local sign-in as the admin, approval through the `/device` form with the session's CSRF value, then `select secret_plain is not null` = true; `update device_codes set expires_at=1`; then `POST /auth/device/token` returned keys `expiresAt, name, scopes, token, tokenId, user` with a token present and `expiresAt: None` (a delegate that never expires). I printed only booleans and key names, never the secret; the files holding the device code and cookie jar were deleted after the run.
  - `grep -rn -i device_codes` over `pkg cmd internal` (non-test): only INSERT, SELECT and three UPDATEs (`pkg/identity/device.go:75,84,122`), no DELETE; `login_flows` by contrast is swept (`pkg/identity/flows.go:23`).
- Grepped `ClientIP(` callers: guest creation (`pkg/doors/pages/live.go:102`), API-mount rate limits (`pkg/doors/pages/apichain.go:45,54`) and the pairing limit (`pkg/doors/auth/pair.go:25`).
- Test helpers: for each `func` in a test file, counted other test files calling it. `fmtAny` (examples_test.go) is called from 15 other files, `asJSON` (pinboard_test.go) from 12, `personID` (authority_test.go) from 10, `toolApp` (modules_test.go) from 9, `mcpPost` (mcp_test.go) from 5. `fmtJSON`, `fmtAny` and `asJSON` have identical bodies.
- Tried to estimate parallel speed-up: built the test binary (`go test -c`), split the 229 tests into four shards of about 16.5 s each by the serial timings, and ran the four shards at once: wall 60.5 s, all `PASS`. Then one shard alone: wall 30.15 s, `cpu 42%`. `/proc/loadavg` read `19.13 15.39 8.37` on 8 cores.
- Docs: probed `/admin` (404) against the page's claim "back office (`/admin`)"; compared the flag table with `serve.go:56-63`; grepped `pkg/doc` for `/mcp` (no hits) and `/api/v1` (two passing mentions).

### Why
- A finding about secrets at rest needs a reproduction, not a reading, before it goes to an intern-facing document.
- The test-suite speed question is better answered with a measurement than a guess; the measurement failed for an external reason, which I record instead of reporting a speed-up.

### What worked
- Both device-login behaviours reproduced exactly as the code suggested.
- The shards all passed concurrently in separate processes, which at least shows no cross-process interference (shared ports, files) among the tests.

### What didn't work
- The parallelism measurement: the load average of 19 on 8 cores (other reviewers' builds and tests) made a single shard take 30 s alone versus 16.5 s of the same tests in the earlier serial run, so the 60.5 s for four concurrent shards says nothing reliable about speed-up. I report the suite as serial (a fact) and the speed-up as unmeasured.

### What I learned
- `PollDevice` (`pkg/identity/device.go:113-119`) checks `expires_at` only while the login is undecided; once approved, the plaintext stays collectable until someone polls.
- `POST /auth/pair` is rate limited per address (`pkg/doors/auth/pair.go:21`) because its codes are short; `POST /auth/device`, which writes a row per call without any credential, has no limit.
- The CLI's `slop auth login --local` drives the HTML forms (`/auth/local`, `/device`) and reads refusals from the `problem=` query of the redirect (`cmd/slop/cmds/auth.go:117-200`), so those form endpoints are an API in disguise.

### What was tricky to build
- Keeping secrets out of the transcript while proving a secret is handed out: I wrote the device code to a temp file, passed it by `$(cat ...)`, printed only key names and booleans, and deleted the files afterwards.

### What warrants a second pair of eyes
- Whether `secret_plain` is needed at all: the CLI could receive the secret in the approval response's place (it polls anyway), or the row could hold the secret only until `expires_at` and be swept.
- The X-Forwarded-For choice (leftmost entry, `pkg/doors/web/web.go:73-74`) is only exploitable with a proxy that appends to a client-supplied header; whether the production ingress does that is not visible from the repository.

### What should be done in the future
- Re-measure `t.Parallel` gains on an idle machine before recommending it with a number.

### Code review instructions
- `pkg/identity/device.go:66-124` and `pkg/doors/auth/device.go:30-89` for the device login; `pkg/doors/web/web.go:71-82` for the client address.
- Reproduce: start a `--local` server with a temp `--data`, approve a device login through `/device`, set `expires_at=1` in `system.db`, poll `/auth/device/token`.

### Technical details
- Server logs: `/tmp/claude-1000/doors-poFL/serve5.log`; shard outputs `shard{0..3}.out`; test binary `host.test`.

## Step 3: Writing the review and checking it against the code

I wrote the review in three parts in my temp directory (`draft/review-{a,b,c}.md`), joined them under the existing frontmatter with a short Python script, and then re-read it against the code: every `path:line` in the findings was re-checked with `grep -n`, because my early `cat -n` of several files at once had produced running line numbers that do not match the files. I then related the ten key files to the review with `docmgr doc relate --doc`, and checked that it changed only that file's frontmatter.

The review has 16 findings. I dropped or merged candidates that did not survive checking: the "sign-in mode not validated" point became part of finding 3; a case-sensitive `Origin` comparison in the MCP door and a modulo bias in `ids.UserCode` were too small to report; the pairing-code brute force I first suspected behind the `X-Forwarded-For` issue is not realistic (8 characters from a 28-letter alphabet, valid 10 minutes), so finding 10 is rated low and framed around guest and API rate limits.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Produce the review file in the brief's format and reply with the top findings.
**Inferred user intent:** A review the ticket owner can merge into the intern guide without re-checking every reference.
**Commit (code):** none.

### What I did
- Wrote Part A (doors table, startup sequence, routing diagram, principal resolution, the `slop store ls` trace, MCP, the sign-in flows table, billing and office, configuration, the test harness), Part B (16 findings with a summary table), Part C (seven newcomer needs, three pages that already help) and open questions.
- Re-checked line references: `pkg/host/billing.go` (`setupBilling` is line 12, `s.Env.Billing` line 29), `pkg/commands/commands.go:38-44` (the `service` closure), `pkg/doors/auth/auth.go:48` (the "signs in with its OIDC provider" text), `oidc.go:82-83`, `cmd/slop/cmds/auth.go:186` (`redirectProblem`), `pair.go:48-60`.
- Fixed two internal inconsistencies: Part A first called `host.Open`'s minter call "the single" one, which finding 6 contradicts; and a cross-reference pointed at finding 12 instead of 11.
- `docmgr doc relate --doc <review> --file-note ...` for ten files; `md5sum -c` on the ticket's `index.md` and `changelog.md` before and after (both OK), and a diff of the body before and after (unchanged).

### Why
- Line numbers are what an intern will click; wrong ones would cost more trust than they save time.
- Relating files through `docmgr` keeps the ticket searchable, and checking the shared files' hashes guards the rule that I change nothing but my two files.

### What worked
- All references now resolve; `git status --short` shows only the untracked ticket directory and the user's `.idea/`, as before I started.

### What didn't work
- My first round of line numbers for the doors came from a single `cat -n` over several files (`cat -n pkg/doors/web/web.go pkg/doors/web/favicon.go pkg/doors/api/door.go pkg/doors/api/api.go`), which numbers lines continuously across files; I caught it when `api.go`'s `apiCall` showed as line 212 and re-took every reference with per-file `grep -n`.

### What I learned
- The page's troubleshooting table already documents two of the configuration problems (unknown keys, `--listen` with `--config`) as user-facing traps; fixing the code would remove two rows of documentation.

### What was tricky to build
- Keeping finding 10 honest: the code takes the leftmost forwarded address, but whether that is exploitable depends on the proxy, which the repository does not show. I labelled it "read only" and put the proxy question under open questions.

### What warrants a second pair of eyes
- Finding 1's suggested fix (mint at poll time) changes who the delegate's issuing session is: today the approving session mints it; minting later would need the approver recorded on the row, which `approved_by` already holds. The identity reviewer should confirm that `Mint` can run without the approving request's principal.
- Finding 5's refactor touches every door's construction; it should be planned with the pages and actors reviewers, whose doors are wired in the same `New`.

### What should be done in the future
- Measure `t.Parallel` on an idle machine (finding 14).
- Decide where account pages live, the back office or server-rendered pages (finding 8).

### Code review instructions
- Read the review's summary table, then findings 1 to 4 (verified by running) first.
- Reproduce finding 1 with the steps in Step 2; finding 3 with a `slop.yaml` containing `listne:`; finding 4 with `--config` plus `--listen`; finding 9 with `curl -H 'Host: slop.localhost:<port>' '.../auth/login?problem=hello'`.

### Technical details
- Review file: `reference/06-review-the-other-doors-api-auth-mcp-billing-office-web-actor-modules-the-host-and-server-configuration.md` (16 findings: wrong 6, complexity 2, refactor 2, confusing 3, remove 1, legacy 1, docs 1).
- All servers I started ran under `timeout` and have exited; nothing listens on ports 18411 to 18437.
