---
Title: slop auth login --local and slop serve --pidfile
Ticket: SLOP3-037
Status: active
Topics:
    - slop
    - cli
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/cmd/slop/cmds/auth.go
      Note: approveLocally, the --local login
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/cmd/slop/cmds/auth_test.go
      Note: TestAuthLoginLocal
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/cmd/slop/cmds/serve.go
      Note: runServer binds, writes --pidfile, serves
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/cmd/slop/cmds/serve_test.go
      Note: TestServePidfile
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/doc/topics/12-building-an-app-playbook.md
      Note: step 8 recipe
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/host/host.go
      Note: Server.Serve on a caller-bound listener
ExternalSources: []
Summary: 'Two tools for testing apps on a local server: slop auth login --local <email> approves its own device login through the local sign-in, and slop serve --pidfile writes the server''s own PID once it listens.'
LastUpdated: 2026-12-01T21:03:49.788959906-05:00
WhatFor: Deciding how the CLI logs in to a --local server without a browser, and how a test stops the server it started.
WhenToUse: Before changing slop auth login, slop serve, or the testing sections of the playbook and building-apps.
---

# `slop auth login --local` and `slop serve --pidfile`

## 1. The problem

Testing a slop app end to end means running `slop serve --local`, logging the CLI in to deploy the app and make an invite, sometimes logging in a second person, and stopping the server afterwards. In the SLOP3-032 and SLOP3-036 experiments (sixteen agent sessions; SLOP3-031 design docs 02 and 03), every session paid for two of those steps:

