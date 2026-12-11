---
Title: Diary
Ticket: SLOP-014
Status: active
Topics:
    - desktop
    - architecture
    - auth
    - cli
    - deployment
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/client/client.go
      Note: CLI client that fails to resolve slop.localhost on macOS
    - Path: repo://ttmp/2026/12/10/SLOP-014--slop-desktop-a-self-contained-app-to-start-and-manage-a-local-slop-server/scripts/01-electron-localhost-probe.js
      Note: Electron probe run in Step 1
    - Path: repo://ttmp/2026/12/10/SLOP-014--slop-desktop-a-self-contained-app-to-start-and-manage-a-local-slop-server/scripts/02-wkwebview-localhost-probe.swift
      Note: WKWebView probe run in Step 1
ExternalSources: []
Summary: 'Chronological record of the SLOP-014 research: reading the server, sign-in and CLI code, the *.localhost probes (Go, Electron, WKWebView), the design guide and its delivery.'
LastUpdated: 2026-12-10T15:34:58.174239-05:00
WhatFor: Reconstructing how the Slop Desktop design was researched and which evidence backs it.
WhenToUse: Before implementing SLOP-014, or when a claim in the design guide needs its evidence.
---

# Diary

## Goal

This diary records the research behind the Slop Desktop design guide
(design-doc/01): what was read, which experiments ran, what they showed,
and how the guide was written, reviewed, delivered and committed.

## Step 1: Map the server, sign-in and CLI; probe *.localhost resolution

I started by reading the parts of slop a desktop shell has to drive: the
`serve` command, the configuration and its host defaults, the sign-in door,
device login, the CLI's credential and remote storage, the host dispatcher
with its probes, sandbox origin labels, the live-host handoff, and eval
workers. Reading `config.Defaults` showed that every default host name is a
`*.localhost` name with the port attached, so the first question for any
desktop toolkit is whether its web view and the CLI can reach those names.

I then ran a scratch server and three probes. The Go resolver on macOS and
the `slop` CLI cannot resolve `slop.localhost`; Electron (Chromium) reaches
the main, live and wildcard sandbox hosts and keeps a session cookie;
WKWebView, the macOS view behind Tauri and Wails, cannot resolve any of the
names. These results decide the toolkit question (Electron) and add a
required CLI fix to the plan.

### Prompt Context

**User prompt (verbatim):** "Create a new docmgr ticket and a design doc for the feature. Create a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet points and pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and upload to remarkable.

then btw commit at appropriate intervals and keep a detailed diary as you work
    (using the diary format from the skill).

When done, Write a detailed project report for the obsidian vault in ~/code/tulip/playback-vault (instead of go-go-parc) as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the playback-vault when done."

Follow-up sent while this step ran (verbatim): "except store the vault report in ~/code/go-go-golems/go-go-parc after all, push to manuel-tulip fork and open a PR"

**Assistant interpretation:** Create ticket SLOP-014 for a desktop app
("Slop Desktop") that starts and manages a local slop server, write an
intern-level design and implementation guide in it, upload it to the
reMarkable, keep this diary, commit as work progresses, then write a
textbook-style deep-dive note for the go-go-parc vault, push it to the
`manuel-tulip` fork and open a PR.

**Inferred user intent:** Decide how to package slop as a desktop app with
enough grounding that an intern can build it, and keep a readable record
of the reasoning in the vault.

**Commit (code):** 8e2a4d12 — "SLOP-014: ticket, probes for *.localhost in
Electron and WKWebView"

### What I did

- Created branch `task/SLOP-014-desktop-app` (the repo was on `main`).
- `docmgr vocab add --category topics --slug desktop`, then
  `docmgr ticket create-ticket --ticket SLOP-014 ...` and two
  `docmgr doc add` calls (design-doc, diary).
- Read, in order: `cmd/slop/cmds/serve.go` (flags, `runServer`, pidfile),
  `pkg/config/config.go` (`Config`, `Defaults`, `HostKind`, `Key`),
  `pkg/doors/auth/auth.go` (`localSignIn`, `signIn`, `sessionInfo`),
  `pkg/doors/auth/device.go` (device login), `cmd/slop/cmds/auth.go`
  (`approveLocally`, `saveLogin`), `pkg/client/client.go`
  (`CredentialsPath`, `ServerURL`), `pkg/host/host.go` (`ServeHTTP`,
  `mainRoutes`, `Serve`), `pkg/doors/pages/views.go` (`label`,
  `sandboxURL`), `pkg/doors/pages/live.go` (`handoff`, `siteCallback`),
  `pkg/jseval/pool.go` (`SelfCommand`), and the help pages
  `slop-overview`, `server-configuration`, `llm-backend-pi`.
- Built a scratch binary and ran
  `slop serve --local --llm fake --data $S/data --listen 127.0.0.1:18399 --admin-email admin@example.com --pidfile $S/slop.pid`
  in the scratchpad.
- Wrote and ran `scripts/01-electron-localhost-probe.js` (Electron 33.2.1)
  and `scripts/02-wkwebview-localhost-probe.swift` (macOS 15.8.3, build
  24H241) against that server.

### Why

- A desktop shell is mostly process supervision around an existing binary,
  so the design depends on exact facts about flags, probes, hosts, cookies
  and the CLI's stored login, not on assumptions.
- The toolkit choice (Electron versus a system web view) turned on one
  testable question, so I tested it instead of arguing it.

### What worked

- Server start printed the four hosts and `/readyz` answered
  `{"ok":true}` on both `127.0.0.1:18399` and `slop.localhost:18399`.
- `curl` resolves `*.localhost` itself (exit 7 "could not connect" for an
  unused port, not a resolution error).
