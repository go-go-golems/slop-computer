---
Title: 'Review: identity, access, policy, billing, model access and capabilities'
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
LastUpdated: 2026-12-05T21:39:58.308743021-05:00
WhatFor: ""
WhenToUse: ""
---

# Review: identity, access, policy, billing, model access and capabilities

## Scope and method

**Area.** `pkg/access` (with `accesstest`), `pkg/authz`, `pkg/identity`,
`pkg/policy`, `pkg/billing` (with `stripe`), `pkg/llm` (with `gepp`),
`pkg/caps` (`db`, `room`, `sample`): about 7,700 lines of non-test Go at
revision `d16fc496`.

**Read in full:** every non-test file of `pkg/access`, `pkg/authz`,
`pkg/identity`, `pkg/policy`, `pkg/billing`, `pkg/billing/stripe`,
`pkg/llm` (`ledger.go`, `llmaccess.go`, `backend.go`, `request.go`,
`validate.go`, `fake.go`), `pkg/caps/db`, `pkg/caps/sample`; the metering
parts of `pkg/llm/gepp/sample.go` and the head of `pkg/caps/room/room.go`.
To follow callers I read `pkg/verbs/verb.go` (`Table.Call`, `gate`),
`pkg/kernel/open.go`, `pkg/kernel/billing.go`, `pkg/store/turn.go`
(`Store.Do`), `pkg/actor/manager.go` (`turnPermit`, `VisitorOf`,
`withLLM`), `pkg/doors/pages/views.go`, `live.go`, `actors.go`,
`sample.go`, `space.go`, `pkg/doors/pages/agent/meter.go`,
`pkg/doors/auth/pair.go`, `device.go`, `auth.go`, `pkg/host/host.go`,
`pkg/host/billing.go`, `pkg/commands/policy.go`, the relevant
`pkg/sysdb/migrations/*.sql` and `internal/archtest/roots_test.go`.

**Docs checked against the code:** `pkg/doc/topics/03-access-control.md`
and `50-llm-access.md`, in full.

**Ran:**
- A scratch Go module outside the repository
  (`/tmp/claude-1000/access-review.BA5B/mod`, `replace` pointing at the
  repository) with four probes, run with
  `GOWORK=off GOFLAGS=-mod=mod GOPROXY=off go test -tags sqlite_fts5 -v ./...`:
  the device login's stored secret, an OIDC email change, `Decide` without
  a `Need`, and the number of directory reads one `Decide` makes.
- A reference counter (`/tmp/claude-1000/access-review.BA5B/unused.py`)
  for exported functions with no non-test caller, each hit confirmed by
  `grep -rn`.
- The shared `sources/deadcode.txt` and `golangci-lint.txt` were read, not
  rerun.

The diary is `reference/11-diary-access-reviewer.md`.

## How it works

### Purpose and place

This area answers two questions for every request and every actor turn:
**who is acting** and **may they do this**. It also meters the one thing
that costs money (model tokens) and decides one input to "who is acting"
that comes from outside (a paid subscription).

- `pkg/identity` turns what a request presented (a cookie, a bearer secret,
  a pairing code, a device login, an OIDC sign-in) into a **principal**. It
  owns the people, sessions, delegates, guests, device codes, handoffs and
  trust rows of `system.db`.
- `pkg/access` defines the principal and the **checker**: audience, level,
  the verb gate, and the **permit** a store requires before it commits a
  write. It owns no database; it reads through a `Directory` interface.
- `pkg/authz` is the table of platform **actions** (`doc.write`,
  `store.admin`, …) and the least access each needs (its *floor*).
- `pkg/policy` stores the **policy matrix** (which costly capability an app
  may use for which audience) and, unrelatedly, encrypted app secrets.
- `pkg/billing` decides **standing access** (comps and Stripe
  subscriptions), which makes a member a *subscriber*; `billing/stripe` is
  the Stripe gateway and the webhook worker.
- `pkg/llm` is the model backend interface, the **LLM access** table
  (`llm_access`: who may spend, with monthly budgets) and the **ledger**
  (holds and usage).
- `pkg/caps` holds three capability implementations shared by pages and
  actors: `db` (documents through a view's path space and the app's rules),
  `room` (presence and messages) and `sample` (one metered model call).

Callers: the doors (`pkg/doors/pages`, `auth`, `api`, `mcp`, `actors`),
the verb table (`pkg/verbs`), the kernel (`pkg/kernel`) and the actor
runtime (`pkg/actor`). Callees: `pkg/sysdb` (the database), `pkg/rt`
(levels, rules, views), `pkg/store` (`Store.Do`), Geppetto (models),
Stripe.

### The vocabulary, and which words name the same thing

A newcomer meets about twenty words for parts of one decision. This table
maps each to its type, with a verdict on whether it is a separate concept.

