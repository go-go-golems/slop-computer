---
Title: 'Slop Desktop: analysis, design and implementation guide'
Ticket: SLOP-014
Status: active
Topics:
    - desktop
    - architecture
    - auth
    - cli
    - deployment
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: cmd/slop/cmds/serve.go
      Note: slop serve flags, runServer, pidfile; what the supervisor starts
    - Path: pkg/config/config.go
      Note: Config, Defaults (*.localhost hosts with the port), HostKind, Key
    - Path: pkg/doors/auth/auth.go
      Note: local sign-in and signIn; where the desktop sign-in endpoints go
    - Path: pkg/doors/auth/device.go
      Note: device login, which the desktop CLI login reuses
    - Path: cmd/slop/cmds/auth.go
      Note: slop auth login, approveLocally, saveLogin; new slop auth desktop
    - Path: pkg/client/client.go
      Note: CLI HTTP client; needs a loopback dialer for *.localhost
    - Path: pkg/doors/pages/views.go
      Note: sandbox origin labels (HMAC) and sandboxURL; why the port is fixed
ExternalSources: []
Summary: "How to package slop as a desktop app (Electron shell supervising the slop binary): the parts of slop it drives, evidence from probes, the design, the server-side changes, and a phased implementation and test plan."
LastUpdated: 2026-12-10T15:34:53.42415-05:00
WhatFor: "Onboarding an engineer to build Slop Desktop, and reviewing the design decisions behind it."
WhenToUse: "Before writing code for SLOP-014; when changing slop serve, sign-in or the CLI's server resolution in ways the desktop app depends on."
---

# Slop Desktop: analysis, design and implementation guide

## 1. What this document is for

Slop Desktop is a desktop application that lets a person install
slop on their own computer, start it with one click, use it in a window,
and manage it (logs, settings, backups, updates) without a terminal. This
guide explains the parts of slop the desktop app has to drive, presents
evidence about the platform constraints that shape the design, describes
the design itself, and lays out an implementation plan with tests.

It is written for an engineer who is new to slop. Sections 2 and 3 teach
the system as it is today. Section 4 lists the problems a desktop app has
to solve, each with evidence. Sections 5 to 8 describe the design.
Sections 9 and 10 give the plan and the tests. Section 11 lists the open
questions, and section 12 collects file and API references.

Throughout, **current** means what the code at commit `1eafe2ff` did
before this work, **proposed** means a change this document asked for,
and **observed** means a result from an experiment recorded in the
ticket diary.

**Status (2026-12-11):** every proposal in this guide is implemented on
branch `task/SLOP-014-desktop-app` (commits `b574c57d` to `9ec2d5e5`).
The text below describes the design as built; section 13 summarizes
where the build refined the first version of this guide and what is not
done. For users, `slop help desktop-app` describes the result; for
developers, `desktop/README.md`.

### The decision in one paragraph

Slop Desktop is an Electron application. Its main process starts the
existing `slop` binary as a child process (`slop serve`), waits until the
server reports ready, and opens a window on the server's main host. A tray
menu shows the server's state and offers start, stop, restart, logs,
backups and settings. Three small changes in the Go code make this work:
the CLI learns to dial `*.localhost` names on the loopback address, the
server gets a desktop sign-in that only the app that started it can use,
and a new `slop auth desktop` command stores a CLI login for the local
server. Electron is chosen over Tauri and Wails because the macOS system
web view cannot reach slop's `*.localhost` host names, while Chromium can
(section 4.1).

## 2. What slop is

slop is a server that hosts apps. Its basic unit is a **store**: a durable
container with JSON documents, files, SQL tables and a log of commits,
held in its own SQLite database. An **app** is a store whose file tree
contains an `app.json`; other stores *run* that app. An app consists of
pages (HTML and JavaScript that run in the browser) and, optionally, an
**actor** (`actor.js`) that runs on the server for that store. A person
uses an app by opening a URL that a **mount** maps to a store.

For example, a Pinboard board is a store whose app is the store
`pinboard`. The mount `/boards` on the live host points at the store
`pinboard-home`, so opening `http://apps.localhost:18300/boards` shows
that board's pages, and those pages talk to the board's actor.

Everything the server does is a **verb** (`store.new`, `mount.set`,
`docs.get`, ...). The same table of verbs serves the HTTP API at
`/api/v1/<verb>`, the back office web UI, and the `slop` command line.
`slop store new` is the verb `store.new` called over HTTP. The command
`slop help slop-overview` defines the rest of the vocabulary; this guide
introduces only what the desktop app needs.

### 2.1 One binary, two roles

`slop` is a single Go binary that is both the server (`slop serve`) and
the CLI (every other subcommand). The back office UI and the page runtime
are built from `web/` and committed, then embedded with `go:embed`, so
building the binary needs Go and a C compiler but no Node.js. SQLite is
linked through `mattn/go-sqlite3`, which requires cgo; every build passes
`-tags sqlite_fts5` (see `AGENTS.md` and the `Makefile` target `build`).

```
GOWORK=off CGO_ENABLED=1 \
  go build -tags sqlite_fts5 -o slop ./cmd/slop
```

The binary also runs itself as a helper: the eval verb executes
JavaScript programs in worker processes, which are the same executable
started with the argument `eval-worker`
(`pkg/jseval/pool.go:35`, `SelfCommand`). A desktop package must keep the
binary executable at its installed path for this to work.

### 2.2 All state in one data directory

The server keeps all state under its data directory (`--data`, default
`./data`):

| Path        | Holds                                     |
|-------------|-------------------------------------------|
| `system.db` | people, sessions, delegates, grants, mounts, policy, LLM usage |
| `stores/<id>/` | one SQLite database per store          |
| `blobs/`    | file contents, content-addressed          |
| `agent/`    | agent sessions                            |
| `secret.key`| the HMAC key, generated on first start    |

The databases run in WAL mode, so a consistent backup copies the
directory while the server is stopped (`slop help server-configuration`,
"The data directory, backups and upgrades"). `system.db` migrates
forward when a new binary starts, and the documented way back from a bad
upgrade is to restore a backup and run the old binary. The desktop app
inherits both facts: backups need the server stopped, and an upgrade
needs a backup first.

## 3. How a local slop server works today

This section follows one local session from start to finish: starting the
server, opening it in a browser, signing in, opening an app, and using the
CLI. Each step names the code that does it.

### 3.1 Starting: `slop serve`

`make run-local` runs `slop serve --local`. The command is defined in
`cmd/slop/cmds/serve.go`. It loads the configuration (`config.Load`),
applies flags on top, fills in defaults (`Config.Defaults`), and calls
`runServer`, which:

1. listens for SIGINT and SIGTERM (`signal.NotifyContext`);
2. creates the data directory and opens `system.db`;
3. builds the server (`host.Open`, `host.Build`);
4. binds the TCP port (`net.Listen`);
5. if `--pidfile` was given, writes its own PID there (only after the
   bind succeeded) and removes the file on exit;
6. prints its hosts on stderr and serves until a signal arrives.

On a signal, `Server.Serve` in `pkg/host/host.go` calls
`http.Server.Shutdown` with a 5-second deadline, then closes the eval
workers. The flags the desktop app will use:

| Flag            | Meaning                                   |
|-----------------|-------------------------------------------|
| `--config FILE` | read `slop.yaml`                          |
| `--data DIR`    | data directory                            |
| `--listen ADDR` | bind address (default `127.0.0.1:18300`)  |
| `--pidfile F`   | server's PID, written after the bind      |
| `--llm pi\|fake`| model backend (default: off)              |
| `--admin-email` | this address becomes admin on sign-in     |

The startup banner looks like this (observed, port 18399):

```
slop serving on 127.0.0.1:18399
  main    http://slop.localhost:18399
  live    [apps.localhost:18399]
  static  [site.localhost:18399]
  sandbox *.sbx.localhost:18399
```

### 3.2 Hosts: one server, four kinds of name

The server decides what a request is for by its `Host` header, not by its
path. `Config.HostKind` (`pkg/config/config.go`) classifies a host as one
of four kinds, and `Server.ServeHTTP` (`pkg/host/host.go:214`) dispatches
on that kind:

| Kind    | Default name             | Serves                     |
|---------|--------------------------|----------------------------|
| main    | `slop.localhost:<port>`  | back office, sign-in, API, CLI login |
| live    | `apps.localhost:<port>`  | mounted apps for visitors  |
| static  | `site.localhost:<port>`  | published files, no sessions |
| sandbox | `*.sbx.localhost:<port>` | each store's pages on its own origin |

Without a configuration file, `Config.Defaults` derives these names from
the port in `--listen`, and the port is part of each name. A request for
a host that matches none of them gets `421 unknown host`, except
`/healthz` and `/readyz`, which answer on any host so that probes need no
`Host` header.

```
            127.0.0.1:18300 (one TCP listener)
                         |
                Server.ServeHTTP
               switch HostKind(r.Host)
     +----------+-----------+-----------+-----------+
     |          |           |           |           |
   main       live        static     sandbox     other
 back office  mounted     published  s<label>.   /healthz,
 /auth/*      apps,       files      sbx...      /readyz,
 /api/v1      shell                  store       else 421
 /device                             pages
```

The name `localhost` and every name ending in `.localhost` are reserved
for the loopback address (RFC 6761). Whether a given program actually
resolves `apps.localhost` to `127.0.0.1` depends on that program; section
4.1 shows the results on macOS.

### 3.3 Sandbox origins and why the port matters

A store's pages do not run on the live host. The live host serves a
**shell** page, and the shell embeds the app's pages in an iframe on a
separate origin, so one app cannot read another app's cookies or
storage. The origin's first label is derived from the server's secret
key (`pkg/doors/pages/views.go:76`):

```go
// label is a store+app's sandbox origin label.
func (s *Door) label(storeID, app string) string {
    m := hmac.New(sha256.New, s.rt.key)
    m.Write([]byte(storeID + "\x00" + app))
    return "s" + hex.EncodeToString(m.Sum(nil))[:20]
}
```

`sandboxURL` then builds `http://<label>.sbx.localhost:18300/v/<n>/`.
The browser keys `localStorage`, IndexedDB and cookies by origin, and the
origin includes the scheme, the host name and the port. Therefore three
things must stay constant for a page to keep its browser storage: the
secret key (`<data>/secret.key`), the sandbox host name, and the port.
The desktop app controls the last two, so it must never change the port
on its own (section 6.3).

### 3.4 Signing in

slop has two sign-in methods, chosen in `pkg/doors/auth/auth.go`:

- **OIDC** (production): `/auth/login` redirects to the identity
  provider, and `/auth/callback` completes the sign-in.
- **Local** (`--local`, development): `/auth/login` shows a form with an
  email and a name; `POST /auth/local` signs that email in with no
  password.

Both end in `Door.signIn`, which finds or creates the person
(`People.SignInUser`; an address listed in `admin_emails` becomes admin),
creates a session in `system.db` (`People.CreateSession`), and sets an
HttpOnly session cookie on the main host with `SameSite=Lax`.

A session cookie on the main host does not sign the person in on the live
host, because cookies are per host. The live host signs people in with a
**handoff** (`pkg/doors/pages/live.go`): the live host redirects to
`/auth/handoff` on the main host with a random state value; the main host
checks the session, stores a one-time code bound to the live host and the
state (`People.CreateHandoff`, valid for two minutes), and redirects back
to `/_site/callback?code=...`; the live host takes the code
(`People.TakeHandoff`), checks the state cookie, and sets its own session
cookie. The desktop design reuses this handoff mechanism for its own
sign-in (section 7.2).

### 3.5 The CLI and its stored login

The CLI authenticates with a **delegate**: a credential that acts as a
person, limited by **scopes** (`read`, `write`, `admin`) and a lifetime.
`slop auth login` obtains one through **device login**
(`pkg/doors/auth/device.go`):

```
 CLI                     server (main host)        browser
  | POST /auth/device       |                         |
  |------------------------>| StartDevice             |
  |<-- deviceCode, userCode |                         |
  | prints URL + userCode   |                         |
  |                         |<-- GET /device?code=... |
  |                         |    (signed-in session)  |
  |                         |<-- POST /device approve |
  |                         |    ApproveDevice: mints |
  |                         |    the login delegate   |
  | POST /auth/device/token |                         |
  |------------------------>| PollDevice              |
  |<-- token, tokenId, user |                         |
  | saveLogin               |                         |
```

`saveLogin` (`cmd/slop/cmds/auth.go`) stores the result in
`credentials.json`, keyed by server URL. Server names and the default
server live in a separate file, `config.yaml`, managed by `slop remote`.
Both are under the OS configuration directory (`os.UserConfigDir`):
on macOS `~/Library/Application Support/slop/`, on Linux
`~/.config/slop/`. `$SLOP_CREDENTIALS` and `$SLOP_CONFIG` override the
paths.

A delegate with the `admin` scope must expire within 1 to 90 days
(`identity.MaxAdminDays`), so a CLI login for an admin has to be renewed.

