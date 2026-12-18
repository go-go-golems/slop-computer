---
Title: 'Review: the CLI, verbs, the client and app verbs'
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
LastUpdated: 2026-12-05T21:40:08.587997157-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: the CLI, verbs, the client and app verbs

## Scope and method

**Area.** `cmd/slop` (all of `cmd/slop/cmds` except `serve.go`), `pkg/verbs` (1,185 lines), `pkg/commands` (6,113), `pkg/client` (1,153), `pkg/cliconfig` (331), `pkg/appverbs` (1,186), plus the help pages `pkg/doc/topics/02-cli-reference-guide.md`, `06-cli-configuration.md`, `41-using-app-verbs.md` and `pkg/doc/tutorials/04-app-verbs.md`. Revision `d16fc496` (main after PR #65).

**Read in full:** `pkg/verbs/{verb,def,confirm}.go`; `pkg/commands/{commands,env,typed,confirm,docs,eval,appverbs}.go` and the parts of `actors.go`, `access.go`, `mounts.go`, `stores.go` named below; every file of `cmd/slop/cmds` in scope; `pkg/client/{client,folder,dev}.go`; `pkg/cliconfig/cliconfig.go`; `pkg/appverbs/{appverbs,remote,folder}.go`. Outside the area, only as far as a trace needed: `pkg/doors/api/api.go`, `pkg/doors/mcp/mcp.go:125-290`, `pkg/jseval/scope.go`, `pkg/kernel/open.go`, `pkg/host/host.go:161-205`, `pkg/authz/actions.go`, `pkg/apps/manifest.go:50-140`.

**Ran** (details in my diary, `reference/15-diary-cli-reviewer.md`):
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/verbs/ ./pkg/cliconfig/ ./pkg/appverbs/ ./pkg/client/ ./pkg/commands/ ./cmd/slop/...`: all pass.
- A built binary against a throwaway `slop serve --local --test` on a free port, with `XDG_CONFIG_HOME` in a temporary directory: `slop verbs`, `slop verbs tools`, a local login, the Tally app of the tutorial (plus one verb that throws), `slop on`, aliases of all three kinds, `slop config`, `slop remote`, raw `POST /api/v1/…` calls (status codes only).
- `grep` for every "unused" claim (no `rg` here). The shared `deadcode` and lint outputs have nothing in my packages except lint nits in tests.

"Verified" in a finding means I ran it; "read" means I only read the code.

## How it works

### The purpose of the area, and the word "verb"

slop exposes every platform operation (make a store, write a document, grant a level, run a program) as a **verb**: a named function `group.name` (`docs.set`) with typed arguments, an access floor and a result. One table of verbs serves every way in: the `slop` CLI, the HTTP API (`POST /api/v1/<verb>`), MCP tools, `eval` programs, and server-side callers (actor modules, app verbs run on the server). This area is that table, the 96 verbs in it, the CLI built on it, and the CLI's client side: which server, which token, which configuration file.

The same word is used for a second thing. An app may ship **app verbs**: JavaScript functions in its tree, marked with `__verb__`, that become commands under `slop on <store> …` or an alias such as `slop ty <store> …`. They run on the person's machine (or on the server through the platform verb `app.verb`) and reach the store only through platform verbs. Keep the two apart; the package names do not help (finding 13).

| Package | What it is | Called by |
| --- | --- | --- |
| `pkg/verbs` | The table machinery: `Verb`, `Def[In,Out]`, `Table.Call`, `Error`, schemas, MCP tool shape; also confirmations and schema→TypeScript | every door, `pkg/commands`, `pkg/actor` |
| `pkg/commands` | The 95 platform verbs (all but `sample.run`, which is in `pkg/caps/sample`), each group bound to an environment | `pkg/host` (real table), `cmd/slop` (listing only) |
| `cmd/slop/cmds` | The cobra tree: one command per verb, local commands (push, pull, dev, call, eval, import, vendor, types), auth, remotes, aliases, `slop on` | `cmd/slop/main.go` |
| `pkg/client` | HTTP client of the API, credentials file, push/pull/export/import of folders, the `slop dev` loop, `slop types` | `cmd/slop/cmds`, `pkg/appverbs` |
| `pkg/cliconfig` | The CLI's configuration files (`config.yaml`, `.slop.yml`, `.slop.local.yml`): remotes, the default, aliases | `pkg/client`, `cmd/slop/cmds` |
| `pkg/appverbs` | App verbs: fetch and cache their sources, scan them with go-go-goja's jsverbs, build Glazed commands, run them in goja with a `slop` module | `cmd/slop/cmds` (local), `pkg/commands/appverbs.go` (server) |

### The main types

- **`verbs.Verb`** (`pkg/verbs/verb.go:34`): `Name` (`group.name`), `Doc`, `Args []Arg` (name, type `string|int|bool|json`, CLI position, required), `Action authz.Action` (the floor: on a store or not, least level, admin role; `pkg/authz/actions.go:55-73`), `StoreArg` (which argument names the store; `"-"` means `Run` finds it), `Effect` (`read`, `write`, `govern`, `program`; capped by the credential's limits), `Stream`, `Input`/`Output` JSON Schemas, and `Run func(Req, Args) (any, error)`.
- **`verbs.Def[In, Out]`** (`def.go:69`) is how every verb is written. `Def.Verb()` (`def.go:84`) reflects `In` into a JSON Schema (invopop/jsonschema) and into `Args` (`argsOf`, `def.go:234`: `json` tag = name, no `omitempty` = required, `slop:"pos=N"` = CLI position, `jsonschema_description` = help), reflects `Out` into the output schema (made nullable wherever Go can encode `null`, `def.go:160`), and wraps `Run` so it decodes the call's arguments into `In` with `DisallowUnknownFields` and `UseNumber` (`decodeArgs`, `def.go:105`).
- **`verbs.Req`** (`def.go:36`): the context, the `access.Principal` (who, through which credential and door), and the `Permit` that `Table.Call` decided for a verb on one store; a `Run` writes the store with that permit.
- **`verbs.Table`** (`verb.go:78`): verbs by name, plus the `access.Checker`. `Table.Call` (`verb.go:259`) is the one dispatcher: `Check` (the verb exists; `gate` = `access.Allowed`: effect within the credential's limits, admin role, signed in; required arguments present), then for an action on a store `Access.Decide` on the store named by `StoreArg` (a refusal becomes `not_found` or `permission_denied` with the access trace), then `Run`.
- **`verbs.Error`** (`verb.go:205`): a stable `Code`, `Message`, `Trace`, `Extra` (a `fix`, `retry_after`, `missing` blobs…); `Status()` (`verb.go:218`) maps codes to HTTP statuses.
- **`commands.Env`** (`pkg/commands/env.go:29`): kernel, config, actor manager, Stripe service, confirmation book, the table itself (for `eval` and `app.verb`, which call other verbs), the eval worker pool. `commands.Verbs(e)` (`commands.go:22`) builds each group bound to a narrower env (`kernelEnv`, `actorEnv`, `filesEnv`…, `env.go:54-110`); `Install(t, e)` (`commands.go:60`) registers them. The host calls `Install(verbs.NewTable(), env)` (`pkg/host/host.go:178`). The CLI calls `Install(verbs.Default, nil)` (`cmd/slop/cmds/root.go:37`): verbs with a nil env can be listed but not run, so the CLI binary carries the server's verb list (and links every server package to get it).

### One definition, five doors

```text
                     pkg/commands/<group>.go: verbs.Def[In, Out]{Name, Action, Effect, Run}
                                         │ Def.Verb(): Args, Input/Output schema, decoding Run
                                         ▼
          verbs.Default (CLI, list only)            host's verbs.Table (Install with an Env)
                    │                                    ▲        ▲          ▲          ▲
   cmd/slop: one cobra command per verb                  │        │          │          │
   (addVerbCommands, verbCommand)                        │        │          │          │
                    │ client.Call                        │        │          │          │
                    ▼                                    │        │          │          │
   HTTP  POST /api/v1/<verb>  ── pkg/doors/api ── Table.Call      │          │          │
   MCP   tools/list, tools/call ── pkg/doors/mcp ──── Table.Callable / Call  │          │
   eval  slop.<group>.<verb>({…}) in a worker ── runEval ── Table.Call (p.Through("eval"))
   actor modules, app.verb's tableCaller ────────────────────────────────── Table.Call
```

- **CLI.** `addVerbCommands` (`root.go:303`) makes `slop <group> <short>` for each verb (a verb without a dot is top level), with a one-line group description from `groupShort` (`root.go:281`). `verbCommand` (`root.go:326`) gives each argument a string flag (bool flags accept a bare `--x`), positionals from `Pos`, and `--json` for all arguments at once; its `RunE` (`root.go:354`) merges `--json`, then positionals, then flags, converts by type (`convert`, `root.go:496`), and calls `client.Call` (or `CallStream` for `Stream` verbs, printing deltas on stderr). `delegate.new` gets `--secretFile` (`root.go:459`).
- **HTTP.** `pkg/doors/api/api.go:47` (`apiCall`) authenticates (token, or session with CSRF), labels the door (`cli` when the client sent `X-Slop-Via: cli` with a delegate), reads the body with `UseNumber`, and calls `Table.Call`; `{"result": …}` or `{"error": …}` with `Error.Status()`. `GET /api/v1/verbs` lists the table.
- **MCP.** `tools/list` lists `v.Tool()` for every verb `Table.Callable` lets the caller call (`pkg/doors/mcp/mcp.go:135-141`), plus the apps' verbs from `app.tools`; `Tool()` (`def.go:377`) renames `.` to `_` and marks `readOnlyHint` for read verbs. `tools/call` goes to `Table.Call`.
- **eval.** `runEval` (`pkg/commands/eval.go:31`) sends the program and the list of verb names to a worker process (`pkg/jseval`); `Scope` (`pkg/jseval/scope.go:73`) defines `slop.<group>.<short>(args)` there, and every call comes back over the worker protocol to `Table.Call` as the caller, marked `Through("eval")`.

### A traced flow: `slop docs set notes t1 --data '{"a":1}'`

1. `cmd/slop/main.go:12` → `cmds.Root()` (`root.go:36`) builds the tree, then cobra dispatches to the generated `docs set`.
2. Its `RunE` (`root.go:354`): `in = {}`; positionals fill `store`, `path` (`DocsSetIn` tags `slop:"pos=1"`, `pos=2`); `--data` is a `json` argument, so `convert` parses it to a map.
3. `client.Resolve(flagServer)` (`pkg/client/client.go:116`): loads `config.yaml` and the `.slop.yml` files for the current directory (`cliconfig.Load`), chooses the server (`ServerURL`, `client.go:149`: `--server`, `$SLOP_SERVER`, the configuration's default, the default in `credentials.json`), and the token (`$SLOP_TOKEN`, else the login stored for that URL).
4. `Client.Call("docs.set", in)` (`client.go:260`) → `Post("/api/v1/docs.set")` with `Authorization: Bearer …` and `X-Slop-Via: cli`.
5. Server: `apiCall` (`pkg/doors/api/api.go:47`) → `Table.Call` (`pkg/verbs/verb.go:259`): `gate` (effect `write` within the delegate's limits), `docs.set`'s action `doc.write` is on a store, so `Access.Decide(store notes, level view)` → `Req{Permit}`.
6. `Def.Verb`'s wrapper decodes into `DocsSetIn` (`pkg/commands/docs.go:295`) and calls the `Run` at `docs.go:58` → `writeDocs` (`docs.go:117`) → `applyDocs` (`docs.go:147`): `kernelEnv.open` (`env.go:114` → `Kernel.Open` → a second `Access.Decide`, finding 17), the app's db rules per path, then `s.Do(ctx, req.Permit, …)` (`docs.go:171`) writes in one turn.
7. The result `{count, rev, versions}` returns as JSON; the CLI decodes it with `UseNumber` and `printOut` (`cmd/slop/cmds/output.go:15`) prints YAML (or `-o json`, `-o table`). An error prints as `error: <code>: <message>` plus trace and `fix:` (`client.Describe`), exit 1.

### The CLI around the table

`Root()` (`root.go:36`) adds, besides the generated verbs: `serve`, `auth` (device login, `--local` approval through a local server's sign-in form, pairing, status, logout), `verbs` / `verbs tools`, `verb <name> --json` (verbs newer than the binary), the hidden `eval-worker`, `config`, `remote`, `alias`; then `addExtraCommands` (`extra.go:26`), which replaces some generated commands by local ones that read files or add steps (`eval`, `import docs|table|files|folder`, `store export --folder`, `ref move` without `--ifAt`, `files cat`) and adds `push`, `pull`, `dev`, `call`, `vendor`, `types`; then `addAppCommands` (`cmd/slop/cmds/appverbs.go:68`): `slop on` and one command per configured alias. `setupHelp` (`root.go:201`) installs Glazed's help system (the `pkg/doc` pages) and escapes cobra text for its markdown renderer.

A large share of `root.go` is error guidance added after agent test rounds: `strictGroups` (an unknown subcommand fails instead of printing help), `usageOnArgErrors`, a flag-error function that suggests camelCase flags and explains `--format`, the `elsewhere` and `suggestFor` maps, and in `main`, `RunUnknownAlias` (an unknown first word followed by a store is tried as an app's alias) and `Explain`.

### Which server, which token, which files

```text
--server <remote|URL>  >  $SLOP_SERVER  >  default: in config.yaml / .slop.yml / .slop.local.yml  >  "default" in credentials.json
token: $SLOP_TOKEN  >  credentials.json servers[<normalized URL>].token
```

- `~/.config/slop/config.yaml` (`$SLOP_CONFIG`): the user file, written by `slop remote` and `slop alias`. `.slop.yml` and `.slop.local.yml` in each directory from the git work-tree root down to the current one (`projectDirs`, `pkg/cliconfig/cliconfig.go:138`), nearer and `.local` winning, merged key by key (`merge`, `cliconfig.go:206`). Three keys: `default`, `remotes`, `aliases`; strict decoding.
- `~/.config/slop/credentials.json` (`$SLOP_CREDENTIALS`): one login per server URL (the delegate's secret and id), and a `default` (finding 8).
- `~/.config/slop/verbs/<host>_<port>-<hash>/`: the app-verb cache (`apps/<app>@<n>.json`, `stores/<store>`) and pinned aliases' copies (`installed/<alias>@<digest>.json`).

### App verbs

```text
 slop on t1 counter add coffee                          app.verb {store:t1, verb:"counter add", values:{…}}
   │ cmd/slop/cmds/appverbs.go runOn                       │ pkg/commands/appverbs.go runVerb
   │ appverbs.Fetch ── app.verbs (have: app@n) ──┐         │ verbSources (same code as app.verbs)
   │   cache verbs/<server>/apps/app@n.json      │         │ Cache.Get (jsverbs registry per app@n)
   │ appverbs.Execute: Scan → Glazed commands    │         │ appverbs.Run: Values (JSON → fields)
   │   → cobra tree "slop on t1 …" → parse flags │         │
   ▼                                             ▼         ▼
   appverbs.Invoker: fresh goja VM, require("slop") = Module(c, Board{t1})
   board().call / docs.get|query|set|update|rm / meta / me
   │ local: client.Client (HTTP, the person's token)     server: tableCaller → Table.Call as the caller
```

- An app lists verb files under `slop.verbs.include` in `app.json` (`pkg/apps/manifest.go:56`), optionally an `alias` and a `title` document. `app.verbs` (`pkg/commands/appverbs.go:112`) returns the files of the snapshot the store runs to anyone who may view the store; `have` lets the CLI skip the download when its cached `app@snapshot` is current (`Fetch`, `pkg/appverbs/appverbs.go:75`).
- `Scan` (`appverbs.go:170`) runs jsverbs over the sources (TypeScript compiled first), moves `index.js` verbs to the top, adds an "Arguments" block to help, and refuses field types that read files. `Execute` (`appverbs.go:319`) builds a fresh cobra tree whose words are `slop on t1` (or `slop ty Kitchen`), adds the Glazed commands, hides Glazed's own flags, maps `-o` to `--format`, and runs it.
- `Invoker` (`appverbs.go:487`) gives each run a new goja VM with only `require("slop")` and `console`; `board()` (`Module`, `appverbs.go:510`) is the one store on the command line.
- On the server, `app.verb` (`appverbs.go:116` in `pkg/commands`) runs the same function with JSON values, its `slop` calls going to the table as the caller; `app.tools` lists every app verb of the apps the caller's stores run as MCP tools named `<alias>_<words>`.
- **Aliases** (SLOP3-038) are entries of the configuration files, each bound to one remote: *follow* (`--app`: the verbs the named store runs), *pinned* (`store:<store>`: a copy installed under its digest, checked on every run), *folder* (a directory read on every run). `runAlias` (`cmd/slop/cmds/appverbs.go:198`) refuses a `--server` naming another server; a follow or pinned alias may name a store by its title (`resolveTarget`, `:283`). Without an alias, `slop <word> <store> …` still runs once through `RunUnknownAlias` (`:550`) and prints the `slop alias add` command.

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | wrong | medium | S | A global flag before `slop on` or an alias (`slop -o json on t1 …`) is taken as the store |
| 2 | wrong | medium | S | `Error.Status` answers 500 for codes it does not list: `app_error`, `actor_error`, `confirmation_required`, `failed_precondition`, `already_exists` |
| 3 | docs | medium | S | The tutorial and the reference describe aliases "learned" on first use; since SLOP3-038 nothing is learned and the "unknown command" shown never happens |
| 4 | docs | low | S | Title lookup is documented "among your stores of the app's type"; the code filters by app |
| 5 | docs | low | S | The effects table lists `stream` (not an effect) and omits `program` |
| 6 | docs | low | S | Stale details: `installed/pbx.json`, the cache "holds aliases", no `$SLOP_CONFIG`, `--server` help, "the CLI prints only code, message and trace", design doc §12.1 |
| 7 | legacy | medium | S | `migrateAliases` (old `aliases.json`) runs before every alias command and in the unknown-command path |
| 8 | legacy | medium | M | `credentials.json` keeps v2's format and fallbacks, and still holds a second default server that `slop config show` does not show |
| 9 | remove | low | S | `confirm.approve` is a CLI command and MCP tool that always refuses: only a browser session may call it, and only the auth door does |
| 10 | remove | low | S | `slop actor call` duplicates `slop call`; `pkg/verbs` carries an `actor.call`-only error message |
| 11 | remove | low | S | The untyped-verb path is dead: all 96 verbs are typed; `Args.B`, `Args.Strings` unused, `InputSchema`'s fallback unreachable |
| 12 | wrong | low | S | `slop verbs tools <unknown>` prints its error twice; the Glazed "Examples" template patch applies to no command |
| 13 | confusing | medium | M | "verb", "app verb", "commands", `appverbs` ×3, `board()`: the names do not say which is which; `pkg/commands`' package comment describes a finished migration as pending |
| 14 | refactor | medium | M | `pkg/commands` files do not match verb groups: `app.*` in three files, `store.show` in `mounts.go`, `log.*` in two |
| 15 | refactor | low | M | Server and CLI duplicate the app-verb plumbing: two source types, two glob matchers, two limit constants, two title readers, a hand-parsed `app.json` |
| 16 | complexity | medium | M | Two output stacks: built-in verbs (YAML default, own table, objects) and app verbs (Glazed: table default, boxed table, always lists), glued by `-o`→`--format` translation |
| 17 | complexity | low | M | Store access is decided twice per call: by `Table.Call` and again by `kernelEnv.open` in 48 places |
| 18 | confusing | low | S | Inconsistent names: `id` vs `store` in `store.*`, `--read-only` vs camelCase, `push <dir> --store` vs `pull <store> <dir>`, `--json` meaning two things |
| 19 | wrong | low | S | MCP loses the output schema of every pointer or map result (`confirm.approve`, `ref.ls`, `store.show`) |
| 20 | confusing | low | S | Platform code prints app-specific guidance: Grove's `lab whoami` after any app's claims, "Grove's adopt", `slop pb` |
| 21 | refactor | low | S | `pkg/verbs` holds non-table pieces (the confirmation book, schema→TypeScript) and a CLI-only global |
| 22 | confusing | low | M | 135 comments cite test rounds ("round g-3 G3-13", "SLOP3-026, P-8") with no way to look them up |
| 23 | complexity | low | S | `cliconfig.Load` uses Glazed's config plan only to list files it already discovers; `Candidates` walks again |

### 1. A global flag before `slop on` or an alias is taken as the store

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `slop on` and alias commands set `DisableFlagParsing: true` (`cmd/slop/cmds/appverbs.go:90`, `:106`), so cobra hands them every word after the root, including root flags typed before the command name. `takeFlags` (`appverbs.go:117`) removes `--server` and `--add-aliases` only. Verified: `slop -o json on t1 counter ls` → `error: no store "-o" on http://slop.localhost:37439 (give a store id; …)`; `slop -o json ty t1 counter ls` → `error: none of your tally stores … is called "-o"` (after a `store.ls` and a title read per store). The same commands with `-o json` after the store work. `RunUnknownAlias` (`:556-569`) already skips `-o`/`--output`, so the two paths disagree.
- **Suggestion:** Have `takeFlags` take `-o/--output` (and any other root persistent flag) wherever it appears and pass it on as the app verb's `--format`, as `outputAsFormat` does; one shared function for this and `RunUnknownAlias`.

### 2. `Error.Status` answers 500 for codes it does not list

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `pkg/verbs/verb.go:218-241` lists 15 codes and returns 500 for the rest. Codes produced and not listed: `app_error` (`pkg/commands/appverbs.go:219`, `:238`), `actor_error` (12 places in `pkg/actor`), `confirmation_required` (`pkg/registry/documents.go:267`, `pkg/doors/actors/agents.go:109`, `modules.go:168`), `failed_precondition`, `already_exists` (`pkg/doors/actors/modworkshop.go:133-161`). Verified: `POST /api/v1/app.verb {"store":"t1","verb":"counter boom"}` (a verb that throws) → HTTP 500 `{"code":"app_error"}`. Read only for the others. An app's own refusal or a confirmation the person must give is reported as a server fault, which monitoring counts and clients may retry; `02-cli-reference-guide.md:164-168` documents "500 otherwise" without saying these are included.
- **Suggestion:** Map each produced code deliberately (for example `app_error`/`actor_error` 422, `confirmation_required` 403, `failed_precondition` 412, `already_exists` 409), and add a test that greps or registers every code the verbs produce and fails on one `Status` does not know.

### 3. The alias docs describe the CLI before SLOP3-038

- **Category:** docs. **Severity:** medium. **Effort:** S.
- **Evidence:** `pkg/doc/tutorials/04-app-verbs.md:315-320`: "On a machine that has never run this app's verbs, the alias does not exist yet. One `slop on` teaches it: `$ slop ty t1 counter ls` / `error: unknown command "ty" for "slop"`". `02-cli-reference-guide.md:322-324`: "the CLI asks the server which app the store after it runs, and learns the alias then." Since SLOP3-038 aliases are added only on request (`offerAlias`, `cmd/slop/cmds/appverbs.go:343`, prints the command; `--add-aliases` adds). Verified: with no alias, `slop ty t1 counter ls` ran and printed `tally's verbs have the alias ty: slop alias add ty --app tally --remote http://slop.localhost:<port> (or slop on … --add-aliases)`, exit 0; nothing was written to `config.yaml`. The tutorial's later `slop ty t1 …` commands therefore work only through `RunUnknownAlias`, printing the hint each time. `41-using-app-verbs.md` describes the current behaviour correctly.
- **Suggestion:** Rewrite the tutorial's step 4 opening as `slop alias add ty --app tally` (or `slop on t1 --add-aliases …`), and the reference guide's paragraph as "runs it once and prints the `slop alias add` command".

### 4. Title lookup filters by app, not by type

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:** `04-app-verbs.md:137-143`: "`slop ty Pantry …` finds, among *their* stores of the app's `type` … Title lookup looks only at your stores of the app's `type` (without a type, at all your stores …), so give the app a `type`". `resolveTarget` (`cmd/slop/cmds/appverbs.go:305`) keeps `store.ls` rows with `m["app"] == a.App`; the type is not consulted. Read only.
- **Suggestion:** Say "among your stores that run the app"; drop the advice that a type is needed for the lookup (keep it for mounts, where it matters).

### 5. The effects table lists `stream` and omits `program`

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:** `02-cli-reference-guide.md:53-60` ("Each verb has an **effect**, shown by `slop verbs`": read, write, govern, stream). The effects are `read`, `write`, `govern`, `program` (`pkg/access/principal.go:191-195`); streaming is the separate `Verb.Stream`. Verified: `slop verbs -o json` shows read 42, write 43, govern 9, program 2 (`eval`, `app.verb`), and no `stream`.
- **Suggestion:** Replace the `stream` row by `program` ("runs other verbs, each checked as it runs; any credential may start it"), and mention streaming separately.

### 6. Smaller stale details in the CLI docs and help

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence (verified unless noted):**
  - `41-using-app-verbs.md:150` shows `installed/pbx.json`; the file is `installed/<alias>@<digest>.json` (`installedPath`, `cmd/slop/cmds/alias.go:269`; I got `installed/tyx@tree-7510a6d8316b.json`).
  - `02-cli-reference-guide.md:336`: `$XDG_CONFIG_HOME` holds "the cache of app verbs and aliases (`slop/verbs/`)"; aliases are in `config.yaml` now. The environment table (`:328-336`) has no `$SLOP_CONFIG`.
  - The root flag's help (`root.go:60`): "server origin (default: $SLOP_SERVER, then the default login)": it takes a remote name, and the configuration's default comes before the login's.
  - `02-cli-reference-guide.md:169-171`: "the CLI prints only code, message and trace, so call the verb from `slop eval` when you need `extra`": the CLI also prints `extra.fix` (`client.Describe`, `pkg/client/client.go:194`) and `slop eval` prints `extra.logs`.
  - `doc/design/slop-v3.md:1110`, `:1529` say the table "generates Glazed commands" and list verbs that do not exist (`store.fork`, `docs.batch`, `log.watch`, `step.*`, `link.new`); the built-in commands are plain cobra (read only).
- **Suggestion:** Fix each line; regenerate the reference guide's environment table from the code's `os.Getenv` calls.

### 7. `migrateAliases` and its callers

- **Category:** legacy. **Severity:** medium. **Effort:** S.
- **Evidence:** `cmd/slop/cmds/appverbs.go:455-515` moves `verbs/*/aliases.json` (the pre-SLOP3-038 store) into the user file and renames them `.migrated`. It is called at the top of `runOn` (`:141`), `RunUnknownAlias` (`:577`) and four `slop alias` subcommands (`alias.go:31`, `:62`, `:91`, `:336`): six calls, each a glob of the cache directory on every run. What exists only for it: the test `TestMigrateAliases` (`cmd/slop/cmds/alias_test.go:159`), the old-file part of `TestAliasesAreBoundToTheirServer` (`:90-109`), the comment in `RunUnknownAlias` ("The first command after an upgrade", `appverbs.go:575-576`), and the doc paragraph `06-cli-configuration.md:133-135`.
- **Suggestion:** Delete the function, its six calls, the tests and the paragraph. Anyone with an old `aliases.json` re-adds with one `slop alias add`.

### 8. `credentials.json`: v2's format, normalization fallbacks, and a second default

- **Category:** legacy (and confusing). **Severity:** medium. **Effort:** M.
- **Evidence:**
  - `pkg/client/client.go:21-25`: "The file keeps slop-computer v2's format, so v2's CLI (installed as slop2 during the cut-over) and this one share … (tok_… for logins made before delegates replaced tokens, dlg_… since)". Fields are `token`/`tokenId` though they hold a delegate's secret and id; `Version` (`:38`) is written as 1 and never read.
  - `Credentials.LoginKey` (`client.go:101`): "logins saved before SLOP3-038 kept the URL as it was typed"; `saveLogin` deletes such keys (`cmd/slop/cmds/auth.go:216-219`, "saved before URLs were normalized").
  - `ServerURL` (`client.go:149-168`) falls back to `credentials.json`'s `default`, documented as "logins made before remotes existed" (`06-cli-configuration.md:57`). But `saveLogin` still writes that default on the first login (`auth.go:222-224`), so a fresh machine uses it. Verified: after `slop auth login --server … --local …` on an empty config, `credentials.json` has `"default"` set, no `config.yaml` exists, and `slop config show` prints no `default` row although every command goes to that server. `slop remote default` writes the other one (`config.yaml`), and `auth logout` clears only the credentials one (`auth.go:357`).
- **Suggestion:** One place for the default: `config.yaml` (the first login writes `default:` there, or adds a remote named after the host). Make `credentials.json` secrets only, keyed by the normalized URL, with fields named `secret` and `delegate`; drop `Version`, `LoginKey`'s fallback loop, the dedupe in `saveLogin`, the fourth step of `ServerURL`, and the v2 comment.

### 9. `confirm.approve` can never succeed from the CLI or MCP

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence:** `pkg/commands/confirm.go:19` refuses any principal that is not a browser session; the CLI and MCP always call with a delegate or token. Verified: `slop confirm approve cfm_123` → `permission_denied: only you, signed in in a browser, may allow a confirmation; this call comes with a delegate …`. The only caller is the auth door's `/confirm` page, in process (`pkg/doors/auth/confirm.go:101`); `grep -rln 'confirm.approve' web apps pkg/doors` finds nothing else. MCP still lists `confirm_approve` as a tool (the gate allows `authz.Account`).
- **Suggestion:** Make it a function of the auth door (or of the confirmation book) instead of a verb; if it stays a verb, add a way to keep a verb off the CLI and MCP (for example a `Doors` field on `Verb`) and use it here.

### 10. `slop actor call` duplicates `slop call`

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence:** The `actor` group has one verb, `actor.call`; `callCmd` (`cmd/slop/cmds/extra.go:232`) is the same call with the action's arguments as the third word or `--json`. The two give `--json` opposite meanings, and generic code carries a hint for the generated one: `decodeArgs` in `pkg/verbs/def.go:122` special-cases `verb == "actor.call"`; `02-cli-reference-guide.md:291-297` explains the difference. Verified: `slop actor call t1 count '{"name":"tea"}'` → `accepts at most 2 arg(s)`; `slop call t1 count '{"name":"tea"}'` works. Other one-verb groups add a level for nothing: `confirm approve`, `explain can`, `guest sweep`, `preview url`, `sample run`, `server hosts`, `snap ls`.
- **Suggestion:** Keep the verb `actor.call` (HTTP, MCP, eval) and replace its generated command by `slop call` the way `addExtraCommands` already replaces `eval`; remove the special case from `pkg/verbs`. Consider folding one-verb groups into neighbours when names are next revised.

### 11. The untyped-verb path is dead

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence:** Every verb is built with `verbs.Def` (`grep -rn 'verbs\.Verb{' pkg cmd` finds only slice literals). Verified: `slop verbs -o json` shows `schema: typed` for all 96. Left over: `Args.B` (`pkg/verbs/verb.go:163`) and `Args.Strings` (`:179`) have no caller (`grep -rnE '\.B\("|\.Strings\("'` finds none, tests included); `Args.I` has one (`pkg/commands/docs.go:129`, a batch item that could be a typed struct); `Verb.InputSchema`'s branch for verbs without `Input` (`def.go:342-364`) cannot run; the `schema` column of `slop verbs` (`root.go:524-528`) and the comment "an untyped one has neither" (`verb.go:52-53`) describe a case that does not exist. (`deadcode` does not flag these methods because `Args` flows into interfaces.)
- **Suggestion:** Delete `B`, `Strings`, the fallback branch and the column; type `docs.set`'s `batch` items; keep `Args` as the wire map only.

### 12. Double-printed error; a template patch for nothing

- **Category:** wrong (low). **Severity:** low. **Effort:** S.
- **Evidence:** `fail` (`cmd/slop/cmds/root.go:580-583`) prints to stderr and returns the error, which `main` prints again. Verified: `slop verbs tools nosuch` → `no such verb: nosuch` then `error: no such verb: nosuch`. Separately, `setupHelp` rewrites Glazed's usage template so `## Examples:` becomes a code block (`root.go:209-210`), but no command sets `Example` (`grep -rn '\.Example\b\|Example =' cmd pkg` finds only that line).
- **Suggestion:** Return `fmt.Errorf` from the one caller and delete `fail`; delete the Examples replacement (keep the footer one, which works).

### 13. Names that do not say which "verb" is meant

- **Category:** confusing. **Severity:** medium. **Effort:** M.
- **Evidence:** Platform verbs live in `pkg/verbs` (machinery) and `pkg/commands` (the verbs themselves, called "commands"); app verbs live in `pkg/appverbs`, in `pkg/commands/appverbs.go` (the platform verbs `app.verbs`, `app.verb`, `app.tools` that serve them) and in `cmd/slop/cmds/appverbs.go` (`slop on`, alias resolution, the migration). `app.verb` is a platform verb that runs an app verb; `app.verbs` lists app-verb sources while `slop verbs` lists platform verbs. In app code the store is `require("slop").board()` and in Go `appverbs.Board` (a Pinboard term). `pkg/commands/commands.go:1-5` says it holds "commands that no domain owns yet … and move on to their domains (PR 2)", but SLOP3-010 is `Status: complete` with PR 2 checked (`ttmp/2026/11/03/SLOP3-010-…/tasks.md:5`); nothing moved except `sample.run`.
- **Suggestion:** Pick distinct words, for example "verbs" for the platform and "app commands" for an app's JavaScript (`pkg/appcmd`, `app.commands`, `app.run`, `slop on`), rename `pkg/commands` to say it holds the verbs (`pkg/verbs/builtin` or `pkg/verbset`), rename `board()` to `store()` (with no compatibility obligation, update `apps/`), and rewrite the package comment to say what is there now.

### 14. `pkg/commands` files do not match verb groups

- **Category:** refactor. **Severity:** medium. **Effort:** M.
- **Evidence:** `app.*` is split over `actors.go` (`app.logs`, `restart`, `trust`, `untrust`, `follow`, `modules`, `types`), `mounts.go` (`app.status`, `app.ls`) and `appverbs.go`; `store.*` over `stores.go`, `mounts.go` (`store.show`, `mounts.go:157`) and `data.go` (`store.export`); `log.show`/`log.wait` in `stores.go`, `log.system` in `people.go`; `import.files` in `files.go`, the other imports in `data.go`; `grant.*` in `stores.go`; `llm.*` and `secret.*` in `policy.go`; `snap.ls` and `ref.*` in `files.go`; `server.hosts` in `mounts.go`; `delegates.go` holds no verb. A newcomer looking for `app.status` reads three files first. `files.go` is 1,023 lines, `mounts.go` 753.
- **Suggestion:** One file per verb group, named after it (`app.go`, `store.go`, `log.go`, `ref.go`…), helpers next to their only user; this is mechanical with `gopls` moves.

### 15. Server and CLI duplicate the app-verb plumbing

- **Category:** refactor. **Severity:** low. **Effort:** M.
- **Evidence:** `commands.AppVerbsOut`/`AppVerbFile` (`pkg/commands/appverbs.go:54-75`) are field-for-field `appverbs.Source`/`File` (`pkg/appverbs/appverbs.go:46-65`), joined by a converter (`source`, `commands/appverbs.go:197`) on one side and a JSON round trip (`remarshal`) on the other; `matchesAny` (`commands/appverbs.go:411`) = `matchAny` (`pkg/appverbs/folder.go:93`); `maxVerbFiles`/`maxVerbBytes` (`commands/appverbs.go:36-37`) = `maxFolderFiles`/`maxFolderBytes` (`folder.go:21-22`, whose comment says they copy the other); `orNone` twice (`commands/appverbs.go:345`, `cmd/slop/cmds/appverbs.go:448`); `appVerbsEnv.title` (`commands/appverbs.go:254`) = `titleOf` (`cmd/slop/cmds/appverbs.go:529`). `FolderSource` (`folder.go:29-57`) decodes `app.json` with its own anonymous struct instead of `apps.Parse` (`pkg/apps/manifest.go:87`), so a folder alias accepts an `include` list the server would refuse (empty, over 16, `..`). Read only.
- **Suggestion:** Let `app.verbs` return `appverbs.Source`; export one set of limits and one matcher from `pkg/appverbs`; parse folders with `apps.Parse`.

### 16. Two output stacks

- **Category:** complexity. **Severity:** medium. **Effort:** M.
- **Evidence:** Built-in verbs print through `printOut` (`cmd/slop/cmds/output.go:15`): YAML by default, `-o table` a tab-aligned table with lead columns and nested objects spread, objects as objects. App verbs print through Glazed (`appverbs.Execute`, `pkg/appverbs/appverbs.go:339`): table by default, a boxed table, `--format json` always a list. Glue: `outputAsFormat` (`appverbs.go:263`) rewrites `-o` to `--format`, `noteLists` appends `ListNote` to every row verb's help (`:384-404`), `hideGlazedFlags` hides four Glazed flags (`:247-258`), the root's flag-error function special-cases `--format` (`root.go:66-69`), and `41-using-app-verbs.md:113-118` explains the difference. Verified: `slop store ls -o table` and `slop ty t1 counter ls -o table` render differently, and the defaults differ (YAML versus table). The design doc (`doc/design/slop-v3.md:1110`) intended Glazed for both.
- **Suggestion:** One renderer for both: either build-in verbs become Glazed row commands (objects as one row, as app verbs do) or app verbs return values that `printOut` renders (with `output: "text"` kept). The second is smaller: Glazed then only parses app-verb flags.

### 17. Store access is decided twice per call

- **Category:** complexity. **Severity:** low. **Effort:** M.
- **Evidence:** `Table.Call` decides the action's floor on the verb's store and passes the permit (`pkg/verbs/verb.go:268-285`); then nearly every `Run` calls `kernelEnv.open` (`pkg/commands/env.go:114`), which calls `Kernel.Open` → `Access.Decide` again (`pkg/kernel/open.go:23`) to get the `*store.Store` and the level. `grep -c 'e\.open(\|\.open(ctx'` over `pkg/commands` counts 48 calls. Two decisions per call cost grant and audience lookups twice, and a reader must check that the two agree (the first is made with the verb's effect, the second with a level and a label). Read only.
- **Suggestion:** Let `Table.Call` open the store it decided on and put it (and the decision's level) in `Req`; `Run` uses `req.Store`. Verbs that need a different level than the floor (admin for `app.logs`) declare it in their action.

### 18. Inconsistent argument and flag names

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence (verified):**
  - `store.meta`, `store.rm`, `store.type`, `store.export` take `id`; `store.show` and every other verb take `store` (`StoreArg: "id"` exists for this, `pkg/commands/stores.go:93`, `:119`, `data.go:48`). `slop store show --json '{"id":"t1"}'` → `invalid_argument: store.show needs store`.
  - `slop eval --read-only` (`extra.go:226`) while the verb's argument is `readOnly` and the root's own hint says "slop's own flags are camelCase: --dryRun, --canDelegate" (`root.go:70`); `slop eval --readOnly` → `unknown flag: --readOnly`. `serve --admin-email` is kebab too.
  - `slop push <dir> --store <s>` (`extra.go:98`) but `slop pull <store> <dir>`; `slop import docs <file> --store --coll` (flags only) while generated verbs take the store first.
  - `--json` is the verb's arguments everywhere except `slop call`, where it is the action's (`extra.go:275`).
- **Suggestion:** Rename `id` to `store` in the `store.*` inputs and drop `StoreArg: "id"`; use camelCase everywhere (`--readOnly`); make `push` take `<store> <dir>` like `pull`, or both default the store from the folder; give `slop call`'s action arguments `--args` as `actor call` has.

### 19. MCP loses the output schema of pointer and map results

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `outputSchema` wraps any nilable result in `oneOf: [schema, {type: null}]` (`pkg/verbs/def.go:195-199`), and `Verb.Tool` keeps an output schema only when its top-level `Type` is `"object"` (`def.go:380-383`). Verified from `GET /api/v1/verbs`: `confirm.approve` (returns `*verbs.Confirmation`) has `{"oneOf":[{"properties":…},{"type":"null"}]}`, `ref.ls` (a map) and `store.show` likewise; `slop verbs tools` shows no output schema for them. 32 of 96 tools have none (most are lists, which MCP structured output cannot carry).
- **Suggestion:** Do not make the root nullable (a verb's result is never `null` on success), or unwrap a top-level `oneOf[object, null]` in `Tool()`.

### 20. App-specific guidance in platform code

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `pairedSummary` prints, for each app a delegate has claims for, "(the app reads them: slop help <app>; Grove: slop grove <lab> lab whoami)" (`cmd/slop/cmds/auth.go:416`), so a delegate with Pinboard claims is told about Grove. `explain.can`'s fix mentions "an app's own rule (Grove's adopt)" (`pkg/commands/access.go:153`); `slop on` errors use `slop pb` as the example (`cmd/slop/cmds/appverbs.go:159`, `:624`). `auth.go:420` copies the text of `commands.Conduct` (`pkg/commands/people.go:417`) with "you" instead of "the agent". Read only.
- **Suggestion:** Drop the Grove sentence (or let the app declare its own "whoami" verb in `slop.verbs`); use neutral examples; derive the pairing text from `Conduct`.

### 21. `pkg/verbs` holds things that are not the table

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** The package comment says "the machinery only" (`pkg/verbs/verb.go:1-5`), but `confirm.go` is the in-memory confirmation book for governance changes (used by `pkg/registry`, three doors and `pkg/commands`), and `typescript.go` turns JSON Schemas into TypeScript (used by `pkg/actor/types.go` and `pkg/doors/actors/modtypes.go`). `verbs.Default` (`verb.go:91`) is a package global used only by `cmd/slop`.
- **Suggestion:** Move confirmations next to governance (`pkg/policy` or their own package), the TypeScript generator to a `pkg/tsgen`, and `Default` into `cmd/slop/cmds`.

### 22. Comments cite test rounds without a way to find them

- **Category:** confusing. **Severity:** low. **Effort:** M.
- **Evidence:** `grep -rnoE 'round [a-z]+-?[0-9]+|round [0-9]+|SLOP3-0[0-9]+|persona'` over my packages counts 135 references, such as "round g-3 G3-13: it put parent in at" (`root.go:378`), "SLOP3-026, P-8", "round js-2". They explain why code exists by the session that prompted it, not what it guarantees, and the codes are not defined anywhere a reader of the code would look.
- **Suggestion:** State the behaviour the code guarantees; keep at most the ticket id (whose directory is findable under `ttmp/`); move round codes to the tickets.

### 23. `cliconfig.Load` uses a framework to list two kinds of file

- **Category:** complexity. **Severity:** low. **Effort:** S.
- **Evidence:** `Load` (`pkg/cliconfig/cliconfig.go:158-180`) builds a Glazed `config.Plan` whose two sources' `Discover` functions return the files the package already found (`found`, `projectFiles`), then reads each file with its own strict YAML decoder; `Candidates` (`:120`) walks the same directories again for `slop config paths`. The plan adds ordering and path de-duplication only. Read only.
- **Suggestion:** One function returning the ordered candidate list, used by both `Load` and `Candidates`; drop the Glazed dependency here.

## What a newcomer needs

- **A glossary entry for "verb" versus "app verb"** (and "board" = store, "door" = a way in, "effect" versus "action"). I needed the code to tell `app.verbs`, `app.verb`, `slop verbs` and `slop on` apart.
- **"Adding a platform verb", as a checklist.** None of the pages says it. What I pieced together: write `XxxIn`/`XxxOut` structs with `json`, `slop:"pos=N"` and `jsonschema_description` tags; add a `verbs.Def[XxxIn, XxxOut]{Name, Doc, Action, Effect, StoreArg, Run}` to the group function of `pkg/commands/<file>.go` (which file is finding 14); choose `Action` from `pkg/authz/actions.go` and `Effect` (read/write/govern/program); use `req.Permit` for writes; return `verbs.Errf(code, …)` with a code `Error.Status` knows (finding 2); add a group line to `groupShort` (`cmd/slop/cmds/root.go:281`) for a new group; the CLI, HTTP, MCP and `eval` follow automatically; tests go in `pkg/commands` or `pkg/host`.
- **The CLI's verb list is compiled in.** A CLI older than the server lacks new commands; `slop verb <name> --json …` reaches them. A developer changing a verb's arguments must rebuild the CLI too.
- **How a call is checked**, in one place: the gate (`access.Allowed`), the store floor (`Table.Call`), then what `Run` checks (db rules, the actor's `requires`). `slop help access-control` explains the outcome; nothing explains the code path.
- **Which server and token a command uses**, including the two defaults (finding 8). `slop help cli-configuration` is good on files and precedence; it should add `credentials.json`'s default honestly.
- **Where app verbs run.** Locally in the CLI for `slop on`, on the server for `app.verb` and MCP; the same code; different limits (a 4-minute timeout on the server, `pkg/commands/appverbs.go:45`).
- **Pages that already do this well:** `slop help cli-reference-guide` (the grammar of every command: positionals, flags, `--json`, output, errors, exit status) is accurate apart from findings 3, 5, 6; `slop help cli-configuration`; `slop help using-app-verbs` (current on aliases and the cache); `slop help app-verbs` for writing verbs (apart from findings 3 and 4, and "There is no local runner" at `04-app-verbs.md:408`, which a folder alias now is).

## Open questions

- Can the two access decisions of finding 17 disagree (the floor decided with the verb's effect and `StoreArg`, `open`'s with a level only)? I found no case, but did not prove it.
- `app.verb` runs an app's JavaScript in the server process for up to 4 minutes per call, with no per-caller concurrency or rate limit, while `eval` has slots per credential and person, a worker process and a memory limit (`02-cli-reference-guide.md:246-256`). Any viewer of a store may call it. Is that intended, given that actors run app code in process too?
- Should the CLI build its commands from the server's `GET /api/v1/verbs` (cached per server, as app verbs are) instead of the compiled-in list? It would remove `slop verb`'s reason to exist and let the CLI stop linking every server package to list verbs, at the cost of a fetch.
- `slop pull` writes the store's files but never deletes local files the store no longer has, while `slop push` deletes remote files the folder lacks. Intended (pull is "write into a folder") or an asymmetry to document?
- Is any client relying on HTTP 500 for `actor_error` or `confirmation_required` (the page runtime, the office UI)? Finding 2's fix depends on it; I did not read the frontends.