| Word | Type and place | What it is | Verdict |
| --- | --- | --- | --- |
| principal | `access.Principal` (`pkg/access/principal.go:354`) | Whoever acts on a request or turn: subject, credential, delegate chain, door, steps, cause | Essential |
| subject | `access.Subject` (`principal.go:27`) | Whose authority: a person (`usr_`/`vis_`), a store (`store:<id>`), the kernel, or nobody | Essential |
| credential | `access.Cred` (`principal.go:83`) | What was presented: session, delegate, store, system, none | Essential, but redundant with the subject kind for store and system |
| delegate | `access.Delegate` (`principal.go:113`), `identity.DelegateRow` | A ceiling held by someone: its holder may act as its subject within its limits | Essential. Replaced "tokens" |
| transient link | `access.Link` (`principal.go:136`) | A delegate with no row (an admin's `--as`, a store reading through an alias) | Essential, well named |
| limits | `access.Limits` (`principal.go:219`) | A delegate's ceiling: stores, max level, effects, admin, expiry, budget, can-delegate | Essential |
| effect | `access.Effect` (`principal.go:187`) | What an operation does (read < write < govern; program) | Essential. Its old name, "scope", survives (finding 6) |
| scope | `sysdb.ScopeRead/Write/Admin`, `access.ScopeLimits` (`principal.go:326`) | The device login's words, mapped onto effects and admin | Legacy |
| minter | `access.Minter` (`minter.go:40`) | The only maker of root principals; three kinds (credentials, apps, kernel) | Essential; enforced by `internal/archtest/roots_test.go:133` |
| ref | `access.Ref` (`principal.go:410`) | A credential reference a page view keeps and resumes on every call | Essential |
| audience | `access.Audience` (`check.go:14`) | guest, member, subscriber, admin, store (plus `none`), computed per call | Same set as "group" |
| group | `access.Group` (`check.go:31`), `sysdb.GroupsOf` | `@guest ⊇ @member ⊇ @subscriber ⊇ @admin`; `@store` apart | Same names as audiences: one concept with two types |
| role | `sysdb.Person.Role` | pending, member, admin, disabled (guest for guests): stored | Essential (the stored input to the audience) |
| level | `rt.Level` (`pkg/rt/rules.go:11`) | none < view < interact < admin < owner (< self, met by nobody) | Essential |
| source / ceiling | `Checker.level` (`check.go:197`) | Level = max over sources (owner, admin role, grants, self), then min over ceilings (audience, each delegate) | Essential |
| floor / action | `authz.Action`, `authz.Spec` (`pkg/authz/actions.go:15,43`) | The least level (and admin role) an action needs | Essential; duplicated as `access.VerbSpec` (finding 4) |
| need / cap | `access.Op.Need`, `Permit.Cap`, `rt.Target.Cap` | What one decision asks for; a route's or view's ceiling on a permit | `Need` has a fail-open zero value (finding 3) |
| grant / invite | `sysdb.Grant` (registry) | A level for a subject on one store; live while its issuer still holds it | Essential |
| issuer / issued-by / created-by | `Grant.Issuer`, `Grant.CreatedBy`, `Delegate.issuedBy` | Whose authority a grant spends; who wrote the row; who minted a delegate | `issued_by` of stored delegates always equals the subject (finding 7) |
| permit | `access.Permit` (`permit.go:29`) | Proof that `Decide` ran for one store; `store.Do` needs one | Essential, but weaker than its comment says (finding 3) |
| door / step / via / cause | `Principal.door`, `steps`, `ViaLabel()`, `cause` (`principal.go:358-364`) | How a request came in, how it travelled, the log's via column, who made a store act | Labels, never authority. "via" also names a grant's origin (finding 5) |
| policy cell | `policy.Governance.Policy` (`pkg/policy/policy.go:46`) | Per app × capability × audience: on/off | Essential |
| LLM access | `llm.Ledger.LLMFor` (`pkg/llm/llmaccess.go:52`) | Per person or group: on/off plus a monthly budget | Essential |
| hold / charge / link budget | `llm.Ledger.Reserve` (`ledger.go:141`), `llm.Charge` | Budget set aside before a model round, settled after; delegates with a `--budget` are charged too | Essential |
| standing / subscriber | `billing.Policy.Access` (`pkg/billing/policy.go:79`) | A comp or a qualifying Stripe subscription makes a member a subscriber | Essential |
| trust | `identity.Accounts.Trust` (`pkg/identity/trust.go:68`) | An admin's delegate held by an app, gating a trusted Go module | Essential; a delegate with a `module` column |
| visitor / viewer / payer / account | `actor.Visitor`, `rt.View.User`, `Visitor.Payer`, `Charge.Account` | Projections of the principal for actors, pages and the ledger | Projections; the ledger's column for the account is called `person` even when it holds `store:<id>` |

### The main types and how they fit

```text
                       identity (Accounts over system.db)
  request ──Presented──▶ Authenticate ─┐        Resume(ref) ◀── a page view's Ref
  device / pair / OIDC ─▶ Mint, Pair   │        As(admin, who)    UseTrust(self, app, module)
                                       ▼
            credentials Minter ──▶ Principal{subject, cred, chain[]Delegate, door, steps, cause}
  apps Minter (actor Self) ──────▶     │  .Narrow(Delegate)  .Via(door)  .Through(step)
  kernel Minter ─────────────────▶     │
                                       ▼
            access.Checker{Dir Directory, Subscribed func}
              AudienceOf(p)   ── role, chain's admin power, billing standing
              Level(p, store) ── max(sources) then min(ceilings), grants live while their issuer holds
              Allowed(p, VerbSpec, nil)  ── the verb gate: effect ≤ limits, admin, sign-in, outside-store
              Decide(p, Op)   ── gate + level on one store ──▶ Permit (the only maker)
              Can / Explain* / WhatIf  ── the same questions without a permit, or for an imagined principal
                                       │
                                       ▼
            store.Store.Do(ctx, Permit, fn)  ── refuses a permit for another store; rolls back writes
                                                 when the permit does not write; logs principal, cause, via, app
```

Key relationships:

- A `Principal` has no exported fields and no exported constructor. Roots
  come from a `Minter` (`pkg/access/minter.go:58`); derivations from
  `Narrow` (`principal.go:547`, which refuses a delegate wider than the
  principal), `Via` and `Through` (labels only). `internal/archtest`
  enforces that only `pkg/host` calls `NewMinters`.
- A delegate chain's effective limits are the field-by-field meet of its
  links (`Limits.Meet`, `principal.go:236`); a session has `NoLimits`.
- A `Checker` reads stores, grants and people through `Directory`
  (`check.go:77`) and asks `Subscribed` for billing standing; the kernel
  installs `Subscribed = Standing(...).Allowed` (`pkg/kernel/kernel.go:81`).
- `Decide` (`permit.go:104`) is the only maker of a `Permit`;
  `store.Do` (`pkg/store/turn.go:73`) needs one for its own store and
  rolls back a turn that changed anything when the permit does not write.

### Where principals come from (identity flows), and which are in use

All of these are live code paths; none is a dead flow.

| Flow | Entry | Result | In use by |
| --- | --- | --- | --- |
| Browser session (main host) | `Authenticate` with the cookie (`pkg/identity/authenticate.go:31`) | Person root, `CredSession`, no chain | Main host, admin UI |
| Sign-in | OIDC (`oidc.go`, `flows.go`) or the local form (`POST /auth/local`, only with `Cfg.Local`) → `SignInUser` (`people.go:63`) → `CreateSession` | A session row | `pkg/doors/auth` |
| Handoff | `CreateHandoff`/`TakeHandoff` (`handoffs.go:25,33`) | A one-time code carrying a main-host sign-in to a live host | Live hosts |
| Guest | `newGuest` (`pkg/doors/pages/live.go:101`) → `CreateGuest`, a 90-day session renewed by `SeeGuest` | A `vis_` person, audience guest | Live hosts |
| Anonymous | `Anonymous()` (`authenticate.go:57`) | A credentials root with no subject | Every door |
| Bearer delegate | `Authenticate` with `Authorization: Bearer slp_…` → `bearer` → `chainOf` (`delegates.go:566,585`) | Person root with the chain, every link live | CLI, API mounts, MCP |
| Device login | `StartDevice`/`ApproveDevice`/`PollDevice` (`device.go:30,66,98`) | A root delegate marked `login`, made from scope words | `slop auth login` |
| Pairing | `StartPairing` → `Pair` (`pairing.go:47`), `NewPairCode` | A delegate held by a code until exchanged once | `slop delegate pair`, `/agents`, `use('agents')` |
| Page view | `Principal.Ref` → `rt.View.Cred`; `Resume(ref)` on every call (`authenticate.go:77`) | The same principal reloaded from its rows | Pages door |
| Sealed ref | `Seal`/`ResumeSealed` (`refs.go:28,36`) | A ref stored in a row, sealed with a per-process key | Previews |
| Admin as someone | `As` (`as.go:29`) | The person narrowed by a transient link the admin issued; cause = admin | `slop call --as` |
| Trusted module | `UseTrust` (`trust.go:169`) | The trusting admin, through the trust delegate, cause = the store | Actor `system`/`workshop` modules with nobody behind the event |
| Store acting as itself | the apps minter in the actor runtime | `store:<id>` root | Alarms, reactors, setup |
| Kernel | the kernel minter | `system` root | Activation, sweeps |

Legacy inside these flows: the device login still speaks "scopes"
(`ScopesForRole`, `CheckScopes`, `ScopeLimits`), and the device and pair
endpoints answer `{token, tokenId, scopes}` because "v2's CLI shares"
those keys (`pkg/doors/auth/device.go:84`, `pair.go:47-54`). Ids `tok_…`
survive only in comments and in migrated rows (`delegates.go:6-7`,
`pkg/client/client.go:25`).

### How one decision is made

1. **Audience** (`Checker.AudienceOf`, `check.go:96`). Nobody → `none`;
   anonymous and guests → `guest`; the kernel → `admin`; a store →
   `store`. A person's role decides the rest, except that an admin whose
   chain lacks admin power counts as a member, a pending person as a guest,
   a disabled one as `none`, and a member with standing access (billing) as
   a subscriber.
2. **Level** (`Checker.level`, `check.go:197`). Sources: the kernel (owner),
   a store on itself (owner), the store's owner column (owner), the admin
   group (admin), every matching grant (at most admin). A grant matches a
   person by id or by group; a store only by `store:<id>` (`Matches`,
   `check.go:133`). A grant is ignored when its invite ended or its issuer
   no longer holds the level it gave (`deadGrant`, `check.go:318`); the
   issuer is judged with only the owner's and the system's grants, and the
   owner with none, which bounds the recursion. Ceilings: guests and pending
   people at most interact, disabled none, each delegate of the chain none
   when ended or not for this store, else its max level.
3. **Verb gate** (`Checker.allowed`, `pkg/access/allowed.go:46`): nobody is
   refused; the verb's effect must be within the chain's effects (a program
   always passes, its steps are checked); a verb that writes outside every
   store is refused to a chain limited to stores; admin-only verbs need the
   admin audience; guests may not write outside a store. If the verb is on a
   store, the level must reach the floor.
4. **Permit** (`Checker.Decide`, `pkg/access/permit.go:104`): steps 1 to 3
   for one store and an `Op{Store, Need, Effect, Admin}`; on success the
   decision carries `Permit{p, store, level, write, code}`.
5. **App-specific checks** follow, outside `pkg/access`: the app's document
   rules (`rt.Rules`, applied in `pkg/caps/db`), an action's `requires`
   (actor runtime), policy cells (`pkg/policy`), LLM access and budgets
   (`pkg/llm`).

The verb table runs this as `Table.Call` (`pkg/verbs/verb.go:259`): `gate`
(`Allowed` without a store, `verb.go:333`) then `Decide` on the verb's
store, then `Run` with the permit. Page views run it differently: the level
and audience are decided once when the view opens and cached on the view
(`openView`, `pkg/doors/pages/views.go:159`); each later call checks the
action's floor against the cached level with `authz.Floor` (`viewMay`,
`views.go:617`). The cache is re-decided whenever `system.db`'s epoch moved
(`confirm`/`recheck`, `pkg/doors/pages/live.go:620,642`), and a minute tick
reviews every open view (`pkg/host/host.go:313`) so that comps and
subscription periods that end by time demote within a minute.

