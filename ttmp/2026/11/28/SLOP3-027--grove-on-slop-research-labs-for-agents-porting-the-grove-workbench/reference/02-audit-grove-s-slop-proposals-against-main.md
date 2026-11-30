---
Title: 'Audit: Grove''s slop proposals against main'
Ticket: SLOP3-027
Status: active
Topics:
    - apps
    - agent
    - bench
    - runtime
    - llm
    - architecture
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/local/grove-on-slop-research-labs.md
      Note: the design doc audited (Part A, sections 3-7; skim of 15 and 17)
    - Path: pkg/commands/eval.go
      Note: the eval verb that already exists (in-process goja, sync, read-only check on Scope)
    - Path: pkg/access/check.go
      Note: level() and kindCap, where delegate ceilings belong
    - Path: pkg/identity/sessions.go
      Note: tokens today (CheckTokenGrant, CreateToken, TokenBySecret, RevokeToken)
    - Path: pkg/actor/manager.go
      Note: VisitorOf, the one place the actor's visitor is built from a principal
    - Path: pkg/doors/actors/modules.go
      Note: actAs rebuilds a principal from the visitor's person id (delegate limits would be shed)
    - Path: pkg/doors/mcp/mcp.go
      Note: mcpPrincipal and tools/list (already filtered by Callable)
ExternalSources: []
Summary: "Section-by-section audit of the Grove design doc's slop proposals (Part A, sections 3-7) against origin/main 033edba: what exists, which claims about today are wrong or stale, the gap and its size, risks, and a recommended minimum for a first Grove."
LastUpdated: 2026-11-28T01:30:00-05:00
WhatFor: "Deciding which of Grove's slop proposals to build, in what order, and which claims in the design doc to correct."
WhenToUse: "Before planning or reviewing the platform track (P1-P3) of SLOP3-027."
---

# Audit: Grove's slop proposals against main

## Goal

The Grove design doc (`sources/local/grove-on-slop-research-labs.md`, written 27 Nov) proposes five groups of slop features in Part A (sections 3 to 7). This audit checks each proposal against `origin/main` at `033edba` (identical to the local `main` checkout): what exists today, whether the doc describes today correctly, what is left to build, what it overlaps or endangers, and a recommendation. It ends with the smallest slop work a first useful Grove needs.

"Doc L123" means line 123 of the design doc. Code citations are `path:line` at `033edba`. Sizes: **S** is up to a day or two, **M** about a week, **L** more. Anything under **View** is the auditor's opinion.

## Context

Three things on main change how Part A reads.

1. **The eval verb already exists.** `eval` (`pkg/commands/eval.go:25-33`, registered at `pkg/commands/commands.go:49`) has been on main since P1 (commit `9f454de`, 1 Nov). It runs a function body on the server with every verb in scope as `slop.<group>.<verb>(args)`, each call checked as the caller with `Via = "eval"` (`eval.go:41`). It is reachable through every door: the CLI `slop eval -e|-f` (`cmd/slop/cmds/extra.go:168-228`), `POST /api/v1/eval`, and the MCP tool `eval`, which the MCP door lists automatically. SLOP3-024 added TypeScript (`ts`). It is documented in `pkg/doc/topics/02-cli-reference-guide.md:202-241`. The doc presents `js.eval` as **Proposed** and never mentions this verb.
2. **The jsverbs leak in section 7.1 is already fixed upstream.** go-go-goja commit `833edd5` ("Require explicit jsverb command metadata", 9 Jun 2026) is in the pinned version (`go.mod:13`, `v0.10.8-0.20261108231830-9d7ede7027c7`). There, `finalizeVerbs` iterates only over `__verb__` metadata (`go-go-goja/pkg/jsverbs/scan.go:411-433`). I scanned Pinboard's verbs through `appverbs.Scan` (an overlay test, so no file in the tree changed). The result is 11 verbs, of which `coll` has only `ls`, `query` and `insert`. There is no `coll condition` and no `coll value`.
3. **The existing eval has two bugs that matter for agents.** I confirmed both with an overlay host test, `TestAuditEvalReadOnlyAppVerb`:
   - `--read-only` checks `v.Scope != verbs.Read` (`eval.go:80`). `app.verb` has `Scope: Read, Effect: Write` (`pkg/commands/appverbs.go:116`). So a read-only eval wrote a Pinboard clip through `slop.app.verb({verb: "clip add", …})`, and `clip ls` listed the clip afterwards.
   - `eval` declares no `Effect`, so `Def.Verb()` defaults it to `read` (`pkg/verbs/def.go:94-98`). Its MCP tool is therefore advertised with `readOnlyHint: true` (`def.go:387`), even though the program can write.

