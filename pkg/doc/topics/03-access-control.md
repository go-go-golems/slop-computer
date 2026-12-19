---
Title: "Access control: people, levels, grants, rules, policy and explain can"
Slug: "access-control"
Short: "How slop decides who may do what: roles and audiences, delegates and their limits, levels and grants, invitations (share links), document rules, action requires, the policy matrix, trust, and how to read an explain can trace."
Topics:
- access
- security
- concepts
Commands:
- people
- grant
- link
- invite
- policy
- explain
- delegate
- app
- guest
Flags:
- subject
- path
- op
- action
- via
- days
- scopes
IsTopLevel: true
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
Every request to slop, from a page, an actor, the CLI or an `eval` program,
is decided the same way: **who is acting** (a principal and its audience),
**what they hold on the store** (a level, from ownership and grants), and
**what the operation needs** (a floor, then the app's own rules, then the
policy for costly capabilities). This page walks through each layer, with
the commands that change it, and ends with `slop explain can`, which shows
the whole decision as a trace.

Read it when a command answers `permission_denied`, `not_found` for
something that exists, or `not_granted`.

## Who is acting: principals, roles and audiences

A **principal** is whoever makes a call:

| Kind | Id | Who |
| --- | --- | --- |
| user | `usr_…` | A person who signed in, in the browser |
| delegate | `dlg_…` (acts as its user, within limits) | The CLI or a script, through `slop auth login`, `slop delegate new` or `slop auth pair` |
| guest | `vis_…` | A visitor without an account, given an id when they open a store that admits guests or bring a share link |
| store | `store:<id>` | A store's actor acting on its own (alarms, reactors, calls to other stores) |

A user has a platform **role**, which an admin sets:

| Role | Meaning |
| --- | --- |
| `pending` | Signed up on a server with approval signup; waits for an admin. Acts as a guest, holds at most `interact`, and cannot make delegates (so cannot log in the CLI). |
| `member` | A normal account. |
| `admin` | Runs the server: `admin` level on every store, the admin-only verbs, and the only role that may push app code. |
| `disabled` | Holds nothing. Disabling a person also ends their sessions and **revokes all their delegates**; setting the role back does not bring the delegates back, so they must log in again. |

**How someone becomes a member.** A person signs in once (the **Sign in**
link in the bar above every app) with their email; that creates their
account. On a server with open signup, the default, the account is a
`member` at once, so a grant to `@member` reaches them without anything
else: "let my friends add photos" needs `@member interact` and "sign in
once", not an invite list in the app. On a server with approval signup
the account starts `pending` until an admin runs `slop people role
<usr_…> member`. Which one a server uses is in its configuration
(`signup: open` or `approval`); `slop people ls` (admins) shows each
person's role after they have signed in. To let in one person rather than
every member, grant to their `usr_…` id after their first sign-in.

From the role (and a subscription, if billing is on) slop computes the
caller's **audience**, one of `guest`, `member`, `subscriber`, `admin`, plus
`store` for a store acting on its own. Audiences are also **groups** that
nest:

```text
@admin ⊆ @subscriber ⊆ @member ⊆ @guest        (as sets of people; @store stands apart)
```

so a grant or a policy cell for `@member` also covers subscribers and
admins, and a grant for `@guest` covers everyone, signed in or not. There is
no deny: whatever `@guest` holds, members hold too. "Guests may read the
entries, members may not" cannot be expressed with grants or rules; it needs
an actor action that checks `ctx.visitor` itself.

People commands (admins):

```bash
slop people ls -o table                     # users; --kind guest for guests
slop people role usr_3fb66e2782b745b1925754e4 member
slop guest sweep                            # delete guests unseen for 90 days (--days)
slop log system --limit 20 -o table         # sign-ups, roles, delegates, grants, mounts, policy
```

`people role` takes the `usr_…` id, not an email. Who signs up as what is
server configuration: `signup: open` (the default; new people are members)
or `signup: approval` (new people are `pending` until an admin runs
`slop people role <id> member`), and `admin_emails` (or `slop serve
--admin-email`) for people who become admins on first sign-in. See
`slop help server-configuration`.

## Delegates: the CLI's and scripts' credentials

A **delegate** is a secret (`slp_…`) that acts as its person within
**limits**. `slop auth login` makes one for the CLI; `slop delegate new`
makes more, for a script, a bot or a coding agent. Every limit is a
ceiling: a delegate never holds more than its person.