- Electron probe output (abridged):

  ```
  slop.localhost:18399/readyz      ok  {"ok":true}
  apps.localhost:18399/            ok  Not found ... (slop's 404)
  s0123...sbx.localhost:18399/     ok  Not found ... (slop's 404)
  /auth/session after /auth/local  signedIn: true, role: admin
  ```

- Sending SIGTERM to the PID in `--pidfile` stopped the server, and the
  pidfile was removed on exit (the scratch dir afterwards held only
  `data`, `serve.log`, `slop`).

### What didn't work

- The CLI cannot reach the local server by its main host name on macOS:

  ```
  $ slop auth login --local admin@example.com \
      --server http://slop.localhost:18399
  error: Post "http://slop.localhost:18399/auth/device": dial tcp:
    lookup slop.localhost: no such host
  ```

  A Go program calling `net.LookupHost("slop.localhost")` fails the same
  way with both the pure-Go and the cgo resolver
  (`GODEBUG=netdns=cgo`), and so does Python's `socket.getaddrinfo`. So
  the macOS system resolver does not map `*.localhost` to loopback.
- Using the IP instead does not help, because the server routes by Host:

  ```
  $ slop auth login --local admin@example.com \
      --server http://127.0.0.1:18399
  Error: http_421: unknown host 127.0.0.1:18399
  ```

- WKWebView cannot load any of the names:

  ```
  LOAD http://slop.localhost:18399/readyz
    error: A server with the specified hostname could not be found.
  (same for apps.localhost and s0123...sbx.localhost)
  ```

- Tooling: `npm install electron@33.2.1` did not run the postinstall
  (npm's install-scripts approval), and running `install.js` by hand left
  an incomplete `Electron.app` without `Contents/Frameworks` (dyld:
  `Library not loaded: @rpath/Electron Framework.framework`). Extracting the
  cached zip with `ditto -x -k` produced a working bundle. This matters
  for the real build: `electron-builder` and CI must not rely on a
  postinstall that npm may skip.

### What I learned

- On macOS, only Chromium-based clients and curl reach slop's default
  hosts. Every client that uses the system resolver (Go's `net`, WebKit,
  Python) fails. On Linux, systemd-resolved maps `*.localhost` to
  loopback, which is likely why this has not come up in development.
- `POST /auth/local` gives an admin session to anyone who can reach the
  port and knows an admin email (the curl call with only a Host header
  returned 303 and a cookie). In a desktop app that runs every day,
  `--local` is not acceptable as the sign-in method.
- Sandbox origins are `s` + the first 20 hex characters of
  HMAC-SHA256(secret key, store + NUL + app), followed by `.` + the sandbox
  host, which includes the port (`pkg/doors/pages/views.go:76`). A port
  change therefore changes every sandbox origin.
- Eval workers re-execute `os.Executable()` with `eval-worker`
  (`pkg/jseval/pool.go:35`), so the bundled binary must stay executable
  and signed where it lives.
- The main host sends `X-Frame-Options: DENY` and
  `frame-ancestors 'none'` (`pkg/host/host.go:214`), so the desktop window
  must load the main host at the top level, not in an iframe.

### What was tricky to build

- Separating "the CLI is broken on macOS" from "my probe is wrong" needed
  three independent resolvers (Go pure, Go cgo, Python) plus curl as a
  control. curl succeeding while Go failed is what showed that curl has
  its own `.localhost` rule rather than the OS providing one.

### What warrants a second pair of eyes

- Whether anyone already uses the CLI against a local server on macOS
  through some workaround (an `/etc/hosts` entry, `SLOP_SERVER` pointing
  elsewhere); the fix proposed in the guide changes the CLI's dialing.
- The WKWebView result was taken on macOS 15.8.3. A later macOS could
  change it; the decision record says so.

### What should be done in the future

- Fix `pkg/client` to dial `*.localhost` names on loopback (design guide,
  phase 1). This is useful even without the desktop app.

### Code review instructions

- Re-run the probes: start a server as above, then
  `electron scripts/01-electron-localhost-probe.js 18399` and
  `swift scripts/02-wkwebview-localhost-probe.swift 18399`.

### Technical details

- Scratch locations (not committed):
  `/private/tmp/claude-502/s/959006575208/scratchpad/probe` (binary, data,
  log) and `.../scratchpad/electron-probe` (Electron install).
- The Electron zip came from
  `~/Library/Caches/electron/<hash>/electron-v33.2.1-darwin-arm64.zip`.

## Step 2: Write the design guide, review it, deliver it

I wrote the intern-level guide (`design-doc/01-...`) in the order a new
reader needs: what slop is, a walkthrough of a local session (serve,
hosts, sandbox origins, sign-in, CLI login, probes), the problems a
desktop app must solve with the Step 1 evidence, then the design
(supervisor, Go changes, Electron app, packaging) and a five-phase plan
with tests. I then reread the whole draft as a newcomer would, wrote
down review notes, and revised before delivering it to the reMarkable.

The review caught one real design error: the first draft had the
Electron main process POST to `slop.localhost`, but Node resolves names
through the same macOS resolver as Go, so that call would fail. The
fix is Electron's `net.fetch` (Chromium networking) with an IP plus
`Host` header as a fallback, and the phase 3 spike now has to confirm
it.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Produce the design guide in the ticket,
reviewed, and upload it.
**Inferred user intent:** A document an intern can build from.
**Commit (code):** 6f22533e — "SLOP-014: Slop Desktop design guide,
index, tasks, diary step 1"

### What I did

- Wrote the guide (sections 1–12: purpose, slop basics, current local
  flow, problems with evidence, design overview with decision records
  D1–D5, supervisor, Go changes, Electron app, packaging, plan, open
  questions, references).
- Second pass: reread end to end; review notes below; applied the
  revisions with a small Python replace script that asserts each
  pattern occurs exactly once.
- Checked code-block widths:
  `awk '/^```/{c=!c; next} c && length($0)>62' 01-*.md` (two lines
  over 62 characters, both shortened).
