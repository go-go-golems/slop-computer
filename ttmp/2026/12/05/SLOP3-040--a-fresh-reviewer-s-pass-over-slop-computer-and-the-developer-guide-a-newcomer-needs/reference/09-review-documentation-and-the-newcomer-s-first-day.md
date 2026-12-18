---
Title: 'Review: documentation and the newcomer''s first day'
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
    - Path: README.md
      Note: Findings 1 and 3, and the proposed README
    - Path: doc/design/slop-v3.md
      Note: Finding 2, the pre-implementation design
    - Path: pkg/doc/tutorials/03-tutorial-first-app.md
      Note: Ran end to end; finding 8
    - Path: scripts/deploy-apps.sh
      Note: Finding 4, staging by default
    - Path: pkg/access/allowed.go
      Note: Finding 5, token and scope wording in errors
    - Path: pkg/verbs/def.go
      Note: Finding 7, where argument descriptions come from
    - Path: internal/archtest/deps_test.go
      Note: The only statement of the architecture's layers
ExternalSources: []
Summary: "A newcomer's pass over README, AGENTS.md, doc/ and the 36 slop help pages: the tutorial runs as written, pkg/doc is current, the entry points and the design doc are stale; 18 findings and an outline of the developer guide for app builders and for contributors."
LastUpdated: 2026-12-05T21:40:14.533433508-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: documentation and the newcomer's first day

## Scope and method