| Limit | Flag | Allows |
| --- | --- | --- |
| stores | `--store a,b` | Only these stores (default: any) |
| level | `--level interact` | At most this level on any store (default: `owner`, no cap) |
| effects | `--effects read` | `read`: verbs with effect read; `write` (default): also verbs that change things; `govern`: also grants, roles and policy |
| admin | `--admin` | Acting with the person's admin role. **Without it, an admin's delegate acts as a member**: no admin level on other stores, no admin-only verbs, no code push. |
| can delegate | `--canDelegate` | Making delegates of its own |
| lifetime | `--days N` or `--hours N` | Default 30 days; `--days 0` never expires (not with `--admin`) |
| budget | `--budget N` | At most N model tokens (input and output, as `slop llm usage` counts them) in all, its children's calls included (default: the calling delegate's chain's, or no cap) |

`--claims app='{json}'` stores facts for one app: its actor sees them as
`ctx.visitor.claims` (the nearest link of the chain with claims for it), and
no other app sees them. They are a JSON object (null, a list or a scalar is
refused). slop itself never reads them, so a child's claims are
whatever its maker wrote: an app that gives them meaning checks that each link
narrows the one before (`slop help actors`, `ctx.visitor.via.delegate`).

Limits do not change what a person *owns*: an admin's delegate without
`admin` is still the owner of the admin's own stores, so it cannot stand in
for a member there. To see what a member or a guest may do, ask the server
instead: `slop explain can <store> <level> --subject <usr_…|anonymous>`, or
`--action <action>` for an action of the store's actor.

Members and admins make delegates; only admins give `--admin`, which must
expire within 90 days. A delegate lives at most 366 days.

**Made from a delegate.** A delegate made with another delegate (the CLI's
login, for instance) is its **child**: it needs that delegate to have
`can delegate` (the CLI login has it), its limits must fit inside the
parent's (asking for more is refused; unspecified limits are the parent's),
it expires no later than the parent, and **revoking the parent revokes the
child**. One made in the browser's session is a root.

**What a delegate sees of its person's delegates.** A delegate lists, shows
and revokes only itself and the delegates made from it (`delegate ls`,
`delegate show`, `delegate rm`, `--dryRun` too): an agent cannot revoke its
reviewer, its coordinator or the person's login, nor read their claims
(`permission_denied: … a delegate revokes only itself and its own
descendants`). The person sees and revokes all of hers from the People and
agents page (a session) or her CLI login. A login is the delegate `slop auth
login` made (marked `login` in `delegate ls`); a delegate made by hand with
the same limits (no store list, `--canDelegate`) is not one and sees only its
own subtree. Platform admins keep `--all`. `delegate ls` shows each one's `state` (live, pairing,
revoked, expired); `--live` hides the ended ones.

**An agent acts only as its delegate.** It does not sign in as the person
(in a browser or with their CLI login), and does not widen who can see a
store (a grant, a policy, a mount) to look at a page. If the person needs to
see a page, the agent asks them to open it. `delegate new` (its `conduct`)
and `auth pair` say so.

**A delegate limits a secret, not a process.** A delegate limits what its
secret can do through slop's API (stores, level, effects, expiry). It does
not limit what a process running as the same operating-system user can do:
such a process can read the person's own login (`~/.config/slop/`, on
macOS `~/Library/Application Support/slop/`, or `SLOP_CREDENTIALS`), her files and her SSH keys, and act as her. Isolating
an agent from the person's machine is the person's job, outside slop: run
the agent as another OS user, or in a container or VM, given only the
delegate's secret (for example, a user `agent-t2` whose home holds just the
file `slop delegate new … --secretFile` wrote, with `SLOP_TOKEN_FILE` naming
it, and no access to the person's home).

**Other credentials are not the agent's.** An agent never reads, copies or
prints a model provider's credentials (API keys, `auth.json`, `.env` files)
or any other credential file in its environment; the person sets up any
model account an agent needs. `delegate new`'s `conduct` and `auth pair`
say so.