- **Login.** `slop auth login` is a device login: the CLI prints a code and polls until a person approves it in a browser. On a local server every agent scripted the approval over HTTP (copied from SLOP3-027's `approve-device.sh`) or drove the page with Playwright, and those scripts fail silently: a refusal comes back only as `?problem=` on the browser's redirect, and the CLI polls until its 11-minute deadline. D in SLOP3-032 hit a 420 s script timeout because its copied script asked for `admin` for a second person, a member (new emails become members under the default `signup: open`; only `admin` may approve `admin`); J in SLOP3-036 hit three Playwright timeouts because its script cut the user code at the first digit (`grep -o 'code=[A-Z-]*'`; codes use `BCDFGHJKLMNPQRSTVWXZ23456789`). A server with `signup: approval` adds a third case: a new email is `pending` and may approve nothing. (SLOP3-031 first recorded D's case as "pending"; the diary, step 3, has the correction.)
- **Stopping the server.** Agents stopped servers with `pkill -f <pattern>`, which also matches the shell whose command line contains the pattern and kills it (exit 143): 7 times in SLOP3-036's before arm, 12 after the playbook warned against it. The warning recommended `slop serve … & echo $! > server.pid`, but `$!` is not the server's PID when the server runs under `go run` or a wrapper script: a probe (SLOP3-037 diary, step 1) showed that `kill $!` on `go run` leaves the program running. An agent that followed the advice still had a live server and reached for `pkill`.

The playbook already describes both problems. SLOP3-036 showed that the description does not change the behaviour; a command does.

## 2. Precedents

| Concern | Nearest existing code | What it does |
| --- | --- | --- |
| approving a device login without a browser | `ttmp/2026/11/28/SLOP3-027-…/scripts/16-g5-fixes/approve-device.sh` | `POST /auth/local` (email), `GET /auth/session` (CSRF), `POST /device` (code, CSRF, scopes, days, `decision=approve`) with one cookie jar |
| local sign-in is development-only | `localSignIn`, `pkg/doors/auth/auth.go:61` | answers 404 "local sign-in is off" unless the server runs with `--local` |
| which scopes an approval gets by default | `devicePage`, `pkg/doors/auth/device.go:121` | the scopes the CLI asked for, or all the person's role allows (`ScopesForRole`, `pkg/identity/delegates.go:40`) |
| refusals during approval | `deviceDecide`, `pkg/doors/auth/device.go:143` | redirects to `/device?code=…&problem=<message>` |
| several logins on one machine | `CredentialsPath`, `pkg/client/client.go:41` | `$SLOP_CREDENTIALS` replaces `~/.config/slop/credentials.json`; one login per server in a file |
| server shutdown | `runServer`, `cmd/slop/cmds/serve.go:64` | SIGINT or SIGTERM cancels the context; `ListenAndServe` shuts down gracefully |
| binding the port | `Server.ListenAndServe`, `pkg/host/host.go:286` | `http.Server.ListenAndServe`: bind and serve in one call |

## 3. Design

### 3.1 `slop auth login --local <email>`

The login command gains one flag. With `--local <email>`, it starts the device login exactly as now and then approves its own code through the server's local sign-in, as `approve-device.sh` does, in-process:

```text
POST /auth/device {name, scopes, days}                 → deviceCode, userCode      (unchanged)
POST /auth/local  email=<email> name=<email's local part> return=/   (cookie jar)
       404 → error: "<server> has no local sign-in: it must run with slop serve --local"
GET  /auth/session                                     → {person: {id, role}, csrf}
       role pending → error: "<email> is pending: an admin must run `slop people role <usr_…> member` first, then log in again"
       role disabled → the sign-in already refused it (`this account is disabled`)
POST /device code=<userCode> csrf=<csrf> scope=… days=<days> decision=approve
       scopes: --scopes if given, else all the role allows (as the page pre-checks them)
       303 to …&problem=<message> → error: the message
POST /auth/device/token {deviceCode}                   → the login, saved as now     (unchanged)
```

The sign-in creates the person if the email is new (`SignInUser`, with the server's `--admin-email` list and sign-up rule), exactly as the browser form does.

- **No server change.** Every endpoint exists, and `/auth/local` already lets anyone sign in as any email on a local server; driving it from the CLI adds no capability. The flag is refused by the server itself (404) on a server without `--local`.
- **Every refusal fails at once,** instead of polling for 11 minutes: no local sign-in, a pending person (on a `signup: approval` server, with the `usr_…` id and the `slop people role` command in the message), and the approval page's own problem (for example a member asking for `admin`: `scopes must be chosen from: read, write`). The default scopes are the role's, so the common mistake of asking for `admin` as a member cannot happen unless `--scopes` asks for it. The CLI does not promote the person: that is an admin decision, and app tests need pending people to behave as they do in production.
- **The polling loop is unchanged.** After the approval the first poll returns the token, so the existing code saves it.
- **A second person needs a second credentials file.** `saveLogin` keeps one login per server and makes it the default, so a second `--local` login would replace the admin's. The command prints the credentials file it wrote ("saved in <path>"), and the docs show `SLOP_CREDENTIALS=<file> slop auth login --local bob@example.com …`. A per-person file is the existing mechanism; no new one is added.

Alternatives considered:

| Alternative | Why not |
| --- | --- |
| a script in the repository (`scripts/dev-login.sh`) | still a script to find and copy; does not fix the hang, since the script cannot see the CLI's poll |
| a server endpoint that mints a delegate on a local server | a new authentication path to review and keep in sync with the device flow; the device flow already does it |
| promote local sign-ins to `member` automatically | changes who may do what on a local server, which is what app tests check |
| `slop serve --local --dev-credentials <file>` (an admin credential written at start-up, design doc 01 improvement 5 of SLOP3-031) | covers the admin only; the second person, the failing case, still needs the device flow |

### 3.2 `slop serve --pidfile <file>`

`slop serve` gains one flag. With `--pidfile <file>`, the server writes its own PID (decimal, newline) to the file **after the port is bound**, and removes the file when it exits after a signal or an error. A test then starts and stops a server like this, whatever started it (`go run`, a binary, a wrapper script):

```bash
slop serve --local --test --data "$D" --pidfile "$D/server.pid" > "$D/serve.log" 2>&1 &
until [ -s "$D/server.pid" ]; do sleep 0.2; done      # the port is bound
…
kill "$(cat "$D/server.pid")"                          # SIGTERM: a graceful shutdown; the file goes away
```

- **Written by the server,** because `$!` is the PID of `go run` or of the wrapper (section 1's probe).
- **Written after binding,** for two reasons. The file doubles as the readiness signal agents now get by sleeping a guessed number of seconds; and a second server that fails to bind (`address already in use`) never touches the running server's file. This needs `host.Server` to separate binding from serving: `ListenAndServe(ctx)` becomes `net.Listen` plus a new `Serve(ctx, ln)`, and `runServer` binds, writes the file, then serves.
- **Removed on exit** with a `defer`; a server killed with SIGKILL leaves the file behind, and the next `--pidfile` start overwrites it after binding. No stale-file detection: the bind is the check.
- **No `slop serve stop`.** `kill "$(cat file)"` is one line and needs nothing new.

### 3.3 Documentation

- Playbook step 8: the browser-e2e row uses the two commands; the pitfalls about `approve-device.sh`, the second person and `pkill -f` are replaced by the commands (keeping one sentence on why `$!` is the wrong PID).
- `building-apps` "Testing" and `tutorial-first-app`'s local login: `slop auth login --local admin@example.com --server …`.
- `cli-reference-guide`: the two flags in the auth and serve rows.

## 4. Tests

- `cmd/slop/cmds`: a test that runs a real local server on `127.0.0.1:0` (bound first, then `cfg.Listen` set to the bound address, so the derived `slop.localhost:<port>` hosts are right) and runs the login command with `SLOP_CREDENTIALS` in a temporary directory:
  - the admin email logs in with `read`, `write`, `admin`;
  - a new email fails at once with the `people role` message, without waiting;
  - after `people.role … member`, the same email logs in with `read`, `write`;
  - against a server without `--local`, the login fails with the "no local sign-in" message.
- `cmd/slop/cmds`: `runServer` with `--pidfile` on a free port: the file appears with the process's PID once the port answers, and is gone after the context is cancelled; a second server on the same port fails to bind and leaves the first one's file untouched.
- By hand, once: `go run ./cmd/slop serve --pidfile …`, then `kill "$(cat …)"`, and check that nothing listens on the port.

## 5. Phases

1. `Server.Serve` and `--pidfile`, with its test. Commit.
2. `auth login --local`, with its tests. Commit.
3. The documentation, `go test ./pkg/doc/`. Commit; push to PR #63.

## 6. Later

- An e2e kit: a Playwright helper that signs a person in on the live host and returns the app's frame (SLOP3-031 design doc 01, improvement 6).
- An exported test harness, `pkg/apptest` (improvement 10).
- A rerun of the SLOP3-036 after arm with these tools, counting exit-143 results, login timeouts and first-turn tool calls.