For scripts and tests, `slop auth login --local <email>` skips the
browser: `approveLocally` posts the local sign-in form, reads the CSRF
value from `/auth/session`, and posts the approval to `/device` itself.

### 3.6 Probes and process lifecycle

- `GET /healthz` returns `ok` when the process is up.
- `GET /readyz` returns `{"ok":true}` when `system.db` answers, else 503.
- `--pidfile` holds the server's own PID (not the PID of `go run` or a
  wrapper) and disappears when the server exits. A second server that
  fails to bind never touches the first server's file.
- SIGTERM stops the server cleanly (observed: the pidfile was removed).

These four facts are everything a supervisor needs. The desktop app does
not have to parse log output to know the server's state.

### 3.7 Model backend

With `llm: pi`, the server calls models through Geppetto using the Pi
agent directory (`~/.pi/agent` by default) for providers, models and
credentials (`slop help llm-backend-pi`). With `llm: fake` it answers
with a deterministic test model, and with no setting every model call
fails. A model call also needs the app's policy and the person's LLM
access (`slop llm set @member on --budget ...`). The desktop settings
expose the backend choice; access for the owner is granted once at first
start (section 7.4).

## 4. What a desktop app has to solve

Running `slop serve` by hand works for developers. A desktop app has to
make the same thing work for someone who never opens a terminal, every
day, across restarts and upgrades. This section lists the problems, each
with its evidence.

### 4.1 Only Chromium resolves slop's host names on macOS

slop's default names all end in `.localhost`. Whether a client can reach
them depends on how that client resolves names. The ticket's probes
(diary, Step 1; scripts `01-electron-localhost-probe.js` and
`02-wkwebview-localhost-probe.swift`) were run on macOS 15.8.3 against a
server on port 18399:

| Client                  | `slop.localhost` | `*.sbx.localhost` |
|-------------------------|------------------|-------------------|
| Electron 33 (Chromium)  | reaches server   | reaches server    |
| WKWebView (Safari's engine) | not found    | not found         |
| Go `net` (pure and cgo) | no such host     | no such host      |
| Python `getaddrinfo`    | not known        | not known         |
| curl                    | reaches server   | reaches server    |

Chromium and curl map `*.localhost` to loopback themselves. WebKit, Go
and Python ask the macOS resolver, which does not. Two consequences
follow:

- Any desktop toolkit that renders with the system web view on macOS
  (Tauri, Wails) cannot show slop without extra name resolution. An
  `/etc/hosts` entry needs administrator rights and cannot express the
  wildcard `*.sbx.localhost`.
- A launcher that opens the person's default browser works in Chrome,
  Edge and Firefox, and is expected to fail in Safari for the same
  reason (Safari itself was not tested; WKWebView was).

### 4.2 The CLI cannot reach a local server on macOS

Because Go asks the macOS resolver, the CLI fails against the main host
(observed):

```
$ slop auth login --local admin@example.com \
    --server http://slop.localhost:18399
error: Post "http://slop.localhost:18399/auth/device":
  dial tcp: lookup slop.localhost: no such host
```

Using the IP address does not help, because the server routes by
`Host` and `127.0.0.1:18399` is not one of its hosts:

```
$ slop auth login --local admin@example.com \
    --server http://127.0.0.1:18399
Error: http_421: unknown host 127.0.0.1:18399
```

This is a bug on its own, independent of the desktop app. The desktop app
promises a working `slop` command against the local server, so it must be
fixed first (section 7.1).

### 4.3 Local sign-in has no password

`POST /auth/local` signs in any email with no secret. Anyone who can reach
the port and knows an admin's email gets an admin session; a `curl` with
only a `Host` header got `303` and a session cookie (observed). The
configuration documentation already says "never on a reachable server".
On a desktop the port is reachable from every process on the machine, and
the server would run every day rather than during a development session.
The desktop app needs a sign-in that only the app that started the server
can complete (section 7.2).

### 4.4 The port is part of every origin

Section 3.3 showed that sandbox origins include the port. If the app
picked a free port at random on each launch, every app would lose its
browser storage on every launch, and every stored CLI login (keyed by
server URL) would point at a dead address. The port must be chosen once
and kept.

### 4.5 Lifecycle, logs, backups, upgrades

A person who never sees a terminal still needs to know whether the server
is running, why it failed to start, and where its log is. Backups must be
taken with the server stopped (section 2.2). An upgrade runs migrations
that cannot be undone except from a backup. The app owns all three.

### 4.6 Packaging a cgo binary

`slop` links SQLite with cgo, so it cannot be cross-compiled by setting
`GOOS`/`GOARCH` alone; it is built natively on each target (the
`Dockerfile` builds on Debian for Linux). On macOS, the binary inside the
app bundle has to be signed and notarized with the bundle, and an arm64
build and an x86_64 build can be joined into one universal binary with
`lipo`.

## 5. Design overview

### 5.1 Components

```
+------------------- Slop Desktop.app ----------------------+
|                                                           |
|  Electron main process (Node.js)                          |
|   +-------------+  +------------+  +-------------------+  |
|   | Supervisor  |  | Tray menu  |  | Settings/first-run|  |
|   | start, stop,|  | state,     |  | window (renderer, |  |
|   | attach,     |  | actions    |  | contextBridge IPC)|  |
|   | probe, logs |  +------------+  +-------------------+  |
|   +------+------+                                         |
|          | spawn, SIGTERM          BrowserWindow ------+  |
|          v                         slop.localhost:PORT |  |
|  Resources/bin/slop serve --config ... --pidfile ...   |  |
|          |                                             |  |
+----------|---------------------------------------------|--+
           | HTTP on 127.0.0.1:PORT  <--------------------+
           v
   <appData>/Slop/slop.yaml, data/, logs/, backups/

   Terminal: `slop` (symlink to the bundled binary)
            -> credentials.json + config.yaml remote "desktop"
```

- **Supervisor** (main process): owns the server process. It starts it,
  probes it, restarts it on request, stops it on quit, and writes its
  output to a log file.
- **Window**: a `BrowserWindow` that loads the main host. All of slop's
  UI is slop's own (back office, shell, apps); the desktop app adds no
  UI for slop's content.
- **Tray menu**: the server's state and the actions a person needs.
- **Settings and first-run window**: a small local HTML page, rendered
  in its own `BrowserWindow`, talking to the main process over a narrow
  IPC API.
- **CLI integration**: a symlink to the bundled `slop`, plus a CLI login
  and a named remote for the local server.

### 5.2 Decision records

**D1. Electron, not a system web view.**
- *Context:* the window must load `*.localhost` names, including the
  wildcard sandbox names inside iframes.
- *Alternatives:* Tauri or Wails (system web view: WKWebView on macOS,
  WebView2 on Windows, WebKitGTK on Linux; about 10 to 20 MB); a tray-only
  app that opens the default browser (smallest); Electron (bundles
  Chromium; about 100 MB or more).
- *Decision:* Electron.
- *Rationale:* WKWebView cannot resolve the names (section 4.1). Making
  it work would need either a privileged resolver configuration or a
  change to slop's host scheme, which would touch sign-in, cookies and
  sandbox origins. Electron renders with the same engine everywhere, and
  the probe showed it reaching all host kinds with working cookies.
- *Consequences:* a large download; Chromium security updates arrive
  only with app updates, so the app must update regularly.
- *Status:* proposed; revisit if a later macOS resolves `*.localhost`.

**D2. The server runs as a child process, not inside the app.**
- *Context:* the shell could link slop as a library (possible only with a
  Go-based shell) or run the binary.
- *Decision:* run the bundled `slop` binary as a child process.
- *Rationale:* Electron cannot host Go code in-process anyway; the binary
  already has everything a supervisor needs (section 3.6); the same
  binary serves as the CLI; a server crash does not take down the window.

**D3. A fixed port, chosen once.** See section 6.3.

**D4. Desktop sign-in through a launch secret.** See section 7.2.

**D5. The desktop app attaches to a server it did not start.** If a
server already answers on the configured port (for example a developer
ran `slop serve` in a terminal with the same data directory), the
supervisor shows it as "external" and does not start a second one. It
never stops a server it did not start. In this state the app holds no
launch secret, so it cannot sign the window in (section 7.2); the window
opens the main host and the person signs in by whatever method that
server offers. A developer who wants to run the desktop data directory
from a terminal passes the desktop `slop.yaml` and sets
`SLOP_DESKTOP_SECRET` to a value of their own.

## 6. The supervisor

### 6.1 Files on disk

The app keeps its own files under Electron's `app.getPath('userData')`
(macOS: `~/Library/Application Support/Slop Desktop/`):

```
Slop Desktop/
  desktop.json     app settings (port, owner, llm, ...)
  slop.yaml        generated server configuration
  data/            the server's data directory
  logs/slop.log    server stdout+stderr, rotated
  backups/         <timestamp>/ copies of data/
  slop.pid         the server's --pidfile
```

`desktop.json` is the source of truth for settings; `slop.yaml` is
generated from it on every start. An example:

```json
{
  "version": 1,
  "port": 18300,
  "owner": { "email": "me@desktop.local",
             "name": "Me" },
  "llm": "pi",
  "piAgentDir": "",
  "openAtLogin": false
}
```

The generated `slop.yaml` writes every host explicitly, so that the names
never depend on defaults:

```yaml
# Generated by Slop Desktop on every start
listen: "127.0.0.1:18300"
data: "/Users/me/…/Slop Desktop/data"   # the full path
scheme: http
hosts:
  main: "slop.localhost:18300"
  live: ["apps.localhost:18300"]
  static: ["site.localhost:18300"]
  sandbox: "sbx.localhost:18300"
desktop:
  owner_email: "me@desktop.local"
  owner_name: "Me"
llm: pi
```

Strings are written as JSON strings, which YAML reads as double-quoted
scalars, so a path with spaces or quotes needs no further escaping
(`slopYaml` in `desktop/src/main/settings.ts`). The `desktop:` block is
described in section 7.2; the server adds the owner to `admin_emails`
itself. `listen` binds only the loopback address; sharing on a local
network is out of scope.

### 6.2 State machine

```
              start()                 /readyz ok
  STOPPED ------------> STARTING ------------------> RUNNING
     ^                     |  child exits or            |
     |                     |  timeout (30 s)       child exits
     |                     v                            v
     +---- start() ---- FAILED <------------------------+
     |                                                  |
     +------- child exits after SIGTERM <-- STOPPING <--+
                                             stop()

  On launch: if /healthz answers on the port and we have
  no child -> EXTERNAL (show state; no stop/restart).
```

One case comes before that check. If the app's own pidfile names a live
process and `/healthz` answers on the app's port, an earlier run of the
app started that server and crashed, leaving it behind. Its launch
secret died with the old app, so the window could never be signed in.
The supervisor stops it (SIGTERM, then SIGKILL after 10 seconds) and
starts a fresh one. Any other server on the port is `EXTERNAL` and is
never touched.

Each transition updates the tray icon and menu. `FAILED` keeps the last
50 lines of the log for the tray's "Show log" item and the first-run
window.

### 6.3 Port policy

On first run the app takes the first free port from 18300 to 18310
(any occupied port is skipped, including a developer's own slop server,
so a first run never attaches to someone else's data) and saves it in
`desktop.json`. After that it never changes
the port by itself. If the saved port is taken on a later launch, the
supervisor reports `FAILED` with the message "port 18300 is in use by
another program" and offers "Change port..." in settings, which warns
that apps will lose their browser storage.

### 6.4 Start, probe and stop (pseudocode)

The code below is TypeScript in the Electron main process. It is a
sketch: error handling and logging are shortened.

```ts
// desktop/src/main/supervisor.ts (sketch)
async function start(s: Settings): Promise<void> {
  const base = `http://127.0.0.1:${s.port}`;
  if (await ok(`${base}/healthz`)) {
    return setState('external');
  }
  writeSlopYaml(s);                    // section 6.1
  const secret = randomBytes(32)
    .toString('hex');                  // section 7.2
  child = spawn(slopPath(), [
    'serve',
    '--config', paths.yaml,
    '--pidfile', paths.pid,
  ], {
    env: { ...process.env,
           SLOP_DESKTOP_SECRET: secret },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipeToLog(child.stdout, child.stderr);
  child.on('exit', onExit);
  setState('starting');
  await waitFor(`${base}/readyz`, 30_000);
  launchSecret = secret;
  setState('running');
}
```

The probes go to `127.0.0.1`, not to `slop.localhost`, because Node's
resolver has the same problem as Go's: `dns.lookup('slop.localhost')`
fails with `ENOTFOUND` on macOS (observed). `/healthz` and `/readyz`
answer on any host (section 3.2), so the IP is enough for them.

Requests that must reach a named host (the sign-in calls in section 7.2)
also go to `127.0.0.1`, with an explicit `Host: slop.localhost:<port>`
header, through Node's `http.request` (`desktop/src/main/net.ts`). This
depends on no resolver at all and runs in plain Node tests. Node's
global `fetch` cannot do it, because the Fetch standard does not let a
caller set `Host`. (A first version of this guide proposed Electron's
`net.fetch`; it was never needed.)

The secret travels in an environment variable, not an argument, because
other local users can read a process's arguments with `ps`.

```ts
async function stop(): Promise<void> {
  if (!child) return; // never stop 'external'
  setState('stopping');
  child.kill('SIGTERM');
  const exited = await waitExit(child, 10_000);
  if (!exited) child.kill('SIGKILL');
}

app.on('before-quit', async (e) => {
  if (child) { e.preventDefault(); await stop(); app.exit(); }
});
```

The server's own shutdown deadline is 5 seconds (`Server.Serve`), so 10
seconds before `SIGKILL` leaves room. On Windows, `child.kill('SIGTERM')`
terminates the process without a signal the Go program can catch; the
Windows build therefore needs a different stop path (open question,
section 11).

### 6.5 Logs

The child's stdout and stderr go to `logs/slop.log`, rotated at 10 MB
with three old files kept. The tray's "Show log" opens a read-only log
window that tails the file. The supervisor also keeps the last 50 lines
in memory to show next to a `FAILED` state.

### 6.6 Backups

"Back up now" stops the server (if the app started it), copies `data/`
to `backups/<UTC timestamp>/`, and starts the server again. Blobs never
change once written, so a later version can hard-link unchanged files in
`blobs/` from the previous backup. The app keeps the five newest backups.
The copy must include `secret.key`, without which sandbox origins and app
secrets change (section 3.3).

## 7. Changes in the Go code

### 7.1 The CLI dials `*.localhost` on loopback

*Current:* `pkg/client` uses Go's default HTTP transport, which resolves
names through the OS, and on macOS `slop.localhost` does not resolve
(section 4.2).

*Proposed:* the client's transport dials any host name equal to
`localhost` or ending in `.localhost` on the loopback address and leaves
other names alone. The `Host` header stays `slop.localhost:18300`, so the
server's routing is unchanged.

```go
// pkg/client/dial.go (sketch)
func loopbackDialer() func(ctx context.Context,
    network, addr string) (net.Conn, error) {
    d := &net.Dialer{Timeout: 30 * time.Second}
    return func(ctx context.Context,
        network, addr string) (net.Conn, error) {
        host, port, err := net.SplitHostPort(addr)
        if err == nil && isLocalhost(host) {
            addr = net.JoinHostPort("127.0.0.1", port)
        }
        return d.DialContext(ctx, network, addr)
    }
}

func isLocalhost(h string) bool {
    h = strings.ToLower(strings.TrimSuffix(h, "."))
    return h == "localhost" ||
        strings.HasSuffix(h, ".localhost")
}
```

Every HTTP client the CLI creates must use it, including the one in
`approveLocally` (`cmd/slop/cmds/auth.go`), which builds its own
`http.Client`. A search for `http.Client{` and `http.DefaultClient`
under `cmd/` and `pkg/client` finds them. This fix is useful on its own
and ships first.

### 7.2 Desktop sign-in

*Goal:* the window opens already signed in as the owner, and nobody else
on the machine can sign in without the launch secret.

*Proposed configuration:*

```yaml
desktop:
  owner_email: me@desktop.local
```

```go
// pkg/config/config.go (proposed addition)
type Desktop struct {
    OwnerEmail string `yaml:"owner_email"`
}
// Config gains:  Desktop Desktop `yaml:"desktop"`
```

When `desktop.owner_email` is set, the server reads the launch secret
from `$SLOP_DESKTOP_SECRET` at start and refuses to start if it is
missing or shorter than 32 bytes. It then removes the variable from its
own environment: eval workers are child processes of the server
(`pkg/jseval/pool.go`, `SelfCommand`) and would otherwise inherit it.
The secret is kept in memory only.
Desktop mode and `local: true` are mutually exclusive (the server refuses
to start with both), so the password-less form is never available on a
desktop server.

*Proposed endpoints*, on the main host, in `pkg/doors/auth/desktop.go`:

**`POST /auth/desktop/handoff`** — called by the Electron main process.

```
Request:
  Authorization: Desktop <launch secret>
  Content-Type: application/json
  {"return": "/"}
Response 200:
  {"url": "http://slop.localhost:18300
           /auth/desktop/callback?code=hnd_..."}
Errors:
  401 unauthenticated  wrong or missing secret
  404                  desktop mode is off
```

The handler compares the secret in constant time
(`crypto/subtle.ConstantTimeCompare`), signs in the owner with the same
function the other sign-ins use (`People.SignInUser` with the owner
email, which is also in `admin_emails`), and stores a one-time code with
`People.CreateHandoff`:

```go
// sketch
code, err := s.People.CreateHandoff(ctx, identity.Handoff{
    Person: owner.ID,
    Host:   s.Cfg.Hosts.Main,
    Return: web.SafeReturn(in.Return),
    State:  DesktopState, // "desktop-v1"
})
```

**`GET /auth/desktop/callback?code=...`** — loaded by the window.

The handler takes the code (`People.TakeHandoff(ctx, code, r.Host)`),
checks that its state is `desktop-v1`, creates a session
(`People.CreateSession`), sets the main-host cookie exactly as `signIn`
does, and redirects to the code's return path. The code works once and
expires after two minutes (`identity.HandoffTTL`), and it is useless
without having been issued to the holder of the launch secret.

The live host then signs the owner in through the existing handoff
(section 3.4) with no change.

```
 Electron main          slop (main host)          window
   | POST /auth/desktop/handoff (127.0.0.1 + Host)  |
   | Authorization: Desktop S                       |
   |----------------------->| check S, SignInUser,  |
   |                        | CreateHandoff         |
   |<-- {url: .../callback?code=C}                  |
   | win.loadURL(url) --------------------------->  |
   |                        |<-- GET callback?code=C|
   |                        | TakeHandoff, Create-  |
   |                        | Session, Set-Cookie   |
   |                        |--> 303 Location: / -->|
```

Why a code instead of having Electron set the cookie itself: the server
remains the only component that creates sessions, the session's host and
lifetime follow the same rules as every other sign-in, and the launch
secret never enters the renderer process or a URL.

### 7.3 `slop auth desktop`: the CLI login

The CLI login reuses device login, so the stored login is an ordinary
login delegate (`login` flag set, listed on the People and agents page,
revocable with `slop auth logout`).

**`POST /auth/desktop/approve`** (proposed, main host):

```
Request:
  Authorization: Desktop <launch secret>
  {"userCode": "ABCD-EFGH", "days": 90}
Response 200: {"ok": true}
```

The handler signs in the owner as in 7.2, obtains the owner's session
principal, and calls `People.ApproveDevice(ctx, userCode, principal,
scopes, days, false)` with every scope the owner's role allows
(`identity.ScopesForRole`). This is what `approveLocally` does over HTTP
with the local form, done in-process and gated by the secret.

**`slop auth desktop`** (proposed CLI command in
`cmd/slop/cmds/auth.go`):

```
slop auth desktop --server http://slop.localhost:18300 \
  [--remote desktop] [--days 90]
  reads the secret from $SLOP_DESKTOP_SECRET
```

```go
// sketch of RunE
start := postJSON(c, "/auth/device",
    {name: "Slop Desktop CLI", days: days})
postJSONWithSecret(c, "/auth/desktop/approve",
    {userCode: start.userCode, days: days})
tok := postJSON(c, "/auth/device/token",
    {deviceCode: start.deviceCode})
saveLogin(server, name, tok)        // existing
addRemote(remote, server)           // like slop remote add
```

The Electron supervisor runs this command once the server is `RUNNING`,
on first start and whenever the stored login expires within 14 days. It
passes the secret in the child's environment. It never makes the
`desktop` remote the default if the person already has a default, which
is the rule `saveLogin` already follows. A renewal stores the new login
and leaves the old delegate to expire: revoking it (`delegate.rm`) would
also end every agent minted from it.

### 7.4 First start: LLM access for the owner

On the first `RUNNING` state, the supervisor runs, with the new CLI
login:

```
slop --server desktop llm set me@desktop.local on
```

so that the owner can use model-backed apps (`slop llm set <subject>
<value>` accepts an email, a person id or an audience; omitting
`--budget` means no monthly limit). The call is skipped when
`desktop.json` says the backend is off.

## 8. The Electron app

### 8.1 Repository layout

The app lives in a new top-level directory, next to `web/`:

```
desktop/
  package.json          electron, electron-builder
  electron-builder.yml
  build.mjs             esbuild for main, preload, renderer
  src/main/
    index.ts            app lifecycle, single-instance lock
    supervisor.ts       sections 6.2 to 6.4
    settings.ts         desktop.json, slop.yaml generation
    auth.ts             handoff (7.2), slop auth desktop (7.3)
    tray.ts             menu and icon states
    logs.ts             log file, rotation, tail
    backup.ts           section 6.6
    cli.ts              "Install slop command"
  src/preload/
    settings.ts         contextBridge API (8.3)
  src/renderer/
    settings.html, settings.ts, firstrun.ts
  resources/            icons
```

`Makefile` gains a target:

```
desktop: build
	mkdir -p desktop/resources/bin
	cp slop desktop/resources/bin/slop
	cd desktop && npm ci && node build.mjs \
	  && npx electron-builder
```

### 8.2 The main window

```ts
// desktop/src/main/index.ts (sketch)
const win = new BrowserWindow({
  width: 1280, height: 860,
  webPreferences: {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    // no preload: slop's pages get no desktop API
  },
});
const { url } = await desktopHandoff('/');  // 7.2
await win.loadURL(url);

win.webContents.setWindowOpenHandler(({ url }) => {
  if (isSlopHost(url)) return { action: 'allow' };
  shell.openExternal(url);
  return { action: 'deny' };
});
win.webContents.on('will-navigate', (e, url) => {
  if (!isSlopHost(url)) {
    e.preventDefault(); shell.openExternal(url);
  }
});
```

`isSlopHost` accepts exactly the configured main, live and static hosts
and names ending in `.sbx.localhost:<port>`. The slop window has no
preload script: pages served by slop, including apps written by others,
must not get any access to the desktop app's IPC.

Electron's default session persists cookies on disk, so the owner stays
signed in across launches. The session cookie lasts
`identity.SessionDays` (30 days); when it expires, the window lands on
`/auth/login`, which in desktop mode shows "Open Slop Desktop to sign in";
the supervisor notices the URL and repeats the handoff.

### 8.3 Settings window and IPC

The settings window is the only renderer with a preload script. It
exposes a narrow API:

```ts
// desktop/src/preload/settings.ts (sketch)
contextBridge.exposeInMainWorld('desktop', {
  getSettings: () => ipc.invoke('settings:get'),
  saveSettings: (s) => ipc.invoke('settings:save', s),
  state: () => ipc.invoke('server:state'),
  onState: (f) => ipc.on('server:state', (_e, s) => f(s)),
  restart: () => ipc.invoke('server:restart'),
  backupNow: () => ipc.invoke('backup:now'),
  installCli: () => ipc.invoke('cli:install'),
});
```

`settings:save` validates the input, writes `desktop.json`, and restarts
the server if a server-relevant field changed (port, backend, Pi
directory). The main process checks each IPC sender's URL before
answering.

### 8.4 First run

```
 1. No desktop.json -> show first-run window.
 2. Ask: name, email (identity inside slop only;
    default me@desktop.local), model backend.
 3. Pick the port (6.3); write desktop.json.
 4. start() -> RUNNING.
 5. desktopHandoff('/') -> open main window.
 6. slop auth desktop (7.3); llm set (7.4).
 7. Offer "Install slop command".
```

### 8.5 Tray menu

```
 ● Slop is running (port 18300)
 ----------------------------------
 Open Slop                (main window)
 Open apps                (live host, same window)
 ----------------------------------
 Restart server
 Stop server / Start server
 Show log
 Open data folder
 Back up now
 ----------------------------------
 Settings...
 Install "slop" command...
 Quit Slop Desktop
```

In `EXTERNAL` state, restart, stop and back up are disabled and the
first line says "attached to a server started elsewhere".

### 8.6 The `slop` command

"Install slop command" creates a symlink from `/usr/local/bin/slop` (or
`~/.local/bin/slop` when that directory is on `PATH`) to the bundled
binary, asking for administrator rights only for `/usr/local/bin`. The
symlink means the command upgrades with the app. If a `slop` already
exists on `PATH` and is not the app's symlink, the app says so and does
not replace it.

## 9. Packaging, signing and updates

### 9.1 Building the bundled binary

- macOS: build on macOS for arm64 and for amd64, both with
  `CGO_ENABLED=1`; clang builds the second with
  `CC="clang -arch x86_64"` (`make desktop-bin`). Each package gets the
  binary for its own architecture: one package per architecture, not a
  universal app, which would carry Electron twice.
- Linux and Windows: build on runners of that OS. Cross-compiling cgo
  for these targets is possible with a cross toolchain (for example
  `zig cc`) but is not required for a first release.

`electron-builder` copies `desktop/resources/bin/${arch}/slop` into the
bundle as an extra resource (`Contents/Resources/bin/slop` on macOS) and
preserves its executable bit. The supervisor finds it with
`path.join(process.resourcesPath, 'bin', 'slop')`.

### 9.2 macOS signing and notarization

The binary is signed with the same Developer ID as the app and the
hardened runtime. The eval workers re-execute the same binary
(section 2.1), which the hardened runtime allows because the executable
is unchanged. The whole bundle is notarized. `electron-builder` signs
extra binaries listed under `mac.binaries`.

### 9.3 Updates

Updates use `electron-updater` with signed releases on GitHub. Because
`system.db` migrates forward on start and cannot migrate back
(section 2.2), the update flow is:

```
 update downloaded
   -> ask to restart
   -> stop()                     (6.4)
   -> backup to backups/pre-<version>/   (6.6)
   -> quitAndInstall()
   -> new version starts the new slop binary,
      which migrates system.db
```

Rolling back means installing the old app version and restoring the
`pre-<version>` backup; the settings window offers "Restore backup...".

### 9.4 Build pitfall observed

`npm install electron` ran without its postinstall script (npm asked for
install-script approval), and running the script by hand left an
incomplete `Electron.app` (diary, Step 1). The desktop build must approve
Electron's install script explicitly in CI, or use `electron-builder`'s
own Electron download, and check that
`Electron.app/Contents/Frameworks` exists.

## 10. Implementation plan

Each phase ends in something that can be merged and tested on its own.

**Phase 1 — CLI reaches `*.localhost` (Go).**
- Add the loopback dialer to `pkg/client` (7.1); use it in every CLI
  HTTP client, including `approveLocally`.
- Test: a unit test for `isLocalhost`; an integration test that starts a
  server on a random port and runs `slop auth login --local` against
  `http://slop.localhost:<port>` (this fails on macOS today).

**Phase 2 — Desktop sign-in (Go).**
- `config.Desktop`; start-time checks (secret present and at least 32
  bytes; not combined with `local`).
- `pkg/doors/auth/desktop.go`: `/auth/desktop/handoff`,
  `/auth/desktop/callback`, `/auth/desktop/approve`; register them in
  `Door.Routes`.
- Login page text in desktop mode.
- `slop auth desktop` (7.3).
- Help page `slop help desktop-app` in `pkg/doc/topics/`.
- Tests in `pkg/host` (next to `auth_test.go`): wrong secret is 401;
  the callback works once; the code is refused on another host; desktop
  plus local refuses to start; `slop auth desktop` stores a login whose
  delegate has the `login` flag.

**Phase 3 — Electron spike, then supervisor.**
- `desktop/` skeleton, `make desktop`.
- Supervisor with states, probes, logs, single-instance lock, attach.
- Main window with handoff, navigation rules.
- Tray menu.
- Test: run the app against a fresh data directory; check states with
  Playwright's Electron support (`_electron.launch`).

**Phase 4 — First run, settings, CLI install, backups.**
- First-run window, settings window and IPC; port policy.
- `slop auth desktop` on start and renewal; LLM access.
- Backups and "Restore backup...".

**Phase 5 — Packaging and updates.**
- One package per macOS architecture; signing; notarization; `electron-updater` with
  pre-update backup; CI workflow on macOS runners.
- Linux AppImage and Windows installer as follow-ups (section 11).

## 11. Open questions and risks

- **Windows stop signal.** Node cannot deliver a catchable SIGTERM to a
  Go process on Windows. Options: a stop endpoint gated by the launch
  secret, or a console control event. Blocks the Windows build only.
- **Owner identity.** Should the owner email be a real address? It is
  used only inside slop (shown by apps, matched by `admin_emails`). The
  default `me@desktop.local` avoids sending anything anywhere; a real
  address helps if the person later moves stores to a hosted server.
- **Network sharing.** Binding `0.0.0.0` with real host names and OIDC
  turns the desktop server into a small production server. Out of scope.
- **Chromium updates.** Electron security fixes reach users only through
  app updates; the update cadence must follow Electron's releases.
- **WKWebView behavior may change** in a later macOS; D1 should be
  re-checked with `scripts/02-wkwebview-localhost-probe.swift` when it
  matters (for example, to shrink the download with Tauri).
- **Existing data directories.** A developer may want to point the app
  at an existing `data/`. Supported by changing the data path in
  settings, with the warning that its `secret.key` comes with it.

## 12. References

### Files

- `cmd/slop/cmds/serve.go` — flags, `runServer`, pidfile.
- `pkg/config/config.go` — `Config`, `Defaults`, `HostKind`, `Key`.
- `pkg/host/host.go` — `ServeHTTP` (host dispatch, probes),
  `mainRoutes`, `Serve` (shutdown).
- `pkg/doors/auth/auth.go` — `loginPage`, `localSignIn`, `signIn`,
  `sessionInfo`.
- `pkg/doors/auth/device.go` — device login endpoints.
- `pkg/doors/pages/live.go` — `handoff`, `siteCallback`.
- `pkg/doors/pages/views.go` — `label`, `sandboxURL`.
- `pkg/identity/handoffs.go` — `CreateHandoff`, `TakeHandoff`,
  `HandoffTTL`.
- `pkg/identity/sessions.go` — `CreateSession`.
- `pkg/identity/device.go` — `StartDevice`, `ApproveDevice`,
  `PollDevice`.
- `pkg/identity/delegates.go` — `ScopesForRole`, `MaxAdminDays`.
- `cmd/slop/cmds/auth.go` — `authLoginCmd`, `approveLocally`,
  `saveLogin`.
- `pkg/client/client.go` — `CredentialsPath`, `ServerURL`.
- `pkg/jseval/pool.go` — `SelfCommand` (eval workers).

### Existing HTTP endpoints used

| Endpoint                     | Host | Used by          |
|------------------------------|------|------------------|
| `GET /healthz`               | any  | supervisor       |
| `GET /readyz`                | any  | supervisor       |
| `POST /auth/device`          | main | `slop auth desktop` |
| `POST /auth/device/token`    | main | `slop auth desktop` |
| `GET /auth/handoff`          | main | live sign-in     |

### Proposed endpoints

| Endpoint                       | Auth           |
|--------------------------------|----------------|
| `POST /auth/desktop/handoff`   | launch secret  |
| `GET /auth/desktop/callback`   | one-time code  |
| `POST /auth/desktop/approve`   | launch secret  |

### Help pages

`slop help slop-overview`, `slop help server-configuration`,
`slop help llm-backend-pi`, `slop help cli-reference-guide`.

### Ticket material

- Diary: `reference/01-diary.md`.
- Probes: `scripts/01-electron-localhost-probe.js`,
  `scripts/02-wkwebview-localhost-probe.swift`.

### Starting point for an implementer

```
git checkout task/SLOP-014-desktop-app
go run -tags sqlite_fts5 ./cmd/slop help server-configuration
go test -tags sqlite_fts5 ./pkg/host -run Auth
```

## 13. Implementation status (2026-12-11)

Phases 1 to 5 are implemented on branch `task/SLOP-014-desktop-app`
(commits `b574c57d`, `d1999d2f`, `be610c1c`, `cb786b09`, `9ec2d5e5`).
The help page `slop help desktop-app` describes the result for users.
Where the build differs from the sections above:

- **Main-process requests (6.4, 7.2).** The app does not use
  `net.fetch`. Every request goes to `127.0.0.1` with an explicit `Host`
  header through Node's `http.request` (`desktop/src/main/net.ts`). This
  needs no assumption about Chromium's resolver in the main process and
  runs in plain Node tests.
- **The launch secret leaves the environment (7.2).** `slop serve`
  reads `$SLOP_DESKTOP_SECRET` once and unsets it, because eval workers
  are child processes of the server and would inherit it.
- **First-run port (6.3).** The first free port from 18300 is chosen,
  skipping any occupied port, including a developer's own slop server.
- **Orphans (6.2, D5).** A server whose PID is in the app's own pidfile
  and that answers on the app's port was started by an earlier run that
  crashed. It is stopped and started again, since its launch secret is
  lost. Any other server is "external" and never touched.
- **Open apps (8.5).** The tray opens the live host in the slop window,
  not the default browser, because Safari's engine cannot resolve
  `*.localhost`.
- **CLI renewal (7.3).** A renewal does not revoke the previous login:
  `delegate.rm` would also end the agents minted from it.
- **Packages (9.1).** One package per architecture, each with its own
  `slop`, instead of a universal binary: a universal Electron app would
  carry Electron twice.

Validation: `go test` for the changed packages; 11 Node unit tests (three
against the real binary); `desktop/test/smoke.mjs`, which drives the real
app through first run, sign-in on the main and live hosts, the CLI login,
`slop eval` through the stored login, quit, relaunch and re-sign-in. It
passes for the development build and for the packaged arm64 app.
`golangci-lint --new-from-rev=1eafe2ff` reports 0 issues.

Not done:

- Signing and notarization need a Developer ID; local builds are
  unsigned. Automatic updates install only into a signed app on macOS.
- The x86_64 package is configured (`make desktop`) but was not built
  or run in this session; its `slop` binary was built and runs under
  Rosetta.
- Windows: no clean stop (Node's SIGTERM is a hard kill there).
- The tray menu and the backup/restore dialogs are not covered by the
  automated smoke test; backup and restore logic is unit-tested.

## 14. The review of PR #68 (2026-12-11)

PR #68 (go-go-golems/slop-computer#68) carries SLOP-014 and SLOP-015 together.
Its automated review found nine problems; all nine were checked against
the code and all are real. Three concern Slop Desktop itself and are
decided here; the others are decided in the SLOP-015 guide (section
16.5), which also owns the reconciler that ties several of them together.

| Finding | Where | Decision |
|---|---|---|
| A spawn error (`EACCES`) leaves `stop()` waiting forever | `supervisor.ts` | 14.1 |
| The owner's CLI login is renewed only when the server starts | `index.ts` | 14.2 |
| Installation delegates expire with the CLI login | `installations.ts` | 14.3 |
| A port change leaves mounts on the old host | `installations.ts`, slop core | 14.4 |

### 14.1 A spawn failure is an exit

When the operating system cannot start the binary (not executable,
wrong architecture), Node emits `error` on the child and, for a process
that never started, no `exit`. The supervisor only logged the error, so
the readiness timeout called `stop()`, which waits for an `exit` that
never comes.

The child's lifecycle now has one ending, `ended(code, signal, err)`,
reached by `exit` or by an `error` from a child without a PID. It clears
`child`, resolves whatever waits for the exit, and sets `failed` with
the error's message when the server was starting. `stop()` on a child
that has ended returns at once.

Test: a file that exists but is not executable as the binary; `start()`
resolves `failed` with a message naming the error, and `stop()` returns.

### 14.2 The CLI login is renewed while the server runs

`afterRunning()` renews the login when it expires within 14 days, but it
ran only after a start. A tray app that stays open for months (the
login lasts 90 days) loses it. A daily timer, started with the server
and stopped with it, makes the same check.

### 14.3 Desktop apps get root delegates

SLOP-015's installations minted their delegates with the owner's CLI
login (`slop delegate new …`). A delegate made by a delegate is its
child and never outlives it, so every desktop app depended on the CLI
login: its expiry cut theirs, and `slop auth logout` (or a revoked login)
would have stopped every desktop app on the computer.

Desktop mode gets two routes, authenticated like the others by the
launch secret (`Authorization: Desktop <secret>`):

```
POST /auth/desktop/delegate  {name, store, level, days}
  → {id, secret, expiresAt}     a root delegate of the owner: one store,
                                level at most `level`, effects write,
                                no admin power, cannot delegate
POST /auth/desktop/revoke    {id}
  → {revoked: [...]}            only a delegate of the owner
```

The route acts as the owner through a session that exists for the call
only (`ownerPrincipal`, as the device approval does), so `Mint` sees a
signed-in person and makes a root. The launch secret is already what
signs the Slop window in as the owner; minting a narrower credential
with it gives the holder nothing it did not have.

Slop Desktop's installations use these routes for every delegate they
make, renew or revoke. The CLI login is used only for what needs a
verb as the owner (reading desktop files, mounts, policy).

### 14.4 A port change moves the mounts

slop stores a mount under its exact host (`registry/mounts.go`:
`WHERE host = ?`), and Slop Desktop's hosts carry the port
(`apps.localhost:18470`). Changing the port therefore orphaned every
mount the owner had made, not only those of desktop apps. Three ways out
were considered:

- refuse port changes: the setting exists because a port can be taken;
- match `*.localhost` hosts without their port in slop's router: a
  change to request routing for one deployment shape;
- move the mounts: explicit, logged, undoable mount by mount.

The decision is the third. A new verb moves every mount of one host to
another:

```
mount.rehost {from, to}      platform admin; to is a configured host
  → {moved: [paths], kept: [paths]}
```

It moves the rows in one transaction, keeping aliases and API policy,
and logs each move like `mount.set`. A path already mounted at `to` is
kept there and reported in `kept`. Slop Desktop calls it for the live and
static hosts after the server restarts on a new port, and recreates the
Slop window, whose preload names the live origin it trusts. Sessions and
handoffs are per host and are not moved: the windows sign in again on
their own. The settings window's warning about the port says that
mounts move and browser storage does not.