- Verified claims I had not yet checked: `slop llm set --help`
  (`slop llm set <subject> <value>`, subject may be an email),
  `identity.SessionDays = 30` (`pkg/identity/sessions.go:26`), and
  Node's resolver:
  `node -e "require('dns').lookup('slop.localhost', ...)"` →
  `ENOTFOUND`.
- Ticket bookkeeping: index overview, nine tasks (three checked),
  changelog entry, diary relations; `docmgr doctor --ticket SLOP-014
  --stale-after 30` → "All checks passed".
- Upload: `remarquee upload bundle <guide> --name "SLOP-014 Slop
  Desktop design guide" --remote-dir /ai/2026/12/10/SLOP-014
  --toc-depth 2 --non-interactive`.

### Why

- The guide teaches the current system before the proposal, because
  every design decision (fixed port, launch secret, Electron) follows
  from a property of the current code.

### What worked

- Upload result: `OK: uploaded SLOP-014 Slop Desktop design guide.pdf
  -> /ai/2026/12/10/SLOP-014` (cloud delivery; device sync not checked).

### What didn't work

- My first revision script aborted on its last replacement:

  ```
  AssertionError:   | POST /auth/desktop/handoff     ...
  ```

  The diagram line has three leading spaces, not two. The script raised
  the error before it wrote the file, so nothing was half-applied
  (`grep -c net.fetch` → 0). I reran it with the corrected pattern.

### What I learned

- Review notes taken before revising:
  1. Error: Electron main → `slop.localhost` cannot resolve under Node
     (fixed in 6.4 and the 7.2 diagram).
  2. Gap: in EXTERNAL state the app has no launch secret, so the
     window cannot be signed in (added to D5).
  3. Correction: `llm set` takes an email; 7.4 used a placeholder id.
  4. Detail: the session lifetime (30 days) was unstated.

### What was tricky to build

- Choosing how the window gets its session. Setting the cookie from
  Electron would work but would make the shell a second place that
  creates sessions; the guide reuses `CreateHandoff`/`TakeHandoff`
  with a new state value so the server stays the only issuer and the
  secret never enters a renderer or a URL.

### What warrants a second pair of eyes

- Section 7.2/7.3 security model: a per-launch secret in the child's
  environment, compared in constant time, `desktop` and `local`
  mutually exclusive. Environment variables are readable by same-user
  processes on some systems; the threat model assumes same-user
  processes are already trusted (they can read `data/` directly).
- `POST /auth/desktop/approve` mints an admin-scoped CLI login; check
  it cannot be reached without the secret.

### What should be done in the future

- Phase 1 (CLI loopback dialer) can ship before the rest.
- The phase 3 spike must confirm `net.fetch` resolves `*.localhost`.

### Code review instructions

- Read `design-doc/01-...` sections 4 and 7 first; check the cited
  lines in `pkg/doors/auth/auth.go`, `pkg/doors/pages/live.go`,
  `pkg/doors/pages/views.go:76`.

### Technical details

- reMarkable destination: `/ai/2026/12/10/SLOP-014/SLOP-014 Slop
  Desktop design guide`.

## Step 3: Vault report, pushed to the fork with a PR

I wrote the deep-dive report for the go-go-parc vault in the textbook
style the existing slop reports use (frontmatter with ticket and repo,
an opening that states the question, a summary callout, numbered
chapters with code, tables and Mermaid diagrams, no analogies). It
explains the design through its main finding (which clients resolve
`*.localhost`) and ends with the rules that generalize. The user
redirected the report from `~/code/tulip/playback-vault` to
`~/code/go-go-golems/go-go-parc`, pushed to the `manuel-tulip` fork with
a PR, so that is what I did.

### Prompt Context

**User prompt (verbatim):** see Step 1, including the follow-up
"except store the vault report in ~/code/go-go-golems/go-go-parc after
all, push to manuel-tulip fork and open a PR".
**Assistant interpretation:** Report in go-go-parc on a branch, pushed
to the `fork` remote (manuel-tulip), PR against go-go-golems/go-go-parc.
**Inferred user intent:** Review the vault note through a PR rather than
a direct push to main.
**Commit (code):** go-go-parc `report/slop-014-desktop` (one commit,
the report only).

### What I did

- Read the frontmatter and chapter layout of
  `Projects/2026/12/01/PROJECT REPORT - slop v3 - Ten Agents Design the
  Same Feature - ...` to match the format.
- Wrote `Projects/2026/12/10/PROJECT REPORT - slop v3 - Slop Desktop -
  Packaging a Host-Routed Server as a Desktop App - What localhost Names
  Resolve To - A Technical Deep Dive.md`.
- `git checkout -b report/slop-014-desktop`, staged only that file,
  committed, `git push -u fork report/slop-014-desktop`.
- `gh pr create --repo go-go-golems/go-go-parc --head
  manuel-tulip:report/slop-014-desktop` →
  https://github.com/go-go-golems/go-go-parc/pull/13

### Why

- The vault's existing slop reports are `type: article` with
  `project-report` tags and the ticket path in frontmatter; following
  that keeps them searchable together.

### What worked

- Push and PR creation succeeded on the first attempt.

### What didn't work

- No failures observed.

### What I learned

- The vault's earlier slop reports record the repo as
  `/home/manuel/code/wesen/slop-computer` (a Linux machine); this one
  records the macOS path where the work happened. That difference fits
  the observation that `*.localhost` problems had not surfaced before:
  Linux's resolver maps those names.

### What was tricky to build

- Keeping the report from repeating the design guide. The guide is
  organized for an implementer (components, endpoints, phases); the
  report is organized around the experiment and its consequences, and
  ends with rules that apply outside slop.

### What warrants a second pair of eyes

- Mermaid blocks with non-ASCII characters (`‹label›`) should render in
  Obsidian; check the two flowcharts in the PR preview.

