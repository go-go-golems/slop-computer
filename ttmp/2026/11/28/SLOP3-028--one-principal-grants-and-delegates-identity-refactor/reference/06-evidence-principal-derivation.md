---
Title: "Evidence: principal derivation and the actor's caller"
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

# Evidence: principal derivation and the actor's caller

This file records where slop derives, copies, mutates or rebuilds an `access.Principal` after a request has been authenticated. It also records what a store's actor learns about its caller. It describes current behavior only, with file:line evidence for each claim. Proposals belong in the design doc.

**Revision read.** Worktree `task/slop3-027-grove-workbench` at `5f1253a`, which is `origin/main` `c5c6658` plus nine SLOP3-027 commits. Four of those commits touch `pkg/`: `0f7a5ea` (eval P0), `9e707bf` (ctx.visitor.via P1), `414f310` and `29fd2e9` (grove). Code that exists only on this branch is marked **[branch]**. Paths are relative to the repo root.

**Evidence levels.** Each claim below comes from reading the source. Claims marked *(test)* are also asserted by a test on this branch. Nothing here was executed. Where a behavior is inferred from reading and no test asserts it, the text says *(by reading)*.

---

## 0. The principal and where it is first built

`access.Principal` (`pkg/access/principal.go:21-35`) has these fields: `Kind` (user | guest | token | store | system), `Person *sysdb.Person`, `TokenID`, `TokenName` **[branch, :25-27]**, `Scopes`, `Store`, `Trusted` and `Via`.

| Constructor / first mutation | Where | What it does |
|---|---|---|
| `access.PersonPrincipal(p, via)` | `pkg/access/principal.go:41-47` | Builds `Kind` user or guest from a `sysdb.Person`. It does **not** refuse a disabled account. |
| `web.Sessions.PersonAs(ctx, id, via)` | `pkg/doors/web/web.go:79-85` | Loads the person by id and returns nil if they are gone or `RoleDisabled`. Otherwise it returns `PersonPrincipal`. The comment at :74-78 says that "sessions, tokens, views, previews and apps acting for their payer" all turn a stored id into a principal here. |
| Main-host bearer token | `pkg/doors/web/web.go:47-57` | Calls `PersonAs(t.Person, "http")` and then **mutates** it in place: `p.Kind, p.TokenID, p.TokenName, p.Scopes = KindToken, t.ID, t.Name, t.Scopes` (:56; TokenName **[branch]**). |
| Main-host session cookie | `pkg/doors/web/web.go:59-71` | `PersonAs(sess.Person, "http")`. The session itself is returned beside the principal (for CSRF) and is not stored in it. |
| API door Via | `pkg/doors/api/api.go:40-44, 54-56` | Mutates `p.Via` to "http" (token) or "office" (session). Then, if the client sends `X-Slop-Via: cli` with a token, it sets "cli". |
| MCP door Via | `pkg/doors/mcp/mcp.go:81, 86` | Accepts tokens only and sets `p.Via = "mcp"`. |
| Live-host site cookie | `pkg/doors/pages/live.go:82-102` | `PersonAs(sess.Person, "page")`. |
| New guest | `pkg/doors/pages/live.go:105-126` | `access.PersonPrincipal(g, "page")` directly (:125), bypassing `PersonAs`. |
| API-mount bearer token | `pkg/doors/pages/apitoken.go:36-41` | Same code as `web.go:52-56`: `PersonAs(t.Person, "http")`, then the same four-field mutation. |
| `access.System` | `pkg/access/principal.go:116` | Not referenced outside `pkg/access` in non-test code. `KindSystem` is read only in `credOf` (`pkg/actor/manager.go:427`). |

`web.WithPrincipal` (`pkg/doors/web/web.go:104-107`) stores the principal in a context under an unexported key. Nothing reads that key: `grep ctxKey{}` finds only the setter. Every caller also passes `p` explicitly to `verbs.Table.Call` (`pkg/verbs/verb.go:269`).

---

## 1. Trusted modules and platform calls

### 1.1 Installation and gating

- `actors.Door.Install` (`pkg/doors/actors/modules.go:48-69`) does four things. It wires `m.Grant` to `Gov.ModuleGrant` (:49-52). It provides `platform` only when the app lists ops in `slop.platform` and the policy allows `platform` for some audience (:55-60). It registers `system` and `workshop` as `ClassTrusted` (:63-68). It also provides `room` and `sample`.
- `use(name)` for a catalog module is handled by `catalogModule` (`pkg/actor/catalog.go:224-256`). A trusted module returns null unless it is declared in `app.json slop.modules` (:231-233) and holds a *current* grant (:234-236).
- `intercept` (`pkg/actor/catalog.go:264-300`) wraps every function. On each call it rechecks `a.m.trusted(app, module)` (:281-283).