**Secrets and codes never go through a chat.** Never paste a delegate's
secret or a pairing code into a chat, a brief, an issue or a file others
read, and never show one to the person in a reply. Hand it to the agent as a
file only the agent reads: `slop delegate new <name> … --secretFile
~/.config/agent-t2/token` writes the secret to that file (mode 0600) and
prints `secret: written to …` instead of it, and `SLOP_TOKEN_FILE=<that
path>` makes the CLI read it. Prefer the file to `SLOP_TOKEN`: a secret in
the environment is printed by `env`, and by `ps` when it is passed on a
command line, and agents run both. `delegate new -o json` without `--secretFile` keeps the secret in its own
`secret` field, next to `keep` (what to do with it) and `conduct`.

**A delegate cannot be changed in place.** To narrow one (no more
`canDelegate`, a lower level, fewer stores), revoke it (`slop delegate rm
<id>`; `--dryRun` lists the delegates made from it, which end with it) and
make or pair it again.

**Why can someone not open my store?** A store's owner or admin asks: `slop
explain can <store> view --subject <email|usr_…|@member|anonymous>`; `slop
grant ls <store>` lists who holds what. A person with no grant of their own
on the store is answered as any signed-in member without one, the same
whether or not that email or id has an account: explain is not a way to
find out who has one. `people ls` is for platform admins, who are told when
an account does not exist.

**What `--store` covers.** A delegate with a store list acts only on those
stores: elsewhere it holds no level, and it makes no new store (`store new`,
`import folder`, a mount's create), mounts nothing and changes no platform
setting, even with admin power (`permission_denied: store.new acts outside the
stores this delegate is limited to (lab-cw)`). Inside its stores it writes
what its level and each app's db rules allow: an app that wants only its
actor to write (Grove) says so in its rules. Stores are made from a person's
session or a delegate without a store list. When the parent ends
before the lifetime you asked for, the answer says so in `note`: `expires
2026-11-30T04:10Z, not in 14 days as asked: capped by dlg_… (slop CLI on
build-box), which expires then`. To give agents a parent that outlives a CLI
login, make the parent in the People and agents page (a root) or log in with
a longer `--days`. `slop auth logout` revokes the login's delegate and every
delegate made from it, and says how many.

```bash
slop delegate new deploy-bot --store notes --effects write --days 30   # the secret (slp_…) is shown once
SLOP_TOKEN=slp_… slop whoami                                            # use it: shows its chain and limits
slop delegate ls --tree -o table                                        # yours, each under its parent; admins: --all
slop delegate show dlg_80f257a47c77061423422b97                         # it in full: limits, claims, the chain above, the live delegates below
slop delegate rm dlg_80f257a47c77061423422b97 --dryRun                  # what rm would revoke: it and every live delegate made from it
slop delegate rm dlg_80f257a47c77061423422b97                           # revoke it and every delegate made from it
```

A missing effect answers `permission_denied: this token lacks the write
scope`, or `… needs a token with the admin scope`.

**Pairing an agent.** `slop delegate pair <name>` takes the same limits as
`delegate new` but, instead of a secret, prints a short **pairing code**
(`K7QM-2PXD`). Give the code to the agent; it runs `slop auth pair <code>`
(which stores the login as `slop auth login` does), or, without the CLI,
posts `{"code": "K7QM-2PXD"}` to `/auth/pair` and gets `{token, tokenId,
name, scopes, expiresAt, user, delegate}`. The code works **once**, for **10
minutes**: after the exchange the delegate is held by the agent's own secret
(`holder: bearer`), keeps its id, limits and claims, and the code no longer
works. Until then nobody can act with it. Only the code's hash is stored, and
one address may try ten codes a minute (then `429 rate_limited`). The People
and agents page (`/agents` on the main host) pairs from the browser too.

A code that expired, or that you want to hand to an agent you start later,
is not lost: `slop delegate code <id>` gives the same delegate a fresh code
(the old one stops working), from a session of its person or a delegate above
it that may make delegates, as long as nobody exchanged it yet. Testing a code
consumes it; for an agent you will start much later, `slop delegate new` and
handing it the secret (`SLOP_TOKEN`) avoids the clock.

```bash
slop delegate pair CELL-A --store lab-cw --level interact --hours 24   # code (shown once), codeExpiresAt, next
slop delegate code dlg_80f257a47c77061423422b97                        # a fresh code for it, another 10 minutes
slop auth pair K7QM-2PXD --server https://slop.example                 # on the agent's machine
```

**Apps that pair.** An app that declares `agents` in its capabilities may let
the person in its page pair an agent for themselves through its actor
(`use('agents')`, `slop help actors`), when the `agents` policy cell is on
for their audience (`slop policy set <app> agents @member on`). Such an
agent is a root delegate of that person, for the app's store only, holding at
most the person's own level there (view or interact), without admin power or
delegating, for at most 30 days; its claims are the app's own; slop asks the
person to allow each pairing; `slop delegate ls` shows it with `app`.

**The People and agents page.** `/agents` on the main host lists your
delegates as a tree (holder, stores, level, effects, admin, expiry, budget
spent, claims, last use) with revoke, pairs new agents, and, for the stores
you administer, shows their grants and invitations with their issuers and
why a grant no longer counts.

## Levels: what you hold on one store

Your **level** on a store is one of `view` < `interact` < `admin` < `owner`
(or none). It is computed fresh on every call: the **highest** of every
source, then capped by a **ceiling**.

Sources:

- the store's **owner** (whoever created it): `owner`;
- the **admin** role: `admin` on every store;
- every live **grant** that names you or a group you are in: at most
  `admin`. A grant of `owner` gives `admin`; ownership comes only from
  being the owner. A grant is live while its **issuer** still holds its
  level (see Grants);
- a store acting on itself: `owner`.

Ceilings:

- guests and pending people: at most `interact`, whatever the grants say;
- a disabled account: nothing;
- a delegate: at most its `--level`, and nothing on a store outside its `--store` list (every delegate in its chain counts).

What each level is for, in the platform's own checks (an app can ask for
more, never less):

| Operation | Least level |
| --- | --- |
| Read metadata, files, refs, the log (`store meta`, `files ls`, `log show`) | `view` |
| Read and write documents | `view`, then the app's document rules decide (default: read `view`, write `interact`) |
| Call an actor action | `view`, then the action's `requires` decides |
| Upload assets | `interact` |
| Files, snapshots, refs, grants, invitations, read aliases, alarms, SQL (`push`, `ref move`, `grant set`, `invite new`, `alarm fire`) | `admin` |
| Push app code (a tree with `app.json`) | `admin` level **and** the admin role |

The last row is deliberate: owning a store is not enough to change an app's
code. A member who pushes a folder with `app.json` gets
`permission_denied: only admins change app code (this store holds app.json;
decision D9)`. A member may push plain files (no `app.json`) to a store they
own.

A store you hold no level on is invisible: reads answer
`not_found: no store X`, not `permission_denied`.

## Grants

A **grant** gives a **subject** a level on one store. The store's admins
(and owner) make them, and nobody can grant more than they hold.

| Subject | Who |
| --- | --- |
| `usr_…` | One person |
| `vis_…` | One guest |
| `store:<id>` | Another store's actor (cross-store access is always explicit) |
| `@guest` | Everyone, signed in or not (capped at `interact` for guests) |
| `@member` | Every member, subscriber and admin |
| `@subscriber` | Subscribers and admins |

`@admin` and `@store` are not grant subjects: admins already hold `admin`
everywhere, and a store's actor holds only grants made to `store:<id>`.

```bash
$ slop grant set notes @member view
$ slop grant ls notes -o table
CREATEDAT      CREATEDBY                     ISSUER                        LEVEL  STORE  SUBJECT  VIA
1795564326045  usr_968742abdb3c7862154e0636  usr_968742abdb3c7862154e0636  view   notes  @member  direct
$ slop grant rm notes @member            # all of @member's grants on notes
$ slop grant rm kitchen vis_bb26… --via inv_70626eda09221bd4ec30cff7   # only the one an invitation gave
```

`VIA` says where a grant came from: `direct` (`grant set`) or the id of the
invitation that gave it. `ISSUER` is whose authority it spends: whoever ran
`grant set` (for an invitation's grant, the invitation's maker; for the kernel's,
`system`). A grant counts only while its issuer still holds the level it
gave on that store (at most `admin`), so when Ada, an admin of `notes` by
a grant, gives Bob `view` and later loses her own grant, Bob's `view` stops
counting too; if she regains it, Bob's counts again. To judge an issuer,
slop looks at what they hold without grants (ownership, the admin role)
plus the grants made by the store's owner or the system, so grants never
hold each other up: if Ada and Bob grant each other, neither counts unless
one of them holds the level some other way. The owner's and the system's
grants count as long as the owner is not disabled; an admin's as long as
they stay admin. `grant ls` marks a grant that no longer counts with
`inactive` and the reason, and `explain can` shows it as `grant … ignored:
its issuer … no longer holds …`.

## Invitations (share links)

An **invitation** gives whoever opens it `view` or `interact` on one store,
without an account. A store's admins (and its owner) make them. It is
issued by whoever made it, so its grants last only while that person
still holds the level it gives (like any grant, above).

```bash
$ slop invite new kitchen --level view --hours 168 --uses 5 --email bea@example.com --url https://apps.example.com/k -o json
{
  "invite": { "id": "inv_70626eda09221bd4ec30cff7", "level": "view", "store": "kitchen",
              "issuer": "usr_…", "email": "bea@example.com", "maxUses": 5, "used": 0,
              "expiresAt": 1796169161305, "uses": 0, … },
  "secret": "k_q9Qc…",
  "url": "https://apps.example.com/k?k=k_q9Qc…"
}
```

- The secret is shown **once**. `--url` is the page's address on a live
  host (where the store is mounted); slop appends `?k=<secret>`.
- `--hours` limits its life (0 or none: until revoked); when it expires,
  the grants it gave stop counting too.
- `--uses` bounds how many people it may let in (0 or none: no bound);
  `used` counts them. Opening it again by someone it already let in uses
  nothing.
- `--email` is recorded for you to remember whom it was for; slop sends
  no mail.
- Opening the URL gives the visitor (a new guest `vis_…` if they are not
  signed in; the same guest again, by their cookie) a grant `via inv_…`
  issued by the invitation's maker. An invitation never lowers a level.
  A revoked, expired or used-up one answers `invite_invalid`.
- `slop invite ls kitchen` lists invitations with `used` and `uses` (grants
  they gave that still stand); `slop invite rm inv_…` revokes one and
  removes the grants it gave, at once.
- Share links made before invitations existed are invitations now, with
  their `lnk_…` ids.

## A guest who signs in: the claim

A guest is a browser's cookie. When that browser signs in, through the
page's **Sign in** (or by registering, which is signing in with a new
email), the new session remembers the guest it was, and if the guest left
something (a grant, a private document, or data in an app that moves it),
the page asks once: "Keep what you did as a guest?"

- **Keep it** moves the guest's **grants** to the account where the account
  holds less (an invitation's grant too, so the room stays open even when
  the invitation is used up), copies its **private documents**
  (`data/users/<vis_…>/…` to `data/users/<usr_…>/…`, at most 2,000, never
  over a document the account already has), and tells every app that asked
  for it: in each of the guest's places (the stores granted to it and those
  granted to `@guest`) whose actor has a `claim` reactor and where the guest
  did something (wrote, or called an action; looking is not enough), slop
  records a claim, and the app moves what it keeps under the guest's id
  (`slop help actors`, "A guest becomes an account"). Each grant it moves is recorded in
  the system log as `claim`, and the guest is marked as claimed.
- **Leave it** moves nothing; the guest is deleted with everything else
  unseen for 90 days.
- It happens only in the browser that was the guest. Signing in on another
  device has nothing to keep.
- What does not move: model usage (counted for the guest's id, which spent
  it), agent conversations (owned by the id that started them), and anything
  an app keeps under the guest's id when its actor has no `claim` reactor.

For a page or a test: `GET /_site/me` on the live host answers
`claim: {docs, grants, apps, places}` while there is something to keep, and
`POST /_site/claim {"keep": true|false}` answers
`{kept, docs, grants, apps}` (`apps`: the stores whose app was told).

## Document rules: `capabilities.db.rules`

An app's `app.json` decides, per document path, the level needed to read and
to write. Without rules, reading needs `view` and writing `interact`.

```json
{
  "title": "Shelf",
  "page": "index.html",
  "capabilities": {
    "db": { "rules": [
      { "path": "shelves",        "read": "view", "write": "owner" },
      { "path": "shelves/{self}", "write": "interact" },
      { "path": "config",         "read": "view", "write": "admin" }
    ] }
  }
}
```

How rules apply:

- A rule covers its path and everything below it; deeper rules override
  shallower ones, per level. A rule that leaves `read` or `write` out
  inherits it.
- `{self}`, only as the **last** segment, matches the caller's own id
  (`usr_…` or `vis_…`). Above, any interact member may write
  `shelves/<their id>`, but only the owner may write anyone else's shelf. The
  rule at the prefix of a `{self}` rule (`shelves`) must set both `read` and
  `write`.
- The level `self` in a rule is met by nobody; a deeper `{self}` rule is the
  only way through it.
- Write never needs less than read.
- Paths under `data/users/<id>/` are private to that person, whatever the
  rules: everyone else, admins included, reads them as missing.
- At most 64 rules. Levels are `view`, `interact`, `admin`, `owner`, `self`.

The rules come from the app the store runs, at the snapshot it runs; a store
without an app uses the defaults. They apply to pages and the CLI alike. They
do **not** apply to the store's own actor: an action writes any path, which is
how a page makes a checked write it may not make itself (a guestbook entry
through `sign`, with `write: "self"` on `entries`). So "can a guest write X?"
has two answers: the rules for direct writes, and the `requires` of every
action that writes X. An actor reading *another* store through `stores` gets
that store's read rules at the level granted to `store:<id>`.

```text
$ slop docs set kitchen shelves/usr_other --data '{"books":1}'
error: permission_denied: writing shelves/usr_other needs owner
  audience member (usr_3fb66e2782b745b1925754e4)
  grant @member interact on kitchen (direct)
  writing needs view
  rule shelves/usr_other: write needs owner