### What should be done in the future

- Implementation phases 1–5 remain open in `tasks.md`.

### Code review instructions

- Review the PR diff (one new file).

### Technical details

- Vault branch: `report/slop-014-desktop` on
  `https://github.com/manuel-tulip/go-go-parc`.

## Step 4: Phases 1 and 2 — CLI loopback dialer, desktop mode in the server

The user asked to implement the design. I started with the two Go
phases, because the Electron app depends on both: the CLI must reach a
`*.localhost` server, and the server must offer a sign-in only the app
can complete. Phase 1 turned out to fix an existing test that fails on
macOS today; phase 2 added the `desktop:` configuration, three routes,
the `slop auth desktop` command, tests and a help page.

### Prompt Context

**User prompt (verbatim):** "implement, btw commit at appropriate
intervals and keep a detailed diary as you work
    (using the diary format from the skill)."

Mid-step message (verbatim): "you can install golangci-lint if you want"

**Assistant interpretation:** Build the design from design-doc/01,
phase by phase, with commits at phase boundaries and diary entries.
**Inferred user intent:** A working Slop Desktop, not just a design.
**Commit (code):** b574c57d — "client: dial *.localhost names on
loopback (SLOP-014 phase 1)"; d1999d2f — "Desktop mode: launch-secret
sign-in and slop auth desktop (SLOP-014 phase 2)"

### What I did

- Phase 1: `pkg/client/dial.go` with `IsLocalhost`, `DialContext`,
  `Transport`, `HTTPClient`. `ResolveWith` now builds its client with
  `HTTPClient(10 * time.Minute)`; `approveLocally` passes
  `Transport: client.Transport()` to its cookie-jar client. Those are
  the only two `http.Client`s in the CLI (`grep -rn 'http.Client{'`;
  the other hits, `pkg/npmvendor` and `pkg/actor`, are server-side).
- Tests: `pkg/client/dial_test.go` (`TestIsLocalhost`, and a test that
  GETs an `httptest` server through `slop.localhost:<port>` and
  `s0123.sbx.localhost:<port>` and checks the `Host` the server saw).
- Installed golangci-lint at the pinned version
  (`.golangci-lint-version` = v2.12.2; Homebrew only had 2.16.0):
  `go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.12.2`
  into `$(go env GOPATH)/bin` (not on PATH; called by full path).
- Phase 2, Go:
  - `pkg/config/config.go`: `Desktop{OwnerEmail, OwnerName}`,
    `Config.Desktop`, `Config.DesktopSecret` (`yaml:"-"`),
    `DesktopSecretEnv`, `MinDesktopSecret = 32`, `DesktopMode()`,
    `CheckDesktop()`.
  - `cmd/slop/cmds/serve.go`: reads `$SLOP_DESKTOP_SECRET` in desktop
    mode and `os.Unsetenv`s it; `runServer` calls `CheckDesktop` and
    adds the owner to `AdminEmails`.
  - `pkg/doors/auth/desktop.go`: `desktopHandoff`, `desktopCallback`,
    `desktopApprove`, `desktopCaller` (constant-time compare),
    `desktopOwner` (`SignInUser`), `ownerPrincipal` (a temporary
    session authenticated with `People.Authenticate`, deleted after the
    approval). Registered in `Door.Routes`; login page text.
  - `pkg/client/client.go`: `Post` now calls `PostAuth(path, auth, …)`.
  - `cmd/slop/cmds/auth_desktop.go`: `slop auth desktop`.
  - `cmd/slop/cmds/auth_desktop_test.go`: four tests.
  - `pkg/doc/topics/62-desktop-app.md` (slug `desktop-app`) and one row
    in `60-server-configuration.md`.

### Why

- `Unsetenv` after reading: eval workers are `os.Executable()` started
  by the server (`pkg/jseval/pool.go`), so they would otherwise inherit
  the launch secret. The design guide did not mention this; it came up
  while placing the read.
- The approval needs an `access.Principal` for the owner (`Mint`
  refuses anything but a signed-in person). Building one from a real,
  short-lived session through `Authenticate` keeps every invariant
  `Mint` relies on, instead of constructing a principal by hand.
- `slop auth desktop` does not revoke the previous login on renewal:
  `delegate.rm` also ends every agent minted from that login, which a
  silent renewal must not do. The old delegate expires on its own.

### What worked

- Before phase 1, on macOS:

  ```
  --- FAIL: TestAuthLoginLocal (0.06s)
      auth_test.go:91: admin login: Post
      "http://slop.localhost:53339/auth/device": dial tcp: lookup
      slop.localhost: no such host
  ```

  After: `ok .../cmd/slop/cmds 11.194s` for the same test.
- Phase 2 tests: `go test -tags sqlite_fts5 ./cmd/slop/cmds -run
  'TestDesktop|TestAuthDesktop|TestAuthLoginLocal'` → ok (13.6 s).
  `./pkg/config/... ./pkg/client/... ./pkg/doors/... ./pkg/identity/...`
  → all ok. `./pkg/doc` → ok.
- `golangci-lint run --new-from-rev=1eafe2ff ./...` → `0 issues.`

### What didn't work

- Two tests in `cmd/slop/cmds` fail on macOS before and after my
  change, for an unrelated reason:

  ```
  --- FAIL: TestMigrateAliases (0.11s)
      alias_test.go:191: migrated: map[], <nil>
  --- FAIL: TestAliasesAreBoundToTheirServer (7.09s)
      alias_test.go:106: the unknown-command fallback: false,
      unknown command "pb" for "slop"
  ```

  With `git stash` (phase 1 removed), `TestAliasesAreBoundToTheirServer`
  stopped earlier at the DNS error (`alias_test.go:79 ... no such
  host`) and `TestMigrateAliases` failed identically. Both tests put the
  old aliases file under `$XDG_CONFIG_HOME`, which `os.UserConfigDir`
  ignores on macOS (it returns `~/Library/Application Support`). Out of
  scope for SLOP-014; left as is.
