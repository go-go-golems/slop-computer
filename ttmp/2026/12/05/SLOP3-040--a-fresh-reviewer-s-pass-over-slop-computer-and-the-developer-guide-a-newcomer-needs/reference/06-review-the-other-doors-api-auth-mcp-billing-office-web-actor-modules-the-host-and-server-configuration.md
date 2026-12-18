---
Title: 'Review: the other doors (API, auth, MCP, billing, office, web, actor modules), the host and server configuration'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://cmd/slop/cmds/serve.go
      Note: slop serve flags and the --listen/--config re-load; finding 4
    - Path: repo://pkg/config/config.go
      Note: Server configuration, lenient YAML decoding, defaults; findings 3, 11
    - Path: repo://pkg/doc/topics/60-server-configuration.md
      Note: Configuration help page verified; finding 16
    - Path: repo://pkg/doors/api/api.go
      Note: HTTP API door; finding 7
    - Path: repo://pkg/doors/auth/device.go
      Note: Device login door; findings 1, 2
    - Path: repo://pkg/doors/mcp/mcp.go
      Note: MCP door; finding 7
    - Path: repo://pkg/doors/web/web.go
      Note: Shared door plumbing, ClientIP; findings 10, 12
    - Path: repo://pkg/host/harness_test.go
      Note: End-to-end test harness; findings 13, 14
    - Path: repo://pkg/host/host.go
      Note: Host assembly (Open, New, Build), Host-header routing (ServeHTTP), Serve's background loops; findings 5, 6, 15
    - Path: repo://pkg/identity/device.go
      Note: 'Device login storage: secret_plain, PollDevice expiry; findings 1, 2'
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:06.020979551-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: the other doors (API, auth, MCP, billing, office, web), the host and server configuration

## Scope and method

**Read in full** (revision d16fc496): `pkg/host/host.go`, `pkg/host/billing.go`, `pkg/config/config.go`, `pkg/httpx/httpx.go`, `pkg/httpx/limiter.go`, `cmd/slop/cmds/serve.go`, and every Go file of `pkg/doors/api`, `pkg/doors/auth` (seven files), `pkg/doors/mcp`, `pkg/doors/billing`, `pkg/doors/office`, `pkg/doors/web`; the test harness `pkg/host/harness_test.go`, `main_test.go`, `schema_check_test.go`, and the headers and test names of all 88 `pkg/host/*_test.go` files. **Read in part**, where a request passes through: `pkg/verbs/verb.go` (`Table.Call`, `Check`, `gate`), `pkg/verbs/def.go` (`Verb.Tool`), `pkg/identity/authenticate.go`, `pkg/identity/device.go`, `pkg/identity/flows.go`, `pkg/client/client.go`, `cmd/slop/cmds/root.go`, `cmd/slop/cmds/auth.go`, `pkg/commands/commands.go`, `pkg/commands/stores.go`, `pkg/doors/pages/door.go`. **Verified** `pkg/doc/topics/60-server-configuration.md` claim by claim.

**Ran** (all with `GOWORK=off`, `-tags sqlite_fts5`, an isolated `XDG_CONFIG_HOME`, temp data directories under `/tmp/claude-1000/doors-poFL`):
- `go test -count=1 -json ./pkg/host/`: pass, 66.2 s package time, 229 top-level tests, 6 skipped (no `tsc`/`node`, `SLOP_BENCH` unset).
- `slop serve` on loopback ports 18433 to 18437 to check routing (`curl` with `Host:` headers), the `--config`/`--listen` interaction, misspelled config keys, `?problem=` rendering, and the device login's storage (inspected with Python `sqlite3` in the temp data directory).
- The shared `deadcode` and `golangci-lint` outputs list nothing in these packages except one `nonamedreturns` in a test.

The diary for this pass is `reference/14-diary-doors-reviewer.md`. The file's title mentions actor modules; `pkg/doors/actors` went to the actors reviewer and `pkg/doors/pages` to the pages reviewer, so this review touches them only where the host wires them in.

## How it works

### What a "door" is, in the code

The design document defines a door as "a way in for people and agents: CLI, HTTP or MCP, all generated from one verb table" (`doc/design/slop-v3.md:96`). In the code, `pkg/doors/` is broader: it is every package that serves part of the HTTP surface. Each door is a struct with the dependencies it needs as exported fields and a `Routes(*http.ServeMux)` method (or, for the page door, `ServeLive`/`ServeStatic`/`ServeSandbox` handlers). A door turns a request into an `access.Principal` (who is calling, through which credential, and a `door` label) and then either calls a verb from the shared `verbs.Table` or renders a page. The package comment of `pkg/doors/web` states the one structural rule: "A door imports this package and nothing of another door" (`pkg/doors/web/web.go:5`).

| Package | What it serves | Calls verbs? |
| --- | --- | --- |
| `doors/api` | `GET /api/v1/verbs`, `POST /api/v1/{verb}` (JSON, or SSE for stream verbs) | yes, every call |
| `doors/mcp` | `POST /mcp` (MCP streamable HTTP, JSON-RPC), `GET`/`DELETE /mcp` answer 405 | yes, every tool |
| `doors/auth` | sign-in (`/auth/login`, `/auth/local`, `/auth/callback`, `/auth/logout`, `/auth/session`), CLI credentials (`/auth/device`, `/auth/device/token`, `/device`, `/auth/pair`), the confirmation pages (`/confirm`), the People and agents page (`/agents`) | the `/agents` and `/confirm` pages do |
| `doors/billing` | `/webhooks/stripe`, `/subscribe`, `/billing/checkout`, `/billing/portal` | no (calls `stripe.Service` and the kernel) |
| `doors/office` | the back office: `GET /` (an HTML shell) and `GET /admin/{app.js,styles.css}`; the React app then calls `/api/v1` | no (the browser does, via the API door) |
| `doors/web` | not a door: shared plumbing (session cookie name, `Principal`, client address, SSE writer, safe redirects, secret files, favicon) | no |
| `doors/pages`, `doors/actors` | live, static and sandbox hosts; actor modules (other reviewers) | yes |