I came to the repository with no context, as the brief asks, and did two things: I followed the documentation literally, and then I audited it against the code. Revision `d16fc496` (main after PR #65).

**Read in full:** `README.md`, `AGENTS.md`, `AGENT.md`, `Makefile`, `scripts/deploy-apps.sh`, `scripts/reports/README.md`, `doc/building-apps.md`, `doc/production.md`, `doc/claude-apis/README.md`, and these help pages: `slop-overview`, `agent-quickstart`, `tutorial-first-app`, `building-apps`, `building-an-app-playbook`, `page-runtime`, `cli-configuration`, `recipes`, `server-configuration`; the first halves of `access-control` and `cli-reference-guide`; the deploy-script section of `deploying-apps`; the module table of `actors`.
**Read by headings and spot checks:** the other 22 help pages, `doc/design/slop-v3.md` (all headings; §1, §4.1, §9.1, §11, §15.1, §16 in full), the SLOP3-001 intern guide (package references), SLOP3-009 design doc §10 (package map), SLOP3-031 design doc 03 (the agent-run evaluation of the help pages), `internal/archtest/deps_test.go`, every package's doc comment (`go list -f '{{.Doc}}' ./...`).

**Ran** (all isolated: binary, data and `XDG_CONFIG_HOME` under `/tmp/claude-1000/docsrev.Pir0`, server on port 18731, stopped at the end, credential files deleted):
- `slop serve --local --llm fake --admin-email admin@example.com --pidfile … --listen 127.0.0.1:18731`, `slop auth login --local`.
- `tutorial-first-app` steps 1–9 exactly as written (files extracted from the page's code blocks by a script), including the browser part with Playwright as a guest and as a signed-in member.
- `deploying-apps` section 9's "repeatable deploy script", twice.
- A member's `slop push` and `slop mount set`, to see what a non-admin newcomer meets.
- `POST /mcp tools/list` with a read-only delegate whose secret was written to a file and never printed.
- Scripts over `pkg/doc/`: every `slop help <slug>` reference, every `slop <group> <verb>` command, every backticked `group.verb` name against `slop verbs -o json`, angle-bracket placeholders outside code, and argument descriptions in `slop verbs tools -o json`.
- `GOWORK=off go test -tags sqlite_fts5 ./...` (the newcomer's `make test`).

**Not run:** OIDC sign-in, the Pi model backend, Stripe, `make runtime|admin|bench|sandbox|conformance` (they install npm/pnpm dependencies), `tutorial-chat-app` (long; needs a Playwright kit), and `make deploy-apps` (it targets the staging server by default; finding 4).

## How it works

### The layers of documentation

slop documents itself in six layers. A newcomer meets them roughly in this order, and each has a different author, process and degree of currency.

```text
  README.md, AGENTS.md / AGENT.md, Makefile comments      entry points          stale in places
        │
        ▼
  slop help <slug>       36 pages in pkg/doc (go:embed)    the product docs       current, evaluated
        │
        ▼
  slop <group> <verb> --help, slop verbs, slop verbs tools  generated from the verb table   half the arguments undocumented
        │
        ▼
  slop on <store> --help                                    generated from an app's verbs/*.js
        │
  doc/design/slop-v3.md, doc/claude-apis/                   design (Oct 31) and copied upstream guides
        │
  ttmp/<date>/SLOP3-NNN-…/                                  ~40 tickets: designs, intern guides, diaries   the only architecture docs
```

**The help pages** are Glazed markdown sections embedded in the binary. `pkg/doc/doc.go:19-20` embeds `topics/`, `tutorials/`, `examples/` (empty) and `applications/`; `cmd/slop/cmds/root.go:201-221` (`setupHelp`) loads them into a `help.HelpSystem` and installs Glazed's `help` command on the root. Each page's frontmatter decides how it is listed: `Slug` is the name for `slop help <slug>`, `SectionType` the group (GeneralTopic, Tutorial, Application), and `IsTopLevel` whether it appears in the short listing that plain `slop help` prints; `slop help --all` lists every page. `doc.Has(slug)` (`pkg/doc/doc.go:42`) lets `slop store show` name an app's page when one exists. The only test, `TestEveryPageLoads` (`pkg/doc/doc_test.go:13`), checks that each page parses, has a slug, title and short text, and has no top-level `#` heading. Nothing checks that references, commands or verbs named in a page exist; my scripts found that today they all do (36 slugs, 0 broken references; every `slop <group> <verb>` command a page names exists).

The pages were written against the code in SLOP3-026 and then tested by letting agents build apps from them: SLOP3-032 (four agents, three apps each) and SLOP3-036 (a before-and-after rerun of the fixes, `ttmp/2026/11/30/SLOP3-031-…/design-doc/02-…` and `03-…`). That process is why `pkg/doc` is the strongest part of the documentation. It also explains its shape: the pages are written for an agent with the binary and no source, so they are long, exhaustive and full of troubleshooting tables, and they say little about how slop is built inside.

**Verb help is generated.** A verb is a `verbs.Def[In, Out]` (`pkg/verbs/def.go:69-80`). The `In` struct's tags give the CLI everything: `json:"name"` the argument, `slop:"pos=N"` its position, and `jsonschema_description:"…"` its documentation (`def.go:13`, read at `def.go:259`). The same schema becomes the cobra flags, the `slop verbs tools` JSON Schema, and the MCP tool's `inputSchema` (`def.go:366-378`). So an argument without `jsonschema_description` is undocumented in the CLI, for MCP clients and for `eval` at once (finding 7).

**Rendering.** Glazed renders both pages and command help as markdown through a terminal renderer, which drops anything that looks like an HTML tag. `root.go:213-260` escapes `<` and `>` in commands' `Short` and `Long` texts, but only when the root's own help or usage function runs; plain `slop help` (Glazed's help command) and the help pages themselves are not escaped (finding 9).

### A representative flow: a newcomer from the README to a deployed app

1. `README.md` says `make run-local`, `make test`, `make build`, and "start with `slop help slop-overview`". `make run-local` runs `slop serve --local` (`Makefile:32-33`) with no `--admin-email`, so the server has no admin (finding 3). `slop` is not on the PATH yet; AGENTS.md says to use `go run -tags sqlite_fts5 ./cmd/slop`, the README says `make build` gives `./slop`, and every help page writes `slop`.
2. `slop help slop-overview`: the nouns, a five-step "how the pieces fit" trace and three levels of lookup. Clear; one stale row ("Token", finding 5).
3. `slop help agent-quickstart`: logging in, choosing a server, output formats, reading errors. Excellent on errors; wrong about which server becomes the default (finding 6).
4. `slop help tutorial-first-app`: the RSVP app. It starts its own server with `--admin-email` and `--pidfile`, and from there every step worked as printed, including guest and member in a real browser, `slop on`, the alias, `slop dev --once`, the typed mount and `ref move`. Two drifted lines (finding 8).
5. `building-apps` and `building-an-app-playbook`: the map and the order of decisions. Both accurate; the playbook is what AGENTS.md points agents at.
6. `deploying-apps`: its repeatable script ran twice with identical output, as the page says.
7. `make test`: 2 min 49 s, `pkg/host` alone 145 s; one load-sensitive failure (open questions).

What a newcomer does **not** get anywhere on this path: what is inside the Go server, how the packages depend on each other, how to add a verb or a capability, how to call the HTTP API or connect an MCP client, and what the two dozen directories in `apps/` are.

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | docs | high | S | README's repository map names packages that do not exist, lists 3 of 24 apps, and sends readers to an intern guide that names 16 packages that do not exist |
| 2 | docs | high | M | `doc/design/slop-v3.md` is presented as "the v3 design" but is the half-updated pre-implementation design |
| 3 | docs | medium | S | `make run-local` gives a server with no admin, and a newcomer who signs in first cannot become one |
| 4 | wrong | medium | S | `scripts/deploy-apps.sh` deploys to the staging server by default, while it and the Makefile say "the server you are logged in to" |
| 5 | confusing | medium | M | One credential, three vocabularies: token/scope (errors, several pages), delegate/effects (code, newer pages), `tok_` examples |
| 6 | docs | medium | S | `agent-quickstart` says every login becomes the default server; only the first does |
| 7 | docs | medium | M | 128 of 260 verb arguments have no description, in the CLI, `verbs tools` and MCP alike |
| 8 | docs | low | S | `tutorial-first-app` drifted in two places (whoami `scopes`, `-o` on app verbs) |
| 9 | confusing | low | S | `slop help` and help pages drop `<…>` text: `slop on  --help`, `slop..(args)`, `→ Promise` |
| 10 | confusing | medium | S | The default `slop help` listing omits the core pages (`actors`, `deploying-apps`, `page-runtime`, `app-manifest`, the playbook) |
| 11 | docs | medium | M | No page explains the HTTP API or how to connect an MCP client, though both work |
| 12 | refactor | low | S | `AGENT.md` and `AGENTS.md` duplicate each other, and AGENT.md's generic rules contradict the repository |
| 13 | docs | low | S | `recipes` offers the `comments` capability, which slop never grants |
| 14 | refactor | low | S | `doc/production.md`'s import runbook depends on scripts in a ticket directory |
| 15 | complexity | low | M | The same facts live in many pages: six copies of the test-server recipe, four partial capability inventories, 32 troubleshooting tables |
| 16 | legacy | low | S | Documented compatibility leftovers: `use("self")`, `actors.runtime`, the `aliases.json` migration |
| 17 | confusing | low | S | A user-facing error cites "decision D9" |
| 18 | remove | low | S | `pkg/doc/examples/` is empty but embedded and described |

### 1. README's repository map is wrong, and points at a stale intern guide

- **Category:** docs. **Severity:** high (it is the first page anyone reads). **Effort:** S.
- **Evidence:**
  - `README.md:34`: "`pkg/` | the server (`server`), stores (`store`), actors (`actor`), the system database (`system`), access, verbs, identity (OIDC), LLM access (`llm`), blobs". There is no `pkg/server` or `pkg/system` (`ls pkg`: the system database is `pkg/sysdb`); the row omits `doors`, `host`, `kernel`, `registry`, `caps`, `commands`, `policy`, `billing`, `jseval`, `appverbs`, `apptypes`, `cliconfig`, `client` and `internal/archtest`.
  - `README.md:35`: "`apps/` | every app pushed as a store: the Workshop, the back office as an app (`/office`) and `blocks-site`". `ls apps` has 24 app directories besides `examples/` and `upstream/`: `pinboard`, `grove`, `chat`, `bench`, `reports-home`, `pinboard-home`, `catalog` and 13 `catalog-*` apps among them. README:10 also says v3 removed "the Workshop SPA" and one line later lists "the Workshop" as shipping: both are true (a v3 Workshop *app* exists, `apps/workshop/actor.js:1-8`), but nothing says so.
  - `README.md:42`: `scripts/` holds `deploy-apps.sh`; it also holds `scripts/reports/` (publishing reports, its own README). `web/bench` and `web/sandbox` (Makefile targets `bench`, `sandbox`) are not listed; neither are `deploy/` or `internal/`.
  - `README.md:45-46` names "The intern guide to v3", `ttmp/2026/11/01/SLOP3-001-…/design-doc/01-…` (2,770 lines, 2026-11-01). Checked with `for p in $(grep -o 'pkg/[a-z0-9_]*' "$G" | sort -u); do [ -d $p ] || echo MISSING $p; done`: 16 of the packages it names do not exist (`pkg/server` 18 mentions, `pkg/catalog` 18, `pkg/serve`, `pkg/render`, `pkg/sqlpolicy`, `pkg/credentials`, `pkg/engine`, `pkg/piworker`, `pkg/system`, `pkg/routing`, `pkg/records`, `pkg/events`, `pkg/importer`, `pkg/francois`, `pkg/runtimeowner`, `pkg/runtimebridge`). Its summary says `slop auth login` "gives your coding agent a token".
  - Verified by running `ls` and the loop above.
- **Suggestion:** Rewrite the map from `go list ./...` and `ls apps` (proposal in "What a newcomer needs", README section). Drop the pointer to the SLOP3-001 guide or label it as the historical plan, and point to the new developer guide instead.

### 2. `doc/design/slop-v3.md` reads as current but is the pre-implementation design, half updated

- **Category:** docs. **Severity:** high (AGENTS.md:20 and README:41 call it "the v3 design"; a contributor will trust it). **Effort:** M.
- **Evidence:**
  - Dated "Oct 31, 2026" (line 3), before the implementation. §15.1 (lines 1444-1462) gives a package layout under `pkg/ports/{sqlite,engine,blobs}` and `pkg/kernel/{store,sql,actor,log,access,serve,doors,system}` and `pkg/models`; none exist (`pkg/kernel` is one package; there is no `pkg/ports`, `pkg/models`, or root `conformance/`).
  - It designs features that were never built: `store.fork` and fork-on-open (§4.6, §9.6; `grep -rln store.fork pkg cmd` → nothing), `slop actor-host` sandbox processes (§15.1, §15.4; no match), the safe mode `/_/` (§11.2; no match), the shell's Data/Apps/Sites/People/Activity surfaces and agent dock (§11), a browser workbench (§14). Verbs it names that the table lacks: `docs.batch`, `docs.list`, `docs.replace`, `files.snapshot`, `files.write`, `files.pull`, `log.watch`, `sql.watch`, `store.import`, `actor.status`, `actor.logs`, `actor.restart`, `app.listen`, `app.mount`, `app.static` (checked against `slop verbs -o json`).
  - It was edited as late as 2026-11-28 (d8a4b6a7, "delegates replace tokens"), yet §9.1 (lines 787-790) still has the rows "agent token | `tok_…`", "link | `lnk_…`" and "delegate … cannot create delegates in v3.0", all contradicted by `pkg/identity/delegates.go:383-388` and `slop help access-control`.
  - Three diagrams were lost in an export: `&#91;embedded content: v3 at a glance …\]` (lines 18, 675, 1270).
  - Verified by `grep` and `ls`.
- **Suggestion:** Freeze it as history: a banner ("the design as of 2026-10-31; for the system as built read …"), a short "built / changed / not built" table per section, and the `[embedded content]` placeholders replaced or removed. Stop patching individual rows. Move the decision records (§16) somewhere they can be cited, since the code cites them (finding 17).

### 3. `make run-local` gives a server with no admin, and signing in first locks the newcomer out

- **Category:** docs. **Severity:** medium. **Effort:** S.
- **Evidence:** `README.md:17` offers `make run-local` as the first command; `Makefile:32-33` runs `slop serve --local` with no `--admin-email`. Only admins push app code (`pkg/store/files.go:541`) and set mounts. `SignInUser` (`pkg/identity/people.go:85-93`) makes a person admin only when the person is *created* with an email in `admin_emails`; signing in again (`people.go:78`, `UPDATE people SET last_seen_at, name, oidc_subject`) never changes the role. So a newcomer who runs `make run-local`, signs in, and then follows `tutorial-first-app` gets `permission_denied: only admins change app code` (verified as a member: `slop push bobapp` → that error; `slop mount set` → `mount.set is for admins`), and restarting with `--admin-email` for the same address does nothing (by reading); only a new email or a new data directory helps. The tutorial itself is fine because it starts its own server with `--admin-email`.
- **Suggestion:** Make `run-local` pass `--admin-email "$${SLOP_ADMIN:-admin@example.com}"` and `--pidfile`, and have the README show the three-line local loop the tutorial uses (serve, `auth login --local`, `whoami`).

### 4. `scripts/deploy-apps.sh` deploys to staging unless told otherwise

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `scripts/deploy-apps.sh:4`: "Uses the default login (an admin token with the admin scope)"; `Makefile:88-89`: "on the server you are logged in to". But `deploy-apps.sh:24`: `export SLOP_SERVER=${SLOP_SERVER:-https://slop.yolo.scapegoat.dev}`, and `LIVE_HOST`/`STATIC_HOST` default to the staging hosts (lines 25-26). `SLOP_SERVER` outranks the default login (`slop help cli-configuration`, "Which server a command talks to"). So `make deploy-apps` from a checkout logged in to a local server deploys to staging if the person also has a staging login, and fails with "no login" otherwise; it never targets the local server. Verified by reading.
- **Suggestion:** Require `SLOP_SERVER` (fail with a message when unset) or default to the default login, derive `LIVE_HOST`/`STATIC_HOST` from `slop server hosts`, and fix the header.

### 5. One credential, three vocabularies

- **Category:** confusing. **Severity:** medium (it is the first thing an agent meets, and errors use the old words). **Effort:** M.
- **Evidence:** Since SLOP3-028 slice B (d8a4b6a7) the CLI's credential is a delegate: id `dlg_…`, secret `slp_…`, limits `effects` (read/write/govern), `admin`, `maxLevel`, `stores` (`pkg/identity/delegates.go:383-388`; `slop whoami` shows `limits`, no `scopes`). Yet:
  - Error messages: `pkg/access/allowed.go:59-70` ("this token has no scope", "this token lacks the %s scope", "%s needs a token with the write and admin scopes", "needs a token with the admin scope"), `pkg/actor/modules.go:831`, `pkg/doors/api/api.go:34` ("send Authorization: Bearer <token>"), `pkg/doors/pages/apitoken.go:40`. A delegate made with `slop delegate new --effects write` that calls a govern verb is told it "needs a token with the write and admin scopes"; `delegate new` takes no scopes (its flags are `--effects`, `--admin`, `--level`, `--store`, …), and the fix is `--effects govern`. The mapping from scopes to effects lives in `access.ScopeLimits` (`pkg/access/principal.go:326-341`).
  - Pages: `01-slop-overview.md:42` (a "Token" row, `tok_…`, scopes); `04-store-data.md:344-351` (`via: cli:tok_…`; the log now shows `cli:dlg_…`, verified with `slop log show`); `60-server-configuration.md:199` ("A token with the admin scope"), `:282` (system.db holds "tokens"; migration 013 dropped that table); `90-troubleshooting.md:30` ("which token scopes"; whoami has none), `:57`; `02-cli-reference-guide.md:55-63` (a "Token scope needed" column); `06-cli-configuration.md:30-32,47,66,124`; `doc/design/slop-v3.md:787`.
  - Meanwhile `auth login` still asks for `--scopes read,write,admin` and maps them to effects, so "scope" is half-real.
- **Suggestion:** Pick "delegate" and "effects" everywhere (errors first: they are what people search for), rename `--scopes` or document it as the one place scopes survive, and delete the "Token" row and `tok_` examples. A glossary entry in the guide fixes the rest.

### 6. `agent-quickstart` is wrong about which server becomes the default

- **Category:** docs. **Severity:** medium. **Effort:** S.
- **Evidence:** `01-agent-quickstart.md:115-120`: "the server becomes the **default login** … 3. the default login (the last server you logged in to)". `cmd/slop/cmds/auth.go:222`: `if creds.Default == "" && !configHasDefault() { creds.Default = server }`, i.e. only the first login on a machine without a default; `06-cli-configuration.md` ("A login no longer makes its server the default: only the first login … does") agrees with the code. The quickstart's order also omits the configuration files' `default` (`.slop.yml`), which ranks above the default login. Verified by reading the code; my second login (Bob, separate credentials file) printed "is the default server" only because that file was new.
- **Suggestion:** Replace the quickstart's list with a link to `cli-configuration`'s four-row table, or copy that table.

### 7. Half the verb arguments have no description

- **Category:** docs. **Severity:** medium. **Effort:** M.
- **Evidence:** `slop verbs tools -o json`, counted by script: 128 of 260 input properties have no `description`; 41 of 96 verbs describe none of their arguments: `policy_set`, `secret_set`, `secret_rm`, `mount_rm`, `mount_undo`, `people_role`, `store_export`, `store_rm`, `store_meta`, `store_show`, `app_trust`, `app_follow`, `docs_get`, `docs_rm`, `docs_update`, `grant_ls`, `invite_rm`, `llm_rm`, `llm_reset`, `ref_ls`, `snap_ls`, `sql_schema`, among others. Example: `slop secret set --help` lists `--app`, `--name`, `--value` with blank descriptions; `PolicySetIn` (`pkg/commands/policy.go:246-251`) has only `json` and `slop` tags. `02-cli-reference-guide.md:36-39` tells readers per-verb details "stay in `slop <group> <verb> --help` and `slop verbs tools`". The same schemas are MCP tools (`pkg/verbs/def.go:366-378`), so MCP clients see the same gaps.
- **Suggestion:** Add `jsonschema_description` to every `In` field, and a test over `commands.Verbs(nil)` that fails on an undescribed argument (an allowlist for self-evident ones such as `store` is fine).

### 8. `tutorial-first-app` drifted in two places

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:** (a) `03-tutorial-first-app.md:58`: `slop whoami -o json | jq -c '{role: .person.role, scopes}'` is shown printing `{"role":"admin","scopes":["read","write","admin"]}`; it prints `{"role":"admin","scopes":null}` (whoami's keys are `about, chain, delegate, id, kind, limits, person, via`). (b) `:518` (Troubleshooting): "`error: unknown shorthand flag: 'o' in -o` | App verbs use `--format`", while the same page's Step 8 says "`-o json` means the same", `41-using-app-verbs.md:113-115` agrees, and `slop rsvp party answers ls -o json` works. Both verified by running. Not documented either: every `slop on`/alias call prints `rsvp's verbs have the alias rsvp: slop alias add …` on stderr (`cmd/slop/cmds/appverbs.go:353`), even when the call used the alias.
- **Suggestion:** Use `'{role: .person.role, effects: .limits.effects}'`, delete the `-o` row, and mention the hint (or stop printing it when the alias was used).

### 9. `slop help` and the help pages drop text in angle brackets

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** Plain `slop help` renders `on`'s line as "slop  on  --help lists them" and `eval`'s as "slop..(args)" (sources: `cmd/slop/cmds/appverbs.go:89`, `extra.go:173`); `slop --help` renders them correctly, because `escapeHelpText` (`root.go:213-221`) runs only from the root's help and usage functions. In the pages, a script found 10 `<…>` placeholders outside code; e.g. `30-capability-sample.md:92,145,159` (`→ Promise<SampleResult>`, `<any>`, `<Limits>`) render as "→ Promise", and `31-capability-agent.md` renders `agent.open(key, options) → Promise`. Verified by rendering all 36 pages.
- **Suggestion:** Put the placeholders in backticks (pages) and run the escape for the help command too; a test can render each page and compare `<` counts.

### 10. The default `slop help` listing hides the core pages

- **Category:** confusing. **Severity:** medium. **Effort:** S.
- **Evidence:** Plain `slop help` lists the pages with `IsTopLevel: true`: `slop-overview`, `access-control`, `recipes`, `cli-configuration`, `building-apps`, `using-app-verbs`, `alarms`, `troubleshooting`, and four tutorials. `actors` (`40-actors.md:23`), `deploying-apps` (`02-deploying-apps.md:33`), `page-runtime`, `app-manifest`, `store-data`, `cli-reference-guide`, `building-an-app-playbook` and every capability page are `IsTopLevel: false`, though AGENTS.md:21 tells agents to read the playbook first and `building-apps` links to them all. A reader who does not know `--all` sees alarms and CLI aliases but not how to write an actor or deploy.
- **Suggestion:** Make the short list the reading path (overview, quickstart, first-app tutorial, building-apps, playbook, actors, page-runtime, deploying-apps, access-control, troubleshooting) and leave the references to `--all`.

### 11. No page for the HTTP API or for connecting an MCP client

- **Category:** docs (a gap). **Severity:** medium (slop is built for agents; MCP is how most of them connect). **Effort:** M.
- **Evidence:** The HTTP API appears once: `02-cli-reference-guide.md:45` ("`POST /api/v1/<verb>`"). MCP appears as a host row (`60-server-configuration.md:153`), as "the same verbs are MCP tools" (`04-app-verbs.md:28`, `01-pinboard.md:296`) and in `41-using-app-verbs.md:194-208`, but nowhere says the endpoint is `POST https://<main>/mcp`, that it takes only `Authorization: Bearer <delegate secret>` (`pkg/doors/mcp/mcp.go:11-13,83`), which protocol revisions it speaks (`mcp.go:31`), how tools are named (`docs_get`), or how to register it in Claude Code or Codex. The door works: `tools/list` with a read-effect delegate answered 37 tools (verified). The request and error shapes of `/api/v1` (JSON body, `{error: {code, message}}`, streaming verbs) are documented nowhere outside the code.
- **Suggestion:** One help page, "Calling slop from programs": the HTTP API (auth, body, errors, streaming), MCP (endpoint, header, client config snippets, tool naming, read-only delegates), and `eval`. Link it from `agent-quickstart`.

### 12. `AGENT.md` and `AGENTS.md` duplicate each other, and `AGENT.md` contradicts the repository

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `AGENTS.md` (23 lines, added in 0b2e7c5b "for agents that load AGENTS.md") is a copy of `AGENT.md`'s first section; edits must now be made twice. The rest of `AGENT.md` is the generic go-go-golems template, and several of its rules do not describe this repository: "Use github.com/pkg/errors" (`AGENT.md:37`; 3 files use it, 110 use the standard `errors`), "Use pnpm, react and rtk-query" (`:46`; `web/admin` uses npm and no RTK), "Always serve static files under /static/ … never directly under functional paths like /admin/" (`:49`; the back office is `/admin/app.js`). Both files list "Generate: `go generate ./...`" though the repository has no `//go:generate` directive, and "Lint: `make lint`", which reports 49 issues and is not run in CI (`sources/golangci-lint.txt`). Neither mentions `GOWORK=off`, which every Makefile target sets.
- **Suggestion:** Keep one file (make the other a symlink), drop the rules the repository does not follow, and add what an agent needs here: `GOWORK=off`, test duration, where the harness is, the docs and ticket conventions.

### 13. `recipes` offers a capability slop never grants

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:** `05-recipes.md:45`: "A guestbook or comments … `db` with a rule …; or the `comments` capability". `20-page-runtime.md` (capabilities table): `comments` is granted "never in this version: `use("comments")` is `null`"; `27-capability-comments.md` says the same and shows how to build comments with `db`.
- **Suggestion:** Replace "or the `comments` capability" with "(`capability-comments` shows comments built on `db`)".

### 14. A production runbook depends on scripts in a ticket directory

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `doc/production.md` ("Importing francois releases") runs `ttmp/2026/11/06/SLOP3-013--*/scripts/01-inventory.sh`, `03-import.py`, `04-verify.py`. Ticket directories are described as temporary (AGENTS.md: "ttmp … temporary documentation"), yet this is the procedure that keeps the catalog apps current.
- **Suggestion:** Move the three scripts to `scripts/francois/` with the runbook as their README, and leave `doc/production.md` as a pointer (it already is one for everything else).

### 15. The same facts live in many pages, and copies already drift

- **Category:** complexity. **Severity:** low. **Effort:** M.
- **Evidence:**
  - The local test-server recipe (`slop serve --local …`, `auth login --local …`) is written out in six pages: `building-apps` (Testing), `building-an-app-playbook` (step 8), `tutorial-first-app`, `tutorial-chat-app`, `deploying-apps`, `server-configuration`. The tutorial's copy is the one with the stale whoami line (finding 8).
  - The capability inventory exists four times, each partial: `page-runtime` (page capabilities), `building-apps` ("Choosing capabilities" plus one sentence on actor modules), `app-manifest` (the manifest fields), `actors` ("Other modules"). `building-apps` omits the `agents` capability and the `path`, `yaml`, `crypto`, `events`, `buffer` modules that `actors` lists.
  - "`slop docs` is not documentation" is said in three pages; 32 of 36 pages end with their own troubleshooting table, plus the `troubleshooting` index.
- **Suggestion:** One canonical place per fact (the test-server recipe in `building-apps` "Testing"; one capability-and-module inventory table in `app-manifest` or a new `capabilities` page) and links from the rest. A reference checker (finding 7's test style) keeps links honest.

### 16. Compatibility leftovers that the docs still teach

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence:** (a) `20-page-runtime.md:100`: "`"self"` is an old name for `"artifact"` and still works" (`web/runtime/src/index.ts:27`: `if (name === "self") name = "artifact";`). (b) `actors.runtime`: a config key whose only accepted value is `engine`, with a dedicated error for the removed `direct` (`pkg/config/config.go:127-132`; a table row and a troubleshooting row in `60-server-configuration.md`). (c) `06-cli-configuration.md:134`: "The aliases the CLI used to remember (`aliases.json`) were moved into your file once" (`migrateAliases`, `cmd/slop/cmds/appverbs.go:464`). With no compatibility obligations, each is code to delete and a line a newcomer must read for nothing.
- **Suggestion:** Remove the `self` alias, the `actors` config block and the alias migration, and their doc lines.

### 17. A user-facing error cites "decision D9"

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `pkg/store/files.go:541`: `only admins change app code (this store holds app.json; decision D9)`; the member who pushes sees it (verified). D9 is a row in `doc/design/slop-v3.md:1569` ("Access = level on the store against a rule …"), which a CLI user cannot find from the message and which is about something broader.
- **Suggestion:** Replace "decision D9" with the fix: "ask a platform admin to push it, or push to a store without app.json".

### 18. `pkg/doc/examples/` is empty but embedded and described

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence:** `ls -a pkg/doc/examples` → `.keep` only; `pkg/doc/doc.go:3-4` says "examples/ single tasks", and `doc.go:19` embeds `all:examples`.
- **Suggestion:** Delete the directory and the embed pattern, or write the first example page.

## What a newcomer needs

### What I needed and no page told me

- **How to get an admin on a local server** before signing in (finding 3), and that a person's role is fixed at first sign-in.
- **What `slop` on the PATH means here.** The pages say `slop`; the README says `make build` → `./slop`; AGENTS.md says `go run -tags sqlite_fts5 ./cmd/slop`. A one-line "put it on your PATH, or alias it" is missing.
- **Prerequisites:** Go 1.26.11 (`go.mod`), cgo and a C compiler (SQLite), the `sqlite_fts5` tag, `GOWORK=off` when the checkout sits under a `go.work`; Node with pnpm (`web/runtime`) or npm (`web/admin`, `web/bench`, `web/sandbox`) only to rebuild committed outputs; Playwright only for browser tests.
- **That a different `--listen` port changes every host name** (`slop.localhost:18731` …); `server-configuration` says it, the tutorials assume 18300.
- **What the test suite costs:** about three minutes, `pkg/host` 145 s, lots of expected `eval worker … protocol violation` log lines, and `make test-ci` for the TypeScript check.
- **The architecture.** The layering exists only as `internal/archtest/deps_test.go` (core → domains → capabilities → actor runtime → verb table → commands → doors → host → `cmd/`) and as package comments; the package maps in SLOP3-009 §10 and the SLOP3-010 guide name packages that were never made (`caps/files`, `caps/user`, `doors/cli`, `doors/modules`).
- **What the apps in `apps/` are** and which ship, which are examples, which are imported (the 14 catalog apps), and which are upstream.
- **How to connect an MCP client, and the HTTP API** (finding 11).

### The existing pages, audited

Legend: **backbone** = reuse as a chapter of the guide; **keep** = good reference, link to it; **fix** = good, with the named finding; **history** = label as historical.

| Page | For | Current? | Overlaps | Verdict |
| --- | --- | --- | --- | --- |
| `README.md` | everyone | no (1, 3) | — | rewrite (proposal below) |
| `AGENTS.md` / `AGENT.md` | coding agents | partly (12) | each other | merge |
| `slop-overview` | everyone | yes, but the Token row (5) | quickstart | **backbone**: the vocabulary |
| `agent-quickstart` | agents with the binary | mostly (6) | overview, cli-configuration | **backbone**: logging in, reading errors |
| `cli-reference-guide` | CLI users | yes; token wording (5) | quickstart §3–4 | keep: the CLI's grammar |
| `cli-configuration` | CLI users with several servers | yes | quickstart's server order | keep |
| `access-control` | app builders, admins | yes (delegates current) | overview, llm-access | **backbone**, but 725 lines: the guide needs a two-page summary in front of it |
| `store-data` | app builders, operators | mostly (`tok_`) | capability-db's CLI section | keep |
| `recipes` | people turning requests into apps | mostly (13) | building-apps | keep: the best "which page for this task" index |
| `building-apps` | app builders | yes | playbook, tutorials | **backbone**: kinds of app, what runs where, patterns, testing, production checklist |
| `app-manifest` | app builders | yes | page-runtime, actors | **backbone** for the reference; best place for the one capability inventory |
| `building-an-app-playbook` | app builders (agents) | yes; derived from the chat build and evaluated twice | building-apps, tutorial-chat-app | **backbone**: the order of decisions; its harness table is the only harness doc |
| `page-runtime` | app builders | yes (16a) | building-apps | **backbone**: how a page reaches the server |
| `capability-*` (11 pages) | app builders | yes, spot-checked | page-runtime table | keep as reference |
| `actors` | app builders | yes | building-apps, alarms | **backbone** |
| `using-app-verbs`, `app-verbs` | CLI users, app builders | yes | cli-configuration | keep |
| `alarms` | app builders | not checked in depth | actors | keep |
| `llm-access`, `llm-backend-pi` | admins, app builders | not checked in depth | capability-sample | keep |
| `server-configuration` | operators | mostly (5: tokens) | 6 test-server copies | **backbone** for operating |
| `troubleshooting` | everyone | mostly (5: scopes) | 32 per-page tables | keep: the error index |
| `tutorial-first-app` | first-time app builders | yes, ran end to end; two drifted lines (8) | building-apps | **backbone**: chapter 2 of the guide |
| `deploying-apps` | app builders | yes; its script ran as printed | tutorial-first-app | **backbone** |
| `tutorial-chat-app` | app builders | not run | playbook (derived from the same build) | keep: the worked example of a multi-person app |
| `pinboard`, `grove`, `chat` | users and deployers of those apps | not checked in depth | — | keep; model for other app pages |
| `doc/design/slop-v3.md` | contributors | no (2) | intern guide | **history** |
| `doc/claude-apis/*` | runtime maintainers | yes (upstream copies, honest README) | capability pages | keep |
| `doc/building-apps.md`, `doc/production.md` | — | redirect stubs; production has a runbook (14) | — | keep as stubs; move the runbook |
| SLOP3-001 intern guide (`ttmp`) | contributors | no (1) | slop-v3.md | **history** |

### The developer guide: proposed outline

The guide should be thin where `pkg/doc` is already good: a narrative spine that explains the system and links to the pages, plus the chapters that are missing. Two readers, two tracks, one shared first part. I would put it in the repository as `doc/guide/` (markdown read on GitHub, since contributors read the source, not `slop help`), with the app-builder chapters that are not already help pages also added as help pages.

**Part 0. For everyone: what slop is (one page, mostly new)**

| Section | Reuse | Missing |
| --- | --- | --- |
| 0.1 The idea in five sentences: one binary, stores, apps, actors, verbs | `slop-overview` intro, README intro | — |
| 0.2 One diagram of the running system: the four hosts, the shell and sandbox frame, the view and `/_rt/rpc`, the actor's inbox, the store file, `system.db`, the CLI/HTTP/MCP/eval doors on the verb table | `slop-overview` "How the pieces fit", `page-runtime` "How a page gets window.claude" | **the diagram itself**: no help page has a system diagram, and the design doc's three were lost |
| 0.3 Vocabulary | `slop-overview` noun table | fix the Token row; add view, turn, commit, rev, effect, audience in one table |
| 0.4 Install and run locally (prerequisites, build, a server with an admin, CLI login, isolation with `SLOP_CREDENTIALS`/`XDG_CONFIG_HOME`, stopping by pidfile) | `building-apps` "Testing" step 1, playbook step 8 snippet | prerequisites; `run-local` with an admin (finding 3); `slop` on the PATH |

**Track A. Building an app on slop**

| Section | Reuse | Missing |
| --- | --- | --- |
| A1. Your first app, end to end | `tutorial-first-app` (as is, after finding 8) | — |
| A2. Choosing the kind of app and where code runs (static, page-only, page + actor, actor-only API; page vs actor vs CLI verb, and as whom) | `building-apps` "Four kinds", "What runs where" | — |
| A3. The store and its data: documents, files and the tree, snapshots and refs, SQL tables and migrations, the log, alarms; what pages, the actor and the CLI each see | `store-data`, `capability-db`, `actors` (db, sql) | **a conceptual page on the store** (what a commit and a rev are, how a page write, an actor turn and a CLI write all become commits, how live queries hear them). Today it is spread over five pages |
| A4. What slop offers: the capability and module catalogue | `app-manifest`, `page-runtime` table, `actors` "Other modules", capability pages | **one table**: name, page or actor, declared where, granted when (level, policy cell, trust), who pays, page. Replaces the four partial lists (finding 15) |
| A5. Pages: `window.claude`, the frame, errors, differences from claude.ai | `page-runtime`, `capability-*` | — |
| A6. Actors: actions and `requires`, `ctx`, turns and awaits, reactors (the claim), routes, calls between stores, alarms, limits | `actors`, `alarms` | a turn diagram (event → inbox → turn → commit → fan-out) |
| A7. Access for app builders: levels, grants, rules, `requires`, policy cells, audiences, guests and the claim, invitations, trust | `access-control`, `building-apps` patterns, `recipes` "Who may do what", playbook step 1 | **a two-page summary** with the decision order (floor, rule, policy) and the three patterns (rule, `{self}`, actor-written with `write: "self"`); `access-control` stays the reference |
| A8. Models: `sample`, `agent`, from a page or an actor, who pays, LLM access and budgets, testing with `--llm fake` | playbook step 6 (its comparison table), `capability-sample`, `capability-agent`, `llm-access` | — |
| A9. Command-line verbs for your app | `app-verbs`, `using-app-verbs`, `cli-configuration` (aliases) | — |
| A10. Deploying: app store and instances, push, refs and drafts, `slop dev`, mounts, grants, policy, a repeatable script, staging, other servers | `deploying-apps`, `cli-configuration` (remotes) | the Bench (`apps/bench`, an in-browser dev loop) has no page; say whether it is for app builders |
| A11. Testing: node tests, browser tests through the frame, `slop call`, `explain can`, `--llm fake` | `building-apps` "Testing", playbook step 8 | **testing an app that lives outside this repository**: the Go harness is internal to `pkg/host`; the SLOP3-036 report already names "an exported test harness" as the fix a page cannot replace |
| A12. Operating an app: `app status`, `app logs`, `store show`, "you inherited an app", the production checklist | `recipes`, `building-apps` checklist, `troubleshooting` | — |
| A13. Agents and programs: delegates, pairing, `eval`, the HTTP API, MCP | `agent-quickstart`, `access-control` (delegates), `cli-reference-guide` (`eval`) | **HTTP API and MCP setup** (finding 11) |
| A14. Worked examples | `tutorial-chat-app`, `chat`, `pinboard`, `grove` | an index of `apps/` with what each demonstrates |

**Track B. Changing slop itself**

| Section | Reuse | Missing |
| --- | --- | --- |
| B1. Repository tour: `cmd/`, `pkg/`, `internal/archtest`, `apps/` (shipped, examples, imported catalog, upstream), `web/` (committed, stamped build outputs and `TestBuildOutputsFresh`), `doc/`, `scripts/`, `deploy/`, `ttmp/` (tickets, diaries; history, not reference) | README (after finding 1), package comments | **all of it, correct** |
| B2. Build, test, lint: tags, `GOWORK=off`, cgo, `make test` vs `make test-ci`, running one test, timings, the noisy-but-expected log lines, lint not in CI | AGENTS.md, Makefile comments | timings, what the expected noise is, the state of lint |
| B3. Architecture: the layers and their rules, one paragraph per layer, and the Host-header dispatch | `internal/archtest/deps_test.go` (the rules as a test), package doc comments, `pkg/host/host.go:1-5` | **the chapter**: a diagram of the layers with today's packages; SLOP3-009 §10 and the SLOP3-010 guide are the starting point but name packages that were never made |
| B4. Life of a request, three traces: a CLI verb (`client` → `/api/v1` → `doors/api` → `verbs.Call` → access → `commands` → `kernel` → `store` commit → fan-out); a page's `db` write (`claude.js` → `/_rt/rpc` → `doors/pages` → `caps/db` → store); an actor action (`slop.call` → inbox → turn → commit) | this ticket's other reviews, Part A of each | **the chapter**, with `file:line` references |
| B5. Identity and access internals: `identity.Authenticate`, principals, delegates and their chain, `access` levels and decisions, `authz` actions, policy cells | `access-control` (behaviour), SLOP3-028 design (`ttmp/2026/11/28/…`) | the internal map |
| B6. How to add a verb: an `In`/`Out` pair with `json`, `slop:"pos=N"` and `jsonschema_description` tags, a `verbs.Def` with `Effect`, `Action`, `StoreArg`, `Refused`, its group function in `pkg/commands` (or a domain), and what you get for free (CLI command, HTTP, MCP tool, `eval`, TypeScript types); a host test with `h.call`/`h.fail` | `pkg/verbs/def.go` comments, `pkg/commands/commands.go:22-52` | **the recipe** |
| B7. How to add a page capability: runtime side (`web/runtime/src`), server side (`pkg/caps/<name>` or `doors/pages`), manifest validation (`pkg/apps`), policy cell, `page.d.ts`, conformance (`web/runtime/conformance`), its help page | `doc/claude-apis/` (the contract), capability pages (behaviour) | **the recipe**; also where the capabilities without a `pkg/caps` package live |
| B8. How to add an actor module: `actor.Module` registration and classes (data, scoped, trusted), `slop.modules` and trust, `actor.d.ts` | `actors` "Other modules", `pkg/doors/actors/modules.go:67` | **the recipe** |
| B9. The test harness: `newHarness`, people and tokens, `site`/`browser`, views and `rpc`, `waitFor`; conventions for naming tests (today some files are named by ticket phase: `grove_g3a_test.go`, `one_principal_c2_test.go`) | playbook step 8 table (written for app builders, accurate) | contributor-facing harness doc and naming convention |
| B10. Documentation conventions: help pages (frontmatter, `IsTopLevel`, `SectionType`, slugs, the parse test), ticket docs and diaries in `ttmp/` (docmgr), when a fact belongs in which layer | `pkg/doc/doc.go` comment | **the conventions**, plus the rule "a behaviour change updates its help page" |
| B11. Release and deployment: the `publish-image` workflow, the image, the GitOps PR, staging, `deploy-apps.sh`, backups and upgrades | `.github/workflows/publish-image.yaml` comments, `server-configuration` (operations) | **the chapter** (today only in YAML comments and user memory) |
| B12. History and decisions: the v3 design and its decision records, the tickets that changed the shape (SLOP3-009/010 packages, SLOP3-028 identity, SLOP3-029 eval workers) | `slop-v3.md` (as history, finding 2), ticket index | an index of the tickets that matter, one line each |

### What the README should contain

1. **What slop is**, three sentences (the current first paragraph is good), and who it is for.
2. **Quickstart that works as written:** prerequisites (Go 1.26 with cgo, a C compiler), `make build`, `export PATH=$PWD:$PATH`, `slop serve --local --llm fake --admin-email you@example.com --pidfile data/server.pid &`, `slop auth login --local you@example.com --server http://slop.localhost:18300`, `slop whoami`, and "now follow `slop help tutorial-first-app`".
3. **Two reading paths**, as two short lists: building an app (`slop help slop-overview` → `tutorial-first-app` → `building-apps` → `building-an-app-playbook`), and changing slop (`doc/guide/` B1–B4, then `AGENTS.md`).
4. **A correct repository map**, generated from `go list ./...` and `ls apps`, with one line per top-level directory and a link to the package map in the guide rather than a list of packages in a table cell.
5. **Status and history:** "v3 since 2026-11; `doc/design/slop-v3.md` is the original design, kept as history; tickets in `ttmp/` are working notes."
6. **Make targets** in one table (what needs Node, what needs a running server, what touches staging).

### Keeping it current

- Extend `pkg/doc/doc_test.go` with the checks I ran by script: every `slop help <slug>` resolves, every `slop <group> <verb>` names a command, every backticked verb name exists, no `<…>` outside code. They pass today, so they cost nothing to add and catch the next rename.
- A test that every verb argument has a description (finding 7).
- One glossary (Part 0.3) and the rule that errors use its words (finding 5).
- One home per fact (finding 15); everything else links.

## Open questions

- **`TestPoolMemoryBomb` under load.** The full suite failed once in `pkg/jseval` (`pool_test.go:333: memory bomb = unavailable: eval timed out`) with the machine at load average 16.8 (eight reviewers); three isolated reruns passed in under a second. A newcomer on a busy laptop would see a red `make test`. Whether the test's time limit should scale or the test be marked heavy is for the eval reviewer.
- **The `slop-v3.md` decision.** Freeze as history or keep current? The half-maintained state is the problem; either choice fixes it, and the choice depends on whether the owner wants a living design document next to the guide.
- **Where the guide lives.** `doc/guide/` (read on GitHub, for contributors) and `slop help` (in the binary, for app builders and agents) serve different readers. I propose both, with Track A's new chapters also as help pages; the owner may prefer one home.
- **Pages I did not check in depth** (`alarms`, `llm-access`, `llm-backend-pi`, the three application pages, `tutorial-chat-app`, most capability pages): their command and verb references resolve, but their behavioural claims are for the reviewers of those areas.
- **The ticket-named Go packages** under `ttmp/…/SLOP3-029…/scripts/` are part of `./...` (compiled by `go build ./...` and listed by `go test`); harmless today, but a newcomer's `go vet ./...` and IDE index them.