- Full `golangci-lint run` on the CLI packages reports 13 issues
  (errcheck 9, nonamedreturns 2, predeclared 1, staticcheck 1), all in
  code that existed before this branch.
- Editing `client.go` with my Python replace script failed:

  ```
  AssertionError: 	req.Header.Set("X-Slop-Via", "cli")
  	if c.Token != "" { ...
  ```

  The snippet occurs twice (`CallStream` builds the same request). The
  script asserts uniqueness and aborts before writing, so nothing was
  half-edited; I redid the change with the Edit tool and a larger
  unique context.
- My first login-page assertion matched a fragment of the template
  across a newline; replaced with "the page has no `name=\"email\"`
  input".

### What I learned

- The handoff table needed no change: `TakeHandoff` already binds a
  code to a host and deletes it on first use, and `State` is a free
  string, so `desktop-v1` separates desktop codes from live-host ones.
- `web.Presented` reads only `Authorization: Bearer`, so the
  `Desktop <secret>` scheme cannot be mistaken for a delegate secret by
  the rest of the main host.

### What was tricky to build

- Ordering in `serve`: the secret must be read in `RunE` (where flags
  and the environment belong) but checked in `runServer`, which the
  tests call directly with a `Config`. The tests set
  `cfg.DesktopSecret` instead of the environment, and the checks still
  run on every path that starts a server.

### What warrants a second pair of eyes

- `desktopApprove` approves with every scope of the owner's role,
  including `admin`, for 90 days. That is the point (the desktop CLI is
  the owner's), but it is a powerful credential minted without a
  browser; its only gate is the launch secret.
- `desktopOwner` calls `SignInUser` on every handoff, which updates
  the owner's name from `desktop.owner_name` each time.

### What should be done in the future

- Fix the two macOS-only alias tests (separate ticket).
- Add golangci-lint's bin directory to PATH or a Make variable.

### Code review instructions

- Start at `pkg/doors/auth/desktop.go`, then `cmd/slop/cmds/serve.go`
  (`RunE` and the top of `runServer`), then `auth_desktop.go`.
- `GOWORK=off go test -tags sqlite_fts5 ./cmd/slop/cmds -run
  'TestDesktop|TestAuthDesktop|TestAuthLoginLocal' -count=1`

### Technical details

- Handoff response: `{"url":
  "http://slop.localhost:<port>/auth/desktop/callback?code=hnd_…"}`.
- `slop auth desktop` stdout: `{"expiresAt":…, "remote":"desktop",
  "scopes":["read","write","admin"], "server":"http://slop.localhost:<port>",
  "tokenId":"dlg_…"}`.

## Step 5: Phases 3 and 4 — the Electron app

I built `desktop/` in two layers. The bottom layer is plain Node
(settings, requests, supervisor, sign-in, logs, backups, CLI install),
tested with `node --test` and, for the supervisor, against the real
`slop` binary. The top layer is the Electron main process, the tray,
the settings and log pages and the updater, tested end to end by a
Playwright script that drives the real app through first run,
sign-in on both hosts, the CLI login, quit, relaunch and re-sign-in.

Two things changed from the design while building. The main process
talks to the server with Node's `http.request` to 127.0.0.1 and an
explicit `Host` header, not Electron's `net.fetch`: it is testable
without Electron, and it does not depend on the unverified assumption
that `net.fetch` resolves `*.localhost`. And the tray's "Open apps"
opens in the slop window instead of the default browser, because Safari
cannot resolve the names.

### Prompt Context

**User prompt (verbatim):** see Step 4 ("implement, …"); then
"continue" after an interruption.
**Assistant interpretation:** Keep implementing the phases.
**Inferred user intent:** A working desktop app.
**Commit (code):** be610c1c — "desktop: supervisor, settings, sign-in
and backup modules with tests (SLOP-014 phase 3)"; cb786b09 —
"desktop: the Electron app: window, tray, settings, first run,
backups, CLI install, updater (SLOP-014 phases 3-4)"

### What I did

- Pinned dependencies to the newest releases published before
  2026-11-26 (`npm view <pkg> time --json`): electron 45.5.0,
  electron-builder 26.18.1, esbuild 0.28.2, typescript 7.0.2,
  playwright-core 1.65.1, electron-updater 6.8.12, @types/node 26.6.10.
- npm 11.19 blocks dependency install scripts unless listed in
  `allowScripts`: `npm install-scripts approve esbuild`,
  `npm install-scripts deny electron-winstaller`. Electron 45 has no
  install script; it downloads its binary on first `require`, so I ran
  `node node_modules/electron/install.js` once (exit 0, complete
  `Electron.app` with `Contents/Frameworks`).
- TypeScript sources run under Node's type stripping (`.ts` import
  extensions, `verbatimModuleSyntax`, `erasableSyntaxOnly`), so unit
  tests need no build; esbuild bundles `dist/main.cjs`,
  `dist/preload.cjs` and `dist/renderer/*.js`.
- Modules: `settings.ts`, `net.ts`, `supervisor.ts`, `auth.ts`,
  `logs.ts`, `backup.ts`, `cli.ts`, `updater.ts`, `index.ts`;
  `preload/settings.ts`; `renderer/{settings,logs}.{html,ts}`, `api.ts`,
  `style.css`, `logs.css`; `scripts/make-icons.py` (PNG icons with only
  the standard library); `test/smoke.mjs`.
- Tests: `node --test "src/**/*.test.ts"` → 11 pass (3 against the
  real binary). `node test/smoke.mjs` → ok. `npx tsc -p tsconfig.json`
  → clean.

### Why