### Startup: from `slop serve` to a listening socket

`serveCmd` (`cmd/slop/cmds/serve.go:20`) loads `slop.yaml` with `config.Load` (YAML into `config.Config`, then `Defaults`, then two checks), overlays the flags (`--listen`, `--data`, `--local`, `--test`, `--admin-email`, `--llm`), calls `Defaults` again, and hands over to `runServer` (`serve.go:72`), which:

1. opens `<data>/system.db` (`sysdb.Open`);
2. calls `host.Open` (`pkg/host/host.go:127`): the `access.NewMinters()` call (meant to be the only one; see finding 6) that makes the server's three minters, the kernel (`kernel.New`), the actor manager (`actor.New`) and the eval worker pool; it returns a `commands.Env`;
3. calls `host.Build` (`host.go:74`), which calls `host.New` and then three setup steps that depend on configuration: `auth.Setup` (OIDC relying party, `pkg/doors/auth/oidc.go:27`), `setupBilling` (Stripe gateway, `pkg/host/billing.go:12`) and `setupLLM` (fake or Pi/Geppetto backend, `host.go:89`);
4. binds the listener, writes the `--pidfile`, prints the hosts, and calls `Server.Serve` (`host.go:290`), which warms the eval pool, starts the actor scheduler, the Stripe worker, a one-minute housekeeping ticker (`Pages.Tick`, `auth.Tick`, `Ledger.ExpireHolds`) and a daily guest sweep, and serves until SIGINT/SIGTERM.

`host.New` (`host.go:162-211`) is where everything is wired: it installs the commands into a fresh `verbs.Table` (`commands.Install`, which also sets `Table.Access = K.Access`), builds `web.Sessions`, the auth and billing doors, the page door (`pages.New`), gives the actor manager its policy and secret callbacks and its JavaScript modules (`actorsdoor.Door.Install`), and registers the main host's routes (`mainRoutes`, `host.go:273`).

### Routing: one Host switch, one mux

Every request goes through `Server.ServeHTTP` (`host.go:214`). It classifies the `Host` header with `Config.HostKind` (`pkg/config/config.go:224`): an exact, case-insensitive match against `hosts.main`, then the `hosts.live` list, then `hosts.static`, then a suffix match on `.` + `hosts.sandbox`. The port is part of the name. Only the main host has a `ServeMux`; the other three kinds go straight to a page-door handler that does its own path dispatch.

```text
net/http.Server (ReadHeaderTimeout 10 s)
  └─ host.Server.ServeHTTP                         pkg/host/host.go:214
       Cfg.HostKind(r.Host)                        pkg/config/config.go:224
       ├─ "main"    trustedDefaults + X-Frame-Options: DENY, then s.main (ServeMux):
       │     GET  /healthz, /readyz                host
       │     GET  /auth/handoff                    pages door (sign-in handoff to a live host)
       │     GET  /favicon.ico, /favicon.svg       web.Favicon
       │     /auth/*, /device, /agents, /confirm   auth door
       │     /webhooks/stripe, /subscribe, /billing/*   billing door
       │     GET  /api/v1/verbs, POST /api/v1/{verb}    api door
       │     POST /mcp (GET, DELETE: 405)          mcp door
       │     GET  /{$}, /admin/{file}              office door (back office)
       ├─ "live"    trustedDefaults, then Pages.ServeLive
       ├─ "static"  Pages.ServeStatic
       ├─ "sandbox" Pages.ServeSandbox
       └─ ""        /healthz, /readyz for probes; anything else 421 "unknown host"
```

`trustedDefaults` (`host.go:246`) starts every main- and live-host response with `Content-Security-Policy: frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: same-origin`, and HSTS when `scheme: https`; handlers may replace the CSP (the back office, `/agents` and `/confirm` set stricter ones).

### Who is calling: `web.Sessions.Principal`

On the main host every door asks `web.Sessions.Principal(r)` (`pkg/doors/web/web.go:61`), which builds an `identity.Presented` (the `Host`, an `Authorization: Bearer` secret, the `slop_session` cookie, `__Host-slop_session` under https) and calls `identity.Accounts.Authenticate` (`pkg/identity/authenticate.go:31`). A bearer secret is a delegate chain, and a bad one is an error (never a fall-back to the cookie); a cookie is a session bound to the host, returned with its CSRF value; neither is the anonymous principal. Each door then labels the principal with `Via(door)`: `http`, `office` (a session on the API), `cli` (a delegate whose client sends `X-Slop-Via: cli`), `mcp`, `account` (the `/agents` and `/confirm` pages). The label is never a permission (`pkg/access/principal.go:358`); it shows up in commit logs and as `ctx.visitor.via` / an app verb's `via`.

### One CLI request, end to end: `slop store ls`

```text
CLI process                                      server
-----------                                      ------
root.go:37  commands.Install(verbs.Default, nil)   (the verbs, unbound: names and schemas only)
root.go:302 addVerbCommands -> verbCommand(store.ls)   (cobra "slop store ls", alias "list")
RunE: client.Resolve(--server) -> Client{Server, Token from credentials.json}
client.go:260 Client.Call("store.ls", {})
client.go:214 Post /api/v1/store.ls
   Authorization: Bearer slp_...  X-Slop-Via: cli
                                   ───────────▶  host.Server.ServeHTTP: HostKind = "main"
                                                  ServeMux "POST /api/v1/{verb}" -> api.Door.apiCall (api.go:47)
                                                    apiPrincipal (api.go:31): web.Sessions.Principal
                                                      -> identity.Authenticate: bearer -> delegate chain
                                                      (a session would need X-CSRF-Token = sess.CSRF)
                                                    delegate + X-Slop-Via: cli -> p.Via("cli")
                                                    httpx.Read body (<= 96 MiB) -> verbs.Args
                                                    People.TouchPerson (UPDATE people.last_seen_at)
                                                    verbs.Table.Call (pkg/verbs/verb.go:259)
                                                      Check: verb exists; gate = access.Checker.Allowed
                                                        (effect read, action authz.Account: signed in)
                                                      required args; no store arg -> no per-store Decide
                                                      v.Run(Req{ctx, p}, args): Def decodes StoreLsIn,
                                                        kernel.VisibleStores + Access.Level per store
                                                    httpx.JSON 200 {"result": [...]}
                                   ◀───────────
client decodes {"result"} (UseNumber) -> printOut (cmd/slop/cmds/output.go:15)
```