### Traced flow: a guest's page writes a document

The case: an anonymous browser opens a live host page of store `kitchen`,
which grants `@guest interact`; the app's rules let `interact` write
`shelves/{self}`; the page calls `db.write` on `shelves/<its vis_ id>`.

```mermaid
sequenceDiagram
  participant B as Browser (page)
  participant L as pages door (live host)
  participant I as identity.Accounts
  participant C as access.Checker
  participant D as caps/db
  participant S as store.Store
  B->>L: GET page (no cookie)
  L->>I: Authenticate(cookie "") → Anonymous
  L->>I: newGuest: CreateGuest, CreateSessionFor(90 days)
  L->>I: Authenticate(new cookie) → person vis_…, CredSession
  L->>C: Can(p, kitchen, view, "opening")
  C-->>L: level interact (grant @guest, ceiling interact), audience guest
  L->>L: openView: View{Level, Role, Policy, Cred: p.Ref(), Space}
  B->>L: POST /_rt/rpc {db.write, path, body} (Bearer view secret)
  L->>I: viewOf → Resume(ref): session row still live?
  L->>L: confirm: epoch moved? then recheck Level
  L->>L: grantedCaps has db; viewMay(doc.write): authz.Floor(view ≤ interact)
  L->>D: Write(v, in) → Route (own store: level = min(view level, route cap))
  D->>D: WriteRoute: Rules.CanWrite(path, vis_…, interact)
  D->>C: Decide(viewer, Op{Store, Effect: write}) (no Need)
  C-->>D: Permit(level interact, write) → Cap(route level), Labelled(app@version)
  D->>S: Do(permit, SetDoc) → commit, log principal vis_…, via page, app
```

In order, with the functions involved:

1. `sitePrincipal` (`pkg/doors/pages/live.go:86`) calls
   `identity.Accounts.Authenticate` (`pkg/identity/authenticate.go:31`)
   with the site cookie only; with no cookie the principal is
   `Anonymous()`. Opening a page that admits guests runs `newGuest`
   (`live.go:101`): rate limit per address (`GuestsFrom`, 30 an hour),
   `CreateGuest` (`pkg/identity/people.go:147`), `CreateSessionFor` with
   `GuestDays`, then `Authenticate` again so the guest's principal comes
   from the credentials minter like any session.