```

## Actor actions: `requires`

Each action in an app's `actor.js` declares the level a caller needs:

```js
actions: {
  posts: { requires: 'view',     run(ctx) { … } },
  draft: { requires: 'interact', run(ctx, args) { … } },
  purge: { requires: 'admin',    run(ctx) { … } },
}
```

The check runs before any of the action's code, for page calls, `slop call`,
`slop actor call` and app verbs alike. An action without `requires` (or a
plain function) **needs `admin`**: actions fail closed. The errors:

```text
error: permission_denied: draft needs interact; you have view
error: permission_denied: tidy declares no requires, so it needs admin; you have interact
error: not_found: myjournal has no action "posts"      (you hold no level at all)
```

Inside an action, `ctx.need('admin')` asks for more in one branch. See
`slop help actors`.

## The policy matrix: costly capabilities per audience

Most capabilities an app declares are simply on. A few cost money or reach
outside the store; for those, an admin decides per app which audiences may
use them. These are the **policy cells**:

| Capability | Appears when `app.json` declares | Default |
| --- | --- | --- |
| `assets` | `capabilities.assets` | on for `@member` and up |
| `sample` | `capabilities.sample` or `capabilities.agent` (the agent spends under the sample policy) | off |
| `user.email` | `capabilities.user` with scope `email` | off |
| `fetch` | `slop.fetch` | off |
| `secrets` | `slop.secrets` | off |
| `platform` | `slop.platform` | off |
| `stores` | `capabilities.db.stores` | off |
| `agents` | `capabilities.agents` (people in the page pair agents through the actor; a `store` cell changes nothing, since only a person pairs) | off |
| `desktop` | `capabilities.desktop` (only on a Slop Desktop server, only for its owner; Slop Desktop turns the `@admin` cell on when the owner installs the app) | off |

Columns are `guest`, `member`, `subscriber`, `admin`, and `store` (the app's
own actor in alarms and reactors). A cell is **effective** when it, or the
cell of any group the audience is inside, is on: `@member` on reaches
subscribers and admins.

```bash
$ slop policy ls shelf          # only the cells the app declares
app: shelf
declared: [assets, sample, user.email]
cells:
    - capability: sample
      audience: member
      allowed: false
      default: true
      effective: false
    …