Other unmerged work matters to some proposals without being audited here. PR #55 (`origin/task/slop3-024-types`) adds four things: typed actions (an `args` JSON Schema checked before `run`, `pkg/actor/argschema.go`), `app.types` / `slop types`, `pkg/apptypes/actor.d.ts` (which declares `Visitor`, with `TestActorTypesDrift`), and a JSON Schema to TypeScript converter (`pkg/verbs/typescript.go`).

The bench has its own eval, which is separate from the server verb. It is a browser QuickJS sandbox with a declared host API table, transactions and a generated API guide (`web/bench/src/agent/sandbox.js`, `agent/eval.js`; SLOP3-023 Impl 5). Grove's page assistant (section 13) is closer to that eval than to the server verb.

## Quick Reference

### Section 3: `js.eval`

| Proposal | Today (origin/main) | Doc's claim about today | Gap (size, packages) | Risks / conflicts | View (opinion) |
| --- | --- | --- | --- | --- | --- |
| 3.2 A new verb `js.eval` {code, store, readOnly, timeoutMs, args} → {value, text, logs, calls, writes, ms} | `eval` {source, args, readOnly, ts} → {result, logs} (`eval.go:25-33`, `:229-234`). `Scope: Read`, `Action: authz.Program` ("eval and imports: each step is checked as it runs", `pkg/authz/actions.go:39`). Fixed 60 s timeout (`eval.go:21`, `:104`), up to 1000 log lines. | **Stale/wrong.** Doc L150 and L156 present the verb as new and cite only `app.verb` as prior art. Doc L192 proposes `Action: authz.Account`, but `authz.Program` exists for exactly this. | Extend `eval` instead of adding a second verb: add `store`, `calls`/`writes`/`ms`, and an optional `timeoutMs` (≤ 60 s). **S** (`pkg/commands/eval.go`). Renaming it to `js.eval` would break the shipped CLI, MCP tool and help page. | Two eval verbs would drift apart. Naming a `js.reference` sibling inside an `eval` group collides with how the scope is built: `slop.eval` is set as a function when group equals name (`eval.go:89-92`). | **Change:** keep the name `eval` and the `source` field, and add the fields. Give the reference verb a name that does not collide (e.g. `reference`). |
| 3.2 `Effect: EffectWrite` | No effect is set, so it defaults to `read`, and MCP advertises `readOnlyHint: true` (`def.go:94-98`, `:387`). Confirmed in the test. | Not discussed. | Set `Effect: verbs.EffectWrite` on `eval`. **S**. | MCP clients may auto-approve tools marked read-only. | **Do now.** It is a bug today. |
| 3.3 Scope: `slop` proxy with suggestions, `store`, `app`, `console`, `yaml`; async wrapper | `slop` is a plain object of every verb except `eval` (`eval.go:64-101`), plus `args` and `console`. The wrapper is the synchronous `(function(){…})()`, which keeps line numbers aligned with the source (`eval.go:110`). The help page says top-level `await` is a syntax error (`02-cli-reference-guide.md:221-223`, `:312`). There is no `store`. | Partly. Doc L206 lists `get/query/set/update/rm` on `store`, but the board object has them under `store.docs.*` (`pkg/appverbs/appverbs.go:432-486`). | Async wrapper: **S**. goja drains promise jobs after `RunScript`, and synchronous native calls inside `async` still work, so existing programs keep running. Update the help page and the troubleshooting row. `store` = `boardObject` over a Caller: **S**, since it already takes a `Caller` interface (`appverbs.go:40-42`). Proxy with "did you mean": **S**. | Read-only checks the **Scope**, not the Effect (`eval.go:80`), so it can be bypassed through `app.verb` (confirmed). The doc's pseudocode L263 uses `Effect`, which is right. | **Keep.** Fix the read-only check to use `Effect != read` now. |
| 3.4 Worker processes (`slop eval-worker`, `RLIMIT_AS` 512 MiB, NDJSON RPC to the parent, pool of 4) | None. Eval runs in-process in the server's goja (`eval.go:38`). No rlimit or subprocess code anywhere (grep `Setrlimit\|eval-worker`: none). | Correct about goja (no memory limit, `vm.Interrupt` used by app verbs at `appverbs.go:395`). Wrong framing: doc L229 calls the risk "not acceptable for code any signed-in caller sends", but that code is already accepted today. | New `pkg/jseval` (protocol, pool, runtime setup), a hidden `slop eval-worker` subcommand, and the parent loop in `pkg/commands/eval.go`. **M–L**. | The memory bomb is a live DoS on main for anyone with a session or a read token. `RLIMIT_AS` and the Go runtime: 512 MiB of address space is usually enough, but pair it with `debug.SetMemoryLimit` in the worker, or use a cgroup in production. Unspecified: clearing the env and fds the worker inherits (secrets and paths), Go-level state shared across reused workers, and cold-start latency (doc 16.4 says to measure it). | **Keep, and prioritise it apart from Grove.** It hardens a verb that has already shipped. |
| 3.5 `slop eval --local` | None. `slop on` already runs app verbs in the CLI (`appverbs.Invoker`, `appverbs.go:387-407`). | Correct. | Refactor `runEval` to call verbs through a `Caller` (`tableCaller` on the server, `client.Client` in the CLI) and share the scope setup. **S–M** (`pkg/commands/eval.go`, `cmd/slop/cmds/extra.go`). | None worth noting. | **Defer.** Useful for long imports, but not on Grove's critical path. |
| 3.6 Doors: `slop eval -c/-f/--store/--read-only/--local`, MCP description override | `-e/--expr`, `-f` (`-` reads stdin), `--args` JSON, `--read-only`, `--ts` (`extra.go:223-227`). MCP lists `eval` with its one-line `Doc` (`mcp.go:136-143`). | Doc L283 uses `-c`, but the shipped flag is `-e`. | `--store` **S**. MCP description override map **S** (`pkg/doors/mcp`). | Renaming the flags would break documented usage. | **Keep** `-e`. Add `--store` and the override. |
| 3.7 Errors with code/message/extra, uncaught → `{name, code, message, line}` | Verb errors are thrown as an `Error` with `.code/.trace/.extra` (`eval.go:127-141`). An uncaught error keeps the verb's code, with logs in `extra` (`eval.go:144-171`). | Not mentioned. The "wrapper's two lines are subtracted" (L293) is unnecessary, since the current wrapper keeps line numbers aligned. | Add `line` and the `calls` list. **S**. | — | **Keep** (mostly done). |