### 1.2 The call path: `callVerb` → `actAs`

`callVerb` (`pkg/doors/actors/modules.go:145-183`) takes four steps:

1. It rechecks `s.Gov.Trusted(ctx, a.App(), module)` (:154). This is the second recheck, after `intercept`.
2. It calls `p := s.actAs(a, module, v.Scope != verbs.Read)` (:157). "Write" here is decided by the verb's **scope**, not its effect. Contrast `eval`, which switched to effect **[branch]** (`pkg/commands/eval.go:86-89`).
3. For governance it requires `p.Person != nil` (:159-161) and runs `s.Verbs.Check(p, …)` (:164). It then asks `s.Confirm.Check(p.Person.ID, a.Visitor().View, app, …)` (:171). Confirmations are keyed by person and page view.
4. It runs `s.Verbs.Call(web.WithPrincipal(ctx.Background(), p), p, name, args)` inside `a.IO` (:176-182), so the call happens off the turn, and the verb applies its ordinary checks to `p`.

`actAs` (`pkg/doors/actors/modules.go:192-214`) **rebuilds** the principal from the turn's `actor.Visitor`, which comes from `a.Visitor()` (`pkg/actor/modules.go:126-132`, the root event's visitor):

| Visitor `ID` | Result | Evidence |
|---|---|---|
| `store:<id>` (alarm, reactor, setup, or another store's call) | If `write`, it throws "a module write needs a person". Otherwise it builds `&access.Principal{Kind: store, Store: id, Via: "app:"+app}` and sets `Trusted = Gov.Trusted(app, module)`. This is the third trust read. | :195-202 |
| `""` (id-less visitor) | throws "no person to act as" | :203-205 |
| person id | `PersonAs(ctx, id, "app:"+app)`: a fresh DB read, so the current role and disabled state apply. It throws if nil. | :206-209 |
| person id with `v.Scopes != nil` | It then mutates the result: `p.Kind, p.Scopes = KindToken, v.Scopes` | :210-212 |

**Which token limits survive `actAs`:**

| Field of the original token principal | After `actAs` | Consequence |
|---|---|---|
| `Scopes` | kept, copied into the visitor at `pkg/actor/manager.go:400-402` | `HasScope` and the role ceiling (`Role()`, `principal.go:82-90`) still apply. |
| `Kind` token | restored at `modules.go:211` | — |
| `TokenID`, `TokenName` | **dropped** (never copied) | `ViaLabel()` (`principal.go:66-75`) gives `app:<app>`, without the `:tok_…` suffix the door had. Writes made through the module cannot be traced to the token in the system log. |
| `Via` (cli/mcp/http/page/…) | **replaced** by `app:<app>` | The original door is lost to the verbs. |
| Session or token revocation | not checked; only the *person* is re-read | A revoked token's scopes still live in an in-flight event's visitor. *(by reading)* |

### 1.3 `use('platform')` (platform.go)

`platformModule` (`pkg/doors/actors/platform.go:24-75`) differs from `actAs` in four ways:

- It keys on `v.Payer`, not `v.ID` (:42-45). For persons, `Payer == Person.ID` (`manager.go:397-399`), so the two agree. For an id-less visitor `Payer` is "" and the call throws (:42-43).
- For persons it calls `PersonAs(ctx, v.Payer, "app:"+app)` (:45) and **never restores `Kind` token or `Scopes`**. A token caller's platform call therefore runs with the person's full session authority. One consequence is that an admin's token without the admin scope acts as a full admin, because `Role()` returns member only for `KindToken`. *(by reading; no test covers platform with a scoped token)*
- For `store:<id>` visitors it builds a store principal without `Trusted` (:36-40) and does **not** refuse writes. Each op's verb decides, using grants to `store:<id>`. An existing test covers an alarm doing `platform.grants.set` (`pkg/host/authority_test.go:255-300`).
- The verb call is **synchronous inside the turn** (:53). It does not go through `a.IO`, unlike `callVerb`.

### 1.4 `use('workshop')` extras (modworkshop.go)

`drop`, `exec`, `mountApp`, `embed`, `renewEmbed` and `closeEmbed` each recheck `Gov.Trusted(app, "workshop")` (:72, :93, :119, :192) and call `actAs(a, "workshop", true)` (:75, :100, :122, :206, :221, :238). Because they pass `write = true`, they always refuse store visitors. `embed` hands the rebuilt principal to the page door's `Embed`, which refuses `KindToken` with the message "a view would not keep the token's scopes" (`pkg/doors/pages/embed.go:132-133, 157-161`). A token caller's `actAs` result is KindToken, so embedding refuses it.

### 1.5 How trust rows are granted, and what `Trusted` buys

- The `app.trust` verb (`pkg/commands/actors.go:109-145`) is `AdminOnly` with `authz.PlatformAdmin`. A trusted-class module must be declared in `slop.modules` (:126-128). The verb calls `Gov.TrustModule(ctx, p.ID(), p.ViaLabel(), app, module, config)` (:140) and restarts the app (:143). `app.untrust` is at :146-160.
- Rows live in `app_modules` (`pkg/policy/modules.go:29-46`) with `granted_by`. A grant is **current** only while `granted_by = 'system' OR p.role = 'admin'` (`:25`, read at :74-80). `Gov.Trusted` is `ok && Current` (:67-70).
- Trust is keyed by **app, not store**: `a.App()` everywhere. Every instance of a trusted app inherits it.
- `system` deliberately omits `app.trust` (`pkg/doors/actors/modsystem.go:13-14`).
- A store principal with `Trusted` set counts as an admin in three places. `IsAdmin()` returns true (`principal.go:95`). `AudienceOf` returns `AudAdmin` (`pkg/access/check.go:98-101`). The level check then grants "admins are admin on every store" (`check.go:188-190`). So a trusted reactor reads with admin audience on every store, but only through `actAs`, and only reads (`modules.go:196-198`).
- `system:` reactors also need `slop.modules` to include `system` and a current trust row (`pkg/actor/sysreact.go:70-73`).

---

## 2. Page views

### 2.1 What a view stores about its viewer

`rt.View` (`pkg/rt/views.go:33-75`) stores the viewer as **a person id string**, `User` (:39). Beside it are `Name`, `Role` (the audience), `Level`, `Caps`, `Policy` (cells at open), `Space`, `Kind` (viewer | agent | actor), `Epoch` and the view's own `Secret`. It keeps **no session id, no token id, no scopes and no principal kind**.

- `openView` (`pkg/doors/pages/views.go:154-198`) sets `User: p.ID()` (:187) after `Access.Can(p, store, view)` (:156).
- The only openers are two. One is the live-host shell (`siteOpenView`, `live.go:256-315`), which uses the site cookie (`sitePrincipal`, `live.go:82-102`) or a fresh guest (`live.go:289`). The other is `Embed` (`embed.go:125-155`), which refuses tokens (:132-133). So views are opened only for sessions, never tokens. `Kind: "agent"` is never assigned: `grep` finds only `Kind: "viewer"` at `views.go:188` and `rt.KindActor` (`pkg/actor/modules.go:285`).
- A view authenticates later calls with its secret (`viewOf`, `views.go:231-251`) and is rechecked when the system epoch moves (`confirm`/`recheck`, `live.go:609-645`). `siteLogout` (`live.go:413-419`) deletes the session but **does not close that person's views**. They live until `ViewTTL` (`pkg/rt/views.go:21`, one hour), and renewing one needs a site cookie whose person matches `v.User` (`live.go:321-322`). *(by reading)*

### 2.2 `viewPrincipal`: one rebuild for every RPC

```go
// pkg/doors/pages/actors.go:22-31
func (s *Door) viewPrincipal(ctx context.Context, v *rt.View) *access.Principal {
	if v.User == "" { return nil }
	via := "page"
	if v.Kind == rt.KindActor { via = "actor" }
	return s.Web.PersonAs(ctx, v.User, via)
}
```

The result is always `KindUser` or `KindGuest`, never a token. If the person is now disabled or gone, it returns nil. Callers then treat the viewer as an *anonymous visitor*, and the epoch recheck closes the view (`live.go:631-645`).

**RPC table** (`views.go:568-597`). `viewRPC` (`views.go:606-662`) first gates each method by `grantedCaps` and by `viewMay`, which checks the cached `v.Level` and `v.Role` (:600-604).

| Method(s) | How identity is used |
|---|---|
| `db.get/query/subscribe/write/acquire` | Own store: the cached `v.Level`, and `viewWho(v)` = `store.Who{ID: v.User, Via: "page", Level: v.Level}` (`views.go:678-680`). Another store or alias: `capsdb` → `dbHost.Viewer` → `viewPrincipal` (`space.go:23-25`; `pkg/caps/db/db.go:157, 176`). Registry docs: `regHost.Viewer` / `ActingApp` (`registry.go:26-35`). |
| registry document writes | `ActingApp` = `PersonAs(v.User, "app:"+v.App)` (`registry.go:30-35`), the same label a trusted module uses. It is used by `regPrincipal` / `regRows` and the write path (`pkg/registry/documents.go:36-51, 269`). |
| `slop.call` | `VisitorOf(viewPrincipal(v), v.Target)`, then `vis.View = v.ID`, then `A.Call(…, "page")` (`actors.go:56-58`). |
| `slop.read` | `Registry.Binding(v.Target, alias)`, then `K.Open(viewPrincipal(v), target, view)`. It reads **as the viewer**, by the viewer's own level on the target (`actors.go:74-89`). |
| `slop.stores` | `viewPrincipal`, then `K.VisibleStores(p)` (`storesrpc.go:35-39`). `storeTitle` rebuilds **again** from `p.ID()` with `PersonAs(uid, "page")` (:57, :66-69). |
| `files.list/read` | `reachableStores` → `viewPrincipal` (`rtfiles.go:37-38`); `filesStore` level on another store (`rtfiles.go:90`). |
| `artifact.publish` | `who.Code = authz.CodeRightOf(viewPrincipal(v))` (`rtassets.go:171-172`). |
| `user.*`, `sample.limits`, `agent.limits`, the hello `me` | `v.User` and `v.Role` directly (`views.go:948-970`; `sample.go:94-99, 134, 212`). `userInfo` also builds `VisitorOf(viewPrincipal)` and `.Seen(v.Caps, true)` (`views.go:955-958`). |
| `room.*`, `assets.*`, `permissions.state` | The cached view fields. |
| the agent endpoint | `capagent.View{User: v.User, App, Audience: v.Role}` (`agent.go:59`), turned into an `httpapi.Principal{ID: v.User}` (`pkg/doors/pages/agent/agent.go:183-189`). |
| idempotency keys | `onceKey{v.Target, v.User, key}` (`views.go:644`). |

Actor HTTP routes do not go through a view. `serveActorRoute` (`actors.go:145-231`) receives the site-cookie principal, or the API-mount token from `apitoken.go`, and builds `VisitorOf(p, store)` (:176) for `A.Serve`, which uses event via "http" (`pkg/actor/manager.go:727-729`).

### 2.3 Preview (preview.go)

A preview row stores only `Person: p.Person.ID` (`pkg/commands/preview.go:28-30, 53`; tokens are allowed). Each request rebuilds `PersonAs(pv.Person, "preview")` and checks `Can(view)` (`pkg/doors/pages/preview.go:29-37`). There is no cookie: the label works as a bearer capability for up to `PreviewTTL`.

### 2.4 The actor's own `db` reuses the page machinery

`Actor.dbView` (`pkg/actor/modules.go:274-290`) builds `rt.View{Kind: KindActor, User: vis.ID, Role: vis.Audience, Level}`. Its paths into other stores go through `capsdb` (`m.Paths = s.db`, `pkg/doors/pages/door.go:105-107`), so the viewer is again `viewPrincipal`, which calls `PersonAs(vis.ID, "actor")`. Two consequences follow:

- A token caller's scopes are **not** applied to the actor's db reads of other stores.
- For a **store visitor** (`vis.ID = "store:<id>"`), `PersonAs` finds no person and returns nil, so the level on other stores is the **anonymous** level, not the grant to `store:<id>` that `use('stores')` uses. *(by reading)*

---

## 3. eval, app verbs, `actor.call --as`, `subjectPrincipal`

- **eval** (`pkg/commands/eval.go:43-90`): `inner := *p; inner.Via = "eval"` (:46-47). This is a shallow copy: `Person` and `Scopes` are shared. Every `slop.<verb>()` call is `e.Verbs.Call(ctx, &inner, …)` (:90). The outer door (cli/http/mcp) is lost; the test expects door "eval" *(test: `pkg/host/visitor_via_test.go:68-69`)*. **[branch]** The admin gate is `eval.access: admins` (:33-35), and `readOnly` is decided by `Effect` (:86-89).
- **app.verb** (`pkg/commands/appverbs.go:206-246`): `inner := *p; if inner.Via == "" { inner.Via = "verb" }` (:225-228). The outer Via is kept, so an app verb's calls carry the door the verb was reached by. `inner` goes to `appverbs.Board{Via}` (:229), to `title()` (:231, :249-264), and to `tableCaller` (:234, :349-373), which calls `Table.Call(ctx, c.p, …)`.
- **actor.call** (`pkg/commands/actors.go:43-81`): without `--as`, `caller, via := p, p.ViaLabel()` (:56). With `--as`, the caller must be `IsAdmin` (:58-60), `store:` and `@group` are refused (:61-63), and `caller = subjectPrincipal(as)`, `via = "cli (as X, by admin)"` (:64-68). Then `vis := VisitorOf(caller, store)` and **[branch]** `vis.CameWith(p)` (:77-78) keep the *admin's* credential in `ctx.visitor.via` *(test: `visitor_via_test.go:70-74`)*. The visitor's `Level`, `Audience`, `Payer` and `LLM` are the person's; `Scopes` is nil, because the person principal is not a token.
- **subjectPrincipal** (`pkg/commands/access.go:22-41`): "anonymous" → nil. `store:<id>` → `&Principal{Kind: store}` (no Via, no Trusted). Otherwise a person by id or email → `access.PersonPrincipal(p, "")`, which does **not** refuse disabled accounts and has an empty Via. `groupPrincipal` (:48-58) builds a synthetic person `usr_any-<role>`. It is used by `explain.can` (:61-80) and `actor.call --as`.

---

## 4. Store-to-store: `use('stores').open(alias).call(...)`

`storesModule` is at `pkg/actor/modules.go:593-717`.

- **Alias.** `Registry.BindingOf(a.st.ID, alias)` (:598) returns a `registry.Binding{Store, Alias, Target, Assets, Prefix, Level}` (`pkg/registry/bindings.go:15-22, 31-38`). `bind.set` needs `StoreAdmin` on the *holder* only (`pkg/commands/actors.go:349-363`). The target's consent is the separate grant to `store:<holder>`. `Binding.Level` is used **only** for page db prefixes and the files cap (`pkg/caps/db/db.go:81-93`, `pkg/doors/pages/rtfiles.go:76-79`). `use('stores')` ignores it.
- **Principal.** `me := &access.Principal{Kind: store, Store: a.st.ID}` (:603) has no Via and no Trusted, and is the *calling store itself*.
- **Level.** `fresh()` (:608-618) runs `Access.Can(cx, me, target, LevelView)` on every handle use, inside the calling turn. The level a store principal holds on another store comes only from grants whose subject is `store:<id>` (`pkg/access/check.go:124-129`) or from being the store itself (:182-183).
- **The `stores` policy cap** (`pkg/policy/policy.go:20`) does **not** gate `use('stores')`: there is no `need("stores")` in `storesModule`. It gates `_stores` in the db path space (`modules.go:287`; `pkg/caps/db/db.go:72-76`; `views.go:189`).
- **call.** `vis := Visitor{ID: "store:"+a.st.ID, Audience: "store", Level: lv, Cred: "store" [branch]}` (:710), then `a.io(… m.Call(ctx, target, action, payload, vis, "store:"+a.st.ID))` (:711-713). The callee's `mayCall` checks `lv` against the action's `requires` (`pkg/actor/manager.go:600-602, 620-636`).
- **What the callee sees.** `ctx.visitor` is `{id: "store:<caller>", name: "", audience: "store", level: lv, guest: false, subscribed: false, via: {door: "actor", kind: "store", token: null, tokenName: null}}`. No `llm` appears, because `withLLM` is not called and the field is omitempty. `Payer` is "", so `use('sample')` refuses "a visitor without an id cannot use the LLM" (`pkg/caps/sample/sample.go:57-59`). The originating person is **not** carried.
- **Callee modules act as the caller store.** In the callee, `actAs` and `platform` cut `store:` from `v.ID` and build `Store: <caller id>` (`pkg/doors/actors/modules.go:195-200`; `platform.go:36-40`). `Trusted` is computed from the **callee's** app (`a.App()`). So the callee's code acts with the caller store's grants, and with the callee app's trust. Meanwhile the callee's own `use('stores')` acts as the callee (`me = a.st.ID`). *(by reading)*

---

## 5. The actor's view of its caller

### 5.1 `actor.Visitor` (`pkg/actor/actor.go:40-65`)

| Field | JSON (ctx.visitor) | Set by |
|---|---|---|
| `ID` | `id,omitempty` | `p.ID()`: usr_…, store:<id>, or "" |
| `Name` | `name` | person name or email local part, or `p.Store`; cleared by `Seen` without the `profile` scope |
| `Audience` | `audience` | `Access.Level(p, row).Audience` |
| `Level` | `level` | level name, with "none" mapped to "" (`manager.go:394-396`). Note that `actor.d.ts:27` documents "none". |
| `Guest`, `Subscribed` | `guest`, `subscribed` | person kind; audience == subscriber |
| `LLM` | `llm,omitempty` | `withLLM` |
| `Payer` | hidden | `Person.ID`; `store:<id>` for storeVisitor |
| `Scopes` | hidden | token scopes (`manager.go:400-402`) |
| `View` | hidden | page view id (`pages/actors.go:57`) |
| `Cred`, `TokenID`, `TokenName` **[branch]** | hidden | `CameWith` |
| `Via *Via` **[branch]** | `via,omitempty` | only on the copy the handler sees (`actor.go:903`) |

`Via` **[branch]** (`actor.go:71-85`) has `door`, `kind`, `token` and `tokenName`.

### 5.2 Builders

- `VisitorOf(ctx, p, storeID)` (`pkg/actor/manager.go:376-404`) is the only principal→Visitor conversion. It sets ID, CameWith, Name and Guest, then Level and Audience from `Access.Level`, then Subscribed, Payer, Scopes, and finally `withLLM`. Its callers are `pages/actors.go:56` (slop.call), `pages/actors.go:176` (routes), `pages/views.go:956` (hello) and `commands/actors.go:77` (actor.call).
- `CameWith` and `credOf` **[branch]** (`manager.go:411-433`) map nil to anonymous, token to token, store to store, system to system, Person nil to anonymous, and anything else to "session". A **guest account** is therefore "session" *(test: `visitor_via_test.go:87-89`)*.
- `storeVisitor` (`manager.go:355-363`) is `{ID: "store:"+id, Name: id, Level: "owner", Audience: "store", Payer: "store:"+id, Cred: "store" [branch]}` plus `withLLM`. It is used for setup (:498), reactors (:818, `sysreact.go:84`) and alarms (:1047). The `Payer` comment at `actor.go:48-49` ("the store's owner for alarms and reactors") is stale: the payer is `store:<id>`.
- `withLLM` (`manager.go:366-373`): with an empty Payer the visitor gets an empty `&llm.LLM{}`; otherwise `Ledger.LLMFor(payer, audience)`.
- The hand-built store-call Visitor (`modules.go:710`) skips Name, Payer and withLLM.

### 5.3 What the handler gets

- `Seen(caps, page)` (`actor.go:885-895`) returns a store visitor unchanged. Without the `profile` scope it clears Name and TokenName **[branch]**. For pages only (`page = true`), it clears ID unless the app declares `user`.
- `ctxObject` (`actor.go:899-952`) builds `seen := ev.visitor.Seen(caps, false)` and then `seen.Via = viaOf(ev, seen)` **[branch]** (:902-903). It exposes the same JS object as both `ctx.visitor` and `ctx.principal` (:905-906). `ctx.need` and `ctx.needAudience` read the **raw** `ev.visitor.Level` and `.Audience` (:927-943).
- `viaOf` **[branch]** (`actor.go:88-114`) walks to the root event. If `Cred` is empty it infers the kind from the ID, and **a non-empty non-store ID defaults to "session"** (:98-101). `door` **[branch]** (`actor.go:117-135`) maps `ev.kind == "http"` to "route" and a `store:` via to "actor". Otherwise it takes the via label up to the first ':' or ' ', with "" → "http" and "activate" → "setup".
- The turn records `store.Who{ID: ev.visitor.ID, Via: ev.via, Level: ev.visitor.Level}` (`actor.go:678`). Continuations copy `visitor` and `via` from their parent (`continueWith`, `actor.go:830-834`; `Later`, `modules.go:108`).
- **System reactions** (`pkg/actor/sysreact.go:76-149`) run as `storeVisitor` with via "reactor". The person who caused a system change reaches the reactor only as data: `sysdb.LogEntry{Principal, Via}` (`pkg/sysdb/sysdb.go:177-184`), passed as the handler's argument (:137).

### 5.4 Declarations

- `pkg/apptypes/actor.d.ts:19-52`: `Visitor`, with `via: VisitorVia` **[branch]** and kind `'session'|'token'|'store'|'system'|'anonymous'`. The `Ctx` type has `visitor` and `principal` ("The same as visitor") at :55-58.
- Page side: `web/runtime/src/caps.ts:15-20` (`Viewer`, "the facts an actor reads from ctx.visitor") and :318 (`slop.visitor()` returns the hello's `me.visitor`). That copy comes from `Seen(v.Caps, true)` and has **no `via`**, because `ctxObject` alone sets it.
- The page's `slop.stores.open(alias)` (`caps.ts:276-283, 304-310`) reads **as the viewer** (`slop.read`). The actor's `use('stores').open(alias)` reads **as the store**. The alias is the same, but the principals differ.

---

## 6. Every mutation, copy and rebuild (non-test code)

| # | Site | Pattern | Why it exists |
|---|---|---|---|
| 1 | `pkg/doors/web/web.go:52, 56` | `PersonAs` + mutate Kind/TokenID/TokenName/Scopes | Turns a token into a token principal on the main host. |
| 2 | `pkg/doors/web/web.go:67` | `PersonAs(sess.Person, "http")` | Session cookie on the main host. |
| 3 | `pkg/doors/pages/apitoken.go:36, 41` | copy of #1 | Bearer token on an API mount (SLOP3-012). |
| 4 | `pkg/doors/pages/live.go:94` | `PersonAs(sess.Person, "page")` | Site cookie on a live host. |
| 5 | `pkg/doors/pages/live.go:125` | `PersonPrincipal(g, "page")` | A brand-new guest. |
| 6 | `pkg/doors/api/api.go:41, 43, 55` | `p.Via = …` | Labels the door (http, office, or cli from a header). |
| 7 | `pkg/doors/mcp/mcp.go:86` | `p.Via = "mcp"` | Labels the door. |
| 8 | `pkg/doors/pages/actors.go:30` | `PersonAs(v.User, "page"/"actor")` (`viewPrincipal`) | A view keeps only a person id, so every RPC and the actor's db rebuild from it. |
| 9 | `pkg/doors/pages/storesrpc.go:68` | `PersonAs(uid, "page")` | `storeTitle` takes an id rather than the principal it already had. |
| 10 | `pkg/doors/pages/registry.go:34` | `PersonAs(v.User, "app:"+v.App)` | Registry documents act "as the person through the app". |
| 11 | `pkg/doors/pages/preview.go:29` | `PersonAs(pv.Person, "preview")` | A preview row keeps only a person id. |
| 12 | `pkg/doors/actors/modules.go:199-200` | `&Principal{store}` + `Trusted = …` | A trusted module called with nobody behind it. |
| 13 | `pkg/doors/actors/modules.go:206, 211` | `PersonAs(v.ID, "app:")` + mutate Kind/Scopes | A trusted module acting as the visitor. |
| 14 | `pkg/doors/actors/platform.go:40` | `&Principal{store}` | A platform op with nobody behind it. |
| 15 | `pkg/doors/actors/platform.go:45` | `PersonAs(v.Payer, "app:")` | A platform op as the visitor, with scopes dropped. |
| 16 | `pkg/commands/eval.go:46-47` | `inner := *p; inner.Via = "eval"` | Labels a program's calls. |
| 17 | `pkg/commands/appverbs.go:225-228` | `inner := *p; Via ||= "verb"` | An app verb's calls keep the door. |
| 18 | `pkg/commands/access.go:27, 40, 52` | `&Principal{store}`, `PersonPrincipal(p, "")`, synthetic `usr_any-<role>` | `explain.can --subject` and `actor.call --as`. |
| 19 | `pkg/commands/policy.go:183, 192` | `&Principal{store}`, `PersonPrincipal` | `llm.usage` for another subject (audience only). |
| 20 | `pkg/commands/billing.go:126` | `PersonPrincipal(pp, "")` | `sub.show` audience for another person. |
| 21 | `pkg/access/check.go:265` | `PersonPrincipal(creator, "")` | A link creator's level (dead-link check). |
| 22 | `pkg/actor/modules.go:603` | `&Principal{store, a.st.ID}` | The `use('stores')` handle. |
| 23 | `pkg/doors/pages/actors.go:322` | `&Principal{store, storeID}` | Serving a bound store's asset from an actor route. |
| 24 | `pkg/actor/manager.go:376-404`, `:411-417` | principal → `Visitor`; `CameWith` overrides the credential | The actor boundary. A principal never crosses into an actor. |
| 25 | `pkg/actor/modules.go:710`, `manager.go:360` | hand-built `Visitor{store:…}` | Store calls and the store's own events. |

`pkg/registry/stores.go:199` `g.Via = "direct"` sets a grant's Via, not a principal's.

---

## 7. Trace: page button → actor action → `use('stores').open('crm').call('add', …)`

Setup: Bea is signed in on a live host. App store `S` (app `A`) has an alias `crm` → store `C` (app `B`) and a grant `store:S` interact on `C`.

| Hop | Principal / Visitor that exists | What the code there sees |
|---|---|---|
| 1. Open the page | `sitePrincipal` = `PersonAs(bea, "page")`, `KindUser` (`live.go:94`); `openView` stores `User: "usr_bea"`, `Level`, `Role` (`views.go:187`) | The view holds a string id. The principal is dropped after the open. |
| 2. Click: runtime `slop.call` | Bearer = view secret; `viewOf`; `grantedCaps` + `viewMay(ActorCall)` on the cached level (`views.go:600-604, 626-634`) | No principal yet. |
| 3. `rpcSlopCall` | `viewPrincipal` = `PersonAs("usr_bea", "page")`, a second DB read (`actors.go:22-31, 56`). Then `VisitorOf` gives `{ID usr_bea, Name, Audience member, Level interact, Payer usr_bea, Cred session, Scopes nil}` and `vis.View = v.ID` (`actors.go:57`) | Level and audience are recomputed fresh, separately from the view's cached ones. |
| 4. `Manager.Call(S, action, vis, "page")` | `mayCall(vis.Level)` (`manager.go:600-602`); event `{visitor: vis, via: "page"}`; `store.Who{usr_bea, "page", interact}` (`actor.go:678`) | — |
| 5. S's handler | `ctx.visitor` = `Seen(caps)` + `via {door: page, kind: session}` **[branch]** | Bea, by name only with the profile scope. |
| 6. `use('stores').open('crm')` | `BindingOf(S, "crm")`; `me = store:S`; `Can(store:S, C, view)` using only `store:S` grants (`modules.go:598-618`) | Bea is **not** consulted: her own level on C is irrelevant. |
| 7. `.call('add', …)` | `fresh()` again; `vis2 = {ID store:S, Audience store, Level interact, Cred store}` (`:710`); `a.io` → `m.Call(C, "add", vis2, "store:S")`. S's turn ends at the await. | — |
| 8. C's handler | `mayCall(interact)`; `ctx.visitor = {id: "store:S", name: "", audience: "store", level: "interact", via: {door: actor, kind: store}}` | **No trace of Bea.** It cannot sample (Payer ""). If it calls `use('system')` (B trusted), `actAs` gives `{store, Store: S, Trusted: B's trust}` and only reads. `use('platform')` acts as `store:S`. Its `use('db')` reads of other stores run as anonymous (§2.4). |
| 9. Return | C's result settles S's promise through a continuation event, which copies `visitor` = Bea and `via` = page (`continueWith`, `actor.go:830-834`) | S resumes as Bea. |

---

## 8. Oddities and duplication

1. **Identity is rebuilt from an id in at least 10 places** (§6 #8-#15). Views, previews and actor visitors keep a person id string, not the authenticated principal. So credential kind, token id and scopes cannot survive. `embed.go:157-161` says so outright.
2. **Scope handling is inconsistent between modules.** `actAs` restores `Kind` token and `Scopes` but drops `TokenID`/`TokenName` (`modules.go:210-212`). `platform` drops everything, so a token caller's platform op runs with session authority (`platform.go:45`). The actor's own cross-store `db` reads use the person principal (§2.4).
3. **A store-call callee acts as the caller store** in `actAs` and `platform` (`modules.go:195-200`, `platform.go:36-40`), but as itself in `use('stores')` (`modules.go:603`). `Trusted` mixes the callee app's trust with the caller store's identity.
4. **Store visitors get the anonymous level in `dbView`.** `PersonAs("store:…")` returns nil (`pages/actors.go:30`, `actor/modules.go:285`), while `use('stores')` uses `store:<id>` grants. The same "store reads another store" question gets two answers.
5. **The store-call Visitor is hand-built** (`modules.go:710`), with no Name, Payer or LLM, unlike `storeVisitor` (`manager.go:360`). An alarm can sample; a store-to-store call cannot.
6. **The trust check runs three to four times per trusted call**: `intercept` (`catalog.go:281`), `callVerb` (`modules.go:154`), `actAs` (`:200`), and the workshop extras (`modworkshop.go:72/93/119/192`).
7. **"Write" means different things.** `callVerb` uses `v.Scope != Read` (`modules.go:157`), while eval **[branch]** uses `Effect` (`eval.go:86-89`).
8. **Token principal construction is duplicated** verbatim (`web.go:52-56` and `apitoken.go:36-41`). `PersonAs` + `PersonPrincipal` + `subjectPrincipal` are three ways to make a person principal, and only `PersonAs` refuses disabled accounts.
9. **Via is mutated in place** on a freshly built principal by each door (`api.go:41-55`, `mcp.go:86`), and overwritten again by copies (`eval.go:47`, `actAs` "app:"). eval loses the outer door; app.verb keeps it. `--as` hard-codes the door "cli" even over HTTP or MCP (`actors.go:68` + `door()` cut at ' '; *test: `visitor_via_test.go:73-74`*).
10. **`viaOf` fails open to "session"** for a Visitor with an ID and no `Cred` (`actor.go:98-101`). Today every builder sets Cred **[branch]**, but a new hand-built Visitor would pass a `kind === 'session'` check.
11. **`--as anonymous` produces `kind: token`** (or session) with no id. `CameWith(p)` applies the admin's credential to a nil caller (`actors.go:77-78`; *test: `visitor_via_test.go:73`*).
12. **During `--as`, module writes are attributed to the impersonated person.** `actAs` rebuilds from `v.ID`, labels the result `app:<app>`, and drops the admin's id that the event's via carried (`modules.go:206`).
13. **Two levels per page call.** `viewMay` uses the cached `v.Level`; `VisitorOf` recomputes it (`views.go:600-604` vs `manager.go:389-392`). They are kept consistent only by the epoch recheck.
14. **Sign-out does not close views** (`live.go:413-419`). A view outlives its session for up to `ViewTTL`.
15. **Dead or stale code.** `web.WithPrincipal` is never read (`web.go:104-107`). `access.System` is unused outside `pkg/access`. `View.Kind` "agent" is never set (`rt/views.go:49`). The `Visitor.Payer` comment is stale (`actor.go:48-49`). `actor.d.ts:27` says level "none", but the code sends "" (`manager.go:394-396`).
16. **The page `visitor` copy has no `via`** (`views.go:957`; `caps.ts:318`), although the runtime says it carries "the facts an actor reads from ctx.visitor".
17. **The `stores` policy cap gates only `_stores` paths, not `use('stores')`** (`policy.go:20`; no `need("stores")` in `modules.go:593-717`). `Binding.Level` is ignored by `use('stores')`.