$ slop policy set shelf sample @member on
$ slop policy set shelf db @member on
error: invalid_argument: shelf does not declare db, so it cannot be turned on
```

In a cell, `allowed` is the cell's own value, `default: true` means no row
was set and the built-in default applies (it does **not** mean "on by
default"), and `effective` is the answer: on for this audience through its
own cell or a group it is inside.

`policy.set` takes the app (the app store, not an instance), the capability,
the audience (`@member` or `member`) and `on`/`off`; it restarts the app's
actors. A model call needs the policy **and** the person's LLM access (`slop
llm set`); see `slop help llm-access`. A capability that is declared but off
reaches the page or actor as `not_granted`, or as `null` from `use()` in an
actor.

## Trust: Go modules for an app

An actor can `require()` Go modules. Most are on by default (`buffer`,
`crypto`, `database`, `events`, `express`, `fs`, `path`, `yaml`). Two are
**trusted** modules that act across the platform as the visitor: `system`
(people, grants, invitations, mounts, policy, LLM budgets, secrets, the system log)
and `workshop` (stores, snapshots, refs, files, drafts and dev instances).
An admin grants them per app, and the app must also declare them in
`app.json` under `slop.modules`:

```bash
slop app modules                       # the catalog, and which apps are trusted
slop app modules shelf                 # what one app declares and is trusted with
slop app trust workshop workshop       # app, module (the app declares "slop": {"modules": ["workshop"]})
slop app trust shelf database --config '{"maxRows":100}'   # configure a default module
slop app untrust shelf database
```

Trusting an app is giving its code admin-like reach through that module;
trust only apps you control. Trust restarts the app's actors.

A trust is a **trust delegate**: a delegate of the admin who ran
`app trust`, held by the app (holder `app`), for that module (`module` in
`slop delegate ls`), with effects `read`, admin power, and at most `admin`
on any store. It does two things:

- It is the module's gate and configuration. It is current while it is not
  revoked and its admin is still an admin; `app untrust` revokes it, and
  demoting the admin makes it lapse at once, without a restart (a default
  module's configuration keeps restricting it while it stands).
- With a person behind an event, `system` and `workshop` call verbs as that
  person. With nobody behind it (an alarm, a reactor, setup), they act as
  the trusting admin through the trust delegate, so they may only read
  (both modules, `workshop` included), and the log names the admin and the
  delegate. A store that calls the app as itself does not borrow its trust.

## explain can: the whole decision, as a trace

`slop explain can <store> [level]` answers "does this caller hold this
level here?" and says why. It never fails because the answer is no: it exits
0 with `ok: false`.

| Option | Asks |
| --- | --- |
| `[level]` | `view` (default), `interact`, `admin` or `owner` |
| `--path p` (with `--op read\|write`) | May the caller read or write this document, under the app's rules? |
| `--action a` | Does the platform floor for an action hold (`doc.write`, `store.admin`, `code.push`, `asset.write`, …)? |
| `--subject s` | Ask about someone else: `usr_…`, `vis_…`, an email, `store:<id>`, or `anonymous`. Only admins may ask about others. |

```yaml
$ slop explain can kitchen --path shelves/usr_3fb66e2782b745b1925754e4 --op write
audience: member
groups: ['@guest', '@member']
level: interact
need: interact
ok: true
trace:
    - audience member (usr_3fb66e2782b745b1925754e4)
    - grant @member interact on kitchen (direct)
    - 'rule shelves/usr_3fb66e2782b745b1925754e4: write needs interact'