### Section 4: delegate tokens

| Proposal | Today | Doc's claim about today | Gap | Risks / conflicts | View (opinion) |
| --- | --- | --- | --- | --- | --- |
| 4.1 What exists | The `tokens` table is as the doc says (`pkg/sysdb/migrations/001_init.sql:26-35`). The latest migration is `012_app_module_config.sql`. `CheckTokenGrant` and `CreateToken` are in `pkg/identity/sessions.go:130`, `:157`. `token.new` takes only `--days` (0–366, 0 = never expires, `sessions.go:131-133`). | **Correct but incomplete.** Not mentioned: a token can already mint more tokens through `token.new`, with up to its own scopes and *no expiry* (`pkg/commands/people.go:41-71`). Those tokens are independent roots, so revoking the original leaves them alive. `token.rm` can also revoke any token of the same person (`people.go:84`). | — | Today a compromised agent token can persist by minting itself a non-expiring sibling. | Add this to the threat table (doc §15). |
| 4.2 Data: `parent`, `stores`, `max_level`, `can_delegate`, `claims` columns; `dlg_` ids | None (no `delegate` or `dlg_` anywhere in `pkg/`). The v3 design planned `max_level` and a store list on agent tokens (`doc/design/slop-v3.md:787`) and a separate `delegates` table (`slop-v3.md:1643`). | Correct ("None of it is in the code"). | Migration `013_…`, `scanToken`/`Token` fields, expiry in hours rather than days. **S**. | Mixing `tok_` and `dlg_` rows in one table is fine. The v3 design's separate table is superseded, so record that decision. | **Change: split it.** P2a adds `stores` and `max_level` to *every* token plus hour expiry (`token.new --stores lab-cw --max-level interact --expires 4h`). P2b adds `parent`, `can_delegate` and `claims`. |
| 4.3 Narrowing rules (refuse rather than cut, no admin scope, named stores, ≤ 30 days, depth ≤ 4, ≤ 500 children) | None. | — | `checkDelegate` in `pkg/identity` with table tests. **M** (together with 4.4). | Claims are opaque to the kernel, so each app must intersect them along the chain. That is easy to get wrong in app code. | **Keep** (P2b). |
| 4.4 Resolving: ancestor walk, `Effective`, cache invalidated by system-log entries | `TokenBySecret` is called at **two** sites: the main host (`pkg/doors/web/web.go:48`) and API mounts (`pkg/doors/pages/apitoken.go:31`). Each copies kind, token id and scopes onto the principal. There is no cache, so revocation takes effect on the next request. | Partly. "Every request with a token runs `TokenBySecret`" is true, but the doc does not say that there are two resolution sites. | `Resolve` used at both sites, plus `Principal.Delegate`. **S–M** (`pkg/identity`, `pkg/access`, `pkg/doors/web`, `pkg/doors/pages`). | A cache invalidated "by system log entries" is a new mechanism. sysdb already has an epoch for exactly this (`pkg/sysdb/sysdb.go:46-50`: a decision holds while the epoch is unchanged). Four indexed primary-key lookups may not need a cache at all. | **Keep.** No cache at first, or one keyed on `Sys.Epoch()`. |
| 4.5 Permission check: delegate cut "at the end of `level()`"; account-verb table | `level()` takes the max over sources, then the min over ceilings (`kindCap`, `pkg/access/check.go:167-224`, `:226-240`), and documents "no source can skip a ceiling". `store.ls` lists `VisibleStores` without filtering by level (`pkg/kernel/visible.go:11`, `pkg/commands/stores.go:23-63`). Non-store verbs are `authz.Account`/`StoreCreate`/`Program`/`Platform`: `whoami, token.*, explain.can, llm.usage, app.tools, store.ls, store.new, confirm.approve, sub.show, billing.*, sample.run, eval, import.folder, server.hosts, mount.ls, app.ls`. | The table (L438-447) names verbs that do not exist (`store.fork`, `approve.*`, `step.*`). It misses `sample.run` (LLM spend as the person), `billing.*`, `sub.show`, `import.folder` and `eval` (Program). | Ceiling: **S**. Account-verb rules in `verbs.callable` (`pkg/verbs/verb.go:326-345`): **S**. `VisibleStores` filter: **S**. **Rebuilding principals from the visitor: M** (see Risks). | **Not in the doc, and the most serious finding.** Trusted modules rebuild the caller from the visitor's person id: `actAs` → `PersonAs(person)` keeps only the token's scopes (`pkg/doors/actors/modules.go:188-210`). `use('platform')` acts as `PersonAs(v.Payer)` with the full authority of the person (`pkg/doors/actors/platform.go:33-48`). A delegate's store and level limits would be dropped there. An agent limited to `lab-cw` that calls an action whose app uses `workshop`/`system`/`platform` would act as its whole person. Page views keep only the person, but `embed` already refuses tokens (`pkg/doors/pages/embed.go:131-133`), which covers delegates. | **Change:** apply the limits as a ceiling next to `kindCap`. Make delegates default-deny on every non-store action, with an allowlist (whoami, store.ls, token.* on its own subtree, eval, app.tools, app.verb). Carry the token id and limits through `Visitor` into `actAs` and `platform`, and test both. |
| 4.6 Verbs: `token.delegate`, `token.ls --tree`, cascading `token.rm`, `token.rotate`, `token.narrow` | Only `token.ls/new/rm` (`people.go:28-90`). | — | `token.delegate` plus the recursive revoke: **S–M**. `rotate` and `narrow`: **S** each. | `token.ls` would need to show a delegate only its own subtree. | **Keep** `delegate`, `ls --tree` and the cascading `rm`. **Defer** `rotate` and `narrow` (re-minting does the same job). |
| 4.7 Minting through an app needs a person (`EffectGovern`, secret withheld, one-time reveal) | The governance confirmation exists only on the trusted-module path (`modules.go:154-170`). Confirmations live in memory for 2 minutes, keyed by person, view and argument hash (`pkg/verbs/confirm.go:16-74`). Trusted modules are `system` and `workshop` only (`pkg/apps/manifest.go:84`). | Correct about the mechanism. | Which module would expose `token.delegate` is unspecified. `system` would hand Grove people, grants and secrets. Needs a new narrow module (e.g. `tokens`), a one-time reveal stored with the confirmation, and shell UI. **M–L**. | Approvals for CLI and MCP calls have an empty view, so an approval made for one caller matches any same-person call with the same arguments for 2 minutes. Key it by token too. | **Defer** to G3 (page assistant). The CLI and MCP paths need none of this. |