A verb that names a store (`store` argument, or `StoreArg`) gets one more step in `Table.Call`: `Access.Decide` on that store, whose permit is handed to `Run` (`verb.go:270-287`). A stream verb (`sample.run`) called with `Accept: text/event-stream` takes `apiStream` (`api.go:93`): parts become `part` events and the end is one `result` or `error` event; until the first part the answer is still plain JSON, so refusals keep their HTTP status. A refusal with `extra.retry_after` sets `Retry-After` (`api.go:80`).

### The MCP door reuses the same table

`POST /mcp` (`pkg/doors/mcp/mcp.go:89`) accepts only delegate bearer secrets (a cookie would make the endpoint callable cross-site) and refuses any `Origin` other than the main host. It implements `initialize`, `ping`, `tools/list` and `tools/call`, no batches, no sessions, no server-initiated messages. `tools/list` is the verb table filtered by `Table.Callable(p, v)` (the same gate `Call` uses, without arguments), each verb rendered by `Verb.Tool()` (`pkg/verbs/def.go:377`: `store_ls` for `store.ls`, the typed verb's input and output JSON schemas, `readOnlyHint` for read verbs), plus the apps' own verbs from the `app.tools` verb. `tools/call` finds the verb by tool name and calls `Verbs.Call` exactly as the API door does; an app tool becomes a call of `app.verb`. Errors become `isError` tool results with the verb's `fix` line appended. So MCP and HTTP share authorization and behaviour completely; what they duplicate is the transport code (finding 7).

### Sign-in and credentials: the flows

All of these are current; none is a compatibility path. The legacy is only in vocabulary (finding 11).

| Flow | Endpoints | Who uses it | Mechanism |
| --- | --- | --- | --- |
| Local sign-in (development) | `GET /auth/login` (form), `POST /auth/local` | developers; `slop auth login --local`; the test harness | any email, no password; `SignInUser` then `CreateSession`; cookie `SameSite=Lax`, `identity.SessionDays` |
| OIDC (production, ZITADEL) | `GET /auth/login` -> provider -> `GET /auth/callback` | people | PKCE S256, nonce, state row in `login_flows` (10 min) bound to a `slop_flow` cookie; verified email required; the ID token is kept for RP-initiated logout (`oidc.go:53-108`) |
| Sign-out | `POST /auth/logout` | back office, pages | deletes the session; answers JSON `{next}` when asked, so a page can navigate to the provider's end-session URL |
| Session probe | `GET /auth/session` | back office, CLI `--local` | `{signedIn, person, csrf}` |
| Device login (CLI) | `POST /auth/device`, `GET/POST /device`, `POST /auth/device/token` | `slop auth login` | the CLI gets a secret device code and a short user code; a signed-in person approves scopes and days on `/device`; that mints a root delegate (`CanDelegate`); the CLI polls every 2 s and gets the secret once (`pkg/doors/auth/device.go`) |
| Pairing (agents) | `POST /auth/pair` | `slop auth pair`, agents without the CLI | a person makes a code (`delegate.pair`, `/agents`, or an app's `use('agents')`); the agent exchanges it once for a bearer secret; 10 attempts a minute per address (`pair.go:21`) |
| Confirmations | `GET /confirm`, `GET/POST /confirm/{id}` | people whose delegate (CLI, MCP) triggered an app's governance change | the page shows the change; "Allow" calls `confirm.approve` as the session; the CLI repeats its call |
| Live-host handoff | `GET /auth/handoff` (main host, pages door) | the shell on live hosts | hands a main-host sign-in to a live host's own session |
| Agent auth on calls | `Authorization: Bearer` on `/api/v1`, `/mcp` | CLI, agents | delegate chains; see the access reviewer for limits |

### Billing and office

The billing door (`pkg/doors/billing`) exists with or without Stripe. Without a `stripe.secret_key_file`, `Gateway` returns nil (`gateway.go:14`), `/webhooks/stripe` answers 404 and `/subscribe` only shows complimentary subscriptions. With it, the host builds a `stripe.Service` (`pkg/host/billing.go:24`), whose `OnChange` re-checks a person's open views; the webhook stores verified events for the worker that `Serve` starts (`go s.billing.Run(ctx)`), and checkout/portal are CSRF-checked forms that redirect to Stripe. The office door embeds the built React back office (`web/admin`, `make admin`) and serves an HTML shell at `/` with a JSON boot block (the live and static hosts) and a strict CSP; the app does everything else through `/api/v1` with the session and its CSRF header.

### Configuration

`config.Config` (`pkg/config/config.go:41`) is one struct, decoded from YAML with `yaml.Unmarshal` (lenient: unknown keys are ignored). `Defaults` (`config.go:142`) derives a complete `*.localhost` development setup from `listen`'s port. `Load` refuses `actors.runtime` other than `engine` and checks the `eval` block. Secrets are paths to files (`oidc.client_id_file`, `stripe.secret_key_file`, `secret_key_file`); `Config.Key` generates `<data>/secret.key` on first start when no key file is configured. Field readers: `GuestsPerHour` (page door), `TrustProxy` (`web.ClientIP`), `Local` and `AdminEmails` (auth door), `Stripe.*` (billing door, kernel policy, billing verbs), `LLM`/`Pi` (host), `Eval` (host's pool, eval verb), `Hosts`/`Scheme` (everywhere). `Test` is read only by `serve.go` to default `llm` to `fake`; `Actors.Runtime` is read only by `Load`'s check.

### The host test suite

`pkg/host` has 88 test files and about 230 top-level tests; nearly all are end to end. `newHarness` (`harness_test.go:44`) builds a real server in-process: a `config.Config` with `Local: true`, a temp data directory, `admin@example.com` as admin and small eval workers; `sysdb.Open`, `host.Open`, `host.Build`; then `httptest.NewServer(srv)`. Requests pick their host by setting `req.Host`. The helpers a test uses:

- `h.tokenFor(email, scopes...)`: signs the person in and inserts a root delegate row directly into `delegates` (bypassing `identity.Mint`, so tests can give pending people or members admin-scoped credentials); `h.call`, `h.fail`, `h.push`, `h.commit` call verbs on `/api/v1` with it.
- `h.browser()`: a cookie jar on the main host; `b.signIn(email)` posts `/auth/local`; `b.verb` calls a verb as the session with its CSRF header.
- `h.site(host)`, `signInSite`, `openView`, `rpc`, `events`: a visitor on a live host, a page view and its runtime calls and event stream (the page door's protocol).
- `waitFor(t, what, fn)`: polls every 30 ms up to a deadline.
- `checkOutputs` (`schema_check_test.go`): wraps every verb so its result is validated against its output schema; every end-to-end test is therefore also a schema test.
- `TestMain` (`main_test.go`) makes the test binary double as an eval worker (re-exec with `SLOP_EVAL_WORKER_TEST=1`).

The harness does not call `Server.Serve`: the actor scheduler, the minute ticker and the guest sweep do not run unless a test starts them (`h.a.Start(ctx)`, `h.srv.Pages.ReviewAll`). No test uses `t.Parallel`, so the suite runs serially (finding 14). File names follow tickets and review rounds more than subjects (finding 13).

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | wrong | medium | S | An approved device login that the CLI never collects keeps a live bearer secret in plain text in `system.db`, collectable after the code expired (verified) |
| 2 | wrong | medium | S | `device_codes` rows are never deleted, and `POST /auth/device` writes one per unauthenticated call with no rate limit (verified) |
| 3 | wrong | medium | S | Configuration is decoded leniently and barely validated: misspelled keys vanish, hosts silently default to `*.localhost`, a server can start where nobody can sign in (verified) |
| 4 | wrong | low | S | `slop serve --config f --listen X` listens on X but serves the file's hosts, answering 421 on its own port; `serve.go` re-loads the file to get back what it had (verified) |
| 5 | complexity | medium | M | The host is assembled in an order-dependent sequence with late-bound closures and fields set after construction |
| 6 | remove | low | S | `host.New`'s "no kernel" path is dead, and it makes a second `access.NewMinters()` call contrary to "the one call" |
| 7 | refactor | low | S | The API and MCP doors duplicate the streaming plumbing, the body limit and a per-request `UPDATE people` |
| 8 | refactor | low | M | The auth door is four doors in one; five inline HTML templates repeat the same CSS; four copies of the session-form-CSRF check; `/agents` overlaps the back office |
| 9 | wrong | low | S | `?problem=` puts attacker-chosen text on main-host pages, including the unauthenticated sign-in page (verified); the CLI parses it |
| 10 | wrong | low | S | `web.ClientIP` trusts the leftmost `X-Forwarded-For` entry, which the client controls behind an appending proxy (read only) |
| 11 | legacy | low | S | `actors.runtime`, `test`/`--test`, "slop v2's CLI" key names and other remnants |
| 12 | confusing | low | S | "Door" means two things; `doors/web` is not a door; the `Via` labels do not match the packages |
| 13 | confusing | medium | M | The 88 host test files are named after tickets and review rounds; shared helpers live in feature files; three identical helpers |
| 14 | complexity | medium | M | The host suite is strictly serial (66 s, no `t.Parallel`), relies on fixed sleeps including negative waits, and never runs `Serve` |
| 15 | confusing | low | S | Stale comments: `ListenAndServe` (gone), "the person an id acts as" (gone), a test comment that contradicts itself |
| 16 | docs | low | S | `server-configuration`: the back office is not at `/admin`, `--pidfile` is missing, and the `--listen` trap is documented instead of fixed; no page documents `/mcp` or `/api/v1` |

### 1. An uncollected device login leaves a plaintext bearer secret, collectable forever

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `ApproveDevice` mints the delegate at approval time and stores its secret in the clear: `UPDATE device_codes SET approved_by = ?, delegate_id = ?, secret_plain = ? ...` (`pkg/identity/device.go:84`). `PollDevice` checks expiry only while the login is undecided: `case !delegateID.Valid && exp <= d.NowMs(): return ... ErrNotFound` (`device.go:115`); an approved row is handed out whenever it is polled, and only then is `secret_plain` set to NULL (`device.go:122`). Nothing else clears it (finding 2).
- **Scenario (verified by running):** a person runs `slop auth login`, approves on `/device` with "Expires in days: 0", and the CLI is interrupted before its next 2-second poll. On a local server I approved a login with `days: 0`, confirmed `secret_plain is not null`, set `expires_at = 1` in `system.db`, and `POST /auth/device/token` still returned `token`, `tokenId` and `expiresAt: null`. The secret of a root delegate that can delegate and never expires sits unhashed in `system.db` and in every backup, and anyone holding the device code can collect it at any later time. Every other credential is stored hashed. (The person can see and revoke the delegate on `/agents`, which limits but does not remove the exposure.)
- **Suggestion:** mint at poll time instead: approval records the decision and the limits, and the first poll after approval mints the delegate and returns its secret, so no secret is ever stored. Failing that, refuse approved rows past `expires_at` in `PollDevice` and clear `secret_plain` in the minute tick.

### 2. Device-login rows are never swept, and starting one is unlimited

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `deviceStart` (`pkg/doors/auth/device.go:30`) needs no credential and inserts a row per call (`StartDevice`, `pkg/identity/device.go:35`). `grep -rn -i device_codes pkg cmd internal` (non-test) shows INSERT, SELECT and three UPDATEs, no DELETE; `login_flows`, by contrast, is swept (`pkg/identity/flows.go:23`). `/auth/pair`, the other unauthenticated credential endpoint, is limited to 10 tries a minute per address (`pkg/doors/auth/pair.go:21`); `/auth/device` and `/auth/device/token` have no limit.
- **Scenario (verified by running):** 200 `curl -d '{"name":"x"}' .../auth/device` against a local server left 200 rows in `device_codes`. A script can grow `system.db`, the server's one shared write path, without bound.
- **Suggestion:** rate-limit `POST /auth/device` per address with the existing `httpx.Limiter` (as `/auth/pair` does) and delete rows past `expires_at` in `auth.Tick`, which already runs every minute (`pkg/host/host.go:314`).

### 3. Configuration is decoded leniently and barely validated

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `yaml.Unmarshal(b, c)` (`pkg/config/config.go:122`) ignores unknown keys; the help page acknowledges it ("Unknown keys are ignored without a warning, so check spelling", `pkg/doc/topics/60-server-configuration.md:71`) and adds a troubleshooting row for it (`:327`). `Defaults` fills any missing host with a `*.localhost` name whatever `scheme` says (`config.go:153-164`). Nothing checks that hosts are distinct (`HostKind` silently prefers main, then live, then static, `config.go:224-237`), or that some sign-in exists: with `local: false` and no `oidc.issuer`, `auth.Setup` returns nil (`pkg/doors/auth/oidc.go:29-31`) and the sign-in page tells visitors "This server signs in with its OIDC provider" (`auth.go:48`), although none is configured. `local: true` has no guard either, though the page says "never on a reachable server" (`:124`); with it, anyone can sign in as any address in `admin_emails`.
- **Scenario (verified by running):** a file containing `listne: 127.0.0.1:18411` and `hosts: {mian: x}` started without a word and served the default `slop.localhost:18300` hosts. The same silence applies to security-relevant keys: `trust_proxy_header:` (singular) leaves guest limits keyed on the proxy's address; `singup: approval` leaves sign-up open.
- **Suggestion:** decode with `yaml.NewDecoder(...).KnownFields(true)` (there are no compatibility obligations), and add a `Config.Validate` that refuses a production-looking setup (`scheme: https`) with defaulted `*.localhost` hosts, overlapping hosts, `local: true`, or neither `local` nor an OIDC issuer.

### 4. `--config` with `--listen` serves hosts on a port it is not listening on

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `cmd/slop/cmds/serve.go:32-39`: `cfg.Hosts = config.Hosts{} // re-derive *.localhost hosts for the new port`, then, when a file was given, `c2, _ := config.Load(cfgPath); cfg.Hosts = c2.Hosts`. `Load` already applied `Defaults`, so `c2.Hosts` were derived from the file's `listen`; the reset and re-load restore exactly what `cfg.Hosts` held before. The help page documents the outcome as a trap (`60-server-configuration.md:63-66`, `:320`).
- **Scenario (verified by running):** `cfg.yaml` = `local: true` and `listen: 127.0.0.1:18411`; `slop serve --config cfg.yaml --listen 127.0.0.1:18433` printed `main http://slop.localhost:18411` and answered `unknown host slop.localhost:18433` (421) on the port it listens on. The error in `c2, _ :=` is also dropped.
- **Suggestion:** apply defaults once, after the flags: make `Load` return the file without `Defaults`, overlay flags, then call `Defaults`, so missing hosts derive from the effective `listen`; delete the reset-and-reload block and the help page's trap paragraph and troubleshooting row.

### 5. The host is assembled in an order-dependent sequence with late binding

- **Category:** complexity. **Severity:** medium. **Effort:** M.
- **Evidence:** construction is `Open` (kernel, actors, eval pool) then `New` (verbs, doors, routes) then `auth.Setup`, `setupBilling`, `setupLLM` (`pkg/host/host.go:74-86`). Because billing and the model backend arrive after the verbs were built, the verbs read them through closures: `service := func() *stripe.Service { ... return e.Billing }` with the comment "The Stripe service is installed after the commands (SetBilling)" (`pkg/commands/commands.go:38-44`), and `sampleDeps` reads `e.A.LLM()` per call (`commands.go:74-90`). Other dependencies are assigned to already-built objects: `env.A.Policy`, `env.A.Secret` (`host.go:198-201`), `s.auth.Verbs`, `s.auth.Confirm` (`host.go:182-185`), `s.billingDoor.K` (`host.go:173-175`), `s.Env.Billing` (`pkg/host/billing.go:29`). `commands.Install` both registers verbs and mutates the `Env` it is given (`e.Verbs = t`, `e.Confirm = ...`, `commands.go:60-72`). A reader has to trace the whole sequence to know when a field is valid.
- **Suggestion:** resolve configuration-dependent pieces first (key, OIDC provider, Stripe gateway, model backend) in `Open` or a small `host.Deps` step, then construct the verbs and doors once with everything they need, so the closures and post-construction assignments disappear. `SetBilling` for tests can become a `Deps` field.

### 6. Dead "no kernel" path in `host.New`, with a second `NewMinters`

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence:** `New` is called only by `Build` (`host.go:75`); `Build` is called only by `serve.go:92` and `harness_test.go:72`, both with the `Env` that `Open` returns, which always has `K`, `A` and `Eval` set (`host.go:138`). So the `else if sys != nil` branch (`host.go:166-169`) never runs; it is the only other call of `access.NewMinters()` (grep), contradicting the comment above `Open`, "the one call of access.NewMinters" (`host.go:118`), and `pkg/access/minter.go:36` ("once per server"). `internal/archtest/roots_test.go:133` allows any call inside `pkg/host`, so it does not catch this. The same assumption makes these checks dead: `env != nil` (`host.go:164,173,176,183,193,197`), `s.Env.A == nil` (`:90`), `s.Env.Eval != nil` (`:292,341`), `s.Env.A != nil` (`:299`), and the nil-handler branch of `serveOr` (`:265-271`; `Live`, `Static`, `Sandbox` are always set at `:207-209`). `Server` also re-exports `People`, `Registry`, `Ledger`, `Gov`, `Book`, which are `Env.K`'s.
- **Suggestion:** require a non-nil `Env` with a kernel, delete the fallback branch and the nil checks, and drop the duplicated `Server` fields in favour of `Env.K`.

### 7. The API and MCP doors duplicate their transport plumbing

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `api.apiStream` (`pkg/doors/api/api.go:93-132`) and the stream branch of `mcp.mcpCall` (`pkg/doors/mcp/mcp.go:200-240`) are the same code: a `started` flag, the same three headers (`text/event-stream`, `no-store`, `X-Accel-Buffering: no`), a flush, a mutex, and a `verbs.WithEmit` wrapper that checks `ctx.Err()`. The 96 MiB body limit is defined twice (`api.go:19`, `mcp/door.go:19` "as the HTTP API's body"). Both doors run `People.TouchPerson` on every request (`api.go:63`, `mcp.go:113`), an unthrottled `UPDATE people SET last_seen_at` (`pkg/identity/people.go:157`) on the single-writer system database, including MCP `ping` and `tools/list`. `mcpVerb` (`mcp.go:154`) sorts all verbs and builds every verb's tool schema to find one by name on each `tools/call`.
- **Suggestion:** one `web.Stream` helper (start, part, finish) used by both doors; one body-limit constant in `httpx`; throttle `TouchPerson` (`WHERE last_seen_at < now - 60 s`); look tools up with `Verbs.Get(strings.ReplaceAll(name, "_", "."))` (no verb name contains `_`; I found none in `pkg/commands` or `pkg/caps`).

### 8. The auth door is four doors, with copied page code

- **Category:** refactor. **Severity:** low. **Effort:** M.
- **Evidence:** `pkg/doors/auth` holds sign-in (`auth.go`, `oidc.go`), CLI and agent credentials (`device.go`, `pair.go`), the confirmation pages (`confirm.go`) and the People and agents page (`agents.go`, which lists delegates, pairs agents, and lists grants and invitations per administered store). Five server-rendered templates live in Go strings and repeat the same base CSS: `auth.go:31-49`, `device.go:91-107`, `confirm.go:120-141`, `agents.go:286-335`, `billing/billing.go:42-58`. The "session principal, else redirect to sign-in; parse form; compare CSRF" sequence is written four times: `deviceDecide` (`device.go:143-152`), `confirmPerson`/`confirmForm` (`confirm.go:31-38`, `:83-92`), `agentsPerson`/`agentsForm` (`agents.go:186-221`), `billingForm` (`billing/billing.go:95-106`). The `/agents` page's grants and invitations tables cover the same verbs (`grant.ls`, `invite.ls`) as the React back office (`web/admin/src/views.jsx`), so there are two UIs for the same data in two technologies.
- **Suggestion:** split into a sign-in door (login, local, OIDC, logout, session) and an account door (device approval, pairing, confirmations, agents); one `web.Sessions.Form(w, r)` for the CSRF-checked form and one shared page layout; decide whether delegates and confirmations move into the back office or the back office drops grants and invitations.

### 9. `?problem=` renders attacker-chosen text on the main host

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** the query parameter is rendered as the page's error message: `"Problem": r.URL.Query().Get("problem")` in `pkg/doors/auth/auth.go:58` (sign-in, no session needed), `device.go:115`, `agents.go:204-206`, `pkg/doors/billing/billing.go:78`. `html/template` escapes it, so it is text injection, not script injection.
- **Scenario (verified by running):** `GET /auth/login?problem=Your+account+was+suspended.+Call+support+at+555-0100` rendered `<p class="err">Your account was suspended. Call support at 555-0100</p>` on the trusted origin, a ready-made phishing link.
- **Suggestion:** redirect with a short code (`?problem=expired`) and map codes to fixed messages in the handler. The CLI reads `problem=` from redirects (`redirectProblem`, `cmd/slop/cmds/auth.go:186-194`), so change it in the same step, or better, give `slop auth login --local` a JSON endpoint instead of driving HTML forms.

### 10. The client address is the leftmost `X-Forwarded-For` entry

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `return strings.TrimSpace(strings.Split(f, ",")[0])` (`pkg/doors/web/web.go:74`) when `trust_proxy_headers` is on. A proxy that appends (nginx's `$proxy_add_x_forwarded_for` does) puts the real client last and keeps whatever the client sent first. The address keys the guest-creation limit (`pkg/doors/pages/live.go:102`), API-mount `rateLimit` per ip (`pkg/doors/pages/apichain.go:45,54`) and the pairing limit (`pkg/doors/auth/pair.go:25`).
- **Scenario (read only, not run):** behind an appending proxy, a client sending a fresh `X-Forwarded-For: <random>` per request gets a fresh bucket each time, so `guests_per_hour` and per-ip rate limits do not hold. Whether the production ingress appends or overwrites is not visible from the repository.
- **Suggestion:** take the rightmost entry (the one the trusted proxy added), or a configured number of trusted hops from the right; document which proxies are assumed.

### 11. Legacy configuration and compatibility remnants

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence:**
  - `actors.runtime` (`pkg/config/config.go:63-69`, check at `:127-133`) has one legal value, `engine`; the check exists to explain that `direct` was removed in SLOP3-021. The help page lists the key, its only value and a troubleshooting row for the removed one (`60-server-configuration.md:103-104`, `:131`, `:328`).
  - `test` / `--test` (`config.go:52`, "defaults llm to fake; nothing else yet"; `serve.go:44,49-51,60`) is a second spelling of `--llm fake`. The design document promises a different test mode ("adds the virtual clock, fault injection and an `X-Slop-As` header", `doc/design/slop-v3.md:1534`) that does not exist.
  - The device and pairing answers keep the old token vocabulary "which slop v2's CLI shares" (`token`, `tokenId`, scope words; `pkg/doors/auth/device.go:83-87`, `pair.go:48-53`, translated back from delegate limits by `scopesOf`, `pair.go:60`). `device.go:18-19` says it was "Ported from slop-computer's pkg/server/device.go", a package that no longer exists. The harness comment "as CreateToken did" (`pkg/host/harness_test.go:160`) names a removed function.
- **Suggestion:** delete `actors` from `Config` and the docs; drop `test` (or implement the design's test mode under that name); rename the login answer's keys to delegate terms in one coordinated change with `pkg/client.Login` (credentials files can be re-created by logging in again).

### 12. "Door" means two things

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** the design defines a door as CLI, HTTP or MCP generated from the verb table (`doc/design/slop-v3.md:96`). In `pkg/doors`, `web` is shared plumbing, `office` serves two embedded files, `actors` installs JavaScript modules into actors, and `auth` and `billing` are form-and-redirect web apps. The principal's door labels follow neither: `web.Principal` labels every caller `http` (`web.go:66`) and every door overwrites it; the API door labels sessions `office` (`api/api.go:42`) whatever page made the call; the `/agents` and `/confirm` pages in the auth door label `account` (`agents.go:192`, `confirm.go:101`); a client picks `cli` over `http` with a header (`api.go:53-54`).
- **Suggestion:** define both meanings in the developer guide ("door package" for an HTTP entry point; "via" for the label), move `doors/web` out of `doors` (for example `pkg/doors/internal/web` or `pkg/httpx`), and list the `via` values in one place with what each means.

### 13. The host test files are organized by ticket history

- **Category:** confusing. **Severity:** medium. **Effort:** M.
- **Evidence:** file names record when a test was written: `one_principal_test.go`, `one_principal_c2_test.go`, `_d_`, `_e_`, `_f_` are SLOP3-028 slices C1 to F (each file's first comment says so); `grove_g1_test.go`, `grove_g2_test.go`, `grove_g3a_test.go`, `grove_g3b_test.go` are SLOP3-027 rounds, and `grove_g2_test.go` also holds `TestRoundG3SlopCLI`, `TestRoundG4GroveCLI`, `TestRoundG5GroveCLI`; `production_test.go` is "Tests from SLOP3-001 phase P8 ... formerly p8_test.go". Helpers that many files use live in feature files: `fmtAny` (`examples_test.go`) is called from 15 other files, `asJSON` (`pinboard_test.go`) from 12, `personID` (`authority_test.go`) from 10, `toolApp` (`modules_test.go`) from 9, `mcpPost` (`mcp_test.go`) from 5. `fmtJSON` (`bench_test.go`), `fmtAny` and `asJSON` have the same body. A newcomer looking for "the delegate tests" or "where `personID` is" has to grep.
- **Suggestion:** rename files by subject (views and credentials, invitations, delegates and pairing, Grove CLI, static sites), move every helper used by more than one file into `harness_test.go` or a `helpers_test.go`, and keep one JSON-to-string helper.

### 14. The host suite is serial, sleep-based in places, and never runs `Serve`

- **Category:** complexity. **Severity:** medium. **Effort:** M.
- **Evidence (measured):** one run took 66.2 s package time; the per-test times sum to 64.7 s, so the suite is strictly serial: `t.Parallel` appears in none of the 88 files. 193 of 229 tests finish under 0.5 s; the slowest, `TestFailingAlarmBacksOff` (5.1 s), waits a fixed `time.Sleep(3 * time.Second)` (`actors_test.go:426`). There are 33 `time.Sleep` calls in 17 files; some are poll intervals, others are fixed waits used as assertions: "wait 200 ms, then nothing more arrived" (`system_reactor_test.go:57,69,80`) and "sleep 1.2 s until a comp expires" (`subscriptions_test.go:155`), although `sysdb.DB` has an injectable `Now` (`pkg/sysdb/sysdb.go:30`). The harness serves with `httptest.NewServer` and never calls `Server.Serve`, so the minute ticker (`host.go:305-318`), the guest sweep and billing worker start-up are not exercised end to end. No flaky test showed up in my two passes (the serial run and four concurrent shards), but negative waits are timing-dependent by construction.
- **Not measured:** the speed-up from `t.Parallel`. I tried running four shards at once, but the machine's load average was 19 on 8 cores (other reviewers' jobs), so the numbers say nothing. Nothing obvious prevents parallel harnesses: each has its own temp directory and `httptest` port, and the only package-level state (`evalWorker`) is set once in `TestMain`.
- **Suggestion:** mark harness tests `t.Parallel()` and measure on an idle machine; replace fixed waits with `waitFor` or an advanced clock; factor `Serve`'s background loops into a method (`s.housekeep(ctx, now)`) that a test can call, so the ticker's work is covered.

### 15. Stale and self-contradicting comments

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `pkg/host/host.go:286` "ListenAndServe runs the server until ctx ends." sits above `Serve`; there is no `ListenAndServe` (grep), and `host.go:124-125` also says "ListenAndServe warms it ... ListenAndServe closes it". `pkg/doors/web/web.go:3` lists "the person an id acts as", but `PersonAs` was removed in 3035ff4d. `pkg/host/access_test.go:432-433`: "That attempt did not consume the flow: the state is checked against the browser's binding first. (It did; start again.)": the other browser has no flow cookie, so `oidcCallback` refuses before `ConsumeLoginFlow` (`oidc.go:82-85`), and a binding mismatch inside `ConsumeLoginFlow` returns an error that rolls back its `DELETE` (`pkg/identity/flows.go:45-50`, `pkg/sysdb/sysdb.go:213`); the test then starts a new flow and never checks either claim.
- **Suggestion:** fix the three comments; in the test, either assert that the first flow still completes or delete the sentence.

### 16. `server-configuration` page: three wrong or missing claims; no API or MCP reference

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:**
  - "main | back office (`/admin`) ..." (`pkg/doc/topics/60-server-configuration.md:153`; also `README.md:39`): `GET /admin` and `GET /admin/` answer 404 (verified); the back office is `GET /` and `/admin/` only serves `app.js` and `styles.css` (`pkg/doors/office/admin.go:30-33`).
  - The flag table (`:42-50`) omits `--pidfile` (`serve.go:62`), although the page's summary promises "Every slop serve flag".
  - The `--listen`/`--config` paragraph and troubleshooting row (`:63-66`, `:320`) document finding 4 instead of the intended behaviour.
  - No help page documents the `/mcp` endpoint (grep for `/mcp` in `pkg/doc` finds nothing) or the HTTP API's protocol (`POST /api/v1/<verb>`, `X-CSRF-Token` for sessions, SSE for stream verbs, `Retry-After`); `02-cli-reference-guide.md:45` mentions `/api/v1` in passing.
  - Verified as accurate: defaults of every key in the table, HSTS on main and live, 421 for unknown hosts, `/healthz` and `/readyz` on unknown hosts, `trust_proxy_headers`, `secret_key_file` behaviour and its 16-byte minimum, the OIDC callback and post-logout URIs, the 90-day admin token cap (`identity.MaxAdminDays`), the data directory layout (`system.db`, `stores/<id>/`, `blobs/`, `agent/`), and the startup banner.
- **Suggestion:** fix the three claims; add a short "HTTP API and MCP" reference page (endpoints, authentication per door, streaming, error shape) and link it from `server-configuration` and `agent-quickstart`.

## What a newcomer needs

What I had to work out from the code, which no README or help page says:

1. **What a door is, and the rule between doors.** A door package turns an HTTP request into an `access.Principal` and then calls verbs or renders pages; doors share only `pkg/doors/web`; the `via` label is not a permission. Draw the table from "How it works" and the routing diagram into the developer guide.
2. **How a request picks its door.** Four host kinds by exact `Host` match (port included), one `ServeMux` for the main host only, 421 for anything else, health probes on unknown hosts. Where to add a main-host route (`mainRoutes`, `pkg/host/host.go:273`) and where a live-host path goes (the page door's own dispatch).
3. **The construction order** (`Open`, `New`, `auth.Setup`, `setupBilling`, `setupLLM`, `Serve`) and which fields are valid when (finding 5 explains why this matters); what `Serve` runs in the background and that tests do not run it.
4. **The HTTP API and MCP contract** for someone building a client or an agent integration: `POST /api/v1/<verb>` with a JSON object; bearer delegate or session plus `X-CSRF-Token`; `{"result"}` or `{"error": {code, message, extra}}` with HTTP statuses from `verbs.Error.Status`; SSE for stream verbs with `Accept: text/event-stream`; `Retry-After` on `rate_limited`; `X-Slop-Via: cli`; `GET /api/v1/verbs` is public. For MCP: delegate bearer only, no `Origin` but the main host, tool names with `_`, app verbs as extra tools, progress notifications for stream verbs. None of this is written down today.
5. **Which sign-in flow is for what** (the flows table above), including that `slop auth login --local` drives the HTML forms, so changing `/auth/local` or `/device` breaks the CLI.
6. **Writing a host test:** `newHarness`/`newHarnessWith`, `tokenFor` (writes the row directly), `call`/`fail`, `browser` for sessions and CSRF, `site`/`openView`/`rpc`/`events` for live hosts, `waitFor` instead of sleeps, `checkOutputs` validating every verb result against its schema, `TestMain`'s eval-worker re-exec, `raceDetector`, the skips when `tsc`/`node` are missing, and the helpers that live outside the harness (finding 13). The building-an-app playbook already points app authors at the harness (`pkg/doc/topics/12-building-an-app-playbook.md:240-244`), which is the right model; slop's own developers need the same page for changing slop itself.
7. **Running a local server safely in scripts:** `--pidfile`, `--local`, an isolated `XDG_CONFIG_HOME`/`SLOP_CREDENTIALS`, and that `--listen` with `--config` does not move the hosts (finding 4).

Pages that already do their part well:
- `slop help server-configuration` (`pkg/doc/topics/60-server-configuration.md`): accurate on nearly every key, default and operational claim I checked; fix the items in finding 16.
- `slop help agent-quickstart` (`pkg/doc/tutorials/01-agent-quickstart.md`): explains device login versus pairing from the user's side.
- `slop help building-an-app-playbook`: the Go host test row and its helper list.

## Open questions

- Does the production ingress (slop.yolo, Kubernetes) append to or overwrite `X-Forwarded-For`? That decides whether finding 10 is exploitable today.
- How much would `t.Parallel` save? It needs a measurement on an idle machine (finding 14); I could not get one.
- Should the `/agents` and `/confirm` pages move into the React back office, or should the back office stay a store-and-policy tool? Finding 8 needs an owner's decision, not a review.
- Is `GET /api/v1/verbs` meant to be public? It lists every verb, admin verbs included, with schemas; that is probably intended (the code is open), but no comment says so.
- I did not review `pkg/doors/pages` or `pkg/doors/actors` (other reviewers), so the live-host half of sign-in (`/auth/handoff` and the live session) is described here only as far as the main host is involved.