```

Reading a trace, line by line:

| Line | Means |
| --- | --- |
| `audience member (usr_…)` | Who is asking, and their audience |
| `owner of notes` | A source: the caller owns the store |
| `admins are admin on every store` | A source: the admin role |
| `grant @member view on notes (direct)` | A source: a grant that matched (subject, level, store, how it was made) |
| `grant vis_… view on kitchen (inv_…) ignored: its invite was revoked or has expired` | A grant that matched but does not count, and why (also `its issuer … no longer holds …`) |
| `no grant on kitchen matches` | No source at all |
| `ceiling: guests and pending accounts hold at most interact (interact)` | A ceiling lowered the level |
| `rule shelves/x: write needs owner` | What the app's rule for that path needs |
| `store.admin needs admin on the store, not interact` | An action's floor did not hold |
| `view < interact` | The verdict: held < needed |

When the result is `code: not_found`, the caller holds no level at all, and
that is how the store looks to them. Access errors from other commands carry
the same trace lines.

More examples:

```bash
slop explain can notes interact                              # may I write documents here?
slop explain can kitchen --action store.admin                # may I push, grant, fire alarms?
slop explain can kitchen admin --subject store:notes         # can notes' actor administer kitchen?
slop explain can kitchen --subject anonymous                 # can a visitor without an id see it?
slop explain can kitchen interact --subject @member          # can any member, with no grant of their own?
```

`--subject @member` and `--subject @admin` stand for any person of that role
with no grants of their own: only the group grants count, and the trace
names the subject `usr_any-member`. `@guest` is the same as `anonymous`.
`@subscriber` needs a real subscriber (`--subject usr_…`).


An action of the store's actor takes the same flag: `--action sign` checks
the action's `requires` against the subject's level, the check `actor call`,
pages and app verbs meet before the action runs. It is a prediction: it
runs nothing. This predicts "can a guest add an entry?" without signing
out:

```text
$ slop explain can guestbook --action sign --subject anonymous
action: sign
level: interact
need: interact
ok: true
trace:
    - audience guest (an anonymous visitor)
    - grant @guest interact on guestbook (direct)
    - action sign of guestbook's actor requires interact