2. `openView` (`pkg/doors/pages/views.go:159`) asks
   `Checker.Can(p, store, view, "opening", hidden)` (`check.go:352`), which
   runs `Level`: audience guest, source `grant @guest interact`, ceiling
   interact. It reads the policy cells for the guest audience
   (`policy.Governance.Policy`), keeps `p.Ref()` (session id) as the view's
   credential, and caches `Level`, `Role`, `Policy` and the path `Space`.
3. Each RPC goes through `viewRPC` (`views.go:623`): `viewOf` resolves the
   view by its bearer secret, resumes the credential
   (`identity.Accounts.Resume`, `authenticate.go:77`: the session row must
   still exist and belong to the same person) and re-decides when the epoch
   moved (`confirm`, `live.go:620`). Then `grantedCaps(v)` must contain `db`
   and `viewMay(v, authz.DocWrite)` must pass (`authz.Floor`: `doc.write`
   needs view on the store).
4. `rpcDBWrite` (`views.go:763`) calls `caps/db.DB.Write`
   (`pkg/caps/db/db.go:287`). `Route` (`db.go:123`) resolves the page path
   through the view's `Space`; for the view's own store the route's level is
   `min(v.Level, target cap)` and its rules are the running app's.
5. `WriteRoute` (`db.go:262`) checks the document rule:
   `Rules.CanWrite(path, v.User, level)` (`pkg/rt/rules.go`), where
   `{self}` matches the guest's `vis_` id and `data/users/<other>/` is
   always refused. A refusal here is `invalid_argument: this viewer cannot
   write "…"` (finding 13).
6. `WriteRoute` then asks `Checker.Decide(viewer, Op{Store, Effect: write})`
   with no `Need` (`db.go:273`). `allowed` passes (guests may write on a
   store; the session has no chain, so write is within its effects), the
   level is computed again and anything clears `Need: none`. The permit is
   capped at the route's level and labelled with `app@version`.
7. `store.Store.Do` (`pkg/store/turn.go:73`) checks the permit is for this
   store, runs the turn, and logs the commit with `pm.ID()` (`vis_…`),
   `pm.Cause()`, `pm.ViaLabel()` (`page`) and `pm.App()`.

In this one write the level is computed up to twice (the view's re-check
when the epoch moved, and `Decide`) and the audience up to three times
(`recheck`, `allowed`, and `Level` inside `allowed`); the rule check uses
the cached view level while the permit carries the fresh one, capped by the
cached one.

### Policy cells, LLM access and budgets

A model call needs four yeses, and they live in four places:

1. The app **declares** `sample` (or `agent`) in `app.json`
   (`rt.Caps.Declared`; the mapping from declarations to policy cells is in
   `pkg/commands/policy.go:31` `declaredPolicyCaps` and in the pages
   door's `grantedCaps`, `views.go:98`).
2. The **policy cell** `sample` is on for the caller's audience or a group
   it is inside (`policy.Governance.Policy`, `pkg/policy/policy.go:46`;
   default: only `assets` for members and up, `policy.go:28`).
3. The payer has **LLM access** (`llm.Ledger.LLMFor`,
   `pkg/llm/llmaccess.go:52`): their own `llm_access` row wins, on or off;
   otherwise the most generous row that is on among their groups; budgets
   are tokens per calendar month (UTC). Who pays: the viewing person for a
   page, the visitor (or the store, `store:<id>`, with nobody behind the
   event) for an actor, the delegate's person for `sample.run`.
4. **Budget is left**, checked and reserved per model round by the ledger
   (`pkg/llm/ledger.go`): `Reserve` (`:141`) holds input estimate plus the
   output it allows in one transaction, capping the round's output so that
   used + reserved never passes the limit; `Settle` charges what the
   provider reported (`Input + Output`); `ExpireHolds`, every minute,
   charges in full any hold older than ten minutes. Every delegate of the
   caller's chain with a `--budget` is reserved and charged too
   (`Charge.Links`, `Principal.Budgets`, `principal.go:518`); delegate
   budgets are totals, not monthly.

The three model paths share the ledger but not the admission code: pages
and `sample.run` go through `caps/sample.Sampler.Check` and `Run`
(`pkg/caps/sample/sample.go:57,92`), the agent capability through its own
`meteredEngine.RunInference` (`pkg/doors/pages/agent/meter.go:35`), and
actors read `LLMFor` and `LinksLeft` in `Manager.withLLM`
(`pkg/actor/manager.go:398`).

### Billing

`billing.Policy.Access` (`pkg/billing/policy.go:79`, copied unchanged from
an earlier project, francois) decides standing access from projected
subscriptions and comps: exactly one subscription on an accepted price with
quantity 1 and one item, status active within its period (or trialing, if
trials are on), or a live comp. `kernel.Standing` (`pkg/kernel/billing.go:22`)
reads the projection and comps for one person on every audience
computation. The Stripe side (`pkg/billing/stripe/service.go`) treats
webhooks as refresh requests: it stores each event in an inbox
(`Book.InsertEvent`), a worker leases one at a time, reads the customer's
current subscriptions from Stripe (status `all`) and replaces the
projection in one transaction, then re-reviews the person's open views
(`OnChange`, wired in `pkg/host/billing.go:26`).

### `pkg/caps`

The three packages are the shared implementations of capabilities that
both pages and actors use, so that `db.write` from a page and
`use('db').set` from an actor go through one rule check
(`caps/db`), and a page's sample call, an actor's `use('sample')` and the
`sample.run` verb go through one metered runner (`caps/sample`). The other
capabilities (assets, user, comments, files, downloads, artifact, agent)
live in the doors. `pkg/caps` decides nothing about *who may*; it applies
rules and meters spending.

### Are the package splits meaningful?

- **`authz` vs `access`: historical.** `authz` is a 102-line table of
  actions and floors plus `Floor`. `access` copies the table's fields into
  `VerbSpec` because, per its comment, "access does not import authz,
  which imports access" (`pkg/access/allowed.go:13-14`); `authz` imports
  only `rt`, so the cycle does not exist. Two floor checks now exist:
  `authz.Floor` (page views only) and `access.allowed` (verbs and
  `explain can`).
- **`caps` vs `policy`: meaningful but leaky.** `policy` is the matrix (who
  may) and `caps` the implementations (what happens). But `policy` also
  stores app secrets, and the rule that turns `app.json` declarations into
  policy cells lives in `pkg/commands` and `pkg/doors/pages`, not in
  `policy`.
- **`llm`: two packages in one.** The backend wire types (`Request`,
  `Event`, `Backend`) and the budget authority (`llm_access`, the ledger)
  share a package; the second has nothing to do with Geppetto.
- **`identity`: mostly coherent**, with one stranger: the sandbox origin
  map (`SetOrigin`/`Origin`, `pkg/identity/handoffs.go:57,63`).

## Findings

| # | Category | Severity | Effort | One line |
| --- | --- | --- | --- | --- |
| 1 | wrong | high | S | A device login's delegate secret stays in `system.db` in plain text forever if never polled, and can be polled after the code expired (verified) |
| 2 | wrong | medium | S | OIDC sign-in finds people by email only: a verified email change at the provider makes sign-in fail with a UNIQUE error (verified) |
| 3 | confusing | medium | S | `Op.Need`'s zero value means "no level needed": `Decide` gives an anonymous visitor a write permit on any store (verified); the `Permit` doc overstates what it proves |
| 4 | refactor | medium | M | `authz` duplicates into `access.VerbSpec` for a nonexistent import cycle; two floor implementations |
| 5 | confusing | medium | M | One concept, several names (audience/group, scope/effect, token/delegate) and one name, several concepts ("via") |
| 6 | legacy | medium | M | Scope words and the v2 token wire format survive in the device login, pairing and error messages |
| 7 | legacy | low | S | Migration-era branches: `system`-subject trust, empty grant issuer, `holder_kind 'store'`, `issued_by` always equal to `subject` |
| 8 | remove | low | S | Dead code: `NextAccessChange`, `SubscriptionPerson`, `Ledger.Release`, `Checker.Groups`, `Gateway.SetCancelAtPeriodEnd`, francois-only billing fields, an empty section header |
| 9 | docs | medium | S | `@guest` LLM budgets are per guest id, which a visitor renews by clearing cookies; the page says "per person" without the caveat |
| 10 | complexity | medium | M | One `Decide` for a member on a store with three grants made 9 directory reads and 7 billing-standing checks (~30 queries in production) (measured) |
| 11 | refactor | medium | M | Three admission paths for model calls (sample, agent, actor) re-implement "may this payer spend now" |
| 12 | docs | low | S | `03-access-control` says a delegate lives at most 366 days and that `--days 0` never expires; `llm rm` logs removals that removed nothing |
| 13 | confusing | low | S | A document rule refusal is `invalid_argument` without a trace for pages and actors, `permission_denied` with a trace for the CLI |
| 14 | refactor | low | S | Level order defined four times (`rt.Level`, `sysdb.LevelRank`, `registry.LevelRank`, a SQL `CASE`) |
| 15 | wrong | low | S | Stale capability lists: `SetPolicy`'s error and `policy.set`'s doc omit `stores`/`agents` |
| 16 | wrong | low | S | `LLMFor` and `ResetLLMUsage` read the wall clock while the ledger uses the injectable clock |
| 17 | remove | low | S | No housekeeping: device codes, expired sessions and settled holds are never deleted |

### 1. A device login's secret is stored in plain text and outlives its code

- **Category:** wrong. **Severity:** high. **Effort:** S.
- **Evidence:** `ApproveDevice` writes the new delegate's bearer secret
  into `device_codes.secret_plain` (`pkg/identity/device.go:84`:
  `UPDATE device_codes SET approved_by = ?, delegate_id = ?, secret_plain = ?`).
  `PollDevice` (`device.go:98-127`) clears it only when the CLI polls, and
  checks the code's expiry only while the login is *not yet approved*
  (`case !delegateID.Valid && exp <= d.NowMs()`). Nothing deletes
  `device_codes` rows (`grep -rn "device_codes" pkg cmd`: only
  `device.go` and migrations). Every other secret in `system.db` is stored
  as a hash (`ids.Hash`). A login delegate has `canDelegate`, may have admin
  power, and lives 30 days by default (or forever with `days 0`).
- **Scenario (verified by running):** approve a device login, never poll
  (the CLI was killed, or the terminal closed), advance the clock a week.
  The probe found `device_codes rows with a plaintext secret a week later:
  1`, `PollDevice` still returned it (`err=<nil>`), and the secret
  authenticated. Anyone with a copy of `system.db` (a backup, a support
  dump) gets a live login for every abandoned approval.
- **Suggestion:** do not store the secret: mint the delegate at poll time
  (approval records only the decision and the limits), or encrypt it with
  the device secret the CLI holds. Refuse polls after `expires_at`, and
  delete device-code rows once collected or expired. Also add
  `AND approved_by IS NULL` to the approving `UPDATE`, so a double approval
  cannot leave a second, orphaned login delegate (seen by reading only).

### 2. OIDC sign-in finds people by email, never by subject

- **Category:** wrong. **Severity:** medium. **Effort:** S.
- **Evidence:** `SignInUser` (`pkg/identity/people.go:63-107`) looks a
  person up by `email` only and stores the OIDC subject with
  `oidc_subject = coalesce(oidc_subject, ?)`; the column is `UNIQUE`
  (`pkg/sysdb/migrations/001_init.sql:8`). The subject is never used to
  find anyone.
- **Scenario (verified by running):** a person signs in as
  `old@example.com` with subject `sub-1`, then changes their email at the
  provider (ZITADEL allows this; the subject stays). The next sign-in with
  `new@example.com` and `sub-1` fails: `UNIQUE constraint failed:
  people.oidc_subject`. The person is locked out, and the error reaches the
  login page as text. Conversely, a second provider account with the same
  verified email would sign in as the existing person, whatever its subject.
- **Suggestion:** look up by `(issuer, subject)` first and update the email
  when it changed; fall back to email only for a person with no subject yet
  (the first link). Store the issuer with the subject.

### 3. `Decide` without a `Need` hands out write permits regardless of level

- **Category:** confusing (fail-open default). **Severity:** medium.
  **Effort:** S.
- **Evidence:** `Op.Need`'s comment (`pkg/access/permit.go:16`) says
  "LevelNone: whatever it holds". In `allowed`, the store check is
  `d.Level >= v.Level` (`allowed.go:81`), which `none >= none` always
  passes. `Permit`'s comment (`permit.go:23-28`) calls it "proof that Decide
  ran: a principal may act on one store, at the level decided", and
  `store.Do` takes any permit for its store. Five callers omit `Need` on
  purpose: actor turns (`pkg/actor/manager.go:385`), `kernel.Permit`
  (`pkg/kernel/open.go:36`, used by the guest claim at
  `pkg/doors/pages/siteinvites.go:169`, store creation and retyping),
  `caps/db.WriteRoute` (`pkg/caps/db/db.go:273`, after its own rule check)
  and the pages door's `viewPermit` (`views.go:702`).
- **Scenario (verified by running):** `Decide(anonymous, Op{Store:
  "private", Effect: write})` on a store owned by someone else, with no
  grant: `ok=true level=none writes=true permitFor=true`, trace `writing
  needs none`. With `Need: view` the same call is `not_found`. Nothing is
  exploitable today (each caller checks level elsewhere), but a new caller
  that forgets `Need` gets a write permit for anyone, and the type that is
  meant to be the proof does not say "this principal holds nothing here".
- **Suggestion:** make the no-level case explicit: `Need` required (reject
  `LevelNone` in `Decide`), and a separate, greppable
  `Checker.PermitRegardless(p, store, why)` (or `Op.AnyLevel: true`) for the
  actor turn, the claim and the kernel's meta writes. Fix the `Permit`
  comment to say what it proves (the effect and the store, not a level).

### 4. `authz` and `access`: one table, two copies, two floor checks

- **Category:** refactor. **Severity:** medium. **Effort:** M.
- **Evidence:** `pkg/access/allowed.go:13-14`: "authz.Of resolves the
  action; access does not import authz, which imports access". `authz`
  imports only `pkg/rt` (`pkg/authz/actions.go:8-12`; `grep -n import
  pkg/authz/*.go`). `access.VerbSpec` (`allowed.go:15-28`) repeats
  `authz.Spec`'s fields (Store, Level, Admin, Outside) plus Name and Effect,
  filled in by `verbs.Verb.Spec` (`pkg/verbs/verb.go:292`) and once more
  by hand, without `Outside`, for `explain can --action`
  (`pkg/commands/access.go:182-184`). The floor is checked by `authz.Floor`
  (`actions.go:91`) only for page views (`pkg/doors/pages/views.go:619`),
  although its comment (`actions.go:89-90`) says "the dispatchers
  (verbs.Call, the runtime's viewRPC) and explain.can all decide with it";
  verbs and `explain can` decide with `access.allowed`.
- **Suggestion:** move `Action`, `Spec` and the table into `pkg/access`
  (or have `access` import `authz`), delete `VerbSpec` in favour of
  `(name, effect, action)`, and give views and verbs one floor function.

### 5. Names: audience = group, scope = effect, token = delegate, and "via" means three things

- **Category:** confusing. **Severity:** medium. **Effort:** M.
- **Evidence:**
  - `access.Audience` and `access.Group` (`pkg/access/check.go:14,31`) are
    the same five names; `Audience.Groups()` maps one to the other via
    `sysdb.GroupsOf` (`pkg/sysdb/records.go:115`), and `policy` and `llm`
    pass audiences as plain strings to the same function. The help page
    itself says "Audiences are also groups".
  - "via" is (a) a principal's door or last step, rendered by
    `Principal.ViaLabel()` (`principal.go:584`) into the log's via column,
    with `Permit.Labelled(via, app)` able to override it; (b) a grant's
    origin, `direct` or an invitation id (`sysdb.Grant.Via`,
    `slop grant rm --via inv_…`); (c) `ctx.visitor.via` in actors (how the
    caller proved who they are).
  - The verb gate's refusals speak of tokens and scopes
    (`allowed.go:60-64`: "this token has no scope", "this token lacks the
    %s scope", "needs a token with the write and admin scopes"), while the
    help page, the CLI and the types say delegate and effects.
  - Ceiling vocabulary: `Limits.MaxLevel`, the audience ceiling,
    `Permit.Cap`, `rt.Target.Cap`, `Route.Level` vs `Route.Held`
    (`pkg/caps/db/db.go:97-107`) are all "at most" levels with different
    names.
- **Suggestion:** one `Group` type (an audience is the smallest group a
  principal is in); rename the grant's `via` to `source` (or `origin`);
  word the gate's refusals with "delegate" and "effects"; settle on
  "ceiling" for every at-most level.

### 6. Scope words and the v2 token wire format

- **Category:** legacy. **Severity:** medium. **Effort:** M.
- **Evidence:** the device login takes scope words (`read`, `write`,
  `admin`) and converts them with `access.ScopeLimits`
  (`principal.go:326`; its comment: "and what the delegates migration gave
  each token"), via `identity.ScopesForRole` and `CheckScopes`
  (`pkg/identity/delegates.go:40,80`). The device-token and pair responses
  return `{token, tokenId, scopes}` "as v2's CLI shares"
  (`pkg/doors/auth/device.go:84-86`, `pair.go:47-54`, `scopesOf` at
  `pair.go:60`). `Checker.level` keeps a ceiling branch for "a token
  without scopes" (`check.go:272-274`, documented at `:175`), which no
  current delegate can reach: `mintHeld` refuses a max level below view
  (`delegates.go:329`) and `CheckScopes` refuses an empty scope list
  (`delegates.go:95`); the migration revoked scope-less tokens
  (`pkg/sysdb/migrations/013_delegates.sql`). The `tok_` id prefix is
  explained in comments (`delegates.go:6-7`, `pkg/client/client.go:25`).
- **Suggestion:** let the device login ask for the same limits as
  `delegate new` (effects, admin, level, stores), answer with the delegate
  row and its secret under their own names, and delete `ScopeLimits`,
  `ScopesForRole`, `CheckScopes`, `scopesOf`, `sysdb.Scope*` and the
  dead ceiling branch.

### 7. Migration-era branches that current code cannot reach

- **Category:** legacy. **Severity:** low. **Effort:** S.
- **Evidence:**
  - Trust rows whose subject is `system` count as current
    (`pkg/identity/trust.go:51`: `d.subject = 'system' OR …`), a carry-over
    from `app_modules.granted_by = 'system'` (migration `017`). `Trust`
    only mints for a person admin (`trust.go:70`), and `UseTrust` treats a
    `system` subject as lapsed (`trust.go:182`, `Person("system")` fails),
    so such a row passes the module gate (`Trusted`) but cannot act.
  - `bySystem` treats an empty issuer as the system's
    (`pkg/access/check.go:299`); the column is `NOT NULL DEFAULT 'system'`
    (`015_grant_issuer.sql`).
  - `holder_kind` allows `'store'` in the table
    (`013_delegates.sql`), and `DelegateRow.Holder`'s comment lists it,
    but no stored delegate is ever held by a store; `HolderStore` is only
    used for transient links (`pkg/actor/modules.go:674`).
  - `delegates.issued_by` always equals `subject` for stored delegates:
    `mintHeld` writes `from.ID()` for both (`delegates.go:388-409`), `Trust`
    writes `person.ID` and `by.ID()` for the same person (`trust.go:88-90`),
    and the migration wrote `person, person`.
- **Suggestion:** drop the `system` clause and the empty-issuer case, drop
  `'store'` from the CHECK, and drop the `issued_by` column for stored
  delegates (keep `IssuedBy` for transient links, where it differs).

### 8. Dead code

- **Category:** remove. **Severity:** low. **Effort:** S.
- **Evidence** (`python3 -I unused.py` then `grep -rn <name> pkg cmd internal`; no non-test, non-comment reference):
  - `billing.Book.NextAccessChange` (`pkg/billing/billing.go:433`): the
    minute tick (`pkg/host/host.go:313`) does its job.
  - `billing.Book.SubscriptionPerson` (`billing.go:176`): no reference at all.
  - `llm.Ledger.Release` (`pkg/llm/ledger.go:211`): no reference at all.
  - `access.Checker.Groups` (`pkg/access/check.go:54`): no reference, tests
    included.
  - `stripe.Gateway.SetCancelAtPeriodEnd` (`pkg/billing/stripe/gateway.go:61`,
    implemented at `:140` and in `fake.go:96`): never called.
  - Fields kept from francois that nothing sets or reads:
    `billing.Subscription.SupportAmountCents`, `SupportTier` (its comment
    names a `TierEnterprise` that does not exist), `StartedAt` (projected in
    `gateway.go:195`, never stored: `subColumns` has no column for it),
    `Comp.Plan` and `Decision.Plan` (the `comps` table has no plan column).
    `Access` still tests `s.SupportAmountCents <= 0` (`policy.go:86`).
  - `Principal.Steps()` (`principal.go:392`) is used only by tests: only the
    last step is ever read (`ViaLabel`).
  - An empty section header `--- LLM access and monthly budgets (guide §9)`
    in `pkg/policy/policy.go:167` (that code moved to `pkg/llm`).
  - `stripe.Fake` lives in a non-test file (`fake.go`) and is reached only
    by tests (`sources/deadcode.txt`).
- **Suggestion:** delete them; move `Fake` to a `stripetest` package or a
  `_test.go` file.

### 9. `@guest` LLM budgets are per guest id

- **Category:** docs. **Severity:** medium. **Effort:** S.
- **Evidence:** `LLMFor` keys usage by the payer's id
  (`pkg/llm/llmaccess.go:61`); a guest's payer is its `vis_` id
  (`pkg/actor/manager.go:436`, `pkg/doors/pages/sample.go:117`). A browser
  without the site cookie becomes a new guest (`newGuest`,
  `pkg/doors/pages/live.go:101`), up to 30 per address per hour
  (`identity.GuestsPerHour`). So `slop llm set @guest on --budget N` gives
  every cleared cookie a fresh N tokens: up to 720·N a day from one
  address. `50-llm-access.md` says "budgets are per person per month" and
  never mentions this. Verified by reading.
- **Suggestion:** state it in `50-llm-access.md` (and in `llm set`'s help
  when the subject is `@guest`), or give `@guest` a pooled budget (one
  account for all guests, or per address).

### 10. One decision reads the directory many times

- **Category:** complexity. **Severity:** medium. **Effort:** M.
- **Evidence (measured):** a counting `Directory` and `Subscribed` in the
  scratch module; a member `bob` deciding on a store with three grants
  (`@member view` by the owner, `ada admin` by the owner, `bob interact` by
  `ada`): `reads=map[Grants:3 Person:5 StoreByID:1] subscribed-calls=7`.
  In production each `Subscribed` call is `kernel.Standing`
  (`pkg/kernel/billing.go:22`): a person read, the subscriptions and the
  comps, so this one decision is about 30 SQLite queries. The verb table
  adds a gate (one more audience), and the page path re-runs `Level` on
  each epoch change. `AudienceOf` is recomputed for the same principal in
  `allowed` and again in `Level` (`allowed.go:47`, `check.go:198`), and for
  each issuer judged.
- **Suggestion:** compute the audience once per decision and pass it down;
  memoize issuer judgements within one call; consider caching standing
  per person per epoch (billing writes go through `sysdb.Tx`, which moves
  the epoch).

### 11. Three admission paths for model calls

- **Category:** refactor. **Severity:** medium. **Effort:** M.
- **Evidence:** "may this payer spend now" is written three times:
  `caps/sample.Sampler.Check` (`pkg/caps/sample/sample.go:57-79`),
  `meteredEngine.RunInference` (`pkg/doors/pages/agent/meter.go:36-47`,
  the same four cases with different error constructors), and
  `actor.Manager.withLLM` (`pkg/actor/manager.go:398-408`, which also folds
  in `LinksLeft`). Usage is turned into a charge in two places, both
  `Input + Output` (`sample.go:106`, `meter.go:91`). The page door adds a
  fourth view (`viewLLM`, `pkg/doors/pages/sample.go:94`).
- **Suggestion:** one `llm.Ledger.Admit(charge, audience) (LLM, error)`
  returning a typed refusal, and one `Usage → tokens` function, used by all
  three.

### 12. Two doc claims the code contradicts

- **Category:** docs. **Severity:** low. **Effort:** S.
- **Evidence:**
  - `pkg/doc/topics/03-access-control.md:137` "A delegate lives at most 366
    days" against `:120` "`--days 0` never expires". The code allows both:
    `MaxDays` bounds an explicit lifetime and `0` means never
    (`pkg/identity/delegates.go:320`, `:376-379`).
  - `50-llm-access.md:95-97` documents that `llm rm` "answers `removed: …`
    even when no row matched". `RemoveLLM` (`pkg/llm/llmaccess.go:129-136`)
    also writes `llm <subject> removed` to the system log in that case, so
    the platform log records removals that did not happen.
- **Suggestion:** say "at most 366 days, or never with `--days 0`" (or cap
  `0` too). Make `RemoveLLM` answer `not_found` when nothing matched, and
  drop the caveat from the page.

### 13. A rule refusal reads as `invalid_argument` to pages and actors

- **Category:** confusing. **Severity:** low. **Effort:** S.
- **Evidence:** `caps/db.WriteRoute` refuses with
  `errf("invalid_argument", "this viewer cannot write %q", path)`
  (`pkg/caps/db/db.go:271`), for pages and for `use('db')` in actors; the
  CLI's `docs set` answers `permission_denied: writing … needs owner` with
  the trace (`03-access-control.md:470-476`). `21-capability-db.md:392`
  documents the page's code.
- **Suggestion:** `permission_denied` with the rule's trace line ("rule
  shelves/x: write needs owner"), the same for every door.

### 14. The order of levels is defined four times

- **Category:** refactor. **Severity:** low. **Effort:** S.
- **Evidence:** `rt.Level` (`pkg/rt/rules.go:11-19`), `sysdb.LevelRank`
  (`pkg/sysdb/records.go:82`, used by `identity.MoveGrants` and
  `registry/invites.go:135`), `registry.LevelRank` (`pkg/registry/api.go:372`,
  with `public`), and a SQL `CASE level WHEN 'owner' THEN 4 …` in
  `MoveGrants` (`pkg/identity/guests.go:100`).
- **Suggestion:** parse to `rt.Level` and compare; let the registry's
  route levels extend `rt.Level` with a `public` below `view`.

### 15. Stale capability lists

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `SetPolicy` refuses an unknown capability with "the policy
  controls assets, sample, user.email, fetch, secrets and platform"
  (`pkg/policy/policy.go:144`), while `PolicyCaps` (`:20`) also has
  `stores` and `agents`. `policy.set`'s doc lists seven, without `agents`
  (`pkg/commands/policy.go:91`). The verb checks the declared capabilities
  first (`policy.go:98-109`), so the stale message is reached only for a
  capability that is declared but not a policy cell.
- **Suggestion:** build both strings from `PolicyCaps`.

### 16. Two clocks in the LLM accounting

- **Category:** wrong. **Severity:** low. **Effort:** S.
- **Evidence:** `LLMFor` computes the period with `time.Now()`
  (`pkg/llm/llmaccess.go:60`) and `ResetLLMUsage` likewise (`:99`), while
  `Reserve` uses the injectable `d.Now()` (`pkg/llm/ledger.go:152`) and
  `closeHold` uses `d.NowMs()`. With the clock moved (tests) or at a month
  boundary, `LLMFor` reads one month and `Reserve` charges another. Seen by
  reading only.
- **Suggestion:** use `d.Now()` everywhere in `pkg/llm`.

### 17. Nothing is ever pruned

- **Category:** remove (housekeeping). **Severity:** low. **Effort:** S.
- **Evidence:** `grep -rn "DELETE FROM sessions\|DELETE FROM device_codes\|DELETE FROM llm_holds" pkg`: sessions are deleted only on sign-out or
  disabling (`people.go:132`, `sessions.go:93`; expired rows stay), device
  codes never (see finding 1), settled and released holds never. Login
  flows and handoffs, by contrast, delete expired rows when a new one is
  used (`flows.go:23`, `handoffs.go:45`).
- **Suggestion:** a daily sweep beside the guest sweep
  (`pkg/host/host.go:324`) for expired sessions, device codes and holds
  older than a month.

## What a newcomer needs

What I had to reconstruct from code, which no page explains:

- **A glossary mapping words to types.** The table in "How it works"
  above: principal, subject, person, visitor, viewer, payer, account;
  level, need, floor, ceiling, cap; audience, group, role; effect, scope,
  action, verb; door, step, via, cause, issuer. The help pages use the
  words consistently but never say which are the same thing.
- **The pipeline as one picture.** Authenticate → principal → audience →
  level (sources, then ceilings) → verb gate → floor → app rules / action
  `requires` → policy cell → LLM access and budget → permit → `store.Do`.
  `03-access-control.md` describes each layer well for an operator; a
  developer needs to know which function does each step.
- **Two decision paths.** Verbs decide fresh on every call
  (`verbs.Table.Call`); page views decide when they open, cache level,
  audience and policy on the view, and re-decide when `system.db`'s epoch
  moves or the minute tick runs. Only `sysdb.DB.Tx` moves the epoch: a
  direct `ExecContext` write does not, and the ledger deliberately writes
  outside it.
- **Where principals come from.** Three minters, made once by `pkg/host`
  and enforced by `internal/archtest`; a principal is never built by hand;
  tests use `pkg/access/accesstest` (test files only).
- **A permit is not a level.** What `Need: none` means and which callers
  rely on it (finding 3).
- **The money path.** Policy cell (app × audience) and LLM access (person ×
  month) are separate questions; holds, settlement and delegate budgets.
  `50-llm-access.md` explains the operator's side well ("How one model call
  is decided" is a good table); a developer also needs the three admission
  paths (finding 11).
- **How to debug a refusal.** `slop explain can` with `--subject`, `--path`
  and `--action` (`03-access-control.md`, "explain can: the whole decision,
  as a trace") is excellent and should be the first thing the developer
  guide points at.

Pages that already do it well: `03-access-control.md` (levels, grants with
issuers, the trace table), `50-llm-access.md` (the decision table and the
holds paragraph), `21-capability-db.md` (rules and their errors).

## Open questions

- **Cached input tokens.** Usage is charged as `Input + Output`
  (`pkg/caps/sample/sample.go:106`, `pkg/doors/pages/agent/meter.go:91`);
  `CacheRead` and `CacheWrite` are reported (`pkg/llm/gepp/sample.go:450`)
  but not charged. If a provider reports input *excluding* cached tokens
  (Anthropic's API does), budgets under-count prompts served from cache. I
  could not check what Geppetto's Pi provider reports.
- **Long rounds.** `ExpireHolds` charges a hold in full after ten minutes
  (`ledger.go:112`); a round still running then is charged the hold, and its
  real usage is ignored (`closeHold` skips a closed hold). Is a ten-minute
  model round possible with the agent capability?
- **Live mode switch.** `stripe_subscriptions.livemode` is stored but
  `Book.Subscriptions` does not filter by it; after moving a deployment from
  test to live keys, test-mode subscriptions keep granting standing access
  until their period ends. Intended?
- **Anonymous write permits.** Should `Decide` ever give a write permit to a
  principal with no subject (anonymous)? No current caller needs it, as far
  as I could see.