### Section 5: the caller in the actor

| Proposal | Today | Doc's claim about today | Gap | Risks / conflicts | View (opinion) |
| --- | --- | --- | --- | --- | --- |
| 5.1 What the actor sees | `Visitor` {id, name, audience, level, guest, subscribed, llm}. `Payer`, `Scopes` and `View` are `json:"-"` (`pkg/actor/actor.go:40-57`). `Seen` drops `name` without the `profile` scope (`:789-800`). `ctxObject` sets `visitor`/`principal`, and `event` {kind, name, late} but no `via` (`:803-811`). The event's `via` is `"page"` for page RPCs (`pkg/doors/pages/actors.go:58`), `p.ViaLabel()` for `actor.call`, e.g. `cli:tok_…` or `mcp:tok_…` (`pkg/commands/actors.go:55,75`), `store:<id>` for calls between stores (`pkg/actor/modules.go:712`), and `activate`/`reactor`/`alarm`. | **Correct.** Detail it omits: the event's `via` already carries the token id for CLI, MCP and eval calls. App verbs already get `board().via` (`appverbs.go:376`). | — | — | — |
| 5.2 `ctx.visitor.via` {door, kind, token, tokenName} | None in actors. `VisitorOf` is the one place a principal becomes a visitor (`pkg/actor/manager.go:375-403`). The principal has `TokenID` but no token name (`pkg/access/principal.go:21-32`). | — | Add `Via`/`Kind`/`TokenID`/`TokenName` to `Visitor`, filled in `VisitorOf` and set in `ctxObject`. Add `TokenName` on the principal when the token is resolved. Declare it in `actor.d.ts` (PR #55's drift test). **S**. | `door` is not trustworthy: `cli` comes from a client-sent `X-Slop-Via` header (`pkg/doors/api/api.go:54-56`, `pkg/client/client.go:148`). Only `kind` and `token` are derived on the server. The doc's door list also lacks `office` (sessions through `/api/v1`, `api.go:43`) and `app:<app>` (module calls). | **Keep, and build it first.** It is the minimum Grove needs for attribution. Document that `door` is informational only. |
| 5.2 `ctx.visitor.delegate` {id, name, chain, claims, maxLevel, expires} | None. | — | **S** once P2b exists. | — | **Keep** (P2b). |
| 5.3 Claims namespaced by app id or store type | None. | — | **S**. | Keying by type: two apps that declare the same `type` (a fork such as `grove-dev`) both see the claims. Admins control app code, so this is acceptable, but say so. | **Keep.** Prefer keying by app id, with type as an explicit opt-in. |
| 5.4 `personOnly` pattern | — (app code). | — | App-side only. | A session does not prove a human clicked: the page's own `agent` capability (SLOP3-025) acts through the person's session too. The doc covers this with a tag in Grove's page (§13.4). | **Keep.** Default to *sessions only* for `adopt` (open question 4 in 17.3), because the residual risk the doc names is a coordinator holding the person's token. |
| 5.5 Log attribution | `Who.Via` (`pkg/store/turn.go:15-23`, whose comment already lists `eval:<tok>`). `ViaLabel` appends the token id (`principal.go:63-71`). Actor turns log `ev.via` (`actor.go:582`). | **Correct.** | Delegates need no new columns. | — | **Keep** (free). |

### Section 6: apps export a JavaScript API

| Proposal | Today | Doc's claim about today | Gap | Risks / conflicts | View (opinion) |
| --- | --- | --- | --- | --- | --- |
| 6.2 Manifest `slop.api` {js, doc, types} | `Slop` has reads, fetch, secrets, platform, modules, verbs and imports. There is no `api` (`pkg/apps/manifest.go:32-40`). Unknown fields are ignored, not refused. v3 reserves `slop.api` as a Markdown path (`slop-v3.md:406`, `:414`, `:1716`). | **Correct.** "`app.verbs` already returns it with every file it requires" (L601) holds only for files that the `include` globs also match. `app.verbs` does not follow `require()` (`pkg/commands/appverbs.go:163-195`). | Field and validation: **S** (`pkg/apps`). | Overlap: an app can already ship `lib/*.js` in `slop.verbs.include`. Its verbs are reachable through the CLI and as MCP tools (`app.tools`). | **Keep, small.** |
| 6.3 Module contract `create(store, env)`, bound as `app` in eval | None. Server app verbs run in a fresh goja whose only module, `slop`, exposes just `board()` (`appverbs.go:410-422`). | **Stale rationale.** L619 says the wrapping closure is needed because jsverbs turns public top-level functions into commands. Not true since go-go-goja `833edd5` (see Context). | `require()` over the API files plus `create(store)` inside the worker: **S–M** (`pkg/jseval`, reusing `appverbs.Cache`). | **Trust expansion the doc does not mention.** In one goja realm the app's library can reach the global `slop` proxy, i.e. every verb as the caller on every store. Today an app verb can reach only its own board. Either load the API in a scope without `slop`, or state that loading `app` grants app code the caller's full eval scope. | **Keep**, but close or document the realm issue. |
| 6.4 `js.reference {store?}` (scope + API.md + .d.ts) | None on the server. The bench generates an API guide from its declared host-API table (SLOP3-023 Impl 5). PR #55 adds a JSON Schema → TS converter and action `args` schemas. | — | The generator from `Verb.Input`/`Doc` filtered by `Callable`: **S–M**. With PR #55 the app's action signatures can be generated too, so `API.md` becomes optional. | The name collides with an `eval` group (see 3.2). MCP resources would be new: the door advertises only `tools` (`mcp.go:129`). | **Change:** generate it from schemas and add hand-written `API.md` on top. Use a non-colliding name. Skip resources. |
| 6.5 TS and caching | `.ts` verb files are compiled with the Actor profile (`appverbs.go:133-166`). The server caches scans per app@snapshot (`appverbs.NewCache(64)`, `commands.go:51`). | **Correct.** | **S**. | — | **Keep.** |
| 6.6 Test: "A library written with top-level functions adds verbs today (a regression test that flips when 7.1 lands)" | It does not: confirmed by the Pinboard scan. | **Wrong.** | — | — | **Drop** the test. Assert the opposite instead. |

### Section 7: smaller items

| Proposal | Today | Doc's claim about today | Gap | Risks / conflicts | View (opinion) |
| --- | --- | --- | --- | --- | --- |
| 7.1 jsverbs `ExplicitOnly` scan option | Already the only behaviour: `IncludePublicFunctions` was removed in go-go-goja `833edd5` (2026-06-09). The pinned version scans only `__verb__` functions (`scan.go:411-433`). The comment in `appverbs.go:168-170` says the same. Pinboard lists only `coll ls/query/insert`. | **Wrong/stale** (L682, L694, and the P3 gate at L1664: "Pinboard's two accidental commands are gone"). | None. | — | **Drop.** |
| 7.2 Eval capacity: 2 per token, 6 per person, 4 workers, 120 per minute, `js.usage` | None for eval. `app.verb` has none either, with a 4-minute timeout (`pkg/commands/appverbs.go:45`). | — | Slots per principal and per person inside the pool: **S**. Per-minute rate: **S**. `js.usage` counters: **S–M**. | `busy` with `Retry-After` needs a new error code. `verbs.Error.Status` maps `rate_limited` to 429 but has no `busy` (`pkg/verbs/verb.go:244`). Reuse `rate_limited`. | **Keep** the slots together with the pool. **Defer** `js.usage`. |
| 7.3 Writes report; `log.show --via`; steps later | `log.show` takes store, after and limit (`pkg/commands/stores.go:181-194`, `:297-301`). `_log` has a `via` column (`pkg/store/files.go:463`). There are no `step.*` verbs. | **Correct.** | `calls`/`writes` in eval: **S**. A `via` filter (exact or prefix): **S**. | — | **Keep.** Defer steps (agreed). |
| 7.4 Rate limits keyed by delegate | `rateLimit {per: visitor}` keys by `who:`+person (`pkg/doors/pages/apichain.go:52-58`), but **only on API mounts** (live-host actor routes). `/api/v1` and `/mcp` on the main host have no rate limiting at all (grep for limiters: only `pkg/doors/pages`). | Correct about `apichain.go`. **Wrong scope:** Grove's agents use the CLI, MCP and `/api/v1`, which this middleware never sees. The §15 row "a runaway agent floods the lab … per-delegate rate limits (7.4)" therefore does not hold. | A limiter in `pkg/doors/api` and `pkg/doors/mcp`, keyed by token id (any token) with a per-person aggregate. **M**. | — | **Change:** rate-limit the main-host doors by token. Keying API mounts by delegate is a small extra. |
| 7.5 MCP lists only what a delegate can use | `tools/list` already filters with `s.Verbs.Callable(p, v)`: scope, admin-only, guest writes (`mcp.go:136-143`, `verb.go:324-345`). App tools come from `app.tools` as the caller. | **Wrong:** L721 "`tools/list`, though, lists every verb". | Free once the delegate rules live in `callable()`. App tools follow from filtering `VisibleStores`. **S**. | Store-level verbs (`grant.set`, `sql.exec`) are listed for any write token, because the check is per store. That is unavoidable without knowing the store. | **Keep** (it comes with 4.5). |
| 7.6 Delegate model budgets (optional) | The payer is the visitor's person (`manager.go:395-397`). The ledger reserves per account string (`pkg/llm/ledger.go:58`). `sample.run` spends as the caller (`pkg/caps/sample/verb.go:37-40`). | **Correct.** | A per-delegate account in the ledger (two holds per round). **M**. | Without it, deny `sample.run` to delegates (see 4.5). | **Defer** (agreed). |

### Sections 15 and 17 (skim)

- **§15, threats that are missing from the table:**
  1. Trusted-module and `platform` calls rebuild the caller from the person id and drop the token's limits (4.5).
  2. A token can mint a non-expiring sibling token today (4.1).
  3. `eval --read-only` can be bypassed through `app.verb` (3.3).
  4. An app API library shares a realm with the caller's full `slop` scope (6.3).
  5. `via.door` is set by the client (5.2).
- **§15, rows that assume what is not there:**
  - "Code sent to `js.eval` exhausts server memory → worker processes": `eval` is exposed to this today, so the mitigation fixes a live problem.
  - "A runaway agent floods the lab → 7.4": 7.4 does not cover CLI/MCP traffic.
- **§17.1, changes to the milestones:**
  - P1 says "the verb, local mode first". The verb exists, so P1 is "harden and extend `eval`": the Effect and read-only fixes, then `store`, async, the worker pool and slots.
  - P3's jsverbs item and its Pinboard gate are already met.
  - P2 bundles too much. Split it into P2a (narrow tokens: stores, max level, hours, plus the `actAs`/`platform` fix) and P2b (trees, claims, cascade, `token.delegate`).
- **§17.3 Q7 (the verb's name):** the question is settled by what has shipped. The verb is `eval`.

## Usage Examples

### The minimum slop work for a first useful Grove

The goal is agents that write to a lab through the CLI or MCP, with attribution. Grove G1 can be an ordinary app: an actor with an operation table, plus `slop.verbs` (alias `grove`) that wrap `lib/grove.js`. Today that gives:

- **CLI:** `slop grove lab-cw …` / `slop on lab-cw …`, and `slop call lab-cw call '{op:…}'`.
- **MCP:** `grove_*` tools through `app.tools` and `app.verb`, `actor_call`, and the existing `eval` for composition.
- **Per-agent credentials:** `SLOP_TOKEN` per process (`pkg/client/client.go:109`) with one token per agent (`slop token new <name>`).

What is missing is that the actor cannot tell which token called it.

**Must have (about a week of platform work):**

1. **`ctx.visitor.via` {kind, token, tokenName, door}**, S. Touches `pkg/actor` (`Visitor`, `VisitorOf`, `ctxObject`), `pkg/access` (`TokenName`) and the two token-resolution sites. It lets Grove do two things:
   - Attribute records to the token id. A person-only action can register token id → role, scope of questions and disclosure, kept in the lab's own documents, so no kernel claims are needed.
   - Refuse `adopt` unless `kind === 'session'`.
2. **The two eval fixes**, S: `Effect: write` and a read-only check on `Effect`. Agents will use `eval` through MCP.

**Strongly recommended before agents run unattended (M):**

3. **Narrow tokens (P2a):**
   - `stores` and `max_level` columns, and expiry in hours.
   - A ceiling in `level()`, a filter on `VisibleStores`, and default-deny of non-store verbs for limited tokens (`token.new`, `confirm.approve`, `billing.*`, `sample.run`).
   - Limits carried through `actAs` and `platform`.

   This closes "an agent holding your token writes to every store you can" without trees or claims.

**Nice to have (after the first Grove ships):**

- Delegate trees, cascade, claims and `ctx.visitor.delegate` (P2b).
- The eval worker pool and slots. This is a priority for the platform anyway, but Grove does not need it to work.
- `store`/`app` binding and the reference verb (P3/§6).
- A rate limiter on the main-host doors.
- The MCP description override, `log.show --via`, a writes report, minting through an app with a one-time reveal (G3), and delegate budgets.

## Related

- Design doc: `../sources/local/grove-on-slop-research-labs.md`
- Diary of this audit: `01-diary-slop-proposals-audit.md`
- SLOP3-023 (bench eval as transactions, API table): `ttmp/2026/11/16/SLOP3-023--…/index.md`
- SLOP3-024 / PR #55 (types, typed actions): branch `origin/task/slop3-024-types`
- v3 design: `doc/design/slop-v3.md` §6.1, §9.1, §9.7, §12.1–12.4, appendix A
