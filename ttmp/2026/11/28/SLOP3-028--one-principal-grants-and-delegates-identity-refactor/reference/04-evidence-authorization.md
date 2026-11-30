---
Title: "Evidence: authorization"
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T03:10:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Evidence: authorization

How slop decides today what a principal may do. Current behavior only; no proposals.

**Source.** Worktree `g27`, branch `task/slop3-027-grove-workbench`, commit `5f1253a` (origin/main `c5c6658` plus 9 SLOP3-027 commits). Every `path:line` is at `5f1253a`. Lines marked **[branch]** exist only on this branch (`git log c5c6658..HEAD -- <file>`):
- `0f7a5ea` (eval): `pkg/commands/eval.go:26-35` (eval's `Effect: write`, `eval.access`) and `:86-89` (read-only by Effect).
- `9e707bf` (ctx.visitor.via): `Principal.TokenName` (`pkg/access/principal.go:25-27`, which moves every later line in that file down 3 compared with main), `Visitor.CameWith`/`credOf` (`pkg/actor/manager.go:407-433`), `Cred` on store visitors (`manager.go:360`, `modules.go:710`), and `TokenName` set in `pkg/doors/web/web.go:56` and `pkg/doors/pages/apitoken.go:41`.

**Executed evidence** (scratch only; no repo file was changed, `git status` stayed clean):
- A dump of the full verb table: a scratch module that imports the worktree with a `replace` directive (93 verbs).
- Two `go test -overlay` probes in `pkg/host`. One traces `docs.set` (§6). The other checks whether `use('platform')` keeps token scopes (§7, item 1).
- The existing tests passed: `go test ./pkg/access ./pkg/authz ./pkg/verbs`, and in `./pkg/host`: `TestCallChecksTheFloor`, `TestExplainAction`, `TestAdminPowerNeedsTheAdminScope`, `TestReadTokensReadAtTheirLevel`, `TestActionWithoutRequiresNeedsAdmin`, `TestAlarmSampleNeedsStoreCellAndBudget`, `TestAlarmPlatformActsAsStore`, `TestGroupsByKind` and `TestPendingOwnerCappedAtInteract`.

## 0. Vocabulary in one screen

| Concept | Values | Where |
|---|---|---|
| Level (on a store) | `none < view < interact < admin < owner`, plus `self` ("a level nobody holds") | `pkg/rt/rules.go:11-20`; names `:22`; `ParseLevel` `:34` |
| Principal kind | `user, guest, token, store, system` | `pkg/access/principal.go:12-18`; struct `:21-35` |
| Token scope | `read, write, admin` | `pkg/sysdb/records.go:30-34` |
| Person role | `pending, member, admin, disabled, guest` | `pkg/sysdb/records.go:10-16` |
| Audience (computed, never stored) | `none, guest, member, subscriber, admin, store` | `pkg/access/check.go:15-25` |
| Group | `@guest ⊇ @member ⊇ @subscriber ⊇ @admin`; `@store` on its own | `pkg/access/check.go:32-38`; nesting only in `sysdb.GroupsOf` `pkg/sysdb/records.go:100-114` |
| Action (what an op does) | 16 actions, each with a floor `Spec` | `pkg/authz/actions.go:19-68` |
| Policy capability | `assets, sample, user.email, fetch, secrets, platform, stores` | `pkg/policy/policy.go:20` |

The principal methods that everything reads:
- `Role()`: an admin's token without the `admin` scope acts as a member (`principal.go:82-90`, the downgrade at `:86-88`).
- `IsAdmin()`: the kernel, `Role()==admin`, or a trusted store (`principal.go:94-96`).
- `HasScope(need)`: always true when the principal is not a token. Otherwise `read` means any scope at all, `write` means write or admin, and `admin` means admin (`principal.go:100-113`).
- `ID()`: the person's id, `store:<id>`, or `system` (`principal.go:51-63`).

## 1. `pkg/verbs`: the verb table

### 1.1 Types

- `Scope` is `read | write` (`pkg/verbs/verb.go:28-34`). The doc comment says a token needs the read scope for a Read verb and the write scope for a Write verb, and that the admin scope "is not about verbs" (`:24-27`).
- `Verb` has these fields (`verb.go:46-67`): `Name` (group.name), `Doc`, `Args []Arg`, `Scope`, `AdminOnly` (":the person must be an admin"), `Action authz.Action`, `StoreArg` (the argument holding the store: `""` means `"store"`, and `"-"` means Run finds the store itself, `:52-57`), `Effect`, `Input`/`Output` JSON schemas, and `Run`.
- `Run func(ctx, *access.Principal, Args) (any, error)` (`verb.go:71`). Dependencies are captured when the verb is built, not passed per call.
- `Arg{Name, Type: string|int|bool|json, Pos, Required, Doc}` (`verb.go:37-43`).
- `Effect` is `read | write | govern | stream` (`pkg/verbs/def.go:37-45`). `govern` is for "grants, roles, policy: an app's call needs the person's confirmation" (`:43`), and `stream` means the result arrives in parts through `Req.Emit` (`:44`, `:58-73`).
- `Def[In, Out]` has `Name, Doc, Scope, Effect, AdminOnly, Action, StoreArg, Run func(Req, In) (Out, error)` (`def.go:76-85`). `Req` embeds `context.Context` plus `Principal` (`def.go:49-52`). `Def.Verb()` derives `Args` and the two schemas from the Go types (`def.go:89-109`).
- `Table{Stores Stores; byName}` (`verb.go:92-97`). `Stores` is the table's one dependency: `Check(ctx, p, store, need rt.Level, what) error` (`verb.go:86-88`). `Default` is an unbound table used only for listing in the CLI (`verb.go:105`; filled by `commands.Install(verbs.Default, nil)` at `cmd/slop/cmds/root.go:37`).

### 1.2 Defaults

The default Effect is computed in two places, with identical code:
- `Table.Register` sets `Effect = read`, or `write` when `Scope == Write` (`verb.go:113-118`).
- `Def.Verb()` does the same for typed verbs (`def.go:94-99`).

`Register` panics on a duplicate name (`verb.go:110-112`). There is no default `Action`: a verb without one fails `callable` with `internal` (`verb.go:330-332`).

### 1.3 `Table.Call`, start to finish (`verb.go:269-288`)

1. A nil `Args` becomes `{}` (`:270-272`).
2. `t.Check(p, name, a)` runs (`:273`, body `:303-317`):
   1. The verb must exist, or the call fails with `not_found` "no verb %q" (`:304-307`).
   2. `callable(p, v)` runs (`:308`, body `:326-345`):
      1. `p.HasScope(string(v.Scope))`, or `permission_denied` "this token lacks the %s scope" (`:327-329`).
      2. `authz.Of(v.Action)` must be declared, or `internal` (`:330-332`).
      3. The role half of the floor: `authz.Floor(v.Action, rt.LevelOwner, p.IsAdmin())`. Passing `owner` makes only `Spec.Admin` decide here (`:333-334`). This fails when the action has `Spec.Admin`, or `v.AdminOnly` is set, and the caller is not admin. The message is "needs a token with the admin scope" when the caller is a token whose person's stored role is admin (`:336-338`), and "%s is for admins" otherwise (`:339`).
      4. A verb whose `Scope != Read` fails with `permission_denied` "sign in to %s" for `p.Kind == guest` (`:341-343`). The test is on the kind, not the audience, so pending users are not refused here.
   3. Required arguments: each `Arg.Required` must be present (`a.Has`), or `invalid_argument` "%s needs %s" (`:311-315`). For typed verbs, `Required` comes from the schema's `required` list: fields without `omitempty` (`def.go:249-252`, `:267`).
3. The store floor (`verb.go:277-286`): if `authz.Of(v.Action).Store` and `v.store(a) != ""`, then `t.Stores.Check(ctx, p, id, spec.Level, v.Name)`. A table with no `Stores` returns `unavailable` (`:279-281`). `v.store` returns `a.S("store")`, `a.S(StoreArg)`, or `""` for `"-"` (`:291-299`). An empty store value skips this check silently. Run then has to refuse it (for example `kernelEnv.open` "which store?", `pkg/commands/env.go:105-107`).
4. `v.Run(ctx, p, a)` (`verb.go:287`). For a typed verb, the Run wrapper decodes `Args` into `In` with `DisallowUnknownFields` and `UseNumber` (`def.go:101-107`, `:113-138`). Unknown arguments are therefore refused after the floor (`invalid_argument` "%s takes no argument %s", `def.go:127-133`; observed in §6).

`Callable(p, v)` is `callable(p, v) == nil` (`verb.go:321`, method `:324`): the checks Check makes before it looks at arguments. Its only caller is MCP `tools/list` (`pkg/doors/mcp/mcp.go:139`). `Table.Check` is also called on its own, before asking a person to confirm, by the module bridge (`pkg/doors/actors/modules.go:164`) and by registry document writes (`pkg/registry/documents.go:262`).

### 1.4 How args are checked

- **Presence.** Only presence is checked before Run (`verb.go:311-315`). There is no type checking for untyped verbs: their Run reads `Args.S/I/B/Strings`, which coerce types (`verb.go:140-219`).
- **Shape.** Typed verbs get their shape from the JSON decode into `In` (`def.go:113-138`), not from the JSON Schema. The schema (`Input`) is published for MCP and help but never used for validation (`def.go:90`, `:350-372`).
- **Actor actions.** These validate their own `args` schema in the actor (`pkg/actor/manager.go:604-608`).

### 1.5 The store level check for verbs on a store

The chain of calls is `Table.Call` → `Env.Check` (`pkg/commands/commands.go:76-79`, installed by `Install` `:62-72`) → `kernelEnv.open(ctx, p, id, need, what)` (`pkg/commands/env.go:104-119`) → `Kernel.Open(..., hidden=false)` (`pkg/kernel/open.go:19-26`) → `access.Checker.Can` (`pkg/access/check.go:273-295`) → `Checker.Level` (§3).

How a decision becomes an error:
- If the Decision is not OK with `Code == "not_found"`, the result is `not_found` "no store <id>", with no trace (`env.go:110-111`).
- Otherwise it is `&verbs.Error{Code: d.Code, Message: what+" on "+id+" needs "+need, Trace: d.Trace}` (`env.go:113`).
- `kernel.ErrNoStore` also maps to `not_found` (`env.go:115-116`).

`Call` throws away the store and the decision it got from `Check`. Most Runs open the store again with their own `need` and `what`. For example `docs.set` → `applyDocs` → `e.open(..., LevelView, "writing")` (`pkg/commands/docs.go:160`), so the level is computed twice per call (§6).

`StoreArg` forms in the table (from the dump): `"store"` (default), `"id"` (`store.export`, `store.meta`, `store.rm`), `"app"` (`app.modules`, `app.types`) and `"-"` (`link.rm`, which finds the store from the link id, `pkg/commands/access.go:177-187`). `app.modules` is the only store action whose store argument is optional: without it, it lists the module catalog and no floor check runs.

### 1.6 How errors carry codes

- `verbs.Error{Code, Message, Trace []string, Extra any}` (`verb.go:222-229`). `Errf(code, fmt, ...)` makes one (`:255-257`). `AsError` turns any other error into `internal` (`:260-266`).
- `Status()` maps each code to an HTTP status (`verb.go:232-252`):

  | Codes | Status |
  |---|---|
  | `invalid_argument`, `eval_error`, `prompt_too_large` | 400 |
  | `unauthenticated` | 401 |
  | `permission_denied`, `audience_required` | 403 |
  | `not_found` | 404 |
  | `conflict`, `missing_blobs` | 409 |
  | `quota_exceeded`, `rate_limited` | 429 |
  | `unavailable` | 503 |
  | `upstream_error` | 502 |
  | anything else | 500 |
- The HTTP door returns `{"error": e}` with `e.Status()` (`pkg/doors/api/api.go:70-75`).
- `Trace` is set from `access.Decision.Trace` on store denials (`env.go:113`) and on db-rule denials (`docs.go:171-172`).
- The page runtime uses a separate shape: `rtFail`, HTTP 200 with `{"error":{code,message,confirm?}}` (`pkg/doors/pages/views.go:648-659`). It has its own codes: `revoked` 401 (`:609`), `capability_removed` (`:623`), `not_granted` (`:628`, `:632`), and `confirmation_required` (registry `pkg/registry/documents.go:267`; actors `pkg/doors/actors/modules.go:173`).

### 1.7 Scope vs Effect, and every place each is read

**Scope** is about the *credential*: may this token, or this guest, attempt a call that can change something? **Effect** is about the *operation*: what happens when it runs (it reads, it writes, it changes governance, or it streams). For most verbs the two agree, because Effect defaults from Scope. They differ for 13 verbs: `app.verb` and `eval` are Scope read with Effect write; `sample.run` is Scope write with Effect stream; and 10 governance verbs are Scope write with Effect govern.

Places that read `.Scope` (grep `\.Scope\b`, excluding tests; `oidc.go:42` is an OAuth scope string, unrelated):

| Site | Purpose |
|---|---|
| `pkg/verbs/verb.go:115`, `pkg/verbs/def.go:96` | the Effect default |
| `pkg/verbs/verb.go:327-328` | the token-scope check (`HasScope`) |
| `pkg/verbs/verb.go:341` | "sign in to" for guests on non-Read verbs |
| `pkg/doors/actors/modules.go:157` | `actAs(a, module, v.Scope != verbs.Read)`: a module write needs a person; stores acting alone may only read (`:195-198`) |

Places that read `.Effect` (grep `\.Effect\b`):

| Site | Purpose |
|---|---|
| `pkg/verbs/verb.go:113-116`, `pkg/verbs/def.go:94-97` | the default |
| `pkg/verbs/def.go:387` | MCP `readOnlyHint = (Effect == read)` |
| `pkg/doors/api/api.go:66` | SSE for `stream` when the client sends `Accept: text/event-stream` |
| `pkg/doors/mcp/mcp.go:202` | MCP progress streaming for `stream` |
| `cmd/slop/cmds/root.go:333` | the CLI streams `stream` verbs |
| `cmd/slop/cmds/root.go:403` | `slop verbs` prints effect |
| `pkg/doors/actors/modules.go:158` | `confirm := f.Confirm \|\| v.Effect == EffectGovern`: an app's module call to a govern verb needs the person's confirmation |
| `pkg/commands/eval.go:87` **[branch]** | `eval --readOnly` refuses any verb whose Effect is not read ("by effect, not scope", `:86`) |

`HasScope` is called at:
- `pkg/verbs/verb.go:327`: the verb gate.
- `pkg/doors/pages/apitoken.go:44,48`: bearer tokens on API mounts. A non-safe HTTP method needs `write`, and any request needs some scope (`insufficient_scope` 403).
- `pkg/commands/people.go:54`: `token.new` refuses to mint scopes the calling token lacks.

Verbs whose Effect is not the default (from the dump, confirmed at the source lines):
- `govern`: `people.role` (`pkg/commands/people.go:101`), `policy.set` (`pkg/commands/policy.go:89`), `llm.set` (`:126`), `llm.rm` (`:167`), `llm.reset` (`:197`), `secret.set` (`:212`), `secret.rm` (`:225`), `sub.grant` (`pkg/commands/billing.go:55`), `sub.revoke` (`:76`).
- `write` with Scope read: `app.verb` (`pkg/commands/appverbs.go:116`), `eval` (`pkg/commands/eval.go:29` **[branch]**).
- `stream`: `sample.run` (`pkg/caps/sample/verb.go:40`).

`grant.set`, `grant.rm`, `link.*` and `mount.*` keep the default Effect, `write`, even though `def.go:43` names "grants". So `use('system').grants.set` from an app does not ask the person to confirm (`pkg/doors/actors/modsystem.go:19` has no `Confirm`).

### 1.8 Inventory of the 93 verbs, by action

The scratch dump (`commands.Install(NewTable(), nil)`) gives:

| Action | Count | Verbs (AdminOnly marked †) |
|---|---|---|
| `account` | 14 | app.tools, billing.checkout/portal/refresh, confirm.approve, explain.can, llm.usage, sample.run, store.ls, sub.show, token.ls/new/rm, whoami |
| `platform` | 3 | app.ls, mount.ls, server.hosts |
| `platform.admin` | 23 | all † (Spec.Admin as well): app.trust/untrust, guest.sweep, llm.ls/reset/rm/set, log.system, mount.rm/routes/set/undo, people.ls/role, policy.ls/set, secret.ls/rm/set, store.type, sub.grant/ls/revoke |
| `program` | 2 | eval, import.folder |
| `store.create` | 1 | store.new |
| `store.read` | 15 | app.modules, app.status, app.types, app.verb, app.verbs, bind.ls, files.cat/ls, log.show/wait, preview.url, ref.ls, snap.ls, store.meta, store.show |
| `doc.read` | 3 | docs.get/ls/query |
| `doc.write` | 4 | docs.rm/set/update, import.docs |
| `actor.call` | 1 | actor.call (Scope **write**) |
| `store.admin` | 24 | alarm.fire/ls, app.follow†, app.logs, app.restart, bind.rm/set, files.blobs/commit/push/put/rm, grant.ls/rm/set, import.files/table, ref.move/rm, sql.exec†, sql.query†, sql.schema, store.export, store.rm |
| `store.owner` | 3 | link.ls/new/rm |

`AdminOnly` changes the outcome only for `app.follow`, `sql.exec` and `sql.query`. On the 23 `platform.admin` verbs it repeats `Spec.Admin`.

## 2. `pkg/authz`: actions and floors

- `Action string` is "what an operation does" (`pkg/authz/actions.go:15`). The package doc says every verb and every runtime method declares one. Its `Spec` is the least access any caller needs, checked by the dispatcher before the operation runs, and an operation "may ask for more (db rules per path, D9 for app code, policy cells), never for less" (`:1-5`).
- `Spec{Store bool; Level rt.Level; Admin bool}` (`actions.go:43-47`). Admin requirements are a flag on the action (`Spec.Admin`); there is no admin "level".

The table `Specs` (`actions.go:50-68`):

| Action | Store | Level | Admin | Comment at the constant |
|---|---|---|---|---|
| `store.read` | ✓ | view | | metadata, files, refs, log, bindings (`:20`) |
| `doc.read` | ✓ | view | | "the db rules decide per path" (`:21`) |
| `doc.write` | ✓ | **view** | | "the db rules decide per path" (`:22`) |
| `actor.call` | ✓ | view | | "the actor decides further" (`:23`) |
| `room` | ✓ | view | | topic levels decide further (`:24`) |
| `user.read` | ✓ | view | | manifest scopes, `user.email` cell (`:25`) |
| `sample` | ✓ | view | | the sample cell, LLM access, budget (`:26`) |
| `asset.write` | ✓ | interact | | the assets cell, a person to own them (`:27`) |
| `store.admin` | ✓ | admin | | files, snapshots, refs, grants, bindings, alarms, SQL (`:28`) |
| `code.push` | ✓ | admin | ✓ | replacing app code (D9) (`:29`) |
| `store.owner` | ✓ | owner | | share links (`:30`) |
| `store.create` | | | | a new store, owned by the caller (`:35`) |
| `account` | | | | own tokens, billing, confirmations; "admins may look at others" (`:36`) |
| `platform` | | | | server facts anyone may read (`:37`) |
| `platform.admin` | | | ✓ | people, policy, LLM, secrets, trust, mounts (`:38`) |
| `program` | | | | eval and imports: "each step is checked as it runs" (`:39`) |

The functions:
- `Of(a)` returns `(Spec, ok)` (`:71-74`).
- `Known(a)` (`:77`).
- `Examples()` gives a string for error messages (`:80`).
- `Floor(act, level, admin)` (`:86-97`) refuses an unknown action, then `Spec.Admin && !admin` ("%s is for admins"), then `Spec.Store && level < Spec.Level` ("needs %s on the store, not %s"). It does not look at scopes, audiences or kinds.

`Floor` has three callers:
- `verbs.callable` (`pkg/verbs/verb.go:334`), passing the level as owner.
- The page runtime's `viewMay` (`pkg/doors/pages/views.go:600-604`), with `v.Level` and `v.Role == "admin"`, the audience fixed when the view opened.
- `explain.can --action` (`pkg/commands/access.go:100`).

The store half of the verb floor does not go through `Floor`. It runs as `Stores.Check(spec.Level)` (§1.5).

Five actions are used only by runtime methods, never by a verb: `room`, `user.read`, `sample`, `asset.write` and `code.push`. The runtime-method table is `rpcTable` (`views.go:568-597`); `code.push` is `artifact.publish` (`:587`). `sample.run` is `account`, not `sample`.

`code.go` holds `CodeRight{ok}`, decision D9 (`pkg/authz/code.go:10`):
- `CodeRightOf(p)` is `p.IsAdmin()` (`:17`). `KernelCodeRight()` is always true (`:21`).
- The store refuses app-code writes (tree or refs of a store with `app.json`) without it: `store.ErrAppCode` (`pkg/store/files.go:528-551`).
- It is carried on `store.Who` by `who()` (`pkg/commands/env.go:122-124`), `import.folder` (`pkg/commands/data.go:109`) and page assets (`pkg/doors/pages/rtassets.go:172`).

Admin requirements appear in four forms:
1. `Spec.Admin` (`platform.admin`, `code.push`).
2. `Verb.AdminOnly` (`verb.go:51`, checked at `:335`).
3. `IsAdmin()` checks inside Run:
   - `token.ls --all` (`pkg/commands/people.go:33-36`).
   - `llm.usage` for others (`pkg/commands/policy.go:180,189`).
   - `explain.can --subject` (`pkg/commands/access.go:67-69`).
   - `actor.call --as` (`pkg/commands/actors.go:58-60`).
   - `link.new/ls/rm` bypass (`pkg/commands/access.go:143,172,185`).
   - `eval.access: admins` (`pkg/commands/eval.go:33-35` **[branch]**).
4. The level `admin` on a store (`store.admin`), which `@admin` gets on every store (`check.go:188-190`).

## 3. `pkg/access/check.go`: levels, audiences, decisions

### 3.1 `AudienceOf(ctx, p)` (`check.go:92-121`)

The cases are tested in this order:

| Condition | Audience | Line |
|---|---|---|
| `p == nil` | guest | `:94-95` |
| Kind system | admin | `:96-97` |
| Kind store and `Trusted` (set only by the module bridge) | admin | `:98-101` |
| Kind store | store | `:102-103` |
| no Person, Kind guest, or `Person.Kind == "guest"` | guest | `:104-105` |
| `Role()` disabled | none | `:108-109` |
| `Role()` pending | guest | `:110-111` |
| `Role()` admin (a token without the admin scope already reads as member through `Role()`) | admin | `:112-113` |
| `Role()` member | subscriber when `Checker.Subscribed` (installed by billing), else member | `:114-118` |
| anything else | none | `:120` |

`Audience.Groups()` and `In()` delegate to `sysdb.GroupsOf`/`InGroup` (`check.go:41-50`; `pkg/sysdb/records.go:100-134`). `ValidAudience` accepts guest, member, subscriber and admin. `none` and `store` are "computed, never assigned" (`check.go:63-71`).

### 3.2 `Matches(subject, p, aud)` (`check.go:124-137`)

- A **store** principal matches only `subject == "store:<id>"` (`:125-129`). Group grants never reach a store.
- `@guest`, `@member` and `@subscriber` match by group membership of the audience (`:130-132`).
- `@admin` and `@store` are "not grant subjects" (`:133-134`).
- Anything else matches when `subject == p.ID()` (`:136`), which is the person's id for users, guests and tokens alike.

### 3.3 `Level(ctx, p, st)` (`check.go:160-223`)

The doc comment says "the max over every source, then the min over every ceiling (SLOP3-007). There is no other branch, so no source can skip a ceiling" (`:151-159`). `level(..., withLinks)` is the body; `withLinks=false` is used to judge a link's creator (`:164-167`).

- **Trace.** It starts with `"audience <aud> (<id or 'an anonymous visitor'>)"` (`:168-173`). Every source appends its own reason through `from(l, why)` (`:175-178`).
- **Sources:**
  - The kernel gives owner (`:180-181`).
  - A store principal on its own store gives owner (`:182-183`).
  - The owner column: `st.Owner == p.ID()` gives owner (`:185-187`). For a token this is its person's id, so a token of the owner is an owner.
  - `@admin` (and not the kernel) gives admin, "admins are admin on every store" (`:188-190`).
  - Each grant on the store for which `Matches` holds gives `min(level, admin)`: "Owner comes only from the owner column: a grant gives at most admin" (`:191-213`). Link grants are skipped when `!withLinks`, and they are dropped with a reason when `deadLink` says the link is revoked or expired, or its creator no longer holds the link's level (`:200-208`, `deadLink` `:253-269`). An unreadable grants list leaves a trace line and is not an error (`:192-194`).
  - When no grant matched and no source gave anything, the trace says `"no grant on <id> matches"` (`:214-216`).
- **Ceiling.** There is one, `kindCap(p, aud)` (`:226-238`):
  - system and store kinds: owner, "no ceiling".
  - a token with no scopes: `none`.
  - audience none (disabled): `none`.
  - audience guest (guests and pending people): `interact`.
  - everything else: owner.

  The ceiling is traced only when it actually lowers the level (`:217-220`). The result is `d.Level = min(src, ceil)` (`:221`).
- **What Level does not consider.** Token scopes other than "has any" (a read-only token holds its person's full level), the verb, the app, or policy cells.

### 3.4 `Can(ctx, p, store, need, what, hidden)` (`check.go:273-295`)

- It looks up the store row. If there is none, it returns `Decision{Code: not_found, Trace: ["no store <id>"]}` (`:274-277`).
- It computes `Level`, appends `"<what> needs <need>"` (`:281-284`), and is OK when `Level >= need && need != self` (`:285-288`).
- Otherwise it appends `"<have> < <need>"` and sets `Code = permission_denied`, or `not_found` when `hidden` is set or the level is `none` (`:289-293`).

`Decision{OK, Code, Level (json "-"), Audience, Trace}` is defined at `check.go:140-146`. `LevelName()` is at `:149`.

### 3.5 Where `Level`/`Can`/`AudienceOf`/`Matches` are called (grep)

| Caller | Purpose |
|---|---|
| `kernel/open.go:20` | every verb store-open |
| `commands/access.go:95` | explain.can |
| `actor/manager.go:390` | `VisitorOf`: the actor visitor's level and audience |
| `actor/modules.go:610` | `use('stores').open` as `store:<id>`, rechecked per call |
| `doors/pages/views.go:156` | opening a view (`hidden=true`) |
| `doors/pages/live.go:632` | the epoch recheck of a view |
| `caps/db/db.go:157,176` | the viewer's level on another store |
| `registry/documents.go:101,140` | registry documents |
| `doors/pages/rtfiles.go:51,90`, `storesrpc.go:51`, `sitelinks.go:78`, `preview.go:34`, `embed.go:136`, `storebytes.go:59`, `site.go:83`, `live.go:285,495` | other page paths |
| `commands/stores.go:42`, `:146` (`GrantInactive`) | store.ls and grant.ls |
| `commands/appverbs.go:288` | app tools |
| `commands/mounts.go:77` | mounts |
| `kernel/visible.go:12-18` | `VisibleStores`, which uses `Matches` and applies no `kindCap` |
| `caps/sample/verb.go:48`, `commands/policy.go:194`, `commands/billing.go:127`, `doors/pages/live.go:234` | `AudienceOf` only |

### 3.6 How `slop explain can` uses it (`pkg/commands/access.go:61-138`)

It is the verb `explain.can`: Scope read, Action `account`, so there is no store floor.

- **Subject.** It defaults to the caller. Another subject needs admin (`:66-69`). `@member`/`@admin` become a synthetic person `usr_any-<role>` with no grants of their own (`groupPrincipal` `:48-57`). `@guest` and `anonymous` become a nil principal. `store:<id>` becomes a store principal (`subjectPrincipal` `:22-41`).
- **Level.** It reads the store row and calls `Access.Level(who, st)` (`:87-95`).
- **`--action` with a platform action.** `authz.Floor(act, d.Level, who.IsAdmin())`, with the trace `"<act>: the floor holds"` or the reason (`:99-111`).
- **`--action` with an unknown name.** It is treated as an actor action: `explainActorAction` → `actor.Manager.Requires` (`:96-98`, `:217-244`).
- **`--path`.** `Rules(store).Need(path, who.ID())` for read or write (`:112-123`). It is OK when `Level >= need && need != self` (`:124-127`), and the code is `not_found` when the level is none (`:129-135`).
- **What it skips.** It never calls `verbs.callable`. Token scopes, `AdminOnly`, the guest-write rule and policy cells do not show. Observed: a **read-only** token gets `ok: true` for `--path notes/a --op write` while `docs.set` refuses the same token (§6).

## 4. Policy cells and LLM budgets

### 4.1 The app policy matrix (`pkg/policy/policy.go`)

- The capabilities are `PolicyCaps = assets, sample, user.email, fetch, secrets, platform, stores` (`:20`). The columns are `PolicyAudiences = guest, member, subscriber, admin, store` (`:24`).
- A cell without a row is on only for `assets` with an audience in @member (`DefaultPolicy` `:28-30`).
- `Policy(app, cap, audience)` is on when the cell of any of the audience's groups is on: a cell on for `@member` reaches subscribers and admins. A cell set off cannot turn off a group it sits inside (`:46-53`; per-cell read `:56-63`).
- `PolicyMatrix` explains each cell in a `Why` string (`:79-139`).
- `SetPolicy` validates the capability and audience, writes the row, and logs it to the system log (`:142-165`). Its error text omits `stores` (`:144`).
- The verb `policy.set` (`pkg/commands/policy.go:89-120`) is admin only and Effect govern. It refuses capabilities the app does not declare (`:100-107`) and restarts the app's actors "because actors evaluate use() at start" (`:116-118`).
- The host wires the actor manager's `Policy` func to `Gov.Policy` (`pkg/host/host.go:143-144`).

Where each cell is read:

| Cell | Pages (decided at view open: `pol[c] = Gov.Policy(app, c, audience)`, `pkg/doors/pages/views.go:183-186`; rechecked on epoch change `live.go:636-651`) | Actors (audience = the current visitor's, or `store` with no turn: `pkg/actor/manager.go:109-118`) |
|---|---|---|
| `assets` | granted only if `Level >= interact && User != "" && Policy[assets]` (`views.go:108`) | (not gated here) |
| `sample` | `sample` cap granted if `User != "" && Policy[sample]` (`views.go:116`); `/_rt/sample` refuses `not_declared` / `not_granted` / `permission_denied` (`pages/sample.go:124-133`) | `use('sample')` is null unless declared, a backend exists and some audience allows it (`pkg/doors/actors/sample.go:45`); each call checks `a.Need("sample")` (`:51`); `limits()` (`:120`) |
| *(agent)* | the `agent` cap uses the **sample** cell (`views.go:119-122`; `pages/agent.go:50-52`) | n/a |
| `user.email` | strips the `email` user scope (`views.go:127`, `:940`) | |
| `fetch` | | `use('fetch')` needs `slop.fetch` and some audience allowed (`actor/modules.go:49`); each call checks `need("fetch")` (`:740`) |
| `secrets` | | likewise (`actor/modules.go:53`, `:818`) |
| `platform` | | `use('platform')` needs `slop.platform` and some audience allowed (`doors/actors/modules.go:56`); each call checks `Need("platform")` plus the op listed (`doors/actors/platform.go:29-32`) |
| `stores` | the view's `Space.Stores` is open only when the cell is on (`views.go:189`, `caps/db/db.go:72-76`) | the actor's db space likewise (`actor/modules.go:287`) |

`need(cap)` throws `permission_denied` "this app may not use %s for %s" (`pkg/actor/manager.go:136-140`). `allowedAny` loops over every column (`:122-132`).

### 4.2 LLM access and budgets (`pkg/llm/llmaccess.go`)

- **Rows.** A row in `llm_access` is `subject, allowed, budget_tokens` (`:11-18`). Subjects are a person id, `@guest|@member|@subscriber|@admin`, `@store`, or `store:<id>` (see `llm.set` below).
- **`LLMFor(person, audience)`** (`:52-69`): the person's own row wins whether it is on or off (`:53`). Otherwise `groupLLMRow` takes the most generous row that is **on** among the audience's groups, where no budget beats any budget (`:73-87`). The result is "no access" if nothing is on, or the row is off, or `person == ""` (`:57-59`). `Remaining = budget − used − reserved` (`:62-67`).
- **`llm.set`** (`pkg/commands/policy.go:126-166`) is admin only and Effect govern. It accepts subject `@store`, `@<audience>` (validated, not `@none`), `store:<id>` (the store must exist), or a person given by id or email, which is resolved to an id (`:131-149`). The budget must be ≥ 0 (`:155-160`). `llm.rm` validates nothing about its subject (`:167-172`).
- **`llm.usage`** shows your own usage. Another person's or a store's needs admin (`:173-196`).
- **`Sampler`** (`pkg/caps/sample/sample.go`): `Limits` gives nothing to a payer without an id (`:43-48`). `Check` fails with `unavailable` (no backend), `permission_denied` (no id, or no access) or `quota_exceeded` (`:53-68`). `Run` meters every round against the payer and the limits (`:81-122`).
- **`withLLM`** (`pkg/actor/manager.go:366-373`) computes `Visitor.LLM = LLMFor(v.Payer, v.Audience)`, or an empty LLM when `Payer == ""`.

Who pays, and which policy column applies:

| Caller | Payer | Audience for the cell and the group rows | Evidence |
|---|---|---|---|
| A page's `/_rt/sample` | the viewing person (`v.User`) | the view's audience at open (`v.Role`) | `pages/sample.go:94-99`, `:134`, `:212` |
| A page's agent | `v.User` | `v.Role` | `pages/agent.go:59`; meter `pages/agent/meter.go:35` |
| An actor event from a person (page `slop.call`, `actor.call`, HTTP route) | the person (`VisitorOf`: `v.Payer = p.Person.ID`; "a visitor without an id is never charged") | the person's audience | `actor/manager.go:376-405` (`:397-399`) |
| `actor.call --as <person>` | the impersonated person ("and charges them") | theirs | `commands/actors.go:54-79` |
| Alarms, reactors, setup | `store:<id>` ("pays for its own model calls; it never borrows its owner") | `store` (`@store` cell and the `@store` or `store:<id>` LLM row) | `actor/manager.go:355-363`; callers `:498`, `:818`, `:1047`, `sysreact.go:84`; test `pkg/host/authority_test.go:307-340` |
| A store-to-store call (`use('stores').open(a).call`) | none: the Visitor is built without a Payer and `withLLM` is not applied (by reading), so the callee's `sample.Check` refuses "a visitor without an id" | `store` | `actor/modules.go:707-713`; `sample.go:57-59` |
| `sample.run` verb (CLI/HTTP/MCP) | the token's person ("no app in between", no policy cell) | `AudienceOf(p)` | `caps/sample/verb.go:46-54` |

Two comments are stale. `Visitor.Payer` says "the store's owner for alarms and reactors" (`pkg/actor/actor.go:48-50`), and the package doc of `caps/sample` says "or the store's owner for alarms" (`pkg/caps/sample/sample.go:8-11`). The code charges `store:<id>` (`manager.go:360`), as the test asserts (`authority_test.go:331-338`).

## 5. Actor `requires` and db path rules

### 5.1 Actor actions

- **Declaration.** It is parsed at build time (`pkg/actor/actor.go:432-461`). `requires` must be `view`, `interact`, `admin` or `owner`. `none` and `self` fail activation (`:448-454`). An action given as a plain function, or as an object without `requires`, needs **admin** and is recorded in `undeclared` (`:438`, `:457-460`). Setup logs a warning for each one (`pkg/actor/manager.go:495-497`).
- **Enforcement.** `Manager.Call(storeID, action, args, vis, via)` (`manager.go:588-617`) runs in this order:
  1. the actor exists, or `not_found` (`:589-595`);
  2. the action exists, or `not_found` (`:596-598`);
  3. `mayCall` (`:601-603`);
  4. the args schema (`:605-608`);
  5. the event is sent.
- **`mayCall`** (`manager.go:620-636`) compares `vis.Level` with `requires`. A visitor holding `none` gets `not_found`. Otherwise the error is `permission_denied` "…declares no requires, so it needs admin" or "…needs %s; you have %s".
- **Where `vis.Level` comes from:**
  - `VisitorOf` → `Access.Level(p, storeRow)`, recomputed for every call (`manager.go:389-392`). This covers the `actor.call` verb (`pkg/commands/actors.go:77-79`) and the page's `slop.call` (`pkg/doors/pages/actors.go:56-58`, where the principal is rebuilt from `v.User` by `viewPrincipal`, `:22-31`).
  - HTTP routes go through `VisitorOf` too (`pages/actors.go:176`).
  - A store-to-store call uses the level from `fresh()`, which is `Access.Can(store:<caller>, target, view, hidden=true)` (`pkg/actor/modules.go:608-618`, `:707-713`).
- **`actor.call` itself** has Scope write, Action `actor.call` (floor: view) (`commands/actors.go:44`). It opens the store at view (`:48`), so a read-only token cannot call even a `requires: 'view'` action.
- **In-action checks:**
  - `ctx.need(level)` → `permission_denied` (`actor.go:927-937`).
  - `ctx.needAudience(aud)` → `audience_required` (`actor.go:938-943`).
  - HTTP routes check `route.Level` (default `view`, `actor.go:464`), raised by an API mount floor `registry.MaxLevel` (`pages/actors.go:177-187`), and the route or mount audience by group (`:200-207`).
- **`Manager.Requires`** answers `explain.can` (`manager.go:641-651`).

### 5.2 db rules (`pkg/rt/rules.go`)

- **Format.** A manifest declares `capabilities.db.rules: [{path, read?, write?}]` (`pkg/rt/manifest.go:13`, `:74`, `:87`). There are at most 64 (`pkg/rt/limits.go:18`). `{self}` is allowed only as the last segment (`rules.go:65-71`). A rule at the prefix of a `{self}` rule must set both levels (`:93-101`).
- **`Need(path, user)`** (`rules.go:108-141`): the defaults are **read view, write interact** (`:110`). Rules apply shallow to deep, each deeper one overriding (`:102`, `:112-136`). `{self}` matches only `segs[i] == user`, and never for an anonymous user (`:118-119`). Write is raised to at least read (`:137-139`).
- **`CanRead`/`CanWrite`** (`rules.go:145-160`): a `data/users/<id>/…` path is private to that user. Everyone else, the store owner included, sees it as missing and cannot write it (`privateOwner` `pkg/rt/paths.go:46-55`). `meets(have, need)` is `need != self && have >= need` (`rules.go:163`). The level `self` can only be met by a deeper `{self}` rule overriding it.
- **The store's rules.** `Kernel.Rules(store)` returns the running app's compiled rules, or the empty set (the defaults) when the store runs no app (`pkg/kernel/apps.go:257-263`).

Where rules are enforced:

| Door | Sites |
|---|---|
| Verbs | `docs.get` (`pkg/commands/docs.go:33-34`), `docs.ls/query` (`:109-110`), `docs.set/update/rm` (`applyDocs` `:164-174`). A path the caller cannot even read is `not_found`. Otherwise `permission_denied` "writing P needs L", with the trace plus `"rule P: write needs L"` (`:167-172`). |
| Page runtime (`pkg/caps/db/db.go`) | `Route.CanRead/CanWrite`, guarded by `Level != none` (`:106-113`). For the view's own store, `Level = min(v.Level, tgt.Cap)` with the view's manifest rules (`:139`). For another store reached through an alias or `_stores`, `Held = Access.Level(viewer, row)` and `Level = min(Held, Cap)` with *that* store's rules (`:147-167`). Writes go through `WriteRoute` (`:258-270`). Another store's private documents are unreachable (`pkg/rt/space.go:149-157`). |
| Actor `use('stores')` | the target's read rules at `store:<id>`'s level (`pkg/actor/modules.go:615-617`) |
| `explain.can --path` | (`pkg/commands/access.go:112-123`) |
| **Not enforced: an actor's own store** | `ctx.db.doc(p).get` reads through the turn with no rule check (`pkg/actor/modules.go:334-339`). `set/update/delete` check only that the path is in the actor's own store (`ownPath` `:315-322`, `:347-363`). Own queries use `store.Everything` (`:377-381`). Rules bind visitors' pages and verbs, not the app's own actor. |

## 6. Trace: `docs.set` with a read+write token, and with a read-only token

**Setup.** Olga, a member, owns store `shared`. Mia, a member who is not subscribed, holds the grant `usr_mia interact` (via `direct`). The store runs no app, so the rules are the defaults. Both calls are `POST /api/v1/docs.set {"store":"shared","path":"notes/a","data":{"n":1}}` with `Authorization: Bearer <token>`. Every step below was observed with a scratch `go test -overlay` in `pkg/host` (outputs quoted, ids shortened).

### 6.1 Token with scopes `[read, write]`: succeeds (HTTP 200)

1. `api.Door.apiCall` → `apiPrincipal` (`pkg/doors/api/api.go:48-52`, `:30-46`) → `web.Sessions.Principal`. The Bearer secret goes to `TokenBySecret`, which treats a revoked or expired token as not found (`pkg/identity/sessions.go:201-212`). Then `PersonAs` rebuilds the person and refuses a disabled one (`pkg/doors/web/web.go:79-85`). Then `Kind=token, TokenID, TokenName, Scopes` are set (`web.go:47-57`). No session means no CSRF check (`api.go:36`). `Via = "http"` (`:40-41`).
2. The body is decoded into `Args` (`api.go:57-63`). It is not a stream verb (`:66`).
3. `Table.Call` → `Check` → the verb exists → `callable` (§1.3):
   - `HasScope("write")`: the token has `write`. Pass.
   - `Of(doc.write)`: declared. Pass.
   - `Floor(doc.write, owner, false)`: no `Spec.Admin`. Pass.
   - `AdminOnly`: false. The kind is token, not guest. Pass.
   - Required args: `store` is the only required field of `DocsSetIn` (`pkg/commands/docs.go:300-306`). Pass.
4. The store floor: `Spec.Store`, level view → `Env.Check` → `kernelEnv.open(view, "docs.set")` → `Kernel.Open` → `Checker.Can`. The store row exists. `Level` gives:
   - audience member (`Role()` is member, and the person is not subscribed);
   - no system, store or owner source, and not @admin;
   - the grant `usr_mia` matches by id and gives `min(interact, admin) = interact`;
   - `kindCap`: a token with scopes has no ceiling.

   So `Level = interact ≥ view`, which is OK. The store is opened and **the decision is discarded** (`verb.go:282-284`).
5. `v.Run` → `decodeArgs[DocsSetIn]` (no unknown fields) → `writeDocs` → `applyDocs`. The item count is checked (`docs.go:154-159`). Then `e.open(view, "writing")` computes the **same decision a second time** (`:160`).
6. `Rules("shared")` is empty, so the defaults apply. `CanWrite("notes/a", usr_mia, interact)`: the path is not private, need is interact, and `meets` holds (`docs.go:164-174`; `rules.go:154-163`).
7. `s.Do(who(p, d))` commits as `Who{ID: usr_mia, Via: "http:tok_…", Level: "interact", Code: CodeRightOf(p) = false}` (`env.go:122-124`). No D9 check applies, because `notes/a` is not app code.

Observed result: `{"result":{"count":1,"rev":2,"versions":{"notes/a":1}}}`.

### 6.2 Token with scopes `[read]`: refused at the first gate (HTTP 403)

Steps 1-2 are as above. In step 3, `callable` → `HasScope("write")` is false for a token holding only `read` (`principal.go:107-108`) → `Errf("permission_denied", "this token lacks the write scope")` (`verb.go:327-329`). The store is never looked up. There is no trace and no level.

Observed: `{"error":{"code":"permission_denied","message":"this token lacks the write scope"}}`.

The same read-only token can read at its person's full level: `docs.get` returns 200. `Level` ignores scopes once there is at least one (`check.go:230-231`), as `TestReadTokensReadAtTheirLevel` asserts (`pkg/host/authz_test.go:80-97`). `explain.can --path notes/a --op write` with this token answers `ok: true, level: interact, need: interact`, because explain never runs `callable`.

### 6.3 Variants observed in the same probe

- **No grant** → `Can` gives Level none → `Code = not_found` (`check.go:290-293`) → `env.go:110-111`. Observed: `404 {"code":"not_found","message":"no store shared"}`.
- **A `view` grant** → passes the verb floor (`doc.write` needs only view) and fails the db rule in Run. Observed 403:

  ```json
  {"code":"permission_denied","message":"writing notes/a needs interact",
   "trace":["audience member (usr_…)","grant usr_… view on shared (direct)",
            "writing needs view","rule notes/a: write needs interact"]}
  ```

  The trace line comes from the **second** open (`what = "writing"`, `docs.go:160`). The table's own check (`what = "docs.set"`) left no trace because it passed.
- **A missing store** → `400 invalid_argument "docs.set needs store"` (`verb.go:311-315`).
- **An unknown argument** (with an interact grant) → `400 invalid_argument "docs.set takes no argument \"bogus\""`, raised in Run after the store floor (`def.go:127-133`).

## 7. Oddities and duplication

1. **`use('platform')` drops token scopes, so an admin's token without the admin scope regains admin.** `platformModule` rebuilds the caller as `PersonAs(v.Payer)`, a `user` principal (`pkg/doors/actors/platform.go:42-47`). It never copies `v.Scopes` the way `actAs` does (`pkg/doors/actors/modules.go:210-212`). In the probe, an admin's read+write token got `not_found` on `grant.set` for Mia's store when calling directly. Through `actor.call` → an action calling `platform.grants.set` on the same store, the call succeeded and the grant was written. This needs an app with `slop.platform: ["grants.set"]` and the `platform` cell on for `@member`; the cell check uses the token's audience, member (`platform.go:29`).
2. **Five admin mechanisms** (§2): `Spec.Admin`, `AdminOnly` (redundant on all 23 `platform.admin` verbs; it matters only for `app.follow`, `sql.exec` and `sql.query`), `IsAdmin()` inside Run, the store level `admin` from `@admin`, and the view's `v.Role == "admin"` (`views.go:112`, `:602`).
3. **The store level is computed at least twice per store verb.** `Table.Call` discards the decision from `Stores.Check` (`verb.go:282-284`), and Run opens again with its own need and `what` (for example `docs.go:160`, `commands/actors.go:48`, `stores.go:154`). Denial traces come from whichever open fails.
4. **The `link.new`/`link.ls` admin bypass in Run is unreachable for a non-owner admin.** The table's floor (`store.owner`) runs first, and admins hold only `admin` (`check.go:188-190`). Only `link.rm` (StoreArg `"-"`, no table floor) reaches the bypass (`commands/access.go:143,172,185`). This is by reading; it was not tested.
5. **Scope and Effect disagree on purpose for some verbs, and there is no single "does this write" answer.**
   - `app.verb` and `eval` are Scope read but Effect write.
   - `sample.run` is Scope write but Effect stream, so MCP marks it not read-only and `eval --readOnly` refuses it.
   - `actor.call` is Scope write even for `requires: 'view'` actions.
   - The Effect default is duplicated (`verb.go:113-118`, `def.go:94-99`).
6. **`grant.set`/`grant.rm`/`link.*`/`mount.*` are not `govern`**, although the Effect doc names grants (`def.go:43`). App calls through `use('system')` therefore need no confirmation. Registry-document writes always confirm, whatever the Effect (`registry/documents.go:262-268`).
7. **`explain.can` disagrees with the dispatcher.** It never checks token scopes, `AdminOnly`, the guest-write rule or policy cells (§3.6, §6.2).
8. **Principal kinds are rebuilt lossily in several places.**
   - `viewPrincipal` makes a person principal from `v.User` (`pages/actors.go:22-31`).
   - The platform module drops scopes (item 1).
   - For a store visitor (`v.User == "store:<id>"`), `viewPrincipal`'s `PersonAs` finds no person and returns nil. The actor's remote db reads through `_stores` or aliases are then judged as an anonymous visitor rather than as `store:<id>` (`actor/modules.go:285`, `caps/db/db.go:157`, `pages/space.go:23-25`). This is by reading; it was not tested.
   - `use('stores')` always acts as `store:<id>`, even with a person behind the event (`actor/modules.go:603`).
9. **`kindCap` treats a token as "has any scope or not"** (`check.go:230-231`). Scopes cap verbs at `verbs.callable` and safe methods at API mounts (`pages/apitoken.go:44-50`), never levels. `VisibleStores` applies no ceiling at all (`kernel/visible.go:11-21`).
10. **The guest-write check is on `Kind == guest`** (`verb.go:341`). Pending members, whose audience is guest, pass it and are capped at interact only through `kindCap`. `callable` dereferences `p.Kind` and would panic for a nil principal (`verb.go:336`, `:341`), unlike the nil-safe `Principal` methods. Every door refuses nil before calling.
11. **`grant.set` accepts `owner`** (`commands/stores.go:161-164`), but `Level` caps grants at admin (`check.go:211-212`). `grant.set` also limits the granted level to the granter's own level (`stores.go:165-167`).
12. **Policy oddities.** The `agent` capability has no cell of its own and uses `sample` (`views.go:119-122`). The `SetPolicy` error message omits `stores` (`policy/policy.go:144`). Page cells are frozen at view open and refreshed only on an epoch change (`views.go:183-186`, `live.go:636-651`). Actors read cells per call, but `use()` availability is fixed at actor build time (`commands/policy.go:116-118`).
13. **Stale payer comments.** `actor.go:48-50` and `caps/sample/sample.go:8-11` say the owner pays for alarms; the code charges `store:<id>` (§4.2). Store-to-store calls carry no payer, so the callee cannot sample (by reading).
14. **The error shape and code set differ per door.** Verbs use `verbs.Error` with HTTP status. Pages use `rtFail` with HTTP 200 and the codes `not_granted`, `capability_removed` and `revoked`. API mounts use `insufficient_scope`. Actors use `actor.Error` with `confirmation_required`. MCP has its own wrapper.
