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