- Supervisor in plain Node: its states, the orphan rule and the
  external rule are what can go wrong in practice, and they can be
  tested against the real binary in about two seconds.
- Orphans: if the app crashes, its child server lives on and the next
  launch sees `/healthz` answering. Treating that as "external" would
  leave the person with a server they cannot stop and a window they
  cannot sign in (the launch secret died with the old app). The rule:
  a PID in *our* pidfile that is alive and answers on *our* port was
  started by us; stop it and start fresh. Any other server is external
  and never touched.
- First-run port: the first free port from 18300 (or
  `$SLOP_DESKTOP_PORT`, for tests). The design said to skip only
  non-slop programs; skipping any occupied port is simpler and avoids
  attaching a first run to a developer's `make run-local` server.

### What worked

- Supervisor test states: `['starting', 'running', 'stopping',
  'stopped']`; the pidfile is gone after stop; an orphan with our
  pidfile is replaced (new PID); a raw TCP listener gives `failed`
  ("in use by another program"); a slop with a foreign pidfile gives
  `external` and survives `stop()`.
- Smoke output:

  ```
  - first run shows the welcome form
  - the slop window opened on http://slop.localhost:18485/
  - signed in as the owner, an admin
  - the live host signed in too (http://apps.localhost:18485/)
  - 2 windows open
  - CLI login dlg_cf0d43096e09cb4c27c0cded stored, remote desktop
    named, LLM access granted
  - quitting stopped the server
  - a second launch opens signed in, keeping the CLI login
  - an ended session is signed in again from /auth/login
  smoke: ok
  ```

- Screenshot of the slop window: the back office, "Smoke Tester ·
  admin", with the activity log showing "signed up as admin", the
  delegate "Slop Desktop CLI on <host>" created via http, and "llm
  Smoke Tester on" via `cli:dlg_…`.

### What didn't work

- The third supervisor test timed out at 120 s. Cause: my blocker was
  `net.createServer()` with no connection handler. Such a server never
  reads its sockets, so it never sees the probe's client close, and
  `blocker.close()` waits forever. I first suspected a socket leak in
  `healthy()`; a reproduction showed `open connections 1` for both
  the default agent and `agent: false`, and `open connections 0` once
  the blocker called `socket.resume()`. Fixed in the test, with a
  comment.
- `tsc` (TS 7): `supervisor.test.ts(34,37): error TS2769 ... 'string |
  undefined' is not assignable to parameter of type 'string'` for
  `assert.equal(..., st.message)`; now `st.message ?? ''`.
- `logs.ts` first used constructor parameter properties, which Node's
  type stripping (and `erasableSyntaxOnly`) reject; rewritten with
  fields.
- The first screenshot of the welcome window looked clipped and offset.
  Measuring showed `innerWidth 1152`, window bounds
  `{x:1152, y:70, width:1152, height:2163}` on a 3456×2234 display:
  a tiling window manager resizes new windows to a third of the
  screen. The page itself is a centered 560 px column; Playwright's
  screenshot was cropped. Not an app bug.
- The re-sign-in check failed twice: `page.evaluate: Execution context
  was destroyed` (the back office noticed the missing cookie and went
  to `/auth/login` itself, starting a second sign-in), then `TypeError:
  Failed to fetch`, persistently. The second was not a race: `/agents`
  sends `Content-Security-Policy: default-src 'none'; …`
  (`pkg/doors/auth/agents.go:281`), so `fetch` is blocked on that page.
  The test now returns to `/` and retries the session check across
  navigations.

### What I learned