```

A name that is neither a platform action nor one of the actor's fails with
`invalid_argument` and lists the actor's actions, which is also the way to
see them from the CLI.

To prove it, run the action as a guest. A platform admin's
`slop call <store> <action> '<json>' --as anonymous` runs it as a fresh
signed-out visitor, with the store's guest level and the guest audience,
and returns what a stranger's page would get (`--write` lets it write as
them; without it the call is read-only):

```text
$ slop call guestbook sign '{"text":"hello"}' --as anonymous --write
id: emwvinpup
$ slop grant rm guestbook @guest
$ slop call guestbook sign '{"text":"hello"}' --as anonymous --write
error: not_found: guestbook has no action "sign"
```

With no level the action is hidden (`not_found`), as the store is; with
`view` it fails `permission_denied: sign needs interact; you have view`.
`--as` also takes a person, by `usr_…` id or email: the action runs with
that person's level, audience and LLM access, writes what it writes in
their name (`ctx.visitor.id`), and charges a model call to them. The call
records the admin who made it (`via: cli (as bob@example.com, by usr_…)`).
Without `--write` a call `--as` someone may only read: an action that
writes fails (`permission_denied`) and writes nothing. With it, the store's
log names the person as principal and the admin as its cause. A group is
not a person (`--as @member` fails): name one of its people. A page's direct `db`
writes are not actions: `explain can <store> --path p --op write --subject
anonymous` is the check for those.
## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `not_found: no store X` but it exists | You hold no level on it | Ask an admin of X: `slop grant set X <you> view` |
| `permission_denied: writing p needs interact` | You hold `view` | A grant of `interact`; or check the app's rule for `p` |
| `permission_denied: writing p needs owner` | A rule like `shelves` write `owner`, and `p` is not under your `{self}` | Write under your own id, or ask the owner |
| A guest cannot get past `interact` | Guests and pending people are capped at `interact` | Sign in, or approve the person (`people role … member`) |
| `permission_denied: only admins change app code …` | Pushing `app.json` needs the admin role (D9) | An admin pushes; or push without `app.json` |
| `permission_denied: … needs a token with the admin scope` | An admin's delegate without `admin` acts as a member | Log in again with the admin scope, or `slop delegate new … --admin` |
| `permission_denied: you cannot grant more than your own level` | Grants are capped at the granter's level | Ask someone who holds more |
| `invalid_argument: a subject is usr_…, vis_…, store:<id>, @guest, @member or @subscriber` | `@admin`, an email or a name as subject | Use the id (`slop people ls`) or a group |
| `not_found: no person bob@example.com` from `people role` | `people role` takes the `usr_…` id | `slop people ls -o table` |
| `invalid_argument: X does not declare sample, so it cannot be turned on` | Policy cells exist only for what `app.json` declares | Declare it, push, then `policy set` |
| `not_granted` from a page or actor | Capability not declared, or its policy cell is off for the audience | `slop policy ls <app>` |
| An invitation (share link) stopped working | Revoked, expired, used up, or its issuer lost the level | `slop invite ls <store>`; make a new one |
| After signing in, a person's name or data in an app is gone | The app keeps it under the guest's id, and its actor has no `claim` reactor; or the person chose **Leave it**, or signed in on another browser | A `claim` reactor (`slop help actors`); the person signs in from the browser they used as a guest |
| A person's CLI stopped working after a role change | `disabled` revokes every delegate | Set the role back, then they log in again |
| `permission_denied: draft declares no requires, so it needs admin` | The action has no `requires` | Add `requires: 'interact'` (or the level meant) |

## See Also

- `slop help slop-overview` — the vocabulary
- `slop help agent-quickstart` — logging in and delegates from the CLI side
- `slop help app-manifest` — every `app.json` field
- `slop help actors` — `requires`, `ctx.need`, store principals
- `slop help llm-access` — LLM access rows and budgets, the second half of model calls
- `slop help deploying-apps` — grants, policy and trust in a deploy