- The live host's `/_site/me` answers `{"kind":"user","role":…}` for a
  signed-in person; it is the right assertion for the live sign-in (a
  fresh server has nothing mounted at `/`, so the page itself is
  slop's 404).
- The handoff path needed no special handling in the app beyond
  `did-navigate` to `/auth/login`: the back office goes there itself
  when its session ends.

### What was tricky to build

- Quit ordering. `before-quit` must wait for the server to stop, but
  `app.quit()` from inside the handler re-enters it. A `quitting` flag
  lets the second pass through; the updater sets it too before
  `quitAndInstall()`.

### What warrants a second pair of eyes

- `handle()` in `index.ts` accepts IPC only from `file://` pages under
  `dist/renderer`. The slop window has no preload, so its pages have no
  `ipcRenderer` at all; the check is defence in depth.
- `withServerStopped` restarts the server after a backup or restore;
  a restore swaps the data directory while the server is down, and the
  old data is moved aside, never deleted.

### What should be done in the future

- Phase 5: packaging (`electron-builder.yml`, `make desktop`, universal
  binary), then signing and notarization, which need a Developer ID.
- Windows: `child.kill('SIGTERM')` is a hard kill there.

### Code review instructions

- Start with `desktop/src/main/supervisor.ts`, then `index.ts`
  (`startServer`, `afterRunning`, `createSlopWindow`, `registerIPC`).
- `make build && cd desktop && npm ci && node --test "src/**/*.test.ts"
  && npm run smoke`

### Technical details

- Files in the profile (`~/Library/Application Support/Slop Desktop`):
  `desktop.json`, `slop.yaml`, `data/`, `logs/slop.log`, `backups/`,
  `slop.pid`, `cli-login.json`.
- Test environment variables: `SLOP_DESKTOP_USER_DATA`,
  `SLOP_DESKTOP_PORT`, `SLOP_DESKTOP_NO_UPDATES`, `SLOP_BINARY`,
  `SLOP_CREDENTIALS`, `SLOP_CONFIG`.

## Step 6: Phase 5 — packaging, the package smoke test, final validation

I added electron-builder packaging, Make targets, and a way to run the
same smoke test against the packaged app. The package carries its own
`slop` per architecture; the smoke test against it passed, including an
eval program that makes the server re-execute the bundled binary. The
full Go suite shows only failures unrelated to this branch.

### Prompt Context

**User prompt (verbatim):** see Step 4.
**Assistant interpretation:** Finish the remaining phase and validate.
**Inferred user intent:** An app that can be built and installed.
**Commit (code):** 9ec2d5e5 — "desktop: packaging with
electron-builder, make targets, smoke test of the package (SLOP-014
phase 5)"

### What I did

- Built `slop` for both architectures:
  `GOARCH=amd64 CC="clang -arch x86_64" go build ...` and `GOARCH=arm64`;
  `file` → `Mach-O 64-bit executable x86_64` / `arm64`;
  `arch -x86_64 desktop/resources/bin/x64/slop help desktop-app` runs.
- `desktop/electron-builder.yml`: dmg + zip, `extraResources` from
  `resources/bin/${arch}/slop` to `bin/slop`, `mac.binaries` signs it,
  hardened runtime, `resources/entitlements.mac.plist` (allow-jit,
  network server/client), AppImage for Linux, GitHub publish.
- Makefile: `desktop-bin`, `desktop`, `desktop-test`, `desktop-smoke`.
- `CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir
  --arm64`, then `--mac dmg zip --arm64 --publish never`.
- `test/smoke.mjs`: `SMOKE_APP=<executable>` launches a package;
  a new step runs `slop --server desktop eval -e 'return 6 * 7'`.
- Help page: "The app" section; design guide: section 13.

### Why

- Per-architecture packages: a universal Electron app doubles the
  Electron framework; `${arch}` in `extraResources` gives each package
  the right `slop` with no `lipo` step.
- The eval step: eval workers are the server re-executing
  `os.Executable()`, so it is the one feature that depends on the
  bundled binary's location and permissions.

### What worked

- Package: `release/mac-arm64/Slop Desktop.app` (340 MB),
  `Contents/Resources/bin/slop` executable arm64;
  `Slop Desktop-0.1.0-arm64.dmg` (144,036,868 bytes),
  `…-arm64-mac.zip` (139,601,584 bytes), `latest-mac.yml`;
  `Contents/Resources/app-update.yml` names github
  go-go-golems/slop-computer.
- Package smoke with `SLOP_BINARY=/nonexistent` (proves the bundled
  binary is used; the log shows `starting …/Slop Desktop.app/Contents/
  Resources/bin/slop serve --config …`): all steps ok, including
  `slop --server desktop eval -e 'return 6 * 7' → 42`.
- `make desktop-test` → 11 pass, exit 0. `make desktop-smoke` → ok.
- `golangci-lint run --new-from-rev=1eafe2ff ./...` → `0 issues.`;
  `gofmt -l cmd pkg` → nothing.

### What didn't work

- My first eval step used `eval -e '6 * 7'` and got `null`: an eval
  program returns a value with `return` (`slop help cli-reference-guide`
  examples), so the worker ran but returned nothing. Fixed to
  `return 6 * 7`.
- Full `go test -tags sqlite_fts5 ./... -count=1`:

  ```
  --- FAIL: TestAliasesAreBoundToTheirServer (6.13s)
  --- FAIL: TestMigrateAliases (0.08s)
  FAIL github.com/go-go-golems/slop-computer/cmd/slop/cmds
  --- FAIL: TestPoolClose (0.03s)
  FAIL github.com/go-go-golems/slop-computer/pkg/jseval
  ```

  The alias tests are the macOS-only failures from Step 4.
  `TestPoolClose` passed `-count=5` alone and the whole package passed
  three runs in a row; `git diff --stat 1eafe2ff -- pkg/jseval` is
  empty. It is flaky under the full suite's load, not caused here.
- `codesign -dv` on the package shows `Identifier=Electron`: the ad-hoc
  signature from Electron's zip. No Developer ID here, so nothing is
  signed or notarized.

### What I learned

- electron-builder 26 needs no extra step for `${arch}` in
  `extraResources`; the executable bit survives.
- On macOS, Squirrel.Mac (behind electron-updater) installs updates
  only into signed apps, so the update path cannot be exercised
  locally.

### What was tricky to build

- Proving which binary a package runs. The development fallback
  (`SLOP_BINARY` or the repository's `./slop`) would have hidden a
  broken `extraResources` path, so the package smoke sets
  `SLOP_BINARY=/nonexistent` and checks the log line.

### What warrants a second pair of eyes

- Entitlements: allow-jit is the usual Electron need; the network
  entitlements matter only if the app is ever sandboxed. Review before
  the first signed build.

### What should be done in the future

- Signing and notarization in CI (Developer ID, `notarize: true`).
- Build and smoke the x64 package on an Intel runner.
- Windows stop path; Linux AppImage smoke.
- Fix the macOS-only alias tests; look at `TestPoolClose` flakiness.

### Code review instructions

- `desktop/electron-builder.yml`, the Makefile's desktop targets,
  `desktop/test/smoke.mjs` (`launch`, the eval step).
- `make desktop-test && make desktop-smoke`; for a package:
  `make desktop-bin && cd desktop && node build.mjs &&
  CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --arm64
  && SMOKE_APP="$PWD/release/mac-arm64/Slop Desktop.app/Contents/MacOS/Slop Desktop" SLOP_BINARY=/nonexistent npm run smoke`

### Technical details

- `latest-mac.yml` lists the zip and dmg with sha512 and size; the
  updater downloads the zip.

## Step 7: Bring the documentation up to what was built

After the implementation, an audit found pages that were silent about
Slop Desktop, one that stated a wrong fact about browsers, a
platform-specific path documented as universal, no developer README for
`desktop/`, a design guide whose main text still prescribed the
superseded `net.fetch`, and a vault report that called the app unbuilt.
This step fixed all of them. Pages for SLOP-015 (designed, not built)
were deliberately not written.

While updating the vault report I found that PR #13 carried five
unrelated commits: I had branched from a local `main` with unpushed
work in Step 3. I rebased the two report commits onto `origin/main`
and force-pushed the PR branch.

### Prompt Context

**User prompt (verbatim):** "update the docs."
Preceding question (verbatim): "which documentation needs to be
written or updated?"; mid-step question (verbatim): "what's SLOP-015?"
(answered: the Desktop JS API design ticket, design only).
**Assistant interpretation:** Apply the "update now" list from the
audit; leave SLOP-015's pages for when the code exists.
**Inferred user intent:** Docs that match the shipped behavior.
**Commit (code):** the commit that adds this entry; vault
`cb7131a2` on `report/slop-014-desktop`.

### What I did

- `pkg/doc/topics/90-troubleshooting.md`: three CLI-error rows
  (`lookup slop.localhost: no such host`, `http_421: unknown host
  127.0.0.1:…`, `… has no local sign-in`) and a section "Local servers
  and Slop Desktop" with eight rows, each message copied from the code
  (`CheckDesktop`, `supervisor.ts`, the tray's state line).
- `06-cli-configuration.md`: a subsection on `*.localhost` dialing and
  the `desktop` remote; macOS paths.
- `02-cli-reference-guide.md`: `desktop` in the `slop auth` row;
  `$SLOP_CREDENTIALS` default per platform.
- `tutorials/01-agent-quickstart.md`: on Slop Desktop the stored login
  is the owner's admin login and an agent must not act with it; a
  troubleshooting row; macOS path.
- `01-slop-overview.md`, `62-desktop-app.md`, `41-using-app-verbs.md`,
  `03-access-control.md`: links and macOS paths.
- `doc/local-systemd.md`: the resolver sentence now names which clients
  resolve `*.localhost` (Chromium yes, WebKit no, Firefox untested;
  the CLI does it itself).
- `README.md` (Slop Desktop in "Running it", `desktop/` in the table),
  `AGENT.md` and `AGENTS.md` (project structure, commands).
- New `desktop/README.md`: layout, setup (npm `allowScripts`, the
  Electron download), running with a throwaway profile, tests,
  packaging, every environment variable, the rules to keep.
- SLOP-014 guide: status note at the top; fixed in place the generated
  `slop.yaml`, the orphan rule, the port policy, how the main process
  reaches named hosts, the secret leaving the environment, the
  sign-in diagram, CLI renewal, the tray's "Open apps", per-architecture
  packaging. Uploaded as "SLOP-014 Slop Desktop design guide (as
  built)".
- Vault report: intro, 4.3 and the plan corrected; new chapter 10
  "What was built and what the tests showed"; two rules added to
  "What generalizes"; related files.

### Why

- Every page that told a macOS user `~/.config/slop/` was wrong for
  them: `os.UserConfigDir()` returns `~/Library/Application Support` on
  macOS and ignores `$XDG_CONFIG_HOME` (`pkg/client/client.go:44`,
  `pkg/cliconfig/cliconfig.go:100`).
- The quickstart's rule that agents get their own delegate needed an
  explicit Slop Desktop case, because the CLI there already holds the
  owner's admin login.

### What worked

- `go test -tags sqlite_fts5 ./pkg/doc -count=1` → ok after every
  round; `slop help troubleshooting`, `cli-configuration` and
  `slop-overview` render the new sections.
- Code blocks in the SLOP-014 guide: no line over 62 characters.
- reMarkable: `OK: uploaded SLOP-014 Slop Desktop design guide (as
  built).pdf -> /ai/2026/12/10/SLOP-014`.
- PR #13 after the rebase: two commits, `MERGEABLE`.

### What didn't work

- PR #13 contained seven commits after my push:

  ```
  15399782 docs: publish Playback observability project report
  3a3a7281 docs(garden): add display-frame-driven virtual clock pattern
  f94eb084 docs(playbooks): add the extract-design-patterns …
  3ce01078 docs(projects): deep-dive project report on the surf …
  9e40c7be docs(projects): add CV and algorithm inventory report …
  ca522ba4 Project report: slop v3 SLOP-014, Slop Desktop …
  1c7b3f33 Slop Desktop report: what was built …
  ```

  `git rev-list --left-right --count origin/main...main` → `15 5`: the
  local `main` I branched from in Step 3 held five commits that are on
  neither `origin` nor the fork's `main`. Fix:
  `git rebase --onto origin/main main report/slop-014-desktop`, then
  `git push --force-with-lease=report/slop-014-desktop:1c7b3f33`. The
  five commits are untouched on the local `main` (`9e40c7be`).
- A table cell with `**Open Slop**` printed the asterisks in
  `slop help`'s plain output; replaced with quotes.
- I first wrote a Safari error message I had never observed; replaced
  with a description of the symptom (only WKWebView was tested).

### What I learned

- Branch vault PRs from `origin/main`, not the local `main`, which may
  carry unpushed work.

### What was tricky to build

- Keeping the SLOP-014 guide's teaching structure ("current" and
  "proposed") while making it accurate: the status note redefines the
  words, and each wrong passage was corrected where a reader meets it,
  not only in section 13.

### What warrants a second pair of eyes

- The quickstart's new rule (agents never act with the desktop login)
  is a policy statement; confirm it matches how agents should work on a
  person's own machine.

### What should be done in the future

- When SLOP-015 is built: `capability-desktop` and the pages listed in
  its plan.
- The macOS-only alias tests (Step 4) fail for the same
  `os.UserConfigDir` reason the docs were wrong.

### Code review instructions

- `git diff 93c236f9 -- pkg/doc doc README.md AGENT.md AGENTS.md
  desktop/README.md`
- `go run -tags sqlite_fts5 ./cmd/slop help troubleshooting`

### Technical details

- Vault PR: https://github.com/go-go-golems/go-go-parc/pull/13
  (branch `report/slop-014-desktop`, `2caffbfc`, `cb7131a2`).
